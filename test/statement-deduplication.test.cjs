const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const fs = require('node:fs');
const path = require('node:path');
process.env.ATOM_DB_PATH = ':memory:';

const { createFinanceService } = require('../src/services/finance');
const { csvCandidates, parseStatementBuffer } = require('../src/services/finance-parser');

async function fixture(t) {
  const db = new sqlite3.Database(':memory:');
  t.after(() => new Promise(resolve => db.close(resolve)));
  const finance = createFinanceService(db);
  await finance.ready;
  return { db, finance };
}

test('Alipay bill parsing: recognizes header preamble, maps fields, cleans tab characters and normalizes categories', () => {
  const alipayCSV = `------------------------------------------------------------------------------------
支付宝交易明细查询
账号: 13301615880
起始时间: [2026-09-29 00:00:00]    终止时间: [2026-10-29 23:59:59]
------------------------支付宝（中国）网络技术有限公司  电子客户回单------------------------
交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,
2026-10-25 15:13:36,交通出行,高德打车,aut***@autonavi.com,高德打车订单,支出,27.08,余额宝,交易成功,2026102523001462361440463807\t,0001N202610250000000018064910727\t,,
2026-10-28 14:36:04,退款,何***5,132******60,退款-质润洗发水,不计收支,67.00,余额宝,退款成功,2026102323001162361428563179\t,T200P3317155788005012967\t,,
2026-10-28 14:30:33,投资理财,余额宝,dux***@chinaamc.com,余额宝-转出到余额,不计收支,2000.00,,等待付款,20261028019130100010360049591511\t,LC20261028143033\t,,
`;

  const parsed = csvCandidates(alipayCSV);
  assert.equal(parsed.rows.length, 3);

  // Row 1: Normal expense
  const r1 = parsed.rows[0];
  assert.equal(r1.date, '2026-10-25');
  assert.equal(r1.amount, '27.08');
  assert.equal(r1.merchant, '高德打车');
  assert.equal(r1.flow, 'expense');
  assert.equal(r1.category, '交通');
  assert.equal(r1.payment_method, '余额宝');
  assert.equal(r1.order_status, '交易成功');
  assert.equal(r1.external_id, '2026102523001462361440463807');
  assert.equal(r1.merchant_order_id, '0001N202610250000000018064910727');
  assert.equal(r1.status, 'confirmed');

  // Row 2: Refund
  const r2 = parsed.rows[1];
  assert.equal(r2.flow, 'refund');
  assert.equal(r2.amount, '67');
  assert.equal(r2.external_id, '2026102323001162361428563179');

  // Row 3: Pending/Waiting payment is excluded from spending
  const r3 = parsed.rows[2];
  assert.equal(r3.status, 'excluded');
  assert.equal(r3.flow, 'transfer');
});

test('WeChat Pay statement parsing: maps columns, trims tabs, extracts discounts and identifies neutral transfers', () => {
  const wechatCSV = `----------------------微信支付账单明细--------------------
微信支付流水
总笔数: 3
------------------------------------------------------------------------------------
交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-10-29 20:54:09,商户消费,HOT MAXX,上海宝山巴黎春天百货-条码支付,支出,¥7.80,零钱,支付成功,4200003144202610299004764486\t,11261029205407014941\t,已优惠¥2.00
2026-10-25 18:22:10,转账,陈天宇 (Aimer大法好),/,支出,¥50.00,招商银行信用卡(1234),对方已收钱,4200003144202610250001112233\t,11261025182210001122\t,/
2026-10-24 10:15:00,零钱提现,中国建设银行,提现到银行卡,中性交易,¥100.00,零钱,提现已到账,4200003144202610249988776655\t,11261024101500998877\t,/
`;

  const parsed = csvCandidates(wechatCSV);
  assert.equal(parsed.rows.length, 3);

  const r1 = parsed.rows[0];
  assert.equal(r1.date, '2026-10-29');
  assert.equal(r1.amount, '7.8');
  assert.equal(r1.merchant, 'HOT MAXX');
  assert.equal(r1.product_desc, '上海宝山巴黎春天百货-条码支付');
  assert.equal(r1.flow, 'expense');
  assert.equal(r1.category, '日用');
  assert.equal(r1.payment_method, '零钱');
  assert.equal(r1.discount_info, '2.00');
  assert.equal(r1.external_id, '4200003144202610299004764486');
  assert.equal(r1.status, 'confirmed');

  const r3 = parsed.rows[2];
  assert.equal(r3.flow, 'transfer');
  assert.equal(r3.category, '账户转账');
});

test('Hard Deduplication: repeated import of same statement row is 100% idempotent via external_id', async t => {
  const { finance: f } = await fixture(t);
  const row = {
    amount: '7.80',
    currency: 'CNY',
    flow: 'expense',
    date: '2026-10-29',
    merchant: 'HOT MAXX',
    external_id: '4200003144202610299004764486',
    source: 'statement',
    source_app: 'wechat'
  };

  const first = await f.ingest([row]);
  assert.equal(first.inserted, 1);
  assert.equal(first.duplicates, 0);

  // Ingesting the exact same record again (even if external_id has trailing tab)
  const second = await f.ingest([{ ...row, external_id: '4200003144202610299004764486\t' }]);
  assert.equal(second.inserted, 0);
  assert.equal(second.duplicates, 1);

  // DB contains strictly 1 record
  const records = await f.transactions();
  assert.equal(records.length, 1);
  assert.equal(records[0].external_id, '4200003144202610299004764486');
});

test('Cross-channel Soft Deduplication: iOS notification vs Statement Import intelligently flags and merges', async t => {
  const { finance: f } = await fixture(t);

  // 1. Phone automation / iOS Shortcut creates a notification record in real-time
  // Notifications do NOT have internal 28-digit external_id
  const notificationRow = {
    amount: '7.80',
    currency: 'CNY',
    flow: 'expense',
    date: '2026-10-29',
    merchant: 'HOT MAXX',
    source: 'notification',
    source_app: '微信支付',
    status: 'confirmed'
  };
  const notifyResult = await f.ingest([notificationRow]);
  assert.equal(notifyResult.inserted, 1);
  const initialRecords = await f.transactions();
  assert.equal(initialRecords.length, 1);
  const notifId = initialRecords[0].id;
  assert.equal(initialRecords[0].external_id, '');

  // 2. Later, monthly official statement is imported with full details (external_id, payment_method, product_desc)
  const statementRow = {
    amount: '7.80',
    currency: 'CNY',
    flow: 'expense',
    date: '2026-10-29',
    merchant: 'HOT MAXX',
    external_id: '4200003144202610299004764486',
    payment_method: '零钱',
    product_desc: '上海宝山巴黎春天百货-条码支付',
    discount_info: '2.00',
    source: 'statement',
    source_app: 'wechat'
  };

  const importResult = await f.ingest([statementRow]);
  // Flagged as duplicate candidate of notification record, status set to needs_review
  assert.equal(importResult.inserted, 1);
  const statementRecord = importResult.results[0].record;
  assert.equal(statementRecord.status, 'needs_review');
  assert.equal(statementRecord.duplicate_of, notifId);

  // 3. Merging statement into the original notification record transfers rich metadata and soft-deletes duplicate
  await f.merge(statementRecord.id, notifId);

  const finalRecords = await f.transactions();
  assert.equal(finalRecords.length, 1);
  assert.equal(finalRecords[0].id, notifId);
  assert.equal(finalRecords[0].external_id, '4200003144202610299004764486');
  assert.equal(finalRecords[0].payment_method, '零钱');
  assert.equal(finalRecords[0].product_desc, '上海宝山巴黎春天百货-条码支付');
  assert.equal(finalRecords[0].discount_info, '2.00');
  assert.equal(finalRecords[0].status, 'confirmed');

  // Re-importing statement row now matches via external_id import key directly as duplicate!
  const third = await f.ingest([statementRow]);
  assert.equal(third.duplicates, 1);
});

test('Real files on disk: parses actual Alipay CSV (GBK) and WeChat Pay XLSX accurately', async t => {
  const { finance } = await fixture(t);
  const alipayPath = 'd:\\Desktop\\支付宝交易明细(20260929-20261029).csv';
  const wechatPath = 'C:\\Users\\Administrator\\.gemini\\antigravity\\brain\\401b6165-503d-4ab6-a926-32e664e5b7d4\\.user_uploaded\\media_1793326181295_392d2eee.xlsx';

  if (fs.existsSync(alipayPath)) {
    const alipayBuf = fs.readFileSync(alipayPath);
    const parsedAlipay = parseStatementBuffer(alipayBuf);
    assert.ok(parsedAlipay.rows.length > 50, 'Alipay rows parsed');
    // Check one of the expense rows
    const bike = parsedAlipay.rows.find(r => r.merchant === '哈啰出行');
    assert.ok(bike, 'Found Haluo bike row');
    assert.equal(bike.flow, 'expense');
    assert.equal(bike.category, '交通');
    assert.ok(bike.external_id.startsWith('20261025'));
    assert.equal(bike.external_id.includes('\t'), false, 'Trailing tab stripped');

    // Ingest all rows (which contains neutral/transfer/withdraw records like 提现-实时提现)
    const ingestRes = await finance.ingest(parsedAlipay.rows.slice(0, 100));
    assert.ok(ingestRes.inserted > 0, 'Alipay rows ingested without throwing on transfer records');
  }

  if (fs.existsSync(wechatPath)) {
    const wechatBuf = fs.readFileSync(wechatPath);
    const parsedWechat = parseStatementBuffer(wechatBuf);
    assert.ok(parsedWechat.rows.length >= 40, 'WeChat rows parsed from XLSX');
    const hotmaxx = parsedWechat.rows.find(r => r.merchant === 'HOT MAXX');
    assert.ok(hotmaxx, 'Found HOT MAXX row');
    assert.equal(hotmaxx.amount, '7.8');
    assert.equal(hotmaxx.flow, 'expense');
    assert.equal(hotmaxx.category, '日用');
    assert.equal(hotmaxx.payment_method, '零钱');
    assert.equal(hotmaxx.order_status, '支付成功');
    assert.ok(hotmaxx.external_id.startsWith('4200003144'));
    assert.equal(hotmaxx.external_id.includes('\t'), false, 'Trailing tab stripped');

    // Test preview with Base64 XLSX input (upload from web browser)
    const base64Preview = await finance.preview({ buffer: wechatBuf.toString('base64') });
    assert.ok(base64Preview.rows.length >= 40, 'Previewed from base64 buffer');
    const ingestWx = await finance.ingest(base64Preview.rows);
    assert.ok(ingestWx.inserted > 0, 'WeChat xlsx rows ingested into ledger');
  }
});

