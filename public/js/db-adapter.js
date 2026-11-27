// Atom Workbench HTTP/SQLite Database Adapter & Initial Seed
function localIsoDate(d) { const x = d instanceof Date ? d : new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }

window.__SMART_PAGE__ = {
  database: {
    query: async function({databaseId}) {
      try {
        var epMap = {
          'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
          '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
          'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
          'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
          'BKWwKXS1xqnYvm3aJymRKs': 'media_records',
          'kfEDRZCc2mxiJSYx7sdMYJ': 'habit_logs'
        };
        var ep = '/api/' + epMap[databaseId];
        var res = await fetch(ep);
        if (!res.ok) throw new Error('读取数据失败');
        var data = await res.json();
        if (!Array.isArray(data)) throw new Error('数据格式不正确');
        var results = data.map(function(row) {
          var p = { record_id: row.id };
          if (epMap[databaseId]==='money_records') {
            p.__money = row;
            p["日期"] = row.date; p["分类"] = row.category; p["金额"] = row.amount; p["备注"] = (row.flow === 'income' ? '收入：' : '') + (row.note || '');
          } else if (epMap[databaseId]==='planner_tasks') {
            p["日期"] = row.date; p["内容"] = row.title; p["类型"] = row.list || row.category || '生活'; p["状态"] = row.done === 1 ? '已完成' : (row.status === 'skipped' ? '已翻篇' : '待完成'); p["status"] = row.status || (row.done === 1 ? 'done' : 'pending'); p["skip_reason"] = row.skip_reason || ''; p["skip_type"] = row.skip_type || ''; p["时间"] = row.time || ''; p["开始时间"] = row.start_time || row.time || ''; p["结束时间"] = row.end_time || ''; p["持续时长"] = row.duration || 0; p["备注"] = row.note || row.detail || ''; p["优先级"] = row.priority || 'normal'; p["提醒"] = row.remind === 1 || row.remind === true; p["重复"] = row.repeat_type || 'none'; p["周期ID"] = row.recurring_id || null;
          } else if (epMap[databaseId]==='fitness_logs') {
            p["日期"] = row.date; p["体重"] = row.weight; p["体脂率"] = row.body_fat; p["备注"] = row.note; p["运动时长"] = row.duration;
            p["热量"] = row.calories;
            p["burn_calories"] = row.burn_calories;
            p["intake_calories"] = row.intake_calories;
            p["steps"] = row.steps;
            p["meals"] = row.meals;
          } else if (epMap[databaseId]==='shopping_items') {
            p["物品名称"] = row.name; p["数量"] = row.quantity || String(row.note || '').match(/^\[数量:\s*(.*?)\]/)?.[1] || ''; p["预估价格"] = row.price; p["备注"] = row.note; p["是否已买"] = row.bought === 1 ? '已买' : '想买'; p["优先级"] = row.priority || row.urgency; p["分类"] = row.category;
          } else if (epMap[databaseId]==='media_records') {
            p["标题"] = row.title; p["类型"] = row.type; p["状态"] = row.status; p["评分"] = row.rating; p["短评"] = row.review;
          } else if (epMap[databaseId]==='habit_logs') {
            p["日期"] = row.date; p["习惯"] = row.habit_id; p["habit_id"] = row.habit_id; p["数值"] = row.value; p["完成"] = row.done;
          }
          return p;
        });
        return { results: results, hasMore: false };
      } catch(e) { throw e; }
    },
    addRecord: async function({databaseId, properties}) {
      var epMap = {
        'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
        '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
        'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
        'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
        'BKWwKXS1xqnYvm3aJymRKs': 'media_records',
        'kfEDRZCc2mxiJSYx7sdMYJ': 'habit_logs'
      };
      if (!epMap[databaseId]) throw new Error('Unknown database: ' + databaseId);
      function extractVal(v) {
        if (v === undefined || v === null) return undefined;
        if (typeof v === 'object') {
          if (v.name !== undefined) return v.name;
          if (v.select !== undefined) return typeof v.select === 'object' ? (v.select.name ?? v.select.text ?? '') : v.select;
          if (v.text !== undefined) return v.text;
          if (v.number !== undefined) return v.number;
          if (v.currency !== undefined) return v.currency;
          if (v.date !== undefined) return v.date;
          if (v.checkbox !== undefined) return v.checkbox;
        }
        return v;
      }
      var ep = '/api/' + epMap[databaseId];
      var p = properties;
      var payload = { id: extractVal(p.id) || Date.now().toString() };
      if (epMap[databaseId]==='money_records') {
        payload.date = extractVal(p['日期'] ?? p['date']); payload.amount = extractVal(p['金额'] ?? p['amount']); payload.category = extractVal(p['分类'] ?? p['category']); payload.note = extractVal(p['备注'] ?? p['note']) || ''; payload.flow = payload.note.startsWith('收入') ? 'income' : 'expense';
        Object.assign(payload, p.__money || {});
      } else if (epMap[databaseId]==='planner_tasks') {
        payload.date = p['日期']?.date || p['日期'] || localIsoDate(); payload.title = p['要做什么']?.text || p['内容']?.text || p['title'] || ''; payload.start_time = p['开始时间']?.text || p['start_time'] || p['时间']?.text || p['时间'] || ''; payload.end_time = p['结束时间']?.text || p['end_time'] || ''; payload.duration = p['持续时长']?.number || p['duration'] || null; payload.time = p['时间']?.text || p['时间'] || (payload.start_time && payload.end_time ? `${payload.start_time}-${payload.end_time}` : payload.start_time); payload.priority = p['优先级']?.select?.name || p['优先级']?.text || p['优先级'] || 'normal'; payload.list = p['清单']?.select?.name || p['类型']?.select?.name || p['类型']?.text || p['类型'] || '生活'; payload.category = payload.list; payload.note = p['备注']?.text || p['备注'] || ''; payload.detail = payload.note; payload.remind = p['提醒']?.checkbox !== undefined ? (p['提醒'].checkbox ? 1 : 0) : (p['提醒'] ? 1 : 0); payload.repeat_type = p['重复']?.text || p['repeat_type'] || 'none'; payload.recurring_id = p['周期ID']?.text || p['recurring_id'] || null; payload.done = p['完成']?.checkbox || p['状态']?.select?.name === '已完成' || p['状态']?.text === '已完成' ? 1 : 0; payload.status = p['status'] || (payload.done ? 'done' : (p['状态']?.text === '已翻篇' ? 'skipped' : 'pending')); payload.skip_reason = p['skip_reason'] || ''; payload.skip_type = p['skip_type'] || '';
      } else if (epMap[databaseId]==='fitness_logs') {
        payload.date = extractVal(p['日期'] ?? p['date']) || localIsoDate();
        const w = extractVal(p['体重'] ?? p['weight']);
        payload.weight = (w !== undefined && w !== null && w !== '' && Number(w) > 0) ? Number(w) : null;
        const bf = extractVal(p['体脂率'] ?? p['bodyFat'] ?? p['body_fat']);
        payload.body_fat = (bf !== undefined && bf !== null && bf !== '' && Number(bf) > 0) ? Number(bf) : null;
        payload.calories = Number(extractVal(p['热量'] ?? p['calories'])) || 0;
        payload.burn_calories = Number(extractVal(p['burn_calories'] ?? p['消耗'])) || 0;
        payload.intake_calories = Number(extractVal(p['intake_calories'] ?? p['摄入'])) || 0;
        payload.steps = Number(extractVal(p['steps'] ?? p['步数'])) || 0;
        const rawM = p['meals'] ?? p['餐食'];
        payload.meals = typeof rawM === 'string' ? rawM : JSON.stringify(Array.isArray(rawM) ? rawM : []);
        payload.duration = Number(extractVal(p['运动'] ?? p['运动时长'] ?? p['duration'])) || 0;
        payload.note = extractVal(p['备注'] ?? p['note']) || '';
      } else if (epMap[databaseId]==='shopping_items') {
        payload.name = extractVal(p['物品'] ?? p['物品名称'] ?? p['name']) || ''; payload.quantity = String(extractVal(p['数量'] ?? p['quantity']) || ''); payload.category = extractVal(p['分类'] ?? p['category']) || '日用品'; payload.price = Number(extractVal(p['金额'] ?? p['预估价格'] ?? p['price'])) || 0; payload.priority = extractVal(p['优先级'] ?? p['priority']) || 'normal'; payload.note = extractVal(p['备注'] ?? p['note']) || ''; const b = extractVal(p['状态'] ?? p['是否已买'] ?? p['bought']); payload.bought = (b === '已买' || b === true || b === 1 || b === '1') ? 1 : 0;
      } else if (epMap[databaseId]==='media_records') {
        payload.title = extractVal(p['标题'] ?? p['name'] ?? p['title']) || ''; payload.type = extractVal(p['类型'] ?? p['type']) || '电影'; const s = extractVal(p['状态'] ?? p['status']); if (s !== undefined) payload.status = s; payload.rating = Number(extractVal(p['评分'] ?? p['rating'])) || 0; payload.review = extractVal(p['短评'] ?? p['review']) || ''; payload.cover_url = extractVal(p['封面'] ?? p['cover_url']) || '';
      } else if (epMap[databaseId]==='habit_logs') {
        var hId = p.habit_id || p['习惯']?.text || 'habit-custom';
        var dStr = p['日期']?.date || p['日期'] || localIsoDate();
        payload.id = `${hId}_${dStr}`;
        payload.habit_id = hId;
        payload.date = dStr;
        payload.value = Number(p['数值']?.number !== undefined ? p['数值'].number : 1);
        var tgt = Number(p['目标']?.number || 1);
        payload.done = p['完成'] !== undefined ? (p['完成'] ? 1 : 0) : (payload.value >= tgt ? 1 : 0);
      }
      var res = await fetch(ep, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var resData = await res.json().catch(function(){ return {}; });
      return { id: resData.id || payload.id };
    },
    updateRecord: async function({databaseId, recordId, properties}) {
      var epMap = {
        'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
        '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
        'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
        'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
        'BKWwKXS1xqnYvm3aJymRKs': 'media_records',
        'kfEDRZCc2mxiJSYx7sdMYJ': 'habit_logs'
      };
      if (!epMap[databaseId]) throw new Error('Unknown database: ' + databaseId);
      function extractVal(v) {
        if (v === undefined || v === null) return undefined;
        if (typeof v === 'object') {
          if (v.name !== undefined) return v.name;
          if (v.select !== undefined) return typeof v.select === 'object' ? (v.select.name ?? v.select.text ?? '') : v.select;
          if (v.text !== undefined) return v.text;
          if (v.number !== undefined) return v.number;
          if (v.currency !== undefined) return v.currency;
          if (v.date !== undefined) return v.date;
          if (v.checkbox !== undefined) return v.checkbox;
        }
        return v;
      }
      var ep = '/api/' + epMap[databaseId];
      var p = properties;
      var payload = { id: recordId };
      if (epMap[databaseId]==='money_records') {
        if (p['分类'] !== undefined || p['category'] !== undefined) payload.category = extractVal(p['分类'] ?? p['category']);
        if (p['金额'] !== undefined || p['amount'] !== undefined) payload.amount = extractVal(p['金额'] ?? p['amount']);
        if (p['备注'] !== undefined || p['note'] !== undefined) { payload.note = extractVal(p['备注'] ?? p['note']); payload.flow = payload.note.startsWith('收入') ? 'income' : 'expense'; }
        Object.assign(payload, p.__money || {}, { id: recordId });
      } else if (epMap[databaseId]==='planner_tasks') {
        if (p['状态']?.text !== undefined) { payload.done = p['状态'].text === '已完成' ? 1 : 0; payload.status = p['状态'].text === '已完成' ? 'done' : (p['状态'].text === '已翻篇' ? 'skipped' : 'pending'); }
        if (p['status'] !== undefined) payload.status = p['status'];
        if (p['skip_reason'] !== undefined) payload.skip_reason = p['skip_reason'];
        if (p['skip_type'] !== undefined) payload.skip_type = p['skip_type'];
        if (p['done'] !== undefined) payload.done = p['done'] ? 1 : 0;
        if (p['内容']?.text !== undefined) payload.title = p['内容'].text;
        if (p['title'] !== undefined) payload.title = p['title'];
        if (p['日期']?.date !== undefined) payload.date = p['日期'].date;
        if (p['date'] !== undefined) payload.date = p['date'];
        if (p['开始时间']?.text !== undefined) payload.start_time = p['开始时间'].text;
        if (p['start_time'] !== undefined) payload.start_time = p['start_time'];
        if (p['结束时间']?.text !== undefined) payload.end_time = p['结束时间'].text;
        if (p['end_time'] !== undefined) payload.end_time = p['end_time'];
        if (p['持续时长']?.number !== undefined) payload.duration = p['持续时长'].number;
        if (p['duration'] !== undefined) payload.duration = p['duration'];
        if (p['时间']?.text !== undefined) payload.time = p['时间'].text;
        if (p['time'] !== undefined) payload.time = p['time'];
        if (p['清单']?.select?.name !== undefined) { payload.list = p['清单'].select.name; payload.category = payload.list; }
        if (p['list'] !== undefined) { payload.list = p['list']; payload.category = p['list']; }
        if (p['优先级']?.select?.name !== undefined) payload.priority = p['优先级'].select.name;
        if (p['priority'] !== undefined) payload.priority = p['priority'];
        if (p['备注']?.text !== undefined) { payload.note = p['备注'].text; payload.detail = payload.note; }
        if (p['note'] !== undefined) { payload.note = p['note']; payload.detail = p['note']; }
        if (p['提醒']?.checkbox !== undefined) payload.remind = p['提醒'].checkbox ? 1 : 0;
        if (p['remind'] !== undefined) payload.remind = p['remind'] ? 1 : 0;
        if (p['重复']?.text !== undefined) payload.repeat_type = p['重复'].text;
        if (p['周期ID']?.text !== undefined) payload.recurring_id = p['周期ID'].text;
      } else if (epMap[databaseId]==='fitness_logs') {
        const w = extractVal(p['体重'] ?? p['weight']); if (w !== undefined) payload.weight = (w !== null && w !== '' && Number(w) > 0) ? Number(w) : null;
        const bf = extractVal(p['体脂率'] ?? p['bodyFat'] ?? p['body_fat']); if (bf !== undefined) payload.body_fat = (bf !== null && bf !== '' && Number(bf) > 0) ? Number(bf) : null;
        const cal = extractVal(p['热量'] ?? p['calories']); if (cal !== undefined) payload.calories = Number(cal);
        const bcal = extractVal(p['burn_calories'] ?? p['消耗']); if (bcal !== undefined) payload.burn_calories = Number(bcal);
        const ical = extractVal(p['intake_calories'] ?? p['摄入']); if (ical !== undefined) payload.intake_calories = Number(ical);
        const stp = extractVal(p['steps'] ?? p['步数']); if (stp !== undefined) payload.steps = Number(stp);
        const m = p['meals'] ?? p['餐食']; if (m !== undefined) payload.meals = typeof m === 'string' ? m : JSON.stringify(Array.isArray(m) ? m : []);
        const dur = extractVal(p['运动'] ?? p['运动时长'] ?? p['duration']); if (dur !== undefined) payload.duration = Number(dur);
        const d = extractVal(p['日期'] ?? p['date']); if (d !== undefined) payload.date = d;
        const nt = extractVal(p['备注'] ?? p['note']); if (nt !== undefined) payload.note = nt;
      } else if (epMap[databaseId]==='shopping_items') {
        const b = extractVal(p['是否已买'] ?? p['bought'] ?? p['状态']); if (b !== undefined) payload.bought = (b === '已买' || b === true || b === 1 || b === '1') ? 1 : 0;
        const nm = extractVal(p['物品名称'] ?? p['name']); if (nm !== undefined) payload.name = nm;
        const qty = extractVal(p['数量'] ?? p['quantity']); if (qty !== undefined) payload.quantity = String(qty);
        const cat = extractVal(p['分类'] ?? p['category']); if (cat !== undefined) payload.category = cat;
        const pr = extractVal(p['预估价格'] ?? p['price'] ?? p['金额']); if (pr !== undefined) payload.price = Number(pr) || 0;
        const prio = extractVal(p['优先级'] ?? p['priority']); if (prio !== undefined) payload.priority = prio;
        const nt = extractVal(p['备注'] ?? p['note']); if (nt !== undefined) payload.note = nt;
      } else if (epMap[databaseId]==='media_records') {
        const s = extractVal(p['状态'] ?? p['status']); if (s !== undefined) payload.status = s;
        const r = extractVal(p['评分'] ?? p['rating']); if (r !== undefined) payload.rating = Number(r) || 0;
        const rv = extractVal(p['短评'] ?? p['review']); if (rv !== undefined) payload.review = rv;
        const t = extractVal(p['标题'] ?? p['title']); if (t !== undefined) payload.title = t;
        const tp = extractVal(p['类型'] ?? p['type']); if (tp !== undefined) payload.type = tp;
      } else if (epMap[databaseId]==='habit_logs') {
        const v = extractVal(p['数值'] ?? p['value']); if (v !== undefined) payload.value = Number(v);
        const dn = extractVal(p['完成'] ?? p['done']); if (dn !== undefined) payload.done = dn ? 1 : 0;
      }
      var res = await fetch(ep, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { success: true };
    },
    deleteRecord: async function({databaseId, recordId}) {
      var epMap = {
        'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
        '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
        'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
        'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
        'BKWwKXS1xqnYvm3aJymRKs': 'media_records',
        'kfEDRZCc2mxiJSYx7sdMYJ': 'habit_logs'
      };
      if (epMap[databaseId]) {
        var ep = '/api/' + epMap[databaseId] + '/' + recordId;
        var res = await fetch(ep, { method: 'DELETE' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
      }
      return { success: true };
    }
  }
};

(function() {
  var MS = {"version":2,"records":[{"id":"u-dyda2gq8s-mt12tgzs","type":"money","date":"2026-08-19","createdAt":1787203488312,"sample":true,"data":{"flow":"income","amount":18500,"category":"工资","note":"本月技术研发薪酬入账"}},{"id":"u-fp59h6tuf-mt12tgzs","type":"money","date":"2026-08-15","createdAt":1787203478312,"sample":true,"data":{"flow":"income","amount":2400,"category":"兼职","note":"独立博客技术专栏稿费"}},{"id":"u-dkt6sjtgm-mt12tgzs","type":"money","date":"2026-08-08","createdAt":1787203468312,"sample":true,"data":{"flow":"income","amount":560,"category":"理财","note":"稳健型定投月度分红"}},{"id":"u-o1pmypr3a-mt12tgzs","type":"money","date":"2026-08-20","createdAt":1787203497312,"sample":true,"data":{"flow":"expense","amount":42,"category":"吃饭","note":"手冲耶加雪菲 & 全麦贝果"}},{"id":"u-d4csdf6hm-mt12tgzs","type":"money","date":"2026-08-20","createdAt":1787203496312,"sample":true,"data":{"flow":"expense","amount":38,"category":"吃饭","note":"工作日轻食鸡胸肉沙拉"}},{"id":"u-ijcqzd70j-mt12tgzs","type":"money","date":"2026-08-19","createdAt":1787203486312,"sample":true,"data":{"flow":"expense","amount":168,"category":"吃饭","note":"日料双人定食聚餐"}},{"id":"u-u9cz5n2oi-mt12tgzs","type":"money","date":"2026-08-17","createdAt":1787203466312,"sample":true,"data":{"flow":"expense","amount":520,"category":"吃饭","note":"周末和牛寿喜烧家庭聚会"}},{"id":"u-8xbdylpom-mt12tgzs","type":"money","date":"2026-08-14","createdAt":1787203436312,"sample":true,"data":{"flow":"expense","amount":28,"category":"吃饭","note":"精品手作绿豆冰沙"}},{"id":"u-9tiuagr6z-mt12tgzs","type":"money","date":"2026-08-20","createdAt":1787203495312,"sample":true,"data":{"flow":"expense","amount":6,"category":"交通","note":"地铁通勤往返"}},{"id":"u-e02h8bzio-mt12tgzs","type":"money","date":"2026-08-18","createdAt":1787203476312,"sample":true,"data":{"flow":"expense","amount":128,"category":"交通","note":"高铁站往返网约专车"}},{"id":"u-jh0t1efp6-mt12tgzs","type":"money","date":"2026-08-12","createdAt":1787203416312,"sample":true,"data":{"flow":"expense","amount":16.8,"category":"交通","note":"共享单车月卡续费"}},{"id":"u-wiod81a94-mt12tgzs","type":"money","date":"2026-08-19","createdAt":1787203484312,"sample":true,"data":{"flow":"expense","amount":199,"category":"购物","note":"优衣库高支纯棉重磅白T"}},{"id":"u-xmi5bvrxv-mt12tgzs","type":"money","date":"2026-08-16","createdAt":1787203454312,"sample":true,"data":{"flow":"expense","amount":145,"category":"购物","note":"客制化机械键盘静音轴体"}},{"id":"u-5ltznurbf-mt12tgzs","type":"money","date":"2026-08-11","createdAt":1787203404312,"sample":true,"data":{"flow":"expense","amount":380,"category":"购物","note":"无印良品水洗亚麻四件套"}},{"id":"u-k9l7xin55-mt12tgzs","type":"money","date":"2026-08-18","createdAt":1787203473312,"sample":true,"data":{"flow":"expense","amount":85,"category":"娱乐","note":"IMAX 激光厅《星际穿越》电影票"}},{"id":"u-skeaqgftd-mt12tgzs","type":"money","date":"2026-08-13","createdAt":1787203423312,"sample":true,"data":{"flow":"expense","amount":136,"category":"娱乐","note":"Steam 夏季特惠独立神作"}},{"id":"u-3gzncrilw-mt12tgzs","type":"money","date":"2026-08-06","createdAt":1787203353312,"sample":true,"data":{"flow":"expense","amount":220,"category":"娱乐","note":"Livehouse 摇滚乐队现场"}},{"id":"u-lp5dvwlpt-mt12tgzs","type":"money","date":"2026-08-17","createdAt":1787203463312,"sample":true,"data":{"flow":"expense","amount":3600,"category":"房租","note":"本月青年公寓房租"}},{"id":"u-3lqcjy8h4-mt12tgzs","type":"money","date":"2026-08-16","createdAt":1787203450312,"sample":true,"data":{"flow":"expense","amount":235.5,"category":"其他","note":"夏季阶梯电费与燃气"}},{"id":"u-wwpx7zcqr-mt12tgzs","type":"money","date":"2026-08-15","createdAt":1787203443312,"sample":true,"data":{"flow":"expense","amount":210,"category":"看病","note":"深海高纯度鱼油与复合维生素"}},{"id":"u-tvg38q6t2-mt12tgzs","type":"money","date":"2026-08-10","createdAt":1787203393312,"sample":true,"data":{"flow":"expense","amount":129,"category":"学习","note":"前端系统架构性能优化专栏"}},{"id":"u-i8qtbyvdy-mt12tgzs","type":"fitness","date":"2026-07-22","createdAt":1784697898312,"sample":true,"data":{"weight":67.7,"bodyFat":21.7,"calories":1760,"duration":20,"note":"腿部大肌群训练，深度酸痛"}},{"id":"u-yftkeoopf-mt12tgzs","type":"fitness","date":"2026-07-23","createdAt":1784784298312,"sample":true,"data":{"weight":67.7,"bodyFat":21.5,"calories":1650,"duration":35,"note":"有氧拳击 40分钟，大汗淋漓"}},{"id":"u-c4hj1wnyg-mt12tgzs","type":"fitness","date":"2026-07-24","createdAt":1784870698312,"sample":true,"data":{"weight":67.7,"bodyFat":21.5,"calories":1980,"duration":50,"note":"5km 户外轻松跑，配速 5分20秒"}},{"id":"u-r99tmqsp9-mt12tgzs","type":"fitness","date":"2026-07-25","createdAt":1784957098312,"sample":true,"data":{"weight":67.6,"bodyFat":21.6,"calories":1870,"duration":35,"note":"胸背抗阻分化训练，状态拉满"}},{"id":"u-ar5lhk1q7-mt12tgzs","type":"fitness","date":"2026-07-26","createdAt":1785043498312,"sample":true,"data":{"weight":67.3,"bodyFat":21.5,"calories":1760,"duration":20,"note":"HIIT 高强度燃脂 + 核心强化"}},{"id":"u-v0nubjag3-mt12tgzs","type":"fitness","date":"2026-07-27","createdAt":1785129898312,"sample":true,"data":{"weight":67,"bodyFat":21.3,"calories":1650,"duration":50,"note":"状态平稳，晨起心率正常"}},{"id":"u-eefge8j6p-mt12tgzs","type":"fitness","date":"2026-07-28","createdAt":1785216298312,"sample":true,"data":{"weight":66.9,"bodyFat":21.1,"calories":1980,"duration":20,"note":"泡沫轴全身筋膜彻底放松"}},{"id":"u-yddjywvuv-mt12tgzs","type":"fitness","date":"2026-07-29","createdAt":1785302698312,"sample":true,"data":{"weight":66.9,"bodyFat":20.9,"calories":1870,"duration":35,"note":"低碳轻断食日，大量补充电解质水"}},{"id":"u-d9r4i72aa-mt12tgzs","type":"fitness","date":"2026-07-30","createdAt":1785389098312,"sample":true,"data":{"weight":67,"bodyFat":20.8,"calories":1760,"duration":50,"note":"腿部大肌群训练，深度酸痛"}},{"id":"u-u0nawubcf-mt12tgzs","type":"fitness","date":"2026-07-31","createdAt":1785475498312,"sample":true,"data":{"weight":66.9,"bodyFat":20.9,"calories":1650,"duration":35,"note":"有氧拳击 40分钟，大汗淋漓"}},{"id":"u-kdbpcdsa2-mt12tgzs","type":"fitness","date":"2026-08-01","createdAt":1785561898312,"sample":true,"data":{"weight":66.6,"bodyFat":20.8,"calories":1980,"duration":20,"note":"5km 户外轻松跑，配速 5分20秒"}},{"id":"u-csc947n8o-mt12tgzs","type":"fitness","date":"2026-08-02","createdAt":1785648298312,"sample":true,"data":{"weight":66.3,"bodyFat":20.7,"calories":1870,"duration":50,"note":"胸背抗阻分化训练，状态拉满"}},{"id":"u-mmpzl2yla-mt12tgzs","type":"fitness","date":"2026-08-03","createdAt":1785734698312,"sample":true,"data":{"weight":66.1,"bodyFat":20.4,"calories":1760,"duration":20,"note":"HIIT 高强度燃脂 + 核心强化"}},{"id":"u-y0w9oayir-mt12tgzs","type":"fitness","date":"2026-08-04","createdAt":1785821098312,"sample":true,"data":{"weight":66.1,"bodyFat":20.2,"calories":1650,"duration":35,"note":"状态平稳，晨起心率正常"}},{"id":"u-0wu09fjkn-mt12tgzs","type":"fitness","date":"2026-08-05","createdAt":1785907498312,"sample":true,"data":{"weight":66.2,"bodyFat":20.1,"calories":1980,"duration":50,"note":"泡沫轴全身筋膜彻底放松"}},{"id":"u-gi09zaagw-mt12tgzs","type":"fitness","date":"2026-08-06","createdAt":1785993898312,"sample":true,"data":{"weight":66.1,"bodyFat":20.2,"calories":1870,"duration":35,"note":"低碳轻断食日，大量补充电解质水"}},{"id":"u-z0z0woo68-mt12tgzs","type":"fitness","date":"2026-08-07","createdAt":1786080298312,"sample":true,"data":{"weight":65.9,"bodyFat":20.2,"calories":1760,"duration":20,"note":"腿部大肌群训练，深度酸痛"}},{"id":"u-v94evyz3v-mt12tgzs","type":"fitness","date":"2026-08-08","createdAt":1786166698312,"sample":true,"data":{"weight":65.6,"bodyFat":20.1,"calories":1650,"duration":50,"note":"有氧拳击 40分钟，大汗淋漓"}},{"id":"u-uchxx9oed-mt12tgzs","type":"fitness","date":"2026-08-09","createdAt":1786253098312,"sample":true,"data":{"weight":65.4,"bodyFat":19.8,"calories":1980,"duration":20,"note":"5km 户外轻松跑，配速 5分20秒"}},{"id":"u-rhrzjkxcn-mt12tgzs","type":"fitness","date":"2026-08-10","createdAt":1786339498312,"sample":true,"data":{"weight":65.3,"bodyFat":19.6,"calories":1870,"duration":35,"note":"胸背抗阻分化训练，状态拉满"}},{"id":"u-wqfojswqj-mt12tgzs","type":"fitness","date":"2026-08-11","createdAt":1786425898312,"sample":true,"data":{"weight":65.4,"bodyFat":19.5,"calories":1760,"duration":50,"note":"HIIT 高强度燃脂 + 核心强化"}},{"id":"u-jlrsde1qg-mt12tgzs","type":"fitness","date":"2026-08-12","createdAt":1786512298312,"sample":true,"data":{"weight":65.4,"bodyFat":19.5,"calories":1650,"duration":35,"note":"状态平稳，晨起心率正常"}},{"id":"u-p09134b62-mt12tgzs","type":"fitness","date":"2026-08-13","createdAt":1786598698312,"sample":true,"data":{"weight":65.2,"bodyFat":19.5,"calories":1980,"duration":20,"note":"泡沫轴全身筋膜彻底放松"}},{"id":"u-u0cjrhm46-mt12tgzs","type":"fitness","date":"2026-08-14","createdAt":1786685098312,"sample":true,"data":{"weight":64.9,"bodyFat":19.4,"calories":1870,"duration":50,"note":"低碳轻断食日，大量补充电解质水"}},{"id":"u-xzqvp9fu5-mt12tgzs","type":"fitness","date":"2026-08-15","createdAt":1786771498312,"sample":true,"data":{"weight":64.6,"bodyFat":19.2,"calories":1760,"duration":20,"note":"腿部大肌群训练，深度酸痛"}},{"id":"u-x8cj3c133-mt12tgzs","type":"fitness","date":"2026-08-16","createdAt":1786857898312,"sample":true,"data":{"weight":64.5,"bodyFat":18.9,"calories":1650,"duration":35,"note":"有氧拳击 40分钟，大汗淋漓"}},{"id":"u-fvbutafth-mt12tgzs","type":"fitness","date":"2026-08-17","createdAt":1786944298312,"sample":true,"data":{"weight":64.6,"bodyFat":18.8,"calories":1980,"duration":50,"note":"5km 户外轻松跑，配速 5分20秒"}},{"id":"u-cwslyja8u-mt12tgzs","type":"fitness","date":"2026-08-18","createdAt":1787030698312,"sample":true,"data":{"weight":64.6,"bodyFat":18.8,"calories":1870,"duration":35,"note":"胸背抗阻分化训练，状态拉满"}},{"id":"u-cmyfig260-mt12tgzs","type":"fitness","date":"2026-08-19","createdAt":1787117098312,"sample":true,"data":{"weight":64.5,"bodyFat":18.8,"calories":1760,"duration":20,"note":"HIIT 高强度燃脂 + 核心强化"}},{"id":"u-utm14cw1q-mt12tgzs","type":"fitness","date":"2026-08-20","createdAt":1787203498312,"sample":true,"data":{"weight":64.2,"bodyFat":18.8,"calories":1650,"duration":50,"note":"状态平稳，晨起心率正常"}},{"id":"u-npcela80m-mt12tgzs","type":"planner","date":"2026-08-20","createdAt":1787203497312,"sample":true,"data":{"title":"项目架构评审与核心模块重构","time":"10:00","priority":"high","list":"工作","note":"对齐数据在线同步与异常回滚机制","remind":true,"done":true}},{"id":"u-qh88xa54b-mt12tgzs","type":"planner","date":"2026-08-20","createdAt":1787203496312,"sample":true,"data":{"title":"取回送洗的亚麻外套与干洗衣物","time":"14:30","priority":"normal","list":"生活","note":"凭取衣码在驿站柜子自提","remind":true,"done":true}},{"id":"u-dgoxjpzjb-mt12tgzs","type":"planner","date":"2026-08-20","createdAt":1787203495312,"sample":true,"data":{"title":"整理 Notion 知识库与本周书影音","time":"17:00","priority":"normal","list":"个人","note":"归档读完的《原子习惯》书摘","remind":false,"done":false}},{"id":"u-d4ouhrr3m-mt12tgzs","type":"planner","date":"2026-08-20","createdAt":1787203494312,"sample":true,"data":{"title":"与家人视频通话沟通中秋假期安排","time":"19:30","priority":"high","list":"家庭","note":"提前确认返程车票时间","remind":true,"done":false}},{"id":"u-le1xbvunc-mt12tgzs","type":"planner","date":"2026-08-20","createdAt":1787203493312,"sample":true,"data":{"title":"阅读《设计心理学》第 3 章并做笔记","time":"21:30","priority":"low","list":"个人","note":"记录生活人机工效与物品暗示","remind":false,"done":false}},{"id":"u-vsdolq8bd-mt12tgzs","type":"planner","date":"2026-08-21","createdAt":1787203492312,"sample":true,"data":{"title":"技术团队敏捷周会与沉淀分享","time":"09:30","priority":"high","list":"工作","note":"准备 10 分钟本地 PWA 离线方案演示","remind":true,"done":false}},{"id":"u-nun69ovb8-mt12tgzs","type":"planner","date":"2026-08-21","createdAt":1787203491312,"sample":true,"data":{"title":"预约周末专业牙科洁牙与口腔检查","time":"15:00","priority":"normal","list":"个人","note":"带上医保电子凭证","remind":true,"done":false}},{"id":"u-20s98vdo6-mt12tgzs","type":"planner","date":"2026-08-21","createdAt":1787203490312,"sample":true,"data":{"title":"采购新鲜水果与下周手冲咖啡豆","time":"18:30","priority":"low","list":"生活","note":"按待买清单选购水洗耶加雪菲","remind":false,"done":false}},{"id":"u-fc6bw0yky-mt12tgzs","type":"planner","date":"2026-08-23","createdAt":1787203489312,"sample":true,"data":{"title":"Q3 季度核心产品体验改进汇报","time":"14:00","priority":"high","list":"工作","note":"准备交互原型与数据监控大盘","remind":true,"done":false}},{"id":"u-nhb6629wa-mt12tgzs","type":"planner","date":"2026-08-25","createdAt":1787203488312,"sample":true,"data":{"title":"客厅智能家居 Mesh 组网优化升级","time":"10:00","priority":"normal","list":"家庭","note":"调试传感器联动与自动化场景","remind":false,"done":false}},{"id":"u-dhism7q9u-mt12tgzs","type":"planner","date":"2026-08-27","createdAt":1787203487312,"sample":true,"data":{"title":"莫干山周末轻徒步与森林露营","time":"08:00","priority":"normal","list":"个人","note":"检查登山杖、防潮垫与户外电源","remind":true,"done":false}},{"id":"u-5b4jjp3cj-mt12tgzs","type":"home","date":"2026-08-20","createdAt":1787203497312,"sample":true,"data":{"name":"人体工学办公椅","quantity":"1 把","category":"数码","price":1699,"priority":"high","note":"双背联动支撑，拯救腰椎","bought":false}},{"id":"u-z4qj06czr-mt12tgzs","type":"home","date":"2026-08-18","createdAt":1787203496312,"sample":true,"data":{"name":"4K 显示器屏幕挂灯","quantity":"1 台","category":"数码","price":199,"priority":"normal","note":"非对称光源，减少眼疲劳","bought":true,"boughtDate":"2026-08-19"}},{"id":"u-j7k7z4nyb-mt12tgzs","type":"home","date":"2026-08-16","createdAt":1787203495312,"sample":true,"data":{"name":"氮化镓 100W 多口桌面充","quantity":"1 个","category":"数码","price":189,"priority":"normal","note":"桌面理线降噪","bought":false}},{"id":"u-5i44mz8g7-mt12tgzs","type":"home","date":"2026-08-20","createdAt":1787203494312,"sample":true,"data":{"name":"耶加雪菲水洗咖啡豆","quantity":"2 袋","category":"食品","price":88,"priority":"high","note":"浅度烘焙，茉莉与柑橘调","bought":false}},{"id":"u-p6dqi7vvb-mt12tgzs","type":"home","date":"2026-08-19","createdAt":1787203493312,"sample":true,"data":{"name":"0蔗糖纯浓缩希腊酸奶","quantity":"1 箱","category":"食品","price":45,"priority":"normal","note":"高蛋白健身加餐","bought":false}},{"id":"u-10ghemqd6-mt12tgzs","type":"home","date":"2026-08-17","createdAt":1787203492312,"sample":true,"data":{"name":"纯全麦免煮燕麦片","quantity":"2 罐","category":"食品","price":32,"priority":"normal","note":"早餐碳水储备","bought":true,"boughtDate":"2026-08-18"}},{"id":"u-6us4mpkfw-mt12tgzs","type":"home","date":"2026-08-19","createdAt":1787203491312,"sample":true,"data":{"name":"浓缩多效洗衣凝珠","quantity":"2 盒","category":"日用","price":59,"priority":"normal","note":"除菌除螨除汗味","bought":true,"boughtDate":"2026-08-20"}},{"id":"u-pue9vxu1l-mt12tgzs","type":"home","date":"2026-08-15","createdAt":1787203490312,"sample":true,"data":{"name":"雪松木无火香薰精油","quantity":"1 套","category":"日用","price":120,"priority":"low","note":"书房静心助眠","bought":false}},{"id":"u-yifslhvft-mt12tgzs","type":"home","date":"2026-08-14","createdAt":1787203489312,"sample":true,"data":{"name":"超细纤维加厚吸水毛巾","quantity":"2 条","category":"日用","price":36,"priority":"low","note":"运动擦汗专用","bought":true,"boughtDate":"2026-08-15"}}],"habits":[{"key":"wake","name":"早起晨光 (07:00)","nameEn":"Wake up early","type":"check","target":1,"unit":"次","tone":"sage","sample":true,"id":"habit-wake","entries":{"2026-07-22":1,"2026-07-26":1,"2026-07-27":1,"2026-07-28":1,"2026-07-29":1,"2026-07-30":1,"2026-07-31":1,"2026-08-01":1,"2026-08-02":1,"2026-08-03":1,"2026-08-04":1,"2026-08-05":1,"2026-08-09":1,"2026-08-10":1,"2026-08-11":1,"2026-08-12":1,"2026-08-13":1,"2026-08-14":1,"2026-08-15":1,"2026-08-16":1,"2026-08-17":1,"2026-08-18":1,"2026-08-19":1,"2026-08-20":1}},{"key":"water","name":"喝足好水","nameEn":"Drink water","type":"counter","target":8,"unit":"杯","tone":"terracotta","sample":true,"id":"habit-water","entries":{"2026-07-22":10,"2026-07-23":9,"2026-07-24":8,"2026-07-26":9,"2026-07-27":8,"2026-07-28":10,"2026-07-29":9,"2026-07-30":8,"2026-07-31":10,"2026-08-01":9,"2026-08-02":8,"2026-08-03":10,"2026-08-04":9,"2026-08-05":8,"2026-08-06":10,"2026-08-07":9,"2026-08-08":4,"2026-08-10":9,"2026-08-11":8,"2026-08-12":10,"2026-08-13":9,"2026-08-14":8,"2026-08-15":10,"2026-08-16":9,"2026-08-17":8,"2026-08-18":10,"2026-08-19":9,"2026-08-20":6}},{"key":"reading","name":"深度阅读","nameEn":"Reading","type":"number","target":30,"unit":"分钟","tone":"plum","sample":true,"id":"habit-reading","entries":{"2026-07-22":50,"2026-07-23":40,"2026-07-24":30,"2026-07-25":50,"2026-07-26":40,"2026-07-27":15,"2026-07-30":30,"2026-07-31":50,"2026-08-01":40,"2026-08-02":30,"2026-08-03":50,"2026-08-04":40,"2026-08-05":30,"2026-08-06":50,"2026-08-07":40,"2026-08-08":30,"2026-08-09":50,"2026-08-11":15,"2026-08-14":30,"2026-08-15":50,"2026-08-16":40,"2026-08-17":30,"2026-08-18":50,"2026-08-19":40,"2026-08-20":30}},{"key":"exercise","name":"核心运动与拉伸","nameEn":"Exercise & stretch","type":"check","target":1,"unit":"次","tone":"sage","sample":true,"id":"habit-exercise","entries":{"2026-07-22":1,"2026-07-23":1,"2026-07-24":1,"2026-07-25":1,"2026-07-26":1,"2026-07-27":1,"2026-07-28":1,"2026-08-03":1,"2026-08-04":1,"2026-08-05":1,"2026-08-06":1,"2026-08-07":1,"2026-08-08":1,"2026-08-09":1,"2026-08-10":1,"2026-08-11":1,"2026-08-17":1,"2026-08-18":1,"2026-08-19":1,"2026-08-20":1}},{"key":"sleep","name":"充足睡眠","nameEn":"Sleep well","type":"number","target":7.5,"unit":"小时","tone":"sand","sample":true,"id":"habit-sleep","entries":{"2026-07-22":7.7,"2026-07-23":7.5,"2026-07-24":8.1,"2026-07-25":7.9,"2026-07-26":7.7,"2026-07-27":7.5,"2026-07-28":8.1,"2026-07-29":7.9,"2026-07-30":6,"2026-08-02":7.9,"2026-08-03":7.7,"2026-08-04":7.5,"2026-08-05":8.1,"2026-08-06":7.9,"2026-08-07":7.7,"2026-08-08":7.5,"2026-08-09":8.1,"2026-08-10":7.9,"2026-08-11":7.7,"2026-08-12":7.5,"2026-08-13":8.1,"2026-08-14":6,"2026-08-16":7.5,"2026-08-17":8.1,"2026-08-18":7.9,"2026-08-19":7.7,"2026-08-20":7.5}},{"key":"money_log","name":"每日复盘与记账","nameEn":"Daily review & log","type":"check","target":1,"unit":"次","tone":"plum","sample":true,"id":"habit-money_log","entries":{"2026-07-22":1,"2026-07-23":1,"2026-07-24":1,"2026-07-25":1,"2026-07-26":1,"2026-07-27":1,"2026-07-28":1,"2026-07-29":1,"2026-07-30":1,"2026-07-31":1,"2026-08-02":1,"2026-08-03":1,"2026-08-04":1,"2026-08-05":1,"2026-08-06":1,"2026-08-07":1,"2026-08-08":1,"2026-08-09":1,"2026-08-10":1,"2026-08-11":1,"2026-08-12":1,"2026-08-13":1,"2026-08-14":1,"2026-08-15":1,"2026-08-16":1,"2026-08-17":1,"2026-08-18":1,"2026-08-19":1,"2026-08-20":1}},{"key":"mindful","name":"正念呼吸与冥想","nameEn":"Mindfulness","type":"number","target":15,"unit":"分钟","tone":"sand","sample":true,"id":"habit-mindful","entries":{"2026-07-24":15,"2026-07-26":15,"2026-07-27":15,"2026-07-28":15,"2026-07-29":15,"2026-07-30":15,"2026-07-31":15,"2026-08-01":15,"2026-08-02":15,"2026-08-05":15,"2026-08-08":15,"2026-08-09":15,"2026-08-10":15,"2026-08-11":15,"2026-08-12":15,"2026-08-13":15,"2026-08-14":15,"2026-08-15":15,"2026-08-16":15,"2026-08-17":15,"2026-08-20":15}}],"mediaItems":[{"id":"u-ij240chyo-mt12tgzt","name":"《原子习惯》","type":"书","status":"看完","rating":5,"review":"微小的改变带来复利般的惊人力量，系统大于目标。","date":"2026-08-17","cover":"","sample":true},{"id":"u-3md6g3410-mt12tgzt","name":"《置身事内：中国政府与经济发展》","type":"书","status":"看完","rating":5,"review":"语言通俗却极具洞察，理解地方治理与微观经济的必读书。","date":"2026-08-05","cover":"","sample":true},{"id":"u-a7ezml6ou-mt12tgzt","name":"《设计心理学》","type":"书","status":"在看","rating":4,"review":"重新审视生活里的一切人机工效与物品暗示。","date":"2026-08-20","cover":"","sample":true},{"id":"u-pzhv0uudx-mt12tgzt","name":"《卡拉马佐夫兄弟》","type":"书","status":"想看","rating":5,"review":"准备挑战陀翁的巅峰之作。","date":"2026-08-19","cover":"","sample":true},{"id":"u-kx1umv9au-mt12tgzt","name":"《宇宙探索编辑部》","type":"电影","status":"看完","rating":5,"review":"荒诞又真诚，浪漫得很具体。骑着驴找外星人的诗意。","date":"2026-08-18","cover":"","sample":true},{"id":"u-246usp0ju-mt12tgzt","name":"《星际穿越》","type":"电影","status":"看完","rating":5,"review":"爱是唯一可以超越时间与空间维度的存在。诺兰巅峰。","date":"2026-08-12","cover":"","sample":true},{"id":"u-8rwkhv7fk-mt12tgzt","name":"《奥本海默》","type":"电影","status":"看完","rating":5,"review":"普罗米修斯盗取了天火，声音与静默的张力极佳。","date":"2026-07-29","cover":"","sample":true},{"id":"u-k8bprgsxx-mt12tgzt","name":"《完美的日子》","type":"电影","status":"看完","rating":5,"review":"文德斯拍出了日常琐碎里最动人的禅意与宁静。","date":"2026-07-21","cover":"","sample":true},{"id":"u-mhyakenla-mt12tgzt","name":"《漫长的季节》","type":"剧","status":"看完","rating":5,"review":"往前看，别回头。东北往事与时代落幕的深沉挽歌。","date":"2026-08-02","cover":"","sample":true},{"id":"u-u0hzcmtq9-mt12tgzt","name":"《人生切割术》第一季","type":"剧","status":"看完","rating":5,"review":"设定绝妙的反乌托邦悬疑，工作与生活的终极撕裂。","date":"2026-07-26","cover":"","sample":true},{"id":"u-7y7i1q9sm-mt12tgzt","name":"《First Love / 初恋》宇多田光","type":"音乐","status":"看完","rating":5,"review":"无论什么时候听，前奏一响就起鸡皮疙瘩。","date":"2026-08-15","cover":"","sample":true},{"id":"u-g6qx55l77-mt12tgzt","name":"《Kind of Blue》Miles Davis","type":"音乐","status":"看完","rating":5,"review":"深夜写代码与安静思考时的最佳爵士伴侣。","date":"2026-08-10","cover":"","sample":true},{"id":"u-j1e3m74dy-mt12tgzt","name":"《塞尔达传说：王国之泪》","type":"游戏","status":"看完","rating":5,"review":"物理引擎与建造机制的奇迹，探索感与自由度天花板。","date":"2026-08-08","cover":"","sample":true},{"id":"u-hbik4ejmy-mt12tgzt","name":"《黑神话：悟空》","type":"游戏","status":"在看","rating":5,"review":"踏上取经路，中式美学与动作设计的扎实答卷。","date":"2026-08-19","cover":"","sample":true}],"drafts":{},"settings":{"theme":"plum","brand":{"name":"日常集","avatar":"日","tagline":"生活有迹可循","theme":"plum"},"recordsSinceExport":0,"moneySinceExport":0,"fitnessSinceExport":0,"mediaView":"wall","mediaStatusFilter":"all","mediaRatingFilter":0,"archiveFilter":"all","weeklyPlan":[{"id":"p-1","group":"运动","title":"力量训练（胸背分化抗阻） 2次","titleEn":"Strength training ×2","note":"每次 45-60 分钟","done":true},{"id":"p-2","group":"运动","title":"中低强度有氧（慢跑/单车） 3次","titleEn":"Moderate cardio ×3","note":"心率控制在 130-145 bpm","done":true},{"id":"p-3","group":"运动","title":"核心强化与全身深度拉伸 2次","titleEn":"Core & stretching ×2","note":"泡沫轴筋膜放松 15分钟","done":false},{"id":"p-4","group":"饮食","title":"每餐保证一掌心优质蛋白质","titleEn":"Palm-size protein per meal","note":"深海鱼、鸡蛋、鸡胸肉或豆制品","done":true},{"id":"p-5","group":"饮食","title":"午晚餐新鲜深色蔬菜占一半","titleEn":"Veggies = half plate","note":"羽衣甘蓝、西兰花、菠菜","done":true},{"id":"p-6","group":"饮食","title":"戒除含糖饮料与油炸深加工食品","titleEn":"No sugary drinks / deep fried","note":"多喝乌龙茶或手冲黑咖啡","done":true},{"id":"p-7","group":"恢复","title":"晚间 23:00 前放下手机准备睡眠","titleEn":"Screen-free by 23:00","note":"保证 7.5 小时深度休息","done":false}],"fitnessProfile":{"height":178,"target":62.5,"age":24,"sex":"male","activity":1.55}}};
  if (localStorage.getItem('atom_v16') !== '1') {
    localStorage.setItem('daily_atlas_state_v2', JSON.stringify(MS));
    localStorage.setItem('atom_v16', '1');
  }
})();

