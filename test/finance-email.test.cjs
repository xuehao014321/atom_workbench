const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
process.env.ATOM_DB_PATH = ':memory:';

const { createFinanceService } = require('../src/services/finance');
const { extractPasswordFromText } = require('../src/services/finance-email');
const { BlobWriter, TextReader, ZipWriter } = require('@zip.js/zip.js');

async function fixture(t) {
  const db = new sqlite3.Database(':memory:');
  t.after(() => new Promise(resolve => db.close(resolve)));
  const finance = createFinanceService(db);
  await finance.ready;
  return { db, finance };
}

async function createTestZip(filename, content, password = null) {
  const zipWriter = new ZipWriter(new BlobWriter('application/zip'), { password: password || undefined });
  await zipWriter.add(filename, new TextReader(content));
  const blob = await zipWriter.close();
  const arrayBuffer = await blob.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

test('extractPasswordFromText recognizes various email subjects and body formats', () => {
  assert.equal(extractPasswordFromText('alipay解压密码123456'), '123456');
  assert.equal(extractPasswordFromText('wechatpay解压密码654321'), '654321');
  assert.equal(extractPasswordFromText('【微信支付】账单流水文件 解压码：889900'), '889900');
  assert.equal(extractPasswordFromText('您的支付宝交易明细解压密码为 998877 请查收'), '998877');
  assert.equal(extractPasswordFromText('普通邮件无相关信息'), null);
});

test('finance-email config: defaults to empty (or env) without hardcoded email and supports updates', async t => {
  const { finance: f } = await fixture(t);
  const config = await f.email.getConfig();
  assert.equal(config.email, '');
  assert.equal(config.host, 'imap.gmail.com');
  assert.equal(config.port, 993);
  assert.equal(config.has_password, false);

  const updated = await f.email.updateConfig({ email: 'bills@example.com', app_password: 'abcd efgh ijkl mnop' });
  assert.equal(updated.has_password, true);
  assert.equal(updated.email, 'bills@example.com');
});

test('finance-email attachment processing: extracts zip with password and ingests into ledger', async t => {
  const { finance: f } = await fixture(t);

  const csvContent = `交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,
2026-10-25 15:13:36,交通出行,高德打车,aut***@autonavi.com,高德打车订单,支出,27.08,余额宝,交易成功,2026102523001462361440463807\t,0001N202610250000000018064910727\t,,
`;
  const zipBuffer = await createTestZip('alipay_record.csv', csvContent, 'SecretPass123');

  // Attempting without password throws error
  await assert.rejects(
    f.email.processAttachmentBuffer(zipBuffer, 'alipay_record.zip', null),
    /ZIP_PASSWORD_REQUIRED/
  );

  // Supplying password successfully extracts and ingests
  const stats = await f.email.processAttachmentBuffer(zipBuffer, 'alipay_record.zip', 'SecretPass123');
  assert.equal(stats.inserted, 1);
  assert.equal(stats.duplicates, 0);

  const records = await f.transactions();
  assert.equal(records.length, 1);
  assert.equal(records[0].merchant, '高德打车');
  assert.equal(records[0].amount, 27.08);
  assert.equal(records[0].flow, 'expense');
  assert.equal(records[0].external_id, '2026102523001462361440463807');
});

test('finance-email pending zip unlock workflow: stores encrypted zip, unlocks on user password', async t => {
  const { finance: f, db } = await fixture(t);

  const csvContent = `交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-10-29 20:54:09,商户消费,HOT MAXX,超市消费,支出,¥7.80,零钱,支付成功,4200003144202610299004764486\t,11261029205407014941\t,/
`;
  const zipBuffer = await createTestZip('wechat_bill.csv', csvContent, 'WeChat999');

  // Simulate pending zip saved in DB (when sync encounters an encrypted zip with no password)
  const pendingInfo = { filename: 'wechat_bill.zip', subject: '微信支付账单流水' };
  await new Promise((resolve, reject) => {
    db.run(
      'UPDATE finance_email_config SET pending_zip_buffer = ?, pending_zip_info = ? WHERE id = 1',
      [zipBuffer, JSON.stringify(pendingInfo)],
      err => err ? reject(err) : resolve()
    );
  });

  const configBefore = await f.email.getConfig();
  assert.equal(configBefore.has_pending_zip, true);
  assert.equal(configBefore.pending_zip_info.filename, 'wechat_bill.zip');

  // Unlocking with wrong password fails
  await assert.rejects(f.email.unlockPendingZip('WrongPass'), /ZIP_PASSWORD_REQUIRED/);

  // Unlocking with correct password succeeds and clears pending
  const unlockResult = await f.email.unlockPendingZip('WeChat999');
  assert.equal(unlockResult.success, true);
  assert.equal(unlockResult.inserted, 1);

  const configAfter = await f.email.getConfig();
  assert.equal(configAfter.has_pending_zip, false);

  const transactions = await f.transactions();
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].merchant, 'HOT MAXX');
  assert.equal(transactions[0].amount, 7.8);
});

test('finance-email supports separate pending zips for WeChat and Alipay with independent unlock codes', async t => {
  const { finance: f, db } = await fixture(t);

  const alipayCSV = `交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,
2026-10-25 15:13:36,交通出行,高德打车,aut***@autonavi.com,高德打车订单,支出,27.08,余额宝,交易成功,2026102523001462361440463807\t,0001N202610250000000018064910727\t,,
`;
  const wechatCSV = `交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-10-29 20:54:09,商户消费,HOT MAXX,超市消费,支出,¥7.80,零钱,支付成功,4200003144202610299004764486\t,11261029205407014941\t,/
`;

  const alipayZip = await createTestZip('支付宝交易明细(20260929-20261029).csv', alipayCSV, 'Ali123');
  const wechatZip = await createTestZip('微信支付账单流水文件.csv', wechatCSV, 'Wx6789');

  // Insert both into finance_pending_zips table
  await new Promise((resolve, reject) => {
    db.run(
      'INSERT INTO finance_pending_zips (id, channel, filename, subject, zip_buffer) VALUES (?, ?, ?, ?, ?)',
      ['alipay_1', 'alipay', '支付宝交易明细(20260929-20261029).zip', '薛皓的支付宝交易流水明细', alipayZip],
      err => err ? reject(err) : resolve()
    );
  });
  await new Promise((resolve, reject) => {
    db.run(
      'INSERT INTO finance_pending_zips (id, channel, filename, subject, zip_buffer) VALUES (?, ?, ?, ?, ?)',
      ['wechat_2', 'wechat', '微信支付账单流水文件.zip', '微信支付账单流水', wechatZip],
      err => err ? reject(err) : resolve()
    );
  });

  const cfg = await f.email.getConfig();
  assert.equal(cfg.has_pending_zip, true);
  assert.equal(cfg.has_alipay_pending, true);
  assert.equal(cfg.has_wechat_pending, true);
  assert.equal(cfg.pending_zips.length, 2);

  // 1. Unlock Alipay with its own password
  const alipayRes = await f.email.unlockPendingZip('Ali123', { channel: 'alipay' });
  assert.equal(alipayRes.success, true);
  assert.equal(alipayRes.channel, 'alipay');
  assert.equal(alipayRes.inserted, 1);

  // Alipay is unlocked, but WeChat is still pending!
  const cfgMid = await f.email.getConfig();
  assert.equal(cfgMid.has_pending_zip, true);
  assert.equal(cfgMid.has_alipay_pending, false);
  assert.equal(cfgMid.has_wechat_pending, true);
  assert.equal(cfgMid.pending_zips.length, 1);

  // 2. Unlock WeChat with its own password
  const wechatRes = await f.email.unlockPendingZip('Wx6789', { channel: 'wechat' });
  assert.equal(wechatRes.success, true);
  assert.equal(wechatRes.channel, 'wechat');
  assert.equal(wechatRes.inserted, 1);

  // Now both are cleared
  const cfgFinal = await f.email.getConfig();
  assert.equal(cfgFinal.has_pending_zip, false);
  assert.equal(cfgFinal.pending_zips.length, 0);

  // Transactions contain both Alipay and WeChat
  const allTx = await f.transactions();
  assert.equal(allTx.length, 2);
  assert.ok(allTx.some(t => t.merchant === '高德打车'));
  assert.ok(allTx.some(t => t.merchant === 'HOT MAXX'));

  // Ensure finance_synced_emails was updated to 'imported' with items_count > 0
  const syncedRows = await new Promise((res, rej) => db.all("SELECT * FROM finance_synced_emails WHERE status = 'imported'", (err, rows) => err ? rej(err) : res(rows)));
  assert.equal(syncedRows.length, 2);
  assert.equal(syncedRows[0].status, 'imported');
  assert.ok(syncedRows[0].items_count > 0);
});
