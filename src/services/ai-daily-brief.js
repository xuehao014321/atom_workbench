const crypto = require('node:crypto');
const { callDeepSeekBill } = require('./finance-parser');

const AI_CATEGORY = 'AI日报';
const MAX_TITLE_CHARS = 10;
const MAX_ITEMS_PER_DAY = 4;

const SYSTEM_PROMPT = `你是用户的「日常集」AI每日复盘整理助手。你会收到用户某天在本地 AI 编程/工作助手（Antigravity）中的多段对话摘要。
请提取当天真正完成或重点推进的事情，如果当天的事情明显属于不同主题，请拆分成 1 到 4 条独立日程；如果事情不多或属于同一件事，就合并成 1 条。

输出必须是严格 JSON，不要 markdown 代码块，格式如下：
{"items":[{"title":"短标题","note":"详细备注"}]}

硬性规则：
1. title 必须非常简短，严格控制在 10 个字以内（含标点、数字），例如：“微信自动记账调通”、“阿里云部署脚本修复”、“AI每日简报开发”、“期末作业算法调研”。不要加“AI日报：”前缀、不要序号。
2. note 写清晰具体的干货备注（分条用 1. 2. 换行或简洁短句，100～350字以内）：做了什么、改动/产出了什么、遗留什么待办，不要堆砌无关代码和敏感密码。
3. 忽略纯测试寒暄、后台定时心跳、未实际开展的废话；如果当天完全没有实质事项，返回 {"items":[]}。`;

const utc8Date = (base = Date.now()) => new Date(base + 8 * 3600 * 1000).toISOString().slice(0, 10);
const sha256 = value => crypto.createHash('sha256').update(String(value || '')).digest('hex');

const runSql = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ changes: this?.changes || 0, lastID: this?.lastID });
    });
});

const allSql = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
    });
});

/** Mask API keys, bearer tokens, and private key blocks before storage or LLM calls. */
function sanitizeDigest(text) {
    return String(text || '')
        .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, '[REDACTED_KEY]')
        .replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, '[REDACTED_SECRET]')
        .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED_TOKEN]')
        .replace(/(FINANCE_INGEST_TOKEN|DEEPSEEK_API_KEY|PASSWORD|SECRET)\s*[:=]\s*[^\s\n"']+/gi, '$1=[REDACTED]')
        .trim();
}

/** Trim numbering/quotes and strictly cap titles to <= 10 Unicode characters. */
function enforceShortTitle(raw, maxLen = MAX_TITLE_CHARS) {
    const cleaned = String(raw || '')
        .replace(/^(?:AI\s*(?:日报|简报)\s*[:：·\-]\s*)/i, '')
        .replace(/^[\d一二三四五六七八九十]+[.、)\s]+/, '')
        .replace(/[【】「」"'`*_#\r\n]+/g, '')
        .replace(/\s+/g, '')
        .trim();
    const chars = Array.from(cleaned);
    if (!chars.length) return 'AI协作总结';
    return chars.slice(0, maxLen).join('');
}

function buildFallbackItems(rows) {
    const items = [];
    for (const row of rows.slice(0, MAX_ITEMS_PER_DAY)) {
        const lines = String(row.digest || '')
            .split(/\r?\n/)
            .map(l => l.replace(/^(?:用户|AI)\s*[:：]\s*/, '').trim())
            .filter(Boolean);
        if (!lines.length) continue;
        const firstTopic = lines[0].replace(/[，。！？：；,.!?:;]+/g, '');
        items.push({
            title: enforceShortTitle(firstTopic || `AI会话${items.length + 1}`),
            note: lines.slice(0, 6).join('\n').slice(0, 400)
        });
    }
    return items.length ? items : [{ title: 'AI协作总结', note: `共同步 ${rows.length} 段本地 AI 对话记录。` }];
}

function normalizeAiItems(aiResult, rows) {
    let parsed = aiResult;
    if (typeof aiResult === 'string') {
        const stripped = aiResult.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
        try { parsed = JSON.parse(stripped); } catch { parsed = null; }
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        return buildFallbackItems(rows);
    }
    const items = [];
    for (const entry of parsed.items.slice(0, MAX_ITEMS_PER_DAY)) {
        if (!entry || typeof entry !== 'object') continue;
        const note = sanitizeDigest(entry.note || entry.detail || '').slice(0, 1000);
        const title = enforceShortTitle(entry.title || note);
        if (!note && !title) continue;
        items.push({ title, note: note || title });
    }
    return items.length ? items : (parsed.items.length === 0 ? [] : buildFallbackItems(rows));
}

/** Upsert incremental local AI conversation digests into ai_activity_logs. */
async function ingestSessions(db, rawInput) {
    const list = Array.isArray(rawInput) ? rawInput : (rawInput ? [rawInput] : []);
    let accepted = 0;
    let unchanged = 0;
    const touchedDates = new Set();

    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const date = String(raw.date || '').trim();
        const sessionId = String(raw.session_id || raw.sessionId || '').trim().slice(0, 120);
        const digest = sanitizeDigest(raw.digest || '').slice(0, 12000);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !sessionId || !digest) continue;

        const source = String(raw.source || 'antigravity').trim().slice(0, 40) || 'antigravity';
        const eventCount = Math.max(0, Number(raw.event_count || 0) || 0);
        const lastEventAt = String(raw.last_event_at || '').trim().slice(0, 40);
        const contentHash = sha256(`${date}|${sessionId}|${digest}`);

        const existingRows = await allSql(
            db,
            'SELECT content_hash FROM ai_activity_logs WHERE date = ? AND session_id = ?',
            [date, sessionId]
        );
        if (existingRows.length && existingRows[0].content_hash === contentHash) {
            unchanged++;
            continue;
        }
        await runSql(
            db,
            `INSERT INTO ai_activity_logs (date, session_id, source, digest, content_hash, event_count, last_event_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(date, session_id) DO UPDATE SET
               source = excluded.source,
               digest = excluded.digest,
               content_hash = excluded.content_hash,
               event_count = excluded.event_count,
               last_event_at = excluded.last_event_at,
               updated_at = CURRENT_TIMESTAMP`,
            [date, sessionId, source, digest, contentHash, eventCount, lastEventAt]
        );
        accepted++;
        touchedDates.add(date);
    }
    return { accepted, unchanged, dates: [...touchedDates].sort() };
}

/** Summarize one date's activity logs into 1..4 short-titled completed planner_tasks. */
async function summarizeDate(db, date, deps = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
        return { date, skipped: true, reason: 'invalid_date', count: 0 };
    }
    const rows = await allSql(
        db,
        'SELECT * FROM ai_activity_logs WHERE date = ? ORDER BY last_event_at ASC, session_id ASC',
        [date]
    );
    if (!rows.length) {
        return { date, skipped: true, reason: 'no_logs', count: 0 };
    }
    const pending = rows.some(r => r.content_hash !== r.summarized_hash);
    if (!pending && !deps.force) {
        return { date, skipped: true, reason: 'already_summarized', count: 0 };
    }

    const combinedInput = rows.map((r, i) => `【会话${i + 1} ${r.last_event_at || ''}】\n${r.digest}`).join('\n\n').slice(0, 14000);
    let items;
    const isTestEnv = !deps.callAI && (process.env.ATOM_DB_PATH === ':memory:' || process.env.NODE_TEST_CONTEXT);
    if (isTestEnv) {
        items = buildFallbackItems(rows);
    } else {
        try {
            const callAI = deps.callAI || callDeepSeekBill;
            const aiResponse = await callAI(`日期：${date}\n\n${combinedInput}`, {
                systemPrompt: SYSTEM_PROMPT,
                maxTokens: 1200
            });
            items = normalizeAiItems(aiResponse, rows);
        } catch (err) {
            console.warn(`[ai-daily-brief] DeepSeek failed for ${date}, using fallback:`, err.message);
            items = buildFallbackItems(rows);
        }
    }

    const prefixPattern = `ai_brief_${date}_%`;
    // Keep any record the user explicitly moved to the trash; refresh active auto-generated items cleanly.
    await runSql(
        db,
        `DELETE FROM planner_tasks WHERE id LIKE ? AND (deleted_at IS NULL OR deleted_at = '')`,
        [prefixPattern]
    );

    const saved = [];
    for (let i = 0; i < items.length; i++) {
        const id = `ai_brief_${date}_${i + 1}`;
        const item = items[i];
        await runSql(
            db,
            `INSERT INTO planner_tasks (id, title, date, time, start_time, end_time, duration, priority, category, list, detail, note, remind, repeat_type, recurring_id, done, status, skip_reason, skip_type, deleted_at)
             VALUES (?, ?, ?, '', '', '', NULL, 'normal', ?, ?, ?, ?, 0, 'none', NULL, 1, 'done', '', '', NULL)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               date = excluded.date,
               category = excluded.category,
               list = excluded.list,
               detail = excluded.detail,
               note = excluded.note,
               done = 1,
               status = 'done',
               remind = 0,
               deleted_at = NULL`,
            [id, item.title, date, AI_CATEGORY, AI_CATEGORY, item.note, item.note]
        );
        saved.push({ id, date, title: item.title, note: item.note });
    }

    for (const r of rows) {
        await runSql(
            db,
            `UPDATE ai_activity_logs SET summarized_hash = content_hash, summarized_at = CURRENT_TIMESTAMP WHERE date = ? AND session_id = ?`,
            [date, r.session_id]
        );
    }
    return { date, skipped: false, count: saved.length, items: saved };
}

/** Summarize all recent dates that have unsummarized activity logs (past dates by default). */
async function summarizePendingDates(db, deps = {}) {
    const today = deps.today || utc8Date();
    const minDate = deps.minDate || utc8Date(Date.now() - 14 * 86400 * 1000);
    const op = deps.includeToday ? '<=' : '<';
    const rows = await allSql(
        db,
        `SELECT DISTINCT date FROM ai_activity_logs
         WHERE date >= ? AND date ${op} ? AND COALESCE(content_hash, '') != '' AND COALESCE(content_hash, '') != COALESCE(summarized_hash, '')
         ORDER BY date ASC`,
        [minDate, today]
    );
    const targetDates = new Set(rows.map(r => r.date));
    if (Array.isArray(deps.explicitDates)) {
        for (const d of deps.explicitDates) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) targetDates.add(d);
        }
    }
    const results = [];
    for (const date of [...targetDates].sort()) {
        results.push(await summarizeDate(db, date, deps));
    }
    return results;
}

module.exports = {
    AI_CATEGORY,
    MAX_TITLE_CHARS,
    utc8Date,
    sanitizeDigest,
    enforceShortTitle,
    ingestSessions,
    summarizeDate,
    summarizePendingDates
};
