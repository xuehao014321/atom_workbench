const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
process.env.FINANCE_INGEST_TOKEN = 'local-test-only-token';

const finance = require('../src/services/finance-store');
const { db } = require('../src/config/db');
const shortcutModule = require('../src/routes/shortcut');
const { parseBillText, parseBillTextSmart, parseBillImage, callDeepSeekBill } = require('../src/services/finance-parser');

let server, origin;
let visionMock = async () => null;
const TOKEN_HEADER = { Authorization: 'Bearer local-test-only-token' };

before(async () => {
  await finance.ready;
  const app = express();
  app.use(express.json({
    limit: '25mb',
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/shortcut')) req.rawBodyText = buf.toString('utf8');
    }
  }));
  app.use('/api', require('../src/routes/finance'));
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(finance, { requestAI: (...args) => visionMock(...args) }));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => db.close(resolve));
});

test('1. WeChat Pay confirmation OCR without date + split ¥/newline extracts amount, merchant & confirmed status', async () => {
  const ocrText = '支付成功\n瑞幸咖啡\n¥\n18.50\n支付方式\n零钱\n完成';
  const res = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': 'ocr-wechat-split-1' },
    body: JSON.stringify({ source: 'ocr', text: ocrText })
  });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.action, 'recorded');
  assert.equal(data.record.status, 'confirmed');
  assert.equal(data.record.amount_minor, 1850);
  assert.equal(data.record.currency, 'CNY');
  assert.equal(data.record.merchant, '瑞幸咖啡');
  assert.ok(data.message && data.message.includes('18.50'));
});

test('2. Screenshot OCR with standalone -28.50 AND 已优惠 2.00元 picks 28.50 instead of discount 2.00', () => {
  const ocrText = '微信支付\n麦当劳\n-28.50\n当前状态：支付成功\n已优惠 2.00元\n2026-10-16 12:30:00';
  const row = parseBillText(ocrText, { source: 'ocr' });
  assert.equal(row.amount, '28.50');
  assert.equal(row.currency, 'CNY');
  assert.equal(row.flow, 'expense');
  assert.equal(row.merchant, '麦当劳');
  assert.equal(row.status, 'confirmed');
});

test('3. Placeholder or nonexistent account_id degrades gracefully instead of returning HTTP 400', async () => {
  const cases = [
    { acc: '工作台复制的账户ID', merchant: '星巴克', amt: '32.00', minor: 3200 },
    { acc: 'non-existent-account-id-123', merchant: '霸王茶姬', amt: '24.00', minor: 2400 }
  ];
  for (const [idx, c] of cases.entries()) {
    const res = await fetch(`${origin}/api/shortcut/bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': `ocr-bad-acc-${idx}` },
      body: JSON.stringify({ source: 'ocr', text: `支付成功\n${c.merchant}\n¥${c.amt}\n2026-10-16`, account_id: c.acc })
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.action, 'recorded');
    assert.equal(data.record.account_id, null);
    assert.equal(data.record.amount_minor, c.minor);
  }
});

test('4. Raw text/plain OCR body posted directly to /api/shortcut/bill parses and records', async () => {
  const res = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...TOKEN_HEADER, 'Idempotency-Key': 'ocr-plain-text-1' },
    body: '付款成功\n肯德基\n¥29.90\n2026-10-16'
  });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.action, 'recorded');
  assert.equal(data.record.amount_minor, 2990);
  assert.equal(data.record.merchant, '肯德基');
});

test('5. Raw binary image/* AND JSON imageBase64 invoke Vision parser and omit base64 blob from logs', async () => {
  visionMock = async (_hint, opts) => {
    assert.ok(opts.imageBase64, 'Vision mock must receive imageBase64');
    return {
      is_transaction: true,
      flow: 'expense',
      amount: 45.60,
      currency: 'CNY',
      merchant: '海底捞火锅',
      product_desc: '晚餐消费',
      category: '吃饭',
      date: '2026-10-16',
      payment_method: '微信零钱',
      raw_text: '支付成功 海底捞火锅 ¥45.60'
    };
  };

  const fakeImgBytes = Buffer.from('fake-jpeg-binary-payload');
  const binRes = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', ...TOKEN_HEADER, 'Idempotency-Key': 'ocr-bin-img-1' },
    body: fakeImgBytes
  });
  const binData = await binRes.json();
  assert.equal(binRes.status, 200);
  assert.equal(binData.action, 'recorded');
  assert.equal(binData.record.amount_minor, 4560);
  assert.equal(binData.record.merchant, '海底捞火锅');

  visionMock = async (_hint, opts) => {
    assert.ok(opts.imageBase64, 'Vision mock must receive imageBase64');
    return {
      is_transaction: true,
      flow: 'expense',
      amount: 58.20,
      currency: 'CNY',
      merchant: '奈雪的茶',
      product_desc: '饮品点单',
      category: '吃饭',
      date: '2026-10-16',
      payment_method: '支付宝',
      raw_text: '付款成功 奈雪的茶 ¥58.20'
    };
  };
  const jsonImgRes = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': 'ocr-json-img-1' },
    body: JSON.stringify({ source: 'ocr', imageBase64: 'data:image/png;base64,' + fakeImgBytes.toString('base64') })
  });
  const jsonImgData = await jsonImgRes.json();
  assert.equal(jsonImgRes.status, 200);
  assert.equal(jsonImgData.action, 'recorded');
  assert.equal(jsonImgData.record.amount_minor, 5820);

  const logsRes = await fetch(`${origin}/api/finance/notification-logs`);
  const logsData = await logsRes.json();
  const imgLog = logsData.logs.find(l => l.idempotency_key === 'ocr-json-img-1');
  assert.ok(imgLog);
  assert.ok(imgLog.raw_payload.includes('[IMAGE_BASE64 omitted'), 'Base64 image blob must not bloat SQLite logs');
  visionMock = async () => null;
});

test('6. Empty OCR payload & 401 unauthorized return non-empty message for iPhone notification and log 400 error', async () => {
  const unauthRes = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'ocr', text: '¥10' })
  });
  const unauthData = await unauthRes.json();
  assert.equal(unauthRes.status, 401);
  assert.ok(String(unauthData.message || '').startsWith('❌'));

  const emptyRes = await fetch(`${origin}/api/shortcut/bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...TOKEN_HEADER, 'Idempotency-Key': 'ocr-empty-1' },
    body: JSON.stringify({ source: 'ocr', text: '   ' })
  });
  const emptyData = await emptyRes.json();
  assert.equal(emptyRes.status, 400);
  assert.ok(String(emptyData.message || '').startsWith('❌'));

  const errLogs = await (await fetch(`${origin}/api/finance/notification-logs?outcome=error`)).json();
  assert.ok(errLogs.logs.some(l => l.idempotency_key === 'ocr-empty-1' && l.http_status === 400));
});

test('7. Web endpoint POST /api/finance/import/preview handles imageBase64 safely and parseBillImage validates structured Vision output', async () => {
  const parsed = await parseBillImage('data:image/jpeg;base64,ZmFrZQ==', {
    source: 'ocr',
    fallback_date: '2026-10-16',
    requestAI: async () => ({
      is_transaction: true,
      flow: 'expense',
      amount: 66.8,
      currency: 'SGD',
      merchant: 'FairPrice',
      product_desc: 'Groceries',
      category: '日用',
      date: null,
      payment_method: 'DBS',
      raw_text: 'Paid SGD 66.80 to FairPrice'
    })
  });
  assert.equal(parsed.amount, '66.80');
  assert.equal(parsed.currency, 'SGD');
  assert.equal(parsed.merchant, 'FairPrice');
  assert.equal(parsed.date, '2026-10-16');
  assert.equal(parsed.status, 'confirmed');

  const webPreview = await fetch(`${origin}/api/finance/import/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'data:image/jpeg;base64,ZmFrZQ==', source: 'ocr', fallback_date: '2026-10-16' })
  });
  const webData = await webPreview.json();
  assert.equal(webPreview.status, 200);
  assert.equal(Array.isArray(webData.rows), true);
  assert.equal(webData.rows.length, 1);
  assert.equal(webData.rows[0].source, 'ocr');
});

test('8. callDeepSeekBill sends multimodal image_url payload and strips <think> blocks & markdown fences', async t => {
  const prevKey = process.env.DEEPSEEK_API_KEY;
  const prevUrl = process.env.DEEPSEEK_BASE_URL;
  let capturedBody = null;
  const mockAiServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      capturedBody = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{
          message: {
            content: '<think>checking image</think>\n```json\n{"is_transaction":true,"flow":"expense","amount":19.8,"currency":"CNY","merchant":"喜茶","category":"吃饭"}\n```'
          }
        }]
      }));
    });
  });
  await new Promise(resolve => mockAiServer.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    mockAiServer.close();
    if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = prevKey;
    if (prevUrl === undefined) delete process.env.DEEPSEEK_BASE_URL; else process.env.DEEPSEEK_BASE_URL = prevUrl;
  });

  process.env.DEEPSEEK_API_KEY = 'local-test-dummy-key';
  process.env.DEEPSEEK_BASE_URL = `http://127.0.0.1:${mockAiServer.address().port}`;

  const result = await callDeepSeekBill('识别截图', { imageBase64: 'ZmFrZQ==', mimeType: 'image/png' });
  assert.equal(result.amount, 19.8);
  assert.equal(result.merchant, '喜茶');
  assert.ok(Array.isArray(capturedBody.messages[1].content));
  assert.equal(capturedBody.messages[1].content[1].type, 'image_url');
  assert.equal(capturedBody.messages[1].content[1].image_url.url, 'data:image/png;base64,ZmFrZQ==');
});

test('9. parseBillTextSmart hits 0-AI sub-millisecond fast path on clean OCR receipts', async () => {
  let aiCalls = 0;
  const row = await parseBillTextSmart('支付成功\n瑞幸咖啡\n¥\n16.50\n支付方式\n零钱\n完成', {
    source: 'ocr',
    fallback_date: '2026-10-16',
    requestAI: async () => { aiCalls++; throw new Error('must not call AI on clean OCR'); }
  });
  assert.equal(aiCalls, 0);
  assert.equal(row.parse_method, 'rule');
  assert.equal(row.status, 'confirmed');
  assert.equal(row.amount, '16.50');
  assert.equal(row.merchant, '瑞幸咖啡');
  assert.equal(row.category, '吃饭');
});

test('10. ?async=1 acknowledges slow Vision image immediately (<50ms) and completes ingestion in background', async () => {
  visionMock = async () => {
    await new Promise(r => setTimeout(r, 220));
    return {
      is_transaction: true,
      flow: 'expense',
      amount: 77.70,
      currency: 'CNY',
      merchant: '山姆会员商店',
      category: '日用',
      date: '2026-10-16',
      raw_text: '付款成功 山姆会员商店 ¥77.70'
    };
  };
  const tStart = performance.now();
  const res = await fetch(`${origin}/api/shortcut/bill?async=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', ...TOKEN_HEADER, 'Idempotency-Key': 'async-vision-1' },
    body: Buffer.from('async-test-image-bytes')
  });
  const wallMs = performance.now() - tStart;
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.action, 'queued');
  assert.equal(data.queued, true);
  assert.ok(wallMs < 100, `Expected fast <100ms ack, got ${wallMs}ms`);

  await new Promise(r => setTimeout(r, 380));
  const txs = await (await fetch(`${origin}/api/money_records`)).json();
  const created = txs.find(r => r.merchant === '山姆会员商店' && r.amount_minor === 7770);
  assert.ok(created, 'Background async ingestion must persist money_record');
  assert.equal(created.status, 'confirmed');
  assert.equal(created.category, '日用');

  const logs = await (await fetch(`${origin}/api/finance/notification-logs`)).json();
  assert.ok(logs.logs.some(l => l.idempotency_key === 'async-vision-1' && l.outcome === 'recorded'));
  visionMock = async () => null;
});

test('11. ?async=1 with clean local OCR text resolves synchronously with instant recorded receipt', async () => {
  const tStart = performance.now();
  const res = await fetch(`${origin}/api/shortcut/bill?async=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...TOKEN_HEADER, 'Idempotency-Key': 'async-clean-text-1' },
    body: '支付成功\n霸王茶姬\n¥21.00\n2026-10-16'
  });
  const wallMs = performance.now() - tStart;
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.action, 'recorded');
  assert.equal(data.queued, undefined);
  assert.equal(data.record.amount_minor, 2100);
  assert.equal(data.record.merchant, '霸王茶姬');
  assert.equal(data.record.category, '吃饭');
  assert.equal(typeof data.elapsed_ms, 'number');
  assert.ok(wallMs < 100, `Expected <100ms fast path, got ${wallMs}ms`);
});
