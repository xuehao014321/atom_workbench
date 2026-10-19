const express = require('express');
const planner = require('../services/planner-store');
const router = express.Router();
const handle = work => async (req, res) => {
  try { res.json(await work(req)); }
  catch (error) { const status = error.status || (/SQLITE/.test(error.message) ? 500 : 400); res.status(status).json({ error: status === 500 ? '日程未保存，请重试' : error.message }); }
};
router.post('/planner/preview', handle(req => planner.preview(req.body.task || req.body)));
router.post('/planner/series', handle(req => planner.create(req.body.task, req.body.request_id)));
module.exports = router;
