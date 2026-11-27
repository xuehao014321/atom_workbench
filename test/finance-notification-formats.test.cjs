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
const notice = extra => ({ app: '微信', title: '微信支付', body: '已支付¥18.24',
    received_at: '2026-10-16T12:30:00+08:00', idempotency_key: 'format-example', ...extra });
async function collect(finance, input, requestAI = async () => { throw new Error('known format must not call AI'); }) {
    const capture = await prepareNotification(finance, input, { requestAI });
    return capture.ignored ? capture : (await finance.ingest([capture.row])).results[0];
}

// Public samples: sources and evidence limitations are recorded in the format guide.
// These replay text through SQLite; they do not certify delivery by a real iPhone.
test('published wallet notification formats identify direction, amount and counterparty without AI', async t => {
    const cases = [
        { name: 'WeChat paid', extra: {}, minor: 1824, flow: 'expense', currency: 'CNY', merchant: '' },
        { name: 'WeChat pay to merchant', extra: { body: '向 麦当劳 付款 12.30 元' }, minor: 1230, flow: 'expense', currency: 'CNY', merchant: '麦当劳' },
        { name: 'WeChat payment to you', extra: { body: '向你付款 100.00 元' }, minor: 10000, flow: 'income', currency: 'CNY', merchant: '' },
        { name: 'Alipay paid with merchant', extra: { app: '支付宝', title: '付款成功', body: '付款成功￥3.00 (AB)湖北武汉黄陂汉口北服装城美宜佳' }, minor: 300, flow: 'expense', currency: 'CNY', merchant: '(AB)湖北武汉黄陂汉口北服装城美宜佳' },
        { name: 'Alipay received with service promotion', extra: { app: '支付宝', title: '支付宝支付', body: '成功收款 1.00 元。享免费提现等更多专属服务...' }, minor: 100, flow: 'income', currency: 'CNY', merchant: '' },
        { name: 'Alipay expense plus points', extra: { app: '支付宝', title: '交易提醒', body: '你有一笔218.00元的支出，点击领取12个支付宝积分。' }, minor: 21800, flow: 'expense', currency: 'CNY', merchant: '' },
        { name: 'TNG official received payment', extra: { app: "Touch 'n Go eWallet", title: '', body: 'You have received payment from XYZ Sdn Bhd : RM1,700.00' }, minor: 170000, flow: 'income', currency: 'MYR', merchant: 'XYZ Sdn Bhd' }
    ];
    for (const item of cases) await t.test(item.name, async t => {
        const f = await fixture(t); let calls = 0;
        const { record } = await collect(f, notice(item.extra), async () => { calls++; return null; });
        assert.equal(record.status, 'confirmed'); assert.equal(record.parse_method, 'rule');
        assert.equal(record.flow, item.flow); assert.equal(record.amount_minor, item.minor);
        assert.equal(record.currency, item.currency); assert.equal(record.merchant, item.merchant);
        assert.equal(calls, 0);
    });
});

test('completed receipts survive trailing promotions; coupon-only messages create no transaction', async t => {
    const f = await fixture(t);
    const income = await collect(f, notice({ app: '支付宝', title: '支付宝支付', body: '成功收款 1.00 元。点击领取优惠券' }));
    assert.equal(income.record.flow, 'income'); assert.equal(income.record.status, 'confirmed');
    const coupon = await collect(f, notice({ app: '支付宝', title: '付款成功', body: '点击领取20元优惠券', idempotency_key: 'coupon-only' }));
    assert.equal(coupon.ignored, true); assert.equal((await f.transactions()).length, 1);
    // Synthetic regression case for the existing generic TNG debit parser, not
    // a claim that this exact wording is an official TNG notification template.
    const debit = await collect(f, notice({ app: 'TNG', title: 'Payment successful', body: 'You paid RM 18.60 to Cafe. Claim your voucher.', idempotency_key: 'generic-debit-promo' }));
    assert.equal(debit.record.status, 'confirmed'); assert.equal(debit.record.flow, 'expense');
    assert.equal(debit.record.amount_minor, 1860); assert.equal(debit.record.currency, 'MYR');
});

test('WeChat personal chats are excluded and generic app titles require source review', async t => {
    const f = await fixture(t); let calls = 0;
    const ai = async () => { calls++; return null; };
    assert.equal((await collect(f, notice({ title: '张三', body: '已支付¥50.00' }), ai)).ignored, true);
    const generic = await collect(f, notice({ title: '微信', body: '已支付¥18.24' }), ai);
    assert.equal(generic.record.status, 'needs_review');
    assert.match(generic.record.warnings.join(' '), /支付来源/); assert.equal(calls, 0);
    assert.equal((await f.transactions()).filter(row => row.status === 'confirmed').length, 0);
});

test('person transfers, unaccepted money and grouped notifications never count as confirmed purchases', async t => {
    const cases = [
        { body: '已支付¥100.00，转账给张三', warning: /个人转账/ },
        { body: '收到 张三 的转账 100.00 元', flow: 'income', warning: /个人转账/ },
        { body: '向你付款 100.00 元，请收款', warning: /尚未确认资金到账/ },
        { title: '[2条]微信支付', body: '已支付¥18.24', warning: /多条消息/ },
        { app: 'TNG', title: 'Payment request', body: 'You have received a payment request for RM 50.00', warning: /尚未确认资金到账/ }
    ];
    for (let i = 0; i < cases.length; i++) await t.test(`review case ${i + 1}`, async t => {
        const f = await fixture(t); const { warning, flow, ...extra } = cases[i]; let calls = 0;
        const result = await collect(f, notice(extra), async () => { calls++; return null; });
        assert.equal(result.record.status, 'needs_review'); assert.match(result.record.warnings.join(' '), warning);
        if (flow) assert.equal(result.record.flow, flow);
        assert.equal(calls, 0); assert.equal((await f.transactions()).filter(row => row.status === 'confirmed').length, 0);
    });
});

test('wallet reloads and refunds preserve their kind and require confirmation', async t => {
    const f = await fixture(t);
    const refund = await collect(f, notice({ app: '支付宝', title: '支付宝', body: '收到退款 8.88 元' }));
    assert.equal(refund.record.flow, 'refund'); assert.equal(refund.record.status, 'needs_review');
    const reload = await collect(f, notice({ app: 'TNG', title: 'Reload successful', body: 'Reload RM 30.00 successful', idempotency_key: 'reload' }));
    assert.equal(reload.record.flow, 'transfer'); assert.equal(reload.record.status, 'needs_review');
});

test('daily summaries are skipped and combined sender prefixes still retain single transactions', async t => {
    const f = await fixture(t);
    const summary = await collect(f, notice({ body: '今日累计支出100.00元' }));
    assert.equal(summary.ignored, true); assert.equal(summary.reason, 'summary');
    const single = await collect(f, notice({ title: '微信', body: '微信支付：已支付¥18.24', idempotency_key: 'single' }));
    assert.equal(single.record.status, 'confirmed'); assert.equal(single.record.amount_minor, 1824);
    const receipt = await collect(f, notice({ body: '已支付¥12.34，点击查看本月账单汇总', idempotency_key: 'receipt-with-summary-link' }));
    assert.equal(receipt.record.status, 'confirmed'); assert.equal(receipt.record.amount_minor, 1234);
});

test('source-specific rules preserve explicit foreign currency and do not turn balances into spending', async t => {
    const f = await fixture(t);
    const foreign = await collect(f, notice({ body: '已支付SGD 12.50' }));
    assert.equal(foreign.record.currency, 'SGD'); assert.equal(foreign.record.amount_minor, 1250);
    const balance = await collect(f, notice({ body: '账户余额RM 900.00', idempotency_key: 'balance' }), async () => null);
    assert.equal(balance.record?.status === 'confirmed', false);
});

test('Alipay trailing promo amounts, dual-currency FX estimate, bill reminders, and WeChat refund/line-merchant notifications behave safely', async t => {
    const f = await fixture(t);
    let calls = 0;
    const noAI = async () => { calls++; return null; };

    const alipayPromoAmount = await collect(f, notice({
        app: '支付宝',
        title: '交易提醒',
        body: '你有一笔18.00元的支出，点击领取5元红包。',
        idempotency_key: 'alipay-promo-5'
    }), noAI);
    assert.equal(alipayPromoAmount.record.status, 'confirmed');
    assert.equal(alipayPromoAmount.record.flow, 'expense');
    assert.equal(alipayPromoAmount.record.amount_minor, 1800);
    assert.equal(alipayPromoAmount.record.currency, 'CNY');

    const alipayDualFx = await collect(f, notice({
        app: '支付宝',
        title: '付款成功',
        body: '付款成功SGD 10.00（约人民币 54.20 元）',
        idempotency_key: 'alipay-fx-approx'
    }), noAI);
    assert.equal(alipayDualFx.record.status, 'confirmed');
    assert.equal(alipayDualFx.record.amount_minor, 1000);
    assert.equal(alipayDualFx.record.currency, 'SGD');

    const alipayPayTo = await collect(f, notice({
        app: 'zfb',
        title: '付款通知',
        body: '向 瑞幸咖啡 付款 16.50 元',
        idempotency_key: 'alipay-pay-to'
    }), noAI);
    assert.equal(alipayPayTo.record.status, 'confirmed');
    assert.equal(alipayPayTo.record.merchant, '瑞幸咖啡');
    assert.equal(alipayPayTo.record.amount_minor, 1650);

    const alipayBillNotice = await collect(f, notice({
        app: '支付宝',
        title: '花呗',
        body: '花呗账单已出，本期应还1,234.56元',
        idempotency_key: 'huabei-bill-notice'
    }), noAI);
    assert.equal(alipayBillNotice.ignored, true);

    const alipayReminder = await collect(f, notice({
        app: '支付宝',
        title: '花呗',
        body: '花呗自动还款通知：将于20日扣款1,234.56元',
        idempotency_key: 'huabei-reminder'
    }), noAI);
    assert.equal(alipayReminder.record.status, 'needs_review');

    const alipayForest = await collect(f, notice({
        app: '支付宝',
        title: '蚂蚁森林',
        body: '快来领取50g能量保护罩',
        idempotency_key: 'ant-forest'
    }), noAI);
    assert.equal(alipayForest.ignored, true);

    const wechatRefund = await collect(f, notice({
        body: '已原路退回至零钱 ¥12.00',
        idempotency_key: 'wechat-refund-1'
    }), noAI);
    assert.equal(wechatRefund.record.flow, 'refund');
    assert.equal(wechatRefund.record.amount_minor, 1200);
    assert.equal(wechatRefund.record.status, 'needs_review');

    const wechatLineMerchant = await collect(f, notice({
        title: '[微信支付]',
        body: '已支付¥28.00\n收款方：麦当劳',
        idempotency_key: 'wechat-line-merchant'
    }), noAI);
    assert.equal(wechatLineMerchant.record.status, 'confirmed');
    assert.equal(wechatLineMerchant.record.merchant, '麦当劳');
    assert.equal(wechatLineMerchant.record.amount_minor, 2800);
    assert.equal(calls, 0);
});
