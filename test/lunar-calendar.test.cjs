const test = require('node:test');
const assert = require('node:assert/strict');
process.env.ATOM_DB_PATH = ':memory:';
const sqlite3 = require('sqlite3').verbose();
const LunarCalendar = require('../src/services/lunar');
const PublicLunarCalendar = require('../public/lunar');
const { initDb } = require('../src/config/db');
const { normalizeParsedData } = require('../src/routes/voice');
const { saveVoiceDetails } = require('../src/services/voice-details');

test('solarToLunar converts known festive dates with exact precision', () => {
    // 2026 Spring Festival (Chinese New Year)
    const spring2026 = LunarCalendar.solarToLunar(2026, 2, 17);
    assert.equal(spring2026.lunarYear, 2026);
    assert.equal(spring2026.lunarMonth, 1);
    assert.equal(spring2026.lunarDay, 1);
    assert.equal(spring2026.monthName, '正月');
    assert.equal(spring2026.dayName, '初一');
    assert.equal(spring2026.animal, '马');

    // 2026 Mid-Autumn Festival
    const midAutumn2026 = LunarCalendar.solarToLunar(2026, 9, 25);
    assert.equal(midAutumn2026.lunarYear, 2026);
    assert.equal(midAutumn2026.lunarMonth, 8);
    assert.equal(midAutumn2026.lunarDay, 15);
    assert.equal(midAutumn2026.chineseText, '八月十五');

    // 2024 Year of Dragon Spring Festival
    const spring2024 = LunarCalendar.solarToLunar(2024, 2, 10);
    assert.equal(spring2024.lunarYear, 2024);
    assert.equal(spring2024.lunarMonth, 1);
    assert.equal(spring2024.lunarDay, 1);
    assert.equal(spring2024.animal, '龙');
});

test('lunarToSolar converts lunar dates back to solar dates accurately', () => {
    const s1 = LunarCalendar.lunarToSolar(2026, 1, 1);
    assert.equal(s1.dateStr, '2026-02-17');

    const s2 = LunarCalendar.lunarToSolar(2026, 8, 15);
    assert.equal(s2.dateStr, '2026-09-25');

    const s3 = LunarCalendar.lunarToSolar(2024, 1, 1);
    assert.equal(s3.dateStr, '2024-02-10');
});

test('getNextOccurrence computes next solar date and countdown days for lunar birthdays', () => {
    // Reference date: 2026-01-01
    const momBirthday = {
        title: '妈妈农历生日',
        date: '1970-08-15',
        is_lunar: 1,
        lunar_month: 8,
        lunar_day: 15,
        type: 'birthday'
    };

    const occBefore = LunarCalendar.getNextOccurrence(momBirthday, '2026-01-01');
    assert.equal(occBefore.nextDate, '2026-09-25');
    assert.equal(occBefore.count, 56);
    assert.equal(occBefore.countLabel, '迎第 56 岁生日');
    assert.equal(occBefore.isLunar, true);
    assert.ok(occBefore.diffDays > 0);

    // Reference date: 2026-10-01 (past 2026 mid-autumn, rolls into 2027)
    const occAfter = LunarCalendar.getNextOccurrence(momBirthday, '2026-10-01');
    assert.equal(occAfter.targetYear, 2027);
    assert.equal(occAfter.count, 57);
    assert.ok(occAfter.nextDate.startsWith('2027-'));
    assert.ok(occAfter.diffDays > 0);
});

test('isAnniversaryOnSolarDate accurately matches calendar cells for both lunar and solar events', () => {
    const momLunar = {
        title: '妈妈农历生日',
        date: '1970-08-15',
        is_lunar: 1,
        lunar_month: 8,
        lunar_day: 15,
        type: 'birthday'
    };

    // 2026-09-25 is lunar 8-15 -> true
    assert.equal(LunarCalendar.isAnniversaryOnSolarDate(momLunar, '2026-09-25'), true);
    // 2026-08-15 is solar 8-15, but NOT lunar 8-15 -> false
    assert.equal(LunarCalendar.isAnniversaryOnSolarDate(momLunar, '2026-08-15'), false);

    // Solar anniversary
    const solarAnniv = {
        title: '领证纪念日',
        date: '2020-10-17',
        is_lunar: 0,
        type: 'anniversary'
    };
    assert.equal(LunarCalendar.isAnniversaryOnSolarDate(solarAnniv, '2026-10-17'), true);
    assert.equal(LunarCalendar.isAnniversaryOnSolarDate(solarAnniv, '2026-10-18'), false);
});

test('inferBirthYearsByZodiac handles exact ages, xusui boundaries, and pre-Spring-Festival solar dates', () => {
    // 2026-12-15 + 兔 + 40..49 -> 1987 (39 周岁 / 40 虚岁) & 1975 (51 周岁 / 52 虚岁)
    const rabbit40s = LunarCalendar.inferBirthYearsByZodiac({
        zodiac: '兔',
        minAge: 40,
        maxAge: 49,
        isLunar: true,
        month: 5,
        day: 8,
        referenceDate: '2026-12-15'
    });
    assert.ok(rabbit40s.length >= 2);
    assert.equal(rabbit40s[0].lunarYear, 1987);
    assert.equal(rabbit40s[0].fillYear, 1987);
    assert.equal(rabbit40s[0].zhouSui, 39);
    assert.equal(rabbit40s[0].xuSui, 40);
    assert.equal(rabbit40s[0].matchType, 'xusui');
    assert.equal(rabbit40s[1].lunarYear, 1975);
    assert.equal(rabbit40s[1].matchType, 'nearby');

    // 猴 + 50..59 -> 1968 (exact 58 周岁 / 59 虚岁)
    const monkey50s = LunarCalendar.inferBirthYearsByZodiac({
        zodiac: '猴',
        minAge: 50,
        maxAge: 59,
        isLunar: true,
        referenceDate: '2026-12-15'
    });
    assert.equal(monkey50s[0].lunarYear, 1968);
    assert.equal(monkey50s[0].zhouSui, 58);
    assert.equal(monkey50s[0].matchType, 'exact');

    // 虎 + 40..49 -> 1986 (exact 40 周岁 / 41 虚岁)
    const tiger40s = LunarCalendar.inferBirthYearsByZodiac({
        zodiac: '虎',
        minAge: 40,
        maxAge: 49,
        isLunar: true,
        referenceDate: '2026-12-15'
    });
    assert.equal(tiger40s[0].lunarYear, 1986);
    assert.equal(tiger40s[0].zhouSui, 40);
    assert.equal(tiger40s[0].matchType, 'exact');

    // Solar Jan 20 before 1988 Spring Festival (1988-02-17) is still lunar 1987 (兔)
    const solarPreCny = LunarCalendar.inferBirthYearsByZodiac({
        zodiac: '兔',
        minAge: 35,
        maxAge: 45,
        isLunar: false,
        month: 1,
        day: 20,
        referenceDate: '2026-12-15'
    });
    assert.equal(solarPreCny[0].lunarYear, 1987);
    assert.equal(solarPreCny[0].solarYear, 1988);
    assert.equal(solarPreCny[0].fillYear, 1988);
    assert.equal(solarPreCny[0].zhouSui, 38);

    // Frontend and backend lunar engines return identical zodiac inference results
    const publicParity = PublicLunarCalendar.inferBirthYearsByZodiac({
        zodiac: '兔',
        minAge: 40,
        maxAge: 49,
        isLunar: true,
        month: 5,
        day: 8,
        referenceDate: '2026-12-15'
    });
    assert.deepEqual(publicParity, rabbit40s);
});

test('getAnniversaryZodiac and getNextOccurrence handle zodiac labels and early-year lunar rollover', () => {
    const preCnySolar = {
        title: '表姐生日',
        date: '1988-01-20',
        is_lunar: 0,
        type: 'birthday'
    };
    const occSolar = LunarCalendar.getNextOccurrence(preCnySolar, '2026-12-15');
    assert.equal(occSolar.zodiac, '兔');
    assert.equal(occSolar.zodiacLabel, '🐰 属兔');
    assert.equal(occSolar.birthYear, 1988);

    const wedding = {
        title: '结婚纪念日',
        date: '2020-10-17',
        is_lunar: 0,
        type: 'anniversary'
    };
    assert.equal(LunarCalendar.getAnniversaryZodiac(wedding), null);
    assert.equal(LunarCalendar.getNextOccurrence(wedding, '2026-12-15').zodiac, null);

    const noYear = { title: '朋友生日', date: '08-15', is_lunar: 1, lunar_month: 8, lunar_day: 15, type: 'birthday' };
    assert.equal(LunarCalendar.getAnniversaryZodiac(noYear), null);

    // Early-year reference (2027-01-15) looking for lunar 12-25 should still hit lunar year 2026's 腊月廿五 in Feb 2027
    const laYue = { title: '奶奶生日', date: '1950-12-25', is_lunar: 1, lunar_month: 12, lunar_day: 25, type: 'birthday' };
    const occRoll = LunarCalendar.getNextOccurrence(laYue, '2027-01-15');
    assert.equal(occRoll.targetYear, 2026);
    assert.ok(occRoll.nextDate.startsWith('2027-02-'));
    assert.equal(occRoll.zodiac, '虎');
});

test('parseZodiacAgeFromText extracts Chinese numerals, ranges, and lunar dates', () => {
    const a = LunarCalendar.parseZodiacAgeFromText('二舅四十多岁属兔，农历五月初八生日');
    assert.equal(a.zodiac, '兔');
    assert.equal(a.minAge, 40);
    assert.equal(a.maxAge, 49);
    assert.equal(a.isLunar, true);
    assert.equal(a.lunarMonth, 5);
    assert.equal(a.lunarDay, 8);

    const b = LunarCalendar.parseZodiacAgeFromText('三姨45到50岁，属龙，腊月廿三');
    assert.equal(b.zodiac, '龙');
    assert.equal(b.minAge, 45);
    assert.equal(b.maxAge, 50);
    assert.equal(b.isLunar, true);
    assert.equal(b.lunarMonth, 12);
    assert.equal(b.lunarDay, 23);
});

test('voice normalization and persistence support zodiac age inference and lunar dates including 02-30', async t => {
    const parsed = normalizeParsedData({
        anniversaries: [
            {
                title: '二舅生日',
                name: '二舅',
                date: '05-08',
                type: 'birthday',
                remind_days: 3,
                blessing: '祝二舅身体健康'
            }
        ]
    }, '二舅40多岁属兔，农历五月初八生日', '2026-12-15');

    const item = parsed.anniversaries[0];
    assert.equal(item.is_lunar, 1);
    assert.equal(item.lunar_month, 5);
    assert.equal(item.lunar_day, 8);
    assert.equal(item.date, '1987-05-08');
    assert.equal(item.inferred_year, 1987);
    assert.ok(Array.isArray(item.zodiac_candidates) && item.zodiac_candidates.length >= 2);

    const memDb = new sqlite3.Database(':memory:');
    t.after(() => new Promise(resolve => memDb.close(() => resolve())));
    initDb(memDb);
    await new Promise((resolve, reject) => {
        memDb.all("SELECT name FROM sqlite_master WHERE type='table'", [], err => (err ? reject(err) : resolve()));
    });
    const saved = await saveVoiceDetails(memDb, {
        anniversaries: [
            item,
            {
                title: '农历二月三十纪念',
                date: '02-30',
                type: 'birthday',
                is_lunar: 1,
                lunar_month: 2,
                lunar_day: 30,
                remind_days: 0
            }
        ]
    });
    assert.equal(saved.errors.length, 0);
    assert.equal(saved.stats.anniversaries, 2);

    const rows = await new Promise((resolve, reject) => memDb.all('SELECT title, date, is_lunar, lunar_month, lunar_day FROM anniversaries ORDER BY title ASC', [], (e, r) => e ? reject(e) : resolve(r)));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].title, '二舅生日');
    assert.equal(rows[0].date, '1987-05-08');
    assert.equal(rows[0].is_lunar, 1);
    assert.equal(rows[0].lunar_month, 5);
    assert.equal(rows[0].lunar_day, 8);
    assert.equal(rows[1].date, '02-30');
    assert.equal(rows[1].is_lunar, 1);
});
