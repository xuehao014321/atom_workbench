// Atom Workbench HTTP/SQLite Database Adapter & Initial Seed
function localIsoDate(d) { const x = d instanceof Date ? d : new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }

(function() {
  var EP_MAP = {
    'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
    '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
    'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
    'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
    'BKWwKXS1xqnYvm3aJymRKs': 'media_records',
    'kfEDRZCc2mxiJSYx7sdMYJ': 'habit_logs'
  };

  function extractVal(v) {
    if (v === undefined || v === null || typeof v !== 'object') return v;
    if (v.name !== undefined) return v.name;
    if (v.select !== undefined) return typeof v.select === 'object' ? (v.select.name ?? v.select.text ?? '') : v.select;
    for (var k of ['text', 'number', 'currency', 'date', 'checkbox']) {
      if (v[k] !== undefined) return v[k];
    }
    return v;
  }

  function transformRows(tableName, data) {
    if (!Array.isArray(data)) return [];
    return data.map(function(row) {
      var p = { record_id: row.id };
      if (tableName === 'money_records') {
        p.__money = row;
        p["日期"] = row.date; p["分类"] = row.category; p["金额"] = row.amount; p["备注"] = (row.flow === 'income' ? '收入：' : '') + (row.note || '');
      } else if (tableName === 'planner_tasks') {
        p["日期"] = row.date; p["内容"] = row.title; p["类型"] = row.list || row.category || '生活';
        p["状态"] = row.done === 1 ? '已完成' : (row.status === 'skipped' ? '已翻篇' : '待完成');
        p["status"] = row.status || (row.done === 1 ? 'done' : 'pending');
        p["skip_reason"] = row.skip_reason || ''; p["skip_type"] = row.skip_type || '';
        p["时间"] = row.time || ''; p["开始时间"] = row.start_time || row.time || ''; p["结束时间"] = row.end_time || '';
        p["持续时长"] = row.duration || 0; p["备注"] = row.note || row.detail || '';
        p["优先级"] = row.priority || 'normal'; p["提醒"] = row.remind === 1 || row.remind === true;
        p["重复"] = row.repeat_type || 'none'; p["周期ID"] = row.recurring_id || null;
      } else if (tableName === 'fitness_logs') {
        p["日期"] = row.date; p["体重"] = row.weight; p["体脂率"] = row.body_fat; p["备注"] = row.note;
        p["运动时长"] = row.duration; p["热量"] = row.calories; p["burn_calories"] = row.burn_calories;
        p["intake_calories"] = row.intake_calories; p["steps"] = row.steps; p["meals"] = row.meals;
      } else if (tableName === 'shopping_items') {
        p["物品名称"] = row.name; p["数量"] = row.quantity || String(row.note || '').match(/^\[数量:\s*(.*?)\]/)?.[1] || '';
        p["预估价格"] = row.price; p["备注"] = row.note; p["是否已买"] = row.bought === 1 ? '已买' : '想买';
        p["优先级"] = row.priority || row.urgency; p["分类"] = row.category;
      } else if (tableName === 'media_records') {
        p["标题"] = row.title; p["类型"] = row.type; p["状态"] = row.status; p["评分"] = row.rating; p["短评"] = row.review;
      } else if (tableName === 'habit_logs') {
        p["日期"] = row.date; p["习惯"] = row.habit_id; p["habit_id"] = row.habit_id; p["数值"] = row.value; p["完成"] = row.done;
      }
      return p;
    });
  }

  function buildPayload(table, p, id, isUpdate) {
    var payload = { id: id || extractVal(p.id) || Date.now().toString() };
    var setIf = function(key, val) { if (!isUpdate || val !== undefined) payload[key] = val; };
    if (table === 'money_records') {
      var dt = extractVal(p['日期'] ?? p['date']), amt = extractVal(p['金额'] ?? p['amount']), cat = extractVal(p['分类'] ?? p['category']), nt = extractVal(p['备注'] ?? p['note']);
      if (!isUpdate) {
        payload.date = dt; payload.amount = amt; payload.category = cat; payload.note = nt || '';
        payload.flow = payload.note.startsWith('收入') ? 'income' : 'expense';
      } else {
        if (cat !== undefined) payload.category = cat;
        if (amt !== undefined) payload.amount = amt;
        if (nt !== undefined) { payload.note = nt; payload.flow = nt.startsWith('收入') ? 'income' : 'expense'; }
      }
      Object.assign(payload, p.__money || {}, id ? { id: id } : {});
    } else if (table === 'planner_tasks') {
      if (isUpdate) {
        if (p['状态']?.text !== undefined) { payload.done = p['状态'].text === '已完成' ? 1 : 0; payload.status = p['状态'].text === '已完成' ? 'done' : (p['状态'].text === '已翻篇' ? 'skipped' : 'pending'); }
        [['status','status'],['skip_reason','skip_reason'],['skip_type','skip_type'],['title','title'],['date','date'],['start_time','start_time'],['end_time','end_time'],['duration','duration'],['time','time'],['priority','priority'],['repeat_type','重复']].forEach(function(pair){ if (p[pair[0]] !== undefined) payload[pair[0]] = p[pair[0]]; });
        if (p['done'] !== undefined) payload.done = p['done'] ? 1 : 0;
        if (p['内容']?.text !== undefined) payload.title = p['内容'].text;
        if (p['日期']?.date !== undefined) payload.date = p['日期'].date;
        if (p['开始时间']?.text !== undefined) payload.start_time = p['开始时间'].text;
        if (p['结束时间']?.text !== undefined) payload.end_time = p['结束时间'].text;
        if (p['持续时长']?.number !== undefined) payload.duration = p['持续时长'].number;
        if (p['时间']?.text !== undefined) payload.time = p['时间'].text;
        if (p['清单']?.select?.name !== undefined || p['list'] !== undefined) { payload.list = p['清单']?.select?.name ?? p['list']; payload.category = payload.list; }
        if (p['优先级']?.select?.name !== undefined) payload.priority = p['优先级'].select.name;
        if (p['备注']?.text !== undefined || p['note'] !== undefined) { payload.note = p['备注']?.text ?? p['note']; payload.detail = payload.note; }
        if (p['提醒']?.checkbox !== undefined) payload.remind = p['提醒'].checkbox ? 1 : 0; else if (p['remind'] !== undefined) payload.remind = p['remind'] ? 1 : 0;
        if (p['重复']?.text !== undefined) payload.repeat_type = p['重复'].text;
        if (p['周期ID']?.text !== undefined) payload.recurring_id = p['周期ID'].text;
      } else {
        payload.date = p['日期']?.date || p['日期'] || localIsoDate(); payload.title = p['要做什么']?.text || p['内容']?.text || p['title'] || '';
        payload.start_time = p['开始时间']?.text || p['start_time'] || p['时间']?.text || p['时间'] || ''; payload.end_time = p['结束时间']?.text || p['end_time'] || '';
        payload.duration = p['持续时长']?.number || p['duration'] || null; payload.time = p['时间']?.text || p['时间'] || (payload.start_time && payload.end_time ? `${payload.start_time}-${payload.end_time}` : payload.start_time);
        payload.priority = p['优先级']?.select?.name || p['优先级']?.text || p['优先级'] || 'normal'; payload.list = p['清单']?.select?.name || p['类型']?.select?.name || p['类型']?.text || p['类型'] || '生活';
        payload.category = payload.list; payload.note = p['备注']?.text || p['备注'] || ''; payload.detail = payload.note;
        payload.remind = p['提醒']?.checkbox !== undefined ? (p['提醒'].checkbox ? 1 : 0) : (p['提醒'] ? 1 : 0);
        payload.repeat_type = p['重复']?.text || p['repeat_type'] || 'none'; payload.recurring_id = p['周期ID']?.text || p['recurring_id'] || null;
        payload.done = p['完成']?.checkbox || p['状态']?.select?.name === '已完成' || p['状态']?.text === '已完成' ? 1 : 0;
        payload.status = p['status'] || (payload.done ? 'done' : (p['状态']?.text === '已翻篇' ? 'skipped' : 'pending'));
        payload.skip_reason = p['skip_reason'] || ''; payload.skip_type = p['skip_type'] || '';
      }
    } else if (table === 'fitness_logs') {
      var d = extractVal(p['日期'] ?? p['date']), w = extractVal(p['体重'] ?? p['weight']), bf = extractVal(p['体脂率'] ?? p['bodyFat'] ?? p['body_fat']), cal = extractVal(p['热量'] ?? p['calories']), bcal = extractVal(p['burn_calories'] ?? p['消耗']), ical = extractVal(p['intake_calories'] ?? p['摄入']), stp = extractVal(p['steps'] ?? p['步数']), m = p['meals'] ?? p['餐食'], dur = extractVal(p['运动'] ?? p['运动时长'] ?? p['duration']), nt = extractVal(p['备注'] ?? p['note']);
      setIf('date', isUpdate ? d : (d || localIsoDate()));
      if (!isUpdate || w !== undefined) payload.weight = (w !== undefined && w !== null && w !== '' && Number(w) > 0) ? Number(w) : null;
      if (!isUpdate || bf !== undefined) payload.body_fat = (bf !== undefined && bf !== null && bf !== '' && Number(bf) > 0) ? Number(bf) : null;
      setIf('calories', isUpdate ? (cal !== undefined ? Number(cal) : undefined) : (Number(cal) || 0));
      setIf('burn_calories', isUpdate ? (bcal !== undefined ? Number(bcal) : undefined) : (Number(bcal) || 0));
      setIf('intake_calories', isUpdate ? (ical !== undefined ? Number(ical) : undefined) : (Number(ical) || 0));
      setIf('steps', isUpdate ? (stp !== undefined ? Number(stp) : undefined) : (Number(stp) || 0));
      if (!isUpdate || m !== undefined) payload.meals = typeof m === 'string' ? m : JSON.stringify(Array.isArray(m) ? m : []);
      setIf('duration', isUpdate ? (dur !== undefined ? Number(dur) : undefined) : (Number(dur) || 0));
      setIf('note', isUpdate ? nt : (nt || ''));
    } else if (table === 'shopping_items') {
      var nm = extractVal(p['物品'] ?? p['物品名称'] ?? p['name']), qty = extractVal(p['数量'] ?? p['quantity']), cat = extractVal(p['分类'] ?? p['category']), pr = extractVal(p['金额'] ?? p['预估价格'] ?? p['price']), prio = extractVal(p['优先级'] ?? p['priority']), nt = extractVal(p['备注'] ?? p['note']), b = extractVal(p['状态'] ?? p['是否已买'] ?? p['bought']);
      setIf('name', isUpdate ? nm : (nm || ''));
      setIf('quantity', isUpdate ? (qty !== undefined ? String(qty) : undefined) : String(qty || ''));
      setIf('category', isUpdate ? cat : (cat || '日用品'));
      setIf('price', isUpdate ? (pr !== undefined ? (Number(pr) || 0) : undefined) : (Number(pr) || 0));
      setIf('priority', isUpdate ? prio : (prio || 'normal'));
      setIf('note', isUpdate ? nt : (nt || ''));
      if (!isUpdate || b !== undefined) payload.bought = (b === '已买' || b === true || b === 1 || b === '1') ? 1 : 0;
    } else if (table === 'media_records') {
      var t = extractVal(p['标题'] ?? p['name'] ?? p['title']), tp = extractVal(p['类型'] ?? p['type']), s = extractVal(p['状态'] ?? p['status']), r = extractVal(p['评分'] ?? p['rating']), rv = extractVal(p['短评'] ?? p['review']), cv = extractVal(p['封面'] ?? p['cover_url']);
      setIf('title', isUpdate ? t : (t || '')); setIf('type', isUpdate ? tp : (tp || '电影'));
      if (s !== undefined) payload.status = s;
      setIf('rating', isUpdate ? (r !== undefined ? (Number(r) || 0) : undefined) : (Number(r) || 0));
      setIf('review', isUpdate ? rv : (rv || ''));
      if (!isUpdate) payload.cover_url = cv || '';
    } else if (table === 'habit_logs') {
      if (isUpdate) {
        var v = extractVal(p['数值'] ?? p['value']), dn = extractVal(p['完成'] ?? p['done']);
        if (v !== undefined) payload.value = Number(v);
        if (dn !== undefined) payload.done = dn ? 1 : 0;
      } else {
        var hId = p.habit_id || p['习惯']?.text || 'habit-custom', dStr = p['日期']?.date || p['日期'] || localIsoDate();
        payload.id = `${hId}_${dStr}`; payload.habit_id = hId; payload.date = dStr;
        payload.value = Number(p['数值']?.number !== undefined ? p['数值'].number : 1);
        var tgt = Number(p['目标']?.number || 1);
        payload.done = p['完成'] !== undefined ? (p['完成'] ? 1 : 0) : (payload.value >= tgt ? 1 : 0);
      }
    }
    return payload;
  }

  window.__SMART_PAGE__ = {
    database: {
      transformRows: transformRows,
      bootstrap: async function() {
        var res = await fetch('/api/bootstrap');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var payload = await res.json();
        if (!payload || typeof payload !== 'object') throw new Error('数据格式不正确');
        return payload;
      },
      query: async function({ databaseId }) {
        var table = EP_MAP[databaseId];
        var res = await fetch('/api/' + table);
        if (!res.ok) throw new Error('读取数据失败');
        var data = await res.json();
        if (!Array.isArray(data)) throw new Error('数据格式不正确');
        return { results: transformRows(table, data), hasMore: false };
      },
      addRecord: async function({ databaseId, properties }) {
        var table = EP_MAP[databaseId];
        if (!table) throw new Error('Unknown database: ' + databaseId);
        var payload = buildPayload(table, properties, null, false);
        var res = await fetch('/api/' + table, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var resData = await res.json().catch(function() { return {}; });
        return { id: resData.id || payload.id };
      },
      updateRecord: async function({ databaseId, recordId, properties }) {
        var table = EP_MAP[databaseId];
        if (!table) throw new Error('Unknown database: ' + databaseId);
        var payload = buildPayload(table, properties, recordId, true);
        var res = await fetch('/api/' + table, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return { success: true };
      },
      deleteRecord: async function({ databaseId, recordId }) {
        var table = EP_MAP[databaseId];
        if (table) {
          var res = await fetch('/api/' + table + '/' + recordId, { method: 'DELETE' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
        }
        return { success: true };
      }
    }
  };
})();

(function() {
  var MS = {
    version: 2,
    records: [
      { id: 'demo-m1', type: 'money', date: '2026-08-20', createdAt: 1787203497312, sample: true, data: { flow: 'expense', amount: 42, category: '吃饭', note: '手冲咖啡与早餐' } },
      { id: 'demo-m2', type: 'money', date: '2026-08-19', createdAt: 1787203488312, sample: true, data: { flow: 'income', amount: 18500, category: '工资', note: '本月薪酬入账' } },
      { id: 'demo-f1', type: 'fitness', date: '2026-08-20', createdAt: 1787203498312, sample: true, data: { weight: 64.2, bodyFat: 18.8, calories: 1650, duration: 50, note: '状态平稳，晨起心率正常' } },
      { id: 'demo-p1', type: 'planner', date: '2026-08-20', createdAt: 1787203497312, sample: true, data: { title: '核心模块架构评审', time: '10:00', priority: 'high', list: '工作', note: '对齐同步与回滚机制', remind: true, done: true } },
      { id: 'demo-p2', type: 'planner', date: '2026-08-21', createdAt: 1787203492312, sample: true, data: { title: '技术周会与分享', time: '09:30', priority: 'high', list: '工作', note: '准备离线 PWA 演示', remind: true, done: false } },
      { id: 'demo-h1', type: 'home', date: '2026-08-20', createdAt: 1787203497312, sample: true, data: { name: '人体工学办公椅', quantity: '1 把', category: '数码', price: 1699, priority: 'high', note: '双背联动支撑', bought: false } }
    ],
    habits: [
      { key: 'wake', name: '早起晨光 (07:00)', nameEn: 'Wake up early', type: 'check', target: 1, unit: '次', tone: 'sage', sample: true, id: 'habit-wake', entries: { '2026-08-19': 1, '2026-08-20': 1 } },
      { key: 'water', name: '喝足好水', nameEn: 'Drink water', type: 'counter', target: 8, unit: '杯', tone: 'terracotta', sample: true, id: 'habit-water', entries: { '2026-08-19': 8, '2026-08-20': 6 } },
      { key: 'reading', name: '深度阅读', nameEn: 'Reading', type: 'number', target: 30, unit: '分钟', tone: 'plum', sample: true, id: 'habit-reading', entries: { '2026-08-19': 40, '2026-08-20': 30 } },
      { key: 'exercise', name: '核心运动与拉伸', nameEn: 'Exercise & stretch', type: 'check', target: 1, unit: '次', tone: 'sage', sample: true, id: 'habit-exercise', entries: { '2026-08-19': 1, '2026-08-20': 1 } },
      { key: 'sleep', name: '充足睡眠', nameEn: 'Sleep well', type: 'number', target: 7.5, unit: '小时', tone: 'sand', sample: true, id: 'habit-sleep', entries: { '2026-08-19': 7.7, '2026-08-20': 7.5 } }
    ],
    mediaItems: [
      { id: 'demo-md1', name: '《原子习惯》', type: '书', status: '看完', rating: 5, review: '微小的改变带来复利般的力量。', date: '2026-08-17', cover: '', sample: true },
      { id: 'demo-md2', name: '《星际穿越》', type: '电影', status: '看完', rating: 5, review: '爱可以超越时间与空间。', date: '2026-08-12', cover: '', sample: true }
    ],
    drafts: {},
    settings: {
      theme: 'plum',
      brand: { name: '日常集', avatar: '日', tagline: '生活有迹可循', theme: 'plum' },
      recordsSinceExport: 0, moneySinceExport: 0, fitnessSinceExport: 0,
      mediaView: 'wall', mediaStatusFilter: 'all', mediaRatingFilter: 0, archiveFilter: 'all',
      weeklyPlan: [
        { id: 'p-1', group: '运动', title: '力量训练（胸背分化抗阻） 2次', titleEn: 'Strength training ×2', note: '每次 45-60 分钟', done: true },
        { id: 'p-2', group: '运动', title: '中低强度有氧（慢跑/单车） 3次', titleEn: 'Moderate cardio ×3', note: '心率控制在 130-145 bpm', done: true },
        { id: 'p-4', group: '饮食', title: '每餐保证一掌心优质蛋白质', titleEn: 'Palm-size protein per meal', note: '深海鱼、鸡蛋、鸡胸肉或豆制品', done: true }
      ],
      fitnessProfile: { height: 178, target: 62.5, age: 24, sex: 'male', activity: 1.55 }
    }
  };
  if (localStorage.getItem('atom_v16') !== '1') {
    localStorage.setItem('daily_atlas_state_v2', JSON.stringify(MS));
    localStorage.setItem('atom_v16', '1');
  }
})();
