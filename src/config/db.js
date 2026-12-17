const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

const dbContext = new AsyncLocalStorage();
const dbReadCache = new WeakMap();
const dbSchemaCache = new WeakMap();

function getActiveDb() {
    const store = dbContext.getStore();
    return (store && store.db) ? store.db : rawDb;
}

function getDbCache(targetDb = getActiveDb()) {
    let cache = dbReadCache.get(targetDb);
    if (!cache) {
        cache = new Map();
        dbReadCache.set(targetDb, cache);
    }
    return cache;
}

function invalidateDbCache(targetDb = getActiveDb()) {
    const cache = dbReadCache.get(targetDb);
    if (cache) cache.clear();
}

function getDbSchemaCache(targetDb = getActiveDb()) {
    let cache = dbSchemaCache.get(targetDb);
    if (!cache) {
        cache = new Map();
        dbSchemaCache.set(targetDb, cache);
    }
    return cache;
}
const dbPath = process.env.ATOM_DB_PATH || path.join(__dirname, '..', '..', 'database.sqlite');
if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
}
const rawDb = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initDb(rawDb);
    }
});

const MUTATING_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|VACUUM)/i;

const db = new Proxy(rawDb, {
    get(target, prop) {
        if (prop === 'close') {
            return target.close.bind(target);
        }
        const store = dbContext.getStore();
        const activeDb = (store && store.db) ? store.db : target;
        const val = activeDb[prop];
        if (typeof val !== 'function') return val;
        if (prop === 'run' || prop === 'exec') {
            return function (...args) {
                const sql = typeof args[0] === 'string' ? args[0] : '';
                if (MUTATING_SQL_RE.test(sql)) {
                    invalidateDbCache(activeDb);
                    const lastIdx = args.length - 1;
                    if (lastIdx >= 1 && typeof args[lastIdx] === 'function') {
                        const origCb = args[lastIdx];
                        args[lastIdx] = function (...cbArgs) {
                            invalidateDbCache(activeDb);
                            return origCb.apply(this, cbArgs);
                        };
                    } else {
                        setImmediate(() => invalidateDbCache(activeDb));
                    }
                }
                return val.apply(activeDb, args);
            };
        }
        return val.bind(activeDb);
    }
});

function initDb(targetDb = rawDb) {
    targetDb.serialize(() => {
        targetDb.run('PRAGMA journal_mode = WAL', () => {});
        targetDb.run('PRAGMA synchronous = NORMAL', () => {});
        targetDb.run('PRAGMA temp_store = MEMORY', () => {});
        targetDb.run('PRAGMA cache_size = -16000', () => {});
        targetDb.run('PRAGMA mmap_size = 134217728', () => {});
        targetDb.run('PRAGMA busy_timeout = 5000', () => {});

        // settings
        targetDb.run(`CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            brand_name TEXT DEFAULT '日常集',
            brand_tagline TEXT DEFAULT 'ATOMIC LIFE',
            push_webhook TEXT DEFAULT '',
            theme_mode TEXT DEFAULT 'light',
            fitness_profile TEXT DEFAULT '',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        targetDb.all('PRAGMA table_info(settings)', [], (err, cols) => {
            if (!err && cols) {
                const names = new Set(cols.map(c => (c.name || '').toLowerCase()));
                if (!names.has('fitness_profile')) {
                    targetDb.run("ALTER TABLE settings ADD COLUMN fitness_profile TEXT DEFAULT ''", () => {});
                }
            }
        });

        // weekly_reviews (周度复盘卡片快照，每周日自动生成并支持按需重算)
        targetDb.run(`CREATE TABLE IF NOT EXISTS weekly_reviews (
            week_start TEXT PRIMARY KEY,
            week_end TEXT NOT NULL,
            summary_json TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // money_records
        targetDb.run(`CREATE TABLE IF NOT EXISTS money_records (
            id TEXT PRIMARY KEY,
            flow TEXT,
            amount REAL,
            category TEXT,
            date TEXT,
            note TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // habits
        targetDb.run(`CREATE TABLE IF NOT EXISTS habits (
            id TEXT PRIMARY KEY,
            name TEXT,
            mode TEXT,
            target REAL,
            unit TEXT,
            icon TEXT,
            order_idx INTEGER,
            deleted_at TEXT
        )`);

        // habit_logs
        targetDb.run(`CREATE TABLE IF NOT EXISTS habit_logs (
            id TEXT PRIMARY KEY,
            habit_id TEXT,
            date TEXT,
            value REAL,
            done INTEGER,
            deleted_at TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // fitness_logs
        targetDb.run(`CREATE TABLE IF NOT EXISTS fitness_logs (
            id TEXT PRIMARY KEY,
            date TEXT,
            weight REAL,
            body_fat REAL,
            calories INTEGER,
            duration INTEGER,
            note TEXT,
            meals TEXT,
            intake_calories INTEGER DEFAULT 0,
            burn_calories INTEGER DEFAULT 0,
            steps INTEGER DEFAULT 0,
            deleted_at TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // planner_tasks
        targetDb.run(`CREATE TABLE IF NOT EXISTS planner_tasks (
            id TEXT PRIMARY KEY,
            title TEXT,
            date TEXT,
            time TEXT,
            start_time TEXT,
            end_time TEXT,
            duration INTEGER,
            priority TEXT,
            category TEXT,
            list TEXT,
            detail TEXT,
            note TEXT,
            remind INTEGER DEFAULT 1,
            repeat_type TEXT,
            recurring_id TEXT,
            done INTEGER,
            status TEXT DEFAULT 'pending',
            skip_reason TEXT DEFAULT '',
            skip_type TEXT DEFAULT '',
            deleted_at TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // ai_activity_logs (增量接收本机 Antigravity 对话摘要，供云端定时拆条汇总成每日简报)
        targetDb.run(`CREATE TABLE IF NOT EXISTS ai_activity_logs (
            date TEXT NOT NULL,
            session_id TEXT NOT NULL,
            source TEXT DEFAULT 'antigravity',
            digest TEXT DEFAULT '',
            content_hash TEXT DEFAULT '',
            event_count INTEGER DEFAULT 0,
            last_event_at TEXT DEFAULT '',
            summarized_hash TEXT DEFAULT '',
            summarized_at TEXT DEFAULT '',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (date, session_id)
        )`);

        // Migrate existing tables to ensure all columns exist
        targetDb.all('PRAGMA table_info(planner_tasks)', [], (err, cols) => {
            if (!err && cols) {
                const names = new Set(cols.map(c => (c.name || '').toLowerCase()));
                const safeAdd = (col, type) => {
                    if (!names.has(col.toLowerCase())) {
                        targetDb.run(`ALTER TABLE planner_tasks ADD COLUMN ${col} ${type}`, (alterErr) => {
                            // ignore duplicate column errors gracefully
                        });
                    }
                };
                safeAdd('time', 'TEXT');
                safeAdd('start_time', 'TEXT');
                safeAdd('end_time', 'TEXT');
                safeAdd('duration', 'INTEGER');
                safeAdd('category', 'TEXT');
                safeAdd('detail', 'TEXT');
                safeAdd('list', 'TEXT');
                safeAdd('note', 'TEXT');
                safeAdd('remind', 'INTEGER DEFAULT 1');
                safeAdd('repeat_type', 'TEXT');
                safeAdd('recurring_id', 'TEXT');
                safeAdd('status', "TEXT DEFAULT 'pending'");
                safeAdd('skip_reason', "TEXT DEFAULT ''");
                safeAdd('skip_type', "TEXT DEFAULT ''");
            }
        });

        // shopping_items
        targetDb.run(`CREATE TABLE IF NOT EXISTS shopping_items (
            id TEXT PRIMARY KEY,
            name TEXT,
            quantity TEXT,
            price REAL,
            urgency TEXT,
            priority TEXT,
            category TEXT,
            note TEXT,
            bought INTEGER,
            deleted_at TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        targetDb.all('PRAGMA table_info(shopping_items)', [], (err, cols) => {
            if (err) return;
            const names = new Set(cols.map(col => col.name));
            for (const name of ['quantity', 'priority']) if (!names.has(name)) targetDb.run(`ALTER TABLE shopping_items ADD COLUMN ${name} TEXT`, [], error => {
                if (error && !/duplicate column/i.test(error.message)) console.error('Shopping migration:', error.message);
            });
        });

        // media_records
        targetDb.run(`CREATE TABLE IF NOT EXISTS media_records (
            id TEXT PRIMARY KEY,
            title TEXT,
            type TEXT,
            status TEXT,
            rating INTEGER,
            review TEXT,
            cover_url TEXT,
            finish_date TEXT,
            deleted_at TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // anniversaries (家人生日与纪念日 - 支持公历与农历)
        targetDb.run(`CREATE TABLE IF NOT EXISTS anniversaries (
            id TEXT PRIMARY KEY,
            name TEXT,
            title TEXT,
            date TEXT,
            type TEXT,
            remind_days INTEGER DEFAULT 0,
            blessing TEXT,
            is_lunar INTEGER DEFAULT 0,
            lunar_month INTEGER DEFAULT 0,
            lunar_day INTEGER DEFAULT 0,
            is_leap INTEGER DEFAULT 0,
            deleted_at TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // 迁移补齐已有表的新字段
        const annivCols = [
            'is_lunar INTEGER DEFAULT 0',
            'lunar_month INTEGER DEFAULT 0',
            'lunar_day INTEGER DEFAULT 0',
            'is_leap INTEGER DEFAULT 0'
        ];
        annivCols.forEach(col => {
            targetDb.run(`ALTER TABLE anniversaries ADD COLUMN ${col}`, () => {});
        });

        // 迁移补齐软删除 deleted_at 字段，防止物理删除丢失
        const tablesWithSoftDelete = ['habits', 'habit_logs', 'fitness_logs', 'planner_tasks', 'shopping_items', 'media_records', 'anniversaries'];
        tablesWithSoftDelete.forEach(tbl => {
            targetDb.all(`PRAGMA table_info(${tbl})`, [], (err, cols) => {
                if (!err && cols) {
                    const hasDeletedAt = cols.some(c => (c.name || '').toLowerCase() === 'deleted_at');
                    if (!hasDeletedAt) {
                        targetDb.run(`ALTER TABLE ${tbl} ADD COLUMN deleted_at TEXT`, () => {});
                    }
                }
            });
        });

        // 迁移 fitness_logs 增加饮食清单 (meals)、摄入千卡 (intake_calories)、消耗千卡 (burn_calories)、步数 (steps)
        const fitnessExtraCols = [
            'meals TEXT',
            'intake_calories INTEGER DEFAULT 0',
            'burn_calories INTEGER DEFAULT 0',
            'steps INTEGER DEFAULT 0'
        ];
        targetDb.all('PRAGMA table_info(fitness_logs)', [], (err, cols) => {
            if (err || !cols) return;
            const existingCols = new Set(cols.map(c => (c.name || '').toLowerCase()));
            fitnessExtraCols.forEach(colDef => {
                const colName = colDef.split(' ')[0].toLowerCase();
                if (!existingCols.has(colName)) {
                    targetDb.run(`ALTER TABLE fitness_logs ADD COLUMN ${colDef}`, () => {});
                }
            });
        });

        // 仅清理明确带示例标记的假体重数据，绝不误删任何用户的真实体重记录
        targetDb.run(`DELETE FROM fitness_logs WHERE weight > 0 AND (note LIKE '%示例%' OR LOWER(COALESCE(note, '')) LIKE '%sample%')`);
        
        // Initialize default settings atomically if empty (safe across repeated initDb calls)
        targetDb.run(`INSERT INTO settings (brand_name, brand_tagline) SELECT '日常集', 'ATOMIC LIFE' WHERE NOT EXISTS (SELECT 1 FROM settings)`);

        // Initialize default habits ONLY if habits table is completely empty; never auto-delete user custom habits
        targetDb.get('SELECT COUNT(*) as count FROM habits', (err, row) => {
            if (row && row.count === 0) {
                const defaultHabits = [
                    { id: 'habit-water', name: '喝水', mode: 'counter', target: 8, unit: '杯', icon: '💧', order_idx: 1 },
                    { id: 'habit-exercise', name: '运动', mode: 'boolean', target: 1, unit: '次', icon: '🏃', order_idx: 2 },
                    { id: 'habit-english', name: '英语', mode: 'boolean', target: 1, unit: '次', icon: '📖', order_idx: 3 },
                    { id: 'habit-finance-story', name: '金融小故事', mode: 'boolean', target: 1, unit: '次', icon: '📊', order_idx: 4 },
                    { id: 'habit-sleep-8h', name: '睡够8小时', mode: 'boolean', target: 1, unit: '次', icon: '🌙', order_idx: 5 }
                ];
                defaultHabits.forEach(h => {
                    targetDb.run(`INSERT OR IGNORE INTO habits (id, name, mode, target, unit, icon, order_idx) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        [h.id, h.name, h.mode, h.target, h.unit, h.icon, h.order_idx]
                    );
                });
            }
        });

        // live_cards (实时动态卡片：快递/取餐/排队/高铁/航班/电影/用药)
        targetDb.run(`CREATE TABLE IF NOT EXISTS live_cards (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            title TEXT NOT NULL DEFAULT '',
            subtitle TEXT NOT NULL DEFAULT '',
            primary_code TEXT NOT NULL DEFAULT '',
            badge_text TEXT NOT NULL DEFAULT '',
            urgent INTEGER NOT NULL DEFAULT 0,
            event_time TEXT DEFAULT NULL,
            end_time TEXT DEFAULT NULL,
            expires_at TEXT DEFAULT NULL,
            source TEXT NOT NULL DEFAULT 'manual',
            source_app TEXT NOT NULL DEFAULT '',
            raw_text TEXT NOT NULL DEFAULT '',
            parse_method TEXT NOT NULL DEFAULT 'rule',
            details_json TEXT NOT NULL DEFAULT '{}',
            deep_link TEXT NOT NULL DEFAULT '',
            track_url TEXT NOT NULL DEFAULT '',
            last_tracked_at TEXT DEFAULT NULL,
            dedupe_key TEXT NOT NULL DEFAULT '',
            planner_task_id TEXT NOT NULL DEFAULT '',
            finance_tx_id TEXT NOT NULL DEFAULT '',
            medicine_plan_id TEXT NOT NULL DEFAULT '',
            completed_at TEXT DEFAULT NULL,
            deleted_at TEXT DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // medicine_plans (每日固定用药周期计划)
        targetDb.run(`CREATE TABLE IF NOT EXISTS medicine_plans (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            dosage TEXT NOT NULL DEFAULT '1片',
            timing_note TEXT NOT NULL DEFAULT '',
            schedule_times TEXT NOT NULL DEFAULT '["08:30"]',
            days_of_week TEXT NOT NULL DEFAULT '[]',
            active INTEGER NOT NULL DEFAULT 1,
            sync_planner INTEGER NOT NULL DEFAULT 1,
            note TEXT NOT NULL DEFAULT '',
            deleted_at TEXT DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // live_brand_links (独立 App 直达协议与常喝微信小程序绑定链接)
        targetDb.run(`CREATE TABLE IF NOT EXISTS live_brand_links (
            id TEXT PRIMARY KEY,
            brand_key TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'any',
            link_type TEXT NOT NULL DEFAULT 'app_scheme',
            target_url TEXT NOT NULL,
            keywords TEXT NOT NULL DEFAULT '',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // 复合索引加速高频查询与排序
        const indexes = [
            'CREATE INDEX IF NOT EXISTS idx_money_date ON money_records(date DESC, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_money_deleted_date ON money_records(deleted_at, date DESC, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_money_external_id ON money_records(external_id)',
            'CREATE INDEX IF NOT EXISTS idx_planner_deleted_date ON planner_tasks(deleted_at, date ASC, start_time ASC)',
            'CREATE INDEX IF NOT EXISTS idx_planner_recurring_id ON planner_tasks(recurring_id)',
            'CREATE INDEX IF NOT EXISTS idx_fitness_deleted_date ON fitness_logs(deleted_at, date DESC, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_habit_logs_deleted_date ON habit_logs(deleted_at, date DESC, updated_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_date ON habit_logs(habit_id, date)',
            'CREATE INDEX IF NOT EXISTS idx_habits_deleted_order ON habits(deleted_at, order_idx ASC, id ASC)',
            'CREATE INDEX IF NOT EXISTS idx_anniv_deleted_date ON anniversaries(deleted_at, date ASC, id ASC)',
            'CREATE INDEX IF NOT EXISTS idx_shopping_deleted_bought ON shopping_items(deleted_at, bought ASC, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_media_deleted_created ON media_records(deleted_at, created_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_ai_logs_date ON ai_activity_logs(date DESC)',
            'CREATE INDEX IF NOT EXISTS idx_live_cards_status_deleted ON live_cards(status, deleted_at, event_time ASC, updated_at DESC)',
            'CREATE INDEX IF NOT EXISTS idx_live_cards_dedupe ON live_cards(dedupe_key, status)',
            'CREATE INDEX IF NOT EXISTS idx_medicine_plans_active ON medicine_plans(active, deleted_at)'
        ];
        indexes.forEach(sql => targetDb.run(sql, () => {}));
    });
}

module.exports = {
    db,
    rawDb,
    initDb,
    dbContext,
    getActiveDb,
    getDbCache,
    invalidateDbCache,
    getDbSchemaCache
};
