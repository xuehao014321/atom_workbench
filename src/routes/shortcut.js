const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const finance = require('../services/finance-store');
const { CURRENCIES } = require('../services/finance-parser');
const { prepareNotification } = require('../services/finance-capture');
const { ingestSessions, summarizePendingDates } = require('../services/ai-daily-brief');
function createShortcutRouter(financeService = finance, dependencies = {}) {
const router = express.Router();

function isValidIngestToken(req) {
    const expected = String(process.env.FINANCE_INGEST_TOKEN || '').trim();
    if (!expected) return false;
    const supplied = String(
        req.get('Authorization') ||
        req.query.token ||
        req.body?.token ||
        req.get('x-token') ||
        ''
    ).trim().replace(/^Bearer[:\s]+/i, '').trim();
    if (!supplied) return false;
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

function requireIngestToken(req, res) {
    if (!String(process.env.FINANCE_INGEST_TOKEN || '').trim()) {
        res.status(503).json({ error: '服务端未配置 FINANCE_INGEST_TOKEN，请先在 .env 中设置凭证' });
        return false;
    }
    if (!isValidIngestToken(req)) {
        res.status(401).json({ error: '设备凭证无效' });
        return false;
    }
    return true;
}

// 兼容 iOS 快捷指令发送 text/plain 或未带标准 application/json Header 的情况
router.use(express.text({ type: ['text/*', 'application/octet-stream'], limit: '2mb' }));
router.use((req, _res, next) => {
    if (typeof req.body === 'string') {
        const trimmed = req.body.trim().replace(/^\uFEFF/, '');
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try { req.body = JSON.parse(trimmed); } catch (_) {}
        }
    }
    next();
});

function normalizeShortcutDate(rawDate) {
    const todayUtc8 = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    if (!rawDate) return todayUtc8();
    const s = String(rawDate).trim().replace(/\s+at\s+/i, ' ');
    const ymd = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (ymd) {
        return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    }
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
        return new Date(parsed.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    }
    return todayUtc8();
}

router.post('/bill', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
        const rawBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
        const rawSource = typeof rawBody.source === 'string' ? rawBody.source.trim() : '';
        const inferredSource = rawSource || ((rawBody.app && !rawBody.text && (rawBody.body !== undefined || rawBody.title !== undefined)) ? 'notification' : 'shortcut');
        const input = { ...rawBody, source: inferredSource, idempotency_key: req.get('Idempotency-Key') || rawBody.idempotency_key };
        let row;
        if (input.source === 'notification') {
            const capture = await prepareNotification(financeService, input, dependencies);
            if (capture.ignored) return res.json({ success: true, ...capture, record: null, duplicate: false });
            row = capture.row;
        }
        else if (input.text) row = (await financeService.preview(input)).rows[0];
        else {
            row = { ...input };
            const warnings = [];
            if (!row.currency) warnings.push('币种未提供，请核对');
            if (!row.merchant) warnings.push('交易对象未提供');
            row.status = warnings.length ? 'needs_review' : row.status || 'confirmed';
            row.warnings = warnings;
        }
        row.idempotency_key = input.idempotency_key;
        if (row.external_id) {
            const scope = row.source_app || row.account_id || row.institution || 'unspecified';
            const { hash } = require('../services/finance-parser');
            const extKey = `external:${hash(`${scope}:${row.external_id}`)}`;
            // If user previously deleted this transaction, unbind the import key so re-capture works seamlessly
            const existingPrior = await financeService.get?.('SELECT transaction_id FROM finance_import_keys WHERE import_key = ?', [extKey]);
            if (existingPrior) {
                const priorRec = await financeService.get?.('SELECT * FROM money_records WHERE id = ?', [existingPrior.transaction_id]);
                if (priorRec?.deleted_at) {
                    await financeService.run?.('DELETE FROM finance_import_keys WHERE import_key = ?', [extKey]);
                }
            }
        }
        const result = await financeService.ingest([row]);
        const record = result.results[0].record;
        const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
        const action = result.duplicates ? 'duplicate' : record.status === 'confirmed' ? 'recorded' : record.status === 'pending' ? 'pending' : record.status === 'excluded' ? 'ignored' : 'needs_review';
        const review = action === 'needs_review' ? 'yes' : 'no';
        res.json({ success: true, action, review, parser: record.parse_method || undefined, message: `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`, record, duplicate: Boolean(result.duplicates) });
    } catch (error) { res.status(error.status || 400).json({ success: false, error: error.message }); }
});

// Apple Health / Watch 快捷指令数据同步接口
router.get('/health', (req, res) => {
    res.json({ success: true, message: 'Apple Health Shortcut Endpoint is online. Please send a POST request with JSON body.' });
});

// 最近 7 天 Apple Health 同步状态自检（需有效 FINANCE_INGEST_TOKEN）
router.get('/health/status', (req, res) => {
    if (!requireIngestToken(req, res)) return;
    const { db } = require('../config/db');
    const daysCount = Math.min(30, Math.max(1, Number(req.query?.days) || 7));
    const todayMs = Date.now() + 8 * 3600 * 1000;
    const dates = [];
    for (let i = daysCount - 1; i >= 0; i--) {
        dates.push(new Date(todayMs - i * 86400 * 1000).toISOString().slice(0, 10));
    }
    const startDate = dates[0];
    const today = dates[dates.length - 1];

    db.all(
        'SELECT date, steps, burn_calories, duration, weight, note FROM fitness_logs WHERE date >= ? AND (deleted_at IS NULL OR deleted_at = "") ORDER BY date ASC',
        [startDate],
        (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            const byDate = new Map();
            (rows || []).forEach(r => {
                const d = String(r.date || '').slice(0, 10);
                const prev = byDate.get(d) || { steps: 0, burn_calories: 0, duration: 0, weight: null, hasHealthNote: false };
                byDate.set(d, {
                    steps: Math.max(prev.steps, Number(r.steps) || 0),
                    burn_calories: Math.max(prev.burn_calories, Number(r.burn_calories) || 0),
                    duration: Math.max(prev.duration, Number(r.duration) || 0),
                    weight: Number(r.weight) > 0 ? Number(r.weight) : prev.weight,
                    hasHealthNote: prev.hasHealthNote || String(r.note || '').includes('Apple Health')
                });
            });
            const days = dates.map(d => {
                const info = byDate.get(d);
                const synced = Boolean(info && (info.steps > 0 || info.burn_calories > 0 || info.hasHealthNote));
                return {
                    date: d,
                    synced,
                    steps: info?.steps || 0,
                    burn_calories: info?.burn_calories || 0,
                    duration: info?.duration || 0,
                    weight: info?.weight ?? null
                };
            });
            const missingDays = days.filter(d => !d.synced).map(d => d.date);
            res.json({
                success: true,
                today,
                syncedToday: Boolean(days[days.length - 1]?.synced),
                syncedDaysCount: days.length - missingDays.length,
                totalDays: days.length,
                missingDays,
                days
            });
        }
    );
});

router.post('/health', async (req, res) => {
    if (!requireIngestToken(req, res)) return;

    try {
        const { db } = require('../config/db');
        const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
        // 本地日期（UTC+8），并兼容快捷指令传来的 2026/11/15、2026年11月15日、ISO 时间戳
        const date = normalizeShortcutDate(body.date ?? req.query?.date);

        // 宽松数字解析：兼容快捷指令发来的 "8,234"、"8234 steps"、"123.4 kcal"、数组等格式
        const toNum = (v) => {
            if (v == null || v === '') return null;
            if (Array.isArray(v)) {
                const nums = v.map(toNum).filter(n => n != null);
                return nums.length ? nums.reduce((s, n) => s + n, 0) : null;
            }
            if (typeof v === 'number') return Number.isFinite(v) ? v : null;
            const m = String(v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
            return m ? parseFloat(m[0]) : null;
        };
        const round = (v) => { const n = toNum(v); return n == null ? null : Math.round(n); };
        const fixed1 = (v) => { const n = toNum(v); return n == null ? null : parseFloat(n.toFixed(1)); };

        const rawActive = body.active_calories ?? body.activeCalories ?? body.active_energy ?? body.burn_calories ?? body.calories ?? body['活动能量'] ?? body['活动消耗'] ?? req.query?.active_calories;
        const rawDuration = body.duration ?? body.exercise_minutes ?? body.exerciseMinutes ?? body['运动分钟'] ?? req.query?.duration;
        const rawSteps = body.steps ?? body.step_count ?? body.stepCount ?? body['步数'] ?? req.query?.steps;

        const activeCalories = round(rawActive);
        const duration = round(rawDuration);
        const weight = fixed1(body.weight);
        const bodyFat = fixed1(body.body_fat ?? body.bodyFat);
        const steps = round(rawSteps);
        const restingHR = round(body.resting_heart_rate ?? body.restingHeartRate);
        const sleepHours = fixed1(body.sleep_hours ?? body.sleepHours);
        const received = { active_calories: rawActive ?? null, steps: rawSteps ?? null };
        console.log('[shortcut/health] raw body:', JSON.stringify(body));

        const parts = [];
        if (steps) parts.push(`步数 ${steps.toLocaleString()}步`);
        if (activeCalories) parts.push(`活动消耗 ${activeCalories}kcal`);
        if (duration) parts.push(`运动 ${duration}分钟`);
        if (restingHR) parts.push(`静息心率 ${restingHR}bpm`);
        if (sleepHours) parts.push(`睡眠 ${sleepHours}h`);
        if (body.custom_note) parts.push(body.custom_note);

        const noteText = parts.length ? `🍎 Apple Health | ${parts.join(' · ')}` : (body.note || '🍎 Apple Health 数据同步');

        const newId = 'fit_' + date;
        const parseMeals = (raw) => {
            try {
                const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
                return Array.isArray(arr) ? arr : [];
            } catch {
                return [];
            }
        };

        db.all(
            'SELECT * FROM fitness_logs WHERE date = ? AND (deleted_at IS NULL OR deleted_at = "") ORDER BY (CASE WHEN weight > 0 THEN 0 ELSE 1 END), (CASE WHEN id = ? THEN 1 ELSE 0 END), created_at DESC',
            [date, newId],
            (err, rows) => {
                if (err) return res.status(500).json({ error: err.message });

                if (rows && rows.length > 0) {
                    const existing = rows[0];
                    const extras = rows.slice(1);

                    const mergedMealsArr = [];
                    const seenMeals = new Set();
                    rows.forEach(r => {
                        parseMeals(r.meals).forEach(m => {
                            if (!m) return;
                            const key = m.id || `${m.name || ''}_${m.calories || 0}_${m.time || ''}`;
                            if (!seenMeals.has(key)) {
                                seenMeals.add(key);
                                mergedMealsArr.push(m);
                            }
                        });
                    });
                    const mergedMealsJson = JSON.stringify(mergedMealsArr);
                    const mealCaloriesSum = mergedMealsArr.reduce((s, m) => s + (Number(m.calories) || 0), 0);
                    const maxIntake = Math.max(0, ...rows.map(r => Number(r.intake_calories) || 0));
                    const newIntake = mealCaloriesSum > 0 ? mealCaloriesSum : maxIntake;

                    const forceOverwrite = Boolean(body.force_overwrite);
                    const maxBurn = Math.max(0, ...rows.map(r => Number(r.burn_calories) || 0));
                    const newBurn = activeCalories != null
                        ? (forceOverwrite ? activeCalories : Math.max(maxBurn, activeCalories))
                        : maxBurn;
                    const maxSteps = Math.max(0, ...rows.map(r => Number(r.steps) || 0));
                    const newSteps = steps != null
                        ? (forceOverwrite ? steps : Math.max(maxSteps, steps))
                        : maxSteps;
                    const maxDuration = Math.max(0, ...rows.map(r => Number(r.duration) || 0));
                    const newDuration = (duration != null && duration > 0) ? Math.max(maxDuration, duration) : maxDuration;

                    const bestWeightRow = rows.find(r => Number(r.weight) > 0);
                    const newWeight = (weight != null && weight > 0) ? weight : (bestWeightRow ? bestWeightRow.weight : existing.weight);
                    const bestFatRow = rows.find(r => Number(r.body_fat) > 0);
                    const newBodyFat = (bodyFat != null && bodyFat > 0) ? bodyFat : (bestFatRow ? bestFatRow.body_fat : existing.body_fat);

                    const mergedParts = [];
                    if (newSteps > 0) mergedParts.push(`步数 ${newSteps.toLocaleString()}步`);
                    if (newBurn > 0) mergedParts.push(`活动消耗 ${newBurn}kcal`);
                    if (newDuration > 0) mergedParts.push(`运动 ${newDuration}分钟`);
                    if (restingHR) mergedParts.push(`静息心率 ${restingHR}bpm`);
                    if (sleepHours) mergedParts.push(`睡眠 ${sleepHours}h`);
                    if (body.custom_note) mergedParts.push(body.custom_note);
                    const finalNoteText = mergedParts.length ? `🍎 Apple Health | ${mergedParts.join(' · ')}` : noteText;

                    const keptLines = [];
                    const seenLines = new Set();
                    rows.forEach(r => {
                        String(r.note || '').split('\n').forEach(line => {
                            const trimmed = line.trim();
                            if (trimmed && !trimmed.includes('Apple Health') && !seenLines.has(trimmed)) {
                                seenLines.add(trimmed);
                                keptLines.push(trimmed);
                            }
                        });
                    });
                    const newNote = [...keptLines, finalNoteText].join('\n');

                    // 保留已有的非 Apple Health 运动/习惯或饮食热量，否则回写活动消耗以兼容旧字段
                    const hasWorkoutNote = keptLines.some(l => l.includes('[习惯打卡]') || l.includes('[完成]'));
                    const preservedCalories = (hasWorkoutNote && Number(existing.calories) > 0)
                        ? Number(existing.calories)
                        : (newIntake > 0
                            ? newIntake
                            : (keptLines.length > 0 && Number(existing.calories) > 0 ? Number(existing.calories) : newBurn));

                    db.run(
                        'UPDATE fitness_logs SET calories = ?, burn_calories = ?, steps = ?, duration = ?, weight = ?, body_fat = ?, meals = ?, intake_calories = ?, note = ? WHERE id = ?',
                        [preservedCalories, newBurn, newSteps, newDuration, newWeight, newBodyFat, mergedMealsJson, newIntake, newNote, existing.id],
                        function(uErr) {
                            if (uErr) return res.status(500).json({ error: uErr.message });
                            const finishResponse = () => res.json({
                                success: true,
                                message: '已更新今日健康数据',
                                id: existing.id,
                                date,
                                active_calories: newBurn,
                                burn_calories: newBurn,
                                intake_calories: newIntake,
                                steps: newSteps,
                                duration: newDuration,
                                weight: newWeight,
                                merged_duplicates: extras.length,
                                received
                            });
                            if (extras.length > 0) {
                                const dupIds = extras.map(r => r.id);
                                const placeholders = dupIds.map(() => '?').join(',');
                                db.run(`DELETE FROM fitness_logs WHERE id IN (${placeholders})`, dupIds, () => finishResponse());
                            } else {
                                finishResponse();
                            }
                        }
                    );
                } else {
                    const initBurn = activeCalories || 0;
                    const initSteps = steps || 0;
                    const initDuration = duration || 0;
                    db.run(
                        `INSERT INTO fitness_logs (id, date, weight, body_fat, calories, burn_calories, steps, duration, meals, intake_calories, note, deleted_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ?, NULL)
                         ON CONFLICT(id) DO UPDATE SET
                           weight = COALESCE(excluded.weight, fitness_logs.weight),
                           body_fat = COALESCE(excluded.body_fat, fitness_logs.body_fat),
                           calories = CASE WHEN COALESCE(fitness_logs.intake_calories, 0) > 0 THEN fitness_logs.calories ELSE excluded.calories END,
                           burn_calories = excluded.burn_calories,
                           steps = excluded.steps,
                           duration = MAX(COALESCE(fitness_logs.duration, 0), excluded.duration),
                           note = excluded.note,
                           deleted_at = NULL`,
                        [newId, date, weight, bodyFat, initBurn, initBurn, initSteps, initDuration, noteText],
                        function(iErr) {
                            if (iErr) return res.status(500).json({ error: iErr.message });
                            res.json({
                                success: true,
                                message: '已新建今日健康数据',
                                id: newId,
                                date,
                                active_calories: initBurn,
                                burn_calories: initBurn,
                                intake_calories: 0,
                                steps: initSteps,
                                duration: initDuration,
                                weight,
                                received
                            });
                        }
                    );
                }
            }
        );
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// 增量同步本机 AI 协作会话，并按需触发过去/指定日期的每日简报汇总
router.post('/ai-sync', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
        const targetDb = dependencies.aiBriefDb || require('../config/db').db;
        const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
        const sessions = Array.isArray(body.sessions) ? body.sessions : (body.session_id ? [body] : []);
        const ingested = await ingestSessions(targetDb, sessions);
        const summarized = await summarizePendingDates(targetDb, {
            includeToday: Boolean(body.summarize_today),
            force: Boolean(body.force_summarize),
            explicitDates: Array.isArray(body.summarize_dates) ? body.summarize_dates : undefined,
            callAI: dependencies.callAI
        });
        res.json({ success: true, ingested, summarized });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
// iOS Scriptable 桌面小组件只读聚合接口（使用 FINANCE_INGEST_TOKEN 鉴权，单次 HTTPS 请求拉取今日全量摘要）
router.get('/widget', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
        const targetDb = dependencies.widgetDb || require('../config/db').db;
        const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
            targetDb.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
        });
        const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
            targetDb.get(sql, params, (err, row) => (err ? reject(err) : resolve(row || null)));
        });

        const date = normalizeShortcutDate(req.query?.date);

        const [tasks, habits, habitLogs, fitnessRows, latestReview] = await Promise.all([
            dbAll(
                `SELECT id, title, date, start_time, end_time, time, duration, priority, category, done, status
                 FROM planner_tasks
                 WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')
                 ORDER BY COALESCE(NULLIF(start_time, ''), NULLIF(time, ''), '99:99') ASC
                 LIMIT 12`,
                [date]
            ),
            dbAll(
                `SELECT id, name, mode, target, unit, icon, order_idx
                 FROM habits
                 WHERE deleted_at IS NULL OR deleted_at = ''
                 ORDER BY COALESCE(order_idx, 999) ASC, id ASC
                 LIMIT 20`
            ),
            dbAll(
                `SELECT habit_id, value, done
                 FROM habit_logs
                 WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')`,
                [date]
            ),
            dbAll(
                `SELECT steps, burn_calories, intake_calories, calories, duration, weight, body_fat, note
                 FROM fitness_logs
                 WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')`,
                [date]
            ),
            dbGet(
                `SELECT week_start, week_end, summary_json
                 FROM weekly_reviews
                 ORDER BY week_start DESC
                 LIMIT 1`
            ).catch(() => null)
        ]);

        const logMap = new Map();
        habitLogs.forEach(l => {
            logMap.set(l.habit_id, l);
        });
        const habitsWithProgress = habits.map(h => {
            const log = logMap.get(h.id);
            const target = Number(h.target) || 1;
            const value = log ? (Number(log.value) || 0) : 0;
            const done = Boolean(log && (Number(log.done) === 1 || value >= target));
            return {
                id: h.id,
                name: h.name,
                mode: h.mode || 'check',
                target,
                unit: h.unit || '',
                icon: h.icon || '✨',
                value,
                done
            };
        });

        const fitness = fitnessRows.reduce((acc, r) => {
            acc.steps = Math.max(acc.steps, Number(r.steps) || 0);
            acc.burn_calories = Math.max(acc.burn_calories, Number(r.burn_calories) || 0);
            acc.intake_calories = Math.max(acc.intake_calories, Number(r.intake_calories) || 0);
            acc.duration = Math.max(acc.duration, Number(r.duration) || 0);
            if (Number(r.weight) > 0) acc.weight = Number(r.weight);
            if (Number(r.body_fat) > 0) acc.body_fat = Number(r.body_fat);
            if (String(r.note || '').includes('Apple Health')) acc.synced = true;
            return acc;
        }, { steps: 0, burn_calories: 0, intake_calories: 0, duration: 0, weight: null, body_fat: null, synced: false });
        if (fitness.steps > 0 || fitness.burn_calories > 0) fitness.synced = true;

        let weeklyReview = null;
        if (latestReview && latestReview.summary_json) {
            try {
                const parsed = JSON.parse(latestReview.summary_json);
                weeklyReview = {
                    week_start: latestReview.week_start,
                    week_end: latestReview.week_end,
                    headline: parsed.headline || parsed.summary || '',
                    completion_rate: parsed.tasks?.completionRate ?? parsed.habits?.completionRate ?? null
                };
            } catch (_) {}
        }

        res.json({
            success: true,
            date,
            generated_at: new Date().toISOString(),
            tasks: tasks.map(t => ({
                ...t,
                done: Number(t.done) === 1 || t.status === 'done'
            })),
            habits: habitsWithProgress,
            fitness,
            weekly_review: weeklyReview
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// iOS 桌面小组件一键交互写回接口（方案 A：Scriptable 分区点击 → 通用快捷指令「日常集打卡」→ 实时同步到 SQLite）
router.post('/widget-action', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
        const targetDb = dependencies.widgetDb || require('../config/db').db;
        const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
            targetDb.get(sql, params, (err, row) => (err ? reject(err) : resolve(row || null)));
        });
        const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
            targetDb.run(sql, params, function (err) {
                if (err) reject(err);
                else resolve({ changes: this.changes, lastID: this.lastID });
            });
        });

        const rawBody = req.body;
        const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) ? rawBody : {};
        let action = String(body.action || req.query?.action || '').trim().toLowerCase();
        let id = String(body.id ?? req.query?.id ?? '').trim();
        const rawCommand = typeof rawBody === 'string'
            ? rawBody.trim()
            : String(body.command || body.text || req.query?.command || '').trim();

        if (!action && rawCommand) {
            const sepIdx = rawCommand.indexOf(':');
            if (sepIdx > 0) {
                action = rawCommand.slice(0, sepIdx).trim().toLowerCase();
                id = rawCommand.slice(sepIdx + 1).trim();
            } else {
                action = rawCommand.toLowerCase();
            }
        }

        const date = normalizeShortcutDate(body.date || req.query?.date);

        if (action === 'toggle_task') {
            if (!id) return res.status(400).json({ success: false, error: '缺少任务 ID' });
            const task = await dbGet(
                `SELECT id, title, date, done, status FROM planner_tasks WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
                [id]
            );
            if (!task) return res.status(404).json({ success: false, error: '未找到对应日程' });
            const currentDone = Number(task.done) === 1 || task.status === 'done';
            const nextDone = !currentDone;
            await dbRun(
                `UPDATE planner_tasks SET done = ?, status = ? WHERE id = ?`,
                [nextDone ? 1 : 0, nextDone ? 'done' : 'pending', task.id]
            );
            return res.json({
                success: true,
                action: 'toggle_task',
                id: task.id,
                title: task.title,
                date: task.date || date,
                done: nextDone,
                status: nextDone ? 'done' : 'pending',
                message: nextDone ? `✓ 已完成「${task.title}」` : `↺ 已恢复待办「${task.title}」`
            });
        }

        if (action === 'add_water') {
            let habit = null;
            if (id && id !== 'water' && !/^\d+(\.\d+)?$/.test(id)) {
                habit = await dbGet(
                    `SELECT id, name, mode, target, unit FROM habits WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
                    [id]
                );
            }
            if (!habit) {
                habit = await dbGet(
                    `SELECT id, name, mode, target, unit FROM habits WHERE name LIKE '%水%' AND (deleted_at IS NULL OR deleted_at = '') ORDER BY COALESCE(order_idx, 999) ASC, id ASC LIMIT 1`
                );
            }
            if (!habit) {
                return res.status(404).json({ success: false, error: '未找到喝水习惯，请先在日常集添加名称含「水」的习惯' });
            }
            const target = Number(habit.target) || 2000;
            let step = target >= 100 ? 250 : 1;
            const explicitDelta = Number(body.delta ?? req.query?.delta);
            if (Number.isFinite(explicitDelta) && explicitDelta > 0) {
                step = explicitDelta;
            } else if (/^\d+(\.\d+)?$/.test(id) && Number(id) > 0) {
                step = Number(id);
            }

            const existing = await dbGet(
                `SELECT id, value, done FROM habit_logs WHERE habit_id = ? AND date = ? AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1`,
                [habit.id, date]
            );
            const nextVal = (existing ? (Number(existing.value) || 0) : 0) + step;
            const nextDone = nextVal >= target ? 1 : 0;
            if (existing) {
                await dbRun(
                    `UPDATE habit_logs SET value = ?, done = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                    [nextVal, nextDone, existing.id]
                );
            } else {
                const logId = `hlog_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                await dbRun(
                    `INSERT INTO habit_logs (id, habit_id, date, value, done, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)`,
                    [logId, habit.id, date, nextVal, nextDone]
                );
            }
            return res.json({
                success: true,
                action: 'add_water',
                id: habit.id,
                name: habit.name,
                date,
                delta: step,
                value: nextVal,
                target,
                done: Boolean(nextDone),
                message: `💧 ${habit.name} +${step}（${nextVal}/${target}${habit.unit ? ' ' + habit.unit : ''}）`
            });
        }

        if (action === 'toggle_habit') {
            if (!id) return res.status(400).json({ success: false, error: '缺少习惯 ID' });
            const habit = await dbGet(
                `SELECT id, name, mode, target, unit FROM habits WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
                [id]
            );
            if (!habit) return res.status(404).json({ success: false, error: '未找到对应习惯' });
            const target = Number(habit.target) || 1;
            const isCounter = habit.mode === 'counter' || target > 1;
            const existing = await dbGet(
                `SELECT id, value, done FROM habit_logs WHERE habit_id = ? AND date = ? AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1`,
                [habit.id, date]
            );
            const curVal = existing ? (Number(existing.value) || 0) : 0;
            const curDone = Boolean(existing && (Number(existing.done) === 1 || curVal >= target));

            let nextVal;
            let nextDone;
            if (isCounter) {
                if (curVal >= target) {
                    nextVal = 0;
                    nextDone = 0;
                } else {
                    nextVal = Math.min(target, curVal + 1);
                    nextDone = nextVal >= target ? 1 : 0;
                }
            } else {
                nextDone = curDone ? 0 : 1;
                nextVal = nextDone ? target : 0;
            }

            if (existing) {
                await dbRun(
                    `UPDATE habit_logs SET value = ?, done = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                    [nextVal, nextDone, existing.id]
                );
            } else {
                const logId = `hlog_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                await dbRun(
                    `INSERT INTO habit_logs (id, habit_id, date, value, done, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)`,
                    [logId, habit.id, date, nextVal, nextDone]
                );
            }
            return res.json({
                success: true,
                action: 'toggle_habit',
                id: habit.id,
                name: habit.name,
                date,
                value: nextVal,
                target,
                done: Boolean(nextDone),
                message: nextDone ? `✓ ${habit.name} 已打卡` : `${habit.name} 进度 ${nextVal}/${target}`
            });
        }

        return res.status(400).json({
            success: false,
            error: '不支持的操作类型，仅支持 toggle_task / add_water / toggle_habit'
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

return router;
}
module.exports = createShortcutRouter();
module.exports.createShortcutRouter = createShortcutRouter;
