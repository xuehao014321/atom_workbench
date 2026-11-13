const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const { createFinanceService } = require('../src/services/finance');
const { prepareNotification } = require('../src/services/finance-capture');
const { verifyInterpretation } = require('../src/services/finance-notification-ai');

const input = extra => ({ app: 'Bank', title: 'Account activity', body: 'Debit booked: SGD 18.60\nCounterparty: KOPITIAM',
    received_at: '2026-10-16T12:30:00+08:00', idempotency_key: 'unknown-notification-one', ...extra });
const interpretation = extra => ({ is_transaction: true, status: 'completed', flow: 'expense', amount: '18.60',
    amount_text: 'Debit booked: SGD 18.60', currency: 'SGD', currency_text: 'SGD', merchant: 'KOPITIAM', category: '吃饭', transaction_text: 'Debit booked: SGD 18.60', ...extra });
async function fixture(t) {
    const db = new sqlite3.Database(':memory:');
    t.after(() => new Promise(resolve => db.close(resolve)));
    const f = createFinanceService(db); await f.ready; return f;
}
async function collect(f, notice, requestAI) {
    const result = await prepareNotification(f, notice, { requestAI });
    return result.ignored ? result : (await f.ingest([result.row])).results[0];
}

test('familiar notices and security/promotional/failed messages never call AI', async t => {
    const f = await fixture(t); let calls = 0;
    const requestAI = async () => { calls++; throw new Error('must not call'); };
    const usual = await collect(f, input({ app: '微信', title: '微信支付', body: '已支付¥18.60' }), requestAI);
    assert.equal(usual.record.parse_method, 'rule'); assert.equal(usual.record.status, 'confirmed');
    for (const body of ['验证码123456，付款18元', 'You received a SGD 20 coupon', 'Payment failed SGD 18.60', '来吃饭了吗？']) {
        assert.equal((await collect(f, input({ title: '', body }), requestAI)).ignored, true);
    }
    assert.equal(calls, 0);
});

test('unfamiliar notices use one validated AI response, save automatically and skip AI on retries', async t => {
    const f = await fixture(t); let calls = 0;
    const requestAI = async (text, options) => {
        calls++; assert.equal(JSON.parse(text).app, 'Bank'); assert.match(options.systemPrompt, /JSON/);
        return interpretation();
    };
    const first = await collect(f, input(), requestAI);
    assert.equal(first.record.status, 'confirmed'); assert.equal(first.record.amount_minor, 1860);
    assert.equal(first.record.parse_method, 'deepseek'); assert.equal(first.record.merchant, 'KOPITIAM');
    assert.equal(first.record.currency, 'SGD'); assert.equal(first.record.date, '2026-10-16');
    assert.equal((await collect(f, input(), requestAI)).duplicate, true);
    assert.equal(calls, 1); assert.equal((await f.transactions()).length, 1);
});

test('AI timeout, malformed output and unsupported evidence leave an editable draft', async t => {
    const f = await fixture(t);
    const requests = [async () => { throw new Error('timeout'); }, async () => 'bad JSON',
        async () => interpretation({ amount: '99', amount_text: 'Debit booked: SGD 18.60' }),
        async () => interpretation({ transaction_text: 'invented receipt' }), async () => interpretation({ amount: '-1' })];
    for (let i = 0; i < requests.length; i++) {
        const result = await collect(f, input({ idempotency_key: `invalid-ai-${i}` }), requests[i]);
        assert.equal(result.record.status, 'needs_review');
        assert.equal(result.record.amount_minor, 1860);
        assert.equal(result.record.parse_method, 'review');
    }
    assert.equal((await f.transactions()).filter(row => row.status === 'confirmed').length, 0);
});

test('AI cannot invent a currency from the app name or turn a balance into payment', async t => {
    const f = await fixture(t);
    // A bare "$" now defaults to SGD (owner in Singapore) instead of blocking for review.
    const dollar = await collect(f, input({ body: 'Debit booked: $18.60', idempotency_key: 'dollar-only' }), async () => interpretation({ amount_text: 'Debit booked: $18.60', currency_text: null, merchant: '', transaction_text: 'Debit booked: $18.60' }));
    assert.equal(dollar.record.currency, 'SGD');
    const text = 'Account activity\nAvailable balance SGD 900.00';
    const result = verifyInterpretation({ text }, interpretation({ amount: '900.00', amount_text: 'SGD 900.00', transaction_text: 'Available balance SGD 900.00' }));
    assert.equal(result.kind, 'unresolved');
    for (const amount of ['12,50', '1.005']) {
        const malformed = await collect(f, input({ title: '付款成功', body: `You paid SGD ${amount} to Cafe`, idempotency_key: `unusual-number-${amount}` }), async () => interpretation({ amount: '12.50', amount_text: `SGD ${amount}`, merchant: 'Cafe', transaction_text: `You paid SGD ${amount}` }));
        assert.equal(malformed.record.status, 'needs_review');
    }
});

test('explicit ambiguous amounts, reminders and pending states survive overconfident AI', async t => {
    const f = await fixture(t);
    const ambiguous = await collect(f, input({ title: '付款成功', body: '已支付16元，同时支付18元', idempotency_key: 'two-amounts' }), async () => interpretation({ amount: '16', currency: 'CNY', currency_text: '元', amount_text: '已支付16元', merchant: '', transaction_text: '已支付16元' }));
    assert.equal(ambiguous.record.status, 'needs_review');
    const reminder = await collect(f, input({ title: 'Payment reminder', body: 'Payment due SGD 18.60 at KOPITIAM', idempotency_key: 'reminder' }), async () => interpretation({ amount_text: 'SGD 18.60', transaction_text: 'Payment due SGD 18.60' }));
    assert.equal(reminder.record.status, 'needs_review');
    let pendingCalls = 0;
    const pending = await collect(f, input({ title: 'Transaction pending', body: 'You paid SGD 18.60 to Cafe', idempotency_key: 'pending' }), async () => { pendingCalls++; return interpretation(); });
    assert.notEqual(pending.record.status, 'confirmed'); assert.equal(pendingCalls, 0);
});

test('configured currency supports unknown wording; AI cannot fabricate a merchant or replace saved category rules', async t => {
    const f = await fixture(t);
    const account = await f.saveAccount({ name: 'SG bank', currency: 'SGD' });
    await f.save({ amount: '1', currency: 'SGD', merchant: 'KOPITIAM', date: '2026-10-01', category: '日用', remember_merchant: true });
    const result = await collect(f, input({ account_id: account.id, body: 'Debit 18.60\nCounterparty: KOPITIAM' }), async () => interpretation({ amount_text: 'Debit 18.60', currency_text: null, transaction_text: 'Debit 18.60' }));
    assert.equal(result.record.status, 'confirmed'); assert.equal(result.record.category, '日用');
    const unquoted = verifyInterpretation({ text: 'Debit booked: SGD 18.60', currency_hint: 'SGD' }, interpretation({ merchant: 'Invented Shop' }));
    assert.equal(unquoted.fields.merchant, '');
});

test('AI may identify a transfer but it still requires account confirmation', async t => {
    const f = await fixture(t);
    const result = await collect(f, input({ app: 'TNG', body: 'Transaksi berjaya RM 18.60', idempotency_key: 'malay-transfer' }), async () => interpretation({ flow: 'transfer', amount_text: 'RM 18.60', currency: 'MYR', currency_text: 'RM', merchant: '', transaction_text: 'Transaksi berjaya RM 18.60' }));
    assert.equal(result.record.flow, 'transfer'); assert.equal(result.record.status, 'needs_review');
});

test('an unfamiliar pending notification can settle using the same reference without creating a second transaction', async t => {
    const f = await fixture(t); let calls = 0;
    const first = await collect(f, input({ body: 'Debit booked: SGD 18.60\nCounterparty: KOPITIAM\nRef: SETTLE001' }), async () => { calls++; return interpretation({ status: 'pending' }); });
    assert.equal(first.record.status, 'pending');
    const settled = await collect(f, input({ body: 'Debit booked: SGD 18.60\nCounterparty: KOPITIAM\nRef: SETTLE001\nStage: SETTLED', idempotency_key: 'settled-new-notification' }), async () => { calls++; return interpretation(); });
    assert.equal(settled.updated, true); assert.equal(settled.record.status, 'confirmed');
    assert.equal(settled.record.id, first.record.id); assert.equal((await f.transactions()).length, 1);
    assert.equal(calls, 2);
});
