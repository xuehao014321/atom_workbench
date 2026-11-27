const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
const TEST_INGEST_TOKEN = 'test-fitness-ingest-token';
process.env.FINANCE_INGEST_TOKEN = TEST_INGEST_TOKEN;
const { db } = require('../src/config/db');
const finance = require('../src/services/finance-store');
const crud = require('../src/routes/crud');
const shortcutRouter = require('../src/routes/shortcut');
const voiceRouter = require('../src/routes/voice');
const foodService = require('../src/services/food-calorie');

let server, origin;
const AUTH_HEADER = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${TEST_INGEST_TOKEN}` };

before(async () => {
    await finance.ready;
    const app = express();
    app.use(express.json());
    app.use('/api', crud);
    app.use('/api/shortcut', shortcutRouter);
    app.use('/api', voiceRouter);
    server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => db.close(resolve));
});

test('fitness_logs schema and Apple Health sync persist burn_calories, steps and work after soft-delete', async () => {
    const testDate = '2026-11-10';
    const sync1 = await fetch(origin + '/api/shortcut/health', {
        method: 'POST',
        headers: AUTH_HEADER,
        body: JSON.stringify({ date: testDate, active_calories: 325, steps: 6420, duration: 25 })
    }).then(r => r.json());

    assert.equal(sync1.success, true);
    assert.equal(sync1.burn_calories, 325);
    assert.equal(sync1.steps, 6420);

    let logs = await fetch(origin + '/api/fitness_logs').then(r => r.json());
    let row = logs.find(r => r.date === testDate);
    assert.ok(row);
    assert.equal(row.burn_calories, 325);
    assert.equal(row.steps, 6420);
    assert.equal(row.intake_calories, 0);
    assert.equal(row.meals, '[]');

    // Soft delete then re-sync should resurrect seamlessly without UNIQUE constraint errors
    await fetch(origin + `/api/fitness_logs/${row.id}`, { method: 'DELETE' });
    logs = await fetch(origin + '/api/fitness_logs').then(r => r.json());
    assert.ok(!logs.some(r => r.id === row.id));

    const sync2 = await fetch(origin + '/api/shortcut/health', {
        method: 'POST',
        headers: AUTH_HEADER,
        body: JSON.stringify({ date: testDate, active_calories: 410, steps: 7100, duration: 30 })
    }).then(r => r.json());

    assert.equal(sync2.success, true);
    logs = await fetch(origin + '/api/fitness_logs').then(r => r.json());
    row = logs.find(r => r.date === testDate);
    assert.ok(row, 'Resynced row should become active again');
    assert.equal(row.burn_calories, 410);
    assert.equal(row.steps, 7100);
    assert.equal(row.duration, 30);
});

test('Apple Health sync merges duplicate same-day rows, preserves weight, duration, meals and intake_calories', async () => {
    const testDate = '2026-11-12';
    const mealsPayload = [{ id: 'meal-lunch-1', name: '鸡胸肉糙米饭', calories: 540, macros: { protein: 42, carbs: 58, fat: 11 } }];

    // Row 1: weight + habit workout + meal intake
    await fetch(origin + '/api/fitness_logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: 'habit-weight-row-1112',
            date: testDate,
            weight: 78.2,
            body_fat: 18.5,
            calories: 500,
            intake_calories: 540,
            burn_calories: 0,
            steps: 0,
            duration: 90,
            meals: JSON.stringify(mealsPayload),
            note: '[习惯打卡] 专项运动达标'
        })
    });

    // Row 2: weightless shadow Apple Health row (simulating historical split)
    await fetch(origin + '/api/fitness_logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: 'fit_' + testDate,
            date: testDate,
            weight: null,
            calories: 118,
            burn_calories: 118,
            steps: 3461,
            duration: 0,
            note: '🍎 Apple Health | 步数 3,461步 · 活动消耗 118kcal'
        })
    });

    // Trigger Apple Health Shortcut sync with duration=0, active_calories=240, steps=5200
    const res = await fetch(origin + '/api/shortcut/health', {
        method: 'POST',
        headers: AUTH_HEADER,
        body: JSON.stringify({
            date: testDate,
            active_calories: '240 kcal',
            steps: '5,200',
            duration: 0
        })
    }).then(r => r.json());

    assert.equal(res.success, true);
    assert.equal(res.merged_duplicates, 1);

    const rows = (await fetch(origin + '/api/fitness_logs').then(r => r.json())).filter(r => r.date === testDate);
    assert.equal(rows.length, 1, 'Duplicate rows for the same date should be merged into 1 canonical row');
    const canonical = rows[0];
    assert.equal(canonical.weight, 78.2);
    assert.equal(canonical.duration, 90, 'Apple Health duration=0 must not overwrite existing 90m workout');
    assert.equal(canonical.burn_calories, 240);
    assert.equal(canonical.steps, 5200);
    assert.equal(canonical.intake_calories, 540, 'Meals intake_calories must survive Apple Health sync');
    assert.equal(JSON.parse(canonical.meals).length, 1);
    assert.ok(canonical.note.includes('[习惯打卡] 专项运动达标'));
    assert.ok(canonical.note.includes('Apple Health'));
    assert.ok(!canonical.note.includes('118kcal'), 'Stale Apple Health line must be replaced cleanly');
});

test('voice_commit classifies fitness workout vs meal intake cleanly into burn_calories and intake_calories', async () => {
    const res = await fetch(origin + '/api/voice_commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            data: {
                fitness_logs: [
                    { date: '2026-11-11', weight: 77.9, calories: 380, duration: 40, note: '户外慢跑40分钟' },
                    { date: '2026-11-11', calories: 460, duration: 0, note: '午餐吃了牛肉面' }
                ]
            }
        })
    }).then(r => r.json());

    assert.equal(res.success, true);
    const logs = (await fetch(origin + '/api/fitness_logs').then(r => r.json())).filter(r => r.date === '2026-11-11');
    const runLog = logs.find(l => l.note.includes('慢跑'));
    const mealLog = logs.find(l => l.note.includes('牛肉面'));
    assert.equal(runLog.burn_calories, 380);
    assert.equal(runLog.intake_calories, 0);
    assert.equal(mealLog.intake_calories, 460);
    assert.equal(mealLog.burn_calories, 0);
    assert.equal(JSON.parse(mealLog.meals).length, 1);
});

test('food-calorie heuristicAnalyze normalizes canvas visualMetrics without undefined fields', () => {
    const res = foodService.heuristicAnalyze('', {
        fillRatio: 82,
        scaleFactor: 1.32,
        greenRatio: 0.45,
        proteinRatio: 0.32,
        carbRatio: 0.23
    });
    assert.equal(res.success, true);
    assert.equal(res.visual_metrics.plateOccupancyPct, 82);
    assert.ok(res.visual_metrics.estimatedTotalGrams > 400);
    assert.equal(res.visual_metrics.vegPct, 45);
    assert.equal(res.visual_metrics.proteinPct, 32);
    assert.equal(res.visual_metrics.carbPct, 23);
});

test('calorie-scanner.js portion sliders update item calories AND macro nutrients proportionally and reset on reopen', async () => {
    const code = fs.readFileSync(path.join(__dirname, '../public/calorie-scanner.js'), 'utf-8');

    function createEl(tag = 'div') {
        const el = {
            tagName: tag.toUpperCase(),
            id: '',
            className: '',
            style: { setProperty() {}, removeProperty() {} },
            dataset: {},
            value: '',
            textContent: '',
            _innerHTML: '',
            children: [],
            listeners: {},
            attributes: {},
            classList: {
                _set: new Set(),
                add(...cls) { cls.forEach(c => this._set.add(c)); },
                remove(...cls) { cls.forEach(c => this._set.delete(c)); },
                contains(c) { return this._set.has(c); }
            },
            addEventListener(evt, fn) { (this.listeners[evt] ||= []).push(fn); },
            dispatchEvent(evt) { (this.listeners[evt.type] || []).forEach(fn => fn(evt)); },
            removeAttribute(attr) { delete this.attributes[attr]; if (attr === 'src') this.src = ''; },
            querySelectorAll(sel) {
                if (sel === '.calorie-portion-slider') return this._sliders || [];
                if (sel === '.calorie-preset-pill') return this._pills || [];
                return [];
            },
            querySelector(sel) {
                if (sel === '.calorie-modal-container') return this._container;
                if (sel === '.calorie-item-cal') return this._calEl;
                if (sel === '.portion-val-text') return this._valEl;
                return null;
            },
            closest() { return this._row || null; },
            focus() {},
            appendChild(child) { this.children.push(child); }
        };
        Object.defineProperty(el, 'innerHTML', {
            configurable: true,
            get() { return el._innerHTML; },
            set(v) { el._innerHTML = String(v); }
        });
        return el;
    }

    const ids = new Map();
    const register = (id, el) => { el.id = id; ids.set(id, el); return el; };

    const modalOverlay = register('calorieScannerModal', createEl('div'));
    modalOverlay._container = createEl('div');
    const pill = createEl('button'); pill.dataset.preset = '牛排'; pill.textContent = '牛排';
    modalOverlay._pills = [pill];

    const listEl = register('calorieItemsList', createEl('div'));
    const sliderRow = createEl('div');
    sliderRow.dataset.idx = '0';
    sliderRow._calEl = createEl('span');
    sliderRow._valEl = createEl('small');
    const slider = createEl('input');
    slider._row = sliderRow;
    listEl._sliders = [slider];

    // Override listEl innerHTML setter to simulate binding sliders on render
    Object.defineProperty(listEl, 'innerHTML', {
        configurable: true,
        get() { return listEl._innerHTML; },
        set(v) {
            listEl._innerHTML = String(v);
            if (listEl._innerHTML.includes('data-idx="0"')) {
                listEl._sliders = [slider];
            }
        }
    });

    const totalBadge = register('calorieTotalBadge', createEl('span'));
    const protEl = register('calorieProteinVal', createEl('strong'));
    const carbsEl = register('calorieCarbsVal', createEl('strong'));
    const fatEl = register('calorieFatVal', createEl('strong'));
    const viewfinder = register('calorieViewfinder', createEl('div'));
    const previewImg = register('caloriePreviewImg', createEl('img'));
    const hintInput = register('calorieHintInput', createEl('input'));
    const startScanBtn = register('btnStartScan', createEl('button'));
    const resultCard = register('calorieResultCard', createEl('div'));
    const applyBtn = register('btnApplyCalorie', createEl('button'));
    ['calorieModalCloseBtn', 'btnCancelScan', 'calorieCameraInput', 'calorieGalleryInput',
     'btnTriggerCamera', 'btnTriggerGallery', 'btnRepickPhoto', 'calorieMealTitle',
     'calorieMealTime', 'calorieAdviceBox'].forEach(id => register(id, createEl()));

    const mockDoc = {
        getElementById: (id) => ids.get(id) || null,
        querySelector: (sel) => {
            if (sel === '#calorieItemsList .calorie-item-row[data-idx="0"]') return sliderRow;
            return null;
        },
        createElement: () => modalOverlay,
        addEventListener: () => {},
        body: { appendChild: () => {} }
    };

    const windowObj = {
        getFitnessProfile: () => ({ height: 180, weight: 80, age: 21, sex: 'male', target: 72, bmr: 1825 })
    };

    const mockMeal = {
        success: true,
        summary: '牛排减脂餐',
        total_calories: 400,
        macros: { protein: 40.0, carbs: 20.0, fat: 16.0 },
        items: [{ name: '牛排', portion: '200g', grams: 200, calories: 400, protein: 40.0, carbs: 20.0, fat: 16.0, desc: '主食肉类' }],
        advice: 'ok'
    };

    const sandbox = {
        window: windowObj,
        document: mockDoc,
        console,
        setTimeout,
        fetch: async () => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(mockMeal)) }),
        FileReader: class {},
        Image: class {},
        Event: class {}
    };
    sandbox.window.document = mockDoc;

    vm.runInNewContext(code, sandbox);

    let applied = null;
    windowObj.openCalorieScanner(res => { applied = res; });

    // Trigger preset pill scan
    await pill.listeners.click[0]();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(totalBadge.textContent, '400 kcal');
    assert.equal(protEl.textContent, '40g');

    // Slide grams from 200g -> 100g (0.5x)
    slider.value = '100';
    slider.dispatchEvent({ type: 'input', target: slider });

    assert.equal(totalBadge.textContent, '200 kcal');
    assert.equal(protEl.textContent, '20g');
    assert.equal(carbsEl.textContent, '10g');
    assert.equal(fatEl.textContent, '8g');
    assert.equal(sliderRow._calEl.textContent, '200 kcal');

    // Slide back up 100g -> 300g (1.5x original)
    slider.value = '300';
    slider.dispatchEvent({ type: 'input', target: slider });
    assert.equal(totalBadge.textContent, '600 kcal');
    assert.equal(protEl.textContent, '60g');

    applyBtn.dispatchEvent({ type: 'click' });
    assert.equal(applied.total_calories, 600);
    assert.equal(applied.macros.protein, 60);

    // Reopening modal must clear previous preview and scan card
    viewfinder.classList.add('has-image');
    windowObj.openCalorieScanner(() => {});
    assert.equal(resultCard.classList.contains('active'), false);
    assert.equal(viewfinder.classList.contains('has-image'), false);
    assert.equal(applyBtn.style.display, 'none');
});

test('app.js end-to-end sync renders Apple Health + workout burn in workoutBurnContainer without fake meals', async () => {
    const todayStr = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

    // Prepare today's Apple Health sync + habit check row in SQLite
    await fetch(origin + '/api/fitness_logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: 'habit-today-e2e',
            date: todayStr,
            weight: 78.0,
            calories: 500,
            duration: 90,
            burn_calories: 0,
            intake_calories: 0,
            steps: 0,
            meals: '[]',
            note: '[习惯打卡] 专项运动达标'
        })
    });
    await fetch(origin + '/api/shortcut/health', {
        method: 'POST',
        headers: AUTH_HEADER,
        body: JSON.stringify({
            date: todayStr,
            active_calories: 118,
            steps: 3461,
            duration: 0
        })
    });

    const moduleFiles = [
        '../public/js/db-adapter.js',
        '../public/js/i18n.js',
        '../public/js/workout-dock.js',
        '../public/js/anniversaries.js',
        '../public/js/voice-assistant.js',
        '../public/js/notifications.js',
        '../public/js/trash-modal.js',
        '../public/app.js'
    ];
    const moduleCodes = moduleFiles.map(rel => ({
        filename: path.basename(rel),
        code: fs.readFileSync(path.join(__dirname, rel), 'utf-8')
    }));
    const trackedEls = new Map();
    const docListeners = {};
    const store = new Map();

    function makeDummyEl(id = '') {
        const children = [];
        const base = {
            id,
            innerHTML: '',
            textContent: '',
            value: '',
            style: { setProperty() {}, removeProperty() {} },
            dataset: {},
            hidden: false,
            children,
            classList: {
                _s: new Set(),
                add(...c) { c.forEach(x => this._s.add(x)); },
                remove(...c) { c.forEach(x => this._s.delete(x)); },
                toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); },
                contains(c) { return this._s.has(c); }
            },
            elements: new Proxy({}, {
                get(t, p) { if (!t[p]) t[p] = makeDummyEl(String(p)); return t[p]; }
            }),
            addEventListener() {},
            removeEventListener() {},
            querySelector(sel) {
                if (sel === 'span') return base._span || (base._span = makeDummyEl());
                return makeDummyEl();
            },
            querySelectorAll() { return []; },
            closest(sel) { return sel === '.cover-upload' ? makeDummyEl('cover-upload') : null; },
            appendChild(c) { children.push(c); },
            remove() {},
            focus() {},
            reset() { Object.values(base.elements).forEach(el => { if (el && 'value' in el) el.value = ''; }); },
            setAttribute() {},
            removeAttribute() {},
            toggleAttribute() {},
            scrollIntoView() {},
            getBoundingClientRect() { return { width: 800, height: 600 }; },
            getContext() { return {}; },
            animate() {}
        };
        return base;
    }

    function getEl(id) {
        if (!trackedEls.has(id)) trackedEls.set(id, makeDummyEl(id));
        return trackedEls.get(id);
    }

    const mockDoc = {
        getElementById: getEl,
        querySelector: (sel) => {
            const m = sel.match(/^#([\w-]+)\s+span$/);
            if (m) return getEl(m[1]).querySelector('span');
            return makeDummyEl();
        },
        querySelectorAll: () => [],
        createElement: (tag) => makeDummyEl(tag),
        addEventListener: (evt, fn) => { (docListeners[evt] ||= []).push(fn); },
        body: makeDummyEl('body'),
        documentElement: makeDummyEl('html'),
        hidden: false
    };

    const sandbox = {
        document: mockDoc,
        crypto: require('node:crypto'),
        ATOM_AUTH: { authenticated: true, isGuest: false, user: { username: 'owner' } },
        localStorage: {
            getItem: (k) => store.has(k) ? store.get(k) : null,
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        },
        location: { hash: '#fitness', href: origin + '/#fitness', origin, reload() {}, toString() { return origin + '/#fitness'; } },
        history: { replaceState() {} },
        addEventListener() {},
        navigator: { onLine: true },
        scrollTo: () => {},
        confirm: () => true,
        prompt: () => '',
        Notification: { permission: 'denied' },
        console,
        setTimeout: (fn) => { return 0; },
        clearTimeout() {},
        setInterval: () => 0,
        clearInterval() {},
        PlannerRecurrence: require('../public/planner-recurrence'),
        fetch: (u, opts) => {
            const url = String(u).startsWith('http') ? u : origin + u;
            return fetch(url, opts);
        },
        CSS: { escape: (s) => s },
        Intl,
        Date,
        Math,
        JSON,
        Number,
        String,
        Array,
        Object,
        Set,
        Map,
        RegExp,
        Error,
        Promise,
        URL,
        Blob: class {},
        URLSearchParams,
        Event: class {}
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    const windowObj = sandbox;

    // Seed user-specific fitness profile in DB settings so BMR uses persisted user settings (180cm / 21y / male)
    await fetch(origin + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            fitness_profile: { height: 180, startWeight: 80, target: 72, age: 21, sex: 'male', activity: 1.55 }
        })
    });

    vm.createContext(sandbox);
    for (const mod of moduleCodes) {
        vm.runInContext(mod.code, sandbox, { filename: mod.filename });
    }
    for (const fn of (docListeners.DOMContentLoaded || [])) fn();
    windowObj.onAtomAuthSuccess({ username: 'owner' });

    // Wait for pullAllRemote + syncRemoteSettings promise chain to settle against local HTTP SQLite server
    await new Promise(r => setTimeout(r, 200));

    const workoutHtml = getEl('workoutBurnContainer').innerHTML;
    const mealHtml = getEl('mealIntakeContainer').innerHTML;

    assert.ok(workoutHtml.includes('Apple Health'), 'workoutBurnContainer must show Apple Health sync card');
    assert.ok(workoutHtml.includes('3,461'), 'workoutBurnContainer must display Apple Health step count');
    assert.ok(workoutHtml.includes('118 kcal'), 'workoutBurnContainer must display Apple Health burn calories');
    assert.ok(workoutHtml.includes('500 kcal'), 'workoutBurnContainer must also keep habit/workout burn');
    assert.equal(getEl('ebTodayBurn').textContent, '618 kcal', 'Total burn must equal 500 + 118 = 618 kcal');
    assert.equal(getEl('ebTodayIntake').textContent, '0 kcal', 'Workout and Apple Health calories must NOT fake intake');
    assert.ok(mealHtml.includes('今天还没有记录饮食摄入'), 'mealIntakeContainer must remain empty when no meals were logged');

    // fitnessForm calories input must NOT be autofilled with 500 or 118 workout burn
    assert.equal(getEl('fitnessForm').elements.calories.value, '');

    // Now scan/add a meal via handleMealScanResult and verify persistence back to SQLite + UI update
    windowObj.handleMealScanResult({
        summary: '香煎牛排餐',
        total_calories: 560,
        macros: { protein: 45, carbs: 30, fat: 22 },
        items: [{ name: '牛排', portion: '200g', grams: 200, calories: 420 }],
        advice: '高蛋白减脂推荐'
    });
    await new Promise(r => setTimeout(r, 100));

    assert.equal(getEl('ebTodayIntake').textContent, '560 kcal');
    assert.ok(getEl('mealIntakeContainer').innerHTML.includes('香煎牛排餐'));
    assert.equal(getEl('ebTodayBurn').textContent, '618 kcal', 'Logging a meal must not overwrite exercise burn');

    const dbRows = (await fetch(origin + '/api/fitness_logs').then(r => r.json())).filter(r => r.date === todayStr);
    assert.equal(dbRows.length, 1);
    assert.equal(dbRows[0].intake_calories, 560);
    assert.equal(dbRows[0].burn_calories, 118);
    assert.equal(dbRows[0].steps, 3461);
    assert.equal(JSON.parse(dbRows[0].meals).length, 1);

    // Verify self-consistent energy formula:
    // Weight is 78.0 -> BMR = Math.round(10*78 + 6.25*180 - 5*21 + 5) = 1805
    // With Apple Health synced (118) + workout (500) => totalBurn = 618, neat = 0, totalExp = 1805 + 618 = 2423
    // Intake = 560 (< 600 partial threshold) => calorieAdvice must NOT emit bogus 2000+ kcal deficit warning,
    // and ebTodayDeficit must equal -(2423 - 560) = -1863 kcal matching ebFormulaNote.
    assert.equal(getEl('ebTodayBmr').textContent, '1805 kcal');
    assert.equal(getEl('ebTodayDeficit').textContent, '-1863 kcal');
    assert.ok(getEl('ebFormulaNote').textContent.includes('2423'), 'Formula note must show exact totalExp 2423');
    assert.ok(!getEl('calorieAdvice').textContent.includes('2139'), 'Partial meal (<600 kcal) must not trigger bogus 2000+ deficit warning');
    assert.ok(getEl('calorieAdvice').textContent.includes('1805 kcal'), 'Top advice BMR must match ebTodayBmr (1805 kcal)');

    // Adding a second meal pushes today's intake >= 600 (560 + 440 = 1000 kcal), unifying top advice & energy panel
    windowObj.handleMealScanResult({
        summary: '晚餐三文鱼沙拉',
        total_calories: 440,
        macros: { protein: 32, carbs: 24, fat: 18 },
        items: [{ name: '三文鱼', portion: '150g', grams: 150, calories: 300 }],
        advice: 'ok'
    });
    await new Promise(r => setTimeout(r, 100));

    assert.equal(getEl('ebTodayIntake').textContent, '1000 kcal');
    assert.equal(getEl('ebTodayDeficit').textContent, '-1423 kcal');
    assert.ok(getEl('calorieAdvice').textContent.includes('1423 kcal'), 'Full-day advice deficit (1423) must match energy balance (2423 - 1000)');
});

test('Apple Health shortcut tolerates text/plain body, camelCase/Chinese keys, and localized dates', async () => {
    const res = await fetch(`${origin}/api/shortcut/health?token=${TEST_INGEST_TOKEN}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: JSON.stringify({
            date: '2026年11月14日 22:15',
            activeCalories: '412.6 kcal',
            stepCount: '8,350',
            exerciseMinutes: 35
        })
    }).then(r => r.json());

    assert.equal(res.success, true);
    assert.equal(res.date, '2026-11-14');
    assert.equal(res.burn_calories, 413);
    assert.equal(res.steps, 8350);
    assert.equal(res.duration, 35);
});

