const express = require('express');
const finance = require('../services/finance-store');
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
module.exports = router;
