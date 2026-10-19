const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.ATOM_DB_PATH = ':memory:';
process.env.FINANCE_INGEST_TOKEN = 'local-test-only-token';
const finance = require('../src/services/finance-store');
const { db } = require('../src/config/db');
let server, origin;
let notificationRequestAI = async () => null;
before(async () => {
  await finance.ready;
  const app = express(); app.use(express.json());
  app.use('/api', require('../src/routes/finance'));
  app.use('/api/shortcut', require('../src/routes/shortcut').createShortcutRouter(finance, { requestAI: (...args) => notificationRequestAI(...args) }));
  app.use('/api', require('../src/routes/voice'));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); await new Promise(resolve => db.close(resolve)); });
async function request(path, body, headers = {}) {
  const response = await fetch(origin + path, { method: body == null ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...headers }, ...(body == null ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
test('browser API persists account, preferences and SGD transaction; legacy partial edit retains currency', async () => {
  const account = await request('/api/finance/accounts', { name: 'Singapore bank', currency: 'SGD', kind: 'bank' });
  assert.equal(account.status, 200);
  await request('/api/finance/preferences', { default_currency: 'SGD', budgets: { SGD: '500' } });
  const result = await request('/api/finance/transactions', { account_id: account.data.id, currency: 'SGD', amount: '12.50', merchant: 'FairPrice', date: '2026-10-15' });
  assert.equal(result.status, 200); assert.equal(result.data.record.amount_minor, 1250);
  const edited = await request('/api/money_records', { id: result.data.record.id, note: 'updated note' });
  assert.equal(edited.status, 200); assert.equal(edited.data.record.currency, 'SGD'); assert.equal(edited.data.record.amount_minor, 1250);
  const summary = (await request('/api/finance/bootstrap')).data;
  assert.equal(summary.preferences.budgets.SGD, 50000);
  assert.equal(summary.accounts[0].balance_minor, null); assert.equal(summary.accounts[0].recorded_change_minor, -1250);
});
test('phone ingestion requires a token and retry key prevents duplicate creation', async () => {
  const body = { amount: '2.50', currency: 'SGD', merchant: 'Bus', date: '2026-10-15' };
  assert.equal((await request('/api/shortcut/bill', body)).status, 401);
  const headers = { Authorization: 'Bearer local-test-only-token', 'Idempotency-Key': 'real-payment-one' };
  const first = await request('/api/shortcut/bill', body, headers);
  const second = await request('/api/shortcut/bill', body, headers);
  assert.equal(first.status, 200); assert.equal(second.data.duplicate, true);
  assert.equal(first.data.record.id, second.data.record.id);
  const draft = await request('/api/shortcut/bill', { text: 'OCBC balance SGD 900.00' }, headers);
  // A retry key represents one real transaction, so a second payload with that key still returns the first.
  assert.equal(draft.data.duplicate, true);
  const uncertain = await request('/api/shortcut/bill', { text: 'OCBC balance SGD 900.00' }, { Authorization: headers.Authorization, 'Idempotency-Key': 'new-uncertain' });
  assert.equal(uncertain.data.record.status, 'needs_review'); assert.equal(uncertain.data.record.amount_minor, null);
});
test('CSV preview and commit are separate; repeated file import does not create rows', async () => {
  const body = { csv: 'Date,Description,Amount,Currency\n15/10/2026,Cafe HTTP,7.50,SGD', positive_flow: 'expense' };
  const before = (await request('/api/money_records')).data.length;
  const preview = await request('/api/finance/import/preview', body);
  assert.equal(preview.status, 200); assert.equal((await request('/api/money_records')).data.length, before);
  const commit = await request('/api/finance/import/commit', { rows: preview.data.rows });
  assert.equal(commit.data.inserted, 1);
  const repeat = await request('/api/finance/import/commit', { rows: preview.data.rows });
  assert.equal(repeat.data.duplicates, 1);
});
test('voice confirmation uses the same multi-currency finance service without calling AI', async () => {
  const result = await request('/api/voice_commit', { data: { money_records: [{ amount: '8.25', currency: 'MYR', merchant: 'Voice merchant', date: '2026-10-15', flow: '支出' }] } });
  assert.equal(result.status, 200); assert.equal(result.data.stats.money_records, 1);
  const row = (await request('/api/money_records')).data.find(r => r.merchant === 'Voice merchant');
  assert.equal(row.currency, 'MYR'); assert.equal(row.amount_minor, 825);
});

test('phone notification endpoint posts, retries and ignores noise before data reaches the ledger', async () => {
  const headers = { Authorization: 'Bearer local-test-only-token', 'Idempotency-Key': 'http-notification-one' };
  const body = { source: 'notification', app: '微信', title: '微信支付', body: '已支付¥18.60', received_at: '2026-10-16T08:12:00+08:00' };
  assert.equal((await request('/api/shortcut/bill', body)).status, 401);
  const first = await request('/api/shortcut/bill', body, headers);
  assert.equal(first.status, 200); assert.equal(first.data.action, 'recorded');
  assert.equal(first.data.record.amount_minor, 1860); assert.equal(first.data.record.source_app, '微信');
  assert.equal((await request('/api/shortcut/bill', body, headers)).data.action, 'duplicate');
  const before = (await request('/api/money_records')).data.length;
  const ignored = await request('/api/shortcut/bill', { ...body, title: '安全提醒', body: '支付验证码123456，金额18.60元' }, { ...headers, 'Idempotency-Key': 'http-notification-otp' });
  assert.equal(ignored.data.ignored, true); assert.equal(ignored.data.record, null);
  assert.equal((await request('/api/money_records')).data.length, before);
  const invalid = await request('/api/shortcut/bill', { ...body, received_at: '' }, { ...headers, 'Idempotency-Key': 'http-notification-invalid' });
  assert.equal(invalid.status, 400);
});

test('phone endpoint falls back to AI once for unknown notices, persists its parser label and keeps model errors as drafts', async () => {
  let calls = 0;
  notificationRequestAI = async () => {
    calls++;
    return { is_transaction: true, status: 'completed', flow: 'expense', amount: '27.80', amount_text: 'Debit booked: SGD 27.80', currency: 'SGD', currency_text: 'SGD', merchant: 'KOPITIAM', category: '吃饭', transaction_text: 'Debit booked: SGD 27.80' };
  };
  const headers = { Authorization: 'Bearer local-test-only-token', 'Idempotency-Key': 'http-ai-notification-one' };
  const body = { source: 'notification', app: 'Bank', title: 'Account activity', body: 'Debit booked: SGD 27.80\nCounterparty: KOPITIAM', received_at: '2026-10-16T09:00:00+08:00' };
  const first = await request('/api/shortcut/bill', body, headers);
  assert.equal(first.status, 200); assert.equal(first.data.action, 'recorded'); assert.equal(first.data.parser, 'deepseek');
  const retry = await request('/api/shortcut/bill', body, headers);
  assert.equal(retry.data.action, 'duplicate'); assert.equal(calls, 1);
  const stored = (await request('/api/money_records')).data.find(row => row.id === first.data.record.id);
  assert.equal(stored.parse_method, 'deepseek'); assert.equal(stored.amount_minor, 2780);
  notificationRequestAI = async () => { throw new Error('model timeout'); };
  const failed = await request('/api/shortcut/bill', { ...body, body: 'Debit booked: SGD 29.80' }, { ...headers, 'Idempotency-Key': 'http-ai-notification-timeout' });
  assert.equal(failed.status, 200); assert.equal(failed.data.action, 'needs_review'); assert.equal(failed.data.record.status, 'needs_review');
  notificationRequestAI = async () => null;
});
