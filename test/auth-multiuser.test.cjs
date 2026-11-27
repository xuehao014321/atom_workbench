const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
process.env.ATOM_INVITE_CODE = 'ATOM-INIT-8888';

const { db, rawDb, initDb } = require('../src/config/db');
const authService = require('../src/services/auth');
const finance = require('../src/services/finance-store');
const { router: authRouter, authMiddleware } = require('../src/routes/auth');
const crudRouter = require('../src/routes/crud');
const financeRouter = require('../src/routes/finance');
const plannerRouter = require('../src/routes/planner');
const calendarRouter = require('../src/routes/calendar');

let server;
let origin;

function runRawSql(sql, params = []) {
    return new Promise((resolve, reject) => {
        rawDb.run(sql, params, function (err) {
            if (err) reject(err);
            else resolve(this);
        });
    });
}

before(async () => {
    initDb(rawDb);
    await authService.authReady;
    await finance.ready;

    // Pre-seed historical data into rawDb BEFORE any user registers (Redline 2 setup)
    await runRawSql(
        `INSERT INTO shopping_items (id, name, quantity, price, priority, category, note, bought)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ['hist-shop-01', '主人历史待买咖啡豆', '2包', 128, 'high', '食品', '注册前已有历史数据', 0]
    );
    await runRawSql(
        `INSERT INTO money_records (id, flow, amount, amount_minor, currency, category, date, note, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['hist-money-01', 'expense', 256.5, 25650, 'CNY', '餐饮', '2026-10-15', '主人历史聚餐账单', 'confirmed']
    );
    await runRawSql(
        `INSERT INTO planner_tasks (id, title, date, time, start_time, end_time, duration, priority, category, list, note, remind, done)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['hist-task-01', '主人专属历史架构评审', '2026-10-20', '09:00-10:00', '09:00', '10:00', 60, 'high', '工作', '工作', '核心历史日程', 1, 0]
    );

    const app = express();
    app.use(express.json());
    app.use(express.static(path.join(__dirname, '..', 'public')));

    app.use('/api/auth', authRouter);
    app.use('/api', authMiddleware);
    app.use('/api', financeRouter);
    app.use('/api', plannerRouter);
    app.use('/api', crudRouter);
    app.use('/api', calendarRouter);

    server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await authService.closeAllUserDbs();
    await new Promise((resolve) => db.close(resolve));
});

async function apiRequest(method, urlPath, { body, token, cookie, rawText = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (cookie) headers['Cookie'] = cookie;

    const res = await fetch(origin + urlPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const setCookie = res.headers.get('set-cookie') || '';
    const contentType = res.headers.get('content-type') || '';
    const data = rawText ? await res.text() : await res.json().catch(() => null);
    return { status: res.status, data, setCookie, contentType };
}

let ownerToken = '';
let ownerUser = null;
let subUserToken = '';
let subUser = null;

test('Redline 1: unauthenticated requests to protected API endpoints are intercepted with 401 UNAUTHORIZED', async () => {
    const protectedEndpoints = [
        '/api/all',
        '/api/money',
        '/api/planner/tasks',
        '/api/shopping',
        '/api/money_records',
        '/api/planner_tasks',
        '/api/shopping_items',
        '/api/finance/bootstrap'
    ];

    for (const ep of protectedEndpoints) {
        const res = await apiRequest('GET', ep);
        assert.equal(res.status, 401, `Expected 401 on unauthenticated GET ${ep}`);
        assert.equal(res.data?.code, 'UNAUTHORIZED');
    }

    const postRes = await apiRequest('POST', '/api/shopping_items', {
        body: { id: 'unauth-item', name: '未授权写入' }
    });
    assert.equal(postRes.status, 401);
    assert.equal(postRes.data?.code, 'UNAUTHORIZED');
});

test('Redline 2: first registered user requires no invite code, becomes Owner, and inherits 100% of historical data', async () => {
    // Verify uninitialized status before first user registers
    const meBefore = await apiRequest('GET', '/api/auth/me');
    assert.equal(meBefore.status, 200);
    assert.equal(meBefore.data.initialized, false);
    assert.equal(meBefore.data.userCount, 0);
    assert.equal(meBefore.data.authenticated, false);

    // Register first user without invite code
    const reg = await apiRequest('POST', '/api/auth/register', {
        body: {
            username: 'argon_owner',
            password: 'OwnerPass#2026',
            displayName: '主帅 Argon'
        }
    });
    assert.equal(reg.status, 200);
    assert.equal(reg.data.success, true);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.isOwner, true);
    assert.ok(reg.data.user.calendarToken);
    assert.equal(reg.data.user.inviteCode, 'ATOM-INIT-8888');
    assert.match(reg.setCookie, /atom_session=/);

    ownerToken = reg.data.token;
    ownerUser = reg.data.user;

    // Owner checks /api/finance/bootstrap and sees historical bill
    const boot = await apiRequest('GET', '/api/finance/bootstrap', { token: ownerToken });
    assert.equal(boot.status, 200);
    assert.ok(Array.isArray(boot.data.transactions));
    assert.ok(boot.data.transactions.some(t => t.id === 'hist-money-01' && t.note === '主人历史聚餐账单'));

    // Owner checks /api/shopping_items and sees historical shopping item
    const shops = await apiRequest('GET', '/api/shopping_items', { token: ownerToken });
    assert.equal(shops.status, 200);
    assert.ok(shops.data.some(s => s.id === 'hist-shop-01' && s.name === '主人历史待买咖啡豆'));

    // Owner checks /api/planner_tasks and sees historical task
    const tasks = await apiRequest('GET', '/api/planner_tasks', { token: ownerToken });
    assert.equal(tasks.status, 200);
    assert.ok(tasks.data.some(t => t.id === 'hist-task-01' && t.title === '主人专属历史架构评审'));
});

test('Redline 3: invite-code gate blocks unauthorized registration and allows valid invite code as non-owner', async () => {
    // 1. Register 2nd user without invite code -> 403
    const noInvite = await apiRequest('POST', '/api/auth/register', {
        body: {
            username: 'intruder_01',
            password: 'Password123!'
        }
    });
    assert.equal(noInvite.status, 403);
    assert.equal(noInvite.data.code, 'INVALID_INVITE_CODE');

    // 2. Register 2nd user with wrong invite code -> 403
    const wrongInvite = await apiRequest('POST', '/api/auth/register', {
        body: {
            username: 'intruder_02',
            password: 'Password123!',
            inviteCode: 'WRONG-CODE-999'
        }
    });
    assert.equal(wrongInvite.status, 403);
    assert.equal(wrongInvite.data.code, 'INVALID_INVITE_CODE');

    // 3. Owner updates invite code via POST /api/auth/invite-code
    const updateCode = await apiRequest('POST', '/api/auth/invite-code', {
        token: ownerToken,
        body: { inviteCode: 'FRIEND-PASS-2026' }
    });
    assert.equal(updateCode.status, 200);
    assert.equal(updateCode.data.inviteCode, 'FRIEND-PASS-2026');

    const meOwner = await apiRequest('GET', '/api/auth/me', { token: ownerToken });
    assert.equal(meOwner.status, 200);
    assert.equal(meOwner.data.user.inviteCode, 'FRIEND-PASS-2026');

    // 4. Register 2nd user with valid invite code -> 200, isOwner === false
    const validReg = await apiRequest('POST', '/api/auth/register', {
        body: {
            username: 'bravo_member',
            password: 'MemberPass#2026',
            displayName: '好友 Bravo',
            inviteCode: 'FRIEND-PASS-2026'
        }
    });
    assert.equal(validReg.status, 200);
    assert.equal(validReg.data.success, true);
    assert.equal(validReg.data.user.isOwner, false);
    assert.equal(validReg.data.user.inviteCode, undefined);
    assert.ok(validReg.data.user.calendarToken);
    assert.notEqual(validReg.data.user.calendarToken, ownerUser.calendarToken);

    subUserToken = validReg.data.token;
    subUser = validReg.data.user;
});

test('Redline 4: 100% physical multi-tenant database isolation between Owner and Sub-user', async () => {
    // 1. Sub-user queries data -> sees 0 Owner records
    const subBoot = await apiRequest('GET', '/api/finance/bootstrap', { token: subUserToken });
    assert.equal(subBoot.status, 200);
    assert.equal(subBoot.data.transactions.length, 0);

    const subShops = await apiRequest('GET', '/api/shopping_items', { token: subUserToken });
    assert.equal(subShops.status, 200);
    assert.equal(subShops.data.length, 0);

    const subTasks = await apiRequest('GET', '/api/planner_tasks', { token: subUserToken });
    assert.equal(subTasks.status, 200);
    assert.equal(subTasks.data.length, 0);

    // 2. Sub-user writes their own bill, shopping item, and planner task
    const addSubMoney = await apiRequest('POST', '/api/money_records', {
        token: subUserToken,
        body: {
            id: 'sub-money-01',
            flow: 'expense',
            amount: 88.8,
            currency: 'CNY',
            category: '购物',
            date: '2026-10-21',
            note: '子账号私人耳机开销'
        }
    });
    assert.equal(addSubMoney.status, 200);

    const addSubShop = await apiRequest('POST', '/api/shopping_items', {
        token: subUserToken,
        body: {
            id: 'sub-shop-01',
            name: '子账号专属机械键盘',
            quantity: '1把',
            price: 699,
            priority: 'high',
            category: '数码',
            note: '子账号私有待买',
            bought: 0
        }
    });
    assert.equal(addSubShop.status, 200);

    const addSubTask = await apiRequest('POST', '/api/planner_tasks', {
        token: subUserToken,
        body: {
            id: 'sub-task-01',
            title: '子账号私人健身打卡',
            date: '2026-10-22',
            start_time: '19:00',
            end_time: '20:00',
            duration: 60,
            priority: 'normal',
            category: '运动',
            list: '运动',
            note: '子账号私有日程',
            remind: 1,
            done: 0
        }
    });
    assert.equal(addSubTask.status, 200);

    // 3. Verify Sub-user sees their own data
    const subShopsAfter = await apiRequest('GET', '/api/shopping_items', { token: subUserToken });
    assert.equal(subShopsAfter.data.length, 1);
    assert.equal(subShopsAfter.data[0].name, '子账号专属机械键盘');

    const subMoneyAfter = await apiRequest('GET', '/api/money_records', { token: subUserToken });
    assert.equal(subMoneyAfter.data.length, 1);
    assert.equal(subMoneyAfter.data[0].note, '子账号私人耳机开销');

    // 4. Verify Owner NEVER sees Sub-user's data, and Owner's data remains intact
    const ownerShops = await apiRequest('GET', '/api/shopping_items', { token: ownerToken });
    assert.ok(ownerShops.data.some(i => i.id === 'hist-shop-01'));
    assert.ok(!ownerShops.data.some(i => i.id === 'sub-shop-01'));

    const ownerMoney = await apiRequest('GET', '/api/money_records', { token: ownerToken });
    assert.ok(ownerMoney.data.some(m => m.id === 'hist-money-01'));
    assert.ok(!ownerMoney.data.some(m => m.id === 'sub-money-01'));

    const ownerTasks = await apiRequest('GET', '/api/planner_tasks', { token: ownerToken });
    assert.ok(ownerTasks.data.some(t => t.id === 'hist-task-01'));
    assert.ok(!ownerTasks.data.some(t => t.id === 'sub-task-01'));
});

test('Redline 5: Webcal calendar subscription (/api/calendar.ics) authenticates via dedicated calendarToken with tenant isolation', async () => {
    // 1. No token -> 401
    const noTokenRes = await apiRequest('GET', '/api/calendar.ics');
    assert.equal(noTokenRes.status, 401);

    // 2. Invalid token -> 401
    const badTokenRes = await apiRequest('GET', '/api/calendar.ics?token=invalid_cal_token_123');
    assert.equal(badTokenRes.status, 401);

    // 3. Owner calendarToken -> 200 text/calendar with ONLY Owner's tasks
    const ownerCal = await apiRequest('GET', `/api/calendar.ics?token=${encodeURIComponent(ownerUser.calendarToken)}`, {
        rawText: true
    });
    assert.equal(ownerCal.status, 200);
    assert.match(ownerCal.contentType, /text\/calendar/);
    assert.match(ownerCal.data, /BEGIN:VCALENDAR/);
    assert.match(ownerCal.data, /主人专属历史架构评审/);
    assert.doesNotMatch(ownerCal.data, /子账号私人健身打卡/);

    // 4. Sub-user calendarToken -> 200 text/calendar with ONLY Sub-user's tasks
    const subCal = await apiRequest('GET', `/api/calendar.ics?token=${encodeURIComponent(subUser.calendarToken)}`, {
        rawText: true
    });
    assert.equal(subCal.status, 200);
    assert.match(subCal.contentType, /text\/calendar/);
    assert.match(subCal.data, /BEGIN:VCALENDAR/);
    assert.match(subCal.data, /子账号私人健身打卡/);
    assert.doesNotMatch(subCal.data, /主人专属历史架构评审/);
});

test('Redline 6: Owner management permission boundaries and immediate token revocation on user deletion', async () => {
    // 1. Sub-user attempting owner-only endpoints must get 403 FORBIDDEN
    const subListUsers = await apiRequest('GET', '/api/auth/users', { token: subUserToken });
    assert.equal(subListUsers.status, 403);

    const subSetInvite = await apiRequest('POST', '/api/auth/invite-code', {
        token: subUserToken,
        body: { inviteCode: 'HACKED-CODE' }
    });
    assert.equal(subSetInvite.status, 403);

    const subDeleteOwner = await apiRequest('DELETE', `/api/auth/users/${ownerUser.id}`, {
        token: subUserToken
    });
    assert.equal(subDeleteOwner.status, 403);

    // 2. Owner can list all registered members
    const ownerList = await apiRequest('GET', '/api/auth/users', { token: ownerToken });
    assert.equal(ownerList.status, 200);
    assert.equal(ownerList.data.users.length, 2);
    assert.ok(ownerList.data.users.some(u => u.username === 'argon_owner' && u.isOwner === true));
    assert.ok(ownerList.data.users.some(u => u.username === 'bravo_member' && u.isOwner === false));

    // 3. Owner cannot delete their own owner account
    const selfDel = await apiRequest('DELETE', `/api/auth/users/${ownerUser.id}`, { token: ownerToken });
    assert.equal(selfDel.status, 400);

    // 4. Owner deletes Sub-user -> 200, and Sub-user's token is immediately revoked (401)
    const delSub = await apiRequest('DELETE', `/api/auth/users/${subUser.id}`, { token: ownerToken });
    assert.equal(delSub.status, 200);
    assert.equal(delSub.data.success, true);

    const subAfterDel = await apiRequest('GET', '/api/shopping_items', { token: subUserToken });
    assert.equal(subAfterDel.status, 401);
    assert.equal(subAfterDel.data?.code, 'UNAUTHORIZED');
});

test('Phase 2 Contract: frontend static assets and guest sandbox / multi-user storage hooks are intact', async () => {
    const authJs = await apiRequest('GET', '/auth.js', { rawText: true });
    assert.equal(authJs.status, 200);
    assert.match(authJs.data, /window\.ATOM_AUTH/);
    assert.match(authJs.data, /daily_atlas_state_v2_guest/);
    assert.match(authJs.data, /daily_atlas_state_v2_u_/);
    assert.match(authJs.data, /enterGuestMode/);

    const authCss = await apiRequest('GET', '/auth.css', { rawText: true });
    assert.equal(authCss.status, 200);
    assert.match(authCss.data, /\.auth-gate-backdrop/);
    assert.match(authCss.data, /\.guest-mode-banner/);

    const appJs = await apiRequest('GET', '/app.js', { rawText: true });
    assert.equal(appJs.status, 200);
    assert.match(appJs.data, /getActiveStorageKey/);
    assert.match(appJs.data, /window\.onAtomAuthSuccess/);
    assert.match(appJs.data, /window\.onAtomEnterGuest/);

    const notifyJs = await apiRequest('GET', '/js/notifications.js', { rawText: true });
    assert.equal(notifyJs.status, 200);
    assert.match(notifyJs.data, /calendarToken/);
});
