const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { BlobReader, ZipReader, Uint8ArrayWriter } = require('@zip.js/zip.js');
const { parseStatementBuffer } = require('./finance-parser');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function extractZipEntries(buffer, password = null) {
    const blob = new Blob([buffer]);
    const zipReader = new ZipReader(new BlobReader(blob));
    try {
        const entries = await zipReader.getEntries();
        const results = [];
        for (const entry of entries) {
            if (entry.directory) continue;
            if (/\.(csv|xlsx|xls)$/i.test(entry.filename)) {
                try {
                    const bytes = await entry.getData(new Uint8ArrayWriter(), { password: password || undefined });
                    results.push({
                        filename: entry.filename,
                        buffer: Buffer.from(bytes)
                    });
                } catch (err) {
                    if (/password|encrypted/i.test(err.message)) {
                        const error = new Error('ZIP_PASSWORD_REQUIRED');
                        error.entryName = entry.filename;
                        throw error;
                    }
                    throw err;
                }
            }
        }
        return results;
    } finally {
        await zipReader.close();
    }
}

function extractPasswordFromText(text) {
    if (!text) return null;
    const str = String(text);
    const m = str.match(/(?:alipay|wechatpay)?解压(?:密码|码)\s*[:：=为]?\s*([0-9a-zA-Z]{6,16})/i)
           || str.match(/(?:密码|解压码)\s*[:：=为]\s*([0-9a-zA-Z]{6,16})/i);
    return m ? m[1] : null;
}

function createFinanceEmailService(db, financeService) {
    const run = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function (err) { err ? reject(err) : resolve({ changes: this.changes }); }));
    const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
    const get = async (sql, params = []) => (await all(sql, params))[0];

    let syncing = false;

    const ready = (async () => {
        await run(`CREATE TABLE IF NOT EXISTS finance_email_config (
            id INTEGER PRIMARY KEY CHECK(id = 1),
            email TEXT DEFAULT 'user@example.com',
            app_password TEXT DEFAULT '',
            host TEXT DEFAULT 'imap.gmail.com',
            port INTEGER DEFAULT 993,
            secure INTEGER DEFAULT 1,
            enabled INTEGER DEFAULT 1,
            auto_sync_interval_hours INTEGER DEFAULT 24,
            last_sync_at TEXT DEFAULT '',
            last_sync_status TEXT DEFAULT '',
            last_sync_message TEXT DEFAULT '',
            pending_zip_buffer BLOB,
            pending_zip_info TEXT,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`INSERT OR IGNORE INTO finance_email_config (id, email) VALUES (1, 'user@example.com')`);
        await run(`CREATE TABLE IF NOT EXISTS finance_synced_emails (
            message_id TEXT PRIMARY KEY,
            subject TEXT,
            sender TEXT,
            received_at TEXT,
            status TEXT,
            items_count INTEGER DEFAULT 0,
            synced_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);
    })();

    async function getConfig() {
        await ready;
        const cfg = await get('SELECT * FROM finance_email_config WHERE id = 1');
        return {
            email: cfg?.email || 'user@example.com',
            host: cfg?.host || 'imap.gmail.com',
            port: cfg?.port || 993,
            secure: Boolean(cfg?.secure ?? 1),
            enabled: Boolean(cfg?.enabled ?? 1),
            has_password: Boolean(cfg?.app_password),
            last_sync_at: cfg?.last_sync_at || null,
            last_sync_status: cfg?.last_sync_status || null,
            last_sync_message: cfg?.last_sync_message || null,
            has_pending_zip: Boolean(cfg?.pending_zip_buffer),
            pending_zip_info: cfg?.pending_zip_info ? JSON.parse(cfg.pending_zip_info) : null
        };
    }

    async function updateConfig(input) {
        await ready;
        const current = await get('SELECT * FROM finance_email_config WHERE id = 1');
        const email = String(input.email || current?.email || 'user@example.com').trim();
        const host = String(input.host || current?.host || 'imap.gmail.com').trim();
        const port = Number(input.port || current?.port || 993);
        const secure = input.secure !== undefined ? (input.secure ? 1 : 0) : (current?.secure ?? 1);
        const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : (current?.enabled ?? 1);
        const app_password = input.app_password !== undefined ? String(input.app_password).trim() : (current?.app_password || '');

        await run(`UPDATE finance_email_config SET
            email = ?, host = ?, port = ?, secure = ?, enabled = ?, app_password = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = 1`, [email, host, port, secure, enabled, app_password]);

        return getConfig();
    }

    async function processAttachmentBuffer(buffer, filename, password = null, options = {}) {
        let files = [];
        if (/\.zip$/i.test(filename)) {
            files = await extractZipEntries(buffer, password);
        } else if (/\.(csv|xlsx|xls)$/i.test(filename)) {
            files = [{ filename, buffer }];
        }
        if (!files.length) return { inserted: 0, duplicates: 0, updated: 0, total: 0 };

        let totalInserted = 0, totalDuplicates = 0, totalUpdated = 0, totalRows = 0;
        for (const file of files) {
            const parsed = parseStatementBuffer(file.buffer, options);
            if (parsed.rows && parsed.rows.length) {
                totalRows += parsed.rows.length;
                const ingestResult = await financeService.ingest(parsed.rows);
                totalInserted += ingestResult.inserted;
                totalDuplicates += ingestResult.duplicates;
                totalUpdated += ingestResult.updated;
            }
        }
        return {
            inserted: totalInserted,
            duplicates: totalDuplicates,
            updated: totalUpdated,
            total: totalRows,
            files_count: files.length
        };
    }

    async function unlockPendingZip(password, options = {}) {
        await ready;
        const cfg = await get('SELECT pending_zip_buffer, pending_zip_info FROM finance_email_config WHERE id = 1');
        if (!cfg?.pending_zip_buffer) throw fail('当前没有待解压的账单文件');
        if (!password) throw fail('请提供账单解压码');

        const info = cfg.pending_zip_info ? JSON.parse(cfg.pending_zip_info) : {};
        const buffer = cfg.pending_zip_buffer;

        const result = await processAttachmentBuffer(buffer, info.filename || 'bill.zip', password, options);

        // Success, clear pending
        await run(`UPDATE finance_email_config SET pending_zip_buffer = NULL, pending_zip_info = NULL, last_sync_status = 'success', last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
            [`已成功解压导入：新增 ${result.inserted} 笔，重复跳过 ${result.duplicates} 笔`]);

        return {
            success: true,
            ...result,
            message: `成功解压并同步：新增 ${result.inserted} 笔，跳过 ${result.duplicates} 笔重复流水`
        };
    }

    async function syncEmails(options = {}) {
        await ready;
        if (syncing) throw fail('已有邮箱同步任务在运行中，请稍候');
        syncing = true;

        try {
            const cfg = await get('SELECT * FROM finance_email_config WHERE id = 1');
            if (!cfg.app_password) {
                throw fail('请先配置 Gmail 应用专用密码 (App Password)');
            }

            const client = new ImapFlow({
                host: cfg.host,
                port: cfg.port,
                secure: Boolean(cfg.secure),
                auth: {
                    user: cfg.email,
                    pass: String(cfg.app_password || '').replace(/\s+/g, '')
                },
                logger: false
            });

            await client.connect();
            const lock = await client.getMailboxLock('INBOX');

            const passwordsFound = [];
            if (options.password) passwordsFound.push(options.password);

            const pendingZips = [];
            const results = {
                emails_scanned: 0,
                bills_found: 0,
                inserted: 0,
                duplicates: 0,
                updated: 0,
                pending_password: false,
                pending_info: null
            };

            try {
                // Search for candidate bill emails or password emails
                // We search unseen or recent emails
                const searchCriteria = {
                    or: [
                        { from: 'service@mail.alipay.com' },
                        { from: 'alipay' },
                        { from: 'wechat' },
                        { body: '账单' },
                        { body: '解压密码' }
                    ]
                };

                // Fetch recent messages (up to 50 most recent)
                const startSeq = Math.max(1, (client.mailbox?.exists || 50) - 50);
                const seqRange = `${startSeq}:*`;
                const messageList = [];
                for await (const message of client.fetch(seqRange, { envelope: true, uid: true, flags: true, bodyStructure: true })) {
                    const subject = message.envelope?.subject || '';
                    const fromAddr = (message.envelope?.from || []).map(f => `${f.name || ''} ${f.address || ''}`).join(' ');
                    const isCandidate = /账单|流水|明细|alipay|wechat|支付|解压码|解压密码/i.test(`${subject} ${fromAddr}`);
                    if (isCandidate) {
                        messageList.push(message);
                    }
                }

                results.emails_scanned = messageList.length;

                // Process in reverse (newest first)
                messageList.reverse();

                for (const msg of messageList) {
                    const already = await get('SELECT message_id FROM finance_synced_emails WHERE message_id = ?', [String(msg.uid)]);
                    if (already) continue;

                    // Download source with uid: true
                    const { content } = await client.download(String(msg.uid), undefined, { uid: true });
                    const parsed = await simpleParser(content);

                    // 1. Check for password text in email subject or body (e.g. self-sent "alipay解压密码123456")
                    const pw = extractPasswordFromText(`${parsed.subject} ${parsed.text}`);
                    if (pw && !passwordsFound.includes(pw)) {
                        passwordsFound.push(pw);
                    }

                    // 2. Check for bill attachments
                    const billAttachments = (parsed.attachments || []).filter(att =>
                        /\.(zip|csv|xlsx|xls)$/i.test(att.filename || '') ||
                        /账单|流水|明细|alipay|wechat/i.test(att.filename || '')
                    );

                    // Also check for WeChat Pay download link in HTML or text
                    const wechatLinkMatch = (parsed.html || parsed.text || '').match(/https:\/\/tenpay\.wechatpay\.cn\/userroll\/userbilldownload\/downloadfilefromemail\?[^\s"'<>]+/i);
                    if (wechatLinkMatch) {
                        try {
                            const linkRes = await fetch(wechatLinkMatch[0]);
                            if (linkRes.ok) {
                                const buf = Buffer.from(await linkRes.arrayBuffer());
                                billAttachments.push({
                                    filename: '微信支付账单流水文件.zip',
                                    content: buf
                                });
                            }
                        } catch (e) {
                            console.warn('Failed to fetch WeChat bill from link:', e.message);
                        }
                    }

                    for (const att of billAttachments) {
                        results.bills_found++;
                        let processed = false;

                        // Try each candidate password (including null/empty for unencrypted)
                        const candidatePasswords = [null, ...passwordsFound];
                        let lastErr = null;

                        for (const candidatePw of candidatePasswords) {
                            try {
                                const ingestStats = await processAttachmentBuffer(att.content, att.filename, candidatePw, options);
                                results.inserted += ingestStats.inserted;
                                results.duplicates += ingestStats.duplicates;
                                results.updated += ingestStats.updated;
                                processed = true;
                                break;
                            } catch (err) {
                                lastErr = err;
                                if (err.message !== 'ZIP_PASSWORD_REQUIRED') break;
                            }
                        }

                        if (!processed && lastErr?.message === 'ZIP_PASSWORD_REQUIRED') {
                            // Needs password! Save to pending
                            const pendingInfo = {
                                filename: att.filename,
                                subject: parsed.subject,
                                sender: parsed.from?.text,
                                received_at: parsed.date?.toISOString()
                            };
                            await run(`UPDATE finance_email_config SET pending_zip_buffer = ?, pending_zip_info = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
                                [att.content, JSON.stringify(pendingInfo)]);
                            results.pending_password = true;
                            results.pending_info = pendingInfo;
                        }
                    }

                    await run(`INSERT INTO finance_synced_emails (message_id, subject, sender, received_at, status) VALUES (?, ?, ?, ?, ?)`,
                        [String(msg.uid), parsed.subject || '', parsed.from?.text || '', parsed.date?.toISOString() || '', 'processed']);
                }

                lock.release();
            } finally {
                await client.logout();
            }

            const statusMsg = results.pending_password
                ? `检测到新账单附件【${results.pending_info.filename}】，等待输入解压码`
                : `同步完成：扫描 ${results.emails_scanned} 封邮件，发现 ${results.bills_found} 个账单，新增入账 ${results.inserted} 笔，跳过重复 ${results.duplicates} 笔`;

            await run(`UPDATE finance_email_config SET last_sync_at = CURRENT_TIMESTAMP, last_sync_status = ?, last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
                [results.pending_password ? 'pending_password' : 'success', statusMsg]);

            return {
                success: true,
                ...results,
                message: statusMsg
            };
        } catch (error) {
            await run(`UPDATE finance_email_config SET last_sync_at = CURRENT_TIMESTAMP, last_sync_status = 'error', last_sync_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
                [error.message]);
            throw error;
        } finally {
            syncing = false;
        }
    }

    return {
        getConfig,
        updateConfig,
        syncEmails,
        unlockPendingZip,
        extractPasswordFromText,
        extractZipEntries,
        processAttachmentBuffer
    };
}

module.exports = {
    createFinanceEmailService,
    extractPasswordFromText,
    extractZipEntries
};
