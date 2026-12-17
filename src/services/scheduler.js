const cron = require('node-cron');
const { dbContext } = require('../config/db');
const { sendPushNotification } = require('./notifier');
const LunarCalendar = require('./lunar');
const authService = require('./auth');
const { runColdBackup } = require('./backup');
const { generateWeeklyReview, formatWeeklyReviewPushText } = require('./weekly-review');
const { createLiveCardsService } = require('./live-cards');
const { isTestEnv } = require('./finance-parser');

const ATOM_TIMEZONE = (process.env.ATOM_TIMEZONE || 'Asia/Shanghai').trim();
const APP_URL = (process.env.ATOM_PUBLIC_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');

function getZonedDateTime(date = new Date(), timeZone = ATOM_TIMEZONE) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(date);
    const map = {};
    for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    return {
        year: map.year,
        month: map.month,
        day: map.day,
        hours: hour,
        minutes: map.minute,
        seconds: map.second,
        dateStr: `${map.year}-${map.month}-${map.day}`,
        timeStr: `${hour}:${map.minute}`
    };
}

const allSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
});

async function forEachTenant(work, deps = {}) {
    const getTenants = deps.getTenants || authService.getAllTenantContexts;
    const contexts = await getTenants();
    const results = [];
    for (const ctx of contexts) {
        try {
            const res = await dbContext.run(ctx, () => work(ctx));
            results.push({ user: ctx.user?.username || 'owner', ok: true, result: res });
        } catch (err) {
            const errMsg = err?.message || err?.responseText || err?.code || String(err);
            console.warn(`[Scheduler] Tenant job failed (${ctx.user?.username || 'unknown'}):`, errMsg);
            results.push({ user: ctx.user?.username || 'unknown', ok: false, error: errMsg });
        }
    }
    return results;
}

async function runMinuteTaskAlerts(now = new Date(), deps = {}) {
    const tz = deps.timeZone || ATOM_TIMEZONE;
    const notify = deps.sendPushNotification || sendPushNotification;
    const cur = getZonedDateTime(now, tz);
    const fut = getZonedDateTime(new Date(now.getTime() + 15 * 60000), tz);

    return forEachTenant(async (ctx) => {
        const rows = await allSql(
            ctx.db,
            `SELECT * FROM planner_tasks
             WHERE done = 0
               AND (deleted_at IS NULL OR deleted_at = '')
               AND (remind = 1 OR remind = '1')
               AND (
                 (date = ? AND (COALESCE(NULLIF(start_time, ''), time) = ? OR time LIKE ?)) OR
                 (date = ? AND (COALESCE(NULLIF(start_time, ''), time) = ? OR time LIKE ?))
               )`,
            [cur.dateStr, cur.timeStr, `${cur.timeStr}%`, fut.dateStr, fut.timeStr, `${fut.timeStr}%`]
        );

        let sent = 0;
        for (const task of rows) {
            const sTime = task.start_time || (task.time ? task.time.slice(0, 5) : '');
            const is15Min = (task.date === fut.dateStr && sTime === fut.timeStr);
            const timeSpan = task.start_time && task.end_time ? `${task.start_time}-${task.end_time}` : (task.time || sTime);
            const detailNote = task.detail || task.note ? ` · ${task.detail || task.note}` : '';
            const bodyText = is15Min ? `${timeSpan} (15分钟后)${detailNote}` : `${timeSpan} (时间到了)${detailNote}`;
            await notify(task.title, bodyText, APP_URL, ctx.db);
            sent++;
        }
        return { matched: rows.length, sent };
    }, deps);
}

async function runMorningBriefing(now = new Date(), deps = {}) {
    const tz = deps.timeZone || ATOM_TIMEZONE;
    const notify = deps.sendPushNotification || sendPushNotification;
    const { dateStr: todayStr } = getZonedDateTime(now, tz);

    return forEachTenant(async (ctx) => {
        let pushed = 0;

        const tasks = await allSql(
            ctx.db,
            `SELECT * FROM planner_tasks WHERE done = 0 AND (deleted_at IS NULL OR deleted_at = '') AND date = ? ORDER BY COALESCE(NULLIF(start_time, ''), time) ASC`,
            [todayStr]
        );
        if (tasks.length > 0) {
            const taskList = tasks.map(r => `• ${r.time ? r.time + ' ' : ''}${r.title}`).join('\n');
            await notify(`☀️ 今日日程安排 (${tasks.length}项)`, `今日安排:\n${taskList}`, APP_URL, ctx.db);
            pushed++;
        }

        const annivs = await allSql(
            ctx.db,
            `SELECT * FROM anniversaries WHERE deleted_at IS NULL OR deleted_at = ''`
        );
        for (const item of annivs) {
            const typeEmoji = item.type === 'birthday' ? '🎂' : (item.type === 'anniversary' ? '💍' : '🎈');
            const occ = LunarCalendar.getNextOccurrence(item, todayStr);
            if (!occ) continue;

            const note = item.blessing ? `\n祝福备忘：${item.blessing}` : '';
            const ageText = occ.countLabel ? ` (${occ.countLabel})` : '';
            if (occ.diffDays === 0) {
                await notify(`${typeEmoji} 今天是【${item.title}】${ageText}！`, `${occ.dateDescription}，记得及时送上温馨祝福哦～${note}`, APP_URL, ctx.db);
                pushed++;
            } else if (item.remind_days && item.remind_days > 0 && occ.diffDays === item.remind_days) {
                await notify(`💌 纪念日提醒：还有 ${occ.diffDays} 天就是【${item.title}】${ageText}`, `${occ.dateDescription}，提前准备心意与祝福吧～${note}`, APP_URL, ctx.db);
                pushed++;
            }
        }

        return { tasks: tasks.length, pushed };
    }, deps);
}

async function runEveningHabitReminder(now = new Date(), deps = {}) {
    const tz = deps.timeZone || ATOM_TIMEZONE;
    const notify = deps.sendPushNotification || sendPushNotification;
    const { dateStr: todayStr } = getZonedDateTime(now, tz);

    return forEachTenant(async (ctx) => {
        const rows = await allSql(
            ctx.db,
            `SELECT h.name FROM habits h
             LEFT JOIN habit_logs l ON h.id = l.habit_id AND l.date = ? AND (l.deleted_at IS NULL OR l.deleted_at = '')
             WHERE (h.deleted_at IS NULL OR h.deleted_at = '')
               AND (l.done IS NULL OR l.done = 0)`,
            [todayStr]
        );
        if (rows.length === 0) return { missing: 0 };
        const missing = rows.map(r => r.name).join(', ');
        await notify('阿童木工作台: 习惯打卡提醒', `今天还有 ${rows.length} 个习惯待完成: ${missing}`, APP_URL, ctx.db);
        return { missing: rows.length };
    }, deps);
}

async function runEmailBillSync(deps = {}) {
    return forEachTenant(async (ctx) => {
        if (!ctx.finance?.email) return { skipped: true };
        const config = await ctx.finance.email.getConfig();
        if (config.enabled && config.has_password) {
            console.log(`[Scheduler] Running scheduled email bill check (${ctx.user?.username || 'owner'})...`);
            const res = await ctx.finance.email.syncEmails();
            console.log('[Scheduler] Email bill check completed:', res.message);
            return res;
        }
        return { skipped: true };
    }, deps);
}

async function runAiDailyBriefJob(deps = {}) {
    const { summarizePendingDates } = require('./ai-daily-brief');
    return forEachTenant(async (ctx) => {
        const results = await summarizePendingDates(ctx.db);
        const active = results.filter(r => !r.skipped);
        if (active.length) {
            console.log(`[Scheduler] AI daily brief summarized (${ctx.user?.username || 'owner'}):`, active.map(r => `${r.date}(${r.count}条)`).join(', '));
        }
        return results;
    }, deps);
}

async function runDailyBackupJob(now = new Date(), deps = {}) {
    try {
        const res = await runColdBackup({ ...(deps.backupOptions || {}), now, timeZone: deps.timeZone || ATOM_TIMEZONE });
        if (!res.skipped) {
            console.log(`[Scheduler] Daily cold backup completed: ${res.date} (${res.files.length} DBs, pruned ${res.pruned.length})`);
        }
        return res;
    } catch (err) {
        console.warn('[Scheduler] Daily cold backup failed:', err.message);
        return { success: false, error: err.message };
    }
}

async function runSundayWeeklyReviewJob(now = new Date(), deps = {}) {
    const tz = deps.timeZone || ATOM_TIMEZONE;
    const notify = deps.sendPushNotification || sendPushNotification;
    const { dateStr: todayStr } = getZonedDateTime(now, tz);

    return forEachTenant(async (ctx) => {
        const review = await generateWeeklyReview(ctx.db, ctx.finance, {
            todayStr,
            timeZone: tz,
            save: true
        });
        const body = formatWeeklyReviewPushText(review);
        await notify(`📊 本周复盘卡片 (${review.weekStart.slice(5)} ~ ${review.weekEnd.slice(5)})`, body, APP_URL, ctx.db);
        return review;
    }, deps);
}

async function runHealthSyncWatchdog(now = new Date(), deps = {}) {
    const tz = deps.timeZone || ATOM_TIMEZONE;
    const notify = deps.sendPushNotification || sendPushNotification;
    const { dateStr: todayStr } = getZonedDateTime(now, tz);

    return forEachTenant(async (ctx) => {
        // Apple Health 快捷指令目前默认写入工作台主账号，仅对主账号触发防断联提醒
        if (ctx.user && !ctx.user.isOwner && !ctx.user.is_owner) {
            return { skipped: true, reason: 'sub_user' };
        }
        const rows = await allSql(
            ctx.db,
            `SELECT steps, burn_calories, note FROM fitness_logs WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')`,
            [todayStr]
        );
        const hasSynced = rows.some(r =>
            Number(r.steps) > 0 ||
            Number(r.burn_calories) > 0 ||
            String(r.note || '').includes('Apple Health')
        );
        if (hasSynced) {
            return { synced: true, reminded: false };
        }
        await notify(
            '🍎 今日 Apple Health 尚未同步',
            `截至今晚 (${todayStr}) 尚未收到 iPhone 健康数据。请解锁手机后运行一次「Apple Health 健康同步」快捷指令，避免今天步数与消耗漏记。`,
            APP_URL,
            ctx.db
        );
        return { synced: false, reminded: true };
    }, deps);
}

async function runLiveCardsMaintenance(now = new Date(), deps = {}) {
    const refreshQueues = deps.refreshQueues ?? (!isTestEnv() && now.getMinutes() % 4 === 0);
    return forEachTenant(async (ctx) => {
        const svc = ctx.liveCards || createLiveCardsService(ctx.db);
        await svc.ready;
        const materialized = await svc.materializeMedicineCards(null, now);
        const expired = await svc.autoExpireCards(now);
        let queueStats = { total: 0, refreshed: 0 };
        if (refreshQueues) {
            queueStats = await svc.refreshAllActiveQueues(deps);
        }
        return { materialized, expired, queueStats };
    }, deps);
}

function initScheduler() {
    const cronOpts = { timezone: ATOM_TIMEZONE };

    // 1. Every minute: task 15-min advance & due alerts (all tenants, UTC+8)
    cron.schedule('* * * * *', () => { runMinuteTaskAlerts(); }, cronOpts);

    // 2. Daily 09:00 UTC+8: morning briefing & lunar/solar anniversaries (all tenants)
    cron.schedule('0 9 * * *', () => { runMorningBriefing(); }, cronOpts);

    // 3. Daily 20:00 UTC+8: evening habit check-in reminder (all tenants)
    cron.schedule('0 20 * * *', () => { runEveningHabitReminder(); }, cronOpts);

    // 4. Every 2 hours UTC+8: email bill sync (all tenants)
    cron.schedule('0 */2 * * *', () => { runEmailBillSync(); }, cronOpts);

    // 5. Daily 00:10 & 08:45 UTC+8: cloud AI daily brief summarizer
    cron.schedule('10 0 * * *', () => { runAiDailyBriefJob(); }, cronOpts);
    cron.schedule('45 8 * * *', () => { runAiDailyBriefJob(); }, cronOpts);

    // 6. Daily 03:30 UTC+8: SQLite cold backup (keeps latest 14 snapshots)
    cron.schedule('30 3 * * *', () => { runDailyBackupJob(); }, cronOpts);

    // 7. Every Sunday 21:00 UTC+8: Weekly Review Card generation & push (all tenants)
    cron.schedule('0 21 * * 0', () => { runSundayWeeklyReviewJob(); }, cronOpts);

    // 8. Daily 21:30 UTC+8: Apple Health sync watchdog (owner account)
    cron.schedule('30 21 * * *', () => { runHealthSyncWatchdog(); }, cronOpts);

    // 9. Every 4 minutes UTC+8: live cards medicine materialization, expiry, and H5 queue refresh
    cron.schedule('*/4 * * * *', () => { runLiveCardsMaintenance(new Date(), { refreshQueues: true }); }, cronOpts);

    console.log(`Task schedulers initialized [${ATOM_TIMEZONE}] (1-min alerts, 4-min live-cards, 09:00 briefing, 20:00 habits, 21:30 health watchdog, 2h email sync, AI daily brief, 03:30 14-day cold backup, Sun 21:00 weekly review).`);
}

module.exports = {
    ATOM_TIMEZONE,
    getZonedDateTime,
    runMinuteTaskAlerts,
    runMorningBriefing,
    runEveningHabitReminder,
    runEmailBillSync,
    runAiDailyBriefJob,
    runDailyBackupJob,
    runSundayWeeklyReviewJob,
    runHealthSyncWatchdog,
    runLiveCardsMaintenance,
    initScheduler
};
