const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const finance = require('../services/finance-store');
const { CURRENCIES } = require('../services/finance-parser');
const { prepareNotification } = require('../services/finance-capture');
function createShortcutRouter(financeService = finance, dependencies = {}) {
const router = express.Router();

router.post('/bill', async (req, res) => {
    const expected = String(process.env.FINANCE_INGEST_TOKEN || '').trim();
    if (!expected) return res.status(503).json({ error: '请先在服务器设置 FINANCE_INGEST_TOKEN，再接入手机快捷指令' });
    const supplied = String(req.get('Authorization') || '').trim().replace(/^Bearer[:\s]+/i, '').trim();
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: '设备凭证无效' });
    try {
        const input = { ...(req.body || {}), source: req.body?.source || 'shortcut', idempotency_key: req.get('Idempotency-Key') || req.body?.idempotency_key };
        let row;
        if (input.source === 'notification') {
            const capture = await prepareNotification(financeService, input, dependencies);
            if (capture.ignored) return res.json({ success: true, ...capture, record: null, duplicate: false });
            row = capture.row;
        }
        else if (input.text) row = (await financeService.preview(input)).rows[0];
        else {
            row = { ...input };
            const warnings = [];
            if (!row.currency) warnings.push('币种未提供，请核对');
            if (!row.merchant) warnings.push('交易对象未提供');
            row.status = warnings.length ? 'needs_review' : row.status || 'confirmed';
            row.warnings = warnings;
        }
        row.idempotency_key = input.idempotency_key;
        const result = await financeService.ingest([row]);
        const record = result.results[0].record;
        const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
        const action = result.duplicates ? 'duplicate' : record.status === 'confirmed' ? 'recorded' : record.status === 'pending' ? 'pending' : record.status === 'excluded' ? 'ignored' : 'needs_review';
        res.json({ success: true, action, parser: record.parse_method || undefined, message: `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`, record, duplicate: Boolean(result.duplicates) });
    } catch (error) { res.status(error.status || 400).json({ success: false, error: error.message }); }
});
return router;
}
module.exports = createShortcutRouter();
module.exports.createShortcutRouter = createShortcutRouter;
