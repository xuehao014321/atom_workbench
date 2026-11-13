const express = require('express');
const router = express.Router();
const { db } = require('../config/db');

// ---- Settings endpoints ---- //
router.get('/settings', (req, res) => {
    db.get('SELECT * FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
        res.json(row || {});
    });
});

router.post('/settings', (req, res) => {
    const { brand_name, brand_tagline, push_webhook, theme_mode } = req.body;
    db.get('SELECT * FROM settings ORDER BY id DESC LIMIT 1', (err, row) => {
        const id = row?.id || 1;
        const bName = brand_name !== undefined ? brand_name : (row?.brand_name || '日常集');
        const bTagline = brand_tagline !== undefined ? brand_tagline : (row?.brand_tagline || 'ATOMIC LIFE');
        const pWebhook = push_webhook !== undefined ? push_webhook : (row?.push_webhook || '');
        const tMode = theme_mode !== undefined ? theme_mode : (row?.theme_mode || 'light');
        
        db.run(`UPDATE settings SET brand_name = ?, brand_tagline = ?, push_webhook = ?, theme_mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, 
        [bName, bTagline, pWebhook, tMode, id], function(err) {
            if(err) return res.status(500).json({error: err.message});
            res.json({ success: true, push_webhook: pWebhook });
        });
    });
});

// ---- Generic Table CRUD endpoints ---- //
const tables = ['money_records', 'habits', 'habit_logs', 'fitness_logs', 'planner_tasks', 'shopping_items', 'media_records', 'anniversaries'];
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

tables.forEach(table => {
    // GET all
    router.get(`/${table}`, (req, res) => {
        const order = tableOrders[table] || 'id DESC';
        const includeDeleted = req.query.include_deleted === '1' || req.query.include_deleted === 'true';
        db.all(`PRAGMA table_info(${table})`, [], (schemaErr, cols) => {
            const hasDeletedAt = (cols || []).some(c => (c.name || '').toLowerCase() === 'deleted_at');
            const whereClause = (!includeDeleted && hasDeletedAt) ? 'WHERE (deleted_at IS NULL OR deleted_at = "")' : '';
            db.all(`SELECT * FROM ${table} ${whereClause} ORDER BY ${order}`, [], (err, rows) => {
                if (err) res.status(500).json({ error: err.message });
                else res.json(rows);
            });
        });
    });

    // POST / PUT (Upsert) - Using SQLite ON CONFLICT DO UPDATE to preserve existing columns
    router.post(`/${table}`, (req, res) => {
        const item = req.body;
        if (!item || !item.id) return res.status(400).json({error: "id is required"});
        
        const keys = Object.keys(item);
        const placeholders = keys.map(() => '?').join(',');
        const values = Object.values(item);
        const updateClause = keys.filter(k => k !== 'id').map(k => `${k} = excluded.${k}`).join(', ');
        
        const query = updateClause.length > 0
            ? `INSERT INTO ${table} (${keys.join(',')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updateClause}`
            : `INSERT OR IGNORE INTO ${table} (${keys.join(',')}) VALUES (${placeholders})`;
        
        db.run(query, values, function(err) {
            if (err) res.status(500).json({ error: err.message });
            else res.json({ success: true, id: item.id });
        });
    });

    // Restore soft-deleted item
    router.post(`/${table}/:id/restore`, (req, res) => {
        const id = req.params.id;
        db.run(`UPDATE ${table} SET deleted_at = NULL WHERE id = ?`, [id], function(err) {
            if (err) res.status(500).json({ error: err.message });
            else res.json({ success: true, restored: this.changes });
        });
    });

    // DELETE (Soft delete by default, hard delete if ?hard=1)
    router.delete([`/${table}/:id`, `/${table}`], (req, res) => {
        const id = req.params.id || req.query.id || req.body?.id;
        if (!id) return res.status(400).json({ error: "id is required" });
        const hard = req.query.hard === '1' || req.query.hard === 'true';

        db.all(`PRAGMA table_info(${table})`, [], (schemaErr, cols) => {
            const hasDeletedAt = (cols || []).some(c => (c.name || '').toLowerCase() === 'deleted_at');
            if (hard || !hasDeletedAt) {
                db.run(`DELETE FROM ${table} WHERE id = ?`, [id], function(err) {
                    if (err) res.status(500).json({ error: err.message });
                    else res.json({ success: true, deleted: this.changes, hard: true });
                });
            } else {
                db.run(`UPDATE ${table} SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?`, [id], function(err) {
                    if (err) res.status(500).json({ error: err.message });
                    else res.json({ success: true, deleted: this.changes, soft: true });
                });
            }
        });
    });
});

// DELETE recurring planner tasks group or future occurrences
router.delete(['/planner_tasks_recurring', '/planner_tasks/recurring'], (req, res) => {
    const recurring_id = req.query.recurring_id || req.body?.recurring_id;
    const mode = req.query.mode || req.body?.mode || 'all'; // 'all' | 'future'
    const from_date = req.query.from_date || req.body?.from_date;
    if (!recurring_id) return res.status(400).json({ error: "recurring_id is required" });
    
    db.all(`PRAGMA table_info(planner_tasks)`, [], (schemaErr, cols) => {
        const hasDeletedAt = (cols || []).some(c => (c.name || '').toLowerCase() === 'deleted_at');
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
            else res.json({ success: true, deleted: this.changes, soft: hasDeletedAt });
        });
    });
});

// Empty trash: hard delete all soft-deleted records for a table or all tables
router.post('/trash/empty', (req, res) => {
    const targetTable = req.body?.table || req.query?.table;
    const targets = targetTable && tables.includes(targetTable) ? [targetTable] : tables;
    let totalDeleted = 0;
    let completed = 0;
    targets.forEach(t => {
        db.run(`DELETE FROM ${t} WHERE deleted_at IS NOT NULL AND deleted_at != ""`, [], function(err) {
            completed++;
            if (!err) totalDeleted += (this.changes || 0);
            if (completed === targets.length) {
                res.json({ success: true, deleted: totalDeleted });
            }
        });
    });
});

module.exports = router;
