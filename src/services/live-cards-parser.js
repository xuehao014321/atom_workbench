'use strict';

const http = require('node:http');
const https = require('node:https');
const { isTestEnv } = require('./finance-parser');
const getDeepSeekConfig = () => ({
  apiKey: String(process.env.DEEPSEEK_API_KEY || '').trim(),
  baseUrl: String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(),
  model: String(process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim()
});

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 8 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

const CARD_KINDS = ['parcel', 'food', 'queue', 'train', 'flight', 'ticket', 'medicine'];

const KIND_META = {
  parcel: { label: '快递取件', short: '快递', icon: 'shippingbox.fill', emoji: '📦', colorToken: 'amber' },
  food: { label: '餐饮取餐', short: '取餐', icon: 'cup.and.saucer.fill', emoji: '🧋', colorToken: 'coral' },
  queue: { label: '餐厅排队', short: '排队', icon: 'person.2.wave.2.fill', emoji: '🍽️', colorToken: 'amber' },
  train: { label: '火车高铁', short: '高铁', icon: 'tram.fill', emoji: '🚄', colorToken: 'aqua' },
  flight: { label: '航班出行', short: '航班', icon: 'airplane', emoji: '✈️', colorToken: 'indigo' },
  ticket: { label: '电影演出', short: '票务', icon: 'ticket.fill', emoji: '🎬', colorToken: 'lavender' },
  medicine: { label: '用药提醒', short: '用药', icon: 'pills.fill', emoji: '💊', colorToken: 'mint' }
};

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

function normalizeDateFromText(text, fallbackDate = null) {
  const s = String(text || '');
  let m = s.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  m = s.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const year = (fallbackDate || getTodayDateStr()).slice(0, 4);
    return `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate) ? fallbackDate : getTodayDateStr();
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

// =========================================================
// 1. 📦 快递取件四段式精准解析
// =========================================================
function parseParcelText(text, options = {}) {
  const parcelTrigger = /(取件码|提货码|取货码|菜鸟驿站|丰巢|兔喜|近邻宝|妈妈驿站|蜜罐|快递柜|智能柜|自提柜|代收点|中邮速递易|小兵驿站|驿站|快递.*?(?:已到|到达|已放入|已存入|货架|格口))/i;
  if (!parcelTrigger.test(text)) return null;

  // 1) 取件码：支持 3-2-1048、12-3-45、A-2-108、A102、6-8位数字
  let pickupCode = '';
  const codePatterns = [
    /(?:取件码|提货码|取货码|取码|取件号)[：:\s为是【\[]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,4}\d{3,8}|\d{4,8})/,
    /凭[：:\s]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|\d{5,8})/,
    /(?<![\d-])(\d{1,3}-\d{1,2}-\d{2,6})(?![\d-])/,
    /取[：:\s]*([A-Za-z0-9-]{4,12})/
  ];
  for (const re of codePatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      pickupCode = m[1].trim();
      break;
    }
  }
  if (!pickupCode) return null;

  // 2) 快递公司
  const courierMatch = text.match(/(顺丰(?:速运)?|京东(?:物流|快递)?|中通|圆通|韵达|申通|极兔|邮政|EMS|德邦|菜鸟裹裹|丹鸟|丰网)/i);
  const courier = courierMatch ? courierMatch[1].replace(/快递|物流|速运/, '') : '';

  // 3) 驿站 / 柜品牌完整名字（优先带分店括号的完整名称，避免被开头【菜鸟驿站】前缀截断）
  let stationName = '';
  const stationPatterns = [
    /(菜鸟驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(丰巢(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(兔喜生活(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(妈妈驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）))/,
    /(菜鸟驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(丰巢(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(兔喜生活(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(妈妈驿站(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(近邻宝(?:智能)?(?:快递)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(京东自提柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(顺丰(?:速运)?(?:智能)?柜(?:\([^)）\n]{1,30}\)|（[^）\n]{1,30}）)?)/,
    /(蜜罐(?:智能)?(?:快递)?柜|中邮速递易|速递易|小兵驿站|熊猫快收)/,
    /([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:驿站|快递柜|智能柜|自提柜|代收点)(?:\([^)）\n]{1,24}\)|（[^）\n]{1,24}）)?)/
  ];
  for (const re of stationPatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const cand = m[1].replace(/^您的|^已到|^已到达|^存放于|^存入|^位于|^至|^到/, '').trim();
      if (cand && cand.length >= 2 && cand.length <= 42) {
        stationName = cand.replace(/（/g, '(').replace(/）/g, ')');
        break;
      }
    }
  }
  if (!stationName) {
    const bracketTag = text.match(/^[【\[]([^】\]\n]{2,20})[】\]]/);
    if (bracketTag && !/顺丰|中通|圆通|韵达|申通|极兔|京东/.test(bracketTag[1])) {
      stationName = bracketTag[1].trim();
    }
  }

  // 4) 柜号 / 货架 / 格口
  let cabinetInfo = '';
  const cabParts = [];
  const cabMatch = text.match(/(\d+\s*号(?:快递)?柜(?:\s*[A-Za-z0-9一二三四]+\s*[区排列组]\s*\d+\s*格口?)?|\d+\s*号(?:智能)?柜(?:[大小中]号?格(?:口)?)?|[A-Za-z0-9]+\s*号?货?架(?:\s*\d+\s*层)?|\d+\s*号货架(?:\s*\d+\s*层)?|[A-Za-z0-9]+\s*区\s*\d+\s*格口?)/i);
  if (cabMatch && cabMatch[1]) {
    cabParts.push(cabMatch[1].replace(/\s+/g, ''));
  } else {
    const slotMatch = text.match(/([大小中](?:号)?格(?:口)?)/);
    if (slotMatch) cabParts.push(slotMatch[1]);
  }
  cabinetInfo = cabParts.join(' ');

  // 5) 具体地点楼栋/地址
  let location = '';
  const addrExplicit = text.match(/(?:地址|地点|位置|驿站地址|自提点)[：:\s]*([^，,。；;\n]{3,40})/);
  if (addrExplicit && addrExplicit[1]) {
    location = addrExplicit[1].trim();
  } else {
    const locMatches = text.match(/(?:至|到|位于|存放在|存入|暂存(?:于|在)?)\s*([^，,。；;\n]{3,42})/g) || [];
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

  // 清理 location 中混入的柜号
  if (location && cabinetInfo && location.includes(cabinetInfo)) {
    location = location.replace(cabinetInfo, '').replace(/[，,\s]+$/, '').trim();
  }

  const tailMatch = text.match(/尾号\s*[:：]?\s*(\d{4})/);
  const trackingTail = tailMatch ? tailMatch[1] : '';
  const platformMatch = text.match(/(菜鸟(?:驿站)?|丰巢|顺丰|京东(?:快递)?|淘宝|天猫|闲鱼|咸鱼|拼多多|得物|盒马|Shopee|Lazada)/i);
  const platform = platformMatch ? platformMatch[1].replace(/驿站|快递/, '') : '';
  const urls = extractUrls(text);

  const title = stationName || (courier ? `${courier}包裹` : '快递驿站');
  const subtitleParts = [location, cabinetInfo, courier ? `${courier}${trackingTail ? `(${trackingTail})` : ''}` : ''].filter(Boolean);

  return {
    kind: 'parcel',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subtitleParts.join(' · '), 120),
    primary_code: cleanStr(pickupCode, 32),
    badge_text: cleanStr(cabinetInfo || (courier ? `${courier}待取` : '待取件'), 32),
    urgent: false,
    event_time: null,
    end_time: null,
    expires_at: addHoursIso(new Date().toISOString(), 72),
    source_app: cleanStr(options.app || stationName || platform || courier || '', 40),
    parse_method: 'rule',
    details: {
      pickup_code: pickupCode,
      station_name: stationName || '快递驿站',
      location: location || '',
      cabinet_info: cabinetInfo || '',
      courier: courier || '',
      tracking_tail: trackingTail,
      platform
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `parcel:${pickupCode.toUpperCase()}:${stationName || courier || 'station'}`,
    confidence: 0.92
  };
}

// =========================================================
// 2. 🍽️ 餐厅排队解析（严格零假进度）
// =========================================================
function parseQueueText(text, options = {}) {
  const queueTrigger = /(餐厅排队|排队叫号|等位|大众点评.*?(?:排|桌|号)|美味不用等|前面(?:还有)?\s*\d+\s*桌|前方(?:还有)?\s*\d+\s*桌|还需等待.*?\d+\s*桌|(?:小桌|中桌|大桌|包厢)\s*[A-Za-z]?\d{1,5}|排号\s*[A-Za-z]?\d{1,5}.*?(?:桌|火锅|烤肉|餐厅|请前往))/i;
  if (!queueTrigger.test(text)) return null;

  let queueNo = '';
  const qNoMatch = text.match(/(?:排号|排队号|等位号|取号(?:成功)?[：:\s]*|号码)[：:\s为是]*([A-Za-z]?\d{1,5})/)
    || text.match(/(?:小桌|中桌|大桌|卡座)[：:\s]*([A-Za-z]?\d{1,5})/);
  if (qNoMatch) queueNo = qNoMatch[1].trim().toUpperCase();

  const tablesMatch = text.match(/(?:前方|前面|前面还有|前方还有|还有|等待)\s*(\d{1,3})\s*桌/);
  const tablesAhead = tablesMatch ? Number(tablesMatch[1]) : null;

  const waitMatch = text.match(/(?:预计等待|预计还需|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;

  const calling = /(已叫号|请就餐|请前往就餐|请立即前往|过号)/.test(text);
  const queueStatus = calling ? 'calling' : (tablesAhead !== null && tablesAhead <= 3 ? 'near' : 'waiting');

  const tableTypeMatch = text.match(/(小桌|中桌|大桌|双人桌|四人桌|包厢|吧台)/);
  const tableType = tableTypeMatch ? tableTypeMatch[1] : '';

  let restaurant = '';
  const restPatterns = [
    /(?:大众点评排队|美味不用等|海底捞|排队成功|等位成功)[】\]：\s]*([^\n，,。；;]{2,28}?(?:\([^)）]{1,18}\))?)(?=\s*(?:排号|排队|等位|取号|小桌|中桌|大桌|前方))/,
    /^([^\n【\[，,]{2,26}(?:\([^)）]{1,18}\))?)\s*(?:排号|排队|等位|取号)/,
    /(?:门店|餐厅|店铺)[：:\s]*([^\n，,。]{2,30})/
  ];
  for (const re of restPatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const cand = m[1].replace(/^【.*?】/, '').replace(/^(?:您的|您已|在)\s*/, '').trim();
      if (cand && !/^(?:大众点评|美味不用等|排号|等位)$/.test(cand)) {
        restaurant = cand;
        break;
      }
    }
  }
  if (!restaurant) restaurant = options.app && !/微信|短信/.test(options.app) ? options.app : '餐厅排队';

  const urls = extractUrls(text);
  const trackUrl = urls.find(u => /dianping|mwee|meituan|haidilao|queue|wait/i.test(u)) || urls[0] || '';
  const urgent = queueStatus === 'calling' || (tablesAhead !== null && tablesAhead <= 3);
  const badge = queueStatus === 'calling' ? '请就餐' : (tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '排队中');
  const subParts = [tableType, tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '', waitMinutes !== null ? `约 ${waitMinutes} 分钟` : ''].filter(Boolean);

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
    source_app: cleanStr(options.app || (/dianping|大众点评/i.test(text) ? '大众点评' : ''), 40),
    parse_method: 'rule',
    details: {
      restaurant,
      queue_no: queueNo,
      table_type: tableType,
      tables_ahead: tablesAhead,
      wait_minutes: waitMinutes,
      queue_status: queueStatus
    },
    track_url: trackUrl,
    deep_link: trackUrl,
    dedupe_key: `queue:${restaurant}:${queueNo || 'active'}`,
    confidence: queueNo || tablesAhead !== null ? 0.9 : 0.78
  };
}

// =========================================================
// 3. 🧋 餐饮取餐解析（严格零假杯数）
// =========================================================
const KNOWN_FOOD_BRANDS = /(霸王茶姬|瑞幸咖啡|瑞幸|luckin|喜茶|HEYTEA|星巴克|Starbucks|库迪咖啡|库迪|蜜雪冰城|茶百道|古茗|奈雪的茶|奈雪|沪上阿姨|茶颜悦色|爷爷不泡茶|麦当劳|McDonald's|肯德基|KFC|必胜客|汉堡王|塔斯汀|萨莉亚|CoCo都可|一点点)/i;

function parseFoodText(text, options = {}) {
  const foodTrigger = /(取餐码|取茶码|取杯码|取餐号|饮品码|自取台|外卖柜|制作中|已出餐|请取餐|前方(?:还有)?\s*\d+\s*杯)|霸王茶姬|瑞幸|喜茶|星巴克|库迪|蜜雪冰城|茶百道|古茗|奈雪|麦当劳|肯德基/i;
  if (!foodTrigger.test(text)) return null;

  let pickupCode = '';
  const codePatterns = [
    /(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)[：:\s为是#【\[]*([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})/,
    /#([A-Za-z]?\d{2,5})\b/
  ];
  for (const re of codePatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      pickupCode = m[1].trim().toUpperCase();
      break;
    }
  }
  const cupsMatch = text.match(/(?:前方|前面|前面还有|前方还有|还有)\s*(\d{1,3})\s*杯/);
  const cupsAhead = cupsMatch ? Number(cupsMatch[1]) : null;
  const waitMatch = text.match(/(?:预计等待|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;

  if (!pickupCode && cupsAhead === null) return null;

  let brand = '';
  const brandStoreMatch = text.match(new RegExp(`(${KNOWN_FOOD_BRANDS.source}(?:\\([^)）\\n]{1,20}\\)|（[^）\\n]{1,20}）|\\s*[\\u4e00-\\u9fa5A-Za-z0-9]{1,10}店)?)`, 'i'));
  if (brandStoreMatch) {
    brand = brandStoreMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
  }
  if (!brand) {
    const m = text.match(/^【?([^\n】\]，,]{2,20})】?\s*(?:取餐|取茶|订单|制作)/);
    if (m) brand = m[1].trim();
  }
  if (!brand) brand = '餐饮取餐';

  let items = '';
  const itemMatch = text.match(/(?:商品|餐品|饮品|点单内容|内容)[：:\s]*([^\n，,；;]{2,48})/);
  if (itemMatch) {
    items = itemMatch[1].trim();
  } else {
    const drinkMatch = text.match(/([\u4e00-\u9fa5]{2,12}(?:拿铁|美式|摩卡|绝弦|乌龙|果茶|奶茶|柠檬茶|可乐|汉堡|套餐)(?:\([^)）\n]{1,16}\))?)/);
    if (drinkMatch) items = drinkMatch[1].trim();
  }

  let pickupSpot = '';
  const spotMatch = text.match(/(外卖柜\s*[A-Za-z0-9-]*\d*号?格?|自取台|取餐台|取茶区|取餐口|\d+号柜)/);
  if (spotMatch) pickupSpot = spotMatch[1].replace(/\s+/g, '');

  const ready = /(请取餐|请取茶|制作完成|已出餐|待取餐|已放入外卖柜|已做好)/.test(text);
  const foodStatus = ready ? 'ready' : (cupsAhead !== null && cupsAhead <= 2 ? 'near' : 'preparing');
  const urgent = foodStatus === 'ready' || (cupsAhead !== null && cupsAhead <= 2);
  const badge = foodStatus === 'ready' ? '请取餐' : (cupsAhead !== null ? `前方 ${cupsAhead} 杯` : '制作中');
  const urls = extractUrls(text);

  const subParts = [items, pickupSpot, cupsAhead !== null ? `前方 ${cupsAhead} 杯` : '', waitMinutes !== null ? `约 ${waitMinutes} 分钟` : ''].filter(Boolean);

  return {
    kind: 'food',
    title: cleanStr(brand, 64),
    subtitle: cleanStr(subParts.join(' · ') || '取餐待领取', 120),
    primary_code: cleanStr(pickupCode || badge, 24),
    badge_text: badge,
    urgent,
    event_time: null,
    end_time: null,
    expires_at: addHoursIso(new Date().toISOString(), 4),
    source_app: cleanStr(options.app || brand.replace(/\(.*\)/, ''), 40),
    parse_method: 'rule',
    details: {
      brand,
      pickup_code: pickupCode,
      items,
      cups_ahead: cupsAhead,
      wait_minutes: waitMinutes,
      pickup_spot: pickupSpot,
      food_status: foodStatus
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `food:${brand.replace(/\(.*\)/, '')}:${pickupCode || 'order'}`,
    confidence: pickupCode ? 0.91 : 0.78
  };
}

// =========================================================
// 4. 🚄 火车高铁解析
// =========================================================
function parseTrainText(text, options = {}) {
  const trainNoMatch = text.match(/\b([GDZTKCLSY]\d{1,4}|ETS\s?\d{3,4})\b/i);
  const railTrigger = /(12306|铁路|高铁|动车|检票口|车厢|二等座|一等座|商务座|硬卧|软卧|次列车|\d{1,2}车\d{1,3}[A-Fa-f]?号?|站\s*\d{1,2}:\d{2}开)/.test(text);
  if (!trainNoMatch || !railTrigger) return null;

  const trainNo = trainNoMatch[1].replace(/\s+/g, '').toUpperCase();
  const eventDate = normalizeDateFromText(text, options.fallback_date);

  let fromStation = '';
  let toStation = '';
  let departTime = '';
  let arriveTime = '';

  const routeWithTime = text.match(/([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(\d{1,2}:\d{2})\s*(?:开|发车|出发)?\s*[-–—~至到→>]+\s*([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(\d{1,2}:\d{2})?\s*(?:到|到达)?/);
  if (routeWithTime) {
    fromStation = routeWithTime[1];
    departTime = routeWithTime[2];
    toStation = routeWithTime[3];
    arriveTime = routeWithTime[4] || '';
  } else {
    const routeOnly = text.match(/([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(?:[-–—~→>]+|至|到)\s*([\u4e00-\u9fa5]{2,8}?)(?:站)/);
    if (routeOnly) {
      fromStation = routeOnly[1];
      toStation = routeOnly[2];
    }
    const tMatch = text.match(/(\d{1,2}:\d{2})\s*(?:开|发车|出发)/);
    if (tMatch) departTime = tMatch[1];
    const arrMatch = text.match(/(\d{1,2}:\d{2})\s*(?:到达|到)/);
    if (arrMatch) arriveTime = arrMatch[1];
  }

  const gateMatch = text.match(/检票口[：:\s为是]*([A-Za-z0-9-]+(?:\s*,\s*[A-Za-z0-9-]+)?)/);
  const checkInGate = gateMatch ? gateMatch[1].replace(/\s+/g, '') : '';

  let carriage = '';
  let seat = '';
  const carSeat = text.match(/(\d{1,2})\s*车(?:厢)?\s*(\d{1,3}[A-Za-z]?)号?(?:\s*(商务座|一等座|二等座|硬座|硬卧|软卧))?/);
  if (carSeat) {
    carriage = `${carSeat[1].padStart(2, '0')}车`;
    seat = carSeat[2].toUpperCase();
  }
  const seatClass = carSeat?.[3] || (text.match(/(商务座|一等座|二等座|硬座|硬卧|软卧)/)?.[1] || '');

  const eventTime = buildIsoDateTime(eventDate, departTime);
  const endTime = buildIsoDateTime(eventDate, arriveTime);
  const expiresAt = endTime ? addHoursIso(endTime, 2) : (eventTime ? addHoursIso(eventTime, 6) : addHoursIso(new Date().toISOString(), 24));

  const routeTitle = (fromStation && toStation) ? `${trainNo} · ${fromStation}→${toStation}` : `${trainNo} 次列车`;
  const subParts = [
    checkInGate ? `检票口 ${checkInGate}` : '',
    carriage && seat ? `${carriage} ${seat}` : (carriage || seat),
    departTime ? `${departTime}发` : '',
    seatClass
  ].filter(Boolean);

  const urls = extractUrls(text);
  const platformMatch = text.match(/(携程|飞猪|去哪儿|同程|铁路12306|12306)/i);
  const platform = platformMatch ? platformMatch[1] : '';

  return {
    kind: 'train',
    title: cleanStr(routeTitle, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 行程`, 120),
    primary_code: cleanStr(checkInGate ? `检票 ${checkInGate}` : trainNo, 24),
    badge_text: cleanStr(checkInGate ? `检票口 ${checkInGate}` : (departTime || '高铁'), 32),
    urgent: false,
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    source_app: cleanStr(options.app || platform || '铁路12306', 40),
    parse_method: 'rule',
    details: {
      train_no: trainNo,
      event_date: eventDate,
      from_station: fromStation,
      to_station: toStation,
      depart_time: departTime,
      arrive_time: arriveTime,
      check_in_gate: checkInGate,
      carriage,
      seat,
      seat_class: seatClass,
      platform
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `train:${trainNo}:${eventDate}`,
    confidence: 0.92
  };
}

// =========================================================
// 5. ✈️ 航班信息解析
// =========================================================
function parseFlightText(text, options = {}) {
  const avTrigger = /(航班|登机口|航站楼|起飞|航空|机场|航旅纵横|Boarding|Gate|Terminal|Flight|AirAsia|Malaysia Airlines|Air China|China Southern)/i;
  if (!avTrigger.test(text)) return null;

  const flightNoMatch = text.match(/\b([A-Z]{2}\d{2,4}|[A-Z]\d\d{2,4})\b/);
  if (!flightNoMatch) return null;
  const flightNo = flightNoMatch[1].toUpperCase();
  const eventDate = normalizeDateFromText(text, options.fallback_date);

  const airlineMatch = text.match(/(亚航|马航|国航|南航|东航|海航|厦航|川航|深航|春秋航空|吉祥航空|新加坡航空|AirAsia|Malaysia Airlines)/i);
  const airline = airlineMatch ? airlineMatch[1] : '';

  let fromAirport = '';
  let fromTerminal = '';
  let toAirport = '';
  let toTerminal = '';
  let departTime = '';
  let arriveTime = '';

  const routeMatch = text.match(/([\u4e00-\u9fa5A-Za-z]{2,12}?)(?:机场)?\s*(T\d|[12]号航站楼)?\s*(\d{1,2}:\d{2})\s*(?:起飞|出发)?\s*[-–—~至到→>]+\s*([\u4e00-\u9fa5A-Za-z]{2,12}?)(?:机场)?\s*(T\d|[12]号航站楼)?\s*(\d{1,2}:\d{2})?\s*(?:到达|降落|落地)?/);
  if (routeMatch) {
    fromAirport = routeMatch[1];
    fromTerminal = routeMatch[2] || '';
    departTime = routeMatch[3];
    toAirport = routeMatch[4];
    toTerminal = routeMatch[5] || '';
    arriveTime = routeMatch[6] || '';
  } else {
    const depTimeM = text.match(/(\d{1,2}:\d{2})\s*(?:起飞|出发)/);
    if (depTimeM) departTime = depTimeM[1];
    const arrTimeM = text.match(/(\d{1,2}:\d{2})\s*(?:到达|落地)/);
    if (arrTimeM) arriveTime = arrTimeM[1];
  }

  const gateMatch = text.match(/(?:登机口|Boarding\s*Gate|Gate)[：:\s为是]*([A-Za-z0-9]+)/i);
  const boardingGate = gateMatch ? gateMatch[1].toUpperCase() : '';
  const counterMatch = text.match(/(?:值机柜台|柜台|Counter)[：:\s为是]*([A-Za-z0-9-]+)/i);
  const checkinCounter = counterMatch ? counterMatch[1].toUpperCase() : '';
  const seatMatch = text.match(/(?:座位|Seat)[：:\s为是]*(\d{1,2}[A-Za-z])/i);
  const seat = seatMatch ? seatMatch[1].toUpperCase() : '';

  const eventTime = buildIsoDateTime(eventDate, departTime);
  const endTime = buildIsoDateTime(eventDate, arriveTime);
  const expiresAt = endTime ? addHoursIso(endTime, 3) : (eventTime ? addHoursIso(eventTime, 10) : addHoursIso(new Date().toISOString(), 36));

  const title = (fromAirport && toAirport)
    ? `${flightNo} · ${fromAirport}${fromTerminal ? ' ' + fromTerminal : ''}→${toAirport}${toTerminal ? ' ' + toTerminal : ''}`
    : `${airline ? airline + ' ' : ''}${flightNo}`;
  const subParts = [
    boardingGate ? `登机口 ${boardingGate}` : '',
    checkinCounter ? `柜台 ${checkinCounter}` : '',
    seat ? `座位 ${seat}` : '',
    departTime ? `${departTime}起飞` : ''
  ].filter(Boolean);

  const flightPlatformMatch = text.match(/(携程|飞猪|去哪儿|同程|飞常准|航旅纵横)/i);
  const flightPlatform = flightPlatformMatch ? flightPlatformMatch[1] : '';

  return {
    kind: 'flight',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 航班`, 120),
    primary_code: cleanStr(boardingGate ? `Gate ${boardingGate}` : flightNo, 24),
    badge_text: cleanStr(boardingGate ? `登机口 ${boardingGate}` : (departTime || '航班'), 32),
    urgent: false,
    event_time: eventTime,
    end_time: endTime,
    expires_at: expiresAt,
    source_app: cleanStr(options.app || flightPlatform || airline || '航旅纵横', 40),
    parse_method: 'rule',
    details: {
      flight_no: flightNo,
      airline,
      event_date: eventDate,
      from_airport: fromAirport,
      from_terminal: fromTerminal,
      to_airport: toAirport,
      to_terminal: toTerminal,
      depart_time: departTime,
      arrive_time: arriveTime,
      boarding_gate: boardingGate,
      checkin_counter: checkinCounter,
      seat,
      platform: flightPlatform
    },
    track_url: extractUrls(text)[0] || '',
    deep_link: '',
    dedupe_key: `flight:${flightNo}:${eventDate}`,
    confidence: 0.91
  };
}

// =========================================================
// 6. 🎬🎫 通用票务 & 团购券解析（支持任意平台，区分演出场次与有效期团购券）
// =========================================================
function parseTicketText(text, options = {}) {
  const trigger = /(电影|影城|影院|演出|演唱会|话剧|音乐会|脱口秀|淘票票|猫眼|大麦|纷玩岛|秀动|GSC|TGV|\d+\s*排\s*\d+\s*座|取票码|核销码|团购券|代金券|优惠券|套餐券|消费券|兑换码|券码|电子票|入场码|预约码|凭证码|消费码|抖音团购|美团团购|大众点评团购|小红书.*券|Klook|Voucher|Redemption\s*Code|Booking\s*Ref|有效期至)/i;
  if (!trigger.test(text) || /取件码|菜鸟|丰巢|兔喜|近邻宝/.test(text)) return null;

  const eventDate = normalizeDateFromText(text, options.fallback_date);

  // 1) 提取有效期 valid_until
  let validUntil = '';
  const validMatch = text.match(/(?:有效期至|有效日期至|过期时间|到期日|截止至|Valid\s*(?:until|thru|to))[：:\s]*((?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)|(?:\d{1,2}月\d{1,2}日))/i);
  if (validMatch && validMatch[1]) {
    validUntil = normalizeDateFromText(validMatch[1], options.fallback_date);
  } else {
    const daysMatch = text.match(/(?:有效期|有效天数|剩余)\s*(\d{1,3})\s*天/);
    if (daysMatch) {
      const days = Number(daysMatch[1]);
      if (days > 0 && days <= 1095) {
        validUntil = getTodayDateStr();
        const dt = new Date(`${validUntil}T00:00:00+08:00`);
        validUntil = new Date(dt.getTime() + days * 86400000).toISOString().slice(0, 10);
      }
    }
  }

  // 2) 提取核销码 / 券码 / 取票码（优先完整提取含空格的分组数字码如 "6291 8832"）
  let pickupCode = '';
  const codeMatch = text.match(/(?:取票码|核销码|兑票码|兑换码|券码|消费码|入场码|预约码|凭证码|验证码|Voucher\s*Code|Redemption\s*Code|Booking\s*Ref(?:\s*No\.?)?|Code)[：:\s为是#]*([A-Za-z0-9](?:[\d ]{2,20}\d|[A-Za-z0-9-]{2,22}))/i);
  if (codeMatch && codeMatch[1]) {
    pickupCode = codeMatch[1].replace(/\s+/g, '').trim();
  }

  // 3) 判定类型：show（固定开场场次） vs voucher（有效期团购券/消费券）
  const venueMatch = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,20}(?:影城|影院|剧院|剧场|体育馆|体育中心|Livehouse|Cinema)(?:\([^)）\n]{1,16}\))?)/i);
  const venueRaw = venueMatch ? venueMatch[1].trim() : '';
  const storeMatch = !venueRaw ? text.match(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,24}(?:店|门店|分店))(?:\s*可用)?/) : null;
  const venue = venueRaw || (storeMatch ? storeMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim() : '');

  const hallMatch = text.match(/((?:IMAX|杜比|CINITY|激光|巨幕)?\s*\d+\s*号?厅|(?:IMAX|杜比)厅)/i);
  const hall = hallMatch ? hallMatch[1].replace(/\s+/g, '') : '';

  const seatMatch = text.match(/(\d{1,2}\s*排\s*\d{1,2}\s*座(?:\s*,\s*\d{1,2}\s*排\s*\d{1,2}\s*座)*)/i);
  const seat = seatMatch ? seatMatch[1].replace(/\s+/g, '') : '';

  // 只抓非“有效期/过期时间”里的开场时间 HH:MM
  const cleanedForShowTime = text.replace(/(?:有效期至|有效日期至|过期时间|到期日)[^\n,，。]*/g, '');
  const timeMatch = cleanedForShowTime.match(/\b(\d{1,2}:\d{2})\b/);
  const startTime = timeMatch ? timeMatch[1] : '';

  const isShowKeyword = /(电影|影城|影院|演出|演唱会|话剧|音乐会|脱口秀|淘票票|猫眼|大麦|纷玩岛|秀动|GSC|TGV|\d+\s*排\s*\d+\s*座|号厅|IMAX|杜比)/i.test(text);
  const isVoucherKeyword = /(团购券|代金券|优惠券|套餐券|消费券|兑换码|券码|抖音团购|美团团购|大众点评团购|小红书|Klook|Voucher|Redemption|有效期至|套餐|可用)/i.test(text);
  const subtype = (seat || hall || (isShowKeyword && !isVoucherKeyword)) ? 'show' : (isVoucherKeyword || validUntil ? 'voucher' : (startTime ? 'show' : 'voucher'));

  // 4) 识别来源平台（覆盖 12 大主流 App + 任意平台兜底）
  const platformMatch = text.match(/(美团(?:团购)?|抖音(?:团购)?|大众点评|小红书|淘宝(?:团购)?|天猫|闲鱼|咸鱼|京东|拼多多|携程|飞猪|去哪儿|滴滴|高德|饿了么|盒马|得物|哈啰|Foodpanda|Grab|Shopee|Lazada|TNG|Klook|猫眼(?:电影)?|淘票票|大麦|微信小店)/i);
  const platform = cleanStr(options.app || (platformMatch ? platformMatch[1].replace(/团购|电影/, '') : ''), 40);

  // 5) 识别票/券名称
  let eventName = '';
  const quoted = text.match(/[《「]([^》」\n]{1,36})[》」]/);
  if (quoted) {
    eventName = quoted[1].trim();
  } else {
    const named = text.match(/(?:片名|剧目|演出|场次|商品|套餐)[：:\s]*([^\n，,；;]{2,34})/);
    if (named) {
      eventName = named[1].trim();
    } else if (subtype === 'voucher') {
      const stripped = text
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
  }

  if (!eventName && !venue && !pickupCode) return null;

  const urls = extractUrls(text);
  const title = eventName || venue || (subtype === 'voucher' ? '团购核销券' : '电影演出');

  if (subtype === 'voucher') {
    const expiresAt = validUntil
      ? `${validUntil}T23:59:59+08:00`
      : addHoursIso(new Date().toISOString(), 30 * 24);
    const badge = validUntil ? `至 ${validUntil.slice(5)}` : '待核销';
    const subParts = [venue !== title ? venue : '', validUntil ? `有效期至 ${validUntil}` : '有效期内可用', platform].filter(Boolean);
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
        valid_until: validUntil || '',
        platform,
        event_date: '',
        start_time: ''
      },
      track_url: urls[0] || '',
      deep_link: '',
      dedupe_key: `voucher:${pickupCode || title}:${validUntil || 'open'}`,
      confidence: (pickupCode || validUntil) ? 0.9 : 0.78
    };
  }

  const eventTime = buildIsoDateTime(eventDate, startTime);
  const expiresAt = eventTime ? addHoursIso(eventTime, 4) : addHoursIso(new Date().toISOString(), 48);
  const subParts = [venue, hall, seat, startTime ? `${startTime}开场` : ''].filter(Boolean);

  return {
    kind: 'ticket',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 票务`, 120),
    primary_code: cleanStr(pickupCode || seat || startTime || '已出票', 24),
    badge_text: cleanStr(hall || seat || '演出票', 32),
    urgent: false,
    event_time: eventTime,
    end_time: eventTime ? addHoursIso(eventTime, 2) : null,
    expires_at: expiresAt,
    source_app: platform || cleanStr(/淘票票/.test(text) ? '淘票票' : /猫眼/.test(text) ? '猫眼' : '票务', 40),
    parse_method: 'rule',
    details: {
      subtype: 'show',
      event_name: eventName,
      venue,
      hall,
      seat,
      pickup_code: pickupCode,
      valid_until: validUntil || '',
      platform,
      event_date: eventDate,
      start_time: startTime
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `ticket:${pickupCode || title}:${eventDate}:${startTime}`,
    confidence: (pickupCode || seat) ? 0.9 : 0.78
  };
}

// =========================================================
// 7. 💊 用药提醒解析
// =========================================================
function parseMedicineText(text, options = {}) {
  const trigger = /(用药提醒|吃药提醒|服药提醒|吃药|服药|用药|维生素|抗生素|降压药|降糖药|钙片|鱼油|胶囊|药片|(?:饭前|饭后|睡前|空腹).*?(?:粒|片|袋|滴|ml))/i;
  if (!trigger.test(text)) return null;

  const medDate = normalizeDateFromText(text, options.fallback_date);
  const timeMatch = text.match(/\b(\d{1,2}:\d{2})\b/);
  const scheduleTime = timeMatch ? timeMatch[1] : '';

  const dosageMatch = text.match(/(?:每次|一次|服用|口服)?\s*(\d+(?:\.\d+)?\s*(?:粒|片|颗|袋|包|ml|毫升|滴))/i);
  const dosage = dosageMatch ? dosageMatch[1].replace(/\s+/g, '') : '';

  const timingMatch = text.match(/((?:早|午|晚)?(?:饭前|饭后|餐前|餐后|睡前|晨起|空腹)(?:\d+\s*分钟)?)/);
  const timingNote = timingMatch ? timingMatch[1] : '';

  let medicineName = '';
  const named = text.match(/(?:用药提醒|吃药提醒|服药提醒|药品|药名)[：:\s]*([^\n，,；;\s]{2,24})/);
  if (named) medicineName = named[1].trim();
  else {
    const commonMed = text.match(/([A-Za-z0-9\u4e00-\u9fa5]{2,16}(?:维生素[A-Za-z0-9]*|胶囊|片|丸|颗粒|口服液|钙片|鱼油|益生菌))/);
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

function parseLiveCardText(rawText, options = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // 安全护栏：验证码 / 安全校验 / 支付失败 / 余额不足 绝不误判为实时卡片
  if (/(?:支付验证码|登录验证码|动态验证码|短信验证码|安全校验|身份验证|验证密码|\bOTP\b|verification\s*code|one[\s-]?time\s*(?:code|password)|支付失败|付款失败|交易失败|扣款失败|余额不足)/i.test(text)) {
    return null;
  }

  // 优先级顺序：先判队列/火车/航班/快递，避免关键术语互相抢占
  const parsers = [
    parseTrainText,
    parseFlightText,
    parseParcelText,
    parseQueueText,
    parseFoodText,
    parseTicketText,
    parseMedicineText
  ];
  for (const fn of parsers) {
    const res = fn(text, options);
    if (res) return res;
  }
  return null;
}

// =========================================================
// DeepSeek 兜底结构化解析（不虚构任何未出现字段）
// =========================================================
async function callDeepSeekLiveCard(rawText, options = {}) {
  const cfg = getDeepSeekConfig();
  if (!cfg.apiKey && !options.callAI) return null;

  const systemPrompt = `你是手机生活通知、截图OCR文本与订单卡片结构化专家。把输入的文字归类为以下 7 种之一，并返回严格纯 JSON（不要 markdown）：
- parcel（快递）：必须尽可能完整提取 pickup_code（取件码）、station_name（驿站全称）、location（具体地点/楼栋）、cabinet_info（柜号/货架/格口）、courier（快递公司）
- food（餐饮取餐）：提取 brand（品牌门店）、pickup_code（取餐码）、items（饮品/餐品）、cups_ahead（前方杯数整数或null）、pickup_spot（取餐口/外卖柜）
- queue（餐厅排队）：提取 restaurant（店名）、queue_no（排号）、table_type（桌型）、tables_ahead（前方桌数整数或null）、wait_minutes（预计分钟整数或null）
- train（高铁火车）：提取 train_no、event_date（YYYY-MM-DD）、from_station、to_station、depart_time（HH:MM）、arrive_time（HH:MM）、check_in_gate（检票口）、carriage、seat
- flight（航班）：提取 flight_no、airline、event_date、from_airport、from_terminal、to_airport、to_terminal、depart_time、arrive_time、boarding_gate、checkin_counter、seat
- ticket（电影演出及任意平台团购券/代金券）：区分 subtype 为 "show"（有明确开场时间/座位的演出）或 "voucher"（有有效期无固定场次的团购券/消费券）；提取 event_name、venue、hall、seat、pickup_code、valid_until（YYYY-MM-DD或空）、platform、event_date、start_time
- medicine（用药）：提取 medicine_name、dosage、timing_note、schedule_time

铁律：如果原文没有写明杯数/桌数/等待时间/检票口/登机口，对应字段必须填 null 或空字符串，绝对禁止猜测或编造！若不属于这7类请返回 {"kind":null}。
输出格式：{"kind":"parcel|food|queue|train|flight|ticket|medicine|null","title":"","subtitle":"","primary_code":"","badge_text":"","event_date":"YYYY-MM-DD或null","event_time":"HH:MM或null","end_time":"HH:MM或null","details":{}}`;

  if (options.callAI) {
    return options.callAI(rawText, { systemPrompt });
  }

  const endpoint = new URL(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`);
  const payload = JSON.stringify({
    model: cfg.model || 'deepseek-chat',
    temperature: 0.1,
    max_tokens: 420,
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
      timeout: 10000,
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
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

function normalizeAiCard(ai, rawText, options = {}) {
  if (!ai || typeof ai !== 'object' || !CARD_KINDS.includes(ai.kind)) return null;
  const details = (ai.details && typeof ai.details === 'object' && !Array.isArray(ai.details)) ? { ...ai.details } : {};
  const eventDate = normalizeDateFromText(ai.event_date || rawText, options.fallback_date);
  const startHm = typeof ai.event_time === 'string' && /^\d{1,2}:\d{2}$/.test(ai.event_time) ? ai.event_time : '';
  const endHm = typeof ai.end_time === 'string' && /^\d{1,2}:\d{2}$/.test(ai.end_time) ? ai.end_time : '';
  const eventTime = buildIsoDateTime(eventDate, startHm);
  const endTime = buildIsoDateTime(eventDate, endHm);
  const urls = extractUrls(rawText);
  const code = cleanStr(ai.primary_code || details.pickup_code || details.queue_no || details.check_in_gate || details.boarding_gate || KIND_META[ai.kind].short, 24);
  const title = cleanStr(ai.title || KIND_META[ai.kind].label, 64);

  return {
    kind: ai.kind,
    title,
    subtitle: cleanStr(ai.subtitle || '', 120),
    primary_code: code,
    badge_text: cleanStr(ai.badge_text || KIND_META[ai.kind].short, 32),
    urgent: Boolean(ai.urgent),
    event_time: eventTime,
    end_time: endTime,
    expires_at: addHoursIso(endTime || eventTime || new Date().toISOString(), ai.kind === 'parcel' ? 72 : 12),
    source_app: cleanStr(options.app || '', 40),
    parse_method: 'ai',
    details,
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `${ai.kind}:${title}:${code}:${eventDate}`,
    confidence: 0.72
  };
}

async function parseLiveCardSmart(rawText, options = {}) {
  const local = parseLiveCardText(rawText, options);
  if (local && local.confidence >= 0.75 && !options.force_ai) {
    return local;
  }
  if ((isTestEnv() && !options.callAI) || options.no_ai) {
    return local;
  }
  try {
    const ai = await callDeepSeekLiveCard(rawText, options);
    const normalized = normalizeAiCard(ai, rawText, options);
    return normalized || local;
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

function hasPaymentEvidence(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return false;
  const labelThenAmount = /(?:实付|实付款|已支付|付款成功|支付成功|支付金额|已扣款?|扣款金额|总计|合计|订单金额|Paid|Total\s*Paid)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|US\$|\$)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/i;
  const currencyWithVerb = /(?:[¥￥]|CNY|RMB|\bRM\b|MYR|SGD|S\$|US\$)\s*\d+(?:,\d{3})*(?:\.\d{1,2})?\s*元?/i;
  const verbPattern = /(?:已支付|付款成功|支付成功|实付|支付|扣款|支出|购买|下单成功|微信支付|支付宝|TNG|Paid)/i;
  const minusCurrency = /(?:^|\n)\s*[-−]\s*(?:[¥￥]|RM|S\$|\$)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})\s*(?:元)?(?:\n|$)/;
  return labelThenAmount.test(text) || (currencyWithVerb.test(text) && verbPattern.test(text)) || minusCurrency.test(text);
}

module.exports = {
  CARD_KINDS,
  KIND_META,
  extractUrls,
  normalizeDateFromText,
  parseLiveCardText,
  parseLiveCardSmart,
  parseQueueHtmlSnapshot,
  hasPaymentEvidence
};
