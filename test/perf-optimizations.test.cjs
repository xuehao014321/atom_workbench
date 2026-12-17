const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const sqlite3 = require('sqlite3').verbose();
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';

const { db, initDb, dbContext } = require('../src/config/db');
const crudRouter = require('../src/routes/crud');
const {
  createStaticPerfMiddleware,
  createCompressionMiddleware,
  apiCacheInvalidationMiddleware
} = require('../src/middleware/perf');

function rawGet(origin, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, origin);
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: 'GET',
      headers
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const rawBuf = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        let bodyBuf = rawBuf;
        if (enc === 'br') bodyBuf = zlib.brotliDecompressSync(rawBuf);
        else if (enc === 'gzip') bodyBuf = zlib.gunzipSync(rawBuf);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          wireBytes: rawBuf.length,
          text: bodyBuf.toString('utf-8')
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function createIsolatedServer() {
  initDb(db);
  await new Promise((resolve, reject) => {
    db.all("SELECT name FROM sqlite_master WHERE type='table'", [], err => (err ? reject(err) : resolve()));
  });
  const app = express();
  app.use(express.json());
  app.use(createCompressionMiddleware());
  app.use(createStaticPerfMiddleware(path.join(__dirname, '../public')));
  app.use('/api', apiCacheInvalidationMiddleware);
  app.use('/api', crudRouter);
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

test('GET /api/bootstrap returns all 9 datasets and read cache invalidates immediately on write/delete', async t => {
  const { server, origin } = await createIsolatedServer();
  t.after(() => new Promise(resolve => server.close(resolve)));

  // Seed settings & a record
  await fetch(`${origin}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brand_name: '极速日常集',
      fitness_profile: { height: 175, weight: 70, target: 65, age: 25, sex: 'male', activity: 1.55 }
    })
  });

  // Prime money_records cache
  const initialList = await fetch(`${origin}/api/money_records`).then(r => r.json());
  assert.equal(Array.isArray(initialList), true);
  assert.equal(initialList.some(r => r.id === 'perf_m1'), false);

  // Write new record and read back immediately (must bypass/invalidate cache)
  const postRes = await fetch(`${origin}/api/money_records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'perf_m1', flow: 'expense', amount: 36, category: '餐饮', date: '2026-12-16', note: '测试缓存实时刷新' })
  });
  assert.equal(postRes.status, 200);

  const afterPostList = await fetch(`${origin}/api/money_records`).then(r => r.json());
  assert.equal(afterPostList.some(r => r.id === 'perf_m1'), true);

  // Single-request bootstrap returns all 9 datasets
  const boot = await fetch(`${origin}/api/bootstrap`).then(r => r.json());
  for (const key of ['settings', 'habits', 'habit_logs', 'money_records', 'planner_tasks', 'fitness_logs', 'shopping_items', 'media_records', 'anniversaries']) {
    assert.ok(key in boot, `bootstrap must include ${key}`);
  }
  assert.equal(boot.settings.brand_name, '极速日常集');
  assert.equal(boot.settings.fitness_profile.height, 175);
  assert.equal(boot.money_records.some(r => r.id === 'perf_m1'), true);

  // Delete and verify bootstrap + list both drop it immediately
  const delRes = await fetch(`${origin}/api/money_records/perf_m1`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const afterDelBoot = await fetch(`${origin}/api/bootstrap`).then(r => r.json());
  assert.equal(afterDelBoot.money_records.some(r => r.id === 'perf_m1'), false);
});

test('multi-DB read cache isolates separate SQLite tenant handles completely', async t => {
  const dbA = new sqlite3.Database(':memory:');
  const dbB = new sqlite3.Database(':memory:');
  t.after(async () => {
    await new Promise(resolve => dbA.close(() => resolve()));
    await new Promise(resolve => dbB.close(() => resolve()));
  });

  initDb(dbA);
  initDb(dbB);
  await Promise.all([dbA, dbB].map(d => new Promise((resolve, reject) => {
    d.all("SELECT name FROM sqlite_master WHERE type='table'", [], e => (e ? reject(e) : resolve()));
  })));

  await new Promise((resolve, reject) => {
    dbA.run('INSERT INTO money_records (id, flow, amount, category, date, note) VALUES (?,?,?,?,?,?)',
      ['only_in_a', 'expense', 100, '餐饮', '2026-12-16', 'Tenant A row'], e => (e ? reject(e) : resolve()));
  });
  await new Promise((resolve, reject) => {
    dbB.run('INSERT INTO money_records (id, flow, amount, category, date, note) VALUES (?,?,?,?,?,?)',
      ['only_in_b', 'expense', 200, '交通', '2026-12-16', 'Tenant B row'], e => (e ? reject(e) : resolve()));
  });

  const app = express();
  let activeTenant = 'A';
  app.use((req, res, next) => dbContext.run({ db: activeTenant === 'A' ? dbA : dbB }, next));
  app.use('/api', crudRouter);

  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  activeTenant = 'A';
  const rowsA = await fetch(`${origin}/api/money_records`).then(r => r.json());
  assert.equal(rowsA.length, 1);
  assert.equal(rowsA[0].id, 'only_in_a');

  activeTenant = 'B';
  const rowsB = await fetch(`${origin}/api/money_records`).then(r => r.json());
  assert.equal(rowsB.length, 1);
  assert.equal(rowsB[0].id, 'only_in_b');
});

test('perf middleware serves bundled /style.css with Brotli compression & 304 ETag while keeping 8 @imports on disk', async t => {
  const { server, origin } = await createIsolatedServer();
  t.after(() => new Promise(resolve => server.close(resolve)));

  const onDiskStyle = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf-8');
  assert.equal(onDiskStyle.match(/@import\s+url/g).length, 8);

  const resBr = await rawGet(origin, '/style.css?v=65', { 'Accept-Encoding': 'br, gzip' });
  assert.equal(resBr.status, 200);
  assert.equal(resBr.headers['content-encoding'], 'br');
  assert.equal(resBr.text.includes('@import'), false);
  assert.ok(resBr.text.includes('.calendar-panel'));
  assert.ok(resBr.headers.etag);
  assert.ok(String(resBr.headers['cache-control']).includes('immutable'));

  const res304 = await rawGet(origin, '/style.css?v=65', {
    'Accept-Encoding': 'br',
    'If-None-Match': resBr.headers.etag
  });
  assert.equal(res304.status, 304);
});
