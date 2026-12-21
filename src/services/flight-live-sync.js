'use strict';

const https = require('node:https');

const FLIGHT_REFRESH_COOLDOWN_MS = 20 * 60 * 1000;
const flightRefreshCooldown = new Map();

function mapAeroStatusCn(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'delayed') return '延误';
  if (s === 'checkin') return '值机中';
  if (s === 'boarding') return '正在登机';
  if (s === 'gateclosed') return '停止登机';
  if (s === 'departed' || s === 'enroute') return '已起飞';
  if (s === 'arrived') return '已到达';
  if (s === 'expected' || s === 'scheduled') return '准点';
  if (s === 'canceled' || s === 'cancelled') return '航班已取消';
  return '';
}

function extractLocalHm(timeObj) {
  if (!timeObj) return '';
  const localStr = typeof timeObj === 'string'
    ? timeObj
    : (timeObj.local || '');
  const m = String(localStr).match(/(?:^|\s|T)([01]?\d|2[0-3]):([0-5]\d)/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

function cleanToken(v, maxLen = 20) {
  return String(v ?? '').trim().slice(0, maxLen);
}

function parseAeroDataBoxPayload(payload, targetFlightNo = '') {
  const list = Array.isArray(payload) ? payload : (payload && typeof payload === 'object' ? [payload] : []);
  if (!list.length) return null;
  const want = String(targetFlightNo || '').toUpperCase().replace(/\s+/g, '');
  const picked = (want && list.find(item => String(item?.number || '').toUpperCase().replace(/\s+/g, '') === want)) || list[0];
  if (!picked || typeof picked !== 'object') return null;

  const dep = picked.departure || {};
  const arr = picked.arrival || {};
  const patch = {
    from_terminal: cleanToken(dep.terminal, 8).toUpperCase(),
    checkin_counter: cleanToken(dep.checkInDesk, 16).toUpperCase(),
    boarding_gate: cleanToken(dep.gate, 12).toUpperCase(),
    to_terminal: cleanToken(arr.terminal, 8).toUpperCase(),
    baggage_carousel: cleanToken(arr.baggageBelt, 12).toUpperCase(),
    depart_time: extractLocalHm(dep.revisedTime) || extractLocalHm(dep.scheduledTime),
    arrive_time: extractLocalHm(arr.revisedTime) || extractLocalHm(arr.scheduledTime),
    ticket_status: mapAeroStatusCn(picked.status)
  };
  return patch;
}

async function fetchAeroDataBoxFlightStatus(flightNo, eventDate, options = {}) {
  const cleanNo = String(flightNo || '').trim().toUpperCase().replace(/\s+/g, '');
  const cleanDate = String(eventDate || '').trim().slice(0, 10);
  if (!cleanNo || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { ok: false, reason: '缺少航班号或有效日期' };
  }

  const apiKey = String(options.apiKey || process.env.AERODATABOX_API_KEY || '').trim();
  const host = String(options.host || process.env.AERODATABOX_RAPIDAPI_HOST || 'aerodatabox.p.rapidapi.com').trim();
  if (!apiKey && typeof options.fetchFn !== 'function') {
    return { ok: false, unconfigured: true, reason: '未配置 AERODATABOX_API_KEY' };
  }

  const url = `https://${host}/flights/number/${encodeURIComponent(cleanNo)}/${encodeURIComponent(cleanDate)}`;
  const headers = {
    'X-RapidAPI-Key': apiKey,
    'X-RapidAPI-Host': host,
    'Accept': 'application/json'
  };

  try {
    let payload = null;
    if (typeof options.fetchFn === 'function') {
      payload = await options.fetchFn(url, { headers });
    } else {
      payload = await new Promise((resolve, reject) => {
        const req = https.get(url, { headers, timeout: Number(options.timeoutMs) || 6000 }, res => {
          let raw = '';
          res.on('data', chunk => { raw += chunk; });
          res.on('end', () => {
            if (res.statusCode === 204) return resolve([]);
            if (res.statusCode < 200 || res.statusCode >= 300) {
              return reject(new Error(`AeroDataBox HTTP ${res.statusCode}`));
            }
            try {
              resolve(raw ? JSON.parse(raw) : []);
            } catch (err) {
              reject(err);
            }
          });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('AeroDataBox request timeout')); });
      });
    }

    const patch = parseAeroDataBoxPayload(payload, cleanNo);
    if (!patch) return { ok: false, reason: '暂未查到该航班实时航显信息' };
    return { ok: true, patch, source: 'aerodatabox' };
  } catch (err) {
    return { ok: false, reason: err.message || '航班动态查询失败' };
  }
}

function shouldSkipRefreshCooldown(cardId, force = false) {
  if (force || !cardId) return false;
  const last = flightRefreshCooldown.get(cardId);
  return Boolean(last && (Date.now() - last) < FLIGHT_REFRESH_COOLDOWN_MS);
}

function markFlightRefreshed(cardId) {
  if (cardId) flightRefreshCooldown.set(cardId, Date.now());
}

module.exports = {
  fetchAeroDataBoxFlightStatus,
  parseAeroDataBoxPayload,
  shouldSkipRefreshCooldown,
  markFlightRefreshed,
  FLIGHT_REFRESH_COOLDOWN_MS
};
