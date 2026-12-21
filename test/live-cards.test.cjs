'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const sqlite3 = require('sqlite3').verbose();

process.env.ATOM_DB_PATH = ':memory:';
process.env.FINANCE_INGEST_TOKEN = 'local-test-only-token';

const { initDb, db, dbContext } = require('../src/config/db');
const { createFinanceService } = require('../src/services/finance');
const {
  KIND_META,
  VOUCHER_META,
  STATUS_COLOR_TOKENS,
  stripOrderDateClauses,
  normalizeDateFromText,
  selectBestTravelDate,
  parseLiveCardText,
  parseLiveCardSmart,
  normalizeAiCard,
  mergeLocalAndAiCard,
  parseQueueHtmlSnapshot,
  sanitizeCardDetails,
  computeFieldCompleteness,
  isZeroYuanPayment,
  hasPaymentEvidence
} = require('../src/services/live-cards-parser');
const { parseBillText, parseBillImage } = require('../src/services/finance-parser');
const {
  createLiveCardsService,
  computeCardPriority,
  buildLiveDeck,
  isSafePublicHttpUrl
} = require('../src/services/live-cards');
const shortcutModule = require('../src/routes/shortcut');
const liveCardsRouter = require('../src/routes/live-cards');
const crudRouter = require('../src/routes/crud');

function runSql(targetDb, sql, params = []) {
  return new Promise((resolve, reject) => {
    targetDb.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ changes: this.changes, lastID: this.lastID });
    });
  });
}

function getSql(targetDb, sql, params = []) {
  return new Promise((resolve, reject) => {
    targetDb.get(sql, params, (err, row) => (err ? reject(err) : resolve(row || null)));
  });
}

test('M2: parcel parser extracts code, station_name, location, cabinet_info & courier across carriers', () => {
  const cainiao = parseLiveCardText(
    '【菜鸟驿站】您的顺丰快递(尾号8821)已到菜鸟驿站(南门3号店)，地址：北苑A栋楼下东侧，A架2层，取件码3-2-1048，请及时取件。'
  );
  assert.equal(cainiao.kind, 'parcel');
  assert.equal(cainiao.primary_code, '3-2-1048');
  assert.equal(cainiao.details.pickup_code, '3-2-1048');
  assert.equal(cainiao.details.station_name, '菜鸟驿站(南门3号店)');
  assert.equal(cainiao.details.location, '北苑A栋楼下东侧');
  assert.equal(cainiao.details.cabinet_info, 'A架2层');
  assert.equal(cainiao.details.courier, '顺丰');
  assert.equal(cainiao.details.tracking_tail, '8821');

  const fc = parseLiveCardText('【丰巢】凭取件码882914至西区2栋门口丰巢智能柜2号柜B区12格取中通包裹。');
  assert.equal(fc.kind, 'parcel');
  assert.equal(fc.primary_code, '882914');
  assert.equal(fc.details.station_name, '丰巢智能柜');
  assert.equal(fc.details.location, '西区2栋门口');
  assert.equal(fc.details.cabinet_info, '2号柜B区12格');
  assert.equal(fc.details.courier, '中通');

  const tuxi = parseLiveCardText('【兔喜生活】您的京东包裹已存入东门商业街8号兔喜生活5号货架，提货码5-1-0092');
  assert.equal(tuxi.kind, 'parcel');
  assert.equal(tuxi.primary_code, '5-1-0092');
  assert.equal(tuxi.details.station_name, '兔喜生活');
  assert.equal(tuxi.details.location, '东门商业街8号');
  assert.equal(tuxi.details.cabinet_info, '5号货架');
  assert.equal(tuxi.details.courier, '京东');
});

test('M2: zero-fake-data rule keeps missing cups_ahead / tables_ahead / wait_minutes strictly null', () => {
  const foodNoCups = parseLiveCardText('瑞幸咖啡 取餐码 T12 生椰拿铁 已下单');
  assert.equal(foodNoCups.kind, 'food');
  assert.equal(foodNoCups.primary_code, 'T12');
  assert.equal(foodNoCups.details.cups_ahead, null);
  assert.equal(foodNoCups.details.wait_minutes, null);

  const queueRetired = parseLiveCardText('美味不用等：哥老官(海岸城店) 取号成功，排号 B045，请留意叫号。');
  assert.equal(queueRetired, null);
});

test('M2: parses train, flight, ticket, medicine and AI fallback cleanly', async () => {
  const train = parseLiveCardText('【铁路12306】您购买的2026年12月18日 G1234次 深圳北16:40开-广州南17:16到，05车12F号，检票口B12。');
  assert.equal(train.kind, 'train');
  assert.equal(train.details.train_no, 'G1234');
  assert.equal(train.details.check_in_gate, 'B12');
  assert.equal(train.details.carriage, '05车');
  assert.equal(train.details.seat, '12F');

  const flight = parseLiveCardText('【航旅纵横】亚航 AK520 2026-12-18 吉隆坡T2 16:40起飞 - 广州T2 20:55到达，登机口 G18，值机柜台 L12，座位 12A。');
  assert.equal(flight.kind, 'flight');
  assert.equal(flight.details.flight_no, 'AK520');
  assert.equal(flight.details.boarding_gate, 'G18');
  assert.equal(flight.details.checkin_counter, 'L12');
  assert.equal(flight.details.seat, '12A');

  const ticket = parseLiveCardText('【猫眼电影】《星际穿越》2026-12-18 19:30 万达影城(南山店) IMAX 3号厅 7排08座，取票码 849201');
  assert.equal(ticket.kind, 'ticket');
  assert.equal(ticket.details.event_name, '星际穿越');
  assert.equal(ticket.details.seat, '7排08座');
  assert.equal(ticket.primary_code, '849201');

  const med = parseLiveCardText('用药提醒：维生素D3 每次1粒 午饭后30分钟 13:00');
  assert.equal(med.kind, 'medicine');
  assert.equal(med.details.medicine_name, '维生素D3');
  assert.equal(med.details.dosage, '1粒');
  assert.equal(med.details.schedule_time, '13:00');

  const aiParsed = await parseLiveCardSmart('Chagee Order #C208 Jasmine Green Milk Tea', {
    callAI: async () => ({
      kind: 'food',
      title: 'CHAGEE',
      subtitle: 'Jasmine Green Milk Tea',
      primary_code: 'C208',
      badge_text: '待取餐',
      details: { brand: 'CHAGEE', pickup_code: 'C208', cups_ahead: null }
    })
  });
  assert.equal(aiParsed.kind, 'food');
  assert.equal(aiParsed.parse_method, 'ai');
  assert.equal(aiParsed.primary_code, 'C208');
  assert.equal(aiParsed.details.cups_ahead, null);
});

test('M3: deduplicates in place, bundles parcels in Option 1 deck, orders priority, and executes tri-linkage', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  // Insert matching confirmed tea expense in money_records
  await fin.save({
    flow: 'expense',
    amount: 18,
    currency: 'CNY',
    category: '吃饭',
    date: todayStr,
    merchant: '霸王茶姬万达店',
    note: '伯牙绝弦',
    status: 'confirmed'
  });

  // Bind WeChat mini-program link for 霸王茶姬
  await svc.saveBrandLink({
    display_name: '霸王茶姬',
    target_url: 'https://wxaurl.cn/demoChagee',
    keywords: '霸王茶姬,CHAGEE'
  });

  // 1. Food ingest links both WeChat mini-program deep link and recent finance transaction
  const foodRes = await svc.ingestInput({ text: '霸王茶姬(万达店) 订单制作中，取茶码 A086，前方还有2杯，请前往自取台' });
  assert.equal(foodRes.action, 'created');
  assert.equal(foodRes.card.deep_link, 'https://wxaurl.cn/demoChagee');
  assert.ok(foodRes.card.finance_tx_id, 'should link recent Chagee expense');
  assert.equal(foodRes.card.tier, 'P0'); // cups_ahead <= 2 -> urgent P0

  // 2. Two parcels collapse into one Option 1 bundle deck page
  await svc.ingestInput({ text: '【菜鸟驿站】您的顺丰快递已到菜鸟驿站(南门3号店)，地址：北苑A栋，A架2层，取件码3-2-1048' });
  await svc.ingestInput({ text: '【丰巢】凭取件码882914至西区2栋丰巢智能柜2号柜B区12格取中通包裹' });

  // 3. Train created first without gate, then updated in place when gate arrives; syncs planner_tasks
  const train1 = await svc.ingestInput({ text: `【铁路12306】您购买的${todayStr} G1234次 深圳北23:10开-广州南23:46到，05车12F号。` });
  assert.equal(train1.action, 'created');
  assert.ok(train1.card.planner_task_id);

  const train2 = await svc.ingestInput({ text: `【铁路12306】${todayStr} G1234次 深圳北23:10开，05车12F号，检票口B12。` });
  assert.equal(train2.action, 'updated');
  assert.equal(train2.card.id, train1.card.id);
  assert.equal(train2.card.details.check_in_gate, 'B12');

  // Verify Option 1 Deck structure
  const boot = await svc.bootstrap();
  assert.equal(boot.cards.length, 4); // 1 food + 2 parcels + 1 train
  assert.equal(boot.deck.length, 3); // parcels bundled into 1 page!
  const parcelDeckItem = boot.deck.find(d => d.kind === 'parcel');
  assert.equal(parcelDeckItem.is_bundle, true);
  assert.equal(parcelDeckItem.items.length, 2);
  assert.equal(boot.deck[0].kind, 'food'); // P0 urgent food comes first
  assert.equal(boot.deck[0].page_label, '1/3');

  // Completing train card also marks linked planner_task done
  await svc.completeCard(train1.card.id);
  const taskRow = await getSql(testDb, 'SELECT done, status FROM planner_tasks WHERE id = ?', [train1.card.planner_task_id]);
  assert.equal(taskRow.done, 1);
  assert.equal(taskRow.status, 'done');

  await new Promise(resolve => testDb.close(resolve));
});

test('M3: priority order P0 > P1 > P2 > P3', () => {
  const now = new Date('2026-12-17T10:00:00+08:00');
  const imminentTrain = computeCardPriority({ id: 't1', kind: 'train', status: 'active', event_time: '2026-12-17T10:40:00+08:00', details: {} }, now);
  const waitingFood = computeCardPriority({ id: 'f1', kind: 'food', status: 'active', details: { cups_ahead: 5 } }, now);
  const parcel = computeCardPriority({ id: 'p1', kind: 'parcel', status: 'active', details: {} }, now);
  const tomorrowFlight = computeCardPriority({ id: 'fl1', kind: 'flight', status: 'active', event_time: '2026-12-18T14:00:00+08:00', details: {} }, now);

  assert.equal(imminentTrain.tier, 'P0');
  assert.equal(waitingFood.tier, 'P1');
  assert.equal(parcel.tier, 'P2');
  assert.equal(tomorrowFlight.tier, 'P3');

  const { deck } = buildLiveDeck([tomorrowFlight, parcel, waitingFood, imminentTrain], now);
  assert.deepEqual(deck.map(d => d.id), ['t1', 'f1', 'p1', 'fl1']);
});

test('M3: medicine plans materialize idempotently & respect weekday filter', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  // 2026-12-17 is Thursday (day 4)
  const thursday = new Date('2026-12-17T08:00:00+08:00');
  await svc.saveMedicinePlan({
    name: '维生素D3',
    dosage: '1粒',
    timing_note: '早饭后',
    schedule_times: ['08:30', '20:30'],
    days_of_week: [4],
    sync_planner: true
  });
  await svc.saveMedicinePlan({
    name: '仅周五吃',
    dosage: '1片',
    schedule_times: ['09:00'],
    days_of_week: [5]
  });

  await svc.materializeMedicineCards('2026-12-17', thursday);
  const c2 = await svc.materializeMedicineCards('2026-12-17', thursday); // idempotent repeat
  assert.equal(c2, 0);

  const cards = await svc.listCards({ status: 'active' });
  const thuMeds = cards.filter(c => c.kind === 'medicine' && String(c.event_time || '').startsWith('2026-12-17'));
  assert.equal(thuMeds.length, 2); // 08:30 and 20:30 only; Friday plan excluded
  assert.ok(thuMeds.every(c => c.planner_task_id));

  await new Promise(resolve => testDb.close(resolve));
});

test('M3: queue module is retired cleanly while SSRF URL guard remains intact', async () => {
  assert.equal(isSafePublicHttpUrl('https://m.dianping.com/queue/123'), true);
  assert.equal(isSafePublicHttpUrl('http://127.0.0.1:3002/admin'), false);
  assert.equal(isSafePublicHttpUrl('http://localhost/secret'), false);
  assert.equal(isSafePublicHttpUrl('http://192.168.1.10/router'), false);
  assert.equal(isSafePublicHttpUrl('file:///etc/passwd'), false);

  const okSnap = parseQueueHtmlSnapshot('<html><body><div>海底捞 小桌A128 前方还有 2 桌，预计等待 6 分钟</div></body></html>');
  assert.equal(okSnap.ok, true);

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  assert.equal(parseLiveCardText('【大众点评排队】海底捞火锅(万象天地店) 排号 A128，小桌，前方还有8桌。'), null);
  await assert.rejects(() => svc.ingestInput({ kind: 'queue', title: '海底捞', primary_code: 'A128' }), /餐厅排队模块已下线/);

  const gracefulNoop = await svc.refreshQueueCard('nonexistent-id');
  assert.equal(gracefulNoop.refreshed, false);

  await new Promise(resolve => testDb.close(resolve));
});

test('M4: HTTP integration for /api/shortcut/live-card, /widget, /widget-action and /api/live-cards', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const liveSvc = createLiveCardsService(testDb);
  await liveSvc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: liveSvc }));
  app.use('/api', (req, res, next) => dbContext.run({ db: testDb, finance: fin, liveCards: liveSvc }, () => next()), liveCardsRouter);

  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token' };

  try {
    // 401 always returns Chinese message
    const unauth = await fetch(`${base}/api/shortcut/live-card`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'test' });
    assert.equal(unauth.status, 401);
    const unauthBody = await unauth.json();
    assert.ok(unauthBody.message.includes('设备凭证无效'));

    // text/plain shortcut ingest
    const scRes = await fetch(`${base}/api/shortcut/live-card`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'text/plain' },
      body: '【丰巢】凭取件码882914至西区2栋门口丰巢智能柜2号柜B区12格取中通包裹。'
    });
    assert.equal(scRes.status, 200);
    const scData = await scRes.json();
    assert.equal(scData.success, true);
    assert.equal(scData.card.primary_code, '882914');
    assert.ok(scData.reminders_title.includes('882914'));
    assert.ok(scData.reminders_notes.includes('西区2栋门口'));
    assert.ok(scData.reminders_notes.includes('2号柜B区12格'));

    // GET /widget preserves legacy fields AND appends live_cards + live_deck
    const wRes = await fetch(`${base}/api/shortcut/widget`, { headers: authHdr });
    assert.equal(wRes.status, 200);
    const wData = await wRes.json();
    assert.equal(wData.success, true);
    assert.ok(Array.isArray(wData.tasks));
    assert.ok(Array.isArray(wData.habits));
    assert.ok(wData.fitness);
    assert.equal(wData.live_cards.length, 1);
    assert.equal(wData.live_deck.length, 1);

    // POST /widget-action complete_live_card
    const actRes = await fetch(`${base}/api/shortcut/widget-action`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'text/plain' },
      body: `complete_live_card:${scData.card.id}`
    });
    assert.equal(actRes.status, 200);
    const actData = await actRes.json();
    assert.equal(actData.success, true);
    assert.equal(actData.card.status, 'completed');

    // Web REST API: medicine plans + live-cards bootstrap
    const medRes = await fetch(`${base}/api/medicine-plans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '护肝片', dosage: '2粒', timing_note: '晚饭后', schedule_times: '20:30' })
    });
    assert.equal(medRes.status, 200);
    const bootRes = await fetch(`${base}/api/live-cards`);
    const bootData = await bootRes.json();
    assert.equal(bootData.success, true);
    assert.equal(bootData.medicine_plans.length, 1);
    assert.equal(bootData.cards.some(c => c.kind === 'medicine' && c.title === '护肝片'), true);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Hardening 1: universal voucher parser handles any platform, keeps 30d/valid_until expiry, and creates expiry-3d planner reminder', async () => {
  const meituan = parseLiveCardText('【美团团购】太二酸菜鱼双人套餐券，券码 6291 8832，万象城店可用，有效期至 2027-01-20');
  assert.equal(meituan.kind, 'ticket');
  assert.equal(meituan.details.subtype, 'voucher');
  assert.equal(meituan.primary_code, '62918832');
  assert.equal(meituan.details.valid_until, '2027-01-20');
  assert.equal(meituan.details.platform, '美团');
  assert.equal(meituan.event_time, null);
  assert.equal(meituan.expires_at, '2027-01-20T23:59:59+08:00');
  assert.equal(hasPaymentEvidence('【美团团购】太二酸菜鱼双人套餐券，券码 6291 8832，万象城店可用，有效期至 2027-01-20'), false);

  const douyin = parseLiveCardText('抖音团购：星聚会KTV 3小时欢唱代金券，核销码 DY884920，有效期至 2027-01-15');
  assert.equal(douyin.kind, 'ticket');
  assert.equal(douyin.details.subtype, 'voucher');
  assert.equal(douyin.primary_code, 'DY884920');
  assert.equal(douyin.details.platform, '抖音');

  const xhs = parseLiveCardText('小红书下单：奇境密室逃脱双人票 兑换码 XHS9921 剩余15天');
  assert.equal(xhs.kind, 'ticket');
  assert.equal(xhs.details.subtype, 'voucher');
  assert.equal(xhs.primary_code, 'XHS9921');
  assert.equal(xhs.details.platform, '小红书');
  assert.ok(xhs.details.valid_until);

  const klook = parseLiveCardText('Klook Activity Voucher Booking Ref: KLK883920 Valid until 2027-02-01 Sunway Lagoon Ticket');
  assert.equal(klook.kind, 'ticket');
  assert.equal(klook.details.subtype, 'voucher');
  assert.equal(klook.primary_code, 'KLK883920');
  assert.equal(klook.details.valid_until, '2027-02-01');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const ingested = await svc.ingestInput({ text: '【美团团购】太二酸菜鱼双人套餐券，券码 6291 8832，万象城店可用，有效期至 2027-01-20' });
  assert.ok(ingested.card.planner_task_id);
  const remTask = await getSql(testDb, 'SELECT title, date, start_time FROM planner_tasks WHERE id = ?', [ingested.card.planner_task_id]);
  assert.equal(remTask.date, '2027-01-17'); // valid_until - 3 days!
  assert.ok(remTask.title.includes('即将到期'));

  // scheduleCard moves linked planner task to chosen date/time
  const scheduled = await svc.scheduleCard(ingested.card.id, { date: '2027-01-05', time: '18:30' });
  assert.equal(scheduled.card.details.planned_date, '2027-01-05');
  const plannedTask = await getSql(testDb, 'SELECT title, date, start_time FROM planner_tasks WHERE id = ?', [ingested.card.planner_task_id]);
  assert.equal(plannedTask.date, '2027-01-05');
  assert.equal(plannedTask.start_time, '18:30');
  assert.ok(plannedTask.title.includes('去用券'));

  await new Promise(resolve => testDb.close(resolve));
});

test('Hardening 2: true two-way sync (planner -> card, reopenCard, zero-orphan deleteCard)', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: svc }));
  app.use('/api', (req, res, next) => dbContext.run({ db: testDb, finance: fin, liveCards: svc }, () => next()), liveCardsRouter, crudRouter);
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token' };

  try {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const created = await svc.ingestInput({ text: `【铁路12306】${todayStr} G1234次 深圳北23:10开-广州南23:46到，05车12F号，检票口B12。` });
    const cardId = created.card.id;
    const taskId = created.card.planner_task_id;
    assert.ok(taskId);

    // 1. Completing task via widget-action marks live card completed!
    await fetch(`${base}/api/shortcut/widget-action`, {
      method: 'POST',
      headers: { ...authHdr, 'Content-Type': 'text/plain' },
      body: `toggle_task:${taskId}`
    });
    let cardRow = await getSql(testDb, 'SELECT status FROM live_cards WHERE id = ?', [cardId]);
    assert.equal(cardRow.status, 'completed');

    // 2. Unchecking task via crud /api/planner_tasks restores live card!
    await fetch(`${base}/api/planner_tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: taskId, done: 0, status: 'pending' })
    });
    cardRow = await getSql(testDb, 'SELECT status FROM live_cards WHERE id = ?', [cardId]);
    assert.equal(cardRow.status, 'active');

    // 3. Complete card then reopen via /api/live-cards/:id/reopen restores planner task too
    await fetch(`${base}/api/live-cards/${cardId}/complete`, { method: 'POST' });
    let taskRow = await getSql(testDb, 'SELECT done FROM planner_tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.done, 1);
    await fetch(`${base}/api/live-cards/${cardId}/reopen`, { method: 'POST' });
    taskRow = await getSql(testDb, 'SELECT done FROM planner_tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.done, 0);

    // 4. Expired flight card can be reopened and survives immediate bootstrap() autoExpireCards()
    const expiredFlight = await svc.ingestInput({
      text: '【航旅纵横】南航 CZ3101 2020-01-01 广州白云T2 08:00起飞 - 北京大兴 11:05到达 登机口 A12 座位 12A'
    });
    await runSql(testDb, 'UPDATE live_cards SET expires_at = ? WHERE id = ?', ['2020-01-01T12:00:00.000Z', expiredFlight.card.id]);
    await svc.autoExpireCards();
    let expRow = await getSql(testDb, 'SELECT status FROM live_cards WHERE id = ?', [expiredFlight.card.id]);
    assert.equal(expRow.status, 'expired');

    const reopenRes = await fetch(`${base}/api/live-cards/${expiredFlight.card.id}/reopen`, { method: 'POST' });
    assert.equal(reopenRes.status, 200);
    const bootAfterReopen = await svc.bootstrap();
    assert.ok(bootAfterReopen.cards.some(c => c.id === expiredFlight.card.id && c.status === 'active'));
    assert.ok(bootAfterReopen.deck.some(d => d.id === expiredFlight.card.id));
    expRow = await getSql(testDb, 'SELECT status, expires_at FROM live_cards WHERE id = ?', [expiredFlight.card.id]);
    assert.equal(expRow.status, 'active');
    assert.ok(Date.parse(expRow.expires_at) > Date.now() + 20 * 3600000);

    // 5. Deleting live card cascade soft-deletes auto-generated planner_lc_* task (zero orphans!)
    await fetch(`${base}/api/live-cards/${cardId}`, { method: 'DELETE' });
    taskRow = await getSql(testDb, 'SELECT deleted_at FROM planner_tasks WHERE id = ?', [taskId]);
    assert.ok(taskRow.deleted_at);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Hardening 3: strict 1-to-1 finance matching (no false taxi->train, no double bind) & reverse link', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  // Taxi expense (category: 出行) must NOT false-match G1234 train card!
  await fin.save({
    flow: 'expense',
    amount: 24,
    currency: 'CNY',
    category: '出行',
    date: todayStr,
    merchant: '滴滴出行',
    status: 'confirmed'
  });
  const trainRes = await svc.ingestInput({ text: `【铁路12306】${todayStr} G1234次 深圳北23:10开，05车12F号` });
  assert.equal(trainRes.card.finance_tx_id, '');

  // One Luckin Coffee expense must bind to at most ONE food card
  const luckinTx = await fin.save({
    flow: 'expense',
    amount: 9.9,
    currency: 'CNY',
    category: '吃饭',
    date: todayStr,
    merchant: '瑞幸咖啡',
    status: 'confirmed'
  });
  const coffee1 = await svc.ingestInput({ text: '瑞幸咖啡 取餐码 T11 生椰拿铁' });
  const coffee2 = await svc.ingestInput({ text: '瑞幸咖啡 取餐码 T12 美式咖啡' });
  assert.equal(coffee1.card.finance_tx_id, luckinTx.record.id);
  assert.equal(coffee2.card.finance_tx_id, '');

  // Reverse link: voucher arrives BEFORE payment, then payment links back to voucher
  const voucherRes = await svc.ingestInput({ text: '【美团团购】喜茶双杯券，券码 99881122，有效期至 2027-02-10' });
  assert.equal(voucherRes.card.finance_tx_id, '');
  const heyteaTx = await fin.save({
    flow: 'expense',
    amount: 32,
    currency: 'CNY',
    category: '吃饭',
    date: todayStr,
    merchant: '喜茶万象城店',
    status: 'confirmed'
  });
  const linked = await svc.linkFinanceTransactionReverse(heyteaTx.record);
  assert.equal(linked.id, voucherRes.card.id);
  assert.equal(linked.finance_tx_id, heyteaTx.record.id);

  await new Promise(resolve => testDb.close(resolve));
});

test('Hardening 4: unified POST /api/shortcut/capture routes pure voucher, combined bill+voucher, and pure bill cleanly', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: svc }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    // Case 1: Pure voucher screenshot (no payment) -> creates card + expiry planner task, ZERO bogus bills!
    const pureCardRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '抖音团购：奈雪的茶双杯套餐券，核销码 DY771234，万达店可用，有效期至 2027-01-25'
      })
    });
    const pureCardData = await pureCardRes.json();
    assert.equal(pureCardRes.status, 200);
    assert.equal(pureCardData.mode, 'live_card');
    assert.equal(pureCardData.card.primary_code, 'DY771234');
    assert.equal((await fin.transactions()).length, 0);

    // Case 2: Combined receipt (payment amount + voucher code in 1 screen) -> BOTH bill + card + planner in 1 shot!
    const bothRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '【美团团购】太二酸菜鱼双人套餐券，万象城店，券码 62918832，有效期至 2027-01-20，付款成功 ¥128.00'
      })
    });
    const bothData = await bothRes.json();
    assert.equal(bothRes.status, 200);
    assert.equal(bothData.mode, 'both');
    assert.equal(bothData.record.amount_minor, 12800);
    assert.equal(bothData.card.finance_tx_id, bothData.record.id);
    assert.ok(bothData.card.planner_task_id);

    // Case 3: Pure payment arrives later -> records bill & reverse-links earlier unlinked voucher!
    const billOnlyRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json', 'Idempotency-Key': 'cap-nyx-1' },
      body: JSON.stringify({
        source: 'notification',
        app: '微信',
        title: '微信支付',
        body: '已支付¥29.90 奈雪的茶',
        received_at: new Date().toISOString()
      })
    });
    const billOnlyData = await billOnlyRes.json();
    assert.equal(billOnlyRes.status, 200);
    assert.equal(billOnlyData.mode, 'bill');
    assert.equal(billOnlyData.linked_live_card.id, pureCardData.card.id);
    assert.equal(billOnlyData.linked_live_card.finance_tx_id, billOnlyData.record.id);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Hardening 5: legacy POST /api/shortcut/bill (?async=1 & notification) supports zero-edit 3-way routing and OTP guard', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: svc }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    // 1. Pure voucher OCR via legacy /api/shortcut/bill?async=1 -> synchronous live card + planner task, 0 bills
    const pureRes = await fetch(`${base}/api/shortcut/bill?async=1`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '抖音团购：奈雪的茶双杯套餐券，核销码 DY992211，万达店可用，有效期至 2027-01-25'
      })
    });
    const pureData = await pureRes.json();
    assert.equal(pureRes.status, 200);
    assert.equal(pureData.queued, undefined);
    assert.equal(pureData.mode, 'live_card');
    assert.equal(pureData.action, 'live_card');
    assert.equal(pureData.record, null);
    assert.equal(pureData.card.primary_code, 'DY992211');
    assert.ok(pureData.card.planner_task_id);
    assert.equal((await fin.transactions()).length, 0);

    // 2. Combined payment + pickup OCR via legacy /api/shortcut/bill?async=1 -> bill + linked live card
    const bothRes = await fetch(`${base}/api/shortcut/bill?async=1`, {
      method: 'POST',
      headers: { ...authHdr, 'Idempotency-Key': 'bill-luckin-1' },
      body: JSON.stringify({
        source: 'ocr',
        text: '支付成功\n瑞幸咖啡\n¥19.90\n取餐码 A068 制作中 前方还有3杯\n2026-12-17'
      })
    });
    const bothData = await bothRes.json();
    assert.equal(bothRes.status, 200);
    assert.equal(bothData.action, 'recorded');
    assert.equal(bothData.mode, 'both');
    assert.equal(bothData.record.amount_minor, 1990);
    assert.equal(bothData.live_card.primary_code, 'A068');
    assert.equal(bothData.live_card.finance_tx_id, bothData.record.id);
    assert.ok(bothData.message.includes('A068'));

    // 3. Pure payment notification via /api/shortcut/bill -> reverse-links earlier DY992211 voucher
    const payRes = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: { ...authHdr, 'Idempotency-Key': 'bill-nyx-rev-1' },
      body: JSON.stringify({
        source: 'notification',
        app: '微信',
        title: '微信支付',
        body: '已支付¥29.90 奈雪的茶',
        received_at: new Date().toISOString()
      })
    });
    const payData = await payRes.json();
    assert.equal(payRes.status, 200);
    assert.equal(payData.action, 'recorded');
    assert.equal(payData.live_card.id, pureData.card.id);
    assert.equal(payData.live_card.finance_tx_id, payData.record.id);

    // 4. Non-payment parcel pickup notification via /api/shortcut/bill -> live card only, 0 bills added
    const txCountBefore = (await fin.transactions()).length;
    const pickupRes = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: { ...authHdr, 'Idempotency-Key': 'bill-cainiao-1' },
      body: JSON.stringify({
        source: 'notification',
        app: '微信',
        title: '菜鸟驿站',
        body: '您的顺丰包裹已到东门菜鸟驿站，取件码 5-2-3018，请尽快领取',
        received_at: new Date().toISOString()
      })
    });
    const pickupData = await pickupRes.json();
    assert.equal(pickupRes.status, 200);
    assert.equal(pickupData.ignored, false);
    assert.equal(pickupData.mode, 'live_card');
    assert.equal(pickupData.action, 'live_card');
    assert.equal(pickupData.record, null);
    assert.equal(pickupData.card.kind, 'parcel');
    assert.equal(pickupData.card.primary_code, '5-2-3018');
    assert.equal((await fin.transactions()).length, txCountBefore);

    // 5. OTP security notification via /api/shortcut/bill -> ignored, 0 bills & 0 cards added
    const cardsCountBefore = (await svc.listCards()).length;
    const otpRes = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: { ...authHdr, 'Idempotency-Key': 'bill-otp-1' },
      body: JSON.stringify({
        source: 'notification',
        app: '支付宝',
        title: '安全校验',
        body: '支付验证码 654321，金额18.60元，切勿泄露',
        received_at: new Date().toISOString()
      })
    });
    const otpData = await otpRes.json();
    assert.equal(otpRes.status, 200);
    assert.equal(otpData.ignored, true);
    assert.equal(otpData.record, null);
    assert.equal(otpData.live_card, undefined);
    assert.equal((await svc.listCards()).length, cardsCountBefore);
    assert.equal((await fin.transactions()).length, txCountBefore);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Hardening 6: deep links, labels, Amap nav & WeChat hash links resolve cleanly for all 12 priority Apps', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  try {
    const dy = await svc.ingestInput({ text: '抖音团购：星聚会KTV欢唱券，核销码 DY884920，南山万象店可用，有效期至 2027-01-25' });
    assert.equal(dy.card.deep_link, 'snssdk1128://');
    assert.equal(dy.card.deep_link_label, '打开抖音');
    assert.ok(dy.card.nav_link.startsWith('iosamap://poi?'));

    const dp = await svc.ingestInput({ text: '【大众点评】海底捞火锅双人餐，核销码 DP998122，万象天地店可用，有效期至 2027-01-25' });
    assert.equal(dp.card.deep_link, 'dianping://');
    assert.equal(dp.card.deep_link_label, '打开大众点评');
    assert.ok(dp.card.nav_link.startsWith('iosamap://poi?'));

    const mt = await svc.ingestInput({ text: '【美团团购】太二酸菜鱼双人套餐券，券码 6291 8832，万象城店可用，有效期至 2027-01-20' });
    assert.equal(mt.card.deep_link, 'imeituan://');
    assert.equal(mt.card.deep_link_label, '打开美团');
    assert.ok(mt.card.nav_link.startsWith('iosamap://poi?'));

    const tr = await svc.ingestInput({ text: '【铁路12306】2026-12-20 G1234次 深圳北14:10开-广州南14:46到，05车12F号，检票口B12。' });
    assert.equal(tr.card.deep_link, 'cn.12306://');
    assert.equal(tr.card.deep_link_label, '打开12306');
    assert.ok(tr.card.nav_link.startsWith('iosamap://poi?'));

    const xc = await svc.ingestInput({ text: '【携程旅行】东航 MU5102 2026-12-22 上海虹桥T2 09:30起飞 - 北京首都T2 11:45到达，登机口 C22' });
    assert.equal(xc.card.deep_link, 'CtripWireless://');
    assert.equal(xc.card.deep_link_label, '打开携程');

    const didi = await svc.ingestInput({ kind: 'ticket', title: '滴滴特惠快车乘车券', primary_code: 'DD5566', source_app: '滴滴' });
    assert.equal(didi.card.deep_link, 'diditaxi://');
    assert.equal(didi.card.deep_link_label, '打开滴滴');

    const tb = await svc.ingestInput({ text: '淘宝团购：星巴克两杯兑换券，核销码 TB778899，有效期至 2027-02-01' });
    assert.equal(tb.card.deep_link, 'taobao://');
    assert.equal(tb.card.deep_link_label, '打开淘宝');

    const xy = await svc.ingestInput({ text: '【闲鱼】顺丰快递已到西区门口取件点，取件码 9-1-2088' });
    assert.equal(xy.card.deep_link, 'fleamarket://');
    assert.equal(xy.card.deep_link_label, '打开闲鱼');

    const xhs = await svc.ingestInput({ text: '小红书下单：精品咖啡体验券，核销码 XHS334455，有效期至 2027-01-30' });
    assert.equal(xhs.card.deep_link, 'xhsdiscover://');
    assert.equal(xhs.card.deep_link_label, '打开小红书');

    const gd = await svc.ingestInput({ kind: 'train', title: '高德打车行程', primary_code: 'GD01', source_app: '高德地图' });
    assert.equal(gd.card.deep_link, 'iosamap://');
    assert.equal(gd.card.deep_link_label, '打开高德地图');

    const jd = await svc.ingestInput({ text: '【京东】您的包裹已到达南门快递柜，取件码 667788' });
    assert.equal(jd.card.deep_link, 'openapp.jdmobile://');
    assert.equal(jd.card.deep_link_label, '打开京东');

    const pdd = await svc.ingestInput({ text: '【拼多多】您的快递已放东门自提点，取件码 3-4-9901' });
    assert.equal(pdd.card.deep_link, 'pinduoduo://');
    assert.equal(pdd.card.deep_link_label, '打开拼多多');

    const savedHash = await svc.saveBrandLink({
      display_name: '霸王茶姬',
      target_url: '#小程序://霸王茶姬/abc123',
      keywords: '霸王茶姬'
    });
    assert.equal(savedHash.link_type, 'wechat_miniprogram');
    const bw = await svc.ingestInput({ text: '霸王茶姬(万达店) 订单制作中，取茶码 A086，前方还有3杯' });
    assert.equal(bw.card.deep_link, '#小程序://霸王茶姬/abc123');
    assert.equal(bw.card.deep_link_label, '打开微信小程序');
  } finally {
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Hardening 7: extended domestic & MY/SG App deep links resolve cleanly (Eleme, Damai, Qunar, Variflight, Luckin, McDonalds, KFC, Hema, Dewu, Hellobike, Shopee, Lazada, Foodpanda, Klook, TNG)', async () => {
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  try {
    const cases = [
      [{ text: '大麦演出《周杰伦演唱会》2026-12-25 19:30 奥体中心体育场 1排2座 取票码 DM9988' }, 'damai://', '打开大麦'],
      [{ text: '【去哪儿旅行】南航 CZ3101 2026-12-26 广州白云T2 08:00起飞 - 北京大兴 11:05到达 登机口 A12' }, 'qunariphone://', '打开去哪儿'],
      [{ text: '【飞常准】国航 CA1502 2026-12-27 上海浦东T2 10:00起飞 - 北京首都T3 12:15到达 登机口 D08' }, 'variflight://', '打开飞常准'],
      [{ text: '瑞幸咖啡 取餐码 L092 制作中 前方还有2杯' }, 'luckincoffee://', '打开瑞幸咖啡'],
      [{ text: '麦当劳(万达店) 取餐码 M108 制作中 前方还有1杯' }, 'mcdonaldscn://', '打开麦当劳'],
      [{ text: '肯德基 取餐码 K204 制作中' }, 'kfcapp://', '打开肯德基'],
      [{ text: '得物快递已到北门自提柜 取件码 7-1-4402' }, 'dewuapp://', '打开得物'],
      [{ text: '【Shopee】您的包裹已到小区自提点 取件码 SHP8891' }, 'shopeemy://', '打开Shopee'],
      [{ text: '【Lazada】您的快递已送达门卫处 取件码 LZD7721' }, 'lazada://', '打开Lazada'],
      [{ text: 'Klook团购：新加坡环球影城门票，Voucher Code KLK4455，有效期至 2027-02-01' }, 'klook://', '打开Klook'],
      [{ kind: 'food', title: '饿了么外卖自提', primary_code: 'EL88', source_app: '饿了么' }, 'eleme://', '打开饿了么'],
      [{ kind: 'food', title: '盒马鲜生自提单', primary_code: 'HM12', source_app: '盒马' }, 'wdkhema://', '打开盒马'],
      [{ kind: 'train', title: '哈啰顺风车行程', primary_code: 'HL01', source_app: '哈啰' }, 'hellobike://', '打开哈啰'],
      [{ kind: 'food', title: 'Foodpanda 自取订单', primary_code: 'FP32', source_app: 'Foodpanda' }, 'foodpanda://', '打开Foodpanda'],
      [{ kind: 'ticket', title: 'TNG 电子抵用券', primary_code: 'TNG99', source_app: 'TNG' }, 'tngdwallet://', '打开TNG']
    ];
    for (const [payload, expectedLink, expectedLabel] of cases) {
      const res = await svc.ingestInput(payload);
      assert.equal(res.card.deep_link, expectedLink);
      assert.equal(res.card.deep_link_label, expectedLabel);
    }

    // Unbound mini-program food/milk-tea brand falls back directly to WeChat (weixin://)
    const heytea = await svc.ingestInput({ text: '喜茶(万象城店) 订单制作中，取茶码 H088，前方还有2杯' });
    assert.equal(heytea.card.deep_link, 'weixin://');
    assert.equal(heytea.card.deep_link_label, '打开微信');

    // Medicine card with "解毒" in its name must NOT falsely match 得物
    const med = await svc.ingestInput({ text: '用药提醒：清热解毒颗粒 1袋 饭后 20:00' });
    assert.equal(med.card.kind, 'medicine');
    assert.equal(med.card.deep_link, '');
  } finally {
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: Ctrip flight screenshot OCR (H01601->HO1601, year rollover, terminals, duration, booking_ref, no TNG hijack)', async () => {
  const rowMajorOcr = [
    '16:55',
    '新加坡 添加行程 我的线路 更多',
    '¥ 外币兑换 WIFI 电话卡 旅游险 免税购物',
    '1月4日 周一 前往 新加坡',
    'AI行程规划 根据您的订单，为您生成线路 去规划',
    '吉祥航空 H01601 已出票',
    '09:30 15:10',
    '上海浦东T2 5小时40分 新加坡樟宜T4',
    '出行人 XUE/HAO 预订号 PHNYJX',
    '订单详情 在线选座 行李规定 退改政策',
    '前往上海浦东 T2 新客最高立减 48 元 预订送机',
    '查看全部订单'
  ].join('\n');

  const colMajorOcr = [
    '16:55',
    '1月4日 周一',
    '吉祥航空 HO1601',
    '已出票',
    '09:30',
    '上海浦东T2',
    '5小时40分',
    '15:10',
    '新加坡樟宜T4',
    '出行人',
    'XUE/HAO',
    '预订号',
    'PHNYJX',
    '在线选座 行李规定 退改政策'
  ].join('\n');

  for (const ocrText of [rowMajorOcr, colMajorOcr]) {
    const parsed = parseLiveCardText(ocrText, { fallback_date: '2026-12-17' });
    assert.ok(parsed);
    assert.equal(parsed.kind, 'flight');
    assert.equal(parsed.details.airline, '吉祥航空');
    assert.equal(parsed.details.flight_no, 'HO1601');
    assert.equal(parsed.details.event_date, '2027-01-04');
    assert.equal(parsed.details.event_date_label, '1月4日 周一');
    assert.equal(parsed.details.from_airport, '上海浦东');
    assert.equal(parsed.details.from_terminal, 'T2');
    assert.equal(parsed.details.to_airport, '新加坡樟宜');
    assert.equal(parsed.details.to_terminal, 'T4');
    assert.equal(parsed.details.depart_time, '09:30');
    assert.equal(parsed.details.arrive_time, '15:10');
    assert.equal(parsed.details.duration, '5小时40分');
    assert.equal(parsed.details.booking_ref, 'PHNYJX');
    assert.equal(parsed.details.passenger, 'XUE/HAO');
    assert.equal(parsed.details.ticket_status, '已出票');
    assert.equal(parsed.details.platform, '携程');
  }

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: svc }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    const ing = await svc.ingestInput({ text: rowMajorOcr });
    assert.equal(ing.card.deep_link, 'CtripWireless://');
    assert.equal(ing.card.deep_link_label, '打开携程');
    assert.equal(ing.card.nav_label, '上海浦东 T2');
    assert.notEqual(ing.card.deep_link, 'tngdwallet://');

    const billRes = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', text: rowMajorOcr })
    }).then(r => r.json());
    assert.equal(billRes.success, true);
    assert.equal(billRes.mode, 'live_card');
    assert.equal(billRes.record, null);

    const capRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', text: rowMajorOcr })
    }).then(r => r.json());
    assert.equal(capRes.success, true);
    assert.equal(capRes.mode, 'live_card');
    assert.equal(capRes.deep_link, 'CtripWireless://');
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: 0-yuan coupon offset & standalone pickup code 296 never book as CNY 296 expense; multi-line train parses cleanly', async () => {
  const teaOcr = [
    '霸王茶姬(万达店)',
    '296',
    '取茶码',
    '制作中，前方还有3杯',
    '伯牙绝弦(少冰)',
    '抖音团购抵扣，实付0元'
  ].join('\n');

  assert.equal(isZeroYuanPayment(teaOcr), true);
  assert.equal(hasPaymentEvidence(teaOcr), false);

  const billProbe = parseBillText(teaOcr, { source: 'ocr' });
  assert.equal(billProbe.amount, null);
  assert.equal(billProbe.status, 'excluded');

  const teaCard = parseLiveCardText(teaOcr);
  assert.ok(teaCard);
  assert.equal(teaCard.kind, 'food');
  assert.equal(teaCard.primary_code, '296');
  assert.ok(teaCard.details.brand.includes('霸王茶姬'));
  assert.ok(teaCard.details.items.includes('伯牙绝弦'));
  assert.equal(teaCard.details.cups_ahead, 3);

  // Multi-line 12306/Ctrip train OCR with iPhone status bar clock 16:55 at top
  const trainOcr = [
    '16:55',
    '1月4日 周一',
    'G1234',
    '16:40',
    '深圳北站',
    '36分',
    '17:16',
    '广州南站',
    '检票口 B12',
    '05车 12F号 二等座',
    '乘车人 张三'
  ].join('\n');
  const train = parseLiveCardText(trainOcr, { fallback_date: '2026-12-17' });
  assert.ok(train);
  assert.equal(train.kind, 'train');
  assert.equal(train.details.from_station, '深圳北');
  assert.equal(train.details.to_station, '广州南');
  assert.equal(train.details.depart_time, '16:40');
  assert.equal(train.details.arrive_time, '17:16');
  assert.equal(train.details.duration, '36分');
  assert.equal(train.details.check_in_gate, 'B12');
  assert.equal(train.details.carriage, '05车');
  assert.equal(train.details.seat, '12F');
  assert.equal(train.details.seat_class, '二等座');
  assert.equal(train.details.passenger, '张三');
  assert.equal(train.details.event_date, '2027-01-04');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, { widgetDb: testDb, liveCards: svc }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    const res1 = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', text: teaOcr })
    }).then(r => r.json());
    assert.equal(res1.success, true);
    assert.equal(res1.mode, 'live_card');
    assert.equal(res1.card.primary_code, '296');
    assert.notEqual(res1.card.deep_link, 'snssdk1128://'); // Douyin coupon-offset text must not hijack tea shop link

    // Simulate image OCR returning is_transaction:false + zero-yuan tea caption via /capture
    const fakeImgApp = express();
    fakeImgApp.use(express.json());
    fakeImgApp.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
      widgetDb: testDb,
      liveCards: svc,
      requestAI: async () => ({
        is_transaction: false,
        amount: null,
        merchant: '霸王茶姬',
        note: '抖音团购抵扣，实付0元',
        raw_text: teaOcr
      })
    }));
    const imgSrv = await new Promise(resolve => { const s = fakeImgApp.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const imgRes = await fetch(`http://127.0.0.1:${imgSrv.address().port}/api/shortcut/capture`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ source: 'ocr', imageBase64: 'data:image/jpeg;base64,/9j/4AAQ' })
      }).then(r => r.json());
      assert.equal(imgRes.success, true);
      assert.equal(imgRes.mode, 'live_card');
      assert.equal(imgRes.card.primary_code, '296');
    } finally {
      await new Promise(resolve => imgSrv.close(resolve));
    }

    const moneyCount = await getSql(testDb, 'SELECT COUNT(*) AS c FROM money_records WHERE deleted_at IS NULL');
    assert.equal(Number(moneyCount.c), 0, '0-yuan pickup code screenshot must NEVER create a money_records row');
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: ticket/voucher/medicine OCR status-bar clock guard, unquoted movie titles & UI fingerprints', async () => {
  // 1) Movie ticket screenshot with leading 16:55 status bar, NO 《》, time range 19:30-21:54, Maoyan UI fingerprints
  const maoyanScreen = [
    '16:55 5G 84%',
    '电影票详情',
    '待观影',
    '哪吒之魔童闹海 国语 2D',
    '2027-01-05 周二 19:30-21:54',
    '万达影城(南山店)',
    '激光3号厅 7排08座',
    '取票码',
    '8842 1903',
    '自助取票机 观影指南 申请退票'
  ].join('\n');
  const movie = parseLiveCardText(maoyanScreen);
  assert.ok(movie);
  assert.equal(movie.kind, 'ticket');
  assert.equal(movie.details.subtype, 'show');
  assert.equal(movie.details.event_name, '哪吒之魔童闹海');
  assert.equal(movie.details.start_time, '19:30');
  assert.equal(movie.details.platform, '猫眼');
  assert.equal(movie.primary_code, '88421903');
  assert.ok(movie.end_time && movie.end_time.includes('21:54'));

  // 2) Taopiaopiao UI fingerprints + unquoted movie title
  const tppScreen = [
    '09:41',
    '电子票',
    '封神第二部：战火西岐',
    '2027-01-06 20:00开场',
    'CGV影城(海岸城店) IMAX厅 5排06座',
    '取票码 TP771122',
    '淘麦VIP 票根纪念 选座购票'
  ].join('\n');
  const tpp = parseLiveCardText(tppScreen);
  assert.equal(tpp.details.event_name, '封神第二部：战火西岐');
  assert.equal(tpp.details.start_time, '20:00');
  assert.equal(tpp.details.platform, '淘票票');

  // 3) Meituan / Douyin / Dianping voucher screenshots: status bar + business hours must NOT pollute start_time; UI fingerprints match deep link
  const mtVoucher = [
    '16:55',
    '团购详情',
    '待使用',
    '太二老坛子酸菜鱼双人套餐',
    '6291 8832',
    '券码',
    '有效期至 2027-01-20',
    '营业时间 10:00-22:00',
    '美团神券 极速退 随时退 过期自动退'
  ].join('\n');
  const dyVoucher = [
    '18:20',
    '券码详情',
    '星聚会KTV 3小时欢唱套餐券',
    '核销码 DY990123',
    '有效期至 2027-01-25',
    '出示券码给商家核销 抖音生活服务 随心团'
  ].join('\n');
  const dpVoucher = [
    '12:15',
    '团购详情',
    '炭火烤肉双人餐',
    '券码 DP556677',
    '有效期至 2027-02-01',
    '必吃榜 黑珍珠 打卡收藏 写评价'
  ].join('\n');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  try {
    const rMovie = await svc.ingestInput({ text: maoyanScreen });
    assert.equal(rMovie.card.deep_link, 'meituanmovie://');
    assert.equal(rMovie.card.deep_link_label, '打开猫眼');

    const rTpp = await svc.ingestInput({ text: tppScreen });
    assert.equal(rTpp.card.deep_link, 'taopiaopiao://');

    const rMt = await svc.ingestInput({ text: mtVoucher });
    assert.equal(rMt.card.details.subtype, 'voucher');
    assert.equal(rMt.card.details.start_time, '');
    assert.equal(rMt.card.event_time, null);
    assert.equal(rMt.card.title, '太二老坛子酸菜鱼双人套餐');
    assert.equal(rMt.card.deep_link, 'imeituan://');

    const rDy = await svc.ingestInput({ text: dyVoucher });
    assert.equal(rDy.card.details.subtype, 'voucher');
    assert.equal(rDy.card.deep_link, 'snssdk1128://');

    const rDp = await svc.ingestInput({ text: dpVoucher });
    assert.equal(rDp.card.details.subtype, 'voucher');
    assert.equal(rDp.card.deep_link, 'dianping://');
  } finally {
    await new Promise(resolve => testDb.close(resolve));
  }

  // 4) Medicine OCR with status bar clock 09:41 must NOT leak into schedule_time
  const medNoTime = parseLiveCardText('09:41\n用药提醒\n阿莫西林胶囊 每次2粒 饭后');
  assert.equal(medNoTime.kind, 'medicine');
  assert.equal(medNoTime.details.medicine_name, '阿莫西林胶囊');
  assert.equal(medNoTime.details.schedule_time, '');

  const medWithTime = parseLiveCardText('09:41 5G\n今日待服\n维生素C泡腾片 1片 睡前\n提醒时间 20:30');
  assert.equal(medWithTime.details.medicine_name, '维生素C泡腾片');
  assert.equal(medWithTime.details.schedule_time, '20:30');
});

test('Regression: restaurant queue inputs remain disabled while AI fallback still returns null for retired queue', async () => {
  const qScreen = [
    '18:24',
    '排队详情',
    '海底捞火锅(海岸城店)',
    '南山区文心五路33号海岸城购物中心4楼L402',
    'A128',
    '排队号',
    '小桌 · 前方还有 4 桌 · 预计等待 18 分钟',
    '必吃榜 写评价'
  ].join('\n');

  assert.equal(parseLiveCardText(qScreen), null);

  const filteredOut = await parseLiveCardSmart(qScreen, {
    callAI: async () => ({
      kind: 'queue',
      title: '海底捞火锅(海岸城店)',
      primary_code: 'A128',
      details: { restaurant: '海底捞火锅(海岸城店)', queue_no: 'A128' }
    })
  });
  assert.equal(filteredOut, null);
});

test('Regression: parcel Taobao/PDD/JD/Cainiao/HiveBox UI fingerprints, address fallbacks, AI fallback & buildLiveDeck details', async () => {
  const tbScreen = [
    '15:10',
    '订单详情',
    '待取件',
    '3-2-1048',
    '取件码',
    '菜鸟驿站(南门3号店)',
    '北苑A栋楼下东侧 · 营业时间 09:00-21:00',
    '88VIP 官方立减 延长收货 联系卖家'
  ].join('\n');
  const pddScreen = [
    '15:12',
    '待取件',
    '出库码 5-1-2088',
    '兔喜生活(东门2号店)',
    '东门商业街8号底商',
    '百亿补贴 多多钱包 拼单成功 去拼单'
  ].join('\n');
  const jdScreen = [
    '15:14',
    '待取件',
    '取件码 667788',
    '西区2栋门口丰巢智能柜',
    '2号柜B区12格',
    'PLUS会员 京豆 京东白条 申请售后'
  ].join('\n');
  const cnScreen = [
    '15:16',
    '884 109',
    '取件码',
    '圆通 尾号 1122',
    '东门便利店驿站',
    '东门1栋底商103',
    '身份码取件 菜鸟包裹侠 亲友代取'
  ].join('\n');
  const fcScreen = [
    '15:18',
    '取件凭证',
    '取件码 901122',
    '北门1栋丰巢快递柜3号柜中号格',
    '扫码开柜 远程开柜 免费保管18小时'
  ].join('\n');

  const tb = parseLiveCardText(tbScreen);
  assert.equal(tb.details.location, '北苑A栋楼下东侧');
  assert.equal(tb.details.platform, '淘宝');
  const jd = parseLiveCardText(jdScreen);
  assert.equal(jd.details.location, '西区2栋门口');
  assert.equal(jd.details.cabinet_info, '2号柜B区12格');
  assert.equal(jd.details.platform, '京东');
  const cn = parseLiveCardText(cnScreen);
  assert.equal(cn.primary_code, '884109');
  assert.equal(cn.details.platform, '菜鸟');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const svc = createLiveCardsService(testDb);
  await svc.ready;
  try {
    const rTb = await svc.ingestInput({ text: tbScreen });
    assert.equal(rTb.card.deep_link, 'taobao://');
    const rPdd = await svc.ingestInput({ text: pddScreen });
    assert.equal(rPdd.card.deep_link, 'pinduoduo://');
    const rJd = await svc.ingestInput({ text: jdScreen });
    assert.equal(rJd.card.deep_link, 'openapp.jdmobile://');
    const rCn = await svc.ingestInput({ text: cnScreen });
    assert.equal(rCn.card.deep_link, 'cainiao://');
    const rFc = await svc.ingestInput({ text: fcScreen });
    assert.equal(rFc.card.deep_link, 'sfexpress://');

    const { deck } = buildLiveDeck([rTb.card]);
    assert.equal(deck[0].kind, 'parcel');
    assert.equal(deck[0].details.station_name, '菜鸟驿站(南门3号店)');
    assert.equal(deck[0].details.location, '北苑A栋楼下东侧');
  } finally {
    await new Promise(resolve => testDb.close(resolve));
  }

  // Missing station/address -> confidence < 0.75 -> AI enriches station & location while preserving pickup_code
  let parcelAiCalled = false;
  const sparseParcelText = '待取件 出库码 4-3-1099 顺丰包裹';
  const sparseLocal = parseLiveCardText(sparseParcelText);
  assert.ok(sparseLocal.confidence < 0.75);

  const parcelEnriched = await parseLiveCardSmart(sparseParcelText, {
    callAI: async () => {
      parcelAiCalled = true;
      return {
        kind: 'parcel',
        title: '菜鸟驿站(北苑店)',
        subtitle: '北苑5栋102室 · A架1层',
        primary_code: '4-3-1099',
        details: { station_name: '菜鸟驿站(北苑店)', location: '北苑5栋102室', cabinet_info: 'A架1层' }
      };
    }
  });
  assert.equal(parcelAiCalled, true);
  assert.equal(parcelEnriched.primary_code, '4-3-1099');
  assert.equal(parcelEnriched.details.station_name, '菜鸟驿站(北苑店)');
  assert.equal(parcelEnriched.details.location, '北苑5栋102室');

  // Lock screen declutter: full station name extracted, boilerplate "菜鸟驿站取件通知" rejected, cabinet_info never duplicates pickup_code
  const notifSample = '菜鸟驿站取件通知\n您的包裹已到盐城盐都文浩便利店菜鸟驿站，取件码 C2-1594';
  const localStation = parseLiveCardText(notifSample);
  assert.equal(localStation.title, '盐城盐都文浩便利店菜鸟驿站');
  assert.equal(localStation.primary_code, 'C2-1594');
  assert.equal(localStation.details.cabinet_info, '');

  const smartStation = await parseLiveCardSmart(notifSample, {
    callAI: async () => ({
      kind: 'parcel',
      title: '菜鸟驿站取件通知',
      subtitle: '盐城盐都文浩便利店菜鸟驿站',
      primary_code: 'C2-1594',
      details: {
        pickup_code: 'C2-1594',
        station_name: '盐城盐都文浩便利店菜鸟驿站',
        cabinet_info: 'C2-1594'
      }
    })
  });
  assert.equal(smartStation.title, '盐城盐都文浩便利店菜鸟驿站');
  assert.equal(smartStation.primary_code, 'C2-1594');
  assert.equal(smartStation.details.cabinet_info, '');
  assert.equal(smartStation.subtitle.includes('盐城盐都文浩便利店菜鸟驿站'), false);
});

test('Regression: pickup codes (296 / 3 / 84) & menu prices never leak into money_records across parser, Vision 1-shot, /bill & /capture', async () => {
  // Direct text parser guard: bare integer pickup code or menu price without settlement is excluded
  const menuPickup = parseBillText('霸王茶姬\n取茶码 296\n伯牙绝弦(大杯) ¥19\n前方还有3杯\n下单成功 制作中');
  assert.equal(menuPickup.amount, null);
  assert.equal(menuPickup.status, 'excluded');

  const pureCodeText = parseBillText('瑞幸咖啡(南门店)\n取餐码 296\n前方还有 3 杯\n请留意叫号');
  assert.equal(pureCodeText.amount, null);

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  let visionCalls = 0;
  let liveAiCalls = 0;
  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
    widgetDb: testDb,
    liveCards: svc,
    requestAI: async () => {
      visionCalls += 1;
      return {
        is_transaction: true,
        page_type: 'live_card',
        amount: 296,
        currency: 'CNY',
        merchant: '取茶码',
        category: '吃饭',
        raw_text: '霸王茶姬(万象城店)\n取茶码 296\n制作中 前方还有3杯',
        live_card: {
          kind: 'food',
          title: '霸王茶姬(万象城店)',
          subtitle: '取茶码 296 · 前方3杯',
          primary_code: '296',
          source_app: '微信',
          details: { pickup_code: '296', store_name: '霸王茶姬(万象城店)', cups_ahead: 3 }
        }
      };
    },
    callLiveAI: async () => {
      liveAiCalls += 1;
      return null;
    }
  }));

  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    // 1. Food pickup with bare code 296 on /bill -> routed to live_card, 0 money_records
    const billPickup = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '喜茶(天街店)\n取茶码 296\n下单成功 制作中\n前方还有3杯\n伯牙绝弦 ¥19'
      })
    });
    assert.equal(billPickup.status, 200);
    const billPickupData = await billPickup.json();
    assert.equal(billPickupData.mode, 'live_card');
    assert.equal(billPickupData.card?.kind, 'food');
    assert.equal(billPickupData.card?.primary_code, '296');

    // 2. Same screen on /capture -> live_card, still 0 money_records
    const capPickup = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '霸王茶姬(天街店)\n取茶码 84\n下单成功 预计5分钟'
      })
    });
    assert.equal(capPickup.status, 200);
    const capPickupData = await capPickup.json();
    assert.equal(capPickupData.mode, 'live_card');
    assert.equal(capPickupData.card?.primary_code, '84');

    // 3. Screenshot Vision wrongly extracts amount: 296 alongside page_type: 'live_card' -> blocked on /capture & /bill with ZERO duplicate callLiveAI
    const fakeImg = Buffer.from('fake-pickup-image').toString('base64');
    const capImg = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', imageBase64: fakeImg, mimeType: 'image/png' })
    });
    assert.equal(capImg.status, 200);
    const capImgData = await capImg.json();
    assert.equal(capImgData.mode, 'live_card');
    assert.equal(capImgData.card?.primary_code, '296');

    const billImg = await fetch(`${base}/api/shortcut/bill`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', imageBase64: fakeImg, mimeType: 'image/png' })
    });
    assert.equal(billImg.status, 200);
    const billImgData = await billImg.json();
    assert.equal(billImgData.mode, 'live_card');
    assert.equal(visionCalls, 2);
    assert.equal(liveAiCalls, 0);

    const cntRow = await getSql(testDb, 'SELECT COUNT(*) AS cnt FROM money_records WHERE deleted_at IS NULL');
    assert.equal(cntRow.cnt, 0);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: flight destination stops, terminal stop ordering, placeholder/clock sanitization & 0.01s two-stage async enrich', async () => {
  // 1. Duration-split domestic route with newer airport names
  const domFlight = parseLiveCardText([
    '东方航空 MU5201',
    '08:15',
    '上海浦东T1',
    '1小时15分',
    '09:30',
    '盐城南洋',
    '登机口: 待公布',
    '值机柜台: 无',
    '座位: 09:30'
  ].join('\n'));
  assert.ok(domFlight);
  assert.equal(domFlight.kind, 'flight');
  assert.equal(domFlight.details.from_airport, '上海浦东');
  assert.equal(domFlight.details.from_terminal, 'T1');
  assert.equal(domFlight.details.to_airport, '盐城南洋');
  assert.ok(domFlight.title.includes('上海浦东 T1→盐城南洋'));
  assert.equal(domFlight.details.boarding_gate, '');
  assert.equal(domFlight.details.checkin_counter, '');
  assert.equal(domFlight.details.seat, '');

  // 2. Destination has terminal while departure does not -> order preserved (吉隆坡 -> 上海浦东 T2)
  const intlSwapCheck = parseLiveCardText([
    '东方航空 MU540',
    '16:00',
    '吉隆坡',
    '5小时30分',
    '21:30',
    '上海浦东T2'
  ].join('\n'));
  assert.ok(intlSwapCheck);
  assert.equal(intlSwapCheck.details.from_airport, '吉隆坡');
  assert.equal(intlSwapCheck.details.to_airport, '上海浦东');
  assert.equal(intlSwapCheck.details.to_terminal, 'T2');
  assert.ok(intlSwapCheck.title.includes('吉隆坡→上海浦东 T2'));

  // 3. Obscure airport duration-split fallback
  const obscureFlight = parseLiveCardText([
    '中国联航 KN5811',
    '10:00',
    '北京大兴',
    '2小时15分',
    '12:15',
    '威海大水泊'
  ].join('\n'));
  assert.ok(obscureFlight);
  assert.equal(obscureFlight.details.from_airport, '北京大兴');
  assert.equal(obscureFlight.details.to_airport, '威海大水泊');

  // 4. Direct sanitizer unit check & poisoned SQLite row self-healing on read/merge
  const cleaned = sanitizeCardDetails('flight', {
    from_airport: '上海浦东 T2',
    to_airport: '待公布',
    boarding_gate: '待公布',
    checkin_counter: '无',
    seat: '09:30',
    flight_no: 'HO1601'
  });
  assert.equal(cleaned.from_airport, '上海浦东 T2');
  assert.equal(cleaned.to_airport, '');
  assert.equal(cleaned.boarding_gate, '');
  assert.equal(cleaned.checkin_counter, '');
  assert.equal(cleaned.seat, '');
  assert.equal(cleaned.flight_no, 'HO1601');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const partialFlightText = '吉祥航空 HO1601\n2026-01-04\n09:30\n上海浦东T2\n15:10\n登机口 待公布\n值机柜台 无';
  const partialLocal = parseLiveCardText(partialFlightText);
  assert.ok(partialLocal.confidence < 0.75);

  let aiResolveCount = 0;
  let aiDoneResolve;
  const aiDonePromise = new Promise(resolve => { aiDoneResolve = resolve; });

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
    widgetDb: testDb,
    liveCards: svc,
    callLiveAI: async () => {
      aiResolveCount += 1;
      await new Promise(r => setTimeout(r, 25));
      const result = {
        kind: 'flight',
        title: '吉祥航空 HO1601',
        subtitle: '上海浦东 T2 → 新加坡樟宜 T4 · 5小时40分',
        primary_code: 'HO1601',
        badge_text: '已出票',
        details: {
          flight_no: 'HO1601',
          from_airport: '上海浦东 T2',
          to_airport: '新加坡樟宜 T4',
          dep_time: '09:30',
          arr_time: '15:10',
          boarding_gate: '待公布',
          checkin_counter: '无',
          seat: '09:30',
          duration: '5小时40分',
          booking_ref: 'PHNYJX'
        }
      };
      setTimeout(aiDoneResolve, 15);
      return result;
    }
  }));

  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    // Seed a legacy poisoned DB row and confirm getCard/listCards sanitize it on read
    await runSql(testDb, `INSERT INTO live_cards (id, kind, title, subtitle, primary_code, status, details_json)
      VALUES ('poison-flight-1', 'flight', '吉祥航空 HO1601', '上海浦东 T2', 'HO1601', 'active', ?)`, [
      JSON.stringify({
        flight_no: 'HO1601',
        from_airport: '上海浦东 T2',
        boarding_gate: '待公布',
        checkin_counter: '无',
        seat: '09:30'
      })
    ]);
    const poisonedList = await svc.listCards({ status: 'active' });
    const poisonedRead = poisonedList.find(c => c.id === 'poison-flight-1');
    assert.ok(poisonedRead);
    assert.equal(poisonedRead.details.boarding_gate, '');
    assert.equal(poisonedRead.details.checkin_counter, '');
    assert.equal(poisonedRead.details.seat, '');

    // 5. Two-stage 0.01s fast capture (?async=1) returns immediately, then enriches in background
    const startMs = performance.now();
    const fastRes = await fetch(`${base}/api/shortcut/capture?async=1`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ source: 'ocr', text: partialFlightText })
    });
    const roundTripMs = performance.now() - startMs;
    assert.equal(fastRes.status, 200);
    const fastData = await fastRes.json();
    assert.equal(fastData.mode, 'live_card');
    assert.equal(fastData.ai_enriching, true);
    assert.ok(roundTripMs < 100, `expected <100ms fast capture, got ${roundTripMs.toFixed(1)}ms`);
    assert.equal(fastData.card.details.boarding_gate, '');

    await aiDonePromise;
    await new Promise(r => setTimeout(r, 30));
    assert.equal(aiResolveCount, 1);

    const activeList = await svc.listCards({ status: 'active' });
    const enrichedCard = activeList.find(c => c.id === fastData.card.id);
    assert.ok(enrichedCard);
    assert.equal(enrichedCard.details.to_airport, '新加坡樟宜 T4');
    assert.equal(enrichedCard.details.booking_ref, 'PHNYJX');
    assert.equal(enrichedCard.details.boarding_gate, '');
    assert.equal(enrichedCard.details.checkin_counter, '');
    assert.equal(enrichedCard.details.seat, '');
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: semantic accuracy (Luckin store, Haidilao queue vs calling, 12306 full train fields), completeness triggers AI & Vision image retention', async () => {
  // 1. Luckin Coffee simulated OCR: skips "自提门店", extracts real store + estimated pickup time + item + code
  const luckin = parseLiveCardText([
    '瑞幸咖啡',
    '自提门店',
    '国金中心店',
    '预计08:29可取',
    '制作中',
    '生椰拿铁(冰)',
    '取餐码 780'
  ].join('\n'));
  assert.ok(luckin);
  assert.equal(luckin.kind, 'food');
  assert.equal(luckin.primary_code, '780');
  assert.equal(luckin.details.store_name, '国金中心店');
  assert.equal(luckin.title, '瑞幸咖啡(国金中心店)');
  assert.equal(luckin.details.estimated_pickup_time, '08:29');
  assert.equal(luckin.details.status_text, '制作中');
  assert.ok(luckin.details.items.includes('生椰拿铁'));
  assert.equal(luckin.needs_ai, false);

  // 2. Retired queue OCR returns null even when status-trap text appears
  const haidilao = parseLiveCardText([
    '餐厅排队',
    '海底捞（某广场店）',
    '当前排号 19',
    '我的排队号 18',
    '小桌',
    '过号请重新取号'
  ].join('\n'));
  assert.equal(haidilao, null);

  // 3. 12306 train full field extraction: waiting_room, platform_track, check_in_gate, carriage, seat, seat_class, duration, booking_ref, passenger
  const trainFull = parseLiveCardText([
    '铁路12306',
    'G1234',
    '2026-12-20',
    '上海虹桥 08:30 → 南京南 09:42',
    '历时1小时12分',
    '候车室 2F东候车厅',
    '检票口 B12',
    '3站台',
    '05车 08F 二等座',
    '乘车人 张三',
    '取票号 E882910'
  ].join('\n'));
  assert.ok(trainFull);
  assert.equal(trainFull.kind, 'train');
  assert.equal(trainFull.details.train_no, 'G1234');
  assert.equal(trainFull.details.from_station, '上海虹桥');
  assert.equal(trainFull.details.to_station, '南京南');
  assert.equal(trainFull.details.depart_time, '08:30');
  assert.equal(trainFull.details.arrive_time, '09:42');
  assert.equal(trainFull.details.duration, '1小时12分');
  assert.equal(trainFull.details.waiting_room, '2F东候车厅');
  assert.equal(trainFull.details.check_in_gate, 'B12');
  assert.equal(trainFull.details.platform_track, '3站台');
  assert.equal(trainFull.details.carriage, '05车');
  assert.equal(trainFull.details.seat, '08F');
  assert.equal(trainFull.details.seat_class, '二等座');
  assert.equal(trainFull.details.passenger, '张三');
  assert.equal(trainFull.details.booking_ref, 'E882910');
  assert.equal(trainFull.needs_ai, false);

  // 4. Confidence >= 0.75 yet missing hinted fields -> computeFieldCompleteness triggers AI fallback cleanly
  const partialHintText = [
    '瑞幸咖啡(国金中心)',
    '取餐码 780',
    '预计取餐时间 待小票打印',
    '国金中心B1门店'
  ].join('\n');
  const partialFood = parseLiveCardText(partialHintText);
  assert.ok(partialFood);
  assert.ok(partialFood.confidence >= 0.75);
  assert.equal(partialFood.needs_ai, true);
  assert.ok(partialFood.missing_fields.includes('estimated_pickup_time'));
  assert.equal(computeFieldCompleteness(partialFood, partialHintText).needs_ai, true);

  let aiTriggeredOnIncomplete = false;
  const completedFood = await parseLiveCardSmart(partialHintText, {
    callAI: async () => {
      aiTriggeredOnIncomplete = true;
      return {
        kind: 'food',
        title: '瑞幸咖啡(国金中心店)',
        subtitle: '预计 08:35 可取',
        primary_code: '780',
        details: {
          brand: '瑞幸咖啡',
          store_name: '国金中心店',
          pickup_code: '780',
          estimated_pickup_time: '08:35',
          items: '生椰拿铁'
        }
      };
    }
  });
  assert.equal(aiTriggeredOnIncomplete, true);
  assert.equal(completedFood.details.store_name, '国金中心B1门店');
  assert.equal(completedFood.details.estimated_pickup_time, '08:35');
  assert.equal(completedFood.details.items, '生椰拿铁');
  assert.ok(completedFood.title.includes('瑞幸咖啡') && completedFood.title.includes('国金中心'));
  assert.equal(completedFood.details.order_no, '');

  // 5. Image + OCR both sent on /api/shortcut/capture when localCard.needs_ai === true -> Vision inspects image instead of trusting incomplete OCR
  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  let visionCalledWithImage = false;
  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
    widgetDb: testDb,
    liveCards: svc,
    requestAI: async (_prompt, opts) => {
      visionCalledWithImage = Boolean(opts && opts.imageBase64);
      return {
        page_type: 'live_card',
        is_transaction: false,
        amount: null,
        raw_text: 'G1234 2026-12-20 上海虹桥 08:30 -> 南京南 09:42 检票口 B12 3站台 05车 08F',
        live_card: {
          kind: 'train',
          title: 'G1234 · 上海虹桥→南京南',
          primary_code: '检票 B12',
          details: {
            train_no: 'G1234',
            from_station: '上海虹桥',
            to_station: '南京南',
            depart_time: '08:30',
            arrive_time: '09:42',
            check_in_gate: 'B12',
            platform_track: '3站台',
            carriage: '05车',
            seat: '08F',
            seat_class: '二等座'
          }
        }
      };
    }
  }));

  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    const res = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        text: '铁路12306\nG1234\n2026-12-20\n上海虹桥 08:30 → 南京南 09:42\n检票口 见屏幕\n05车',
        imageBase64: Buffer.from('mock-12306-screenshot').toString('base64'),
        mimeType: 'image/png'
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(visionCalledWithImage, true);
    assert.equal(data.mode, 'live_card');
    assert.equal(data.card.details.check_in_gate, 'B12');
    assert.equal(data.card.details.platform_track, '3站台');
    assert.equal(data.card.details.carriage, '05车');
    assert.equal(data.card.details.seat, '08F');
    const billCnt = await getSql(testDb, 'SELECT COUNT(*) AS cnt FROM money_records WHERE deleted_at IS NULL');
    assert.equal(billCnt.cnt, 0);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Phase 1 contract: authoritative KIND_META colors, train 4-phase timeline, snapshot subtraction rules & OCR boundaries', () => {
  // 1. Authoritative 6-module KIND_META + VOUCHER_META + STATUS_COLOR_TOKENS (queue retired)
  assert.equal(KIND_META.train.accentHex, '#38BDF8');
  assert.equal(KIND_META.flight.accentHex, '#60A5FA');
  assert.equal(KIND_META.food.accentHex, '#FB923C');
  assert.equal(KIND_META.queue, undefined);
  assert.equal(KIND_META.parcel.accentHex, '#FBBF24');
  assert.equal(KIND_META.ticket.accentHex, '#A78BFA');
  assert.equal(KIND_META.medicine.accentHex, '#34D399');
  assert.equal(VOUCHER_META.accentHex, '#2DD4BF');
  assert.equal(STATUS_COLOR_TOKENS.urgentHex, '#FB7185');
  assert.equal(STATUS_COLOR_TOKENS.doneHex, '#10B981');

  // 2. Train 4-phase timeline: upcoming -> checkin (检A12) -> boarding (5车8F) -> in_transit (end_time, no seconds)
  const trainBase = {
    id: 'tr-1',
    kind: 'train',
    title: 'G1234 · 上海虹桥→南京南',
    primary_code: '检票 A12',
    badge_text: '检票口 A12',
    event_time: '2026-12-20T14:30:00+08:00',
    end_time: '2026-12-20T16:10:00+08:00',
    details: {
      train_no: 'G1234',
      depart_time: '14:30',
      arrive_time: '16:10',
      check_in_gate: 'A12',
      carriage: '05车',
      seat: '08F'
    }
  };
  const pUpcoming = computeCardPriority(trainBase, new Date('2026-12-20T12:00:00+08:00'));
  assert.equal(pUpcoming.phase, 'upcoming');
  assert.equal(pUpcoming.accent_hex, '#38BDF8');
  assert.equal(pUpcoming.data_mode, 'timeline');
  assert.equal(pUpcoming.refreshable, false);
  assert.notEqual(pUpcoming.countdown_mode, 'seconds');
  assert.equal(pUpcoming.compact_trailing_text, '14:30');
  assert.equal(pUpcoming.stale_trailing_text, '检A12');

  const pCheckin = computeCardPriority(trainBase, new Date('2026-12-20T13:30:00+08:00'));
  assert.equal(pCheckin.phase, 'checkin');
  assert.equal(pCheckin.tier, 'P0');
  assert.equal(pCheckin.compact_trailing_text, '检A12');
  assert.equal(pCheckin.stale_trailing_text, '5车8F');
  assert.equal(Date.parse(pCheckin.next_phase_at), Date.parse('2026-12-20T14:15:00+08:00'));

  const pBoarding = computeCardPriority(trainBase, new Date('2026-12-20T14:20:00+08:00'));
  assert.equal(pBoarding.phase, 'boarding');
  assert.equal(pBoarding.tier, 'P0');
  assert.equal(pBoarding.compact_trailing_text, '5车8F');
  assert.equal(pBoarding.countdown_mode, 'minutes_only');

  const pTransit = computeCardPriority(trainBase, new Date('2026-12-20T15:00:00+08:00'));
  assert.equal(pTransit.phase, 'in_transit');
  assert.equal(pTransit.countdown_target, trainBase.end_time);
  assert.notEqual(pTransit.countdown_mode, 'seconds');
  assert.equal(pTransit.compact_trailing_text, '5车8F');

  // 3. Snapshot subtraction rules: food fixed code & refreshable=false; retired queue hidden from deck/island; parcel 48h overdue
  const pFood = computeCardPriority({
    id: 'fd-1',
    kind: 'food',
    title: '霸王茶姬',
    primary_code: '819',
    updated_at: '2026-12-20T14:20:00+08:00',
    details: { pickup_code: '819', cups_ahead: 8 }
  }, new Date('2026-12-20T14:25:00+08:00'));
  assert.equal(pFood.data_mode, 'snapshot');
  assert.equal(pFood.refreshable, false);
  assert.equal(pFood.countdown_mode, 'none');
  assert.equal(pFood.compact_trailing_text, '取819');
  assert.equal(pFood.captured_at_label, '截于 14:20');

  const legacyQueue = computeCardPriority({
    id: 'q-legacy',
    kind: 'queue',
    status: 'active',
    title: '海底捞',
    primary_code: 'A128',
    track_url: 'https://example.com/queue/123',
    details: { queue_no: 'A128', tables_ahead: 12 }
  }, new Date('2026-12-20T18:00:00+08:00'));
  assert.equal(legacyQueue.refreshable, false);
  assert.equal(legacyQueue.hide_on_island, true);
  assert.equal(buildLiveDeck([{
    id: 'q-legacy',
    kind: 'queue',
    status: 'active',
    title: '海底捞',
    primary_code: 'A128',
    details: { queue_no: 'A128' }
  }]).deck.length, 0);

  const pParcelOverdue = computeCardPriority({
    id: 'pc-1',
    kind: 'parcel',
    title: '菜鸟驿站',
    primary_code: '4-2-09',
    created_at: '2026-12-18T10:00:00+08:00',
    details: { pickup_code: '4-2-09', pickup_status: '待取件' }
  }, new Date('2026-12-20T12:00:00+08:00'));
  assert.equal(pParcelOverdue.phase, 'overdue');
  assert.equal(pParcelOverdue.urgent, true);
  assert.equal(pParcelOverdue.state_label, '滞留提醒');

  // 4. OCR parser boundaries: train notice minutes, dirty check_in_gate, ticket_price + discount_label, medicine 100片装
  const trainNotice = parseLiveCardText([
    '铁路12306',
    'G1234',
    '2026-12-20',
    '上海虹桥 08:30 → 南京南 09:42',
    '发车前15分钟停止检票',
    '检票口 12306',
    '05车 08F',
    '¥488.8折'
  ].join('\n'));
  assert.ok(trainNotice);
  assert.equal(trainNotice.details.duration, '');
  assert.equal(trainNotice.details.check_in_gate, '');
  assert.equal(trainNotice.details.carriage, '05车');
  assert.equal(trainNotice.details.seat, '08F');
  assert.equal(trainNotice.details.ticket_price, '48');
  assert.equal(trainNotice.details.discount_label, '8.8折');

  const medPack = parseLiveCardText('用药提醒\n维生素C\n100片装\n每次1片\n08:00 饭后');
  assert.ok(medPack);
  assert.equal(medPack.details.dosage, '1片');

  // 5. Order-date hijacking guard: earlier 下单时间/出票日期 must never override actual travel date
  const flightWithOrderDate = parseLiveCardText([
    '下单时间：2026-03-01 10:15',
    '吉祥航空 HO1601 已出票',
    '2026-12-28 09:30 上海浦东T2 → 15:10 新加坡樟宜T4',
    '预订号 PHNYJX'
  ].join('\n'));
  assert.ok(flightWithOrderDate);
  assert.equal(flightWithOrderDate.details.event_date, '2026-12-28');
  assert.ok(Date.parse(flightWithOrderDate.expires_at) > Date.parse('2026-12-28T00:00:00+08:00'));

  const trainWithOrderDate = parseLiveCardText([
    '购票日期: 2026-02-10',
    '铁路12306 G1234次',
    '12月28日 上海虹桥 08:30开 - 南京南 09:42到',
    '05车 08F'
  ].join('\n'), { fallback_date: '2026-12-21' });
  assert.ok(trainWithOrderDate);
  assert.equal(trainWithOrderDate.details.event_date, '2026-12-28');
});

test('Regression: Vision/AI past-year hallucination guard, local expires_at preservation, relative dates & OCR capture logs', async () => {
  // 1. normalizeAiCard re-anchors AI-hallucinated past year (2024/2025) on yearless date & cross-year date
  const aiHallucinatedTrain = normalizeAiCard({
    kind: 'train',
    title: 'G1234 · 盐城→上海虹桥',
    event_date: '2024-12-22',
    event_time: '13:29',
    end_time: '15:45',
    details: {
      train_no: 'G1234',
      from_station: '盐城',
      to_station: '上海虹桥',
      depart_time: '13:29',
      arrive_time: '15:45'
    }
  }, '铁路12306\n12月22日 周二\nG1234\n13:29 盐城 - 15:45 上海虹桥', { fallback_date: '2026-12-21' });
  assert.ok(aiHallucinatedTrain);
  assert.equal(aiHallucinatedTrain.details.event_date, '2026-12-22');
  assert.equal(aiHallucinatedTrain.event_time, '2026-12-22T13:29:00+08:00');
  assert.equal(aiHallucinatedTrain.dedupe_key, 'train:G1234:2026-12-22');

  const aiCrossYearFlight = normalizeAiCard({
    kind: 'flight',
    title: 'HO1601',
    event_date: '2024-01-04',
    event_time: '09:30',
    end_time: '15:10',
    details: { flight_no: 'HO1601', depart_time: '09:30', arrive_time: '15:10' }
  }, '吉祥航空 HO1601\n1月4日 周一 09:30 上海浦东T2 → 15:10 新加坡樟宜T4', { fallback_date: '2026-12-21' });
  assert.ok(aiCrossYearFlight);
  assert.equal(aiCrossYearFlight.details.event_date, '2027-01-04');

  // 2. normalizeAiCard preserves explicit past year when that 4-digit year literally appears in rawText
  const aiExplicitPast = normalizeAiCard({
    kind: 'train',
    title: 'G1234',
    event_date: '2025-12-22',
    event_time: '13:29',
    details: { train_no: 'G1234', depart_time: '13:29' }
  }, '铁路12306\n2025-12-22 G1234 13:29开', { fallback_date: '2026-12-21' });
  assert.equal(aiExplicitPast.details.event_date, '2025-12-22');

  // 3. mergeLocalAndAiCard preserves local.expires_at instead of letting stale AI expires_at overwrite it
  const localTrain = parseLiveCardText('铁路12306\n12月28日 G1234次 盐城 13:29开 - 上海虹桥 15:45到', { fallback_date: '2026-12-21' });
  const staleAiTrain = {
    ...aiHallucinatedTrain,
    event_time: '2024-12-22T13:29:00+08:00',
    end_time: '2024-12-22T15:45:00+08:00',
    expires_at: '2024-12-23T03:45:00.000Z',
    details: { ...aiHallucinatedTrain.details, check_in_gate: 'A6' }
  };
  const merged = mergeLocalAndAiCard(localTrain, staleAiTrain);
  assert.equal(merged.expires_at, localTrain.expires_at);
  assert.equal(merged.event_time, localTrain.event_time);
  assert.equal(merged.details.check_in_gate, 'A6');

  // 4. normalizeDateFromText handles 今天/明天/后天, ignores ratios like 1/2张 & 12/1页, and stripOrderDateClauses strips reversed phrasing
  assert.equal(normalizeDateFromText('今天 G1234', '2026-12-21'), '2026-12-21');
  assert.equal(normalizeDateFromText('明天 G1234', '2026-12-21'), '2026-12-22');
  assert.equal(normalizeDateFromText('后天 G1234', '2026-12-21'), '2026-12-23');
  assert.equal(normalizeDateFromText('1/2张 成人票 12/1页', '2026-12-21'), '2026-12-21');
  assert.ok(!stripOrderDateClauses('2026-03-01 下单 G1234').includes('2026-03-01'));

  // 5. End-to-end POST /api/shortcut/capture with imageBase64 + mocked Vision returning 2024 past year on upcoming tomorrow trip
  const tomorrow = new Date(Date.now() + 86400000);
  const tParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(tomorrow);
  const [tYear, tMonth, tDay] = tParts.split('-');
  const tMonthDayCn = `${Number(tMonth)}月${Number(tDay)}日`;
  const hallucinatedYear = `${Number(tYear) - 2}-${tMonth}-${tDay}`;

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
    widgetDb: testDb,
    liveCards: svc,
    requestAI: async () => ({
      page_type: 'live_card',
      is_transaction: false,
      raw_text: `铁路12306\n${tMonthDayCn}\nK5385\n13:29 盐城 - 15:45 上海虹桥\n08车 06A 二等座\n检票口 B12`,
      live_card: {
        kind: 'train',
        title: 'K5385 · 盐城→上海虹桥',
        event_date: hallucinatedYear,
        event_time: '13:29',
        end_time: '15:45',
        details: {
          train_no: 'K5385',
          from_station: '盐城',
          to_station: '上海虹桥',
          depart_time: '13:29',
          arrive_time: '15:45',
          carriage: '08车',
          seat: '06A',
          seat_class: '二等座',
          check_in_gate: 'B12'
        }
      }
    })
  }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    const capRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        imageBase64: 'data:image/jpeg;base64,ZmFrZQ=='
      })
    }).then(r => r.json());

    assert.equal(capRes.success, true);
    assert.equal(capRes.mode, 'live_card');
    assert.equal(capRes.card.details.event_date, tParts);
    assert.ok(Date.parse(capRes.card.expires_at) > Date.now());

    const boot = await svc.bootstrap();
    assert.equal(boot.cards.some(c => c.id === capRes.card.id), true);
    assert.equal(boot.deck.some(c => c.id === capRes.card.id), true);
    assert.equal(boot.history.some(c => c.id === capRes.card.id), false);

    const logs = await new Promise((resolve, reject) => {
      testDb.all('SELECT source, outcome, record_id, extracted_json FROM finance_notification_logs ORDER BY rowid DESC', [], (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });
    assert.ok(logs.some(l => l.source === 'ocr' && l.outcome === 'live_card' && l.record_id === capRes.card.id));

    // 6. parseBillImage systemPrompt injects today's reference date/year and drops queue
    let capturedPrompt = '';
    await parseBillImage('data:image/jpeg;base64,ZmFrZQ==', {
      fallback_date: '2026-12-21',
      requestAI: async (_hint, opts) => {
        capturedPrompt = opts?.systemPrompt || '';
        return { page_type: 'ignore', is_transaction: false, raw_text: 'test' };
      }
    });
    assert.ok(capturedPrompt.includes('2026-12-21'));
    assert.ok(capturedPrompt.includes('年份 2026'));
    assert.ok(!capturedPrompt.includes('|queue|'));
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Regression: cross-year Jan 2 train OCR with detached order timestamp, 01.02/1月2号/01月 02日 formats, Vision 2D precedence & ambiguous date escalation', async () => {
  // 1. 12306 column-OCR detached order timestamp at bottom + 1月2号 周六 near train K5385 -> 2027-01-02 (NOT 2026-12-21)
  const colOcrTrain = [
    '15:42',
    '铁路12306',
    '1月2号 周六',
    '13:29 盐城 → 15:45 上海虹桥',
    'K5385',
    '08车 06A 二等座',
    '检票口 B12',
    '下单时间',
    '订单号 EC99123456',
    '2026-12-21 15:40:12'
  ].join('\n');
  const parsedCol = parseLiveCardText(colOcrTrain, { fallback_date: '2026-12-21' });
  assert.ok(parsedCol);
  assert.equal(parsedCol.kind, 'train');
  assert.equal(parsedCol.details.event_date, '2027-01-02');
  assert.equal(parsedCol.dedupe_key, 'train:K5385:2027-01-02');

  // 01月 02日 (OCR space) & 01.02 (dot format)
  const parsedSpace = parseLiveCardText('铁路12306\n01月 02日 K5385 13:29 盐城 - 15:45 上海虹桥\n2026-12-21 15:40:12', { fallback_date: '2026-12-21' });
  assert.equal(parsedSpace.details.event_date, '2027-01-02');

  const parsedDot = parseLiveCardText('铁路12306\n01.02 周六 K5385 13:29 盐城 - 15:45 上海虹桥\n票价 ¥48.80\n2026-12-21 15:40:12', { fallback_date: '2026-12-21' });
  assert.equal(parsedDot.details.event_date, '2027-01-02');
  assert.equal(parsedDot.details.ticket_price, '48.80');

  // 2. Cross-year AI hallucination WITH 2026 present elsewhere in text (order timestamp)
  const aiJan2With2026Order = normalizeAiCard({
    kind: 'train',
    title: 'K5385 · 盐城→上海虹桥',
    event_date: '2026-01-02',
    event_time: '13:29',
    end_time: '15:45',
    details: {
      train_no: 'K5385',
      from_station: '盐城',
      to_station: '上海虹桥',
      depart_time: '13:29',
      arrive_time: '15:45'
    }
  }, '铁路12306\n1月2日 K5385 13:29 盐城 - 15:45 上海虹桥\n下单时间\n2026-12-21 15:40:12', { fallback_date: '2026-12-21' });
  assert.equal(aiJan2With2026Order.details.event_date, '2027-01-02');
  assert.equal(aiJan2With2026Order.dedupe_key, 'train:K5385:2027-01-02');

  // 3. Vision 2D date wins over flat-text regex banner date in mergeLocalAndAiCard & /api/shortcut/capture
  const bannerTrapText = '铁路12306 2026-12-18 K5385 13:29 盐城 - 15:45 上海虹桥 08车 06A';
  const localTrapped = parseLiveCardText(bannerTrapText, { fallback_date: '2026-12-21' });
  const visionFixed = normalizeAiCard({
    kind: 'train',
    title: 'K5385 · 盐城→上海虹桥',
    event_date: '2027-01-02',
    event_time: '13:29',
    end_time: '15:45',
    details: { train_no: 'K5385', from_station: '盐城', to_station: '上海虹桥', depart_time: '13:29', arrive_time: '15:45', carriage: '08车', seat: '06A' }
  }, bannerTrapText, { fallback_date: '2026-12-21' });
  const mergedPreferAi = mergeLocalAndAiCard(localTrapped, visionFixed, { preferAiDate: true });
  assert.equal(mergedPreferAi.details.event_date, '2027-01-02');
  assert.equal(mergedPreferAi.event_time, '2027-01-02T13:29:00+08:00');
  assert.equal(mergedPreferAi.dedupe_key, 'train:K5385:2027-01-02');

  const testDb = new sqlite3.Database(':memory:');
  initDb(testDb);
  const fin = createFinanceService(testDb);
  await fin.ready;
  const svc = createLiveCardsService(testDb);
  await svc.ready;

  const tomorrow = new Date(Date.now() + 86400000);
  const nextYearJan2 = `${tomorrow.getUTCFullYear() + 1}-01-02`;
  const pastMonth = new Date(Date.now() - 10 * 86400000);
  const pastStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(pastMonth);

  const app = express();
  app.use(express.json());
  app.use('/api/shortcut', shortcutModule.createShortcutRouter(fin, {
    widgetDb: testDb,
    liveCards: svc,
    requestAI: async () => ({
      page_type: 'live_card',
      is_transaction: false,
      raw_text: `铁路12306\n${pastStr}\nK5385 13:29 盐城 - 15:45 上海虹桥\n08车 06A`,
      live_card: {
        kind: 'train',
        title: 'K5385 · 盐城→上海虹桥',
        event_date: nextYearJan2,
        event_time: '13:29',
        end_time: '15:45',
        details: {
          train_no: 'K5385',
          from_station: '盐城',
          to_station: '上海虹桥',
          depart_time: '13:29',
          arrive_time: '15:45',
          carriage: '08车',
          seat: '06A'
        }
      }
    })
  }));
  const srv = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const authHdr = { Authorization: 'Bearer local-test-only-token', 'Content-Type': 'application/json' };

  try {
    const capRes = await fetch(`${base}/api/shortcut/capture`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({
        source: 'ocr',
        imageBase64: 'data:image/jpeg;base64,ZmFrZQ=='
      })
    }).then(r => r.json());
    assert.equal(capRes.success, true);
    assert.equal(capRes.card.details.event_date, nextYearJan2);
    assert.equal(capRes.card.dedupe_key, `train:K5385:${nextYearJan2}`);
    const boot = await svc.bootstrap();
    assert.equal(boot.deck.some(c => c.id === capRes.card.id), true);

    // 4. Ambiguous competing dates trigger needs_ai: true
    const ambigTrain = parseLiveCardText([
      '2026-12-25',
      '2026-12-28',
      '铁路12306 G1234',
      '上海虹桥 08:30开 - 南京南 09:42到',
      '05车 08F 二等座'
    ].join('\n'), { fallback_date: '2026-12-21' });
    assert.equal(ambigTrain.date_ambiguous, true);
    assert.equal(ambigTrain.needs_ai, true);
    assert.ok(selectBestTravelDate('12月25日 12月28日', { fallbackDate: '2026-12-21' }).ambiguous);

    // 5. parseBillImage prompt includes order_date separation & explicit Jan 2 cross-year rule
    let capturedPrompt = '';
    await parseBillImage('data:image/jpeg;base64,ZmFrZQ==', {
      fallback_date: '2026-12-21',
      requestAI: async (_hint, opts) => {
        capturedPrompt = opts?.systemPrompt || '';
        return { page_type: 'ignore', is_transaction: false, raw_text: 'test' };
      }
    });
    assert.ok(capturedPrompt.includes('"order_date"'));
    assert.ok(capturedPrompt.includes('2027-01-02'));
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => testDb.close(resolve));
  }
});

test('Flight/train cutoff calculation (50m intl, 40m domestic, 5m rail) and AeroDataBox live flight refresh preserve booking_ref/seat', async t => {
  const db = new sqlite3.Database(':memory:');
  initDb(db);
  const svc = createLiveCardsService(db);
  await svc.ready;
  t.after(() => new Promise((resolve, reject) => db.close(err => (err ? reject(err) : resolve()))));

  // 1) International flight: 09:30 -> 08:40 estimated cutoff
  const intl = await svc.ingestInput({
    text: '2030-01-04 吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO 预订号 PHNYJX'
  }, { no_ai: true });
  assert.equal(intl.card.details.checkin_cutoff_time, '08:40');
  assert.equal(intl.card.details.checkin_cutoff_estimated, true);

  // 2) Domestic flight: 10:00 -> 09:20 estimated cutoff; explicit cutoff overrides estimation
  const dom = await svc.ingestInput({
    text: '2030-01-05 国航 CA1502 已出票\n10:00 12:15\n上海浦东T2 - 北京首都T3\n预订号 DOM123'
  }, { no_ai: true });
  assert.equal(dom.card.details.checkin_cutoff_time, '09:20');

  const explicitFlight = await svc.ingestInput({
    text: '2030-01-06 东航 MU5101\n10:00 12:15\n上海虹桥T2 - 北京首都T2\n值机截止 09:15\n预订号 EXP456'
  }, { no_ai: true });
  assert.equal(explicitFlight.card.details.checkin_cutoff_time, '09:15');
  assert.equal(explicitFlight.card.details.checkin_cutoff_estimated, false);

  // 3) Train: 13:29 -> 13:24 (5m before depart)
  const tr = await svc.ingestInput({
    text: '铁路12306\n2030-01-02 K5385\n盐城 13:29 → 上海虹桥 15:45\n08车 06A 二等座'
  }, { no_ai: true });
  assert.equal(tr.card.details.checkin_cutoff_time, '13:24');

  // 4) refreshFlightCard merges live gate/counter/carousel/status while preserving booking_ref, seat, airports, and manual locks
  await svc.ingestInput({ text: '吉祥航空 HO1601 座位号 40G' }, { no_ai: true });
  await svc.updateCard(intl.card.id, { details: { boarding_gate: 'C18' } });
  const liveRes = await svc.refreshFlightCard(intl.card.id, {
    force: true,
    apiKey: 'mock-key',
    fetchFn: async () => ([
      {
        number: 'HO 1601',
        status: 'Boarding',
        departure: {
          terminal: 'T2',
          checkInDesk: 'D12-D18',
          gate: 'D99',
          scheduledTime: { local: '2030-01-04 09:30+08:00' },
          revisedTime: { local: '2030-01-04 09:45+08:00' }
        },
        arrival: {
          terminal: 'T4',
          baggageBelt: 'B08',
          scheduledTime: { local: '2030-01-04 15:10+08:00' }
        }
      }
    ])
  });
  assert.equal(liveRes.refreshed, true);
  assert.equal(liveRes.card.details.checkin_counter, 'D12-D18');
  assert.equal(liveRes.card.details.boarding_gate, 'C18'); // manual lock preserved
  assert.equal(liveRes.card.details.baggage_carousel, 'B08');
  assert.equal(liveRes.card.details.ticket_status, '正在登机');
  assert.equal(liveRes.card.details.depart_time, '09:45');
  assert.equal(liveRes.card.details.booking_ref, 'PHNYJX');
  assert.equal(liveRes.card.details.seat, '40G');
  assert.equal(liveRes.card.details.from_airport, '上海浦东');
  assert.equal(liveRes.card.details.to_airport, '新加坡樟宜');
});

test('Island visibility windows: flight 24h, train departure day, show 3h, voucher expiring soon, medicine overdue, parcel & food', () => {
  // 1) Flight: hidden > 24h away, visible within 24h and in-flight
  const nowFlight = new Date('2026-12-21T10:00:00+08:00');
  const flight25h = computeCardPriority({
    id: 'fl-25h', kind: 'flight', status: 'active',
    title: 'HO1601', primary_code: 'HO1601',
    event_time: '2026-12-22T11:00:00+08:00',
    end_time: '2026-12-22T16:40:00+08:00',
    details: { flight_no: 'HO1601', depart_time: '11:00', arrive_time: '16:40' }
  }, nowFlight);
  assert.equal(flight25h.hide_on_island, true);

  const flight23h50m = computeCardPriority({
    id: 'fl-23h', kind: 'flight', status: 'active',
    title: 'HO1601', primary_code: 'HO1601',
    event_time: '2026-12-22T09:50:00+08:00',
    end_time: '2026-12-22T15:30:00+08:00',
    details: { flight_no: 'HO1601', depart_time: '09:50', arrive_time: '15:30' }
  }, nowFlight);
  assert.equal(flight23h50m.hide_on_island, false);

  const flightInFlight = computeCardPriority({
    id: 'fl-air', kind: 'flight', status: 'active',
    title: 'HO1601', primary_code: 'HO1601',
    event_time: '2026-12-21T08:00:00+08:00',
    end_time: '2026-12-21T13:40:00+08:00',
    details: { flight_no: 'HO1601', depart_time: '08:00', arrive_time: '13:40' }
  }, nowFlight);
  assert.equal(flightInFlight.phase, 'in_flight');
  assert.equal(flightInFlight.hide_on_island, false);

  // 2) Train: hidden before departure day, visible on departure day and within 90m red-eye post-midnight
  const trainNextDay = computeCardPriority({
    id: 'tr-next', kind: 'train', status: 'active',
    title: 'K5385', primary_code: 'K5385',
    event_time: '2026-12-22T08:00:00+08:00',
    end_time: '2026-12-22T10:15:00+08:00',
    details: { train_no: 'K5385', depart_time: '08:00', arrive_time: '10:15' }
  }, new Date('2026-12-21T20:00:00+08:00'));
  assert.equal(trainNextDay.hide_on_island, true);

  const trainSameDay = computeCardPriority({
    id: 'tr-same', kind: 'train', status: 'active',
    title: 'K5385', primary_code: 'K5385',
    event_time: '2026-12-21T22:00:00+08:00',
    end_time: '2026-12-21T23:55:00+08:00',
    details: { train_no: 'K5385', depart_time: '22:00', arrive_time: '23:55' }
  }, new Date('2026-12-21T07:00:00+08:00'));
  assert.equal(trainSameDay.hide_on_island, false);

  const trainRedEye = computeCardPriority({
    id: 'tr-redeye', kind: 'train', status: 'active',
    title: 'K5385', primary_code: 'K5385',
    event_time: '2026-12-22T00:30:00+08:00',
    end_time: '2026-12-22T02:45:00+08:00',
    details: { train_no: 'K5385', depart_time: '00:30', arrive_time: '02:45' }
  }, new Date('2026-12-21T23:20:00+08:00'));
  assert.equal(trainRedEye.hide_on_island, false);

  // 3) Ticket show: hidden > 3h away, visible within 3h
  const nowShow = new Date('2026-12-21T10:00:00+08:00');
  const show3h30m = computeCardPriority({
    id: 'sh-far', kind: 'ticket', status: 'active',
    title: '阿凡达', primary_code: '8812',
    event_time: '2026-12-21T13:30:00+08:00',
    details: { subtype: 'show', start_time: '13:30' }
  }, nowShow);
  assert.equal(show3h30m.hide_on_island, true);

  const show2h50m = computeCardPriority({
    id: 'sh-near', kind: 'ticket', status: 'active',
    title: '阿凡达', primary_code: '8812',
    event_time: '2026-12-21T12:50:00+08:00',
    details: { subtype: 'show', start_time: '12:50' }
  }, nowShow);
  assert.equal(show2h50m.hide_on_island, false);

  // 4) Ticket voucher: hidden when valid >3d, no valid_until, or expired; visible when <=3d or scheduled within 90m
  const nowVoucher = new Date('2026-12-21T12:00:00+08:00');
  assert.equal(computeCardPriority({
    id: 'vc-10d', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    details: { subtype: 'voucher', valid_until: '2026-12-31' }
  }, nowVoucher).hide_on_island, true);

  assert.equal(computeCardPriority({
    id: 'vc-none', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    details: { subtype: 'voucher' }
  }, nowVoucher).hide_on_island, true);

  assert.equal(computeCardPriority({
    id: 'vc-exp', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    details: { subtype: 'voucher', valid_until: '2026-12-19' }
  }, nowVoucher).hide_on_island, true);

  assert.equal(computeCardPriority({
    id: 'vc-2d', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    details: { subtype: 'voucher', valid_until: '2026-12-23' }
  }, nowVoucher).hide_on_island, false);

  assert.equal(computeCardPriority({
    id: 'vc-0d', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    details: { subtype: 'voucher', valid_until: '2026-12-21' }
  }, nowVoucher).hide_on_island, false);

  assert.equal(computeCardPriority({
    id: 'vc-60m', kind: 'ticket', status: 'active', title: '喜茶券', primary_code: '1122',
    event_time: '2026-12-21T13:00:00+08:00',
    details: { subtype: 'voucher', valid_until: '2026-12-31' }
  }, nowVoucher).hide_on_island, false);

  // 5) Medicine: hidden before scheduled time (even 15m prior), visible once overdue
  const medBase = {
    id: 'med-1', kind: 'medicine', status: 'active',
    title: '维生素D3', primary_code: '1粒',
    event_time: '2026-12-21T12:00:00+08:00',
    details: { schedule_time: '12:00', dosage: '1粒' }
  };
  assert.equal(computeCardPriority(medBase, new Date('2026-12-21T10:00:00+08:00')).hide_on_island, true);
  assert.equal(computeCardPriority(medBase, new Date('2026-12-21T11:45:00+08:00')).hide_on_island, true);
  const medOverdue = computeCardPriority(medBase, new Date('2026-12-21T12:05:00+08:00'));
  assert.equal(medOverdue.phase, 'overdue');
  assert.equal(medOverdue.hide_on_island, false);

  // 6) Parcel & food: transit_only hidden, parcel with code visible, food immediate
  assert.equal(computeCardPriority({
    id: 'pc-tr', kind: 'parcel', status: 'active', title: '顺丰速运',
    details: { pickup_status: '运输中' }
  }, nowVoucher).hide_on_island, true);
  assert.equal(computeCardPriority({
    id: 'pc-ok', kind: 'parcel', status: 'active', title: '菜鸟驿站', primary_code: '3-1-205',
    details: { pickup_code: '3-1-205', pickup_status: '待取件' }
  }, nowVoucher).hide_on_island, false);
  assert.equal(computeCardPriority({
    id: 'fd-ok', kind: 'food', status: 'active', title: '瑞幸咖啡', primary_code: 'A12',
    details: { pickup_code: 'A12', cups_ahead: 3 }
  }, nowVoucher).hide_on_island, false);

  // 7) buildLiveDeck preserves future cards in deck for App/Web, while lock_screen_summary excludes hide_on_island items
  const built = buildLiveDeck([
    {
      id: 'fl-far', kind: 'flight', status: 'active',
      title: 'MU5101', primary_code: 'MU5101',
      event_time: '2026-12-25T10:00:00+08:00',
      details: { flight_no: 'MU5101', depart_time: '10:00' }
    },
    {
      id: 'fd-now', kind: 'food', status: 'active',
      title: '霸王茶姬', primary_code: '819',
      badge_text: '制作中',
      details: { pickup_code: '819', cups_ahead: 2 }
    }
  ], nowFlight);
  assert.equal(built.deck.length, 2);
  assert.equal(built.deck.find(d => d.id === 'fl-far').hide_on_island, true);
  assert.equal(built.deck.find(d => d.id === 'fd-now').hide_on_island, false);
  assert.equal(built.lock_screen_summary.length, 1);
  assert.ok(built.lock_screen_summary[0].includes('霸王茶姬'));
});
