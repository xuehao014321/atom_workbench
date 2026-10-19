/**
 * Lunar Calendar & Anniversary Engine (1900 - 2100)
 * 高精度、无第三方依赖、纯本地计算的中国农历天文算法引擎
 */

const lunarInfo = [
    0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2, // 1900-1909
    0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977, // 1910-1919
    0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970, // 1920-1929
    0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950, // 1930-1939
    0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557, // 1940-1949
    0x06ca0,0x0b550,0x15355,0x04da0,0x0a5d0,0x14573,0x052d0,0x0a9a8,0x0e950,0x06aa0, // 1950-1959
    0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0, // 1960-1969
    0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b5a0,0x195a6, // 1970-1979
    0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570, // 1980-1989
    0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x055c0,0x0ab60,0x096d5,0x092e0, // 1990-1999
    0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5, // 2000-2009
    0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930, // 2010-2019
    0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530, // 2020-2029
    0x05aa0,0x076a3,0x096d0,0x04bd7,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45, // 2030-2039
    0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0, // 2040-2049
    0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06aa0,0x1a6c4,0x0aae0, // 2050-2059
    0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4, // 2060-2069
    0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0, // 2070-2079
    0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160, // 2080-2089
    0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252, // 2090-2099
    0x0d520 // 2100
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

function lYearDays(y) {
    let sum = 348;
    for (let i = 0x8000; i > 0x8; i >>= 1) {
        sum += (lunarInfo[y - 1900] & i) ? 1 : 0;
    }
    return sum + leapDays(y);
}

function leapMonth(y) {
    if (y < 1900 || y > 2100) return 0;
    return lunarInfo[y - 1900] & 0xf;
}

function leapDays(y) {
    if (leapMonth(y)) {
        return (lunarInfo[y - 1900] & 0x10000) ? 30 : 29;
    }
    return 0;
}

function monthDays(y, m) {
    if (y < 1900 || y > 2100 || m > 12 || m < 1) return 30;
    return (lunarInfo[y - 1900] & (0x10000 >> m)) ? 30 : 29;
}

/**
 * 公历转农历 (y, m, d 均为数字，m从1开始)
 */
function solarToLunar(y, m, d) {
    if (y < 1900 || y > 2100) return null;
    const baseDate = new Date(Date.UTC(1900, 0, 31));
    const objDate = new Date(Date.UTC(y, m - 1, d));
    let offset = Math.round((objDate.getTime() - baseDate.getTime()) / 86400000);
    if (offset < 0) return null;

    let iYear, temp = 0;
    for (iYear = 1900; iYear < 2101 && offset > 0; iYear++) {
        temp = lYearDays(iYear);
        offset -= temp;
    }
    if (offset < 0) {
        offset += temp;
        iYear--;
    }

    const leap = leapMonth(iYear);
    let isLeap = false;
    let iMonth = 1;
    for (iMonth = 1; iMonth < 13 && offset > 0; iMonth++) {
        if (leap > 0 && iMonth === (leap + 1) && !isLeap) {
            --iMonth;
            isLeap = true;
            temp = leapDays(iYear);
        } else {
            temp = monthDays(iYear, iMonth);
        }

        if (isLeap && iMonth === (leap + 1)) isLeap = false;
        offset -= temp;
    }

    if (offset === 0 && leap > 0 && iMonth === leap + 1) {
        if (isLeap) isLeap = false;
        else {
            isLeap = true;
            --iMonth;
        }
    }
    if (offset < 0) {
        offset += temp;
        --iMonth;
    }

    const iDay = offset + 1;
    const gzYear = ganNames[(iYear - 4) % 10] + zhiNames[(iYear - 4) % 12];
    const animal = animalNames[(iYear - 4) % 12];
    const monthName = (isLeap ? '闰' : '') + (lunarMonthNames[iMonth] || `${iMonth}月`);
    const dayName = lunarDayNames[iDay] || `${iDay}日`;

    return {
        lunarYear: iYear,
        lunarMonth: iMonth,
        lunarDay: iDay,
        isLeap,
        monthName,
        dayName,
        chineseText: `${monthName}${dayName}`,
        fullChineseText: `${gzYear}年(${animal}) ${monthName}${dayName}`,
        ganZhiYear: gzYear,
        animal
    };
}

/**
 * 农历转公历
 */
function lunarToSolar(lunarYear, lunarMonth, lunarDay, isLeap = false) {
    if (lunarYear < 1900 || lunarYear > 2100) return null;
    let offset = 0;
    for (let y = 1900; y < lunarYear; y++) {
        offset += lYearDays(y);
    }

    const leap = leapMonth(lunarYear);
    let curMonthDays = 30;
    if (isLeap && leap === lunarMonth) {
        curMonthDays = leapDays(lunarYear);
    } else {
        curMonthDays = monthDays(lunarYear, lunarMonth);
    }
    const safeDay = Math.min(Math.max(1, lunarDay), curMonthDays);

    for (let m = 1; m < lunarMonth; m++) {
        offset += monthDays(lunarYear, m);
        if (leap > 0 && m === leap) {
            offset += leapDays(lunarYear);
        }
    }
    if (isLeap && leap === lunarMonth) {
        offset += monthDays(lunarYear, lunarMonth);
    }

    offset += (safeDay - 1);

    const baseDate = new Date(Date.UTC(1900, 0, 31));
    const targetDate = new Date(baseDate.getTime() + offset * 86400000);
    const y = targetDate.getUTCFullYear();
    const m = targetDate.getUTCMonth() + 1;
    const d = targetDate.getUTCDate();
    const pad = n => String(n).padStart(2, '0');
    return {
        year: y,
        month: m,
        day: d,
        dateStr: `${y}-${pad(m)}-${pad(d)}`
    };
}

/**
 * 标准化农历纪念日定义，提取 lunar_month 和 lunar_day
 */
function parseAnnivDate(anniv) {
    let year = null, month = null, day = null;
    if (anniv.lunar_month && anniv.lunar_day) {
        month = Number(anniv.lunar_month);
        day = Number(anniv.lunar_day);
        if (anniv.date && anniv.date.length === 10) {
            year = Number(anniv.date.slice(0, 4));
        }
    } else if (anniv.date) {
        const parts = anniv.date.trim().split('-');
        if (parts.length === 3) {
            year = Number(parts[0]);
            month = Number(parts[1]);
            day = Number(parts[2]);
        } else if (parts.length === 2) {
            month = Number(parts[0]);
            day = Number(parts[1]);
        }
    }
    return { year, month, day, isLunar: !!anniv.is_lunar, isLeap: !!anniv.is_leap };
}

/**
 * 计算纪念日下一次到达的公历日期及倒数剩余天数
 * @param {Object} anniv 纪念日对象
 * @param {string|Date} [referenceDate] 参考基准日期，默认今天 (YYYY-MM-DD)
 */
function getNextOccurrence(anniv, referenceDate) {
    let ref;
    if (typeof referenceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
        const [ry, rm, rd] = referenceDate.split('-').map(Number);
        ref = new Date(Date.UTC(ry, rm - 1, rd));
    } else if (referenceDate instanceof Date) {
        ref = new Date(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()));
    } else {
        const now = new Date();
        ref = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    }

    const refYear = ref.getUTCFullYear();
    const parsed = parseAnnivDate(anniv);
    if (!parsed.month || !parsed.day) return null;

    let nextSolarStr = null;
    let targetYear = refYear;
    let diffDays = -1;

    if (parsed.isLunar) {
        // 农历每年对应的公历日期不同
        for (let y = refYear; y <= refYear + 2; y++) {
            const solar = lunarToSolar(y, parsed.month, parsed.day, parsed.isLeap);
            if (!solar) continue;
            const targetUtc = Date.UTC(solar.year, solar.month - 1, solar.day);
            const diff = Math.round((targetUtc - ref.getTime()) / 86400000);
            if (diff >= 0) {
                nextSolarStr = solar.dateStr;
                targetYear = y;
                diffDays = diff;
                break;
            }
        }
    } else {
        // 公历每年循环
        for (let y = refYear; y <= refYear + 2; y++) {
            let m = parsed.month;
            let d = parsed.day;
            // 闰年2月29日平年容错
            if (m === 2 && d === 29) {
                const isLeapYear = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
                if (!isLeapYear) d = 28;
            }
            const targetUtc = Date.UTC(y, m - 1, d);
            const diff = Math.round((targetUtc - ref.getTime()) / 86400000);
            if (diff >= 0) {
                const pad = n => String(n).padStart(2, '0');
                nextSolarStr = `${y}-${pad(m)}-${pad(d)}`;
                targetYear = y;
                diffDays = diff;
                break;
            }
        }
    }

    if (!nextSolarStr) return null;

    // 年龄 / 周年计算
    let count = null;
    let label = '';
    if (parsed.year && targetYear >= parsed.year) {
        count = targetYear - parsed.year;
        if (anniv.type === 'birthday') {
            label = `迎第 ${count} 岁生日`;
        } else if (anniv.type === 'anniversary') {
            label = `迎第 ${count} 周年`;
        } else {
            label = `第 ${count} 年`;
        }
    }

    // 中文日期描述
    let dateDescription = '';
    if (parsed.isLunar) {
        const mName = (parsed.isLeap ? '闰' : '') + (lunarMonthNames[parsed.month] || `${parsed.month}月`);
        const dName = lunarDayNames[parsed.day] || `${parsed.day}日`;
        dateDescription = `农历 ${mName}${dName} (今年对应阳历 ${nextSolarStr.slice(5)})`;
    } else {
        dateDescription = `公历 ${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
    }

    return {
        nextDate: nextSolarStr,
        diffDays,
        isToday: diffDays === 0,
        targetYear,
        count,
        countLabel: label,
        dateDescription,
        isLunar: parsed.isLunar
    };
}

/**
 * 判断指定公历日期是否命中了某个纪念日（供日历月视图/单日视图打点）
 * @param {Object} anniv 纪念日对象
 * @param {string} solarDateStr 公历日期 YYYY-MM-DD
 */
function isAnniversaryOnSolarDate(anniv, solarDateStr) {
    if (!solarDateStr || solarDateStr.length !== 10) return false;
    const parsed = parseAnnivDate(anniv);
    if (!parsed.month || !parsed.day) return false;

    const [sy, sm, sd] = solarDateStr.split('-').map(Number);
    if (parsed.year && sy < parsed.year) return false;

    if (parsed.isLunar) {
        const lunar = solarToLunar(sy, sm, sd);
        if (!lunar) return false;
        // 允许闰月匹配或普通月匹配
        if (parsed.isLeap) {
            return lunar.isLeap && lunar.lunarMonth === parsed.month && lunar.lunarDay === parsed.day;
        }
        // 如果是除夕/月末，比如用户设定三十但该月只有29天
        const cDays = monthDays(lunar.lunarYear, lunar.lunarMonth);
        const matchDay = (parsed.day > cDays && lunar.lunarDay === cDays) || (lunar.lunarDay === parsed.day);
        return !lunar.isLeap && lunar.lunarMonth === parsed.month && matchDay;
    } else {
        const targetMM = String(parsed.month).padStart(2, '0');
        const targetDD = String(parsed.day).padStart(2, '0');
        // 平年2月28日兼容2月29日生日
        if (targetMM === '02' && targetDD === '29' && sm === 2 && sd === 28) {
            const isLeap = (sy % 4 === 0 && sy % 100 !== 0) || (sy % 400 === 0);
            if (!isLeap) return true;
        }
        return sm === parsed.month && sd === parsed.day;
    }
}

/**
 * 计算两个日期之间经历的天数（如恋爱、结婚纪念日累计天数）
 */
function getDaysPassed(startDateStr, referenceDateStr) {
    if (!startDateStr || startDateStr.length !== 10) return null;
    const [sy, sm, sd] = startDateStr.split('-').map(Number);
    const startUtc = Date.UTC(sy, sm - 1, sd);
    let refUtc;
    if (referenceDateStr && referenceDateStr.length === 10) {
        const [ry, rm, rd] = referenceDateStr.split('-').map(Number);
        refUtc = Date.UTC(ry, rm - 1, rd);
    } else {
        const now = new Date();
        refUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    }
    const diff = Math.floor((refUtc - startUtc) / 86400000);
    return diff >= 0 ? diff : null;
}

const LunarCalendar = {
    lunarInfo,
    lunarMonthNames,
    lunarDayNames,
    ganNames,
    zhiNames,
    animalNames,
    solarToLunar,
    lunarToSolar,
    parseAnnivDate,
    getNextOccurrence,
    isAnniversaryOnSolarDate,
    getDaysPassed
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = LunarCalendar;
}
if (typeof window !== 'undefined') {
    window.LunarCalendar = LunarCalendar;
}
