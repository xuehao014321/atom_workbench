const express = require('express');
const finance = require('../services/finance-store');
const { prepareNotification } = require('../services/finance-capture');
const { CURRENCIES } = require('../services/finance-parser');
const router = express.Router();
const handle = work => async (req, res) => {
    try { res.json(await work(req)); }
    catch (error) { const status = error.status || (/SQLITE/.test(error.message) ? 500 : 400); res.status(status).json({ error: status === 500 ? '保存失败，请重试' : error.message }); }
};
router.get('/finance/bootstrap', handle(async () => ({ ...(await finance.bootstrap()), shortcut_ready: Boolean(process.env.FINANCE_INGEST_TOKEN) })));
router.post('/finance/preferences', handle(req => finance.savePreferences(req.body)));
router.post('/finance/accounts', handle(req => finance.saveAccount(req.body)));
router.post('/finance/transactions', handle(req => finance.save(req.body)));
router.post('/finance/transactions/reclean', handle(() => finance.recleanTransactions()));
router.delete('/finance/transactions/:id', handle(req => finance.remove(req.params.id)));
router.post('/finance/transactions/:id/merge', handle(req => finance.merge(req.params.id, req.body.target_id)));
router.post('/finance/import/preview', handle(req => finance.preview(req.body)));
router.post('/finance/import/commit', handle(req => finance.ingest(req.body.rows)));
router.get('/finance/email/config', handle(() => finance.email.getConfig()));
router.post('/finance/email/config', handle(req => finance.email.updateConfig(req.body)));
router.get('/finance/email/sync', handle(req => finance.email.syncEmails(req.query)));
router.post('/finance/email/sync', handle(req => finance.email.syncEmails(req.body)));
router.post('/finance/email/unlock', handle(req => finance.email.unlockPendingZip(req.body.password, req.body)));
router.delete('/finance/email/pending/:id', handle(req => finance.email.deletePendingZip(req.params.id)));
router.get('/money_records', handle(() => finance.transactions()));
router.post('/money_records', handle(async req => {
    const existing = req.body.id ? (await finance.transactions()).find(r => r.id === req.body.id) : null;
    return finance.save({ ...req.body, currency: req.body.currency || existing?.currency || 'CNY' });
}));
router.delete(['/money_records/:id', '/money_records'], handle(req => finance.remove(req.params.id || req.query.id || req.body?.id)));
router.get('/finance/notification-logs', handle(req => finance.listNotificationLogs({ limit: req.query.limit, outcome: req.query.outcome, channel: req.query.channel, message_type: req.query.message_type })));
router.delete('/finance/notification-logs', handle(req => finance.clearNotificationLogs({ channel: req.query.channel, message_type: req.query.message_type })));
router.post('/finance/notification-logs/:id/replay', handle(async req => {
    const log = await finance.getNotificationLog(req.params.id);
    if (!log) throw Object.assign(new Error('未找到该通知日志'), { status: 404 });
    let parsed = {};
    try {
        const raw = JSON.parse(log.raw_payload || '{}');
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw;
    } catch (_) {}
    const replayInput = {
        source: 'notification',
        app: parsed.app || log.app || 'Unknown',
        title: parsed.title ?? log.title ?? '',
        subtitle: parsed.subtitle ?? log.subtitle ?? '',
        body: parsed.body ?? log.body ?? '',
        account_id: parsed.account_id || undefined,
        currency: parsed.currency || undefined,
        received_at: (typeof parsed.received_at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(parsed.received_at)) ? parsed.received_at : log.received_at,
        idempotency_key: `replay:${log.id}:${Date.now()}`
    };
    const capture = await prepareNotification(finance, replayInput);
    if (capture.ignored) {
        await finance.logNotificationCapture({
            source: 'notification', app: replayInput.app, title: replayInput.title, subtitle: replayInput.subtitle, body: replayInput.body,
            idempotency_key: replayInput.idempotency_key, raw_payload: replayInput, http_status: 200,
            outcome: 'ignored', reason: `[重放] ${capture.reason}: ${capture.message}`, matched_rule: capture.matched_rule || ''
        });
        return { success: true, ignored: true, reason: capture.reason, message: capture.message };
    }
    const result = await finance.ingest([capture.row]);
    const record = result.results[0].record;
    const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
    const action = result.duplicates ? 'duplicate' : record.status === 'confirmed' ? 'recorded' : record.status === 'pending' ? 'pending' : record.status === 'excluded' ? 'ignored' : 'needs_review';
    const msg = `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`.trim();
    await finance.logNotificationCapture({
        source: 'notification', app: replayInput.app, title: replayInput.title, subtitle: replayInput.subtitle, body: replayInput.body,
        idempotency_key: replayInput.idempotency_key, raw_payload: replayInput, http_status: 200,
        outcome: action, reason: `[重放] ${(record.warnings || []).join('；') || prefix}`,
        parse_method: record.parse_method || '', matched_rule: capture.matched_rule || '', record_id: record.id || '',
        extracted_json: { amount: record.amount, currency: record.currency, flow: record.flow, merchant: record.merchant, category: record.category, status: record.status, warnings: record.warnings || [], replay_of: log.id }
    });
    return { success: true, action, record, duplicate: Boolean(result.duplicates), message: msg };
}));
module.exports = router;
