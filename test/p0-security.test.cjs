const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
process.env.ATOM_INVITE_CODE = 'SEC-INIT-9999';

const { db, rawDb, initDb } = require('../src/config/db');
const authService = require('../src/services/auth');
const finance = require('../src/services/finance-store');
const { callDeepSeekBill } = require('../src/services/finance-parser');
const { router: authRouter, authMiddleware } = require('../src/routes/auth');
const shortcutRouter = require('../src/routes/shortcut');
const calorieRouter = require('../src/routes/calorie');
const crudRouter = require('../src/routes/crud');

let server;
let origin;
let ownerToken = '';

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
    app.use('/api', crudRouter);

    server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;

    const reg = await fetch(`${origin}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'secowner', password: 'StrongPassword123!' })
    }).then(r => r.json());
    ownerToken = reg.token;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await authService.closeAllUserDbs();
    await new Promise((resolve) => db.close(resolve));
});

test('P0-1a: no hardcoded DeepSeek API key or weak fallback token remains in source files', () => {
    const root = path.join(__dirname, '..');
    const filesToCheck = [
        'src/services/finance-parser.js',
        'src/routes/voice.js',
        'src/routes/shortcut.js',
        'scripts/sync-antigravity-daily.js',
        '.env.example'
    ];
    for (const rel of filesToCheck) {
        const content = fs.readFileSync(path.join(root, rel), 'utf-8');
        assert.doesNotMatch(content, /sk-[A-Za-z0-9]{16,}/, `${rel} must not contain hardcoded API keys`);
        assert.doesNotMatch(content, /my_secret_token_888/, `${rel} must not contain weak fallback token`);
    }
});

test('P0-1b: callDeepSeekBill rejects cleanly when DEEPSEEK_API_KEY is missing', async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    try {
        await assert.rejects(
            () => callDeepSeekBill('午饭 25 元'),
            /DEEPSEEK_API_KEY/
        );
    } finally {
        if (prevKey !== undefined) process.env.DEEPSEEK_API_KEY = prevKey;
    }
});

test('P0-1c: shortcut endpoints enforce FINANCE_INGEST_TOKEN strictly and never accept my_secret_token_888', async () => {
    const prevToken = process.env.FINANCE_INGEST_TOKEN;
    try {
        // 1. Unset env token -> 503 even if old weak token is supplied
        delete process.env.FINANCE_INGEST_TOKEN;
        for (const ep of ['/api/shortcut/bill', '/api/shortcut/health', '/api/shortcut/ai-sync']) {
            const res = await fetch(`${origin}${ep}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer my_secret_token_888'
                },
                body: JSON.stringify({})
            });
            assert.equal(res.status, 503, `${ep} must return 503 when FINANCE_INGEST_TOKEN is unset`);
        }

        // 2. Strong env token configured -> old weak token must get 401
        process.env.FINANCE_INGEST_TOKEN = 'super-strong-prod-token-9f8e7d6c';
        for (const ep of ['/api/shortcut/bill', '/api/shortcut/health', '/api/shortcut/ai-sync']) {
            const weakRes = await fetch(`${origin}${ep}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer my_secret_token_888'
                },
                body: JSON.stringify({})
            });
            assert.equal(weakRes.status, 401, `${ep} must reject legacy weak token`);
        }

        // 3. Exact configured token succeeds
        const validHealth = await fetch(`${origin}/api/shortcut/health`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer super-strong-prod-token-9f8e7d6c'
            },
            body: JSON.stringify({ date: '2026-11-24', steps: 5000, active_calories: 300 })
        });
        assert.equal(validHealth.status, 200);
    } finally {
        if (prevToken === undefined) delete process.env.FINANCE_INGEST_TOKEN;
        else process.env.FINANCE_INGEST_TOKEN = prevToken;
    }
});

test('P0-2: calorie scan and fitness endpoints require authentication and server.js mounts calorieRouter once after authMiddleware', async () => {
    // Verify server.js mount order & deduplication
    const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf-8');
    const calorieMounts = serverSrc.match(/app\.use\([^)]*calorieRouter\)/g) || [];
    assert.equal(calorieMounts.length, 1, 'calorieRouter must be mounted exactly once in server.js');
    assert.ok(
        serverSrc.indexOf('app.use(\'/api\', authMiddleware)') < serverSrc.indexOf(calorieMounts[0]),
        'calorieRouter must be mounted AFTER authMiddleware'
    );

    // Unauthenticated requests must be rejected with 401
    const unauthChecks = [
        ['POST', '/api/fitness/ai-calorie-scan', { hint: '鸡胸肉沙拉' }],
        ['POST', '/api/ai-calorie-scan', { hint: '鸡胸肉沙拉' }],
        ['POST', '/api/fitness/calculate-macros', { items: [{ name: '鸡胸肉', grams: 150 }] }],
        ['GET', '/api/fitness/food-presets'],
        ['GET', '/api/fitness_logs']
    ];
    for (const [method, urlPath, body] of unauthChecks) {
        const res = await fetch(`${origin}${urlPath}`, {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined
        });
        assert.equal(res.status, 401, `Unauthenticated ${method} ${urlPath} must return 401`);
    }

    // Authenticated request succeeds
    const authRes = await fetch(`${origin}/api/fitness/calculate-macros`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${ownerToken}`
        },
        body: JSON.stringify({ items: [{ name: '鸡胸肉', grams: 100 }] })
    });
    assert.equal(authRes.status, 200);
    const data = await authRes.json();
    assert.equal(data.success, true);
});

test('P0-3: generic CRUD POST enforces per-table column whitelist and blocks SQL injection in keys', async () => {
    // Valid payload succeeds
    const validRes = await fetch(`${origin}/api/planner_tasks`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
            id: 'sec-task-1',
            title: '安全巡检',
            date: '2026-11-24',
            done: 0
        })
    });
    assert.equal(validRes.status, 200);

    // Malicious SQL injection attempt in key name -> rejected with 400
    const sqliRes = await fetch(`${origin}/api/planner_tasks`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
            id: 'sec-task-sqli',
            'title) VALUES (\'x\'); DROP TABLE planner_tasks; --': 'boom'
        })
    });
    assert.equal(sqliRes.status, 400);
    const sqliBody = await sqliRes.json();
    assert.match(sqliBody.error, /Invalid field/i);

    // Unknown/cross-table column -> rejected with 400
    const badColRes = await fetch(`${origin}/api/habits`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${ownerToken}`
        },
        body: JSON.stringify({
            id: 'sec-habit-1',
            name: '喝水',
            non_existent_col: 'hack'
        })
    });
    assert.equal(badColRes.status, 400);

    // Table remains intact and valid record is still readable
    const listRes = await fetch(`${origin}/api/planner_tasks`, {
        headers: { 'Authorization': `Bearer ${ownerToken}` }
    });
    assert.equal(listRes.status, 200);
    const tasks = await listRes.json();
    assert.ok(tasks.some(t => t.id === 'sec-task-1'));
});
