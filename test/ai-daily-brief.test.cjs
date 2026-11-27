const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

process.env.ATOM_DB_PATH = ':memory:';
const TEST_INGEST_TOKEN = 'test-ai-sync-token';
process.env.FINANCE_INGEST_TOKEN = TEST_INGEST_TOKEN;
const { db } = require('../src/config/db');
const finance = require('../src/services/finance-store');
const { createShortcutRouter } = require('../src/routes/shortcut');
const {
    AI_CATEGORY,
    enforceShortTitle,
    sanitizeDigest,
    ingestSessions,
    summarizeDate,
    summarizePendingDates
} = require('../src/services/ai-daily-brief');
const { parseTranscriptFile } = require('../scripts/sync-antigravity-daily');

let server;
let origin;

const allSql = (sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
});

before(async () => {
    await finance.ready;
    // Wait briefly so db.js serialize() DDL (ai_activity_logs) completes.
    await new Promise(resolve => db.all("SELECT name FROM sqlite_master WHERE type='table'", [], () => resolve()));

    const app = express();
    app.use(express.json());
    app.use('/api/shortcut', createShortcutRouter(finance, {
        aiBriefDb: db,
        callAI: async () => ({
            items: [
                {
                    title: '1. 微信与支付宝自动记账快捷指令调通（超长测试标题）',
                    note: '1. 修复 notification 尾随空格问题；\n2. 跑通 iPhone 触发器通知抓取。'
                },
                {
                    title: 'AI每日简报方案落地',
                    note: '设计本机增量同步 + 云端 24 小时拆分汇总写入日程表。'
                }
            ]
        })
    }));

    server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => db.close(resolve));
});

test('enforceShortTitle strips prefixes and caps titles at 10 chars', () => {
    assert.equal(enforceShortTitle('1. 微信自动记账快捷指令全部调通上线'), '微信自动记账快捷指令');
    assert.equal(enforceShortTitle('AI日报：阿里云部署排查'), '阿里云部署排查');
    assert.equal(Array.from(enforceShortTitle('【完成】1234567890ABCD')).length, 10);
    assert.equal(enforceShortTitle(''), 'AI协作总结');
});

test('sanitizeDigest masks keys and bearer tokens', () => {
    const raw = 'Token is Bearer my_secret_token_888 and key sk-1234567890abcdef1234';
    const cleaned = sanitizeDigest(raw);
    assert.doesNotMatch(cleaned, /my_secret_token_888/);
    assert.doesNotMatch(cleaned, /sk-1234567890abcdef1234/);
});

test('POST /api/shortcut/ai-sync splits multi-task days into <=10-char completed planner_tasks and skips duplicates', async () => {
    const yesterday = new Date(Date.now() + 8 * 3600 * 1000 - 86400 * 1000).toISOString().slice(0, 10);
    const body = {
        sessions: [
            {
                date: yesterday,
                session_id: 'sess-alpha',
                digest: '用户: 帮我调试微信快捷指令\nAI: 发现 source 后多敲了一个空格导致绕过通知规则。',
                event_count: 2,
                last_event_at: `${yesterday}T14:20:00Z`
            },
            {
                date: yesterday,
                session_id: 'sess-beta',
                digest: '用户: 每天汇总 AI 对话发到日常集\nAI: 设计本机轻同步加云端定时总结，标题控制在10字内。',
                event_count: 2,
                last_event_at: `${yesterday}T18:10:00Z`
            }
        ]
    };

    const unauth = await fetch(`${origin}/api/shortcut/ai-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    assert.equal(unauth.status, 401);

    const res1 = await fetch(`${origin}/api/shortcut/ai-sync`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${TEST_INGEST_TOKEN}`
        },
        body: JSON.stringify(body)
    });
    const data1 = await res1.json();
    assert.equal(res1.status, 200);
    assert.equal(data1.success, true);
    assert.equal(data1.ingested.accepted, 2);
    assert.equal(data1.summarized.length, 1);
    assert.equal(data1.summarized[0].count, 2);

    const rows = await allSql('SELECT * FROM planner_tasks WHERE date = ? AND category = ? ORDER BY id ASC', [yesterday, AI_CATEGORY]);
    assert.equal(rows.length, 2);
    for (const row of rows) {
        assert.ok(Array.from(row.title).length <= 10, `Title too long: ${row.title}`);
        assert.equal(row.done, 1);
        assert.equal(row.status, 'done');
        assert.equal(row.remind, 0);
        assert.ok(row.note.length > 10);
    }

    // Re-sending identical digest should be idempotent (0 new ingest, no redundant summarization).
    const res2 = await fetch(`${origin}/api/shortcut/ai-sync`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${TEST_INGEST_TOKEN}`
        },
        body: JSON.stringify(body)
    });
    const data2 = await res2.json();
    assert.equal(data2.ingested.accepted, 0);
    assert.equal(data2.ingested.unchanged, 2);
    assert.equal(data2.summarized.length, 0);
});

test('summarizeDate falls back cleanly when AI fails and preserves explicit catch-up', async () => {
    const date = '2026-11-10';
    await ingestSessions(db, {
        date,
        session_id: 'sess-fallback',
        digest: '用户: 排查日常集数据库同步\nAI: 确认云端 SQLite 字段正常，完成备份测试。',
        event_count: 2,
        last_event_at: '2026-11-10T10:00:00Z'
    });
    const summary = await summarizeDate(db, date, {
        callAI: async () => { throw new Error('network error'); }
    });
    assert.equal(summary.skipped, false);
    assert.equal(summary.count, 1);
    assert.ok(Array.from(summary.items[0].title).length <= 10);

    const pendingAfter = await summarizePendingDates(db, { today: '2026-11-17', minDate: '2026-11-01' });
    assert.equal(pendingAfter.length, 0);
});

test('parseTranscriptFile extracts USER_REQUEST and PLANNER_RESPONSE per UTC+8 date while masking secrets', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sync-test-'));
    try {
        const logFile = path.join(tmpDir, 'transcript.jsonl');
        const lines = [
            JSON.stringify({
                step_index: 0,
                source: 'USER_EXPLICIT',
                type: 'USER_INPUT',
                created_at: '2026-11-16T17:00:00Z', // 2026-11-17 01:00 UTC+8
                content: '<USER_REQUEST>\n帮我把 sk-secretkey999888777 去掉并配好快捷指令\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>'
            }),
            JSON.stringify({
                step_index: 1,
                source: 'MODEL',
                type: 'PLANNER_RESPONSE',
                created_at: '2026-11-16T17:01:00Z',
                thinking: 'internal hidden thinking',
                content: '已经帮你处理好了微信和支付宝的快捷指令。'
            }),
            JSON.stringify({
                step_index: 2,
                source: 'SYSTEM',
                type: 'SYSTEM_MESSAGE',
                created_at: '2026-11-16T17:02:00Z',
                content: '<SYSTEM_MESSAGE>daemon ping</SYSTEM_MESSAGE>'
            })
        ];
        fs.writeFileSync(logFile, lines.join('\n'), 'utf-8');
        const sessions = parseTranscriptFile(logFile, 'conv-123', '2026-11-01');
        assert.equal(sessions.length, 1);
        assert.equal(sessions[0].date, '2026-11-17');
        assert.equal(sessions[0].event_count, 2);
        assert.doesNotMatch(sessions[0].digest, /sk-secretkey999888777/);
        assert.doesNotMatch(sessions[0].digest, /internal hidden thinking/);
        assert.doesNotMatch(sessions[0].digest, /daemon ping/);
        assert.match(sessions[0].digest, /用户: 帮我把/);
        assert.match(sessions[0].digest, /AI: 已经帮你处理好了/);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
