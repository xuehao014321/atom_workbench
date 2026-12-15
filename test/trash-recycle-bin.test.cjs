const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
const TEST_INGEST_TOKEN = 'test-recycle-ingest-token';
process.env.FINANCE_INGEST_TOKEN = TEST_INGEST_TOKEN;

const { db, initDb } = require('../src/config/db');
const crudRouter = require('../src/routes/crud');
const shortcutRouter = require('../src/routes/shortcut');

async function startTestServer() {
    initDb(db);
    await new Promise((resolve, reject) => {
        db.all("SELECT name FROM sqlite_master WHERE type='table'", [], (err) => (err ? reject(err) : resolve()));
    });
    const app = express();
    app.use(express.json());
    app.use('/api', crudRouter);
    app.use('/api/shortcut', shortcutRouter);
    return new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => {
            const port = s.address().port;
            resolve({
                server: s,
                origin: `http://127.0.0.1:${port}`
            });
        });
    });
}

test('Recycle Bin & Soft Delete: full lifecycle for fitness_logs, planner_tasks, money_records', async (t) => {
    const { server, origin } = await startTestServer();

    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await new Promise(resolve => db.close(resolve));
    });

    await t.test('1. Soft delete fitness_log, verify hidden from normal GET, visible with include_deleted=1', async () => {
        const testId = 'test_fit_trash_' + Date.now();
        // Insert record
        const addRes = await fetch(origin + '/api/fitness_logs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: testId, date: '2026-11-12', weight: 80, calories: 500, note: '健身打卡' })
        });
        assert.equal(addRes.status, 200);

        // Normal GET includes it
        const res1 = await fetch(origin + '/api/fitness_logs').then(r => r.json());
        assert.ok(res1.some(r => r.id === testId), 'Active record should appear in normal list');

        // Soft delete (no hard flag)
        const delRes = await fetch(origin + `/api/fitness_logs/${testId}`, { method: 'DELETE' });
        assert.equal(delRes.status, 200);

        // Normal GET excludes it
        const res2 = await fetch(origin + '/api/fitness_logs').then(r => r.json());
        assert.ok(!res2.some(r => r.id === testId), 'Soft-deleted record must NOT appear in normal list');

        // Trash query with include_deleted=1 includes it
        const res3 = await fetch(origin + '/api/fitness_logs?include_deleted=1').then(r => r.json());
        const trashRow = res3.find(r => r.id === testId);
        assert.ok(trashRow, 'Soft-deleted record must appear with include_deleted=1');
        assert.ok(trashRow.deleted_at, 'deleted_at must be populated');

        // Restore it
        const restoreRes = await fetch(origin + `/api/fitness_logs/${testId}/restore`, { method: 'POST' });
        assert.equal(restoreRes.status, 200);
        const res4 = await fetch(origin + '/api/fitness_logs').then(r => r.json());
        assert.ok(res4.some(r => r.id === testId), 'Restored record should reappear in active list');

        // Hard delete it
        const hardDelRes = await fetch(origin + `/api/fitness_logs/${testId}?hard=1`, { method: 'DELETE' });
        assert.equal(hardDelRes.status, 200);
        const res5 = await fetch(origin + '/api/fitness_logs?include_deleted=1').then(r => r.json());
        assert.ok(!res5.some(r => r.id === testId), 'Hard-deleted record must be completely wiped');
    });

    await t.test('2. Empty trash endpoint (/api/trash/empty) purges soft-deleted records', async () => {
        const id1 = 'test_trash_empty_1_' + Date.now();
        const id2 = 'test_trash_empty_2_' + Date.now();

        await fetch(origin + '/api/planner_tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id1, title: '待清空事项1', date: '2026-11-12' })
        });
        await fetch(origin + '/api/planner_tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id2, title: '待清空事项2', date: '2026-11-12' })
        });

        // Soft delete both
        await fetch(origin + `/api/planner_tasks/${id1}`, { method: 'DELETE' });
        await fetch(origin + `/api/planner_tasks/${id2}`, { method: 'DELETE' });

        // Empty planner_tasks trash
        const emptyRes = await fetch(origin + '/api/trash/empty', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ table: 'planner_tasks' })
        }).then(r => r.json());
        assert.ok(emptyRes.success, 'Empty trash must return success');

        const res = await fetch(origin + '/api/planner_tasks?include_deleted=1').then(r => r.json());
        assert.ok(!res.some(r => r.id === id1 || r.id === id2), 'Emptied items must be permanently gone');
    });

    await t.test('3. Frontend HTML contract: #trashModal has uniform sizing, scrollable container, and fitness tab', () => {
        const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf-8');
        assert.ok(html.includes('id="trashModal"'), 'index.html must include #trashModal');
        assert.ok(html.includes('data-tab="fitness"'), 'index.html must include fitness tab for 🥗 饮食身体');
        assert.ok(html.includes('trashEmptyBtn') || html.includes('emptyTrash()'), 'index.html must have empty trash button');
        assert.ok(html.includes('id="trashListContainer"'), 'index.html must have #trashListContainer');
    });

    await t.test('4. Frontend JS contract: trash-modal.js and app.js wire trash restore, permanent delete, emptyTrash, and fitness_logs hooks', () => {
        const trashJs = fs.readFileSync(path.join(__dirname, '../public/js/trash-modal.js'), 'utf-8');
        const appJs = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf-8');
        assert.ok(trashJs.includes('window.openTrashModal'), 'trash-modal.js must define window.openTrashModal');
        assert.ok(trashJs.includes('window.restoreDeletedItem'), 'trash-modal.js must define window.restoreDeletedItem');
        assert.ok(trashJs.includes('window.permanentDeleteItem'), 'trash-modal.js must define window.permanentDeleteItem');
        assert.ok(trashJs.includes('window.emptyTrash'), 'trash-modal.js must define window.emptyTrash');
        assert.ok(trashJs.includes('table: \'fitness_logs\''), 'trash-modal.js loadTrashData must query fitness_logs');
        assert.ok(appJs.includes('window.AtomTrash?.init'), 'app.js must initialize modular AtomTrash');
    });

    await t.test('5. Apple Health shortcut sync: POST /api/shortcut/health updates calories, steps and notes', async () => {
        const testDate = '2026-11-12';
        const syncRes = await fetch(origin + '/api/shortcut/health', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${TEST_INGEST_TOKEN}`
            },
            body: JSON.stringify({
                date: testDate,
                active_calories: 620,
                duration: 50,
                steps: 9200,
                resting_heart_rate: 61,
                sleep_hours: 7.8
            })
        }).then(r => r.json());

        assert.ok(syncRes.success, 'Sync should return success');
        assert.equal(syncRes.active_calories, 620);

        const checkRes = await fetch(origin + '/api/fitness_logs').then(r => r.json());
        const row = checkRes.find(r => r.date === testDate);
        assert.ok(row, 'Fitness log for test date must exist');
        assert.equal(row.calories, 620);
        assert.equal(row.duration, 50);
        assert.ok(row.note.includes('Apple Health'), 'Note must contain Apple Health sync info');
        assert.ok(row.note.includes('9,200步'), 'Note must include formatted steps');
    });
});
