const express = require('express');
const router = express.Router();
const { db, getActiveDb, getDbCache, invalidateDbCache, getDbSchemaCache } = require('../config/db');
const liveCards = require('../services/live-cards-store');

// ---- Settings endpoints ---- //
function parseFitnessProfile(raw) {
    if (!raw) return null;
    try {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
        const out = {};
        if (Number(obj.height) > 0) out.height = Number(obj.height);
        if (Number(obj.startWeight) > 0) out.startWeight = Number(obj.startWeight);
        if (Number(obj.weight) > 0) out.weight = Number(obj.weight);
        if (Number(obj.target) > 0) out.target = Number(obj.target);
        if (Number(obj.age) > 0) out.age = Number(obj.age);
        if (typeof obj.birthday === 'string' && obj.birthday.trim()) out.birthday = obj.birthday.trim().slice(0, 20);
        if (obj.sex === 'female' || obj.sex === 'male') out.sex = obj.sex;
        if (Number(obj.activity) > 0) out.activity = Number(obj.activity);
        return Object.keys(out).length ? out : null;
    } catch {
        return null;
    }
}

router.get('/settings', (req, res) => {
    const activeDb = getActiveDb();
    const cache = getDbCache(activeDb);
    if (cache.has('settings')) {
        return res.json(cache.get('settings'));
    }
    db.get('SELECT * FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        const payload = row
            ? { ...row, fitness_profile: parseFitnessProfile(row.fitness_profile) }
            : {};
        cache.set('settings', payload);
        res.json(payload);
    });
});

router.post('/settings', (req, res) => {
    const activeDb = getActiveDb();
    const { brand_name, brand_tagline, push_webhook, theme_mode, fitness_profile } = req.body || {};
    db.get('SELECT * FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        const bName = brand_name !== undefined ? brand_name : (row?.brand_name || '日常集');
        const bTagline = brand_tagline !== undefined ? brand_tagline : (row?.brand_tagline || 'ATOMIC LIFE');
        const pWebhook = push_webhook !== undefined ? push_webhook : (row?.push_webhook || '');
        const tMode = theme_mode !== undefined ? theme_mode : (row?.theme_mode || 'light');

        let fProfileJson = row?.fitness_profile || '';
        let parsedProfile = parseFitnessProfile(fProfileJson);
        if (fitness_profile !== undefined) {
            const incoming = parseFitnessProfile(fitness_profile);
            parsedProfile = incoming ? { ...(parsedProfile || {}), ...incoming } : null;
            fProfileJson = parsedProfile ? JSON.stringify(parsedProfile) : '';
        }

        const reply = (runErr) => {
            if (runErr) return res.status(500).json({ error: runErr.message });
            invalidateDbCache(activeDb);
            res.json({ success: true, push_webhook: pWebhook, fitness_profile: parsedProfile });
        };

        if (row && row.id) {
            db.run(
                `UPDATE settings SET brand_name = ?, brand_tagline = ?, push_webhook = ?, theme_mode = ?, fitness_profile = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [bName, bTagline, pWebhook, tMode, fProfileJson, row.id],
                reply
            );
        } else {
            db.run(
                `INSERT INTO settings (brand_name, brand_tagline, push_webhook, theme_mode, fitness_profile) VALUES (?, ?, ?, ?, ?)`,
                [bName, bTagline, pWebhook, tMode, fProfileJson],
                reply
            );
        }
    });
});

// ---- Generic Table CRUD endpoints ---- //
const TABLE_COLUMNS = {
    money_records: new Set([
        'id', 'flow', 'amount', 'category', 'date', 'note', 'created_at',
        'currency', 'amount_minor', 'account_id', 'transfer_account_id', 'destination_amount_minor',
        'merchant', 'source', 'external_id', 'status', 'warnings', 'raw_text',
        'refund_of', 'duplicate_of', 'deleted_at', 'updated_at',
        'original_currency', 'original_amount_minor', 'source_app', 'captured_at',
        'parse_method', 'payment_method', 'order_status', 'merchant_order_id',
        'product_desc', 'discount_info'
    ]),
    habits: new Set([
        'id', 'name', 'mode', 'target', 'unit', 'icon', 'order_idx', 'deleted_at'
    ]),
    habit_logs: new Set([
        'id', 'habit_id', 'date', 'value', 'done', 'deleted_at', 'updated_at'
    ]),
    fitness_logs: new Set([
        'id', 'date', 'weight', 'body_fat', 'calories', 'duration', 'note',
        'meals', 'intake_calories', 'burn_calories', 'steps', 'deleted_at', 'created_at'
    ]),
    planner_tasks: new Set([
        'id', 'title', 'date', 'time', 'start_time', 'end_time', 'duration',
        'priority', 'category', 'list', 'detail', 'note', 'remind',
        'repeat_type', 'recurring_id', 'done', 'status', 'skip_reason', 'skip_type',
        'deleted_at', 'created_at'
    ]),
    shopping_items: new Set([
        'id', 'name', 'quantity', 'price', 'urgency', 'priority', 'category',
        'note', 'bought', 'deleted_at', 'created_at'
    ]),
    media_records: new Set([
        'id', 'title', 'type', 'status', 'rating', 'review', 'cover_url',
        'finish_date', 'deleted_at', 'created_at'
    ]),
    anniversaries: new Set([
        'id', 'name', 'title', 'date', 'type', 'remind_days', 'blessing',
        'is_lunar', 'lunar_month', 'lunar_day', 'is_leap', 'deleted_at', 'created_at'
    ])
};
const tables = Object.keys(TABLE_COLUMNS);
const tableOrders = {
    habits: 'order_idx ASC, id ASC',
    habit_logs: 'date DESC, updated_at DESC',
    anniversaries: 'date ASC, id ASC',
    planner_tasks: 'date ASC, COALESCE(NULLIF(start_time, ""), time) ASC',
    money_records: 'date DESC, created_at DESC',
    fitness_logs: 'date DESC, created_at DESC',
    shopping_items: 'bought ASC, created_at DESC',
    media_records: 'created_at DESC'
};

function tableHasDeletedAt(table, cb) {
    const schemaCache = getDbSchemaCache(getActiveDb());
    if (schemaCache.has(table)) {
        return cb(schemaCache.get(table));
    }
    db.all(`PRAGMA table_info(${table})`, [], (schemaErr, cols) => {
        const hasDeletedAt = !schemaErr && Array.isArray(cols) && cols.some(c => (c.name || '').toLowerCase() === 'deleted_at');
        if (!schemaErr && Array.isArray(cols) && cols.length > 0) {
            schemaCache.set(table, hasDeletedAt);
        }
        cb(hasDeletedAt);
    });
}

function queryTableRows(table, includeDeleted, cb) {
    const order = tableOrders[table] || 'id DESC';
    const activeDb = getActiveDb();
    const cache = getDbCache(activeDb);
    const cacheKey = `table:${table}:${includeDeleted ? 1 : 0}`;
    if (cache.has(cacheKey)) {
        return cb(null, cache.get(cacheKey));
    }
    tableHasDeletedAt(table, (hasDeletedAt) => {
        const whereClause = (!includeDeleted && hasDeletedAt) ? 'WHERE (deleted_at IS NULL OR deleted_at = "")' : '';
        db.all(`SELECT * FROM ${table} ${whereClause} ORDER BY ${order}`, [], (err, rows) => {
            if (!err && Array.isArray(rows)) {
                cache.set(cacheKey, rows);
            }
            cb(err, rows);
        });
    });
}

const BOOTSTRAP_TABLES = [
    'habits', 'habit_logs', 'money_records', 'planner_tasks',
    'fitness_logs', 'shopping_items', 'media_records', 'anniversaries'
];

// Single-request startup bootstrap endpoint returning settings + all core tables
router.get('/bootstrap', async (req, res) => {
    const activeDb = getActiveDb();
    const cache = getDbCache(activeDb);
    if (cache.has('bootstrap')) {
        return res.json(cache.get('bootstrap'));
    }
    try {
        const settingsPromise = new Promise((resolve, reject) => {
            if (cache.has('settings')) return resolve(cache.get('settings'));
            db.get('SELECT * FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
                if (err) return reject(err);
                const payload = row
                    ? { ...row, fitness_profile: parseFitnessProfile(row.fitness_profile) }
                    : {};
                cache.set('settings', payload);
                resolve(payload);
            });
        });

        const tablePromises = BOOTSTRAP_TABLES.map(tbl => new Promise((resolve, reject) => {
            queryTableRows(tbl, false, (err, rows) => {
                if (err) reject(err);
                else resolve([tbl, rows || []]);
            });
        }));

        const [settings, ...tableEntries] = await Promise.all([settingsPromise, ...tablePromises]);
        const payload = { settings };
        for (const [tbl, rows] of tableEntries) {
            payload[tbl] = rows;
        }
        cache.set('bootstrap', payload);
        res.json(payload);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

tables.forEach(table => {
    // GET all
    router.get(`/${table}`, (req, res) => {
        const includeDeleted = req.query.include_deleted === '1' || req.query.include_deleted === 'true';
        queryTableRows(table, includeDeleted, (err, rows) => {
            if (err) res.status(500).json({ error: err.message });
            else res.json(rows);
        });
    });

    // POST / PUT (Upsert) - Using SQLite ON CONFLICT DO UPDATE to preserve existing columns
    router.post(`/${table}`, (req, res) => {
        const activeDb = getActiveDb();
        const item = req.body;
        if (!item || typeof item !== 'object' || Array.isArray(item) || !item.id) {
            return res.status(400).json({ error: "id is required" });
        }

        const allowedColumns = TABLE_COLUMNS[table];
        const rawKeys = Object.keys(item);
        const invalidKeys = rawKeys.filter(k => !allowedColumns.has(k));
        if (invalidKeys.length > 0) {
            return res.status(400).json({
                error: `Invalid field(s) for ${table}`,
                invalidFields: invalidKeys
            });
        }

        const keys = rawKeys.filter(k => item[k] !== undefined);
        const quotedCols = keys.map(k => `"${k}"`).join(',');
        const placeholders = keys.map(() => '?').join(',');
        const values = keys.map(k => item[k]);
        const updateClause = keys.filter(k => k !== 'id').map(k => `"${k}" = excluded."${k}"`).join(', ');

        const query = updateClause.length > 0
            ? `INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updateClause}`
            : `INSERT OR IGNORE INTO "${table}" (${quotedCols}) VALUES (${placeholders})`;

        db.run(query, values, async function(err) {
            if (err) res.status(500).json({ error: err.message });
            else {
                invalidateDbCache(activeDb);
                if (table === 'planner_tasks' && (item.done !== undefined || item.status !== undefined)) {
                    try {
                        await liveCards.syncFromPlannerTask(item.id, { done: Number(item.done) === 1 || item.status === 'done' });
                    } catch (_) {}
                }
                res.json({ success: true, id: item.id });
            }
        });
    });

    // Restore soft-deleted item
    router.post(`/${table}/:id/restore`, (req, res) => {
        const activeDb = getActiveDb();
        const id = req.params.id;
        db.run(`UPDATE ${table} SET deleted_at = NULL WHERE id = ?`, [id], async function(err) {
            if (err) res.status(500).json({ error: err.message });
            else {
                invalidateDbCache(activeDb);
                if (table === 'planner_tasks') {
                    try {
                        await liveCards.syncFromPlannerTask(id, { restored: true });
                    } catch (_) {}
                }
                res.json({ success: true, restored: this.changes });
            }
        });
    });

    // DELETE (Soft delete by default, hard delete if ?hard=1)
    router.delete([`/${table}/:id`, `/${table}`], (req, res) => {
        const activeDb = getActiveDb();
        const id = req.params.id || req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: "id is required" });
        const hard = req.query.hard === '1' || req.query.hard === 'true';

        tableHasDeletedAt(table, (hasDeletedAt) => {
            if (hard || !hasDeletedAt) {
                db.run(`DELETE FROM ${table} WHERE id = ?`, [id], async function(err) {
                    if (err) res.status(500).json({ error: err.message });
                    else {
                        invalidateDbCache(activeDb);
                        if (table === 'planner_tasks') {
                            try {
                                await liveCards.syncFromPlannerTask(id, { deleted: true });
                            } catch (_) {}
                        }
                        res.json({ success: true, deleted: this.changes, hard: true });
                    }
                });
            } else {
                db.run(`UPDATE ${table} SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?`, [id], async function(err) {
                    if (err) res.status(500).json({ error: err.message });
                    else {
                        invalidateDbCache(activeDb);
                        if (table === 'planner_tasks') {
                            try {
                                await liveCards.syncFromPlannerTask(id, { deleted: true });
                            } catch (_) {}
                        }
                        res.json({ success: true, deleted: this.changes, soft: true });
                    }
                });
            }
        });
    });
});

// DELETE recurring planner tasks group or future occurrences
router.delete(['/planner_tasks_recurring', '/planner_tasks/recurring'], (req, res) => {
    const activeDb = getActiveDb();
    const recurring_id = req.query.recurring_id || req.body?.recurring_id;
    const mode = req.query.mode || req.body?.mode || 'all'; // 'all' | 'future'
    const from_date = req.query.from_date || req.body?.from_date;
    if (!recurring_id) return res.status(400).json({ error: "recurring_id is required" });
    
    tableHasDeletedAt('planner_tasks', (hasDeletedAt) => {
        let sql = hasDeletedAt
            ? 'UPDATE planner_tasks SET deleted_at = CURRENT_TIMESTAMP WHERE recurring_id = ?'
            : 'DELETE FROM planner_tasks WHERE recurring_id = ?';
        let params = [recurring_id];
        if (mode === 'future' && from_date) {
            sql += ' AND date >= ?';
            params.push(from_date);
        }
        db.run(sql, params, function(err) {
            if (err) res.status(500).json({ error: err.message });
            else {
                invalidateDbCache(activeDb);
                res.json({ success: true, deleted: this.changes, soft: hasDeletedAt });
            }
        });
    });
});

// Empty trash: hard delete all soft-deleted records for a table or all tables
router.post('/trash/empty', (req, res) => {
    const activeDb = getActiveDb();
    const targetTable = req.body?.table || req.query?.table;
    const targets = targetTable && tables.includes(targetTable) ? [targetTable] : tables;
    let totalDeleted = 0;
    let completed = 0;
    targets.forEach(t => {
        db.run(`DELETE FROM ${t} WHERE deleted_at IS NOT NULL AND deleted_at != ""`, [], function(err) {
            completed++;
            if (!err) totalDeleted += (this.changes || 0);
            if (completed === targets.length) {
                invalidateDbCache(activeDb);
                res.json({ success: true, deleted: totalDeleted });
            }
        });
    });
});

module.exports = router;
