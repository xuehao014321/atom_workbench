'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { getActiveDb, invalidateDbCache } = require('../config/db');

const TEXT_MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const COMPRESSIBLE_CT_RE = /json|text\/|javascript|ecmascript|svg|calendar|xml/i;
const MAX_RAM_STATIC_BYTES = 1024 * 1024; // 1 MB

function makeEtag(buf) {
  return '"' + crypto.createHash('sha1').update(buf).digest('base64url') + '"';
}

function precompressEntry(rawBuf, contentType, versionKey) {
  const br = zlib.brotliCompressSync(rawBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
  });
  const gzip = zlib.gzipSync(rawBuf, { level: 6 });
  return {
    raw: rawBuf,
    br,
    gzip,
    etag: makeEtag(rawBuf),
    contentType,
    versionKey
  };
}

function pickEncoding(req) {
  const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (accept.includes('br')) return 'br';
  if (accept.includes('gzip')) return 'gzip';
  return 'identity';
}

function resolveCacheControl(reqPath, req) {
  if (reqPath === '/' || reqPath === '/index.html' || reqPath === '/sw.js' || reqPath === '/manifest.json') {
    return 'no-cache';
  }
  if ((req.query && req.query.v) || reqPath.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function sendCachedEntry(req, res, entry, cacheControl) {
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', entry.etag);
  res.setHeader('Vary', 'Accept-Encoding');

  const inm = String(req.headers['if-none-match'] || '');
  if (inm && inm === entry.etag) {
    return res.status(304).end();
  }

  const enc = pickEncoding(req);
  const payload = enc === 'br' ? entry.br : (enc === 'gzip' ? entry.gzip : entry.raw);

  res.setHeader('Content-Type', entry.contentType);
  if (enc !== 'identity') {
    res.setHeader('Content-Encoding', enc);
  }
  res.setHeader('Content-Length', payload.length);
  if (req.method === 'HEAD') {
    return res.status(200).end();
  }
  return res.status(200).end(payload);
}

function createStaticPerfMiddleware(publicDir) {
  const resolvedRoot = path.resolve(publicDir);
  const fileCache = new Map();
  let bundledStyleEntry = null;

  function loadBundledStyleCss() {
    const entryPath = path.join(resolvedRoot, 'style.css');
    const entryStat = fs.statSync(entryPath);
    const entrySource = fs.readFileSync(entryPath, 'utf-8');
    const parts = [];
    const statSignatures = [entryStat.mtimeMs];
    const lines = entrySource.split(/\r?\n/);

    for (const line of lines) {
      const m = line.match(/^\s*@import\s+url\(['"]\.\/([^'"]+)['"]\)\s*;?\s*$/);
      if (m) {
        const subPath = path.resolve(resolvedRoot, m[1]);
        if (subPath.startsWith(resolvedRoot + path.sep) && fs.existsSync(subPath)) {
          const st = fs.statSync(subPath);
          statSignatures.push(st.mtimeMs);
          parts.push(`/* ${m[1]} */\n` + fs.readFileSync(subPath, 'utf-8'));
          continue;
        }
      }
      parts.push(line);
    }

    const versionKey = statSignatures.join('|');
    if (bundledStyleEntry && bundledStyleEntry.versionKey === versionKey) {
      return bundledStyleEntry;
    }

    const bundledBuf = Buffer.from(parts.join('\n'), 'utf-8');
    bundledStyleEntry = precompressEntry(bundledBuf, 'text/css; charset=utf-8', versionKey);
    return bundledStyleEntry;
  }

  return function staticPerfMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api')) return next();

    let reqPath = req.path || '/';
    try {
      reqPath = decodeURIComponent(reqPath);
    } catch {
      return next();
    }
    if (reqPath.includes('\0') || reqPath.includes('..')) return next();

    try {
      if (reqPath === '/style.css') {
        const entry = loadBundledStyleCss();
        return sendCachedEntry(req, res, entry, resolveCacheControl(reqPath, req));
      }

      const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const absPath = path.resolve(resolvedRoot, relPath);
      if (!absPath.startsWith(resolvedRoot + path.sep)) return next();

      const ext = path.extname(absPath).toLowerCase();
      const contentType = TEXT_MIME_MAP[ext];
      if (!contentType) return next();

      let stat;
      try {
        stat = fs.statSync(absPath);
      } catch {
        return next();
      }
      if (!stat.isFile() || stat.size > MAX_RAM_STATIC_BYTES) return next();

      const versionKey = `${stat.mtimeMs}:${stat.size}`;
      let entry = fileCache.get(absPath);
      if (!entry || entry.versionKey !== versionKey) {
        const rawBuf = fs.readFileSync(absPath);
        entry = precompressEntry(rawBuf, contentType, versionKey);
        fileCache.set(absPath, entry);
      }

      return sendCachedEntry(req, res, entry, resolveCacheControl(reqPath, req));
    } catch {
      return next();
    }
  };
}

function createCompressionMiddleware() {
  return function compressionMiddleware(req, res, next) {
    if (req.method === 'HEAD') return next();
    const enc = pickEncoding(req);
    if (enc === 'identity') return next();

    const origSend = res.send.bind(res);
    res.send = function compressedSend(body) {
      if (res._perfCompressed || res.headersSent) {
        return origSend(body);
      }

      const status = res.statusCode || 200;
      if (status === 204 || status === 304 || res.getHeader('Content-Encoding')) {
        res._perfCompressed = true;
        return origSend(body);
      }

      let buf = null;
      if (Buffer.isBuffer(body)) {
        buf = body;
      } else if (typeof body === 'string') {
        buf = Buffer.from(body, 'utf-8');
      } else {
        return origSend(body);
      }

      res._perfCompressed = true;

      if (buf.length < 512) {
        return origSend(body);
      }

      const ct = String(res.getHeader('Content-Type') || '');
      if (ct && !COMPRESSIBLE_CT_RE.test(ct)) {
        return origSend(body);
      }

      try {
        const compressed = enc === 'br'
          ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
          : zlib.gzipSync(buf, { level: 6 });

        if (compressed.length >= buf.length) {
          return origSend(body);
        }

        res.setHeader('Content-Encoding', enc);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', compressed.length);
        return origSend(compressed);
      } catch {
        return origSend(body);
      }
    };

    return next();
  };
}

function apiCacheInvalidationMiddleware(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const activeDb = getActiveDb();
    invalidateDbCache(activeDb);
    res.on('finish', () => invalidateDbCache(activeDb));
  }
  next();
}

module.exports = {
  createStaticPerfMiddleware,
  createCompressionMiddleware,
  apiCacheInvalidationMiddleware
};
