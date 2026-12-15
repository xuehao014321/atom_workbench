const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { executePush } = require('../services/notifier');

// Test Push Endpoint
router.post('/test_push', async (req, res) => {
    let webhook = req.body.webhook;
    if (!webhook || !webhook.trim()) {
        const row = await new Promise(r => db.get('SELECT push_webhook FROM settings ORDER BY id DESC LIMIT 1', (err, row) => r(row)));
        webhook = row?.push_webhook;
    }
    if (!webhook || !webhook.trim()) {
        return res.status(400).json({ error: '请先输入 Bark 推送链接或设备 Key' });
    }
    const publicUrl = String(process.env.ATOM_PUBLIC_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
    const result = await executePush(
        webhook.trim(),
        '🎉 日常集提醒测试成功',
        '你的设备已成功连接！待办截止日与日程将在提前 15 分钟自动弹窗提醒。',
        publicUrl
    );
    res.json(result);
});

module.exports = router;
