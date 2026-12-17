const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { BlobReader, ZipReader, Uint8ArrayWriter } = require('@zip.js/zip.js');
const { parseStatementBuffer } = require('./finance-parser');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function extractZipEntries(buffer, password = null) {
  const zipReader = new ZipReader(new BlobReader(new Blob([buffer])));
  try {
    const results = [];
    for (const entry of await zipReader.getEntries()) {
      if (entry.directory || !/\.(csv|xlsx|xls)$/i.test(entry.filename)) continue;
      try {
        results.push({ filename: entry.filename, buffer: Buffer.from(await entry.getData(new Uint8ArrayWriter(), { password: password || undefined })) });
      } catch (err) {
        if (/password|encrypted/i.test(err.message)) throw Object.assign(new Error('ZIP_PASSWORD_REQUIRED'), { entryName: entry.filename });
        throw err;
      }
    }
    return results;
  } finally { await zipReader.close(); }
}

function extractPasswordFromText(text) {
  if (!text) return null;
  const s = String(text);
  const m = s.match(/(?:alipay|wechatpay|微信|支付宝)?解压(?:密码|码)\s*[:：为]?\s*([0-9a-zA-Z]{6,16})/i) || s.match(/(?:密码|解压码)\s*[:：为]\s*([0-9a-zA-Z]{6,16})/i);
  return m ? m[1] : null;
}

function detectBillChannel(filename = '', subject = '', sender = '', text = '') {
  const c = `${filename} ${subject} ${sender} ${text}`.toLowerCase();
  return /alipay|支付宝/.test(c) ? 'alipay' : /wechat|微信|tenpay|财付通/.test(c) ? 'wechat' : 'other';
}

function createFinanceEmailService(db, financeService) {
  const run = (sql, params = []) => new Promise((res, rej) => db.run(sql, params, function (err) { err ? rej(err) : res({ changes: this.changes }); }));
  const all = (sql, params = []) => new Promise((res, rej) => db.all(sql, params, (err, rows) => err ? rej(err) : res(rows)));
  const get = async (sql, params = []) => (await all(sql, params))[0];
  let syncing = false;
  const getDefaultEmail = () => String(process.env.FINANCE_EMAIL_USER || process.env.GMAIL_EMAIL || '').trim();

  const ready = (async () => {
    await run(`CREATE TABLE IF NOT EXISTS finance_email_config (id INTEGER PRIMARY KEY CHECK(id = 1), email TEXT DEFAULT '', app_password TEXT DEFAULT '', host TEXT DEFAULT 'imap.gmail.com', port INTEGER DEFAULT 993, secure INTEGER DEFAULT 1, enabled INTEGER DEFAULT 1, auto_sync_interval_hours INTEGER DEFAULT 24, last_sync_at TEXT DEFAULT '', last_sync_status TEXT DEFAULT '', last_sync_message TEXT DEFAULT '', pending_zip_buffer BLOB, pending_zip_info TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
    await run(`INSERT OR IGNORE INTO finance_email_config (id, email) VALUES (1, ?)`, [getDefaultEmail()]);
    await run(`CREATE TABLE IF NOT EXISTS finance_synced_emails (message_id TEXT PRIMARY KEY, subject TEXT, sender TEXT, received_at TEXT, status TEXT, items_count INTEGER DEFAULT 0, synced_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
    await run(`CREATE TABLE IF NOT EXISTS finance_pending_zips (id TEXT PRIMARY KEY, channel TEXT NOT NULL, filename TEXT NOT NULL, subject TEXT, sender TEXT, received_at TEXT, zip_buffer BLOB NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
    await run(`DELETE FROM finance_synced_emails WHERE status = 'processed' AND (items_count IS NULL OR items_count = 0)`);
    try {
      const legacy = await get('SELECT pending_zip_buffer, pending_zip_info FROM finance_email_config WHERE id = 1 AND pending_zip_buffer IS NOT NULL');
      if (legacy?.pending_zip_buffer) {
        const info = legacy.pending_zip_info ? JSON.parse(legacy.pending_zip_info) : {};
        const channel = detectBillChannel(info.filename || '', info.subject || '', info.sender || '');
        await run(`INSERT OR REPLACE INTO finance_pending_zips (id, channel, filename, subject, sender, received_at, zip_buffer) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`legacy_${channel}_1`, channel, info.filename || 'bill.zip', info.subject || '', info.sender || '', info.received_at || new Date().toISOString(), legacy.pending_zip_buffer]);
      }
    } catch {}
  })();

  const clearLegacyZipIfEmpty = async () => {
    if (!(await all('SELECT id FROM finance_pending_zips')).length) {
      await run(`UPDATE finance_email_config SET pending_zip_buffer = NULL, pending_zip_info = NULL WHERE id = 1`);
    }
  };
  const markEmailSynced = async (id, subject, sender, receivedAt, status, itemsCount) => {
    const parts = String(id || '').split('_'), emailUid = parts.length >= 2 && parts[1] !== 'legacy' ? parts[1] : null;
    if (!emailUid) return;
    await run(`INSERT INTO finance_synced_emails (message_id, subject, sender, received_at, status, items_count, synced_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(message_id) DO UPDATE SET status = excluded.status, items_count = excluded.items_count, synced_at = CURRENT_TIMESTAMP`,
      [String(emailUid), subject || '', sender || '', receivedAt || '', status, itemsCount]);
  };

  async function getConfig() {
    await ready;
    const cfg = await get('SELECT * FROM finance_email_config WHERE id = 1');
    let pendingZips = (await all('SELECT id, channel, filename, subject, sender, received_at, created_at FROM finance_pending_zips ORDER BY created_at DESC')) || [];
    if (!pendingZips.length && cfg?.pending_zip_buffer) {
      const info = cfg.pending_zip_info ? JSON.parse(cfg.pending_zip_info) : {};
      pendingZips = [{ id: 'legacy', channel: detectBillChannel(info.filename || '', info.subject || '', info.sender || ''), filename: info.filename || 'bill.zip', subject: info.subject || '', sender: info.sender || '', received_at: info.received_at || null, created_at: cfg.updated_at || null }];
    }
    const alipayPending = pendingZips.filter(p => p.channel === 'alipay'), wechatPending = pendingZips.filter(p => p.channel === 'wechat');
    return {
      email: cfg?.email || getDefaultEmail(), host: cfg?.host || 'imap.gmail.com', port: cfg?.port || 993,
      secure: Boolean(cfg?.secure ?? 1), enabled: Boolean(cfg?.enabled ?? 1),
      has_password: Boolean(cfg?.app_password || process.env.GMAIL_APP_PASSWORD),
      last_sync_at: cfg?.last_sync_at || null, last_sync_status: cfg?.last_sync_status || null, last_sync_message: cfg?.last_sync_message || null,
      pending_zips: pendingZips, has_pending_zip: pendingZips.length > 0,
      has_alipay_pending: alipayPending.length > 0, has_wechat_pending: wechatPending.length > 0,
      alipay_pending: alipayPending, wechat_pending: wechatPending, pending_zip_info: pendingZips[0] || null
    };
  }

  async function updateConfig(input) {
    await ready;
    const cur = await get('SELECT * FROM finance_email_config WHERE id = 1');
    await run(`UPDATE finance_email_config SET email = ?, host = ?, port = ?, secure = ?, enabled = ?, app_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, [
      String(input.email !== undefined ? input.email : (cur?.email || getDefaultEmail())).trim(),
      String(input.host || cur?.host || 'imap.gmail.com').trim(), Number(input.port || cur?.port || 993),
      input.secure !== undefined ? (input.secure ? 1 : 0) : (cur?.secure ?? 1),
      input.enabled !== undefined ? (input.enabled ? 1 : 0) : (cur?.enabled ?? 1),
      input.app_password !== undefined ? String(input.app_password).trim() : (cur?.app_password || '')
    ]);
    return getConfig();
  }

  async function processAttachmentBuffer(buffer, filename, password = null, options = {}) {
    const files = /\.zip$/i.test(filename) ? await extractZipEntries(buffer, password) : (/\.(csv|xlsx|xls)$/i.test(filename) ? [{ filename, buffer }] : []);
    if (!files.length) return { inserted: 0, duplicates: 0, updated: 0, total: 0 };
    let inserted = 0, duplicates = 0, updated = 0, total = 0;
    for (const file of files) {
      const parsed = parseStatementBuffer(file.buffer, options);
      if (parsed.rows?.length) {
        total += parsed.rows.length;
        const r = await financeService.ingest(parsed.rows);
        inserted += r.inserted; duplicates += r.duplicates; updated += r.updated;
      }
    }
    return { inserted, duplicates, updated, total, files_count: files.length };
  }

  async function unlockPendingZip(password, options = {}) {
    await ready;
    if (!password) throw fail('请提供账单解压码');
    let pendingItem = options.id ? await get('SELECT * FROM finance_pending_zips WHERE id = ?', [options.id])
      : options.channel ? await get('SELECT * FROM finance_pending_zips WHERE channel = ? ORDER BY created_at DESC LIMIT 1', [options.channel])
      : await get('SELECT * FROM finance_pending_zips ORDER BY created_at DESC LIMIT 1');
    if (!pendingItem) {
      const cfg = await get('SELECT pending_zip_buffer, pending_zip_info FROM finance_email_config WHERE id = 1');
      if (cfg?.pending_zip_buffer) {
        const info = cfg.pending_zip_info ? JSON.parse(cfg.pending_zip_info) : {};
        pendingItem = { id: 'legacy', channel: detectBillChannel(info.filename || '', info.subject || '', info.sender || ''), filename: info.filename || 'bill.zip', zip_buffer: cfg.pending_zip_buffer };
      }
    }
    if (!pendingItem?.zip_buffer) throw fail('当前没有待解压的账单文件');
    const result = await processAttachmentBuffer(pendingItem.zip_buffer, pendingItem.filename, password, options);
    if (pendingItem.id !== 'legacy') await run('DELETE FROM finance_pending_zips WHERE id = ?', [pendingItem.id]);
    await clearLegacyZipIfEmpty();
    await markEmailSynced(pendingItem.id, pendingItem.subject, pendingItem.sender, pendingItem.received_at, 'imported', (result.inserted || 0) + (result.duplicates || 0) + (result.updated || 0));
    const channelLabel = pendingItem.channel === 'alipay' ? '支付宝' : pendingItem.channel === 'wechat' ? '微信支付' : '账单';
    const statusMsg = `已成功解压导入【${channelLabel}】：新增 ${result.inserted} 笔，重复跳过 ${result.duplicates} 笔`;
    await run(`UPDATE finance_email_config SET last_sync_status = 'success', last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, [statusMsg]);
    return { success: true, ...result, channel: pendingItem.channel, filename: pendingItem.filename, message: statusMsg, remaining_pending: (await getConfig()).pending_zips };
  }

  async function deletePendingZip(id) {
    await ready;
    const item = await get('SELECT id, subject, sender, received_at FROM finance_pending_zips WHERE id = ?', [id]);
    await run('DELETE FROM finance_pending_zips WHERE id = ?', [id]);
    await markEmailSynced(id, item?.subject, item?.sender, item?.received_at, 'ignored', 0);
    await clearLegacyZipIfEmpty();
    return getConfig();
  }

  async function syncEmails(options = {}) {
    await ready;
    if (syncing) throw fail('已有邮箱同步任务在运行中，请稍候');
    syncing = true;
    try {
      const cfg = await get('SELECT * FROM finance_email_config WHERE id = 1');
      const effectiveEmail = String(cfg?.email || getDefaultEmail()).trim();
      if (!effectiveEmail) throw fail('请先配置同步邮箱地址 (FINANCE_EMAIL_USER)');
      const effectivePassword = String(cfg?.app_password || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
      if (!effectivePassword) throw fail('请先配置 Gmail 应用专用密码 (App Password)');
      const client = new ImapFlow({ host: cfg.host, port: cfg.port, secure: Boolean(cfg.secure), auth: { user: effectiveEmail, pass: effectivePassword }, logger: false });
      client.on('error', err => console.warn('[IMAP Flow Warning]:', err.message));
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      const passwordsFound = options.password ? [options.password] : [];
      const results = { emails_scanned: 0, bills_found: 0, inserted: 0, duplicates: 0, updated: 0, pending_password: false, pending_list: [] };

      try {
        const uidSet = new Set();
        for (const q of [{ from: 'alipay' }, { from: 'wechat' }, { from: 'tenpay' }, { subject: '支付宝' }, { subject: '微信' }, { subject: '账单' }, { subject: '流水' }, { subject: '明细' }, { subject: '支付' }, { subject: '电子回单' }]) {
          try { (await client.search(q, { uid: true }) || []).forEach(u => uidSet.add(Number(u))); } catch {}
        }
        const exists = client.mailbox?.exists || 0;
        if (exists > 0) {
          try {
            for await (const msg of client.fetch(`${Math.max(1, exists - 59)}:*`, { envelope: true, uid: true })) {
              const txt = `${msg.envelope?.subject || ''} ${(msg.envelope?.from || []).map(f => `${f.name || ''} ${f.address || ''}`).join(' ')}`;
              if (/账单|流水|明细|alipay|wechat|tenpay|支付宝|微信/i.test(txt)) uidSet.add(Number(msg.uid));
            }
          } catch {}
        }
        const candidateUids = Array.from(uidSet).sort((a, b) => b - a), billsToProcess = [];
        if (candidateUids.length) {
          try {
            for await (const msg of client.fetch(candidateUids.join(','), { uid: true, envelope: true }, { uid: true })) {
              const c = `${msg.envelope?.subject || ''} ${(msg.envelope?.from || []).map(f => `${f.name || ''} ${f.address || ''}`).join(' ')}`.toLowerCase();
              if (/账单|流水|明细|电子回单|解压码|解压密码|service@mail\.alipay\.com|wechatpay@tencent\.com/.test(c) || (/支付宝|alipay/.test(c) && /交易|消费|转账|收益/.test(c)) || (/微信|wechat/.test(c) && /支付|转账|回单/.test(c))) billsToProcess.push(msg.uid);
            }
          } catch { billsToProcess.push(...candidateUids.slice(0, 15)); }
        }
        billsToProcess.sort((a, b) => b - a);

        for (const uid of billsToProcess) {
          if (!options.force && await get("SELECT message_id FROM finance_synced_emails WHERE message_id = ? AND status IN ('imported', 'ignored')", [String(uid)])) continue;
          if (!options.force && await get('SELECT id FROM finance_pending_zips WHERE id LIKE ?', [`%_${uid}_%`])) { results.bills_found++; results.pending_password = true; continue; }
          results.emails_scanned++;
          let parsed;
          try { const { content } = await client.download(String(uid), undefined, { uid: true }); parsed = await simpleParser(content); }
          catch (e) { console.warn(`Failed to download email uid ${uid}:`, e.message); continue; }
          const pw = extractPasswordFromText(`${parsed.subject || ''} ${parsed.text || ''}`);
          if (pw && !passwordsFound.includes(pw)) passwordsFound.push(pw);
          const billAtts = (parsed.attachments || []).filter(a => /\.(zip|csv|xlsx|xls)$/i.test(a.filename || '') || /账单|流水|明细|alipay|wechat|支付/i.test(a.filename || ''));
          const wcMatch = (parsed.html || parsed.text || '').match(/https:\/\/tenpay\.wechatpay\.cn\/userroll\/userbilldownload\/downloadfilefromemail\?[^\s"'<>]+/i) || (parsed.html || parsed.text || '').match(/https?:\/\/[^\s"'<>]*tenpay\.wechatpay\.cn[^\s"'<>]+/i);
          if (wcMatch) {
            try {
              const lr = await fetch(wcMatch[0], { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' } });
              if (lr.ok) {
                let linkFn = '微信支付账单流水文件.zip';
                const fnM = (lr.headers.get('content-disposition') || '').match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
                if (fnM) try { linkFn = decodeURIComponent(fnM[1]); } catch {}
                billAtts.push({ filename: linkFn, content: Buffer.from(await lr.arrayBuffer()) });
              }
            } catch (e) { console.warn('Failed to fetch WeChat bill from link:', e.message); }
          }
          let emailDirectCount = 0, hasPendingZipInEmail = false;
          for (let i = 0; i < billAtts.length; i++) {
            const att = billAtts[i], channel = detectBillChannel(att.filename, parsed.subject, parsed.from?.text, parsed.text);
            results.bills_found++;
            let processed = false, lastErr = null;
            for (const candidatePw of [null, ...passwordsFound]) {
              try {
                const st = await processAttachmentBuffer(att.content, att.filename, candidatePw, options);
                results.inserted += st.inserted; results.duplicates += st.duplicates; results.updated += st.updated;
                emailDirectCount += (st.inserted || 0) + (st.duplicates || 0) + (st.updated || 0);
                processed = true; break;
              } catch (err) { lastErr = err; if (err.message !== 'ZIP_PASSWORD_REQUIRED') break; }
            }
            if (!processed && lastErr?.message === 'ZIP_PASSWORD_REQUIRED') {
              hasPendingZipInEmail = true;
              const pendingId = `${channel}_${uid}_${i}`, pendingInfo = { id: pendingId, channel, filename: att.filename, subject: parsed.subject || '', sender: parsed.from?.text || '', received_at: parsed.date?.toISOString() || new Date().toISOString() };
              await run(`INSERT OR REPLACE INTO finance_pending_zips (id, channel, filename, subject, sender, received_at, zip_buffer) VALUES (?, ?, ?, ?, ?, ?, ?)`, [pendingId, channel, att.filename, pendingInfo.subject, pendingInfo.sender, pendingInfo.received_at, att.content]);
              await run(`UPDATE finance_email_config SET pending_zip_buffer = ?, pending_zip_info = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, [att.content, JSON.stringify(pendingInfo)]);
              results.pending_password = true; results.pending_list.push(pendingInfo);
            }
          }
          const emailStatus = hasPendingZipInEmail ? 'pending_password' : (emailDirectCount > 0 || billAtts.length > 0) ? 'imported' : 'processed';
          await run(`INSERT INTO finance_synced_emails (message_id, subject, sender, received_at, status, items_count, synced_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(message_id) DO UPDATE SET status = excluded.status, items_count = excluded.items_count, synced_at = CURRENT_TIMESTAMP`,
            [String(uid), parsed.subject || '', parsed.from?.text || '', parsed.date?.toISOString() || '', emailStatus, emailDirectCount]);
        }
        lock.release();
      } finally { await client.logout(); }

      const allPending = await all('SELECT id, channel, filename FROM finance_pending_zips');
      const parts = [...(allPending.some(p => p.channel === 'alipay') ? ['支付宝'] : []), ...(allPending.some(p => p.channel === 'wechat') ? ['微信支付'] : [])];
      const statusMsg = allPending.length ? `检测到待解压账单（${parts.join('、')}），等待输入解压码` : `同步完成：扫描到 ${results.emails_scanned} 封相关邮件，发现 ${results.bills_found} 个账单，新增入账 ${results.inserted} 笔，跳过重复 ${results.duplicates} 笔`;
      await run(`UPDATE finance_email_config SET last_sync_at = CURRENT_TIMESTAMP, last_sync_status = ?, last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, [results.pending_password ? 'pending_password' : 'success', statusMsg]);
      return { success: true, ...results, pending_zips: (await getConfig()).pending_zips, message: statusMsg };
    } catch (error) {
      await run(`UPDATE finance_email_config SET last_sync_at = CURRENT_TIMESTAMP, last_sync_status = 'error', last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`, [error.message]);
      throw error;
    } finally { syncing = false; }
  }

  return { getConfig, updateConfig, syncEmails, unlockPendingZip, deletePendingZip, extractPasswordFromText, extractZipEntries, processAttachmentBuffer, detectBillChannel };
}

module.exports = { createFinanceEmailService, extractPasswordFromText, extractZipEntries, detectBillChannel };
