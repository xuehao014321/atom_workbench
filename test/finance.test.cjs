const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
process.env.ATOM_DB_PATH = ':memory:';
const { createFinanceService } = require('../src/services/finance');
const { toMinor, parseBillText, csvCandidates, parseCSV } = require('../src/services/finance-parser');
async function fixture(t) {
  const db = new sqlite3.Database(':memory:');
  t.after(() => new Promise(resolve => db.close(resolve)));
  const finance = createFinanceService(db); await finance.ready; return { db, finance };
}
const purchase = (extra = {}) => ({ amount: '12.50', currency: 'SGD', flow: 'expense', date: '2026-10-15', merchant: 'FairPrice', category: '日用', ...extra });

test('integer money rejects negative, imprecise and unsafe amounts', () => {
  assert.equal(toMinor('0.10', 'SGD') + toMinor('0.20', 'SGD'), 30);
  assert.equal(toMinor('1,234.56', 'MYR'), 123456);
  assert.equal(toMinor('100', 'JPY'), 100);
  for (const value of ['12xyz', '-1', '1.005', 'Infinity', '99999999999999999']) assert.throws(() => toMinor(value, 'SGD'));
  assert.throws(() => toMinor('1.50', 'JPY'));
});
test('bank text distinguishes payment from balance and card digits', () => {
  const row = parseBillText('DBS: You paid SGD 12.50 to FairPrice on 15/10/2026. Ref: ABC12345. Available balance SGD 2,000.00. Card 1234');
  assert.equal(row.amount, '12.50'); assert.equal(row.currency, 'SGD'); assert.equal(row.merchant, 'FairPrice');
  assert.equal(row.external_id, 'ABC12345'); assert.equal(row.date, '2026-10-15'); assert.equal(row.status, 'confirmed');
  assert.equal(parseBillText('OCBC balance SGD 900.00 Card 1234').amount, null);
  assert.equal(parseBillText('验证码 123456，订单号 987654321').amount, null);
});
test('ambiguous currency, multiple amounts and failed payments are never silently posted', () => {
  // Owner is Singapore-based: a bare "$" defaults to SGD; known USD SaaS merchants stay USD.
  const bare = parseBillText('Paid $12.50 at Cafe on 15/10/2026');
  assert.equal(bare.currency, 'SGD'); assert.equal(bare.status, 'confirmed');
  assert.equal(parseBillText('Paid $20.00 to OpenAI on 15/10/2026').currency, 'USD');
  assert.equal(parseBillText('SGD 10.00\nSGD 20.00').status, 'needs_review');
  assert.equal(parseBillText('TNG Payment failed RM 15.00').status, 'excluded');
  assert.equal(parseBillText('Paid RM 15.00 at Cafe on 15/10/2026').currency, 'MYR');
});
test('CSV handles BOM, statement preambles, quoted commas/newlines and repeat headers', () => {
  const csv = '\uFEFFAccount statement\r\nDate,Description,Debit Amount,Credit Amount,Currency,Reference\r\n15/10/2026,"Cafe, Singapore",12.50,0.00,SGD,TX001\r\n16/10/2026,"Salary\nOctober",0.00,2000.00,SGD,TX002\r\nDate,Description,Debit Amount,Credit Amount,Currency,Reference';
  const result = csvCandidates(csv);
  assert.equal(result.rows.length, 2); assert.equal(result.rows[0].merchant, 'Cafe, Singapore');
  assert.equal(result.rows[1].flow, 'income'); assert.equal(result.rows[1].amount, '2000');
  assert.equal(result.rows[1].date, '2026-10-16');
  assert.throws(() => parseCSV('Date,Description\n"unclosed'), /引号/);
});
test('CSV requires explicit sign convention when positive amount direction is unknown', () => {
  const csv = 'Date,Description,Amount\n15/10/2026,Cafe,12.50';
  assert.equal(csvCandidates(csv, { currency: 'SGD' }).rows[0].status, 'needs_review');
  assert.equal(csvCandidates(csv, { currency: 'SGD', positive_flow: 'expense' }).rows[0].status, 'confirmed');
});

test('unknown CSV columns can be mapped after a read-only first preview', () => {
  const csv = 'Booked,Counterparty,Local value\n15/10/2026,Cafe,12.50';
  const initial = csvCandidates(csv);
  assert.equal(initial.mapping_required, true); assert.equal(initial.rows.length, 0);
  const mapped = csvCandidates(csv, { currency: 'SGD', positive_flow: 'expense', mapping: { date: 0, merchant: 1, amount: 2 } });
  assert.equal(mapped.rows[0].amount, '12.5'); assert.equal(mapped.rows[0].status, 'confirmed');
  const debit = csvCandidates('Date,Description,Debit (SGD)\n15/10/2026,Cafe,3.20');
  assert.equal(debit.rows[0].currency, 'SGD'); assert.equal(debit.rows[0].status, 'confirmed');
});
test('historical rows migrate as CNY and repeated initialization preserves amounts', async t => {
  const db = new sqlite3.Database(':memory:'); t.after(() => new Promise(resolve => db.close(resolve)));
  await new Promise((resolve, reject) => db.exec("CREATE TABLE money_records (id TEXT PRIMARY KEY, flow TEXT, amount REAL, category TEXT, date TEXT, note TEXT, created_at TEXT); INSERT INTO money_records VALUES ('legacy','expense',12.34,'吃饭','2026-10-14','旧账','2026-10-14')", e => e ? reject(e) : resolve()));
  const service = createFinanceService(db); await service.ready;
  assert.equal((await service.transactions())[0].amount_minor, 1234);
  assert.equal((await service.transactions())[0].currency, 'CNY');
  await createFinanceService(db).ready;
  assert.equal((await service.transactions()).length, 1);
});
test('accounts, cross-currency transfers and refunds have correct integer balances', async t => {
  const { finance: f } = await fixture(t);
  const sg = await f.saveAccount({ name: 'SG bank', currency: 'SGD', opening_balance: '100' });
  const my = await f.saveAccount({ name: 'TNG', currency: 'MYR' });
  const original = (await f.save(purchase({ account_id: sg.id }))).record;
  await f.save(purchase({ flow: 'refund', amount: '2.50', account_id: sg.id, refund_of: original.id }));
  await f.save(purchase({ flow: 'transfer', amount: '20', account_id: sg.id, transfer_account_id: my.id, destination_amount: '66' }));
  const accounts = await f.accounts();
  assert.equal(accounts.find(a => a.id === sg.id).balance_minor, 7000);
  assert.equal(accounts.find(a => a.id === my.id).balance_minor, null);
  assert.equal(accounts.find(a => a.id === my.id).recorded_change_minor, 6600);
  await assert.rejects(f.save(purchase({ currency: 'MYR', account_id: sg.id })), /币种/);
  await assert.rejects(f.save(purchase({ flow: 'transfer', account_id: sg.id, transfer_account_id: sg.id })), /不同/);
  await assert.rejects(f.saveAccount({ ...sg, currency: 'MYR' }), /不能改币种/);
});
test('refunds cannot exceed original and original cannot be deleted under linked refunds', async t => {
  const { finance: f } = await fixture(t);
  const original = (await f.save(purchase())).record;
  await f.save(purchase({ flow: 'refund', refund_of: original.id, amount: '5' }));
  await assert.rejects(f.save(purchase({ flow: 'refund', refund_of: original.id, amount: '8' })), /不能超过/);
  await assert.rejects(f.remove(original.id), /退款/);
  await assert.rejects(f.save({ id: original.id, amount: '4' }), /关联退款/);
});
test('exact imports are idempotent, including after deletion', async t => {
  const { finance: f } = await fixture(t);
  const row = purchase({ external_id: 'BANK-TX-001', source: 'statement' });
  const first = await f.ingest([row]); assert.equal(first.inserted, 1);
  assert.equal((await f.ingest([row])).duplicates, 1);
  await f.remove(first.results[0].record.id);
  assert.equal((await f.ingest([row])).duplicates, 1); assert.equal((await f.transactions()).length, 0);
});
test('identical coffees are flagged rather than discarded, and merge keeps import identity', async t => {
  const { finance: f } = await fixture(t);
  const original = (await f.save(purchase())).record;
  const draft = (await f.ingest([purchase({ external_id: 'CSV-REF-001', source: 'statement' })])).results[0].record;
  assert.equal(draft.status, 'needs_review'); assert.equal(draft.duplicate_of, original.id);
  assert.equal((await f.transactions()).length, 2);
  await f.merge(draft.id, original.id);
  assert.equal((await f.transactions()).length, 1);
  assert.equal((await f.ingest([purchase({ external_id: 'CSV-REF-001' })])).duplicates, 1);
});
test('batch rollback prevents partial import when any row is invalid', async t => {
  const { finance: f } = await fixture(t);
  await assert.rejects(f.ingest([purchase({ external_id: 'OK-1' }), purchase({ amount: '-7', external_id: 'BAD-1' })]));
  assert.equal((await f.transactions()).length, 0);
  assert.equal((await f.ingest([purchase({ external_id: 'OK-1' })])).inserted, 1);
});
test('empty OCR can be retained as a draft and merchant corrections become reusable rules', async t => {
  const { finance: f } = await fixture(t);
  const draft = (await f.preview({ text: '商户名称：本地餐厅\n15/10/2026' })).rows[0];
  const saved = (await f.ingest([draft])).results[0].record;
  assert.equal(saved.status, 'needs_review'); assert.equal(saved.amount_minor, null);
  await f.save({ id: saved.id, amount: '8.50', currency: 'SGD', category: '吃饭', remember_merchant: true, status: 'confirmed' });
  const next = (await f.preview({ text: '商户名称：本地餐厅\n支付 SGD 10.00\n2026-10-16' })).rows[0];
  assert.equal(next.category, '吃饭');
});
test('bank pending transaction can settle once using the same bank reference', async t => {
  const { finance: f } = await fixture(t);
  await f.ingest([purchase({ external_id: 'AUTH001', status: 'pending' })]);
  const posted = await f.ingest([purchase({ external_id: 'AUTH001', status: 'confirmed', date: '2026-10-16' })]);
  assert.equal(posted.updated, 1); assert.equal((await f.transactions()).length, 1);
  assert.equal((await f.transactions())[0].status, 'confirmed');
});

test('settlement preview allows an update and changed amounts require review', async t => {
  const { finance: f } = await fixture(t);
  await f.ingest([purchase({ external_id: 'AUTH002', status: 'pending' })]);
  const preview = await f.preview({ text: 'You paid SGD 15.00 to Coffee on 15/10/2026. Ref: AUTH002' });
  assert.equal(preview.rows[0].updatable, true);
  const settled = await f.ingest([purchase({ external_id: 'AUTH002', amount: '15.00', status: 'confirmed' })]);
  assert.equal(settled.updated, 1);
  assert.equal(settled.results[0].record.status, 'needs_review');
  assert.equal(settled.results[0].record.amount_minor, 1500);
  assert.equal((await f.transactions()).length, 1);
});

test('changing original currency requires a newly confirmed original amount', async t => {
  const { finance: f } = await fixture(t);
  const saved = (await f.save(purchase({ original_currency: 'MYR', original_amount: '40' }))).record;
  await assert.rejects(f.save({ id: saved.id, original_currency: 'JPY' }), /原始金额/);
  const edited = (await f.save({ id: saved.id, original_currency: 'JPY', original_amount: '4000' })).record;
  assert.equal(edited.original_amount_minor, 4000);
});

test('negative headline amount and payment screens with QR/refund/posted labels parse as expense, not income or refund', () => {
  const ocr1 = `微信支付凭证
-280.00
当前状态：支付成功
收款方：重庆某某网络科技有限公司
收款方备注：二维码收款
商品：火锅套餐
支付时间：2026-11-11 19:46:26
交易单号：45000005352026111133963060
申请退款`;
  const row1 = parseBillText(ocr1, { source: 'ocr' });
  assert.equal(row1.amount, '280.00');
  assert.equal(row1.currency, 'CNY');
  assert.equal(row1.flow, 'expense');
  assert.equal(row1.merchant, '重庆某某网络科技有限公司');
  assert.equal(row1.status, 'confirmed');

  const ocr2 = `支付宝账单详情
-280.00
付款成功
对方已收钱
商家名称：知味观
创建时间：2026-11-12 10:15:00
入账状态：已入账
退款/售后`;
  const row2 = parseBillText(ocr2, { source: 'ocr' });
  assert.equal(row2.amount, '280.00');
  assert.equal(row2.currency, 'CNY');
  assert.equal(row2.flow, 'expense');
  assert.equal(row2.merchant, '知味观');
  assert.equal(row2.status, 'confirmed');
});
