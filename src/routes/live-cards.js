'use strict';

const express = require('express');
const liveCards = require('../services/live-cards-store');
const { parseLiveCardSmart } = require('../services/live-cards-parser');

const router = express.Router();

const handle = work => async (req, res) => {
  try {
    res.json(await work(req));
  } catch (error) {
    const status = error.status || (/SQLITE/.test(error.message) ? 500 : 400);
    res.status(status).json({
      success: false,
      error: status === 500 ? '操作失败，请重试' : error.message
    });
  }
};

router.get('/live-cards', handle(() => liveCards.bootstrap()));
router.get('/live-cards/pending-links', handle(async () => ({ success: true, pending_links: await liveCards.listPendingLinks() })));
router.post('/live-cards/pending-links/:id/confirm', handle(req => liveCards.resolvePendingLink(req.params.id, req.body || {})));
router.delete('/live-cards/pending-links/:id', handle(req => liveCards.dismissPendingLink(req.params.id)));

router.post('/live-cards/parse', handle(async req => {
  const body = (req.body && typeof req.body === 'object') ? req.body : { text: req.body };
  const text = [body.title, body.subtitle, body.body, body.text].filter(Boolean).join('\n').trim();
  if (!text) throw Object.assign(new Error('请输入需要识别的短信、通知或订单文本'), { status: 400 });
  const parsed = await parseLiveCardSmart(text, { app: body.app || body.source_app });
  if (!parsed) throw Object.assign(new Error('暂未能从文本中识别出 6 类实时卡片内容'), { status: 400 });
  return { success: true, parsed };
}));

router.post('/live-cards', handle(req => liveCards.ingestInput(req.body)));
router.patch('/live-cards/:id', handle(req => liveCards.updateCard(req.params.id, req.body)));
router.post('/live-cards/:id/complete', handle(req => liveCards.completeCard(req.params.id)));
router.post('/live-cards/:id/reopen', handle(req => liveCards.reopenCard(req.params.id)));
router.post('/live-cards/:id/schedule', handle(req => liveCards.scheduleCard(req.params.id, req.body)));
router.post('/live-cards/:id/refresh', handle(req => liveCards.refreshQueueCard(req.params.id)));
router.delete('/live-cards/:id', handle(req => liveCards.deleteCard(req.params.id)));

router.get('/medicine-plans', handle(async () => ({ success: true, plans: await liveCards.listMedicinePlans() })));
router.post('/medicine-plans', handle(async req => ({ success: true, plan: await liveCards.saveMedicinePlan(req.body) })));
router.patch('/medicine-plans/:id', handle(async req => ({ success: true, plan: await liveCards.saveMedicinePlan({ ...req.body, id: req.params.id }) })));
router.delete('/medicine-plans/:id', handle(req => liveCards.deleteMedicinePlan(req.params.id)));

router.get('/live-brand-links', handle(async () => ({ success: true, links: await liveCards.listBrandLinks() })));
router.post('/live-brand-links', handle(async req => ({ success: true, link: await liveCards.saveBrandLink(req.body) })));
router.delete('/live-brand-links/:id', handle(req => liveCards.deleteBrandLink(req.params.id)));

module.exports = router;
