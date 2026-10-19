const test = require('node:test');
const assert = require('node:assert/strict');
const LunarCalendar = require('../src/services/lunar');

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
