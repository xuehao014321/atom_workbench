const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

const dbContext = new AsyncLocalStorage();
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

const db = new Proxy(rawDb, {
    get(target, prop) {
        if (prop === 'close') {
            return target.close.bind(target);
        }
        const store = dbContext.getStore();
        const activeDb = (store && store.db) ? store.db : target;
        const val = activeDb[prop];
        return typeof val === 'function' ? val.bind(activeDb) : val;
    }
});

function initDb(targetDb = rawDb) {
    targetDb.serialize(() => {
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
        
        // Initialize default settings if empty
        targetDb.get('SELECT COUNT(*) as count FROM settings', (err, row) => {
            if (row && row.count === 0) {
                targetDb.run(`INSERT INTO settings (brand_name, brand_tagline) VALUES ('日常集', 'ATOMIC LIFE')`);
            }
        });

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
    });
}

module.exports = {
    db,
    rawDb,
    initDb,
    dbContext
};
