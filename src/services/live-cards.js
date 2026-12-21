'use strict';
const {disposition,orderRef,parcelRows}=require('./live-card-policy');
const {
  parseSupplementalFragment,
  hasExplicitDateInText,
  matchActiveCard,
  mergeCardState,
  buildRebuiltFields
} = require('./live-card-fusion');
const {
  fetchAeroDataBoxFlightStatus,
  shouldSkipRefreshCooldown,
  markFlightRefreshed
} = require('./flight-live-sync');

const { randomUUID, createHash } = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { isTestEnv } = require('./finance-parser');
const {
  CARD_KINDS,
  KIND_META,
  VOUCHER_META,
  STATUS_COLOR_TOKENS,
  extractUrls,
  normalizeDateFromText,
  sanitizeCardDetails,
  parseLiveCardSmart,
  parseQueueHtmlSnapshot
} = require('./live-cards-parser');

const DEFAULT_BRAND_LINKS = [
  { brand_key: 'dianping', display_name: '大众点评', kind: 'queue', link_type: 'app_scheme', target_url: 'dianping://', keywords: '大众点评,点评,点评团购,点评核销,排队,等位,美味不用等' },
  { brand_key: 'meituan', display_name: '美团', kind: 'food', link_type: 'app_scheme', target_url: 'imeituan://', keywords: '美团,美团团购,美团核销,美团外卖' },
  { brand_key: 'douyin', display_name: '抖音', kind: 'ticket', link_type: 'app_scheme', target_url: 'snssdk1128://', keywords: '抖音,抖音团购,抖音生活服务,抖音核销,douyin' },
  { brand_key: 'xiaohongshu', display_name: '小红书', kind: 'ticket', link_type: 'app_scheme', target_url: 'xhsdiscover://', keywords: '小红书,红书,薯店,xhs' },
  { brand_key: 'ctrip', display_name: '携程旅行', kind: 'flight', link_type: 'app_scheme', target_url: 'CtripWireless://', keywords: '携程,携程旅行,ctrip,trip.com' },
  { brand_key: 'fliggy', display_name: '飞猪旅行', kind: 'flight', link_type: 'app_scheme', target_url: 'fliggy://', keywords: '飞猪,fliggy' },
  { brand_key: '12306', display_name: '铁路12306', kind: 'train', link_type: 'app_scheme', target_url: 'cn.12306://', keywords: '12306,铁路12306,铁路,高铁,动车,火车' },
  { brand_key: 'didi', display_name: '滴滴出行', kind: 'any', link_type: 'app_scheme', target_url: 'diditaxi://', keywords: '滴滴,滴滴出行,滴滴打车,didi' },
  { brand_key: 'taobao', display_name: '淘宝', kind: 'parcel', link_type: 'app_scheme', target_url: 'taobao://', keywords: '淘宝,天猫,淘鲜达,taobao' },
  { brand_key: 'xianyu', display_name: '闲鱼', kind: 'parcel', link_type: 'app_scheme', target_url: 'fleamarket://', keywords: '闲鱼,咸鱼,xianyu,fleamarket' },
  { brand_key: 'cainiao', display_name: '菜鸟', kind: 'parcel', link_type: 'app_scheme', target_url: 'cainiao://', keywords: '菜鸟,菜鸟驿站,裹裹' },
  { brand_key: 'sf', display_name: '顺丰速运', kind: 'parcel', link_type: 'app_scheme', target_url: 'sfexpress://', keywords: '顺丰,丰巢' },
  { brand_key: 'jd', display_name: '京东', kind: 'parcel', link_type: 'app_scheme', target_url: 'openapp.jdmobile://', keywords: '京东,京东快递,京东到家,jd' },
  { brand_key: 'pdd', display_name: '拼多多', kind: 'parcel', link_type: 'app_scheme', target_url: 'pinduoduo://', keywords: '拼多多,pdd,多多买菜' },
  { brand_key: 'umetrip', display_name: '航旅纵横', kind: 'flight', link_type: 'app_scheme', target_url: 'umetrip://', keywords: '航旅纵横,航班,机场,登机' },
  { brand_key: 'taopiaopiao', display_name: '淘票票', kind: 'ticket', link_type: 'app_scheme', target_url: 'taopiaopiao://', keywords: '淘票票,电影' },
  { brand_key: 'maoyan', display_name: '猫眼电影', kind: 'ticket', link_type: 'app_scheme', target_url: 'meituanmovie://', keywords: '猫眼,演出,影城' },
  { brand_key: 'amap', display_name: '高德地图', kind: 'any', link_type: 'app_scheme', target_url: 'iosamap://', keywords: '高德,高德地图,高德打车,导航' },
  { brand_key: 'grab', display_name: 'Grab', kind: 'any', link_type: 'app_scheme', target_url: 'grab://', keywords: 'grab' },
  { brand_key: 'alipay', display_name: '支付宝', kind: 'any', link_type: 'app_scheme', target_url: 'alipays://', keywords: '支付宝,蚂蚁' },
  { brand_key: 'wechat', display_name: '微信', kind: 'any', link_type: 'app_scheme', target_url: 'weixin://', keywords: '微信,小程序' },
  { brand_key: 'eleme', display_name: '饿了么', kind: 'food', link_type: 'app_scheme', target_url: 'eleme://', keywords: '饿了么,eleme' },
  { brand_key: 'damai', display_name: '大麦', kind: 'ticket', link_type: 'app_scheme', target_url: 'damai://', keywords: '大麦,大麦网,damai' },
  { brand_key: 'qunar', display_name: '去哪儿旅行', kind: 'flight', link_type: 'app_scheme', target_url: 'qunariphone://', keywords: '去哪儿,去哪儿旅行,qunar' },
  { brand_key: 'variflight', display_name: '飞常准', kind: 'flight', link_type: 'app_scheme', target_url: 'variflight://', keywords: '飞常准,variflight' },
  { brand_key: 'luckin', display_name: '瑞幸咖啡', kind: 'food', link_type: 'app_scheme', target_url: 'luckincoffee://', keywords: '瑞幸,瑞幸咖啡,luckin' },
  { brand_key: 'mcdonalds', display_name: '麦当劳', kind: 'food', link_type: 'app_scheme', target_url: 'mcdonaldscn://', keywords: '麦当劳,金拱门,mcdonald,mcd' },
  { brand_key: 'kfc', display_name: '肯德基', kind: 'food', link_type: 'app_scheme', target_url: 'kfcapp://', keywords: '肯德基,kfc' },
  { brand_key: 'hema', display_name: '盒马', kind: 'food', link_type: 'app_scheme', target_url: 'wdkhema://', keywords: '盒马,盒马鲜生,hema' },
  { brand_key: 'dewu', display_name: '得物', kind: 'parcel', link_type: 'app_scheme', target_url: 'dewuapp://', keywords: '得物,得物app,poizon,dewu' },
  { brand_key: 'hellobike', display_name: '哈啰', kind: 'any', link_type: 'app_scheme', target_url: 'hellobike://', keywords: '哈啰,哈啰出行,哈啰单车,哈啰顺风车,hellobike' },
  { brand_key: 'baidumap', display_name: '百度地图', kind: 'any', link_type: 'app_scheme', target_url: 'baidumap://', keywords: '百度地图,baidumap' },
  { brand_key: 'applemaps', display_name: 'Apple地图', kind: 'any', link_type: 'app_scheme', target_url: 'maps://', keywords: '苹果地图,apple maps' },
  { brand_key: 'applewallet', display_name: 'Apple钱包', kind: 'ticket', link_type: 'app_scheme', target_url: 'shoebox://', keywords: 'apple wallet,苹果钱包,登机牌钱包' },
  { brand_key: 'shopee', display_name: 'Shopee', kind: 'parcel', link_type: 'app_scheme', target_url: 'shopeemy://', keywords: 'shopee,虾皮' },
  { brand_key: 'lazada', display_name: 'Lazada', kind: 'parcel', link_type: 'app_scheme', target_url: 'lazada://', keywords: 'lazada,来赞达' },
  { brand_key: 'foodpanda', display_name: 'Foodpanda', kind: 'food', link_type: 'app_scheme', target_url: 'foodpanda://', keywords: 'foodpanda,空腹熊猫' },
  { brand_key: 'klook', display_name: 'Klook客路', kind: 'ticket', link_type: 'app_scheme', target_url: 'klook://', keywords: 'klook,客路' },
  { brand_key: 'tng', display_name: 'TNG电子钱包', kind: 'any', link_type: 'app_scheme', target_url: 'tngdwallet://', keywords: "tng,touch n go,touch 'n go,touchngo,tngd,一触即通" }
];

function inferDeepLinkLabel(url, kind = '') {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return '';
  const pairs = [
    ['snssdk1128:', '打开抖音'],
    ['dianping:', '打开大众点评'],
    ['imeituan:', '打开美团'],
    ['cn.12306:', '打开12306'],
    ['ctripwireless:', '打开携程'],
    ['ctrip:', '打开携程'],
    ['diditaxi:', '打开滴滴'],
    ['taobao:', '打开淘宝'],
    ['fleamarket:', '打开闲鱼'],
    ['xhsdiscover:', '打开小红书'],
    ['iosamap:', '打开高德地图'],
    ['openapp.jdmobile:', '打开京东'],
    ['pinduoduo:', '打开拼多多'],
    ['cainiao:', '打开菜鸟'],
    ['sfexpress:', '打开顺丰'],
    ['fliggy:', '打开飞猪'],
    ['umetrip:', '打开航旅纵横'],
    ['taopiaopiao:', '打开淘票票'],
    ['meituanmovie:', '打开猫眼'],
    ['grab:', '打开Grab'],
    ['alipays:', '打开支付宝'],
    ['eleme:', '打开饿了么'],
    ['damai:', '打开大麦'],
    ['qunariphone:', '打开去哪儿'],
    ['variflight:', '打开飞常准'],
    ['luckincoffee:', '打开瑞幸咖啡'],
    ['mcdonaldscn:', '打开麦当劳'],
    ['kfcapp:', '打开肯德基'],
    ['wdkhema:', '打开盒马'],
    ['dewuapp:', '打开得物'],
    ['hellobike:', '打开哈啰'],
    ['baidumap:', '打开百度地图'],
    ['maps:', '打开Apple地图'],
    ['shoebox:', '打开Apple钱包'],
    ['shopeemy:', '打开Shopee'],
    ['shopee:', '打开Shopee'],
    ['lazada:', '打开Lazada'],
    ['foodpanda:', '打开Foodpanda'],
    ['klook:', '打开Klook'],
    ['tngdwallet:', '打开TNG']
  ];
  for (const [prefix, label] of pairs) {
    if (s.startsWith(prefix)) return label;
  }
  if (s.startsWith('#小程序://') || s.startsWith('weixin://dl/business') || s.includes('wxaurl.cn')) return '打开微信小程序';
  if (s.startsWith('weixin:')) return '打开微信';
  if (s.startsWith('http:') || s.startsWith('https:')) return kind === 'queue' ? '打开排队页' : '打开原页';
  return '打开原App';
}

function buildAmapNavLink(kind, details = {}) {
  let loc = '';
  let navLabel = '';
  if (kind === 'parcel') {
    loc = details.location || (details.station_name && details.station_name !== '快递驿站' ? details.station_name : '');
  } else if (kind === 'food') {
    loc = (details.brand && details.brand !== '餐饮取餐') ? details.brand : '';
  } else if (kind === 'queue') {
    const rest = (details.restaurant && details.restaurant !== '餐厅排队') ? String(details.restaurant).trim() : '';
    const qLoc = String(details.location || '').trim();
    loc = (rest && qLoc && !qLoc.includes(rest)) ? `${rest} ${qLoc}` : (qLoc || rest);
    navLabel = rest || qLoc;
  } else if (kind === 'ticket') {
    loc = details.venue || '';
  } else if (kind === 'train') {
    const st = String(details.from_station || '').trim();
    loc = st ? (st.endsWith('站') ? st : `${st}站`) : '';
  } else if (kind === 'flight') {
    const term = details.from_terminal && !String(details.from_airport || '').endsWith(details.from_terminal)
      ? ` ${details.from_terminal}`
      : '';
    loc = details.from_airport ? `${details.from_airport}${term}` : '';
  }
  loc = String(loc || '').trim();
  if (!loc) return { nav_link: '', nav_label: '' };
  return {
    nav_link: `iosamap://poi?sourceApplication=atom&name=${encodeURIComponent(loc)}`,
    nav_label: String(navLabel || loc).trim()
  };
}

function getZonedToday(now = new Date(), tz = process.env.ATOM_TIMEZONE || 'Asia/Shanghai') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
}

function getZonedWeekday(now = new Date(), tz = process.env.ATOM_TIMEZONE || 'Asia/Shanghai') {
  const short = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(now);
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[short] ?? now.getDay();
}

function getZonedHHMM(isoStr, tz = process.env.ATOM_TIMEZONE || 'Asia/Shanghai') {
  const d = new Date(isoStr);
  if (Number.isNaN(d.valueOf())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const h = parts.find(p => p.type === 'hour')?.value || '00';
  const m = parts.find(p => p.type === 'minute')?.value || '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

function isSafePublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  const host = (parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '0.0.0.0' || host === '::1' || host === '::') {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a >= 224) return false;
  }
  if (/^(?:fe80:|fc|fd|::ffff:(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.))/i.test(host)) {
    return false;
  }
  return true;
}

function formatCompactCode(raw, maxLen = 6) {
  return String(raw || '').replace(/\s+/g, '').trim().slice(0, maxLen);
}

function formatCompactSeat(carriage, seat) {
  const s = String(seat || '').replace(/\s+/g, '').toUpperCase();
  const carNum = String(carriage || '').match(/(\d{1,2})/)?.[1];
  if (carNum && s) {
    const cShort = `${Number(carNum)}车${s.replace(/^0+(?=\d)/, '')}`;
    return cShort.length <= 6 ? cShort : s.slice(0, 6);
  }
  return s ? s.slice(0, 6) : '';
}

function formatCompactGate(prefix, gate) {
  const g = String(gate || '').replace(/\s+/g, '').toUpperCase();
  if (!g) return '';
  const combined = `${prefix}${g}`;
  if (combined.length <= 5) return combined;
  const primary = g.split(/[,/，]/)[0];
  return (`${prefix}${primary}`).slice(0, 5);
}

function formatCapturedAtLabel(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const hm = new Intl.DateTimeFormat('en-GB', {
    timeZone: process.env.ATOM_TIMEZONE || 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(ms));
  return `截于 ${hm}`;
}

function shiftIsoMinutes(iso, deltaMinutes) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + deltaMinutes * 60000).toISOString();
}

function subtractMinutesHHMM(hhmm, deltaMinutes) {
  const m = String(hhmm || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return '';
  const total = Number(m[1]) * 60 + Number(m[2]) - Number(deltaMinutes || 0);
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const min = String(wrapped % 60).padStart(2, '0');
  return `${h}:${min}`;
}

const INTL_AIRPORT_RE = /(?:新加坡|樟宜|吉隆坡|KLIA|槟城|亚庇|古晋|新山|香港|澳门|台北|高雄|东京|羽田|成田|大阪|首尔|仁川|曼谷|普吉|清迈|河内|胡志明|雅加达|巴厘|马尼拉|悉尼|墨尔本|伦敦|迪拜|多哈|巴黎|法兰克福|阿姆斯特丹|旧金山|洛杉矶|纽约|温哥华|多伦多|奥克兰|\b(?:SIN|KUL|PEN|HKG|MFM|TPE|NRT|HND|KIX|ICN|BKK|SYD|MEL|LHR|DXB|LAX|SFO|JFK)\b)/i;

function isInternationalFlight(details = {}) {
  return INTL_AIRPORT_RE.test(`${details.from_airport || ''} ${details.to_airport || ''}`);
}

function resolveTravelCutoffTime(kind, details = {}) {
  const explicit = String(details.checkin_cutoff_time || '').trim();
  if (/^([01]?\d|2[0-3]):([0-5]\d)$/.test(explicit)) {
    return { time: explicit.padStart(5, '0'), estimated: false };
  }
  const dep = String(details.depart_time || '').trim();
  if (!dep) return { time: '', estimated: false };
  if (kind === 'flight') {
    const delta = isInternationalFlight(details) ? 50 : 40;
    return { time: subtractMinutesHHMM(dep, delta), estimated: true };
  }
  if (kind === 'train') {
    return { time: subtractMinutesHHMM(dep, 5), estimated: true };
  }
  return { time: '', estimated: false };
}

function computeCardPriority(card, now = new Date()) {
  const details = typeof card.details === 'object' && card.details ? card.details : {};
  const isVoucher = card.kind === 'ticket' && details.subtype === 'voucher';
  const meta = isVoucher ? VOUCHER_META : (KIND_META[card.kind] || KIND_META.parcel);
  const nowMs = now.getTime();
  const todayStr = getZonedToday(now);
  const eventMs = card.event_time ? Date.parse(card.event_time) : NaN;
  const endMs = card.end_time ? Date.parse(card.end_time) : NaN;
  const minutesToEvent = Number.isFinite(eventMs) ? Math.round((eventMs - nowMs) / 60000) : null;
  const minutesToEnd = Number.isFinite(endMs) ? Math.round((endMs - nowMs) / 60000) : null;

  let priorityScore = 300;
  let tier = 'P3';
  let urgent = Boolean(card.urgent);
  let stateLabel = card.badge_text || meta.short;
  let countdownTarget = card.event_time || null;
  let phase = 'default';
  let countdownMode = 'none';
  let compactTrailingText = formatCompactCode(card.primary_code || meta.short);
  let nextPhaseAt = null;
  let staleTrailingText = '';
  let hideOnIsland = false;
  const dataMode = ['train', 'flight', 'ticket', 'medicine'].includes(card.kind) ? 'timeline' : 'snapshot';
  const refreshable = false;
  const capturedAtLabel = card.kind === 'food'
    ? formatCapturedAtLabel(card.updated_at || card.created_at)
    : '';

  if (card.kind === 'medicine') {
    const doseCompact = formatCompactCode(details.dosage ? `服${details.dosage}` : '该吃药', 6);
    if (minutesToEvent !== null && minutesToEvent <= 30 && minutesToEvent >= -720) {
      tier = 'P0';
      priorityScore = 980 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = minutesToEvent < 0 ? '超时未服' : '该服药了';
      phase = minutesToEvent < 0 ? 'overdue' : 'due';
      countdownMode = minutesToEvent < 0 ? 'none' : 'minutes_only';
      compactTrailingText = minutesToEvent < 0 ? formatCompactCode(`超${Math.abs(minutesToEvent)}m`) : doseCompact;
      nextPhaseAt = minutesToEvent >= 0 ? card.event_time : null;
      staleTrailingText = minutesToEvent >= 0 ? '已超时' : '';
      hideOnIsland = nowMs < eventMs;
    } else if (minutesToEvent === null) {
      tier = 'P0';
      priorityScore = 960;
      urgent = true;
      stateLabel = '待服药';
      phase = 'due';
      countdownMode = 'none';
      compactTrailingText = doseCompact;
    } else {
      tier = 'P3';
      priorityScore = 420;
      stateLabel = details.schedule_time ? `${details.schedule_time} 服药` : '今日用药';
      phase = 'upcoming';
      countdownMode = 'none';
      compactTrailingText = formatCompactCode(details.schedule_time || card.primary_code || '用药');
      nextPhaseAt = minutesToEvent > 30 ? shiftIsoMinutes(card.event_time, -30) : null;
      staleTrailingText = doseCompact;
      hideOnIsland = true;
    }
  } else if (card.kind === 'queue') {
    // 餐厅排队模块已下线，兼容历史库记录但不进入灵动岛
    hideOnIsland = true;
    phase = 'retired';
    countdownMode = 'none';
    compactTrailingText = formatCompactCode(details.queue_no || card.primary_code || '已下线');
    stateLabel = '已下线';
  } else if (card.kind === 'food') {
    const cups = details.cups_ahead;
    const rawFoodCode = String(details.pickup_code || card.primary_code || '').trim();
    const foodCompact = rawFoodCode ? formatCompactCode(/^\d+$/.test(rawFoodCode) ? `取${rawFoodCode}` : rawFoodCode) : '取餐';
    compactTrailingText = foodCompact;
    countdownMode = 'none';
    if (details.food_status === 'ready') {
      tier = 'P0';
      priorityScore = 950;
      urgent = true;
      stateLabel = '请取餐';
      phase = 'ready';
    } else if (typeof cups === 'number' && cups <= 2) {
      tier = 'P0';
      priorityScore = 910 - cups;
      urgent = true;
      stateLabel = `前方 ${cups} 杯`;
      phase = 'active_code';
    } else {
      tier = 'P1';
      priorityScore = 810;
      stateLabel = typeof cups === 'number' ? `前方 ${cups} 杯` : (card.badge_text || '制作中');
      phase = 'active_code';
    }
  } else if (isVoucher) {
    countdownMode = 'date_only';
    const voucherExpMs = details.valid_until ? Date.parse(`${details.valid_until}T23:59:59+08:00`) : NaN;
    const voucherDaysLeft = Number.isFinite(voucherExpMs) ? Math.ceil((voucherExpMs - nowMs) / 86400000) : null;
    const isVoucherExpiringSoon = voucherDaysLeft !== null && voucherDaysLeft >= 0 && voucherDaysLeft <= 3;
    if (minutesToEvent !== null && minutesToEvent <= 90 && minutesToEvent >= -30) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '即将去核销';
      phase = 'expiring_today';
      compactTrailingText = formatCompactCode(details.pickup_code || card.primary_code || '核销');
      hideOnIsland = false;
    } else if (minutesToEvent !== null && minutesToEvent > 90) {
      tier = 'P3';
      priorityScore = 440 - Math.min(200, Math.floor(minutesToEvent / 60));
      stateLabel = details.planned_date ? `已排 ${details.planned_date.slice(5)}` : (card.badge_text || '待核销');
      phase = 'valid';
      compactTrailingText = formatCompactCode(details.planned_date ? details.planned_date.slice(5) : (card.primary_code || '待核销'));
      hideOnIsland = !isVoucherExpiringSoon;
    } else if (details.valid_until) {
      const expMs = voucherExpMs;
      const daysLeft = voucherDaysLeft !== null ? voucherDaysLeft : 99;
      if (daysLeft < 0) {
        tier = 'P3';
        priorityScore = 260;
        urgent = false;
        stateLabel = '已过期';
        phase = 'expired';
        compactTrailingText = '已过期';
        hideOnIsland = true;
      } else if (daysLeft <= 1) {
        tier = 'P0';
        priorityScore = 935;
        urgent = true;
        stateLabel = daysLeft <= 0 ? '今日到期' : '明天到期';
        phase = 'expiring_today';
        compactTrailingText = daysLeft <= 0 ? '今到期' : '明到期';
        hideOnIsland = false;
      } else if (daysLeft <= 3) {
        tier = 'P1';
        priorityScore = 820;
        urgent = true;
        stateLabel = `剩 ${daysLeft} 天到期`;
        phase = 'expiring_soon';
        compactTrailingText = `剩${daysLeft}天`;
        hideOnIsland = false;
      } else {
        tier = 'P3';
        priorityScore = 360;
        stateLabel = `至 ${details.valid_until.slice(5)}`;
        phase = 'valid';
        compactTrailingText = `剩${daysLeft}天`;
        hideOnIsland = true;
      }
    } else {
      tier = 'P3';
      priorityScore = 350;
      stateLabel = card.badge_text || '待核销';
      phase = 'valid';
      compactTrailingText = formatCompactCode(card.primary_code || '待核销');
      hideOnIsland = true;
    }
  } else if (card.kind === 'train') {
    const gate = details.check_in_gate || '';
    const compactSeat = formatCompactSeat(details.carriage, details.seat);
    const compactGate = formatCompactGate('检', gate);
    const trainDateStr = Number.isFinite(eventMs)
      ? getZonedToday(new Date(eventMs))
      : (/^\d{4}-\d{2}-\d{2}$/.test(String(details.depart_date || '').trim()) ? String(details.depart_date).trim() : '');
    if (trainDateStr && trainDateStr > todayStr && (minutesToEvent === null || minutesToEvent > 90)) {
      hideOnIsland = true;
    }
    if (minutesToEvent !== null && minutesToEvent > 90) {
      tier = minutesToEvent <= 24 * 60 ? 'P3' : 'P3';
      priorityScore = minutesToEvent <= 24 * 60 ? 440 - Math.min(200, Math.floor(minutesToEvent / 10)) : 340;
      stateLabel = card.badge_text || meta.short;
      phase = 'upcoming';
      countdownMode = minutesToEvent > 360 ? 'date_only' : 'hm_no_seconds';
      compactTrailingText = formatCompactCode(details.depart_time || details.train_no || card.primary_code || meta.short);
      nextPhaseAt = shiftIsoMinutes(card.event_time, -90);
      staleTrailingText = compactGate || compactSeat || formatCompactCode(details.train_no);
    } else if (minutesToEvent !== null && minutesToEvent > 15 && minutesToEvent <= 90) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '即将检票';
      phase = 'checkin';
      countdownMode = 'minutes_only';
      compactTrailingText = compactGate || `${minutesToEvent}m`;
      nextPhaseAt = shiftIsoMinutes(card.event_time, -15);
      staleTrailingText = compactSeat || formatCompactCode(details.depart_time || details.train_no);
    } else if (minutesToEvent !== null && minutesToEvent >= 0 && minutesToEvent <= 15) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '检票上车';
      phase = 'boarding';
      countdownMode = 'minutes_only';
      compactTrailingText = compactSeat || compactGate || `${Math.max(1, minutesToEvent)}m`;
      nextPhaseAt = card.event_time;
      staleTrailingText = compactSeat || (details.arrive_time ? formatCompactCode(`${details.arrive_time}到`) : '乘车中');
    } else if (minutesToEvent !== null && minutesToEvent < 0 && minutesToEnd !== null && minutesToEnd > 0) {
      tier = 'P1';
      priorityScore = 780;
      urgent = false;
      stateLabel = '乘车中';
      phase = 'in_transit';
      countdownTarget = card.end_time;
      countdownMode = minutesToEnd > 60 ? 'hm_no_seconds' : 'minutes_only';
      compactTrailingText = compactSeat || (details.arrive_time ? formatCompactCode(`${details.arrive_time}到`) : '乘车中');
      nextPhaseAt = card.end_time;
      staleTrailingText = '已到站';
    } else if (minutesToEnd !== null && minutesToEnd <= 0) {
      tier = 'P3';
      priorityScore = 300;
      urgent = false;
      stateLabel = '已到达';
      phase = 'arrived';
      countdownMode = 'none';
      compactTrailingText = '已到站';
    } else if (minutesToEvent !== null && minutesToEvent >= -30) {
      tier = 'P0';
      priorityScore = 945;
      urgent = true;
      stateLabel = '即将检票';
      phase = 'boarding';
      countdownMode = 'none';
      compactTrailingText = compactSeat || compactGate || formatCompactCode(details.train_no || card.primary_code);
    } else {
      tier = 'P3';
      priorityScore = 340;
      stateLabel = card.badge_text || meta.short;
      phase = 'upcoming';
      countdownMode = 'none';
      compactTrailingText = formatCompactCode(details.depart_time || details.train_no || card.primary_code);
    }
  } else if (card.kind === 'flight') {
    const gate = details.boarding_gate || '';
    const compactGate = formatCompactGate('登', gate);
    const compactSeat = formatCompactCode(details.seat);
    const carousel = formatCompactCode(details.baggage_carousel ? `转盘${details.baggage_carousel}` : '', 6);
    if (minutesToEvent !== null && minutesToEvent > 24 * 60) {
      hideOnIsland = true;
    } else if (minutesToEvent === null && /^\d{4}-\d{2}-\d{2}$/.test(String(details.depart_date || '').trim())) {
      const depDayMs = Date.parse(`${String(details.depart_date).trim()}T00:00:00+08:00`);
      if (Number.isFinite(depDayMs) && (depDayMs - nowMs) > 24 * 3600 * 1000) {
        hideOnIsland = true;
      }
    }
    if (minutesToEvent !== null && minutesToEvent > 120) {
      tier = 'P3';
      priorityScore = minutesToEvent <= 24 * 60 ? 440 - Math.min(200, Math.floor(minutesToEvent / 10)) : 340;
      stateLabel = card.badge_text || meta.short;
      phase = 'upcoming';
      countdownMode = minutesToEvent > 360 ? 'date_only' : 'hm_no_seconds';
      compactTrailingText = formatCompactCode(details.depart_time || details.flight_no || card.primary_code);
      nextPhaseAt = shiftIsoMinutes(card.event_time, -120);
      staleTrailingText = compactGate || formatCompactCode(details.flight_no);
    } else if (minutesToEvent !== null && minutesToEvent > 25 && minutesToEvent <= 120) {
      tier = minutesToEvent <= 90 ? 'P0' : 'P1';
      priorityScore = minutesToEvent <= 90 ? 945 - Math.max(0, minutesToEvent) : 760;
      urgent = minutesToEvent <= 90 ? true : urgent;
      stateLabel = minutesToEvent <= 90 ? '即将登机' : (card.badge_text || '候机中');
      phase = 'boarding_gate';
      countdownMode = 'minutes_only';
      compactTrailingText = compactGate || formatCompactCode(details.flight_no || `${minutesToEvent}m`);
      nextPhaseAt = shiftIsoMinutes(card.event_time, -25);
      staleTrailingText = compactSeat || compactGate || formatCompactCode(details.flight_no);
    } else if (minutesToEvent !== null && minutesToEvent >= 0 && minutesToEvent <= 25) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '即将登机';
      phase = 'boarding_seat';
      countdownMode = 'minutes_only';
      compactTrailingText = compactSeat || compactGate || `${Math.max(1, minutesToEvent)}m`;
      nextPhaseAt = card.event_time;
      staleTrailingText = compactSeat || (details.arrive_time ? formatCompactCode(`${details.arrive_time}到`) : '飞行中');
    } else if (minutesToEvent !== null && minutesToEvent < 0 && minutesToEnd !== null && minutesToEnd > 0) {
      tier = 'P1';
      priorityScore = 760;
      urgent = false;
      stateLabel = '飞行中';
      phase = 'in_flight';
      countdownTarget = card.end_time;
      countdownMode = minutesToEnd > 60 ? 'hm_no_seconds' : 'minutes_only';
      compactTrailingText = compactSeat || (details.arrive_time ? formatCompactCode(`${details.arrive_time}到`) : '飞行中');
      nextPhaseAt = card.end_time;
      staleTrailingText = carousel || '已落地';
    } else if (minutesToEnd !== null && minutesToEnd <= 0) {
      tier = 'P3';
      priorityScore = 300;
      urgent = false;
      stateLabel = '已落地';
      phase = 'landed';
      countdownMode = 'none';
      compactTrailingText = carousel || '已落地';
    } else if (minutesToEvent !== null && minutesToEvent >= -30) {
      tier = 'P0';
      priorityScore = 945;
      urgent = true;
      stateLabel = '即将登机';
      phase = 'boarding_seat';
      countdownMode = 'none';
      compactTrailingText = compactSeat || compactGate || formatCompactCode(details.flight_no || card.primary_code);
    } else {
      tier = 'P3';
      priorityScore = 340;
      stateLabel = card.badge_text || meta.short;
      phase = 'upcoming';
      countdownMode = 'none';
      compactTrailingText = formatCompactCode(details.depart_time || details.flight_no || card.primary_code);
    }
  } else if (card.kind === 'ticket') {
    const showHallSeat = formatCompactCode(`${String(details.hall || '').replace(/号?厅/g, '厅')}${String(details.seat || '').replace(/排/g, '-').replace(/座/g, '')}`, 6);
    if (minutesToEvent !== null && minutesToEvent > 3 * 60) {
      hideOnIsland = true;
    } else if (minutesToEvent === null && /^\d{4}-\d{2}-\d{2}$/.test(String(details.event_date || '').trim()) && String(details.event_date).trim() > todayStr) {
      hideOnIsland = true;
    }
    if (minutesToEvent !== null && minutesToEvent > 60) {
      tier = minutesToEvent <= 90 ? 'P0' : 'P3';
      priorityScore = minutesToEvent <= 90 ? 945 - Math.max(0, minutesToEvent) : (minutesToEvent <= 24 * 60 ? 440 - Math.min(200, Math.floor(minutesToEvent / 10)) : 340);
      urgent = minutesToEvent <= 90 ? true : urgent;
      stateLabel = minutesToEvent <= 90 ? '即将开场' : (card.badge_text || meta.short);
      phase = 'upcoming';
      countdownMode = minutesToEvent > 360 ? 'date_only' : 'hm_no_seconds';
      compactTrailingText = formatCompactCode(details.start_time || card.primary_code || meta.short);
      nextPhaseAt = shiftIsoMinutes(card.event_time, -60);
      staleTrailingText = formatCompactCode(details.pickup_code || showHallSeat || details.start_time);
    } else if (minutesToEvent !== null && minutesToEvent > 15 && minutesToEvent <= 60) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '即将开场';
      phase = 'checkin';
      countdownMode = 'minutes_only';
      compactTrailingText = formatCompactCode(details.pickup_code || details.hall || `${minutesToEvent}m`);
      nextPhaseAt = shiftIsoMinutes(card.event_time, -15);
      staleTrailingText = showHallSeat || formatCompactCode(details.pickup_code || '入场');
    } else if (minutesToEvent !== null && minutesToEvent >= -10 && minutesToEvent <= 15) {
      tier = 'P0';
      priorityScore = 945 - Math.max(0, minutesToEvent);
      urgent = true;
      stateLabel = '即将开场';
      phase = 'seating';
      countdownMode = minutesToEvent >= 0 ? 'minutes_only' : 'none';
      compactTrailingText = showHallSeat || formatCompactCode(details.pickup_code || card.primary_code || '入场');
      nextPhaseAt = shiftIsoMinutes(card.event_time, 10);
      staleTrailingText = '放映中';
    } else if (minutesToEvent !== null && minutesToEvent < -10 && (minutesToEnd === null || minutesToEnd > 0)) {
      tier = minutesToEvent >= -30 ? 'P0' : 'P3';
      priorityScore = minutesToEvent >= -30 ? 945 : 320;
      urgent = minutesToEvent >= -30;
      stateLabel = minutesToEvent >= -30 ? '即将开场' : '放映中';
      phase = 'in_show';
      countdownMode = 'none';
      compactTrailingText = showHallSeat || '放映中';
    } else {
      tier = 'P3';
      priorityScore = 340;
      stateLabel = card.badge_text || meta.short;
      phase = 'upcoming';
      countdownMode = 'none';
      compactTrailingText = formatCompactCode(details.start_time || card.primary_code || meta.short);
    }
  } else if (card.kind === 'parcel') {
    tier = 'P2';
    const hasPickupCode = Boolean(String(details.pickup_code || '').trim());
    const isTransitOnly = !hasPickupCode && /^(?:运输中|派送中|已揽收)$/.test(String(details.pickup_status || '').trim());
    const createdMs = card.created_at ? Date.parse(card.created_at) : NaN;
    const ageHours = Number.isFinite(createdMs) ? (nowMs - createdMs) / 3600000 : 0;
    const isOverdueText = /(?:已滞留|超期未取|滞留)/.test(`${details.pickup_status || ''}${card.badge_text || ''}`);
    const isOverdue = !isTransitOnly && (isOverdueText || (hasPickupCode && Number.isFinite(createdMs) && ageHours >= 48));

    countdownMode = 'none';
    if (isTransitOnly) {
      phase = 'transit_only';
      hideOnIsland = true;
      priorityScore = 520;
      stateLabel = details.pickup_status || '运输中';
      compactTrailingText = '';
    } else if (isOverdue) {
      phase = 'overdue';
      urgent = true;
      priorityScore = 660;
      stateLabel = '滞留提醒';
      compactTrailingText = formatCompactCode(details.pickup_code || card.primary_code || '滞留');
    } else {
      phase = 'ready_pickup';
      priorityScore = urgent ? 660 : 600;
      stateLabel = card.badge_text || '待取件';
      compactTrailingText = formatCompactCode(details.pickup_code || card.primary_code || '待取');
      if (hasPickupCode && Number.isFinite(createdMs)) {
        nextPhaseAt = shiftIsoMinutes(new Date(createdMs).toISOString(), 48 * 60);
        staleTrailingText = '已放2天';
      }
    }
  }

  let enrichedDetails = details;
  if (card.kind === 'flight' || card.kind === 'train') {
    const cutoff = resolveTravelCutoffTime(card.kind, details);
    if (cutoff.time) {
      enrichedDetails = {
        ...details,
        checkin_cutoff_time: cutoff.time,
        checkin_cutoff_estimated: cutoff.estimated
      };
    }
  }

  return {
    ...card,
    details: enrichedDetails,
    meta,
    accent_hex: meta.accentHex || '#94A3B8',
    data_mode: dataMode,
    phase,
    countdown_mode: countdownMode,
    compact_trailing_text: compactTrailingText,
    next_phase_at: nextPhaseAt,
    stale_trailing_text: staleTrailingText,
    refreshable,
    captured_at_label: capturedAtLabel,
    hide_on_island: hideOnIsland,
    tier,
    priority_score: priorityScore,
    urgent,
    state_label: stateLabel,
    minutes_to_event: minutesToEvent,
    countdown_target: countdownTarget
  };
}

function buildLiveDeck(cards = [], now = new Date()) {
  const active = (Array.isArray(cards) ? cards : [])
    .filter(c => c.status === 'active' && c.kind !== 'queue')
    .map(c => computeCardPriority(c, now));

  const parcels = active.filter(c => c.kind === 'parcel');
  const nonParcels = active.filter(c => c.kind !== 'parcel');

  const deckRaw = [...nonParcels];
  if (parcels.length > 0) {
    const first = parcels[0];
    const maxScore = Math.max(...parcels.map(p => p.priority_score));
    const hasOverdue = parcels.some(p => p.phase === 'overdue');
    const allTransitOnly = parcels.every(p => p.hide_on_island);
    deckRaw.push({
      id: parcels.length === 1 ? first.id : 'parcel_bundle',
      representative_id: first.id,
      kind: 'parcel',
      is_bundle: parcels.length > 1,
      count: parcels.length,
      title: parcels.length > 1 ? `快递待取 · ${parcels.length} 件` : first.title,
      subtitle: parcels.length > 1
        ? parcels.slice(0, 2).map(p => `${p.details?.station_name || p.title} ${p.primary_code}`).join(' / ')
        : first.subtitle,
      primary_code: first.primary_code,
      badge_text: parcels.length > 1 ? `${parcels.length} 件待取` : first.badge_text,
      state_label: parcels.length > 1 ? (hasOverdue ? '有滞留包裹' : `${parcels.length} 件待取`) : first.state_label,
      urgent: parcels.some(p => p.urgent),
      priority_score: maxScore,
      tier: 'P2',
      event_time: null,
      countdown_target: null,
      deep_link: first.deep_link || '',
      deep_link_label: first.deep_link_label || '',
      nav_link: first.nav_link || '',
      nav_label: first.nav_label || '',
      details: first.details || {},
      meta: KIND_META.parcel,
      accent_hex: KIND_META.parcel.accentHex,
      data_mode: 'snapshot',
      phase: allTransitOnly ? 'transit_only' : (hasOverdue ? 'overdue' : 'ready_pickup'),
      countdown_mode: 'none',
      compact_trailing_text: parcels.length > 1 ? `${parcels.length}件待取` : (first.compact_trailing_text || formatCompactCode(first.primary_code)),
      next_phase_at: first.next_phase_at || null,
      stale_trailing_text: first.stale_trailing_text || '',
      refreshable: false,
      captured_at_label: '',
      hide_on_island: allTransitOnly,
      items: parcels.map(p => ({
        id: p.id,
        title: p.title,
        subtitle: p.subtitle,
        primary_code: p.primary_code,
        badge_text: p.badge_text,
        deep_link: p.deep_link || '',
        deep_link_label: p.deep_link_label || '',
        nav_link: p.nav_link || '',
        nav_label: p.nav_label || '',
        details: p.details || {}
      }))
    });
  }

  deckRaw.sort((a, b) => {
    if (b.priority_score !== a.priority_score) return b.priority_score - a.priority_score;
    const ta = a.event_time ? Date.parse(a.event_time) : Number.MAX_SAFE_INTEGER;
    const tb = b.event_time ? Date.parse(b.event_time) : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });

  const total = deckRaw.length;
  const deck = deckRaw.map((item, idx) => ({
    ...item,
    page_index: idx,
    page_label: `${idx + 1}/${total}`
  }));

  const lock_screen_summary = deck.filter(item => !item.hide_on_island).slice(0, 3).map(item => {
    const emoji = item.meta?.emoji || '⚡';
    if (item.kind === 'parcel' && item.items?.length) {
      const top = item.items[0];
      const extra = item.items.length > 1 ? ` (+${item.items.length - 1}件)` : '';
      return `${emoji} ${top.details?.station_name || top.title} · ${top.primary_code}${extra}`;
    }
    if (item.kind === 'flight' && item.details?.from_airport && item.details?.to_airport) {
      const fTerm = item.details.from_terminal && !item.details.from_airport.endsWith(item.details.from_terminal) ? item.details.from_terminal : '';
      const tTerm = item.details.to_terminal && !item.details.to_airport.endsWith(item.details.to_terminal) ? item.details.to_terminal : '';
      const timeTag = item.details.depart_time ? ` ${item.details.depart_time}` : '';
      return `${emoji} ${item.details.flight_no || item.primary_code} ${item.details.from_airport}${fTerm}→${item.details.to_airport}${tTerm}${timeTag}`;
    }
    if (item.kind === 'train' || item.kind === 'flight') {
      return `${emoji} ${item.title} · ${item.primary_code}`;
    }
    return `${emoji} ${item.title} · ${item.primary_code}${item.badge_text && item.badge_text !== item.primary_code ? ` · ${item.badge_text}` : ''}`;
  });

  return { deck, lock_screen_summary, total };
}

function fetchPublicText(rawUrl, maxBytes = 256 * 1024, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const visit = (urlStr, redirectsLeft) => {
      if (!isSafePublicHttpUrl(urlStr)) {
        return reject(new Error('仅允许刷新公网 HTTP/HTTPS 排队链接'));
      }
      const parsed = new URL(urlStr);
      const transport = parsed.protocol === 'https:' ? https : http;
      const req = transport.get(parsed, {
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
          'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'
        }
      }, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          return visit(nextUrl, redirectsLeft - 1);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`排队页面返回状态 ${res.statusCode}`));
        }
        const chunks = [];
        let totalLen = 0;
        res.on('data', chunk => {
          totalLen += chunk.length;
          if (totalLen <= maxBytes) chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('请求排队页超时')));
    };
    visit(rawUrl, 2);
  });
}

function createLiveCardsService(db) {
  const run = (sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) { err ? reject(err) : resolve({ changes: this.changes, lastID: this.lastID }); });
  });
  const all = (sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
  const get = async (sql, params = []) => (await all(sql, params))[0] || null;

  let queue = Promise.resolve();
  const serial = work => {
    const next = queue.then(() => ready).then(work);
    queue = next.catch(() => {});
    return next;
  };

  const ready = (async () => {
    await run(`CREATE TABLE IF NOT EXISTS live_cards (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      title TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      primary_code TEXT NOT NULL DEFAULT '',
      badge_text TEXT NOT NULL DEFAULT '',
      urgent INTEGER NOT NULL DEFAULT 0,
      event_time TEXT DEFAULT NULL,
      end_time TEXT DEFAULT NULL,
      expires_at TEXT DEFAULT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      source_app TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL DEFAULT '',
      parse_method TEXT NOT NULL DEFAULT 'rule',
      details_json TEXT NOT NULL DEFAULT '{}',
      deep_link TEXT NOT NULL DEFAULT '',
      track_url TEXT NOT NULL DEFAULT '',
      last_tracked_at TEXT DEFAULT NULL,
      dedupe_key TEXT NOT NULL DEFAULT '',
      planner_task_id TEXT NOT NULL DEFAULT '',
      finance_tx_id TEXT NOT NULL DEFAULT '',
      medicine_plan_id TEXT NOT NULL DEFAULT '',
      completed_at TEXT DEFAULT NULL,
      deleted_at TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE TABLE IF NOT EXISTS medicine_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      dosage TEXT NOT NULL DEFAULT '1片',
      timing_note TEXT NOT NULL DEFAULT '',
      schedule_times TEXT NOT NULL DEFAULT '["08:30"]',
      days_of_week TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      sync_planner INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      deleted_at TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE TABLE IF NOT EXISTS live_brand_links (
      id TEXT PRIMARY KEY,
      brand_key TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'any',
      link_type TEXT NOT NULL DEFAULT 'app_scheme',
      target_url TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE TABLE IF NOT EXISTS live_meta (k TEXT PRIMARY KEY, v TEXT)`);
    await run(`CREATE TABLE IF NOT EXISTS live_card_pending_links (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      raw_text TEXT NOT NULL DEFAULT '',
      fragment_json TEXT NOT NULL DEFAULT '{}',
      candidates_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending',
      resolved_card_id TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run('CREATE INDEX IF NOT EXISTS idx_live_cards_status_deleted ON live_cards(status, deleted_at, event_time ASC, updated_at DESC)');
    await run('CREATE INDEX IF NOT EXISTS idx_live_cards_dedupe ON live_cards(dedupe_key, status)');
    await run('CREATE INDEX IF NOT EXISTS idx_medicine_plans_active ON medicine_plans(active, deleted_at)');
    await run('CREATE INDEX IF NOT EXISTS idx_live_pending_status ON live_card_pending_links(status, created_at DESC)');
  })();

  let brandSeedPromise = null;
  function ensureBrandSeeded() {
    if (!brandSeedPromise) {
      brandSeedPromise = (async () => {
        await ready;
        const countRow = await get('SELECT COUNT(*) AS count FROM live_brand_links');
        const seedMeta = await get(`SELECT v FROM live_meta WHERE k = 'brand_seed_version'`);
        if (!countRow || Number(countRow.count) === 0 || !seedMeta || Number(seedMeta.v) < 5) {
          const placeholders = DEFAULT_BRAND_LINKS.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
          const insertParams = DEFAULT_BRAND_LINKS.flatMap(b => [`blink_${b.brand_key}`, b.brand_key, b.display_name, b.kind, b.link_type, b.target_url, b.keywords]);
          await run(
            `INSERT OR IGNORE INTO live_brand_links (id, brand_key, display_name, kind, link_type, target_url, keywords) VALUES ${placeholders}`,
            insertParams
          );
          await run(
            `INSERT INTO live_brand_links (id, brand_key, display_name, kind, link_type, target_url, keywords) VALUES ${placeholders}
             ON CONFLICT(brand_key) DO UPDATE SET keywords = excluded.keywords, updated_at = CURRENT_TIMESTAMP WHERE live_brand_links.id LIKE 'blink_%'`,
            insertParams
          );
          await run(`UPDATE live_brand_links SET target_url = 'CtripWireless://', updated_at = CURRENT_TIMESTAMP WHERE brand_key = 'ctrip' AND target_url = 'ctrip://'`);
          await run(`INSERT OR REPLACE INTO live_meta (k, v) VALUES ('brand_seed_version', '5')`);
        }
      })().catch(err => {
        brandSeedPromise = null;
        throw err;
      });
    }
    return brandSeedPromise;
  }

  function decorateRow(row, linkedFinance = null) {
    let details = {};
    try { details = JSON.parse(row.details_json || '{}') || {}; } catch (_) {}
    details = sanitizeCardDetails(row.kind, details);
    const { nav_link, nav_label } = buildAmapNavLink(row.kind, details);
    return {
      ...row,
      urgent: Number(row.urgent) === 1,
      details,
      linked_finance: linkedFinance,
      deep_link_label: inferDeepLinkLabel(row.deep_link, row.kind),
      nav_link,
      nav_label,
      meta: KIND_META[row.kind] || KIND_META.parcel
    };
  }

  async function hasTable(tableName) {
    const row = await get(`SELECT name FROM sqlite_master WHERE type='table' AND name = ?`, [tableName]);
    return Boolean(row);
  }

  async function getTableColumns(tableName) {
    if (!(await hasTable(tableName))) return new Set();
    const cols = await all(`PRAGMA table_info(${tableName})`);
    return new Set(cols.map(c => String(c.name || '').toLowerCase()));
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function matchesBrandKeyword(hay, rawKw) {
    const kw = String(rawKw || '').trim().toLowerCase();
    if (!kw || kw.length < 2) return false;
    if (/^[a-z0-9 ._'/-]+$/i.test(kw)) {
      return new RegExp(`(?<![a-z0-9])${escapeRegExp(kw)}(?![a-z0-9])`, 'i').test(hay);
    }
    return hay.includes(kw);
  }

  async function resolveDeepLink({ kind, title, source_app, details, subtitle, raw_text, track_url, explicit_deep_link }) {
    if (explicit_deep_link) return String(explicit_deep_link).trim();
    if (track_url && isSafePublicHttpUrl(track_url)) return String(track_url).trim();

    await ensureBrandSeeded();
    const links = await all('SELECT * FROM live_brand_links ORDER BY CASE WHEN link_type = \'wechat_miniprogram\' THEN 0 ELSE 1 END, id ASC');
    const tier0 = [details?.platform, source_app]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const tier1 = [details?.platform, source_app, details?.brand, title]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    let tier2 = [details?.restaurant, details?.station_name, details?.airline, details?.venue, subtitle, raw_text]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (kind === 'food') {
      tier2 = tier2.replace(/(?:抖音|美团|大众点评|小红书)?(?:团购|优惠券|代金券)?(?:全额)?抵扣/g, '');
    }

    const PAYMENT_WALLET_KEYS = new Set(['tng', 'alipay', 'wechat']);
    const NON_WALLET_TRAVEL_KINDS = new Set(['flight', 'train', 'parcel', 'medicine']);

    const tryMatchPass = (hay, passType, skipPaymentWallets) => {
      let bestUrl = '';
      let bestRank = -1;
      for (const link of links) {
        if (link.link_type !== passType) continue;
        if (skipPaymentWallets && PAYMENT_WALLET_KEYS.has(link.brand_key)) continue;
        const kws = String(link.keywords || link.display_name || '')
          .split(/[,，]+/)
          .map(s => s.trim().toLowerCase())
          .filter(Boolean);
        let maxKwLen = 0;
        for (const kw of kws) {
          if (matchesBrandKeyword(hay, kw) && kw.length > maxKwLen) {
            maxKwLen = kw.length;
          }
        }
        if (maxKwLen > 0) {
          // 优先最长精确品牌关键词，其次同场景 App，再其次 generic 'any'
          const rank = maxKwLen * 10 + (link.kind === kind ? 2 : (link.kind === 'any' ? 1 : 0));
          if (rank > bestRank) {
            bestRank = rank;
            bestUrl = link.target_url;
          }
        }
      }
      return bestUrl;
    };

    // 1. 先查核心平台/source_app，再查品牌/标题，最后扫描详情文本兜底
    for (const [tierIdx, hay] of [tier0, tier1, tier2].entries()) {
      if (!hay) continue;
      const skipWallets = tierIdx === 2 && NON_WALLET_TRAVEL_KINDS.has(kind);
      for (const passType of ['wechat_miniprogram', 'app_scheme', 'h5']) {
        const hit = tryMatchPass(hay, passType, passType === 'app_scheme' && skipWallets);
        if (hit) return hit;
      }
    }

    // 2. 按场景默认独立 App 协议兜底
    const fallbackByKind = {
      parcel: links.find(l => l.brand_key === 'cainiao')?.target_url || '',
      train: links.find(l => l.brand_key === '12306')?.target_url || '',
      flight: links.find(l => l.brand_key === 'umetrip')?.target_url || '',
      queue: links.find(l => l.brand_key === 'dianping')?.target_url || '',
      ticket: details?.subtype === 'voucher'
        ? (links.find(l => l.brand_key === 'meituan')?.target_url || '')
        : (links.find(l => l.brand_key === 'maoyan')?.target_url || ''),
      food: links.find(l => l.brand_key === 'wechat')?.target_url || 'weixin://'
    };
    return fallbackByKind[kind] || '';
  }

  async function syncCardToPlanner(card) {
    if (!['train', 'flight', 'ticket', 'medicine'].includes(card.kind)) return card.planner_task_id || '';
    if (!(await hasTable('planner_tasks'))) return '';

    const details = card.details || {};
    const isVoucher = card.kind === 'ticket' && details.subtype === 'voucher';

    let dateStr = '';
    let startTime = '';
    let endTime = '';
    let plannerTitle = '';
    let category = (card.kind === 'train' || card.kind === 'flight') ? '出行' : card.kind === 'ticket' ? '娱乐' : '健康';
    const emoji = KIND_META[card.kind]?.emoji || '⚡';

    if (isVoucher && !card.event_time) {
      if (!details.valid_until) return card.planner_task_id || '';
      const todayStr = getZonedToday(new Date());
      const expMs = Date.parse(`${details.valid_until}T10:00:00+08:00`);
      if (!Number.isFinite(expMs)) return card.planner_task_id || '';
      const remindDate = new Date(expMs - 3 * 86400000).toISOString().slice(0, 10);
      dateStr = remindDate < todayStr ? todayStr : remindDate;
      startTime = '10:00';
      endTime = '10:30';
      plannerTitle = `⏰ 团购券即将到期：${card.title}`.slice(0, 120);
      category = '生活';
    } else if (isVoucher && card.event_time) {
      const d = new Date(card.event_time);
      if (Number.isNaN(d.valueOf())) return card.planner_task_id || '';
      dateStr = getZonedToday(d);
      startTime = getZonedHHMM(card.event_time);
      endTime = card.end_time ? getZonedHHMM(card.end_time) : '';
      plannerTitle = `🎫 去用券：${card.title}`.slice(0, 120);
    } else {
      if (!card.event_time) return card.planner_task_id || '';
      const d = new Date(card.event_time);
      if (Number.isNaN(d.valueOf())) return card.planner_task_id || '';
      dateStr = getZonedToday(d);
      startTime = getZonedHHMM(card.event_time);
      endTime = card.end_time ? getZonedHHMM(card.end_time) : '';
      plannerTitle = `${emoji} ${card.title}`.slice(0, 120);
    }

    const timeSpan = endTime ? `${startTime}-${endTime}` : startTime;
    const detail = [card.subtitle, card.primary_code ? `关键码: ${card.primary_code}` : ''].filter(Boolean).join(' · ');

    if (card.planner_task_id) {
      const existing = await get('SELECT id FROM planner_tasks WHERE id = ?', [card.planner_task_id]);
      if (existing) {
        await run(
          `UPDATE planner_tasks SET title = ?, date = ?, time = ?, start_time = ?, end_time = ?, category = ?, list = ?, detail = ?, note = ?, deleted_at = NULL WHERE id = ?`,
          [plannerTitle, dateStr, timeSpan, startTime, endTime, category, '生活', detail, detail, existing.id]
        );
        return existing.id;
      }
    }

    const taskId = `planner_lc_${randomUUID().slice(0, 12)}`;
    await run(
      `INSERT INTO planner_tasks (id, title, date, time, start_time, end_time, duration, priority, category, list, detail, note, remind, repeat_type, done, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'none', 0, 'pending')`,
      [taskId, plannerTitle, dateStr, timeSpan, startTime, endTime, isVoucher && !card.event_time ? 30 : 60, 'high', category, '生活', detail, detail]
    );
    await run('UPDATE live_cards SET planner_task_id = ? WHERE id = ?', [taskId, card.id]);
    return taskId;
  }

  function buildCardMatchScore(card, tx) {
    const details = card.details || {};
    const hay = `${tx.merchant || ''} ${tx.note || ''} ${tx.product_desc || ''} ${tx.category || ''} ${tx.raw_text || ''}`.toLowerCase();
    const cardHay = `${card.title || ''} ${details.brand || ''} ${details.restaurant || ''} ${details.venue || ''} ${card.source_app || ''}`.toLowerCase();
    const cleanMerchantTok = s => String(s || '')
      .replace(/\(.*?\)|（.*?）/g, '')
      .replace(/(?:双人|单人|双杯|单杯|多人|通用|精选|超值|\d+小时)?(?:套餐|代金|团购|优惠|体验|兑换|电影|欢唱)?券$/g, '')
      .replace(/(?:广场|天地|中心|银泰|万象城|万达|海岸城)?(?:分店|门店|店)$/g, '')
      .trim()
      .toLowerCase();

    const tokens = [
      details.brand,
      details.restaurant,
      details.airline,
      details.venue,
      details.platform,
      card.source_app,
      card.title?.split(/[·(（]/)[0]
    ]
      .filter(Boolean)
      .map(cleanMerchantTok)
      .filter(s => s.length >= 2);

    for (const tok of tokens) {
      if (hay.includes(tok)) return 2;
    }

    const txMerchantCore = cleanMerchantTok(tx.merchant);
    if (txMerchantCore.length >= 2 && cardHay.includes(txMerchantCore)) {
      return 2;
    }

    // 品牌前缀兜底（如「喜茶双杯券」与「喜茶万象城店」共享 2 字品牌前缀）
    for (const tok of tokens) {
      if (tok.length >= 3 && hay.includes(tok.slice(0, 2))) return 2;
    }

    const strictKeywords = {
      train: /12306|铁路|高铁|火车|动车|智行|铁友|\bets\b/,
      flight: /航空|机票|亚航|马航|机场|南航|国航|东航|携程|去哪儿|飞猪|airasia|flight/,
      ticket: /猫眼|淘票票|大麦|影城|影院|电影|演出|团购|代金券|klook/
    };
    if (strictKeywords[card.kind] && strictKeywords[card.kind].test(hay)) return 1;
    return 0;
  }

  async function matchRecentFinanceTx(card) {
    if (card.finance_tx_id) return card.finance_tx_id;
    if (!['food', 'queue', 'train', 'flight', 'ticket'].includes(card.kind)) return '';
    const cols = await getTableColumns('money_records');
    if (!cols.has('merchant') || !cols.has('status')) return '';

    const todayStr = getZonedToday(new Date());
    const yestStr = getZonedToday(new Date(Date.now() - 86400000));
    const rows = await all(
      `SELECT id, flow, amount, category, date, merchant, note, currency, created_at
       FROM money_records
       WHERE deleted_at IS NULL AND COALESCE(flow, 'expense') = 'expense' AND COALESCE(status, 'confirmed') = 'confirmed'
         AND date IN (?, ?)
         AND id NOT IN (SELECT finance_tx_id FROM live_cards WHERE deleted_at IS NULL AND finance_tx_id != '' AND id != ?)
       ORDER BY created_at DESC LIMIT 30`,
      [todayStr, yestStr, card.id]
    );
    if (!rows.length) return '';

    let best = null;
    let bestScore = 0;
    for (const r of rows) {
      const score = buildCardMatchScore(card, r);
      if (score > bestScore) {
        best = r;
        bestScore = score;
      }
    }

    if (best) {
      await run('UPDATE live_cards SET finance_tx_id = ? WHERE id = ?', [best.id, card.id]);
      return best.id;
    }
    return '';
  }

  async function linkFinanceTransactionReverse(txRecord) {
    await ready;
    if (!txRecord || !txRecord.id) return null;
    if (txRecord.flow && txRecord.flow !== 'expense') return null;
    if (txRecord.status && txRecord.status !== 'confirmed') return null;

    const alreadyLinked = await get(`SELECT id FROM live_cards WHERE finance_tx_id = ? AND deleted_at IS NULL LIMIT 1`, [txRecord.id]);
    if (alreadyLinked) return decorateRow(alreadyLinked);

    const candidates = await all(
      `SELECT * FROM live_cards
       WHERE deleted_at IS NULL AND status = 'active' AND (finance_tx_id IS NULL OR finance_tx_id = '')
         AND kind IN ('food', 'queue', 'train', 'flight', 'ticket')
       ORDER BY updated_at DESC LIMIT 20`
    );
    let bestCard = null;
    let bestScore = 0;
    for (const row of candidates) {
      const card = decorateRow(row);
      const score = buildCardMatchScore(card, txRecord);
      if (score > bestScore) {
        bestCard = card;
        bestScore = score;
      }
    }
    if (bestCard) {
      await run('UPDATE live_cards SET finance_tx_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [txRecord.id, bestCard.id]);
      return computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [bestCard.id]), txRecord));
    }
    return null;
  }

  async function getLinkedFinanceMap(txIds) {
    const cleanIds = [...new Set(txIds.filter(Boolean))];
    if (!cleanIds.length) return new Map();
    const cols = await getTableColumns('money_records');
    if (!cols.has('merchant')) return new Map();
    const placeholders = cleanIds.map(() => '?').join(',');
    const rows = await all(
      `SELECT id, amount, currency, merchant, category, date FROM money_records WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      cleanIds
    );
    return new Map(rows.map(r => [r.id, r]));
  }

  async function getRecentFinanceHints() {
    const cols = await getTableColumns('money_records');
    if (!cols.has('merchant') || !cols.has('status')) return [];
    const todayStr = getZonedToday(new Date());
    const recentTxs = await all(
      `SELECT id, amount, currency, merchant, category, date, note, created_at
       FROM money_records
       WHERE deleted_at IS NULL AND COALESCE(flow, 'expense') = 'expense' AND COALESCE(status, 'confirmed') = 'confirmed'
         AND date = ?
       ORDER BY created_at DESC LIMIT 20`,
      [todayStr]
    );
    if (!recentTxs.length) return [];

    const linkedRows = await all(`SELECT DISTINCT finance_tx_id FROM live_cards WHERE deleted_at IS NULL AND finance_tx_id != ''`);
    const linkedSet = new Set(linkedRows.map(r => r.finance_tx_id));

    const hintRules = [
      { re: /霸王茶姬|瑞幸|喜茶|星巴克|库迪|茶百道|古茗|奈雪|麦当劳|肯德基|奶茶|咖啡/, kind: 'food', hint: '刚点完餐？双击截屏或点此补录「取餐码」上锁屏' },
      { re: /12306|铁路|高铁|动车/, kind: 'train', hint: '刚买车票？粘贴出票文本即可同步锁屏倒计时与检票口' },
      { re: /航空|机票|亚航|马航|飞猪|携程|航旅/, kind: 'flight', hint: '刚订机票？粘贴行程单同步登机口与航班倒计时' },
      { re: /猫眼|淘票票|大麦|影城|影院|电影|演出|美团|抖音|大众点评|小红书|团购|klook/, kind: 'ticket', hint: '刚买团购券或门票？拍一眼券码页即可存进实时动态并自动加到期提醒' }
    ];

    const hints = [];
    for (const tx of recentTxs) {
      if (linkedSet.has(tx.id)) continue;
      const text = `${tx.merchant || ''} ${tx.note || ''} ${tx.category || ''}`;
      const rule = hintRules.find(r => r.re.test(text));
      if (rule) {
        hints.push({
          tx_id: tx.id,
          merchant: tx.merchant || tx.category,
          amount: tx.amount,
          currency: tx.currency || 'CNY',
          kind: rule.kind,
          hint: rule.hint
        });
      }
      if (hints.length >= 3) break;
    }
    return hints;
  }

  function formatRemindersOutput(card) {
    const emoji = KIND_META[card.kind]?.emoji || '⚡';
    if (card.kind === 'parcel') {
      const d = card.details || {};
      const reminders_title = `📦 ${card.primary_code} · ${d.station_name || card.title}`.trim();
      const reminders_notes = [
        d.location ? `地点：${d.location}` : '',
        d.cabinet_info ? `柜号/货架：${d.cabinet_info}` : '',
        d.courier ? `快递：${d.courier}${d.tracking_tail ? `(${d.tracking_tail})` : ''}` : ''
      ].filter(Boolean).join('\n');
      return { reminders_title, reminders_notes };
    }
    return {
      reminders_title: `${emoji} ${card.title} · ${card.primary_code}`.trim(),
      reminders_notes: card.subtitle || ''
    };
  }

  async function autoExpireCards(now = new Date()) {
    await ready;
    const nowIso = now.toISOString();
    const res = await run(
      `UPDATE live_cards
       SET status = 'expired', updated_at = CURRENT_TIMESTAMP
       WHERE status = 'active' AND deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at != '' AND expires_at < ?`,
      [nowIso]
    );
    return res.changes || 0;
  }

  async function materializeMedicineCards(dateStr = null, now = new Date()) {
    await ready;
    const targetDate = dateStr || getZonedToday(now);
    const weekday = getZonedWeekday(now);
    const plans = await all('SELECT * FROM medicine_plans WHERE active = 1 AND deleted_at IS NULL');
    let created = 0;

    for (const plan of plans) {
      let days = [];
      let times = [];
      try { days = JSON.parse(plan.days_of_week || '[]'); } catch (_) {}
      try { times = JSON.parse(plan.schedule_times || '["08:30"]'); } catch (_) {}
      if (Array.isArray(days) && days.length > 0 && !days.includes(weekday)) continue;
      if (!Array.isArray(times) || times.length === 0) times = ['08:30'];

      for (const hhmm of times) {
        const cleanTime = String(hhmm || '').trim();
        if (!/^\d{1,2}:\d{2}$/.test(cleanTime)) continue;
        const paddedTime = cleanTime.length === 4 ? `0${cleanTime}` : cleanTime;
        const dedupeKey = `medicine_plan:${plan.id}:${targetDate}:${paddedTime}`;
        const existing = await get('SELECT id FROM live_cards WHERE dedupe_key = ? AND deleted_at IS NULL', [dedupeKey]);
        if (existing) continue;

        const eventTime = `${targetDate}T${paddedTime}:00+08:00`;
        const expiresAt = new Date(Date.parse(eventTime) + 12 * 3600 * 1000).toISOString();
        const details = {
          medicine_name: plan.name,
          dosage: plan.dosage || '1片',
          timing_note: plan.timing_note || '',
          schedule_time: paddedTime,
          plan_note: plan.note || ''
        };
        const subtitle = [plan.dosage, plan.timing_note, paddedTime].filter(Boolean).join(' · ');
        const cardId = `lc_med_${randomUUID().slice(0, 12)}`;

        await run(
          `INSERT INTO live_cards (id, kind, status, title, subtitle, primary_code, badge_text, urgent, event_time, expires_at, source, source_app, parse_method, details_json, dedupe_key, medicine_plan_id)
           VALUES (?, 'medicine', 'active', ?, ?, ?, ?, 0, ?, ?, 'plan', '用药计划', 'plan', ?, ?, ?)`,
          [cardId, plan.name, subtitle, plan.dosage || '1次', plan.timing_note || paddedTime, eventTime, expiresAt, JSON.stringify(details), dedupeKey, plan.id]
        );
        const inserted = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [cardId]));
        if (Number(plan.sync_planner) === 1) {
          await syncCardToPlanner(inserted);
        }
        created++;
      }
    }
    return created;
  }


  async function handleDisposition(text) {
    const reason = disposition(text);
    if (!reason) return null;
    const ref = reason === 'ignore' ? '' : orderRef(text);
    const result = ref && await completeCard(null, ref);
    if (result) return { ...result, reason, action: 'completed', mode: 'completed' };
    return { success: true, action: 'ignored', mode: 'ignored', reason, card: null,
      message: '未新增实时卡片，未更改已有订单' };
  }

  function linkVersion(row) {
    return createHash('sha256').update(JSON.stringify([row.id,row.details_json,row.event_time,row.status,row.primary_code,row.updated_at])).digest('hex');
  }

  async function expireLinks() {
    await run("DELETE FROM live_card_pending_links WHERE created_at < datetime('now','-24 hours')");
  }

  async function ingestInput(payload = {}, options = {}) {
    await ready;
    const raw = (typeof payload === 'string') ? { text: payload } : (payload || {});
    const combinedText = [raw.title, raw.subtitle, raw.body, raw.text].filter(Boolean).join('\n').trim();
    const decision = await handleDisposition(combinedText);
    if (decision) return decision;
    const explicitUrls = extractUrls(combinedText);
    const inputUrl = raw.url || raw.track_url || explicitUrls[0] || '';

    let parsed = null;
    if (raw.kind === 'queue' || raw.preparsed_card?.kind === 'queue') {
      throw Object.assign(new Error('餐厅排队模块已下线'), { status: 400 });
    }
    if (raw.preparsed_card && CARD_KINDS.includes(raw.preparsed_card.kind)) {
      parsed = {
        ...raw.preparsed_card,
        details: sanitizeCardDetails(raw.preparsed_card.kind, raw.preparsed_card.details)
      };
    } else if (raw.kind && CARD_KINDS.includes(raw.kind) && (raw.title || raw.primary_code)) {
      const details = sanitizeCardDetails(
        raw.kind,
        (raw.details && typeof raw.details === 'object' && !Array.isArray(raw.details)) ? { ...raw.details } : {}
      );
      const dateStr = raw.event_date || getZonedToday();
      const eventTime = raw.event_time && raw.event_time.includes('T')
        ? raw.event_time
        : (raw.event_time && /^\d{1,2}:\d{2}$/.test(raw.event_time) ? `${dateStr}T${raw.event_time.padStart(5, '0')}:00+08:00` : null);
      const endTime = raw.end_time && raw.end_time.includes('T')
        ? raw.end_time
        : (raw.end_time && /^\d{1,2}:\d{2}$/.test(raw.end_time) ? `${dateStr}T${raw.end_time.padStart(5, '0')}:00+08:00` : null);

      parsed = {
        kind: raw.kind,
        title: String(raw.title || KIND_META[raw.kind].label).trim().slice(0, 64),
        subtitle: String(raw.subtitle || '').trim().slice(0, 120),
        primary_code: String(raw.primary_code || KIND_META[raw.kind].short).trim().slice(0, 32),
        badge_text: String(raw.badge_text || KIND_META[raw.kind].short).trim().slice(0, 32),
        urgent: Boolean(raw.urgent),
        event_time: eventTime,
        end_time: endTime,
        expires_at: raw.expires_at || (endTime ? new Date(Date.parse(endTime) + 7200000).toISOString() : new Date(Date.now() + 24 * 3600000).toISOString()),
        source_app: String(raw.app || raw.source_app || '').trim().slice(0, 40),
        parse_method: 'manual',
        details,
        track_url: inputUrl,
        deep_link: raw.deep_link || '',
        dedupe_key: raw.dedupe_key || `${raw.kind}:${raw.title || ''}:${raw.primary_code || ''}:${dateStr}`
      };
    } else {
      if (!combinedText) {
        throw Object.assign(new Error('请提供短信、通知文本、截图文字或订单内容'), { status: 400 });
      }
      parsed = await parseLiveCardSmart(combinedText, {
        app: raw.app || raw.source_app,
        fallback_date: normalizeDateFromText(combinedText),
        callAI: options.callAI || raw._callAI,
        no_ai: Boolean(options.no_ai)
      });
      if (!parsed) {
        parsed = parseSupplementalFragment(combinedText, { app: raw.app || raw.source_app });
      }
      if (!parsed) {
        throw Object.assign(new Error('暂未识别为快递、取餐、高铁、航班、电影或用药卡片内容'), { status: 400 });
      }
      parsed.details = sanitizeCardDetails(parsed.kind, parsed.details);
    }

    if (['flight','train','ticket'].includes(parsed.kind) && combinedText && parsed.parse_method!=='manual') {
      if (typeof parsed.has_explicit_date !== 'boolean') {
        parsed.has_explicit_date = hasExplicitDateInText(combinedText);
      }
      if(parsed.is_fragment && parsed.has_explicit_date && parsed.kind!=='ticket') {
        parsed.details.event_date=normalizeDateFromText(combinedText);
      }
    }
    if(parsed.kind==='medicine' && combinedText) {
      const doseOnly=parseSupplementalFragment(combinedText);
      if(doseOnly?.kind==='medicine') parsed=doseOnly;
      if(hasExplicitDateInText(combinedText)) parsed.details.event_date=normalizeDateFromText(combinedText);
      parsed.summary=[parsed.details.medicine_name,parsed.details.dosage==='1次'?'':parsed.details.dosage,parsed.details.timing_note,'仅本次提醒'].filter(Boolean).join(' · ');
    }
    const parcels = parsed.kind === 'parcel' && !parsed.is_fragment ? parcelRows(combinedText) : [];
    if (parcels.length) {
      const results = [];
      for (const {station, code, courier} of parcels) {
        const title = station || '快递驿站';
        results.push(await ingestInput({
          source: raw.source, app: raw.app, sync_planner: raw.sync_planner,
          text: [title, '取件码 ' + code, courier].filter(Boolean).join('\n'),
          preparsed_card: { ...parsed, title, subtitle: courier, primary_code: code,
            deep_link: '', track_url: '', badge_text: '待取件',
            details: { pickup_code: code, station_name: title, courier, pickup_status: '待取件', package_count: 1 },
            dedupe_key: 'parcel:' + code + ':' + (station || courier || 'station') }
        }, options));
      }
      const last = results.at(-1);
      return { ...results[0], deck: last.deck, deck_total: last.deck_total,
        cards: results.map(r => r.card), message: '已处理 ' + results.length + ' 个取件码' };
    }

    if (inputUrl && !parsed.track_url) parsed.track_url = inputUrl;
    const resolvedDeepLink = await resolveDeepLink({
      kind: parsed.kind,
      title: parsed.title,
      source_app: parsed.source_app,
      details: parsed.details,
      subtitle: parsed.subtitle,
      raw_text: combinedText,
      track_url: parsed.track_url,
      explicit_deep_link: parsed.deep_link || raw.deep_link
    });

    return serial(async () => {
      const activeRows = await all(`SELECT * FROM live_cards WHERE status = 'active' AND deleted_at IS NULL`);
      const activeDecorated = activeRows.filter(r=>r.kind===parsed.kind || parsed.kind_candidates?.includes(r.kind)).map(r => decorateRow(r));
      const match = matchActiveCard(parsed, activeDecorated);

      if (match.decision === 'needs_confirmation' && match.candidates.length > 0) {
        await expireLinks();
        const versions = new Map(activeRows.map(r=>[r.id,linkVersion(r)]));
        const choices = match.candidates.map(c=>({...c,version:versions.get(c.card_id)}));
        const repeated=await get("SELECT id FROM live_card_pending_links WHERE status='pending' AND kind=? AND raw_text=? AND candidates_json=? LIMIT 1",
          [parsed.kind,combinedText.slice(0,4000),JSON.stringify(choices)]);
        const pendingId = repeated?.id || `lpl_${randomUUID().slice(0, 12)}`;
        if (!repeated) await run(
          `INSERT INTO live_card_pending_links (id, kind, summary, source, raw_text, fragment_json, candidates_json, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [
            pendingId,
            parsed.kind,
            parsed.summary || parsed.title || '补充行程信息',
            String(raw.source || 'manual').slice(0, 32),
            combinedText.slice(0, 4000),
            JSON.stringify(parsed),
            JSON.stringify(choices)
          ]
        );
        const allActive = await listCards({ status: 'active' });
        const { deck } = buildLiveDeck(allActive);
        return {
          success: true,
          action: 'needs_confirmation',
          pending_link_id: pendingId,
          summary: parsed.summary || '发现补充信息',
          fragment: parsed,
          candidates: match.candidates,
          match_reason: match.match_reason,
          card: null,
          deck,
          deck_total: deck.length,
          deep_link: '',
          reminders_title: '',
          reminders_notes: '',
          message: `🔎 识别到补充信息（${parsed.summary || KIND_META[parsed.kind]?.label}），请选择要关联的卡片`
        };
      }

      const existing = match.decision === 'auto_merge' ? match.target : null;
      if (!existing && parsed.is_fragment) {
        throw Object.assign(new Error('暂未找到可关联的活动卡片，请先录入完整订单或补充航班号/车次'), { status: 400 });
      }

      let cardId;
      let action = 'created';
      let matchReason = match.match_reason;

      if (existing) {
        action = 'updated';
        cardId = existing.id;
        const merged = mergeCardState(
          existing,
          { ...parsed, details: sanitizeCardDetails(parsed.kind, parsed.details) },
          { sanitize: sanitizeCardDetails, multi_passenger: match.multi_passenger }
        );
        const manualSet = new Set(Array.isArray(merged.details?._manual_fields) ? merged.details._manual_fields : []);
        const nextDeepLink = manualSet.has('deep_link')
          ? existing.deep_link
          : (await resolveDeepLink({
              kind: existing.kind,
              title: merged.title,
              source_app: merged.source_app,
              details: merged.details,
              subtitle: merged.subtitle,
              raw_text: combinedText,
              track_url: parsed.track_url || existing.track_url,
              explicit_deep_link: parsed.deep_link || raw.deep_link
            })) || existing.deep_link;
        const nextRawText = (!merged.is_stale && combinedText && !String(existing.raw_text || '').includes(combinedText.slice(0, 80)))
          ? [existing.raw_text, combinedText].filter(Boolean).join('\n').slice(0, 4000)
          : (existing.raw_text || combinedText);

        await run(
          `UPDATE live_cards
           SET title = ?, subtitle = ?, primary_code = ?, badge_text = ?, urgent = ?,
               event_time = COALESCE(?, event_time), end_time = COALESCE(?, end_time),
               expires_at = COALESCE(?, expires_at), details_json = ?,
               source_app = COALESCE(NULLIF(?, ''), source_app),
               deep_link = COALESCE(NULLIF(?, ''), deep_link),
               track_url = COALESCE(NULLIF(?, ''), track_url),
               dedupe_key = COALESCE(NULLIF(?, ''), dedupe_key),
               raw_text = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [
            merged.title || existing.title,
            merged.subtitle,
            merged.primary_code,
            merged.badge_text,
            Number(Boolean(merged.urgent)),
            merged.event_time,
            merged.end_time,
            merged.expires_at,
            JSON.stringify(merged.details),
            merged.source_app || '',
            nextDeepLink || '',
            parsed.track_url || '',
            merged.dedupe_key || existing.dedupe_key || '',
            nextRawText,
            cardId
          ]
        );
      } else {
        cardId = `lc_${randomUUID().slice(0, 12)}`;
        await run(
          `INSERT INTO live_cards (id, kind, status, title, subtitle, primary_code, badge_text, urgent, event_time, end_time, expires_at, source, source_app, raw_text, parse_method, details_json, deep_link, track_url, dedupe_key, finance_tx_id)
           VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            cardId,
            parsed.kind,
            parsed.title,
            parsed.subtitle,
            parsed.primary_code,
            parsed.badge_text,
            parsed.urgent ? 1 : 0,
            parsed.event_time,
            parsed.end_time,
            parsed.expires_at,
            String(raw.source || 'manual').slice(0, 32),
            parsed.source_app || '',
            combinedText.slice(0, 4000),
            parsed.parse_method || 'rule',
            JSON.stringify(parsed.details || {}),
            resolvedDeepLink,
            parsed.track_url || '',
            parsed.dedupe_key || '',
            String(raw.finance_tx_id || '')
          ]
        );
      }

      let saved = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [cardId]));
      if (raw.finance_tx_id && existing && !existing.finance_tx_id) {
        await run('UPDATE live_cards SET finance_tx_id = ? WHERE id = ?', [String(raw.finance_tx_id), cardId]);
        saved.finance_tx_id = String(raw.finance_tx_id);
      }
      if (raw.sync_planner !== false) {
        await syncCardToPlanner(saved);
      }
      await matchRecentFinanceTx(saved);

      const finalRow = await get('SELECT * FROM live_cards WHERE id = ?', [cardId]);
      const financeMap = await getLinkedFinanceMap([finalRow.finance_tx_id]);
      saved = computeCardPriority(decorateRow(finalRow, financeMap.get(finalRow.finance_tx_id) || null));

      const alreadyExpired = Boolean(saved.expires_at && Date.parse(saved.expires_at) < Date.now());
      if (alreadyExpired && !isTestEnv()) {
        console.warn('[live-cards] Ingested card already past expires_at:', {
          id: saved.id,
          kind: saved.kind,
          title: saved.title,
          event_time: saved.event_time,
          expires_at: saved.expires_at
        });
      }

      const allActive = await listCards({ status: 'active' });
      const { deck } = buildLiveDeck(allActive);
      const { reminders_title, reminders_notes } = formatRemindersOutput(saved);

      const emoji = KIND_META[saved.kind]?.emoji || '⚡';
      const actionText = action === 'updated' ? '已融合更新实时卡' : '已上实时卡';
      const message = `${emoji} ${actionText}：${saved.title} · ${saved.primary_code}`.trim();

      return {
        success: true,
        action,
        merged: action === 'updated',
        already_expired: alreadyExpired,
        match_reason: matchReason,
        card: saved,
        deck,
        deck_total: deck.length,
        deep_link: saved.deep_link,
        reminders_title,
        reminders_notes,
        message
      };
    });
  }

  async function listCards({ status = 'active' } = {}) {
    await ready;
    const rows = status === 'all'
      ? await all(`SELECT * FROM live_cards WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100`)
      : await all(`SELECT * FROM live_cards WHERE status = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100`, [status]);
    const financeMap = await getLinkedFinanceMap(rows.map(r => r.finance_tx_id));
    return rows.map(r => computeCardPriority(decorateRow(r, financeMap.get(r.finance_tx_id) || null)));
  }

  async function bootstrap() {
    await ready;
    await materializeMedicineCards();
    await autoExpireCards();

    const [activeRaw, historyRows, plans, brandLinks, financeHints, pendingRaw] = await Promise.all([
      listCards({ status: 'active' }),
      all(`SELECT * FROM live_cards WHERE status IN ('completed', 'expired') AND deleted_at IS NULL AND kind != 'queue' ORDER BY COALESCE(completed_at, updated_at) DESC LIMIT 40`),
      listMedicinePlans(),
      listBrandLinks(),
      getRecentFinanceHints(),
      listPendingLinks()
    ]);

    const activeCards = activeRaw.filter(c => c.kind !== 'queue');
    if (process.env.AERODATABOX_API_KEY && !isTestEnv()) {
      const nowMs = Date.now();
      for (const fc of activeCards) {
        if (fc.kind !== 'flight' || shouldSkipRefreshCooldown(fc.id)) continue;
        const evMs = fc.event_time ? Date.parse(fc.event_time) : NaN;
        if (Number.isFinite(evMs) && evMs >= nowMs - 2 * 3600000 && evMs <= nowMs + 24 * 3600000) {
          refreshFlightCard(fc.id).catch(() => {});
        }
      }
    }
    const pendingLinks = pendingRaw.filter(p => p.kind !== 'queue');
    const financeMap = await getLinkedFinanceMap(historyRows.map(r => r.finance_tx_id));
    const history = historyRows.map(r => decorateRow(r, financeMap.get(r.finance_tx_id) || null));
    const { deck, lock_screen_summary } = buildLiveDeck(activeCards);

    const byKind = {};
    for (const k of CARD_KINDS) byKind[k] = 0;
    for (const c of activeCards) byKind[c.kind] = (byKind[c.kind] || 0) + 1;

    return {
      success: true,
      cards: activeCards,
      deck,
      lock_screen_summary,
      history,
      pending_links: pendingLinks,
      medicine_plans: plans,
      brand_links: brandLinks,
      recent_finance_hints: financeHints,
      stats: {
        active_count: activeCards.length,
        deck_count: deck.length,
        urgent_count: activeCards.filter(c => c.urgent).length,
        by_kind: byKind
      }
    };
  }

  async function updateCard(id, patch = {}) {
    await ready;
    const existing = await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) throw Object.assign(new Error('未找到对应实时卡片'), { status: 404 });

    let curDetails = {};
    try { curDetails = JSON.parse(existing.details_json || '{}') || {}; } catch (_) {}
    const manualFields = new Set(Array.isArray(curDetails._manual_fields) ? curDetails._manual_fields : []);
    for (const key of ['title', 'subtitle', 'primary_code', 'badge_text', 'deep_link', 'track_url']) {
      if (patch[key] !== undefined && patch[key] !== null) manualFields.add(key);
    }
    if (patch.details && typeof patch.details === 'object') {
      for (const dk of Object.keys(patch.details)) manualFields.add(dk);
    }
    const nextDetails = (patch.details && typeof patch.details === 'object') ? { ...curDetails, ...patch.details } : { ...curDetails };
    if (manualFields.size > 0) nextDetails._manual_fields = [...manualFields];
    const cleanNextDetails = sanitizeCardDetails(existing.kind, nextDetails);

    await run(
      `UPDATE live_cards
       SET title = COALESCE(?, title),
           subtitle = COALESCE(?, subtitle),
           primary_code = COALESCE(?, primary_code),
           badge_text = COALESCE(?, badge_text),
           urgent = COALESCE(?, urgent),
           deep_link = COALESCE(?, deep_link),
           track_url = COALESCE(?, track_url),
           details_json = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        patch.title ?? null,
        patch.subtitle ?? null,
        patch.primary_code ?? null,
        patch.badge_text ?? null,
        patch.urgent == null ? null : (patch.urgent ? 1 : 0),
        patch.deep_link ?? null,
        patch.track_url ?? null,
        JSON.stringify(cleanNextDetails),
        id
      ]
    );
    return computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id])));
  }

  async function listPendingLinks() {
    await ready;
    await expireLinks();
    const rows = await all(`SELECT * FROM live_card_pending_links WHERE status = 'pending' ORDER BY created_at DESC LIMIT 20`);
    return rows.map(r => {
      let fragment = {};
      let candidates = [];
      try { fragment = JSON.parse(r.fragment_json || '{}') || {}; } catch (_) {}
      try { candidates = JSON.parse(r.candidates_json || '[]') || []; } catch (_) {}
      return {
        id: r.id,
        kind: r.kind,
        summary: r.summary,
        source: r.source,
        raw_text: r.raw_text,
        fragment,
        candidates,
        status: r.status,
        created_at: r.created_at
      };
    });
  }

  async function resolvePendingLink(pendingId, { card_id, passenger = '' } = {}) {
    await ready;
    return serial(async () => {
      await expireLinks();
      const pending = await get(`SELECT * FROM live_card_pending_links WHERE id = ? AND status = 'pending'`, [pendingId]);
      if (!pending) throw Object.assign(new Error('未找到待确认的关联请求'), { status: 404 });
      if (!card_id) throw Object.assign(new Error('请选择要关联的目标卡片'), { status: 400 });

      const targetRow = await get(`SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL`, [card_id]);
      if (!targetRow || targetRow.status !== 'active') throw Object.assign(new Error('目标卡片已结束，请重新选择'), { status: 409 });
      const choices = JSON.parse(pending.candidates_json || '[]');
      const choice = choices.find(c=>c.card_id===card_id && c.kind===targetRow.kind && (c.passenger || '')===passenger);
      if(!choice || !choice.version || choice.version!==linkVersion(targetRow)) {
        throw Object.assign(new Error('所选卡片不匹配或已更新，请忽略此请求并重新提交截图'), {status:409});
      }

      let fragment = {};
      try { fragment = JSON.parse(pending.fragment_json || '{}') || {}; } catch (_) {}
      if(passenger) fragment.details={...fragment.details,passenger};
      const targetDecorated = decorateRow(targetRow);
      const matchHint = matchActiveCard(fragment, [targetDecorated]);
      if(!matchHint.candidates.some(c=>c.card_id===card_id)) throw Object.assign(new Error('目标已不符合关联条件'),{status:409});
      const merged = mergeCardState(targetDecorated, fragment, {
        sanitize: sanitizeCardDetails,
        multi_passenger: Boolean(matchHint.multi_passenger || (passenger && passenger!==targetDecorated.details.passenger))
      });
      const manualSet = new Set(Array.isArray(merged.details?._manual_fields) ? merged.details._manual_fields : []);
      const nextDeepLink = manualSet.has('deep_link')
        ? targetRow.deep_link
        : (await resolveDeepLink({
            kind: targetRow.kind,
            title: merged.title,
            source_app: merged.source_app,
            details: merged.details,
            subtitle: merged.subtitle,
            raw_text: pending.raw_text,
            track_url: fragment.track_url || targetRow.track_url,
            explicit_deep_link: fragment.deep_link || ''
          })) || targetRow.deep_link;
      const nextRawText = (!merged.is_stale && pending.raw_text && !String(targetRow.raw_text || '').includes(pending.raw_text.slice(0, 80)))
        ? [targetRow.raw_text, pending.raw_text].filter(Boolean).join('\n').slice(0, 4000)
        : (targetRow.raw_text || pending.raw_text);

      await run(
        `UPDATE live_cards
         SET title = ?, subtitle = ?, primary_code = ?, badge_text = ?, urgent = ?,
             event_time = COALESCE(?, event_time), end_time = COALESCE(?, end_time),
             expires_at = COALESCE(?, expires_at), details_json = ?,
             deep_link = COALESCE(NULLIF(?, ''), deep_link),
             dedupe_key = COALESCE(NULLIF(?, ''), dedupe_key),
             raw_text = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          merged.title || targetRow.title,
          merged.subtitle,
          merged.primary_code,
          merged.badge_text,
          Number(Boolean(merged.urgent)),
          merged.event_time,
          merged.end_time,
          merged.expires_at,
          JSON.stringify(merged.details),
          nextDeepLink || '',
          merged.dedupe_key || targetRow.dedupe_key || '',
          nextRawText,
          card_id
        ]
      );
      await run(
        `UPDATE live_card_pending_links SET status = 'resolved', resolved_card_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [card_id, pendingId]
      );

      let saved = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [card_id]));
      await syncCardToPlanner(saved);
      const financeMap = await getLinkedFinanceMap([saved.finance_tx_id]);
      saved = computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [card_id]), financeMap.get(saved.finance_tx_id) || null));

      const allActive = await listCards({ status: 'active' });
      const { deck } = buildLiveDeck(allActive);
      return {
        success: true,
        action: 'updated',
        merged: true,
        pending_link_id: pendingId,
        card: saved,
        deck,
        deck_total: deck.length,
        message: `✓ 已将补充信息关联到「${saved.title}」`
      };
    });
  }

  async function dismissPendingLink(pendingId) {
    await ready;
    const res = await run(`UPDATE live_card_pending_links SET status = 'dismissed', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'`, [pendingId]);
    if (!res.changes) throw Object.assign(new Error('未找到待确认的关联请求'), { status: 404 });
    return { success: true };
  }

  async function completeCard(id, ref = '') {
    await ready;
    return serial(async () => {
      if (ref) {
        const active = await all("SELECT id,raw_text FROM live_cards WHERE status='active' AND deleted_at IS NULL AND kind <> 'medicine'");
        const matches = active.filter(row => orderRef(row.raw_text) === ref);
        if (matches.length !== 1) return null;
        id = matches[0].id;
      }
      const existing = await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!existing) throw Object.assign(new Error('未找到对应实时卡片'), { status: 404 });
      const nowIso = new Date().toISOString();
      await run(`UPDATE live_cards SET status = 'completed', completed_at = ?, urgent = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [nowIso, id]);
      if (existing.planner_task_id && await hasTable('planner_tasks')) {
        await run(`UPDATE planner_tasks SET done = 1, status = 'done' WHERE id = ?`, [existing.planner_task_id]);
      }
      const updated = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id]));
      return {
        success: true,
        card: updated,
        message: `✓ 已完成「${updated.title} · ${updated.primary_code}」`
      };
    });
  }

  async function deleteCard(id) {
    await ready;
    const existing = await get('SELECT id, planner_task_id FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) throw Object.assign(new Error('未找到对应实时卡片'), { status: 404 });
    const nowIso = new Date().toISOString();
    await run('UPDATE live_cards SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nowIso, id]);
    if (existing.planner_task_id && existing.planner_task_id.startsWith('planner_lc_') && await hasTable('planner_tasks')) {
      await run('UPDATE planner_tasks SET deleted_at = ? WHERE id = ?', [nowIso, existing.planner_task_id]);
    }
    return { success: true };
  }

  function computeReopenedExpiresAt(kind, existingExpiresAt) {
    const extendHours = kind === 'parcel' ? 72 : 24;
    const minExpiresMs = Date.now() + extendHours * 3600000;
    const curExpiresMs = existingExpiresAt ? Date.parse(existingExpiresAt) : NaN;
    if (!Number.isFinite(curExpiresMs) || curExpiresMs < minExpiresMs) {
      return new Date(minExpiresMs).toISOString();
    }
    return existingExpiresAt;
  }

  async function reopenCard(id) {
    await ready;
    return serial(async () => {
      const existing = await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!existing) throw Object.assign(new Error('未找到对应实时卡片'), { status: 404 });
      const nextExpires = computeReopenedExpiresAt(existing.kind, existing.expires_at);
      await run(
        `UPDATE live_cards SET status = 'active', completed_at = NULL, expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextExpires, id]
      );
      if (existing.planner_task_id && await hasTable('planner_tasks')) {
        await run(`UPDATE planner_tasks SET done = 0, status = 'pending', deleted_at = NULL WHERE id = ?`, [existing.planner_task_id]);
      }
      const updated = computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id])));
      return {
        success: true,
        card: updated,
        message: `↺ 已恢复「${updated.title} · ${updated.primary_code}」`
      };
    });
  }

  async function scheduleCard(id, { date, time } = {}) {
    await ready;
    const cleanDate = String(date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw Object.assign(new Error('请选择有效的日程日期（YYYY-MM-DD）'), { status: 400 });
    }
    const rawTime = String(time || '12:00').trim();
    const tm = rawTime.match(/^(\d{1,2}):(\d{2})$/);
    if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) {
      throw Object.assign(new Error('请填写有效的时间（HH:MM）'), { status: 400 });
    }
    const cleanTime = `${tm[1].padStart(2, '0')}:${tm[2]}`;
    const eventTime = `${cleanDate}T${cleanTime}:00+08:00`;

    return serial(async () => {
      const existing = await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!existing) throw Object.assign(new Error('未找到对应实时卡片'), { status: 404 });
      let details = {};
      try { details = JSON.parse(existing.details_json || '{}') || {}; } catch (_) {}
      details.planned_date = cleanDate;
      details.planned_time = cleanTime;

      const minExpires = new Date(Date.parse(eventTime) + 6 * 3600000).toISOString();
      const nextExpires = (!existing.expires_at || existing.expires_at < minExpires) ? minExpires : existing.expires_at;

      await run(
        `UPDATE live_cards SET status = 'active', completed_at = NULL, event_time = ?, expires_at = ?, details_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [eventTime, nextExpires, JSON.stringify(details), id]
      );
      const updatedRaw = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id]));
      await syncCardToPlanner(updatedRaw);
      const updated = computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id])));
      return {
        success: true,
        card: updated,
        message: `📅 已排入日程：${cleanDate} ${cleanTime} · ${updated.title}`
      };
    });
  }

  async function syncFromPlannerTask(taskId, { done, deleted, restored } = {}) {
    await ready;
    if (!taskId) return { synced: 0 };
    const matches = await all('SELECT * FROM live_cards WHERE planner_task_id = ?', [taskId]);
    if (!matches.length) return { synced: 0 };
    const nowIso = new Date().toISOString();
    let synced = 0;

    for (const row of matches) {
      if (deleted === true) {
        if (!row.deleted_at) {
          await run('UPDATE live_cards SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nowIso, row.id]);
          synced++;
        }
      } else if (restored === true) {
        if (row.deleted_at) {
          await run('UPDATE live_cards SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [row.id]);
          synced++;
        }
      } else if (typeof done === 'boolean' && !row.deleted_at) {
        if (done && row.status === 'active') {
          await run(`UPDATE live_cards SET status = 'completed', completed_at = ?, urgent = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [nowIso, row.id]);
          synced++;
        } else if (!done && (row.status === 'completed' || row.status === 'expired')) {
          const nextExpires = computeReopenedExpiresAt(row.kind, row.expires_at);
          await run(`UPDATE live_cards SET status = 'active', completed_at = NULL, expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [nextExpires, row.id]);
          synced++;
        }
      }
    }
    return { synced };
  }

  async function refreshFlightCard(id, options = {}) {
    await ready;
    const existingRow = id ? await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]) : null;
    if (!existingRow) throw Object.assign(new Error('未找到对应航班卡片'), { status: 404 });
    if (existingRow.kind !== 'flight') {
      return {
        success: true,
        refreshed: false,
        card: computeCardPriority(decorateRow(existingRow)),
        reason: '仅支持航班卡片刷新实时航显动态'
      };
    }
    if (shouldSkipRefreshCooldown(id, Boolean(options.force))) {
      return {
        success: true,
        refreshed: false,
        cached: true,
        card: computeCardPriority(decorateRow(existingRow)),
        reason: '近期已刷新过航班动态'
      };
    }

    const decorated = decorateRow(existingRow);
    const oldDetails = sanitizeCardDetails('flight', decorated.details);
    const eventDate = oldDetails.event_date || (existingRow.event_time ? String(existingRow.event_time).slice(0, 10) : '');
    const res = await fetchAeroDataBoxFlightStatus(oldDetails.flight_no, eventDate, options);
    markFlightRefreshed(id);

    if (!res.ok || !res.patch) {
      return {
        success: true,
        refreshed: false,
        unconfigured: Boolean(res.unconfigured),
        card: computeCardPriority(decorated),
        reason: res.reason || '暂未获取到最新航班动态'
      };
    }

    const manualLocked = new Set(Array.isArray(oldDetails._manual_fields) ? oldDetails._manual_fields : []);
    const liveAllowedFields = [
      'from_terminal',
      'to_terminal',
      'checkin_counter',
      'boarding_gate',
      'baggage_carousel',
      'ticket_status',
      'depart_time',
      'arrive_time'
    ];
    const nextDetails = { ...oldDetails };
    const updatedFields = [];
    for (const k of liveAllowedFields) {
      if (manualLocked.has(k)) continue;
      const incomingVal = res.patch[k];
      if (!incomingVal) continue;
      if (nextDetails[k] !== incomingVal) {
        nextDetails[k] = incomingVal;
        updatedFields.push(k);
      }
    }
    const sanitizedDetails = sanitizeCardDetails('flight', nextDetails);
    const rebuilt = buildRebuiltFields('flight', sanitizedDetails, existingRow, {});

    let nextEventTime = existingRow.event_time;
    let nextEndTime = existingRow.end_time;
    if (eventDate && sanitizedDetails.depart_time && !manualLocked.has('depart_time')) {
      nextEventTime = `${eventDate}T${sanitizedDetails.depart_time}:00+08:00`;
    }
    if (eventDate && sanitizedDetails.arrive_time && !manualLocked.has('arrive_time')) {
      let endIso = `${eventDate}T${sanitizedDetails.arrive_time}:00+08:00`;
      if (nextEventTime && Date.parse(endIso) < Date.parse(nextEventTime)) {
        endIso = new Date(Date.parse(endIso) + 86400000).toISOString();
      }
      nextEndTime = endIso;
    }

    await run(
      `UPDATE live_cards
       SET title = ?, subtitle = ?, primary_code = ?, badge_text = ?,
           event_time = COALESCE(?, event_time), end_time = COALESCE(?, end_time),
           details_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        manualLocked.has('title') ? existingRow.title : (rebuilt.title || existingRow.title),
        manualLocked.has('subtitle') ? existingRow.subtitle : (rebuilt.subtitle || existingRow.subtitle),
        manualLocked.has('primary_code') ? existingRow.primary_code : (rebuilt.primary_code || existingRow.primary_code),
        manualLocked.has('badge_text') ? existingRow.badge_text : (rebuilt.badge_text || existingRow.badge_text),
        nextEventTime,
        nextEndTime,
        JSON.stringify(sanitizedDetails),
        id
      ]
    );

    const saved = computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [id])));
    return {
      success: true,
      refreshed: true,
      updated_fields: updatedFields,
      card: saved
    };
  }

  async function refreshQueueCard(id, options = {}) {
    await ready;
    const existing = id ? await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [id]) : null;
    if (existing?.kind === 'flight') {
      return refreshFlightCard(id, options);
    }
    return {
      success: true,
      refreshed: false,
      card: existing ? computeCardPriority(decorateRow(existing)) : null,
      reason: '餐厅排队刷新功能已下线'
    };
  }

  async function refreshAllActiveQueues() {
    await ready;
    return { total: 0, refreshed: 0 };
  }

  // Medicine Plans CRUD
  async function listMedicinePlans() {
    await ready;
    const rows = await all('SELECT * FROM medicine_plans WHERE deleted_at IS NULL ORDER BY active DESC, created_at ASC');
    return rows.map(r => {
      let schedule_times = ['08:30'];
      let days_of_week = [];
      try { schedule_times = JSON.parse(r.schedule_times || '["08:30"]'); } catch (_) {}
      try { days_of_week = JSON.parse(r.days_of_week || '[]'); } catch (_) {}
      return { ...r, active: Number(r.active) === 1, sync_planner: Number(r.sync_planner) === 1, schedule_times, days_of_week };
    });
  }

  async function saveMedicinePlan(input = {}) {
    await ready;
    const name = String(input.name || '').trim();
    if (!name) throw Object.assign(new Error('请填写药品名称'), { status: 400 });
    const dosage = String(input.dosage || '1片').trim().slice(0, 40);
    const timingNote = String(input.timing_note || '').trim().slice(0, 60);
    const timesRaw = Array.isArray(input.schedule_times) ? input.schedule_times : String(input.schedule_times || '08:30').split(/[,，\s]+/);
    const scheduleTimes = timesRaw.map(t => String(t || '').trim()).filter(t => /^\d{1,2}:\d{2}$/.test(t)).map(t => (t.length === 4 ? `0${t}` : t));
    if (!scheduleTimes.length) throw Object.assign(new Error('请填写有效的服药时间（例如 08:30）'), { status: 400 });
    const days = Array.isArray(input.days_of_week) ? input.days_of_week.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : [];
    const active = input.active === false || input.active === 0 ? 0 : 1;
    const syncPlanner = input.sync_planner === false || input.sync_planner === 0 ? 0 : 1;
    const note = String(input.note || '').trim().slice(0, 200);

    const id = input.id || `medplan_${randomUUID().slice(0, 12)}`;
    const existing = await get('SELECT id FROM medicine_plans WHERE id = ? AND deleted_at IS NULL', [id]);
    if (existing) {
      await run(
        `UPDATE medicine_plans SET name = ?, dosage = ?, timing_note = ?, schedule_times = ?, days_of_week = ?, active = ?, sync_planner = ?, note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name, dosage, timingNote, JSON.stringify(scheduleTimes), JSON.stringify(days), active, syncPlanner, note, id]
      );
    } else {
      await run(
        `INSERT INTO medicine_plans (id, name, dosage, timing_note, schedule_times, days_of_week, active, sync_planner, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, name, dosage, timingNote, JSON.stringify(scheduleTimes), JSON.stringify(days), active, syncPlanner, note]
      );
    }
    if (active === 1) await materializeMedicineCards();
    return (await listMedicinePlans()).find(p => p.id === id);
  }

  async function deleteMedicinePlan(id) {
    await ready;
    const nowIso = new Date().toISOString();
    const res = await run('UPDATE medicine_plans SET deleted_at = ?, active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nowIso, id]);
    if (!res.changes) throw Object.assign(new Error('未找到该用药计划'), { status: 404 });
    return { success: true };
  }

  // Brand Links CRUD
  async function listBrandLinks() {
    await ensureBrandSeeded();
    return all('SELECT * FROM live_brand_links ORDER BY CASE WHEN link_type = \'wechat_miniprogram\' THEN 0 ELSE 1 END, display_name ASC');
  }

  async function saveBrandLink(input = {}) {
    await ensureBrandSeeded();
    const displayName = String(input.display_name || '').trim().slice(0, 50);
    const targetUrl = String(input.target_url || '').trim().slice(0, 500);
    if (!displayName || !targetUrl) throw Object.assign(new Error('请填写品牌名称和直达链接'), { status: 400 });
    const brandKey = String(input.brand_key || displayName).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '_').slice(0, 48) || randomUUID().slice(0, 8);
    const kind = CARD_KINDS.includes(input.kind) ? input.kind : 'any';
    const linkType = ['wechat_miniprogram', 'app_scheme', 'h5'].includes(input.link_type)
      ? input.link_type
      : (/^#小程序:\/\/|wxaurl\.cn|weixin:\/\/dl\/business/i.test(targetUrl) ? 'wechat_miniprogram' : /^https?:/i.test(targetUrl) ? 'h5' : 'app_scheme');
    const keywords = String(input.keywords || displayName).trim().slice(0, 200);
    const id = input.id || `blink_${brandKey}`;

    await run(
      `INSERT INTO live_brand_links (id, brand_key, display_name, kind, link_type, target_url, keywords, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(brand_key) DO UPDATE SET
         display_name = excluded.display_name,
         kind = excluded.kind,
         link_type = excluded.link_type,
         target_url = excluded.target_url,
         keywords = excluded.keywords,
         updated_at = CURRENT_TIMESTAMP`,
      [id, brandKey, displayName, kind, linkType, targetUrl, keywords]
    );
    return get('SELECT * FROM live_brand_links WHERE brand_key = ?', [brandKey]);
  }

  async function deleteBrandLink(id) {
    await ensureBrandSeeded();
    const res = await run('DELETE FROM live_brand_links WHERE id = ?', [id]);
    if (!res.changes) throw Object.assign(new Error('未找到该品牌直达链接'), { status: 404 });
    return { success: true };
  }

  async function enrichCardInPlace(cardId, rawText, options = {}) {
    await ready;
    const text = String(rawText || '').trim();
    if (!cardId || !text) return null;

    const existing = await get('SELECT * FROM live_cards WHERE id = ? AND deleted_at IS NULL', [cardId]);
    if (!existing || existing.status !== 'active' || disposition(text) || parcelRows(text).length) return null;

    const enriched = (options.preparsed_ai_card && options.preparsed_ai_card.kind === existing.kind)
      ? options.preparsed_ai_card
      : await parseLiveCardSmart(text, {
          app: options.app || existing.source_app,
          fallback_date: normalizeDateFromText(text),
          callAI: options.callAI,
          force_ai: true
        });
    if (!enriched || enriched.kind !== existing.kind) return decorateRow(existing);
    const isSupplemental = Boolean(options.isSupplementalUpdate);
    const allowAiOverride = Boolean(options.preferAiFields && !isSupplemental);
    // Do not let an AI pass on a partial screenshot replace a fused itinerary (unless explicitly marked as current supplemental update).
    if (['flight','train'].includes(existing.kind) && !hasExplicitDateInText(text) && existing.event_time && !isSupplemental && !allowAiOverride) return decorateRow(existing);

    const oldDetails = sanitizeCardDetails(existing.kind, (() => {
      try { return JSON.parse(existing.details_json || '{}') || {}; } catch { return {}; }
    })());
    const manualLocked = new Set(Array.isArray(oldDetails._manual_fields) ? oldDetails._manual_fields : []);
    const newCleanDetails = sanitizeCardDetails(enriched.kind, enriched.details);
    if (['flight','train'].includes(existing.kind)) {
      if (allowAiOverride) {
        const oldNo = String(oldDetails.flight_no || oldDetails.train_no || '').toUpperCase();
        const newNo = String(newCleanDetails.flight_no || newCleanDetails.train_no || '').toUpperCase();
        if (oldNo && newNo && oldNo !== newNo) return decorateRow(existing);
      } else {
        const match=matchActiveCard({...enriched,has_explicit_date:hasExplicitDateInText(text)},[decorateRow(existing)]);
        if(match.decision!=='auto_merge' || match.multi_passenger) return decorateRow(existing);
      }
    }
    const aiUpdatableFields = new Set([
      'from_airport', 'to_airport', 'from_terminal', 'to_terminal',
      'from_station', 'to_station', 'depart_time', 'arrive_time', 'duration',
      'boarding_gate', 'checkin_counter', 'boarding_time', 'baggage_carousel',
      'check_in_gate', 'platform_track', 'waiting_room', 'carriage',
      'seat', 'seat_class', 'cabin_class', 'booking_ref', 'passenger',
      'event_date', 'event_date_label',
      'event_name', 'venue', 'hall', 'valid_until', 'pickup_code',
      'station_name', 'brand'
    ]);
    const combinedDetails = { ...oldDetails };
    for (const [k, v] of Object.entries(newCleanDetails)) {
      if (k === '_manual_fields' || manualLocked.has(k)) continue;
      if (v === '' || v === null || v === undefined) continue;
      if (existing.kind === 'queue' && k === 'queue_no' && newCleanDetails.current_calling_no && combinedDetails.queue_no === newCleanDetails.current_calling_no) {
        combinedDetails[k] = v;
        continue;
      }
      if (combinedDetails[k] == null || combinedDetails[k] === '' || (allowAiOverride && aiUpdatableFields.has(k))) {
        combinedDetails[k] = v;
      }
    }
    const mergedDetails = sanitizeCardDetails(existing.kind, combinedDetails);
    const rebuilt = buildRebuiltFields(existing.kind, mergedDetails, existing, enriched);
    const allowAiTiming = Boolean(allowAiOverride && enriched.has_explicit_date !== false && enriched.event_time);
    const nextEventTime = allowAiTiming ? enriched.event_time : (existing.event_time || enriched.event_time);
    const nextEndTime = allowAiTiming ? (enriched.end_time || existing.end_time) : (existing.end_time || enriched.end_time);
    const nextExpiresAt = allowAiTiming ? (enriched.expires_at || existing.expires_at) : (existing.expires_at || enriched.expires_at);
    const resolvedDeepLink = manualLocked.has('deep_link')
      ? existing.deep_link
      : await resolveDeepLink({
          kind: enriched.kind,
          title: rebuilt.title || existing.title,
          source_app: enriched.source_app || existing.source_app,
          details: mergedDetails,
          subtitle: rebuilt.subtitle || existing.subtitle,
          raw_text: text,
          track_url: enriched.track_url || existing.track_url,
          explicit_deep_link: enriched.deep_link || ''
        });

    await serial(async () => {
      const current = await get('SELECT * FROM live_cards WHERE id = ?', [cardId]);
      if (!current || current.deleted_at || current.status !== 'active' ||
          current.raw_text !== existing.raw_text || current.details_json !== existing.details_json ||
          current.updated_at !== existing.updated_at) return;
      await run(
        `UPDATE live_cards
         SET title = ?, subtitle = ?, primary_code = ?, badge_text = ?,
             event_time = COALESCE(?, event_time), end_time = COALESCE(?, end_time),
             expires_at = COALESCE(?, expires_at), details_json = ?,
             source_app = COALESCE(NULLIF(?, ''), source_app),
             parse_method = 'ai',
             deep_link = COALESCE(NULLIF(?, ''), deep_link),
             dedupe_key = COALESCE(NULLIF(?, ''), dedupe_key),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          manualLocked.has('title') ? existing.title : (rebuilt.title || existing.title),
          manualLocked.has('subtitle') ? existing.subtitle : (rebuilt.subtitle || existing.subtitle),
          manualLocked.has('primary_code') ? existing.primary_code : (rebuilt.primary_code || existing.primary_code),
          manualLocked.has('badge_text') ? existing.badge_text : (rebuilt.badge_text || existing.badge_text),
          nextEventTime,
          nextEndTime,
          nextExpiresAt,
          JSON.stringify(mergedDetails),
          enriched.source_app || '',
          resolvedDeepLink,
          rebuilt.dedupe_key || existing.dedupe_key || '',
          cardId
        ]
      );
      const updated = decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [cardId]));
      await syncCardToPlanner(updated);
    });

    return computeCardPriority(decorateRow(await get('SELECT * FROM live_cards WHERE id = ?', [cardId])));
  }

  return {
    ready,
    bootstrap,
    listCards,
    handleDisposition,
    ingestInput,
    enrichCardInPlace,
    listPendingLinks,
    resolvePendingLink,
    dismissPendingLink,
    updateCard,
    completeCard,
    reopenCard,
    scheduleCard,
    syncFromPlannerTask,
    linkFinanceTransactionReverse,
    deleteCard,
    refreshFlightCard,
    refreshQueueCard,
    refreshAllActiveQueues,
    materializeMedicineCards,
    autoExpireCards,
    listMedicinePlans,
    saveMedicinePlan,
    deleteMedicinePlan,
    listBrandLinks,
    saveBrandLink,
    deleteBrandLink,
    resolveDeepLink
  };
}

module.exports = {
  createLiveCardsService,
  computeCardPriority,
  buildLiveDeck,
  isSafePublicHttpUrl,
  DEFAULT_BRAND_LINKS
};
