const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.ATOM_DB_PATH = ':memory:';
const { db } = require('../src/config/db');
const finance = require('../src/services/finance-store');
const crud = require('../src/routes/crud');
const calendarRouter = require('../src/routes/calendar');

let server, origin;

before(async () => {
    await finance.ready;
    const app = express();
    app.use(express.json());
    app.use('/api', crud);
    app.use('/api', calendarRouter);
    server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => db.close(resolve));
});

async function post(path, body) {
    const r = await fetch(origin + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return { status: r.status, data: await r.json() };
}

async function del(path) {
    const r = await fetch(origin + path, { method: 'DELETE' });
    return { status: r.status, data: await r.json() };
}

async function get(path) {
    const r = await fetch(origin + path);
    return { status: r.status, data: await r.json() };
}

test('shopping_items: toggling bought status updates SQLite DB and preserves other fields', async () => {
    const itemId = 'shop-item-test-01';
    // 1. Create item
    const created = await post('/api/shopping_items', {
        id: itemId,
        name: '猫砂',
        quantity: '2袋',
        price: 59.9,
        priority: 'high',
        category: '日用品',
        note: '买膨润土款',
        bought: 0
    });
    assert.equal(created.status, 200);

    // Verify initial creation
    let items = (await get('/api/shopping_items')).data;
    let item = items.find(i => i.id === itemId);
    assert.ok(item);
    assert.equal(item.bought, 0);
    assert.equal(item.quantity, '2袋');
    assert.equal(item.price, 59.9);

    // 2. Toggle bought to 1
    const update1 = await post('/api/shopping_items', {
        id: itemId,
        bought: 1
    });
    assert.equal(update1.status, 200);

    items = (await get('/api/shopping_items')).data;
    item = items.find(i => i.id === itemId);
    assert.equal(item.bought, 1);
    // Ensure SQLite ON CONFLICT DO UPDATE preserved the existing columns!
    assert.equal(item.name, '猫砂');
    assert.equal(item.quantity, '2袋');
    assert.equal(item.price, 59.9);

    // 3. Toggle back to 0
    const update2 = await post('/api/shopping_items', {
        id: itemId,
        bought: 0
    });
    assert.equal(update2.status, 200);
    items = (await get('/api/shopping_items')).data;
    item = items.find(i => i.id === itemId);
    assert.equal(item.bought, 0);
});

test('media_records: status and rating updates save correctly to SQLite DB', async () => {
    const mediaId = 'media-test-01';
    // 1. Create media record
    const created = await post('/api/media_records', {
        id: mediaId,
        title: '星际穿越',
        type: '电影',
        status: '想看',
        rating: 0,
        review: '',
        cover_url: ''
    });
    assert.equal(created.status, 200);

    // 2. Update status to 看完 and rating to 5
    const updated = await post('/api/media_records', {
        id: mediaId,
        status: '看完',
        rating: 5,
        review: '永远敬畏时间与爱',
        finish_date: '2026-10-19'
    });
    assert.equal(updated.status, 200);

    const medias = (await get('/api/media_records')).data;
    const media = medias.find(m => m.id === mediaId);
    assert.ok(media);
    assert.equal(media.status, '看完');
    assert.equal(media.rating, 5);
    assert.equal(media.review, '永远敬畏时间与爱');
    assert.equal(media.title, '星际穿越');
});

test('habits: custom habit creation and deletion sync to server database', async () => {
    const habitId = 'habit-custom-yoga-01';
    // 1. Create custom habit
    const resAdd = await post('/api/habits', {
        id: habitId,
        name: '晨间瑜伽',
        mode: 'check',
        target: 1,
        unit: '次',
        icon: '🧘',
        order_idx: 10
    });
    assert.equal(resAdd.status, 200);

    // Verify it is in GET /api/habits
    let habits = (await get('/api/habits')).data;
    assert.ok(habits.some(h => h.id === habitId && h.name === '晨间瑜伽'));

    // 2. Delete custom habit
    const resDel = await del(`/api/habits/${habitId}`);
    assert.equal(resDel.status, 200);

    habits = (await get('/api/habits')).data;
    assert.ok(!habits.some(h => h.id === habitId));
});

test('fitness_logs: real-time today weight editing and historical bogus record deletion', async () => {
    const todayLogId = 'fitness-today-01';
    const bogusLogId = 'fitness-bogus-02';

    // 1. Create today log with weight 60.5
    await post('/api/fitness_logs', {
        id: todayLogId,
        date: '2026-10-19',
        weight: 60.5,
        body_fat: 18.2,
        calories: 1800,
        duration: 30,
        note: '晨起空腹'
    });

    // 2. User edits today weight in real-time to 61.0
    await post('/api/fitness_logs', {
        id: todayLogId,
        weight: 61.0,
        note: '下午复测'
    });

    let logs = (await get('/api/fitness_logs')).data;
    let todayLog = logs.find(l => l.id === todayLogId);
    assert.ok(todayLog);
    assert.equal(todayLog.weight, 61.0);
    assert.equal(todayLog.note, '下午复测');
    // Ensure other fields were preserved by SQLite upsert
    assert.equal(todayLog.body_fat, 18.2);
    assert.equal(todayLog.calories, 1800);

    // 3. Create a bogus record (e.g. weight: 0)
    await post('/api/fitness_logs', {
        id: bogusLogId,
        date: '2026-10-10',
        weight: 0,
        body_fat: null,
        calories: 0,
        duration: 40,
        note: '之前瞎写的记录'
    });

    logs = (await get('/api/fitness_logs')).data;
    assert.ok(logs.some(l => l.id === bogusLogId));

    // 4. Delete the bogus record
    const delRes = await del(`/api/fitness_logs/${bogusLogId}`);
    assert.equal(delRes.status, 200);

    logs = (await get('/api/fitness_logs')).data;
    assert.ok(!logs.some(l => l.id === bogusLogId));
});

test('fitness stats: muscle gain (target > start) correctly calculates positive daily rate and countdown days', () => {
    // Simulate user gaining muscle: start 60kg, target 65kg
    const profile = { startWeight: 60, target: 65, height: 175 };
    const records = [
        { date: '2026-10-01', data: { weight: 60.0 } },
        { date: '2026-10-11', data: { weight: 62.0 } }
    ];
    const current = records.at(-1).data.weight; // 62
    const start = profile.startWeight; // 60
    const target = profile.target; // 65
    const isGain = target > start;
    assert.equal(isGain, true);

    const daysPassed = (new Date(records[1].date) - new Date(records[0].date)) / 86400000; // 10 days
    const dailyRate = isGain
        ? (records[1].data.weight - records[0].data.weight) / daysPassed
        : (records[0].data.weight - records[1].data.weight) / daysPassed;

    assert.equal(dailyRate, 0.2); // +0.2 kg / day
    const remaining = Math.abs(current - target); // 3 kg
    const remainingDays = remaining > 0.05 && dailyRate > 0 ? Math.ceil(remaining / dailyRate) : null;
    assert.equal(remainingDays, 15); // 3 / 0.2 = 15 days
});

test('planner_tasks 4-state lifecycle and Apple Calendar (.ics) persistence without disappearing', async () => {
    const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
    const doneTaskId = 'plan-done-test-01';
    const objSkipTaskId = 'plan-skip-obj-01';
    const subjSkipTaskId = 'plan-skip-subj-01';

    // 1. Create a completed task (e.g. 英语训练)
    await post('/api/planner_tasks', {
        id: doneTaskId,
        date: todayStr,
        title: '英语训练',
        category: '学习',
        priority: 'high',
        done: 1,
        status: 'done',
        skip_reason: '',
        skip_type: '',
        start_time: '09:00',
        duration: 60
    });

    // 2. Create an objective-skipped task (e.g. 临时急事)
    await post('/api/planner_tasks', {
        id: objSkipTaskId,
        date: todayStr,
        title: '学习算法',
        category: '学习',
        priority: 'medium',
        done: 0,
        status: 'skipped',
        skip_reason: '临时急事',
        skip_type: 'objective',
        start_time: '14:00',
        duration: 90
    });

    // 3. Create a subjective-skipped task (e.g. 精力耗尽)
    await post('/api/planner_tasks', {
        id: subjSkipTaskId,
        date: todayStr,
        title: '晚间阅读',
        category: '生活',
        priority: 'low',
        done: 0,
        status: 'skipped',
        skip_reason: '精力耗尽',
        skip_type: 'subjective',
        start_time: '21:00',
        duration: 45
    });

    // Verify DB persistence via GET /api/planner_tasks
    const tasks = (await get('/api/planner_tasks')).data;
    const objTask = tasks.find(t => t.id === objSkipTaskId);
    assert.ok(objTask);
    assert.equal(objTask.status, 'skipped');
    assert.equal(objTask.skip_reason, '临时急事');
    assert.equal(objTask.skip_type, 'objective');

    // Verify Apple Calendar .ics output keeps all 3 tasks visible with RFC 5545 compliant STATUS
    const icsRes = await fetch(origin + '/api/calendar.ics');
    assert.equal(icsRes.status, 200);
    const icsText = await icsRes.text();

    // Must NOT contain invalid VEVENT STATUS:COMPLETED (which causes iOS/macOS Calendar to hide events)
    assert.ok(!icsText.includes('STATUS:COMPLETED'), 'VEVENT must not emit non-standard STATUS:COMPLETED');
    // Completed task stays visible with ✅ [已完成] and STATUS:CONFIRMED
    assert.ok(icsText.includes('SUMMARY:✅ [已完成] 📚 [学习] 英语训练'));
    assert.ok(icsText.includes('STATUS:CONFIRMED'));
    // Objective skipped task stays visible with 🍃 [未达成·临时急事] and STATUS:TENTATIVE
    assert.ok(icsText.includes('SUMMARY:🍃 [未达成·临时急事] 📚 [学习] 学习算法'));
    assert.ok(icsText.includes('STATUS:TENTATIVE'));
    // Subjective skipped task stays visible with 🥀 [未达成·精力耗尽]
    assert.ok(icsText.includes('SUMMARY:🥀 [未达成·精力耗尽] 🌿 [生活] 晚间阅读'));

    // 4. Test Postponed / Next Day task shows ⏩ [顺延...]
    const postTaskId = 'test-postponed-task-' + Date.now();
    await post('/api/planner_tasks', {
        id: postTaskId,
        date: todayStr,
        title: '整理房间',
        category: '生活',
        priority: 'low',
        done: 0,
        status: 'skipped',
        skip_reason: '顺延明天',
        skip_type: 'objective',
        start_time: '18:00',
        duration: 30
    });
    const icsRes2 = await fetch(origin + '/api/calendar.ics');
    const icsText2 = await icsRes2.text();
    assert.ok(icsText2.includes('SUMMARY:⏩ [顺延·顺延明天] 🌿 [生活] 整理房间'));

    // 5. Test Soft Deletion & Recovery
    await del(`/api/planner_tasks/${postTaskId}`);
    const tasksAfterDel = (await get('/api/planner_tasks')).data;
    assert.ok(!tasksAfterDel.some(t => t.id === postTaskId), 'Soft deleted task should not appear in default GET');
    const tasksIncDeleted = (await get('/api/planner_tasks?include_deleted=1')).data;
    assert.ok(tasksIncDeleted.some(t => t.id === postTaskId), 'Soft deleted task should appear with include_deleted=1');

    // Restore task
    await post(`/api/planner_tasks/${postTaskId}/restore`, {});
    const tasksAfterRestore = (await get('/api/planner_tasks')).data;
    assert.ok(tasksAfterRestore.some(t => t.id === postTaskId), 'Restored task should reappear in default GET');

    // 6. Test PERMANENT Apple Calendar retention (500+ days ago completed task is preserved forever)
    const old500Date = new Date(Date.now() - 500 * 86400 * 1000).toISOString().slice(0, 10);
    const oldTaskId = 'test-old-task-500d-' + Date.now();
    await post('/api/planner_tasks', {
        id: oldTaskId,
        date: old500Date,
        title: '远古历史英语背诵',
        category: '学习',
        priority: 'normal',
        done: 1,
        status: 'done'
    });
    const icsRes3 = await fetch(origin + '/api/calendar.ics');
    const icsText3 = await icsRes3.text();
    assert.ok(icsText3.includes('远古历史英语背诵'), '500+ days old completed task must be retained in permanent calendar view');
    assert.ok(icsText3.includes('SUMMARY:✅ [已完成] 📚 [学习] 远古历史英语背诵'));
});
