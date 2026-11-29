const test = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3').verbose();
const { deconstructTransaction, guessCategorySmart, parseStatementBuffer } = require('../src/services/finance-parser');
const { createFinanceService } = require('../src/services/finance');

test('deconstructTransaction: Meituan & Dianping orders extracts real merchant and category', () => {
    const raw1 = {
        merchant: '美团平台商户',
        product_desc: '胖哥俩肉蟹煲-大众点评App-26102511100300001302642342509008',
        flow: 'expense'
    };
    const res1 = deconstructTransaction(raw1);
    assert.equal(res1.merchant, '胖哥俩肉蟹煲');
    assert.equal(res1.category, '吃饭');
    assert.equal(res1.product_desc, '大众点评App消费');

    const raw2 = {
        merchant: '美团平台商户',
        product_desc: '春桃奶奶·江西小馆-大众点评App-26102411100300001302554711348008',
        flow: 'expense'
    };
    const res2 = deconstructTransaction(raw2);
    assert.equal(res2.merchant, '春桃奶奶·江西小馆');
    assert.equal(res2.category, '吃饭');
});

test('deconstructTransaction: barcode retail, hotel deposit and KFC machine code cleanup', () => {
    // Convenience store
    const hotmaxx = deconstructTransaction({
        merchant: 'HOT MAXX',
        product_desc: '上海宝山巴黎春天百货-条码支付',
        flow: 'expense'
    });
    assert.equal(hotmaxx.merchant, 'HOT MAXX');
    assert.equal(hotmaxx.product_desc, '上海宝山巴黎春天百货-条码支付');
    assert.equal(hotmaxx.category, '日用');

    // Hotel freeze / deposit
    const hotel = deconstructTransaction({
        merchant: '泊悦安邸酒店',
        product_desc: '528_薛皓--冻结',
        flow: 'expense'
    });
    assert.equal(hotel.merchant, '泊悦安邸酒店');
    assert.equal(hotel.product_desc, '528房 (预授权押金)');
    assert.equal(hotel.category, '住宿');

    // KFC machine code
    const kfc = deconstructTransaction({
        merchant: '肯德基',
        product_desc: 'KFC_PRE_PLUSWX10012689581977263541',
        flow: 'expense'
    });
    assert.equal(kfc.merchant, '肯德基');
    assert.equal(kfc.product_desc, '肯德基点餐');
    assert.equal(kfc.category, '吃饭');
});

test('deconstructTransaction: metro transit route & wealth earnings', () => {
    const metro = deconstructTransaction({
        merchant: '上海地铁',
        product_desc: '虹桥火车站 - 上海西站',
        flow: 'expense'
    });
    assert.equal(metro.merchant, '上海地铁');
    assert.equal(metro.product_desc, '虹桥火车站 ➔ 上海西站');
    assert.equal(metro.category, '交通');

    const wealth = deconstructTransaction({
        merchant: '华夏薪金宝',
        product_desc: '余额宝-2026.10.28-收益发放',
        flow: 'income'
    });
    assert.equal(wealth.merchant, '余额宝 (华夏薪金宝)');
    assert.equal(wealth.product_desc, '收益发放');
    assert.equal(wealth.category, '理财');
});

test('recleanTransactions: retroactively cleans historical ledger records', async () => {
    const db = new sqlite3.Database(':memory:');
    const finance = createFinanceService(db);
    await finance.ready;

    // Seed historical uncleaned records directly into DB as if they were imported prior to this upgrade
    await new Promise((resolve, reject) => {
        db.run(
            "INSERT INTO money_records (id, amount, amount_minor, currency, date, flow, merchant, product_desc, category, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                'test-1', 128.5, 12850, 'CNY', '2026-10-25', 'expense', '美团平台商户', '胖哥俩肉蟹煲-大众点评App-26102511100300001302642342509008', '未分类', 'confirmed',
                'test-2', 200, 20000, 'CNY', '2026-10-26', 'expense', '泊悦安邸酒店', '528_薛皓--冻结', '未分类', 'confirmed'
            ],
            err => err ? reject(err) : resolve()
        );
    });

    const recleanRes = await finance.recleanTransactions();
    assert.equal(recleanRes.total, 2);
    assert.equal(recleanRes.updated, 2);

    const records = await finance.transactions();
    const crab = records.find(r => r.amount === 128.5);
    assert.equal(crab.merchant, '胖哥俩肉蟹煲');
    assert.equal(crab.category, '吃饭');

    const hotel = records.find(r => r.amount === 200.0);
    assert.equal(hotel.category, '住宿');
    assert.equal(hotel.product_desc, '528房 (预授权押金)');
});

test('recleanTransactions: skips records that were manually edited by the user', async () => {
    const db = new sqlite3.Database(':memory:');
    const finance = createFinanceService(db);
    await finance.ready;

    await new Promise((resolve, reject) => {
        db.run(
            "INSERT INTO money_records (id, amount, amount_minor, currency, date, flow, merchant, product_desc, category, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ['manual-edit-1', 50, 5000, 'CNY', '2026-10-27', 'expense', '美团平台商户', '胖哥俩肉蟹煲-大众点评App', '未分类', 'confirmed'],
            err => err ? reject(err) : resolve()
        );
    });

    // User manually edits this record via save()
    await finance.save({
        id: 'manual-edit-1',
        amount: 50,
        currency: 'CNY',
        date: '2026-10-27',
        flow: 'expense',
        merchant: '朋友聚餐AA',
        category: '娱乐',
        status: 'confirmed'
    });

    const recleanRes = await finance.recleanTransactions();
    assert.equal(recleanRes.total, 0);
    assert.equal(recleanRes.updated, 0);
    assert.equal(recleanRes.skipped_manual, 1);

    const records = await finance.transactions();
    const row = records.find(r => r.id === 'manual-edit-1');
    assert.equal(row.merchant, '朋友聚餐AA');
    assert.equal(row.category, '娱乐');
});
