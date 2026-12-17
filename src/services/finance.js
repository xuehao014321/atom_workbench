const { randomUUID } = require('node:crypto');
const { CURRENCIES, DEFAULT_RATES, convertAmount, currencyCode, toMinor, today, validDate, parseBillText, parseBillTextSmart, parseBillImage, csvCandidates, parseStatementBuffer, hash, merchantKey, guessCategory, guessCategorySmart, deconstructTransaction, enrichTransactionsBatchAI, isTestEnv } = require('./finance-parser');
const { classifyNotificationCapture } = require('./finance-notification-rules');
const { createFinanceEmailService } = require('./finance-email');
const COLUMNS = {
    currency: "TEXT DEFAULT 'CNY'", amount_minor: 'INTEGER', account_id: 'TEXT', transfer_account_id: 'TEXT', destination_amount_minor: 'INTEGER',
    merchant: "TEXT DEFAULT ''", source: "TEXT DEFAULT 'manual'", external_id: "TEXT DEFAULT ''", status: "TEXT DEFAULT 'confirmed'",
    warnings: "TEXT DEFAULT '[]'", raw_text: "TEXT DEFAULT ''", refund_of: 'TEXT', duplicate_of: 'TEXT', deleted_at: 'TEXT', updated_at: 'TEXT', original_currency: 'TEXT', original_amount_minor: 'INTEGER',
    source_app: "TEXT DEFAULT ''", captured_at: 'TEXT', parse_method: "TEXT DEFAULT ''",
    payment_method: "TEXT DEFAULT ''", order_status: "TEXT DEFAULT ''", merchant_order_id: "TEXT DEFAULT ''",
    product_desc: "TEXT DEFAULT ''", discount_info: "TEXT DEFAULT ''", manual_edited: 'INTEGER DEFAULT 0'
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createFinanceService(db) {
    const run = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function(err) { err ? reject(err) : resolve({ changes: this.changes }); }));
    const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
    const get = async (sql, params = []) => (await all(sql, params))[0];
    let queue = Promise.resolve();
    const serial = work => { const next = queue.then(() => ready).then(work); queue = next.catch(() => {}); return next; };
    const ready = (async () => {
        await run('CREATE TABLE IF NOT EXISTS money_records (id TEXT PRIMARY KEY, flow TEXT, amount REAL, category TEXT, date TEXT, note TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
        const existing = new Set((await all('PRAGMA table_info(money_records)')).map(c => c.name));
        for (const [name, type] of Object.entries(COLUMNS)) if (!existing.has(name)) await run(`ALTER TABLE money_records ADD COLUMN ${name} ${type}`);
        await run("UPDATE money_records SET currency = 'CNY' WHERE currency IS NULL OR currency = ''");
        await run("UPDATE money_records SET amount_minor = CAST(ROUND(amount * CASE WHEN currency = 'JPY' THEN 1 ELSE 100 END) AS INTEGER) WHERE amount_minor IS NULL AND amount > 0 AND COALESCE(status, 'confirmed') != 'needs_review'");
        await run("CREATE TABLE IF NOT EXISTS finance_accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, institution TEXT DEFAULT '', kind TEXT DEFAULT 'bank', currency TEXT NOT NULL, card_suffix TEXT DEFAULT '', opening_balance_minor INTEGER, archived INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
        await run("CREATE TABLE IF NOT EXISTS finance_preferences (id INTEGER PRIMARY KEY CHECK(id = 1), default_currency TEXT NOT NULL DEFAULT 'CNY', display_currency TEXT NOT NULL DEFAULT 'CNY', budgets TEXT NOT NULL DEFAULT '{}', rates TEXT NOT NULL DEFAULT '{}')");
        await run('INSERT OR IGNORE INTO finance_preferences (id) VALUES (1)');
        const prefCols = new Set((await all('PRAGMA table_info(finance_preferences)')).map(c => c.name));
        if (!prefCols.has('display_currency')) await run("ALTER TABLE finance_preferences ADD COLUMN display_currency TEXT DEFAULT 'CNY'");
        if (!prefCols.has('rates')) await run("ALTER TABLE finance_preferences ADD COLUMN rates TEXT DEFAULT '{}'");
        await run('CREATE TABLE IF NOT EXISTS finance_merchant_rules (merchant_key TEXT PRIMARY KEY, merchant TEXT NOT NULL, category TEXT NOT NULL)');
        await run('CREATE TABLE IF NOT EXISTS finance_import_keys (import_key TEXT PRIMARY KEY, transaction_id TEXT NOT NULL)');
        await run(`CREATE TABLE IF NOT EXISTS finance_notification_logs (
            id TEXT PRIMARY KEY,
            received_at TEXT NOT NULL,
            source TEXT DEFAULT 'notification',
            channel TEXT DEFAULT 'other',
            message_type TEXT DEFAULT 'normal',
            app TEXT DEFAULT '',
            title TEXT DEFAULT '',
            subtitle TEXT DEFAULT '',
            body TEXT DEFAULT '',
            idempotency_key TEXT DEFAULT '',
            raw_payload TEXT DEFAULT '',
            http_status INTEGER DEFAULT 200,
            outcome TEXT NOT NULL,
            reason TEXT DEFAULT '',
            parse_method TEXT DEFAULT '',
            matched_rule TEXT DEFAULT '',
            record_id TEXT DEFAULT '',
            extracted_json TEXT DEFAULT '{}',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        const notifCols = new Set((await all('PRAGMA table_info(finance_notification_logs)')).map(c => c.name));
        if (!notifCols.has('channel')) await run("ALTER TABLE finance_notification_logs ADD COLUMN channel TEXT DEFAULT 'other'");
        if (!notifCols.has('message_type')) await run("ALTER TABLE finance_notification_logs ADD COLUMN message_type TEXT DEFAULT 'normal'");
        await run('CREATE INDEX IF NOT EXISTS idx_finance_date ON money_records(date, status)');
        await run('CREATE INDEX IF NOT EXISTS idx_finance_notif_logs_created ON finance_notification_logs(created_at DESC)');
        await run('CREATE INDEX IF NOT EXISTS idx_finance_notif_logs_bucket ON finance_notification_logs(channel, message_type, created_at DESC)');
        const legacyNotifs = await all("SELECT id, source, app, title, subtitle, body, outcome, reason, matched_rule FROM finance_notification_logs WHERE channel IS NULL OR channel = '' OR message_type IS NULL OR message_type = ''");
        for (const item of legacyNotifs) {
            const c = classifyNotificationCapture(item);
            await run('UPDATE finance_notification_logs SET channel = ?, message_type = ? WHERE id = ?', [c.channel, c.message_type, item.id]);
        }
    })();
    function extractRawRecordFields(r) {
        let merchant = r.merchant || '';
        let product_desc = r.product_desc || '';
        let rawCategory = r.category || '';
        let note = r.note || '';
        if (r.raw_text && r.raw_text.includes('|')) {
            const cells = r.raw_text.split('|').map(s => s.trim());
            if (cells.length >= 11 && /^\d{4}-\d{2}-\d{2}/.test(cells[0])) {
                if (cells.length >= 12 && ['支出', '收入', '不计收支', ''].includes(cells[5])) {
                    rawCategory = cells[1] || rawCategory;
                    merchant = cells[2] || merchant;
                    product_desc = cells[4] || product_desc;
                    note = cells[11] || note;
                } else if (['支出', '收入', '/', '中性交易'].includes(cells[4])) {
                    rawCategory = cells[1] || rawCategory;
                    merchant = cells[2] || merchant;
                    product_desc = cells[3] || product_desc;
                    note = cells[10] || note;
                }
            }
        }
        return { merchant, product_desc, note, flow: r.flow, rawCategory };
    }
    function decorate(row) {
        if (!row) return row;
        let warnings; try { warnings = JSON.parse(row.warnings || '[]'); } catch { warnings = []; }
        return { ...row, warnings, amount: row.amount_minor == null ? null : row.amount_minor / 10 ** CURRENCIES[row.currency] };
    }
    async function preferences() {
        await ready;
        const p = await get('SELECT * FROM finance_preferences WHERE id = 1');
        let customRates = {};
        try { customRates = JSON.parse(p.rates || '{}'); } catch {}
        return {
            default_currency: p.default_currency || 'CNY',
            display_currency: p.display_currency || 'CNY',
            budgets: JSON.parse(p.budgets || '{}'),
            rates: { ...DEFAULT_RATES, ...customRates }
        };
    }
    async function transactions() { await ready; return (await all('SELECT * FROM money_records WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC, id DESC')).map(decorate); }
    async function accounts() {
        await ready;
        const [rows, records] = await Promise.all([all('SELECT * FROM finance_accounts ORDER BY archived, created_at, id'), transactions()]);
        return rows.map(account => {
            let change = 0;
            for (const r of records.filter(r => r.status === 'confirmed')) {
                if (r.account_id === account.id) change += ['income', 'refund'].includes(r.flow) ? r.amount_minor : -r.amount_minor;
                if (r.flow === 'transfer' && r.transfer_account_id === account.id) change += r.destination_amount_minor;
            }
            return { ...account, recorded_change_minor: change, balance_minor: account.opening_balance_minor == null ? null : account.opening_balance_minor + change };
        });
    }
    async function normalize(input, existing = null) {
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('记录格式不正确');
        const prefs = await preferences();
        const data = { ...(existing || {}), ...input };
        const currency = currencyCode(data.currency || prefs.default_currency);
        if (!currency) throw fail('请选择支持的币种');
        const flow = ({ 支出: 'expense', 收入: 'income', 转账: 'transfer', 退款: 'refund' })[data.flow] || data.flow || 'expense';
        let status = data.status || 'confirmed';
        if (!['income', 'expense', 'refund', 'transfer'].includes(flow)) throw fail('收支类型无效');
        if (!['confirmed', 'needs_review', 'pending', 'excluded'].includes(status)) throw fail('记录状态无效');
        let minor;
        if (Object.hasOwn(input, 'amount')) minor = input.amount === null || input.amount === '' ? null : toMinor(input.amount, currency);
        else if (existing) minor = existing.amount_minor;
        else minor = Number.isSafeInteger(input.amount_minor) ? input.amount_minor : null;
        if (minor === 0 && ['needs_review', 'excluded'].includes(status)) minor = null;
        if (existing && existing.currency !== currency && !Object.hasOwn(input, 'amount')) throw fail('修改币种时请同时确认金额');
        if (minor != null && (!Number.isSafeInteger(minor) || minor <= 0 || minor > 1e13)) throw fail('交易金额必须大于零');
        if (minor == null && !['needs_review', 'excluded'].includes(status)) throw fail('请填写交易金额');
        const date = String(data.date || today());
        if (!validDate(date)) throw fail('日期无效');
        const account_id = data.account_id || null;
        const account = account_id ? await get('SELECT * FROM finance_accounts WHERE id = ?', [account_id]) : null;
        if (account_id && !account) throw fail('账户不存在');
        if (account && account.currency !== currency) throw fail('交易币种必须与账户币种一致；换汇请使用账户转账');
        const transfer_account_id = flow === 'transfer' ? data.transfer_account_id || null : null;
        let destination_amount_minor = null;
        if (transfer_account_id) {
            const target = await get('SELECT * FROM finance_accounts WHERE id = ?', [transfer_account_id]);
            if (!target || !account || target.id === account.id) throw fail('请选择两个不同的账户');
            destination_amount_minor = target.currency === currency ? minor : data.destination_amount ? toMinor(data.destination_amount, target.currency) : existing?.transfer_account_id === transfer_account_id ? existing.destination_amount_minor : null;
            if ((!destination_amount_minor || destination_amount_minor <= 0) && status === 'confirmed') throw fail('跨币种转账请填写实际到账金额');
        }
        const warningsList = Array.isArray(data.warnings) ? [...data.warnings] : [];
        if (flow === 'transfer' && (!account_id || !transfer_account_id)) {
            if (['statement', 'notification'].includes(data.source) || data.imported) {
                status = 'needs_review';
                if (!warningsList.includes('转账流水需核对转出和转入账户')) warningsList.push('转账流水需核对转出和转入账户');
            } else if (status === 'confirmed') {
                throw fail('转账需要选择转出和转入账户');
            }
        }
        const refund_of = flow === 'refund' ? data.refund_of || null : null;
        let merchant = String(data.merchant || '').trim().slice(0, 100);
        let product_desc = String(data.product_desc || existing?.product_desc || '').trim().slice(0, 200);
        let note = String(data.note || '').slice(0, 1000);
        let category = String(data.category || '').trim().slice(0, 60);

        if (!category || category === '未分类' || /\*{2,}/.test(merchant) || /^(美团平台商户|美团|大众点评|北京三快在线科技有限公司|收钱吧|拉卡拉|富友支付|银联商户|抖音生活服务商家|抖音电商商家|小红书)$/.test(merchant)) {
            const deconstructed = deconstructTransaction({ merchant, product_desc, note, flow, rawCategory: category });
            merchant = deconstructed.merchant;
            product_desc = deconstructed.product_desc;
            if (!category || category === '未分类') category = deconstructed.category;
        }
        if (!category) category = guessCategorySmart({ merchant, product_desc, note, flow });
        if (refund_of) {
            const original = await get("SELECT * FROM money_records WHERE id = ? AND deleted_at IS NULL AND flow = 'expense' AND status = 'confirmed'", [refund_of]);
            if (!original || original.currency !== currency || (original.account_id || null) !== account_id) throw fail('退款必须关联相同账户、相同币种的支出');
            const refunded = await get("SELECT COALESCE(SUM(amount_minor),0) AS total FROM money_records WHERE refund_of = ? AND id != ? AND deleted_at IS NULL AND status = 'confirmed'", [refund_of, data.id || '']);
            if (status === 'confirmed' && minor + refunded.total > original.amount_minor) throw fail('累计退款不能超过原消费金额');
            category = original.category;
        }
        if (existing) {
            const refunds = await get('SELECT COUNT(*) AS count, COALESCE(SUM(amount_minor),0) AS total FROM money_records WHERE refund_of = ? AND deleted_at IS NULL', [existing.id]);
            if (refunds.count && (currency !== existing.currency || account_id !== (existing.account_id || null) || flow !== 'expense' || status !== 'confirmed' || minor < refunds.total)) throw fail('请先处理关联退款，再修改原消费的账户、币种、类型或金额');
        }
        const original_currency = data.original_currency ? currencyCode(data.original_currency) : null;
        if (data.original_currency && !original_currency) throw fail('原始交易币种无效');
        if (existing?.original_currency && original_currency && original_currency !== existing.original_currency && !Object.hasOwn(input, 'original_amount')) throw fail('修改原始币种时请同时确认原始金额');
        const original_amount_minor = original_currency ? input.original_amount ? toMinor(input.original_amount, original_currency) : existing?.original_amount_minor || null : null;
        if (original_currency && (!original_amount_minor || original_amount_minor <= 0)) throw fail('请同时填写原始币种和原始金额');
        return {
            id: String(data.id || randomUUID()).slice(0, 100), flow, amount: minor == null ? 0 : minor / 10 ** CURRENCIES[currency], amount_minor: minor,
            currency, date, category, note: note.slice(0, 1000), merchant: merchant.slice(0, 100),
            account_id, transfer_account_id, destination_amount_minor, refund_of, source: String(data.source || 'manual').slice(0, 40),
            external_id: String(data.external_id || '').trim().slice(0, 120), status,
            warnings: JSON.stringify(warningsList.map(String).slice(0, 12)), raw_text: String(data.raw_text || '').slice(0, 20000),
            duplicate_of: data.duplicate_of || null, updated_at: new Date().toISOString(), original_currency, original_amount_minor,
            source_app: String(data.source_app || '').trim().slice(0, 100), captured_at: data.captured_at || null,
            parse_method: ['rule', 'deepseek', 'review'].includes(data.parse_method) ? data.parse_method : '',
            payment_method: String(data.payment_method || existing?.payment_method || '').trim().slice(0, 100),
            order_status: String(data.order_status || existing?.order_status || '').trim().slice(0, 50),
            merchant_order_id: String(data.merchant_order_id || existing?.merchant_order_id || '').trim().slice(0, 120),
            product_desc: product_desc.slice(0, 200),
            discount_info: String(data.discount_info || existing?.discount_info || '').trim().slice(0, 200),
            manual_edited: input.manual_edited !== undefined ? (input.manual_edited ? 1 : 0) : (existing?.manual_edited ? 1 : 0)
        };
    }
    function importKey(input) {
        const cleanExternalId = String(input.external_id || '').trim();
        const scope = input.source_app || input.account_id || input.institution || 'unspecified';
        if (cleanExternalId) return `external:${hash(`${scope}:${cleanExternalId}`)}`;
        if (input.idempotency_key) return `request:${hash(input.idempotency_key)}`;
        if (input.file_key) return `file:${hash(`${scope}:${input.file_key}`)}`;
        return null;
    }
    async function duplicateCandidate(row) {
        if (!row.amount_minor) return null;
        const candidates = await all(
            "SELECT * FROM money_records WHERE deleted_at IS NULL AND status = 'confirmed' AND id != ? AND date = ? AND currency = ? AND amount_minor = ? AND flow = ? AND (account_id = ? OR account_id IS NULL OR ? IS NULL OR account_id = '' OR ? = '')",
            [row.id, row.date, row.currency, row.amount_minor, row.flow, row.account_id || null, row.account_id || null, row.account_id || null]
        );
        return candidates.find(r => {
            const rowMerchant = merchantKey(row.merchant);
            const rMerchant = merchantKey(r.merchant);
            const sameMerchant = rowMerchant && rMerchant && (rowMerchant === rMerchant || rowMerchant.includes(rMerchant) || rMerchant.includes(rowMerchant));
            const crossedSources = row.source !== r.source && [row.source, r.source].includes('notification');
            const crossedApps = row.source === 'notification' && r.source === 'notification' && row.source_app && r.source_app && row.source_app !== r.source_app;
            const closeInTime = row.captured_at && r.captured_at && Math.abs(Date.parse(row.captured_at) - Date.parse(r.captured_at)) <= 5 * 60 * 1000;
            return sameMerchant || (crossedSources && (!rowMerchant || !rMerchant || sameMerchant)) || (crossedApps && closeInTime);
        }) || null;
    }
    async function saveInternal(input, imported = false) {
        const key = imported ? importKey(input) : null;
        if (key) {
            const prior = await get('SELECT transaction_id FROM finance_import_keys WHERE import_key = ?', [key]);
            if (prior) {
                const previous = await get('SELECT * FROM money_records WHERE id = ?', [prior.transaction_id]);
                if (!previous.deleted_at && previous.status === 'pending' && input.status === 'confirmed') {
                    const changed = input.currency !== previous.currency || toMinor(input.amount, input.currency) !== previous.amount_minor;
                    const settlement = { ...input, id: previous.id };
                    if (changed) {
                        settlement.status = 'needs_review';
                        settlement.warnings = [...(input.warnings || []), `正式入账金额与待入账不同（原 ${previous.currency} ${previous.amount}），请核对`];
                    }
                    const updated = await saveInternal({ ...settlement, _fromImport: true }, false);
                    return { ...updated, updated: true };
                }
                return { duplicate: true, record: decorate(previous) };
            }
        }
        const existing = input.id ? await get('SELECT * FROM money_records WHERE id = ?', [input.id]) : null;
        if (existing?.deleted_at) throw fail('该记录已删除，请新建记录', 409);
        const isManualEdit = !imported && Boolean(existing) && !input._fromImport;
        const row = await normalize(isManualEdit && input.manual_edited === undefined ? { ...input, manual_edited: 1 } : input, existing);
        if (imported && row.parse_method === 'deepseek' && row.merchant) {
            const rule = await get('SELECT category FROM finance_merchant_rules WHERE merchant_key = ?', [merchantKey(row.merchant)]);
            if (rule) row.category = rule.category;
        }
        if (imported && !existing) {
            const possible = await duplicateCandidate(row);
            if (possible && row.status !== 'excluded') {
                row.duplicate_of = possible.id; row.status = 'needs_review';
                row.warnings = JSON.stringify([...JSON.parse(row.warnings).filter(warning => !warning.startsWith('可能与已有流水重复')), '可能与已有流水重复，请确认或合并']);
            }
        }
        const keys = Object.keys(row);
        await run(`INSERT INTO money_records (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${keys.filter(k => k !== 'id').map(k => `${k}=excluded.${k}`).join(',')}`, Object.values(row));
        if (key) await run('INSERT INTO finance_import_keys (import_key, transaction_id) VALUES (?, ?)', [key, row.id]);
        if (input.remember_merchant && row.merchant && row.category !== '未分类') await run('INSERT INTO finance_merchant_rules (merchant_key, merchant, category) VALUES (?, ?, ?) ON CONFLICT(merchant_key) DO UPDATE SET merchant=excluded.merchant, category=excluded.category', [merchantKey(row.merchant), row.merchant, row.category]);
        return { duplicate: false, record: decorate(await get('SELECT * FROM money_records WHERE id = ?', [row.id])) };
    }
    const save = input => serial(async () => {
        await run('BEGIN IMMEDIATE');
        try { const result = await saveInternal(input); await run('COMMIT'); return result; } catch (e) { await run('ROLLBACK'); throw e; }
    });
    const scheduleBackgroundAIEnrich = records => {
        if (isTestEnv() || !Array.isArray(records) || !records.length) return;
        const targets = records.filter(r => r && !r.manual_edited && (r.merchant || r.product_desc) && (
            !r.category || r.category === '未分类' || /\*{2,}/.test(`${r.merchant || ''}${r.product_desc || ''}`) || /有限公司|分公司|商贸|科技|收钱吧|美团平台/.test(r.merchant || '')
        ));
        if (!targets.length) return;
        setImmediate(async () => {
            try {
                const draft = targets.map(r => ({ id: r.id, merchant: r.merchant || '', product_desc: r.product_desc || '', category: r.category || '未分类', flow: r.flow || 'expense' }));
                await enrichTransactionsBatchAI(draft);
                for (let i = 0; i < targets.length; i++) {
                    const orig = targets[i], upd = draft[i];
                    if (upd.merchant !== orig.merchant || upd.product_desc !== orig.product_desc || upd.category !== orig.category) {
                        await serial(() => run(
                            'UPDATE money_records SET merchant = ?, product_desc = ?, category = ?, updated_at = ? WHERE id = ? AND COALESCE(manual_edited, 0) = 0 AND deleted_at IS NULL',
                            [upd.merchant || orig.merchant, upd.product_desc || orig.product_desc, upd.category || orig.category, new Date().toISOString(), orig.id]
                        ));
                    }
                }
            } catch (_) {}
        });
    };
    const ingest = (inputs, options = {}) => serial(async () => {
        if (!Array.isArray(inputs) || !inputs.length || inputs.length > 500) throw fail('一次需要提交 1–500 条记录');
        if (!options.deferAI) await enrichTransactionsBatchAI(inputs);
        await run('BEGIN IMMEDIATE');
        try {
            const results = [];
            for (let row of inputs) {
                if (row.flow === 'transfer' && (!row.account_id || !row.transfer_account_id) && row.status === 'confirmed') {
                    row = { ...row, status: 'needs_review', warnings: [...(row.warnings || []), '转账流水需核对转出和转入账户'] };
                }
                results.push(await saveInternal(row, true));
            }
            await run('COMMIT');
            if (options.deferAI) scheduleBackgroundAIEnrich(results.filter(r => !r.duplicate).map(r => r.record));
            return { results, inserted: results.filter(r => !r.duplicate && !r.updated).length, updated: results.filter(r => r.updated).length, duplicates: results.filter(r => r.duplicate).length, review: results.filter(r => !r.duplicate && r.record.status === 'needs_review').length };
        } catch (e) { await run('ROLLBACK'); throw e; }
    });
    async function preview(input) {
        await ready;
        const account = input.account_id ? await get('SELECT * FROM finance_accounts WHERE id = ?', [input.account_id]) : null;
        if (input.account_id && !account) throw fail('账户不存在');
        const options = { ...input, currency: currencyCode(input.currency) || account?.currency };
        let buffer = input.buffer;
        if (typeof buffer === 'string') {
            const clean = buffer.replace(/^data:.*?;base64,/, '').trim();
            buffer = Buffer.from(clean, 'base64');
        }
        const isBinaryExcel = typeof input.csv === 'string' && (input.csv.startsWith('PK\x03\x04') || input.csv.startsWith('\xD0\xCF\x11\xE0'));
        const imageBase64 = input.imageBase64 || input.image || input.screenshot || '';
        const result = buffer != null 
            ? parseStatementBuffer(buffer, options) 
            : isBinaryExcel 
            ? parseStatementBuffer(Buffer.from(input.csv, 'binary'), options) 
            : input.csv != null 
            ? csvCandidates(input.csv, options) 
            : imageBase64
            ? { rows: [{ ...(await parseBillImage(imageBase64, { ...options, text: input.text || '', mimeType: input.mimeType || input.mime_type || 'image/jpeg', requestAI: input._requestAI })), account_id: input.account_id || null, idempotency_key: input.idempotency_key, source_app: input.source_app || '', captured_at: input.captured_at || null }] }
            : { rows: [{ ...(await parseBillTextSmart(input.text, options)), account_id: input.account_id || null, idempotency_key: input.idempotency_key, source_app: input.source_app || '', captured_at: input.captured_at || null }] };
        if (result.rows && result.rows.length > 1) {
            await enrichTransactionsBatchAI(result.rows);
        }
        const rules = await all('SELECT * FROM finance_merchant_rules');
        for (const row of result.rows) {
            const rule = rules.find(rule => rule.merchant_key === merchantKey(row.merchant));
            if (rule) row.category = rule.category;
            const key = importKey(row);
            if (key) {
                const prior = await get('SELECT transaction_id FROM finance_import_keys WHERE import_key = ?', [key]);
                if (prior) {
                    row.existing_id = prior.transaction_id;
                    const previous = await get('SELECT * FROM money_records WHERE id = ?', [prior.transaction_id]);
                    row.existing_status = previous.deleted_at ? 'deleted' : previous.status;
                    row.updatable = !previous.deleted_at && previous.status === 'pending' && row.status === 'confirmed';
                    if (row.updatable && (row.currency !== previous.currency || toMinor(row.amount, row.currency) !== previous.amount_minor)) row.warnings.push('正式入账金额与待入账不同，保存后需要核对');
                }
            }
            if (row.amount && row.currency) {
                const possible = await duplicateCandidate({ ...row, amount_minor: toMinor(row.amount, row.currency), id: '' });
                if (possible) { row.duplicate_of = possible.id; row.status = 'needs_review'; row.warnings.push('可能与已有流水重复'); }
            }
        }
        return result;
    }
    const remove = id => serial(async () => {
        const refunds = await get('SELECT COUNT(*) AS count FROM money_records WHERE refund_of = ? AND deleted_at IS NULL', [id]);
        if (refunds.count) throw fail('请先删除或解除关联退款');
        const result = await run('UPDATE money_records SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL', [id]);
        if (!result.changes) throw fail('记录不存在', 404);
        return result;
    });
    const merge = (id, targetId) => serial(async () => {
        const source = await get("SELECT * FROM money_records WHERE id = ? AND status = 'needs_review' AND deleted_at IS NULL", [id]);
        const target = await get("SELECT * FROM money_records WHERE id = ? AND status = 'confirmed' AND deleted_at IS NULL", [targetId]);
        const accountsMatch = (source?.account_id || '') === (target?.account_id || '') || !source?.account_id || !target?.account_id;
        if (!source || !target || id === targetId || source.currency !== target.currency || source.amount_minor !== target.amount_minor || source.flow !== target.flow || !accountsMatch) throw fail('只能合并相同账户、币种、金额及类型的待确认流水');
        await run('BEGIN IMMEDIATE');
        try {
            await run('UPDATE finance_import_keys SET transaction_id = ? WHERE transaction_id = ?', [targetId, id]);
            await run('UPDATE money_records SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
            if (!target.external_id && source.external_id) await run('UPDATE money_records SET external_id = ? WHERE id = ?', [source.external_id, targetId]);
            if (!target.payment_method && source.payment_method) await run('UPDATE money_records SET payment_method = ? WHERE id = ?', [source.payment_method, targetId]);
            if (!target.order_status && source.order_status) await run('UPDATE money_records SET order_status = ? WHERE id = ?', [source.order_status, targetId]);
            if (!target.merchant_order_id && source.merchant_order_id) await run('UPDATE money_records SET merchant_order_id = ? WHERE id = ?', [source.merchant_order_id, targetId]);
            if (!target.product_desc && source.product_desc) await run('UPDATE money_records SET product_desc = ? WHERE id = ?', [source.product_desc, targetId]);
            if (!target.discount_info && source.discount_info) await run('UPDATE money_records SET discount_info = ? WHERE id = ?', [source.discount_info, targetId]);
            if (!target.account_id && source.account_id) await run('UPDATE money_records SET account_id = ? WHERE id = ?', [source.account_id, targetId]);
            if (!target.merchant && source.merchant) {
                const warnings = JSON.parse(target.warnings || '[]').filter(warning => warning !== '交易对象未识别');
                const automaticNote = `${target.source_app}${target.flow === 'income' ? '收入' : '付款'}，交易对象待补`;
                await run('UPDATE money_records SET merchant = ?, category = ?, note = ?, warnings = ?, updated_at = ? WHERE id = ?', [
                    source.merchant, target.category === '未分类' ? source.category : target.category,
                    target.note === automaticNote ? source.note || '' : target.note, JSON.stringify(warnings), new Date().toISOString(), targetId
                ]);
            }
            await run('COMMIT');
        } catch (e) { await run('ROLLBACK'); throw e; }
        return { success: true };
    });
    const saveAccount = input => serial(async () => {
        const currency = currencyCode(input.currency);
        if (!String(input.name || '').trim() || !currency) throw fail('请填写账户名称和币种');
        if (!['bank', 'credit', 'wallet', 'cash'].includes(input.kind || 'bank')) throw fail('账户类型无效');
        if (input.card_suffix && !/^\d{4}$/.test(input.card_suffix)) throw fail('卡号仅保存末四位');
        const existing = input.id ? await get('SELECT * FROM finance_accounts WHERE id = ?', [input.id]) : null;
        if (existing && existing.currency !== currency) {
            const used = await get('SELECT COUNT(*) AS count FROM money_records WHERE account_id = ? OR transfer_account_id = ?', [existing.id, existing.id]);
            if (used.count) throw fail('已有流水的账户不能改币种，请另建账户');
        }
        const balance = input.opening_balance === '' || input.opening_balance == null ? null : toMinor(input.opening_balance, currency, true);
        const row = { id: input.id || randomUUID(), name: String(input.name).trim().slice(0, 80), institution: String(input.institution || '').slice(0, 60), kind: input.kind || 'bank', currency, card_suffix: input.card_suffix || '', opening_balance_minor: balance, archived: input.archived ? 1 : 0 };
        const keys = Object.keys(row);
        await run(`INSERT INTO finance_accounts (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${keys.filter(k => k !== 'id').map(k => `${k}=excluded.${k}`).join(',')}`, Object.values(row));
        return row;
    });
    const savePreferences = input => serial(async () => {
        const previous = await preferences(), currency = currencyCode(input.default_currency || previous.default_currency);
        if (!currency) throw fail('默认币种无效');
        const display_currency = currencyCode(input.display_currency || previous.display_currency) || 'CNY';
        const budgets = { ...previous.budgets };
        for (const [code, value] of Object.entries(input.budgets || {})) { if (!currencyCode(code)) throw fail('预算币种无效'); budgets[code] = toMinor(value, code); }
        let rates = previous.rates;
        if (input.rates && typeof input.rates === 'object') {
            rates = { ...previous.rates };
            for (const [code, rateVal] of Object.entries(input.rates)) {
                const c = currencyCode(code);
                const num = Number(rateVal);
                if (c && Number.isFinite(num) && num > 0) rates[c] = num;
            }
        }
        await run('UPDATE finance_preferences SET default_currency = ?, display_currency = ?, budgets = ?, rates = ? WHERE id = 1', [currency, display_currency, JSON.stringify(budgets), JSON.stringify(rates)]);
        return preferences();
    });
    const recleanTransactions = () => serial(async () => {
        const skippedRow = await get("SELECT COUNT(*) AS count FROM money_records WHERE deleted_at IS NULL AND COALESCE(manual_edited, 0) = 1");
        const records = await all("SELECT * FROM money_records WHERE deleted_at IS NULL AND COALESCE(manual_edited, 0) = 0");
        const candidates = records.map(r => {
            const rawFields = extractRawRecordFields(r);
            const deconstructed = deconstructTransaction(rawFields);
            return {
                id: r.id,
                origMerchant: r.merchant || '',
                origProduct: r.product_desc || '',
                origCategory: r.category || '',
                merchant: deconstructed.merchant || r.merchant || '',
                product_desc: deconstructed.product_desc ?? (r.product_desc || ''),
                category: (deconstructed.category && deconstructed.category !== '未分类') ? deconstructed.category : (r.category || '未分类'),
                flow: r.flow,
                note: rawFields.note
            };
        });
        await enrichTransactionsBatchAI(candidates);
        let updatedCount = 0;
        await run('BEGIN IMMEDIATE');
        try {
            for (const item of candidates) {
                const changedMerchant = item.merchant && item.merchant !== item.origMerchant;
                const changedProduct = item.product_desc !== item.origProduct;
                const changedCategory = item.category && item.category !== '未分类' && item.category !== item.origCategory;

                if (changedMerchant || changedProduct || changedCategory) {
                    const newMerchant = changedMerchant ? item.merchant : item.origMerchant;
                    const newProduct = changedProduct ? item.product_desc : item.origProduct;
                    const newCategory = changedCategory ? item.category : item.origCategory;
                    await run(
                        "UPDATE money_records SET merchant = ?, product_desc = ?, category = ?, updated_at = ? WHERE id = ?",
                        [newMerchant, newProduct, newCategory, new Date().toISOString(), item.id]
                    );
                    updatedCount++;
                }
            }
            await run('COMMIT');
            return { total: records.length, updated: updatedCount, skipped_manual: skippedRow?.count || 0 };
        } catch (e) {
            await run('ROLLBACK');
            throw e;
        }
    });
    const sanitizeRawPayload = raw => {
        if (raw == null) return '';
        const stripTokenKeys = obj => {
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
            const clone = { ...obj };
            for (const key of Object.keys(clone)) {
                if (/token/i.test(key)) clone[key] = '[REDACTED]';
            }
            return clone;
        };
        let text = '';
        if (typeof raw === 'object') {
            try { text = JSON.stringify(stripTokenKeys(raw)); } catch { text = ''; }
        } else {
            const s = String(raw);
            try {
                const parsed = JSON.parse(s);
                text = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? JSON.stringify(stripTokenKeys(parsed)) : s;
            } catch {
                text = s.replace(/(["']?\w*token\w*["']?\s*:\s*["'])[^"']*(["'])/gi, '$1[REDACTED]$2');
            }
        }
        return text.slice(0, 20000);
    };
    const parseExtracted = raw => { try { const v = JSON.parse(raw || '{}'); return (v && typeof v === 'object') ? v : {}; } catch { return {}; } };
    const logNotificationCapture = async entry => {
        await ready;
        const id = randomUUID();
        const received_at = new Date().toISOString();
        const clip = (v, max) => String(v == null ? '' : v).slice(0, max);
        const extracted = typeof entry?.extracted_json === 'string'
            ? entry.extracted_json.slice(0, 10000)
            : JSON.stringify(entry?.extracted_json && typeof entry.extracted_json === 'object' ? entry.extracted_json : {}).slice(0, 10000);
        const classified = classifyNotificationCapture(entry);
        const channel = ['wechat', 'alipay', 'other'].includes(entry?.channel) ? entry.channel : classified.channel;
        const message_type = ['payment', 'normal', 'live_card'].includes(entry?.message_type) ? entry.message_type : classified.message_type;
        await run(
            `INSERT INTO finance_notification_logs (id, received_at, source, channel, message_type, app, title, subtitle, body, idempotency_key, raw_payload, http_status, outcome, reason, parse_method, matched_rule, record_id, extracted_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id,
                received_at,
                clip(entry?.source || 'notification', 40),
                channel,
                message_type,
                clip(entry?.app, 100),
                clip(entry?.title, 300),
                clip(entry?.subtitle, 300),
                clip(entry?.body, 5000),
                clip(entry?.idempotency_key, 200),
                sanitizeRawPayload(entry?.raw_payload),
                Number.isFinite(Number(entry?.http_status)) ? Number(entry.http_status) : 200,
                clip(entry?.outcome || 'unknown', 40),
                clip(entry?.reason, 1000),
                clip(entry?.parse_method, 40),
                clip(entry?.matched_rule, 80),
                clip(entry?.record_id, 100),
                extracted
            ]
        );
        if (message_type === 'normal') {
            await run("DELETE FROM finance_notification_logs WHERE message_type = 'normal' AND id NOT IN (SELECT id FROM finance_notification_logs WHERE message_type = 'normal' ORDER BY created_at DESC, rowid DESC LIMIT 100)");
        } else {
            await run("DELETE FROM finance_notification_logs WHERE message_type != 'normal' AND id NOT IN (SELECT id FROM finance_notification_logs WHERE message_type != 'normal' ORDER BY created_at DESC, rowid DESC LIMIT 500)");
        }
        return id;
    };
    const listNotificationLogs = async (options = {}) => {
        await ready;
        const limit = Math.min(300, Math.max(1, Number(options.limit) || 100));
        const outcome = String(options.outcome || '').trim();
        const channel = ['wechat', 'alipay', 'other'].includes(String(options.channel || '').trim()) ? String(options.channel).trim() : '';
        const messageType = ['payment', 'normal', 'live_card'].includes(String(options.message_type || '').trim()) ? String(options.message_type).trim() : '';
        const [counts, bucketCounts] = await Promise.all([
            all('SELECT outcome, COUNT(*) AS cnt FROM finance_notification_logs GROUP BY outcome'),
            all('SELECT channel, message_type, COUNT(*) AS cnt FROM finance_notification_logs GROUP BY channel, message_type')
        ]);
        const stats = {
            total: 0, recorded: 0, needs_review: 0, pending: 0, duplicate: 0, ignored: 0, error: 0, live_card: 0,
            by_channel: { wechat: 0, alipay: 0, other: 0 },
            by_type: { payment: 0, normal: 0, live_card: 0 },
            matrix: {
                wechat: { total: 0, payment: 0, normal: 0, live_card: 0 },
                alipay: { total: 0, payment: 0, normal: 0, live_card: 0 },
                other: { total: 0, payment: 0, normal: 0, live_card: 0 }
            },
            retention: { payment_cap: 500, normal_cap: 100 }
        };
        for (const c of counts) {
            const n = Number(c.cnt) || 0;
            stats.total += n;
            if (Object.hasOwn(stats, c.outcome)) stats[c.outcome] += n;
        }
        for (const b of bucketCounts) {
            const ch = ['wechat', 'alipay', 'other'].includes(b.channel) ? b.channel : 'other';
            const mt = ['payment', 'normal', 'live_card'].includes(b.message_type) ? b.message_type : 'normal';
            const n = Number(b.cnt) || 0;
            stats.by_channel[ch] += n;
            stats.by_type[mt] += n;
            stats.matrix[ch].total += n;
            stats.matrix[ch][mt] += n;
        }
        const where = [], params = [];
        if (outcome) { where.push('outcome = ?'); params.push(outcome); }
        if (channel) { where.push('channel = ?'); params.push(channel); }
        if (messageType) { where.push('message_type = ?'); params.push(messageType); }
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        const rows = await all(`SELECT * FROM finance_notification_logs ${whereSql} ORDER BY created_at DESC, rowid DESC LIMIT ?`, [...params, limit]);
        return {
            stats,
            logs: rows.map(r => ({
                ...r,
                channel: ['wechat', 'alipay', 'other'].includes(r.channel) ? r.channel : 'other',
                message_type: ['payment', 'normal', 'live_card'].includes(r.message_type) ? r.message_type : 'normal',
                extracted: parseExtracted(r.extracted_json)
            }))
        };
    };
    const getNotificationLog = async id => {
        await ready;
        const row = await get('SELECT * FROM finance_notification_logs WHERE id = ?', [String(id || '')]);
        return row ? { ...row, extracted: parseExtracted(row.extracted_json) } : null;
    };
    const clearNotificationLogs = async (options = {}) => {
        await ready;
        const where = [], params = [];
        const channel = ['wechat', 'alipay', 'other'].includes(String(options.channel || '').trim()) ? String(options.channel).trim() : '';
        const messageType = ['payment', 'normal', 'live_card'].includes(String(options.message_type || '').trim()) ? String(options.message_type).trim() : '';
        if (channel) { where.push('channel = ?'); params.push(channel); }
        if (messageType) { where.push('message_type = ?'); params.push(messageType); }
        const sql = where.length ? `DELETE FROM finance_notification_logs WHERE ${where.join(' AND ')}` : 'DELETE FROM finance_notification_logs';
        const res = await run(sql, params);
        return { cleared: true, changes: res.changes || 0 };
    };
    const email = createFinanceEmailService(db, { ingest, transactions, accounts });
    return { ready, preferences, transactions, accounts, save, ingest, preview, remove, merge, saveAccount, savePreferences, email, recleanTransactions, logNotificationCapture, listNotificationLogs, getNotificationLog, clearNotificationLogs, get, all, run,
        async bootstrap() { const [p, a, t] = await Promise.all([preferences(), accounts(), transactions()]); return { preferences: p, accounts: a, transactions: t, currencies: CURRENCIES, rates: p.rates }; } };
}
module.exports = { createFinanceService };
