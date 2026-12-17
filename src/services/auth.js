const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3').verbose();
const { rawDb, initDb } = require('../config/db');
const { createFinanceService } = require('./finance');
const { createPlannerService } = require('./planner');
const { createLiveCardsService } = require('./live-cards');
const { defaultFinance } = require('./finance-store');
const { defaultPlanner } = require('./planner-store');
const { defaultLiveCards } = require('./live-cards-store');

const SESSION_DURATION_MS = 90 * 86400 * 1000;
const USER_DB_DIR = process.env.ATOM_USER_DB_DIR || path.join(__dirname, '..', '..', 'data', 'users');

const fail = (message, status = 400, code = 'BAD_REQUEST') => {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    return err;
};

const runSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ changes: this.changes, lastID: this.lastID });
    });
});

const getSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row || null);
    });
});

const allSql = (targetDb, sql, params = []) => new Promise((resolve, reject) => {
    targetDb.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
    });
});

const authReady = (async () => {
    await runSql(rawDb, `CREATE TABLE IF NOT EXISTS auth_users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT,
        password_hash TEXT NOT NULL,
        is_owner INTEGER DEFAULT 0,
        calendar_token TEXT UNIQUE NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    await runSql(rawDb, `CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    await runSql(rawDb, `CREATE TABLE IF NOT EXISTS auth_meta (
        key TEXT PRIMARY KEY,
        value TEXT
    )`);

    const defaultInvite = (process.env.ATOM_INVITE_CODE || 'ATOM-8888').trim();
    await runSql(rawDb, `INSERT OR IGNORE INTO auth_meta (key, value) VALUES ('invite_code', ?)`, [defaultInvite]);
})();

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(String(password), salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function normalizeUsername(username) {
    return String(username || '').trim().toLowerCase();
}

function sanitizeUser(row) {
    if (!row) return null;
    return {
        id: row.id,
        username: row.username,
        displayName: row.display_name || row.username,
        display_name: row.display_name || row.username,
        is_owner: Number(row.is_owner) === 1 ? 1 : 0,
        isOwner: Number(row.is_owner) === 1,
        calendar_token: row.calendar_token,
        calendarToken: row.calendar_token,
        created_at: row.created_at,
        createdAt: row.created_at
    };
}

// Memory pool for sub-tenant SQLite databases
const userContextCache = new Map();

async function getUserContext(user) {
    if (!user) throw fail('未提供有效用户信息', 401, 'UNAUTHORIZED');
    await authReady;

    if (Number(user.is_owner) === 1 || user.isOwner === true) {
        await defaultFinance.ready;
        await defaultLiveCards.ready;
        return {
            user,
            db: rawDb,
            finance: defaultFinance,
            planner: defaultPlanner,
            liveCards: defaultLiveCards
        };
    }

    const cached = userContextCache.get(user.id);
    if (cached) {
        cached.user = user;
        await cached.finance.ready;
        await cached.liveCards.ready;
        return cached;
    }

    const isMemory = process.env.ATOM_DB_PATH === ':memory:';
    let targetPath = ':memory:';
    if (!isMemory) {
        fs.mkdirSync(USER_DB_DIR, { recursive: true });
        const safeId = String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_');
        targetPath = path.join(USER_DB_DIR, `user_${safeId}.sqlite`);
    }

    const userDb = await new Promise((resolve, reject) => {
        const instance = new sqlite3.Database(targetPath, (err) => {
            if (err) reject(err);
            else resolve(instance);
        });
    });

    initDb(userDb);
    const userFinance = createFinanceService(userDb);
    const userPlanner = createPlannerService(userDb);
    const userLiveCards = createLiveCardsService(userDb);
    await userFinance.ready;
    await userLiveCards.ready;

    const ctx = {
        user,
        db: userDb,
        finance: userFinance,
        planner: userPlanner,
        liveCards: userLiveCards,
        dbPath: targetPath
    };
    userContextCache.set(user.id, ctx);
    return ctx;
}

async function createSessionForUser(userId) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = Date.now() + SESSION_DURATION_MS;
    await runSql(rawDb, `INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`, [
        tokenHash,
        userId,
        expiresAt
    ]);
    return { token: rawToken, expiresAt };
}

async function getSystemStatus() {
    await authReady;
    const row = await getSql(rawDb, `SELECT COUNT(*) as count FROM auth_users`);
    const userCount = row ? Number(row.count) : 0;
    return {
        initialized: userCount > 0,
        userCount
    };
}

async function getStoredInviteCode() {
    await authReady;
    const row = await getSql(rawDb, `SELECT value FROM auth_meta WHERE key = 'invite_code'`);
    return row ? String(row.value || '').trim() : (process.env.ATOM_INVITE_CODE || 'ATOM-8888').trim();
}

async function register({ username, password, displayName, inviteCode } = {}) {
    await authReady;
    const cleanUsername = normalizeUsername(username);
    if (!cleanUsername || cleanUsername.length < 2 || cleanUsername.length > 32) {
        throw fail('用户名长度需在 2 到 32 个字符之间', 400);
    }
    const rawPass = String(password || '');
    if (rawPass.length < 6) {
        throw fail('密码长度至少需要 6 位', 400);
    }

    const { userCount } = await getSystemStatus();
    const isFirstUser = userCount === 0;

    if (!isFirstUser) {
        const expectedCode = await getStoredInviteCode();
        const providedCode = String(inviteCode || '').trim();
        if (!providedCode || providedCode !== expectedCode) {
            throw fail('邀请码无效，请联系工作台主人获取', 403, 'INVALID_INVITE_CODE');
        }
    }

    const existing = await getSql(rawDb, `SELECT id FROM auth_users WHERE username = ?`, [cleanUsername]);
    if (existing) {
        throw fail('该用户名已被注册，请换一个', 409, 'USERNAME_TAKEN');
    }

    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const cleanDisplayName = String(displayName || username || '').trim().slice(0, 40) || cleanUsername;
    const passwordHash = hashPassword(rawPass);
    const isOwner = isFirstUser ? 1 : 0;
    const calendarToken = crypto.randomBytes(32).toString('hex');

    await runSql(
        rawDb,
        `INSERT INTO auth_users (id, username, display_name, password_hash, is_owner, calendar_token) VALUES (?, ?, ?, ?, ?, ?)`,
        [id, cleanUsername, cleanDisplayName, passwordHash, isOwner, calendarToken]
    );

    const userRow = await getSql(rawDb, `SELECT * FROM auth_users WHERE id = ?`, [id]);
    const user = sanitizeUser(userRow);
    const { token, expiresAt } = await createSessionForUser(id);

    // Ensure user database is initialized right away
    await getUserContext(user);

    return { user, token, expiresAt };
}

async function login({ username, password } = {}) {
    await authReady;
    const cleanUsername = normalizeUsername(username);
    const rawPass = String(password || '');
    if (!cleanUsername || !rawPass) {
        throw fail('请输入用户名和密码', 400);
    }

    const userRow = await getSql(rawDb, `SELECT * FROM auth_users WHERE username = ?`, [cleanUsername]);
    if (!userRow || !verifyPassword(rawPass, userRow.password_hash)) {
        throw fail('用户名或密码错误', 401, 'INVALID_CREDENTIALS');
    }

    const user = sanitizeUser(userRow);
    const { token, expiresAt } = await createSessionForUser(user.id);
    await getUserContext(user);

    return { user, token, expiresAt };
}

async function authenticateToken(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return null;
    await authReady;
    const tokenHash = hashToken(rawToken.trim());
    const session = await getSql(rawDb, `SELECT * FROM auth_sessions WHERE token_hash = ?`, [tokenHash]);
    if (!session) return null;

    if (Number(session.expires_at) <= Date.now()) {
        await runSql(rawDb, `DELETE FROM auth_sessions WHERE token_hash = ?`, [tokenHash]);
        return null;
    }

    const userRow = await getSql(rawDb, `SELECT * FROM auth_users WHERE id = ?`, [session.user_id]);
    if (!userRow) {
        await runSql(rawDb, `DELETE FROM auth_sessions WHERE token_hash = ?`, [tokenHash]);
        return null;
    }

    return sanitizeUser(userRow);
}

async function authenticateCalendarToken(calToken) {
    if (!calToken || typeof calToken !== 'string') return null;
    await authReady;
    const userRow = await getSql(rawDb, `SELECT * FROM auth_users WHERE calendar_token = ?`, [calToken.trim()]);
    return sanitizeUser(userRow);
}

async function logout(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return { success: true };
    await authReady;
    const tokenHash = hashToken(rawToken.trim());
    await runSql(rawDb, `DELETE FROM auth_sessions WHERE token_hash = ?`, [tokenHash]);
    return { success: true };
}

function assertOwner(requestingUser) {
    if (!requestingUser || (Number(requestingUser.is_owner) !== 1 && requestingUser.isOwner !== true)) {
        throw fail('仅工作台主人可执行此操作', 403, 'FORBIDDEN');
    }
}

async function getInviteCode(requestingUser) {
    assertOwner(requestingUser);
    return getStoredInviteCode();
}

async function setInviteCode(requestingUser, newCode) {
    assertOwner(requestingUser);
    const clean = String(newCode || '').trim();
    if (clean.length < 3 || clean.length > 64) {
        throw fail('邀请码长度需在 3 到 64 个字符之间', 400);
    }
    await authReady;
    await runSql(rawDb, `INSERT INTO auth_meta (key, value) VALUES ('invite_code', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [clean]);
    return { inviteCode: clean };
}

async function listUsers(requestingUser) {
    assertOwner(requestingUser);
    await authReady;
    const rows = await allSql(rawDb, `SELECT id, username, display_name, is_owner, calendar_token, created_at FROM auth_users ORDER BY is_owner DESC, created_at ASC`);
    return rows.map(sanitizeUser);
}

async function deleteUser(requestingUser, targetUserId) {
    assertOwner(requestingUser);
    await authReady;
    if (!targetUserId) throw fail('请指定要删除的用户 ID', 400);
    if (String(requestingUser.id) === String(targetUserId)) {
        throw fail('不能删除自己的主人账号', 400);
    }

    const target = await getSql(rawDb, `SELECT * FROM auth_users WHERE id = ?`, [targetUserId]);
    if (!target) throw fail('目标用户不存在', 404);
    if (Number(target.is_owner) === 1) throw fail('不能删除工作台主人账号', 400);

    await runSql(rawDb, `DELETE FROM auth_sessions WHERE user_id = ?`, [targetUserId]);
    await runSql(rawDb, `DELETE FROM auth_users WHERE id = ?`, [targetUserId]);

    const cached = userContextCache.get(targetUserId);
    if (cached) {
        userContextCache.delete(targetUserId);
        await new Promise((resolve) => cached.db.close(() => resolve()));
    }

    return { success: true, deletedId: targetUserId };
}

async function changePassword(user, oldPassword, newPassword, currentRawToken = null) {
    if (!user || !user.id) throw fail('未登录', 401);
    await authReady;
    const rawOld = String(oldPassword || '');
    const rawNew = String(newPassword || '');
    if (rawNew.length < 6) {
        throw fail('新密码长度至少需要 6 位', 400);
    }

    const userRow = await getSql(rawDb, `SELECT * FROM auth_users WHERE id = ?`, [user.id]);
    if (!userRow || !verifyPassword(rawOld, userRow.password_hash)) {
        throw fail('原密码验证失败', 400);
    }

    const newHash = hashPassword(rawNew);
    await runSql(rawDb, `UPDATE auth_users SET password_hash = ? WHERE id = ?`, [newHash, user.id]);

    if (currentRawToken) {
        const currentHash = hashToken(currentRawToken.trim());
        await runSql(rawDb, `DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?`, [user.id, currentHash]);
    } else {
        await runSql(rawDb, `DELETE FROM auth_sessions WHERE user_id = ?`, [user.id]);
    }

    return { success: true };
}

async function getAllTenantContexts() {
    await authReady;
    const rows = await allSql(rawDb, `SELECT * FROM auth_users ORDER BY is_owner DESC, created_at ASC`);
    if (!rows || rows.length === 0) {
        await defaultFinance.ready;
        await defaultLiveCards.ready;
        return [{
            user: { id: 'default-owner', username: 'owner', displayName: 'owner', isOwner: true, is_owner: 1 },
            db: rawDb,
            finance: defaultFinance,
            planner: defaultPlanner,
            liveCards: defaultLiveCards
        }];
    }
    const contexts = [];
    for (const row of rows) {
        try {
            const ctx = await getUserContext(sanitizeUser(row));
            contexts.push(ctx);
        } catch (err) {
            console.warn(`[auth] Failed to resolve context for user ${row.username}:`, err.message);
        }
    }
    return contexts;
}

async function closeAllUserDbs() {
    const entries = Array.from(userContextCache.values());
    userContextCache.clear();
    for (const ctx of entries) {
        if (ctx.db && ctx.db !== rawDb) {
            await new Promise((resolve) => ctx.db.close(() => resolve()));
        }
    }
}

module.exports = {
    authReady,
    getUserContext,
    getAllTenantContexts,
    getSystemStatus,
    register,
    login,
    authenticateToken,
    authenticateCalendarToken,
    logout,
    getInviteCode,
    setInviteCode,
    listUsers,
    deleteUser,
    changePassword,
    closeAllUserDbs
};
