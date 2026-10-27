const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

const dbContext = new AsyncLocalStorage();
const dbPath = process.env.ATOM_DB_PATH || path.join(__dirname, '..', '..', 'database.sqlite');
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
            order_idx INTEGER
        )`);

        // habit_logs
        targetDb.run(`CREATE TABLE IF NOT EXISTS habit_logs (
            id TEXT PRIMARY KEY,
            habit_id TEXT,
            date TEXT,
            value REAL,
            done INTEGER,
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
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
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
        
        // Initialize default settings if empty
        targetDb.get('SELECT COUNT(*) as count FROM settings', (err, row) => {
            if (row && row.count === 0) {
                targetDb.run(`INSERT INTO settings (brand_name, brand_tagline) VALUES ('日常集', 'ATOMIC LIFE')`);
            }
        });

        // Initialize default habits if missing
        const defaultHabits = [
            { id: 'habit-wake', name: '早起晨光 (07:00)', mode: 'boolean', target: 1, unit: '次', icon: '🌅', order_idx: 1 },
            { id: 'habit-water', name: '喝足好水', mode: 'counter', target: 8, unit: '杯', icon: '💧', order_idx: 2 },
            { id: 'habit-reading', name: '深度阅读', mode: 'duration', target: 30, unit: '分钟', icon: '📖', order_idx: 3 },
            { id: 'habit-exercise', name: '核心运动与拉伸', mode: 'boolean', target: 1, unit: '次', icon: '🏃', order_idx: 4 },
            { id: 'habit-sleep', name: '充足睡眠', mode: 'duration', target: 7.5, unit: '小时', icon: '🌙', order_idx: 5 },
            { id: 'habit-money_log', name: '每日复盘与记账', mode: 'boolean', target: 1, unit: '次', icon: '📊', order_idx: 6 },
            { id: 'habit-mindful', name: '正念呼吸与冥想', mode: 'duration', target: 15, unit: '分钟', icon: '🧘', order_idx: 7 }
        ];
        defaultHabits.forEach(h => {
            targetDb.run(`INSERT OR IGNORE INTO habits (id, name, mode, target, unit, icon, order_idx) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [h.id, h.name, h.mode, h.target, h.unit, h.icon, h.order_idx]
            );
        });
    });
}

module.exports = {
    db,
    rawDb,
    initDb,
    dbContext
};
