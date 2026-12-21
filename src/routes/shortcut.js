const { disposition } = require('../services/live-card-policy');
const { parseSupplementalFragment } = require('../services/live-card-fusion');

function ignoredFreeOrder() {
  return { success: true, mode: 'ignored', action: 'ignored', ignored: true,
    message: '零元订单未记入账本', record: null };
}

function isInactivePage(text, amount) {
  const state = disposition(text);
  return state && (!Number(amount) && !hasPaymentEvidence(text));
}

const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const finance = require('../services/finance-store');
const liveCardsStore = require('../services/live-cards-store');
const { createLiveCardsService, buildLiveDeck } = require('../services/live-cards');
const { parseLiveCardText, parseLiveCardSmart, normalizeAiCard, mergeLocalAndAiCard, isZeroYuanPayment, isCodeLikeAmount, hasPaymentEvidence } = require('../services/live-cards-parser');

function resolveVisionAndLocalCard(row, ocrText, { app, fallback_date } = {}) {
  const visionCard = row?.live_card
    ? normalizeAiCard(row.live_card, ocrText, { app, fallback_date })
    : null;
  const localCard = ocrText
    ? parseLiveCardText(ocrText, { app, fallback_date })
    : null;
  if (visionCard && localCard && visionCard.kind === localCard.kind) {
    return mergeLocalAndAiCard(localCard, visionCard, {
      preferAiDate: Boolean(row?.live_card?.event_date || row?.live_card?.details?.event_date),
      preferAiFields: true
    });
  }
  return visionCard || localCard;
}

// Treat a clearly labelled partial screenshot as a card update even if Vision
// returned a price or no full card. Never retry a failed link as a payment.
async function captureSupplement(svc, text, raw, source) {
  if (!text || Number(raw.amount) || hasPaymentEvidence(text) || parseLiveCardText(text, {app:raw.app})) return null;
  const fragment = parseSupplementalFragment(text,{app:raw.app});
  if(!fragment) return null;
  try {
    const result=await svc.ingestInput({text,source,app:raw.app,preparsed_card:fragment},{no_ai:true});
    return {...result,mode:'live_card'};
  } catch(error) {
    if (!String(error.message).includes('暂未找到可关联')) throw error;
    return {success:true,mode:'ignored',action:'ignored',ignored:true,card:null,message:error.message};
  }
}

function shouldBlockBillForLiveCard(row, card, rawText = '') {
  if (!card) return false;
  if (row?.page_type === 'live_card' || row?.page_type === 'ignore') return true;
  if (row?.status === 'excluded' || row?.amount == null || row?.amount === '') return true;
  const text = String(rawText || row?.raw_text || '').trim();
  if (isZeroYuanPayment(text)) return true;
  if (!hasPaymentEvidence(text, card)) return true;
  const hasExplicitSettlement = /(?:实付|实付款|实际支付|支付成功|付款成功|已支付|扣款成功)[：:\s]*(?:[¥￥]|CNY|RMB|RM|SGD|USD|\$)?\s*[1-9]/i.test(text);
  if (isCodeLikeAmount(row?.amount, card) && !hasExplicitSettlement) return true;
  return false;
}
const { CURRENCIES, hash, parseBillText, isTestEnv } = require('../services/finance-parser');
const { prepareNotification } = require('../services/finance-capture');
const { ingestSessions, summarizePendingDates } = require('../services/ai-daily-brief');

function repairBrokenJson(raw) {
  if (typeof raw !== 'string') return raw;
  let out = '', inStr = false, esc = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (esc) { out += ch; esc = false; continue; }
    if (inStr) {
      if (ch === '\\') { out += ch; esc = true; }
      else if (ch === '"') { out += ch; inStr = false; }
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

function createShortcutRouter(financeService = finance, dependencies = {}) {
  const router = express.Router();
  let cachedLiveSvc = null;
  const getLiveSvc = () => {
    if (dependencies.liveCards) return dependencies.liveCards;
    if (dependencies.widgetDb) {
      if (!cachedLiveSvc) cachedLiveSvc = createLiveCardsService(dependencies.widgetDb);
      return cachedLiveSvc;
    }
    return liveCardsStore;
  };
  const dbP = targetDb => ({
    all: (sql, params = []) => new Promise((res, rej) => targetDb.all(sql, params, (e, rows) => (e ? rej(e) : res(rows || [])))),
    get: (sql, params = []) => new Promise((res, rej) => targetDb.get(sql, params, (e, row) => (e ? rej(e) : res(row || null)))),
    run: (sql, params = []) => new Promise((res, rej) => targetDb.run(sql, params, function (e) { e ? rej(e) : res({ changes: this.changes, lastID: this.lastID }); }))
  });

  function isValidIngestToken(req) {
    const expected = String(process.env.FINANCE_INGEST_TOKEN || '').trim();
    const supplied = String(req.get('Authorization') || req.query.token || req.body?.token || req.get('x-token') || '').trim().replace(/^Bearer[:\s]+/i, '').trim();
    if (!expected || !supplied) return false;
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  function requireIngestToken(req, res) {
    if (!String(process.env.FINANCE_INGEST_TOKEN || '').trim()) { res.status(503).json({ success: false, error: '服务端未配置 FINANCE_INGEST_TOKEN，请先在 .env 中设置凭证', message: '❌ 服务端未配置 FINANCE_INGEST_TOKEN，请先在 .env 中设置凭证' }); return false; }
    if (!isValidIngestToken(req)) { res.status(401).json({ success: false, error: '设备凭证无效', message: '❌ 设备凭证无效，请检查快捷指令里的 Authorization' }); return false; }
    return true;
  }

  router.use(express.raw({ type: ['image/*'], limit: '15mb' }));
  router.use(express.text({ type: ['text/*', 'application/octet-stream'], limit: '2mb' }));
  router.use((req, _res, next) => {
    if (Buffer.isBuffer(req.body) && req.is('image/*')) {
      const mimeType = String(req.get('content-type') || 'image/jpeg').split(';')[0].trim();
      const b64 = req.body.toString('base64');
      req.body = { source: 'ocr', imageBase64: b64, mimeType };
      req.rawBodyText = `[BINARY_IMAGE ${mimeType} ${b64.length} b64 chars]`;
    } else if (typeof req.body === 'string') {
      req.rawBodyText = req.body;
      const trimmed = req.body.trim().replace(/^\uFEFF/, '');
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { req.body = JSON.parse(trimmed); } catch (_) {
          try {
            const parsed = JSON.parse(repairBrokenJson(trimmed));
            if (parsed && typeof parsed === 'object') { req.body = parsed; req.jsonRepaired = true; }
          } catch (e2) {
            if (trimmed.startsWith('{')) req.jsonParseError = e2.message || 'Invalid JSON';
          }
        }
      } else if (trimmed.length > 0) {
        req.body = { source: 'ocr', text: trimmed };
      }
    }
    next();
  });

  function normalizeShortcutDate(rawDate) {
    const todayUtc8 = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (!rawDate) return todayUtc8();
    const s = String(rawDate).trim().replace(/\s+at\s+/i, ' '), ymd = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    const parsed = new Date(s);
    return Number.isNaN(parsed.getTime()) ? todayUtc8() : new Date(parsed.getTime() + 8 * 3600000).toISOString().slice(0, 10);
  }

  const safeLogPayload = raw => {
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return safeLogPayload(parsed);
      } catch (_) {}
      return raw.replace(/(["']?(?:image|imageBase64|screenshot)["']?\s*:\s*["'])[^"']*(["'])/gi, '$1[IMAGE_BASE64 omitted]$2');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const clone = { ...raw };
    for (const k of ['image', 'imageBase64', 'screenshot']) {
      if (clone[k]) clone[k] = `[IMAGE_BASE64 omitted: ${String(clone[k]).length} chars]`;
    }
    return clone;
  };

  router.post('/bill', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    const t0 = performance.now();
    const captureLog = async details => { try { await financeService.logNotificationCapture?.(details); } catch (_) {} };
    if (req.jsonParseError) {
      await captureLog({
        source: 'notification',
        raw_payload: req.rawBodyText || '',
        http_status: 400,
        outcome: 'error',
        reason: `JSON 格式解析失败（可能含未转义换行或引号）: ${req.jsonParseError}`
      });
      return res.status(400).json({ success: false, error: 'JSON 格式解析失败，请改用快捷指令「词典」发送请求', message: '❌ 请求格式解析失败，请改用快捷指令「词典」或直接传截图文件' });
    }
    const rawBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
    const hasImage = Boolean(rawBody.imageBase64 || rawBody.image || rawBody.screenshot);
    const inferredSource = (typeof rawBody.source === 'string' ? rawBody.source.trim() : '') || (hasImage ? 'ocr' : (rawBody.app && !rawBody.text && (rawBody.body !== undefined || rawBody.title !== undefined)) ? 'notification' : 'shortcut');
    const rawLogSnapshot = safeLogPayload(req.rawBodyText || rawBody);
    try {
      const input = { ...rawBody, source: inferredSource, idempotency_key: req.get('Idempotency-Key') || rawBody.idempotency_key };
      let accountFallbackNote = '';
      if (input.account_id != null) {
        const accId = String(input.account_id).trim();
        if (!accId || /工作台复制|对应账户|账户ID|account_id/i.test(accId)) {
          input.account_id = null;
          if (accId) accountFallbackNote = '忽略占位符账户ID';
        } else if (typeof financeService.get === 'function') {
          const accRow = await financeService.get('SELECT id FROM finance_accounts WHERE id = ?', [accId]);
          if (!accRow) {
            input.account_id = null;
            accountFallbackNote = '忽略无效账户ID，已改用默认无账户';
          } else {
            input.account_id = accId;
          }
        }
      }
      const hasInputImage = Boolean(input.imageBase64 || input.image || input.screenshot);
      if (input.source === 'ocr' && !String(input.text || '').trim() && !hasInputImage) {
        throw Object.assign(new Error('未收到截图或识别文字，请检查快捷指令是否已授权屏幕截图/文字提取'), { status: 400 });
      }
      const wantsAsync = req.query?.async === '1' || req.query?.async === 'true' || rawBody.async === true || rawBody.fast === true;
      const fallbackDate = normalizeShortcutDate(input.date || input.received_at);
      const respondLiveCard = async (cardRes, { matchedRule = '', capture = null, bodyText = '', aiEnriching = false } = {}) => {
        const elapsed_ms = Math.round(performance.now() - t0);
        await captureLog({
          source: input.source,
          app: input.app || cardRes.card?.source_app,
          title: input.title,
          subtitle: input.subtitle,
          body: bodyText,
          idempotency_key: input.idempotency_key,
          raw_payload: rawLogSnapshot,
          http_status: 200,
          outcome: 'live_card',
          reason: cardRes.message,
          ...(matchedRule ? { matched_rule: matchedRule } : {}),
          record_id: cardRes.card?.id || '',
          extracted_json: {
            mode: 'live_card',
            kind: cardRes.card?.kind,
            primary_code: cardRes.card?.primary_code,
            elapsed_ms
          }
        });
        return {
          success: true,
          ...(capture ? { ...capture, ignored: false } : {}),
          mode: 'live_card',
          action: cardRes.action==='needs_confirmation' ? cardRes.action : 'live_card',
          pending_link_id:cardRes.pending_link_id,
          candidates:cardRes.candidates,
          review: 'no',
          ai_enriching: aiEnriching,
          elapsed_ms,
          message: cardRes.message,
          card: cardRes.card,
          cards: cardRes.cards,
          live_card: cardRes.card,
          deck_total: cardRes.deck_total,
          deep_link: cardRes.deep_link,
          reminders_title: cardRes.reminders_title,
          reminders_notes: cardRes.reminders_notes,
          record: null,
          duplicate: false
        };
      };

      const liveText = [input.title, input.subtitle, input.body, input.text].filter(Boolean).join('\n');
      if (isInactivePage(liveText, rawBody.amount)) return res.json(await getLiveSvc().handleDisposition(liveText));
      const partial=await captureSupplement(getLiveSvc(),liveText,rawBody,input.source);
      if(partial) return res.json(partial);
      // 旧截图快捷指令零改动直连：纯券码 / 取件 / 取餐 / 排队文字（无实付结算凭证）0.01s 秒建实时卡片，绝不误记入账本
      if (input.source !== 'notification' && !hasInputImage && input.text && rawBody.amount == null) {
        const localCardProbe = parseLiveCardText(input.text, { app: input.app });
        if (localCardProbe && !hasPaymentEvidence(input.text, localCardProbe)) {
          const isCompleteLocal = localCardProbe.confidence >= 0.75 && !localCardProbe.needs_ai;
          if (isCompleteLocal) {
            const cardRes = await getLiveSvc().ingestInput(
              { text: input.text, app: input.app, url: input.url, source: input.source, preparsed_card: localCardProbe },
              { no_ai: true }
            );
            return res.json(await respondLiveCard(cardRes, { bodyText: input.text }));
          }
          if (wantsAsync) {
            const cardRes = await getLiveSvc().ingestInput(
              { text: input.text, app: input.app, url: input.url, source: input.source, preparsed_card: localCardProbe },
              { no_ai: true }
            );
            setImmediate(() => {
              if (cardRes.cards || !cardRes.card) return;
              getLiveSvc().enrichCardInPlace(cardRes.card.id, input.text, {
                app: input.app,
                callAI: dependencies.callLiveAI
              }).catch(() => {});
            });
            return res.json(await respondLiveCard(cardRes, { bodyText: input.text, aiEnriching: true }));
          }
          const cardRes = await getLiveSvc().ingestInput(
            { text: input.text, app: input.app, url: input.url, source: input.source },
            { callAI: dependencies.callLiveAI }
          );
          return res.json(await respondLiveCard(cardRes, { bodyText: input.text }));
        }
      }

      const processAndIngest = async () => {
        let row, matchedRule = '';
        if (input.source === 'notification') {
          const capture = await prepareNotification(financeService, input, dependencies);
          matchedRule = capture.matched_rule || '';
          if (capture.ignored) {
            const notifText = [input.title, input.subtitle, input.body].filter(Boolean).join('\n').trim();
            if (notifText && parseLiveCardText(notifText, { app: input.app })) {
              const cardRes = await getLiveSvc().ingestInput(
                { source: 'notification', app: input.app, title: input.title, subtitle: input.subtitle, body: input.body, text: notifText, url: input.url },
                { callAI: dependencies.callLiveAI }
              );
              return await respondLiveCard(cardRes, { matchedRule, capture, bodyText: input.body || notifText });
            }
            const elapsed_ms = Math.round(performance.now() - t0);
            await captureLog({
              source: input.source, app: input.app, title: input.title, subtitle: input.subtitle, body: input.body,
              idempotency_key: input.idempotency_key, raw_payload: rawLogSnapshot,
              http_status: 200, outcome: 'ignored', reason: `${capture.reason}: ${capture.message}`, matched_rule: matchedRule,
              extracted_json: { elapsed_ms }
            });
            return { success: true, ...capture, elapsed_ms, record: null, duplicate: false };
          }
          row = capture.row;
        } else if (input.text || hasInputImage) {
          row = (await financeService.preview({ ...input, fallback_date: fallbackDate, _requestAI: dependencies.requestAI })).rows[0];
        } else {
          row = { ...input };
          const warnings = [];
          if (!row.currency) warnings.push('币种未提供，请核对');
          if (!row.merchant) warnings.push('交易对象未提供');
          row.status = warnings.length ? 'needs_review' : row.status || 'confirmed';
          row.warnings = warnings;
        }

        // 图片 OCR / 单次视觉路由命中券码、取餐、快递、车次、航班且无实付凭证时，绝不记账，直接建实时卡片（复用单次视觉结构化结果）
        if (input.source !== 'notification') {
          const candidateText = String(input.text || row.raw_text || '').trim();
          if (isInactivePage(row.raw_text || candidateText, rawBody.amount)) {
            return getLiveSvc().handleDisposition(row.raw_text || candidateText);
          }
          const fragmentResult=await captureSupplement(getLiveSvc(),candidateText,rawBody,input.source);
          if(fragmentResult) return fragmentResult;
          const detectedCard = resolveVisionAndLocalCard(row, candidateText, { app: input.app, fallback_date: fallbackDate });
          if (detectedCard && shouldBlockBillForLiveCard(row, detectedCard, candidateText)) {
            const cardRes = await getLiveSvc().ingestInput(
              {
                text: candidateText || detectedCard.title,
                app: input.app || detectedCard.source_app,
                url: input.url,
                source: input.source,
                preparsed_card: detectedCard
              },
              { callAI: dependencies.callLiveAI }
            );
            return await respondLiveCard(cardRes, { bodyText: candidateText });
          }
        }

        if (!Number(rawBody.amount) && isZeroYuanPayment(row.raw_text || input.text)) return ignoredFreeOrder();
        // 实付 0 元抵扣或非交易截图，绝不往记账表里写入一条待补空白流水
        if (input.source !== 'notification' && row.status === 'excluded' && (row.amount == null || row.amount === '')) {
          const elapsed_ms = Math.round(performance.now() - t0);
          const reasonMsg = (row.warnings && row.warnings[0]) || '已忽略 0 元抵扣或非交易页面，未记入账本';
          await captureLog({
            source: input.source, app: input.app || row.source_app || row.institution, title: input.title, subtitle: input.subtitle,
            body: input.body || input.text || row.raw_text || '', idempotency_key: input.idempotency_key, raw_payload: rawLogSnapshot,
            http_status: 200, outcome: 'ignored', reason: reasonMsg, matched_rule: matchedRule,
            extracted_json: { status: 'excluded', elapsed_ms }
          });
          return {
            success: true,
            ignored: true,
            action: 'ignored',
            review: 'no',
            elapsed_ms,
            message: reasonMsg,
            record: null,
            duplicate: false
          };
        }

        row.idempotency_key = input.idempotency_key;
        if (row.external_id) {
          const extKey = `external:${hash(`${row.source_app || row.account_id || row.institution || 'unspecified'}:${row.external_id}`)}`;
          const existingPrior = await financeService.get?.('SELECT transaction_id FROM finance_import_keys WHERE import_key = ?', [extKey]);
          if (existingPrior && (await financeService.get?.('SELECT deleted_at FROM money_records WHERE id = ?', [existingPrior.transaction_id]))?.deleted_at) {
            await financeService.run?.('DELETE FROM finance_import_keys WHERE import_key = ?', [extKey]);
          }
        }
        const result = await financeService.ingest([row], { deferAI: true }), record = result.results[0].record;
        const elapsed_ms = Math.round(performance.now() - t0);
        const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
        const action = result.duplicates ? 'duplicate' : record.status === 'confirmed' ? 'recorded' : record.status === 'pending' ? 'pending' : record.status === 'excluded' ? 'ignored' : 'needs_review';

        let linkedLiveCard = null;
        let createdLiveCardRes = null;
        if (record.status === 'confirmed' || record.status === 'needs_review') {
          try {
            const liveSvc = getLiveSvc();
            const liveCandidateText = input.source === 'notification'
              ? [input.title, input.subtitle, input.body].filter(Boolean).join('\n').trim()
              : String(input.text || row.raw_text || '').trim();
            const vp = resolveVisionAndLocalCard(row, liveCandidateText, { app: input.app, fallback_date: fallbackDate });
            if (vp) {
              createdLiveCardRes = await liveSvc.ingestInput(
                {
                  text: liveCandidateText || vp.title,
                  app: input.app || vp.source_app,
                  url: input.url,
                  finance_tx_id: record.id,
                  source: input.source,
                  preparsed_card: vp
                },
                { callAI: dependencies.callLiveAI }
              );
              linkedLiveCard = createdLiveCardRes.card;
            } else if (record.status === 'confirmed') {
              linkedLiveCard = await liveSvc.linkFinanceTransactionReverse(record);
            }
          } catch (_) {}
        }

        const reasonText = [accountFallbackNote, ...(record.warnings || [])].filter(Boolean).join('；') || prefix;
        await captureLog({
          source: input.source, app: input.app || row.source_app || row.institution, title: input.title, subtitle: input.subtitle,
          body: input.body || input.text || row.raw_text || '', idempotency_key: input.idempotency_key, raw_payload: rawLogSnapshot,
          http_status: 200, outcome: action, reason: reasonText,
          parse_method: record.parse_method || '', matched_rule: matchedRule, record_id: record.id || '',
          extracted_json: {
            amount: record.amount, currency: record.currency, flow: record.flow,
            merchant: record.merchant, category: record.category, status: record.status,
            warnings: record.warnings || [], repaired_json: Boolean(req.jsonRepaired), elapsed_ms
          }
        });
        const baseMessage = `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`.trim();
        const finalMessage = createdLiveCardRes?.message
          ? `${baseMessage} + ${createdLiveCardRes.message}`
          : (linkedLiveCard ? `${baseMessage} + 已关联「${linkedLiveCard.title}」` : baseMessage);
        return {
          success: true,
          ...(createdLiveCardRes ? {
            mode: 'both',
            card: createdLiveCardRes.card,
            deck_total: createdLiveCardRes.deck_total,
            deep_link: createdLiveCardRes.deep_link,
            reminders_title: createdLiveCardRes.reminders_title,
            reminders_notes: createdLiveCardRes.reminders_notes
          } : {}),
          action,
          review: action === 'needs_review' ? 'yes' : 'no',
          parser: record.parse_method || undefined,
          elapsed_ms,
          message: finalMessage,
          record,
          duplicate: Boolean(result.duplicates),
          ...(linkedLiveCard ? { live_card: linkedLiveCard } : {})
        };
      };

      const billFastAck = req.query?.async === '1' || req.query?.async === 'true' || rawBody.async === true || rawBody.fast === true;
      let isCleanFastText = false;
      if (billFastAck && !hasInputImage && input.source !== 'notification' && input.text) {
        const probe = parseBillText(input.text, { ...input, fallback_date: fallbackDate });
        isCleanFastText = Boolean(probe.amount && probe.currency && probe.merchant && probe.status === 'confirmed' && (!probe.warnings || !probe.warnings.length));
      }
      if (billFastAck && (hasInputImage || (input.source !== 'notification' && input.text && !isCleanFastText))) {
        const elapsed_ms = Math.round(performance.now() - t0);
        setImmediate(() => {
          processAndIngest().catch(err => captureLog({
            source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
            body: rawBody.body || rawBody.text, idempotency_key: input.idempotency_key,
            raw_payload: rawLogSnapshot, http_status: err.status || 400, outcome: 'error', reason: `[后台异步失败] ${err.message}`
          }));
        });
        return res.json({ success: true, action: 'queued', review: 'no', queued: true, elapsed_ms, message: '⚡ 已秒收截图，正在后台 AI 识别入账' });
      }

      return res.json(await processAndIngest());
    } catch (error) {
      await captureLog({
        source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
        body: rawBody.body || rawBody.text, idempotency_key: req.get('Idempotency-Key') || rawBody.idempotency_key,
        raw_payload: rawLogSnapshot, http_status: error.status || 400, outcome: 'error', reason: error.message
      });
      res.status(error.status || 400).json({ success: false, error: error.message, message: `❌ 记账失败：${error.message}` });
    }
  });

  router.get('/health', (_req, res) => res.json({ success: true, message: 'Apple Health Shortcut Endpoint is online. Please send a POST request with JSON body.' }));

  router.get('/health/status', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
      const { all } = dbP(require('../config/db').db);
      const daysCount = Math.min(30, Math.max(1, Number(req.query?.days) || 7)), todayMs = Date.now() + 8 * 3600000;
      const dates = Array.from({ length: daysCount }, (_, idx) => new Date(todayMs - (daysCount - 1 - idx) * 86400000).toISOString().slice(0, 10));
      const rows = await all('SELECT date, steps, burn_calories, duration, weight, note FROM fitness_logs WHERE date >= ? AND (deleted_at IS NULL OR deleted_at = "") ORDER BY date ASC', [dates[0]]);
      const byDate = new Map();
      rows.forEach(r => {
        const d = String(r.date || '').slice(0, 10), p = byDate.get(d) || { steps: 0, burn_calories: 0, duration: 0, weight: null, hasHealthNote: false };
        byDate.set(d, { steps: Math.max(p.steps, Number(r.steps) || 0), burn_calories: Math.max(p.burn_calories, Number(r.burn_calories) || 0), duration: Math.max(p.duration, Number(r.duration) || 0), weight: Number(r.weight) > 0 ? Number(r.weight) : p.weight, hasHealthNote: p.hasHealthNote || String(r.note || '').includes('Apple Health') });
      });
      const days = dates.map(d => { const i = byDate.get(d); return { date: d, synced: Boolean(i && (i.steps > 0 || i.burn_calories > 0 || i.hasHealthNote)), steps: i?.steps || 0, burn_calories: i?.burn_calories || 0, duration: i?.duration || 0, weight: i?.weight ?? null }; });
      const missingDays = days.filter(d => !d.synced).map(d => d.date);
      res.json({ success: true, today: dates.at(-1), syncedToday: Boolean(days.at(-1)?.synced), syncedDaysCount: days.length - missingDays.length, totalDays: days.length, missingDays, days });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  router.post('/health', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
      const { all, run } = dbP(require('../config/db').db);
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
      const date = normalizeShortcutDate(body.date ?? req.query?.date);
      const toNum = v => {
        if (v == null || v === '') return null;
        if (Array.isArray(v)) { const nums = v.map(toNum).filter(n => n != null); return nums.length ? nums.reduce((s, n) => s + n, 0) : null; }
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        const m = String(v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null;
      };
      const round = v => { const n = toNum(v); return n == null ? null : Math.round(n); };
      const fixed1 = v => { const n = toNum(v); return n == null ? null : parseFloat(n.toFixed(1)); };
      const rawActive = body.active_calories ?? body.activeCalories ?? body.active_energy ?? body.burn_calories ?? body.calories ?? body['活动能量'] ?? body['活动消耗'] ?? req.query?.active_calories;
      const rawDuration = body.duration ?? body.exercise_minutes ?? body.exerciseMinutes ?? body['运动分钟'] ?? req.query?.duration;
      const rawSteps = body.steps ?? body.step_count ?? body.stepCount ?? body['步数'] ?? req.query?.steps;
      const activeCalories = round(rawActive), duration = round(rawDuration), steps = round(rawSteps);
      const weight = fixed1(body.weight), bodyFat = fixed1(body.body_fat ?? body.bodyFat), restingHR = round(body.resting_heart_rate ?? body.restingHeartRate), sleepHours = fixed1(body.sleep_hours ?? body.sleepHours);
      const received = { active_calories: rawActive ?? null, steps: rawSteps ?? null };
      console.log('[shortcut/health] raw body:', JSON.stringify(body));

      const fmtNote = (st, burn, dur) => {
        const p = [];
        if (st) p.push(`步数 ${st.toLocaleString()}步`);
        if (burn) p.push(`活动消耗 ${burn}kcal`);
        if (dur) p.push(`运动 ${dur}分钟`);
        if (restingHR) p.push(`静息心率 ${restingHR}bpm`);
        if (sleepHours) p.push(`睡眠 ${sleepHours}h`);
        if (body.custom_note) p.push(body.custom_note);
        return p.length ? `🍎 Apple Health | ${p.join(' · ')}` : (body.note || '🍎 Apple Health 数据同步');
      };
      const noteText = fmtNote(steps, activeCalories, duration), newId = 'fit_' + date;
      const parseMeals = raw => { try { const a = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(a) ? a : []; } catch { return []; } };
      const rows = await all('SELECT * FROM fitness_logs WHERE date = ? AND (deleted_at IS NULL OR deleted_at = "") ORDER BY (CASE WHEN weight > 0 THEN 0 ELSE 1 END), (CASE WHEN id = ? THEN 1 ELSE 0 END), created_at DESC', [date, newId]);

      if (rows.length) {
        const existing = rows[0], extras = rows.slice(1), mergedMealsArr = [], seenMeals = new Set(), keptLines = [], seenLines = new Set();
        rows.forEach(r => {
          parseMeals(r.meals).forEach(m => { const k = m && (m.id || `${m.name || ''}_${m.calories || 0}_${m.time || ''}`); if (m && !seenMeals.has(k)) { seenMeals.add(k); mergedMealsArr.push(m); } });
          String(r.note || '').split('\n').forEach(l => { const t = l.trim(); if (t && !t.includes('Apple Health') && !seenLines.has(t)) { seenLines.add(t); keptLines.push(t); } });
        });
        const newIntake = mergedMealsArr.reduce((s, m) => s + (Number(m.calories) || 0), 0) || Math.max(0, ...rows.map(r => Number(r.intake_calories) || 0));
        const forceOverwrite = Boolean(body.force_overwrite);
        const maxOf = key => Math.max(0, ...rows.map(r => Number(r[key]) || 0));
        const newBurn = activeCalories != null ? (forceOverwrite ? activeCalories : Math.max(maxOf('burn_calories'), activeCalories)) : maxOf('burn_calories');
        const newSteps = steps != null ? (forceOverwrite ? steps : Math.max(maxOf('steps'), steps)) : maxOf('steps');
        const newDuration = (duration != null && duration > 0) ? Math.max(maxOf('duration'), duration) : maxOf('duration');
        const newWeight = (weight != null && weight > 0) ? weight : (rows.find(r => Number(r.weight) > 0)?.weight ?? existing.weight);
        const newBodyFat = (bodyFat != null && bodyFat > 0) ? bodyFat : (rows.find(r => Number(r.body_fat) > 0)?.body_fat ?? existing.body_fat);
        const newNote = [...keptLines, fmtNote(newSteps, newBurn, newDuration)].join('\n');
        const hasWorkout = keptLines.some(l => l.includes('[习惯打卡]') || l.includes('[完成]'));
        const preservedCalories = (hasWorkout && Number(existing.calories) > 0) ? Number(existing.calories) : (newIntake > 0 ? newIntake : (keptLines.length > 0 && Number(existing.calories) > 0 ? Number(existing.calories) : newBurn));
        await run('UPDATE fitness_logs SET calories = ?, burn_calories = ?, steps = ?, duration = ?, weight = ?, body_fat = ?, meals = ?, intake_calories = ?, note = ? WHERE id = ?', [preservedCalories, newBurn, newSteps, newDuration, newWeight, newBodyFat, JSON.stringify(mergedMealsArr), newIntake, newNote, existing.id]);
        if (extras.length) await run(`DELETE FROM fitness_logs WHERE id IN (${extras.map(() => '?').join(',')})`, extras.map(r => r.id));
        return res.json({ success: true, message: '已更新今日健康数据', id: existing.id, date, active_calories: newBurn, burn_calories: newBurn, intake_calories: newIntake, steps: newSteps, duration: newDuration, weight: newWeight, merged_duplicates: extras.length, received });
      }
      const initBurn = activeCalories || 0, initSteps = steps || 0, initDuration = duration || 0;
      await run(`INSERT INTO fitness_logs (id, date, weight, body_fat, calories, burn_calories, steps, duration, meals, intake_calories, note, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ?, NULL)
        ON CONFLICT(id) DO UPDATE SET weight = COALESCE(excluded.weight, fitness_logs.weight), body_fat = COALESCE(excluded.body_fat, fitness_logs.body_fat),
        calories = CASE WHEN COALESCE(fitness_logs.intake_calories, 0) > 0 THEN fitness_logs.calories ELSE excluded.calories END, burn_calories = excluded.burn_calories, steps = excluded.steps,
        duration = MAX(COALESCE(fitness_logs.duration, 0), excluded.duration), note = excluded.note, deleted_at = NULL`, [newId, date, weight, bodyFat, initBurn, initBurn, initSteps, initDuration, noteText]);
      res.json({ success: true, message: '已新建今日健康数据', id: newId, date, active_calories: initBurn, burn_calories: initBurn, intake_calories: 0, steps: initSteps, duration: initDuration, weight, received });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/ai-sync', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
      const targetDb = dependencies.aiBriefDb || require('../config/db').db;
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
      const sessions = Array.isArray(body.sessions) ? body.sessions : (body.session_id ? [body] : []);
      const ingested = await ingestSessions(targetDb, sessions);
      const summarized = await summarizePendingDates(targetDb, { includeToday: Boolean(body.summarize_today), force: Boolean(body.force_summarize), explicitDates: Array.isArray(body.summarize_dates) ? body.summarize_dates : undefined, callAI: dependencies.callAI });
      res.json({ success: true, ingested, summarized });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // 统一一拍分流入口：自动分流为「仅实时卡片」「记账+实时卡片双入」「仅记账(并反向关联)」
  router.post('/capture', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    const t0 = performance.now();
    const captureLog = async details => { try { await financeService.logNotificationCapture?.(details); } catch (_) {} };
    const rawLogSnapshot = safeLogPayload(req.rawBodyText || req.body);
    if (req.jsonParseError) {
      await captureLog({
        source: 'notification',
        raw_payload: req.rawBodyText || '',
        http_status: 400,
        outcome: 'error',
        reason: `[capture] JSON 格式解析失败: ${req.jsonParseError}`
      });
      return res.status(400).json({
        success: false,
        error: 'JSON 格式解析失败，请改用快捷指令「词典」或直接传纯文本',
        message: '❌ 请求格式解析失败，请检查快捷指令发送内容'
      });
    }
    const rawBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
      ? req.body
      : { source: 'ocr', text: typeof req.body === 'string' ? req.body : '' };
    const hasInputImage = Boolean(rawBody.imageBase64 || rawBody.image || rawBody.screenshot);
    const inferredSource = (typeof rawBody.source === 'string' ? rawBody.source.trim() : '')
      || (hasInputImage ? 'ocr' : (rawBody.app && !rawBody.text && (rawBody.body !== undefined || rawBody.title !== undefined)) ? 'notification' : 'ocr');
    const idempotencyKey = req.get('Idempotency-Key') || rawBody.idempotency_key;
    try {
      const liveSvc = getLiveSvc();
      const wantsAsync = req.query?.async === '1' || req.query?.async === 'true' || rawBody.async === true || rawBody.fast === true;
      const fallbackDate = normalizeShortcutDate(rawBody.date || rawBody.received_at);
      const combinedText = [rawBody.title, rawBody.subtitle, rawBody.body, rawBody.text].filter(Boolean).join('\n').trim();

      if (!combinedText && !hasInputImage) {
        throw Object.assign(new Error('请提供截图文字、短信或通知内容'), { status: 400 });
      }

      const buildCardResponse = async (cardRes, extra = {}) => {
        const elapsed_ms = Math.round(performance.now() - t0);
        const card = cardRes.card || null;
        await captureLog({
          source: inferredSource,
          app: rawBody.app || card?.source_app,
          title: rawBody.title || card?.title || '',
          subtitle: rawBody.subtitle || card?.subtitle || '',
          body: String(extra.bodyText || rawBody.body || rawBody.text || card?.raw_text || combinedText || '').slice(0, 1000),
          idempotency_key: idempotencyKey,
          raw_payload: rawLogSnapshot,
          http_status: 200,
          outcome: 'live_card',
          reason: cardRes.message || '',
          parse_method: card?.parse_method || '',
          record_id: card?.id || '',
          extracted_json: {
            mode: 'live_card',
            kind: card?.kind,
            action: cardRes.action,
            event_date: card?.details?.event_date || null,
            event_time: card?.event_time || null,
            expires_at: card?.expires_at || null,
            already_expired: Boolean(cardRes.already_expired),
            elapsed_ms
          }
        });
        return {
          success: true,
          mode: 'live_card',
          action: cardRes.action,
          merged: Boolean(cardRes.merged),
          match_reason: cardRes.match_reason || undefined,
          pending_link_id: cardRes.pending_link_id || undefined,
          summary: cardRes.summary || undefined,
          candidates: cardRes.candidates || undefined,
          card: cardRes.card,
          cards: cardRes.cards,
          deck_total: cardRes.deck_total,
          deep_link: cardRes.deep_link,
          reminders_title: cardRes.reminders_title,
          reminders_notes: cardRes.reminders_notes,
          message: cardRes.message,
          ...extra,
          elapsed_ms
        };
      };

      const runBillIngest = async (textOverride = null) => {
        const input = { ...rawBody, source: inferredSource, idempotency_key: idempotencyKey };
        if (textOverride && !input.text) input.text = textOverride;
        let row, matchedRule = '';
        if (input.source === 'notification') {
          const capture = await prepareNotification(financeService, input, dependencies);
          matchedRule = capture.matched_rule || '';
          if (capture.ignored) {
            return { ignored: true, capture, matchedRule };
          }
          row = capture.row;
        } else {
          row = (await financeService.preview({ ...input, fallback_date: fallbackDate, _requestAI: dependencies.requestAI })).rows[0];
        }
        row.idempotency_key = idempotencyKey;
        const result = await financeService.ingest([row], { deferAI: true });
        const record = result.results[0].record;
        const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
        const action = result.duplicates ? 'duplicate' : record.status === 'confirmed' ? 'recorded' : record.status === 'pending' ? 'pending' : record.status === 'excluded' ? 'ignored' : 'needs_review';
        const billMsg = `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`.trim();
        return { ignored: false, record, duplicate: Boolean(result.duplicates), action, matchedRule, billMsg };
      };

      const appHint = rawBody.app || rawBody.source_app;
      if (isInactivePage(combinedText, rawBody.amount)) return res.json(await liveSvc.handleDisposition(combinedText));
      const localCard = combinedText ? parseLiveCardText(combinedText, { app: appHint, fallback_date: fallbackDate }) : null;
      const hasPayText = Boolean(rawBody.amount) || (combinedText ? hasPaymentEvidence(combinedText, localCard) : false);
      const tryVisionCardEnrich = async (hintText = combinedText) => {
        if (!hasInputImage) return null;
        try {
          const row = (await financeService.preview({ ...rawBody, text: hintText, source: inferredSource, fallback_date: fallbackDate, _requestAI: dependencies.requestAI })).rows[0];
          if (row?.live_card) {
            return normalizeAiCard(row.live_card, String(row.raw_text || hintText || ''), { app: appHint, fallback_date: fallbackDate });
          }
        } catch (_) {}
        return null;
      };

      if (!localCard && !hasPayText) {
        const partial=await captureSupplement(liveSvc,combinedText,rawBody,inferredSource);
        if(partial) return res.json(partial);
      }
      if (wantsAsync && combinedText && localCard && !hasPayText) {
        if (localCard) {
          const ocrAiVerifyEnabled = process.env.LIVE_CARD_OCR_AI_VERIFY !== '0' && process.env.LIVE_CARD_OCR_AI_VERIFY !== 'false';
          const isComplexOcr = inferredSource === 'ocr'
            && combinedText.split(/\r?\n/).filter(Boolean).length >= 4
            && ['flight', 'train', 'ticket', 'food'].includes(localCard.kind);
          const shouldAiEnrich = Boolean(
            localCard.needs_ai
            || Number(localCard.confidence || 0) < 0.75
            || hasInputImage
            || (ocrAiVerifyEnabled && isComplexOcr && !isTestEnv())
          );
          const cardRes = await liveSvc.ingestInput(
            { ...rawBody, source: inferredSource, text: combinedText, preparsed_card: localCard },
            { no_ai: true }
          );
          const willRunEnrich = Boolean(
            cardRes.card?.id
            && !cardRes.cards
            && (cardRes.action === 'created' ? shouldAiEnrich : Boolean(localCard.needs_ai || hasInputImage))
          );
          if (willRunEnrich) {
            setImmediate(async () => {
              try {
                const visionCard = await tryVisionCardEnrich(combinedText);
                await liveSvc.enrichCardInPlace(cardRes.card.id, combinedText, {
                  app: appHint,
                  fallback_date: fallbackDate,
                  preparsed_ai_card: visionCard,
                  callAI: dependencies.callLiveAI,
                  isSupplementalUpdate: cardRes.action === 'updated',
                  preferAiFields: cardRes.action === 'created' && (hasInputImage || (ocrAiVerifyEnabled && isComplexOcr))
                });
              } catch (err) {
                console.warn('[Shortcut /capture async enrich]', err.message);
              }
            });
          }
          return res.json(await buildCardResponse(cardRes, {
            ai_enriching: willRunEnrich,
            message: willRunEnrich ? `⚡ ${cardRes.message}（AI 复核补全中）` : cardRes.message
          }));
        }
      }

      if (wantsAsync && hasInputImage && !combinedText) {
        const elapsed_ms = Math.round(performance.now() - t0);
        setImmediate(async () => {
          try {
            const row = (await financeService.preview({ ...rawBody, source: inferredSource, fallback_date: fallbackDate, _requestAI: dependencies.requestAI })).rows[0];
            const previewOcrRaw = String(row?.raw_text || '').trim();
            if (isInactivePage(previewOcrRaw, rawBody.amount)) {
              const disp = await liveSvc.handleDisposition(previewOcrRaw);
              await captureLog({
                source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
                body: previewOcrRaw.slice(0, 1000), idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
                http_status: 200, outcome: 'ignored', reason: disp?.message || '非活动/已退改页面已忽略',
                extracted_json: { async: true, reason: disp?.reason || 'disposition', elapsed_ms: Math.round(performance.now() - t0) }
              });
              return;
            }
            const asyncSup = await captureSupplement(liveSvc, previewOcrRaw, rawBody, inferredSource);
            if (asyncSup) {
              await captureLog({
                source: inferredSource, app: rawBody.app || asyncSup.card?.source_app, title: rawBody.title || asyncSup.card?.title || '',
                subtitle: rawBody.subtitle || asyncSup.card?.subtitle || '', body: previewOcrRaw.slice(0, 1000),
                idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot, http_status: 200,
                outcome: asyncSup.card ? 'live_card' : 'ignored', reason: asyncSup.message || '',
                record_id: asyncSup.card?.id || '',
                extracted_json: { async: true, supplement: true, kind: asyncSup.card?.kind || null, elapsed_ms: Math.round(performance.now() - t0) }
              });
              return;
            }
            const resolvedCard = resolveVisionAndLocalCard(row, previewOcrRaw, { app: appHint, fallback_date: fallbackDate });
            const ocrCard = resolvedCard || (previewOcrRaw
              ? await parseLiveCardSmart(previewOcrRaw, { app: appHint, fallback_date: fallbackDate, callAI: dependencies.callLiveAI })
              : null);
            const blockBill = ocrCard
              ? shouldBlockBillForLiveCard(row, ocrCard, previewOcrRaw)
              : (row?.page_type === 'ignore' || row?.status === 'excluded' || row?.amount == null || row?.amount === '');
            if (ocrCard && blockBill) {
              const cardRes = await liveSvc.ingestInput(
                { ...rawBody, source: inferredSource, text: previewOcrRaw || ocrCard.title, preparsed_card: ocrCard },
                { no_ai: true }
              );
              await captureLog({
                source: inferredSource, app: rawBody.app || cardRes.card?.source_app, title: rawBody.title || cardRes.card?.title || '',
                subtitle: rawBody.subtitle || cardRes.card?.subtitle || '', body: previewOcrRaw.slice(0, 1000),
                idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot, http_status: 200, outcome: 'live_card',
                reason: cardRes.message || '', parse_method: cardRes.card?.parse_method || '', record_id: cardRes.card?.id || '',
                extracted_json: {
                  async: true, mode: 'live_card', kind: cardRes.card?.kind, action: cardRes.action,
                  event_date: cardRes.card?.details?.event_date || null, event_time: cardRes.card?.event_time || null,
                  expires_at: cardRes.card?.expires_at || null, already_expired: Boolean(cardRes.already_expired),
                  elapsed_ms: Math.round(performance.now() - t0)
                }
              });
              return;
            }
            if (!Number(rawBody.amount) && isZeroYuanPayment(previewOcrRaw)) {
              await captureLog({
                source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
                body: previewOcrRaw.slice(0, 1000), idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
                http_status: 200, outcome: 'ignored', reason: '零元订单未记入账本',
                extracted_json: { async: true, elapsed_ms: Math.round(performance.now() - t0) }
              });
              return;
            }
            if (row && row.status !== 'excluded' && row.page_type !== 'ignore') {
              row.idempotency_key = idempotencyKey;
              const result = await financeService.ingest([row], { deferAI: true });
              const record = result.results[0]?.record;
              let cardRes = null;
              if (ocrCard) {
                cardRes = await liveSvc.ingestInput(
                  { source: inferredSource, text: previewOcrRaw || ocrCard.title, app: rawBody.app, finance_tx_id: record?.id || '', preparsed_card: ocrCard },
                  { no_ai: true }
                );
              }
              const logOutcome = result.duplicates ? 'duplicate' : record?.status === 'confirmed' ? 'recorded' : record?.status === 'pending' ? 'pending' : record?.status === 'excluded' ? 'ignored' : 'needs_review';
              await captureLog({
                source: inferredSource, app: rawBody.app || record?.source_app, title: rawBody.title, subtitle: rawBody.subtitle,
                body: previewOcrRaw.slice(0, 1000), idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
                http_status: 200, outcome: logOutcome,
                reason: [ ...(record?.warnings || []), cardRes?.message ].filter(Boolean).join('；') || '已异步入账',
                parse_method: record?.parse_method || '', record_id: record?.id || '',
                extracted_json: {
                  async: true, amount: record?.amount, currency: record?.currency, merchant: record?.merchant,
                  linked_card_id: cardRes?.card?.id || null, elapsed_ms: Math.round(performance.now() - t0)
                }
              });
            } else {
              await captureLog({
                source: inferredSource, app: rawBody.app || row?.source_app, title: rawBody.title, subtitle: rawBody.subtitle,
                body: previewOcrRaw.slice(0, 1000), idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
                http_status: 200, outcome: 'ignored', reason: (row?.warnings && row.warnings[0]) || '非有效交易或实时卡片截图已忽略',
                extracted_json: { async: true, page_type: row?.page_type || '', elapsed_ms: Math.round(performance.now() - t0) }
              });
            }
          } catch (err) {
            console.warn('[Shortcut /capture async image]', err.message);
            await captureLog({
              source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
              body: rawBody.body || rawBody.text || '', idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
              http_status: err.status || 400, outcome: 'error', reason: `[capture async image] ${err.message}`
            });
          }
        });
        return res.json({
          success: true,
          mode: 'queued',
          queued: true,
          message: '⚡ 截图已秒收，后台正在识图分流并自动建卡/记账',
          elapsed_ms
        });
      }

      let matchedCard = null;
      if (combinedText) {
        const isLocalComplete = Boolean(localCard && Number(localCard.confidence || 0) >= 0.75 && !localCard.needs_ai);
        if (isLocalComplete && !hasInputImage) {
          matchedCard = localCard;
        } else {
          const visionCard = await tryVisionCardEnrich(combinedText);
          if (visionCard && (!localCard || visionCard.kind === localCard.kind)) {
            matchedCard = localCard
              ? mergeLocalAndAiCard(localCard, visionCard, { preferAiDate: true, preferAiFields: true })
              : visionCard;
          } else if (isLocalComplete) {
            matchedCard = localCard;
          } else {
            matchedCard = await parseLiveCardSmart(combinedText, { app: appHint, fallback_date: fallbackDate, callAI: dependencies.callLiveAI });
          }
        }
      }
      const hasPay = Boolean(rawBody.amount) || (combinedText ? hasPaymentEvidence(combinedText, matchedCard) : false);

      // 情况 1：纯券码/快递/取餐/排队页（无真实付款信息）-> 绝不污染账本，只建实时卡片+联动日程
      if (matchedCard && !hasPay) {
        const cardRes = await liveSvc.ingestInput(
          { ...rawBody, source: inferredSource, text: combinedText, preparsed_card: matchedCard },
          { no_ai: true }
        );
        return res.json(await buildCardResponse(cardRes));
      }
      // 情况 2：一屏双含（既有实付金额，又有券码/取餐码/车次等）-> 1次请求同步记账 + 上卡片 + 联动日程
      if (matchedCard && hasPay) {
        const billRes = await runBillIngest();
        const linkedTxId = (!billRes.ignored && billRes.record?.id) ? billRes.record.id : '';
        const cardRes = await liveSvc.ingestInput(
          { ...rawBody, source: inferredSource, text: combinedText, finance_tx_id: linkedTxId, preparsed_card: matchedCard },
          { no_ai: true }
        );
        const elapsed_ms = Math.round(performance.now() - t0);
        return res.json({
          success: true,
          mode: billRes.ignored ? 'live_card' : 'both',
          ...(billRes.ignored ? {} : { record: billRes.record, duplicate: billRes.duplicate }),
          card: cardRes.card,
          cards: cardRes.cards,
          deck_total: cardRes.deck_total,
          deep_link: cardRes.deep_link,
          reminders_title: cardRes.reminders_title,
          reminders_notes: cardRes.reminders_notes,
          message: billRes.ignored ? cardRes.message : `💰 ${billRes.billMsg} + ${cardRes.message}`,
          elapsed_ms
        });
      }

      if (!Number(rawBody.amount) && isZeroYuanPayment(combinedText)) return res.json(ignoredFreeOrder());

      // 情况 3：纯付款账单/图片 -> 单次 Vision 路由器优先；若判定为纯券/码/航班或金额疑为取餐码且无结算凭证，直建实时卡片并绝不污染账本
      let previewedRow = null;
      let visionPreparsedCard = null;
      if (hasInputImage && !combinedText) {
        previewedRow = (await financeService.preview({ ...rawBody, source: inferredSource, fallback_date: fallbackDate, _requestAI: dependencies.requestAI })).rows[0];
        const previewOcrRaw = String(previewedRow?.raw_text || '').trim();
        if (isInactivePage(previewOcrRaw, rawBody.amount)) return res.json(await liveSvc.handleDisposition(previewOcrRaw));
        const fragmentResult=await captureSupplement(liveSvc,previewOcrRaw,rawBody,inferredSource);
        if(fragmentResult) return res.json(fragmentResult);
        visionPreparsedCard = resolveVisionAndLocalCard(previewedRow, previewOcrRaw, { app: appHint, fallback_date: fallbackDate });
        const quickOcrCard = visionPreparsedCard;
        const isZeroOrEmptyAmt = previewedRow?.amount == null || previewedRow?.amount === '' || previewedRow?.status === 'excluded';
        const hasPosOcrPay = previewOcrRaw && !isZeroYuanPayment(previewOcrRaw) && hasPaymentEvidence(previewOcrRaw, quickOcrCard) && previewedRow?.status !== 'excluded';
        const shouldRouteLiveCardOnly = quickOcrCard
          ? shouldBlockBillForLiveCard(previewedRow, quickOcrCard, previewOcrRaw)
          : (isZeroOrEmptyAmt && !hasPosOcrPay);

        if (shouldRouteLiveCardOnly) {
          const ocrCard = visionPreparsedCard || (previewOcrRaw
            ? await parseLiveCardSmart(previewOcrRaw, { app: appHint, fallback_date: fallbackDate, callAI: dependencies.callLiveAI })
            : null);
          if (ocrCard) {
            const cardRes = await liveSvc.ingestInput(
              { ...rawBody, source: inferredSource, text: previewOcrRaw || ocrCard.title, preparsed_card: ocrCard },
              { no_ai: true }
            );
            return res.json(await buildCardResponse(cardRes, { bodyText: previewOcrRaw }));
          }
          if (previewedRow?.status === 'excluded' || previewedRow?.page_type === 'ignore') {
            const elapsed_ms = Math.round(performance.now() - t0);
            const ignoredMsg = (previewedRow.warnings && previewedRow.warnings[0]) || '已忽略 0 元抵扣或非交易截图，未记入账本';
            await captureLog({
              source: inferredSource, app: rawBody.app || previewedRow?.source_app, title: rawBody.title, subtitle: rawBody.subtitle,
              body: previewOcrRaw.slice(0, 1000), idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
              http_status: 200, outcome: 'ignored', reason: ignoredMsg,
              extracted_json: { mode: 'ignored', page_type: previewedRow?.page_type || '', elapsed_ms }
            });
            return res.json({
              success: true,
              mode: 'ignored',
              ignored: true,
              message: ignoredMsg,
              elapsed_ms
            });
          }
        }
      }

      if (previewedRow && hasInputImage && !combinedText) {
        const previewOcrRaw = String(previewedRow.raw_text || '').trim();
        const ocrCard = resolveVisionAndLocalCard(previewedRow, previewOcrRaw, { app: appHint, fallback_date: fallbackDate })
          || (previewOcrRaw ? await parseLiveCardSmart(previewOcrRaw, { app: appHint, fallback_date: fallbackDate, callAI: dependencies.callLiveAI }) : null);
        if (ocrCard && shouldBlockBillForLiveCard(previewedRow, ocrCard, previewOcrRaw)) {
          const cardRes = await liveSvc.ingestInput(
            { ...rawBody, source: inferredSource, text: previewOcrRaw || ocrCard.title, preparsed_card: ocrCard },
            { no_ai: true }
          );
          return res.json(await buildCardResponse(cardRes, { bodyText: previewOcrRaw }));
        }
        visionPreparsedCard = ocrCard;
      }

      if (!Number(rawBody.amount) && isZeroYuanPayment(previewedRow?.raw_text)) return res.json(ignoredFreeOrder());
      const billRes = await (async () => {
        if (previewedRow) {
          previewedRow.idempotency_key = idempotencyKey;
          const result = await financeService.ingest([previewedRow], { deferAI: true });
          const record = result.results[0].record;
          const prefix = result.duplicates ? '已存在' : record.status === 'confirmed' ? '已记账' : record.status === 'excluded' ? '已忽略未成功交易' : '已收集，待确认';
          const billMsg = `${prefix}：${record.currency} ${record.amount == null ? '金额待补' : record.amount.toFixed(CURRENCIES[record.currency])} ${record.merchant || ''}`.trim();
          return { ignored: false, record, duplicate: Boolean(result.duplicates), billMsg };
        }
        return runBillIngest();
      })();
      const elapsed_ms = Math.round(performance.now() - t0);
      if (billRes.ignored) {
        await captureLog({
          source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle, body: rawBody.body || rawBody.text || combinedText,
          idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot, http_status: 200,
          outcome: 'ignored', reason: `${billRes.capture?.reason || 'ignored'}: ${billRes.capture?.message || ''}`,
          matched_rule: billRes.matchedRule || '', extracted_json: { elapsed_ms }
        });
        return res.json({ success: true, mode: 'ignored', ...billRes.capture, elapsed_ms });
      }
      const ocrRaw = String(billRes.record?.raw_text || '').trim();
      let cardRes = null;
      let createdNewCard = false;
      if (hasInputImage && (visionPreparsedCard || ocrRaw)) {
        const ocrCard = visionPreparsedCard || resolveVisionAndLocalCard(null, ocrRaw, { app: appHint, fallback_date: fallbackDate })
          || await parseLiveCardSmart(ocrRaw, { app: appHint, fallback_date: fallbackDate, callAI: dependencies.callLiveAI });
        if (ocrCard) {
          cardRes = await liveSvc.ingestInput({
            source: inferredSource,
            text: ocrRaw || ocrCard.title,
            app: rawBody.app,
            finance_tx_id: billRes.record?.id || '',
            preparsed_card: ocrCard
          }, { no_ai: true });
          createdNewCard = true;
        }
      }
      if (!cardRes && billRes.record?.status === 'confirmed') {
        const rev = await liveSvc.linkFinanceTransactionReverse(billRes.record).catch(() => null);
        if (rev) cardRes = { card: rev, message: `已关联「${rev.title}」` };
      }

      if (inferredSource === 'notification' || hasInputImage) {
        const logAction = billRes.action || (billRes.duplicate ? 'duplicate' : billRes.record?.status === 'confirmed' ? 'recorded' : billRes.record?.status === 'pending' ? 'pending' : billRes.record?.status === 'excluded' ? 'ignored' : 'needs_review');
        await captureLog({
          source: inferredSource, app: rawBody.app || billRes.record?.source_app, title: rawBody.title, subtitle: rawBody.subtitle,
          body: rawBody.body || rawBody.text || ocrRaw || combinedText, idempotency_key: idempotencyKey, raw_payload: rawLogSnapshot,
          http_status: 200, outcome: logAction,
          reason: [ ...(billRes.record?.warnings || []), cardRes?.message ].filter(Boolean).join('；') || billRes.billMsg,
          parse_method: billRes.record?.parse_method || '', matched_rule: billRes.matchedRule || '',
          record_id: billRes.record?.id || '',
          extracted_json: {
            amount: billRes.record?.amount, currency: billRes.record?.currency, flow: billRes.record?.flow,
            merchant: billRes.record?.merchant, category: billRes.record?.category, status: billRes.record?.status,
            linked_card_id: cardRes?.card?.id || null, elapsed_ms
          }
        });
      }

      return res.json({
        success: true,
        mode: createdNewCard ? 'both' : 'bill',
        record: billRes.record,
        duplicate: billRes.duplicate,
        ...(cardRes?.card ? { card: cardRes.card, linked_live_card: cardRes.card } : {}),
        message: cardRes ? `💰 ${billRes.billMsg} + ${cardRes.message}` : billRes.billMsg,
        elapsed_ms
      });
    } catch (error) {
      await captureLog({
        source: inferredSource, app: rawBody.app, title: rawBody.title, subtitle: rawBody.subtitle,
        body: rawBody.body || rawBody.text, idempotency_key: idempotencyKey,
        raw_payload: rawLogSnapshot, http_status: error.status || 400, outcome: 'error', reason: `[capture] ${error.message}`
      });
      return res.status(error.status || 400).json({
        success: false,
        error: error.message,
        message: `❌ 采集失败：${error.message}`
      });
    }
  });

  router.post('/live-card', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    const t0 = performance.now();
    if (req.jsonParseError) {
      return res.status(400).json({
        success: false,
        error: 'JSON 格式解析失败，请改用快捷指令「词典」或直接传纯文本',
        message: '❌ 请求格式解析失败，请检查快捷指令发送内容'
      });
    }
    try {
      const liveSvc = getLiveSvc();
      const rawBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
        ? req.body
        : { source: 'shortcut', text: typeof req.body === 'string' ? req.body : '' };
      const result = await liveSvc.ingestInput(
        {
          ...rawBody,
          source: rawBody.source || (rawBody.app ? 'notification' : 'shortcut')
        },
        { callAI: dependencies.callLiveAI }
      );
      const elapsed_ms = Math.round(performance.now() - t0);
      return res.json({
        success: true,
        action: result.action,
        merged: Boolean(result.merged),
        match_reason: result.match_reason,
        pending_link_id: result.pending_link_id,
        summary: result.summary,
        candidates: result.candidates,
        card: result.card,
        cards: result.cards,
        deck_total: result.deck_total,
        deep_link: result.deep_link,
        reminders_title: result.reminders_title,
        reminders_notes: result.reminders_notes,
        message: result.message,
        elapsed_ms
      });
    } catch (error) {
      return res.status(error.status || 400).json({
        success: false,
        error: error.message,
        message: `❌ 实时卡片录入失败：${error.message}`
      });
    }
  });

  router.get('/widget', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
      const { all, get } = dbP(dependencies.widgetDb || require('../config/db').db), date = normalizeShortcutDate(req.query?.date);
      const liveSvc = getLiveSvc();
      await liveSvc.materializeMedicineCards(date).catch(() => 0);
      await liveSvc.autoExpireCards().catch(() => 0);
      const [tasks, habits, habitLogs, fitnessRows, latestReview, liveCards] = await Promise.all([
        all(`SELECT id, title, date, start_time, end_time, time, duration, priority, category, done, status FROM planner_tasks WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '') ORDER BY COALESCE(NULLIF(start_time, ''), NULLIF(time, ''), '99:99') ASC LIMIT 12`, [date]),
        all(`SELECT id, name, mode, target, unit, icon, order_idx FROM habits WHERE deleted_at IS NULL OR deleted_at = '' ORDER BY COALESCE(order_idx, 999) ASC, id ASC LIMIT 20`),
        all(`SELECT habit_id, value, done FROM habit_logs WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')`, [date]),
        all(`SELECT steps, burn_calories, intake_calories, calories, duration, weight, body_fat, note FROM fitness_logs WHERE date = ? AND (deleted_at IS NULL OR deleted_at = '')`, [date]),
        get(`SELECT week_start, week_end, summary_json FROM weekly_reviews ORDER BY week_start DESC LIMIT 1`).catch(() => null),
        liveSvc.listCards({ status: 'active' }).catch(() => [])
      ]);
      const logMap = new Map(habitLogs.map(l => [l.habit_id, l]));
      const habitsWithProgress = habits.map(h => {
        const log = logMap.get(h.id), target = Number(h.target) || 1, value = log ? (Number(log.value) || 0) : 0;
        return { id: h.id, name: h.name, mode: h.mode || 'check', target, unit: h.unit || '', icon: h.icon || '✨', value, done: Boolean(log && (Number(log.done) === 1 || value >= target)) };
      });
      const fitness = fitnessRows.reduce((acc, r) => {
        acc.steps = Math.max(acc.steps, Number(r.steps) || 0); acc.burn_calories = Math.max(acc.burn_calories, Number(r.burn_calories) || 0);
        acc.intake_calories = Math.max(acc.intake_calories, Number(r.intake_calories) || 0); acc.duration = Math.max(acc.duration, Number(r.duration) || 0);
        if (Number(r.weight) > 0) acc.weight = Number(r.weight);
        if (Number(r.body_fat) > 0) acc.body_fat = Number(r.body_fat);
        if (String(r.note || '').includes('Apple Health')) acc.synced = true;
        return acc;
      }, { steps: 0, burn_calories: 0, intake_calories: 0, duration: 0, weight: null, body_fat: null, synced: false });
      if (fitness.steps > 0 || fitness.burn_calories > 0) fitness.synced = true;
      let weeklyReview = null;
      if (latestReview?.summary_json) try { const p = JSON.parse(latestReview.summary_json); weeklyReview = { week_start: latestReview.week_start, week_end: latestReview.week_end, headline: p.headline || p.summary || '', completion_rate: p.tasks?.completionRate ?? p.habits?.completionRate ?? null }; } catch (_) {}
      const { deck: live_deck, lock_screen_summary } = buildLiveDeck(liveCards);
      if (process.env.AERODATABOX_API_KEY && !isTestEnv()) {
        const nowMs = Date.now();
        for (const fc of liveCards) {
          if (fc.kind !== 'flight') continue;
          const evMs = fc.event_time ? Date.parse(fc.event_time) : NaN;
          if (Number.isFinite(evMs) && evMs >= nowMs - 2 * 3600000 && evMs <= nowMs + 24 * 3600000) {
            liveSvc.refreshFlightCard?.(fc.id).catch(() => {});
          }
        }
      }
      res.json({ success: true, date, generated_at: new Date().toISOString(), tasks: tasks.map(t => ({ ...t, done: Number(t.done) === 1 || t.status === 'done' })), habits: habitsWithProgress, fitness, weekly_review: weeklyReview, live_cards: liveCards, live_deck, lock_screen_summary });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  router.post('/widget-action', async (req, res) => {
    if (!requireIngestToken(req, res)) return;
    try {
      const { get, run } = dbP(dependencies.widgetDb || require('../config/db').db), rawBody = req.body;
      const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) ? rawBody : {};
      let action = String(body.action || req.query?.action || '').trim().toLowerCase(), id = String(body.id ?? req.query?.id ?? '').trim();
      const rawCmd = typeof rawBody === 'string' ? rawBody.trim() : String(body.command || body.text || req.query?.command || '').trim();
      if (!action && rawCmd) { const i = rawCmd.indexOf(':'); if (i > 0) { action = rawCmd.slice(0, i).trim().toLowerCase(); id = rawCmd.slice(i + 1).trim(); } else action = rawCmd.toLowerCase(); }
      const date = normalizeShortcutDate(body.date || req.query?.date);
      const upsertHabitLog = async (habitId, nextVal, nextDone, existing) => existing
        ? run(`UPDATE habit_logs SET value = ?, done = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [nextVal, nextDone, existing.id])
        : run(`INSERT INTO habit_logs (id, habit_id, date, value, done, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)`, [`hlog_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, habitId, date, nextVal, nextDone]);

      if (action === 'toggle_task') {
        if (!id) return res.status(400).json({ success: false, error: '缺少任务 ID' });
        const task = await get(`SELECT id, title, date, done, status FROM planner_tasks WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`, [id]);
        if (!task) return res.status(404).json({ success: false, error: '未找到对应日程' });
        const nextDone = !(Number(task.done) === 1 || task.status === 'done');
        await run(`UPDATE planner_tasks SET done = ?, status = ? WHERE id = ?`, [nextDone ? 1 : 0, nextDone ? 'done' : 'pending', task.id]);
        await getLiveSvc().syncFromPlannerTask(task.id, { done: nextDone }).catch(() => {});
        return res.json({ success: true, action: 'toggle_task', id: task.id, title: task.title, date: task.date || date, done: nextDone, status: nextDone ? 'done' : 'pending', message: nextDone ? `✓ 已完成「${task.title}」` : `↺ 已恢复待办「${task.title}」` });
      }
      if (action === 'add_water') {
        let habit = (id && id !== 'water' && !/^\d+(\.\d+)?$/.test(id)) ? await get(`SELECT id, name, mode, target, unit FROM habits WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`, [id]) : null;
        habit ||= await get(`SELECT id, name, mode, target, unit FROM habits WHERE name LIKE '%水%' AND (deleted_at IS NULL OR deleted_at = '') ORDER BY COALESCE(order_idx, 999) ASC, id ASC LIMIT 1`);
        if (!habit) return res.status(404).json({ success: false, error: '未找到喝水习惯，请先在日常集添加名称含「水」的习惯' });
        const target = Number(habit.target) || 2000, explicitDelta = Number(body.delta ?? req.query?.delta);
        const step = (Number.isFinite(explicitDelta) && explicitDelta > 0) ? explicitDelta : (/^\d+(\.\d+)?$/.test(id) && Number(id) > 0) ? Number(id) : (target >= 100 ? 250 : 1);
        const existing = await get(`SELECT id, value, done FROM habit_logs WHERE habit_id = ? AND date = ? AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1`, [habit.id, date]);
        const nextVal = (existing ? (Number(existing.value) || 0) : 0) + step, nextDone = nextVal >= target ? 1 : 0;
        await upsertHabitLog(habit.id, nextVal, nextDone, existing);
        return res.json({ success: true, action: 'add_water', id: habit.id, name: habit.name, date, delta: step, value: nextVal, target, done: Boolean(nextDone), message: `💧 ${habit.name} +${step}（${nextVal}/${target}${habit.unit ? ' ' + habit.unit : ''}）` });
      }
      if (action === 'toggle_habit') {
        if (!id) return res.status(400).json({ success: false, error: '缺少习惯 ID' });
        const habit = await get(`SELECT id, name, mode, target, unit FROM habits WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`, [id]);
        if (!habit) return res.status(404).json({ success: false, error: '未找到对应习惯' });
        const target = Number(habit.target) || 1, isCounter = habit.mode === 'counter' || target > 1;
        const existing = await get(`SELECT id, value, done FROM habit_logs WHERE habit_id = ? AND date = ? AND (deleted_at IS NULL OR deleted_at = '') LIMIT 1`, [habit.id, date]);
        const curVal = existing ? (Number(existing.value) || 0) : 0, curDone = Boolean(existing && (Number(existing.done) === 1 || curVal >= target));
        const nextVal = isCounter ? (curVal >= target ? 0 : Math.min(target, curVal + 1)) : (curDone ? 0 : target);
        const nextDone = isCounter ? (nextVal >= target ? 1 : 0) : (curDone ? 0 : 1);
        await upsertHabitLog(habit.id, nextVal, nextDone, existing);
        return res.json({ success: true, action: 'toggle_habit', id: habit.id, name: habit.name, date, value: nextVal, target, done: Boolean(nextDone), message: nextDone ? `✓ ${habit.name} 已打卡` : `${habit.name} 进度 ${nextVal}/${target}` });
      }
      if (action === 'complete_live_card') {
        if (!id) return res.status(400).json({ success: false, error: '缺少实时卡片 ID', message: '❌ 缺少实时卡片 ID' });
        const liveSvc = getLiveSvc();
        const result = await liveSvc.completeCard(id);
        return res.json({ success: true, action: 'complete_live_card', id, card: result.card, message: result.message });
      }
      if (action === 'refresh_live_card') {
        if (!id) return res.status(400).json({ success: false, error: '缺少实时卡片 ID', message: '❌ 缺少实时卡片 ID' });
        const liveSvc = getLiveSvc();
        const result = await liveSvc.refreshQueueCard(id, { fetcher: dependencies.queueFetcher });
        return res.json({ success: true, action: 'refresh_live_card', id, refreshed: result.refreshed, card: result.card, message: result.message || result.reason });
      }
      return res.status(400).json({ success: false, error: '不支持的操作类型，仅支持 toggle_task / add_water / toggle_habit / complete_live_card / refresh_live_card' });
    } catch (err) { res.status(err.status || 500).json({ success: false, error: err.message, message: `❌ ${err.message}` }); }
  });

  return router;
}
module.exports = createShortcutRouter();
module.exports.createShortcutRouter = createShortcutRouter;
module.exports.repairBrokenJson = repairBrokenJson;
