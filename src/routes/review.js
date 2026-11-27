const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const finance = require('../services/finance-store');
const { generateWeeklyReview, listWeeklyReviews } = require('../services/weekly-review');
const { runColdBackup, listBackups } = require('../services/backup');

router.get('/weekly-review', async (req, res) => {
    try {
        const weekStart = typeof req.query.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.week)
            ? req.query.week
            : undefined;
        const weekOffset = Number.isFinite(Number(req.query.offset)) ? Number(req.query.offset) : 0;
        const review = await generateWeeklyReview(db, finance, {
            weekStart,
            weekOffset,
            save: false
        });
        const history = await listWeeklyReviews(db, 8);
        res.json({ success: true, review, history });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/weekly-review/generate', async (req, res) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const weekStart = typeof body.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.week)
            ? body.week
            : undefined;
        const weekOffset = Number.isFinite(Number(body.offset)) ? Number(body.offset) : 0;
        const review = await generateWeeklyReview(db, finance, {
            weekStart,
            weekOffset,
            save: true
        });
        const history = await listWeeklyReviews(db, 8);
        res.json({ success: true, review, history });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

function requireOwner(req, res, next) {
    if (req.user && !req.user.isOwner && !req.user.is_owner) {
        return res.status(403).json({ success: false, error: '仅工作台主人可执行备份管理操作', code: 'FORBIDDEN' });
    }
    next();
}

router.get('/backups', requireOwner, (req, res) => {
    try {
        const backups = listBackups();
        res.json({ success: true, backups });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/backups/run', requireOwner, async (req, res) => {
    try {
        const result = await runColdBackup();
        const backups = listBackups();
        res.json({ success: true, result, backups });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
