const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sqlite3 = require('sqlite3').verbose();
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
process.env.ATOM_INVITE_CODE = 'P1P2-TEST-9999';

const { db, rawDb, initDb } = require('../src/config/db');
const authService = require('../src/services/auth');
const finance = require('../src/services/finance-store');
const { createFinanceService } = require('../src/services/finance');
const { prepareNotification } = require('../src/services/finance-capture');
const { router: authRouter, authMiddleware } = require('../src/routes/auth');
const shortcutRouter = require('../src/routes/shortcut');
const crudRouter = require('../src/routes/crud');
const calorieRouter = require('../src/routes/calorie');
const reviewRouter = require('../src/routes/review');
const {
    getZonedDateTime,
    runMinuteTaskAlerts,
    runEveningHabitReminder,
    runSundayWeeklyReviewJob,
    runHealthSyncWatchdog
} = require('../src/services/scheduler');
const { runColdBackup, listBackups } = require('../src/services/backup');
const { generateWeeklyReview, formatWeeklyReviewPushText } = require('../src/services/weekly-review');

let server;
let origin;
let ownerToken = '';
let subToken = '';

const runSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.run(sql, params, function (err) { err ? reject(err) : resolve(this); });
});
const allSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
});

before(async () => {
    initDb(rawDb);
    await authService.authReady;
    await finance.ready;

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    app.use('/api/shortcut', shortcutRouter);
    app.use('/api', authMiddleware);
    app.use('/api', calorieRouter);
    app.use('/api', reviewRouter);
    app.use('/api', crudRouter);

    server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;

    const ownerReg = await fetch(`${origin}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'p1owner', password: 'StrongPassword123!' })
    }).then(r => r.json());
    ownerToken = ownerReg.token;

    const subReg = await fetch(`${origin}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'p1sub', password: 'StrongPassword123!', inviteCode: 'P1P2-TEST-9999' })
    }).then(r => r.json());
    subToken = subReg.token;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await authService.closeAllUserDbs();
    await new Promise((resolve) => db.close(resolve));
});

test('P1-1: custom habits survive initDb() restart and app.js has no hardcoded 5-habit purge', async () => {
    const customId = 'habit-custom-meditation';
    const addRes = await fetch(`${origin}/api/habits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ownerToken}` },
        body: JSON.stringify({ id: customId, name: '冥想15分钟', mode: 'boolean', target: 1, unit: '次', icon: 'sage', order_idx: 9 })
    });
    assert.equal(addRes.status, 200);

    // Simulate service restart calling initDb()
    initDb(rawDb);
    await new Promise(r => setTimeout(r, 80));

    const habits = await fetch(`${origin}/api/habits`, {
        headers: { 'Authorization': `Bearer ${ownerToken}` }
    }).then(r => r.json());
    const found = habits.find(h => h.id === customId);
    assert.ok(found, 'Custom habit must survive initDb() restart without being soft-deleted');
    assert.equal(found.deleted_at, null);

    const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf-8');
    assert.doesNotMatch(appJs, /const allowedNames = new Set\(\['喝水'/);
});

test('P1-2: personal body profile is stored per-tenant in settings DB and real 60kg weights survive initDb()', async () => {
    // Owner & sub-user store completely different body profiles
    await fetch(`${origin}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ownerToken}` },
        body: JSON.stringify({ fitness_profile: { height: 180, startWeight: 80, target: 72, age: 21, sex: 'male', activity: 1.55 } })
    });
    await fetch(`${origin}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${subToken}` },
        body: JSON.stringify({ fitness_profile: { height: 162, startWeight: 54, target: 50, age: 24, sex: 'female', activity: 1.375 } })
    });

    const ownerSettings = await fetch(`${origin}/api/settings`, { headers: { 'Authorization': `Bearer ${ownerToken}` } }).then(r => r.json());
    const subSettings = await fetch(`${origin}/api/settings`, { headers: { 'Authorization': `Bearer ${subToken}` } }).then(r => r.json());

    assert.equal(ownerSettings.fitness_profile.height, 180);
    assert.equal(ownerSettings.fitness_profile.target, 72);
    assert.equal(subSettings.fitness_profile.height, 162);
    assert.equal(subSettings.fitness_profile.target, 50);
    assert.equal(subSettings.fitness_profile.sex, 'female');

    // A real 60kg record must not be deleted by initDb()
    await fetch(`${origin}/api/fitness_logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ownerToken}` },
        body: JSON.stringify({ id: 'fit-real-60', date: '2026-11-20', weight: 60, note: '晨起空腹' })
    });
    initDb(rawDb);
    await new Promise(r => setTimeout(r, 80));
    const logs = await fetch(`${origin}/api/fitness_logs`, { headers: { 'Authorization': `Bearer ${ownerToken}` } }).then(r => r.json());
    assert.ok(logs.some(l => l.id === 'fit-real-60'), 'Real 60kg record must not be purged on restart');

    // No personal birthday hardcoded in source/public
    for (const rel of ['public/app.js', 'public/calorie-scanner.js', 'public/initial_state.json', 'src/routes/calorie.js', 'src/services/food-calorie.js']) {
        const text = fs.readFileSync(path.join(__dirname, '..', rel), 'utf-8');
        assert.doesNotMatch(text, /2005-03-08/, `${rel} must not hardcode personal birthday`);
    }
});

test('P1-3: English WeChat Pay notifications parse via rules while personal chats remain excluded', async (t) => {
    const memDb = new sqlite3.Database(':memory:');
    t.after(() => new Promise(resolve => memDb.close(resolve)));
    const f = createFinanceService(memDb);
    await f.ready;

    let aiCalls = 0;
    const noAI = async () => { aiCalls++; return null; };
    const collect = async (input) => {
        const cap = await prepareNotification(f, input, { requestAI: noAI });
        return cap.ignored ? cap : (await f.ingest([cap.row])).results[0];
    };
    const base = { app: 'WeChat', title: 'WeChat Pay', received_at: '2026-11-24T12:30:00+08:00' };

    const enPaid = await collect({ ...base, idempotency_key: 'wx-en-1', body: 'You paid ¥18.50 to Starbucks' });
    assert.equal(enPaid.ignored, undefined);
    assert.equal(enPaid.record.flow, 'expense');
    assert.equal(enPaid.record.amount_minor, 1850);
    assert.equal(enPaid.record.currency, 'CNY');
    assert.equal(enPaid.record.merchant, 'Starbucks');
    assert.equal(enPaid.record.status, 'confirmed');

    const mixedTitle = await collect({ ...base, idempotency_key: 'wx-en-2', body: '已支付¥32.00' });
    assert.equal(mixedTitle.record.status, 'confirmed');
    assert.equal(mixedTitle.record.amount_minor, 3200);

    const enIncome = await collect({ ...base, idempotency_key: 'wx-en-3', body: 'You received a payment of ¥50.00' });
    assert.equal(enIncome.record.flow, 'income');
    assert.equal(enIncome.record.amount_minor, 5000);
    assert.equal(enIncome.record.status, 'confirmed');

    const enRefund = await collect({ ...base, idempotency_key: 'wx-en-4', body: 'Refund of ¥12.00' });
    assert.equal(enRefund.record.flow, 'refund');
    assert.equal(enRefund.record.amount_minor, 1200);
    assert.equal(enRefund.record.status, 'needs_review');

    const personalChat = await collect({ ...base, title: 'Alice', idempotency_key: 'wx-en-5', body: 'You paid ¥50.00' });
    assert.equal(personalChat.ignored, true);
    assert.equal(personalChat.reason, 'wechat_sender');

    const grouped = await collect({ ...base, title: '[2 messages] WeChat Pay', idempotency_key: 'wx-en-6', body: 'You paid ¥18.50' });
    assert.equal(grouped.record.status, 'needs_review');
    assert.equal(aiCalls, 0);
});

test('P1-4: scheduler uses explicit UTC+8 timezone and traverses both owner and sub-user tenants', async () => {
    // 2026-11-24 01:00:00Z MUST resolve to 09:00 in Asia/Shanghai regardless of host OS timezone
    const zoned = getZonedDateTime(new Date('2026-11-24T01:00:00Z'), 'Asia/Shanghai');
    assert.equal(zoned.dateStr, '2026-11-24');
    assert.equal(zoned.timeStr, '09:00');

    // Seed one due task for owner and one due task for sub-user at 09:15 UTC+8
    await fetch(`${origin}/api/planner_tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ownerToken}` },
        body: JSON.stringify({ id: 'sched-owner-task', title: '主人晨会', date: '2026-11-24', start_time: '09:15', time: '09:15', remind: 1, done: 0 })
    });
    await fetch(`${origin}/api/planner_tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${subToken}` },
        body: JSON.stringify({ id: 'sched-sub-task', title: '子账号复盘', date: '2026-11-24', start_time: '09:15', time: '09:15', remind: 1, done: 0 })
    });

    const pushed = [];
    const results = await runMinuteTaskAlerts(new Date('2026-11-24T01:00:00Z'), {
        timeZone: 'Asia/Shanghai',
        sendPushNotification: async (title, body, _url, targetDb) => {
            pushed.push({ title, body, targetDb });
            return { success: true };
        }
    });

    assert.equal(results.length, 2, 'Scheduler must iterate both owner and sub-user');
    assert.ok(pushed.some(p => p.title === '主人晨会' && p.body.includes('15分钟后')));
    assert.ok(pushed.some(p => p.title === '子账号复盘' && p.body.includes('15分钟后')));
    const ownerPush = pushed.find(p => p.title === '主人晨会');
    const subPush = pushed.find(p => p.title === '子账号复盘');
    assert.notEqual(ownerPush.targetDb, subPush.targetDb, 'Each tenant push must target its own tenant DB');

    // Evening habit reminder also runs per tenant
    const habitPushes = [];
    await runEveningHabitReminder(new Date('2026-11-24T12:00:00Z'), {
        timeZone: 'Asia/Shanghai',
        sendPushNotification: async (title, body, _url, targetDb) => {
            habitPushes.push({ title, body, targetDb });
            return { success: true };
        }
    });
    assert.equal(habitPushes.length, 2, 'Evening habit reminder must notify both tenants');
});

test('P2-1: daily cold backup creates valid SQLite snapshots for main + user DBs and prunes beyond 14 days', async (t) => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atom-backup-test-'));
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

    const mainDbPath = path.join(tmpRoot, 'database.sqlite');
    const userDir = path.join(tmpRoot, 'users');
    const backupDir = path.join(tmpRoot, 'backups');
    fs.mkdirSync(userDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });

    const createSeededDb = (filePath, noteVal) => new Promise((resolve, reject) => {
        const d = new sqlite3.Database(filePath);
        d.serialize(() => {
            d.run('CREATE TABLE items (id TEXT PRIMARY KEY, note TEXT)');
            d.run('INSERT INTO items (id, note) VALUES (?, ?)', ['1', noteVal]);
        });
        d.close(err => (err ? reject(err) : resolve()));
    });

    await createSeededDb(mainDbPath, 'owner-secret-ledger');
    await createSeededDb(path.join(userDir, 'user_sub1.sqlite'), 'sub1-ledger');

    // Pre-create 16 older dated folders so retention=14 must prune 3 folders after adding today's snapshot
    for (let i = 1; i <= 16; i++) {
        const day = String(i).padStart(2, '0');
        fs.mkdirSync(path.join(backupDir, `2026-10-${day}`), { recursive: true });
    }

    const res = await runColdBackup({
        dbPath: mainDbPath,
        userDbDir: userDir,
        backupDir,
        retentionDays: 14,
        dateStamp: '2026-11-24'
    });

    assert.equal(res.success, true);
    assert.equal(res.files.length, 2);
    assert.equal(res.pruned.length, 3);

    const remaining = listBackups({ backupDir });
    assert.equal(remaining.length, 14);
    assert.equal(remaining[0].date, '2026-11-24');

    // Verify backed-up SQLite file is actually queryable and intact
    const snapMain = new sqlite3.Database(path.join(backupDir, '2026-11-24', 'database.sqlite'), sqlite3.OPEN_READONLY);
    const rows = await allSql(snapMain, 'SELECT * FROM items');
    await new Promise(resolve => snapMain.close(resolve));
    assert.equal(rows[0].note, 'owner-secret-ledger');
});

test('P2-2: weekly review aggregates spending, calorie goal days, habits, AI briefs, persists snapshot, and requires auth', async () => {
    // Unauthenticated request blocked with 401
    const unauth = await fetch(`${origin}/api/weekly-review`);
    assert.equal(unauth.status, 401);

    // Seed week 2026-11-16 (Mon) .. 2026-11-22 (Sun) data for owner
    await runSql(rawDb, `INSERT INTO money_records (id, flow, amount, amount_minor, currency, category, date, status) VALUES (?, 'expense', 120, 12000, 'CNY', '吃饭', '2026-11-18', 'confirmed')`, ['wr-m1']);
    await runSql(rawDb, `INSERT INTO money_records (id, flow, amount, amount_minor, currency, category, date, status) VALUES (?, 'expense', 80, 8000, 'CNY', '交通', '2026-11-19', 'confirmed')`, ['wr-m2']);
    await runSql(rawDb, `INSERT INTO fitness_logs (id, date, weight, intake_calories, burn_calories, duration, steps) VALUES (?, '2026-11-18', 79.5, 1600, 400, 45, 8500)`, ['wr-f1']);
    await runSql(rawDb, `INSERT INTO fitness_logs (id, date, weight, intake_calories, burn_calories, duration, steps) VALUES (?, '2026-11-19', 79.1, 1750, 350, 35, 9200)`, ['wr-f2']);
    await runSql(rawDb, `INSERT INTO habit_logs (id, habit_id, date, value, done) VALUES ('wr-hl1', 'habit-water', '2026-11-18', 8, 1)`);
    await runSql(rawDb, `INSERT INTO habit_logs (id, habit_id, date, value, done) VALUES ('wr-hl2', 'habit-exercise', '2026-11-18', 1, 1)`);
    await runSql(rawDb, `INSERT INTO planner_tasks (id, title, date, category, list, done, status, note) VALUES ('wr-ai1', '完成安全加固', '2026-11-19', 'AI日报', 'AI日报', 1, 'done', '完成P0与P1全部修复')`);
    await runSql(rawDb, `INSERT INTO planner_tasks (id, title, date, category, list, done, status) VALUES ('wr-t1', '整理周报', '2026-11-20', '工作', '工作', 1, 'done')`);

    const genRes = await fetch(`${origin}/api/weekly-review/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ownerToken}` },
        body: JSON.stringify({ week: '2026-11-18' })
    });
    assert.equal(genRes.status, 200);
    const body = await genRes.json();
    assert.equal(body.success, true);
    assert.equal(body.review.weekStart, '2026-11-16');
    assert.equal(body.review.weekEnd, '2026-11-22');
    assert.equal(body.review.spending.total, 200);
    assert.equal(body.review.fitness.goalMetDays, 2);
    assert.equal(body.review.fitness.totalDuration, 80);
    assert.ok(body.review.habits.completedCheckins >= 2);
    assert.equal(body.review.aiAndTasks.aiCompletedCount, 1);
    assert.equal(body.review.aiAndTasks.tasksDone, 1);
    assert.ok(body.history.some(h => h.weekStart === '2026-11-16'), 'Snapshot must persist in weekly_reviews');

    const pushText = formatWeeklyReviewPushText(body.review);
    assert.match(pushText, /200\.00/);
    assert.match(pushText, /完成安全加固/);

    // Sunday cron generates & pushes for both tenants
    const sundayPushes = [];
    await runSundayWeeklyReviewJob(new Date('2026-11-22T13:00:00Z'), {
        timeZone: 'Asia/Shanghai',
        sendPushNotification: async (title, msg, _url, targetDb) => {
            sundayPushes.push({ title, msg, targetDb });
            return { success: true };
        }
    });
    assert.equal(sundayPushes.length, 2, 'Sunday weekly review job must run for all tenants');

    // Sub-user cannot trigger Owner-only /api/backups
    const subBackupRes = await fetch(`${origin}/api/backups`, {
        headers: { 'Authorization': `Bearer ${subToken}` }
    });
    assert.equal(subBackupRes.status, 403);
});

test('P2-3: modular CSS (public/styles) and modular JS (public/js) manifest, HTML tags, and SW cache are complete and balanced', () => {
    const pubDir = path.join(__dirname, '..', 'public');
    const styleCss = fs.readFileSync(path.join(pubDir, 'style.css'), 'utf-8');
    const cssImports = [...styleCss.matchAll(/@import\s+url\(['"]\.\/(styles\/[^'"]+)['"]\);/g)].map(m => m[1]);
    assert.equal(cssImports.length, 8, 'style.css must import all 8 CSS modules');
    for (const rel of cssImports) {
        const txt = fs.readFileSync(path.join(pubDir, rel), 'utf-8');
        let depth = 0;
        for (const ch of txt) {
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
            assert.ok(depth >= 0, `${rel} must not have unmatched closing brace`);
        }
        assert.equal(depth, 0, `${rel} must have balanced braces`);
    }

    const indexHtml = fs.readFileSync(path.join(pubDir, 'index.html'), 'utf-8');
    const swJs = fs.readFileSync(path.join(pubDir, 'sw.js'), 'utf-8');
    const jsModules = [
        'js/db-adapter.js',
        'js/i18n.js',
        'js/workout-dock.js',
        'js/anniversaries.js',
        'js/voice-assistant.js',
        'js/notifications.js',
        'js/trash-modal.js'
    ];
    const appIdx = indexHtml.indexOf('/app.js');
    assert.ok(appIdx > 0, 'index.html must load /app.js');
    for (const rel of jsModules) {
        const full = path.join(pubDir, rel);
        assert.ok(fs.existsSync(full), `${rel} must exist on disk`);
        const modIdx = indexHtml.indexOf(`/${rel}`);
        assert.ok(modIdx > 0 && modIdx < appIdx, `index.html must load /${rel} before /app.js`);
        assert.ok(swJs.includes(`'/${rel}'`), `sw.js must cache /${rel}`);
    }
    for (const rel of cssImports) {
        assert.ok(swJs.includes(`'/${rel}'`), `sw.js must cache /${rel}`);
    }
});

test('Health sync reliability: locked-screen 0 payload never wipes existing day metrics, status endpoint & 21:30 watchdog work', async () => {
    const prevToken = process.env.FINANCE_INGEST_TOKEN;
    process.env.FINANCE_INGEST_TOKEN = 'health-reliability-token';
    try {
        const testDate = '2026-11-26';
        // 1. Unlocked sync sends real steps & calories
        const res1 = await fetch(`${origin}/api/shortcut/health`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer health-reliability-token' },
            body: JSON.stringify({ date: testDate, steps: 8600, active_calories: 540, duration: 40 })
        }).then(r => r.json());
        assert.equal(res1.steps, 8600);
        assert.equal(res1.burn_calories, 540);

        // 2. Subsequent locked-screen sync sends 0 -> must NOT overwrite 8600 / 540
        const res2 = await fetch(`${origin}/api/shortcut/health`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer health-reliability-token' },
            body: JSON.stringify({ date: testDate, steps: 0, active_calories: 0 })
        }).then(r => r.json());
        assert.equal(res2.steps, 8600, 'Locked-screen 0 steps must not overwrite existing steps');
        assert.equal(res2.burn_calories, 540, 'Locked-screen 0 calories must not overwrite existing burn');

        // 3. Status endpoint requires auth and reports 7-day continuity
        const unauthStatus = await fetch(`${origin}/api/shortcut/health/status`);
        assert.equal(unauthStatus.status, 401);
        const statusRes = await fetch(`${origin}/api/shortcut/health/status?days=7`, {
            headers: { 'Authorization': 'Bearer health-reliability-token' }
        }).then(r => r.json());
        assert.equal(statusRes.success, true);
        assert.equal(statusRes.days.length, 7);

        // 4. 21:30 watchdog reminds owner on an unsynced date, and stays silent on synced date
        const alertsUnsynced = [];
        await runHealthSyncWatchdog(new Date('2026-11-27T13:30:00Z'), {
            timeZone: 'Asia/Shanghai',
            sendPushNotification: async (title, body) => { alertsUnsynced.push({ title, body }); return { success: true }; }
        });
        assert.equal(alertsUnsynced.length, 1, 'Watchdog must remind owner once when unsynced');
        assert.match(alertsUnsynced[0].title, /Apple Health/);

        const alertsSynced = [];
        await runHealthSyncWatchdog(new Date('2026-11-26T13:30:00Z'), {
            timeZone: 'Asia/Shanghai',
            sendPushNotification: async (title, body) => { alertsSynced.push({ title, body }); return { success: true }; }
        });
        assert.equal(alertsSynced.length, 0, 'Watchdog must stay silent once today has synced');
    } finally {
        if (prevToken === undefined) delete process.env.FINANCE_INGEST_TOKEN;
        else process.env.FINANCE_INGEST_TOKEN = prevToken;
    }
});

test('iOS Widget endpoint (/api/shortcut/widget) requires ingest token and returns aggregated day snapshot', async () => {
    const prevToken = process.env.FINANCE_INGEST_TOKEN;
    process.env.FINANCE_INGEST_TOKEN = 'widget-test-token-2026';
    try {
        const unauth = await fetch(`${origin}/api/shortcut/widget?date=2026-11-26`);
        assert.equal(unauth.status, 401);

        await runSql(
            rawDb,
            `INSERT OR REPLACE INTO planner_tasks (id, title, date, start_time, end_time, duration, done, status, deleted_at)
             VALUES ('w-task-1', '小组件接口测试', '2026-11-26', '10:00', '11:00', 60, 0, 'pending', NULL)`
        );

        const res = await fetch(`${origin}/api/shortcut/widget?date=2026-11-26`, {
            headers: { 'Authorization': 'Bearer widget-test-token-2026' }
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.success, true);
        assert.equal(body.date, '2026-11-26');
        assert.ok(Array.isArray(body.tasks) && body.tasks.some(t => t.id === 'w-task-1'));
        assert.ok(Array.isArray(body.habits));
        assert.equal(body.fitness.steps, 8600);
        assert.equal(body.fitness.burn_calories, 540);
        assert.equal(body.fitness.synced, true);

        const widgetSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'ios_widget_large.js'), 'utf-8');
        assert.match(widgetSrc, /const SERVER_URL = "https:\/\//);
        assert.match(widgetSrc, /\/api\/shortcut\/widget/);
        assert.match(widgetSrc, /shortcuts:\/\/run-shortcut\?name=/);
        assert.match(widgetSrc, /toggle_task:/);
        assert.match(widgetSrc, /add_water:/);
        assert.match(widgetSrc, /toggle_habit:/);
        assert.doesNotMatch(widgetSrc, /https?:\/\/\d{1,3}(?:\.\d{1,3}){3}/);
    } finally {
        if (prevToken === undefined) delete process.env.FINANCE_INGEST_TOKEN;
        else process.env.FINANCE_INGEST_TOKEN = prevToken;
    }
});

test('iOS Widget interactive action endpoint (/api/shortcut/widget-action) toggles tasks, adds water, and checks habits', async () => {
    const prevToken = process.env.FINANCE_INGEST_TOKEN;
    process.env.FINANCE_INGEST_TOKEN = 'widget-action-token-2026';
    try {
        const unauth = await fetch(`${origin}/api/shortcut/widget-action`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: 'toggle_task:w-task-1'
        });
        assert.equal(unauth.status, 401);

        await runSql(
            rawDb,
            `INSERT OR REPLACE INTO habits (id, name, mode, target, unit, icon, order_idx, deleted_at)
             VALUES ('w-habit-water', '每日喝水', 'counter', 2000, 'ml', '💧', 1, NULL)`
        );
        await runSql(
            rawDb,
            `INSERT OR REPLACE INTO habits (id, name, mode, target, unit, icon, order_idx, deleted_at)
             VALUES ('w-habit-read', '晚间阅读', 'check', 1, '次', '📚', 2, NULL)`
        );

        // 1. Plain-text command toggle_task: 0 -> 1 -> 0
        const t1 = await fetch(`${origin}/api/shortcut/widget-action`, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer widget-action-token-2026',
                'Content-Type': 'text/plain'
            },
            body: 'toggle_task:w-task-1'
        });
        assert.equal(t1.status, 200);
        const t1Body = await t1.json();
        assert.equal(t1Body.success, true);
        assert.equal(t1Body.done, true);

        const t2 = await fetch(`${origin}/api/shortcut/widget-action`, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer widget-action-token-2026',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ command: 'toggle_task:w-task-1' })
        });
        const t2Body = await t2.json();
        assert.equal(t2Body.done, false);

        // 2. add_water increments ml habit by 250 and reflects in GET /api/shortcut/widget
        const w1 = await fetch(`${origin}/api/shortcut/widget-action?date=2026-11-26`, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer widget-action-token-2026',
                'Content-Type': 'text/plain'
            },
            body: 'add_water:w-habit-water'
        });
        assert.equal(w1.status, 200);
        const w1Body = await w1.json();
        assert.equal(w1Body.success, true);
        assert.equal(w1Body.delta, 250);
        assert.equal(w1Body.value, 250);

        // 3. toggle_habit toggles check habit on and off
        const h1 = await fetch(`${origin}/api/shortcut/widget-action?date=2026-11-26`, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer widget-action-token-2026',
                'Content-Type': 'text/plain'
            },
            body: 'toggle_habit:w-habit-read'
        });
        assert.equal(h1.status, 200);
        const h1Body = await h1.json();
        assert.equal(h1Body.success, true);
        assert.equal(h1Body.done, true);
        assert.equal(h1Body.value, 1);

        // Verify GET /api/shortcut/widget reflects updated water & habit state
        const snap = await fetch(`${origin}/api/shortcut/widget?date=2026-11-26`, {
            headers: { 'Authorization': 'Bearer widget-action-token-2026' }
        });
        const snapBody = await snap.json();
        const waterRow = snapBody.habits.find(h => h.id === 'w-habit-water');
        const readRow = snapBody.habits.find(h => h.id === 'w-habit-read');
        assert.equal(waterRow.value, 250);
        assert.equal(readRow.done, true);
    } finally {
        if (prevToken === undefined) delete process.env.FINANCE_INGEST_TOKEN;
        else process.env.FINANCE_INGEST_TOKEN = prevToken;
    }
});

test('3-state iOS Liquid Glass theme engine defaults to kitty daytime and switches to midnight at 18:30', () => {
    const vm = require('node:vm');
    const pubDir = path.join(__dirname, '..', 'public');
    const css = fs.readFileSync(path.join(pubDir, 'ios-themes.css'), 'utf-8');
    let depth = 0;
    for (const ch of css) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        assert.ok(depth >= 0, 'ios-themes.css must not have unmatched closing brace');
    }
    assert.equal(depth, 0, 'ios-themes.css must have balanced braces');
    assert.match(css, /data-atom-theme="kitty"/);
    assert.match(css, /data-atom-theme="silver"/);
    assert.match(css, /data-atom-theme="silver-dark"/);
    assert.match(css, /data-atom-theme="midnight"/);

    for (const art of ['theme-kitty.webp', 'theme-silver.webp', 'theme-midnight.webp']) {
        assert.ok(fs.existsSync(path.join(pubDir, 'assets', art)), `${art} must exist in public/assets`);
    }

    const indexHtml = fs.readFileSync(path.join(pubDir, 'index.html'), 'utf-8');
    const swJs = fs.readFileSync(path.join(pubDir, 'sw.js'), 'utf-8');
    assert.match(indexHtml, /\/ios-themes\.css/);
    assert.match(indexHtml, /\/ios-theme-switcher\.js/);
    assert.match(swJs, /'\/ios-themes\.css'/);
    assert.match(swJs, /'\/ios-theme-switcher\.js'/);

    const store = new Map();
    const attrs = {};
    const ctx = {
        window: {},
        localStorage: {
            getItem: k => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v))
        },
        document: {
            readyState: 'loading',
            documentElement: { setAttribute: (k, v) => { attrs[k] = v; } },
            addEventListener: () => {},
            querySelector: () => null,
            querySelectorAll: () => []
        },
        setInterval: () => 0,
        Date
    };
    ctx.window = ctx;
    const js = fs.readFileSync(path.join(pubDir, 'ios-theme-switcher.js'), 'utf-8');
    vm.runInNewContext(js, ctx);
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 14, 0)), 'kitty');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 18, 29)), 'kitty');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 18, 30)), 'midnight');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 23, 15)), 'midnight');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 28, 6, 29)), 'midnight');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 28, 6, 30)), 'kitty');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 14, 0), 'silver'), 'silver');
    assert.equal(ctx.AtomThemeStudio.resolveScheduledTheme(new Date(2026, 10, 27, 18, 30), 'silver'), 'silver-dark');
});
