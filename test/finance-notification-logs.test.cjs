const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
process.env.FINANCE_INGEST_TOKEN = 'local-test-only-token';

const finance = require('../src/services/finance-store');
const { db } = require('../src/config/db');
const shortcutModule = require('../src/routes/shortcut');

let server, origin;
const TOKEN_HEADER = { Authorization: 'Bearer local-test-only-token' };

before(async () => {
  await finance.ready;
  const app = express();
  app.use(express.json({
    limit: '25mb',
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/shortcut')) {
        req.rawBodyText = buf.toString('utf8');
      }
    }
  }));
  app.use((err, req, _res, next) => {
    if (err && err.type === 'entity.parse.failed' && req.originalUrl && req.originalUrl.startsWith('/api/shortcut')) {
      try {
        const parsed = JSON.parse(shortcutModule.repairBrokenJson(req.rawBodyText || ''));
        if (parsed && typeof parsed === 'object') {
          req.body = parsed;
          req.jsonRepaired = true;
          return next();
        }
      } catch (_) {}
      req.body = {};
      req.jsonParseError = err.message || 'Invalid JSON';
      return next();
    }
    return next(err);
  });
  app.use('/api', require('../src/routes/finance'));
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(finance, { requestAI: async () => null }));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => db.close(resolve));
});

async function sendRaw(path, bodyStr, headers = {}) {
  const res = await fetch(origin + path, { method: 'POST', headers, body: bodyStr });
  return { status: res.status, data: await res.json() };
}

test('notification capture logs recorded, ignored, 400 errors, malformed JSON recovery, iOS offsets, token redaction, replay & clear', async () => {
  await fetch(`${origin}/api/finance/notification-logs`, { method: 'DELETE' });

  // 1. Successful WeChat notification -> recorded with matched_rule & record_id
  const ok = await sendRaw('/api/shortcut/bill', JSON.stringify({
    source: 'notification',
    app: 'com.tencent.xin',
    title: '微信支付',
    body: '已支付¥12.34',
    received_at: '2026-10-16T08:00:00+0800'
  }), { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': 'log-case-1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.action, 'recorded');
  assert.equal(ok.data.record.amount_minor, 1234);

  // 2. Ignored OTP notification -> logged with outcome: ignored & reason
  const ignored = await sendRaw('/api/shortcut/bill', JSON.stringify({
    source: 'notification',
    app: '支付宝',
    title: '安全校验',
    body: '支付验证码 654321，切勿泄露',
    received_at: '2026-10-16T08:05:00+08:00'
  }), { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': 'log-case-2' });
  assert.equal(ignored.status, 200);
  assert.equal(ignored.data.ignored, true);

  // 3. Invalid 400 notification (missing received_at) -> still returns 400 AND logs error with token stripped
  const bad400 = await sendRaw('/api/shortcut/bill', JSON.stringify({
    source: 'notification',
    app: 'com.alipay.iphoneclient',
    title: '付款成功',
    body: '付款成功￥19.90 瑞幸咖啡',
    received_at: '',
    token: 'local-test-only-token'
  }), { 'Content-Type': 'application/json', 'Idempotency-Key': 'log-case-3' });
  assert.equal(bad400.status, 400);

  // 4. Malformed JSON with unescaped raw newline in string literal -> auto-repaired & recorded!
  const rawNewlinePayload = '{\n"source":"notification",\n"app":"支付宝",\n"title":"付款成功",\n"body":"付款成功￥8.50\n麦当劳",\n"received_at":"2026-10-16T09:00:00+0800"\n}';
  const repaired = await sendRaw('/api/shortcut/bill', rawNewlinePayload, {
    'Content-Type': 'application/json',
    ...TOKEN_HEADER,
    'Idempotency-Key': 'log-case-4'
  });
  assert.equal(repaired.status, 200);
  assert.equal(repaired.data.action, 'recorded');
  assert.equal(repaired.data.record.amount_minor, 850);

  // 5. Truly unrepairable broken JSON -> returns 400 JSON AND captures raw payload as error
  const broken = await sendRaw('/api/shortcut/bill', '{"source":"notification","app":"微信","body": unquoted_value}', {
    'Content-Type': 'application/json',
    ...TOKEN_HEADER
  });
  assert.equal(broken.status, 400);
  assert.equal(broken.data.success, false);

  // Verify GET /api/finance/notification-logs stats, redaction, and filtering
  const allLogsRes = await fetch(`${origin}/api/finance/notification-logs`);
  const allLogsData = await allLogsRes.json();
  assert.equal(allLogsRes.status, 200);
  assert.equal(allLogsData.stats.total, 5);
  assert.equal(allLogsData.stats.recorded, 2);
  assert.equal(allLogsData.stats.ignored, 1);
  assert.equal(allLogsData.stats.error, 2);

  const errorLogsRes = await fetch(`${origin}/api/finance/notification-logs?outcome=error`);
  const errorLogsData = await errorLogsRes.json();
  assert.equal(errorLogsData.logs.length, 2);

  const missingTimeLog = errorLogsData.logs.find(l => l.idempotency_key === 'log-case-3');
  assert.ok(missingTimeLog, 'Expected log-case-3 to be captured');
  assert.equal(missingTimeLog.http_status, 400);
  assert.ok(!missingTimeLog.raw_payload.includes('local-test-only-token'), 'Token must be redacted from raw_payload');
  assert.ok(missingTimeLog.raw_payload.includes('[REDACTED]'), 'Redacted placeholder expected');

  const brokenLog = errorLogsData.logs.find(l => l.raw_payload.includes('unquoted_value'));
  assert.ok(brokenLog, 'Expected broken JSON payload to be captured');

  const repairedLog = allLogsData.logs.find(l => l.idempotency_key === 'log-case-4');
  assert.equal(repairedLog.extracted.repaired_json, true);

  // 6. Replay previously failed log-case-3 (missing received_at) -> succeeds and writes money_record
  const replayRes = await sendRaw(`${origin}/api/finance/notification-logs/${encodeURIComponent(missingTimeLog.id)}/replay`.replace(origin, ''), '{}', { 'Content-Type': 'application/json' });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.data.action, 'recorded');
  assert.equal(replayRes.data.record.amount_minor, 1990);
  assert.equal(replayRes.data.record.merchant, '瑞幸咖啡');

  // 7. DELETE /api/finance/notification-logs clears logs
  const clearRes = await fetch(`${origin}/api/finance/notification-logs`, { method: 'DELETE' });
  assert.equal(clearRes.status, 200);
  const afterClear = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.equal(afterClear.stats.total, 0);
  assert.deepEqual(afterClear.logs, []);
});

test('Channel separation (wechat/alipay), payment vs normal classification, WeChat Pay optimizations, and two-bucket cache retention', async () => {
  await fetch(`${origin}/api/finance/notification-logs`, { method: 'DELETE' });
  const postNotice = (payload, key) => sendRaw('/api/shortcut/bill', JSON.stringify({
    source: 'notification',
    received_at: '2026-12-16T12:30:00+08:00',
    ...payload
  }), { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': key });

  // 1. WeChat Pay "使用零钱支付" -> recorded, merchant extracted ("美团"), channel=wechat, message_type=payment
  const wxZero = await postNotice({ app: '微信', title: '微信支付', body: '美团\n使用零钱支付\n¥ 20.00' }, 'wx-zero-1');
  assert.equal(wxZero.status, 200);
  assert.equal(wxZero.data.action, 'recorded');
  assert.equal(wxZero.data.record.amount_minor, 2000);
  assert.equal(wxZero.data.record.merchant, '美团');

  // 2. WeChat Pay voucher without amount -> ignored (wechat_voucher_no_amount), channel=wechat, message_type=payment
  const wxVoucher = await postNotice({ app: '微信', title: '微信支付', body: '微信支付凭证' }, 'wx-voucher-1');
  assert.equal(wxVoucher.data.ignored, true);
  assert.equal(wxVoucher.data.reason, 'wechat_voucher_no_amount');

  // 3. WeChat daily accounting report -> ignored (summary), channel=wechat, message_type=normal
  const wxSummary = await postNotice({ app: '微信', title: '微信支付', body: '微信记账本\n记账日报\n昨日支出 ¥230.50，共2笔' }, 'wx-summary-1');
  assert.equal(wxSummary.data.ignored, true);
  assert.equal(wxSummary.data.reason, 'summary');

  // 4. WeChat hidden preview -> ignored (wechat_preview_hidden), channel=wechat, message_type=normal
  const wxHidden = await postNotice({ app: '微信', title: '微信', body: '你收到了一条消息' }, 'wx-hidden-1');
  assert.equal(wxHidden.data.ignored, true);
  assert.equal(wxHidden.data.reason, 'wechat_preview_hidden');

  // 5. WeChat personal friend chat -> ignored (wechat_sender), channel=wechat, message_type=normal
  const wxChat = await postNotice({ app: '微信', title: '张三', body: '今晚吃火锅吗' }, 'wx-chat-1');
  assert.equal(wxChat.data.ignored, true);
  assert.equal(wxChat.data.reason, 'wechat_sender');

  // 6. Alipay payment -> recorded, channel=alipay, message_type=payment
  const aliPay = await postNotice({ app: '支付宝', title: '付款成功', body: '付款成功￥18.00 星巴克' }, 'ali-pay-1');
  assert.equal(aliPay.data.action, 'recorded');
  assert.equal(aliPay.data.record.amount_minor, 1800);

  // 7. Alipay normal promo -> ignored, channel=alipay, message_type=normal
  const aliPromo = await postNotice({ app: '支付宝', title: '蚂蚁森林', body: '你有能量可以收取了' }, 'ali-promo-1');
  assert.equal(aliPromo.data.ignored, true);

  // 8. Verify channel + message_type filtering & matrix stats
  const allData = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.equal(allData.stats.total, 7);
  assert.equal(allData.stats.by_channel.wechat, 5);
  assert.equal(allData.stats.by_channel.alipay, 2);
  assert.equal(allData.stats.by_type.payment, 3);
  assert.equal(allData.stats.by_type.normal, 4);
  assert.equal(allData.stats.matrix.wechat.payment, 2);
  assert.equal(allData.stats.matrix.wechat.normal, 3);
  assert.equal(allData.stats.matrix.alipay.payment, 1);
  assert.equal(allData.stats.matrix.alipay.normal, 1);
  assert.deepEqual(allData.stats.retention, { payment_cap: 500, normal_cap: 100 });

  const wxPayOnly = await (await fetch(`${origin}/api/finance/notification-logs?channel=wechat&message_type=payment`)).json();
  assert.equal(wxPayOnly.logs.length, 2);
  assert.ok(wxPayOnly.logs.every(l => l.channel === 'wechat' && l.message_type === 'payment'));

  const wxNormalOnly = await (await fetch(`${origin}/api/finance/notification-logs?channel=wechat&message_type=normal`)).json();
  assert.equal(wxNormalOnly.logs.length, 3);
  assert.ok(wxNormalOnly.logs.every(l => l.channel === 'wechat' && l.message_type === 'normal'));

  const aliPayOnly = await (await fetch(`${origin}/api/finance/notification-logs?channel=alipay&message_type=payment`)).json();
  assert.equal(aliPayOnly.logs.length, 1);
  assert.equal(aliPayOnly.logs[0].channel, 'alipay');
  assert.equal(aliPayOnly.logs[0].message_type, 'payment');

  // 9. Selective clear (?message_type=normal) preserves ALL payment logs
  const clearNormRes = await fetch(`${origin}/api/finance/notification-logs?message_type=normal`, { method: 'DELETE' });
  assert.equal(clearNormRes.status, 200);
  const afterClearNorm = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.equal(afterClearNorm.stats.by_type.normal, 0);
  assert.equal(afterClearNorm.stats.by_type.payment, 3);

  // 10. Two-bucket cache retention: 110 normal logs trim to 100 while payment logs stay untouched
  for (let i = 0; i < 110; i++) {
    await finance.logNotificationCapture({
      source: 'notification',
      app: '微信',
      title: `好友${i}`,
      body: '普通消息',
      outcome: 'ignored',
      reason: 'wechat_sender: 普通消息'
    });
  }
  const afterRetention = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.equal(afterRetention.stats.by_type.normal, 100);
  assert.equal(afterRetention.stats.by_type.payment, 3);
});

test('Regression: WeChat newline/service prefixes, subtitle amount, non-badge 条, expanded wording, promo-bearing debits, and /capture logging', async () => {
  await fetch(`${origin}/api/finance/notification-logs`, { method: 'DELETE' });
  const postTo = (path, payload, key) => sendRaw(path, JSON.stringify({
    source: 'notification',
    received_at: '2026-12-20T11:20:00+08:00',
    ...payload
  }), { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': key });

  // 1. WeChat body starts with "微信支付\n" (no colon) -> recognized & merchant extracted
  const wxNewline = await postTo('/api/shortcut/bill', { app: '微信', title: '微信', body: '微信支付\n美团\n使用零钱支付\n¥ 20.00' }, 'reg-wx-nl');
  assert.equal(wxNewline.data.action, 'recorded');
  assert.equal(wxNewline.data.record.amount_minor, 2000);
  assert.equal(wxNewline.data.record.merchant, '美团');

  // 2. WeChat "服务通知" title with 微信支付 in body -> recognized
  const wxSvc = await postTo('/api/shortcut/bill', { app: '微信', title: '服务通知', body: '微信支付\n已支付¥15.50' }, 'reg-wx-svc');
  assert.equal(wxSvc.data.action, 'recorded');
  assert.equal(wxSvc.data.record.amount_minor, 1550);

  // 3. WeChat voucher text where subtitle carries the amount -> must NOT be discarded as no-amount voucher
  const wxSubAmt = await postTo('/api/shortcut/bill', { app: '微信', title: '微信支付', subtitle: '消费¥12.00', body: '微信支付凭证' }, 'reg-wx-subamt');
  assert.equal(wxSubAmt.data.action, 'recorded');
  assert.equal(wxSubAmt.data.record.amount_minor, 1200);

  // 4. Quantity "2条" inside receipt body must NOT trigger grouped-message warning
  const wxQty = await postTo('/api/shortcut/bill', { app: '微信', title: '微信支付', body: '购买2条毛巾，已支付¥39.00' }, 'reg-wx-qty');
  assert.equal(wxQty.data.action, 'recorded');
  assert.equal(wxQty.data.record.amount_minor, 3900);

  // 5. Alipay "交易金额：25.00元" & "你支付了18.00元，已使用立减金" (must NOT be killed by promo filter)
  const aliAmt = await postTo('/api/shortcut/bill', { app: '支付宝', title: '交易提醒', body: '交易金额：25.00元' }, 'reg-ali-amt');
  assert.equal(aliAmt.data.action, 'recorded');
  assert.equal(aliAmt.data.record.amount_minor, 2500);

  const aliPromo = await postTo('/api/shortcut/bill', { app: '支付宝', title: '支付宝', body: '你支付了18.00元，已使用立减金' }, 'reg-ali-promo-pay');
  assert.equal(aliPromo.data.action, 'recorded');
  assert.equal(aliPromo.data.record.amount_minor, 1800);

  // 6. POST /api/shortcut/capture with notification source MUST write diagnostic logs (both recorded & ignored)
  const capOk = await postTo('/api/shortcut/capture', { app: '支付宝', title: '付款成功', body: '付款成功￥9.90 瑞幸咖啡' }, 'reg-cap-ok');
  assert.equal(capOk.status, 200);
  assert.equal(capOk.data.mode, 'bill');
  const capIgnored = await postTo('/api/shortcut/capture', { app: '微信', title: '张三', body: '中午吃啥' }, 'reg-cap-ign');
  assert.equal(capIgnored.status, 200);
  assert.equal(capIgnored.data.mode, 'ignored');

  const logsData = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.equal(logsData.stats.total, 8);
  assert.equal(logsData.stats.recorded, 7);
  assert.equal(logsData.stats.ignored, 1);
  assert.ok(logsData.logs.some(l => l.idempotency_key === 'reg-cap-ok' && l.outcome === 'recorded'));
  assert.ok(logsData.logs.some(l => l.idempotency_key === 'reg-cap-ign' && l.outcome === 'ignored'));
});
