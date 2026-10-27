const express = require('express');
const { dbContext } = require('../config/db');
const authService = require('../services/auth');

const router = express.Router();
const COOKIE_MAX_AGE = 90 * 86400;

function parseCookies(cookieHeader = '') {
    const out = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return out;
    cookieHeader.split(';').forEach((pair) => {
        const idx = pair.indexOf('=');
        if (idx === -1) return;
        const key = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        try {
            out[key] = decodeURIComponent(val);
        } catch {
            out[key] = val;
        }
    });
    return out;
}

function extractToken(req) {
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
        const bearerToken = authHeader.slice(7).trim();
        if (bearerToken) return bearerToken;
    }

    const customHeader = req.headers['x-atom-token'];
    if (typeof customHeader === 'string' && customHeader.trim()) {
        return customHeader.trim();
    }

    const cookies = parseCookies(req.headers.cookie);
    if (cookies.atom_session) {
        return cookies.atom_session;
    }

    return null;
}

function setSessionCookie(res, token) {
    res.setHeader(
        'Set-Cookie',
        `atom_session=${encodeURIComponent(token)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax`
    );
}

function clearSessionCookie(res) {
    res.setHeader(
        'Set-Cookie',
        'atom_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'
    );
}

function formatUserPayload(user, inviteCode) {
    if (!user) return null;
    const isOwner = Boolean(user.is_owner || user.isOwner);
    const payload = {
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.display_name || user.username,
        isOwner,
        calendarToken: user.calendarToken || user.calendar_token
    };
    if (isOwner && inviteCode !== undefined) {
        payload.inviteCode = inviteCode;
    }
    return payload;
}

const handle = (work) => async (req, res) => {
    try {
        await work(req, res);
    } catch (err) {
        const status = err.status || 400;
        res.status(status).json({
            error: err.message || '操作失败',
            code: err.code || (status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : 'BAD_REQUEST')
        });
    }
};

router.get('/me', handle(async (req, res) => {
    const status = await authService.getSystemStatus();
    const token = extractToken(req);
    const user = token ? await authService.authenticateToken(token) : null;
    let inviteCode;
    if (user && (user.is_owner || user.isOwner)) {
        inviteCode = await authService.getInviteCode(user);
    }
    res.json({
        initialized: status.initialized,
        userCount: status.userCount,
        authenticated: Boolean(user),
        user: formatUserPayload(user, inviteCode)
    });
}));

router.post('/register', handle(async (req, res) => {
    const { username, password, displayName, display_name, inviteCode, invite_code } = req.body || {};
    const result = await authService.register({
        username,
        password,
        displayName: displayName || display_name,
        inviteCode: inviteCode ?? invite_code
    });
    setSessionCookie(res, result.token);
    let currentInviteCode;
    if (result.user.is_owner) {
        currentInviteCode = await authService.getInviteCode(result.user);
    }
    res.json({
        success: true,
        token: result.token,
        expiresAt: result.expiresAt,
        user: formatUserPayload(result.user, currentInviteCode)
    });
}));

router.post('/login', handle(async (req, res) => {
    const { username, password } = req.body || {};
    const result = await authService.login({ username, password });
    setSessionCookie(res, result.token);
    let currentInviteCode;
    if (result.user.is_owner) {
        currentInviteCode = await authService.getInviteCode(result.user);
    }
    res.json({
        success: true,
        token: result.token,
        expiresAt: result.expiresAt,
        user: formatUserPayload(result.user, currentInviteCode)
    });
}));

router.post('/logout', handle(async (req, res) => {
    const token = extractToken(req);
    if (token) {
        await authService.logout(token);
    }
    clearSessionCookie(res);
    res.json({ success: true });
}));

async function requireUser(req) {
    if (req.user) return req.user;
    const token = extractToken(req);
    const user = token ? await authService.authenticateToken(token) : null;
    if (!user) {
        const err = new Error('未登录或登录已过期，请先验证身份');
        err.status = 401;
        err.code = 'UNAUTHORIZED';
        throw err;
    }
    req.user = user;
    return user;
}

router.post('/invite-code', handle(async (req, res) => {
    const user = await requireUser(req);
    const newCode = req.body?.inviteCode ?? req.body?.invite_code ?? req.body?.code;
    const result = await authService.setInviteCode(user, newCode);
    res.json({ success: true, inviteCode: result.inviteCode });
}));

router.get('/users', handle(async (req, res) => {
    const user = await requireUser(req);
    const users = await authService.listUsers(user);
    res.json({
        users: users.map(u => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName,
            isOwner: u.isOwner,
            createdAt: u.createdAt
        }))
    });
}));

router.delete('/users/:id', handle(async (req, res) => {
    const user = await requireUser(req);
    const result = await authService.deleteUser(user, req.params.id);
    res.json(result);
}));

router.post('/password', handle(async (req, res) => {
    const user = await requireUser(req);
    const token = extractToken(req);
    const { oldPassword, newPassword, old_password, new_password } = req.body || {};
    await authService.changePassword(
        user,
        oldPassword ?? old_password,
        newPassword ?? new_password,
        token
    );
    res.json({ success: true });
}));

async function authMiddleware(req, res, next) {
    try {
        if (req.path.startsWith('/auth') || req.path.startsWith('/shortcut') || req.path.startsWith('/fitness')) {
            return next();
        }

        if (req.path === '/calendar.ics' && req.query && req.query.token) {
            const calUser = await authService.authenticateCalendarToken(String(req.query.token));
            if (calUser) {
                const context = await authService.getUserContext(calUser);
                req.user = calUser;
                return dbContext.run(context, () => next());
            }
        }

        const token = extractToken(req);
        const user = token ? await authService.authenticateToken(token) : null;
        if (!user) {
            return res.status(401).json({
                error: '未登录或登录已过期，请先验证身份',
                code: 'UNAUTHORIZED'
            });
        }

        const context = await authService.getUserContext(user);
        req.user = user;
        return dbContext.run(context, () => next());
    } catch (err) {
        console.error('Auth middleware error:', err);
        return res.status(500).json({ error: '身份认证服务异常', code: 'AUTH_ERROR' });
    }
}

module.exports = {
    router,
    authMiddleware,
    extractToken
};
