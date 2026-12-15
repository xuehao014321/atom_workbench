#!/usr/bin/env node
/**
 * 增量扫描本机 Antigravity 对话记录（transcript.jsonl），提取干净的用户提问与助手结论，
 * 脱敏后上报至日常集 24 小时云端服务（POST /api/shortcut/ai-sync）。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');

const DEFAULT_BRAIN_DIR = path.join(
    process.env.USERPROFILE || 'C:\\Users\\Administrator',
    '.gemini', 'antigravity', 'brain'
);
const DEFAULT_STATE_DIR = path.join(
    process.env.LOCALAPPDATA || process.env.TEMP || __dirname,
    'atom_workbench_ai_sync'
);
const DEFAULT_ENDPOINT = (
    process.env.ATOM_AI_SYNC_URL ||
    (process.env.ATOM_PUBLIC_URL
        ? `${String(process.env.ATOM_PUBLIC_URL).trim().replace(/\/+$/, '')}/api/shortcut/ai-sync`
        : 'http://localhost:3000/api/shortcut/ai-sync')
);
const MAX_AGE_DAYS = 7;
const MAX_DIGEST_CHARS = 8000;

const utc8Date = ms => new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
const sha256 = v => crypto.createHash('sha256').update(String(v || '')).digest('hex');

function loadEnvToken() {
    const envPath = path.join(__dirname, '..', '.env');
    if (process.env.FINANCE_INGEST_TOKEN) return process.env.FINANCE_INGEST_TOKEN.trim();
    if (!fs.existsSync(envPath)) return '';
    try {
        for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
            const m = line.trim().match(/^FINANCE_INGEST_TOKEN\s*=\s*(.+)$/);
            if (m) return m[1].trim().replace(/^['"](.*)['"]$/, '$1');
        }
    } catch {}
    return '';
}

function sanitizeText(text) {
    return String(text || '')
        .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, '[REDACTED_KEY]')
        .replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, '[REDACTED_SECRET]')
        .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED_TOKEN]')
        .replace(/(FINANCE_INGEST_TOKEN|DEEPSEEK_API_KEY|PASSWORD|SECRET)\s*[:=]\s*[^\s\n"']+/gi, '$1=[REDACTED]')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractUserText(content) {
    const raw = String(content || '');
    const m = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
    const body = m ? m[1] : raw;
    if (!m && /<(?:SYSTEM_MESSAGE|EPHEMERAL_MESSAGE)>/i.test(body)) return '';
    return sanitizeText(body).slice(0, 400);
}

/** Parse one transcript.jsonl file into date-bucketed session digests. */
function parseTranscriptFile(filePath, sessionId, minDate) {
    const byDate = new Map();
    const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
        if (!line || !line.trim()) continue;
        let step;
        try { step = JSON.parse(line); } catch { continue; }
        const ts = Date.parse(step.created_at || '');
        if (!Number.isFinite(ts)) continue;
        const date = utc8Date(ts);
        if (minDate && date < minDate) continue;

        let entryText = '';
        if (step.type === 'USER_INPUT' && step.source === 'USER_EXPLICIT') {
            const msg = extractUserText(step.content);
            if (!msg) continue;
            entryText = `用户: ${msg}`;
        } else if (step.type === 'PLANNER_RESPONSE' && step.content) {
            const reply = sanitizeText(step.content).slice(0, 500);
            if (!reply) continue;
            entryText = `AI: ${reply}`;
        } else {
            continue;
        }

        if (!byDate.has(date)) byDate.set(date, { date, session_id: sessionId, lines: [], event_count: 0, last_event_at: '' });
        const bucket = byDate.get(date);
        bucket.lines.push(entryText);
        bucket.event_count += 1;
        bucket.last_event_at = step.created_at;
    }

    const sessions = [];
    for (const bucket of byDate.values()) {
        // Require at least one explicit user prompt so background monitor noise isn't uploaded.
        if (!bucket.lines.some(l => l.startsWith('用户:'))) continue;
        const digest = bucket.lines.join('\n').slice(0, MAX_DIGEST_CHARS);
        sessions.push({
            date: bucket.date,
            session_id: bucket.session_id,
            source: 'antigravity',
            digest,
            event_count: bucket.event_count,
            last_event_at: bucket.last_event_at
        });
    }
    return sessions;
}

function collectSessions(brainDir, daysBack = MAX_AGE_DAYS) {
    if (!fs.existsSync(brainDir)) return [];
    const cutoffMs = Date.now() - daysBack * 86400 * 1000;
    const minDate = utc8Date(cutoffMs);
    const collected = [];

    for (const entry of fs.readdirSync(brainDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const logPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
        if (!fs.existsSync(logPath)) continue;
        let stat;
        try { stat = fs.statSync(logPath); } catch { continue; }
        if (stat.mtimeMs < cutoffMs) continue;
        collected.push(...parseTranscriptFile(logPath, entry.name, minDate));
    }
    return collected;
}

function postJson(urlStr, token, payload) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlStr);
        const mod = url.protocol === 'https:' ? https : http;
        const data = Buffer.from(JSON.stringify(payload), 'utf-8');
        const req = mod.request({
            hostname: url.hostname,
            port: url.port || (url.protocol === 'https:' ? 443 : 80),
            path: `${url.pathname}${url.search}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': data.length,
                'Authorization': `Bearer ${token}`
            },
            timeout: 30000
        }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    if (res.statusCode >= 400) reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
                    else resolve(parsed);
                } catch {
                    if (res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
                    else resolve({ raw: body });
                }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('Request timed out')));
        req.write(data);
        req.end();
    });
}

function parseCliArgs(argv) {
    const opts = {
        url: process.env.ATOM_AI_SYNC_URL || DEFAULT_ENDPOINT,
        token: loadEnvToken(),
        explicitToken: false,
        brainDir: process.env.ANTIGRAVITY_BRAIN_DIR || DEFAULT_BRAIN_DIR,
        stateFile: path.join(DEFAULT_STATE_DIR, 'state.json'),
        summarizeToday: false,
        forceSummarize: false,
        dryRun: false,
        daemon: false,
        intervalMinutes: 30
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--url' && argv[i + 1]) opts.url = argv[++i];
        else if (a === '--token' && argv[i + 1]) { opts.token = argv[++i]; opts.explicitToken = true; }
        else if (a === '--brain-dir' && argv[i + 1]) opts.brainDir = argv[++i];
        else if (a === '--summarize-today') opts.summarizeToday = true;
        else if (a === '--force') opts.forceSummarize = true;
        else if (a === '--dry-run') opts.dryRun = true;
        else if (a === '--daemon') opts.daemon = true;
        else if (a === '--interval-min' && argv[i + 1]) opts.intervalMinutes = Math.max(5, Number(argv[++i]) || 30);
    }
    return opts;
}

function isProcessAlive(pid) {
    if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; } catch { return false; }
}

async function runSync(opts) {
    const sessions = collectSessions(opts.brainDir, MAX_AGE_DAYS);
    let prevHashes = {};
    if (fs.existsSync(opts.stateFile)) {
        try { prevHashes = JSON.parse(fs.readFileSync(opts.stateFile, 'utf-8')).hashes || {}; } catch {}
    }

    const changed = sessions.filter(s => {
        const key = `${s.date}|${s.session_id}`;
        const h = sha256(s.digest);
        s._hash = h;
        return opts.forceSummarize || prevHashes[key] !== h;
    });

    if (opts.dryRun) {
        return {
            dryRun: true,
            totalFound: sessions.length,
            changedCount: changed.length,
            dates: [...new Set(sessions.map(s => s.date))].sort(),
            sample: changed.slice(0, 2).map(s => ({ date: s.date, session_id: s.session_id, events: s.event_count }))
        };
    }

    if (!changed.length && !opts.summarizeToday && !opts.forceSummarize) {
        return { success: true, skipped: true, reason: 'no_changes', totalFound: sessions.length };
    }

    const activeToken = opts.explicitToken ? opts.token : (loadEnvToken() || opts.token);
    if (!activeToken) {
        throw new Error('未配置 FINANCE_INGEST_TOKEN：请在 .env 中设置或通过 --token 传入');
    }

    const payload = {
        sessions: changed.map(({ _hash, ...rest }) => rest),
        summarize_today: opts.summarizeToday,
        force_summarize: opts.forceSummarize
    };
    const res = await postJson(opts.url, activeToken, payload);

    fs.mkdirSync(path.dirname(opts.stateFile), { recursive: true });
    const nextHashes = { ...prevHashes };
    for (const s of changed) nextHashes[`${s.date}|${s.session_id}`] = s._hash;
    // Prune hashes older than 30 days to keep state tiny.
    const keepMin = utc8Date(Date.now() - 30 * 86400 * 1000);
    for (const k of Object.keys(nextHashes)) {
        if (k.slice(0, 10) < keepMin) delete nextHashes[k];
    }
    fs.writeFileSync(opts.stateFile, JSON.stringify({ updatedAt: new Date().toISOString(), hashes: nextHashes }, null, 2));
    return res;
}

if (require.main === module) {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.daemon) {
        const pidFile = path.join(path.dirname(opts.stateFile), 'daemon.pid');
        fs.mkdirSync(path.dirname(pidFile), { recursive: true });
        if (fs.existsSync(pidFile)) {
            const oldPid = Number(fs.readFileSync(pidFile, 'utf-8').trim());
            if (oldPid !== process.pid && isProcessAlive(oldPid)) {
                console.log(`[ai-sync] daemon already running (pid ${oldPid})`);
                process.exit(0);
            }
        }
        fs.writeFileSync(pidFile, String(process.pid));
        const tick = () => runSync(opts)
            .then(r => console.log(`[ai-sync] ${new Date().toISOString()}`, JSON.stringify(r)))
            .catch(err => console.error(`[ai-sync] ${new Date().toISOString()} error:`, err.message));
        tick();
        setInterval(tick, opts.intervalMinutes * 60 * 1000);
    } else {
        runSync(opts)
            .then(res => console.log(JSON.stringify(res, null, 2)))
            .catch(err => {
                console.error('[ai-sync] failed:', err.message);
                process.exitCode = 1;
            });
    }
}

module.exports = { parseTranscriptFile, collectSessions, sanitizeText, runSync };
