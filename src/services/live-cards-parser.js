'use strict';
const {disposition, rejectInvalid, credible} = require('./live-card-policy');
const { hasExplicitDateInText } = require('./live-card-fusion');

const { createHash } = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { isTestEnv } = require('./finance-parser');

const getLiveCardAIConfig = () => ({
  apiKey: String(process.env.LIVE_CARD_API_KEY || process.env.DEEPSEEK_API_KEY || '').trim(),
  baseUrl: String(process.env.LIVE_CARD_BASE_URL || process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(),
  model: String(process.env.LIVE_CARD_MODEL || process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim(),
  timeoutMs: Number(process.env.LIVE_CARD_AI_TIMEOUT_MS) || 7000
});

const LIVE_CARD_AI_CACHE = new Map();
const LIVE_CARD_AI_CACHE_TTL_MS = 5 * 60 * 1000;
const LIVE_CARD_AI_CACHE_MAX = 200;

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 8 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

const INVALID_DETAIL_PLACEHOLDER_RE = /^(?:无|暂无|未知|不详|待定|待公布|未公布|未分配|待分配|未选座|待选座|未值机|待值机|未出|暂未公布|暂未分配|暂无信息|暂缺|没有|空|none|null|n\/a|na|tbd|unknown|nil|—+|--*|-+|\/+)$/i;
const GENERIC_STORE_LABEL_RE = /^(?:自提门店|取餐门店|当前门店|选择门店|下单门店|附近门店|全部门店|门店地址|门店信息|门店详情|堂食门店|外带门店|外送门店|所在门店|餐厅|门店|取件通知|到件通知)$/i;
const CLOCK_TIME_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

function cleanDetailToken(val, maxLen = 64) {
  const s = String(val ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  if (!s || INVALID_DETAIL_PLACEHOLDER_RE.test(s)) return '';
  return s;
}

// Restrict the correction to a standalone OCR prefix before a slash-form name.
function cleanFlightPassenger(value) {
  return String(value || '').trim().replace(/^WITA\s+(?=[A-Z-]+\/[A-Z])/i, '');
}

function sanitizeCardDetails(kind, rawDetails = {}) {
  const src = (rawDetails && typeof rawDetails === 'object' && !Array.isArray(rawDetails)) ? { ...rawDetails } : {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'string') {
      src[k] = cleanDetailToken(v, 100);
    }
  }
  if (Array.isArray(src._manual_fields)) {
    src._manual_fields = [...new Set(src._manual_fields.map(x => String(x || '').trim()).filter(Boolean))];
  }
  if (Array.isArray(src.passengers)) {
    src.passengers = src.passengers
      .filter(p => p && typeof p === 'object')
      .map(p => ({
        name: cleanDetailToken(p.name, 32),
        seat: cleanDetailToken(p.seat, 16).toUpperCase(),
        carriage: cleanDetailToken(p.carriage, 12),
        seat_class: cleanDetailToken(p.seat_class, 20),
        booking_ref: cleanDetailToken(p.booking_ref, 24).toUpperCase()
      }))
      .filter(p => p.name || p.seat || p.carriage || p.booking_ref);
  }

  const cleanHm = v => {
    const s = cleanDetailToken(v, 10);
    return /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s) ? `${s.split(':')[0].padStart(2, '0')}:${s.split(':')[1]}` : '';
  };

  if (kind === 'flight') {
    const cleanAirport = v => {
      const s = cleanDetailToken(v, 32);
      if (!s || CLOCK_TIME_RE.test(s) || /^(?:出发|到达|出发地|目的地|始发|终到)$/.test(s) || AIRPORT_PROSE_NOISE_RE.test(s)) return '';
      return s;
    };
    src.from_airport = cleanAirport(src.from_airport);
    src.to_airport = cleanAirport(src.to_airport);
    src.depart_time = cleanHm(src.depart_time);
    src.arrive_time = cleanHm(src.arrive_time);
    if ('boarding_time' in src) src.boarding_time = cleanHm(src.boarding_time);
    if ('checkin_cutoff_time' in src) src.checkin_cutoff_time = cleanHm(src.checkin_cutoff_time);
    const gate = cleanDetailToken(src.boarding_gate, 14).toUpperCase();
    src.boarding_gate = (gate && !CLOCK_TIME_RE.test(gate) && /^[A-Z0-9][A-Z0-9,\s-]{0,11}$/.test(gate)) ? gate : '';
    const counter = cleanDetailToken(src.checkin_counter, 16).toUpperCase();
    src.checkin_counter = (counter && !CLOCK_TIME_RE.test(counter) && /^[A-Z0-9一二三四][A-Z0-9区,\s/-]{0,14}$/.test(counter)) ? counter : '';
    if (src.passenger) src.passenger = cleanFlightPassenger(src.passenger);
    let seat = cleanDetailToken(src.seat, 20).toUpperCase()
      .replace(/[\(（]\s*(?:靠窗|过道|中间|窗边|走廊)\s*[\)）]?/g, '')
      .replace(/(?:靠窗|过道|中间|窗边|走廊)$/g, '')
      .trim();
    const rowSeatM = seat.match(/^第?(\d{1,2})\s*排\s*([A-Z])\s*座?$/);
    if (rowSeatM) seat = `${rowSeatM[1]}${rowSeatM[2]}`;
    src.seat = (seat && !CLOCK_TIME_RE.test(seat) && /^\d{1,2}[A-Z]$/.test(seat)) ? seat : '';
    const ref = cleanDetailToken(src.booking_ref, 20).toUpperCase();
    src.booking_ref = (ref && !CLOCK_TIME_RE.test(ref) && /^[A-Z0-9-]{4,18}$/.test(ref)) ? ref : '';
    if ('baggage_carousel' in src) {
      const bag = cleanDetailToken(src.baggage_carousel, 14).toUpperCase();
      src.baggage_carousel = (bag && !CLOCK_TIME_RE.test(bag) && /^[A-Z0-9-]{1,12}$/.test(bag)) ? bag : '';
    }
    if ('cabin_class' in src) {
      const cab = cleanDetailToken(src.cabin_class, 20);
      src.cabin_class = (cab && !CLOCK_TIME_RE.test(cab)) ? cab : '';
    }
  } else if (kind === 'train') {
    const cleanSt = v => {
      const s = cleanDetailToken(v, 24);
      if (!s || CLOCK_TIME_RE.test(s) || /^(?:出发|到达|出发站|到达站)$/.test(s) || TRAIN_STATION_PROSE_NOISE_RE.test(s)) return '';
      return s;
    };
    src.from_station = cleanSt(src.from_station);
    src.to_station = cleanSt(src.to_station);
    if ('depart_time' in src) src.depart_time = cleanHm(src.depart_time);
    if ('arrive_time' in src) src.arrive_time = cleanHm(src.arrive_time);
    if ('checkin_cutoff_time' in src) src.checkin_cutoff_time = cleanHm(src.checkin_cutoff_time);
    const gate = cleanDetailToken(src.check_in_gate, 14).toUpperCase();
    src.check_in_gate = (gate && !CLOCK_TIME_RE.test(gate) && /^[A-Z0-9][A-Z0-9,\s-]{0,11}$/.test(gate)) ? gate : '';
    const seat = cleanDetailToken(src.seat, 14);
    src.seat = (seat && !CLOCK_TIME_RE.test(seat) && /^\d{1,3}[A-Za-z]?(?:上铺|中铺|下铺|号)?$/.test(seat)) ? seat.toUpperCase() : '';
    if ('waiting_room' in src) {
      const wr = cleanDetailToken(src.waiting_room, 24);
      src.waiting_room = (wr && !CLOCK_TIME_RE.test(wr)) ? wr : '';
    }
    if ('platform_track' in src) {
      const pt = cleanDetailToken(src.platform_track, 20);
      src.platform_track = (pt && !CLOCK_TIME_RE.test(pt)) ? pt : '';
    }
    if ('booking_ref' in src) {
      const ref = cleanDetailToken(src.booking_ref, 20).toUpperCase();
      src.booking_ref = (ref && !CLOCK_TIME_RE.test(ref) && /^[A-Z0-9-]{4,18}$/.test(ref)) ? ref : '';
    }
  } else if (kind === 'parcel') {
    const code = cleanDetailToken(src.pickup_code, 32).toUpperCase();
    const cab = cleanDetailToken(src.cabinet_info, 32);
    src.cabinet_info = (cab && !CLOCK_TIME_RE.test(cab) && cab.toUpperCase() !== code) ? cab : '';
    const loc = cleanDetailToken(src.location, 64);
    src.location = (loc && !CLOCK_TIME_RE.test(loc) && loc !== cleanDetailToken(src.station_name, 64)) ? loc : '';
    if ('pickup_status' in src) {
      const ps = cleanDetailToken(src.pickup_status, 20);
      src.pickup_status = (ps && !CLOCK_TIME_RE.test(ps)) ? ps : '';
    }
    if ('package_count' in src) {
      const n = Number(src.package_count);
      src.package_count = (Number.isInteger(n) && n > 0 && n <= 99) ? n : null;
    }
  } else if (kind === 'food' || kind === 'queue' || kind === 'ticket' || kind === 'medicine') {
    for (const key of ['pickup_spot', 'items', 'hall', 'seat', 'venue', 'dosage', 'timing_note', 'location', 'waiting_room', 'status_text', 'usage_rules', 'entry_status', 'voucher_status']) {
      if (typeof src[key] === 'string' && CLOCK_TIME_RE.test(src[key])) src[key] = '';
    }
    if (kind === 'food') {
      if (typeof src.store_name === 'string' && (GENERIC_STORE_LABEL_RE.test(src.store_name) || CLOCK_TIME_RE.test(src.store_name))) {
        src.store_name = '';
      }
      if ('estimated_pickup_time' in src) src.estimated_pickup_time = cleanHm(src.estimated_pickup_time);
      if ('item_count' in src) {
        const n = Number(src.item_count);
        src.item_count = (Number.isInteger(n) && n > 0 && n <= 99) ? n : null;
      }
    }
    if (kind === 'queue') {
      if (typeof src.restaurant === 'string' && GENERIC_STORE_LABEL_RE.test(src.restaurant)) {
        src.restaurant = '';
      }
      if ('current_calling_no' in src) {
        const cno = cleanDetailToken(src.current_calling_no, 20).toUpperCase();
        src.current_calling_no = (cno && !CLOCK_TIME_RE.test(cno) && /^[A-Z]?\d{1,5}$/.test(cno)) ? cno : '';
      }
      if ('queue_status' in src && !['waiting', 'near', 'calling', 'passed', 'unknown'].includes(src.queue_status)) {
        src.queue_status = 'unknown';
      }
    }
    if (kind === 'ticket') {
      if ('end_time' in src) src.end_time = cleanHm(src.end_time);
      if ('start_time' in src) src.start_time = cleanHm(src.start_time);
      for (const cntKey of ['ticket_count', 'remaining_count']) {
        if (cntKey in src) {
          const n = src[cntKey] == null || src[cntKey] === '' ? NaN : Number(src[cntKey]);
          src[cntKey] = (Number.isInteger(n) && n >= 0 && n <= 99) ? n : null;
        }
      }
    }
    for (const numKey of ['cups_ahead', 'tables_ahead', 'wait_minutes']) {
      if (src[numKey] !== undefined && src[numKey] !== null && src[numKey] !== '') {
        const n = Number(src[numKey]);
        src[numKey] = (Number.isInteger(n) && n >= 0) ? n : null;
      } else if (numKey in src) {
        src[numKey] = null;
      }
    }
  }
  return rejectInvalid(src);
}

const CARD_KINDS = ['parcel', 'food', 'train', 'flight', 'ticket', 'medicine'];

const KIND_META = {
  parcel: { label: '快递取件', short: '快递', icon: 'shippingbox.fill', emoji: '📦', colorToken: 'amber', accentHex: '#FBBF24' },
  food: { label: '餐饮取餐', short: '取餐', icon: 'cup.and.saucer.fill', emoji: '🧋', colorToken: 'coral', accentHex: '#FB923C' },
  train: { label: '火车高铁', short: '高铁', icon: 'tram.fill', emoji: '🚄', colorToken: 'aqua', accentHex: '#38BDF8' },
  flight: { label: '航班出行', short: '航班', icon: 'airplane', emoji: '✈️', colorToken: 'indigo', accentHex: '#60A5FA' },
  ticket: { label: '电影演出', short: '票务', icon: 'ticket.fill', emoji: '🎬', colorToken: 'lavender', accentHex: '#A78BFA' },
  medicine: { label: '用药提醒', short: '用药', icon: 'pills.fill', emoji: '💊', colorToken: 'mint', accentHex: '#34D399' }
};

const VOUCHER_META = { label: '团购核销', short: '核销', icon: 'qrcode', emoji: '🎫', colorToken: 'teal', accentHex: '#2DD4BF' };

const STATUS_COLOR_TOKENS = {
  urgentHex: '#FB7185',
  doneHex: '#10B981',
  doneTextHex: '#6EE7B7',
  companionHex: '#94A3B8'
};

function splitGluedDiscountToken(numStr) {
  const s = String(numStr || '').replace(/,/g, '').trim();
  if (!s) return { amount: null, discount: '', ambiguous: false };
  if (/^[1-9](?:\.\d)?$/.test(s)) return { amount: null, discount: `${s}折`, ambiguous: false };
  const dec = s.match(/^(\d+)([1-9]\.\d)$/);
  if (dec && Number(dec[1]) > 0) return { amount: dec[1], discount: `${dec[2]}折`, ambiguous: Number(dec[1]) < 10 };
  const intD = s.match(/^(\d+(?:\.\d)?)([1-9])$/);
  if (intD && Number(intD[1]) > 0) return { amount: intD[1], discount: `${intD[2]}折`, ambiguous: true };
  return { amount: null, discount: `${s}折`, ambiguous: true };
}

function cleanStr(val, maxLen = 200) {
  return String(val ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function getTodayDateStr(tz = process.env.ATOM_TIMEZONE || 'Asia/Shanghai') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function extractUrls(text) {
  const raw = String(text || '');
  const matches = raw.match(/https?:\/\/[^\s<>"'）】》\]]+/gi) || [];
  return [...new Set(matches.map(u => u.replace(/[.,;!?，。；！？]+$/, '')))];
}

const CN_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function weekdayOfIso(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return -1;
  return new Date(`${isoDate}T12:00:00+08:00`).getUTCDay();
}

function formatShortDateCn(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dow = weekdayOfIso(isoDate);
  const wLabel = dow >= 0 ? ` 周${CN_WEEKDAYS[dow]}` : '';
  return `${Number(m[2])}月${Number(m[3])}日${wLabel}`;
}

function shiftIsoDays(isoDate, deltaDays) {
  const ms = Date.parse(`${isoDate}T12:00:00+08:00`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

function stripOrderDateClauses(text) {
  return String(text || '')
    .replace(
      /(?:下单|预订|预定|购票|出票|支付|付款|交易|创建|订单)(?:时间|日期)[：:\s]*(?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}月\d{1,2}日|(?<![\d-])\d{1,2}[-/]\d{1,2}(?![\d-]))(?:\s*[0-2]?\d:\d{2}(?::\d{2})?)?/g,
      ' '
    )
    .replace(
      /(?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}月\d{1,2}日)(?:\s*[0-2]?\d:\d{2}(?::\d{2})?)?\s*(?:下单|预订|预定|购票|出票|支付|付款|交易|创建)/g,
      ' '
    );
}

function normalizeDateFromText(text, fallbackDate = null) {
  const baseDate = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) ? fallbackDate : getTodayDateStr();
  const baseYear = Number(baseDate.slice(0, 4));
  const s = String(text || '');
  let m = s.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  m = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (m) {
    const mm = m[1].padStart(2, '0');
    const dd = m[2].padStart(2, '0');
    const candThis = `${baseYear}-${mm}-${dd}`;
    const candNext = `${baseYear + 1}-${mm}-${dd}`;

    const wdMatch = s.match(/\d{1,2}\s*月\s*\d{1,2}\s*[日号]\s*[\(（]?\s*(?:周|星期)([日天一二三四五六])/);
    if (wdMatch) {
      const targetDow = wdMatch[1] === '天' ? 0 : CN_WEEKDAYS.indexOf(wdMatch[1]);
      if (targetDow >= 0) {
        if (weekdayOfIso(candThis) === targetDow && candThis >= baseDate) return candThis;
        if (weekdayOfIso(candNext) === targetDow && candThis < baseDate) return candNext;
      }
    }

    const daysAgo = Math.round((Date.parse(`${baseDate}T00:00:00+08:00`) - Date.parse(`${candThis}T00:00:00+08:00`)) / 86400000);
    if (daysAgo > 30) return candNext;
    return candThis;
  }
  m = s.match(/(?<![¥￥$\d:.-])(0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])(?![\d:.-]|元|块|折|%|kg|g|ml|张|人|份|页|位|个|件|杯|桌)/)
    || s.match(/(?<![\d:.-])(0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])(?=\s*[\(（]?\s*(?:周|星期)[日天一二三四五六])/);
  if (m) {
    const mm = m[1].padStart(2, '0');
    const dd = m[2].padStart(2, '0');
    const candThis = `${baseYear}-${mm}-${dd}`;
    const candNext = `${baseYear + 1}-${mm}-${dd}`;
    const wdMatch = s.match(/\d{1,2}\s*[-/.]\s*\d{1,2}\s*[\(（]?\s*(?:周|星期)([日天一二三四五六])/);
    if (wdMatch) {
      const targetDow = wdMatch[1] === '天' ? 0 : CN_WEEKDAYS.indexOf(wdMatch[1]);
      if (targetDow >= 0) {
        if (weekdayOfIso(candThis) === targetDow && candThis >= baseDate) return candThis;
        if (weekdayOfIso(candNext) === targetDow && candThis < baseDate) return candNext;
      }
    }
    const daysAgo = Math.round((Date.parse(`${baseDate}T00:00:00+08:00`) - Date.parse(`${candThis}T00:00:00+08:00`)) / 86400000);
    if (daysAgo > 30) return candNext;
    return candThis;
  }
  if (/(?:^|[\s，,(（])后天(?=$|[\s，,)）\d]|发|开|起|至|到)/.test(s)) return shiftIsoDays(baseDate, 2);
  if (/(?:^|[\s，,(（])(?:明天|明日)(?=$|[\s，,)）\d]|发|开|起|至|到)/.test(s)) return shiftIsoDays(baseDate, 1);
  if (/(?:^|[\s，,(（])(?:今天|今日)(?=$|[\s，,)）\d]|发|开|起|至|到)/.test(s)) return baseDate;
  return baseDate;
}

function resolveCandidateIsoAndWeekday(rawSegment, baseDate) {
  const iso = normalizeDateFromText(rawSegment, baseDate);
  const wdM = String(rawSegment || '').match(/(?:周|星期)([日天一二三四五六])/);
  let hasWeekdayMatch = false;
  if (wdM) {
    const targetDow = wdM[1] === '天' ? 0 : CN_WEEKDAYS.indexOf(wdM[1]);
    hasWeekdayMatch = targetDow >= 0 && weekdayOfIso(iso) === targetDow;
  }
  return { iso, hasWeekdayMatch };
}

function extractDateCandidates(text, fallbackDate = null) {
  const baseDate = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) ? fallbackDate : getTodayDateStr();
  const s = String(text || '');
  if (!s) return [];

  const specs = [
    {
      re: /(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?(?:\s*[\(（]?\s*(?:周|星期)[日天一二三四五六][\)）]?)?/g,
      hasYear: true
    },
    {
      re: /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号](?:\s*[\(（]?\s*(?:周|星期)[日天一二三四五六][\)）]?)?/g,
      hasYear: false
    },
    {
      re: /(?<![¥￥$\d:.-])(0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])(?![\d:.-]|元|块|折|%|kg|g|ml|张|人|份|页|位|个|件|杯|桌)(?:\s*[\(（]?\s*(?:周|星期)[日天一二三四五六][\)）]?)?/g,
      hasYear: false
    },
    {
      re: /(?<![\d:.-])(0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])(?=\s*[\(（]?\s*(?:周|星期)[日天一二三四五六])(?:\s*[\(（]?\s*(?:周|星期)[日天一二三四五六][\)）]?)?/g,
      hasYear: false
    },
    {
      re: /(?:^|[\s，,(（])(?:后天|明天|明日|今天|今日)(?=$|[\s，,)）\d]|发|开|起|至|到)/g,
      hasYear: false,
      relative: true
    }
  ];

  const candidates = [];
  const occupiesSpan = (start, end) => candidates.some(c => start < c.end && end > c.index);

  for (const spec of specs) {
    const re = new RegExp(spec.re.source, spec.re.flags);
    let m;
    while ((m = re.exec(s)) !== null) {
      let matchStart = m.index;
      let raw = m[0];
      if (spec.relative) {
        const leadingTrim = raw.match(/^[\s，,(（]+/);
        if (leadingTrim) {
          matchStart += leadingTrim[0].length;
          raw = raw.slice(leadingTrim[0].length);
        }
      }
      const matchEnd = matchStart + raw.length;
      if (occupiesSpan(matchStart, matchEnd)) continue;

      const { iso, hasWeekdayMatch } = resolveCandidateIsoAndWeekday(raw, baseDate);
      const afterSlice = s.slice(matchEnd, matchEnd + 28);
      const hasSeconds = /^\s*[0-2]?\d:\d{2}:\d{2}/.test(afterSlice);

      const lineStart = s.lastIndexOf('\n', matchStart - 1) + 1;
      const lineEndRaw = s.indexOf('\n', matchEnd);
      const lineEnd = lineEndRaw < 0 ? s.length : lineEndRaw;
      const lineText = s.slice(lineStart, lineEnd);

      const prevLineEnd = lineStart > 0 ? lineStart - 1 : 0;
      const prevLineStart = lineStart > 0 ? s.lastIndexOf('\n', prevLineEnd - 1) + 1 : 0;
      const prevLineText = lineStart > 0 ? s.slice(prevLineStart, prevLineEnd).trim() : '';

      candidates.push({
        iso,
        raw: raw.trim(),
        index: matchStart,
        end: matchEnd,
        hasYear: spec.hasYear,
        hasWeekdayMatch,
        hasSeconds,
        before24: s.slice(Math.max(0, matchStart - 24), matchStart),
        before18: s.slice(Math.max(0, matchStart - 18), matchStart),
        after24: afterSlice.slice(0, 24),
        lineText,
        prevLineText,
        score: 0
      });
    }
  }

  candidates.sort((a, b) => a.index - b.index);
  return candidates;
}

function selectBestTravelDate(fullText, { anchorText = '', cardBlock = '', fallbackDate = null } = {}) {
  const baseDate = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) ? fallbackDate : getTodayDateStr();
  const text = String(fullText || '');
  const candidates = extractDateCandidates(text, baseDate);
  if (!candidates.length) {
    return { date: baseDate, hasExplicitDate: false, distinctDates: [], ambiguous: false };
  }

  const anchorIdx = anchorText ? text.toUpperCase().indexOf(String(anchorText).toUpperCase()) : -1;
  const maxFutureIso = shiftIsoDays(baseDate, 180);

  const travelLabelRe = /(?:乘车日期|发车日期|发车时间|出发日期|起飞日期|航班日期|行程日期|去程|返程)\s*[：:\s]*$/;
  const nonTravelRe = /(?:下单|预订|预定|购票|出票|支付|付款|交易|创建|打印|制票|退票|免费退|改签|截止|截至|有效期|活动|促销|优惠|开售|订单时间|订单日期)/;
  const prevLineLabelRe = /^(?:下单|预订|预定|购票|出票|支付|付款|交易|创建|订单)(?:时间|日期)?[：:\s]*$/;
  const rangeRe = /(?:[-–—~～至到]\s*$|^\s*[-–—~～至到])/;

  for (const c of candidates) {
    let score = 0;
    if (travelLabelRe.test(c.before18)) score += 120;
    if (nonTravelRe.test(c.before24) || nonTravelRe.test(c.after24) || prevLineLabelRe.test(c.prevLineText)) {
      score -= 140;
    }
    if (c.hasSeconds) score -= 130;
    if (rangeRe.test(c.before18) || /^\s*(?:前有效|到期|前退票|截止|[-–—~～]\s*\d{1,2}\s*[月./-])/.test(c.after24)) {
      score -= 60;
    }

    const inCardBlock = Boolean(cardBlock && cardBlock.includes(c.raw));
    const nearAnchor = anchorIdx >= 0 && c.index >= anchorIdx - 180 && c.index <= anchorIdx + 120;
    if (inCardBlock || nearAnchor) {
      score += 60;
      if (anchorIdx >= 0 && c.index >= anchorIdx - 80 && c.index <= anchorIdx + 80) {
        score += 30;
      }
    }

    if (c.hasWeekdayMatch) score += 35;

    if (c.iso > baseDate && c.iso <= maxFutureIso) {
      score += 40;
    } else if (c.iso === baseDate) {
      score += 20;
    } else if (c.iso < baseDate) {
      score -= 40;
    }

    c.score = score;
  }

  const ranked = [...candidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });
  const best = ranked[0];

  const plausible = ranked.filter(c => c.score > -50);
  const byIsoBest = new Map();
  for (const c of plausible) {
    if (!byIsoBest.has(c.iso)) byIsoBest.set(c.iso, c.score);
  }
  const distinctDates = [...byIsoBest.keys()];
  const secondBestScore = distinctDates.length >= 2 ? byIsoBest.get(distinctDates[1]) : -Infinity;
  const ambiguous = Boolean(
    (distinctDates.length >= 2 && (best.score - secondBestScore) < 40)
    || (best.iso < baseDate && plausible.some(c => c.iso >= baseDate))
  );

  return {
    date: best.iso,
    hasExplicitDate: true,
    distinctDates,
    ambiguous
  };
}

function buildIsoDateTime(dateStr, hhmm, offset = '+08:00') {
  if (!dateStr || !hhmm) return null;
  const m = String(hhmm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  return `${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${offset}`;
}

function addHoursIso(isoStr, hours) {
  if (!isoStr) return null;
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + hours * 3600 * 1000).toISOString();
}

const STATUS_BAR_LINE_RE = /^(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:\s+(?:5G|4G|3G|LTE|Wi-?Fi|HD|\d{1,3}%)){0,4}|(?:中国移动|中国联通|中国电信|CHN-[A-Z]+|CMCC|CUCC|CTCC)\s*(?:5G|4G|LTE)?\s*(?:\d{1,3}%)?|(?:5G|4G|3G|LTE|Wi-?Fi)\s*(?:\d{1,3}%)?|\d{1,3}%)$/i;

function stripLeadingStatusBarLines(text) {
  const raw = String(text || '');
  const nonEmpty = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return raw;
  let start = 0;
  while (start < Math.min(2, nonEmpty.length - 1) && STATUS_BAR_LINE_RE.test(nonEmpty[start])) {
    start++;
  }
  return nonEmpty.slice(start).join('\n');
}

function stripLeadingInlineClock(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return String(text || '');
  const first = lines[0];
  if (/^(?:[01]?\d|2[0-3]):[0-5]\d\s+/.test(first)
    && /(?:5G|4G|LTE|Wi-?Fi|\d{1,3}%|返回|关闭|订单|详情|电影票|团购|排队|取件|待取件|待使用|核销|用药|吃药|票夹)/i.test(first)
    && !/(?:[-–—~～]\s*\d{1,2}:\d{2}|开场|放映|发车|起飞|服药|吃药)/.test(first)) {
    lines[0] = first.replace(/^(?:[01]?\d|2[0-3]):[0-5]\d\s+/, '').trim();
    if (!lines[0]) lines.shift();
  }
  return lines.join('\n');
}

function pickHighestScoredPlatform(scores) {
  let bestName = '';
  let bestScore = 0;
  for (const [name, score] of Object.entries(scores)) {
    if (score >= 2 && score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }
  return bestName;
}

// =========================================================
// 1. 📦 快递取件四段式精准解析
// =========================================================
function detectParcelPlatform(text, options = {}) {
  const explicitApp = cleanStr(options.app || '', 40);
  if (explicitApp && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(explicitApp)) {
    return explicitApp;
  }
  const s = String(text || '');
  if (/闲鱼|咸鱼|xianyu|fleamarket/i.test(s)) return '闲鱼';
  if (/拼多多|\bpdd\b|多多买菜|多多驿站/i.test(s)) return '拼多多';
  if (/淘宝|天猫|淘鲜达|taobao/i.test(s)) return '淘宝';
  if (/得物|poizon|dewu/i.test(s)) return '得物';
  if (/shopee/i.test(s)) return 'Shopee';
  if (/lazada/i.test(s)) return 'Lazada';
  if (/【京东】|京东App|京东商城|京东到家|京东自提柜/i.test(s)) return '京东';

  let tbScore = 0;
  let tbDistinctive = false;
  for (const [re, w, dist] of [
    [/88VIP/i, 2, true], [/淘金币/, 2, true], [/淘宝物流/, 2, true], [/天猫超市/, 2, true], [/官方立减/, 2, true], [/淘宝客服/, 2, true],
    [/延长收货/, 1, false], [/联系卖家/, 1, false], [/确认收货/, 1, false], [/查看物流/, 1, false], [/申请售后/, 1, false]
  ]) {
    if (re.test(s)) {
      tbScore += w;
      if (dist) tbDistinctive = true;
    }
  }
  if (!tbDistinctive && !(/延长收货/.test(s) && /联系卖家/.test(s))) tbScore = 0;

  let pddScore = 0;
  let pddDistinctive = false;
  for (const [re, w, dist] of [
    [/百亿补贴/, 2, true], [/多多钱包/, 2, true], [/多多果园/, 2, true], [/拼单成功/, 2, true], [/先用后付/, 2, true], [/去拼单/, 2, true], [/多多客服/, 2, true],
    [/极速退款/, 1, false], [/确认收货/, 1, false], [/联系商家/, 1, false], [/申请退款/, 1, false]
  ]) {
    if (re.test(s)) {
      pddScore += w;
      if (dist) pddDistinctive = true;
    }
  }
  if (!pddDistinctive) pddScore = 0;

  let jdScore = 0;
  let jdDistinctive = false;
  for (const [re, w, dist] of [
    [/PLUS会员/i, 2, true], [/京豆/, 2, true], [/京享值/, 2, true], [/京东白条/, 2, true], [/京东物流/, 2, true], [/京东客服/, 2, true],
    [/白条/, 1, false], [/再次购买/, 1, false], [/查看物流/, 1, false], [/申请售后/, 1, false], [/确认收货/, 1, false]
  ]) {
    if (re.test(s)) {
      jdScore += w;
      if (dist) jdDistinctive = true;
    }
  }
  if (!jdDistinctive) jdScore = 0;

  const ecomHit = pickHighestScoredPlatform({ 淘宝: tbScore, 拼多多: pddScore, 京东: jdScore });
  if (ecomHit) return ecomHit;

  if (/菜鸟(?:驿站|裹裹)?/.test(s)) return '菜鸟';
  if (/丰巢/.test(s)) return '丰巢';

  let cnScore = 0;
  for (const [re, w] of [
    [/身份码取件/, 2], [/菜鸟包裹侠/, 2], [/亲友代取/, 2], [/查寄取/, 2], [/一键取件/, 2], [/裹裹/, 2],
    [/身份码/, 1], [/找人代取/, 1], [/驿站营业时间/, 1], [/扫码取件/, 1]
  ]) {
    if (re.test(s)) cnScore += w;
  }

  let fcScore = 0;
  for (const [re, w] of [
    [/扫码开柜/, 2], [/远程开柜/, 2], [/免费保管18小时/, 2], [/丰巢会员/, 2], [/超时赞赏/, 2], [/输入取件码开柜/, 2],
    [/开柜取件/, 1]
  ]) {
    if (re.test(s)) fcScore += w;
  }

  const pickupHit = pickHighestScoredPlatform({ 菜鸟: cnScore, 丰巢: fcScore });
  if (pickupHit) return pickupHit;

  if (/京东/.test(s)) return '京东';
  if (/顺丰/.test(s)) return '顺丰';
  if (/盒马/.test(s)) return '盒马';
  return '';
}

function parseParcelText(text, options = {}) {
  const parcelTrigger = /(取件码|提货码|取货码|待取件|已代收|出库码|取件凭证|菜鸟驿站|丰巢|兔喜|近邻宝|妈妈驿站|蜜罐|快递柜|智能柜|自提柜|代收点|中邮速递易|小兵驿站|驿站|快递.*?(?:已到|到达|已放入|已存入|货架|格口)|(?:运单号|快递单号|物流单号)[\s\S]{0,30}(?:运输中|派送中|已揽收|已发出)|(?:运输中|派送中|已揽收|已发出)[\s\S]{0,30}(?:运单号|快递单号|物流单号))/i;
  if (!parcelTrigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1) 取件码：支持 3-2-1048、12-3-45、A-2-108、A102、6-8位数字、分组数字及码在标签上方或下方
  let pickupCode = '';
  const codePatterns = [
    /(?:取件码|提货码|取货码|出库码|取码|取件号)[：:\s为是【\[]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,4}\d{3,8}|\d{3,4}\s+\d{3,4}|\d{4,8})/,
    /(?:^|\n)\s*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,3}\d{3,8}|\d{3,4}\s+\d{3,4}|\d{5,8})\s*\n+(?:[^\n]{0,18}\n+)?\s*(?:取件码|提货码|取货码|出库码|凭取件码|扫码取件)/,
    /凭[：:\s]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|\d{5,8})/,
    /(?<![\d-])(\d{1,3}-\d{1,2}-\d{2,6})(?![\d-])/,
    /取[：:\s]*([A-Za-z0-9-]{4,12})/
  ];
  for (const re of codePatterns) {
    const m = bodyText.match(re);
    if (m && m[1]) {
      pickupCode = m[1].replace(/\s+/g, '').trim();
      break;
    }
  }
  const waybillMatch = bodyText.match(/(?:运单号|快递单号|物流单号)[：:\s#]*([A-Za-z0-9]{8,24})\b/i);
  const waybillNo = waybillMatch ? waybillMatch[1].toUpperCase() : '';
  const isSingleTransitParcel = Boolean(
    !pickupCode
    && waybillNo
    && /(?:运输中|派送中|已揽收|发往|已发出)/.test(bodyText)
    && !/(?:运输中\s*[·:]?\s*\d+\s*件|历史签收|待发货\s*[·:]?\s*\d+\s*件|近日签收)/.test(bodyText)
  );
  if (!pickupCode && !isSingleTransitParcel) return null;

  // 2) 快递公司
  const courierMatch = bodyText.match(/(顺丰(?:速运)?|京东(?:物流|快递)?|中通|圆通|韵达|申通|极兔|邮政|EMS|德邦|菜鸟裹裹|丹鸟|丰网)/i);
  const courier = courierMatch ? courierMatch[1].replace(/快递|物流|速运/, '') : '';

  // 3) 驿站 / 柜品牌完整名字（优先带分店括号的完整名称，避免被开头【菜鸟驿站】前缀截断）
  let stationName = '';
  const stationPatterns = [
    /(菜鸟驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /([\u4e00-\u9fa5A-Za-z0-9]{2,20}菜鸟驿站(?:\([^)）\n]{1,24}\)|（[^）\n]{1,24}）)?)/,
    /(丰巢(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(兔喜生活(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(妈妈驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(菜鸟(?:驿站|自提柜)(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(丰巢(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(兔喜(?:生活|快递超市)(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(妈妈驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(近邻宝(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(京东(?:自提柜|快递柜)(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(顺丰(?:速运)?(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(蜜罐(?:智能)?(?:快递)?柜|中邮速递易|速递易|小兵驿站|熊猫快收|多多驿站|多多买菜自提点|韵达快递超市|极兔邻里|百世邻里|便民驿站|快递超市)/,
    /([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:驿站|快递柜|智能柜|自提柜|代收点|快递超市)(?:\([^)）\n]{1,24}\)|（[^）\n]{1,24}）)?)/,
    /(丰巢(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/
  ];
  for (const re of stationPatterns) {
    const m = bodyText.match(re);
    if (m && m[1]) {
      const cand = m[1].replace(/^(?:您的|快件|包裹|快递|已到达|已到|到达|存放于|存入|位于|至|到|的)+/, '').trim();
      if (cand && cand.length >= 2 && cand.length <= 42) {
        stationName = cand.replace(/（/g, '(').replace(/）/g, ')');
        break;
      }
    }
  }
  if (!stationName) {
    const bracketTag = bodyText.match(/^[【\[]([^】\]\n]{2,20})[】\]]/);
    if (bracketTag && !/顺丰|中通|圆通|韵达|申通|极兔|京东|淘宝|天猫|拼多多|闲鱼|咸鱼|得物|Shopee|Lazada/i.test(bracketTag[1])) {
      stationName = bracketTag[1].trim();
    }
  }

  // 4) 柜号 / 货架 / 格口 / 大小箱
  let cabinetInfo = '';
  const cabParts = [];
  const cabMatch = bodyText.match(/(\d+\s*号(?:快递)?柜(?:\s*[A-Za-z0-9一二三四]+\s*[区排列组]\s*\d+\s*格口?)?|\d+\s*号(?:智能)?柜(?:[大小中超]{1,2}号?[格箱](?:口)?)?|[A-Za-z0-9]+\s*号?货?架(?:\s*\d+\s*层)?|\d+\s*号货架(?:\s*\d+\s*层)?|[A-Za-z0-9]+\s*区\s*\d+\s*格口?|[A-Za-z]\d{1,3}格口?|\d+\s*号箱)/i);
  if (cabMatch && cabMatch[1]) {
    cabParts.push(cabMatch[1].replace(/\s+/g, ''));
  } else {
    const slotMatch = bodyText.match(/([大小中超]{1,2}(?:号)?[格箱](?:口)?)/);
    if (slotMatch) cabParts.push(slotMatch[1]);
  }
  cabinetInfo = cabParts.join(' ');

  // 5) 具体地点楼栋/地址
  let location = '';
  const addrExplicit = bodyText.match(/(?:地址|地点|位置|驿站地址|自提点)[：:\s]*([^，,。；;\n]{3,40})/);
  if (addrExplicit && addrExplicit[1]) {
    location = addrExplicit[1].trim();
  } else {
    const locMatches = bodyText.match(/(?:至|到|位于|存放在|存入|暂存(?:于|在)?)\s*([^，,。；;\n]{3,42})/g) || [];
    for (const seg of locMatches) {
      let cleaned = seg.replace(/^(?:至|到|位于|存放在|存入|暂存(?:于|在)?)\s*/, '').trim();
      if (stationName) {
        cleaned = cleaned.replace(stationName, '').replace(stationName.replace(/\(.*?\)/, ''), '').trim();
      }
      if (cabinetInfo) {
        cleaned = cleaned.replace(cabinetInfo, '').trim();
      }
      cleaned = cleaned
        .replace(/(?:菜鸟驿站|丰巢智能柜|丰巢快递柜|丰巢|兔喜生活|妈妈驿站|近邻宝快递柜|近邻宝|京东自提柜|顺丰速运柜|自提点|代收点)(?:\([^)）]*\))?/g, '')
        .replace(/(\d+号柜.*|[A-Za-z0-9]+架\d+层|\d+号货架.*|取件码.*|提货码.*|取.*包裹.*)$/, '')
        .replace(/[，,、\s]+$/, '')
        .trim();
      if (cleaned && cleaned.length >= 2 && !/^取件码|^提货码|^快件|^包裹/.test(cleaned)) {
        location = cleaned;
        break;
      }
    }
  }

  // Fallback A：同前缀紧贴柜名/驿站前的楼栋位置（如 "西区2栋门口丰巢智能柜"）
  if (!location) {
    for (const line of bodyLines) {
      const m = line.match(/^([^\n，,。；;]{2,26}?)(?:丰巢(?:智能)?(?:快递)?柜|菜鸟驿站|兔喜生活|妈妈驿站|近邻宝|京东自提柜|顺丰(?:速运)?(?:智能)?柜|智能柜|快递柜|自提柜)/);
      if (m && m[1]) {
        const cand = m[1]
          .replace(/^[【\[][^】\]\n]+[】\]]\s*/, '')
          .replace(/^(?:您的|快递|包裹|快件|已到|到达|存入|存放于|暂存于|凭.*?至|请至|请到|位于|在)\s*/g, '')
          .trim();
        if (cand && cand.length >= 2 && !/^(?:顺丰|中通|圆通|韵达|申通|极兔|京东|邮政|EMS|德邦|菜鸟|丰巢|已到|待取|包裹|快递|快件)$/i.test(cand)) {
          location = cand;
          break;
        }
      }
    }
  }

  // Fallback B：多行独立地址行（如 "北苑A栋楼下东侧 · 营业时间 09:00-21:00"）
  if (!location) {
    for (const line of bodyLines) {
      if (pickupCode && line.includes(pickupCode)) continue;
      if (/(?:取件码|提货码|取货码|出库码|身份码|扫码开柜|远程开柜|查看物流|确认收货|联系卖家|联系商家|找人代取|申请售后)/.test(line)) continue;
      if (/(?:栋|号楼|单元|门口|楼下|路\d*号?|街|大道|小区|花园|广场|商业街|东侧|西侧|南侧|北侧|底商|便利店|超市|物业|门卫|保安室|收发室|负一层|B1|L1|[1-9]楼)/i.test(line)) {
        let cand = line.replace(/(?:\s*[·|]\s*)?(?:营业时间|取件时间|服务时间).*$/, '').trim();
        if (stationName) cand = cand.replace(stationName, '').trim();
        if (cabinetInfo) cand = cand.replace(cabinetInfo, '').trim();
        cand = cand.replace(/^[：:·\s-]+|[，,、·\s-]+$/g, '').trim();
        if (cand && cand.length >= 2) {
          location = cand;
          break;
        }
      }
    }
  }

  // 清理 location / cabinet_info 与标题、取件码的重复
  if (location && cabinetInfo && location.includes(cabinetInfo)) {
    location = location.replace(cabinetInfo, '').replace(/[，,\s]+$/, '').trim();
  }
  if (cabinetInfo && pickupCode && cabinetInfo.toUpperCase() === pickupCode.toUpperCase()) {
    cabinetInfo = '';
  }
  if (location && stationName && location === stationName) {
    location = '';
  }

  const tailMatch = bodyText.match(/尾号\s*[:：]?\s*(\d{4})/);
  const trackingTail = tailMatch ? tailMatch[1] : (waybillNo ? waybillNo.slice(-4) : '');
  const parcelStatusM = bodyText.match(/(已滞留|超期未取|待取件|待领取|已入柜|已放驿站|已到达|派送中|运输中|已揽收|已签收)/);
  const pickupStatus = parcelStatusM ? parcelStatusM[1] : (pickupCode ? '待取件' : '运输中');
  const pkgCountM = bodyText.match(/(?:共\s*(\d{1,2})\s*个?包裹|(\d{1,2})\s*件待取)/);
  const packageCount = pkgCountM ? Number(pkgCountM[1] || pkgCountM[2]) : null;
  const platform = detectParcelPlatform(bodyText, options);
  const urls = extractUrls(bodyText);

  const title = stationName || (courier ? `${courier}包裹` : '快递驿站');
  const subtitleParts = [location, cabinetInfo, courier ? `${courier}${trackingTail ? `(${trackingTail})` : ''}` : '', !pickupCode && waybillNo ? `运单 ${waybillNo}` : ''].filter(Boolean);
  const hasRealStation = Boolean(stationName);
  const hasRealAddress = Boolean(location || cabinetInfo);
  const confidence = pickupCode ? ((hasRealStation && hasRealAddress) ? 0.94 : 0.68) : (courier ? 0.85 : 0.65);

  return {
    kind: 'parcel',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subtitleParts.join(' · '), 120),
    primary_code: cleanStr(pickupCode || (trackingTail ? `尾号${trackingTail}` : waybillNo.slice(-6)), 32),
    badge_text: cleanStr(cabinetInfo || (pickupStatus && !pickupCode ? pickupStatus : (courier ? `${courier}待取` : (pickupStatus || '待取件'))), 32),
    urgent: false,
    event_time: null,
    end_time: null,
    expires_at: addHoursIso(new Date().toISOString(), 72),
    source_app: cleanStr(options.app || platform || stationName || courier || '', 40),
    parse_method: 'rule',
    details: {
      pickup_code: pickupCode,
      waybill_no: waybillNo,
      station_name: stationName || '快递驿站',
      pickup_status: pickupStatus,
      location: location || '',
      cabinet_info: cabinetInfo || '',
      courier: courier || '',
      tracking_tail: trackingTail,
      package_count: packageCount,
      platform
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: pickupCode
      ? `parcel:${pickupCode.toUpperCase()}:${stationName || courier || 'station'}`
      : `parcel:waybill:${waybillNo}`,
    confidence
  };
}

// =========================================================
// 2. 🍽️ 餐厅排队解析（严格零假进度）
// =========================================================
function detectQueuePlatform(text, options = {}) {
  const explicitApp = cleanStr(options.app || '', 40);
  if (explicitApp && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(explicitApp)) {
    return explicitApp;
  }
  const s = String(text || '');
  if (/大众点评|点评排队|dianping/i.test(s)) return '大众点评';
  if (/美味不用等|mwee/i.test(s)) return '美味不用等';
  if (/美团排队|美团/.test(s)) return '美团';
  if (/高德打车|高德地图/.test(s)) return '高德地图';

  let dpScore = 0;
  for (const [re, w] of [
    [/必吃榜/, 2], [/黑珍珠/, 2], [/星级商户/, 2], [/写评价/, 1], [/打卡收藏/, 1]
  ]) {
    if (re.test(s)) dpScore += w;
  }
  if (dpScore >= 2) return '大众点评';
  return '';
}

function parseQueueText(text, options = {}) {
  const queueTrigger = /((?:我的|您的|本人)排(?:队)?号|餐厅排队|排队叫号|等位|大众点评.*?(?:排|桌|号)|美味不用等|前面(?:还有)?\s*\d+\s*桌|前方(?:还有)?\s*\d+\s*桌|还需等待.*?\d+\s*桌|(?:小桌|中桌|大桌|包厢)\s*[A-Za-z]?\d{1,5}|(?:我的)?排号[：:\s]*[A-Za-z]?\d{1,5}.*?(?:桌|火锅|烤肉|餐厅|请前往))/i;
  if (!queueTrigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1) 严格区分「当前叫号/当前排号」与「我的排队号」
  const callingNoMatch = bodyText.match(/(?:当前叫号|当前排号|正在叫号|已叫至|叫号至)[：:\s为是]*([A-Za-z]?\d{1,5})/);
  const currentCallingNo = callingNoMatch ? callingNoMatch[1].trim().toUpperCase() : '';

  let queueNo = '';
  const myQueueMatch = bodyText.match(/(?:我的排队号|我的排号|您的排队号|您的排号|本人排号|取号号码|我排的号)[：:\s为是]*([A-Za-z]?\d{1,5})/);
  if (myQueueMatch) {
    queueNo = myQueueMatch[1].trim().toUpperCase();
  } else {
    const queueScanText = bodyText.replace(/(?:当前叫号|当前排号|正在叫号|已叫至|叫号至)[：:\s为是]*[A-Za-z]?\d{1,5}/g, ' ');
    const qNoMatch = queueScanText.match(/(?:排号|排队号|等位号|取号(?:成功)?[：:\s]*|号码)[：:\s为是]*([A-Za-z]?\d{1,5})/)
      || queueScanText.match(/(?:^|\n)\s*([A-Za-z]?\d{1,5})\s*\n+\s*(?:排号|排队号|等位号)/)
      || queueScanText.match(/(?:小桌|中桌|大桌|卡座)[：:\s]*([A-Za-z]?\d{1,5})/);
    if (qNoMatch) queueNo = qNoMatch[1].trim().toUpperCase();
  }

  const tablesMatch = bodyText.match(/(?:前方|前面|前面还有|前方还有|还有|等待)\s*(\d{1,3})\s*桌/);
  const tablesAhead = tablesMatch ? Number(tablesMatch[1]) : null;

  const waitMatch = bodyText.match(/(?:预计等待|预计还需|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;

  // 2) 剥离「过号请重新取号」等说明性提示语后再判定真实状态
  const statusScanText = bodyText.replace(/(?:叫号后|如已叫号|若叫号|到号后|若过号)[^\n。；]*/g,' ').replace(/(?:若|如)?过号(?:请重新取号|请重取|作废|顺延|需重排|需重新取号|不补|重新排号|失效)[^\n，,。；;]*/g, ' ');
  const calling = /(?:已叫号|请就餐|请前往就餐|请立即前往|到号啦|请入场就餐)/.test(statusScanText);
  const passed = /(?:您已过号|已过号|排队已过号)/.test(statusScanText);
  const queueStatus = calling
    ? 'calling'
    : (passed
      ? 'passed'
      : ((tablesAhead !== null && tablesAhead <= 3)
        ? 'near'
        : ((tablesAhead !== null || queueNo) ? 'waiting' : 'unknown')));

  const tableTypeMatch = bodyText.match(/(小桌|中桌|大桌|双人桌|四人桌|包厢|吧台)/);
  const tableType = tableTypeMatch ? tableTypeMatch[1] : '';

  let location = '';
  const locExplicit = bodyText.match(/(?:地址|位置|门店地址|店铺地址|餐厅地址|楼层)[：:\s]*([^\n。；;]{2,54})/);
  if (locExplicit && locExplicit[1]) {
    location = locExplicit[1].trim();
  } else {
    for (const line of bodyLines) {
      if (/(?:前方|前面|预计等待|排号|排队号|当前叫号|取号|过号|取消排队|刷新进度|大众点评排队|美味不用等|温馨提示|桌)/.test(line)) continue;
      if (/(?:店\)|店）)$/.test(line) && !/(?:\d+\s*(?:楼|层|F)\b|路\d*号|街\d*号|大道|号铺)/i.test(line)) continue;
      if (/(?:[BLF负]?\d{1,2}\s*(?:楼|层|F)\b|(?:一|二|三|四|五|六|七|八|九|十|负一|负二)(?:楼|层)|号铺|号商铺|购物中心|商业广场|万象城|万象天地|万达广场|大悦城|来福士|海岸城|天街|银泰|吾悦广场|凯德|太古里|太古汇|合生汇|悦汇城|IFS|SKP|大厦|路\d+号|大道\d+号|街\d+号)/i.test(line)) {
        location = line.replace(/^[📍地址位置：:\s]+/, '').trim();
        break;
      }
    }
  }

  let restaurant = '';
  const restPatterns = [
    /(?:大众点评(?:排队)?|美味不用等|美团(?:排队)?|排队成功|等位成功)[】\]：\s]*([^\n，,。；;]{2,28}?(?:\([^)）]{1,18}\)|（[^）]{1,18}）)?)(?=\s*(?:排号|排队|等位|取号|小桌|中桌|大桌|前方|当前))/,
    /(?:门店|餐厅|店铺)[：:\s]*([^\n，,。]{2,30})/,
    /^([^\n【\[，,]{2,28}(?:\([^)）]{1,18}\)|（[^）]{1,18}）)?)\s*(?:排号|排队|等位|取号)/
  ];
  const badRestRe = /^(?:大众点评|美味不用等|排号|排队|等位|取号|排队取号|线上取号|在线排号|餐厅排队|餐厅|门店|店铺|排队详情|取号详情|等位详情|我的排队|当前排号|当前叫号|我的排队号|我的排号|我的|您的|本人|当前)$/;
  for (const re of restPatterns) {
    const m = bodyText.match(re);
    if (m && m[1]) {
      const cand = m[1].replace(/^【.*?】/, '').replace(/^(?:您的|您已|在)\s*/, '').replace(/（/g, '(').replace(/）/g, ')').trim();
      if (cand && !badRestRe.test(cand)) {
        restaurant = cand;
        break;
      }
    }
  }

  if (!restaurant) {
    for (const line of bodyLines.slice(0, 6)) {
      if (/^(?:我的排队号|我的排号|排号|排队号|等位号|当前排号|当前叫号|前方|前面|预计等待)/.test(line)) break;
      if (location && line === location) continue;
      if (/https?:\/\//i.test(line)) continue;
      if (/^[A-Za-z]?\d{1,5}$/.test(line) || /^\d{1,2}:\d{2}(?:\s+.*)?$/.test(line)) continue;
      if (/^(?:返回|关闭|分享|更多|排队详情|取号详情|等位详情|我的排队|排队取号|线上取号|在线排号|餐厅排队|取号成功|排队成功|等位成功|排队中|等位中|叫号中|已叫号|取消排队|刷新进度|刷新|大众点评|大众点评排队|美味不用等|美团|美团排队|微信|小程序|订单详情|门店详情)$/i.test(line)) continue;
      if (/^(?:小桌|中桌|大桌|双人桌|四人桌|包厢|吧台)\b/.test(line)) continue;
      if (/(?:前方|前面|预计等待|约需|\d+\s*桌|\d+\s*分钟|温馨提示|请提前|关注公众号|过号)/.test(line)) continue;
      const cleaned = line
        .replace(/^【.*?】\s*/, '')
        .replace(/\s*\d+(?:\.\d+)?\s*(?:km|m|公里|米)$/i, '')
        .replace(/（/g, '(').replace(/）/g, ')')
        .trim();
      if (cleaned && cleaned.length >= 2 && cleaned.length <= 32 && !badRestRe.test(cleaned)) {
        restaurant = cleaned;
        break;
      }
    }
  }

  const hasRealRestaurant = Boolean(restaurant && restaurant !== '餐厅排队' && !badRestRe.test(restaurant));
  if (!restaurant) restaurant = options.app && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(options.app) ? options.app : '餐厅排队';

  const platform = detectQueuePlatform(bodyText, options);
  const urls = extractUrls(bodyText);
  const trackUrl = urls.find(u => /dianping|mwee|meituan|haidilao|queue|wait/i.test(u)) || urls[0] || '';
  const urgent = queueStatus === 'calling' || (tablesAhead !== null && tablesAhead <= 3);
  const badge = queueStatus === 'calling'
    ? '请就餐'
    : (queueStatus === 'passed'
      ? '已过号'
      : (tablesAhead !== null ? `前方 ${tablesAhead} 桌` : (queueStatus === 'unknown' ? '状态待核对' : '排队中')));
  const subParts = [
    tableType,
    tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '',
    currentCallingNo ? `当前叫号 ${currentCallingNo}` : '',
    waitMinutes !== null ? `约 ${waitMinutes} 分钟` : '',
    location
  ].filter(Boolean);
  const confidence = !hasRealRestaurant ? 0.65 : (queueNo && (tablesAhead !== null || currentCallingNo) ? 0.9 : 0.78);

  return {
    kind: 'queue',
    title: cleanStr(restaurant, 64),
    subtitle: cleanStr(subParts.join(' · ') || '排队进展中', 120),
    primary_code: cleanStr(queueNo || badge, 24),
    badge_text: badge,
    urgent,
    event_time: null,
    end_time: null,
    expires_at: addHoursIso(new Date().toISOString(), 6),
    source_app: cleanStr(options.app || platform || '', 40),
    parse_method: 'rule',
    details: {
      restaurant,
      queue_no: queueNo,
      current_calling_no: currentCallingNo,
      table_type: tableType,
      tables_ahead: tablesAhead,
      wait_minutes: waitMinutes,
      queue_status: queueStatus,
      location,
      platform
    },
    track_url: trackUrl,
    deep_link: trackUrl,
    dedupe_key: `queue:${restaurant}:${queueNo || 'active'}`,
    confidence
  };
}

// =========================================================
// 3. 🧋 餐饮取餐解析（严格零假杯数，支持大号取茶码上下排版）
// =========================================================
const KNOWN_FOOD_BRANDS = /(霸王茶姬|CHAGEE|瑞幸咖啡|瑞幸|luckin|喜茶|HEYTEA|星巴克|Starbucks|库迪咖啡|库迪|蜜雪冰城|Mixue|茶百道|古茗|奈雪的茶|奈雪|茶话弄|茉莉奶白|沪上阿姨|茶颜悦色|爷爷不泡茶|书亦烧仙草|益禾堂|甜啦啦|乐乐茶|茶救星球|煲珠公|阿嬷手作|林香柠|柠季|LINLEE|丘大叔|茉酸奶|Blueglass|Seesaw|Lavazza|Costa|挪瓦咖啡|NOWWA|皮爷咖啡|好利来|鲍师傅|Manner|M\s*Stand|Peet's|Tim\s*Hortons|Tims|麦当劳|McDonald's|肯德基|KFC|必胜客|汉堡王|塔斯汀|达美乐|萨莉亚|华莱士|德克士|老乡鸡|乡村基|大米先生|永和大王|真功夫|吉野家|食其家|和府捞面|遇见小面|DQ|哈根达斯|CoCo都可|一点点|KOI)/i;

function parseFoodText(text, options = {}) {
  const foodTrigger = /(取餐码|取茶码|取杯码|取餐号|取茶号|饮品码|自取台|外卖柜|制作中|已出餐|请取餐|前方(?:还有)?\s*\d+\s*[杯单])|霸王茶姬|瑞幸|喜茶|星巴克|库迪|蜜雪冰城|茶百道|古茗|奈雪|茶话弄|茉莉奶白|沪上阿姨|爷爷不泡茶|书亦烧仙草|益禾堂|麦当劳|肯德基|茶救星球|煲珠公|阿嬷手作|林香柠|柠季|老乡鸡/i;
  if (!foodTrigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  let pickupCode = '';
  const codePatterns = [
    /(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)[：:\s为是#【\[]*([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})/,
    /(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)\s*\n+\s*(?:制作中|已出餐|待取餐|请取餐|请取茶|正在制作)\s*\n+\s*#?([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})/,
    /(?:^|\n)\s*#?([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})\s*\n+(?:(?:制作中|已出餐|待取餐|请取餐|请取茶|正在制作)\s*\n+)?\s*(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)/,
    /#([A-Za-z]?\d{2,5})\b/
  ];
  for (const re of codePatterns) {
    const m = bodyText.match(re);
    if (m && m[1]) {
      pickupCode = m[1].trim().toUpperCase();
      break;
    }
  }
  const cupsMatch = bodyText.match(/(?:前方|前面|前面还有|前方还有|还有)\s*(\d{1,3})\s*[杯单]/);
  const cupsAhead = cupsMatch ? Number(cupsMatch[1]) : null;
  const waitMatch = bodyText.match(/(?:预计等待(?:时长)?|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;
  const orderNoM = bodyText.match(/(?:自提订单|订单编号|订单号|单号)[：:\s#]*([A-Za-z0-9-]{6,28})/);
  const orderNo = orderNoM ? orderNoM[1].trim() : '';
  const hasQrHint = /(?:二维码|扫码取餐|扫码取茶|取餐二维码|核销二维码)/.test(bodyText);

  if (!pickupCode && cupsAhead === null && !hasQrHint && !orderNo) return null;

  let brand = '';
  let storeName = '';
  const brandStoreMatch = bodyText.match(new RegExp(`(${KNOWN_FOOD_BRANDS.source}(?:\\([^)）\\n]{1,24}\\)|（[^）\\n]{1,24}）|[ \\t]*[\\u4e00-\\u9fa5A-Za-z0-9]{1,12}店)?)`, 'i'));
  if (brandStoreMatch) {
    brand = brandStoreMatch[1]
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .replace(/[ \t]+(?:自提门店|取餐门店|当前门店|选择门店|下单门店|门店地址|门店信息|门店详情)$/, '')
      .trim();
  }

  // 先跳过“自提门店 / 取餐门店”等 UI 标签，精准抓出真实分店名
  for (let i = 0; i < bodyLines.length; i++) {
    if (GENERIC_STORE_LABEL_RE.test(bodyLines[i]) && i + 1 < bodyLines.length) {
      const nextCand = bodyLines[i + 1].replace(/（/g, '(').replace(/）/g, ')').trim();
      if (nextCand && !GENERIC_STORE_LABEL_RE.test(nextCand) && !/^(?:预计|取餐码|取茶码|制作中|已出餐|请取餐|订单|共\d)/.test(nextCand) && nextCand.length >= 2 && nextCand.length <= 28) {
        storeName = nextCand;
        break;
      }
    }
  }
  if (!storeName) {
    for (const sm of bodyText.matchAll(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,22}(?:分店|广场店|天街店|万达店|中心店|城店|路店|街店|厦店|站店|园店|店|门店))/g)) {
      const cand = sm[1].replace(/（/g, '(').replace(/）/g, ')').trim();
      if (!GENERIC_STORE_LABEL_RE.test(cand) && cand.length >= 2) {
        storeName = cand;
        break;
      }
    }
  }

  if (storeName) {
    if (brand && !brand.includes('(') && !storeName.startsWith(brand) && !brand.endsWith(storeName)) {
      brand = `${brand}(${storeName})`;
    } else if (!brand) {
      brand = storeName;
    }
  }
  if (!brand) {
    const m = bodyText.match(/^【?([^\n】\]，,]{2,20})】?\s*(?:取餐|取茶|订单|制作)/);
    if (m) brand = m[1].trim();
  }
  if (!brand) {
    for (const line of bodyLines.slice(0, 5)) {
      if (pickupCode && line.toUpperCase() === pickupCode) continue;
      if (GENERIC_STORE_LABEL_RE.test(line)) continue;
      if (/^(?:取餐码|取茶码|取杯码|取餐号|取茶号|制作中|已出餐|请取餐|请取茶|待取餐|订单详情|查看详情|微信|小程序|返回|关闭)$/i.test(line)) continue;
      if (/^(?:前方|前面|预计|实付|[¥￥]|#?[A-Za-z]?\d{1,5}$)/.test(line)) continue;
      const cand = line.replace(/^【.*?】\s*/, '').replace(/（/g, '(').replace(/）/g, ')').trim();
      if (cand && cand.length >= 2 && cand.length <= 28) {
        brand = cand;
        break;
      }
    }
  }
  const hasRealBrand = Boolean(brand && brand !== '餐饮取餐');
  if (!brand) brand = '餐饮取餐';

  const estTimeM = bodyText.match(/(?:预计|大约|约)\s*([01]?\d|2[0-3]):([0-5]\d)\s*(?:可取|取餐|取茶|出餐|完成)?/)
    || bodyText.match(/(?:预计取餐|预计出餐|取餐时间|可取时间)[：:\s]*([01]?\d|2[0-3]):([0-5]\d)/);
  const estimatedPickupTime = estTimeM ? `${estTimeM[1].padStart(2, '0')}:${estTimeM[2]}` : '';

  const statusTextM = bodyText.match(/(已出餐|制作完成|已备齐|请取餐|请取茶|待取餐|正在制作|制作中|待制作|已接单)/);
  const statusText = statusTextM ? statusTextM[1] : '';

  const itemCntM = bodyText.match(/(?:共\s*(\d{1,2})\s*[杯件份]|(?<![A-Za-z0-9])x\s*(\d{1,2})\b)/i);
  const lines = [...bodyText.matchAll(/^([^\n]{2,36}?)\s*[x×]\s*(\d{1,2})\s*$/gim)]
    .map(m => ({name:m[1].trim(), quantity:Number(m[2])}));
  const total = bodyText.match(/(?:商品数量|共)[：:\s]*(\d{1,2})(?:杯|件|份|\b)/);
  const itemCount = total ? Number(total[1]) : lines.length ? lines.reduce((n,x)=>n+x.quantity,0)
    : itemCntM ? Number(itemCntM[1] || itemCntM[2]) : null;

  const codeType = (!pickupCode && hasQrHint) ? 'qrcode' : 'code';

  let items = '';
  const itemMatch = bodyText.match(/(?:商品详情|商品(?!数量)|餐品|饮品|点单内容|已点|内容)[：:\s]*([^\n，,；;]{2,48})/);
  if (itemMatch) {
    items = itemMatch[1].trim();
  } else {
    const drinkMatch = bodyText.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,14}(?:拿铁|美式|摩卡|卡布奇诺|澳白|冷萃|生椰|绝弦|轻乳茶|乌龙|果茶|奶茶|柠檬茶|柠檬水|杨枝甘露|多肉葡萄|抹[茶绿]|波波|牛乳|芝士|冰淇淋|圣代|鸡腿堡|薯条|炸鸡|披萨|可乐|汉堡|套餐)(?:\([^)）\n]{1,20}\)|（[^）\n]{1,20}）)?)/i);
    if (drinkMatch) items = drinkMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
  }

  if (lines.length) items = lines.map(x=>x.name+' ×'+x.quantity).join('、');
  storeName = brand.match(/[(（]([^()（）]+店)[)）]/)?.[1] || storeName;
  let pickupSpot = '';
  const spotMatch = bodyText.match(/(外卖柜\s*[A-Za-z0-9-]*\d*号?格?|自取台|取餐台|取茶台|取茶区|取餐口|取餐柜|吧台自取|\d+号柜)/);
  if (spotMatch) pickupSpot = spotMatch[1].replace(/\s+/g, '');

  const ready = /(请取餐|请取茶|制作完成|已出餐|待取餐|已放入外卖柜|已做好|可取餐|可取茶|已备齐)/.test(bodyText);
  const foodStatus = ready ? 'ready' : (cupsAhead !== null && cupsAhead <= 2 ? 'near' : 'preparing');
  const urgent = foodStatus === 'ready' || (cupsAhead !== null && cupsAhead <= 2);
  const badge = foodStatus === 'ready'
    ? (statusText || '请取餐')
    : (estimatedPickupTime ? `${estimatedPickupTime}可取` : (cupsAhead !== null ? `前方 ${cupsAhead} 杯` : (statusText || '制作中')));
  const urls = extractUrls(bodyText);

  const cleanBrandRoot = brand.replace(/\(.*\)/, '').trim();
  const explicitFoodApp = options.app && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(options.app) ? options.app : '';
  const subParts = [
    estimatedPickupTime ? `预计 ${estimatedPickupTime} 可取` : '',
    items,
    pickupSpot,
    cupsAhead !== null ? `前方 ${cupsAhead} 杯` : '',
    (!estimatedPickupTime && waitMinutes !== null) ? `约 ${waitMinutes} 分钟` : ''
  ].filter(Boolean);
  const confidence = (pickupCode && hasRealBrand) ? 0.92 : 0.65;

  return {
    kind: 'food',
    title: cleanStr(brand, 64),
    subtitle: cleanStr(subParts.join(' · ') || '取餐待领取', 120),
    primary_code: cleanStr(pickupCode || (codeType === 'qrcode' ? '扫码取餐' : badge), 24),
    badge_text: cleanStr(badge, 32),
    urgent,
    event_time: null,
    end_time: null,
    expires_at: addHoursIso(new Date().toISOString(), 4),
    source_app: cleanStr(explicitFoodApp || (hasRealBrand ? cleanBrandRoot : ''), 40),
    parse_method: 'rule',
    details: {
      brand,
      store_name: storeName,
      pickup_code: pickupCode,
      code_type: codeType,
      estimated_pickup_time: estimatedPickupTime,
      status_text: statusText || (foodStatus === 'ready' ? '已出餐' : '制作中'),
      items,
      item_count: itemCount,
      ...(lines.length ? {line_items: lines} : {}),
      cups_ahead: cupsAhead,
      wait_minutes: waitMinutes,
      pickup_spot: pickupSpot,
      order_no: orderNo,
      food_status: foodStatus
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `food:${cleanBrandRoot}:${pickupCode || orderNo || 'order'}`,
    confidence
  };
}

// =========================================================
// 4. 🚄 火车高铁解析（兼容短信单行与 12306 / 携程多行卡片）
// =========================================================
const KNOWN_TRAIN_STATIONS_RE = /(深圳北|深圳东|深圳|广州南|广州东|广州白云|广州|上海虹桥|上海南|上海松江|上海|北京南|北京西|北京丰台|北京朝阳|北京|杭州东|杭州西|杭州|南京南|南京|武汉|汉口|长沙南|长沙|成都东|成都南|重庆北|重庆西|西安北|郑州东|苏州北|苏州|无锡东|无锡|常州北|常州|南通|扬州东|徐州东|连云港|淮安东|盐城北|盐城|合肥南|合肥|嘉兴南|绍兴北|金华|台州|义乌|宁波|温州南|芜湖|安庆|九江|赣州西|南昌西|厦门北|福州南|泉州|漳州|汕头|潮汕|惠州南|东莞|佛山西|珠海|湛江西|青岛北|济南西|天津西|沈阳北|哈尔滨西|昆明南|贵阳北|南宁东|桂林北|柳州|宜昌东|襄阳东|岳阳东|衡阳东|株洲西|洛阳龙门|开封北|保定东|唐山|秦皇岛|大同南|呼和浩特东|包头|香港西九龙|太原南|石家庄|兰州西|银川|西宁|绵阳|乐山|遵义|大理|丽江|海口东|三亚|[\u4e00-\u9fa5]{2,8}站)/g;

const TRAIN_STATION_PROSE_NOISE_RE = /(?:请|您可|可以|提前|车站|窗口|检票|候车|乘车|改签|退票|订单|详情|电子客票|火车|高铁|动车|官网|在线|如何|问题|办理|查看)/;

function cleanStationToken(raw) {
  const cleaned = String(raw || '')
    .replace(/^(?:前往|出发|到达|乘坐|从|至|到)\s*/, '')
    .replace(/站$/, '')
    .trim();
  if (!cleaned || TRAIN_STATION_PROSE_NOISE_RE.test(cleaned)) return '';
  return cleaned;
}

function extractTrainCardBlock(text, trainNo) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return String(text || '');
  const idx = lines.findIndex(l => l.toUpperCase().includes(trainNo.toUpperCase()));
  if (idx < 0) return String(text || '');
  // 取车次前2行到后10行，避开第1行 iPhone 状态栏时间（如 16:55）
  const safeStart = Math.max(idx === 0 ? 0 : 1, idx - 2);
  const start = Math.min(idx, safeStart);
  return lines.slice(start, Math.min(lines.length, idx + 10)).join('\n');
}

function parseTrainText(text, options = {}) {
  const trainNoMatch = text.match(/\b([GDZTKCLSY]\d{1,4}|ETS\s?\d{3,4})\b/i);
  const railTrigger = /(12306|铁路|高铁|动车|检票口|车厢|二等座|一等座|商务座|硬卧|软卧|次列车|乘车人|取票号|电子客票|\d{1,2}车\d{1,3}[A-Fa-f]?号?|站\s*\d{1,2}:\d{2}开)/.test(text);
  if (!trainNoMatch || !railTrigger) return null;

  const trainNo = trainNoMatch[1].replace(/\s+/g, '').toUpperCase();
  const cardBlock = extractTrainCardBlock(text, trainNo);
  const datePick = selectBestTravelDate(text, {
    anchorText: trainNo,
    cardBlock,
    fallbackDate: options.fallback_date
  });
  let eventDate = datePick.date;
  const hasExplicitDate = datePick.hasExplicitDate;

  let fromStation = '';
  let toStation = '';
  let departTime = '';
  let arriveTime = '';

  const routeWithTime = cardBlock.match(/([\u4e00-\u9fa5]{2,8}?)(?:站)?[ \t]*(\d{1,2}:\d{2})[ \t]*(?:开|发车|出发)?[ \t]*[-–—~至到→>]+[ \t]*([\u4e00-\u9fa5]{2,8})(?:站)?(?:[ \t]*(\d{1,2}:\d{2}))?(?:[ \t]*(?:到达|到))?/);
  if (routeWithTime) {
    fromStation = cleanStationToken(routeWithTime[1]);
    departTime = routeWithTime[2];
    toStation = cleanStationToken(routeWithTime[3]);
    arriveTime = routeWithTime[4] || '';
  } else {
    const routeOnly = cardBlock.match(/([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(?:[-–—~→>]+|至|到)\s*([\u4e00-\u9fa5]{2,8}?)(?:站)/);
    if (routeOnly) {
      fromStation = cleanStationToken(routeOnly[1]);
      toStation = cleanStationToken(routeOnly[2]);
    }
    const tMatch = cardBlock.match(/(\d{1,2}:\d{2})\s*(?:开|发车|出发)/);
    if (tMatch) departTime = tMatch[1];
    const arrMatch = cardBlock.match(/(\d{1,2}:\d{2})\s*(?:到达|到)/);
    if (arrMatch) arriveTime = arrMatch[1];
  }

  // 多行 12306/携程卡片 OCR 兜底提取起终时刻与站名
  if (!departTime || !arriveTime) {
    const timeMatches = [...cardBlock.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)]
      .map(m => `${m[1].padStart(2, '0')}:${m[2]}`);
    if (!departTime && timeMatches[0]) departTime = timeMatches[0];
    if (!arriveTime && timeMatches[1]) arriveTime = timeMatches[1];
  }
  if (!fromStation || !toStation) {
    const stations = [];
    const seen = new Set();
    let sm;
    const stRe = new RegExp(KNOWN_TRAIN_STATIONS_RE.source, 'g');
    while ((sm = stRe.exec(cardBlock)) !== null) {
      const st = cleanStationToken(sm[1]);
      if (!st || st.length < 2 || /^(?:火车|高铁|汽车|驿|本|出发|到达|电子客票|下一)$/.test(st)) continue;
      if (!seen.has(st)) {
        seen.add(st);
        stations.push(st);
      }
    }
    if (!fromStation && stations[0]) fromStation = stations[0];
    if (!toStation && stations[1]) toStation = stations[1];
  }

  const timedStops = [...text.matchAll(/\b\d{1,2}:\d\d[ \t]+([\u4e00-\u9fa5]{2,10})(?=[ \t\n]|$)/g)]
    .map(m=>m[1]).filter(name=>! /^(?:检票|历时|发车|到达|出发|座位|车次|候车|乘车|列车|订单|下单|星期|改签|退票|车站大屏)/.test(name));
  if (timedStops.length === 2 && timedStops[0] !== timedStops[1]) [fromStation,toStation]=timedStops;
  const floorGate = text.match(/检票口[：:\s]*([一二三四五六\d]层(?:候车室|候车厅|候车区)?)\s*([A-Z]?\d{1,3}[A-Z]?)号(?:检票)?口/i);
  const gateMatch = text.match(/检票口(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9-]+(?:\s*,\s*[A-Za-z0-9-]+)?)/)
    || text.match(/([A-Za-z]?\d{1,2}[A-Za-z]?)检票口/);
  const trainCutoffM = text.match(/(?:停止检票|检票截止|停检时间)(?:[：:\s为是]*|\s*\n+\s*)([01]?\d|2[0-3]):([0-5]\d)/i);
  const checkinCutoffTime = trainCutoffM ? `${trainCutoffM[1].padStart(2, '0')}:${trainCutoffM[2]}` : '';
  let checkInGate = floorGate ? floorGate[2] : gateMatch ? cleanDetailToken(gateMatch[1].replace(/\s+/g, '').toUpperCase(), 14) : '';
  if (checkInGate && (/^20\d{2}-/.test(checkInGate) || /^12306$/i.test(checkInGate) || (trainNo && checkInGate === trainNo.toUpperCase()))) {
    checkInGate = '';
  }

  const waitingRoomM = text.match(/(?:候车室|候车厅|候车区)(?:[：:\s为是]*|\s*\n+\s*)([^\n，,。；;]{2,18})/)
    || text.match(/([A-Za-z0-9一二三四东西南北F楼层的\s]{1,8}候车(?:室|厅|区))/);
  const waitingRoom = floorGate ? floorGate[1] : waitingRoomM ? cleanDetailToken(waitingRoomM[1].replace(/\s+/g, ''), 24) : '';

  const platformTrackM = text.match(/(?:站台|上车点|乘车站台)(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9一二三四东西南北]{1,8}站台?|\d{1,2}号?站台)/)
    || text.match(/(\d{1,2}\s*号?\s*站台)/);
  const platformTrack = platformTrackM ? cleanDetailToken(platformTrackM[1].replace(/\s+/g, ''), 20) : '';

  let carriage = '';
  let seat = '';
  const carSeat = text.match(/(\d{1,2})\s*车(?:厢)?[ \t]*(\d{1,3}(?![\d.])[ \t]*(?:[A-Za-z](?![A-Za-z])|上铺|中铺|下铺)?)[号座]?(?![元块折%年月日时分秒]|检票|站台)(?:\s*(商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座))?/)
    || text.match(/(\d{1,2})\s*车(?:厢)?[ \t]*\n+[ \t]*(\d{1,3}(?![\d.])[ \t]*(?:[A-Za-z](?![A-Za-z])|上铺|中铺|下铺)?)(?:[号座]|(?=\s*(?:商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座)))/)
    || text.match(/车厢[：:\s]*(\d{1,2})[\s\S]{0,16}?座位?[：:\s]*(\d{1,3}(?![\d.])[A-Za-z]?)(?![元块折%年月日时分秒]|检票|站台)/);
  const carOnly = !carSeat ? text.match(/(\d{1,2})\s*车(?:厢)?(?![\dA-Za-z])/) : null;
  if (carSeat) {
    carriage = `${carSeat[1].padStart(2, '0')}车`;
    seat = carSeat[2].replace(/\s+/g, '').toUpperCase();
  } else if (carOnly) {
    carriage = `${carOnly[1].padStart(2, '0')}车`;
  }
  const seatClass = carSeat?.[3] || (text.match(/(商务座|特等座|优选一等座|一等座|二等座|动卧|高级软卧|软卧|软座|硬卧|硬座|无座)/)?.[1] || '');

  let passenger = '';
  const paxMatch = text.match(/(?:乘车人|出行人|旅客|乘客)[：:\s]*([\u4e00-\u9fa5·]{2,8}|[A-Z][A-Z/\s-]{1,20})/);
  if (paxMatch) passenger = paxMatch[1].trim();

  let eventTime = buildIsoDateTime(eventDate, departTime);
  let endTime = buildIsoDateTime(eventDate, arriveTime);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  let expiresAt = endTime ? addHoursIso(endTime, 2) : (eventTime ? addHoursIso(eventTime, 6) : addHoursIso(new Date().toISOString(), 24));
  if (!hasExplicitDate && eventTime && (!options.fallback_date || options.fallback_date === getTodayDateStr()) && expiresAt && Date.parse(expiresAt) < Date.now()) {
    eventDate = shiftIsoDays(eventDate, 1);
    eventTime = buildIsoDateTime(eventDate, departTime);
    endTime = buildIsoDateTime(eventDate, arriveTime);
    if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
      endTime = addHoursIso(endTime, 24);
    }
    expiresAt = endTime ? addHoursIso(endTime, 2) : (eventTime ? addHoursIso(eventTime, 6) : addHoursIso(new Date().toISOString(), 24));
  }

  const urls = extractUrls(text);
  const platformMatch = text.match(/(携程|飞猪|去哪儿|同程|铁路12306|12306)/i);
  let platform = platformMatch ? platformMatch[1] : '';
  if (!platform && /AI行程规划|问AI或按住说话|查看全部订单/.test(text)) platform = '携程';
  const durationBase = cardBlock
    .replace(/(?:提前|发车前|起飞前|停检前|检票前|停止检票前|晚点|延误|预计等待|距发车)\s*\d{1,3}\s*(?:小时|分钟?|分|h|m)/gi, ' ')
    .replace(/\d{1,3}\s*(?:分钟?|分)\s*(?:后)?(?:停止检票|停检|截止|停止值机)/gi, ' ');
  const durationMatch = text.match(/历时\s*(\d{1,2}时\d{1,2}分)/)
    || durationBase.match(/(?:历时|全程|用时)[：:\s]*(\d{1,2}\s*(?:小时|时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*(?:分钟|分))/i)
    || durationBase.match(/(\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*(?:分钟|分))/i)
    || text.match(/(?:历时\s*)(\d{1,2}\s*小时\s*\d{0,2}\s*分?|\d{1,3}\s*分钟)/);
  const duration = durationMatch ? durationMatch[1].replace(/\s+/g, '') : '';
  const bookingMatch = text.match(/(?:取票号|订单号)[：:\s]*([A-Z0-9]{6,20})\b/i);
  const bookingRef = bookingMatch ? bookingMatch[1].toUpperCase() : '';
  const ticketStatusMatch = cardBlock.match(/(已出票|待检票|正在检票|停止检票|正点|晚点)/);
  const ticketStatus = ticketStatusMatch ? ticketStatusMatch[1] : '';

  let ticketPrice = '';
  let discountLabel = '';
  const gluedPriceM = text.match(/(?:票价|实付|金额|订单金额|支付|¥|￥|CNY|RMB)[：:\s]*(?:[¥￥]|CNY|RMB)?\s*(\d+(?:\.\d{1,2})?)折/i);
  if (gluedPriceM) {
    const split = splitGluedDiscountToken(gluedPriceM[1]);
    if (split.amount) ticketPrice = split.amount;
    if (split.discount) discountLabel = split.discount;
  } else {
    const priceM = text.match(/(?:票价|实付|实付款|支付金额|订单金额)[：:\s]*(?:[¥￥]|CNY|RMB)?\s*(\d+(?:\.\d{1,2})?)(?![\d.折%])/i)
      || text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)(?![\d.折%])/);
    if (priceM) ticketPrice = priceM[1];
    const discM = text.match(/(\d(?:\.\d)?\s*折)/);
    if (discM) discountLabel = discM[1].replace(/\s+/g, '');
  }

  const eventDateLabel = formatShortDateCn(eventDate);

  const routeTitle = (fromStation && toStation) ? `${trainNo} · ${fromStation}→${toStation}` : `${trainNo} 次列车`;
  const subParts = [
    eventDateLabel,
    (departTime && arriveTime) ? `${departTime}-${arriveTime}` : (departTime ? `${departTime}发` : ''),
    duration,
    checkInGate ? `检票口 ${checkInGate}` : '',
    platformTrack,
    waitingRoom,
    carriage && seat ? `${carriage} ${seat}` : (carriage || seat),
    seatClass,
    passenger ? `乘车人 ${passenger}` : ''
  ].filter(Boolean);

  const confidence = (fromStation && toStation && departTime) ? 0.94 : 0.62;

  return {
    kind: 'train',
    title: cleanStr(routeTitle, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 行程`, 120),
    primary_code: cleanStr(checkInGate ? `检票 ${checkInGate}` : trainNo, 24),
    badge_text: cleanStr(checkInGate ? `检票口 ${checkInGate}` : (ticketStatus || departTime || '高铁'), 32),
    urgent: false,
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    source_app: cleanStr(options.app || platform || '铁路12306', 40),
    parse_method: 'rule',
    details: {
      train_no: trainNo,
      event_date: eventDate,
      event_date_label: eventDateLabel,
      has_explicit_date: hasExplicitDate,
      from_station: fromStation,
      to_station: toStation,
      depart_time: departTime,
      arrive_time: arriveTime,
      duration,
      check_in_gate: checkInGate,
      waiting_room: waitingRoom,
      platform_track: platformTrack,
      carriage,
      seat,
      seat_class: seatClass,
      booking_ref: bookingRef,
      passenger,
      ticket_status: ticketStatus,
      ...(checkinCutoffTime ? { checkin_cutoff_time: checkinCutoffTime } : {}),
      platform,
      ...(ticketPrice ? { ticket_price: ticketPrice } : {}),
      ...(discountLabel ? { discount_label: discountLabel } : {})
    },
    has_explicit_date: hasExplicitDate,
    date_ambiguous: datePick.ambiguous,
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `train:${trainNo}:${eventDate}`,
    confidence
  };
}

// =========================================================
// 5. ✈️ 航班信息解析
// =========================================================
function detectFlightPlatform(text, options = {}) {
  const explicitApp = cleanStr(options.app || '', 40);
  if (explicitApp && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(explicitApp)) {
    return explicitApp;
  }
  const s = String(text || '');
  if (/携程|ctrip|trip\.com/i.test(s)) return '携程';
  if (/飞猪|fliggy/i.test(s)) return '飞猪';
  if (/去哪儿|qunar/i.test(s)) return '去哪儿';
  if (/同程/.test(s)) return '同程';
  if (/航旅纵横|umetrip/i.test(s)) return '航旅纵横';
  if (/飞常准|variflight/i.test(s)) return '飞常准';

  let ctripScore = 0;
  if (/AI行程规划/.test(s)) ctripScore += 2;
  if (/问AI或按住说话/.test(s)) ctripScore += 2;
  for (const re of [/添加行程/, /我的线路/, /旅行线路/, /预订送机|预订接机/, /外币兑换/, /WIFI\s*电话卡/i, /在线选座/, /行李规定/, /退改政策/, /查看全部订单/, /出行人/, /预订号/]) {
    if (re.test(s)) ctripScore += 1;
  }
  if (ctripScore >= 2) return '携程';
  if (/飞猪行程|里程抵现|飞猪机票/.test(s)) return '飞猪';
  if (/前序航班|预计登机|航站楼攻略/.test(s)) return '航旅纵横';
  return '';
}

const IATA_TO_AIRPORT = {
  PVG: '上海浦东', SHA: '上海虹桥', SIN: '新加坡樟宜', KUL: '吉隆坡',
  PEK: '北京首都', PKX: '北京大兴', CAN: '广州白云', SZX: '深圳宝安',
  HKG: '香港', MFM: '澳门', TPE: '台北桃园', TSA: '台北松山', KHH: '高雄小港',
  YNT: '烟台蓬莱', YNZ: '盐城南洋', WUX: '无锡硕放', NKG: '南京禄口', HGH: '杭州萧山',
  CZX: '常州奔牛', NTG: '南通兴东', YTY: '扬州泰州', XUZ: '徐州观音', LYG: '连云港花果山', HIA: '淮安涟水',
  HFE: '合肥新桥', NGB: '宁波栎社', WNZ: '温州龙湾', FOC: '福州长乐', XMN: '厦门高崎', JJN: '泉州晋江',
  CTU: '成都双流', TFU: '成都天府', CKG: '重庆江北', XIY: '西安咸阳', KMG: '昆明长水',
  WUH: '武汉天河', CSX: '长沙黄花', CGO: '郑州新郑', SYX: '三亚凤凰', HAK: '海口美兰',
  TAO: '青岛胶东', TNA: '济南遥墙', DLC: '大连周水子', SHE: '沈阳桃仙', HRB: '哈尔滨太平', CGQ: '长春龙嘉',
  TSN: '天津滨海', SJW: '石家庄正定', TYN: '太原武宿', HET: '呼和浩特白塔',
  KWE: '贵阳龙洞堡', NNG: '南宁吴圩', KWL: '桂林两江', LHW: '兰州中川', URC: '乌鲁木齐地窝堡',
  INC: '银川河东', XNN: '西宁曹家堡', LXA: '拉萨贡嘎', KHN: '南昌昌北', ZUH: '珠海金湾', SWA: '揭阳潮汕', HUZ: '惠州平潭',
  LJG: '丽江三义', DLU: '大理凤仪', JHG: '西双版纳嘎洒', WEH: '威海大水泊',
  PEN: '槟城', BKI: '亚庇', JHB: '新山士乃', KCH: '古晋', LGK: '兰卡威',
  NRT: '东京成田', HND: '东京羽田', KIX: '大阪关西', NGO: '名古屋中部', FUK: '福冈', CTS: '札幌新千岁', OKA: '冲绳那霸',
  ICN: '首尔仁川', GMP: '首尔金浦', CJU: '济州', PUS: '釜山',
  BKK: '曼谷素万那普', DMK: '曼谷廊曼', HKT: '普吉', CNX: '清迈',
  HAN: '河内', SGN: '胡志明', PNH: '金边', CGK: '雅加达', DPS: '巴厘岛', MNL: '马尼拉',
  SYD: '悉尼', MEL: '墨尔本', LHR: '伦敦希思罗', DXB: '迪拜', DOH: '多哈',
  IST: '伊斯坦布尔', CDG: '巴黎戴高乐', FRA: '法兰克福', AMS: '阿姆斯特丹',
  SFO: '旧金山', LAX: '洛杉矶', JFK: '纽约肯尼迪', YVR: '温哥华', YYZ: '多伦多', AKL: '奥克兰'
};

const AIRLINE_BY_IATA = {
  HO: '吉祥航空', MU: '东方航空', CA: '中国国航', CZ: '南方航空', HU: '海南航空',
  ZH: '深圳航空', MF: '厦门航空', '3U': '四川航空', '9C': '春秋航空', FM: '上海航空',
  SC: '山东航空', GS: '天津航空', EU: '成都航空', G5: '华夏航空', KY: '昆明航空',
  GJ: '长龙航空', KN: '中联航', AK: '亚航', D7: '亚航', MH: '马航', SQ: '新加坡航空',
  TR: '酷航', CX: '国泰航空', HX: '香港航空', UO: '香港快运', BR: '长荣航空',
  CI: '中华航空', NH: '全日空', JL: '日本航空', KE: '大韩航空', OZ: '韩亚航空',
  TG: '泰航', VJ: '越捷航空'
};

const KNOWN_AIRPORT_RE = /(上海浦东|上海虹桥|北京首都|北京大兴|广州白云|深圳宝安|成都天府|成都双流|重庆江北|杭州萧山|南京禄口|西安咸阳|昆明长水|厦门高崎|青岛胶东|武汉天河|长沙黄花|郑州新郑|三亚凤凰|海口美兰|盐城南洋|无锡硕放|苏南硕放|常州奔牛|南通兴东|扬州泰州|徐州观音|连云港花果山|淮安涟水|合肥新桥|宁波栎社|温州龙湾|福州长乐|泉州晋江|济南遥墙|烟台蓬莱|大连周水子|沈阳桃仙|哈尔滨太平|长春龙嘉|天津滨海|石家庄正定|太原武宿|呼和浩特白塔|贵阳龙洞堡|南宁吴圩|桂林两江|兰州中川|乌鲁木齐地窝堡|银川河东|西宁曹家堡|拉萨贡嘎|南昌昌北|珠海金湾|揭阳潮汕|惠州平潭|丽江三义|大理凤仪|西双版纳嘎洒|威海大水泊|新加坡樟宜|吉隆坡国际|吉隆坡|梳邦|新山士乃|槟城|亚庇|古晋|美里|兰卡威|怡保|香港|澳门|台北桃园|台北松山|高雄小港|东京羽田|东京成田|大阪关西|名古屋中部|福冈|札幌新千岁|冲绳那霸|首尔仁川|首尔金浦|济州|釜山|曼谷素万那普|曼谷廊曼|普吉|清迈|河内|胡志明|金边|雅加达|巴厘岛|马尼拉|悉尼|墨尔本|伦敦希思罗|迪拜|多哈|伊斯坦布尔|巴黎戴高乐|法兰克福|阿姆斯特丹|旧金山|洛杉矶|纽约肯尼迪|温哥华|多伦多|奥克兰|[\u4e00-\u9fa5]{2,8}(?:国际)?机场|\b(?:PVG|SHA|SIN|KUL|PEK|PKX|CAN|SZX|HKG|MFM|NRT|HND|ICN|GMP|BKK|DMK|KIX|TPE|YNZ|WUX|NKG|HGH|CTU|TFU|CKG|XIY|WUH|CSX|CGO|KMG|XMN|TAO|FOC|SYX|HAK|PEN|BKI|JHB|KCH|LGK|CNX|HKT|DPS|MNL|SYD|MEL|LHR|DXB|DOH|LAX|SFO|JFK)\b)/i;

function normalizeFlightNoToken(rawToken) {
  const tok = String(rawToken || '').trim().toUpperCase();
  return /^H0\d{3,4}$/.test(tok) ? `HO${tok.slice(2)}` : tok;
}

const AIRPORT_PROSE_NOISE_RE = /(?:您可|可以|请|尝试|提前|航司|官网|在线|值机|柜台|选座|退订|详情|查看|问题|办理|获取|保证|区别|需自行|开放|截止|列表|暂未|错过|如何|点击|立即|推荐|预订|送机|接机|立减|政策|规定|规划|行程|线路|全部|订单|常见|网上)/;

function cleanAirportToken(rawName) {
  const cleaned = String(rawName || '')
    .replace(/^(?:前往|飞往|出发地?|起飞机场|始发地?|到达地?|到达机场|目的地?|起飞|降落|落地|至|到)\s*/, '')
    .replace(/(?:国际)?机场$/, '')
    .trim();
  if (!cleaned || AIRPORT_PROSE_NOISE_RE.test(cleaned)) return '';
  if (/^[A-Z]{3}$/i.test(cleaned) && IATA_TO_AIRPORT[cleaned.toUpperCase()]) {
    return IATA_TO_AIRPORT[cleaned.toUpperCase()];
  }
  return cleaned;
}

function extractFlightCardBlock(text, rawFlightToken, airline) {
  const cleanedText = stripLeadingStatusBarLines(text);
  const lines = String(cleanedText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return String(cleanedText || '');
  let startIdx = -1;
  const escapedTok = rawFlightToken ? rawFlightToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if ((escapedTok && new RegExp(escapedTok, 'i').test(line)) || (airline && line.includes(airline))) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) return String(cleanedText || '');

  // 若航司/航班号前 1-2 行是航线标题（带机场/箭头，非顶部广告导航），一并纳入解析块
  let blockStart = startIdx;
  for (let b = startIdx - 1; b >= Math.max(0, startIdx - 2); b--) {
    const prev = lines[b];
    if (/外币兑换|WIFI|电话卡|旅游险|免税购物|添加行程|我的线路|AI行程规划|根据您的订单/.test(prev)) break;
    if (/(?:→|->|➔|✈|\b(?:PVG|SHA|SIN|KUL|PEK|PKX|CAN|SZX|HKG|YNZ|WUX)\b|机场|T\d[A-Za-z]?)/i.test(prev)
      || (!AIRPORT_PROSE_NOISE_RE.test(prev) && /^[\u4e00-\u9fa5A-Za-z]{2,10}\s*[—–\-一→>]\s*[\u4e00-\u9fa5A-Za-z]{2,10}$/.test(prev))) {
      blockStart = b;
    }
  }

  const picked = [];
  for (let i = blockStart; i < Math.min(lines.length, startIdx + 16); i++) {
    const line = lines[i];
    if (picked.length >= 3 && /^(?:订单详情|查看全部订单|预订送机|预订接机|新客最高立减|旅行线路|问AI或按住说话|前往.{2,12}(?:T\d|机场)?$)/.test(line)) {
      break;
    }
    picked.push(line);
  }
  return picked.join('\n');
}

function collectStopsFromBlock(blockText) {
  const raw = String(blockText || '');
  const found = [];
  const pushWithPos = (rawName, rawTerm, index) => {
    const name = cleanAirportToken(rawName);
    const term = String(rawTerm || '').toUpperCase().replace(/\s+/g, '');
    if (!name || name.length < 2) return;
    if (/^(?:吉祥|航空|航班|行程|已出票|预订号|预定号|出行人|乘机人|飞行|小时|分钟|订单|详情|在线选座|行李规定|退改政策|出发|到达|起飞|降落|落地|时间)$/.test(name)) return;
    const existing = found.find(s => s.name === name);
    if (existing) {
      if (!existing.term && term) existing.term = term;
      return;
    }
    found.push({ name, term, index });
  };

  const termRe = /([\u4e00-\u9fa5]{2,8}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼|S[12])(?![A-Za-z0-9])/gi;
  let tm;
  while ((tm = termRe.exec(raw)) !== null) {
    pushWithPos(tm[1], tm[2], tm.index);
  }

  const cityRe = new RegExp(KNOWN_AIRPORT_RE.source, 'gi');
  let cm;
  while ((cm = cityRe.exec(raw)) !== null) {
    pushWithPos(cm[1], '', cm.index);
  }

  // 按原文先后顺序排序，避免一侧有航站楼、一侧无航站楼导致出发地与目的地颠倒
  found.sort((a, b) => a.index - b.index);
  return found;
}

function parseFlightStopToken(rawToken) {
  const s = String(rawToken || '').trim().replace(/^[\s\-–—→>✈]+|[\s\-–—→>✈]+$/g, '');
  if (!s || AIRPORT_PROSE_NOISE_RE.test(s)) return { name: '', term: '' };
  const tm = s.match(/^([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼|S[12])?$/i);
  if (!tm) return { name: '', term: '' };
  const name = cleanAirportToken(tm[1]);
  if (!name || name.length < 2 || AIRPORT_PROSE_NOISE_RE.test(name) || /^(?:吉祥|航空|航班|行程|已出票|预订号|出行人|飞行|小时|分钟|订单|详情)$/.test(name)) {
    return { name: '', term: '' };
  }
  return { name, term: (tm[2] || '').toUpperCase() };
}

function extractFlightSeatFromText(text, flightNo = '') {
  const s = String(text || '');
  const fNo = String(flightNo || '').trim().toUpperCase();
  const pickIfValid = raw => {
    const token = String(raw || '').trim().toUpperCase();
    if (!token || !/^\d{1,2}[A-HJ-K]$/.test(token)) return '';
    if (fNo && token === fNo) return '';
    if (/^T\d+$/.test(token) || CLOCK_TIME_RE.test(token)) return '';
    return token;
  };
  const labelRe = /(?:已选座位|您的座位|座位号?|选座成功|选座|已选|Seat)(?:[：:\s为是]*|\s*\n+\s*(?:(?:经济舱|公务舱|商务舱|头等舱|超级经济舱|靠窗|过道|中间|已选)[\s\n]*){0,2})(\d{1,2}[A-HJ-K])\b/gi;
  for (const m of s.matchAll(labelRe)) {
    const v = pickIfValid(m[1]);
    if (v) return v;
  }
  const rowRe = /第?(\d{1,2})\s*排\s*([A-HJ-K])\s*座/gi;
  for (const m of s.matchAll(rowRe)) {
    const v = pickIfValid(`${m[1]}${m[2]}`);
    if (v) return v;
  }
  const posRe = /(?<![A-Z0-9])(\d{1,2}[A-HJ-K])\s*[\(（]?\s*(?:靠窗|过道|中间|窗边|走廊)/gi;
  for (const m of s.matchAll(posRe)) {
    const v = pickIfValid(m[1]);
    if (v) return v;
  }
  return '';
}

function parseFlightText(text, options = {}) {
  const avTrigger = /(航班|登机口|航站楼|起飞|航空|机场|航旅纵横|已出票|预订号|出行人|在线选座|行李规定|退改政策|中国联航|中联航|国航|东航|南航|海航|厦航|川航|深航|山航|上航|亚航|马航|新航|酷航|Boarding|Gate|Terminal|Flight|AirAsia|Malaysia Airlines|Singapore Airlines|Scoot|Air China|China Southern|China Eastern|Juneyao)/i;
  if (!avTrigger.test(text)) return null;

  const cleanedFullText = stripLeadingStatusBarLines(text);
  const airlineListRe = /(吉祥航空|中国国航|国航|中国东方航空|东方航空|东航|中国南方航空|南方航空|南航|海南航空|海航|厦门航空|厦航|四川航空|川航|深圳航空|深航|春秋航空|山东航空|山航|上海航空|上航|首都航空|天津航空|成都航空|华夏航空|昆明航空|长龙航空|瑞丽航空|青岛航空|东海航空|西部航空|九元航空|中国联航|中联航|新加坡航空|新航|酷航|亚航|亚洲航空|马航|马来西亚航空|峇迪航空|国泰航空|香港航空|香港快运|长荣航空|中华航空|全日空|日本航空|大韩航空|韩亚航空|泰航|越捷航空|AirAsia|Scoot|Malaysia Airlines|Singapore Airlines|Cathay Pacific|ANA|JAL|Air China|China Southern|China Eastern|Juneyao Air)/i;
  const airlineMatch = cleanedFullText.match(airlineListRe) || cleanedFullText.match(/([\u4e00-\u9fa5]{2,6}航空)/);
  let airline = airlineMatch ? airlineMatch[1] : '';

  let rawFlightToken = '';
  const afterAirline = cleanedFullText.match(/(?:航空|航司|Airlines?|AirAsia|Scoot|Air\s+[A-Za-z]+)\s*([A-Z0-9]{2}\d{2,4})\b/i);
  if (afterAirline) {
    rawFlightToken = afterAirline[1];
  } else {
    const codeRe = /\b((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\d{2,4})\b/gi;
    let m;
    while ((m = codeRe.exec(cleanedFullText)) !== null) {
      const cand = m[1].toUpperCase();
      if (/^(?:T\d+|4G|5G|WIFI)$/i.test(cand)) continue;
      const before = cleanedFullText.slice(Math.max(0, m.index - 14), m.index);
      if (/(?:预订号|预定号|订单号|确认码|PNR)[：:\s#]*$/i.test(before)) continue;
      rawFlightToken = m[1];
      break;
    }
  }
  if (!rawFlightToken) return null;

  const flightNo = normalizeFlightNoToken(rawFlightToken);
  if (!airline) {
    airline = AIRLINE_BY_IATA[flightNo.slice(0, 2)] || '';
  }
  const cardBlock = extractFlightCardBlock(cleanedFullText, rawFlightToken, airline);
  const datePick = selectBestTravelDate(cleanedFullText, {
    anchorText: rawFlightToken,
    cardBlock,
    fallbackDate: options.fallback_date
  });
  let eventDate = datePick.date;
  const hasExplicitDate = datePick.hasExplicitDate;

  let fromAirport = '';
  let fromTerminal = '';
  let toAirport = '';
  let toTerminal = '';
  let departTime = '';
  let arriveTime = '';

  // 路径 A：经典单行短信横杠/箭头+时间格式
  const routeMatch = cardBlock.match(/([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?\s*(\d{1,2}:\d{2})\s*(?:起飞|出发)?\s*[-–—~至到→>]+\s*([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?\s*(\d{1,2}:\d{2})?\s*(?:到达|降落|落地)?/);
  if (routeMatch) {
    fromAirport = cleanAirportToken(routeMatch[1]);
    fromTerminal = (routeMatch[2] || '').toUpperCase();
    departTime = routeMatch[3];
    toAirport = cleanAirportToken(routeMatch[4]);
    toTerminal = (routeMatch[5] || '').toUpperCase();
    arriveTime = routeMatch[6] || '';
  }

  // 路径 A2：不带时间的箭头/横杠航线（例如 "上海浦东T2 → 盐城南洋"、"PVG → SIN" 或 OCR 识别成一字的 "上海一新加坡"）
  if (!fromAirport || !toAirport) {
    const arrowRoute = cardBlock.match(/([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?\s*(?:→|->|➔|✈|—|–)\s*([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?(?:\s|$|\n)/);
    if (arrowRoute) {
      const f = parseFlightStopToken(`${arrowRoute[1]} ${arrowRoute[2] || ''}`);
      const t = parseFlightStopToken(`${arrowRoute[3]} ${arrowRoute[4] || ''}`);
      if (!fromAirport && f.name) {
        fromAirport = f.name;
        fromTerminal = fromTerminal || f.term;
      }
      if (!toAirport && t.name && t.name !== fromAirport) {
        toAirport = t.name;
        toTerminal = toTerminal || t.term;
      }
    }
  }
  if (!fromAirport || !toAirport) {
    const dashLineRoute = cardBlock.match(/^([\u4e00-\u9fa5]{2,8})\s*[—–\-一]\s*([\u4e00-\u9fa5]{2,8})$/m);
    if (dashLineRoute) {
      const f = parseFlightStopToken(dashLineRoute[1]);
      const t = parseFlightStopToken(dashLineRoute[2]);
      if (!fromAirport && f.name) fromAirport = f.name;
      if (!toAirport && t.name && t.name !== fromAirport) toAirport = t.name;
    }
  }
  if (!fromAirport || !toAirport) {
    const proseZhiRoute = cardBlock.match(/([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?\s*(?:至|飞往)\s*([\u4e00-\u9fa5A-Za-z]{2,14}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼)?(?:\s|$|\n)/);
    if (proseZhiRoute) {
      const f = parseFlightStopToken(`${proseZhiRoute[1]} ${proseZhiRoute[2] || ''}`);
      const t = parseFlightStopToken(`${proseZhiRoute[3]} ${proseZhiRoute[4] || ''}`);
      const hasKnownAnchor = Boolean(f.term || t.term || /机场/.test(proseZhiRoute[0]) || KNOWN_AIRPORT_RE.test(f.name) || KNOWN_AIRPORT_RE.test(t.name));
      if (f.name && t.name && f.name !== t.name && hasKnownAnchor) {
        if (!fromAirport) {
          fromAirport = f.name;
          fromTerminal = fromTerminal || f.term;
        }
        if (!toAirport) {
          toAirport = t.name;
          toTerminal = toTerminal || t.term;
        }
      }
    }
  }

  // 路径 A3：显式“出发/目的地”标签
  if (!fromAirport) {
    const depLabelM = cardBlock.match(/(?:出发地?|起飞机场|始发地?)[：:\s]+([^\n，,]{2,18})/);
    if (depLabelM) {
      const parsedStop = parseFlightStopToken(depLabelM[1]);
      if (parsedStop.name) {
        fromAirport = parsedStop.name;
        fromTerminal = fromTerminal || parsedStop.term;
      }
    }
  }
  if (!toAirport) {
    const arrLabelM = cardBlock.match(/(?:目的地?|到达地?|到达机场|降落机场)[：:\s]+([^\n，,]{2,18})/);
    if (arrLabelM) {
      const parsedStop = parseFlightStopToken(arrLabelM[1]);
      if (parsedStop.name && parsedStop.name !== fromAirport) {
        toAirport = parsedStop.name;
        toTerminal = toTerminal || parsedStop.term;
      }
    }
  }

  // 路径 B：多行卡片 OCR 回退解析起落时间
  if (!departTime) {
    const depTimeM = cardBlock.match(/(\d{1,2}:\d{2})\s*(?:起飞|出发)/);
    if (depTimeM) departTime = depTimeM[1];
  }
  if (!arriveTime) {
    const arrTimeM = cardBlock.match(/(\d{1,2}:\d{2})\s*(?:到达|落地|降落)/);
    if (arrTimeM) arriveTime = arrTimeM[1];
  }
  if (!departTime || !arriveTime) {
    const timeMatches = [...cardBlock.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)]
      .map(m => `${m[1].padStart(2, '0')}:${m[2]}`);
    if (!departTime && timeMatches[0]) departTime = timeMatches[0];
    if (!arriveTime && timeMatches[1]) arriveTime = timeMatches[1];
  }

  // 路径 B2：利用飞行时长左右分割（例如 "北京大兴 2小时15分 威海大水泊" 或 "上海浦东T1 1小时15分 盐城南洋"）
  if (!fromAirport || !toAirport) {
    for (const line of cardBlock.split(/\r?\n/)) {
      const splitM = line.match(/^(.{2,18}?)\s+(?:总时长|飞行|历时)?\s*\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?\s+(.{2,18})$/i);
      if (splitM) {
        const leftStop = parseFlightStopToken(splitM[1]);
        const rightStop = parseFlightStopToken(splitM[2]);
        if (!fromAirport && leftStop.name) {
          fromAirport = leftStop.name;
          fromTerminal = fromTerminal || leftStop.term;
        }
        if (!toAirport && rightStop.name && rightStop.name !== fromAirport) {
          toAirport = rightStop.name;
          toTerminal = toTerminal || rightStop.term;
        }
        if (fromAirport && toAirport) break;
      }
    }
  }

  // 路径 B3：按原文坐标顺序收集航站楼 + 100+知名机场 + 含“机场”城市名
  if (!fromAirport || !toAirport) {
    const stops = collectStopsFromBlock(cardBlock);
    if (!fromAirport && stops[0]) {
      fromAirport = stops[0].name;
      fromTerminal = fromTerminal || stops[0].term;
    }
    if (!toAirport) {
      const second = stops.find(s => s.name !== fromAirport);
      if (second) {
        toAirport = second.name;
        toTerminal = toTerminal || second.term;
      }
    }
  }

  // 路径 B4：紧跟出发/到达时间的下一行纯地名兜底
  if (!fromAirport || !toAirport) {
    const blockLines = cardBlock.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const isPlaceLine = line => line && !/^\d{1,2}:\d{2}/.test(line)
      && !/(?:小时|分钟|预订号|出行人|已出票|登机口|柜台|选座|行李|退改|订单|航班|航空|\d)/.test(line.replace(/T\d/g, ''))
      && /^[\u4e00-\u9fa5A-Za-z]{2,12}(?:\s*(?:T\d[A-Za-z]?|KLIA\d?|[1-4]号航站楼))?$/i.test(line);
    for (let i = 0; i < blockLines.length - 1; i++) {
      if (departTime && blockLines[i].includes(departTime) && !fromAirport && isPlaceLine(blockLines[i + 1])) {
        const s = parseFlightStopToken(blockLines[i + 1]);
        if (s.name) {
          fromAirport = s.name;
          fromTerminal = fromTerminal || s.term;
        }
      } else if (arriveTime && blockLines[i].includes(arriveTime) && !toAirport && isPlaceLine(blockLines[i + 1])) {
        const s = parseFlightStopToken(blockLines[i + 1]);
        if (s.name && s.name !== fromAirport) {
          toAirport = s.name;
          toTerminal = toTerminal || s.term;
        }
      }
    }
  }

  // 路径 B5：全文兜底（先剥离底部“预订送机/新客立减”以免干扰目的地识别）
  if (!fromAirport || !toAirport) {
    const promoStripped = cleanedFullText
      .replace(/(?:前往.{2,12}(?:T\d|机场)?|新客最高立减.*|预订送机|预订接机|旅行线路.*|查看全部订单.*)/g, ' ');
    const fullStops = collectStopsFromBlock(promoStripped);
    if (!fromAirport && fullStops[0]) {
      fromAirport = fullStops[0].name;
      fromTerminal = fromTerminal || fullStops[0].term;
    }
    if (!toAirport) {
      const second = fullStops.find(s => s.name !== fromAirport);
      if (second) {
        toAirport = second.name;
        toTerminal = toTerminal || second.term;
      }
    }
  }

  const flightDurationBase = cardBlock
    .replace(/(?:座位号?|Seat)[：:\s]*\d{1,2}[A-Z]\b/gi, ' ')
    .replace(/(?:提前|起飞前|值机前|停办前|停止值机前|延误|晚点|预计等待)\s*\d{1,3}\s*(?:小时|分钟?|分|h|m)/gi, ' ')
    .replace(/\d{1,3}\s*(?:分钟?|分)\s*(?:后)?(?:停止值机|停止办理|截止|登机结束)/gi, ' ');
  const durationMatch = flightDurationBase.match(/(?:总时长|飞行|历时)[：:\s]*(\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*分钟)/i)
    || flightDurationBase.match(/(\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*分钟)/i)
    || cleanedFullText.match(/(\d{1,2}\s*小时\s*\d{1,2}\s*分)/);
  const duration = durationMatch ? durationMatch[1].replace(/\s+/g, '') : '';

  const bookingMatch = cleanedFullText.match(/(?:预订号|预定号|订座号|确认码|确认号|客票号|PNR|Booking\s*(?:Ref|Reference|Code|No\.?)|Confirmation\s*(?:Code|No\.?))[：:\s#]*([A-Z0-9]{4,14})\b/i);
  const bookingRef = bookingMatch ? bookingMatch[1].toUpperCase() : '';

  let passenger = '';
  const paxMatch = cleanedFullText.match(/(?:出行人|乘机人|旅客|乘客|Passenger)[：:\s]*([A-Z][A-Z/\s-]{1,24}|[\u4e00-\u9fa5·]{2,8})/i);
  if (paxMatch) {
    passenger = cleanFlightPassenger(paxMatch[1])
      .replace(/\s*(?:预订号|预定号|订单|座位|已出票|身份证|护照).*$/i, '')
      .replace(/\s+/g, '')
      .trim();
  }

  const ticketStatusMatch = cardBlock.match(/(已出票|待值机|已值机|办理值机|正在登机|催促登机|即将登机|登机中|准点|延误|已起飞|已到达)/)
    || cleanedFullText.match(/(已出票|待值机|已值机|正在登机|即将登机|延误)/);
  let ticketStatus = ticketStatusMatch ? ticketStatusMatch[1] : '';
  if (!ticketStatus
    && /(?:电子登机牌|纸质登机牌|登机牌|BOARDING\s*PASS)/i.test(cleanedFullText)
    && !/办登机牌|未值机|待值机|暂未值机/.test(cleanedFullText)) {
    ticketStatus = '已值机';
  }

  const boardTimeM = cleanedFullText.match(/(?:登机时间|预计登机|开始登机|Boarding(?:\s*Time)?)(?:[：:\s]*|\s*\n+\s*)([01]?\d|2[0-3]):([0-5]\d)/i);
  const boardingTime = boardTimeM ? `${boardTimeM[1].padStart(2, '0')}:${boardTimeM[2]}` : '';
  const flightCutoffM = cleanedFullText.match(/(?:停止值机|值机截止|截载时间|停办值机|截止办理)(?:[：:\s为是]*|\s*\n+\s*)([01]?\d|2[0-3]):([0-5]\d)/i);
  const checkinCutoffTime = flightCutoffM ? `${flightCutoffM[1].padStart(2, '0')}:${flightCutoffM[2]}` : '';

  const gateMatch = cleanedFullText.replace(/登机口(?:已)?(?:变更|调整|更改)(?:为|到|至)/g,'登机口 ').match(/(?:登机口|Boarding\s*Gate|Gate)(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9]+)/i);
  const boardingGate = cleanDetailToken(gateMatch ? gateMatch[1].toUpperCase() : '');
  const counterMatch = cleanedFullText.replace(/[–—]/g,'-').match(/(?:值机柜台|柜台|Counter)(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9-]+)/i);
  const checkinCounter = cleanDetailToken(counterMatch ? counterMatch[1].toUpperCase() : '');
  const baggageM = cleanedFullText.match(/(?:行李转盘|行李提取|Baggage(?:\s*Claim)?)(?:[：:\s为是]*|\s*\n+\s*)([A-Za-z0-9-]{1,10})/i);
  const baggageCarousel = cleanDetailToken(baggageM ? baggageM[1].toUpperCase() : '', 12);
  const cabinM = cleanedFullText.match(/(头等舱|公务舱|商务舱|超级经济舱|明珠经济舱|高端经济舱|经济舱|Economy|Business|First(?:\s*Class)?)/i);
  const cabinClass = cabinM ? cabinM[1].trim() : '';
  const seat = extractFlightSeatFromText(cleanedFullText, flightNo);

  let eventTime = buildIsoDateTime(eventDate, departTime);
  let endTime = buildIsoDateTime(eventDate, arriveTime);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  let expiresAt = endTime ? addHoursIso(endTime, 3) : (eventTime ? addHoursIso(eventTime, 10) : addHoursIso(new Date().toISOString(), 36));
  if (!hasExplicitDate && eventTime && (!options.fallback_date || options.fallback_date === getTodayDateStr()) && expiresAt && Date.parse(expiresAt) < Date.now()) {
    eventDate = shiftIsoDays(eventDate, 1);
    eventTime = buildIsoDateTime(eventDate, departTime);
    endTime = buildIsoDateTime(eventDate, arriveTime);
    if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
      endTime = addHoursIso(endTime, 24);
    }
    expiresAt = endTime ? addHoursIso(endTime, 3) : (eventTime ? addHoursIso(eventTime, 10) : addHoursIso(new Date().toISOString(), 36));
  }

  const details = sanitizeCardDetails('flight', {
    flight_no: flightNo,
    airline,
    event_date: eventDate,
    event_date_label: formatShortDateCn(eventDate),
    has_explicit_date: hasExplicitDate,
    from_airport: fromAirport,
    from_terminal: fromTerminal,
    to_airport: toAirport,
    to_terminal: toTerminal,
    depart_time: departTime,
    arrive_time: arriveTime,
    boarding_time: boardingTime,
    ...(checkinCutoffTime ? { checkin_cutoff_time: checkinCutoffTime } : {}),
    duration,
    boarding_gate: boardingGate,
    checkin_counter: checkinCounter,
    baggage_carousel: baggageCarousel,
    seat,
    cabin_class: cabinClass,
    booking_ref: bookingRef,
    passenger,
    ticket_status: ticketStatus,
    platform: detectFlightPlatform(cleanedFullText, options)
  });

  const fromDisp = details.from_airport ? (details.from_terminal && !details.from_airport.endsWith(details.from_terminal) ? `${details.from_airport} ${details.from_terminal}` : details.from_airport) : '';
  const toDisp = details.to_airport ? (details.to_terminal && !details.to_airport.endsWith(details.to_terminal) ? `${details.to_airport} ${details.to_terminal}` : details.to_airport) : '';
  const title = (fromDisp && toDisp)
    ? `${airline ? airline + ' ' : ''}${flightNo} · ${fromDisp}→${toDisp}`
    : `${airline ? airline + ' ' : ''}${flightNo}`;
  const subParts = [
    details.event_date_label,
    (details.depart_time && details.arrive_time) ? `${details.depart_time}-${details.arrive_time}` : (details.depart_time ? `${details.depart_time}起飞` : ''),
    details.duration,
    details.boarding_gate ? `登机口 ${details.boarding_gate}` : '',
    details.boarding_time ? `登机 ${details.boarding_time}` : '',
    details.checkin_counter ? `柜台 ${details.checkin_counter}` : '',
    details.seat ? `座位 ${details.seat}` : '',
    details.booking_ref ? `预订号 ${details.booking_ref}` : '',
    details.passenger ? `出行人 ${details.passenger}` : ''
  ].filter(Boolean);

  // 缺出发地/目的地/起飞时间时主动降到 0.62，强制触发 DeepSeek AI 补全
  const confidence = (details.from_airport && details.to_airport && details.depart_time && details.arrive_time)
    ? 0.95
    : (details.from_airport && details.to_airport && details.depart_time)
      ? 0.90
      : 0.62;

  return {
    kind: 'flight',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 航班`, 120),
    primary_code: cleanStr(details.boarding_gate ? `Gate ${details.boarding_gate}` : flightNo, 24),
    badge_text: cleanStr(details.boarding_gate ? `登机口 ${details.boarding_gate}` : (details.ticket_status || details.depart_time || '航班'), 32),
    urgent: false,
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    source_app: cleanStr(options.app || details.platform || airline || '航旅纵横', 40),
    parse_method: 'rule',
    details,
    has_explicit_date: hasExplicitDate,
    date_ambiguous: datePick.ambiguous,
    track_url: extractUrls(cleanedFullText)[0] || '',
    deep_link: '',
    dedupe_key: `flight:${flightNo}:${eventDate}`,
    confidence
  };
}

// =========================================================
// 6. 🎬🎫 通用票务 & 团购券解析（支持任意平台，区分演出场次与有效期团购券）
// =========================================================
function detectTicketPlatform(text, options = {}) {
  const explicitApp = cleanStr(options.app || '', 40);
  if (explicitApp && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(explicitApp)) {
    return explicitApp;
  }
  const s = String(text || '');
  const platformMatch = s.match(/(美团(?:团购)?|抖音(?:团购)?|大众点评|小红书|淘宝(?:团购)?|天猫|闲鱼|咸鱼|京东|拼多多|携程|飞猪|去哪儿|滴滴|高德|饿了么|盒马|得物|哈啰|Foodpanda|Grab|Shopee|Lazada|TNG|Klook|猫眼(?:电影)?|淘票票|大麦|微信小店)/i);
  if (platformMatch) {
    return cleanStr(platformMatch[1].replace(/团购|电影/, ''), 40);
  }

  let maoyanScore = 0;
  for (const [re, w] of [
    [/猫眼专业版/, 2], [/猫眼出票/, 2], [/猫眼影城卡/, 2], [/猫眼通兑/, 2], [/猫眼观影/, 2], [/猫眼服务/, 2], [/影票二维码/, 2],
    [/自助取票机/, 1], [/取票机扫码/, 1], [/观影小贴士/, 1], [/观影指南/, 1], [/申请退票/, 1], [/影院导航/, 1], [/退票改签/, 1], [/查看影院/, 1], [/小食套餐/, 1]
  ]) {
    if (re.test(s)) maoyanScore += w;
  }

  let tppScore = 0;
  let tppDistinctive = false;
  for (const [re, w, dist] of [
    [/淘麦VIP/i, 2, true], [/淘气值/, 2, true], [/阿里影业/, 2, true], [/灯塔专业版/, 2, true], [/票根纪念/, 2, true], [/支付宝电影/, 2, true], [/淘宝电影/, 2, true], [/淘票票出票/, 2, true], [/前往影院取票/, 2, true],
    [/优酷/, 1, false], [/选座购票/, 1, false], [/购票须知/, 1, false]
  ]) {
    if (re.test(s)) {
      tppScore += w;
      if (dist) tppDistinctive = true;
    }
  }
  if (!tppDistinctive) tppScore = 0;

  let damaiScore = 0;
  for (const [re, w] of [
    [/大麦票夹/, 2], [/大麦电子票/, 2], [/强实名/, 2],
    [/电子票已出票/, 1], [/观演人/, 1], [/观演须知/, 1], [/转赠/, 1], [/票夹/, 1]
  ]) {
    if (re.test(s)) damaiScore += w;
  }

  let douyinScore = 0;
  let douyinSupport = 0;
  let douyinDistinctive = false;
  for (const [re, w, dist] of [
    [/抖音生活服务/, 2, true], [/抖省省/, 2, true], [/抖音月付/, 2, true], [/随心团/, 2, true], [/抖音安心吃/, 2, true], [/直播间专享/, 2, true], [/视频同款/, 2, true], [/达人探店/, 2, true], [/出示券码给商家核销/, 2, true],
    [/商家验券/, 1, false], [/去门店核销/, 1, false], [/退款保障/, 1, false], [/来客/, 1, false]
  ]) {
    if (re.test(s)) {
      douyinScore += w;
      if (dist) douyinDistinctive = true;
      else douyinSupport += 1;
    }
  }
  if (!douyinDistinctive && douyinSupport < 2) douyinScore = 0;

  let meituanScore = 0;
  let meituanDistinctive = false;
  for (const [re, w, dist] of [
    [/美团神券/, 2, true], [/神券/, 2, true], [/美团月付/, 2, true], [/美团安心学/, 2, true], [/团购券密码/, 2, true], [/美团券码/, 2, true], [/美团保障/, 2, true], [/美团自营/, 2, true],
    [/极速退/, 1, true], [/先享后付/, 1, true], [/去拼团/, 1, true],
    [/随时退/, 1, false], [/过期自动退/, 1, false]
  ]) {
    if (re.test(s)) {
      meituanScore += w;
      if (dist) meituanDistinctive = true;
    }
  }
  if (!meituanDistinctive) meituanScore = 0;

  let dpScore = 0;
  let dpSupport = 0;
  let dpDistinctive = false;
  for (const [re, w, dist] of [
    [/必吃榜/, 2, true], [/黑珍珠/, 2, true], [/星级商户/, 2, true], [/点评高分/, 2, true], [/美味不用等/, 2, true],
    [/人气榜/, 1, false], [/写评价/, 1, false], [/打卡收藏/, 1, false], [/网友推荐/, 1, false], [/排队取号/, 1, false]
  ]) {
    if (re.test(s)) {
      dpScore += w;
      if (dist) dpDistinctive = true;
      else dpSupport += 1;
    }
  }
  if (!dpDistinctive && dpSupport < 2) dpScore = 0;

  return pickHighestScoredPlatform({
    猫眼: maoyanScore,
    淘票票: tppScore,
    大麦: damaiScore,
    抖音: douyinScore,
    美团: meituanScore,
    大众点评: dpScore
  });
}

function parseTicketText(text, options = {}) {
  const trigger = /(电影|影城|影院|演出|演唱会|话剧|音乐会|脱口秀|淘票票|猫眼|大麦|纷玩岛|秀动|GSC|TGV|\d+\s*排\s*\d+\s*座|取票码|核销码|团购券|代金券|优惠券|套餐券|消费券|兑换码|券码|电子票|入场码|预约码|凭证码|消费码|抖音团购|美团团购|大众点评团购|小红书.*券|Klook|Voucher|Redemption\s*Code|Booking\s*Ref|有效期至|淘麦VIP|票根纪念|强实名|自助取票机|观演须知|出示券码给商家核销)/i;
  if (!trigger.test(text) || /取件码|菜鸟|丰巢|兔喜|近邻宝/.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const eventDate = normalizeDateFromText(bodyText, options.fallback_date);

  // 1) 提取有效期 valid_until
  let validUntil = '';
  const expiry = bodyText.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})\s+(\d{1,2}:\d\d)\s*到期/);
  const validMatch = expiry || bodyText.match(/(?:有效期至|有效日期至|过期时间|到期日|截止至|Valid\s*(?:until|thru|to))[：:\s]*((?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)|(?:\d{1,2}月\d{1,2}日))/i);
  if (validMatch && validMatch[1]) {
    validUntil = normalizeDateFromText(validMatch[1], options.fallback_date);
  } else {
    const daysMatch = bodyText.match(/(?:有效期|有效天数|剩余)\s*(\d{1,3})\s*天/);
    if (daysMatch) {
      const days = Number(daysMatch[1]);
      if (days > 0 && days <= 1095) {
        validUntil = getTodayDateStr();
        const dt = new Date(`${validUntil}T00:00:00+08:00`);
        validUntil = new Date(dt.getTime() + days * 86400000).toISOString().slice(0, 10);
      }
    }
  }

  // 2) 提取核销码 / 券码 / 取票码（优先完整提取含空格的分组数字码如 "6291 8832"，也支持码在标签上方）
  let pickupCode = '';
  const codeMatch = bodyText.match(/(?:^|\n)\s*(\d{4}(?:[ \t]+\d{4}){1,3})[ \t]+(?:待使用|待核销)/) || bodyText.match(/(?:取票码|核销码|兑票码|兑换码|券码|消费码|入场码|预约码|凭证码|验证码|Voucher\s*Code|Redemption\s*Code|Booking\s*Ref(?:\s*No\.?)?|Code)[：:\s为是#]*([A-Za-z0-9](?:[\d ]{2,20}\d|[A-Za-z0-9-]{2,22}))/i)
    || bodyText.match(/(?:^|\n)\s*([A-Za-z0-9]{4,16}|\d{4}\s+\d{4}(?:\s+\d{4})?)\s*\n+\s*(?:取票码|核销码|兑票码|兑换码|券码)/);
  if (codeMatch && codeMatch[1]) {
    pickupCode = codeMatch[1].replace(/\s+/g, '').trim();
  }

  // 3) 判定类型：show（固定开场场次） vs voucher（有效期团购券/消费券）
  const venueMatch = bodyText.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,20}(?:影城|影院|剧院|剧场|体育馆|体育场|体育中心|音乐厅|会展中心|演艺中心|Livehouse|Cinema)(?:\([^)）\n]{1,16}\))?)/i);
  const venueRaw = venueMatch ? venueMatch[1].trim() : '';
  const storeMatch = !venueRaw ? bodyText.match(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,24}(?:店|门店|分店))(?:\s*可用)?/) : null;
  const venue = bodyText.match(/适用门店[：:\s]+([^\n|]{2,38}?)(?=\s+营业|\n|$)/)?.[1] || venueRaw || (storeMatch ? storeMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim() : '');

  const hallMatch = bodyText.match(/((?:[一二三四五六七八九十\d]+\s*号\s*(?:IMAX|杜比(?:全景声)?|CINITY|激光|中国巨幕|巨幕|VIP)*|(?:IMAX|杜比|CINITY|激光|巨幕)\s*\d+\s*号?|(?:IMAX|杜比))厅)/i);
  const hall = hallMatch ? hallMatch[1].replace(/\s+/g, '') : '';

  const seatMatch = bodyText.match(/(\d{1,2}\s*排\s*\d{1,2}\s*座(?:\s*,\s*\d{1,2}\s*排\s*\d{1,2}\s*座)*)/i);
  const seats = [...new Set([...bodyText.matchAll(/\d{1,3}\s*排\s*\d{1,3}\s*[座列]/g)].map(m=>m[0].replace(/\s+/g,'')))];
  const seat = seats.join(',') || (seatMatch ? seatMatch[1].replace(/\s+/g, '') : '');

  const isShowKeyword = /(电影|影城|影院|演出|演唱会|话剧|音乐会|脱口秀|淘票票|猫眼|大麦|纷玩岛|秀动|GSC|TGV|\d+\s*排\s*\d+\s*座|号厅|IMAX|杜比|淘麦VIP|票根纪念|自助取票机|强实名|观演须知)/i.test(bodyText);
  const isVoucherKeyword = /(团购券|代金券|优惠券|套餐券|消费券|兑换码|券码|抖音团购|美团团购|大众点评团购|小红书|Klook|Voucher|Redemption|有效期至|套餐|可用|团购详情|券码详情|出示券码给商家核销|商家验券)/i.test(bodyText);

  // 只抓真实开场/演出时间，彻底避开顶部状态栏时钟、营业时间、下单/有效期时间
  const timeSearchBase = stripLeadingInlineClock(bodyText)
    .replace(/(?:营业时间|可用时间|使用时间)[：:\s]*\n+\s*\d{1,2}:\d{2}\s*[-–—~～]\s*\d{1,2}:\d{2}/g, ' ')
    .replace(/(?:有效期至|有效日期至|过期时间|到期日|截止至|下单时间|购买时间|支付时间|出票时间|创建时间|营业时间|可用时间|使用时间|核销时间)[^\n,，。]*/g, '');

  let startTime = '';
  let endTimeStr = '';
  const rangeMatch = timeSearchBase.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*[-–—~～]\s*([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (rangeMatch) {
    startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
    endTimeStr = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
  } else {
    const anchoredTime = timeSearchBase.match(/(?:(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}月\d{1,2}日|周[一二三四五六日天]|星期[一二三四五六日天]|今天|明天|后天)\s*([01]?\d|2[0-3]):([0-5]\d)|([01]?\d|2[0-3]):([0-5]\d)\s*(?:开场|放映|入场|演出|检票)|(?:开场时间|放映时间|演出时间|场次时间)[：:\s]*([01]?\d|2[0-3]):([0-5]\d))/);
    if (anchoredTime) {
      const hh = anchoredTime[1] || anchoredTime[3] || anchoredTime[5];
      const mm = anchoredTime[2] || anchoredTime[4] || anchoredTime[6];
      startTime = `${hh.padStart(2, '0')}:${mm}`;
    } else if (!isVoucherKeyword && !validUntil) {
      const bareMatch = timeSearchBase.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
      if (bareMatch) startTime = `${bareMatch[1].padStart(2, '0')}:${bareMatch[2]}`;
    }
  }

  const subtype = (seat || hall || (isShowKeyword && !isVoucherKeyword)) ? 'show' : (isVoucherKeyword || validUntil ? 'voucher' : (startTime ? 'show' : 'voucher'));

  // 4) 识别来源平台（显式名 + 主流 App UI 指纹）
  const platform = detectTicketPlatform(bodyText, options);

  // 5) 识别票/券名称（支持无《》电影/演出片名与多行团购详情标题）
  let eventName = '';
  const quoted = bodyText.match(/[《「]([^》」\n]{1,36})[》」]/);
  if (quoted) {
    eventName = quoted[1].trim();
  } else {
    const named = bodyText.match(/(?:片名|剧目|演出|场次|商品|套餐)(?:[：:]+[ \t]*|[ \t]+)([^\n，,；;]{2,34})/);
    if (named) {
      eventName = named[1].trim();
    } else if (subtype === 'voucher') {
      if (bodyLines.length > 1) {
        for (const line of bodyLines) {
          if (/^(?:返回|关闭|分享|更多|订单详情|团购详情|券码详情|待使用|待核销|随时退|过期退|过期自动退|免预约|到店核销|核销码|券码|美团|美团团购|抖音|抖音团购|大众点评|小红书|我的订单|出示券码给商家核销|商家验券|适用门店)$/i.test(line)) continue;
          if (/^[A-Za-z0-9\s-]{4,24}$/.test(line) || /^(?:[¥￥]|实付|共|仅剩|有效期)/.test(line)) continue;
          if (venue && line === venue) continue;
          const cleaned = line
            .replace(/^[【\[][^】\]\n]{1,24}[】\]]\s*/, '')
            .replace(/^(?:美团团购|抖音团购|大众点评|小红书(?:下单)?|淘宝(?:团购)?|天猫|闲鱼|咸鱼|京东|拼多多|滴滴|高德|Klook(?:\s*Activity\s*Voucher)?)[：:\s]*/i, '')
            .replace(/(?:取票码|核销码|兑票码|兑换码|券码|消费码|入场码|预约码|Booking\s*Ref|Valid\s*until|有效期至).*$/i, '')
            .trim();
          if (cleaned && cleaned.length >= 2 && cleaned.length <= 40 && !/^(?:可用|\d+张可用)$/.test(cleaned)) {
            eventName = cleaned;
            break;
          }
        }
      }
      if (!eventName) {
        const stripped = bodyText
          .replace(/^[【\[][^】\]\n]{1,24}[】\]]\s*/, '')
          .replace(/^(?:美团团购|抖音团购|大众点评|小红书(?:下单)?|淘宝(?:团购)?|天猫|闲鱼|咸鱼|京东|拼多多|滴滴|高德|Klook(?:\s*Activity\s*Voucher)?)[：:\s]*/i, '')
          .trim();
        const firstSeg = stripped.split(/[，,。\n]/)[0]
          .replace(/(?:取票码|核销码|兑票码|兑换码|券码|消费码|入场码|预约码|Booking\s*Ref|Valid\s*until|有效期至).*$/i, '')
          .trim();
        if (firstSeg && firstSeg.length >= 2 && firstSeg.length <= 40) {
          eventName = firstSeg;
        }
      }
    } else if (subtype === 'show') {
      for (const line of bodyLines.slice(0, 10)) {
        if (/^(?:取票码|兑票码|核销码|入场码|订单编号|实付|影院导航|观影指南)/.test(line)) break;
        if (/^(?:返回|关闭|分享|更多|订单详情|电影票详情|电子票|我的电影票|票夹|待观影|待取票|待使用|待核销|已出票|已支付|已完成|查看影院|影院导航|联系客服|申请退票|退票|改签|退改签|观影指南|观影小贴士|观演须知|转赠|发票|开发票|自助取票机|取票机扫码|取票码|核销码|二维码|条形码|猫眼(?:电影)?|淘票票|大麦)$/i.test(line)) continue;
        if (/^(?:凭取票码|出示二维码|扫码取票)/.test(line)) continue;
        if (/^(?:(?:国语|原版|英语|粤语|2D|3D|IMAX|CINITY|杜比|激光|巨幕)\s*){1,4}$/i.test(line)) continue;
        if (/^\d+\s*分钟$|^\d+\s*张$/.test(line)) continue;
        if (/^\d{4}[-/.年]|^\d{1,2}月\d{1,2}日|^\d{1,2}:\d{2}/.test(line)) continue;
        if (/(?:[¥￥]\s*\d|实付)/.test(line)) continue;
        if (/(?:影城|影院|剧院|剧场|体育馆|体育场|体育中心|音乐厅|会展中心|演艺中心|Livehouse|Cinema|号厅|\d+排\d+座)/i.test(line)) continue;
        if (/^[A-Za-z0-9\s-]{4,20}$/.test(line) && !/[a-zA-Z]{2}/.test(line)) continue;

        const cleaned = line
          .replace(/^[【\[][^】\]\n]{1,20}[】\]]\s*/, '')
          .replace(/\s+(?:(?:国语|原版|英语|粤语|2D|3D|IMAX|CINITY|杜比|激光|巨幕|\d+张|\d+分钟)\s*)+$/i, '')
          .trim();
        if (cleaned && cleaned.length >= 2 && cleaned.length <= 36) {
          eventName = cleaned;
          break;
        }
      }
      if (!eventName && bodyLines[0]) {
        const inlineShow = bodyLines[0]
          .replace(/^(?:猫眼|淘票票|大麦|电影票)[：:\s]*/, '')
          .match(/^([^\n]{2,24}?)\s+(?:(?:IMAX|杜比|CINITY|激光|巨幕|\d+|五号|六号|5号)*\s*号?厅|\d+\s*排\s*\d+\s*[座列])/i);
        if (inlineShow && inlineShow[1]) eventName = inlineShow[1].trim();
      }
    }
  }

  const product = bodyText.match(/(?:^|\n)\s*([^\n]{1,32}?\d+\s*选\s*\d+)(?=\s|$)/);
  if (subtype === 'voucher' && product) eventName = product[1];
  if (!credible('event_name',eventName)) eventName = '';
  if (!eventName && !venue && !pickupCode) return null;

  const entryStatusM = bodyText.match(/(待观影|待取票|待入场|待检票|已出票|已检票|已入场|入场中)/);
  const entryStatus = entryStatusM ? entryStatusM[1] : '';
  const voucherStatusM = bodyText.match(/(待使用|待核销|未使用|已过期|已核销)/);
  const voucherStatus = voucherStatusM ? voucherStatusM[1] : '';
  const remCntM = bodyText.match(/(\d{1,2})\s*张可用/);
  const remainingCount = remCntM ? Number(remCntM[1]) : null;
  const tktCntM = bodyText.match(/(\d{1,2})\s*张(?!可用)/);
  const ticketCount = tktCntM ? Number(tktCntM[1]) : remainingCount;
  const usageRuleTokens = [...new Set((bodyText.match(/(?:免预约|随时退|过期自动退|周一至周日可用|周末通用|节假日可用|仅限堂食|不可叠加|需提前预约|需预约)/g) || []))];
  const usageRules = usageRuleTokens.slice(0, 3).join(' · ');

  const ticketOrderNoM = bodyText.match(/(?:猫眼订单号|订单号|订单编号)[：:\s#]*([A-Za-z0-9-]{6,24})\b/i);
  const ticketOrderNo = ticketOrderNoM ? ticketOrderNoM[1].toUpperCase() : '';
  const hasExplicitTicketDate = hasExplicitDateInText(bodyText);
  const urls = extractUrls(bodyText);
  const title = eventName || venue || (subtype === 'voucher' ? '团购核销券' : '电影演出');

  if (subtype === 'voucher') {
    const expiresAt = expiry ? validUntil+'T'+expiry[2].padStart(5,'0')+':00+08:00' : validUntil
      ? `${validUntil}T23:59:59+08:00`
      : addHoursIso(new Date().toISOString(), 30 * 24);
    const badge = voucherStatus || (validUntil ? `至 ${validUntil.slice(5)}` : '待核销');
    const subParts = [venue !== title ? venue : '', validUntil ? `有效期至 ${validUntil}` : '有效期内可用', usageRules, platform].filter(Boolean);
    const confidence = (eventName && (pickupCode || validUntil)) ? 0.91 : 0.68;
    return {
      kind: 'ticket',
      title: cleanStr(title, 64),
      subtitle: cleanStr(subParts.join(' · ') || '团购/消费券待核销', 120),
      primary_code: cleanStr(pickupCode || '待核销', 24),
      badge_text: badge,
      urgent: false,
      event_time: null,
      end_time: null,
      expires_at: expiresAt,
      source_app: platform || '团购票券',
      parse_method: 'rule',
      details: {
        subtype: 'voucher',
        event_name: eventName || title,
        venue,
        hall: '',
        seat: '',
        pickup_code: pickupCode,
        order_no: ticketOrderNo,
        valid_until: validUntil || '',
        voucher_status: voucherStatus || '待核销',
        usage_rules: usageRules,
        remaining_count: remainingCount,
        platform,
        event_date: '',
        start_time: ''
      },
      track_url: urls[0] || '',
      deep_link: '',
      dedupe_key: `voucher:${pickupCode || title}:${validUntil || 'open'}`,
      confidence
    };
  }

  const eventTime = buildIsoDateTime(eventDate, startTime);
  let endTime = endTimeStr ? buildIsoDateTime(eventDate, endTimeStr) : (eventTime ? addHoursIso(eventTime, 2) : null);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  const expiresAt = endTime ? addHoursIso(endTime, 2) : (eventTime ? addHoursIso(eventTime, 4) : addHoursIso(new Date().toISOString(), 48));
  const subParts = [venue, hall, seat, startTime ? `${startTime}开场` : '', entryStatus].filter(Boolean);
  const confidence = (eventName && (venue || seat || pickupCode)) ? 0.92 : 0.68;

  return {
    kind: 'ticket',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 票务`, 120),
    primary_code: cleanStr(pickupCode || seat || startTime || '已出票', 24),
    badge_text: cleanStr(entryStatus || hall || seat || '演出票', 32),
    urgent: false,
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    source_app: platform || cleanStr(/淘票票/.test(bodyText) ? '淘票票' : /猫眼/.test(bodyText) ? '猫眼' : '票务', 40),
    parse_method: 'rule',
    details: {
      subtype: 'show',
      event_name: eventName,
      venue,
      hall,
      seat,
      pickup_code: pickupCode,
      order_no: ticketOrderNo,
      valid_until: validUntil || '',
      seats,
      entry_status: entryStatus || '待入场',
      ticket_count: ticketCount,
      platform,
      event_date: eventDate,
      event_date_label: formatShortDateCn(eventDate),
      has_explicit_date: hasExplicitTicketDate,
      start_time: startTime,
      end_time: endTimeStr
    },
    has_explicit_date: hasExplicitTicketDate,
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `ticket:${pickupCode || title}:${eventDate}:${startTime}`,
    confidence
  };
}

// =========================================================
// 7. 💊 用药提醒解析
// =========================================================
function parseMedicineText(text, options = {}) {
  const trigger = /(用药提醒|吃药提醒|服药提醒|吃药|服药|用药|维生素|抗生素|降压药|降糖药|钙片|鱼油|胶囊|药片|(?:饭前|饭后|睡前|空腹).*?(?:粒|片|袋|滴|ml))/i;
  if (!trigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const timeScanText = stripLeadingInlineClock(bodyText);
  const medDate = normalizeDateFromText(bodyText, options.fallback_date);

  let scheduleTime = '';
  const anchoredMedTime = timeScanText.match(/(?:(?:提醒时间|服药时间|用药时间|每日|每天|定时)[：:\s]*([01]?\d|2[0-3]):([0-5]\d)|([01]?\d|2[0-3]):([0-5]\d)\s*(?:服药|吃药|用药|服用))/);
  if (anchoredMedTime) {
    const hh = anchoredMedTime[1] || anchoredMedTime[3];
    const mm = anchoredMedTime[2] || anchoredMedTime[4];
    scheduleTime = `${hh.padStart(2, '0')}:${mm}`;
  } else {
    const timeMatch = timeScanText.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    scheduleTime = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : '';
  }

  const dosageMatch = bodyText.match(/(?:每次|一次|服用|口服)?\s*(\d+(?:\.\d+)?\s*(?:粒|片|颗|袋|包|ml|毫升|滴))(?!装)/i);
  const dosage = dosageMatch ? dosageMatch[1].replace(/\s+/g, '') : '';

  const timingMatch = bodyText.match(/((?:早|午|晚)?(?:饭前|饭后|餐前|餐后|睡前|晨起|空腹)(?:\d+\s*分钟)?)/);
  const timingNote = timingMatch ? timingMatch[1] : '';

  let medicineName = '';
  const named = bodyText.match(/(?:用药提醒|吃药提醒|服药提醒|药品|药名)[：:\s]*([^\n，,；;\s]{2,24})/);
  if (named && !/^(?:今日待服|待服药|提醒详情|按时用药|已服药|每次|一次|饭前|饭后|睡前|空腹|早|午|晚)/.test(named[1])) {
    medicineName = named[1].trim();
  }
  if (!medicineName) {
    const commonMed = bodyText.match(/([A-Za-z0-9\u4e00-\u9fa5]{2,16}(?:维生素[A-Za-z0-9]*|胶囊|片|丸|颗粒|口服液|钙片|鱼油|益生菌))/);
    if (commonMed) medicineName = commonMed[1].trim();
  }
  if (!medicineName) medicineName = '按时用药';

  const eventTime = buildIsoDateTime(medDate, scheduleTime || null);
  const subParts = [dosage, timingNote, scheduleTime ? `${scheduleTime}` : ''].filter(Boolean);

  return {
    kind: 'medicine',
    title: cleanStr(medicineName, 64),
    subtitle: cleanStr(subParts.join(' · ') || '记得按时服药', 120),
    primary_code: cleanStr(dosage || '1次', 24),
    badge_text: cleanStr(timingNote || scheduleTime || '用药', 32),
    urgent: false,
    event_time: eventTime,
    end_time: null,
    expires_at: addHoursIso(eventTime || new Date().toISOString(), 12),
    source_app: cleanStr(options.app || '用药提醒', 40),
    parse_method: 'rule',
    details: {
      medicine_name: medicineName,
      dosage: dosage || '1次',
      timing_note: timingNote,
      schedule_time: scheduleTime
    },
    track_url: '',
    deep_link: '',
    dedupe_key: `medicine:${medicineName}:${medDate}:${scheduleTime || 'once'}`,
    confidence: 0.86
  };
}

const CARD_FIELD_SCHEMA = {
  parcel: {
    priority: ['pickup_code', 'station_name', 'pickup_status'],
    supplementary: ['cabinet_info', 'location', 'courier', 'package_count', 'tracking_tail', 'platform']
  },
  food: {
    priority: ['pickup_code', 'food_status', 'estimated_pickup_time'],
    supplementary: ['brand', 'store_name', 'items', 'item_count', 'cups_ahead', 'pickup_spot', 'order_no', 'status_text']
  },
  queue: {
    priority: ['queue_no', 'tables_ahead', 'wait_minutes'],
    supplementary: ['current_calling_no', 'table_type', 'restaurant', 'queue_status', 'location', 'platform']
  },
  train: {
    priority: ['train_no', 'depart_time', 'check_in_gate'],
    supplementary: ['from_station', 'to_station', 'arrive_time', 'duration', 'platform_track', 'waiting_room', 'carriage', 'seat', 'seat_class', 'event_date', 'passenger', 'booking_ref', 'ticket_status']
  },
  flight: {
    priority: ['flight_no', 'depart_time', 'boarding_gate'],
    supplementary: ['boarding_time', 'from_airport', 'from_terminal', 'to_airport', 'to_terminal', 'arrive_time', 'duration', 'checkin_counter', 'seat', 'cabin_class', 'baggage_carousel', 'booking_ref', 'passenger', 'ticket_status']
  },
  ticket_show: {
    priority: ['start_time', 'pickup_code', 'entry_status'],
    supplementary: ['event_name', 'venue', 'hall', 'seat', 'event_date', 'end_time', 'ticket_count', 'platform']
  },
  ticket_voucher: {
    priority: ['pickup_code', 'valid_until', 'voucher_status'],
    supplementary: ['event_name', 'venue', 'usage_rules', 'remaining_count', 'platform']
  },
  medicine: {
    priority: ['medicine_name', 'dosage', 'schedule_time'],
    supplementary: ['timing_note']
  }
};

function computeFieldCompleteness(card, rawText = '') {
  if (!card || typeof card !== 'object') {
    return { score: 0, missing_core: ['kind'], missing_hinted: [], needs_ai: true };
  }
  const kind = card.kind;
  const d = card.details || {};
  const text = String(rawText || '');
  const missingCore = [];
  const missingHinted = [];
  let totalChecks = 1;

  if (kind === 'train') {
    const core = [
      ['train_no', d.train_no],
      ['from_station', d.from_station],
      ['to_station', d.to_station],
      ['depart_time', d.depart_time],
      ['arrive_time', d.arrive_time]
    ];
    totalChecks = core.length;
    for (const [k, v] of core) if (!v) missingCore.push(k);
    if (/检票口/.test(text) && !d.check_in_gate) { totalChecks++; missingHinted.push('check_in_gate'); }
    if (/(?:\d+\s*车|\d+\s*[A-Za-z](?:上铺|中铺|下铺)?|(?:商务|一等|二等)座|硬[座卧]|软卧)/.test(text) && !(d.carriage && d.seat)) {
      totalChecks++;
      missingHinted.push('seat');
    }
    if (/(?:站台|上车点)/.test(text) && !d.platform_track) { totalChecks++; missingHinted.push('platform_track'); }
    if (/(?:候车室|候车厅|候车区)/.test(text) && !d.waiting_room) { totalChecks++; missingHinted.push('waiting_room'); }
    if (/(?:历时|\d+\s*(?:小时|h)\s*\d*|\d+\s*分钟)/.test(text) && !d.duration) { totalChecks++; missingHinted.push('duration'); }
    if (/(?:取票号|订单号)/.test(text) && !d.booking_ref) { totalChecks++; missingHinted.push('booking_ref'); }
    if (d.from_station && d.to_station && d.from_station === d.to_station) { totalChecks++; missingHinted.push('route_anomaly'); }
    if (d.depart_time && d.arrive_time && d.depart_time === d.arrive_time) { totalChecks++; missingHinted.push('time_anomaly'); }
  } else if (kind === 'flight') {
    const core = [
      ['flight_no', d.flight_no],
      ['from_airport', d.from_airport],
      ['to_airport', d.to_airport],
      ['depart_time', d.depart_time],
      ['arrive_time', d.arrive_time]
    ];
    totalChecks = core.length;
    for (const [k, v] of core) if (!v) missingCore.push(k);
    if (/(?:登机口|Gate)/i.test(text) && !d.boarding_gate) { totalChecks++; missingHinted.push('boarding_gate'); }
    if (/(?:登机时间|预计登机|开始登机|Boarding\s*Time)/i.test(text) && !d.boarding_time) { totalChecks++; missingHinted.push('boarding_time'); }
    if (/(?:值机柜台|Counter)/i.test(text) && !d.checkin_counter) { totalChecks++; missingHinted.push('checkin_counter'); }
    if (/(?:座位|Seat|选座|已选\s*\d{1,2}[A-Za-z]|靠窗|过道|\d{1,2}\s*排\s*[A-Za-z]\s*座)/i.test(text) && !d.seat) { totalChecks++; missingHinted.push('seat'); }
    if (/(?:预订号|预定号|PNR|Booking\s*Ref)/i.test(text) && !d.booking_ref) { totalChecks++; missingHinted.push('booking_ref'); }
    if (/(?:行李转盘|行李提取|Baggage)/i.test(text) && !d.baggage_carousel) { totalChecks++; missingHinted.push('baggage_carousel'); }
    if (d.from_airport && d.to_airport && d.from_airport === d.to_airport) { totalChecks++; missingHinted.push('route_anomaly'); }
    if (d.depart_time && d.arrive_time && d.depart_time === d.arrive_time) { totalChecks++; missingHinted.push('time_anomaly'); }
    if ((d.from_airport && d.from_airport.length > 14) || (d.to_airport && d.to_airport.length > 14)) { totalChecks++; missingHinted.push('airport_length_anomaly'); }
  } else if (kind === 'food') {
    const hasCode = Boolean(d.pickup_code || d.code_type === 'qrcode');
    const hasBrand = Boolean(d.brand && d.brand !== '餐饮取餐');
    totalChecks = 2;
    if (!hasCode) missingCore.push('pickup_code');
    if (!hasBrand) missingCore.push('brand');
    const hasPickupClockHint = /(?:预计\s*(?:取餐|出餐|可取)|预计[^\n]{0,8}\d{1,2}:\d{2}|取餐时间|出餐时间|可取时间)/.test(text)
      || (/(?:预计|可取)/.test(text) && d.wait_minutes === null && !/预计\s*\d+\s*分钟|预计等待/.test(text));
    if (hasPickupClockHint && !d.estimated_pickup_time) { totalChecks++; missingHinted.push('estimated_pickup_time'); }
    if (/(?:门店|分店|广场店|中心店|万达|天街|大厦|国金)/.test(text) && !d.store_name) { totalChecks++; missingHinted.push('store_name'); }
    if (/(?:拿铁|美式|摩卡|轻乳茶|奶茶|果茶|汉堡|套餐|饮品|餐品|商品)/.test(text) && !d.items) { totalChecks++; missingHinted.push('items'); }
    if (/(?:自取台|取餐台|取茶台|外卖柜|取餐柜|取餐口|号柜)/.test(text) && !d.pickup_spot) { totalChecks++; missingHinted.push('pickup_spot'); }
  } else if (kind === 'queue') {
    const hasRest = Boolean(d.restaurant && d.restaurant !== '餐厅排队');
    totalChecks = 2;
    if (!hasRest) missingCore.push('restaurant');
    if (!d.queue_no) missingCore.push('queue_no');
    if (/(?:当前叫号|当前排号|正在叫号|已叫至)/.test(text) && !d.current_calling_no) { totalChecks++; missingHinted.push('current_calling_no'); }
    if (/(?:前方|前面).*?\d+\s*桌/.test(text) && d.tables_ahead === null) { totalChecks++; missingHinted.push('tables_ahead'); }
    if (/(?:小桌|中桌|大桌|包厢|双人桌|四人桌)/.test(text) && !d.table_type) { totalChecks++; missingHinted.push('table_type'); }
    if (/(?:预计等待|预计还需|约需)/.test(text) && d.wait_minutes === null) { totalChecks++; missingHinted.push('wait_minutes'); }
    if (/(?:购物中心|万象|万达|海岸城|天街|广场|路\d+号|楼|层)/.test(text) && !d.location) { totalChecks++; missingHinted.push('location'); }
  } else if (kind === 'parcel') {
    const hasStation = Boolean(d.station_name && d.station_name !== '快递驿站');
    totalChecks = 2;
    if (!d.pickup_code) missingCore.push('pickup_code');
    if (!hasStation) missingCore.push('station_name');
    if (/(?:号柜|货架|层|格口|[A-Za-z]\d+格)/.test(text) && !d.cabinet_info) { totalChecks++; missingHinted.push('cabinet_info'); }
    if (/(?:栋|号楼|小区|门口|路\d*号|街|底商|便利店|东侧|西侧|南侧|北侧)/.test(text) && !d.location) { totalChecks++; missingHinted.push('location'); }
  } else if (kind === 'ticket') {
    if (d.subtype === 'voucher') {
      totalChecks = 2;
      if (!d.event_name) missingCore.push('event_name');
      if (!d.valid_until && !d.pickup_code) missingCore.push('valid_until');
      if (/(?:有效期|过期|截止)/.test(text) && !d.valid_until) { totalChecks++; missingHinted.push('valid_until'); }
      if (/(?:免预约|随时退|堂食|周末|节假日|可用)/.test(text) && !d.usage_rules) { totalChecks++; missingHinted.push('usage_rules'); }
    } else {
      totalChecks = 3;
      if (!d.event_name) missingCore.push('event_name');
      if (!d.venue) missingCore.push('venue');
      if (!d.start_time) missingCore.push('start_time');
      if (/排\s*\d+\s*座/.test(text) && !d.seat) { totalChecks++; missingHinted.push('seat'); }
      if (/厅/.test(text) && !d.hall) { totalChecks++; missingHinted.push('hall'); }
    }
  } else if (kind === 'medicine') {
    totalChecks = 1;
    if (!d.medicine_name || d.medicine_name === '按时用药') missingCore.push('medicine_name');
    if (/(?:粒|片|袋|颗|ml|毫升|滴)/i.test(text) && !d.dosage) { totalChecks++; missingHinted.push('dosage'); }
  }

  if (card.date_ambiguous) {
    totalChecks++;
    missingHinted.push('event_date');
  }

  const missingCount = missingCore.length + missingHinted.length;
  const score = Number(Math.max(0, Math.min(1, (totalChecks - missingCount) / Math.max(1, totalChecks))).toFixed(2));
  const needs_ai = Number(card.confidence || 0) < 0.75 || missingCore.length > 0 || missingHinted.length > 0;
  return { score, missing_core: missingCore, missing_hinted: missingHinted, needs_ai };
}

function parseLiveCardText(rawText, options = {}) {
  if (disposition(rawText)) return null;
  const text = String(rawText || '').trim();
  if (!text) return null;

  // 安全护栏：验证码 / 安全校验 / 支付失败 / 余额不足 绝不误判为实时卡片
  if (/(?:支付验证码|登录验证码|动态验证码|短信验证码|安全校验|身份验证|验证密码|\bOTP\b|verification\s*code|one[\s-]?time\s*(?:code|password)|支付失败|付款失败|交易失败|扣款失败|余额不足)/i.test(text)) {
    return null;
  }

  // 优先级顺序：先判火车/航班/快递，避免关键术语互相抢占（餐厅排队模块已下线）
  const parsers = [
    parseTrainText,
    parseFlightText,
    parseParcelText,
    parseFoodText,
    parseTicketText,
    parseMedicineText
  ];
  for (const fn of parsers) {
    const res = fn(text, options);
    if (res) {
      res.details = sanitizeCardDetails(res.kind, res.details);
      const comp = computeFieldCompleteness(res, text);
      res.completeness = comp.score;
      res.missing_fields = [...new Set([...comp.missing_core, ...comp.missing_hinted])];
      res.needs_ai = comp.needs_ai;
      return res;
    }
  }
  return null;
}

// =========================================================
// DeepSeek / 多厂商高速 AI 结构化补全（不虚构任何未出现字段）
// =========================================================
async function callDeepSeekLiveCard(rawText, options = {}) {
  const cfg = getLiveCardAIConfig();
  if (!cfg.apiKey && !options.callAI) return null;

  const baseDate = (options.fallback_date && /^\d{4}-\d{2}-\d{2}$/.test(options.fallback_date))
    ? options.fallback_date
    : getTodayDateStr();
  const baseYear = baseDate.slice(0, 4);

  const systemPrompt = `你是手机生活通知、截图OCR文本与订单卡片结构化专家。把输入的文字归类为以下 6 种之一，并返回严格纯 JSON（不要 markdown）：
- parcel（快递）：pickup_code（取件码）、station_name（驿站全称，绝不填“取件通知”）、pickup_status（待取件/已入柜/滞留等）、cabinet_info（仅填柜号/货架/格口，绝不把取件码填进 cabinet_info）、location（具体地点/楼栋）、courier（快递公司）、package_count（包裹数量整数或null）、platform
- food（餐饮取餐）：pickup_code、food_status("preparing"|"near"|"ready")、status_text（如已出餐/制作中）、estimated_pickup_time（HH:MM或""）、brand、store_name（具体分店名，绝不填“自提门店/取餐门店”）、items、item_count（整数或null）、pickup_spot（自取台/外卖柜）、order_no、code_type("code"|"qrcode")
- train（高铁火车）：train_no、event_date（YYYY-MM-DD）、event_date_label、from_station、to_station、depart_time（HH:MM）、arrive_time（HH:MM）、duration、check_in_gate（检票口）、waiting_room（候车室）、platform_track（站台/上车点）、carriage（如05车）、seat（如08F）、seat_class（如二等座）、checkin_cutoff_time（HH:MM 停止检票时间）、booking_ref、passenger、ticket_status、platform
- flight（航班）：flight_no（区分字母O与数字0）、airline、event_date、event_date_label、from_airport、from_terminal、to_airport、to_terminal、depart_time、arrive_time、duration、boarding_time（HH:MM 登机时间）、checkin_cutoff_time（HH:MM 值机截止时间）、boarding_gate（登机口）、checkin_counter（值机柜台）、baggage_carousel（行李转盘）、seat、cabin_class、booking_ref（预订号/PNR）、passenger、ticket_status、platform
- ticket（电影演出与团购券）：subtype("show"|"voucher")；show含 event_name（支持无《》片名）、venue、hall、seat、pickup_code、event_date、start_time、end_time、entry_status、ticket_count、platform；voucher含 event_name、venue、pickup_code、valid_until（YYYY-MM-DD或""）、voucher_status、usage_rules、remaining_count、platform（严禁把状态栏时间/营业时间填成开场时间）
- medicine（用药）：medicine_name、dosage、timing_note、schedule_time（严禁把状态栏时间填成服药时间）

铁律：
1. 尽可能完整提取原文中真实出现的所有重要字段；原文没有的字段必须填 null 或 ""，严禁臆造或补写不存在的信息！
2. 严禁填写“待公布”、“无”、“暂无”、“未知”、“待定”、“未选座”，也严禁把起飞/到达时间（如 09:30）填进 seat、boarding_gate、checkin_counter 或 check_in_gate！
3. 若不属于这6类（包括餐厅排队等位）请返回 {"kind":null}。
4. 当前参考日期为 ${baseDate}（年份 ${baseYear}）：当文本日期省略年份（如 12月22日、1月2日、1月2号、01-02、01.02 或 明天）时，按 ${baseDate} 就近推算正确年份（跨年取 ${Number(baseYear) + 1}），例如当前参考日期为 ${baseDate}，若车票仅写「1月2日 / 1月2号」，必须跨年推算为 ${Number(baseYear) + 1}-01-02，严禁填成 ${baseYear}-01-02 或编造 2023/2024/2025 等过去年份；严禁把下单时间/购票日期/出票日期当成 event_date。
输出格式：{"kind":"parcel|food|train|flight|ticket|medicine|null","title":"","subtitle":"","primary_code":"","badge_text":"","source_app":"","event_date":"YYYY-MM-DD或null","event_time":"HH:MM或null","end_time":"HH:MM或null","details":{}}`;

  if (options.callAI) {
    return options.callAI(rawText, { systemPrompt });
  }

  const cacheKey = createHash('sha256')
    .update(`${baseDate}\n${String(options.app || '')}\n${String(rawText || '').trim()}`)
    .digest('hex');
  const cached = LIVE_CARD_AI_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < LIVE_CARD_AI_CACHE_TTL_MS) {
    return cached.value;
  }

  const cleanBase = cfg.baseUrl.replace(/\/+$/, '');
  const endpoint = new URL(/\/chat\/completions$/i.test(cleanBase) ? cleanBase : `${cleanBase}/chat/completions`);
  const payload = JSON.stringify({
    model: cfg.model || 'deepseek-chat',
    temperature: 0.05,
    max_tokens: 560,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: String(rawText).slice(0, 3000) }
    ]
  });

  const transport = endpoint.protocol === 'http:' ? http : https;
  const agent = endpoint.protocol === 'http:' ? httpAgent : httpsAgent;

  const rawReply = await new Promise((resolve, reject) => {
    const req = transport.request(endpoint, {
      method: 'POST',
      agent,
      timeout: cfg.timeoutMs,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`AI status ${res.statusCode}`));
        }
        try {
          const json = JSON.parse(body);
          resolve(json.choices?.[0]?.message?.content || '');
        } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('AI timeout')));
    req.write(payload);
    req.end();
  });

  const stripped = String(rawReply).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    if (LIVE_CARD_AI_CACHE.size >= LIVE_CARD_AI_CACHE_MAX) {
      const oldest = LIVE_CARD_AI_CACHE.keys().next().value;
      if (oldest) LIVE_CARD_AI_CACHE.delete(oldest);
    }
    LIVE_CARD_AI_CACHE.set(cacheKey, { ts: Date.now(), value: parsed });
    return parsed;
  } catch {
    return null;
  }
}

function resolveSafeAiEventDate(aiDateRaw, rawText, fallbackDate = null) {
  const baseDate = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) ? fallbackDate : getTodayDateStr();
  const cleanedRaw = stripOrderDateClauses(rawText);
  const aiDateStr = String(aiDateRaw || '').trim();
  const ymd = aiDateStr.match(/\b(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\b/);
  if (ymd) {
    const aiYear = ymd[1];
    const mmNum = Number(ymd[2]);
    const ddNum = Number(ymd[3]);
    const aiIso = `${aiYear}-${String(mmNum).padStart(2, '0')}-${String(ddNum).padStart(2, '0')}`;
    const exactYmdRe = new RegExp(`${aiYear}\\s*[-/.年]\\s*0?${mmNum}\\s*[-/.月]\\s*0?${ddNum}(?!\\d)`);
    if (!exactYmdRe.test(cleanedRaw) && aiIso < baseDate) {
      const mdRe = new RegExp(`(?:^|[^\\d])${mmNum}\\s*月\\s*${ddNum}\\s*[日号](?:\\s*[\\(（]?\\s*(?:周|星期)[日天一二三四五六])?`);
      const rawSnippet = cleanedRaw.match(mdRe)?.[0] || `${mmNum}月${ddNum}日`;
      return normalizeDateFromText(rawSnippet, baseDate);
    }
    return aiIso;
  }
  if (aiDateStr) {
    return normalizeDateFromText(aiDateStr, baseDate);
  }
  return selectBestTravelDate(rawText, { fallbackDate: baseDate }).date;
}

function normalizeAiCard(ai, rawText, options = {}) {
  if (disposition(rawText)) return null;
  if (!ai || typeof ai !== 'object' || !CARD_KINDS.includes(ai.kind)) return null;
  const cleanedRaw = stripOrderDateClauses(rawText);
  const details = sanitizeCardDetails(ai.kind, ai.details);
  if (ai.kind === 'flight') {
    const printedName = String(rawText || '').match(/(?:出行人|乘机人|Passenger)[：:\s]*([A-Z-]+\/[A-Z-]+)(?=\s|$|预订号)/i);
    if (printedName) details.passenger = printedName[1];
    if (details.flight_no) details.flight_no = normalizeFlightNoToken(details.flight_no);
    if (details.from_airport) details.from_airport = cleanAirportToken(details.from_airport);
    if (details.to_airport) details.to_airport = cleanAirportToken(details.to_airport);
  }
  let eventDate = resolveSafeAiEventDate(ai.event_date || details.event_date, rawText, options.fallback_date);
  const hasExplicitDate = Boolean(ai.event_date || details.event_date || hasExplicitDateInText(cleanedRaw));
  const startHm = typeof (ai.event_time || details.depart_time || details.start_time) === 'string'
    && /^\d{1,2}:\d{2}$/.test(ai.event_time || details.depart_time || details.start_time)
    ? (ai.event_time || details.depart_time || details.start_time)
    : '';
  const endHm = typeof (ai.end_time || details.arrive_time) === 'string'
    && /^\d{1,2}:\d{2}$/.test(ai.end_time || details.arrive_time)
    ? (ai.end_time || details.arrive_time)
    : '';
  let eventTime = buildIsoDateTime(eventDate, startHm);
  let endTime = buildIsoDateTime(eventDate, endHm);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  let expiresAt = addHoursIso(endTime || eventTime || new Date().toISOString(), ai.kind === 'parcel' ? 72 : 12);
  if (!hasExplicitDate && ['train', 'flight', 'ticket'].includes(ai.kind) && eventTime && (!options.fallback_date || options.fallback_date === getTodayDateStr()) && expiresAt && Date.parse(expiresAt) < Date.now()) {
    eventDate = shiftIsoDays(eventDate, 1);
    eventTime = buildIsoDateTime(eventDate, startHm);
    endTime = buildIsoDateTime(eventDate, endHm);
    if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
      endTime = addHoursIso(endTime, 24);
    }
    expiresAt = addHoursIso(endTime || eventTime || new Date().toISOString(), 12);
  }
  if (ai.kind === 'train' || ai.kind === 'flight' || (ai.kind === 'ticket' && details.subtype !== 'voucher')) {
    details.event_date = eventDate;
    details.event_date_label = formatShortDateCn(eventDate);
  }
  const urls = extractUrls(rawText);
  const code = cleanStr(ai.primary_code || details.pickup_code || details.queue_no || details.check_in_gate || details.boarding_gate || details.flight_no || details.train_no || KIND_META[ai.kind].short, 24);
  const title = cleanStr(ai.title || KIND_META[ai.kind].label, 64);
  const dedupeKey = ai.kind === 'flight'
    ? `flight:${details.flight_no || code}:${eventDate}`
    : ai.kind === 'train'
      ? `train:${details.train_no || code}:${eventDate}`
      : `${ai.kind}:${title}:${code}:${eventDate}`;

  return {
    kind: ai.kind,
    title,
    subtitle: cleanStr(ai.subtitle || '', 120),
    primary_code: code,
    badge_text: cleanStr(ai.badge_text || KIND_META[ai.kind].short, 32),
    urgent: Boolean(ai.urgent),
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    has_explicit_date: hasExplicitDate,
    source_app: cleanStr(ai.source_app || details.platform || options.app || '', 40),
    parse_method: 'ai',
    details,
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: dedupeKey,
    confidence: 0.72
  };
}

const GENERIC_PLACEHOLDER_VALUES = new Set([
  '快递驿站', '餐厅排队', '餐饮取餐', '电影演出', '团购核销券', '按时用药',
  '待取件', '待核销', '快递', '取餐', '排队', '高铁', '航班', '票务', '用药',
  '快递取件', '航班出行', '火车高铁', '用药提醒'
]);

function isMeaningfulField(val) {
  const s = cleanDetailToken(val, 100);
  if (!s || GENERIC_PLACEHOLDER_VALUES.has(s)) return false;
  if (/(?:取件通知|到件通知|快递通知|取餐通知|排队通知|系统通知)$/.test(s)) return false;
  return true;
}

const AI_OVERRIDE_FIELDS = new Set([
  'from_airport', 'to_airport', 'from_terminal', 'to_terminal',
  'from_station', 'to_station', 'depart_time', 'arrive_time', 'duration',
  'boarding_gate', 'checkin_counter', 'boarding_time', 'checkin_cutoff_time', 'baggage_carousel',
  'check_in_gate', 'platform_track', 'waiting_room', 'carriage',
  'seat', 'seat_class', 'cabin_class', 'booking_ref', 'passenger',
  'event_name', 'venue', 'hall', 'valid_until', 'pickup_code',
  'station_name', 'brand'
]);

function mergeLocalAndAiCard(local, normalized, options = {}) {
  const localClean = sanitizeCardDetails(local.kind, local.details);
  const aiClean = sanitizeCardDetails(local.kind, normalized.details);
  const preferAiFields = Boolean(options.preferAiFields);
  const hasCorruptedRoute = Boolean(
    (localClean.from_airport && localClean.to_airport && localClean.from_airport === localClean.to_airport)
    || (localClean.from_station && localClean.to_station && localClean.from_station === localClean.to_station)
  );
  const hasCorruptedTimes = Boolean(localClean.depart_time && localClean.arrive_time && localClean.depart_time === localClean.arrive_time);
  const mergedDetails = { ...localClean };
  for (const [k, v] of Object.entries(aiClean)) {
    if (v === '' || v === null || v === undefined) continue;
    const cur = mergedDetails[k];
    const shouldOverrideAnomalous = (
      (hasCorruptedRoute && ['from_airport', 'to_airport', 'from_station', 'to_station'].includes(k))
      || (hasCorruptedTimes && ['depart_time', 'arrive_time'].includes(k))
    );
    if (!isMeaningfulField(cur) || (typeof cur === 'string' && !cur.trim()) || (preferAiFields && AI_OVERRIDE_FIELDS.has(k)) || shouldOverrideAnomalous) {
      mergedDetails[k] = v;
    }
  }
  const preferAiTiming = Boolean((options.preferAiDate || local.date_ambiguous) && normalized.event_time && normalized.has_explicit_date !== false);
  if (preferAiTiming && normalized.details?.event_date) {
    mergedDetails.event_date = normalized.details.event_date;
    mergedDetails.event_date_label = normalized.details.event_date_label || formatShortDateCn(normalized.details.event_date);
  }
  // 排队纠错优先采信 AI 区分后的“我的排队号”与“当前叫号”
  if (local.kind === 'queue' && aiClean.current_calling_no && mergedDetails.queue_no === aiClean.current_calling_no && aiClean.queue_no && aiClean.queue_no !== aiClean.current_calling_no) {
    mergedDetails.queue_no = aiClean.queue_no;
    mergedDetails.current_calling_no = aiClean.current_calling_no;
  }
  const finalDetails = sanitizeCardDetails(local.kind, mergedDetails);

  const pickVal = (localVal, aiVal) => {
    if (isMeaningfulField(localVal)) return localVal;
    if (isMeaningfulField(aiVal)) return aiVal;
    return localVal || aiVal || '';
  };

  let resolvedTitle = pickVal(local.title, normalized.title);
  let resolvedCode = pickVal(local.primary_code, normalized.primary_code);
  let resolvedSubtitle = cleanStr(normalized.subtitle || local.subtitle || '', 120);
  let resolvedBadge = pickVal(local.badge_text, normalized.badge_text);

  if (local.kind === 'flight') {
    const fDisp = finalDetails.from_airport
      ? (finalDetails.from_terminal && !finalDetails.from_airport.endsWith(finalDetails.from_terminal)
        ? `${finalDetails.from_airport} ${finalDetails.from_terminal}`
        : finalDetails.from_airport)
      : '';
    const tDisp = finalDetails.to_airport
      ? (finalDetails.to_terminal && !finalDetails.to_airport.endsWith(finalDetails.to_terminal)
        ? `${finalDetails.to_airport} ${finalDetails.to_terminal}`
        : finalDetails.to_airport)
      : '';
    if (fDisp && tDisp) {
      resolvedTitle = `${finalDetails.airline ? finalDetails.airline + ' ' : ''}${finalDetails.flight_no || resolvedCode} · ${fDisp}→${tDisp}`;
    }
    const flightSub = [
      finalDetails.event_date_label,
      (finalDetails.depart_time && finalDetails.arrive_time)
        ? `${finalDetails.depart_time}-${finalDetails.arrive_time}`
        : (finalDetails.depart_time ? `${finalDetails.depart_time}起飞` : ''),
      finalDetails.duration,
      finalDetails.boarding_gate ? `登机口 ${finalDetails.boarding_gate}` : '',
      finalDetails.boarding_time ? `登机 ${finalDetails.boarding_time}` : '',
      finalDetails.checkin_counter ? `柜台 ${finalDetails.checkin_counter}` : '',
      finalDetails.seat ? `座位 ${finalDetails.seat}` : '',
      finalDetails.booking_ref ? `预订号 ${finalDetails.booking_ref}` : '',
      finalDetails.passenger ? `出行人 ${finalDetails.passenger}` : ''
    ].filter(Boolean);
    if (flightSub.length) resolvedSubtitle = cleanStr(flightSub.join(' · '), 120);
  } else if (local.kind === 'train') {
    if (finalDetails.from_station && finalDetails.to_station) {
      resolvedTitle = `${finalDetails.train_no || resolvedCode} · ${finalDetails.from_station}→${finalDetails.to_station}`;
    }
    if (finalDetails.check_in_gate) {
      resolvedCode = `检票 ${finalDetails.check_in_gate}`;
      resolvedBadge = `检票口 ${finalDetails.check_in_gate}`;
    }
    const trainSub = [
      finalDetails.event_date_label,
      (finalDetails.depart_time && finalDetails.arrive_time)
        ? `${finalDetails.depart_time}-${finalDetails.arrive_time}`
        : (finalDetails.depart_time ? `${finalDetails.depart_time}发` : ''),
      finalDetails.duration,
      finalDetails.check_in_gate ? `检票口 ${finalDetails.check_in_gate}` : '',
      finalDetails.platform_track,
      finalDetails.waiting_room,
      finalDetails.carriage && finalDetails.seat ? `${finalDetails.carriage} ${finalDetails.seat}` : (finalDetails.carriage || finalDetails.seat),
      finalDetails.seat_class,
      finalDetails.passenger ? `乘车人 ${finalDetails.passenger}` : ''
    ].filter(Boolean);
    if (trainSub.length) resolvedSubtitle = cleanStr(trainSub.join(' · '), 120);
  } else if (local.kind === 'food') {
    if (finalDetails.brand && finalDetails.store_name && !finalDetails.brand.includes(finalDetails.store_name)) {
      resolvedTitle = `${finalDetails.brand.replace(/\(.*\)/, '').trim()}(${finalDetails.store_name})`;
    } else if (finalDetails.store_name && !isMeaningfulField(resolvedTitle)) {
      resolvedTitle = finalDetails.store_name;
    }
    if (finalDetails.pickup_code) resolvedCode = finalDetails.pickup_code;
    const foodSub = [
      finalDetails.estimated_pickup_time ? `预计 ${finalDetails.estimated_pickup_time} 可取` : '',
      finalDetails.items,
      finalDetails.pickup_spot,
      finalDetails.cups_ahead !== null && finalDetails.cups_ahead !== undefined ? `前方 ${finalDetails.cups_ahead} 杯` : ''
    ].filter(Boolean);
    if (foodSub.length) resolvedSubtitle = cleanStr(foodSub.join(' · '), 120);
    if (finalDetails.estimated_pickup_time && finalDetails.food_status !== 'ready') {
      resolvedBadge = `${finalDetails.estimated_pickup_time}可取`;
    }
  } else if (local.kind === 'queue') {
    if (isMeaningfulField(finalDetails.restaurant)) resolvedTitle = finalDetails.restaurant;
    if (finalDetails.queue_no) resolvedCode = finalDetails.queue_no;
    const qSub = [
      finalDetails.table_type,
      finalDetails.tables_ahead !== null && finalDetails.tables_ahead !== undefined ? `前方 ${finalDetails.tables_ahead} 桌` : '',
      finalDetails.current_calling_no ? `当前叫号 ${finalDetails.current_calling_no}` : '',
      finalDetails.wait_minutes !== null && finalDetails.wait_minutes !== undefined ? `约 ${finalDetails.wait_minutes} 分钟` : '',
      finalDetails.location
    ].filter(Boolean);
    if (qSub.length) resolvedSubtitle = cleanStr(qSub.join(' · '), 120);
  } else if (local.kind === 'parcel' && resolvedTitle === finalDetails.station_name && (!resolvedSubtitle || resolvedSubtitle === resolvedTitle)) {
    resolvedSubtitle = cleanStr([finalDetails.location, finalDetails.cabinet_info, finalDetails.courier].filter(Boolean).join(' · '), 120);
  }

  const resolvedSourceApp = local.source_app || normalized.source_app || finalDetails.platform || '';

  let dedupeKey = local.dedupe_key || normalized.dedupe_key;
  if (local.kind === 'train' && finalDetails.train_no && finalDetails.event_date) {
    dedupeKey = `train:${finalDetails.train_no}:${finalDetails.event_date}`;
  } else if (local.kind === 'flight' && finalDetails.flight_no && finalDetails.event_date) {
    dedupeKey = `flight:${finalDetails.flight_no}:${finalDetails.event_date}`;
  } else if (local.kind === 'parcel' && String(dedupeKey).endsWith(':station')) {
    const st = finalDetails.station_name && finalDetails.station_name !== '快递驿站'
      ? finalDetails.station_name
      : (finalDetails.courier || resolvedTitle);
    dedupeKey = `parcel:${resolvedCode.toUpperCase()}:${st || 'station'}`;
  } else if (local.kind === 'queue' && String(dedupeKey).includes('queue:餐厅排队:')) {
    dedupeKey = `queue:${finalDetails.restaurant || resolvedTitle}:${finalDetails.queue_no || 'active'}`;
  }

  const preferLocalTiming = !preferAiTiming && Boolean(local.has_explicit_date !== false && local.event_time);
  const resolvedEventTime = preferAiTiming
    ? normalized.event_time
    : (preferLocalTiming ? local.event_time : (normalized.event_time || local.event_time || null));
  const resolvedEndTime = preferAiTiming
    ? (normalized.end_time || local.end_time || null)
    : (preferLocalTiming ? (local.end_time || normalized.end_time || null) : (normalized.end_time || local.end_time || null));
  const resolvedExpiresAt = preferAiTiming
    ? (normalized.expires_at || local.expires_at || null)
    : (preferLocalTiming ? (local.expires_at || normalized.expires_at || null) : (normalized.expires_at || local.expires_at || null));

  return {
    ...local,
    ...normalized,
    title: cleanStr(resolvedTitle, 64),
    subtitle: resolvedSubtitle,
    primary_code: cleanStr(resolvedCode, 32),
    badge_text: cleanStr(resolvedBadge, 32),
    event_time: resolvedEventTime,
    end_time: resolvedEndTime,
    expires_at: resolvedExpiresAt,
    has_explicit_date: Boolean(local.has_explicit_date || normalized.has_explicit_date),
    date_ambiguous: false,
    details: finalDetails,
    source_app: cleanStr(resolvedSourceApp, 40),
    dedupe_key: dedupeKey,
    needs_ai: false
  };
}

async function parseLiveCardSmart(rawText, options = {}) {
  if (disposition(rawText)) return null;
  const local = parseLiveCardText(rawText, options);
  if (local && local.confidence >= 0.75 && !local.needs_ai && !options.force_ai) {
    return local;
  }
  if ((isTestEnv() && !options.callAI) || options.no_ai) {
    return local;
  }
  try {
    const ai = await callDeepSeekLiveCard(rawText, options);
    const normalized = normalizeAiCard(ai, rawText, options);
    if (!normalized) return local;
    if (local && normalized.kind === local.kind) {
      return mergeLocalAndAiCard(local, normalized);
    }
    return normalized;
  } catch (_) {
    return local;
  }
}

// =========================================================
// H5 排队页面实时桌数提取（仅抽取真实出现的数字）
// =========================================================
function parseQueueHtmlSnapshot(html) {
  const raw = String(html || '');
  if (!raw.trim()) {
    return { ok: false, reason: '页面返回为空' };
  }
  const text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/(已叫号|请就餐|请立即前往就餐|到号啦)/.test(text)) {
    return {
      ok: true,
      tables_ahead: 0,
      wait_minutes: 0,
      queue_status: 'calling',
      badge_text: '请就餐',
      urgent: true
    };
  }

  const tablesMatch = text.match(/(?:前方|前面|前面还有|前方还有|还需等待|前面等待)\s*(\d{1,3})\s*桌/);
  if (!tablesMatch) {
    return {
      ok: false,
      reason: '未在公开页面提取到实时桌数（可能需登录后查看）'
    };
  }

  const tablesAhead = Number(tablesMatch[1]);
  const waitMatch = text.match(/(?:预计等待|预计还需|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;
  const urgent = tablesAhead <= 3;

  return {
    ok: true,
    tables_ahead: tablesAhead,
    wait_minutes: waitMinutes,
    queue_status: urgent ? 'near' : 'waiting',
    badge_text: `前方 ${tablesAhead} 桌`,
    urgent
  };
}

function isZeroYuanPayment(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return false;
  const zeroPayRe = /(?:实付|合计|小计|实付款|实际支付|合计实付|实付金额|支付金额|已支付|付款金额|应付金额|需付)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*0+(?:\.0{1,2})?(?=\s|$|元|块|[^\d.])|(?:团购抵扣|券抵扣|优惠券抵扣|免单|0元购|全额抵扣|积分全额抵扣)[\s\S]{0,24}(?:[¥￥]\s*0+(?:\.0{1,2})?|0+(?:\.0{1,2})?\s*元)/i;
  if (!zeroPayRe.test(text) && !/(?:^|\s)0兑换(?:\s|$)/.test(text)) return false;
  const positiveActualPayRe = /(?:实付|实付款|实际支付|已支付|支付金额|扣款金额|已扣款)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*(?!0+(?:\.0{1,2})?(?:\s|$|元|块|[^\d.]))\d+(?:,\d{3})*(?:\.\d{1,2})?(?![\d.折%积分里程])/i;
  return !positiveActualPayRe.test(text);
}

function isCodeLikeAmount(amount, cardHint = null) {
  if (amount == null || amount === '' || !cardHint) return false;
  const numVal = Number(String(amount).replace(/,/g, ''));
  if (!Number.isFinite(numVal) || numVal <= 0) return false;
  const d = cardHint.details || {};
  const rawTokens = [
    cardHint.primary_code, d.pickup_code, d.queue_no, d.cups_ahead, d.tables_ahead,
    d.carriage, d.seat, d.train_no, d.flight_no, d.check_in_gate, d.platform_track,
    d.hall, d.current_calling_no, d.booking_ref, d.order_no, d.waybill_no
  ]
    .filter(v => v !== undefined && v !== null && v !== '')
    .map(v => String(v).trim());
  for (const tok of rawTokens) {
    const digitsOnly = tok.replace(/[^0-9]/g, '');
    if (digitsOnly && Number(digitsOnly) === numVal) return true;
  }
  return false;
}

function hasPaymentEvidence(rawText, cardHint = null) {
  const text = String(rawText || '').trim();
  if (!text || isZeroYuanPayment(text)) return false;

  const nonSettlementPrefixRe = /(?:原价|优惠|立减|满减|抵扣|减免|余额|券后|省了|补贴|已省|立省|满\d+减|积分|里程|取餐码|取茶码|取杯码|取件码|核销码|取票码|排号|排队号)\s*[：:\s]*$/;

  const labelThenAmount = /(?:实付|实付款|实际支付|合计实付|实付金额|已支付|付款成功|支付成功|支付金额|已扣款?|扣款金额|Paid|Total\s*Paid)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|US\$|\$)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.])/gi;
  for (const m of text.matchAll(labelThenAmount)) {
    const suffix = text.slice(m.index + m[0].length, m.index + m[0].length + 6);
    if (/^(?:%|积分|里程|期|倍)/i.test(suffix)) continue;
    let rawAmt = m[1];
    if (/^折/.test(suffix)) {
      const split = splitGluedDiscountToken(rawAmt);
      if (!split.amount) continue;
      rawAmt = split.amount;
    }
    const numVal = Number(String(rawAmt || '').replace(/,/g, ''));
    if (Number.isFinite(numVal) && numVal > 0 && !isCodeLikeAmount(numVal, cardHint)) {
      return true;
    }
  }

  const settlementVerb = /(?:支付成功|付款成功|已支付|实付|实付款|扣款成功|已扣款|交易成功|Paid)/i;
  if (settlementVerb.test(text)) {
    const currencyAmtRe = /(?:[¥￥]|CNY|RMB|\bRM\b|MYR|SGD|S\$|US\$)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.])\s*元?/gi;
    for (const m of text.matchAll(currencyAmtRe)) {
      const prefix = text.slice(Math.max(0, m.index - 20), m.index);
      if (nonSettlementPrefixRe.test(prefix)) continue;
      const suffix = text.slice(m.index + m[0].length, m.index + m[0].length + 6);
      if (/^(?:%|积分|里程|期|倍)/i.test(suffix)) continue;
      let rawAmt = m[1];
      if (/^折/.test(suffix)) {
        const split = splitGluedDiscountToken(rawAmt);
        if (!split.amount) continue;
        rawAmt = split.amount;
      }
      const numVal = Number(String(rawAmt || '').replace(/,/g, ''));
      if (Number.isFinite(numVal) && numVal > 0 && !isCodeLikeAmount(numVal, cardHint)) return true;
    }
  }

  const minusCurrencyRe = /(?:^|\n)\s*[-−]\s*(?:(?:[¥￥]|RM|S\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)|(\d+(?:,\d{3})*\.\d{2}))\s*(?:元)?(?=\n|$)/g;
  for (const m of text.matchAll(minusCurrencyRe)) {
    const numVal = Number(String(m[1] || m[2] || '').replace(/,/g, ''));
    if (Number.isFinite(numVal) && numVal > 0) return true;
  }

  return false;
}

module.exports = {
  CARD_KINDS,
  CARD_FIELD_SCHEMA,
  KIND_META,
  VOUCHER_META,
  STATUS_COLOR_TOKENS,
  splitGluedDiscountToken,
  extractUrls,
  stripOrderDateClauses,
  normalizeDateFromText,
  selectBestTravelDate,
  formatShortDateCn,
  stripLeadingStatusBarLines,
  sanitizeCardDetails,
  computeFieldCompleteness,
  detectParcelPlatform,
  detectQueuePlatform,
  detectFlightPlatform,
  detectTicketPlatform,
  parseLiveCardText,
  parseLiveCardSmart,
  normalizeAiCard,
  mergeLocalAndAiCard,
  parseQueueHtmlSnapshot,
  isZeroYuanPayment,
  isCodeLikeAmount,
  hasPaymentEvidence
};
