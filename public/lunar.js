/**
 * Lunar Calendar, Zodiac & Anniversary Engine (1900 - 2100)
 */
(function(global) {
const lunarInfo = [
  0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
  0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
  0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,0x06ca0,0x0b550,0x15355,0x04da0,0x0a5d0,0x14573,0x052d0,0x0a9a8,0x0e950,0x06aa0,
  0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b5a0,0x195a6,
  0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x055c0,0x0ab60,0x096d5,0x092e0,
  0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
  0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,0x05aa0,0x076a3,0x096d0,0x04bd7,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
  0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06aa0,0x1a6c4,0x0aae0,
  0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
  0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,0x0d520
];

const lunarMonthNames = ['', '正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
const lunarDayNames = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
];
const ganNames = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
const zhiNames = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'];
const animalNames = ['鼠','牛','虎','兔','龙','蛇','马','羊','猴','鸡','狗','猪'];
const animalEmojis = ['🐭','🐮','🐯','🐰','🐲','🐍','🐴','🐑','🐵','🐔','🐶','🐷'];
const BASE_UTC = Date.UTC(1900, 0, 31);
const pad2 = n => String(n).padStart(2, '0');
const isLeapSolar = y => (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);

const leapMonth = y => (y >= 1900 && y <= 2100 ? lunarInfo[y - 1900] & 0xf : 0);
const leapDays = y => (leapMonth(y) ? ((lunarInfo[y - 1900] & 0x10000) ? 30 : 29) : 0);
const monthDays = (y, m) => (y < 1900 || y > 2100 || m < 1 || m > 12 ? 30 : ((lunarInfo[y - 1900] & (0x10000 >> m)) ? 30 : 29));
function lYearDays(y) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) if (lunarInfo[y - 1900] & i) sum++;
  return sum + leapDays(y);
}

function solarToLunar(y, m, d) {
  if (y < 1900 || y > 2100) return null;
  let offset = Math.round((Date.UTC(y, m - 1, d) - BASE_UTC) / 86400000);
  if (offset < 0) return null;
  let iYear, temp = 0;
  for (iYear = 1900; iYear < 2101 && offset > 0; iYear++) { temp = lYearDays(iYear); offset -= temp; }
  if (offset < 0) { offset += temp; iYear--; }

  const leap = leapMonth(iYear);
  let isLeap = false, iMonth = 1;
  for (; iMonth < 13 && offset > 0; iMonth++) {
    if (leap > 0 && iMonth === leap + 1 && !isLeap) { --iMonth; isLeap = true; temp = leapDays(iYear); }
    else temp = monthDays(iYear, iMonth);
    if (isLeap && iMonth === leap + 1) isLeap = false;
    offset -= temp;
  }
  if (offset === 0 && leap > 0 && iMonth === leap + 1) { if (isLeap) isLeap = false; else { isLeap = true; --iMonth; } }
  if (offset < 0) { offset += temp; --iMonth; }

  const iDay = offset + 1, gzYear = ganNames[(iYear - 4) % 10] + zhiNames[(iYear - 4) % 12], animal = animalNames[(iYear - 4) % 12];
  const monthName = (isLeap ? '闰' : '') + (lunarMonthNames[iMonth] || `${iMonth}月`), dayName = lunarDayNames[iDay] || `${iDay}日`;
  return { lunarYear: iYear, lunarMonth: iMonth, lunarDay: iDay, isLeap, monthName, dayName, chineseText: `${monthName}${dayName}`, fullChineseText: `${gzYear}年(${animal}) ${monthName}${dayName}`, ganZhiYear: gzYear, animal };
}

function lunarToSolar(lunarYear, lunarMonth, lunarDay, isLeap = false) {
  if (lunarYear < 1900 || lunarYear > 2100) return null;
  let offset = 0;
  for (let y = 1900; y < lunarYear; y++) offset += lYearDays(y);
  const leap = leapMonth(lunarYear), curDays = (isLeap && leap === lunarMonth) ? leapDays(lunarYear) : monthDays(lunarYear, lunarMonth);
  const safeDay = Math.min(Math.max(1, lunarDay), curDays);
  for (let m = 1; m < lunarMonth; m++) { offset += monthDays(lunarYear, m); if (leap > 0 && m === leap) offset += leapDays(lunarYear); }
  if (isLeap && leap === lunarMonth) offset += monthDays(lunarYear, lunarMonth);
  const target = new Date(BASE_UTC + (offset + safeDay - 1) * 86400000);
  const y = target.getUTCFullYear(), m = target.getUTCMonth() + 1, d = target.getUTCDate();
  return { year: y, month: m, day: d, dateStr: `${y}-${pad2(m)}-${pad2(d)}` };
}

function parseAnnivDate(anniv) {
  let year = null, month = null, day = null;
  if (anniv.lunar_month && anniv.lunar_day) {
    month = Number(anniv.lunar_month); day = Number(anniv.lunar_day);
    if (anniv.date?.length === 10) year = Number(anniv.date.slice(0, 4));
  } else if (anniv.date) {
    const parts = anniv.date.trim().split('-').map(Number);
    if (parts.length === 3) [year, month, day] = parts;
    else if (parts.length === 2) [month, day] = parts;
  }
  return { year, month, day, isLunar: !!anniv.is_lunar, isLeap: !!anniv.is_leap };
}

function parseRefDate(ref) {
  if (typeof ref === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ref)) { const [ry, rm, rd] = ref.split('-').map(Number); return { ry, rm, rd, refUtc: Date.UTC(ry, rm - 1, rd) }; }
  if (ref instanceof Date) { const ry = ref.getFullYear(), rm = ref.getMonth() + 1, rd = ref.getDate(); return { ry, rm, rd, refUtc: Date.UTC(ry, rm - 1, rd) }; }
  const now = new Date(), ry = now.getFullYear(), rm = now.getMonth() + 1, rd = now.getDate();
  return { ry, rm, rd, refUtc: Date.UTC(ry, rm - 1, rd) };
}

function normalizeZodiacIndex(zodiac) {
  if (typeof zodiac === 'number' && Number.isInteger(zodiac)) return zodiac >= 0 && zodiac < 12 ? zodiac : -1;
  const raw = String(zodiac || '').trim().replace(/^属/, '');
  if (!raw) return -1;
  const idx = animalNames.indexOf(raw);
  return idx >= 0 ? idx : zhiNames.indexOf(raw);
}

function getZodiacInfo(lunarYear) {
  const y = Number(lunarYear);
  if (!Number.isInteger(y) || y < 1900 || y > 2100) return null;
  const idx = ((y - 4) % 12 + 12) % 12, ganIdx = ((y - 4) % 10 + 10) % 10, animal = animalNames[idx], emoji = animalEmojis[idx];
  return { index: idx, animal, emoji, ganZhiYear: ganNames[ganIdx] + zhiNames[idx], label: `${emoji} 属${animal}` };
}

function getAnniversaryZodiac(anniv) {
  if (!anniv || (anniv.type && anniv.type !== 'birthday')) return null;
  const parsed = parseAnnivDate(anniv);
  if (!parsed.year || parsed.year < 1900 || parsed.year > 2100) return null;
  if (parsed.isLunar) return getZodiacInfo(parsed.year);
  const lunar = solarToLunar(parsed.year, parsed.month || 6, parsed.day || 15);
  return lunar ? getZodiacInfo(lunar.lunarYear) : null;
}

function getNextOccurrence(anniv, referenceDate) {
  const { ry: refYear, refUtc } = parseRefDate(referenceDate), parsed = parseAnnivDate(anniv);
  if (!parsed.month || !parsed.day) return null;
  let nextSolarStr = null, targetYear = refYear, diffDays = -1;

  if (parsed.isLunar) {
    for (let y = refYear - 1; y <= refYear + 2; y++) {
      const solar = lunarToSolar(y, parsed.month, parsed.day, parsed.isLeap);
      if (!solar) continue;
      const diff = Math.round((Date.UTC(solar.year, solar.month - 1, solar.day) - refUtc) / 86400000);
      if (diff >= 0) { nextSolarStr = solar.dateStr; targetYear = y; diffDays = diff; break; }
    }
  } else {
    for (let y = refYear; y <= refYear + 2; y++) {
      const m = parsed.month, d = (m === 2 && parsed.day === 29 && !isLeapSolar(y)) ? 28 : parsed.day;
      const diff = Math.round((Date.UTC(y, m - 1, d) - refUtc) / 86400000);
      if (diff >= 0) { nextSolarStr = `${y}-${pad2(m)}-${pad2(d)}`; targetYear = y; diffDays = diff; break; }
    }
  }
  if (!nextSolarStr) return null;

  const count = (parsed.year && targetYear >= parsed.year) ? targetYear - parsed.year : null;
  const countLabel = count === null ? '' : (anniv.type === 'birthday' ? `迎第 ${count} 岁生日` : (anniv.type === 'anniversary' ? `迎第 ${count} 周年` : `第 ${count} 年`));
  const dateDescription = parsed.isLunar
    ? `农历 ${(parsed.isLeap ? '闰' : '') + (lunarMonthNames[parsed.month] || `${parsed.month}月`)}${lunarDayNames[parsed.day] || `${parsed.day}日`} (今年公历 ${nextSolarStr.slice(5)})`
    : `公历 ${pad2(parsed.month)}-${pad2(parsed.day)}`;
  const z = getAnniversaryZodiac(anniv);
  return {
    nextDate: nextSolarStr, diffDays, isToday: diffDays === 0, targetYear, count, countLabel, dateDescription,
    isLunar: parsed.isLunar, birthYear: parsed.year || null, zodiac: z?.animal || null, zodiacEmoji: z?.emoji || '', zodiacLabel: z?.label || ''
  };
}

function isAnniversaryOnSolarDate(anniv, solarDateStr) {
  if (!solarDateStr || solarDateStr.length !== 10) return false;
  const parsed = parseAnnivDate(anniv);
  if (!parsed.month || !parsed.day) return false;
  const [sy, sm, sd] = solarDateStr.split('-').map(Number);
  if (parsed.year && sy < parsed.year) return false;
  if (parsed.isLunar) {
    const lunar = solarToLunar(sy, sm, sd);
    if (!lunar) return false;
    if (parsed.isLeap) return lunar.isLeap && lunar.lunarMonth === parsed.month && lunar.lunarDay === parsed.day;
    const cDays = monthDays(lunar.lunarYear, lunar.lunarMonth);
    return !lunar.isLeap && lunar.lunarMonth === parsed.month && ((parsed.day > cDays && lunar.lunarDay === cDays) || lunar.lunarDay === parsed.day);
  }
  if (parsed.month === 2 && parsed.day === 29 && sm === 2 && sd === 28 && !isLeapSolar(sy)) return true;
  return sm === parsed.month && sd === parsed.day;
}

function getDaysPassed(startDateStr, referenceDateStr) {
  if (!startDateStr || startDateStr.length !== 10) return null;
  const [sy, sm, sd] = startDateStr.split('-').map(Number), { refUtc } = parseRefDate(referenceDateStr);
  const diff = Math.floor((refUtc - Date.UTC(sy, sm - 1, sd)) / 86400000);
  return diff >= 0 ? diff : null;
}

function inferBirthYearsByZodiac(options = {}) {
  const zodiacIndex = normalizeZodiacIndex(options.zodiac);
  if (zodiacIndex < 0) return [];
  let minAge = (options.minAge !== undefined && options.minAge !== null && options.minAge !== '') ? Number(options.minAge) : null;
  let maxAge = (options.maxAge !== undefined && options.maxAge !== null && options.maxAge !== '') ? Number(options.maxAge) : null;
  if (minAge === null && maxAge === null) return [];
  if (minAge === null) minAge = maxAge;
  if (maxAge === null) maxAge = minAge + 9;
  if (!Number.isFinite(minAge) || !Number.isFinite(maxAge)) return [];
  minAge = Math.min(120, Math.max(0, Math.floor(minAge)));
  maxAge = Math.min(120, Math.max(0, Math.floor(maxAge)));
  if (minAge > maxAge) [minAge, maxAge] = [maxAge, minAge];

  const isLunar = options.isLunar !== undefined ? !!options.isLunar : true;
  const month = options.month ? Number(options.month) : null, day = options.day ? Number(options.day) : null, isLeap = !!options.isLeap;
  const { ry, rm, rd, refUtc } = parseRefDate(options.referenceDate);
  const refLunar = solarToLunar(ry, rm, rd) || { lunarYear: ry, lunarMonth: rm, lunarDay: rd };
  const rangeMid = (minAge + maxAge) / 2, exactList = [], xusuiList = [], nearbyList = [];

  for (let lunarYear = 1900; lunarYear <= refLunar.lunarYear; lunarYear++) {
    if (((lunarYear - 4) % 12 + 12) % 12 !== zodiacIndex) continue;
    const zodiacInfo = getZodiacInfo(lunarYear);
    if (!zodiacInfo) continue;
    const xuSui = refLunar.lunarYear - lunarYear + 1;
    let fillYear = lunarYear, solarYear = lunarYear, zhouSui = 0;

    if (isLunar) {
      if (month && day) {
        solarYear = lunarToSolar(lunarYear, month, day, isLeap)?.year || lunarYear;
        const curYearSolar = lunarToSolar(refLunar.lunarYear, month, day, isLeap);
        const had = curYearSolar ? refUtc >= Date.UTC(curYearSolar.year, curYearSolar.month - 1, curYearSolar.day) : true;
        zhouSui = (refLunar.lunarYear - lunarYear) - (had ? 0 : 1);
      } else zhouSui = refLunar.lunarYear - lunarYear;
    } else {
      if (month && day) {
        const matched = [lunarYear, lunarYear + 1].find(sy => {
          const checkDay = (month === 2 && day === 29 && !isLeapSolar(sy)) ? 28 : day;
          return solarToLunar(sy, month, checkDay)?.lunarYear === lunarYear;
        });
        if (!matched) continue;
        solarYear = fillYear = matched;
      }
      const had = (!month || !day) ? true : (rm > month || (rm === month && rd >= day));
      zhouSui = (ry - solarYear) - (had ? 0 : 1);
    }
    if (zhouSui < 0 || zhouSui > 125) continue;

    const matchType = (zhouSui >= minAge && zhouSui <= maxAge) ? 'exact' : ((xuSui >= minAge && xuSui <= maxAge) ? 'xusui' : 'nearby');
    const cand = {
      fillYear, lunarYear, solarYear, zhouSui, xuSui,
      zodiac: zodiacInfo.animal, emoji: zodiacInfo.emoji, ganZhiYear: zodiacInfo.ganZhiYear,
      matchType, matchLabel: matchType === 'exact' ? '周岁匹配' : (matchType === 'xusui' ? '虚岁命中' : '临近参考'),
      distance: zhouSui < minAge ? (minAge - zhouSui) : (zhouSui > maxAge ? (zhouSui - maxAge) : 0),
      centerDist: Math.abs(zhouSui - rangeMid)
    };
    if (matchType === 'exact') exactList.push(cand);
    else if (matchType === 'xusui') xusuiList.push(cand);
    else nearbyList.push(cand);
  }

  exactList.sort((a, b) => (a.centerDist - b.centerDist) || (b.lunarYear - a.lunarYear));
  xusuiList.sort((a, b) => (Math.abs(a.xuSui - rangeMid) - Math.abs(b.xuSui - rangeMid)) || (b.lunarYear - a.lunarYear));
  nearbyList.sort((a, b) => (a.distance - b.distance) || (a.centerDist - b.centerDist) || (b.lunarYear - a.lunarYear));
  if (exactList.length > 0) return [...exactList, ...xusuiList];

  const result = [...xusuiList], seen = new Set(result.map(i => i.lunarYear));
  for (const item of nearbyList) {
    if (result.length >= 2) break;
    if (!seen.has(item.lunarYear)) { result.push(item); seen.add(item.lunarYear); }
  }
  return xusuiList.length >= 2 ? result.slice(0, 3) : result;
}

const CN_DIGIT = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
function parseCnNumber(raw) {
  const s = String(raw || '').trim().replace(/^初/, '');
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '正') return 1; if (s === '冬') return 11; if (s === '腊') return 12; if (s === '十') return 10;
  if (s === '二十' || s === '廿') return 20; if (s === '三十' || s === '卅') return 30;
  if ((s[0] === '廿' || s[0] === '卅') && s.length === 2 && CN_DIGIT[s[1]] !== undefined) return (s[0] === '廿' ? 20 : 30) + CN_DIGIT[s[1]];
  if (s.includes('十')) { const [t, o] = s.split('十'); const tv = t ? CN_DIGIT[t] : 1, ov = o ? CN_DIGIT[o] : 0; return (tv !== undefined && ov !== undefined) ? tv * 10 + ov : null; }
  return s.length === 1 && CN_DIGIT[s] !== undefined ? CN_DIGIT[s] : null;
}

function parseZodiacAgeFromText(text) {
  const src = String(text || '');
  const res = { zodiac: null, minAge: null, maxAge: null, isLunar: /(农历|阴历|正月|冬月|腊月|闰[正一二三四五六七八九十冬腊]|初[一二三四五六七八九十]|廿[一二三四五六七八九]?|三十)/.test(src), lunarMonth: 0, lunarDay: 0, isLeap: 0 };
  const zm = src.match(/属\s*([鼠牛虎兔龙蛇马羊猴鸡狗猪])/) || src.match(/([鼠牛虎兔龙蛇马羊猴鸡狗猪])年(?:生|出生)/);
  if (zm) res.zodiac = zm[1];

  const lm = src.match(/(?:农历|阴历)?\s*(闰)?\s*(正|冬|腊|十[一二]|[一二三四五六七八九十]|\d{1,2})\s*月\s*(初[一二三四五六七八九十]|十[一二三四五六七八九]?|二十|廿[一二三四五六七八九]?|二[一二三四五六七八九]|三十|\d{1,2})\s*[日号]?/);
  if (lm && (res.isLunar || /初|廿|闰|正|冬|腊/.test(lm[0]))) {
    const m = parseCnNumber(lm[2]), d = parseCnNumber(lm[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 30) { res.isLunar = true; res.isLeap = lm[1] ? 1 : 0; res.lunarMonth = m; res.lunarDay = d; }
  }

  const num = '[0-9一二三四五六七八九十]+';
  const rm = src.match(new RegExp(`(${num})\\s*(?:到|至|-|~|～)\\s*(${num})\\s*岁?`));
  if (rm) { const a = parseCnNumber(rm[1]), b = parseCnNumber(rm[2]); if (a !== null && b !== null) { res.minAge = Math.min(a, b); res.maxAge = Math.max(a, b); return res; } }
  const patterns = [
    [new RegExp(`(${num})\\s*出头`), n => n >= 10 && [n, n + 4]],
    [new RegExp(`(${num})\\s*(?:多|几|来)\\s*岁?`), n => [n, n % 10 === 0 ? n + 9 : n + 5]],
    [new RegExp(`快\\s*(${num})\\s*岁?`), n => [Math.max(0, n - 3), n]],
    [new RegExp(`(${num})\\s*岁?\\s*(?:左右|上下)`), n => [Math.max(0, n - 2), n + 2]],
    [new RegExp(`(${num})\\s*岁`), n => [n, n]]
  ];
  for (const [re, calc] of patterns) {
    const m = src.match(re);
    if (m) { const n = parseCnNumber(m[1]); const pair = n !== null && calc(n); if (pair) { [res.minAge, res.maxAge] = pair; break; } }
  }
  return res;
}

const LunarCalendar = {
  lunarInfo, lunarMonthNames, lunarDayNames, ganNames, zhiNames, animalNames, animalEmojis,
  solarToLunar, lunarToSolar, parseAnnivDate, getNextOccurrence, isAnniversaryOnSolarDate,
  getDaysPassed, normalizeZodiacIndex, getZodiacInfo, getAnniversaryZodiac, inferBirthYearsByZodiac, parseZodiacAgeFromText
};

if (typeof module !== 'undefined' && module.exports) module.exports = LunarCalendar;
if (typeof window !== 'undefined') window.LunarCalendar = LunarCalendar;
})(typeof window !== 'undefined' ? window : globalThis);
