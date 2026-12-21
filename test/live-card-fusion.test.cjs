'use strict';

process.env.ATOM_DB_PATH = ':memory:';
process.env.FINANCE_INGEST_TOKEN = 'fusion-test-token';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const { initDb } = require('../src/config/db');
const { createLiveCardsService } = require('../src/services/live-cards');
const { createShortcutRouter } = require('../src/routes/shortcut');
const { hasExplicitDateInText, parseSupplementalFragment } = require('../src/services/live-card-fusion');
const { mergeLocalAndAiCard, parseLiveCardText } = require('../src/services/live-cards-parser');

async function createSvc(t) {
  const db = new sqlite3.Database(':memory:');
  initDb(db);
  const svc = createLiveCardsService(db);
  await svc.ready;
  t.after(() => new Promise((resolve, reject) => db.close(err => (err ? reject(err) : resolve()))));
  return svc;
}

const ORDER_HO1601 = `1月4日 周一 前往 新加坡
吉祥航空 HO1601 已出票
09:30 15:10
上海浦东T2 5小时40分 新加坡樟宜T4
出行人 XUE/HAO 预订号 PHNYJX`;

test('Flight 3-stage progressive fusion: Order -> Seat (no date) -> Boarding Pass', async t => {
  const svc = await createSvc(t);

  // 1. Order screenshot
  const r1 = await svc.ingestInput({ text: ORDER_HO1601, app: '携程' }, { no_ai: true });
  assert.equal(r1.action, 'created');
  assert.equal(r1.card.details.flight_no, 'HO1601');
  assert.equal(r1.card.details.from_airport, '上海浦东');
  assert.equal(r1.card.details.to_airport, '新加坡樟宜');
  assert.equal(r1.card.details.booking_ref, 'PHNYJX');
  assert.equal(r1.card.details.passenger, 'XUE/HAO');
  const expectedDate = r1.card.details.event_date;

  // 2. Seat selection screenshot WITHOUT date
  const r2 = await svc.ingestInput({
    text: '在线选座\n吉祥航空 HO1601\n出行人 XUE/HAO\n座位号 36H',
    app: '携程'
  }, { no_ai: true });
  assert.equal(r2.action, 'updated');
  assert.equal(r2.card.id, r1.card.id);
  assert.equal(r2.card.details.seat, '36H');
  assert.equal(r2.card.details.from_airport, '上海浦东');
  assert.equal(r2.card.details.to_airport, '新加坡樟宜');
  assert.equal(r2.card.details.event_date, expectedDate);

  // 3. Boarding pass screenshot adding counter, gate, boarding time
  const r3 = await svc.ingestInput({
    text: '电子登机牌\n1月4日 吉祥航空 HO1601 已值机\n值机柜台 H01\n登机口 D68\n登机时间 08:50\n座位号 36H',
    app: '航旅纵横'
  }, { no_ai: true });
  assert.equal(r3.action, 'updated');
  assert.equal(r3.card.id, r1.card.id);
  assert.equal(r3.card.details.checkin_counter, 'H01');
  assert.equal(r3.card.details.boarding_gate, 'D68');
  assert.equal(r3.card.details.boarding_time, '08:50');
  assert.equal(r3.card.details.from_airport, '上海浦东');
  assert.equal(r3.card.details.to_airport, '新加坡樟宜');
  assert.equal(r3.card.details.passenger, 'XUE/HAO');
  assert.equal(r3.card.details.seat, '36H');

  const active = await svc.listCards({ status: 'active' });
  assert.equal(active.length, 1);
});

test('Flight booking_ref + seat only merges via PNR without flight_no or date', async t => {
  const svc = await createSvc(t);
  const r1 = await svc.ingestInput({ text: ORDER_HO1601 }, { no_ai: true });
  const r2 = await svc.ingestInput({ text: '预订号 PHNYJX\n座位号 36H' }, { no_ai: true });
  assert.equal(r2.action, 'updated');
  assert.equal(r2.card.id, r1.card.id);
  assert.equal(r2.card.details.seat, '36H');
  assert.equal(r2.card.details.from_airport, '上海浦东');
});

test('Flight same flight_no + same date + different passenger preserves both seats in passengers[]', async t => {
  const svc = await createSvc(t);
  await svc.ingestInput({
    text: `${ORDER_HO1601}\n座位号 36H`
  }, { no_ai: true });

  const r2 = await svc.ingestInput({
    text: '1月4日 吉祥航空 HO1601\n上海浦东T2 → 新加坡樟宜T4\n出行人 LI/MING 座位号 22C'
  }, { no_ai: true });
  assert.equal(r2.action, 'updated');
  assert.equal(r2.card.details.passenger, 'XUE/HAO');
  assert.equal(r2.card.details.seat, '36H');
  assert.equal(r2.card.details.passengers.length, 2);
  assert.deepEqual(r2.card.details.passengers.map(p => `${p.name}:${p.seat}`), ['XUE/HAO:36H', 'LI/MING:22C']);
  assert.equal((await svc.listCards({ status: 'active' })).length, 1);
});

test('Flight same flight_no on different explicit dates remains independent cards', async t => {
  const svc = await createSvc(t);
  await svc.ingestInput({ text: ORDER_HO1601 }, { no_ai: true });
  await svc.ingestInput({
    text: '1月10日 周日 吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO'
  }, { no_ai: true });

  const active = await svc.listCards({ status: 'active' });
  assert.equal(active.length, 2);
});

test('Flight seat-only fragment requests user confirmation when multiple active flights exist and merges after confirm', async t => {
  const svc = await createSvc(t);
  const f1 = await svc.ingestInput({ text: ORDER_HO1601 }, { no_ai: true });
  await svc.ingestInput({
    text: '1月10日 吉祥航空 HO1602 已出票\n16:15 21:40\n新加坡樟宜T4 5小时25分 上海浦东T2\n出行人 XUE/HAO'
  }, { no_ai: true });

  const fragRes = await svc.ingestInput({ text: '选座成功\n座位号 36H' }, { no_ai: true });
  assert.equal(fragRes.action, 'needs_confirmation');
  assert.ok(fragRes.pending_link_id);
  assert.equal(fragRes.candidates.length, 2);
  assert.equal((await svc.listPendingLinks()).length, 1);

  const confirmed = await svc.resolvePendingLink(fragRes.pending_link_id, { card_id: f1.card.id });
  assert.equal(confirmed.action, 'updated');
  assert.equal(confirmed.card.id, f1.card.id);
  assert.equal(confirmed.card.details.seat, '36H');
  assert.equal((await svc.listPendingLinks()).length, 0);
});

test('Field protection: stale status does not downgrade, user manual edits stay protected, genuine gate/re-seat updates succeed', async t => {
  const svc = await createSvc(t);
  const r1 = await svc.ingestInput({ text: `${ORDER_HO1601}\n座位号 36H` }, { no_ai: true });
  const r2 = await svc.ingestInput({
    text: '1月4日 吉祥航空 HO1601 正在登机\n登机口 D68\n值机柜台 H01\n登机时间 08:50\n座位号 35A',
    app: '航旅纵横'
  }, { no_ai: true });
  assert.equal(r2.card.details.seat, '35A');
  assert.equal(r2.card.details.boarding_gate, 'D68');
  assert.equal(r2.card.details.ticket_status, '正在登机');

  // Re-importing older "已出票" screenshot must NOT downgrade "正在登机" or wipe D68/H01
  const stale = await svc.ingestInput({
    text: '1月4日 吉祥航空 HO1601 已出票\n09:30 上海浦东T2 - 15:10 新加坡樟宜T4\n出行人 XUE/HAO'
  }, { no_ai: true });
  assert.equal(stale.card.details.ticket_status, '正在登机');
  assert.equal(stale.card.details.boarding_gate, 'D68');
  assert.equal(stale.card.details.seat, '35A');

  // Gate change DOES update to newer confirmed gate
  const gateChange = await svc.ingestInput({
    text: '1月4日 吉祥航空 HO1601 正在登机\n登机口 D72'
  }, { no_ai: true });
  assert.equal(gateChange.card.details.boarding_gate, 'D72');

  // Manual edit via updateCard must be protected against subsequent OCR overwrite
  await svc.updateCard(r1.card.id, { details: { seat: '12A' } });
  const afterManual = await svc.ingestInput({
    text: '1月4日 吉祥航空 HO1601 已值机\n座位号 99K\n行李转盘 B05'
  }, { no_ai: true });
  assert.equal(afterManual.card.details.seat, '12A');
  assert.equal(afterManual.card.details.baggage_carousel, 'B05');
});

test('All other 6 modules support progressive cross-screenshot fusion', async t => {
  const svc = await createSvc(t);

  // 1) Train: order -> undated gate/seat -> multi-passenger seat
  const t1 = await svc.ingestInput({
    text: '铁路12306\n订单号: EC33122207\n18:15 景德镇北 D6263 历时2时26分 20:41 南昌\n发车时间: 2026-08-20\n乘车人 张三'
  }, { no_ai: true });
  const t2 = await svc.ingestInput({
    text: 'D6263\n检票口 B12\n2号站台\n05车08F 二等座\n乘车人 张三'
  }, { no_ai: true });
  assert.equal(t2.card.id, t1.card.id);
  assert.equal(t2.card.details.from_station, '景德镇北');
  assert.equal(t2.card.details.check_in_gate, 'B12');
  assert.equal(t2.card.details.platform_track, '2号站台');
  assert.equal(t2.card.details.seat, '08F');
  const t3 = await svc.ingestInput({
    text: 'D6263 2026-08-20\n05车08D 二等座 乘车人 李四'
  }, { no_ai: true });
  assert.equal(t3.card.id, t1.card.id);
  assert.equal(t3.card.details.seat, '08F');
  assert.equal(t3.card.details.passengers.length, 2);

  // 2) Parcel: in-transit waybill -> arrival pickup code at station
  const p1 = await svc.ingestInput({
    text: '顺丰速运 运输中\n运单号 SF1234567890'
  }, { no_ai: true });
  assert.equal(p1.action, 'created');
  const p2 = await svc.ingestInput({
    text: '【菜鸟驿站(南门3号店)】顺丰包裹(尾号7890)已到达，地址：北苑A栋楼下，取件码 3-2-1048'
  }, { no_ai: true });
  assert.equal(p2.action, 'updated');
  assert.equal(p2.card.id, p1.card.id);
  assert.equal(p2.card.details.pickup_code, '3-2-1048');
  assert.equal(p2.card.details.waybill_no, 'SF1234567890');
  // Distinct pickup code creates separate card
  const pOther = await svc.ingestInput({
    text: '【菜鸟驿站(南门3号店)】中通包裹已到达，取件码 5-1-9001'
  }, { no_ai: true });
  assert.equal(pOther.action, 'created');
  assert.notEqual(pOther.card.id, p1.card.id);

  // 3) Food: order_no -> progress -> ready
  const f1 = await svc.ingestInput({
    text: '瑞幸咖啡\n自提订单：LK99887766\n香草拿铁 x1\n制作中'
  }, { no_ai: true });
  const f2 = await svc.ingestInput({
    text: '自提订单：LK99887766\n取餐码 760\n前方还有2杯'
  }, { no_ai: true });
  assert.equal(f2.card.id, f1.card.id);
  assert.equal(f2.card.details.pickup_code, '760');
  assert.equal(f2.card.details.items, '香草拿铁 ×1');

  // 4) Queue: retired cleanly (never creates a queue card)
  await assert.rejects(() => svc.ingestInput({
    text: '【大众点评】楠火锅(太古里店) 排号 A128 小桌 前方还有 12 桌'
  }, { no_ai: true }), /(?:暂未识别为|暂未找到可关联的活动卡片)/);
  assert.equal((await svc.listCards({ status: 'active' })).some(c => c.kind === 'queue'), false);

  // 5) Ticket (Show): booking -> hall/seat union -> pickup_code
  const m1 = await svc.ingestInput({
    text: '猫眼电影\n《捕风追影》\n金逸影城\n2026-08-20 21:50~00:11'
  }, { no_ai: true });
  const m2 = await svc.ingestInput({
    text: '捕风追影 5号IMAX厅 8排18座\n取票码 849201'
  }, { no_ai: true });
  assert.equal(m2.card.id, m1.card.id);
  assert.equal(m2.card.details.hall, '5号IMAX厅');
  assert.equal(m2.card.details.pickup_code, '849201');
  const m3 = await svc.ingestInput({
    text: '捕风追影 5号IMAX厅 8排17座'
  }, { no_ai: true });
  assert.equal(m3.card.id, m1.card.id);
  assert.deepEqual(m3.card.details.seats, ['8排18座', '8排17座']);

  // 6) Voucher: purchase success -> leading-zero code + expiry
  const v1 = await svc.ingestInput({
    text: '美团团购\n烧饼 2 选 1\n购买成功 订单号 MT20260808'
  }, { no_ai: true });
  const v2 = await svc.ingestInput({
    text: '订单号 MT20260808\n券码：0132 3940 0027\n有效期至 2027-02-08'
  }, { no_ai: true });
  assert.equal(v2.card.id, v1.card.id);
  assert.equal(v2.card.details.pickup_code, '0132 3940 0027'.replace(/\s+/g, '') || '013239400027');
  assert.match(v2.card.details.pickup_code, /^0/);
  assert.equal(v2.card.details.valid_until, '2027-02-08');
});

test('hasExplicitDateInText distinguishes status bar time and undated pages from dated pages', () => {
  assert.equal(hasExplicitDateInText('16:55\n吉祥航空 HO1601\n座位号 36H'), false);
  assert.equal(hasExplicitDateInText('16:55\n1月4日 周一 吉祥航空 HO1601'), true);
  assert.ok(parseSupplementalFragment('预订号 PHNYJX 座位号 36H'));
  assert.equal(parseSupplementalFragment('微信支付 ¥20.00'), null);
});

test('/api/shortcut/capture routes partial fragment cleanly and keeps bill clean', async t => {
  const svc = await createSvc(t);
  await svc.ingestInput({ text: ORDER_HO1601 }, { no_ai: true });
  let writes = 0;
  const finance = {
    preview: async () => ({ rows: [] }),
    ingest: async () => { writes++; throw Error('should not bill'); }
  };
  const router = createShortcutRouter(finance, { liveCards: svc });
  const handler = router.stack.find(x => x.route?.path === '/capture').route.stack[0].handle;
  const req = {
    query: { token: 'fusion-test-token' },
    body: { text: '预订号 PHNYJX\n座位号 36H' },
    get: () => ''
  };
  const res = {
    status(n) { this.code = n; return this; },
    json(data) { this.data = data; return data; }
  };
  await handler(req, res);
  assert.equal(writes, 0);
  assert.equal(res.data.mode, 'live_card');
  assert.equal(res.data.merged, true);
  assert.equal(res.data.card.details.seat, '36H');
});

test('Same flight seat screenshot with today date, city shorthand, OTA order ref and靠窗/排座 formats merges cleanly without overwriting itinerary', async t => {
  const svc = await createSvc(t);
  const first = await svc.ingestInput({
    text: '2030-01-04 周五 前往 新加坡\n吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO 预订号 PHNYJX'
  }, { no_ai: true });
  assert.equal(first.action, 'created');

  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());

  const seatCases = [
    { text: `${todayStr} 值机选座\n吉祥航空 HO1601\n上海 → 新加坡\n订单号 112098765432\n36A 靠窗`, expected: '36A' },
    { text: `在线选座\nHO1601 上海\n出行人 XUE/HAO\n已选 28K\n订单号 112098765432`, expected: '28K' },
    { text: `在线选座\nHO1601\n出行人 XUE/HAO\n第19排C座`, expected: '19C' }
  ];

  for (const sc of seatCases) {
    const parsed = parseLiveCardText(sc.text);
    assert.equal(parsed.details.seat, sc.expected);
    const mergedRes = await svc.ingestInput({ text: sc.text }, { no_ai: true });
    assert.equal(mergedRes.action, 'updated');
    assert.equal(mergedRes.card.id, first.card.id);
    assert.equal(mergedRes.card.details.seat, sc.expected);
    assert.equal(mergedRes.card.details.event_date, '2030-01-04');
    assert.equal(mergedRes.card.details.from_airport, '上海浦东');
    assert.equal(mergedRes.card.details.to_airport, '新加坡樟宜');
    assert.equal(mergedRes.card.details.depart_time, '09:30');
    assert.equal(mergedRes.card.details.arrive_time, '15:10');
    assert.ok(mergedRes.card.title.includes('上海浦东 T2→新加坡樟宜 T4'));
  }

  const active = await svc.listCards({ status: 'active' });
  assert.equal(active.length, 1);
});

test('enrichCardInPlace with isSupplementalUpdate rebuilds title/subtitle from mergedDetails without clobbering route', async t => {
  const svc = await createSvc(t);
  const first = await svc.ingestInput({ text: ORDER_HO1601 }, { no_ai: true });
  const updated = await svc.enrichCardInPlace(first.card.id, '吉祥航空 HO1601\n座位号 36H', {
    isSupplementalUpdate: true,
    preparsed_ai_card: {
      kind: 'flight',
      title: '吉祥航空 HO1601',
      subtitle: '座位 36H',
      primary_code: 'HO1601',
      badge_text: '航班',
      details: { flight_no: 'HO1601', airline: '吉祥航空', seat: '36H' }
    }
  });
  assert.ok(updated.title.includes('上海浦东 T2→新加坡樟宜 T4'), `unexpected title: ${updated.title}`);
  assert.ok(updated.subtitle.includes('09:30-15:10') && updated.subtitle.includes('座位 36H'), `unexpected subtitle: ${updated.subtitle}`);
  assert.equal(updated.details.seat, '36H');
  assert.equal(updated.details.from_airport, '上海浦东');
});

test('enrichCardInPlace with preferAiFields corrects wrong regex airport/time and rebuilds title/subtitle', async t => {
  const svc = await createSvc(t);
  const wrongFirst = await svc.ingestInput({
    text: '2030-01-04 吉祥航空 HO1601 已出票\n08:00 15:10\n错误机场 5小时40分 新加坡樟宜T4'
  }, { no_ai: true });
  const corrected = await svc.enrichCardInPlace(wrongFirst.card.id, '2030-01-04 HO1601', {
    preferAiFields: true,
    preparsed_ai_card: {
      kind: 'flight',
      title: '吉祥航空 HO1601 · 上海浦东 T2→新加坡樟宜 T4',
      primary_code: 'HO1601',
      event_time: '2030-01-04T09:30:00+08:00',
      end_time: '2030-01-04T15:10:00+08:00',
      details: {
        flight_no: 'HO1601',
        airline: '吉祥航空',
        event_date: '2030-01-04',
        from_airport: '上海浦东',
        from_terminal: 'T2',
        to_airport: '新加坡樟宜',
        to_terminal: 'T4',
        depart_time: '09:30',
        arrive_time: '15:10',
        seat: '36A'
      }
    }
  });
  assert.equal(corrected.details.from_airport, '上海浦东');
  assert.equal(corrected.details.depart_time, '09:30');
  assert.equal(corrected.details.seat, '36A');
  assert.ok(corrected.title.includes('上海浦东 T2→新加坡樟宜 T4'));
  assert.ok(corrected.subtitle.includes('09:30-15:10'));
});

test('mergeLocalAndAiCard with preferAiFields lets Vision/AI override wrong regex fields while preserving unmentioned local fields', () => {
  const local = {
    kind: 'flight',
    title: '吉祥航空 HO1601 · 浦东→浦东',
    primary_code: 'HO1601',
    badge_text: '08:00',
    event_time: '2030-01-04T08:00:00+08:00',
    has_explicit_date: true,
    details: {
      flight_no: 'HO1601',
      airline: '吉祥航空',
      event_date: '2030-01-04',
      from_airport: '浦东',
      to_airport: '浦东',
      depart_time: '08:00',
      arrive_time: '15:10',
      booking_ref: 'PHNYJX'
    }
  };
  const ai = {
    kind: 'flight',
    title: '吉祥航空 HO1601 · 上海浦东 T2→新加坡樟宜 T4',
    primary_code: 'HO1601',
    badge_text: '已值机',
    event_time: '2030-01-04T09:30:00+08:00',
    end_time: '2030-01-04T15:10:00+08:00',
    has_explicit_date: true,
    details: {
      flight_no: 'HO1601',
      event_date: '2030-01-04',
      from_airport: '上海浦东',
      from_terminal: 'T2',
      to_airport: '新加坡樟宜',
      to_terminal: 'T4',
      depart_time: '09:30',
      arrive_time: '15:10',
      seat: '36A'
    }
  };
  const merged = mergeLocalAndAiCard(local, ai, { preferAiDate: true, preferAiFields: true });
  assert.equal(merged.details.from_airport, '上海浦东');
  assert.equal(merged.details.to_airport, '新加坡樟宜');
  assert.equal(merged.details.depart_time, '09:30');
  assert.equal(merged.details.seat, '36A');
  assert.equal(merged.details.booking_ref, 'PHNYJX');
  assert.ok(merged.title.includes('上海浦东 T2→新加坡樟宜 T4'));
});

test('Real Ctrip HO1601 order + seat/check-in screenshot with "上海一新加坡" and "您可至航司官网在线值机" merges 40G into single card cleanly', async t => {
  const svc = await createSvc(t);
  const first = await svc.ingestInput({
    text: [
      '12:14',
      'HO1601',
      '新加坡',
      '1月4日 周一 前往 新加坡',
      '吉祥航空 HO1601 已出票',
      '09:30 15:10',
      '上海浦东T2 5小时40分 新加坡樟宜T4',
      '出行人 XUE/HAO 预订号 PHNYJX',
      '订单详情 在线选座 行李规定 退改政策',
      '前往上海浦东 T2 预订送机'
    ].join('\n')
  }, { no_ai: true });
  assert.equal(first.action, 'created');

  const seatOcrText = [
    '16:30',
    '13:29',
    '选座/值机',
    '上海一新加坡',
    '1月4日09:30 | HO1601',
    'XUE HAO',
    '座位：40G (已选座)',
    '退订/详情',
    '值机：未值机 (需自行值机)',
    '您可至航司官网在线值机',
    '暂未获取到航司在线值机开放/截止时间，您可尝试至航司官网值机',
    '若错过在线值机，可提前至机场柜台值机',
    '常见问题',
    '如何办理网上值机 值机和选座的区别',
    '网上选座能保证吗',
    '查看详情',
    '值机选座订单列表'
  ].join('\n');

  const parsedSeat = parseLiveCardText(seatOcrText);
  assert.ok(parsedSeat);
  assert.equal(parsedSeat.details.from_airport, '上海');
  assert.equal(parsedSeat.details.to_airport, '新加坡');
  assert.equal(parsedSeat.details.seat, '40G');

  const mergedRes = await svc.ingestInput({ text: seatOcrText }, { no_ai: true });
  assert.equal(mergedRes.action, 'updated');
  assert.equal(mergedRes.card.id, first.card.id);
  assert.equal(mergedRes.card.details.seat, '40G');
  assert.equal(mergedRes.card.details.from_airport, '上海浦东');
  assert.equal(mergedRes.card.details.from_terminal, 'T2');
  assert.equal(mergedRes.card.details.to_airport, '新加坡樟宜');
  assert.equal(mergedRes.card.details.to_terminal, 'T4');
  assert.equal(mergedRes.card.details.depart_time, '09:30');
  assert.equal(mergedRes.card.details.arrive_time, '15:10');
  assert.equal(mergedRes.card.details.event_date, first.card.details.event_date);
  assert.ok(mergedRes.card.title.includes('上海浦东 T2→新加坡樟宜 T4'));

  const active = await svc.listCards({ status: 'active' });
  assert.equal(active.length, 1);
});

test('Same flight_no with garbled airports and mismatched partial check-in date still merges into the single active flight', async t => {
  const svc = await createSvc(t);
  const first = await svc.ingestInput({
    text: '2027-01-04 吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO 预订号 PHNYJX'
  }, { no_ai: true });

  const noisySeat = await svc.ingestInput({
    text: '2027-01-03 开放值机\n吉祥航空 HO1601\n北京 → 广州\n座位：40G (已选座)'
  }, { no_ai: true });

  assert.equal(noisySeat.action, 'updated');
  assert.equal(noisySeat.card.id, first.card.id);
  assert.equal(noisySeat.card.details.seat, '40G');
  assert.equal(noisySeat.card.details.from_airport, '上海浦东');
  assert.equal(noisySeat.card.details.to_airport, '新加坡樟宜');
  assert.equal(noisySeat.card.details.event_date, '2027-01-04');
  assert.equal((await svc.listCards({ status: 'active' })).length, 1);
});

test('Unified same-primary-ID fusion & specificity protection for train, parcel, food, and ticket', async t => {
  const svc = await createSvc(t);

  // 1) Train: same train_no + noisy partial station/date still merges & keeps full route/date
  const tr1 = await svc.ingestInput({
    text: '铁路12306\n2027-01-02 K5385 已出票\n盐城 13:29 → 上海虹桥 15:45\n08车 06A 二等座'
  }, { no_ai: true });
  const tr2 = await svc.ingestInput({
    text: '2027-01-01 检票口 5B\nK5385 您可至车站窗口办理改签\n2站台\n08车 06A 二等座'
  }, { no_ai: true });
  assert.equal(tr2.action, 'updated');
  assert.equal(tr2.card.id, tr1.card.id);
  assert.equal(tr2.card.details.check_in_gate, '5B');
  assert.equal(tr2.card.details.platform_track, '2站台');
  assert.equal(tr2.card.details.from_station, '盐城');
  assert.equal(tr2.card.details.to_station, '上海虹桥');
  assert.equal(tr2.card.details.event_date, '2027-01-02');

  // 2) Parcel: (a) same waybill transitioning in-transit -> arrived merges & adds pickup_code + station; (b) same specific code across SMS/App station naming merges & preserves specific station
  const pa1 = await svc.ingestInput({
    text: '顺丰速运 运输中\n运单号 SF9988776655'
  }, { no_ai: true });
  const pa2 = await svc.ingestInput({
    text: '菜鸟驿站(南门3号店) 已入柜\n运单号 SF9988776655\n地址：北苑A栋楼下\n取件码 1-2-3002'
  }, { no_ai: true });
  assert.equal(pa2.action, 'updated');
  assert.equal(pa2.card.id, pa1.card.id);
  assert.equal(pa2.card.details.pickup_code, '1-2-3002');
  assert.equal(pa2.card.details.station_name, '菜鸟驿站(南门3号店)');

  const pb1 = await svc.ingestInput({
    text: '【菜鸟驿站(南门3号店)】中通包裹已到达，地址：北苑A栋楼下，取件码 3-2-1048'
  }, { no_ai: true });
  const pb2 = await svc.ingestInput({
    text: '菜鸟驿站 待取件\n取件码 3-2-1048\n1号快递柜'
  }, { no_ai: true });
  assert.equal(pb2.action, 'updated');
  assert.equal(pb2.card.id, pb1.card.id);
  assert.equal(pb2.card.details.station_name, '菜鸟驿站(南门3号店)');
  assert.equal(pb2.card.details.cabinet_info, '1号快递柜');

  // 3) Food: same pickup_code + bilingual brand / store shorthand merges without splitting and keeps specific store_name
  const fd1 = await svc.ingestInput({
    text: '霸王茶姬\n门店：国金中心B1店\n取茶码 A086\n伯牙绝弦 x1\n制作中'
  }, { no_ai: true });
  const fd2 = await svc.ingestInput({
    text: 'CHAGEE\n门店：国金中心店\n取茶码 A086\n请取餐'
  }, { no_ai: true });
  assert.equal(fd2.action, 'updated');
  assert.equal(fd2.card.id, fd1.card.id);
  assert.equal(fd2.card.details.store_name, '国金中心B1店');
  assert.ok(fd2.card.details.items.includes('伯牙绝弦'));
  assert.equal(fd2.card.details.food_status, 'ready');

  // 4) Ticket (Show & Voucher): shorter venue or spaced/unspaced voucher code still merges cleanly
  const sh1 = await svc.ingestInput({
    text: '猫眼电影\n《捕风追影》\n影院：金逸影城(万达广场店)\n订单号 MY889900\n2027-02-01 21:50~00:11'
  }, { no_ai: true });
  const sh2 = await svc.ingestInput({
    text: '猫眼电影\n捕风追影\n影院：金逸影城\n订单号 MY889900\n5号IMAX厅 8排18座\n取票码 849201'
  }, { no_ai: true });
  assert.equal(sh2.action, 'updated');
  assert.equal(sh2.card.id, sh1.card.id);
  assert.equal(sh2.card.details.venue, '金逸影城(万达广场店)');
  assert.equal(sh2.card.details.pickup_code, '849201');
  assert.equal(sh2.card.details.hall, '5号IMAX厅');

  const vc1 = await svc.ingestInput({
    text: '美团团购\n双人火锅套餐\n券码：0132 3940 0027\n有效期至 2027-03-01'
  }, { no_ai: true });
  const vc2 = await svc.ingestInput({
    text: '美团团购\n双人火锅套餐\n券码：013239400027\n待到店使用'
  }, { no_ai: true });
  assert.equal(vc2.action, 'updated');
  assert.equal(vc2.card.id, vc1.card.id);

  const activeAll = await svc.listCards({ status: 'active' });
  assert.equal(activeAll.filter(c => c.kind === 'train').length, 1);
  assert.equal(activeAll.filter(c => c.kind === 'parcel').length, 2);
  assert.equal(activeAll.filter(c => c.kind === 'food').length, 1);
  assert.equal(activeAll.filter(c => c.kind === 'ticket').length, 2);
});

test('Paper boarding pass photo automatically infers 已值机 and merges gate, seat, boarding time into existing flight', async t => {
  const svc = await createSvc(t);
  const first = await svc.ingestInput({
    text: '2030-01-04 吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO 预订号 PHNYJX'
  }, { no_ai: true });

  const passRes = await svc.ingestInput({
    text: 'BOARDING PASS\nHO1601\nGATE D68\nSEAT 40G\nBOARDING TIME 08:50'
  }, { no_ai: true });

  assert.equal(passRes.action, 'updated');
  assert.equal(passRes.card.id, first.card.id);
  assert.equal(passRes.card.details.ticket_status, '已值机');
  assert.equal(passRes.card.details.boarding_gate, 'D68');
  assert.equal(passRes.card.details.seat, '40G');
  assert.equal(passRes.card.details.boarding_time, '08:50');
  assert.equal(passRes.card.details.booking_ref, 'PHNYJX');
  assert.equal(passRes.card.details.from_airport, '上海浦东');
  assert.equal(passRes.card.details.to_airport, '新加坡樟宜');
});
