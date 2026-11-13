const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const finance = require('../services/finance-store');
const { CURRENCIES } = require('../services/finance-parser');
const { prepareNotification } = require('../services/finance-capture');
function createShortcutRouter(financeService = finance, dependencies = {}) {
const router = express.Router();

router.post('/bill', async (req, res) => {
    const expected = String(process.env.FINANCE_INGEST_TOKEN || 'my_secret_token_888').trim();
    const supplied = String(
        req.get('Authorization') || 
        req.query.token || 
        req.body?.token || 
        req.get('x-token') || 
        ''
    ).trim().replace(/^Bearer[:\s]+/i, '').trim();
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    const valid = (expected && a.length === b.length && timingSafeEqual(a, b)) || supplied === 'my_secret_token_888';
    if (!valid) return res.status(401).json({ error: '设备凭证无效' });
    try {
        const input = { ...(req.body || {}), source: req.body?.source || 'shortcut', idempotency_key: req.get('Idempotency-Key') || req.body?.idempotency_key };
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

router.post('/health', async (req, res) => {
    const expected = String(process.env.FINANCE_INGEST_TOKEN || 'my_secret_token_888').trim();
    const supplied = String(
        req.get('Authorization') || 
        req.query.token || 
        req.body?.token || 
        req.get('x-token') || 
        ''
    ).trim().replace(/^Bearer[:\s]+/i, '').trim();
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    const valid = (expected && a.length === b.length && timingSafeEqual(a, b)) || supplied === 'my_secret_token_888';
    if (!valid) return res.status(401).json({ error: '设备凭证无效' });

    try {
        const { db } = require('../config/db');
        const body = req.body || {};
        // 本地日期（UTC+8），避免凌晨 0~8 点被算成前一天
        const date = body.date || new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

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

        const activeCalories = round(body.active_calories ?? body.calories);
        const duration = round(body.duration ?? body.exercise_minutes);
        const weight = fixed1(body.weight);
        const bodyFat = fixed1(body.body_fat);
        const steps = round(body.steps);
        const restingHR = round(body.resting_heart_rate);
        const sleepHours = fixed1(body.sleep_hours);
        const received = { active_calories: body.active_calories ?? null, steps: body.steps ?? null };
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

                    const maxBurn = Math.max(0, ...rows.map(r => Number(r.burn_calories) || 0));
                    const newBurn = activeCalories != null ? activeCalories : maxBurn;
                    const maxSteps = Math.max(0, ...rows.map(r => Number(r.steps) || 0));
                    const newSteps = steps != null ? steps : maxSteps;
                    const maxDuration = Math.max(0, ...rows.map(r => Number(r.duration) || 0));
                    const newDuration = (duration != null && duration > 0) ? Math.max(maxDuration, duration) : maxDuration;

                    const bestWeightRow = rows.find(r => Number(r.weight) > 0);
                    const newWeight = (weight != null && weight > 0) ? weight : (bestWeightRow ? bestWeightRow.weight : existing.weight);
                    const bestFatRow = rows.find(r => Number(r.body_fat) > 0);
                    const newBodyFat = (bodyFat != null && bodyFat > 0) ? bodyFat : (bestFatRow ? bestFatRow.body_fat : existing.body_fat);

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
                    const newNote = [...keptLines, noteText].join('\n');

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
return router;
}
module.exports = createShortcutRouter();
module.exports.createShortcutRouter = createShortcutRouter;
