const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

function uid() {
    return 'u-' + Math.random().toString(36).substr(2, 9) + '-' + Date.now().toString(36);
}

function shiftDate(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const today = shiftDate(0);

// --- 1. RICH MONEY RECORDS ---
const moneyRecords = [
    // Income
    { id: uid(), type: 'money', date: shiftDate(-1), createdAt: Date.now() - 10000, sample: true, data: { flow: 'income', amount: 18500, category: '工资', note: '本月技术研发薪酬入账' } },
    { id: uid(), type: 'money', date: shiftDate(-5), createdAt: Date.now() - 20000, sample: true, data: { flow: 'income', amount: 2400, category: '兼职', note: '独立博客技术专栏稿费' } },
    { id: uid(), type: 'money', date: shiftDate(-12), createdAt: Date.now() - 30000, sample: true, data: { flow: 'income', amount: 560, category: '理财', note: '稳健型定投月度分红' } },
    
    // Expenses - 餐饮
    { id: uid(), type: 'money', date: today, createdAt: Date.now() - 1000, sample: true, data: { flow: 'expense', amount: 42, category: '吃饭', note: '手冲耶加雪菲 & 全麦贝果' } },
    { id: uid(), type: 'money', date: today, createdAt: Date.now() - 2000, sample: true, data: { flow: 'expense', amount: 38, category: '吃饭', note: '工作日轻食鸡胸肉沙拉' } },
    { id: uid(), type: 'money', date: shiftDate(-1), createdAt: Date.now() - 12000, sample: true, data: { flow: 'expense', amount: 168, category: '吃饭', note: '日料双人定食聚餐' } },
    { id: uid(), type: 'money', date: shiftDate(-3), createdAt: Date.now() - 32000, sample: true, data: { flow: 'expense', amount: 520, category: '吃饭', note: '周末和牛寿喜烧家庭聚会' } },
    { id: uid(), type: 'money', date: shiftDate(-6), createdAt: Date.now() - 62000, sample: true, data: { flow: 'expense', amount: 28, category: '吃饭', note: '精品手作绿豆冰沙' } },

    // Expenses - 交通
    { id: uid(), type: 'money', date: today, createdAt: Date.now() - 3000, sample: true, data: { flow: 'expense', amount: 6, category: '交通', note: '地铁通勤往返' } },
    { id: uid(), type: 'money', date: shiftDate(-2), createdAt: Date.now() - 22000, sample: true, data: { flow: 'expense', amount: 128, category: '交通', note: '高铁站往返网约专车' } },
    { id: uid(), type: 'money', date: shiftDate(-8), createdAt: Date.now() - 82000, sample: true, data: { flow: 'expense', amount: 16.8, category: '交通', note: '共享单车月卡续费' } },

    // Expenses - 购物
    { id: uid(), type: 'money', date: shiftDate(-1), createdAt: Date.now() - 14000, sample: true, data: { flow: 'expense', amount: 199, category: '购物', note: '优衣库高支纯棉重磅白T' } },
    { id: uid(), type: 'money', date: shiftDate(-4), createdAt: Date.now() - 44000, sample: true, data: { flow: 'expense', amount: 145, category: '购物', note: '客制化机械键盘静音轴体' } },
    { id: uid(), type: 'money', date: shiftDate(-9), createdAt: Date.now() - 94000, sample: true, data: { flow: 'expense', amount: 380, category: '购物', note: '无印良品水洗亚麻四件套' } },

    // Expenses - 娱乐
    { id: uid(), type: 'money', date: shiftDate(-2), createdAt: Date.now() - 25000, sample: true, data: { flow: 'expense', amount: 85, category: '娱乐', note: 'IMAX 激光厅《星际穿越》电影票' } },
    { id: uid(), type: 'money', date: shiftDate(-7), createdAt: Date.now() - 75000, sample: true, data: { flow: 'expense', amount: 136, category: '娱乐', note: 'Steam 夏季特惠独立神作' } },
    { id: uid(), type: 'money', date: shiftDate(-14), createdAt: Date.now() - 145000, sample: true, data: { flow: 'expense', amount: 220, category: '娱乐', note: 'Livehouse 摇滚乐队现场' } },

    // Expenses - 房租与居住
    { id: uid(), type: 'money', date: shiftDate(-3), createdAt: Date.now() - 35000, sample: true, data: { flow: 'expense', amount: 3600, category: '房租', note: '本月青年公寓房租' } },
    { id: uid(), type: 'money', date: shiftDate(-4), createdAt: Date.now() - 48000, sample: true, data: { flow: 'expense', amount: 235.5, category: '其他', note: '夏季阶梯电费与燃气' } },

    // Expenses - 医疗与学习
    { id: uid(), type: 'money', date: shiftDate(-5), createdAt: Date.now() - 55000, sample: true, data: { flow: 'expense', amount: 210, category: '看病', note: '深海高纯度鱼油与复合维生素' } },
    { id: uid(), type: 'money', date: shiftDate(-10), createdAt: Date.now() - 105000, sample: true, data: { flow: 'expense', amount: 129, category: '学习', note: '前端系统架构性能优化专栏' } }
];

// --- 2. RICH FITNESS RECORDS (30-day realistic trend) ---
const fitnessRecords = [];
let baseWeight = 67.8;
let baseFat = 21.8;
for (let i = 29; i >= 0; i--) {
    const d = shiftDate(-i);
    // Smooth declining trend with small noise
    const progressFactor = (29 - i) / 29;
    const currentW = Number((baseWeight - progressFactor * 3.6 + (Math.sin(i) * 0.2)).toFixed(1));
    const currentF = Number((baseFat - progressFactor * 3.2 + (Math.cos(i) * 0.15)).toFixed(1));
    const calories = 1650 + (i % 4) * 110;
    const duration = (i % 3 === 0) ? 50 : (i % 2 === 0 ? 35 : 20);
    
    const notes = [
        '状态平稳，晨起心率正常',
        'HIIT 高强度燃脂 + 核心强化',
        '胸背抗阻分化训练，状态拉满',
        '5km 户外轻松跑，配速 5分20秒',
        '有氧拳击 40分钟，大汗淋漓',
        '腿部大肌群训练，深度酸痛',
        '低碳轻断食日，大量补充电解质水',
        '泡沫轴全身筋膜彻底放松'
    ];

    fitnessRecords.push({
        id: uid(),
        type: 'fitness',
        date: d,
        createdAt: Date.now() - i * 86400000,
        sample: true,
        data: {
            weight: currentW,
            bodyFat: currentF,
            calories: calories,
            duration: duration,
            note: notes[i % notes.length]
        }
    });
}

// --- 3. RICH PLANNER RECORDS ---
const plannerRecords = [
    // Today
    { id: uid(), type: 'planner', date: today, createdAt: Date.now() - 1000, sample: true, data: { title: '项目架构评审与核心模块重构', time: '10:00', priority: 'high', list: '工作', note: '对齐数据在线同步与异常回滚机制', remind: true, done: true } },
    { id: uid(), type: 'planner', date: today, createdAt: Date.now() - 2000, sample: true, data: { title: '取回送洗的亚麻外套与干洗衣物', time: '14:30', priority: 'normal', list: '生活', note: '凭取衣码在驿站柜子自提', remind: true, done: true } },
    { id: uid(), type: 'planner', date: today, createdAt: Date.now() - 3000, sample: true, data: { title: '整理 Notion 知识库与本周书影音', time: '17:00', priority: 'normal', list: '个人', note: '归档读完的《原子习惯》书摘', remind: false, done: false } },
    { id: uid(), type: 'planner', date: today, createdAt: Date.now() - 4000, sample: true, data: { title: '与家人视频通话沟通中秋假期安排', time: '19:30', priority: 'high', list: '家庭', note: '提前确认返程车票时间', remind: true, done: false } },
    { id: uid(), type: 'planner', date: today, createdAt: Date.now() - 5000, sample: true, data: { title: '阅读《设计心理学》第 3 章并做笔记', time: '21:30', priority: 'low', list: '个人', note: '记录生活人机工效与物品暗示', remind: false, done: false } },

    // Tomorrow
    { id: uid(), type: 'planner', date: shiftDate(1), createdAt: Date.now() - 6000, sample: true, data: { title: '技术团队敏捷周会与沉淀分享', time: '09:30', priority: 'high', list: '工作', note: '准备 10 分钟本地 PWA 离线方案演示', remind: true, done: false } },
    { id: uid(), type: 'planner', date: shiftDate(1), createdAt: Date.now() - 7000, sample: true, data: { title: '预约周末专业牙科洁牙与口腔检查', time: '15:00', priority: 'normal', list: '个人', note: '带上医保电子凭证', remind: true, done: false } },
    { id: uid(), type: 'planner', date: shiftDate(1), createdAt: Date.now() - 8000, sample: true, data: { title: '采购新鲜水果与下周手冲咖啡豆', time: '18:30', priority: 'low', list: '生活', note: '按待买清单选购水洗耶加雪菲', remind: false, done: false } },

    // Future
    { id: uid(), type: 'planner', date: shiftDate(3), createdAt: Date.now() - 9000, sample: true, data: { title: 'Q3 季度核心产品体验改进汇报', time: '14:00', priority: 'high', list: '工作', note: '准备交互原型与数据监控大盘', remind: true, done: false } },
    { id: uid(), type: 'planner', date: shiftDate(5), createdAt: Date.now() - 10000, sample: true, data: { title: '客厅智能家居 Mesh 组网优化升级', time: '10:00', priority: 'normal', list: '家庭', note: '调试传感器联动与自动化场景', remind: false, done: false } },
    { id: uid(), type: 'planner', date: shiftDate(7), createdAt: Date.now() - 11000, sample: true, data: { title: '莫干山周末轻徒步与森林露营', time: '08:00', priority: 'normal', list: '个人', note: '检查登山杖、防潮垫与户外电源', remind: true, done: false } }
];

// --- 4. RICH HOME / SHOPPING RECORDS ---
const homeRecords = [
    // 数码电子
    { id: uid(), type: 'home', date: today, createdAt: Date.now() - 1000, sample: true, data: { name: '人体工学办公椅', quantity: '1 把', category: '数码', price: 1699, priority: 'high', note: '双背联动支撑，拯救腰椎', bought: false } },
    { id: uid(), type: 'home', date: shiftDate(-2), createdAt: Date.now() - 2000, sample: true, data: { name: '4K 显示器屏幕挂灯', quantity: '1 台', category: '数码', price: 199, priority: 'normal', note: '非对称光源，减少眼疲劳', bought: true, boughtDate: shiftDate(-1) } },
    { id: uid(), type: 'home', date: shiftDate(-4), createdAt: Date.now() - 3000, sample: true, data: { name: '氮化镓 100W 多口桌面充', quantity: '1 个', category: '数码', price: 189, priority: 'normal', note: '桌面理线降噪', bought: false } },

    // 美食生鲜
    { id: uid(), type: 'home', date: today, createdAt: Date.now() - 4000, sample: true, data: { name: '耶加雪菲水洗咖啡豆', quantity: '2 袋', category: '食品', price: 88, priority: 'high', note: '浅度烘焙，茉莉与柑橘调', bought: false } },
    { id: uid(), type: 'home', date: shiftDate(-1), createdAt: Date.now() - 5000, sample: true, data: { name: '0蔗糖纯浓缩希腊酸奶', quantity: '1 箱', category: '食品', price: 45, priority: 'normal', note: '高蛋白健身加餐', bought: false } },
    { id: uid(), type: 'home', date: shiftDate(-3), createdAt: Date.now() - 6000, sample: true, data: { name: '纯全麦免煮燕麦片', quantity: '2 罐', category: '食品', price: 32, priority: 'normal', note: '早餐碳水储备', bought: true, boughtDate: shiftDate(-2) } },

    // 生活日用
    { id: uid(), type: 'home', date: shiftDate(-1), createdAt: Date.now() - 7000, sample: true, data: { name: '浓缩多效洗衣凝珠', quantity: '2 盒', category: '日用', price: 59, priority: 'normal', note: '除菌除螨除汗味', bought: true, boughtDate: today } },
    { id: uid(), type: 'home', date: shiftDate(-5), createdAt: Date.now() - 8000, sample: true, data: { name: '雪松木无火香薰精油', quantity: '1 套', category: '日用', price: 120, priority: 'low', note: '书房静心助眠', bought: false } },
    { id: uid(), type: 'home', date: shiftDate(-6), createdAt: Date.now() - 9000, sample: true, data: { name: '超细纤维加厚吸水毛巾', quantity: '2 条', category: '日用', price: 36, priority: 'low', note: '运动擦汗专用', bought: true, boughtDate: shiftDate(-5) } }
];

// --- 5. RICH HABITS (7 habits with 30-day realistic matrix) ---
const habitDefs = [
    { key: 'wake', name: '早起晨光 (07:00)', nameEn: 'Wake up early', type: 'check', target: 1, unit: '次', tone: 'sage', sample: true },
    { key: 'water', name: '喝足好水', nameEn: 'Drink water', type: 'counter', target: 8, unit: '杯', tone: 'terracotta', sample: true },
    { key: 'reading', name: '深度阅读', nameEn: 'Reading', type: 'number', target: 30, unit: '分钟', tone: 'plum', sample: true },
    { key: 'exercise', name: '核心运动与拉伸', nameEn: 'Exercise & stretch', type: 'check', target: 1, unit: '次', tone: 'sage', sample: true },
    { key: 'sleep', name: '充足睡眠', nameEn: 'Sleep well', type: 'number', target: 7.5, unit: '小时', tone: 'sand', sample: true },
    { key: 'money_log', name: '每日复盘与记账', nameEn: 'Daily review & log', type: 'check', target: 1, unit: '次', tone: 'plum', sample: true },
    { key: 'mindful', name: '正念呼吸与冥想', nameEn: 'Mindfulness', type: 'number', target: 15, unit: '分钟', tone: 'sand', sample: true }
];

const habits = habitDefs.map((def, hIndex) => {
    const entries = {};
    for (let day = 29; day >= 0; day--) {
        const d = shiftDate(-day);
        // Vary completion rates per habit:
        // Wake: 80% done
        // Water: 90% done
        // Reading: 75% done
        // Exercise: 65% done
        // Sleep: 85% done
        // Money log: 95% done
        // Mindful: 60% done
        const seed = (day * 7 + hIndex * 13) % 100;
        const thresholds = [80, 90, 75, 65, 85, 95, 60];
        const isDone = seed < thresholds[hIndex];

        if (isDone) {
            if (def.type === 'counter') entries[d] = 8 + (day % 3);
            else if (def.type === 'number') {
                if (def.key === 'sleep') entries[d] = 7.5 + (day % 4) * 0.2;
                else if (def.key === 'reading') entries[d] = 30 + (day % 3) * 10;
                else entries[d] = 15;
            } else {
                entries[d] = 1;
            }
        } else if (day % 3 === 0 && def.type !== 'check') {
            // Partial
            entries[d] = def.type === 'counter' ? 4 : (def.key === 'sleep' ? 6.0 : 15);
        }
    }
    // Today's specific status
    if (def.key === 'water') entries[today] = 6;
    if (def.key === 'wake') entries[today] = 1;
    if (def.key === 'exercise') entries[today] = 1;
    if (def.key === 'sleep') entries[today] = 7.5;
    if (def.key === 'money_log') entries[today] = 1;

    return {
        ...def,
        id: `habit-${def.key}`,
        entries: entries
    };
});

// --- 6. RICH MEDIA ITEMS (10+ high quality items) ---
const mediaItems = [
    { id: uid(), name: '《原子习惯》', type: '书', status: '看完', rating: 5, review: '微小的改变带来复利般的惊人力量，系统大于目标。', date: shiftDate(-3), cover: '', sample: true },
    { id: uid(), name: '《置身事内：中国政府与经济发展》', type: '书', status: '看完', rating: 5, review: '语言通俗却极具洞察，理解地方治理与微观经济的必读书。', date: shiftDate(-15), cover: '', sample: true },
    { id: uid(), name: '《设计心理学》', type: '书', status: '在看', rating: 4, review: '重新审视生活里的一切人机工效与物品暗示。', date: today, cover: '', sample: true },
    { id: uid(), name: '《卡拉马佐夫兄弟》', type: '书', status: '想看', rating: 5, review: '准备挑战陀翁的巅峰之作。', date: shiftDate(-1), cover: '', sample: true },
    { id: uid(), name: '《宇宙探索编辑部》', type: '电影', status: '看完', rating: 5, review: '荒诞又真诚，浪漫得很具体。骑着驴找外星人的诗意。', date: shiftDate(-2), cover: '', sample: true },
    { id: uid(), name: '《星际穿越》', type: '电影', status: '看完', rating: 5, review: '爱是唯一可以超越时间与空间维度的存在。诺兰巅峰。', date: shiftDate(-8), cover: '', sample: true },
    { id: uid(), name: '《奥本海默》', type: '电影', status: '看完', rating: 5, review: '普罗米修斯盗取了天火，声音与静默的张力极佳。', date: shiftDate(-22), cover: '', sample: true },
    { id: uid(), name: '《完美的日子》', type: '电影', status: '看完', rating: 5, review: '文德斯拍出了日常琐碎里最动人的禅意与宁静。', date: shiftDate(-30), cover: '', sample: true },
    { id: uid(), name: '《漫长的季节》', type: '剧', status: '看完', rating: 5, review: '往前看，别回头。东北往事与时代落幕的深沉挽歌。', date: shiftDate(-18), cover: '', sample: true },
    { id: uid(), name: '《人生切割术》第一季', type: '剧', status: '看完', rating: 5, review: '设定绝妙的反乌托邦悬疑，工作与生活的终极撕裂。', date: shiftDate(-25), cover: '', sample: true },
    { id: uid(), name: '《First Love / 初恋》宇多田光', type: '音乐', status: '看完', rating: 5, review: '无论什么时候听，前奏一响就起鸡皮疙瘩。', date: shiftDate(-5), cover: '', sample: true },
    { id: uid(), name: '《Kind of Blue》Miles Davis', type: '音乐', status: '看完', rating: 5, review: '深夜写代码与安静思考时的最佳爵士伴侣。', date: shiftDate(-10), cover: '', sample: true },
    { id: uid(), name: '《塞尔达传说：王国之泪》', type: '游戏', status: '看完', rating: 5, review: '物理引擎与建造机制的奇迹，探索感与自由度天花板。', date: shiftDate(-12), cover: '', sample: true },
    { id: uid(), name: '《黑神话：悟空》', type: '游戏', status: '在看', rating: 5, review: '踏上取经路，中式美学与动作设计的扎实答卷。', date: shiftDate(-1), cover: '', sample: true }
];

// --- 7. WEEKLY PLAN ITEMS ---
const weeklyPlan = [
    { id: 'p-1', group: '运动', title: '力量训练（胸背分化抗阻） 2次', titleEn: 'Strength training ×2', note: '每次 45-60 分钟', done: true },
    { id: 'p-2', group: '运动', title: '中低强度有氧（慢跑/单车） 3次', titleEn: 'Moderate cardio ×3', note: '心率控制在 130-145 bpm', done: true },
    { id: 'p-3', group: '运动', title: '核心强化与全身深度拉伸 2次', titleEn: 'Core & stretching ×2', note: '泡沫轴筋膜放松 15分钟', done: false },
    { id: 'p-4', group: '饮食', title: '每餐保证一掌心优质蛋白质', titleEn: 'Palm-size protein per meal', note: '深海鱼、鸡蛋、鸡胸肉或豆制品', done: true },
    { id: 'p-5', group: '饮食', title: '午晚餐新鲜深色蔬菜占一半', titleEn: 'Veggies = half plate', note: '羽衣甘蓝、西兰花、菠菜', done: true },
    { id: 'p-6', group: '饮食', title: '戒除含糖饮料与油炸深加工食品', titleEn: 'No sugary drinks / deep fried', note: '多喝乌龙茶或手冲黑咖啡', done: true },
    { id: 'p-7', group: '恢复', title: '晚间 23:00 前放下手机准备睡眠', titleEn: 'Screen-free by 23:00', note: '保证 7.5 小时深度休息', done: false }
];

// All records combined
const allRecords = [
    ...moneyRecords,
    ...fitnessRecords,
    ...plannerRecords,
    ...homeRecords
];

// Master state payload
const completeState = {
    version: 2,
    records: allRecords,
    habits: habits,
    mediaItems: mediaItems,
    drafts: {},
    settings: {
        theme: 'plum',
        brand: { name: '日常集', avatar: '日', tagline: '生活有迹可循', theme: 'plum' },
        recordsSinceExport: 0,
        moneySinceExport: 0,
        fitnessSinceExport: 0,
        mediaView: 'wall',
        mediaStatusFilter: 'all',
        mediaRatingFilter: 0,
        archiveFilter: 'all',
        weeklyPlan: weeklyPlan,
        fitnessProfile: { height: 178, target: 62.5, age: 24, sex: 'male', activity: 1.55 }
    }
};

// 1. Write the state directly to public/initial_state.json so app.js can inject it if needed
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/initial_state.json', JSON.stringify(completeState, null, 2));

// 2. Re-inject into app.js
let appJs = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', 'utf8');

// Prepend state auto-seeder to app.js so it forces rich data into richangji-state-v1 on first load
const stateInjector = `
// --- AUTO SEED RICH DATA IF FIRST TIME OR RE-LOAD ---
(function() {
    const STATE_PAYLOAD = ${JSON.stringify(completeState)};
    const existing = localStorage.getItem('richangji-state-v1');
    if (!existing || existing.length < 500) {
        localStorage.setItem('richangji-state-v1', JSON.stringify(STATE_PAYLOAD));
    }
})();
`;

// Insert after mockDbSetup
if (!appJs.includes('// --- AUTO SEED RICH DATA')) {
    appJs = stateInjector + '\n' + appJs;
    fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', appJs);
}

// 3. Write into SQLite database
db.serialize(() => {
    // Money
    db.run('DELETE FROM money_records');
    const moneyStmt = db.prepare('INSERT INTO money_records (id, date, amount, category, note, flow) VALUES (?, ?, ?, ?, ?, ?)');
    moneyRecords.forEach(r => {
        moneyStmt.run(r.id, r.date, r.data.amount, r.data.category, r.data.note, r.data.flow);
    });
    moneyStmt.finalize();

    // Fitness
    db.run('DELETE FROM fitness_logs');
    const fitStmt = db.prepare('INSERT INTO fitness_logs (id, date, weight, body_fat, calories, duration, note) VALUES (?, ?, ?, ?, ?, ?, ?)');
    fitnessRecords.forEach(r => {
        fitStmt.run(r.id, r.date, r.data.weight, r.data.bodyFat, r.data.calories, r.data.duration, r.data.note);
    });
    fitStmt.finalize();

    // Planner
    db.run('DELETE FROM planner_tasks');
    const planStmt = db.prepare('INSERT INTO planner_tasks (id, date, title, time, priority, list, note, remind, done) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    plannerRecords.forEach(r => {
        planStmt.run(r.id, r.date, r.data.title, r.data.time, r.data.priority, r.data.list, r.data.note, r.data.remind ? 1 : 0, r.data.done ? 1 : 0);
    });
    planStmt.finalize();

    // Shopping
    db.run('DELETE FROM shopping_items');
    const shopStmt = db.prepare('INSERT INTO shopping_items (id, name, quantity, category, price, priority, note, bought) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    homeRecords.forEach(r => {
        shopStmt.run(r.id, r.data.name, r.data.quantity, r.data.category, r.data.price, r.data.priority, r.data.note, r.data.bought ? 1 : 0);
    });
    shopStmt.finalize();

    // Media
    db.run('DELETE FROM media_records');
    const mediaStmt = db.prepare('INSERT INTO media_records (id, title, type, rating, review, cover_url) VALUES (?, ?, ?, ?, ?, ?)');
    mediaItems.forEach(r => {
        mediaStmt.run(r.id, r.name, r.type, r.rating, r.review, r.cover);
    });
    mediaStmt.finalize();

    console.log('Successfully seeded rich data into both SQLite and Frontend State!');
});
