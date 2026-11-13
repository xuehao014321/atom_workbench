const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const { createFinanceService } = require('../src/services/finance');
const { prepareNotification } = require('../src/services/finance-capture');

async function fixture(t) {
    const db = new sqlite3.Database(':memory:');
    t.after(() => new Promise(resolve => db.close(resolve)));
    const finance = createFinanceService(db);
    await finance.ready;
    return finance;
}
const notice = extra => ({
    app: '支付宝', title: '付款成功', body: '你有一笔16.00元的支出\n商户：本地餐厅',
    received_at: '2026-10-15T16:01:00Z', idempotency_key: 'notification-one', ...extra
});
async function capture(finance, input, dependencies = {}) {
    const result = await prepareNotification(finance, input, { requestAI: async () => null, ...dependencies });
    if (result.ignored) return result;
    return (await finance.ingest([result.row])).results[0];
}

// Fictional notification texts exercise our contract; these are not real-phone certification.
test('completed notification posts without a date in its text and keeps source metadata', async t => {
    const f = await fixture(t);
    const result = await capture(f, notice());
    assert.equal(result.record.status, 'confirmed');
    assert.equal(result.record.date, '2026-10-16');
    assert.equal(result.record.amount_minor, 1600);
    assert.equal(result.record.currency, 'CNY');
    assert.equal(result.record.merchant, '本地餐厅');
    assert.equal(result.record.source_app, '支付宝');
    assert.equal(result.record.source, 'notification');
    assert.equal(result.record.captured_at, '2026-10-15T16:01:00.000Z');
    assert.equal((await capture(f, notice())).duplicate, true);
    assert.equal((await f.transactions()).length, 1);
});

test('missing merchant alone does not block a clear completed expense; category stays unknown', async t => {
    const f = await fixture(t);
    const result = await capture(f, notice({ app: '微信', title: '微信支付', body: '已支付¥16.00' }));
    assert.equal(result.record.status, 'confirmed');
    assert.equal(result.record.category, '未分类');
    assert.equal(result.record.merchant, '');
    assert.match(result.record.note, /交易对象待补/);
    assert.deepEqual(result.record.warnings, ['交易对象未识别']);
});

test('notification capture ignores OTP, promotions, balances and unsuccessful payments without ledger rows', async t => {
    const f = await fixture(t);
    for (const text of ['支付验证码123456，交易金额16元', 'You received a SGD 20 coupon', '领取20元优惠券，立即支付', '账户余额SGD 900.00', 'Payment failed SGD 16.00', '']) {
        assert.equal((await capture(f, notice({ title: '', body: text }))).ignored, true, text);
    }
    assert.deepEqual(await f.transactions(), []);
});

test('notification capture requires event identity, source and an original timezone-aware receive time', async t => {
    const f = await fixture(t);
    for (const extra of [{ app: '' }, { idempotency_key: '' }, { received_at: '' }, { received_at: '2026-10-16 08:00' }, { received_at: '2026-02-30T08:00:00+08:00' }, { body: {} }]) {
        await assert.rejects(prepareNotification(f, notice(extra)), error => error.status === 400);
    }
    assert.deepEqual(await f.transactions(), []);
});

test('ambiguous amount, currency, status and refunds remain reviewable instead of becoming expenses', async t => {
    const f = await fixture(t);
    const examples = [
        { body: '已支付16元，同时支付18元' },
        { title: 'Payment reminder', body: 'Payment SGD 16.00 to Cafe' },
        { title: '支付成功', body: '请查看付款详情' },
        { title: '退款成功', body: '退款16元\n商户：本地餐厅' }
    ];
    for (let i = 0; i < examples.length; i++) {
        const result = await capture(f, notice({ ...examples[i], idempotency_key: `uncertain-${i}` }));
        assert.equal(result.record.status, 'needs_review');
    }
    assert.equal((await f.transactions()).filter(row => row.status === 'confirmed').length, 0);
});

test('bare $ defaults to SGD for a Singapore-based owner, while known overseas subscriptions stay USD', async t => {
    const f = await fixture(t);
    const local = await capture(f, notice({ app: 'Bank', body: 'You paid $16.00 at Cafe', idempotency_key: 'dollar-sg' }));
    assert.equal(local.record.currency, 'SGD');
    assert.equal(local.record.status, 'confirmed');
    const ai = await capture(f, notice({ app: 'Bank', body: 'You paid $20.00 to OpenAI ChatGPT', idempotency_key: 'dollar-us' }));
    assert.equal(ai.record.currency, 'USD');
    const explicit = await capture(f, notice({ app: 'Bank', body: 'You paid US$9.99 to Cafe', idempotency_key: 'dollar-explicit' }));
    assert.equal(explicit.record.currency, 'USD');
});

test('selected account supplies dollar currency; explicit foreign currency is retained without guessing FX', async t => {
    const f = await fixture(t);
    const sg = await f.saveAccount({ name: 'SG bank', currency: 'SGD', kind: 'bank' });
    const first = await capture(f, notice({ app: 'Bank', account_id: sg.id, body: 'You paid $12.50 to FairPrice' }));
    assert.equal(first.record.status, 'confirmed');
    assert.equal(first.record.currency, 'SGD');
    const foreign = await capture(f, notice({ app: 'Bank', account_id: sg.id, body: 'You paid MYR 12.50 to Cafe', idempotency_key: 'foreign-event' }));
    assert.equal(foreign.record.status, 'needs_review');
    assert.equal(foreign.record.currency, 'MYR');
    assert.equal(foreign.record.account_id, null);
    assert.match(foreign.record.warnings.join(' '), /账户不同/);
});

test('pending transactions and wallet reloads do not count as confirmed spending', async t => {
    const f = await fixture(t);
    const pending = await capture(f, notice({ app: 'Bank', title: 'Payment pending', body: 'You paid SGD 10.00 to Cafe. Transaction pending' }));
    assert.equal(pending.record.status, 'pending');
    const transfer = await capture(f, notice({ app: 'TNG', title: 'Reload successful', body: 'You paid RM 30.00 to TNG for reload', idempotency_key: 'reload-event' }));
    assert.equal(transfer.record.flow, 'transfer');
    assert.equal(transfer.record.status, 'needs_review');
    const repayment = await capture(f, notice({ app: 'Bank', title: 'Credit card payment received', body: 'We received your credit card payment of SGD 300.00', idempotency_key: 'repayment-event' }));
    assert.equal(repayment.record.flow, 'transfer');
    assert.equal(repayment.record.status, 'needs_review');
});

test('screenshots and notifications with unknown merchant are flagged across sources to prevent double totals', async t => {
    const f = await fixture(t);
    const original = (await capture(f, notice({ app: '微信', title: '微信支付', body: '已支付¥16.00' }))).record;
    const screenshot = (await f.preview({ text: '商户：本地餐厅\n支付16元\n2026-10-16', source: 'ocr' })).rows[0];
    const other = (await f.ingest([screenshot])).results[0].record;
    assert.equal(other.status, 'needs_review');
    assert.equal(other.duplicate_of, original.id);
    assert.equal((await f.transactions()).filter(row => row.status === 'confirmed').length, 1);
    await f.merge(other.id, original.id);
    assert.equal((await f.transactions()).length, 1);
    assert.equal((await f.transactions())[0].merchant, '本地餐厅');
    assert.deepEqual((await f.transactions())[0].warnings, []);
});

test('bank and payment app alerts for the same account and amount within five minutes are review candidates', async t => {
    const f = await fixture(t);
    const account = await f.saveAccount({ name: '扣款银行卡', currency: 'CNY', kind: 'bank' });
    const original = (await capture(f, notice({ account_id: account.id }))).record;
    const bank = (await capture(f, notice({ app: 'Bank', account_id: account.id, body: 'You paid CNY 16.00 to ALIPAY', received_at: '2026-10-16T00:02:00+08:00', idempotency_key: 'bank-side-event' }))).record;
    assert.equal(bank.status, 'needs_review');
    assert.equal(bank.duplicate_of, original.id);
    const later = (await capture(f, notice({ app: 'Bank', account_id: account.id, body: 'You paid CNY 16.00 to Another Cafe', received_at: '2026-10-16T09:00:00+08:00', idempotency_key: 'later-payment' }))).record;
    assert.equal(later.status, 'confirmed');
});

test('explicit transaction date wins over capture time; merchant category memory applies', async t => {
    const f = await fixture(t);
    await f.save({ currency: 'CNY', amount: '1', merchant: '本地餐厅', category: '吃饭', date: '2026-10-01', remember_merchant: true });
    const row = (await capture(f, notice({ body: '你有一笔16元的支出\n商户：本地餐厅\n交易日期：2026-10-14' }))).record;
    assert.equal(row.date, '2026-10-14');
    assert.equal(row.category, '吃饭');
    assert.equal(row.status, 'confirmed');
});

test('AI field enrichment cannot replace explicit amounts, transaction IDs, pending status or ambiguity warnings', () => {
    const { parseBillText, mergeBillInterpretation } = require('../src/services/finance-parser');
    const pending = parseBillText('You paid SGD 12.50 to Cafe on 15/10/2026. Ref: AUTH002. Transaction pending');
    const row = mergeBillInterpretation(pending, { amount: 99, currency: 'CNY', flow: 'income', date: '2026-10-16', merchant: 'Wrong merchant' });
    assert.equal(row.amount, '12.50'); assert.equal(row.currency, 'SGD');
    assert.equal(row.external_id, 'AUTH002'); assert.equal(row.date, '2026-10-15');
    assert.equal(row.flow, 'expense'); assert.equal(row.status, 'pending');
    const uncertain = parseBillText('已支付16元，同时支付18元', { fallback_date: '2026-10-16' });
    assert.equal(mergeBillInterpretation(uncertain, { amount: 16, currency: 'CNY', merchant: 'Cafe' }).status, 'needs_review');
    const missing = parseBillText('支付成功，请查看详情');
    assert.equal(mergeBillInterpretation(missing, { amount: 16, currency: 'CNY', merchant: 'Cafe' }).status, 'needs_review');
});
