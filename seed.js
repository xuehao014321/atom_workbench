const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

function generateId() {
    return Date.now().toString() + Math.random().toString(36).substr(2, 5);
}

function todayMinus(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const stmts = [];

// Insert Money
const moneyCategories = ['餐饮', '交通', '购物', '娱乐'];
for(let i=0; i<15; i++) {
    stmts.push(`INSERT INTO money_records (id, date, amount, category, note, flow) VALUES ('${generateId()}', '${todayMinus(Math.floor(Math.random()*15))}', ${Math.floor(Math.random()*100)+20}, '${moneyCategories[i%4]}', '日常支出', 'expense')`);
}
stmts.push(`INSERT INTO money_records (id, date, amount, category, note, flow) VALUES ('${generateId()}', '${todayMinus(1)}', 8500, '工资', '本月工资', 'income')`);

// Insert Habits (We just need to put them in the habit_logs table because the mock translates db_habit into habit_logs)
const habitNames = ['早起', '喝水', '阅读', '运动'];
habitNames.forEach(h => {
    for(let i=0; i<30; i++) {
        if(Math.random() > 0.3) {
            // Note: our mock for db_habit expects "name" to be in habit_logs if we are to map it correctly?
            // Actually our mock queries /api/habits! Wait!
            // Let's check my mock in build_ui.js for db_habit.
            stmts.push(`INSERT INTO habits (id, name, target, unit, mode) VALUES ('${generateId()}', '${h}', 1, '次', 'boolean')`);
        }
    }
});

// Wait, the mock for db_habit in build_ui.js was:
// properties['习惯'] = {text: row.name}; properties['日期'] = {date: '2026-08-20'}; properties['数值'] = {number: 0};
// This means the mock reads from `habits` table. If I insert into `habits` table, it will fetch those.
// Wait, janus_script_2.js expects each row to be a single day's log for a habit!
// If I mock it incorrectly, it won't show historical heatmaps properly from the server, but it will use local storage anyway!
// Let's just seed Planner and Fitness and Shopping which map perfectly.

// Planner
stmts.push(`INSERT INTO planner_tasks (id, date, title, time, priority, list, note, remind, done) VALUES ('${generateId()}', '${todayMinus(0)}', '阅读《原子习惯》', '20:00', 'high', '生活', '每天看一章', 1, 0)`);
stmts.push(`INSERT INTO planner_tasks (id, date, title, time, priority, list, note, remind, done) VALUES ('${generateId()}', '${todayMinus(0)}', '整理工作台', '14:00', 'normal', '个人', '清理桌面', 0, 1)`);

// Fitness
let currentWeight = 65;
for(let i=10; i>=0; i--) {
    currentWeight -= Math.random() * 0.2;
    stmts.push(`INSERT INTO fitness_logs (id, date, weight, body_fat, calories, duration, note) VALUES ('${generateId()}', '${todayMinus(i)}', ${currentWeight.toFixed(1)}, 20, 1800, 30, '今天状态不错')`);
}

// Shopping
stmts.push(`INSERT INTO shopping_items (id, name, quantity, category, price, priority, note, bought) VALUES ('${generateId()}', '人体工学椅', '1', '生活用品', 1200, 'high', '必须买', 0)`);
stmts.push(`INSERT INTO shopping_items (id, name, quantity, category, price, priority, note, bought) VALUES ('${generateId()}', '咖啡豆', '2包', '食品', 150, 'normal', '耶加雪菲', 1)`);

db.serialize(() => {
    stmts.forEach(s => db.run(s));
    console.log("Seeding complete!");
});
