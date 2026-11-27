const { CURRENCIES, DEFAULT_RATES, convertAmount } = require('./finance-parser');

const DEFAULT_TIMEZONE = (process.env.ATOM_TIMEZONE || 'Asia/Shanghai').trim();
const AI_CATEGORIES = new Set(['AI日报', 'AI协作']);

const allSql = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
});

const getSql = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row || null)));
});

const runSql = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ changes: this.changes, lastID: this.lastID });
    });
});

function getZonedDateStr(date = new Date(), timeZone = DEFAULT_TIMEZONE) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}

function addDays(dateStr, delta) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return dt.toISOString().slice(0, 10);
}

function getWeekRange(referenceDateStr, weekOffset = 0) {
    const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(referenceDateStr || ''))
        ? String(referenceDateStr)
        : getZonedDateStr();
    const [y, m, d] = ref.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const dow = utcDate.getUTCDay(); // 0=Sun, 1=Mon ... 6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const weekStart = addDays(ref, diffToMon + Number(weekOffset || 0) * 7);
    const weekEnd = addDays(weekStart, 6);
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    return {
        weekStart,
        weekEnd,
        days,
        prevWeekStart: addDays(weekStart, -7),
        prevWeekEnd: addDays(weekStart, -1)
    };
}

function parseProfile(raw) {
    const fallback = { height: 170, startWeight: 65, target: 65, age: 25, sex: 'male', activity: 1.55 };
    if (!raw) return fallback;
    try {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!obj || typeof obj !== 'object') return fallback;
        return {
            height: Number(obj.height) || fallback.height,
            startWeight: Number(obj.startWeight) || fallback.startWeight,
            target: Number(obj.target) || Number(obj.startWeight) || fallback.target,
            age: Number(obj.age) || fallback.age,
            sex: obj.sex === 'female' ? 'female' : 'male',
            activity: Number(obj.activity) || fallback.activity
        };
    } catch {
        return fallback;
    }
}

function amountToMajor(row) {
    const cur = row.currency || 'CNY';
    const places = CURRENCIES[cur] ?? 2;
    if (row.amount_minor != null && Number.isFinite(Number(row.amount_minor))) {
        return Number(row.amount_minor) / (10 ** places);
    }
    return Number(row.amount) || 0;
}

function buildHeadline({ spending, fitness, habits, aiAndTasks }) {
    const parts = [];
    if (spending.count > 0) {
        parts.push(`本周支出 ${spending.displayCurrency} ${spending.total.toFixed(2)}`);
    } else {
        parts.push('本周暂无支出记录');
    }
    if (fitness.loggedDays > 0) {
        parts.push(`热量达标 ${fitness.goalMetDays}/${fitness.totalDays} 天`);
    }
    if (habits.activeHabitsCount > 0) {
        parts.push(`习惯完成率 ${habits.completionRate}%`);
    }
    if (aiAndTasks.aiCompletedCount > 0) {
        parts.push(`AI 协作交付 ${aiAndTasks.aiCompletedCount} 项`);
    } else if (aiAndTasks.tasksDone > 0) {
        parts.push(`完成日程 ${aiAndTasks.tasksDone} 项`);
    }
    return parts.join(' · ');
}

async function ensureReviewTable(db) {
    await runSql(db, `CREATE TABLE IF NOT EXISTS weekly_reviews (
        week_start TEXT PRIMARY KEY,
        week_end TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
}

async function generateWeeklyReview(targetDb, financeService = null, options = {}) {
    await ensureReviewTable(targetDb);
    const timeZone = options.timeZone || DEFAULT_TIMEZONE;
    const todayStr = options.todayStr || getZonedDateStr(options.now || new Date(), timeZone);
    const range = getWeekRange(options.weekStart || todayStr, options.weekOffset || 0);
    const { weekStart, weekEnd, prevWeekStart, prevWeekEnd } = range;

    // 1. Spending aggregation
    let displayCurrency = 'CNY';
    let rates = { ...DEFAULT_RATES };
    if (financeService && typeof financeService.preferences === 'function') {
        try {
            const prefs = await financeService.preferences();
            if (prefs?.display_currency) displayCurrency = prefs.display_currency;
            if (prefs?.rates) rates = { ...DEFAULT_RATES, ...prefs.rates };
        } catch {}
    }

    const expenseRows = await allSql(
        targetDb,
        `SELECT * FROM money_records
         WHERE date >= ? AND date <= ?
           AND (deleted_at IS NULL OR deleted_at = '')
           AND COALESCE(status, 'confirmed') = 'confirmed'
           AND flow = 'expense'`,
        [weekStart, weekEnd]
    );
    const prevExpenseRows = await allSql(
        targetDb,
        `SELECT * FROM money_records
         WHERE date >= ? AND date <= ?
           AND (deleted_at IS NULL OR deleted_at = '')
           AND COALESCE(status, 'confirmed') = 'confirmed'
           AND flow = 'expense'`,
        [prevWeekStart, prevWeekEnd]
    );

    const byCurrency = {};
    const byCategory = {};
    let totalDisplay = 0;
    for (const row of expenseRows) {
        const cur = row.currency || 'CNY';
        const amt = amountToMajor(row);
        if (!(amt > 0)) continue;
        byCurrency[cur] = Number(((byCurrency[cur] || 0) + amt).toFixed(2));
        const converted = convertAmount(amt, cur, displayCurrency, rates);
        totalDisplay += converted;
        const cat = row.category || '未分类';
        byCategory[cat] = (byCategory[cat] || 0) + converted;
    }

    let prevTotalDisplay = 0;
    for (const row of prevExpenseRows) {
        const cur = row.currency || 'CNY';
        const amt = amountToMajor(row);
        if (!(amt > 0)) continue;
        prevTotalDisplay += convertAmount(amt, cur, displayCurrency, rates);
    }

    const total = Number(totalDisplay.toFixed(2));
    const prevTotal = Number(prevTotalDisplay.toFixed(2));
    const deltaPct = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
    const topCategories = Object.entries(byCategory)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([category, amount]) => ({
            category,
            amount: Number(amount.toFixed(2)),
            sharePct: total > 0 ? Math.round((amount / total) * 100) : 0
        }));

    const spending = {
        displayCurrency,
        total,
        prevTotal,
        deltaPct,
        count: expenseRows.length,
        byCurrency,
        topCategories
    };

    // 2. Fitness & calorie goal days
    const settingsRow = await getSql(targetDb, `SELECT fitness_profile FROM settings ORDER BY id DESC LIMIT 1`);
    const profile = parseProfile(settingsRow?.fitness_profile);
    const latestWeightRow = await getSql(
        targetDb,
        `SELECT weight FROM fitness_logs WHERE date <= ? AND weight > 0 AND (deleted_at IS NULL OR deleted_at = '') ORDER BY date DESC, created_at DESC LIMIT 1`,
        [weekEnd]
    );
    const refWeight = Number(latestWeightRow?.weight) || profile.startWeight;
    const bmr = Math.round(10 * refWeight + 6.25 * profile.height - 5 * profile.age + (profile.sex === 'female' ? -161 : 5));
    const goalMode = profile.target < refWeight - 0.2 ? 'cut' : (profile.target > refWeight + 0.2 ? 'bulk' : 'maintain');

    const fitnessRows = await allSql(
        targetDb,
        `SELECT * FROM fitness_logs WHERE date >= ? AND date <= ? AND (deleted_at IS NULL OR deleted_at = '') ORDER BY date ASC, created_at ASC`,
        [weekStart, weekEnd]
    );

    const byDateFitness = new Map();
    for (const r of fitnessRows) {
        const d = String(r.date || '').slice(0, 10);
        if (!d) continue;
        const prev = byDateFitness.get(d) || { intake: 0, burn: 0, steps: 0, duration: 0, weight: null };
        const intake = Number(r.intake_calories) || 0;
        const burn = Number(r.burn_calories) || 0;
        const steps = Number(r.steps) || 0;
        const duration = Number(r.duration) || 0;
        const weight = Number(r.weight) > 0 ? Number(r.weight) : null;
        byDateFitness.set(d, {
            intake: Math.max(prev.intake, intake),
            burn: Math.max(prev.burn, burn),
            steps: Math.max(prev.steps, steps),
            duration: Math.max(prev.duration, duration),
            weight: weight != null ? weight : prev.weight
        });
    }

    let goalMetDays = 0;
    let loggedDays = 0;
    let intakeSum = 0;
    let intakeDays = 0;
    let totalBurn = 0;
    let totalDuration = 0;
    let stepsSum = 0;
    let stepsDays = 0;
    const weights = [];

    for (const dayData of byDateFitness.values()) {
        const hasActivity = dayData.intake > 0 || dayData.burn > 0 || dayData.duration > 0 || dayData.steps > 0;
        if (dayData.weight != null) weights.push(dayData.weight);
        if (!hasActivity) continue;
        loggedDays++;
        totalBurn += dayData.burn;
        totalDuration += dayData.duration;
        if (dayData.intake > 0) {
            intakeSum += dayData.intake;
            intakeDays++;
        }
        if (dayData.steps > 0) {
            stepsSum += dayData.steps;
            stepsDays++;
        }

        const estBudget = bmr + (dayData.burn > 0 ? dayData.burn : Math.round(bmr * Math.max(0, profile.activity - 1)));
        let met = false;
        if (goalMode === 'cut') {
            met = (dayData.intake > 0 && dayData.intake <= estBudget) || (dayData.intake === 0 && (dayData.burn >= 250 || dayData.duration >= 20));
        } else if (goalMode === 'bulk') {
            met = dayData.intake >= Math.round(bmr * 1.05) || dayData.duration >= 30;
        } else {
            met = (dayData.intake > 0 && dayData.intake <= Math.round(estBudget * 1.1)) || dayData.duration >= 20 || dayData.burn >= 200;
        }
        if (met) goalMetDays++;
    }

    const latestWeight = weights.length ? weights[weights.length - 1] : (latestWeightRow?.weight ?? null);
    const weightDelta = weights.length >= 2 ? Number((weights[weights.length - 1] - weights[0]).toFixed(1)) : null;

    const fitness = {
        goalMode,
        bmr,
        goalMetDays,
        loggedDays,
        totalDays: 7,
        avgIntake: intakeDays > 0 ? Math.round(intakeSum / intakeDays) : 0,
        totalBurn: Math.round(totalBurn),
        totalDuration: Math.round(totalDuration),
        avgSteps: stepsDays > 0 ? Math.round(stepsSum / stepsDays) : 0,
        latestWeight,
        weightDelta
    };

    // 3. Habits completion rate
    const activeHabits = await allSql(
        targetDb,
        `SELECT * FROM habits WHERE deleted_at IS NULL OR deleted_at = '' ORDER BY order_idx ASC, id ASC`
    );
    const habitLogs = await allSql(
        targetDb,
        `SELECT * FROM habit_logs WHERE date >= ? AND date <= ? AND (deleted_at IS NULL OR deleted_at = '')`,
        [weekStart, weekEnd]
    );

    const habitById = new Map(activeHabits.map(h => [h.id, h]));
    const doneKeys = new Set();
    const perHabitDays = new Map();
    for (const log of habitLogs) {
        const habit = habitById.get(log.habit_id);
        if (!habit) continue;
        const target = Number(habit.target) > 0 ? Number(habit.target) : 1;
        const isDone = Number(log.done) === 1 || Number(log.value || 0) >= target;
        if (!isDone) continue;
        const key = `${log.habit_id}|${String(log.date).slice(0, 10)}`;
        if (doneKeys.has(key)) continue;
        doneKeys.add(key);
        perHabitDays.set(habit.id, (perHabitDays.get(habit.id) || 0) + 1);
    }

    const activeHabitsCount = activeHabits.length;
    const completedCheckins = doneKeys.size;
    const possibleCheckins = activeHabitsCount * 7;
    const completionRate = possibleCheckins > 0 ? Math.min(100, Math.round((completedCheckins / possibleCheckins) * 100)) : 0;
    const habitBreakdown = activeHabits
        .map(h => ({ id: h.id, name: h.name, days: perHabitDays.get(h.id) || 0, totalDays: 7 }))
        .sort((a, b) => b.days - a.days);

    const habits = {
        activeHabitsCount,
        completedCheckins,
        possibleCheckins,
        completionRate,
        topHabit: habitBreakdown[0] || null,
        breakdown: habitBreakdown
    };

    // 4. AI collaboration & planner tasks
    const taskRows = await allSql(
        targetDb,
        `SELECT * FROM planner_tasks WHERE date >= ? AND date <= ? AND (deleted_at IS NULL OR deleted_at = '') ORDER BY date DESC, created_at DESC`,
        [weekStart, weekEnd]
    );
    const aiRows = taskRows.filter(t => AI_CATEGORIES.has(t.category) || AI_CATEGORIES.has(t.list));
    const regularRows = taskRows.filter(t => !AI_CATEGORIES.has(t.category) && !AI_CATEGORIES.has(t.list));
    const tasksDone = regularRows.filter(t => Number(t.done) === 1 || t.status === 'done').length;
    const tasksTotal = regularRows.length;
    const taskCompletionRate = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;

    const aiAndTasks = {
        aiCompletedCount: aiRows.length,
        aiItems: aiRows.slice(0, 8).map(t => ({
            id: t.id,
            date: t.date,
            title: t.title,
            note: t.note || t.detail || ''
        })),
        tasksTotal,
        tasksDone,
        taskCompletionRate
    };

    const review = {
        weekStart,
        weekEnd,
        generatedAt: new Date().toISOString(),
        headline: buildHeadline({ spending, fitness, habits, aiAndTasks }),
        spending,
        fitness,
        habits,
        aiAndTasks
    };

    if (options.save !== false) {
        await runSql(
            targetDb,
            `INSERT INTO weekly_reviews (week_start, week_end, summary_json, updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(week_start) DO UPDATE SET
               week_end = excluded.week_end,
               summary_json = excluded.summary_json,
               updated_at = CURRENT_TIMESTAMP`,
            [weekStart, weekEnd, JSON.stringify(review)]
        );
    }

    return review;
}

async function listWeeklyReviews(targetDb, limit = 8) {
    await ensureReviewTable(targetDb);
    const rows = await allSql(
        targetDb,
        `SELECT week_start, week_end, summary_json, updated_at FROM weekly_reviews ORDER BY week_start DESC LIMIT ?`,
        [limit]
    );
    return rows.map(r => {
        let parsed = null;
        try { parsed = JSON.parse(r.summary_json); } catch {}
        return {
            weekStart: r.week_start,
            weekEnd: r.week_end,
            updatedAt: r.updated_at,
            headline: parsed?.headline || ''
        };
    });
}

function formatWeeklyReviewPushText(review) {
    if (!review) return '';
    const { spending, fitness, habits, aiAndTasks } = review;
    const lines = [
        `周期：${review.weekStart} ~ ${review.weekEnd}`,
        `💰 本周支出：${spending.displayCurrency} ${spending.total.toFixed(2)}（${spending.count} 笔）`,
        `🔥 热量达标：${fitness.goalMetDays} / 7 天（运动 ${fitness.totalDuration} 分钟）`,
        `🌱 习惯完成率：${habits.completionRate}%（${habits.completedCheckins}/${habits.possibleCheckins} 次）`,
        `🤖 AI 协作交付：${aiAndTasks.aiCompletedCount} 项｜日程完成 ${aiAndTasks.tasksDone}/${aiAndTasks.tasksTotal}`
    ];
    if (aiAndTasks.aiItems.length > 0) {
        lines.push('亮点：' + aiAndTasks.aiItems.slice(0, 3).map(i => i.title).join('、'));
    }
    return lines.join('\n');
}

module.exports = {
    getZonedDateStr,
    getWeekRange,
    generateWeeklyReview,
    listWeeklyReviews,
    formatWeeklyReviewPushText
};
