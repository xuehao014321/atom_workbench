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

function normalizeDateFromText(text, fallbackDate = null) {
  const s = String(text || '');
  let m = s.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  m = s.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const baseDate = (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) ? fallbackDate : getTodayDateStr();
    const baseYear = Number(baseDate.slice(0, 4));
    const mm = m[1].padStart(2, '0');
    const dd = m[2].padStart(2, '0');
    const candThis = `${baseYear}-${mm}-${dd}`;
    const candNext = `${baseYear + 1}-${mm}-${dd}`;

    const wdMatch = s.match(/(?:\d{1,2})月(?:\d{1,2})日\s*[\(（]?\s*(?:周|星期)([日天一二三四五六])/);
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
  const parcelTrigger = /(取件码|提货码|取货码|待取件|已代收|出库码|取件凭证|菜鸟驿站|丰巢|兔喜|近邻宝|妈妈驿站|蜜罐|快递柜|智能柜|自提柜|代收点|中邮速递易|小兵驿站|驿站|快递.*?(?:已到|到达|已放入|已存入|货架|格口))/i;
  if (!parcelTrigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1) 取件码：支持 3-2-1048、12-3-45、A-2-108、A102、6-8位数字、分组数字及码在标签上方或下方
  let pickupCode = '';
  const codePatterns = [
    /(?:取件码|提货码|取货码|出库码|取码|取件号)[：:\s为是【\[]*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,4}\d{3,8}|\d{3,4}\s+\d{3,4}|\d{4,8})/,
    /(?:^|\n)\s*([A-Za-z0-9]{1,4}(?:-[A-Za-z0-9]{1,6}){1,3}|[A-Za-z]{1,3}\d{3,8}|\d{3,4}\s+\d{3,4}|\d{5,8})\s*\n+\s*(?:取件码|提货码|取货码|出库码)/,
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
  if (!pickupCode) return null;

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

  // 4) 柜号 / 货架 / 格口
  let cabinetInfo = '';
  const cabParts = [];
  const cabMatch = bodyText.match(/(\d+\s*号(?:快递)?柜(?:\s*[A-Za-z0-9一二三四]+\s*[区排列组]\s*\d+\s*格口?)?|\d+\s*号(?:智能)?柜(?:[大小中]号?格(?:口)?)?|[A-Za-z0-9]+\s*号?货?架(?:\s*\d+\s*层)?|\d+\s*号货架(?:\s*\d+\s*层)?|[A-Za-z0-9]+\s*区\s*\d+\s*格口?)/i);
  if (cabMatch && cabMatch[1]) {
    cabParts.push(cabMatch[1].replace(/\s+/g, ''));
  } else {
    const slotMatch = bodyText.match(/([大小中](?:号)?格(?:口)?)/);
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
  const trackingTail = tailMatch ? tailMatch[1] : '';
  const platform = detectParcelPlatform(bodyText, options);
  const urls = extractUrls(bodyText);

  const title = stationName || (courier ? `${courier}包裹` : '快递驿站');
  const subtitleParts = [location, cabinetInfo, courier ? `${courier}${trackingTail ? `(${trackingTail})` : ''}` : ''].filter(Boolean);
  const hasRealStation = Boolean(stationName);
  const hasRealAddress = Boolean(location || cabinetInfo);
  const confidence = (hasRealStation && hasRealAddress) ? 0.94 : 0.68;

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
    source_app: cleanStr(options.app || platform || stationName || courier || '', 40),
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
  const queueTrigger = /(餐厅排队|排队叫号|等位|大众点评.*?(?:排|桌|号)|美味不用等|前面(?:还有)?\s*\d+\s*桌|前方(?:还有)?\s*\d+\s*桌|还需等待.*?\d+\s*桌|(?:小桌|中桌|大桌|包厢)\s*[A-Za-z]?\d{1,5}|排号\s*[A-Za-z]?\d{1,5}.*?(?:桌|火锅|烤肉|餐厅|请前往))/i;
  if (!queueTrigger.test(text)) return null;

  const bodyText = stripLeadingStatusBarLines(text);
  const bodyLines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  let queueNo = '';
  const qNoMatch = bodyText.match(/(?:排号|排队号|等位号|当前排号|取号(?:成功)?[：:\s]*|号码)[：:\s为是]*([A-Za-z]?\d{1,5})/)
    || bodyText.match(/(?:^|\n)\s*([A-Za-z]?\d{1,5})\s*\n+\s*(?:排号|排队号|等位号|当前排号)/)
    || bodyText.match(/(?:小桌|中桌|大桌|卡座)[：:\s]*([A-Za-z]?\d{1,5})/);
  if (qNoMatch) queueNo = qNoMatch[1].trim().toUpperCase();

  const tablesMatch = bodyText.match(/(?:前方|前面|前面还有|前方还有|还有|等待)\s*(\d{1,3})\s*桌/);
  const tablesAhead = tablesMatch ? Number(tablesMatch[1]) : null;

  const waitMatch = bodyText.match(/(?:预计等待|预计还需|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;

  const calling = /(已叫号|请就餐|请前往就餐|请立即前往|过号)/.test(bodyText);
  const queueStatus = calling ? 'calling' : (tablesAhead !== null && tablesAhead <= 3 ? 'near' : 'waiting');

  const tableTypeMatch = bodyText.match(/(小桌|中桌|大桌|双人桌|四人桌|包厢|吧台)/);
  const tableType = tableTypeMatch ? tableTypeMatch[1] : '';

  let location = '';
  const locExplicit = bodyText.match(/(?:地址|位置|门店地址|店铺地址|餐厅地址|楼层)[：:\s]*([^\n。；;]{2,54})/);
  if (locExplicit && locExplicit[1]) {
    location = locExplicit[1].trim();
  } else {
    for (const line of bodyLines) {
      if (/(?:前方|前面|预计等待|排号|排队号|取号|过号|取消排队|刷新进度|大众点评排队|美味不用等|温馨提示|桌)/.test(line)) continue;
      if (/(?:店\)|店）)$/.test(line) && !/(?:\d+\s*(?:楼|层|F)\b|路\d*号|街\d*号|大道|号铺)/i.test(line)) continue;
      if (/(?:[BLF负]?\d{1,2}\s*(?:楼|层|F)\b|(?:一|二|三|四|五|六|七|八|九|十|负一|负二)(?:楼|层)|号铺|号商铺|购物中心|商业广场|万象城|万象天地|万达广场|大悦城|来福士|海岸城|天街|银泰|吾悦广场|凯德|太古里|太古汇|合生汇|悦汇城|IFS|SKP|大厦|路\d+号|大道\d+号|街\d+号)/i.test(line)) {
        location = line.replace(/^[📍地址位置：:\s]+/, '').trim();
        break;
      }
    }
  }

  let restaurant = '';
  const restPatterns = [
    /(?:大众点评排队|美味不用等|海底捞|排队成功|等位成功)[】\]：\s]*([^\n，,。；;]{2,28}?(?:\([^)）]{1,18}\))?)(?=\s*(?:排号|排队|等位|取号|小桌|中桌|大桌|前方))/,
    /^([^\n【\[，,]{2,26}(?:\([^)）]{1,18}\))?)\s*(?:排号|排队|等位|取号)/,
    /(?:门店|餐厅|店铺)[：:\s]*([^\n，,。]{2,30})/
  ];
  for (const re of restPatterns) {
    const m = bodyText.match(re);
    if (m && m[1]) {
      const cand = m[1].replace(/^【.*?】/, '').replace(/^(?:您的|您已|在)\s*/, '').trim();
      if (cand && !/^(?:大众点评|美味不用等|排号|排队|等位|取号|排队取号|线上取号|在线排号|餐厅排队|排队详情|取号详情|等位详情|我的排队)$/.test(cand)) {
        restaurant = cand;
        break;
      }
    }
  }

  if (!restaurant) {
    for (const line of bodyLines.slice(0, 6)) {
      if (/^(?:排号|排队号|等位号|当前排号|前方|前面|预计等待|当前叫号)/.test(line)) break;
      if (location && line === location) continue;
      if (/https?:\/\//i.test(line)) continue;
      if (/^[A-Za-z]?\d{1,5}$/.test(line) || /^\d{1,2}:\d{2}(?:\s+.*)?$/.test(line)) continue;
      if (/^(?:返回|关闭|分享|更多|排队详情|取号详情|等位详情|我的排队|排队取号|线上取号|在线排号|取号成功|排队成功|等位成功|排队中|等位中|叫号中|已叫号|取消排队|刷新进度|刷新|大众点评|大众点评排队|美味不用等|美团|美团排队|微信|小程序|订单详情|门店详情)$/i.test(line)) continue;
      if (/^(?:小桌|中桌|大桌|双人桌|四人桌|包厢|吧台)\b/.test(line)) continue;
      if (/(?:前方|前面|预计等待|约需|\d+\s*桌|\d+\s*分钟|温馨提示|请提前|关注公众号|过号)/.test(line)) continue;
      const cleaned = line
        .replace(/^【.*?】\s*/, '')
        .replace(/\s*\d+(?:\.\d+)?\s*(?:km|m|公里|米)$/i, '')
        .replace(/（/g, '(').replace(/）/g, ')')
        .trim();
      if (cleaned && cleaned.length >= 2 && cleaned.length <= 32) {
        restaurant = cleaned;
        break;
      }
    }
  }

  const hasRealRestaurant = Boolean(restaurant && restaurant !== '餐厅排队');
  if (!restaurant) restaurant = options.app && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(options.app) ? options.app : '餐厅排队';

  const platform = detectQueuePlatform(bodyText, options);
  const urls = extractUrls(bodyText);
  const trackUrl = urls.find(u => /dianping|mwee|meituan|haidilao|queue|wait/i.test(u)) || urls[0] || '';
  const urgent = queueStatus === 'calling' || (tablesAhead !== null && tablesAhead <= 3);
  const badge = queueStatus === 'calling' ? '请就餐' : (tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '排队中');
  const subParts = [tableType, tablesAhead !== null ? `前方 ${tablesAhead} 桌` : '', waitMinutes !== null ? `约 ${waitMinutes} 分钟` : '', location].filter(Boolean);
  const confidence = !hasRealRestaurant ? 0.65 : (queueNo || tablesAhead !== null ? 0.9 : 0.78);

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
const KNOWN_FOOD_BRANDS = /(霸王茶姬|CHAGEE|瑞幸咖啡|瑞幸|luckin|喜茶|HEYTEA|星巴克|Starbucks|库迪咖啡|库迪|蜜雪冰城|Mixue|茶百道|古茗|奈雪的茶|奈雪|茶话弄|茉莉奶白|沪上阿姨|茶颜悦色|爷爷不泡茶|书亦烧仙草|益禾堂|甜啦啦|乐乐茶|Manner|M\s*Stand|Peet's|Tim\s*Hortons|Tims|麦当劳|McDonald's|肯德基|KFC|必胜客|汉堡王|塔斯汀|达美乐|萨莉亚|CoCo都可|一点点|KOI)/i;

function parseFoodText(text, options = {}) {
  const foodTrigger = /(取餐码|取茶码|取杯码|取餐号|取茶号|饮品码|自取台|外卖柜|制作中|已出餐|请取餐|前方(?:还有)?\s*\d+\s*[杯单])|霸王茶姬|瑞幸|喜茶|星巴克|库迪|蜜雪冰城|茶百道|古茗|奈雪|茶话弄|茉莉奶白|沪上阿姨|爷爷不泡茶|书亦烧仙草|益禾堂|麦当劳|肯德基/i;
  if (!foodTrigger.test(text)) return null;

  let pickupCode = '';
  const codePatterns = [
    /(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)[：:\s为是#【\[]*([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})/,
    /(?:^|\n)\s*#?([A-Za-z]?\d{2,5}(?:-\d{1,3})?|[A-Za-z]{1,2}\d{2,4})\s*\n+\s*(?:取餐码|取茶码|取杯码|取餐号|取茶号|取号)/,
    /#([A-Za-z]?\d{2,5})\b/
  ];
  for (const re of codePatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      pickupCode = m[1].trim().toUpperCase();
      break;
    }
  }
  const cupsMatch = text.match(/(?:前方|前面|前面还有|前方还有|还有)\s*(\d{1,3})\s*[杯单]/);
  const cupsAhead = cupsMatch ? Number(cupsMatch[1]) : null;
  const waitMatch = text.match(/(?:预计等待|约需|预计)\s*(\d{1,3})\s*(?:分钟|min)/i);
  const waitMinutes = waitMatch ? Number(waitMatch[1]) : null;

  if (!pickupCode && cupsAhead === null) return null;

  let brand = '';
  let storeName = '';
  const brandStoreMatch = text.match(new RegExp(`(${KNOWN_FOOD_BRANDS.source}(?:\\([^)）\\n]{1,24}\\)|（[^）\\n]{1,24}）|\\s*[\\u4e00-\\u9fa5A-Za-z0-9]{1,12}店)?)`, 'i'));
  if (brandStoreMatch) {
    brand = brandStoreMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
  }
  const separateStoreMatch = text.match(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,20}(?:门店|分店|广场店|天街店|万达店|中心店|城店|路店|街店|店))/);
  if (separateStoreMatch) {
    storeName = separateStoreMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
    if (brand && !brand.includes('店') && !brand.includes('(') && !storeName.startsWith(brand)) {
      brand = `${brand}(${storeName})`;
    } else if (!brand) {
      brand = storeName;
    }
  }
  if (!brand) {
    const m = text.match(/^【?([^\n】\]，,]{2,20})】?\s*(?:取餐|取茶|订单|制作)/);
    if (m) brand = m[1].trim();
  }
  if (!brand) brand = '餐饮取餐';

  let items = '';
  const itemMatch = text.match(/(?:商品|餐品|饮品|点单内容|已点|内容)[：:\s]*([^\n，,；;]{2,48})/);
  if (itemMatch) {
    items = itemMatch[1].trim();
  } else {
    const drinkMatch = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,14}(?:拿铁|美式|摩卡|卡布奇诺|澳白|冷萃|生椰|绝弦|轻乳茶|乌龙|果茶|奶茶|柠檬茶|柠檬水|杨枝甘露|多肉葡萄|抹[茶绿]|波波|牛乳|芝士|冰淇淋|圣代|鸡腿堡|薯条|炸鸡|披萨|可乐|汉堡|套餐)(?:\([^)）\n]{1,20}\)|（[^）\n]{1,20}）)?)/i);
    if (drinkMatch) items = drinkMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
  }

  let pickupSpot = '';
  const spotMatch = text.match(/(外卖柜\s*[A-Za-z0-9-]*\d*号?格?|自取台|取餐台|取茶台|取茶区|取餐口|吧台自取|\d+号柜)/);
  if (spotMatch) pickupSpot = spotMatch[1].replace(/\s+/g, '');

  const ready = /(请取餐|请取茶|制作完成|已出餐|待取餐|已放入外卖柜|已做好|可取餐|可取茶)/.test(text);
  const foodStatus = ready ? 'ready' : (cupsAhead !== null && cupsAhead <= 2 ? 'near' : 'preparing');
  const urgent = foodStatus === 'ready' || (cupsAhead !== null && cupsAhead <= 2);
  const badge = foodStatus === 'ready' ? '请取餐' : (cupsAhead !== null ? `前方 ${cupsAhead} 杯` : '制作中');
  const urls = extractUrls(text);

  const cleanBrandRoot = brand.replace(/\(.*\)/, '').trim();
  const explicitFoodApp = options.app && !/^(?:微信|短信|ocr|shortcut|manual|notification)$/i.test(options.app) ? options.app : '';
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
    source_app: cleanStr(explicitFoodApp || cleanBrandRoot, 40),
    parse_method: 'rule',
    details: {
      brand,
      store_name: storeName,
      pickup_code: pickupCode,
      items,
      cups_ahead: cupsAhead,
      wait_minutes: waitMinutes,
      pickup_spot: pickupSpot,
      food_status: foodStatus
    },
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `food:${cleanBrandRoot}:${pickupCode || 'order'}`,
    confidence: pickupCode ? 0.91 : 0.78
  };
}

// =========================================================
// 4. 🚄 火车高铁解析（兼容短信单行与 12306 / 携程多行卡片）
// =========================================================
const KNOWN_TRAIN_STATIONS_RE = /(深圳北|广州南|广州东|广州白云|广州|上海虹桥|上海南|上海松江|上海|北京南|北京西|北京丰台|北京朝阳|北京|杭州东|杭州西|杭州|南京南|南京|武汉|汉口|长沙南|长沙|成都东|成都南|重庆北|重庆西|西安北|郑州东|苏州北|无锡东|合肥南|厦门北|福州南|青岛北|济南西|天津西|沈阳北|哈尔滨西|昆明南|贵阳北|南宁东|香港西九龙|宁波|温州南|南昌西|太原南|石家庄|兰州西|[\u4e00-\u9fa5]{2,8}站)/g;

function cleanStationToken(raw) {
  return String(raw || '')
    .replace(/^(?:前往|出发|到达|乘坐|从|至|到)\s*/, '')
    .replace(/站$/, '')
    .trim();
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
  const eventDate = normalizeDateFromText(text, options.fallback_date);
  const cardBlock = extractTrainCardBlock(text, trainNo);

  let fromStation = '';
  let toStation = '';
  let departTime = '';
  let arriveTime = '';

  const routeWithTime = cardBlock.match(/([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(\d{1,2}:\d{2})\s*(?:开|发车|出发)?\s*[-–—~至到→>]+\s*([\u4e00-\u9fa5]{2,8}?)(?:站)?\s*(\d{1,2}:\d{2})?\s*(?:到|到达)?/);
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

  const gateMatch = text.match(/检票口[：:\s为是]*([A-Za-z0-9-]+(?:\s*,\s*[A-Za-z0-9-]+)?)/)
    || text.match(/([A-Za-z]?\d{1,2}[A-Za-z]?)检票口/);
  const checkInGate = gateMatch ? gateMatch[1].replace(/\s+/g, '').toUpperCase() : '';

  let carriage = '';
  let seat = '';
  const carSeat = text.match(/(\d{1,2})\s*车(?:厢)?\s*(\d{1,3}[A-Za-z]?(?:上铺|中铺|下铺)?)[号座]?(?:\s*(商务座|一等座|二等座|硬座|硬卧|软卧))?/);
  if (carSeat) {
    carriage = `${carSeat[1].padStart(2, '0')}车`;
    seat = carSeat[2].toUpperCase();
  }
  const seatClass = carSeat?.[3] || (text.match(/(商务座|一等座|二等座|硬座|硬卧|软卧|无座)/)?.[1] || '');

  let passenger = '';
  const paxMatch = text.match(/(?:乘车人|出行人|旅客|乘客)[：:\s]*([\u4e00-\u9fa5·]{2,8}|[A-Z][A-Z/\s-]{1,20})/);
  if (paxMatch) passenger = paxMatch[1].trim();

  const eventTime = buildIsoDateTime(eventDate, departTime);
  let endTime = buildIsoDateTime(eventDate, arriveTime);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  const expiresAt = endTime ? addHoursIso(endTime, 2) : (eventTime ? addHoursIso(eventTime, 6) : addHoursIso(new Date().toISOString(), 24));

  const urls = extractUrls(text);
  const platformMatch = text.match(/(携程|飞猪|去哪儿|同程|铁路12306|12306)/i);
  let platform = platformMatch ? platformMatch[1] : '';
  if (!platform && /AI行程规划|问AI或按住说话|查看全部订单/.test(text)) platform = '携程';
  const durationMatch = cardBlock.match(/(?:历时\s*)?(\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*(?:分钟|分))/i)
    || text.match(/(?:历时\s*)(\d{1,2}\s*小时\s*\d{0,2}\s*分?|\d{1,3}\s*分钟)/);
  const duration = durationMatch ? durationMatch[1].replace(/\s+/g, '') : '';
  const bookingMatch = text.match(/(?:取票号|订单号)[：:\s]*([A-Z0-9]{6,14})\b/i);
  const bookingRef = bookingMatch ? bookingMatch[1].toUpperCase() : '';
  const ticketStatusMatch = cardBlock.match(/(已出票|待检票|正在检票|停止检票|正点|晚点)/);
  const ticketStatus = ticketStatusMatch ? ticketStatusMatch[1] : '';
  const eventDateLabel = formatShortDateCn(eventDate);

  const routeTitle = (fromStation && toStation) ? `${trainNo} · ${fromStation}→${toStation}` : `${trainNo} 次列车`;
  const subParts = [
    eventDateLabel,
    (departTime && arriveTime) ? `${departTime}-${arriveTime}` : (departTime ? `${departTime}发` : ''),
    duration,
    checkInGate ? `检票口 ${checkInGate}` : '',
    carriage && seat ? `${carriage} ${seat}` : (carriage || seat),
    seatClass,
    passenger ? `乘车人 ${passenger}` : ''
  ].filter(Boolean);

  const confidence = (fromStation && toStation && departTime) ? 0.94 : (fromStation || toStation || checkInGate || departTime) ? 0.80 : 0.62;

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
      from_station: fromStation,
      to_station: toStation,
      depart_time: departTime,
      arrive_time: arriveTime,
      duration,
      check_in_gate: checkInGate,
      carriage,
      seat,
      seat_class: seatClass,
      booking_ref: bookingRef,
      passenger,
      ticket_status: ticketStatus,
      platform
    },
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

const KNOWN_AIRPORT_RE = /(上海浦东|上海虹桥|北京首都|北京大兴|广州白云|深圳宝安|成都天府|成都双流|重庆江北|杭州萧山|南京禄口|西安咸阳|昆明长水|厦门高崎|青岛胶东|武汉天河|长沙黄花|郑州新郑|三亚凤凰|海口美兰|新加坡樟宜|吉隆坡|槟城|亚庇|香港|澳门|台北桃园|东京羽田|东京成田|大阪关西|首尔仁川|首尔金浦|曼谷素万那普|曼谷廊曼|普吉|巴厘岛|悉尼|墨尔本|伦敦希思罗|[\u4e00-\u9fa5]{2,8}机场|\b(?:PVG|SHA|SIN|KUL|PEK|PKX|CAN|SZX|HKG|NRT|HND|ICN|BKK|KIX|TPE)\b)/i;

function normalizeFlightNoToken(rawToken) {
  const tok = String(rawToken || '').trim().toUpperCase();
  return /^H0\d{3,4}$/.test(tok) ? `HO${tok.slice(2)}` : tok;
}

function cleanAirportToken(rawName) {
  return String(rawName || '')
    .replace(/^(?:前往|飞往|出发|到达|起飞|落地|至|到)\s*/, '')
    .replace(/(?:国际)?机场$/, '')
    .trim();
}

function extractFlightCardBlock(text, rawFlightToken, airline) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return String(text || '');
  let startIdx = -1;
  const escapedTok = rawFlightToken ? rawFlightToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if ((escapedTok && new RegExp(escapedTok, 'i').test(line)) || (airline && line.includes(airline))) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) return String(text || '');

  const picked = [];
  for (let i = startIdx; i < Math.min(lines.length, startIdx + 14); i++) {
    const line = lines[i];
    if (picked.length > 0 && /^(?:订单详情|查看全部订单|预订送机|预订接机|新客最高立减|旅行线路|问AI或按住说话|前往.{2,10}(?:T\d|机场)?$)/.test(line)) {
      break;
    }
    picked.push(line);
  }
  return picked.join('\n');
}

function parseFlightText(text, options = {}) {
  const avTrigger = /(航班|登机口|航站楼|起飞|航空|机场|航旅纵横|已出票|预订号|出行人|在线选座|行李规定|退改政策|Boarding|Gate|Terminal|Flight|AirAsia|Malaysia Airlines|Singapore Airlines|Scoot|Air China|China Southern|China Eastern|Juneyao)/i;
  if (!avTrigger.test(text)) return null;

  const airlineListRe = /(吉祥航空|中国国航|国航|中国东方航空|东方航空|东航|中国南方航空|南方航空|南航|海南航空|海航|厦门航空|厦航|四川航空|川航|深圳航空|深航|春秋航空|山东航空|山航|上海航空|上航|首都航空|天津航空|成都航空|华夏航空|昆明航空|长龙航空|瑞丽航空|青岛航空|东海航空|西部航空|九元航空|中联航|新加坡航空|新航|酷航|亚航|亚洲航空|马航|马来西亚航空|峇迪航空|国泰航空|香港航空|香港快运|长荣航空|中华航空|全日空|日本航空|大韩航空|韩亚航空|泰航|越捷航空|AirAsia|Scoot|Malaysia Airlines|Singapore Airlines|Cathay Pacific|ANA|JAL|Air China|China Southern|China Eastern|Juneyao Air)/i;
  const airlineMatch = text.match(airlineListRe) || text.match(/([\u4e00-\u9fa5]{2,6}航空)/);
  const airline = airlineMatch ? airlineMatch[1] : '';

  let rawFlightToken = '';
  const afterAirline = text.match(/(?:航空|航司|Airlines?|AirAsia|Scoot|Air\s+[A-Za-z]+)\s*([A-Z0-9]{2}\d{2,4})\b/i);
  if (afterAirline) {
    rawFlightToken = afterAirline[1];
  } else {
    const codeRe = /\b((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\d{2,4})\b/gi;
    let m;
    while ((m = codeRe.exec(text)) !== null) {
      const cand = m[1].toUpperCase();
      if (/^(?:T\d+|4G|5G|WIFI)$/i.test(cand)) continue;
      const before = text.slice(Math.max(0, m.index - 14), m.index);
      if (/(?:预订号|预定号|订单号|确认码|PNR)[：:\s#]*$/i.test(before)) continue;
      rawFlightToken = m[1];
      break;
    }
  }
  if (!rawFlightToken) return null;

  const flightNo = normalizeFlightNoToken(rawFlightToken);
  const eventDate = normalizeDateFromText(text, options.fallback_date);
  const cardBlock = extractFlightCardBlock(text, rawFlightToken, airline);

  let fromAirport = '';
  let fromTerminal = '';
  let toAirport = '';
  let toTerminal = '';
  let departTime = '';
  let arriveTime = '';

  // 路径 A：经典单行短信横杠航线格式
  const routeMatch = cardBlock.match(/([\u4e00-\u9fa5A-Za-z]{2,12}?)(?:机场)?\s*(T\d[A-Za-z]?|[1-4]号航站楼)?\s*(\d{1,2}:\d{2})\s*(?:起飞|出发)?\s*[-–—~至到→>]+\s*([\u4e00-\u9fa5A-Za-z]{2,12}?)(?:机场)?\s*(T\d[A-Za-z]?|[1-4]号航站楼)?\s*(\d{1,2}:\d{2})?\s*(?:到达|降落|落地)?/);
  if (routeMatch) {
    fromAirport = cleanAirportToken(routeMatch[1]);
    fromTerminal = (routeMatch[2] || '').toUpperCase();
    departTime = routeMatch[3];
    toAirport = cleanAirportToken(routeMatch[4]);
    toTerminal = (routeMatch[5] || '').toUpperCase();
    arriveTime = routeMatch[6] || '';
  }

  // 路径 B：多行卡片 OCR 回退解析（携程/航旅/飞猪App卡片）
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

  if (!fromAirport || !toAirport) {
    const stops = [];
    const seen = new Set();
    const pushStop = (rawName, rawTerm) => {
      const name = cleanAirportToken(rawName);
      const term = String(rawTerm || '').toUpperCase();
      if (!name || name.length < 2) return;
      if (/^(?:吉祥|航空|航班|行程|已出票|预订号|出行人|飞行|小时|分钟)$/.test(name)) return;
      const key = `${name}:${term}`;
      if (!seen.has(key) && !stops.some(s => s.name === name)) {
        seen.add(key);
        stops.push({ name, term });
      }
    };

    const termRe = /([\u4e00-\u9fa5]{2,8}?)(?:国际)?(?:机场)?\s*(T\d[A-Za-z]?|[1-4]号航站楼|S[12])(?![A-Za-z0-9])/gi;
    let tm;
    while ((tm = termRe.exec(cardBlock)) !== null) {
      pushStop(tm[1], tm[2]);
    }

    if (stops.length < 2) {
      const cityRe = new RegExp(KNOWN_AIRPORT_RE.source, 'gi');
      let cm;
      while ((cm = cityRe.exec(cardBlock)) !== null) {
        pushStop(cm[1], '');
      }
    }

    if (!fromAirport && stops[0]) {
      fromAirport = stops[0].name;
      fromTerminal = fromTerminal || stops[0].term;
    }
    if (!toAirport && stops[1]) {
      toAirport = stops[1].name;
      toTerminal = toTerminal || stops[1].term;
    }
  }

  const durationMatch = cardBlock.match(/(?:总时长|飞行|历时)?\s*(\d{1,2}\s*(?:小时|h)\s*(?:\d{1,2}\s*(?:分钟?|分|m))?|\d{1,3}\s*分钟)/i)
    || text.match(/(\d{1,2}\s*小时\s*\d{1,2}\s*分)/);
  const duration = durationMatch ? durationMatch[1].replace(/\s+/g, '') : '';

  const bookingMatch = text.match(/(?:预订号|预定号|订座号|确认码|确认号|客票号|PNR|Booking\s*(?:Ref|Reference|Code|No\.?)|Confirmation\s*(?:Code|No\.?))[：:\s#]*([A-Z0-9]{5,14})\b/i);
  const bookingRef = bookingMatch ? bookingMatch[1].toUpperCase() : '';

  let passenger = '';
  const paxMatch = text.match(/(?:出行人|乘机人|旅客|乘客|Passenger)[：:\s]*([A-Z][A-Z/\s-]{1,24}|[\u4e00-\u9fa5·]{2,8})/i);
  if (paxMatch) {
    passenger = paxMatch[1]
      .replace(/\s*(?:预订号|预定号|订单|座位|已出票|身份证|护照).*$/i, '')
      .replace(/\s+/g, '')
      .trim();
  }

  const ticketStatusMatch = cardBlock.match(/(已出票|待值机|已值机|办理值机|正在登机|催促登机|即将登机|登机中|准点|延误|已起飞|已到达)/)
    || text.match(/(已出票|待值机|已值机|正在登机|即将登机|延误)/);
  const ticketStatus = ticketStatusMatch ? ticketStatusMatch[1] : '';

  const gateMatch = text.match(/(?:登机口|Boarding\s*Gate|Gate)[：:\s为是]*([A-Za-z0-9]+)/i);
  const boardingGate = gateMatch ? gateMatch[1].toUpperCase() : '';
  const counterMatch = text.match(/(?:值机柜台|柜台|Counter)[：:\s为是]*([A-Za-z0-9-]+)/i);
  const checkinCounter = counterMatch ? counterMatch[1].toUpperCase() : '';
  const seatMatch = text.match(/(?:座位|Seat)[：:\s为是]*(\d{1,2}[A-Za-z])/i);
  const seat = seatMatch ? seatMatch[1].toUpperCase() : '';

  const eventTime = buildIsoDateTime(eventDate, departTime);
  let endTime = buildIsoDateTime(eventDate, arriveTime);
  if (eventTime && endTime && Date.parse(endTime) < Date.parse(eventTime)) {
    endTime = addHoursIso(endTime, 24);
  }
  const expiresAt = endTime ? addHoursIso(endTime, 3) : (eventTime ? addHoursIso(eventTime, 10) : addHoursIso(new Date().toISOString(), 36));

  const fromDisp = fromAirport ? (fromTerminal && !fromAirport.endsWith(fromTerminal) ? `${fromAirport} ${fromTerminal}` : fromAirport) : '';
  const toDisp = toAirport ? (toTerminal && !toAirport.endsWith(toTerminal) ? `${toAirport} ${toTerminal}` : toAirport) : '';
  const eventDateLabel = formatShortDateCn(eventDate);

  const title = (fromDisp && toDisp)
    ? `${airline ? airline + ' ' : ''}${flightNo} · ${fromDisp}→${toDisp}`
    : `${airline ? airline + ' ' : ''}${flightNo}`;
  const subParts = [
    eventDateLabel,
    (departTime && arriveTime) ? `${departTime}-${arriveTime}` : (departTime ? `${departTime}起飞` : ''),
    duration,
    bookingRef ? `预订号 ${bookingRef}` : '',
    boardingGate ? `登机口 ${boardingGate}` : '',
    checkinCounter ? `柜台 ${checkinCounter}` : '',
    seat ? `座位 ${seat}` : '',
    passenger ? `出行人 ${passenger}` : ''
  ].filter(Boolean);

  const flightPlatform = detectFlightPlatform(text, options);
  const confidence = (fromAirport && toAirport && departTime) ? 0.94 : (fromAirport || toAirport || departTime || boardingGate) ? 0.80 : 0.62;

  return {
    kind: 'flight',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 航班`, 120),
    primary_code: cleanStr(boardingGate ? `Gate ${boardingGate}` : flightNo, 24),
    badge_text: cleanStr(boardingGate ? `登机口 ${boardingGate}` : (ticketStatus || departTime || '航班'), 32),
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
      event_date_label: eventDateLabel,
      from_airport: fromAirport,
      from_terminal: fromTerminal,
      to_airport: toAirport,
      to_terminal: toTerminal,
      depart_time: departTime,
      arrive_time: arriveTime,
      duration,
      boarding_gate: boardingGate,
      checkin_counter: checkinCounter,
      seat,
      booking_ref: bookingRef,
      passenger,
      ticket_status: ticketStatus,
      platform: flightPlatform
    },
    track_url: extractUrls(text)[0] || '',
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
  const validMatch = bodyText.match(/(?:有效期至|有效日期至|过期时间|到期日|截止至|Valid\s*(?:until|thru|to))[：:\s]*((?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)|(?:\d{1,2}月\d{1,2}日))/i);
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
  const codeMatch = bodyText.match(/(?:取票码|核销码|兑票码|兑换码|券码|消费码|入场码|预约码|凭证码|验证码|Voucher\s*Code|Redemption\s*Code|Booking\s*Ref(?:\s*No\.?)?|Code)[：:\s为是#]*([A-Za-z0-9](?:[\d ]{2,20}\d|[A-Za-z0-9-]{2,22}))/i)
    || bodyText.match(/(?:^|\n)\s*([A-Za-z0-9]{4,16}|\d{4}\s+\d{4}(?:\s+\d{4})?)\s*\n+\s*(?:取票码|核销码|兑票码|兑换码|券码)/);
  if (codeMatch && codeMatch[1]) {
    pickupCode = codeMatch[1].replace(/\s+/g, '').trim();
  }

  // 3) 判定类型：show（固定开场场次） vs voucher（有效期团购券/消费券）
  const venueMatch = bodyText.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,20}(?:影城|影院|剧院|剧场|体育馆|体育场|体育中心|音乐厅|会展中心|演艺中心|Livehouse|Cinema)(?:\([^)）\n]{1,16}\))?)/i);
  const venueRaw = venueMatch ? venueMatch[1].trim() : '';
  const storeMatch = !venueRaw ? bodyText.match(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,24}(?:店|门店|分店))(?:\s*可用)?/) : null;
  const venue = venueRaw || (storeMatch ? storeMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim() : '');

  const hallMatch = bodyText.match(/((?:IMAX|杜比|CINITY|激光|巨幕)?\s*\d+\s*号?厅|(?:IMAX|杜比)厅)/i);
  const hall = hallMatch ? hallMatch[1].replace(/\s+/g, '') : '';

  const seatMatch = bodyText.match(/(\d{1,2}\s*排\s*\d{1,2}\s*座(?:\s*,\s*\d{1,2}\s*排\s*\d{1,2}\s*座)*)/i);
  const seat = seatMatch ? seatMatch[1].replace(/\s+/g, '') : '';

  const isShowKeyword = /(电影|影城|影院|演出|演唱会|话剧|音乐会|脱口秀|淘票票|猫眼|大麦|纷玩岛|秀动|GSC|TGV|\d+\s*排\s*\d+\s*座|号厅|IMAX|杜比|淘麦VIP|票根纪念|自助取票机|强实名|观演须知)/i.test(bodyText);
  const isVoucherKeyword = /(团购券|代金券|优惠券|套餐券|消费券|兑换码|券码|抖音团购|美团团购|大众点评团购|小红书|Klook|Voucher|Redemption|有效期至|套餐|可用|团购详情|券码详情|出示券码给商家核销|商家验券)/i.test(bodyText);

  // 只抓真实开场/演出时间，彻底避开顶部状态栏时钟、营业时间、下单/有效期时间
  const timeSearchBase = stripLeadingInlineClock(bodyText)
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
    }
  }

  if (!eventName && !venue && !pickupCode) return null;

  const urls = extractUrls(bodyText);
  const title = eventName || venue || (subtype === 'voucher' ? '团购核销券' : '电影演出');

  if (subtype === 'voucher') {
    const expiresAt = validUntil
      ? `${validUntil}T23:59:59+08:00`
      : addHoursIso(new Date().toISOString(), 30 * 24);
    const badge = validUntil ? `至 ${validUntil.slice(5)}` : '待核销';
    const subParts = [venue !== title ? venue : '', validUntil ? `有效期至 ${validUntil}` : '有效期内可用', platform].filter(Boolean);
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
        valid_until: validUntil || '',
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
  const subParts = [venue, hall, seat, startTime ? `${startTime}开场` : ''].filter(Boolean);
  const confidence = (eventName && (venue || seat || pickupCode)) ? 0.92 : 0.68;

  return {
    kind: 'ticket',
    title: cleanStr(title, 64),
    subtitle: cleanStr(subParts.join(' · ') || `${eventDate} 票务`, 120),
    primary_code: cleanStr(pickupCode || seat || startTime || '已出票', 24),
    badge_text: cleanStr(hall || seat || '演出票', 32),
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
      valid_until: validUntil || '',
      platform,
      event_date: eventDate,
      event_date_label: formatShortDateCn(eventDate),
      start_time: startTime
    },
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

  const dosageMatch = bodyText.match(/(?:每次|一次|服用|口服)?\s*(\d+(?:\.\d+)?\s*(?:粒|片|颗|袋|包|ml|毫升|滴))/i);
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
- parcel（快递）：必须尽可能完整提取 pickup_code（取件码）、station_name（驿站全称）、location（具体地点/楼栋）、cabinet_info（柜号/货架/格口）、courier（快递公司）、platform（如淘宝/拼多多/京东/闲鱼/菜鸟/丰巢）；title 必须填驿站全称（绝不填“取件通知”）；cabinet_info 仅填柜号/货架/格口（若原文没有则填空，绝不把取件码重复填进 cabinet_info）
- food（餐饮取餐）：提取 brand（品牌门店）、pickup_code（取餐码）、items（饮品/餐品）、cups_ahead（前方杯数整数或null）、pickup_spot（取餐口/外卖柜）
- queue（餐厅排队）：提取 restaurant（店名）、queue_no（排号）、table_type（桌型）、tables_ahead（前方桌数整数或null）、wait_minutes（预计分钟整数或null）、location（商场楼层或门店地址）、platform（如大众点评/美味不用等/美团）
- train（高铁火车）：提取 train_no、event_date（YYYY-MM-DD）、from_station、to_station、depart_time（HH:MM）、arrive_time（HH:MM）、check_in_gate（检票口）、carriage、seat
- flight（航班）：提取 flight_no（如HO1601，注意区分字母O与数字0）、airline（如吉祥航空）、event_date（YYYY-MM-DD）、event_date_label（如1月4日 周一）、from_airport、from_terminal、to_airport、to_terminal、depart_time、arrive_time、duration（如5小时40分）、boarding_gate、checkin_counter、seat、booking_ref（预订号/PNR）、passenger（出行人）、ticket_status（如已出票）、platform（如携程/飞猪/航旅纵横）
- ticket（电影演出及任意平台团购券/代金券）：区分 subtype 为 "show"（有明确开场时间/座位的演出，片名可能没有书名号《》）或 "voucher"（有有效期无固定场次的团购券/消费券）；提取 event_name、venue、hall、seat、pickup_code、valid_until（YYYY-MM-DD或空）、platform（如猫眼/淘票票/大麦/美团/抖音/大众点评）、event_date、start_time（严禁把截图顶部状态栏时间或门店营业时间当成开场时间）
- medicine（用药）：提取 medicine_name、dosage、timing_note、schedule_time（严禁把截图顶部状态栏时间当成服药时间）

铁律：如果原文没有写明杯数/桌数/等待时间/检票口/登机口，对应字段必须填 null 或空字符串，绝对禁止猜测或编造！若不属于这7类请返回 {"kind":null}。
输出格式：{"kind":"parcel|food|queue|train|flight|ticket|medicine|null","title":"","subtitle":"","primary_code":"","badge_text":"","source_app":"","event_date":"YYYY-MM-DD或null","event_time":"HH:MM或null","end_time":"HH:MM或null","details":{}}`;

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
    source_app: cleanStr(ai.source_app || details.platform || options.app || '', 40),
    parse_method: 'ai',
    details,
    track_url: urls[0] || '',
    deep_link: '',
    dedupe_key: `${ai.kind}:${title}:${code}:${eventDate}`,
    confidence: 0.72
  };
}

const GENERIC_PLACEHOLDER_VALUES = new Set([
  '快递驿站', '餐厅排队', '餐饮取餐', '电影演出', '团购核销券', '按时用药',
  '待取件', '待核销', '快递', '取餐', '排队', '高铁', '航班', '票务', '用药',
  '快递取件', '航班出行', '火车高铁', '用药提醒'
]);

function isMeaningfulField(val) {
  const s = String(val ?? '').trim();
  if (!s || GENERIC_PLACEHOLDER_VALUES.has(s)) return false;
  if (/(?:取件通知|到件通知|快递通知|取餐通知|排队通知|系统通知)$/.test(s)) return false;
  return true;
}

function mergeLocalAndAiCard(local, normalized) {
  const mergedDetails = { ...(local.details || {}) };
  for (const [k, v] of Object.entries(normalized.details || {})) {
    if (v === '' || v === null || v === undefined) continue;
    const cur = mergedDetails[k];
    if (!isMeaningfulField(cur) || (typeof cur === 'string' && !cur.trim())) {
      mergedDetails[k] = v;
    }
  }

  const pickVal = (localVal, aiVal) => {
    if (isMeaningfulField(localVal)) return localVal;
    if (isMeaningfulField(aiVal)) return aiVal;
    return localVal || aiVal || '';
  };

  const resolvedTitle = pickVal(local.title, normalized.title);
  const resolvedCode = pickVal(local.primary_code, normalized.primary_code);
  if (mergedDetails.cabinet_info && resolvedCode && String(mergedDetails.cabinet_info).trim().toUpperCase() === String(resolvedCode).trim().toUpperCase()) {
    mergedDetails.cabinet_info = '';
  }
  if (mergedDetails.location && mergedDetails.station_name && String(mergedDetails.location).trim() === String(mergedDetails.station_name).trim()) {
    mergedDetails.location = '';
  }

  let resolvedSubtitle = cleanStr(normalized.subtitle || local.subtitle || '', 120);
  if (local.kind === 'parcel' && resolvedTitle === mergedDetails.station_name && (!resolvedSubtitle || resolvedSubtitle === resolvedTitle)) {
    resolvedSubtitle = cleanStr([mergedDetails.location, mergedDetails.cabinet_info, mergedDetails.courier].filter(Boolean).join(' · '), 120);
  }
  const resolvedBadge = pickVal(local.badge_text, normalized.badge_text);
  const resolvedSourceApp = local.source_app || normalized.source_app || mergedDetails.platform || '';

  let dedupeKey = local.dedupe_key || normalized.dedupe_key;
  if (local.kind === 'parcel' && String(dedupeKey).endsWith(':station')) {
    const st = mergedDetails.station_name && mergedDetails.station_name !== '快递驿站'
      ? mergedDetails.station_name
      : (mergedDetails.courier || resolvedTitle);
    dedupeKey = `parcel:${resolvedCode.toUpperCase()}:${st || 'station'}`;
  } else if (local.kind === 'queue' && String(dedupeKey).includes('queue:餐厅排队:')) {
    dedupeKey = `queue:${mergedDetails.restaurant || resolvedTitle}:${mergedDetails.queue_no || 'active'}`;
  }

  return {
    ...local,
    ...normalized,
    title: cleanStr(resolvedTitle, 64),
    subtitle: resolvedSubtitle,
    primary_code: cleanStr(resolvedCode, 32),
    badge_text: cleanStr(resolvedBadge, 32),
    event_time: local.event_time || normalized.event_time,
    end_time: local.end_time || normalized.end_time,
    details: mergedDetails,
    source_app: cleanStr(resolvedSourceApp, 40),
    dedupe_key: dedupeKey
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
  const zeroPayRe = /(?:实付|实付款|实际支付|合计实付|实付金额|支付金额|已支付|付款金额|应付金额|需付)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*0+(?:\.0{1,2})?(?=\s|$|元|块|[^\d.])|(?:团购抵扣|券抵扣|优惠券抵扣|免单|0元购|全额抵扣|积分全额抵扣)[\s\S]{0,24}(?:[¥￥]\s*0+(?:\.0{1,2})?|0+(?:\.0{1,2})?\s*元)/i;
  if (!zeroPayRe.test(text)) return false;
  const positiveActualPayRe = /(?:实付|实付款|实际支付|已支付|支付金额|扣款金额|已扣款)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*(?!0+(?:\.0{1,2})?(?:\s|$|元|块|[^\d.]))\d+(?:,\d{3})*(?:\.\d{1,2})?/i;
  return !positiveActualPayRe.test(text);
}

function hasPaymentEvidence(rawText) {
  const text = String(rawText || '').trim();
  if (!text || isZeroYuanPayment(text)) return false;

  const positiveMatch = re => {
    const m = text.match(re);
    if (!m) return false;
    const numStr = String(m[1] || '').replace(/,/g, '');
    return Number.isFinite(Number(numStr)) && Number(numStr) > 0;
  };

  const labelThenAmount = /(?:实付|实付款|已支付|付款成功|支付成功|支付金额|已扣款?|扣款金额|总计|合计|订单金额|Paid|Total\s*Paid)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|US\$|\$)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i;
  const currencyWithVerb = /(?:[¥￥]|CNY|RMB|\bRM\b|MYR|SGD|S\$|US\$)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*元?/i;
  const verbPattern = /(?:已支付|付款成功|支付成功|实付|支付|扣款|支出|购买|下单成功|微信支付|支付宝|TNG|Paid)/i;
  const minusCurrency = /(?:^|\n)\s*[-−]\s*(?:[¥￥]|RM|S\$|\$)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2}))\s*(?:元)?(?:\n|$)/;
  return positiveMatch(labelThenAmount) || (positiveMatch(currencyWithVerb) && verbPattern.test(text)) || positiveMatch(minusCurrency);
}

module.exports = {
  CARD_KINDS,
  KIND_META,
  extractUrls,
  normalizeDateFromText,
  formatShortDateCn,
  stripLeadingStatusBarLines,
  detectParcelPlatform,
  detectQueuePlatform,
  detectFlightPlatform,
  detectTicketPlatform,
  parseLiveCardText,
  parseLiveCardSmart,
  parseQueueHtmlSnapshot,
  isZeroYuanPayment,
  hasPaymentEvidence
};
