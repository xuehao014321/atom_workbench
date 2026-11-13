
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
        payload.date = p['日期']?.date || p['日期'] || isoDate(); payload.title = p['要做什么']?.text || p['内容']?.text || p['title'] || ''; payload.start_time = p['开始时间']?.text || p['start_time'] || p['时间']?.text || p['时间'] || ''; payload.end_time = p['结束时间']?.text || p['end_time'] || ''; payload.duration = p['持续时长']?.number || p['duration'] || null; payload.time = p['时间']?.text || p['时间'] || (payload.start_time && payload.end_time ? `${payload.start_time}-${payload.end_time}` : payload.start_time); payload.priority = p['优先级']?.select?.name || p['优先级']?.text || p['优先级'] || 'normal'; payload.list = p['清单']?.select?.name || p['类型']?.select?.name || p['类型']?.text || p['类型'] || '生活'; payload.category = payload.list; payload.note = p['备注']?.text || p['备注'] || ''; payload.detail = payload.note; payload.remind = p['提醒']?.checkbox !== undefined ? (p['提醒'].checkbox ? 1 : 0) : (p['提醒'] ? 1 : 0); payload.repeat_type = p['重复']?.text || p['repeat_type'] || 'none'; payload.recurring_id = p['周期ID']?.text || p['recurring_id'] || null; payload.done = p['完成']?.checkbox || p['状态']?.select?.name === '已完成' || p['状态']?.text === '已完成' ? 1 : 0; payload.status = p['status'] || (payload.done ? 'done' : (p['状态']?.text === '已翻篇' ? 'skipped' : 'pending')); payload.skip_reason = p['skip_reason'] || ''; payload.skip_type = p['skip_type'] || '';
      } else if (epMap[databaseId]==='fitness_logs') {
        payload.date = extractVal(p['日期'] ?? p['date']) || isoDate();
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
        var dStr = p['日期']?.date || p['日期'] || isoDate();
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


(() => {
  'use strict';

  /* ================= Database SDK Integration ================= */
  var DB_MONEY = 'XDJ9kkEBnREX9CUtUfEylL';
  var DB_HABIT = 'kfEDRZCc2mxiJSYx7sdMYJ';
  var DB_PLAN = '1n7fUHrSSCo22FzkBxqvwS';
  var DB_FITNESS = 'xvLETFHPJf2bVZ4TsaSfQB';
  var DB_SHOPPING = 'qka5QurPgidUyG1XOW6PYd';
  var DB_MEDIA = 'BKWwKXS1xqnYvm3aJymRKs';
  var ONLINE = false, LOCAL_ONLY = !(window.ATOM_AUTH && window.ATOM_AUTH.authenticated && !window.ATOM_AUTH.isGuest);
  try { if (window.__SMART_PAGE__ && window.__SMART_PAGE__.database) { var db = window.__SMART_PAGE__.database; ONLINE = true; } } catch(e) {}

  function goLocalOnly(reason){
    console.warn("[database] " + reason);
    if (!window.ATOM_AUTH || !window.ATOM_AUTH.authenticated || window.ATOM_AUTH.isGuest) {
      LOCAL_ONLY = true;
    }
  }

  function dbFetchAll(databaseId, cb){
    if (!ONLINE || LOCAL_ONLY) { if(cb) cb(null); return; }
    var all = [], cursor = null;
    function fetchPage(){
      db.query({ databaseId: databaseId, pageSize: 100, startCursor: cursor }).then(function(result){
        all = all.concat(result.results || []);
        if (result.hasMore && result.nextCursor) { cursor = result.nextCursor; fetchPage(); }
        else { if(cb) cb(all); }
      }).catch(function(err){ if(cb) cb(null); });
    }
    fetchPage();
  }

  function dbAdd(databaseId, props, cb){
    if (!ONLINE || LOCAL_ONLY) { if(cb) cb(null); return; }
    try {
      db.addRecord({ databaseId: databaseId, properties: props }).then(function(result){
        if(result && result.id) {
          if(cb) cb(result.id);
        } else {
          goLocalOnly("写入返回空ID");
          if(cb) cb(null);
        }
      }).catch(function(err){
        goLocalOnly("写入失败: " + (err.message || err));
        if (typeof toast === 'function') toast('云端保存失败，已暂存本地待同步', true);
        if(cb) cb(null);
      });
    } catch(e){
      goLocalOnly("写入异常: " + (e.message || e));
      if(cb) cb(null);
    }
  }

  function dbUpdate(databaseId, recordId, props){
    if (!ONLINE || LOCAL_ONLY) return;
    try {
      db.updateRecord({ databaseId: databaseId, recordId: recordId, properties: props }).catch(function(err){ goLocalOnly("更新失败"); });
    } catch(e){ goLocalOnly("更新异常"); }
  }

  function dbDelete(databaseId, recordId){
    if (!ONLINE || LOCAL_ONLY) return;
    try {
      db.deleteRecord({ databaseId: databaseId, recordId: recordId }).catch(function(err){ goLocalOnly("删除失败"); });
    } catch(e){ goLocalOnly("删除异常"); }
  }

  async function syncHabitDefinitions() {
    try {
      const allowedNames = new Set(['喝水', '运动', '英语', '金融小故事', '睡够8小时']);
      const res = await fetch('/api/habits');
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const modeToType = { 'boolean': 'check', 'check': 'check', 'counter': 'counter', 'duration': 'number', 'number': 'number' };
          rows.forEach(rh => {
            if (!allowedNames.has(rh.name) || rh.deleted_at) return;
            const existing = state.habits.find(h => h.name === rh.name);
            if (existing) {
              existing.id = rh.id;
              if (rh.target) existing.target = Number(rh.target);
              if (rh.unit) existing.unit = rh.unit;
            }
          });
        }
      }
      // 严格保证客户端 state.habits 只有这 5 个习惯，多余的坚决剔除
      state.habits = state.habits.filter(h => allowedNames.has(h.name));
      saveState();
      renderHabits();
      renderHabitManageList();
    } catch(e) {}
  }

  function purgeSampleData(targetState) {
    var s = targetState || state;
    if (!s) return;
    if (Array.isArray(s.records)) {
      s.records = s.records.filter(function(r){ return !r.sample; });
    }
    if (Array.isArray(s.mediaItems)) {
      s.mediaItems = s.mediaItems.filter(function(m){ return !m.sample; });
    }
    if (Array.isArray(s.habits)) {
      s.habits.forEach(function(h){
        if (h.sample) {
          h.entries = {};
          h.sample = false;
        }
      });
    }
  }

  function pullAllRemote(cb){
    if (!ONLINE || LOCAL_ONLY) { if(cb) cb(false); return; }
    if (typeof syncAnniversaries === 'function') syncAnniversaries();
    syncHabitDefinitions();
    var pending = 6, done = 0, changed = false;
    function oneDone(c){
      done++;
      if(c) changed = true;
      if(done>=pending){
        syncPendingQueue();
        if(cb) cb(changed);
      }
    }
    dbFetchAll(DB_MONEY, function(rows){ if(rows){ mergeMoney(rows); oneDone(true); } else oneDone(false); });
    dbFetchAll(DB_HABIT, function(rows){ if(rows){ mergeHabit(rows); oneDone(true); } else oneDone(false); });
    dbFetchAll(DB_PLAN, function(rows){ if(rows){ mergePlan(rows); oneDone(true); } else oneDone(false); });
    dbFetchAll(DB_FITNESS, function(rows){ if(rows){ mergeFitness(rows); oneDone(true); } else oneDone(false); });
    dbFetchAll(DB_SHOPPING, function(rows){ if(rows){ mergeShopping(rows); oneDone(true); } else oneDone(false); });
    dbFetchAll(DB_MEDIA, function(rows){ if(rows){ mergeMedia(rows); oneDone(true); } else oneDone(false); });
  }

  function mergeMoney(rows){
    if(!rows) return;
    var remoteRecords = rows.map(function(r){
      var d = r["日期"] ? String(r["日期"]).slice(0,10) : isoDate();
      var cat = r["分类"] || "其他";
      var amt = Number(r["金额"]) || 0;
      var note = r["备注"] || "";
      var isIncome = note.indexOf("收入：") === 0;
      var full = r.__money || {};
      return {id:r.record_id||uid(),type:'money',date:d,createdAt:Date.parse(full.created_at)||Date.now(),sample:false,remoteId:r.record_id,data:{...full,flow:full.flow||(isIncome?'income':'expense'),amount:amt,category:cat,note:full.note??(isIncome?note.slice(3):note),currency:full.currency||'CNY'}};
    });
    var remoteIds = new Set(remoteRecords.map(function(r){ return r.remoteId || r.id; }));
    var unsynced = state.records.filter(function(r){ return r.type === 'money' && !r.sample && (!r.remoteId || r._syncPending); });
    state.records = state.records.filter(function(r){return r.type!=='money';}).concat(remoteRecords).concat(unsynced);
  }

  function mergeHabit(rows){
    if(!rows) return;
    var remoteEntriesByName = {};
    var remoteEntriesById = {};
    rows.forEach(function(r){
      var d = r["日期"] ? String(r["日期"]).slice(0,10) : isoDate();
      var hname = r["习惯"] || "";
      var hid = r["habit_id"] || r.record_id || "";
      var val = Number(r["数值"]) || 0;
      if(hname) {
        if(!remoteEntriesByName[hname]) remoteEntriesByName[hname] = {};
        remoteEntriesByName[hname][d] = val;
      }
      if(hid) {
        if(!remoteEntriesById[hid]) remoteEntriesById[hid] = {};
        remoteEntriesById[hid][d] = val;
      }
    });
    state.habits.forEach(function(h){
      var remote = remoteEntriesById[h.id] || remoteEntriesByName[h.name];
      if(!remote){
        for(var k in remoteEntriesByName){
          if(k && (h.name.includes(k) || k.includes(h.name))){
            remote = remoteEntriesByName[k];
            break;
          }
        }
      }
      if(remote){
        if(!h.entries) h.entries = {};
        Object.assign(h.entries, remote);
        h.sample = false;
      } else if (h.sample) {
        h.entries = {};
        h.sample = false;
      }
    });
  }

  function mergePlan(rows){
    if(!rows) return;
    var remoteRecords = rows.map(function(r){
      var d = r["日期"] ? String(r["日期"]).slice(0,10) : isoDate();
      var title = r["内容"] || "";
      var list = r["类型"] || "生活";
      var status = r["状态"] || "待完成";
      var time = r["时间"] || "";
      var startTime = r["开始时间"] || time;
      var endTime = r["结束时间"] || "";
      var duration = r["持续时长"] ? Number(r["持续时长"]) : null;
      var note = r["备注"] || "";
      var remind = r["提醒"] !== undefined ? Boolean(r["提醒"]) : true;
      var repeatType = r["重复"] || "none";
      var recurringId = r["周期ID"] || null;
      var priority = r["优先级"] || "normal";
      return {
        id: r.record_id || uid(),
        type: 'planner',
        date: d,
        createdAt: Date.now(),
        sample: false,
        remoteId: r.record_id,
        data: {
          title: title,
          list: list,
          done: (status === '已完成' || r["status"] === 'done'),
          status: (status === '已完成' || r["status"] === 'done') ? 'done' : ((status === '已翻篇' || r["status"] === 'skipped') ? 'skipped' : 'pending'),
          skip_reason: r["skip_reason"] || '',
          skip_type: r["skip_type"] || '',
          time: time,
          start_time: startTime,
          end_time: endTime,
          duration: duration,
          note: note,
          priority: priority,
          remind: remind,
          repeat_type: repeatType,
          recurring_id: recurringId
        }
      };
    });
    var remoteIds = new Set(remoteRecords.map(function(r){ return r.remoteId || r.id; }));
    var unsynced = state.records.filter(function(r){ return r.type === 'planner' && !r.sample && (!r.remoteId || r._syncPending || !remoteIds.has(r.remoteId)); });
    state.records = state.records.filter(function(r){return r.type!=='planner';}).concat(remoteRecords).concat(unsynced);
  }

  function isSampleBogusFitness(r) {
    if (!r || r.type !== 'fitness') return false;
    if (r.sample) return true;
    const w = Number(r.data?.weight || 0);
    const nt = String(r.data?.note || '');
    return w > 0 && w < 70 && (nt.includes('状态平稳') || nt.includes('示例') || nt.includes('sample') || w === 60 || w === 61.2);
  }

  function parseMealsArray(raw) {
    try {
      const arr = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : raw;
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function mergeMealsList(records) {
    const merged = [];
    const seen = new Set();
    (records || []).forEach(r => {
      parseMealsArray(r?.data?.meals).forEach(m => {
        if (!m) return;
        const key = m.id || `${m.name || ''}_${m.calories || 0}_${m.time || ''}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(m);
        }
      });
    });
    return merged;
  }

  function pickCanonicalDayFitnessRecord(dateStr) {
    const matches = (state.records || []).filter(r => r.type === 'fitness' && r.date === dateStr);
    if (!matches.length) return null;
    return matches.slice().sort((a, b) => {
      const aw = Number(a.data?.weight) > 0 ? 1 : 0;
      const bw = Number(b.data?.weight) > 0 ? 1 : 0;
      if (bw !== aw) return bw - aw;
      const am = Array.isArray(a.data?.meals) && a.data.meals.length ? 1 : 0;
      const bm = Array.isArray(b.data?.meals) && b.data.meals.length ? 1 : 0;
      if (bm !== am) return bm - am;
      const ar = a.remoteId ? 1 : 0;
      const br = b.remoteId ? 1 : 0;
      if (br !== ar) return br - ar;
      return (b.createdAt || 0) - (a.createdAt || 0);
    })[0];
  }

  function getLatestValidWeight() {
    const rec = sortedRecords('fitness', false).find(r => Number(r.data?.weight) > 0);
    return Number(rec?.data?.weight) || Number(state.settings?.fitnessProfile?.startWeight) || 80.0;
  }

  function mergeFitness(rows){
    if(!rows) return;
    var remoteRecords = rows.map(function(r){
      var d = r["日期"] ? String(r["日期"]).slice(0,10) : (r["date"] ? String(r["date"]).slice(0,10) : isoDate());
      var duration = Number(r["运动时长"] !== undefined ? r["运动时长"] : (r["duration"] || 0));
      var rawW = r["体重"] !== undefined ? r["体重"] : r["weight"];
      var weight = (rawW !== undefined && rawW !== null && rawW !== '' && Number(rawW) > 0) ? Number(rawW) : null;
      var rawBf = r["体脂率"] !== undefined ? r["体脂率"] : r["body_fat"];
      var bodyFat = (rawBf !== undefined && rawBf !== null && rawBf !== '' && Number(rawBf) > 0) ? Number(rawBf) : null;
      var calories = Number(r["热量"] !== undefined ? r["热量"] : (r["calories"] || 0));
      var hasBurnCol = r["burn_calories"] !== undefined && r["burn_calories"] !== null;
      var note = r["备注"] || r["note"] || "";
      var burn_calories = hasBurnCol ? Number(r["burn_calories"]) : (note.includes('Apple Health') ? calories : 0);
      var intake_calories = Number(r["intake_calories"] || 0);
      var steps = Number(r["steps"] || 0);
      var meals = parseMealsArray(r.meals);
      if (meals.length > 0 && !(intake_calories > 0)) {
        intake_calories = meals.reduce((s, m) => s + (Number(m.calories) || 0), 0);
      }
      return {
        id: r.record_id || r.id || uid(),
        type: 'fitness',
        date: d,
        createdAt: r.created_at ? (Date.parse(r.created_at) || Date.now()) : Date.now(),
        sample: false,
        remoteId: r.record_id || r.id,
        data: { weight, bodyFat, calories, burn_calories, intake_calories, steps, meals, duration, note }
      };
    }).filter(function(r){
      return !isSampleBogusFitness(r);
    });
    var remoteIds = new Set(remoteRecords.map(function(r){ return r.remoteId || r.id; }));
    var unsynced = state.records.filter(function(r){
      if (r.type !== 'fitness' || r.sample) return false;
      if (remoteRecords.length > 0 && !r.remoteId && String(r.data?.note || '').includes('身体真实档案起点')) return false;
      return (!r.remoteId || r._syncPending) && !remoteIds.has(r.remoteId || r.id);
    });
    state.records = state.records.filter(function(r){return r.type!=='fitness';}).concat(remoteRecords).concat(unsynced);
    if (!state.records.some(function(r){ return r.type === 'fitness'; })) {
      state.records.push({
        id: uid(),
        type: 'fitness',
        date: isoDate(),
        createdAt: Date.now(),
        sample: false,
        data: { weight: 80.0, bodyFat: null, calories: 0, burn_calories: 0, intake_calories: 0, steps: 0, meals: [], duration: 0, note: '身体真实档案起点：身高180cm · 体重80kg · 年龄21岁' }
      });
    }
  }

  function mergeShopping(rows){
    if(!rows) return;
    var remoteRecords = rows.map(function(r){
      var priority = r["优先级"] || r["priority"] || "normal";
      var boughtVal = r["bought"] !== undefined ? (r["bought"] === 1 || r["bought"] === true || r["bought"] === '1') : (r["是否已买"] === "已买");
      return {
        id: r.record_id || r.id || uid(),
        type: 'home',
        date: r["date"] || isoDate(),
        createdAt: r.created_at ? (Date.parse(r.created_at) || Date.now()) : Date.now(),
        sample: false,
        remoteId: r.record_id || r.id,
        data: {
          name: r["物品名称"] || r["name"] || "",
          quantity: String(r["数量"] !== undefined ? r["数量"] : (r["quantity"] || "")),
          category: r["分类"] || r["category"] || "日用品",
          price: Number(r["预估价格"] !== undefined ? r["预估价格"] : (r["price"] || 0)),
          priority: priority,
          note: r["备注"] || r["note"] || "",
          bought: Boolean(boughtVal)
        }
      };
    });
    var remoteIds = new Set(remoteRecords.map(function(r){ return r.remoteId || r.id; }));
    var unsynced = state.records.filter(function(r){ return r.type === 'home' && !r.sample && (!r.remoteId || r._syncPending || !remoteIds.has(r.remoteId)); });
    state.records = state.records.filter(function(r){return r.type!=='home';}).concat(remoteRecords).concat(unsynced);
  }

  function mergeMedia(rows){
    if(!rows) return;
    var typeMap = {'书':'书','剧':'剧','番':'番','书籍':'书','电影':'电影','电视剧':'剧','动漫':'番', 'book':'书', 'movie':'电影', 'music':'音乐', 'game':'游戏', '游戏':'游戏', '音乐':'音乐'};
    var statusMap = {'想看':'想看','在看':'在看','看过':'看完','看完':'看完','弃了':'弃了', 'wish':'想看', 'doing':'在看', 'done':'看完'};
    var remoteItems = rows.map(function(r){
      var type = typeMap[r["类型"]] || typeMap[r["type"]] || '电影';
      var status = statusMap[r["状态"]] || statusMap[r["status"]] || '想看';
      return {
        id: r.record_id || r.id || uid(),
        name: r["标题"] || r["title"] || r["name"] || "",
        type: type,
        status: status,
        rating: Number(r["评分"] !== undefined ? r["评分"] : (r["rating"] || 0)),
        review: r["短评"] || r["review"] || "",
        date: r["finish_date"] || r["date"] || isoDate(),
        cover: r["cover_url"] || "",
        sample: false,
        remoteId: r.record_id || r.id
      };
    });
    var remoteIds = new Set(remoteItems.map(function(m){ return m.remoteId || m.id; }));
    var unsynced = (state.mediaItems || []).filter(function(m){ return !m.sample && (!m.remoteId || m._syncPending || !remoteIds.has(m.remoteId)); });
    state.mediaItems = remoteItems.concat(unsynced);
  }

  function applyPlannerRows(rows) {
    const ids = new Set(rows.map(row => row.id));
    state.records = state.records.filter(r => !ids.has(r.id) && !ids.has(r.remoteId));
    for (const row of rows) state.records.push({ id: row.id, remoteId: row.id, type: 'planner', date: row.date, sample: false, createdAt: Date.now(), data: {
      title: row.title, time: row.time || '', start_time: row.start_time || '', end_time: row.end_time || '', duration: row.duration,
      list: row.list || row.category || '生活', priority: row.priority || 'normal', note: row.note || row.detail || '',
      remind: row.remind === 1, repeat_type: row.repeat_type || 'none', recurring_id: row.recurring_id || null, done: row.done === 1, status: row.done === 1 ? 'done' : (row.status === 'skipped' ? 'skipped' : 'pending'), skip_reason: row.skip_reason || '', skip_type: row.skip_type || ''
    } });
  }

  function pushMoney(rec, cb){
    if (!ONLINE || LOCAL_ONLY) {
      rec._syncPending = true;
      if (cb) cb(false);
      return;
    }
    var props = {};
    props["日期"] = { date: rec.date };
    props["分类"] = { text: rec.data.category || "" };
    props["金额"] = { currency: rec.data.amount || 0 };
    props["备注"] = { text: (rec.data.flow==='income'?'收入：':'') + (rec.data.note||"") };
    props.__money = { ...rec.data, id: rec.remoteId || rec.id, date: rec.date, currency: rec.data.currency || 'CNY' };
    props.id = rec.remoteId || rec.id;
    dbAdd(DB_MONEY, props, function(rid){
      if(rid) {
        rec.remoteId = rid;
        rec._syncPending = false;
        saveState();
        if (cb) cb(true, rid);
      } else {
        rec._syncPending = true;
        saveState();
        if (cb) cb(false);
      }
    });
  }

  function pushHabit(h, date){
    if (!ONLINE || LOCAL_ONLY) return;
    var props = {};
    props["habit_id"] = h.id || ('habit-' + h.key);
    props["日期"] = { date: date };
    props["习惯"] = { text: h.name || "" };
    props["数值"] = { number: Number(h.entries[date]||0) };
    props["目标"] = { number: Number(h.target||1) };
    props["备注"] = { text: h.unit || "" };
    dbAdd(DB_HABIT, props);
  }

  function pushPlan(rec, cb){
    if (!ONLINE || LOCAL_ONLY) {
      rec._syncPending = true;
      if (cb) cb(false);
      return;
    }
    var props = {};
    props["日期"] = { date: rec.date };
    props["内容"] = { text: rec.data.title || "" };
    props["类型"] = { text: rec.data.list || "生活" };
    props["状态"] = { text: rec.data.done ? "已完成" : (rec.data.status === 'skipped' ? "已翻篇" : "待完成") };
    props["时间"] = { text: rec.data.time || "" };
    props["开始时间"] = { text: rec.data.start_time || rec.data.time || "" };
    props["结束时间"] = { text: rec.data.end_time || "" };
    props["持续时长"] = { number: rec.data.duration || 0 };
    props["备注"] = { text: rec.data.note || "" };
    props["优先级"] = { text: rec.data.priority || "normal" };
    props["提醒"] = { checkbox: Boolean(rec.data.remind) };
    if (rec.data.repeat_type) props["重复"] = { text: rec.data.repeat_type };
    if (rec.data.recurring_id) props["周期ID"] = { text: rec.data.recurring_id };
    if (rec.data.status) props["status"] = rec.data.status;
    if (rec.data.skip_reason) props["skip_reason"] = rec.data.skip_reason;
    if (rec.data.skip_type) props["skip_type"] = rec.data.skip_type;
    props.id = rec.remoteId || rec.id;
    dbAdd(DB_PLAN, props, function(rid){
      if(rid) {
        rec.remoteId = rid;
        rec._syncPending = false;
        saveState();
        if (cb) cb(true, rid);
      } else {
        rec._syncPending = true;
        saveState();
        if (cb) cb(false);
      }
    });
  }

  function pushFitness(rec, cb){
    if (!ONLINE || LOCAL_ONLY) {
      rec._syncPending = true;
      if (cb) cb(false);
      return;
    }
    var props = {};
    props["日期"] = { date: rec.date };
    props["体重"] = { number: (rec.data.weight && Number(rec.data.weight) > 0) ? Number(rec.data.weight) : null };
    props["体脂率"] = { number: (rec.data.bodyFat && Number(rec.data.bodyFat) > 0) ? Number(rec.data.bodyFat) : null };
    props["备注"] = { text: rec.data.note || "" };
    props["热量"] = { number: rec.data.calories || 0 };
    props["burn_calories"] = rec.data.burn_calories || 0;
    props["intake_calories"] = rec.data.intake_calories || 0;
    props["steps"] = rec.data.steps || 0;
    props["meals"] = JSON.stringify(rec.data.meals || []);
    props["运动"] = { number: rec.data.duration || 0 };
    props.id = rec.remoteId || rec.id;
    dbAdd(DB_FITNESS, props, function(rid){
      if(rid) {
        rec.remoteId = rid;
        rec._syncPending = false;
        saveState();
        if (cb) cb(true, rid);
      } else {
        rec._syncPending = true;
        saveState();
        if (cb) cb(false);
      }
    });
  }

  function pushShopping(rec, cb){
    if (!ONLINE || LOCAL_ONLY) {
      rec._syncPending = true;
      if (cb) cb(false);
      return;
    }
    var qty = parseInt(rec.data.quantity) || 0;
    var props = {};
    props["物品名称"] = { text: rec.data.name || "" };
    props["数量"] = { number: qty };
    props["预估价格"] = { currency: rec.data.price || 0 };
    props["是否已买"] = { select: rec.data.bought ? "已买" : "待买" };
    props["备注"] = { text: rec.data.note || "" };
    props.id = rec.remoteId || rec.id;
    dbAdd(DB_SHOPPING, props, function(rid){
      if(rid) {
        rec.remoteId = rid;
        rec._syncPending = false;
        saveState();
        if (cb) cb(true, rid);
      } else {
        rec._syncPending = true;
        saveState();
        if (cb) cb(false);
      }
    });
  }

  function pushMedia(item, cb){
    if (!ONLINE || LOCAL_ONLY) {
      item._syncPending = true;
      if (cb) cb(false);
      return;
    }
    var typeMap = {'书':'书籍','电影':'电影','剧':'电视剧','番':'动漫'};
    var statusMap = {'想看':'想看','在看':'在看','看完':'看过','弃了':'在看'};
    var props = {};
    props["标题"] = { text: item.name || "" };
    props["类型"] = { select: typeMap[item.type] || "电影" };
    props["状态"] = { select: statusMap[item.status] || "想看" };
    props["评分"] = { number: item.rating || 0 };
    props["短评"] = { text: item.review || "" };
    props.id = item.remoteId || item.id;
    dbAdd(DB_MEDIA, props, function(rid){
      if(rid) {
        item.remoteId = rid;
        item._syncPending = false;
        saveState();
        if (cb) cb(true, rid);
      } else {
        item._syncPending = true;
        saveState();
        if (cb) cb(false);
      }
    });
  }

  function syncPendingQueue() {
    if (!ONLINE || LOCAL_ONLY) return;
    if (!window.ATOM_AUTH || !window.ATOM_AUTH.authenticated || window.ATOM_AUTH.isGuest) return;
    if (Array.isArray(state.records)) {
      state.records.forEach(function(rec) {
        if (!rec.sample && (!rec.remoteId || rec._syncPending)) {
          if (rec.type === 'planner') pushPlan(rec);
          else if (rec.type === 'money') pushMoney(rec);
          else if (rec.type === 'fitness') pushFitness(rec);
          else if (rec.type === 'home') pushShopping(rec);
        }
      });
    }
    if (Array.isArray(state.mediaItems)) {
      state.mediaItems.forEach(function(item) {
        if (!item.sample && (!item.remoteId || item._syncPending)) {
          pushMedia(item);
        }
      });
    }
  }

  function updateRemoteMoney(rec){
    if (!ONLINE || LOCAL_ONLY || !rec.remoteId) return;
    var props = {};
    props["分类"] = { text: rec.data.category || "" };
    props["金额"] = { currency: rec.data.amount || 0 };
    props["备注"] = { text: (rec.data.flow==='income'?'收入：':'') + (rec.data.note||"") };
    props.__money = { ...rec.data, date: rec.date, currency: rec.data.currency || 'CNY' };
    dbUpdate(DB_MONEY, rec.remoteId, props);
  }
  function deleteRemoteMoney(rid){ if(rid) dbDelete(DB_MONEY, rid); }

  function updateRemotePlan(rec){ const rid = rec.remoteId || rec.id; if (!ONLINE || LOCAL_ONLY || !rid) return; const isSk = !rec.data.done && rec.data.status === 'skipped'; dbUpdate(DB_PLAN, rid, { "状态": { text: rec.data.done ? "已完成" : (isSk ? "已翻篇" : "待完成") }, done: rec.data.done ? 1 : 0, status: rec.data.done ? 'done' : (isSk ? 'skipped' : 'pending'), skip_reason: isSk ? (rec.data.skip_reason || '') : '', skip_type: isSk ? (rec.data.skip_type || 'objective') : '', date: rec.date }); return;
    if (!ONLINE || LOCAL_ONLY || !rec.remoteId) return;
    var props = {};
    props["状态"] = { text: rec.data.done ? "已完成" : "待完成" };
    dbUpdate(DB_PLAN, rec.remoteId, props);
  }
  function deleteRemotePlan(rid){ if(rid) dbDelete(DB_PLAN, rid); }

  function updateRemoteFitness(rec){
    if (!ONLINE || LOCAL_ONLY) return;
    const rid = rec.remoteId || rec.id;
    if (!rid) return;
    var props = {};
    props["体重"] = { number: (rec.data.weight && Number(rec.data.weight) > 0) ? Number(rec.data.weight) : null };
    props["体脂率"] = { number: (rec.data.bodyFat && Number(rec.data.bodyFat) > 0) ? Number(rec.data.bodyFat) : null };
    props["热量"] = { number: rec.data.calories || 0 };
    props["burn_calories"] = rec.data.burn_calories || 0;
    props["intake_calories"] = rec.data.intake_calories || 0;
    props["steps"] = rec.data.steps || 0;
    props["meals"] = JSON.stringify(rec.data.meals || []);
    props["运动"] = { number: rec.data.duration || 0 };
    props["日期"] = { date: rec.date };
    props["备注"] = { text: rec.data.note || "" };
    dbUpdate(DB_FITNESS, rid, props);
  }
  function deleteRemoteFitness(rid){ if(rid) dbDelete(DB_FITNESS, rid); }

  function updateRemoteShopping(rec){
    if (!ONLINE || LOCAL_ONLY) return;
    const rid = rec.remoteId || rec.id;
    if (!rid) return;
    var props = {};
    props["是否已买"] = { select: rec.data.bought ? "已买" : "待买" };
    props["bought"] = rec.data.bought ? 1 : 0;
    props["物品名称"] = { text: rec.data.name || "" };
    props["数量"] = { text: String(rec.data.quantity || "") };
    props["预估价格"] = { number: rec.data.price || 0 };
    props["分类"] = { text: rec.data.category || "日用品" };
    props["优先级"] = { text: rec.data.priority || "normal" };
    props["备注"] = { text: rec.data.note || "" };
    dbUpdate(DB_SHOPPING, rid, props);
  }
  function deleteRemoteShopping(rid){ if(rid) dbDelete(DB_SHOPPING, rid); }

  function updateRemoteMedia(item){
    if (!ONLINE || LOCAL_ONLY) return;
    const rid = item.remoteId || item.id;
    if (!rid) return;
    var statusMap = {'想看':'想看','在看':'在看','看完':'看完','看过':'看完','弃了':'弃了'};
    var props = {};
    props["状态"] = { select: statusMap[item.status] || item.status || "想看" };
    props["status"] = statusMap[item.status] || item.status || "想看";
    props["评分"] = { number: item.rating || 0 };
    props["rating"] = item.rating || 0;
    props["短评"] = { text: item.review || "" };
    props["review"] = item.review || "";
    props["标题"] = { text: item.name || "" };
    dbUpdate(DB_MEDIA, rid, props);
  }
  function deleteRemoteMedia(rid){ if(rid) dbDelete(DB_MEDIA, rid); }

  const LANG_PARAM = new URL(location).searchParams.get('lang');
  const LANG = LANG_PARAM === 'en' ? 'en' : 'zh';
  document.documentElement.lang = LANG;
  const EN_I18N = {
    "日常集 · 生活工作台":"Daily Atlas · Life Workbench","日常集——把财务、习惯、健康、日程与待买清单安放在一个地方。":"Daily Atlas brings your finances, habits, health, schedule, and shopping list into one calm place.",
    "日":"D","日常集":"Daily Atlas","生活工作台":"Life Workbench","生活有迹可循":"A life you can trace","自定义":"Customize","自定义工作台外观":"Customize workbench appearance","主导航":"Main navigation","手机导航":"Mobile navigation","语言 / Language":"Language",
    "今日总览":"Today","生活模块":"LIFE","记账理财":"Money","习惯健康":"Habits & Health","减脂健身":"Fitness","日程统筹":"Planner","待买清单":"Shopping List","书影音":"Media Log","数据":"DATA","时光档案":"Life Archive",
    "本机安全保存":"Saved safely on this device","每次修改立即保存；换设备前请导出备份。":"Every change is saved instantly. Export a backup before switching devices.","距备份提醒还有 20 条":"20 entries until the next backup reminder","今天，慢慢来":"Take today at your own pace","已自动保存":"Autosaved","保存失败":"Save failed","清空示例":"Clear samples","导入":"Import","导出备份":"Export backup",
    "数据暂时存不下了":"Your data could not be saved","请先导出备份，再清理浏览器空间。刚才的修改仍保留在当前页面。":"Export a backup first, then free up browser storage. Your latest changes are still available on this page.","发现本地数据损坏":"Corrupted local data found","已为你打开安全空白页，请导入之前的备份恢复。":"A safe blank workspace has been opened. Import a previous backup to restore your data.","导入备份":"Import backup","该给生活存个档了":"Time to archive your life","新增记录已达到 20 条，建议现在导出一份备份。":"You have added 20 entries. We recommend exporting a backup now.","立即导出":"Export now",
    "今日生活指数":"TODAY'S LIFE SCORE","三件要事，一点运动，留一笔清楚账。":"Three priorities, a little movement, and one clear entry.","快速开始":"QUICK START","记下一件小事":"Capture one small thing","输入时自动保存":"Saved as you type","记一笔":"Add transaction","支出或收入":"Expense or income","排日程":"Plan task","待办与提醒":"Tasks and reminders","记体重":"Log weight","减脂趋势":"Fitness trend","待买物品":"Shopping item","采购清单":"Shopping list",
    "本月支出":"Monthly spending","预算余量充足":"Plenty of budget left","今日习惯":"Today's habits","从一件小事开始":"Start with one small thing","今日待办":"Today's tasks","0 件":"0 tasks","节奏刚刚好":"A comfortable pace","今日节奏":"TODAY'S RHYTHM","待办清单":"Task list","查看全部":"View all","连续发生":"KEEP IT GOING","习惯打卡":"Habit check-in","管理":"Manage","生活脉络":"LIFE THREAD","最近记录":"Recent entries","进入档案":"Open archive","轻提醒":"GENTLE NOTE","规律不是把每天塞满，而是知道什么值得留下。":"Routine is not about filling every day. It is about knowing what is worth keeping.","根据你的记录生成":"Generated from your entries",
    "导出 Excel":"Export Excel","收支手账":"MONEY JOURNAL","记一笔账":"Add a transaction","草稿自动保存":"Draft autosaved","草稿已保存":"Draft saved","草稿保存失败":"Draft save failed","支出":"Expense","收入":"Income","金额":"Amount","分类":"Category","日期":"Date","备注":"Note","这笔钱花在了哪里":"What was this money for?","记下这笔":"Save transaction","本月收入":"Monthly income","本月剩余":"Monthly balance","月度对比":"MONTHLY COMPARISON","暂无对比":"No comparison yet","有了上月数据后，这里会显示变化":"Changes will appear once last month's data is available","月度预算":"MONTHLY BUDGET","花得明白，不必紧绷":"Spend with clarity, not pressure","预算 ¥":"Budget ¥","已使用 0%":"0% used","剩余 ¥0":"¥0 left","消费结构":"SPENDING BREAKDOWN","钱花在了哪里":"Where your money went","流水":"TRANSACTIONS","最近账目":"Recent transactions","全部分类":"All categories","消费结构饼图":"Spending breakdown pie chart","暂无支出":"No spending yet",
    "吃饭":"Dining","交通":"Transport","购物":"Shopping","娱乐":"Entertainment","房租":"Rent","看病":"Healthcare","学习":"Learning","其他":"Other","工资":"Salary","奖金":"Bonus","兼职":"Side income","理财":"Investments",
    "今天打卡":"TODAY'S CHECK-IN","完成一点，就算前进":"Every small completion counts","每次点击立即保存":"Every click saves instantly","新增习惯":"Add habit","今日完成":"Completed today","最佳连续":"Best streak","0 天":"0 days","近 30 天完成率":"30-day completion","30 天热力图":"30-DAY HEATMAP","坚持，是有形状的":"Consistency has a shape","手机可横向滑动":"Swipe horizontally on mobile","喝水":"Drink water","睡觉":"Sleep","运动":"Exercise","看书":"Read","冥想":"Meditate","杯":"cups","小时":"hours","次":"times","分钟":"minutes","页":"pages","目标":"Target","连续":"streak","已完成":"Completed","待完成":"To do","待打卡":"Not checked in","未完成":"Not completed","删除习惯":"Delete habit",
    "目标设置":"Goal settings","每日记录":"DAILY LOG","体重与体脂":"Weight & body fat","体重 kg":"Weight kg","体脂率 %":"Body fat %","摄入热量 kcal":"Calories kcal","运动分钟":"Exercise minutes","睡眠、饮食或身体感受":"Sleep, meals, or how your body feels","保存今日数据":"Save today's data","当前体重":"Current weight","距离目标":"To goal","10 斤":"5.0 kg","当前 BMI":"Current BMI","目标进度":"GOAL PROGRESS","稳稳向 55 kg 前进":"Moving steadily toward 55 kg","起点 60 kg":"Start 60 kg","目标 55 kg":"Goal 55 kg","体重趋势":"WEIGHT TREND","日波动与 7 天平均":"Daily changes and 7-day average","体重":"Weight","7 日平均":"7-day average","本周计划":"WEEKLY PLAN","运动与三餐安排":"Movement and meal plan","新增计划":"Add plan","身体日志":"BODY LOG","再记录一天，就能看到趋势":"Log one more day to see your trend","删除计划":"Delete plan",
    "力量训练 2 次":"2 strength sessions","每次 30–40 分钟":"30–40 minutes each","中低强度有氧 3 次":"3 low-to-moderate cardio sessions","快走、骑行或游泳":"Brisk walking, cycling, or swimming","每餐一掌心蛋白质":"One palm of protein per meal","鱼、蛋、瘦肉或豆制品":"Fish, eggs, lean meat, or tofu","午晚餐蔬菜占一半":"Fill half your lunch and dinner with vegetables","优先深色蔬菜":"Choose dark leafy vegetables first","主食不过度削减":"Do not cut carbs too aggressively","每餐约一拳头":"About one fist-sized serving per meal","睡够 7 小时":"Get 7 hours of sleep","恢复也是减脂计划":"Recovery is part of the plan","饮食":"Nutrition","恢复":"Recovery","无补充说明":"No additional notes","按自己的节奏完成":"Complete it at your own pace",
    "提醒事项":"REMINDERS","添加待办":"Add task","要做什么":"Task","写下一件具体的事":"Write down one specific task","时间":"Time","清单":"List","生活":"Life","工作":"Work","家庭":"Family","个人":"Personal","优先级":"Priority","普通":"Normal","高优先级":"High priority","低优先级":"Low priority","地点、准备事项或补充说明":"Location, preparation, or notes","到时间提醒我":"Remind me when it is due","加入日程":"Add to planner","今天":"Today","昨天":"Yesterday","已逾期":"Overdue","未来 7 天":"Next 7 days","一周日历":"WEEK CALENDAR","接下来七天":"The next seven days","智能清单":"SMART LIST","我的提醒事项":"My reminders","全部":"All","计划内":"Scheduled","全天":"All day","到时提醒":"Reminder on","留白":"Open","切换完成状态":"Toggle completion","删除":"Delete",
    "想买先记下":"SAVE IT FOR LATER","添加待买物品":"Add shopping item","物品名称":"Item name","例如：洗衣液、燕麦奶":"For example: detergent or oat milk","数量":"Quantity","2 盒":"2 cartons","食品":"Food","日用品":"Household","家居":"Home","数码":"Electronics","药品":"Medicine","预计单价 ¥":"Estimated unit price ¥","有空买":"When convenient","急需":"Urgent","等等再买":"Wait before buying","品牌、规格或购买渠道":"Brand, size, or where to buy","加入待买清单":"Add to shopping list","预计预算":"Estimated budget","本月买到":"Bought this month","需要的时候再买":"Buy it when you need it","待买":"To buy","已买":"Bought","数量未填":"No quantity","未分类":"Uncategorized","待定":"TBD","预计":"Estimate","燕麦奶":"Oat milk","无糖款":"Unsweetened","洗衣液":"Laundry detergent","1 瓶":"1 bottle","补充装":"Refill pack",
    "我的精神收藏":"MY MEDIA SHELF","记下一部作品":"Add a title","名字":"Title","电影、剧、书或番的名字":"Film, show, book, or anime title","类型":"Type","电影":"Film","剧":"Series","书":"Book","番":"Anime","状态":"Status","想看":"Want to watch","在看":"In progress","看完":"Finished","弃了":"Dropped","我的评分":"My rating","暂不评分":"Not rated yet","记录日期":"Log date","一句话短评":"One-line review","这一部为什么值得记住":"Why is this one worth remembering?","可选封面":"Optional cover","自动压缩保存，也可以只写名字":"Compressed and saved automatically; a title alone is fine","加入我的书影音":"Add to media log","今年看完":"Finished this year","0 部":"0 titles","平均评分":"Average rating","最爱类型":"Favorite type","年度统计":"YEAR IN REVIEW","，我的精神足迹":", my media journey","适合截图分享":"Ready to screenshot and share","书影音收藏":"Media collection","封面墙":"Cover wall","列表":"List","全部状态":"All statuses","全部评分":"All ratings","5 星":"5 stars","4 星以上":"4+ stars","3 星以上":"3+ stars","未评分":"Not rated","封面":" cover","宇宙探索编辑部":"Journey to the West","漫长的季节":"The Long Season","献给阿尔吉侬的花束":"Flowers for Algernon","葬送的芙莉莲":"Frieren: Beyond Journey's End","机器人之梦":"Robot Dreams","荒诞又真诚，浪漫得很具体。":"Absurd yet sincere, with a wonderfully tangible sense of romance.","往前看，别回头。":"Keep moving forward. Do not look back.","聪明与幸福之间，并没有简单答案。":"There is no simple answer between intelligence and happiness.","时间把告别变成了理解。":"Time turns farewell into understanding.",
    "所有日常，都有出处":"EVERY DAY LEAVES A TRACE","按日期折叠的生活记录":"A life log grouped by date","财务":"Money","健康":"Health","日程":"Planner","记账":"Money","习惯":"Habits","条记录":"entries","生活记录":"Life entry","一笔收支":"Transaction","一项日程":"Task","身体记录":"Body log",
    "习惯设置":"HABIT SETTINGS","新增自己的习惯":"Create your own habit","习惯名称":"Habit name","例如：早睡、拉伸、背单词":"For example: sleep early, stretch, or learn words","打卡方式":"Tracking method","完成 / 未完成":"Done / not done","计数累加":"Counter","填写数值":"Numeric value","主题色":"Theme color","鼠尾草绿":"Sage green","暮色紫":"Twilight plum","陶土橙":"Terracotta","燕麦色":"Oat","每日目标":"Daily target","单位":"Unit","次 / 分钟 / 页":"times / minutes / pages","当前习惯":"Current habits","删除后历史打卡也会一起移除":"Deleting a habit also removes its check-in history","取消":"Cancel","添加习惯":"Add habit","关闭":"Close",
    "周计划":"WEEKLY PLAN","添加运动或饮食计划":"Add an exercise or nutrition plan","类别":"Category","其他":"Other","计划名称":"Plan name","例如：慢跑 2 次":"For example: jog twice","补充说明":"Additional notes","频次、时长或具体做法":"Frequency, duration, or details","现有周计划":"Current weekly plan","可随时删除不再需要的项目":"Remove plans you no longer need at any time","添加计划":"Add plan",
    "减脂档案":"FITNESS PROFILE","身高 cm":"Height cm","目标 kg":"Goal kg","年龄":"Age","生理性别":"Sex","女":"Female","男":"Male","日常活动":"Daily activity","久坐":"Sedentary","轻度活动":"Lightly active","中度活动":"Moderately active","高强度活动":"Highly active","保存目标":"Save goal",
    "工作台外观":"WORKBENCH APPEARANCE","把它变成你的日常集":"Make this workbench yours","页面名称":"Page name","头像文字":"Avatar text","副标题":"Tagline","森林绿":"Forest green","陶土棕":"Clay brown","深海蓝":"Deep sea blue","恢复默认":"Restore defaults","保存外观":"Save appearance",
    "午饭":"Lunch","公交":"Bus","买衣服":"Clothes","电影票":"Movie ticket","整理本周生活清单":"Organize this week's life list","先处理最重要的三件事":"Start with the three most important things","预约牙科检查":"Book a dental checkup","带上医保卡":"Bring insurance card","周末采购":"Weekend shopping","按待买清单购买":"Shop from the list","状态平稳":"Feeling steady",
    "今天的节奏很好，也记得留一点空白。":"You found a good rhythm today. Remember to leave a little breathing room.","已经在稳稳推进，继续保持自己的节奏。":"You are making steady progress. Keep your own pace.","今天先从一件小事开始，慢慢来就好。":"Start with one small thing today. Take it slowly.","已超出本月预算":"Over this month's budget","今天全部完成":"Everything completed today","第一条记录，会从这里开始":"Your first entry will appear here","生活已经积攒了一些痕迹，趁现在为它存一份备份。":"Your life has gathered a few traces. This is a good time to save a backup.","你不是在追赶完美，而是在让好习惯慢慢变得自然。":"You are not chasing perfection; you are letting good habits become natural.","这个分类还没有流水":"No transactions in this category yet","今天还没记账":"No transaction logged today","有空时补一笔，让月度趋势保持完整。":"Add one when you have time to keep your monthly trend complete.","已新增 20 笔账目":"20 transactions added","建议现在导出一次备份。":"We recommend exporting a backup now.","先看消费结构，再决定哪些支出可以放慢一点。":"Review the spending breakdown, then decide what can wait.",
    "目标已达成，进入稳定期":"Goal reached. You are now in the maintenance phase.","多记录几天后估算达成时间":"Log a few more days to estimate your goal date","今天还没称重":"No weight logged today","尽量在相似时间、相似状态下记录，关注 7 天平均线。":"Log under similar conditions and focus on the 7-day average.","不用追赶，选一项适合今天状态的完成。":"No need to catch up. Choose one plan that fits how you feel today.","今天已记录，本周计划也完成了":"Today's data is logged and this week's plan is complete","做得很好，记得给身体留恢复时间。":"Well done. Remember to leave time for recovery.","还没有周计划，点击右上角新增一项":"No weekly plan yet. Add one from the top right.","记录体重和体脂，关注趋势而不是单日数字":"Log weight and body fat, and focus on the trend rather than a single day.","这个智能清单里暂时没有事项":"No items in this smart list yet","待买清单已经清空":"Your shopping list is clear","这里还没有物品":"No items here yet","这个筛选条件下还没有作品":"No titles match these filters","这个范围还没有记录":"No entries in this range","建议现在导出备份":"Export a backup now","还没有习惯":"No habits yet","还没有周计划":"No weekly plan yet",
    "存不下了，先导出备份":"Storage is full. Export a backup first.","已经攒到 20 笔，记得导出备份":"You have reached 20 transactions. Remember to export a backup.","已立即保存到本机":"Saved to this device instantly","记录已删除":"Entry deleted","备份格式不正确":"Invalid backup format","备份中有损坏的记录，请换一份备份重试":"The backup contains corrupted entries. Try another backup.","备份已导出，请妥善保存":"Backup exported. Keep it somewhere safe.","Excel 已导出":"Excel file exported","备份导入成功":"Backup imported successfully","导入失败，请检查备份文件":"Import failed. Check the backup file.","封面读取失败":"Could not read the cover image","封面格式不支持":"Unsupported cover image format","封面图片请控制在 12MB 以内":"Keep the cover image under 12 MB","封面已压缩，可以保存了":"Cover compressed and ready to save","已加入书影音清单":"Added to your media log","新习惯已加入":"New habit added","新计划已加入":"New plan added","目标设置已更新":"Goal settings updated","完成一项，心里轻一点":"One task done, one less thing on your mind","习惯已删除":"Habit deleted","计划已删除":"Plan deleted","买到了，已移入完成":"Bought and moved to completed","已从书影音清单移除":"Removed from your media log","已恢复默认外观":"Default appearance restored","月度预算已更新":"Monthly budget updated","示例内容已清空":"Sample content cleared","另一个页面的数据已同步":"Data from another tab has been synced","工作台外观已更新":"Workbench appearance updated","请输入有效金额":"Enter a valid amount","请记录今天的体重":"Log today's weight"
  };
  const I18N = {zh:Object.fromEntries(Object.keys(EN_I18N).map(key=>[key,key])),en:EN_I18N};
  const t = (key, vars={}) => String(I18N[LANG][key] ?? key).replace(/\{(\w+)\}/g,(_,name)=>vars[name] ?? '');
  const dynamicTranslators = [
    [/^距备份提醒还有 (\d+) 条$/,m=>`${m[1]} entries until the next backup reminder`],
    [/^(\d+) 月 (\d+) 日 · 星期([日一二三四五六])$/,m=>new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',weekday:'long'}).format(new Date(new Date().getFullYear(),Number(m[1])-1,Number(m[2])))],
    [/^(\d+) 月 (\d+) 日$/,m=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(new Date(new Date().getFullYear(),Number(m[1])-1,Number(m[2])))],
    [/^还可安排 (.+)$/,m=>`${m[1]} available`],[/^已经完成 (\d+) 件$/,m=>`${m[1]} completed`],[/^(\d+) 件$/,m=>`${m[1]} tasks`],
    [/^比上月(多|少)花了 (.+)$/,m=>`${m[1]==='多'?'Spent':'Saved'} ${m[2]} ${m[1]==='多'?'more':'versus last month'}`],[/^([↑↓]) (\d+)% · 上月 (.+)$/,m=>`${m[1]} ${m[2]}% · Last month ${m[3]}`],
    [/^已使用 (-?\d+)%$/,m=>`${m[1]}% used`],[/^剩余 (.+)$/,m=>`${m[1]} left`],[/^本月支出已超预算 (.+)$/,m=>`Monthly spending is ${m[1]} over budget`],
    [/^目标 (.+) (.+) · 连续 (\d+) 天$/,m=>`Target ${m[1]} ${translateText(m[2])} · ${m[3]}-day streak`],[/^(\d+) 天$/,m=>`${m[1]} days`],[/^(\d+)：(.+)$/,m=>`${m[1]}: ${translateText(m[2])}`],
    [/^起点 (.+) kg$/,m=>`Start ${m[1]} kg`],[/^目标 (.+) kg$/,m=>`Goal ${m[1]} kg`],[/^按当前趋势，约还需 (\d+) 天$/,m=>`About ${m[1]} days at the current trend`],
    [/^按 Mifflin–St Jeor 公式估算，当前每日消耗约 (\d+) kcal。记录饮食后可判断热量缺口。$/,m=>`Estimated daily expenditure is about ${m[1]} kcal using the Mifflin–St Jeor formula. Log meals to assess your calorie deficit.`],
    [/^当前估算每日热量缺口 (-?\d+) kcal，不在健康建议的 500–750 kcal 范围内，请调整饮食或运动。$/,m=>`Your estimated daily calorie deficit is ${m[1]} kcal, outside the recommended 500–750 kcal range. Adjust food intake or exercise.`],
    [/^当前估算每日热量缺口 (-?\d+) kcal，在建议的 500–750 kcal 范围内。$/,m=>`Your estimated daily calorie deficit is ${m[1]} kcal, within the recommended 500–750 kcal range.`],
    [/^本周计划还有 (\d+) 项$/,m=>`${m[1]} items remain in this week's plan`],[/^(\d+) \/ (\d+) 已完成$/,m=>`${m[1]} / ${m[2]} completed`],[/^(\d+) 项$/,m=>`${m[1]} items`],[/^(\d+) 件待完成$/,m=>`${m[1]} to do`],
    [/^(\d+) 部$/,m=>`${m[1]} titles`],[/^(\d+) 星$/,m=>`${m[1]} stars`],[/^(\d+) 条记录$/,m=>`${m[1]} entries`],[/^“(.+)”$/,m=>`“${translateText(m[1])}”`],
    [/^将导入 (\d+) 条记录，并替换当前数据。是否继续？$/,m=>`Import ${m[1]} entries and replace the current data?`],[/^将清空 (\d+) 条示例记录和示例打卡，你自己的内容会保留。是否继续？$/,m=>`Clear ${m[1]} sample entries and sample check-ins? Your own content will be kept.`],
    [/^确定删除“(.+)”吗？删除后无法撤回。$/,m=>`Delete “${translateText(m[1])}”? This cannot be undone.`],[/^确定删除习惯“(.+)”吗？历史打卡也会一起删除。$/,m=>`Delete the habit “${translateText(m[1])}” and all of its history?`],[/^确定删除计划“(.+)”吗？$/,m=>`Delete the plan “${translateText(m[1])}”?`],[/^确定从清单中删除“(.+)”吗？$/,m=>`Remove “${translateText(m[1])}” from the list?`],
    [/^(.+)，完成得漂亮$/,m=>`${translateText(m[1])} completed — nicely done`]
  ];
  function translateText(value){
    if(LANG!=='en') return String(value ?? '');
    const source=String(value ?? ''),trimmed=source.trim();
    if(!trimmed)return source;
    let translated=EN_I18N[trimmed];
    if(!translated){for(const [pattern,format] of dynamicTranslators){const match=trimmed.match(pattern);if(match){translated=format(match);break;}}}
    if(!translated&&trimmed.includes(' · ')){const parts=trimmed.split(' · '),mapped=parts.map(part=>EN_I18N[part]||part);if(mapped.some((part,index)=>part!==parts[index]))translated=mapped.join(' · ');}
    if(!translated)return source;
    return source.replace(trimmed,translated);
  }
  function localizeSubtree(root){
    if(LANG!=='en'||!root)return;
    const translateAttributes=element=>{
      if(!(element instanceof Element)||element.closest('[data-user-content]'))return;
      ['placeholder','title','aria-label','alt','data-title'].forEach(name=>{if(element.hasAttribute(name))element.setAttribute(name,translateText(element.getAttribute(name)));});
      if(element.tagName==='META'&&element.getAttribute('name')==='description')element.setAttribute('content',translateText(element.getAttribute('content')));
    };
    if(root.nodeType===Node.TEXT_NODE){const parent=root.parentElement;if(parent&&!parent.closest('script,style,[data-user-content]')){const translated=translateText(root.nodeValue);if(translated!==root.nodeValue)root.nodeValue=translated;}return;}
    if(!(root instanceof Element)&&root!==document)return;
    if(root instanceof Element)translateAttributes(root);
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
    let node;while((node=walker.nextNode())){
      if(node.nodeType===Node.ELEMENT_NODE)translateAttributes(node);
      else if(!node.parentElement?.closest('script,style,[data-user-content]')){
        const option=node.parentElement?.closest('option');if(option&&!option.hasAttribute('value'))option.setAttribute('value',option.value);
        const translated=translateText(node.nodeValue);if(translated!==node.nodeValue)node.nodeValue=translated;
      }
    }
  }
  function startI18n(){
    document.querySelectorAll('[data-lang]').forEach(button=>{button.classList.toggle('active',button.dataset.lang===LANG);button.setAttribute('aria-pressed',String(button.dataset.lang===LANG));button.addEventListener('click',()=>{if(button.dataset.lang===LANG)return;const url=new URL(location);url.searchParams.set('lang',button.dataset.lang);location.assign(url.href);});});
    localizeSubtree(document);
    if(LANG==='en')new MutationObserver(mutations=>mutations.forEach(mutation=>{if(mutation.type==='characterData')localizeSubtree(mutation.target);else mutation.addedNodes.forEach(localizeSubtree);})).observe(document.documentElement,{subtree:true,childList:true,characterData:true});
  }
  const nativeConfirm=window.confirm.bind(window);window.confirm=message=>nativeConfirm(translateText(message));

  let STORAGE_KEY = 'daily_atlas_state_v2';
  function getActiveStorageKey() {
    if (window.ATOM_AUTH && window.ATOM_AUTH.isGuest) {
      return 'daily_atlas_state_v2_guest';
    }
    if (window.ATOM_AUTH && window.ATOM_AUTH.user && !window.ATOM_AUTH.user.isOwner && window.ATOM_AUTH.user.id) {
      return 'daily_atlas_state_v2_u_' + window.ATOM_AUTH.user.id;
    }
    return 'daily_atlas_state_v2';
  }
  const EXPENSE_CATEGORIES = ['吃饭','交通','购物','娱乐','房租','看病','学习','其他'];
  const INCOME_CATEGORIES = ['工资','奖金','兼职','理财','其他'];
  const CATEGORY_COLORS = ['#b65f42','#627a67','#7d5b75','#a57c45','#5f7188','#c58d69','#879a75','#8e8478'];
  const TYPE_META = {
    money:{label:'财务',icon:'i-wallet',tone:'terracotta'},fitness:{label:'健康',icon:'i-fitness',tone:'sage'},
    planner:{label:'日程',icon:'i-calendar',tone:'plum'},home:{label:'待买',icon:'i-cart',tone:'sand'}
  };
  const HABIT_DEFS = [
    {key:'water',name:'喝水',nameEn:'Drink water',type:'counter',target:8,unit:'杯',unitEn:'cups',tone:'sage'},
    {key:'exercise',name:'运动',nameEn:'Exercise',type:'check',target:1,unit:'次',unitEn:'times',tone:'terracotta'},
    {key:'english',name:'英语',nameEn:'English',type:'check',target:1,unit:'次',unitEn:'times',tone:'sand'},
    {key:'finance_story',name:'金融小故事',nameEn:'Finance story',type:'check',target:1,unit:'次',unitEn:'times',tone:'plum'},
    {key:'sleep_8h',name:'睡够8小时',nameEn:'Sleep 8h',type:'check',target:1,unit:'次',unitEn:'times',tone:'plum'}
  ];
  const resolveHabitName = def => (LANG==='en'&&def.nameEn)?def.nameEn:def.name;
  const resolveHabitUnit = def => (LANG==='en'&&def.unitEn)?def.unitEn:def.unit;
  const WORKOUT_PRESETS = [
    { id: 'wo-basketball', key: 'basketball', icon: '🏀', name: '篮球', nameEn: 'Basketball', duration: 90, calories: 650, tone: 'terracotta', desc: '全场对战 / 半场对抗 · 90分钟' },
    { id: 'wo-badminton', key: 'badminton', icon: '🏸', name: '打羽毛球', nameEn: 'Badminton', duration: 90, calories: 500, tone: 'sage', desc: '单双打拉吊 / 核心步伐 · 90分钟' },
    { id: 'wo-cardio', key: 'gym_cardio', icon: '🏃', name: '健身房有氧', nameEn: 'Gym Cardio', duration: 90, calories: 600, tone: 'plum', desc: '跑步机 / 爬楼机 / 椭圆机 · 90分钟' },
    { id: 'wo-chest', key: 'gym_chest', icon: '🏋️', name: '健身房胸', nameEn: 'Gym Chest', duration: 90, calories: 450, tone: 'sand', desc: '卧推 / 绳索夹胸 / 双杠 · 90分钟' },
    { id: 'wo-back', key: 'gym_back', icon: '🏋️', name: '健身房背', nameEn: 'Gym Back', duration: 90, calories: 450, tone: 'plum', desc: '引体向上 / 高位下拉 / 划船 · 90分钟' },
    { id: 'wo-legs', key: 'gym_legs', icon: '🦵', name: '健身房腿', nameEn: 'Gym Legs', duration: 90, calories: 550, tone: 'terracotta', desc: '深蹲 / 倒蹬 / 腿弯举 · 90分钟' }
  ];
  const DEFAULT_PLAN = [
    {id:'move-1',group:'运动',title:'力量训练 2 次',titleEn:'Strength training ×2',note:'每次 30–40 分钟',noteEn:'30–40 min each',done:false},
    {id:'move-2',group:'运动',title:'中低强度有氧 3 次',titleEn:'Moderate cardio ×3',note:'快走、骑行或游泳',noteEn:'Walk / cycle / swim',done:false},
    {id:'meal-1',group:'饮食',title:'每餐一掌心蛋白质',titleEn:'Palm-size protein per meal',note:'鱼、蛋、瘦肉或豆制品',noteEn:'Fish, eggs, lean meat or tofu',done:false},
    {id:'meal-2',group:'饮食',title:'午晚餐蔬菜占一半',titleEn:'Veggies = half the plate',note:'优先深色蔬菜',noteEn:'Prefer dark greens',done:false},
    {id:'meal-3',group:'饮食',title:'主食不过度削减',titleEn:"Don't cut carbs too much",note:'每餐约一拳头',noteEn:'~one fist per meal',done:false},
    {id:'meal-4',group:'恢复',title:'睡够 7 小时',titleEn:'Sleep 7+ hours',note:'恢复也是减脂计划',noteEn:'Rest is part of fat loss',done:false}
  ];

  const isoDate = (date = new Date()) => {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0,10);
  };
  const shiftDate = (days, base = new Date()) => { const d = new Date(base); d.setDate(d.getDate()+days); return isoDate(d); };
  const uid = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const money = value => `¥${Number(value||0).toLocaleString(LANG==='en'?'en-US':'zh-CN',{maximumFractionDigits:2})}`;
  const escapeHtml = value => String(value??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const userHtml = value => `<span data-user-content>${escapeHtml(value)}</span>`;
  const localizedHtml = value => escapeHtml(translateText(value));
  const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const sum = (items, pick) => items.reduce((total,item)=>total+Number(pick(item)||0),0);
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

  function sampleFitness() {
    return [{
      id: uid(),
      type: 'fitness',
      date: isoDate(),
      createdAt: Date.now(),
      sample: false,
      data: { weight: 80.0, bodyFat: null, calories: 0, duration: 0, note: '身体真实档案起点：身高180cm · 体重80kg · 年龄21岁' }
    }];
  }

  function makeInitialState() {
    const today=isoDate();
    const habits=HABIT_DEFS.map((def,index)=>{
      const entries={};
      for(let day=29;day>=0;day--){
        const date=shiftDate(-day);
        if((day+index)%5!==0){
          entries[date]=def.type==='counter'?6+(day%3):def.type==='number'?6.5+(day%3)*.5:1;
        }
      }
      if(def.key==='water') entries[today]=5;
      if(def.key==='sleep') entries[today]=7.5;
      if(def.key==='exercise') entries[today]=1;
      delete entries[today];
      return {...def,id:`habit-${def.key}`,entries,sample:true};
    });
    return {
      version:2,
      records:[
        {id:uid(),type:'money',date:today,createdAt:Date.now()-1000,sample:true,data:{flow:'expense',amount:32,category:'吃饭',note:'午饭'}},
        {id:uid(),type:'money',date:today,createdAt:Date.now()-2000,sample:true,data:{flow:'expense',amount:6,category:'交通',note:'公交'}},
        {id:uid(),type:'money',date:shiftDate(-2),createdAt:Date.now()-3000,sample:true,data:{flow:'income',amount:12000,category:'工资',note:'工资'}},
        {id:uid(),type:'money',date:shiftDate(-3),createdAt:Date.now()-4000,sample:true,data:{flow:'expense',amount:158,category:'购物',note:'买衣服'}},
        {id:uid(),type:'money',date:shiftDate(-4),createdAt:Date.now()-5000,sample:true,data:{flow:'expense',amount:45,category:'娱乐',note:'电影票'}},
        ...sampleFitness(),
        {id:uid(),type:'planner',date:today,createdAt:Date.now()-6000,sample:true,data:{title:'英语听力口语训练 45 分钟',titleEn:'English listening & speaking',time:'09:30-10:15',start_time:'09:30',end_time:'10:15',duration:45,priority:'high',list:'学习',note:'影子跟读 + 词汇复盘',remind:true,done:false,status:'pending'}},
        {id:uid(),type:'planner',date:today,createdAt:Date.now()-6200,sample:true,data:{title:'整理本周生活清单',titleEn:'Review weekly checklist',time:'14:00',start_time:'14:00',priority:'normal',list:'生活',note:'先处理最重要的三件事',remind:true,done:true,status:'done'}},
        {id:uid(),type:'planner',date:shiftDate(-1),createdAt:Date.now()-6500,sample:true,data:{title:'刷算法动态规划 2 题',titleEn:'Algorithm DP practice',time:'20:00-21:30',start_time:'20:00',end_time:'21:30',duration:90,priority:'high',list:'学习',note:'点击右侧【⚠️ 已逾期 · 翻篇▾】体验一键归因',remind:true,done:false,status:'pending'}},
        {id:uid(),type:'planner',date:shiftDate(-2),createdAt:Date.now()-6800,sample:true,data:{title:'户外夜跑 5 公里',titleEn:'Outdoor 5km run',time:'19:30',start_time:'19:30',priority:'normal',list:'个人',note:'遇到下雨改在室内拉伸',remind:false,done:false,status:'skipped',skip_reason:'外部受限',skip_type:'objective'}},
        {id:uid(),type:'planner',date:shiftDate(1),createdAt:Date.now()-7000,sample:true,data:{title:'预约牙科检查',titleEn:'Book dental checkup',time:'15:00',priority:'normal',list:'个人',note:'带上医保卡',remind:true,done:false}},
        {id:uid(),type:'planner',date:shiftDate(3),createdAt:Date.now()-8000,sample:true,data:{title:'周末采购',titleEn:'Weekend groceries',time:'11:00',priority:'low',list:'家庭',note:'按待买清单购买',remind:false,done:false}},
        {id:uid(),type:'home',date:today,createdAt:Date.now()-9000,sample:true,data:{name:'燕麦奶',quantity:'2 盒',category:'食品',price:18,priority:'high',note:'无糖款',bought:false}},
        {id:uid(),type:'home',date:shiftDate(-2),createdAt:Date.now()-10000,sample:true,data:{name:'洗衣液',quantity:'1 瓶',category:'日用品',price:39,priority:'normal',note:'补充装',bought:true,boughtDate:shiftDate(-1)}}
      ],
      habits,
      mediaItems:[
        {id:uid(),name:'宇宙探索编辑部',type:'电影',status:'看完',rating:5,review:'荒诞又真诚，浪漫得很具体。',date:today,cover:'',sample:true},
        {id:uid(),name:'漫长的季节',type:'剧',status:'看完',rating:5,review:'往前看，别回头。',date:shiftDate(-18),cover:'',sample:true},
        {id:uid(),name:'献给阿尔吉侬的花束',type:'书',status:'看完',rating:5,review:'聪明与幸福之间，并没有简单答案。',date:shiftDate(-35),cover:'',sample:true},
        {id:uid(),name:'葬送的芙莉莲',type:'番',status:'在看',rating:4,review:'时间把告别变成了理解。',date:shiftDate(-7),cover:'',sample:true},
        {id:uid(),name:'机器人之梦',type:'电影',status:'想看',rating:0,review:'',date:shiftDate(-2),cover:'',sample:true}
      ],
      drafts:{},
      settings:{budget:5000,recordsSinceExport:0,moneySinceExport:0,lastExportAt:null,archiveFilter:'all',moneyFilter:'all',plannerFilter:'all',shoppingFilter:'pending',mediaView:'wall',mediaStatusFilter:'all',mediaRatingFilter:0,hiddenHabitKeys:[],brand:{name:'日常集',avatar:'日',tagline:'生活有迹可循',theme:'plum'},fitnessProfile:{height:180,target:72,startWeight:80,age:21,birthday:'2005-03-08',sex:'male',activity:1.55},weeklyPlan:DEFAULT_PLAN.map(x=>({...x}))}
    };
  }

  function normalizeHabit(habit,index) {
    const def=HABIT_DEFS.find(item=>item.key===habit.key) || HABIT_DEFS[index] || {key:`custom-${index}`,name:habit.name||'习惯',type:'check',target:1,unit:'次',tone:habit.tone||'sage'};
    const entries={...(habit.entries||{})};
    (habit.completedDates||[]).forEach(date=>{entries[date]=1;});
    return {...def,...habit,id:habit.id||`habit-${def.key}`,entries};
  }

  function normalizeState(candidate) {
    if(!candidate||!Array.isArray(candidate.records)) throw new Error('备份格式不正确');
    const validTypes=new Set(Object.keys(TYPE_META));
    const validRecords=candidate.records.every(record=>record&&validTypes.has(record.type)&&/^\d{4}-\d{2}-\d{2}$/.test(record.date)&&record.data&&typeof record.data==='object');
    if(!validRecords) throw new Error('备份中有损坏的记录，请换一份备份重试');
    const defaults=makeInitialState();
    const existing = (Array.isArray(candidate.habits) ? candidate.habits : []).map(normalizeHabit);
    // 严格锁定并只保留用户指定的 5 个习惯：喝水、运动、英语、金融小故事、睡够8小时
    const targetHabits = [
      { key: 'water', name: '喝水', nameEn: 'Drink water', type: 'counter', target: 8, unit: '杯', tone: 'sage' },
      { key: 'exercise', name: '运动', nameEn: 'Exercise', type: 'check', target: 1, unit: '次', tone: 'terracotta' },
      { key: 'english', name: '英语', nameEn: 'English', type: 'check', target: 1, unit: '次', tone: 'sand' },
      { key: 'finance_story', name: '金融小故事', nameEn: 'Finance story', type: 'check', target: 1, unit: '次', tone: 'plum' },
      { key: 'sleep_8h', name: '睡够8小时', nameEn: 'Sleep 8h', type: 'check', target: 1, unit: '次', tone: 'plum' }
    ];
    const habits = targetHabits.map(def => {
      const match = existing.find(h => h.name === def.name || h.key === def.key || (def.key === 'water' && h.name?.includes('水')));
      return match
        ? { ...def, ...match, id: match.id || `habit-${def.key}`, name: def.name, type: def.type, target: def.target, unit: def.unit, entries: match.entries || {} }
        : { ...def, id: `habit-${def.key}`, entries: {}, sample: false };
    });
    const shouldRefreshSamples=Number(candidate.version||1)<2&&candidate.records.some(record=>record.sample);
    const sourceRecords=shouldRefreshSamples
      ? [...candidate.records.filter(record=>!record.sample),...defaults.records.filter(record=>record.sample)]
      : candidate.records;
    const records=sourceRecords.map(record=>{
      const data={...(record.data||{})};
      if(record.type==='money'){
        const map={餐饮:'吃饭',居住:'房租',健康:'看病'};
        data.category=map[data.category]||data.category||'其他';
      }
      if(record.type==='home'){
        data.category=data.category||data.location||'其他'; data.price=Number(data.price||0); data.bought=Boolean(data.bought);
      }
      if(record.type==='planner'){data.list=data.list||'生活';data.note=data.note||'';data.remind=Boolean(data.remind);data.status=data.done?'done':(data.status==='skipped'?'skipped':'pending');data.skip_reason=data.skip_reason||'';data.skip_type=data.skip_type||'';}
      return {...record,id:record.id||uid(),data};
    });
    const mediaItems=(Array.isArray(candidate.mediaItems)?candidate.mediaItems:defaults.mediaItems).filter(item=>item&&item.name).map(item=>({id:item.id||uid(),name:String(item.name),type:['电影','剧','书','番'].includes(item.type)?item.type:'电影',status:['想看','在看','看完','弃了'].includes(item.status)?item.status:'想看',rating:clamp(Number(item.rating||0),0,5),review:String(item.review||''),date:/^\d{4}-\d{2}-\d{2}$/.test(item.date||'')?item.date:isoDate(),cover:typeof item.cover==='string'?item.cover:'',sample:Boolean(item.sample)}));
    // 仅清除历史虚假/示例体重与体脂记录，绝不误删无体重的 Apple Health 消耗或饮食记录
    const cleanRecords = records.filter(record => !isSampleBogusFitness(record));
    if (!cleanRecords.some(r => r.type === 'fitness')) {
      cleanRecords.push({
        id: uid(),
        type: 'fitness',
        date: isoDate(),
        createdAt: Date.now(),
        sample: false,
        data: { weight: 80.0, bodyFat: null, calories: 0, duration: 0, note: '身体真实档案起点：身高180cm · 体重80kg · 年龄21岁' }
      });
    }
    const userProfile = {
      height: 180,
      target: 72.0,
      startWeight: 80.0,
      age: 21,
      birthday: '2005-03-08',
      sex: 'male',
      activity: 1.55,
      ...(candidate.settings?.fitnessProfile || {})
    };
    userProfile.height = 180;
    userProfile.startWeight = 80.0;
    userProfile.age = 21;
    userProfile.birthday = '2005-03-08';
    userProfile.sex = 'male';
    if (!userProfile.target || userProfile.target === 55 || userProfile.target === 62.5) {
      userProfile.target = 72.0;
    }
    return {
      version:2,records:cleanRecords,habits,mediaItems,
      anniversaries: Array.isArray(candidate.anniversaries) ? candidate.anniversaries : [],
      drafts:candidate.drafts&&typeof candidate.drafts==='object'?candidate.drafts:{},
      settings:{...defaults.settings,...(candidate.settings||{}),brand:{...defaults.settings.brand,...(candidate.settings?.brand||{})},fitnessProfile:userProfile,weeklyPlan:Array.isArray(candidate.settings?.weeklyPlan)?candidate.settings.weeklyPlan:DEFAULT_PLAN.map(x=>({...x}))}
    };
  }

  let dataCorrupted=false;
  function loadState(){
    STORAGE_KEY = getActiveStorageKey();
    if (window.ATOM_AUTH && window.ATOM_AUTH.isGuest) {
      const guestRaw = localStorage.getItem(STORAGE_KEY);
      if (!guestRaw) return makeInitialState();
      try { return normalizeState(JSON.parse(guestRaw)); }
      catch(e) { return makeInitialState(); }
    }
    if (STORAGE_KEY === 'daily_atlas_state_v2' && !localStorage.getItem('daily_atlas_state_v2') && localStorage.getItem('richangji-state-v1')) {
      localStorage.setItem('daily_atlas_state_v2', localStorage.getItem('richangji-state-v1'));
    }
    const raw=localStorage.getItem(STORAGE_KEY);
    if(!raw) return makeInitialState();
    try{return normalizeState(JSON.parse(raw));}
    catch(error){dataCorrupted=true;return makeInitialState();}
  }
  let state=loadState();

  // 🎯 一键自动无损重置：将虚假旧数据替换为用户 80kg/180cm/21岁 真实档案
  (function ensureRealFitnessProfile() {
    try {
      const resetKey = 'atom_fitness_v3_reset_80kg';
      if (!localStorage.getItem(resetKey) || state.settings?.fitnessProfile?.startWeight === 60 || state.settings?.fitnessProfile?.target === 55 || Number(state.settings?.fitnessProfile?.height) === 165) {
        state.settings = state.settings || {};
        state.settings.fitnessProfile = {
          height: 180,
          target: 72.0,
          startWeight: 80.0,
          age: 21,
          birthday: '2005-03-08',
          sex: 'male',
          activity: 1.55
        };
        // 仅清空历史示例/假体重记录，保留 Apple Health 与饮食日志
        state.records = (state.records || []).filter(r => !isSampleBogusFitness(r));
        if (!state.records.some(r => r.type === 'fitness')) {
          state.records.push({
            id: uid(),
            type: 'fitness',
            date: isoDate(),
            createdAt: Date.now(),
            sample: false,
            data: { weight: 80.0, bodyFat: null, calories: 0, duration: 0, note: '身体真实档案起点：身高180cm · 体重80kg · 年龄21岁' }
          });
        }
        localStorage.setItem(resetKey, '1');
        saveState();
      }
    } catch (e) {
      console.warn('ensureRealFitnessProfile failed:', e);
    }
  })();

  window.addEventListener('finance:updated', function(event){
    mergeMoney(event.detail.transactions.map(function(row){return {record_id:row.id,'日期':row.date,'分类':row.category,'金额':row.amount,'备注':row.note,__money:row};}));
    saveState(); renderAll();
  });
  window.addEventListener('finance:currency-changed', function(){
    renderDashboard();
  });
  document.addEventListener('click', function(e){
    const btn = e.target.closest('#dashboardCurrencyPills .pill-btn');
    if (!btn) return;
    const cur = btn.dataset.currency;
    if (window.FinanceWorkbench?.setDisplayCurrency) {
      window.FinanceWorkbench.setDisplayCurrency(cur);
    } else {
      localStorage.setItem('atom_display_currency', cur);
      window.dispatchEvent(new CustomEvent('finance:currency-changed', { detail: { currency: cur } }));
      renderDashboard();
    }
  });
  let toastTimer;
  let pendingMediaCover='';
  function saveState(showSaved=false){
    try{
      STORAGE_KEY = getActiveStorageKey();
      localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
      document.querySelector('.save-state')?.classList.remove('error');
      document.getElementById('saveText').textContent='已自动保存';
      if(showSaved) pulseSaved();
      return true;
    }catch(error){
      document.querySelector('.save-state')?.classList.add('error');
      document.getElementById('saveText').textContent='保存失败';
      toast('存储空间不足，无法保存');
      return false;
    }
  }
  function pulseSaved(){const el=document.querySelector('.save-state');if(!el)return;el.animate?.([{opacity:.5},{opacity:1}],{duration:350});}
  function toast(message){const el=document.getElementById('toast');el.textContent=translateText(message);el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2400);}
  function celebrate(){const box=document.getElementById('confetti');box.innerHTML=Array.from({length:16},(_,i)=>`<i style="--x:${45+Math.random()*10}%;--dx:${(Math.random()-.5)*240}px;--dy:${-70-Math.random()*170}px;--c:${['#b65f42','#627a67','#a57c45','#7d5b75'][i%4]}"></i>`).join('');setTimeout(()=>box.innerHTML='',900);}

  function sortedRecords(type,ascending=false){return state.records.filter(r=>!type||r.type===type).sort((a,b)=>(ascending?1:-1)*(a.date.localeCompare(b.date)||(a.createdAt||0)-(b.createdAt||0)));}
  function addRecord(type,date,data){
    state.records.push({id:uid(),type,date:date||isoDate(),createdAt:Date.now(),sample:false,data});
    var rec=state.records[state.records.length-1];
    var isAuthUser = window.ATOM_AUTH && window.ATOM_AUTH.authenticated && !window.ATOM_AUTH.isGuest;
    if(type==='money')pushMoney(rec, function(ok){ if(ok && isAuthUser) toast('已立即同步至云端'); });
    if(type==='planner')pushPlan(rec, function(ok){ if(ok && isAuthUser) toast('已立即同步至云端'); });
    if(type==='fitness')pushFitness(rec, function(ok){ if(ok && isAuthUser) toast('已立即同步至云端'); });
    if(type==='home')pushShopping(rec, function(ok){ if(ok && isAuthUser) toast('已立即同步至云端'); });
    state.settings.recordsSinceExport=Number(state.settings.recordsSinceExport||0)+1;
    if(type==='money') state.settings.moneySinceExport=Number(state.settings.moneySinceExport||0)+1;
    const saved=saveState(true);renderAll();
    if(!saved)return false;
    if (isAuthUser && (!ONLINE || LOCAL_ONLY)) {
      toast('网络离线，已暂存本地待同步', true);
    } else {
      toast('已立即保存');
    }
    return true;
  }
  function deleteRecord(id){
    const target=state.records.find(r=>r.id===id);
    if(!target)return;
    if(target.type==='money'&&window.FinanceWorkbench){window.FinanceWorkbench.remove(target.remoteId||id);return;}

    if (target.type === 'planner' && target.data?.recurring_id) {
      const recId = target.data.recurring_id;
      const title = titleFor(target);
      const choice = prompt(
        `“${title}” 是一个周期重复日程，请选择删除范围：\n` +
        `1 - 仅删除当天（${target.date}）\n` +
        `2 - 删除当天及此后所有重复日程\n` +
        `3 - 删除整组所有重复日程\n` +
        `输入数字 (1/2/3)，取消请输入其他或点击取消`
      );
      if (!choice || !['1', '2', '3'].includes(choice.trim())) return;

      const trimmed = choice.trim();
      if (trimmed === '1') {
        if (target.remoteId) deleteRemotePlan(target.remoteId);
        state.records = state.records.filter(r => r.id !== id);
        saveState();
        renderAll();
        toast('已删除当天日程');
        return;
      }
      if (trimmed === '2') {
        if (ONLINE && !LOCAL_ONLY) {
          fetch(`/api/planner_tasks_recurring?recurring_id=${encodeURIComponent(recId)}&mode=future&from_date=${encodeURIComponent(target.date)}`, { method: 'DELETE' }).catch(function(){});
        }
        state.records = state.records.filter(r => !(r.type === 'planner' && r.data?.recurring_id === recId && r.date >= target.date));
        saveState();
        renderAll();
        toast('已删除此后所有重复日程');
        return;
      }
      if (trimmed === '3') {
        if (ONLINE && !LOCAL_ONLY) {
          fetch(`/api/planner_tasks_recurring?recurring_id=${encodeURIComponent(recId)}&mode=all`, { method: 'DELETE' }).catch(function(){});
        }
        state.records = state.records.filter(r => !(r.type === 'planner' && r.data?.recurring_id === recId));
        saveState();
        renderAll();
        toast('已删除整组重复日程');
        return;
      }
    }

    if(target.type==='fitness'){
      if (!confirm(`确定删除 ${target.date} 的身体记录吗？已为您移入数据回收站，可随时找回。`)) return;
      state.trash = state.trash || [];
      const itemTitle = `身体记录：${target.date} (体重 ${target.data?.weight || '-'}kg, 热量 ${target.data?.calories || '-'}kcal)`;
      state.trash.unshift({
        id: target.id,
        remoteId: target.remoteId,
        title: itemTitle,
        name: itemTitle,
        type: 'fitness',
        date: target.date,
        data: target.data,
        sample: target.sample,
        _table: 'fitness_logs',
        _typeName: '身体记录',
        _typeKey: 'fitness',
        _icon: '🥗',
        deleted_at: new Date().toISOString()
      });
      const rid = target.remoteId || target.id;
      if (rid) deleteRemoteFitness(rid);
      state.records = state.records.filter(r => r.id !== id);
      const fForm = document.getElementById('fitnessForm');
      if (fForm) fForm.reset();
      const fEdit = document.getElementById('fitnessEditId');
      if (fEdit) fEdit.value = '';
      saveState();
      renderAll();
      toast('已移入数据回收站');
      return;
    }

    if(!confirm(LANG==='en'?`Delete “${titleFor(target)}”? It can be restored from Recycle Bin.`:`确定删除“${titleFor(target)}”吗？已为您移入数据回收站，可随时找回。`))return;
    // 加入本地回收站保护，确保离线或本地记录也能立即在回收站找回
    state.trash = state.trash || [];
    const itemTitle = titleFor(target);
    state.trash.unshift({
      id: target.id,
      remoteId: target.remoteId,
      title: itemTitle,
      name: itemTitle,
      type: target.type,
      date: target.date,
      data: target.data,
      sample: target.sample,
      _table: target.type === 'planner' ? 'planner_tasks' : (target.type === 'money' ? 'money_records' : (target.type === 'home' ? 'shopping_items' : 'fitness_logs')),
      _typeName: target.type === 'planner' ? '日程待办' : (target.type === 'money' ? '记账记录' : (target.type === 'home' ? '购物清单' : '生活记录')),
      _typeKey: target.type === 'planner' ? 'planner' : (target.type === 'money' ? 'money' : (target.type === 'home' ? 'shopping' : 'planner')),
      _icon: target.type === 'planner' ? '📅' : (target.type === 'money' ? '💰' : (target.type === 'home' ? '🛒' : '📝')),
      deleted_at: new Date().toISOString()
    });
    const rid = target.remoteId || target.id;
    if(rid){
      if(target.type==='money')deleteRemoteMoney(rid);
      if(target.type==='planner')deleteRemotePlan(rid);
      if(target.type==='home')deleteRemoteShopping(rid);
    }
    state.records=state.records.filter(r=>r.id!==id);
    const saved=saveState();
    renderAll();
    if(saved)toast('已移入数据回收站');
  }
  function switchView(view){const target=document.getElementById(`view-${view}`);if(!target)return;document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el===target));document.querySelectorAll('[data-nav]').forEach(el=>el.classList.toggle('active',el.dataset.nav===view));document.getElementById('viewTitle').textContent=target.dataset.title||'日常集';if(location.hash!==`#${view}`)history.replaceState(null,'',`#${view}`);scrollTo({top:0,behavior:'smooth'});}
  function formatDateHeading(value){if(value===isoDate())return t('今天');if(value===shiftDate(-1))return t('昨天');const date=new Date(`${value}T00:00:00`);return LANG==='en'?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(date):`${date.getMonth()+1} 月 ${date.getDate()} 日`;}
  function titleFor(record){const d=record.data||{},local=value=>record.sample?translateText(value):value;if(record.type==='money')return d.note?local(d.note):t(d.category||'一笔收支');if(record.type==='planner')return d.title?local(d.title):t('一项日程');if(record.type==='fitness')return d.note?local(d.note):t('身体记录');if(record.type==='home')return d.name?local(d.name):t('待买物品');return t('生活记录');}
  function formatTaskTime(d){
    if(!d) return t('全天');
    const start = d.start_time || d.time;
    const end = d.end_time;
    const dur = d.duration;
    if (start && end) return `${start}-${end}` + (dur ? ` (${dur}m)` : '');
    if (start) return `${start}` + (dur ? ` (${dur}m)` : '');
    return t('全天');
  }
  function detailFor(record){const d=record.data||{};if(record.type==='money')return`${t(d.category||'其他')} · ${t(d.flow==='income'?'收入':'支出')}`;if(record.type==='planner')return`${t(d.list||'生活')} · ${formatTaskTime(d)} · ${d.done?t('已完成'):(d.status==='skipped'?`已翻篇(${d.skip_reason||'未达成'})`:t('待完成'))}`;if(record.type==='fitness'){const parts=[];if(d.bodyFat>0)parts.push(`${LANG==='en'?'Body fat':'体脂'} ${d.bodyFat}%`);const inCal=Array.isArray(d.meals)&&d.meals.length?sum(d.meals,m=>Number(m.calories)||0):(Number(d.intake_calories)||0);if(inCal>0)parts.push(`🥗 摄入 ${inCal} kcal`);const bCal=Number(d.burn_calories)||0;if(bCal>0)parts.push(`🔥 活动 ${bCal} kcal`);if(d.steps>0)parts.push(`👟 ${Number(d.steps).toLocaleString()}步`);if(d.duration>0)parts.push(`${d.duration} ${LANG==='en'?'min exercise':'分钟运动'}`);if(!parts.length)parts.push(d.weight>0?`${d.weight} kg`:'健康同步');return parts.join(' · ');}if(record.type==='home')return`${record.sample?translateText(d.quantity||'数量未填'):(d.quantity||t('数量未填'))} · ${t(d.category||'未分类')} · ${t(d.bought?'已买':'待买')}`;return'';}
  function valueFor(record){const d=record.data||{};if(record.type==='money')return`${d.flow==='transfer'?'↔ ':['income','refund'].includes(d.flow)?'+':'−'}${window.FinanceWorkbench?window.FinanceWorkbench.format(d.amount_minor??Math.round(Number(d.amount||0)*(d.currency==='JPY'?1:100)),d.currency||'CNY'):money(d.amount)}${d.status&&d.status!=='confirmed'?' · 待核对':''}`;if(record.type==='fitness'){if(d.weight>0)return`${d.weight} kg`;if(d.steps>0)return`${Number(d.steps).toLocaleString()} 步`;if(d.burn_calories>0)return`-${d.burn_calories} kcal`;const inCal=Number(d.intake_calories)||0;if(inCal>0)return`+${inCal} kcal`;if(d.duration>0)return`${d.duration}m`;return'健康同步';}if(record.type==='planner')return formatTaskTime(d);if(record.type==='home')return d.price?money(d.price):'';return'';}
  function recordDetailHtml(record){if(record.type!=='home')return escapeHtml(detailFor(record));const d=record.data||{},quantity=record.sample?localizedHtml(d.quantity||'数量未填'):userHtml(d.quantity||t('数量未填'));return`${quantity} · ${localizedHtml(d.category||'未分类')} · ${t(d.bought?'已买':'待买')}`;}
  function recordTitleHtml(record){if(record.sample)return localizedHtml(titleFor(record));const raw=titleFor(record);const translated=translateText(raw);return translated!==raw?translated:userHtml(raw);}
  function empty(message){return`<div class="empty-state">${localizedHtml(message)}</div>`;}
  function taskRow(record,deletable=false){
    const d=record.data||{};
    const isSkipped=!d.done&&d.status==='skipped';
    const isSubj=d.skip_type==='subjective';
    const overdue=!d.done&&!isSkipped&&record.date<isoDate();
    const title=record.sample?(LANG==='en'&&d.titleEn?d.titleEn:localizedHtml(d.title)):userHtml(d.title);
    const note=record.sample?localizedHtml(d.note||''):userHtml(d.note||'');
    const rowCls=`task-row ${d.done?'done':''} ${isSkipped?`skipped ${isSubj?'skipped-subjective':'skipped-objective'}`:''} ${overdue?'overdue':''}`;
    const checkCls=`check-btn ${d.done?'checked':(isSkipped?'skipped-box':'')}`;
    const checkInner=d.done?icon('i-check'):(isSkipped?(isSubj?'🥀':'🍃'):'');
    let statusActionHtml='';
    if(d.done){
      statusActionHtml=`<span class="task-status-chip chip-done" data-action="toggle-task" data-id="${record.id}" title="已完成 · 点击可切回待办">✅ 已完成</span>`;
    }else if(isSkipped){
      statusActionHtml=`<button type="button" class="task-status-chip ${isSubj?'chip-skipped-subjective':'chip-skipped-objective'}" data-action="open-skip-popover" data-id="${record.id}" title="点击修改未达成原因或恢复待办">${isSubj?'🥀':'🍃'} ${escapeHtml(d.skip_reason||'今日翻篇')} ▾</button>`;
    }else if(overdue){
      statusActionHtml=`<button type="button" class="task-status-chip chip-overdue-trigger" data-action="open-skip-popover" data-id="${record.id}" title="点击一键归因翻篇或顺延到明天">⚠️ 已逾期 · 翻篇▾</button>`;
    }else{
      statusActionHtml=`<button type="button" class="task-status-chip chip-quick-skip" data-action="open-skip-popover" data-id="${record.id}" title="今日不便完成？一键记录原因或顺延">🍃 翻篇▾</button>`;
    }
    return`<div class="${rowCls}" data-task-id="${record.id}"><button class="${checkCls}" data-action="toggle-task" data-id="${record.id}" aria-label="${t('切换完成状态')}" title="${d.done?'点击取消完成':'点击标记完成'}">${checkInner}</button><span class="task-title" data-action="edit-task" data-id="${record.id}" style="cursor:pointer;" title="点击编辑日程">${title} <i class="list-tag">${localizedHtml(d.list||d.category||'生活')}</i><small>${escapeHtml(formatTaskTime(d))}${note?` · ${note}`:''}${d.remind&&!d.done&&!isSkipped?` · ${t('到时提醒')}`:''}</small></span>${statusActionHtml}<button type="button" class="task-edit-trigger-btn" data-action="edit-task" data-id="${record.id}" title="编辑日程" style="background:none;border:none;cursor:pointer;padding:4px 6px;font-size:13px;opacity:0.6;display:inline-flex;align-items:center;">✏️</button><span class="priority-flag ${d.priority==='high'?'high':''}"></span>${deletable?`<button class="delete-btn" data-action="delete" data-id="${record.id}" aria-label="${t('删除')}">${icon('i-trash')}</button>`:''}</div>`;
  }
  function recordRow(record){const meta=TYPE_META[record.type]||TYPE_META.home;const flowClass=record.type==='money'?record.data.flow:'';const editBtn=record.type==='fitness'?`<button type="button" class="task-edit-trigger-btn" data-action="edit-fitness" data-id="${record.id}" title="编辑记录" style="background:none;border:none;cursor:pointer;padding:4px 6px;font-size:13px;opacity:0.7;display:inline-flex;align-items:center;">✏️</button>`:'';return`<div class="record-row"><span class="record-icon ${meta.tone}">${icon(meta.icon)}</span><span class="record-main"><strong>${recordTitleHtml(record)}</strong><small>${escapeHtml(formatDateHeading(record.date))} · ${recordDetailHtml(record)}</small></span><span class="record-amount ${flowClass}">${escapeHtml(valueFor(record))}</span>${editBtn}<button class="delete-btn" data-action="delete" data-id="${record.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></div>`;}

  function habitNameHtml(habit){const def=HABIT_DEFS.find(d=>d.key===habit.key);if(def)return escapeHtml(resolveHabitName(def));return habit.sample?localizedHtml(habit.name):userHtml(habit.name);}
  function habitDone(habit,date=isoDate()){return Number(habit.entries?.[date]||0)>=Number(habit.target||1);}
  function habitStreak(habit){let streak=0;const cursor=new Date();while(habitDone(habit,isoDate(cursor))){streak++;cursor.setDate(cursor.getDate()-1);}return streak;}
  function habitBestStreak(habit){let best=0,current=0;Object.keys(habit.entries||{}).sort().forEach((date,index,dates)=>{if(!habitDone(habit,date)){current=0;return;}const previous=dates[index-1];current=previous&&Math.round((new Date(date)-new Date(previous))/86400000)===1?current+1:1;best=Math.max(best,current);});return best;}

  function renderDashboard(){
    const today=isoDate(),month=today.slice(0,7);
    const monthExpense=sum(state.records.filter(r=>r.type==='money'&&r.date.startsWith(month)&&r.data.flow==='expense'),r=>r.data.amount);
    const todayTasks=sortedRecords('planner').filter(r=>r.date===today),doneTasks=todayTasks.filter(r=>r.data.done).length;
    const completed=state.habits.filter(h=>habitDone(h)).length;
    const fitnessToday=state.records.some(r=>r.type==='fitness'&&r.date===today);
    const habitRatio=state.habits.length?completed/state.habits.length:0;
    const taskRatio=todayTasks.length?doneTasks/todayTasks.length:0;
    const score=Math.min(100,Math.max(60,Math.round(60+habitRatio*20+taskRatio*12+(fitnessToday?8:0))));
    document.getElementById('lifeScore').textContent=score;
    document.getElementById('heroSummary').textContent=t(score>=85?'今天的节奏很好，也记得留一点空白。':score>=70?'已经在稳稳推进，继续保持自己的节奏。':'今天先从一件小事开始，慢慢来就好。');
    const displayCur = (window.FinanceWorkbench?.getDisplayCurrency && window.FinanceWorkbench.getDisplayCurrency()) || localStorage.getItem('atom_display_currency') || 'CNY';
    document.querySelectorAll('#dashboardCurrencyPills .pill-btn').forEach(function(btn){
      btn.classList.toggle('active', btn.dataset.currency === displayCur);
    });
    if(window.FinanceWorkbench){
      const summary=window.FinanceWorkbench.dashboard(state.records);
      document.getElementById('monthExpense').textContent=summary.text;
      document.getElementById('budgetHint').textContent=summary.hint;
    } else {
      document.getElementById('monthExpense').textContent=money(monthExpense);
      document.getElementById('budgetHint').textContent=monthExpense>state.settings.budget?'已超出本月预算':`还可安排 ${money(Math.max(0,state.settings.budget-monthExpense))}`;
    }
    document.getElementById('habitProgress').textContent=`${completed} / ${state.habits.length}`;
    document.getElementById('habitHint').textContent=completed===state.habits.length?'今天全部完成':'从一件小事开始';
    document.getElementById('taskProgress').textContent=`${todayTasks.filter(r=>!r.data.done&&r.data.status!=='skipped').length} 件`;
    document.getElementById('taskHint').textContent=doneTasks?`已经完成 ${doneTasks} 件`:'节奏刚刚好';
    document.getElementById('dashboardTasks').innerHTML=todayTasks.length?todayTasks.slice(0,4).map(r=>taskRow(r)).join(''):empty('今天还没有待办，给自己留点空间');
    document.getElementById('dashboardHabits').innerHTML=state.habits.slice(0,5).map(h=>`<div class="habit-pill"><span class="habit-dot ${h.tone}"></span><strong>${habitNameHtml(h)}</strong><small>${t(habitDone(h)?'已完成':'待打卡')}</small><button class="check-btn ${habitDone(h)?'checked':''}" data-action="habit-quick" data-id="${h.id}">${habitDone(h)?icon('i-check'):''}</button></div>`).join('');
    const recent=sortedRecords().slice(0,5);document.getElementById('recentRecords').innerHTML=recent.length?recent.map(r=>{const meta=TYPE_META[r.type]||TYPE_META.home;return`<div class="timeline-item"><span class="record-icon ${meta.tone}">${icon(meta.icon)}</span><span><strong>${recordTitleHtml(r)}</strong><small>${escapeHtml(formatDateHeading(r.date))} · ${t(meta.label)}</small></span><span class="record-value">${escapeHtml(valueFor(r))}</span></div>`;}).join(''):empty('第一条记录，会从这里开始');
    document.getElementById('insightText').textContent=completed?'你不是在追赶完美，而是在让好习惯慢慢变得自然。':'规律不是把每天塞满，而是知道什么值得留下。';
  }
  window.renderDashboard = renderDashboard;
  window.getFitnessProfile = function() {
    const p = state.settings?.fitnessProfile || {};
    const latestRec = sortedRecords('fitness', false).find(r => Number(r.data?.weight) > 0);
    const curWeight = Number(latestRec?.data?.weight) || Number(p.startWeight) || 80.0;
    const h = Number(p.height) || 180;
    const a = Number(p.age) || 21;
    const sex = p.sex || 'male';
    return {
      height: h,
      weight: curWeight,
      startWeight: Number(p.startWeight) || 80.0,
      target: Number(p.target) || 72.0,
      age: a,
      birthday: p.birthday || '2005-03-08',
      sex: sex,
      bmr: Math.round(10 * curWeight + 6.25 * h - 5 * a + (sex === 'female' ? -161 : 5)),
      activity: Number(p.activity) || 1.55
    };
  };

  function previousMonthKey(){const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return isoDate(d).slice(0,7);}
  function renderMoneyPie(expenses){
    const byCategory={};expenses.forEach(r=>byCategory[r.data.category]=(byCategory[r.data.category]||0)+Number(r.data.amount||0));
    const entries=Object.entries(byCategory).sort((a,b)=>b[1]-a[1]),total=sum(entries,e=>e[1]);
    const svg=document.getElementById('moneyPie'),legend=document.getElementById('moneyLegend');
    if(!total){svg.innerHTML='<circle cx="110" cy="110" r="72" fill="#eee7df"/><text x="110" y="115" text-anchor="middle" fill="#8f8579" font-size="12">暂无支出</text>';legend.innerHTML='';return;}
    const circumference=2*Math.PI*72;let offset=0;
    svg.innerHTML=`<circle cx="110" cy="110" r="72" fill="none" stroke="#eee7df" stroke-width="34"/>`+entries.map(([category,value],index)=>{const length=value/total*circumference;const item=`<circle cx="110" cy="110" r="72" fill="none" stroke="${CATEGORY_COLORS[index%CATEGORY_COLORS.length]}" stroke-width="34" stroke-dasharray="${length} ${circumference-length}" stroke-dashoffset="${-offset}" transform="rotate(-90 110 110)"/>`;offset+=length;return item;}).join('')+`<circle cx="110" cy="110" r="40" fill="white" fill-opacity=".85"/><text x="110" y="102" text-anchor="middle" fill="#9a9288" font-size="10" font-weight="400">${t('本月支出')}</text><text x="110" y="124" text-anchor="middle" fill="#3d3830" font-size="20" font-weight="500" letter-spacing="-0.5">${escapeHtml(money(total))}</text>`;
    legend.innerHTML=entries.map(([category,value],index)=>`<div class="legend-item"><i style="background:${CATEGORY_COLORS[index%CATEGORY_COLORS.length]}"></i><span>${escapeHtml(category)}</span><b>${Math.round(value/total*100)}%</b></div>`).join('');
  }
  function renderMoney(){
    if(window.FinanceWorkbench){window.FinanceWorkbench.render();return;}
    const month=isoDate().slice(0,7),prev=previousMonthKey(),records=sortedRecords('money');
    const monthly=records.filter(r=>r.date.startsWith(month)),expenses=monthly.filter(r=>r.data.flow==='expense');
    const expense=sum(expenses,r=>r.data.amount),income=sum(monthly.filter(r=>r.data.flow==='income'),r=>r.data.amount),remain=income-expense;
    const prevExpense=sum(records.filter(r=>r.date.startsWith(prev)&&r.data.flow==='expense'),r=>r.data.amount);
    document.getElementById('moneyIncome').textContent=money(income);document.getElementById('moneyExpense').textContent=money(expense);document.getElementById('moneyBalance').textContent=money(remain);
    if(prevExpense){const diff=expense-prevExpense,pct=Math.abs(diff/prevExpense*100).toFixed(0);document.getElementById('monthCompare').textContent=`比上月${diff>=0?'多':'少'}花了 ${money(Math.abs(diff))}`;document.getElementById('monthCompareDetail').textContent=`${diff>=0?'↑':'↓'} ${pct}% · 上月 ${money(prevExpense)}`;}else{document.getElementById('monthCompare').textContent='暂无对比';document.getElementById('monthCompareDetail').textContent='有了上月数据后，这里会显示变化';}
    const used=state.settings.budget?Math.round(expense/state.settings.budget*100):0;document.getElementById('budgetInput').value=state.settings.budget;document.getElementById('budgetBar').style.width=`${Math.min(100,used)}%`;document.getElementById('budgetUsedText').textContent=`已使用 ${used}%`;document.getElementById('budgetRemainText').textContent=`剩余 ${money(state.settings.budget-expense)}`;
    const alert=document.getElementById('moneyAlert'),todayCount=records.filter(r=>r.date===isoDate()).length;
    if(expense>state.settings.budget){alert.className='module-alert';alert.innerHTML=`<div><strong>本月支出已超预算 ${money(expense-state.settings.budget)}</strong><span>先看消费结构，再决定哪些支出可以放慢一点。</span></div>`;}else if(!todayCount){alert.className='module-alert good';alert.innerHTML='<div><strong>今天还没记账</strong><span>有空时补一笔，让月度趋势保持完整。</span></div>';}else if(state.settings.moneySinceExport>=20){alert.className='module-alert';alert.innerHTML='<div><strong>已新增 20 笔账目</strong><span>建议现在导出一次备份。</span></div>';}else alert.innerHTML='';
    const categories=[...new Set([...EXPENSE_CATEGORIES,...INCOME_CATEGORIES])];
    document.getElementById('moneyFilter').innerHTML='<option value="all">全部分类</option>'+categories.map(c=>`<option ${state.settings.moneyFilter===c?'selected':''}>${c}</option>`).join('');
    const filtered=records.filter(r=>state.settings.moneyFilter==='all'||r.data.category===state.settings.moneyFilter);document.getElementById('moneyList').innerHTML=filtered.length?filtered.slice(0,60).map(recordRow).join(''):empty('这个分类还没有流水');
    renderMoneyPie(expenses);
  }

  function renderHabits(){
    const today=isoDate(),done=state.habits.filter(h=>habitDone(h)).length,maxStreak=Math.max(0,...state.habits.map(habitBestStreak));
    const dates=Array.from({length:30},(_,i)=>shiftDate(i-29));let completedCells=0;
    state.habits.forEach(h=>dates.forEach(d=>{if(habitDone(h,d))completedCells++;}));
    document.getElementById('habitsDone').textContent=`${done} / ${state.habits.length}`;document.getElementById('habitsStreak').textContent=`${maxStreak} 天`;document.getElementById('habitRate').textContent=state.habits.length?`${Math.round(completedCells/(state.habits.length*30)*100)}%`:'0%';
    document.getElementById('dailyHabitList').innerHTML=state.habits.map(h=>{const value=Number(h.entries?.[today]||0),isDone=habitDone(h),pulse=!isDone&&new Date().getHours()>=20,isBuiltIn=HABIT_DEFS.some(def=>def.key===h.key)||h.sample,hdef=HABIT_DEFS.find(d=>d.key===h.key),unit=h.type==='check'?localizedHtml('次'):hdef?escapeHtml(resolveHabitUnit(hdef)):isBuiltIn?localizedHtml(h.unit):userHtml(h.unit);let control='';if(h.type==='counter')control=`<div class="counter-control"><button data-action="habit-minus" data-id="${h.id}">${icon('i-minus')}</button><strong>${value}</strong><button data-action="habit-plus" data-id="${h.id}">${icon('i-plus')}</button></div>`;else if(h.type==='number')control=`<div class="sleep-control"><input data-action="habit-number" data-id="${h.id}" type="number" min="0" max="9999" step="0.1" value="${value||''}" placeholder="0"><span>${unit}</span></div>`;else control=`<button class="habit-check ${isDone?'checked':''}" data-action="habit-toggle" data-id="${h.id}">${isDone?icon('i-check'):''}</button>`;return`<div class="daily-habit ${isDone?'done':''} ${pulse?'pulse':''}"><button class="habit-card-delete" data-action="delete-habit-custom" data-id="${h.id}" aria-label="${t('删除习惯')}">${icon('i-trash')}</button><div><h3>${habitNameHtml(h)}</h3><p>${LANG==='en'?`Target ${h.target} ${unit} · ${habitStreak(h)}-day streak`:`目标 ${h.target} ${unit} · 连续 ${habitStreak(h)} 天`}</p></div><div class="habit-action"><span class="habit-state">${t(isDone?'已完成':'待完成')}</span>${control}</div></div>`;}).join('');
    const header=`<div class="heatmap-header"><span></span>${dates.map((d,i)=>`<span>${i%5===0?new Date(`${d}T00:00:00`).getDate():''}</span>`).join('')}</div>`;
    document.getElementById('habitHeatmap').innerHTML=header+state.habits.map(h=>`<div class="heatmap-row"><span class="heatmap-name">${habitNameHtml(h)}<i class="streak-badge">${LANG==='en'?`${habitStreak(h)} days`:`${habitStreak(h)} 天`}</i></span>${dates.map(date=>{const value=Number(h.entries?.[date]||0);return`<span class="heat-cell ${habitDone(h,date)?'done':value?'partial':''}" title="${date}${LANG==='en'?': ':'：'}${value||t('未完成')}"></span>`;}).join('')}</div>`).join('');
  }

  function getFitnessRecordIntake(r) {
    if (!r || !r.data) return 0;
    const meals = parseMealsArray(r.data.meals);
    if (meals.length > 0) return sum(meals, m => Number(m.calories) || 0);
    return Number(r.data.intake_calories) || 0;
  }

  function fitnessStats(){
    const records=sortedRecords('fitness',true).filter(r=>Number(r.data?.weight)>0),profile=state.settings.fitnessProfile||{};
    const current=records.at(-1)?.data.weight||profile.startWeight||60;
    const start=profile.startWeight||records[0]?.data.weight||current;
    const target=profile.target||55;
    const height=profile.height||175;
    const bmi=height>0?current/((height/100)**2):22.0;
    const isGain = target > start;
    let dailyRate=0;
    if(records.length>=2){
      const first=records[0],last=records.at(-1),days=Math.max(1,(new Date(last.date)-new Date(first.date))/86400000);
      dailyRate = isGain ? (last.data.weight - first.data.weight) / days : (first.data.weight - last.data.weight) / days;
    }
    const bmr=10*current+6.25*height-5*(profile.age||30)+(profile.sex==='male'?5:-161);
    const tdee=bmr*Number(profile.activity||1.375);
    const intakeByDate = {};
    (state.records || []).filter(r => r.type === 'fitness').forEach(r => {
      const val = getFitnessRecordIntake(r);
      if (val > 0) intakeByDate[r.date] = (intakeByDate[r.date] || 0) + val;
    });
    const intakeDays = Object.values(intakeByDate);
    const avgIntake = intakeDays.length ? sum(intakeDays, v => v) / intakeDays.length : 0;
    const deficit=avgIntake?tdee-avgIntake:0;
    if(!isGain && dailyRate<=0 && deficit>0) dailyRate=deficit/7700;
    if(isGain && dailyRate<=0 && deficit<0) dailyRate=Math.abs(deficit)/7700;
    
    const remaining = Math.abs(current - target);
    const totalDiff = Math.abs(target - start);
    let progress = 0;
    if (totalDiff === 0) {
      progress = 100;
    } else if (isGain) {
      progress = clamp(((current - start) / totalDiff) * 100, 0, 100);
    } else {
      progress = clamp(((start - current) / totalDiff) * 100, 0, 100);
    }
    
    const days = remaining > 0.05 && dailyRate > 0 ? Math.ceil(remaining / dailyRate) : null;
    return {records, profile, current, start, target, height, bmi, bmr, tdee, avgIntake, deficit, remaining, days, isGain, progress};
  }
  function drawWeightChart(records){
    const svg=document.getElementById('weightChart'),points=records.slice(-30);
    if(points.length<2){svg.innerHTML='<text x="380" y="140" text-anchor="middle" fill="#8f8579" font-size="14" font-family="Inter, PingFang SC, sans-serif">再记录一天，就能看到趋势</text>';return;}
    const values=points.map(r=>Number(r.data.weight)),averages=values.map((_,i)=>{const slice=values.slice(Math.max(0,i-6),i+1);return sum(slice,x=>x)/slice.length;});
    const rawMin=Math.min(...values,...averages),rawMax=Math.max(...values,...averages),step=Math.max(.2,Math.ceil((rawMax-rawMin)/4*10)/10),axisMin=Math.floor((rawMin-step)*10)/10,axisMax=Math.ceil((rawMax+step)*10)/10;
    const w=760,h=280,pad={l:62,r:24,t:20,b:42},x=i=>pad.l+i*(w-pad.l-pad.r)/(points.length-1),y=v=>pad.t+(axisMax-v)*(h-pad.t-pad.b)/(axisMax-axisMin),path=arr=>arr.map((v,i)=>`${i?'L':'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const ticks=4,grid=Array.from({length:ticks+1},(_,i)=>{const gy=pad.t+i*(h-pad.t-pad.b)/ticks,val=axisMax-i*(axisMax-axisMin)/ticks;return`<line x1="${pad.l}" x2="${w-pad.r}" y1="${gy}" y2="${gy}" stroke="#e7dfd5" stroke-width="1"/><text x="${pad.l-12}" y="${gy+4}" text-anchor="end" fill="#81776d" font-size="11" font-weight="500" font-family="Inter, PingFang SC, sans-serif">${val.toFixed(1)}</text>`;}).join('');
    const labelEvery=Math.max(1,Math.ceil(points.length/5)),labels=points.map((r,i)=>(i%labelEvery===0||i===points.length-1)?`<text x="${x(i)}" y="${h-12}" text-anchor="middle" fill="#81776d" font-size="10" font-weight="500" font-family="Inter, PingFang SC, sans-serif">${r.date.slice(5).replace('-','/')}</text>`:'').join('');
    svg.innerHTML=`${grid}<path d="${path(values)}" fill="none" stroke="var(--plum)" stroke-width="3" vector-effect="non-scaling-stroke"/><path d="${path(averages)}" fill="none" stroke="#b65f42" stroke-width="2.5" stroke-dasharray="7 5" vector-effect="non-scaling-stroke"/>${values.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="#fff" stroke="var(--plum)" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('')}${labels}`;
  }
  function scheduleWorkoutToDay(workoutKeyOrId, targetDate, customTime) {
    const preset = WORKOUT_PRESETS.find(p => p.id === workoutKeyOrId || p.key === workoutKeyOrId) || WORKOUT_PRESETS[0];
    const date = targetDate || isoDate();
    const startTime = customTime || '19:00';
    const [h, m] = startTime.split(':').map(Number);
    const endTotalMin = (isNaN(h) ? 19 : h) * 60 + (isNaN(m) ? 0 : m) + 90;
    const endH = String(Math.floor(endTotalMin / 60) % 24).padStart(2, '0');
    const endM = String(endTotalMin % 60).padStart(2, '0');
    const endTime = `${endH}:${endM}`;

    const newTaskId = uid();
    const taskRecord = {
      id: newTaskId,
      type: 'planner',
      date: date,
      createdAt: Date.now(),
      sample: false,
      data: {
        title: `${preset.icon} ${preset.name} (90分钟)`,
        duration: 90,
        time: startTime,
        startTime: startTime,
        endTime: endTime,
        list: '生活',
        category: 'workout',
        workoutKey: preset.key,
        calories: preset.calories,
        priority: 'high',
        status: 'pending',
        done: false,
        remind: true,
        note: `专项运动 90 分钟 · 预估消耗 ${preset.calories} kcal`
      }
    };

    state.records.push(taskRecord);

    dbAdd(DB_PLAN, {
      id: newTaskId,
      title: taskRecord.data.title,
      date: date,
      time: startTime,
      start_time: startTime,
      end_time: endTime,
      duration: 90,
      list: '生活',
      category: 'workout',
      priority: 'high',
      status: 'pending',
      done: 0,
      remind: 1,
      note: taskRecord.data.note
    }, function(remoteId) {
      if (remoteId) {
        taskRecord.remoteId = remoteId;
        saveState();
      }
    });

    saveState();
    renderAll();
    celebrate();
    toast(`已将「${preset.icon} ${preset.name} (90分钟)」排入 ${date} 日程！`);
    return taskRecord;
  }

  function renderWorkoutSliderDock() {
    const dockEl = document.getElementById('workoutSliderDock');
    if (dockEl) {
      dockEl.innerHTML = WORKOUT_PRESETS.map(p => `
        <div class="workout-slider-card" data-workout-id="${p.id}" draggable="true" title="按住可拖入日历，或向右滑入今日">
          <div class="workout-card-top">
            <div class="workout-card-icon">${p.icon}</div>
            <div class="workout-card-meta">
              <strong>${p.name}</strong>
              <small>${p.desc}</small>
            </div>
            <span class="workout-duration-tag">⏱ 90m</span>
          </div>
          <div class="workout-slide-track" data-action="slide-workout-track" data-id="${p.id}" title="向右轻滑立即排入今日日程">
            <div class="workout-slide-thumb">
              <span class="slide-arrow">➔</span>
            </div>
            <span class="workout-slide-hint">向右滑入今日日程 ➔</span>
          </div>
        </div>
      `).join('');
      bindWorkoutSlideEvents(dockEl);
    }

    const plannerDockEl = document.getElementById('plannerWorkoutSliderRow');
    if (plannerDockEl) {
      plannerDockEl.innerHTML = WORKOUT_PRESETS.map(p => `
        <div class="planner-workout-chip" data-workout-id="${p.id}" draggable="true" title="拖拽到下方日历格子排期，或点击直接排入当前日期">
          <span style="font-size:16px;">${p.icon}</span>
          <span>${p.name}</span>
          <span class="planner-chip-action">+ 90m</span>
        </div>
      `).join('');
      bindPlannerWorkoutChipEvents(plannerDockEl);
    }
  }

  function renderWorkoutWeekBoard() {
    const boardEl = document.getElementById('workoutWeekBoard');
    if (!boardEl) return;

    const now = new Date();
    const curDay = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - curDay);

    const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const todayStr = isoDate();
    const weekDays = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const dateStr = isoDate(d);

      const dayWorkouts = state.records.filter(r =>
        r.type === 'planner' &&
        r.date === dateStr &&
        (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name)))
      );

      weekDays.push({
        name: dayNames[i],
        date: dateStr,
        isToday: dateStr === todayStr,
        dayNum: `${d.getMonth() + 1}/${d.getDate()}`,
        workouts: dayWorkouts
      });
    }

    boardEl.innerHTML = weekDays.map(day => `
      <div class="workout-week-day-col ${day.isToday ? 'is-today' : ''}" data-date="${day.date}">
        <div class="workout-day-title">${day.name} <small style="font-size:10px;color:var(--muted);">${day.dayNum}</small></div>
        <div class="workout-day-items">
          ${day.workouts.length ? day.workouts.map(w => `
            <div class="workout-day-item-tag ${w.data.done ? 'done' : ''}" title="${escapeHtml(w.data.title)} · 点击切换完成状态" data-action="toggle-planner-task" data-id="${w.id}" style="cursor:pointer;">
              <span>${escapeHtml(w.data.title.replace(' (90分钟)', ''))}</span>
              <span>${w.data.done ? '✅' : '⏳'}</span>
            </div>
          `).join('') : '<small style="font-size:10.5px;color:var(--muted);text-align:center;margin:auto;">休息日</small>'}
        </div>
      </div>
    `).join('');
  }

  function bindWorkoutSlideEvents(container) {
    if (!container) return;
    container.querySelectorAll('.workout-slide-track').forEach(track => {
      const thumb = track.querySelector('.workout-slide-thumb');
      const workoutId = track.dataset.id;
      if (!thumb || !workoutId) return;

      let isDragging = false;
      let startX = 0;
      let maxDist = 0;

      const startSlide = (clientX) => {
        isDragging = true;
        startX = clientX;
        maxDist = track.clientWidth - thumb.clientWidth - 6;
        thumb.style.transition = 'none';
      };

      const moveSlide = (clientX) => {
        if (!isDragging || maxDist <= 0) return;
        const delta = Math.max(0, Math.min(maxDist, clientX - startX));
        thumb.style.transform = `translateX(${delta}px)`;
      };

      const endSlide = (clientX) => {
        if (!isDragging) return;
        isDragging = false;
        const delta = Math.max(0, Math.min(maxDist, clientX - startX));
        thumb.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)';
        if (delta >= maxDist * 0.45) {
          thumb.style.transform = `translateX(${maxDist}px)`;
          scheduleWorkoutToDay(workoutId, isoDate());
          setTimeout(() => {
            thumb.style.transform = 'translateX(0px)';
          }, 380);
        } else {
          thumb.style.transform = 'translateX(0px)';
        }
      };

      thumb.addEventListener('mousedown', e => {
        e.stopPropagation();
        startSlide(e.clientX);
        const onMouseMove = (ev) => moveSlide(ev.clientX);
        const onMouseUp = (ev) => {
          endSlide(ev.clientX);
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });

      thumb.addEventListener('touchstart', e => {
        if (e.touches.length > 0) startSlide(e.touches[0].clientX);
      }, { passive: true });

      thumb.addEventListener('touchmove', e => {
        if (isDragging && e.touches.length > 0) moveSlide(e.touches[0].clientX);
      }, { passive: true });

      thumb.addEventListener('touchend', e => {
        if (e.changedTouches.length > 0) endSlide(e.changedTouches[0].clientX);
      });
    });

    container.querySelectorAll('.workout-slider-card').forEach(card => {
      card.addEventListener('dragstart', e => {
        const id = card.dataset.workoutId;
        e.dataTransfer.setData('text/plain', id);
        card.style.opacity = '0.5';
      });
      card.addEventListener('dragend', () => {
        card.style.opacity = '1';
      });
    });
  }

  function bindPlannerWorkoutChipEvents(container) {
    if (!container) return;
    container.querySelectorAll('.planner-workout-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const id = chip.dataset.workoutId;
        const targetDate = calState.selectedDate || isoDate();
        scheduleWorkoutToDay(id, targetDate);
      });

      chip.addEventListener('dragstart', e => {
        const id = chip.dataset.workoutId;
        e.dataTransfer.setData('text/plain', id);
        chip.style.opacity = '0.5';
      });
      chip.addEventListener('dragend', () => {
        chip.style.opacity = '1';
      });
    });
  }

  function bindCalendarCellDropEvents() {
    const grid = document.getElementById('plannerGridBody');
    if (!grid) return;
    grid.querySelectorAll('.cal-cell').forEach(cell => {
      cell.addEventListener('dragover', e => {
        e.preventDefault();
        cell.classList.add('cal-drop-hover');
      });
      cell.addEventListener('dragleave', () => {
        cell.classList.remove('cal-drop-hover');
      });
      cell.addEventListener('drop', e => {
        e.preventDefault();
        cell.classList.remove('cal-drop-hover');
        const workoutId = e.dataTransfer.getData('text/plain');
        if (workoutId && cell.dataset.date) {
          scheduleWorkoutToDay(workoutId, cell.dataset.date);
        }
      });
    });
  }

  function cleanWorkoutTitle(rawNote) {
    const firstLine = String(rawNote || '')
      .split('\n')
      .map(s => s.trim())
      .find(s => s && !s.includes('Apple Health') && !s.startsWith('[饮食]'));
    return firstLine || '日常运动消耗';
  }

  function getDayFitnessSummary(dateStr = isoDate()) {
    const dayRecords = (state.records || []).filter(r => r.type === 'fitness' && r.date === dateStr);
    const primaryRec = pickCanonicalDayFitnessRecord(dateStr);
    const todayHasWeight = dayRecords.some(r => Number(r.data?.weight) > 0);
    const meals = mergeMealsList(dayRecords);
    const intakeCalories = meals.length
      ? sum(meals, m => Number(m.calories) || 0)
      : dayRecords.reduce((maxVal, r) => Math.max(maxVal, Number(r.data?.intake_calories) || 0), 0);

    const planWorkouts = (state.records || []).filter(r =>
      r.type === 'planner' &&
      r.date === dateStr &&
      (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name)))
    );
    const donePlanWorkouts = planWorkouts.filter(w => w.data.done);
    const planBurnCal = sum(donePlanWorkouts, w =>
      Number(w.data.calories || (WORKOUT_PRESETS.find(p => (w.data.title || '').includes(p.name))?.calories || 500))
    );
    const planDoneDur = sum(donePlanWorkouts, w => Number(w.data.duration || 90));

    let appleHealthBurn = 0;
    let steps = 0;
    let appleHealthNote = '';
    const logWorkouts = [];
    let extraWorkoutBurn = 0;

    dayRecords.forEach(r => {
      const d = r.data || {};
      const noteStr = String(d.note || '');
      const ahLine = noteStr.split('\n').map(l => l.trim()).find(l => l.includes('Apple Health'));
      if (ahLine) appleHealthNote = ahLine;

      let rSteps = Number(d.steps) || 0;
      if (!rSteps && ahLine) {
        const sm = ahLine.match(/步数\s*([\d,]+)\s*步/);
        if (sm) rSteps = Number(sm[1].replace(/,/g, '')) || 0;
      }
      if (rSteps > steps) steps = rSteps;

      const rBurn = Number(d.burn_calories) || 0;
      if (rBurn > 0) {
        if (noteStr.includes('Apple Health') || rSteps > 0) {
          appleHealthBurn = Math.max(appleHealthBurn, rBurn);
        } else {
          extraWorkoutBurn += rBurn;
          logWorkouts.push({
            id: r.id,
            title: cleanWorkoutTitle(noteStr),
            duration: Number(d.duration) || 0,
            calories: rBurn
          });
        }
      } else if (ahLine && !(Number(d.intake_calories) > 0) && Number(d.calories) > 0) {
        appleHealthBurn = Math.max(appleHealthBurn, Number(d.calories) || 0);
      } else if (ahLine) {
        const cm = ahLine.match(/活动消耗\s*([\d,]+)\s*kcal/i);
        if (cm) appleHealthBurn = Math.max(appleHealthBurn, Number(cm[1].replace(/,/g, '')) || 0);
      }

      // 兼容习惯打卡/历史手动运动日志（在无已完成日程专项运动且不与 burn_calories/intake_calories 冲突时计入）
      const nonAhLines = noteStr.split('\n').map(l => l.trim()).filter(l => l && !l.includes('Apple Health') && !l.includes('[完成]'));
      const legacyCal = Number(d.calories) || 0;
      const hasHabitTag = nonAhLines.some(l => l.includes('[习惯打卡]'));
      const looksLikeWorkout = hasHabitTag || (!(Number(d.intake_calories) > 0) && ((Number(d.duration) > 0) || nonAhLines.some(l => /运动|训练|健身|跑|球|有氧|胸|背|腿/.test(l))));
      if (donePlanWorkouts.length === 0 && legacyCal > 0 && legacyCal !== rBurn && looksLikeWorkout) {
        extraWorkoutBurn += legacyCal;
        logWorkouts.push({
          id: r.id,
          title: cleanWorkoutTitle(noteStr) || '专项运动打卡',
          duration: Number(d.duration) || 0,
          calories: legacyCal
        });
      }
    });

    const fitnessDur = dayRecords.reduce((m, r) => Math.max(m, Number(r.data?.duration) || 0), 0);
    const totalBurn = planBurnCal + appleHealthBurn + extraWorkoutBurn;
    const totalDur = Math.max(planDoneDur, fitnessDur);

    return {
      dayRecords,
      primaryRec,
      todayHasWeight,
      meals,
      intakeCalories,
      planWorkouts,
      donePlanWorkouts,
      planBurnCal,
      appleHealthBurn,
      steps,
      appleHealthNote,
      logWorkouts,
      totalBurn,
      totalDur
    };
  }

  function renderFitness(){
    const s=fitnessStats();
    const allFitness = sortedRecords('fitness', false);
    const todayStr = isoDate();
    const daySummary = getDayFitnessSummary(todayStr);
    const todayRec = daySummary.primaryRec;
    const today = daySummary.todayHasWeight;
    document.getElementById('latestWeight').textContent=`${Number(s.current).toFixed(1)} kg`;
    
    // Remaining weight description
    if (s.remaining <= 0.05) {
      document.getElementById('weightRemain').textContent = '已达成';
    } else {
      const remainVal = LANG==='en' ? `${s.remaining.toFixed(1)} kg` : `${(s.remaining*2).toFixed(1)} 斤`;
      const actionText = s.isGain ? (LANG==='en'?'to gain ':'还需增 ') : (LANG==='en'?'to lose ':'还需减 ');
      document.getElementById('weightRemain').textContent = `${actionText}${remainVal}`;
    }
    
    // Auto calculate BMI with category label
    let bmiLabel = '';
    if (s.bmi < 18.5) bmiLabel = LANG==='en'?' (Underweight)':' (偏瘦)';
    else if (s.bmi < 24) bmiLabel = LANG==='en'?' (Normal)':' (正常)';
    else if (s.bmi < 28) bmiLabel = LANG==='en'?' (Overweight)':' (偏重)';
    else bmiLabel = LANG==='en'?' (Obese)':' (超重)';
    document.getElementById('currentBmi').textContent = `${s.bmi.toFixed(1)}${bmiLabel}`;
    
    document.getElementById('fitnessPercent').textContent = `${Math.round(s.progress)}%`;
    document.getElementById('fitnessProgressBar').style.width = `${s.progress}%`;
    document.getElementById('fitnessStartText').textContent = `起点 ${s.start} kg`;
    document.getElementById('fitnessTargetText').textContent = `目标 ${s.target} kg`;
    
    if (s.remaining <= 0.05) {
      document.getElementById('fitnessEstimate').textContent = '目标已达成，进入稳定期';
    } else if (s.days) {
      document.getElementById('fitnessEstimate').textContent = `按当前趋势，约还需 ${s.days} 天`;
    } else {
      const goalType = s.isGain ? '增肌' : '减脂';
      document.getElementById('fitnessEstimate').textContent = `稳稳向 ${s.target} kg ${goalType}前进`;
    }
    
    const advice=document.getElementById('calorieAdvice');
    if(!s.avgIntake){advice.className='health-note';advice.textContent=`按 Mifflin–St Jeor 公式估算，当前每日消耗约 ${Math.round(s.tdee)} kcal。记录饮食后可判断热量缺口。`;}
    else if(!s.isGain && (s.deficit<500||s.deficit>750)){advice.className='health-note warning';advice.textContent=`当前估算每日热量缺口 ${Math.round(s.deficit)} kcal，不在减脂推荐的 500–750 kcal 范围内，请调整饮食或运动。`;}
    else if(s.isGain && s.deficit > 0){advice.className='health-note warning';advice.textContent=`当前处于热量缺口 ${Math.round(s.deficit)} kcal，增肌目标建议维持适度热量盈余（200-400 kcal）。`;}
    else{advice.className='health-note';advice.textContent=s.isGain?`当前热量处于盈余状态，配合训练有助增肌。`:`当前估算每日热量缺口 ${Math.round(s.deficit)} kcal，在建议的 500–750 kcal 范围内。`;}
    
    const alert=document.getElementById('fitnessAlert'),planLeft=state.settings.weeklyPlan.filter(x=>!x.done).length;
    alert.className=`module-alert ${today&&planLeft===0?'good':''}`;
    alert.innerHTML=!today?'<div><strong>今天还没称重</strong><span>尽量在相似时间、相似状态下记录，关注 7 天平均线。</span></div>':planLeft?`<div><strong>本周计划还有 ${planLeft} 项</strong><span>不用追赶，选一项适合今天状态的完成。</span></div>`:'<div><strong>今天已记录，本周计划也完成了</strong><span>做得很好，记得给身体留恢复时间。</span></div>';
    
    drawWeightChart(s.records);
    renderWorkoutSliderDock(); renderWorkoutWeekBoard(); const thisWeekWorkouts = state.records.filter(r => r.type === 'planner' && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name)))); const doneWorkouts = thisWeekWorkouts.filter(x => x.data.done).length; const progressEl = document.getElementById('planProgress'); if (progressEl) progressEl.textContent = '专项运动 · 已达成 ' + doneWorkouts + ' 次 (各90m)'; const donePlan = doneWorkouts;
    document.getElementById('planProgress').textContent=LANG==='en'?`${donePlan} / ${state.settings.weeklyPlan.length} completed`:`${donePlan} / ${state.settings.weeklyPlan.length} 已完成`;
    if (document.getElementById('weeklyPlan')) document.getElementById('weeklyPlan').style.display = 'none';
    
    // 渲染【🔥 今日能量与热量缺口天平】看板
    const todayIntake = daySummary.intakeCalories;
    const todayPlanWorkouts = daySummary.planWorkouts;
    const todayDoneWorkouts = daySummary.donePlanWorkouts;
    const todayBurn = daySummary.totalBurn;
    const bmrVal = Math.round(s.bmr || 1825);
    const totalExp = bmrVal + todayBurn;
    const netDeficit = totalExp - todayIntake;

    const ebIntakeEl = document.getElementById('ebTodayIntake');
    if (ebIntakeEl) ebIntakeEl.textContent = `${todayIntake} kcal`;
    const ebBurnEl = document.getElementById('ebTodayBurn');
    if (ebBurnEl) ebBurnEl.textContent = `${todayBurn} kcal`;
    const ebBmrEl = document.getElementById('ebTodayBmr');
    if (ebBmrEl) ebBmrEl.textContent = `${bmrVal} kcal`;
    const ebDeficitEl = document.getElementById('ebTodayDeficit');
    if (ebDeficitEl) {
      ebDeficitEl.textContent = (todayIntake > 0 || todayBurn > 0) ? `${netDeficit > 0 ? '-' : '+'}${Math.abs(netDeficit)} kcal` : '-- kcal';
    }
    const defBadgeEl = document.getElementById('deficitBadge');
    if (defBadgeEl) {
      if (todayIntake === 0 && todayBurn === 0) {
        defBadgeEl.style.background = 'rgba(115,79,104,0.08)';
        defBadgeEl.style.color = '#734f68';
        defBadgeEl.style.borderColor = 'rgba(115,79,104,0.2)';
        defBadgeEl.innerHTML = '<span>⏳ 等待今日饮食与运动打卡</span>';
      } else if (netDeficit >= 500 && netDeficit <= 750) {
        defBadgeEl.style.background = 'rgba(91,130,102,0.15)';
        defBadgeEl.style.color = '#1b4324';
        defBadgeEl.style.borderColor = 'rgba(91,130,102,0.4)';
        defBadgeEl.innerHTML = '<span>🎯 完美黄金减脂期 (-500~-750 kcal)</span>';
      } else if (netDeficit > 750) {
        defBadgeEl.style.background = 'rgba(196,104,73,0.12)';
        defBadgeEl.style.color = '#87351a';
        defBadgeEl.style.borderColor = 'rgba(196,104,73,0.35)';
        defBadgeEl.innerHTML = `<span>⚡ 强力缺口 (-${netDeficit} kcal) · 注意补充蛋白质</span>`;
      } else if (netDeficit > 0) {
        defBadgeEl.style.background = 'rgba(91,130,102,0.1)';
        defBadgeEl.style.color = '#2d5337';
        defBadgeEl.style.borderColor = 'rgba(91,130,102,0.25)';
        defBadgeEl.innerHTML = `<span>🌱 温和缺口 (-${netDeficit} kcal)</span>`;
      } else {
        defBadgeEl.style.background = 'rgba(239,68,68,0.1)';
        defBadgeEl.style.color = '#b91c1c';
        defBadgeEl.style.borderColor = 'rgba(239,68,68,0.3)';
        defBadgeEl.innerHTML = `<span>🍰 热量盈余 (+${Math.abs(netDeficit)} kcal) · 建议增加运动</span>`;
      }
    }

    // 渲染【🥗 今日饮食摄入清单】专栏
    const mealIntakeEl = document.getElementById('mealIntakeContainer');
    if (mealIntakeEl) {
      let meals = daySummary.meals.slice();
      if (!meals.length && todayIntake > 0) {
        const manualNote = cleanWorkoutTitle(todayRec?.data?.note || '');
        const mealName = (manualNote && !/习惯打卡|专项运动|每日运动/.test(manualNote)) ? manualNote : '今日手动录入饮食';
        meals = [{
          id: 'manual-today',
          name: mealName,
          mealType: '手动摄入',
          time: '今日',
          calories: todayIntake,
          macros: { protein: 0, carbs: 0, fat: 0 },
          items: []
        }];
      }
      if (!meals.length) {
        mealIntakeEl.innerHTML = `
          <div style="padding:28px 16px; text-align:center; color:var(--muted); font-size:13px; background:var(--surface-soft,#faf7f2); border-radius:12px; border:1px dashed var(--border,#eee7df);">
            <span style="font-size:32px; display:block; margin-bottom:6px;">🍽️</span>
            <strong style="color:var(--text); font-size:13.5px;">今天还没有记录饮食摄入</strong>
            <p style="margin:4px 0 10px; font-size:11.5px; opacity:0.85;">点击上方【📸 拍照记餐】一键拍照识别菜品与食物克重</p>
          </div>
        `;
      } else {
        mealIntakeEl.innerHTML = meals.map(m => {
          const itemsHtml = Array.isArray(m.items) && m.items.length ? `
            <div class="meal-items-wrap">
              ${m.items.map(it => `
                <div class="meal-item-chip">
                  <span>${escapeHtml(it.name)}</span>
                  <b>${escapeHtml(it.portion || (it.grams ? it.grams + 'g' : ''))}</b>
                  ${it.calories ? `<span class="cal">${it.calories}kcal</span>` : ''}
                </div>
              `).join('')}
            </div>
          ` : '';

          const mac = m.macros || {};
          const macrosHtml = (mac.protein || mac.carbs || mac.fat) ? `
            <div class="meal-macros-row">
              <span>🥩 蛋白: <strong>${mac.protein || 0}g</strong></span>
              <span>🍚 碳水: <strong>${mac.carbs || 0}g</strong></span>
              <span>🥑 脂肪: <strong>${mac.fat || 0}g</strong></span>
            </div>
          ` : '';

          const adviceHtml = m.advice ? `
            <div class="meal-advice-note">💡 <b>AI点评:</b> ${escapeHtml(m.advice)}</div>
          ` : '';

          return `
            <div class="meal-card">
              <div class="meal-card-head">
                <div class="meal-card-title">
                  <span class="meal-type-badge">${escapeHtml(m.mealType || '餐食')}</span>
                  <span>${escapeHtml(m.name)}</span>
                  <small style="color:var(--muted); font-size:11px; font-weight:400;">${escapeHtml(m.time || '')}</small>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  <span class="meal-cal-badge">${m.calories} kcal</span>
                  <button type="button" class="meal-delete-btn" data-action="delete-meal" data-meal-id="${escapeHtml(m.id)}" title="删除此餐">
                    ${icon('i-trash')}
                  </button>
                </div>
              </div>
              ${itemsHtml}
              ${macrosHtml}
              ${adviceHtml}
            </div>
          `;
        }).join('');
      }

      // 宏量营养素总计
      const protTotal = sum(meals, m => m.macros?.protein || 0);
      const carbsTotal = sum(meals, m => m.macros?.carbs || 0);
      const fatTotal = sum(meals, m => m.macros?.fat || 0);
      const epEl = document.getElementById('ebProteinTotal');
      if (epEl) epEl.textContent = `${Math.round(protTotal)}g`;
      const ecEl = document.getElementById('ebCarbsTotal');
      if (ecEl) ecEl.textContent = `${Math.round(carbsTotal)}g`;
      const efEl = document.getElementById('ebFatTotal');
      if (efEl) efEl.textContent = `${Math.round(fatTotal)}g`;
    }

    // 渲染【🏃 今日运动消耗清单】专栏
    const workoutBurnEl = document.getElementById('workoutBurnContainer');
    if (workoutBurnEl) {
      const burnCards = [];

      todayPlanWorkouts.forEach(w => {
        const cal = Number(w.data.calories || (WORKOUT_PRESETS.find(p => (w.data.title || '').includes(p.name))?.calories || 500));
        const dur = Number(w.data.duration || 90);
        burnCards.push(`
          <div class="workout-burn-card">
            <div class="workout-burn-info">
              <strong>${escapeHtml(w.data.title)}</strong>
              <small>⏱️ 时长 ${dur} 分钟 · ${escapeHtml(formatTaskTime(w.data))}</small>
            </div>
            <div class="workout-burn-stat">
              <strong>${cal} kcal</strong>
              <span style="${w.data.done ? 'background:#dcfce7; color:#15803d;' : 'background:#f1f5f9; color:#475569;'}">
                ${w.data.done ? '✓ 已完成' : '待完成'}
              </span>
            </div>
          </div>
        `);
      });

      daySummary.logWorkouts.forEach(lw => {
        burnCards.push(`
          <div class="workout-burn-card">
            <div class="workout-burn-info">
              <strong>🏃 ${escapeHtml(lw.title)}</strong>
              <small>${lw.duration > 0 ? `⏱️ 时长 ${lw.duration} 分钟 · 运动日志同步` : '🔥 运动消耗记录'}</small>
            </div>
            <div class="workout-burn-stat">
              <strong>${lw.calories} kcal</strong>
              <span style="background:#dcfce7; color:#15803d;">✓ 已记录</span>
            </div>
          </div>
        `);
      });

      if (daySummary.appleHealthBurn > 0 || daySummary.steps > 0 || daySummary.appleHealthNote) {
        const extraDetails = [];
        if (daySummary.steps > 0) extraDetails.push(`👟 ${daySummary.steps.toLocaleString()} 步`);
        const rawParts = String(daySummary.appleHealthNote || '').replace(/^🍎\s*Apple Health\s*\|\s*/i, '').split('·').map(x => x.trim()).filter(Boolean);
        rawParts.forEach(pt => {
          if (!pt.includes('步数') && !pt.includes('活动消耗')) extraDetails.push(pt);
        });
        const subText = extraDetails.length ? extraDetails.join(' · ') : 'iPhone / Apple Watch 实时活动消耗';
        burnCards.push(`
          <div class="workout-burn-card">
            <div class="workout-burn-info">
              <strong>🍎 Apple Health · 日常活动消耗</strong>
              <small>${escapeHtml(subText)}</small>
            </div>
            <div class="workout-burn-stat">
              <strong>${daySummary.appleHealthBurn} kcal</strong>
              <span style="background:#dbeafe; color:#1d4ed8;">📱 自动同步</span>
            </div>
          </div>
        `);
      }

      if (!burnCards.length) {
        workoutBurnEl.innerHTML = `
          <div style="padding:28px 16px; text-align:center; color:var(--muted); font-size:13px; background:var(--surface-soft,#faf7f2); border-radius:12px; border:1px dashed var(--border,#eee7df);">
            <span style="font-size:32px; display:block; margin-bottom:6px;">🏀</span>
            <strong style="color:var(--text); font-size:13.5px;">今天还没有运动打卡</strong>
            <p style="margin:4px 0 10px; font-size:11.5px; opacity:0.85;">可从下方【专项运动计划】安排运动，或通过 iOS 快捷指令同步 Apple Health</p>
          </div>
        `;
      } else {
        workoutBurnEl.innerHTML = burnCards.join('');
      }
      const ebWorkSum = document.getElementById('ebWorkoutSummary');
      const durText = `${daySummary.totalDur} 分钟`;
      const stepText = daySummary.steps > 0 ? ` · ${daySummary.steps.toLocaleString()} 步` : '';
      if (ebWorkSum) ebWorkSum.textContent = `${durText}${stepText} · ${todayBurn} kcal`;
    }

    // 显示所有记录（包含历史记录、无体重或异常记录），支持用户删除和编辑
    document.getElementById('fitnessList').innerHTML=allFitness.length?allFitness.slice(0,30).map(recordRow).join(''):empty('记录体重和体脂，关注趋势而不是单日数字');

    // 自动回填今日数据支持实时修改（热量框仅回填饮食摄入，绝不误填运动消耗）
    const fEditId = document.getElementById('fitnessEditId');
    const fForm = document.getElementById('fitnessForm');
    if (fForm && fEditId && !fEditId.value) {
      if (todayRec) {
        if (!fForm.elements.weight.value && todayRec.data.weight > 0) fForm.elements.weight.value = todayRec.data.weight;
        if (!fForm.elements.bodyFat.value && todayRec.data.bodyFat > 0) fForm.elements.bodyFat.value = todayRec.data.bodyFat;
        if (!fForm.elements.calories.value && todayIntake > 0) fForm.elements.calories.value = todayIntake;
        if (!fForm.elements.duration.value && todayRec.data.duration > 0) fForm.elements.duration.value = todayRec.data.duration;
        if (!fForm.elements.note.value && todayRec.data.note) fForm.elements.note.value = todayRec.data.note;
        if (fForm.elements.date) fForm.elements.date.value = todayRec.date;
        const submitSpan = document.querySelector('#fitnessSubmitBtn span');
        if (submitSpan) submitSpan.textContent = today ? '💾 更新今日数据' : '💾 保存今日数据';
      } else {
        if (fForm.elements.date && !fForm.elements.date.value) fForm.elements.date.value = isoDate();
        const submitSpan = document.querySelector('#fitnessSubmitBtn span');
        if (submitSpan) submitSpan.textContent = '保存今日数据';
      }
    }
  }

  function groupByDate(records){return records.reduce((groups,r)=>{(groups[r.date]||=[]).push(r);return groups;},{});}

  // ---- 可视化日历状态与双模联动引擎 (Notion月视图 + Fantastical单日双栏) ---- //
  const calState = {
    mode: 'month', // 'month' | 'day'
    currentMonth: isoDate().slice(0, 7),
    selectedDate: isoDate()
  };

  state.anniversaries ||= [];

  async function syncAnniversaries() {
    try {
      const res = await fetch('/api/anniversaries');
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          const remoteMap = new Map(rows.map(r => [r.id || (r.title + '_' + r.date), r]));
          // 保留本地尚未同步到远端的纪念日，防止意外被旧备份覆盖
          const localOnly = (state.anniversaries || []).filter(a => !remoteMap.has(a.id) && !remoteMap.has(a.title + '_' + a.date));
          state.anniversaries = rows.concat(localOnly);
          // 如果有本地独有的，自动补推到服务器
          if (localOnly.length > 0 && window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest) {
            for (const item of localOnly) {
              fetch('/api/anniversaries', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(item)
              }).catch(() => {});
            }
          }
          saveState();
          renderPlanner();
        }
      }
    } catch(e) {}
  }

  async function addAnniversary(title, date, type, remind_days, blessing, is_lunar, lunar_month, lunar_day, is_leap) {
    const id = uid();
    const isLunar = Number(is_lunar) === 1 ? 1 : 0;
    const item = {
      id,
      title: title.trim(),
      name: title.trim(),
      date: date || '',
      type: type || 'birthday',
      remind_days: parseInt(remind_days || 0),
      blessing: (blessing || '').trim(),
      is_lunar: isLunar,
      lunar_month: isLunar ? parseInt(lunar_month || 1) : 0,
      lunar_day: isLunar ? parseInt(lunar_day || 1) : 0,
      is_leap: isLunar && Number(is_leap) === 1 ? 1 : 0
    };
    state.anniversaries.push(item);
    saveState();
    try {
      await fetch('/api/anniversaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item)
      });
    } catch(e) {}
    renderPlanner();
    toast('🎂 重要日子已加入日历');
  }

  async function deleteAnniversary(id) {
    const item = (state.anniversaries || []).find(a => a.id === id);
    if (item) {
      state.trash = state.trash || [];
      state.trash.unshift({
        id: item.id,
        name: item.title || item.name,
        title: `纪念日：${item.title || item.name}`,
        type: 'anniv',
        annivData: item,
        _table: 'anniversaries',
        deleted_at: new Date().toISOString()
      });
    }
    state.anniversaries = (state.anniversaries || []).filter(a => a.id !== id);
    saveState();
    try {
      await fetch('/api/anniversaries/' + id, { method: 'DELETE' });
    } catch(e) {}
    renderPlanner();
    toast('已移入数据回收站');
  }

  async function updateAnniversary(id, title, date, type, remind_days, blessing, is_lunar, lunar_month, lunar_day, is_leap) {
    const item = (state.anniversaries || []).find(a => a.id === id);
    if (!item) return;
    const isLunar = Number(is_lunar) === 1 ? 1 : 0;
    item.title = title.trim();
    item.name = title.trim();
    item.date = date || '';
    item.type = type || 'birthday';
    item.remind_days = parseInt(remind_days || 0);
    item.blessing = (blessing || '').trim();
    item.is_lunar = isLunar;
    item.lunar_month = isLunar ? parseInt(lunar_month || 1) : 0;
    item.lunar_day = isLunar ? parseInt(lunar_day || 1) : 0;
    item.is_leap = isLunar && Number(is_leap) === 1 ? 1 : 0;
    saveState();
    try {
      await fetch('/api/anniversaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item)
      });
    } catch(e) {}
    renderPlanner();
    toast('🎂 纪念日信息已更新');
  }

  function editAnniversary(id) {
    const item = (state.anniversaries || []).find(a => a.id === id);
    if (!item) return;
    const btnTabAnniv = document.getElementById('btnPlannerTabAnniv');
    if (btnTabAnniv) btnTabAnniv.click();
    const aForm = document.getElementById('anniversaryForm');
    if (!aForm) return;
    const annivEditId = document.getElementById('annivEditId');
    if (annivEditId) annivEditId.value = item.id;
    if (aForm.elements.title) aForm.elements.title.value = item.title || item.name || '';
    if (aForm.elements.remind_days) aForm.elements.remind_days.value = item.remind_days !== undefined ? item.remind_days : 0;
    if (aForm.elements.blessing) aForm.elements.blessing.value = item.blessing || '';

    const isLunar = Number(item.is_lunar) === 1;
    setAnnivCalendarMode(isLunar ? 'lunar' : 'solar');

    if (isLunar) {
      if (item.date && item.date.length === 10) {
        const yInput = document.getElementById('annivLunarYear');
        if (yInput) yInput.value = item.date.slice(0, 4);
      }
      const lType = document.getElementById('annivLunarType');
      if (lType) lType.value = item.type || 'birthday';
      const lMonth = document.getElementById('annivLunarMonth');
      if (lMonth) lMonth.value = item.lunar_month || 1;
      const lDay = document.getElementById('annivLunarDay');
      if (lDay) lDay.value = item.lunar_day || 1;
      const isLeap = document.getElementById('annivIsLeap');
      if (isLeap) isLeap.checked = Number(item.is_leap) === 1;
      updateAnnivLunarPreview();
    } else {
      if (aForm.elements.date) aForm.elements.date.value = item.date || '';
      const sType = document.getElementById('annivSolarType');
      if (sType) sType.value = item.type || 'birthday';
    }

    const submitBtn = document.getElementById('annivSubmitBtn');
    if (submitBtn) {
      const span = submitBtn.querySelector('span');
      if (span) span.textContent = typeof rec !== 'undefined' ? `💾 保存修改 (${rec.date === isoDate() ? '今日实时' : rec.date})` : '💾 保存修改';
    }
    const cancelBtn = document.getElementById('annivCancelEditBtn');
    if (cancelBtn) cancelBtn.style.display = 'inline-block';
    aForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderAnniversariesList() {
    const container = document.getElementById('annivListContainer');
    const badge = document.getElementById('annivCountBadge');
    if (!container) return;

    const list = state.anniversaries || [];
    if (badge) badge.textContent = `共 ${list.length} 个重要日子`;

    if (list.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; padding: 24px; text-align: center; color: var(--muted); background: var(--bg-card, rgba(0,0,0,0.02)); border-radius: 12px; border: 1px dashed var(--line, rgba(0,0,0,0.1));">
          <div style="font-size: 28px; margin-bottom: 6px;">🎂</div>
          <div style="font-weight: 600; font-size: 13.5px; color: var(--ink);">暂无家人生日与纪念日</div>
          <div style="font-size: 12px; opacity: 0.8; margin-top: 4px;">在左侧表单录入公历或农历生日，系统将在本地自动推算并于当天准时提醒～</div>
        </div>
      `;
      return;
    }

    const todayStr = isoDate();
    const processed = list.map(item => {
      let occ = null;
      if (window.LunarCalendar) {
        occ = window.LunarCalendar.getNextOccurrence(item, todayStr);
      }
      return { item, occ, diffDays: occ ? occ.diffDays : 9999 };
    }).sort((a, b) => a.diffDays - b.diffDays);

    container.innerHTML = processed.map(({ item, occ, diffDays }) => {
      const emoji = item.type === 'birthday' ? '🎂' : (item.type === 'anniversary' ? '💍' : '🎈');
      const isToday = diffDays === 0;
      let badgeHtml = '';
      if (isToday) {
        badgeHtml = `<span class="anniv-countdown-badge today">🎉 今天到期</span>`;
      } else if (diffDays <= 7) {
        badgeHtml = `<span class="anniv-countdown-badge urgent">还有 <strong>${diffDays}</strong> 天</span>`;
      } else {
        badgeHtml = `<span class="anniv-countdown-badge normal">还有 ${diffDays} 天</span>`;
      }

      const lunarTag = item.is_lunar
        ? `<span style="font-size:10.5px;background:rgba(217,119,6,0.12);color:#b45309;padding:2px 6px;border-radius:4px;font-weight:600;">🌙 农历</span>`
        : `<span style="font-size:10.5px;background:rgba(59,130,246,0.1);color:#2563eb;padding:2px 6px;border-radius:4px;font-weight:600;">🌞 公历</span>`;

      const nextDateTip = occ ? `下一次：${occ.nextDate}` : '';
      const countTip = (occ && occ.countLabel) ? `<span style="color:#d97706;font-weight:600;font-size:12px;"> · ${occ.countLabel}</span>` : '';
      const dateDesc = occ ? occ.dateDescription : item.date;

      return `
        <div class="anniv-list-card ${isToday ? 'is-today' : ''}">
          <div class="anniv-card-top">
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:18px;">${emoji}</span>
              <div>
                <strong style="font-size:14px;color:var(--ink);">${escapeHtml(item.title || item.name || '重要日子')}</strong>
                ${countTip}
              </div>
            </div>
            ${badgeHtml}
          </div>
          <div style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);margin-top:2px;">
            ${lunarTag}
            <span>${dateDesc}</span>
          </div>
          ${item.blessing ? `<div style="font-size:12px;background:rgba(0,0,0,0.03);padding:6px 8px;border-radius:6px;color:var(--ink);margin-top:2px;">💌 ${escapeHtml(item.blessing)}</div>` : ''}
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;padding-top:6px;border-top:1px solid rgba(0,0,0,0.05);font-size:11.5px;color:var(--muted);">
            <span>${nextDateTip}</span>
            <div style="display:flex;gap:4px;">
              <button type="button" class="anniv-edit-btn" data-action="edit-anniv" data-id="${item.id}" style="border:none;background:rgba(0,0,0,0.05);cursor:pointer;padding:3px 8px;border-radius:6px;font-size:11.5px;">✏️ 编辑</button>
              ${item.blessing ? `<button type="button" class="anniv-copy-btn" data-action="copy-blessing" data-text="${escapeHtml(item.blessing)}" style="padding:3px 8px;">📋 复制</button>` : ''}
              <button type="button" class="anniv-del-btn" data-action="delete-anniv" data-id="${item.id}" style="min-width:28px;min-height:28px;padding:2px;" title="删除">🗑</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function switchCalMode(mode) {
    calState.mode = mode;
    const isMonth = mode === 'month';
    const monthView = document.getElementById('plannerMonthView');
    const dayView = document.getElementById('plannerDayView');
    const btnMonth = document.getElementById('btnCalModeMonth');
    const btnDay = document.getElementById('btnCalModeDay');
    
    if (monthView) {
      monthView.style.display = isMonth ? 'block' : 'none';
      if (isMonth) monthView.classList.add('cal-fade-in');
    }
    if (dayView) {
      dayView.style.display = isMonth ? 'none' : 'block';
      if (!isMonth) dayView.classList.add('cal-fade-in');
    }
    if (btnMonth) btnMonth.classList.toggle('active', isMonth);
    if (btnDay) btnDay.classList.toggle('active', !isMonth);

    // 进入单日模式时，左侧添加表单的日期输入框自动联动
    if (!isMonth) {
      const formDate = document.querySelector('#plannerForm input[name="date"]');
      if (formDate && calState.selectedDate) formDate.value = calState.selectedDate;
      const annivDate = document.querySelector('#anniversaryForm input[name="date"]');
      if (annivDate && calState.selectedDate) annivDate.value = calState.selectedDate;
    }
  }

  function changeCalMonth(delta) {
    const [y, m] = calState.currentMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    calState.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    renderPlanner();
  }

  function selectCalDate(dateStr) {
    calState.selectedDate = dateStr;
    calState.currentMonth = dateStr.slice(0, 7);
    switchCalMode('day');
    renderPlanner();
  }

  function renderPlannerMonthView(records) {
    const gridBody = document.getElementById('plannerGridBody');
    const titleEl = document.getElementById('plannerCalTitle');
    if (!gridBody) return;

    const [curYear, curMonth] = calState.currentMonth.split('-').map(Number);
    if (titleEl) {
      titleEl.textContent = LANG === 'en' 
        ? new Date(curYear, curMonth - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
        : `${curYear}年 ${curMonth}月`;
    }

    const firstDay = new Date(curYear, curMonth - 1, 1).getDay();
    const startOffset = (firstDay + 6) % 7; // 周一排首位
    const daysInMonth = new Date(curYear, curMonth, 0).getDate();
    const prevMonthDays = new Date(curYear, curMonth - 1, 0).getDate();
    const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const today = isoDate();

    // 预分组当月及边缘任务
    const taskMap = {};
    records.forEach(r => {
      (taskMap[r.date] ||= []).push(r);
    });

    let html = '';
    for (let i = 0; i < totalSlots; i++) {
      let cellDate = '', cellNum = 0, isOther = false;
      if (i < startOffset) {
        // 上月尾部
        cellNum = prevMonthDays - startOffset + 1 + i;
        const prevM = curMonth === 1 ? 12 : curMonth - 1;
        const prevY = curMonth === 1 ? curYear - 1 : curYear;
        cellDate = `${prevY}-${String(prevM).padStart(2, '0')}-${String(cellNum).padStart(2, '0')}`;
        isOther = true;
      } else if (i < startOffset + daysInMonth) {
        // 当月
        cellNum = i - startOffset + 1;
        cellDate = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(cellNum).padStart(2, '0')}`;
      } else {
        // 下月头部
        cellNum = i - (startOffset + daysInMonth) + 1;
        const nextM = curMonth === 12 ? 1 : curMonth + 1;
        const nextY = curMonth === 12 ? curYear + 1 : curYear;
        cellDate = `${nextY}-${String(nextM).padStart(2, '0')}-${String(cellNum).padStart(2, '0')}`;
        isOther = true;
      }

      const isToday = cellDate === today;
      const dayTasks = taskMap[cellDate] || [];
      const pendingTasks = dayTasks.filter(x => !x.data.done && x.data.status !== 'skipped');

      // 匹配当天的家人生日与纪念日（公历与农历精准识别）
      const cellMMDD = cellDate.slice(5);
      const cellYear = parseInt(cellDate.slice(0, 4));
      const hitAnnivs = (state.anniversaries || []).filter(a => {
        if (window.LunarCalendar) {
          return window.LunarCalendar.isAnniversaryOnSolarDate(a, cellDate);
        }
        const ad = a.date || '';
        return (ad.length > 5 ? ad.slice(5) : ad) === cellMMDD;
      });

      const annivPills = hitAnnivs.map(a => {
        let ageLabel = '';
        if (a.date && a.date.length === 10) {
          const bYear = parseInt(a.date.slice(0, 4));
          if (cellYear >= bYear) {
            const diff = cellYear - bYear;
            ageLabel = a.type === 'birthday' ? `(${diff}岁)` : `(${diff}周年)`;
          }
        }
        const emoji = a.type === 'birthday' ? '🎂' : (a.type === 'anniversary' ? '💍' : '🎈');
        const pClass = a.type === 'birthday' ? 'cat-anniv-birthday' : 'cat-anniv';
        const prefix = a.is_lunar ? '🌙 ' : '';
        return `<div class="cal-task-pill ${pClass}" title="${escapeHtml(a.title)}">${prefix}${emoji} ${escapeHtml(a.title)}${ageLabel}</div>`;
      });

      // 生成普通药丸
      const maxPills = 2;
      const taskPills = dayTasks.map(t => {
        const d = t.data;
        const cat = d.list || d.category || '生活';
        let catClass = 'cat-life';
        if (cat === '工作') catClass = 'cat-work';
        else if (cat === '学习') catClass = 'cat-study';
        else if (cat === '家庭') catClass = 'cat-family';
        else if (cat === '个人' || cat === '运动' || cat === '健身') catClass = 'cat-fitness';
        const title = t.sample ? localizedHtml(d.title) : userHtml(d.title);
        const timeBadge = (d.start_time || d.time) ? `<small style="opacity:0.75;margin-right:2px">${escapeHtml(d.start_time || d.time)}</small>` : '';
        const isSk = !d.done && d.status === 'skipped';
        const isSubj = d.skip_type === 'subjective';
        const stateIcon = d.done ? '<span style="margin-right:2px;">✅</span>' : (isSk ? `<span style="margin-right:2px;">${isSubj ? '🥀' : '🍃'}</span>` : '');
        const stateCls = d.done ? 'is-done' : (isSk ? `is-skipped ${isSubj ? 'is-skipped-subjective' : ''}` : '');
        const tipText = d.done ? `[已完成] ${d.title}` : (isSk ? `[未达成: ${d.skip_reason || '今日翻篇'}] ${d.title}` : d.title);
        return `<div class="cal-task-pill ${catClass} ${stateCls}" title="${escapeHtml(tipText)}">${stateIcon}${timeBadge}<span class="pill-title-text">${title}</span></div>`;
      });

      // 合并：纪念日药丸置顶
      const allPills = [...annivPills, ...taskPills];
      const displayPills = allPills.slice(0, maxPills).join('');
      const moreCount = allPills.length - maxPills;
      const moreHtml = moreCount > 0 ? `<div class="cal-task-more">+${moreCount} 项</div>` : '';

      html += `
        <div class="cal-cell ${isOther ? 'other-month' : ''} ${isToday ? 'is-today' : ''}" data-date="${cellDate}">
          <div class="cal-cell-header">
            <span class="cal-cell-num">${cellNum}</span>
            ${(pendingTasks.length > 0 || hitAnnivs.length > 0) ? `<span class="cal-cell-badge">${pendingTasks.length ? `${pendingTasks.length}待办` : '🎂重要'}</span>` : ''}
          </div>
          <div class="cal-cell-tasks">
            ${displayPills}
            ${moreHtml}
          </div>
        </div>
      `;
    }

    gridBody.innerHTML = html;
    bindCalendarCellDropEvents();
  }

  function renderPlannerDayView(records) {
    const selDate = calState.selectedDate || isoDate();
    const headingEl = document.getElementById('plannerDayHeading');
    const badgeEl = document.getElementById('plannerDayBadge');
    const progressEl = document.getElementById('plannerDayProgress');
    const tasksStream = document.getElementById('plannerDayTasksStream');
    const bannerEl = document.getElementById('plannerDayAnniversaryBanner');
    const miniCells = document.getElementById('miniCalCells');
    const miniTitle = document.getElementById('miniCalTitle');

    if (!tasksStream) return;

    // 当天任务筛选与排序 (有具体时间的排前面)
    const dayTasks = records.filter(r => r.date === selDate).sort((a, b) => {
      const ta = (a.data.start_time || a.data.time || '99:99').trim();
      const tb = (b.data.start_time || b.data.time || '99:99').trim();
      return ta.localeCompare(tb);
    });
    const doneCount = dayTasks.filter(r => r.data.done).length, skippedCount = dayTasks.filter(r => !r.data.done && r.data.status === 'skipped').length;
    const pendingCount = Math.max(0, dayTasks.length - doneCount - skippedCount);

    // 匹配当天的家人生日与纪念日（公历与农历精准识别）
    const selMMDD = selDate.slice(5);
    const selYear = parseInt(selDate.slice(0, 4));
    const hitAnnivs = (state.anniversaries || []).filter(a => {
      if (window.LunarCalendar) {
        return window.LunarCalendar.isAnniversaryOnSolarDate(a, selDate);
      }
      const ad = a.date || '';
      return (ad.length > 5 ? ad.slice(5) : ad) === selMMDD;
    });

    if (headingEl) headingEl.textContent = formatDateHeading(selDate);
    if (badgeEl) badgeEl.textContent = `${dayTasks.length} 项日程 (${pendingCount} 待办${doneCount ? ` · ${doneCount} 完成` : ''}${skippedCount ? ` · ${skippedCount} 翻篇` : ''})${hitAnnivs.length ? ' · 🎂重要日子' : ''}`;
    if (progressEl) {
      const pct = dayTasks.length ? Math.round((doneCount / dayTasks.length) * 100) : 0;
      progressEl.textContent = dayTasks.length ? `${pct}% 已完成 (${doneCount}/${dayTasks.length}${skippedCount ? `，${skippedCount}项已翻篇` : ''})` : (hitAnnivs.length ? '🎂 今日有重要纪念日' : '暂无待办');
    }

    // 渲染置顶纪念日专属卡片
    if (bannerEl) {
      if (hitAnnivs.length > 0) {
        bannerEl.style.display = 'flex';
        bannerEl.innerHTML = hitAnnivs.map(a => {
          let ageLabel = '';
          if (a.date && a.date.length === 10) {
            const bYear = parseInt(a.date.slice(0, 4));
            if (selYear >= bYear) {
              const diff = selYear - bYear;
              ageLabel = a.type === 'birthday' ? ` · 迎第 ${diff} 岁生日` : ` · 迎第 ${diff} 周年`;
            }
          }
          const emoji = a.type === 'birthday' ? '🎂' : (a.type === 'anniversary' ? '💍' : '🎈');
          const typeName = a.type === 'birthday' ? '生日快乐' : (a.type === 'anniversary' ? '美好纪念日' : '特别节日');
          const lunarNote = a.is_lunar ? '🌙 农历 · ' : '🌞 公历 · ';
          return `
            <div class="anniv-card">
              <div class="anniv-card-left">
                <div class="anniv-icon-box">${emoji}</div>
                <div class="anniv-info">
                  <h4>${escapeHtml(a.title)}${ageLabel} <span style="font-weight:normal;opacity:0.85;font-size:11px;">[${lunarNote}${typeName}]</span></h4>
                  <p>${escapeHtml(a.blessing || '记得送上温暖的祝福与惊喜问候～')}</p>
                </div>
              </div>
              <div class="anniv-card-actions">
                <button type="button" class="anniv-edit-btn" data-action="edit-anniv" data-id="${a.id}" title="编辑此纪念日" style="border:none;background:rgba(0,0,0,0.06);cursor:pointer;padding:4px 8px;border-radius:6px;font-size:12px;font-weight:500;">✏️ 编辑</button>
                ${a.blessing ? `<button type="button" class="anniv-copy-btn" data-action="copy-blessing" data-text="${escapeHtml(a.blessing)}">📋 复制祝福</button>` : ''}
                <button type="button" class="anniv-del-btn" data-action="delete-anniv" data-id="${a.id}" title="删除此纪念日">🗑</button>
              </div>
            </div>
          `;
        }).join('');
      } else {
        bannerEl.style.display = 'none';
        bannerEl.innerHTML = '';
      }
    }

    // 渲染右侧任务清单
    if (dayTasks.length === 0) {
      tasksStream.innerHTML = `
        <div class="day-empty-state">
          <div class="day-empty-icon">${hitAnnivs.length ? '🎂' : icon('i-calendar')}</div>
          <p>${hitAnnivs.length ? '今天是重要日子，尽情庆祝吧！' : '这一天暂无具体日程安排'}</p>
          <small>${hitAnnivs.length ? '可在上方查看祝福备忘，或在左侧添加今日庆祝安排。' : '在左侧表单写下一件具体的事，享受生活的从容与留白。'}</small>
        </div>
      `;
    } else {
      tasksStream.innerHTML = dayTasks.map(r => taskRow(r, true)).join('');
    }

    // 渲染左侧迷你小日历
    if (miniCells && miniTitle) {
      const [curYear, curMonth] = (calState.currentMonth || selDate.slice(0, 7)).split('-').map(Number);
      miniTitle.textContent = `${curYear}年 ${curMonth}月`;

      const firstDay = new Date(curYear, curMonth - 1, 1).getDay();
      const startOffset = (firstDay + 6) % 7;
      const daysInMonth = new Date(curYear, curMonth, 0).getDate();
      const prevMonthDays = new Date(curYear, curMonth - 1, 0).getDate();
      const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7;

      // 任务打点字典（包含普通任务与生日纪念日）
      const dateHasTask = {};
      records.forEach(r => { dateHasTask[r.date] = true; });
      (state.anniversaries || []).forEach(a => {
        const ad = a.date || '';
        const mmdd = ad.length > 5 ? ad.slice(5) : ad;
        dateHasTask[`${curYear}-${mmdd}`] = true;
      });

      let miniHtml = '';
      for (let i = 0; i < totalSlots; i++) {
        let cDate = '', cNum = 0, isOther = false;
        if (i < startOffset) {
          cNum = prevMonthDays - startOffset + 1 + i;
          const pM = curMonth === 1 ? 12 : curMonth - 1;
          const pY = curMonth === 1 ? curYear - 1 : curYear;
          cDate = `${pY}-${String(pM).padStart(2, '0')}-${String(cNum).padStart(2, '0')}`;
          isOther = true;
        } else if (i < startOffset + daysInMonth) {
          cNum = i - startOffset + 1;
          cDate = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(cNum).padStart(2, '0')}`;
        } else {
          cNum = i - (startOffset + daysInMonth) + 1;
          const nM = curMonth === 12 ? 1 : curMonth + 1;
          const nY = curMonth === 12 ? curYear + 1 : curYear;
          cDate = `${nY}-${String(nM).padStart(2, '0')}-${String(cNum).padStart(2, '0')}`;
          isOther = true;
        }

        const isSelected = cDate === selDate;
        const hasDot = !!dateHasTask[cDate];

        miniHtml += `
          <div class="mini-cell ${isOther ? 'other' : ''} ${isSelected ? 'selected' : ''}" data-mini-date="${cDate}">
            <span>${cNum}</span>
            ${hasDot ? '<span class="mini-dot"></span>' : ''}
          </div>
        `;
      }
      miniCells.innerHTML = miniHtml;
    }
  }

  function renderPlanner(){
    renderWorkoutSliderDock();
    const records=sortedRecords('planner'),today=isoDate(),weekEnd=shiftDate(6),filter=state.settings.plannerFilter;
    document.getElementById('plannerToday').textContent=records.filter(r=>r.date===today&&!r.data.done&&r.data.status!=='skipped').length;
    document.getElementById('plannerOverdue').textContent=records.filter(r=>r.date<today&&!r.data.done&&r.data.status!=='skipped').length;
    document.getElementById('plannerWeek').textContent=records.filter(r=>r.date>=today&&r.date<=weekEnd&&!r.data.done&&r.data.status!=='skipped').length;

    // 渲染全月网格日历与单日双栏联动视图
    renderPlannerMonthView(records);
    renderPlannerDayView(records);
    renderAnniversariesList();
    switchCalMode(calState.mode);

    // 智能清单过滤
    document.querySelectorAll('[data-planner-filter]').forEach(b=>b.classList.toggle('active',b.dataset.plannerFilter===filter));
    const filtered=records.filter(r=>filter==='all'||(filter==='today'&&r.date===today)||(filter==='scheduled'&&r.date>=today&&!r.data.done&&r.data.status!=='skipped')||(filter==='done'&&r.data.done)||(filter==='skipped'&&!r.data.done&&r.data.status==='skipped'));
    const groups=groupByDate(filtered);
    document.getElementById('plannerList').innerHTML=Object.keys(groups).length?Object.entries(groups).map(([date,items],i)=>{const pCnt=items.filter(x=>!x.data.done&&x.data.status!=='skipped').length,dCnt=items.filter(x=>x.data.done).length,sCnt=items.filter(x=>!x.data.done&&x.data.status==='skipped').length;return`<details class="date-group" ${i<3?'open':''}><summary><strong>${formatDateHeading(date)}</strong><span>${pCnt} 待办${dCnt?` · ${dCnt} 完成`:''}${sCnt?` · ${sCnt} 翻篇`:''}</span></summary><div class="group-body">${items.map(r=>taskRow(r,true)).join('')}</div></details>`;}).join(''):empty('这个智能清单里暂时没有事项');
  }

  function renderHome(){
    const records=sortedRecords('home'),filter=state.settings.shoppingFilter,month=isoDate().slice(0,7),pending=records.filter(r=>!r.data.bought),bought=records.filter(r=>r.data.bought);
    document.getElementById('homeTotal').textContent=pending.length;document.getElementById('homeBudget').textContent=money(sum(pending,r=>r.data.price));document.getElementById('homeBought').textContent=bought.filter(r=>(r.data.boughtDate||r.date).startsWith(month)).length;
    document.querySelectorAll('[data-shopping-filter]').forEach(b=>b.classList.toggle('active',b.dataset.shoppingFilter===filter));const filtered=records.filter(r=>filter==='all'||(filter==='pending'&&!r.data.bought)||(filter==='bought'&&r.data.bought));
    document.getElementById('homeList').innerHTML=filtered.length?filtered.map(r=>{const name=r.sample?localizedHtml(r.data.name):userHtml(r.data.name),quantity=r.sample?localizedHtml(r.data.quantity||'数量未填'):userHtml(r.data.quantity||t('数量未填')),note=r.data.note?(r.sample?` · ${localizedHtml(r.data.note)}`:` · ${userHtml(r.data.note)}`):'';return`<div class="shopping-row ${r.data.bought?'bought':''}"><button class="check-btn ${r.data.bought?'checked':''}" data-action="toggle-shopping" data-id="${r.id}">${r.data.bought?icon('i-check'):''}</button><span class="shopping-main"><strong>${r.data.priority==='high'?'<i class="urgent-dot"></i>':''}${name}</strong><small>${quantity} · ${localizedHtml(r.data.category||'其他')}${note}</small></span><span class="shopping-price"><strong>${r.data.price?money(r.data.price):t('待定')}</strong><small>${t(r.data.bought?'已买':'预计')}</small></span><button class="delete-btn" data-action="delete" data-id="${r.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></div>`;}).join(''):empty(filter==='pending'?'待买清单已经清空':'这里还没有物品');
  }

  function renderMedia(){
    const year=String(new Date().getFullYear()),items=[...(state.mediaItems||[])].sort((a,b)=>b.date.localeCompare(a.date)),finished=items.filter(item=>item.status==='看完'&&item.date.startsWith(year)),rated=finished.filter(item=>item.rating>0);
    const average=rated.length?sum(rated,item=>item.rating)/rated.length:0,typeCounts={};finished.forEach(item=>typeCounts[item.type]=(typeCounts[item.type]||0)+1);const favorite=Object.entries(typeCounts).sort((a,b)=>b[1]-a[1])[0]?.[0]||'—';
    document.getElementById('mediaYear').textContent=year;document.getElementById('mediaFinished').textContent=`${finished.length} 部`;document.getElementById('mediaAverage').textContent=average?`${average.toFixed(1)} ★`:'—';document.getElementById('mediaFavorite').textContent=favorite;
    const distribution=Array.from({length:5},(_,i)=>rated.filter(item=>item.rating===i+1).length),max=Math.max(1,...distribution);document.getElementById('ratingDistribution').innerHTML=distribution.map((count,i)=>`<div class="rating-bar"><b>${count}</b><span style="--h:${Math.max(4,count/max*72)}px"></span><small>${i+1} 星</small></div>`).join('');
    document.querySelectorAll('[data-media-view]').forEach(button=>button.classList.toggle('active',button.dataset.mediaView===state.settings.mediaView));document.getElementById('mediaStatusFilter').value=state.settings.mediaStatusFilter;document.getElementById('mediaRatingFilter').value=String(state.settings.mediaRatingFilter||0);
    const filtered=items.filter(item=>(state.settings.mediaStatusFilter==='all'||item.status===state.settings.mediaStatusFilter)&&(!Number(state.settings.mediaRatingFilter)||item.rating>=Number(state.settings.mediaRatingFilter)));
    const collection=document.getElementById('mediaCollection');collection.className=state.settings.mediaView==='list'?'media-list':'media-wall';collection.innerHTML=filtered.length?filtered.map(item=>{const name=item.sample?localizedHtml(item.name):userHtml(item.name),plainName=item.sample?translateText(item.name):item.name,review=item.sample?localizedHtml(item.review):userHtml(item.review);
    const statusOptions = ['想看','在看','看完','弃了'].map(st=>`<option value="${st}" ${item.status===st?'selected':''}>${t(st)}</option>`).join('');
    const starsHtml = [1,2,3,4,5].map(st=>`<button type="button" class="star-btn ${item.rating>=st?'active':''}" data-action="set-media-rating" data-id="${item.id}" data-rating="${st}" title="${st} 星">★</button>`).join('');
    return`<article class="media-card"><div class="media-cover">${item.cover?`<img src="${item.cover}" alt="${escapeHtml(plainName)}${t('封面')}">`:`<div class="media-placeholder">${name}</div>`}</div><div class="media-card-body"><h3 title="${escapeHtml(plainName)}" ${item.sample?'':'data-user-content'}>${name}</h3><div class="media-meta"><span class="media-type-tag">${t(item.type)}</span> · <select class="media-status-select" data-action="change-media-status" data-id="${item.id}">${statusOptions}</select><div class="stars-interactive">${starsHtml}</div></div>${item.review?`<p class="media-review">“${review}”</p>`:''}</div><button class="media-delete" data-action="delete-media" data-id="${item.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></article>`;}).join(''):empty('这个筛选条件下还没有作品');
  }

  function renderArchive(){const filter=state.settings.archiveFilter||'all',records=sortedRecords().filter(r=>filter==='all'||r.type===filter),groups=groupByDate(records);document.querySelectorAll('#archiveFilters button').forEach(b=>b.classList.toggle('active',b.dataset.filter===filter));document.getElementById('archiveList').innerHTML=Object.keys(groups).length?Object.entries(groups).map(([date,items],i)=>`<details class="archive-day" ${i<3?'open':''}><summary><strong>${formatDateHeading(date)}</strong><span>${LANG==='en'?`${items.length} entries`:`${items.length} 条记录`}</span></summary><div class="group-body">${items.map(r=>{const meta=TYPE_META[r.type]||TYPE_META.home;return`<div class="archive-record"><span class="type-tag">${t(meta.label)}</span><span><strong>${recordTitleHtml(r)}</strong><small>${recordDetailHtml(r)}</small></span><span>${escapeHtml(valueFor(r))}</span></div>`;}).join('')}</div></details>`).join(''):empty('这个范围还没有记录');}
  function renderBackupStatus(){document.getElementById('clearSamplesBtn').hidden=!state.records.some(r=>r.sample)&&!state.habits.some(h=>h.sample)&&!state.mediaItems.some(item=>item.sample);}
  function renderHabitManageList(){const list=document.getElementById('habitManageList');list.innerHTML=state.habits.length?state.habits.map(h=>{const isBuiltIn=HABIT_DEFS.some(def=>def.key===h.key)||h.sample,hdef=HABIT_DEFS.find(d=>d.key===h.key),unit=h.type==='check'?localizedHtml('次'):hdef?escapeHtml(resolveHabitUnit(hdef)):isBuiltIn?localizedHtml(h.unit):userHtml(h.unit);return`<div class="custom-manage-row"><span><strong>${habitNameHtml(h)}</strong><small>${t(h.type==='check'?'完成 / 未完成':h.type==='counter'?'计数累加':'填写数值')} · ${LANG==='en'?'Target':'目标'} ${h.target} ${unit}</small></span><button type="button" data-action="delete-habit-custom" data-id="${h.id}" aria-label="${t('删除习惯')}">${icon('i-trash')}</button></div>`;}).join(''):empty('还没有习惯');}
  function openHabitSettings(){renderHabitManageList();document.getElementById('habitSettings').hidden=false;setTimeout(()=>document.getElementById('habitSettingsForm').elements.name.focus(),80);}
  function closeHabitSettings(){document.getElementById('habitSettings').hidden=true;}
  function renderPlanManageList(){const list=document.getElementById('planManageList');list.innerHTML=state.settings.weeklyPlan.length?state.settings.weeklyPlan.map(item=>{const isDefault=DEFAULT_PLAN.some(plan=>plan.id===item.id),title=isDefault?(LANG==='en'&&item.titleEn?item.titleEn:localizedHtml(item.title)):userHtml(item.title),note=isDefault?(LANG==='en'&&item.noteEn?item.noteEn:localizedHtml(item.note||'无补充说明')):userHtml(item.note||t('无补充说明'));return`<div class="custom-manage-row"><span><strong>${title}</strong><small>${t(item.group)} · ${note}</small></span><button type="button" data-action="delete-plan" data-id="${item.id}" aria-label="${t('删除计划')}">${icon('i-trash')}</button></div>`;}).join(''):empty('还没有周计划');}
  function openPlanSettings(){renderPlanManageList();document.getElementById('planSettings').hidden=false;setTimeout(()=>document.getElementById('planSettingsForm').elements.title.focus(),80);}
  function closePlanSettings(){document.getElementById('planSettings').hidden=true;}
  function openFitnessProfile(){
    const form=document.getElementById('fitnessProfileForm'),profile=state.settings.fitnessProfile||{};
    const records=sortedRecords('fitness',true).filter(r=>r.data.weight);
    const defaultStart=records[0]?.data.weight||records.at(-1)?.data.weight||70;
    ['height','target','age','sex','activity'].forEach(key=>form.elements[key].value=profile[key]||'');
    form.elements.startWeight.value=profile.startWeight||defaultStart;
    document.getElementById('fitnessProfileSettings').hidden=false;
    setTimeout(()=>form.elements.startWeight.focus(),80);
  }
  function closeFitnessProfile(){document.getElementById('fitnessProfileSettings').hidden=true;}

  function editFitnessRecord(id) {
    const rec = state.records.find(r => r.id === id && r.type === 'fitness');
    if (!rec) return;
    const form = document.getElementById('fitnessForm');
    if (!form) return;
    const editIdInput = document.getElementById('fitnessEditId');
    if (editIdInput) editIdInput.value = rec.id;
    if (form.elements.weight) form.elements.weight.value = (rec.data.weight && Number(rec.data.weight) > 0) ? rec.data.weight : '';
    if (form.elements.bodyFat) form.elements.bodyFat.value = (rec.data.bodyFat !== null && rec.data.bodyFat !== undefined && Number(rec.data.bodyFat) > 0) ? rec.data.bodyFat : '';
    if (form.elements.calories) {
      const editIntake = getFitnessRecordIntake(rec);
      form.elements.calories.value = editIntake > 0 ? editIntake : '';
    }
    if (form.elements.duration) form.elements.duration.value = rec.data.duration || '';
    if (form.elements.date) form.elements.date.value = rec.date;
    if (form.elements.note) form.elements.note.value = rec.data.note || '';

    const cancelBtn = document.getElementById('fitnessCancelEditBtn');
    if (cancelBtn) cancelBtn.style.display = 'block';

    const submitBtn = document.getElementById('fitnessSubmitBtn');
    if (submitBtn) {
      const span = submitBtn.querySelector('span');
      if (span) span.textContent = typeof rec !== 'undefined' ? `💾 保存修改 (${rec.date === isoDate() ? '今日实时' : rec.date})` : '💾 保存修改';
    }

    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      if (form.elements.weight) { form.elements.weight.focus(); form.elements.weight.select?.(); }
    }, 100);
  }

  function cancelFitnessEdit() {
    const form = document.getElementById('fitnessForm');
    if (!form) return;
    const editIdInput = document.getElementById('fitnessEditId');
    if (editIdInput) editIdInput.value = '';
    form.reset();
    const cancelBtn = document.getElementById('fitnessCancelEditBtn');
    if (cancelBtn) cancelBtn.style.display = 'none';
    const submitBtn = document.getElementById('fitnessSubmitBtn');
    if (submitBtn) {
      const span = submitBtn.querySelector('span');
      if (span) span.textContent = '保存今日数据';
    }
    renderFitness();
  }

  function openTaskEdit(id) {
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;
    const modal = document.getElementById('taskEditModal');
    const form = document.getElementById('taskEditForm');
    if (!modal || !form) return;
    
    const d = task.data || {};
    form.dataset.editTaskId = id;
    let startTime = (d.start_time || '').trim();
    let endTime = (d.end_time || '').trim();
    let duration = d.duration || '';
    const rawTime = String(d.time || '').trim();

    if (!startTime && rawTime) {
      const rangeMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})\s*[-~至到]\s*(\d{1,2})[:：.](\d{2})/);
      if (rangeMatch) {
        startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
        endTime = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
      } else {
        const singleMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})/);
        if (singleMatch) startTime = `${singleMatch[1].padStart(2, '0')}:${singleMatch[2]}`;
      }
    }
    if (startTime && endTime && !duration) {
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      if (diff > 0) duration = diff;
    }

    form.elements['title'].value = d.title || '';
    form.elements['date'].value = task.date || isoDate();
    form.elements['startTime'].value = startTime;
    form.elements['endTime'].value = endTime;
    form.elements['duration'].value = duration;
    form.elements['list'].value = d.list || d.category || '生活';
    form.elements['priority'].value = d.priority || 'normal';
    form.elements['remind'].checked = d.remind !== false;
    form.elements['note'].value = d.note || d.detail || '';

    modal.hidden = false;
    setTimeout(() => {
      form.elements['title'].focus();
    }, 80);
  }

  function closeTaskEditModal() {
    const modal = document.getElementById('taskEditModal');
    if (modal) modal.hidden = true;
  }
  window.closeTaskEditModal = closeTaskEditModal;

  function saveTaskEdit(e) {
    if (e && e.preventDefault) e.preventDefault();
    const form = document.getElementById('taskEditForm');
    if (!form) return;
    const id = form.dataset.editTaskId;
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;

    const title = form.elements['title'].value.trim();
    if (!title) {
      toast('请输入待办事项内容');
      return;
    }
    const date = form.elements['date'].value || isoDate();
    const startTime = form.elements['startTime'].value || '';
    let endTime = form.elements['endTime'].value || '';
    let duration = form.elements['duration'].value ? parseInt(form.elements['duration'].value, 10) : null;
    const list = form.elements['list'].value || '生活';
    const priority = form.elements['priority'].value || 'normal';
    const remind = form.elements['remind'].checked;
    const note = form.elements['note'].value.trim();

    // 自动时间推导
    if (startTime && duration && !endTime) {
      const [sh, sm] = startTime.split(':').map(Number);
      const totalMins = sh * 60 + sm + duration;
      const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
      const em = String(totalMins % 60).padStart(2, '0');
      endTime = `${eh}:${em}`;
    } else if (startTime && endTime && !duration) {
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      if (diff > 0) duration = diff;
    }

    const timeDisplay = (startTime && endTime) ? `${startTime}-${endTime}` : startTime;

    // 更新本地内存
    task.date = date;
    task.data.title = title;
    task.data.start_time = startTime;
    task.data.end_time = endTime;
    task.data.duration = duration;
    task.data.time = timeDisplay;
    task.data.list = list;
    task.data.category = list;
    task.data.priority = priority;
    task.data.remind = remind;
    task.data.note = note;
    task.data.detail = note;

    // 远程更新
    if (ONLINE && !LOCAL_ONLY) {
      var props = {};
      props["日期"] = { date: date };
      props["内容"] = { text: title };
      props["清单"] = { select: { name: list } };
      props["时间"] = { text: timeDisplay };
      props["开始时间"] = { text: startTime };
      props["结束时间"] = { text: endTime };
      props["持续时长"] = { number: duration || 0 };
      props["备注"] = { text: note };
      props["优先级"] = { select: { name: priority } };
      props["提醒"] = { checkbox: remind };
      props["状态"] = { text: task.data.done ? "已完成" : "待完成" };
      
      const remoteId = task.remoteId || task.id;
      dbUpdate(DB_PLAN, remoteId, props);
    }

    saveState(true);
    renderAll();
    closeTaskEditModal();
    toast('日程修改已保存');
  }

  function applyBrand(){
    const brand=state.settings.brand||{name:'日常集',avatar:'日',tagline:'生活有迹可循',theme:'plum'},isDefault=brand.name==='日常集'&&brand.avatar==='日'&&brand.tagline==='生活有迹可循';
    const themes={plum:{primary:'#4d3045',soft:'#e8dfe5'},forest:{primary:'#365f53',soft:'#dfe9e4'},clay:{primary:'#8f4f3b',soft:'#f0ddd6'},navy:{primary:'#344b63',soft:'#dde4eb'}};
    const theme=themes[brand.theme]||themes.plum;
    document.documentElement.style.setProperty('--plum',theme.primary);document.documentElement.style.setProperty('--plum-soft',theme.soft);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme.primary);
    const avatar=document.getElementById('brandAvatar'),name=document.getElementById('brandName'),tagline=document.getElementById('brandTagline');[avatar,name,tagline].forEach(element=>element.toggleAttribute('data-user-content',!isDefault));avatar.textContent=isDefault?t('日'):(brand.avatar||'日');name.textContent=isDefault?t('日常集'):(brand.name||'日常集');tagline.textContent=isDefault?t('生活有迹可循'):(brand.tagline||'生活有迹可循');document.title=`${isDefault?t('日常集'):(brand.name||'日常集')} · ${t('生活工作台')}`;
  }
  async function openBrandSettings(){
    const brand=state.settings.brand;
    const form=document.getElementById('brandForm');
    const isDefault=brand.name==='日常集'&&brand.avatar==='日'&&brand.tagline==='生活有迹可循';
    form.elements.name.value=isDefault&&LANG==='en'?'Daily Atlas':brand.name;
    form.elements.avatar.value=isDefault&&LANG==='en'?'D':brand.avatar;
    form.elements.tagline.value=isDefault&&LANG==='en'?'A life you can trace':brand.tagline;
    const radio=form.querySelector(`[name="theme"][value="${brand.theme}"]`);
    if(radio)radio.checked=true;
    updateBrandPreview();
    try {
      const s = await fetch('/api/settings').then(r => r.json());
      if (s && form.elements.push_webhook) {
        form.elements.push_webhook.value = s.push_webhook || '';
      }
    } catch(e) {}
    updateWindowsNotificationUI();
    document.getElementById('brandSettings').hidden=false;
    setTimeout(()=>{localizeSubtree(document.getElementById('brandSettings'));form.elements.name.focus();},80);
  }
  function updateBrandPreview(){const form=document.getElementById('brandForm'),defName=LANG==='en'?'Daily Atlas':'日常集',defAvatar=LANG==='en'?'D':'日',defTagline=LANG==='en'?'A life you can trace':'生活有迹可循',values={name:form.elements.name.value||defName,avatar:form.elements.avatar.value||defAvatar,tagline:form.elements.tagline.value||defTagline},isDefault=(LANG==='en'?values.name==='Daily Atlas'&&values.avatar==='D'&&values.tagline==='A life you can trace':values.name===defName&&values.avatar===defAvatar&&values.tagline===defTagline);[['previewName','name'],['previewAvatar','avatar'],['previewTagline','tagline']].forEach(([id,key])=>{const element=document.getElementById(id);element.toggleAttribute('data-user-content',!isDefault);element.textContent=isDefault?t(values[key]):values[key];});}
  function closeBrandSettings(){document.getElementById('brandSettings').hidden=true;}
  function renderAll(){applyBrand();renderDashboard();renderMoney();renderHabits();renderFitness();renderPlanner();renderHome();renderMedia();renderArchive();renderBackupStatus();}

  function setDateDefaults(){document.querySelectorAll('input[type="date"][name="date"]').forEach(input=>{if(!input.value)input.value=isoDate();});}
  function serializeForm(form){const values={};Array.from(form.elements).forEach(field=>{if(!field.name||field.type==='submit'||(field.type==='radio'&&!field.checked))return;values[field.name]=field.type==='checkbox'?field.checked:field.value;});return values;}
  function restoreDrafts(){document.querySelectorAll('form[data-draft]').forEach(form=>{const draft=state.drafts[form.dataset.draft];if(!draft)return;Object.entries(draft).forEach(([name,value])=>form.querySelectorAll(`[name="${CSS.escape(name)}"]`).forEach(field=>{if(field.type==='radio')field.checked=field.value===value;else if(field.type==='checkbox')field.checked=Boolean(value);else field.value=value;}));});updateMoneyCategories();}
  function clearDraft(form){delete state.drafts[form.dataset.draft];form.reset();setDateDefaults();updateMoneyCategories();saveState();}
  function updateMoneyCategories(){const form=document.getElementById('moneyForm'),flow=form?.querySelector('[name="flow"]:checked')?.value||'expense',select=document.getElementById('moneyCategory');if(!select)return;const current=select.value,categories=flow==='income'?INCOME_CATEGORIES:EXPENSE_CATEGORIES;select.innerHTML=categories.map(c=>`<option ${c===current?'selected':''}>${c}</option>`).join('');}

  function downloadBlob(content,type,name){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function exportExcel(kind){
    if(kind==='money'&&window.FinanceWorkbench){window.FinanceWorkbench.exportCSV();return;}
    let headers=[],rows=[],name=LANG==='en'?'daily-atlas':'日常集';
    if(kind==='money'){headers=LANG==='en'?['Date','Type','Category','Amount','Note']:['日期','类型','分类','金额','备注'];rows=sortedRecords('money').map(r=>[r.date,t(r.data.flow==='income'?'收入':'支出'),t(r.data.category),r.data.amount,r.sample?translateText(r.data.note||''):r.data.note||'']);name=LANG==='en'?'transactions':'记账流水';}
    else{headers=LANG==='en'?['Date','Weight (kg)','Body fat (%)','Intake (kcal)','Burn (kcal)','Steps','Exercise (min)','Note']:['日期','体重(kg)','体脂率(%)','饮食摄入(kcal)','运动消耗(kcal)','步数','运动分钟','备注'];rows=sortedRecords('fitness').map(r=>[r.date,r.data.weight||'',r.data.bodyFat||'',getFitnessRecordIntake(r)||'',r.data.burn_calories||'',r.data.steps||'',r.data.duration||'',r.sample?translateText(r.data.note||''):r.data.note||'']);name=LANG==='en'?'fitness-log':'减脂记录';}
    const html=`<html><head><meta charset="UTF-8"></head><body><table border="1"><tr>${headers.map(h=>`<th>${escapeHtml(h)}</th>`).join('')}</tr>${rows.map(row=>`<tr>${row.map(v=>`<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</table></body></html>`;downloadBlob(html,'application/vnd.ms-excel',`${name}-${isoDate()}.xls`);toast('Excel 已导出');
  }

  function compressCover(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('封面读取失败'));reader.onload=()=>{const image=new Image();image.onerror=()=>reject(new Error('封面格式不支持'));image.onload=()=>{const maxWidth=360,maxHeight=480,ratio=Math.min(maxWidth/image.width,maxHeight/image.height,1),canvas=document.createElement('canvas');canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/jpeg',.72));};image.src=reader.result;};reader.readAsDataURL(file);});}

  function resetMediaCover(){pendingMediaCover='';const input=document.getElementById('mediaCoverInput'),preview=document.getElementById('mediaCoverPreview');input.value='';input.closest('.cover-upload').classList.remove('has-cover');preview.style.backgroundImage='';}

  function bindForms(){
    document.querySelectorAll('form[data-draft]').forEach(form=>form.addEventListener('input',()=>{state.drafts[form.dataset.draft]=serializeForm(form);const saved=saveState(true);const status=document.querySelector(`[data-draft-for="${form.dataset.draft}"]`);if(status){status.textContent=saved?'草稿已保存':'草稿保存失败';if(saved)setTimeout(()=>status.textContent='草稿自动保存',900);}}));
    document.getElementById('moneyForm').addEventListener('change',e=>{if(e.target.name==='flow')updateMoneyCategories();});
    document.getElementById('moneyForm').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));if(!(Number(data.amount)>0))return toast('请输入有效金额');if(addRecord('money',data.date,{flow:data.flow,amount:Number(data.amount),category:data.category,note:data.note.trim()}))clearDraft(e.currentTarget);});
    const plannerRepeatSelect = document.getElementById('plannerRepeatSelect');
    const fieldPlannerEndDate = document.getElementById('fieldPlannerEndDate');
    const plannerRepeatPresets = document.getElementById('plannerRepeatPresets');
    const plannerStartDateInput = document.getElementById('plannerStartDate');
    const plannerEndDateInput = document.getElementById('plannerEndDate');

    let plannerRequestId = null, plannerSaveBusy = false;
    const plannerForm = document.getElementById('plannerForm');
    function plannerFormTask() {
      const value = Object.fromEntries(new FormData(plannerForm));
      return { title: value.title, date: value.date || isoDate(), start_date: value.date || isoDate(), end_date: value.repeat === 'none' ? '' : value.endDate,
        repeat_type: value.repeat, start_time: value.time || '', end_time: value.endTime || '', duration: value.durationSelect || null,
        list: value.list, priority: value.priority, note: value.note, remind: value.remind === '1' };
    }
    function updatePlannerPreview() {
      const preview = document.getElementById('plannerRepeatPreview');
      try { preview.textContent = PlannerRecurrence.describe(PlannerRecurrence.expand(plannerFormTask())); preview.style.color = ''; }
      catch (error) { preview.textContent = error.message; preview.style.color = '#a94c35'; }
    }
    function updatePlannerRepeatUI() {
      if (!plannerRepeatSelect || !fieldPlannerEndDate) return;
      const val = plannerRepeatSelect.value;
      const isRepeat = val !== 'none';
      fieldPlannerEndDate.style.display = isRepeat ? 'flex' : 'none';
      if (plannerRepeatPresets) plannerRepeatPresets.style.display = isRepeat ? 'flex' : 'none';
      plannerEndDateInput.required = isRepeat;

      const sDate = plannerStartDateInput ? (plannerStartDateInput.value || isoDate()) : isoDate();
      if (val === 'whole_month') {
        const range = PlannerRecurrence.presetRange('selected_month', sDate);
        plannerStartDateInput.value = range.start; plannerEndDateInput.value = range.end;
      } else if (isRepeat && plannerEndDateInput && !plannerEndDateInput.value) {
        plannerEndDateInput.value = PlannerRecurrence.futureRange(sDate, 'days', 30).end;
      }
      updatePlannerPreview();
    }

    if (plannerRepeatSelect) {
      plannerRepeatSelect.addEventListener('change', updatePlannerRepeatUI);
    }

    for (const [id, key] of Object.entries({ presetMonthThis:'this_month', presetMonthNext:'next_month', preset7Days:'7days', preset30Days:'30days', presetRollingMonth:'month', presetRollingYear:'year' })) {
      document.getElementById(id)?.addEventListener('click', () => {
        const range = PlannerRecurrence.presetRange(key, plannerStartDateInput.value || isoDate());
        if (['none','whole_month','custom_range'].includes(plannerRepeatSelect.value)) plannerRepeatSelect.value = 'daily';
        plannerStartDateInput.value = range.start; plannerEndDateInput.value = range.end; plannerRequestId = null; updatePlannerRepeatUI();
      });
    }
    plannerForm.addEventListener('input', () => { plannerRequestId = null; updatePlannerPreview(); });
    plannerForm.addEventListener('change', () => { plannerRequestId = null; updatePlannerRepeatUI(); });
    updatePlannerRepeatUI();

    plannerForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (plannerSaveBusy) return;
      const status = document.getElementById('plannerSaveStatus'), button = plannerForm.querySelector('button[type="submit"]');
      try {
        const preview = PlannerRecurrence.expand(plannerFormTask());
        plannerRequestId ||= crypto.randomUUID(); plannerSaveBusy = true; button.disabled = true; status.textContent = '正在整批保存日程…';
        const response = await fetch('/api/planner/series', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ task:preview.task, request_id:plannerRequestId }) });
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.tasks)) throw new Error(result.error || '日程保存失败');
        applyPlannerRows(result.tasks); saveState(); renderAll(); clearDraft(plannerForm);
        plannerRequestId = null; updatePlannerRepeatUI();
        status.textContent = `已保存 ${result.tasks.length} 次 · ${PlannerRecurrence.describe(preview)}`; toast(`已保存 ${result.tasks.length} 次日程`);
      } catch (error) { status.textContent = `未保存，已保留输入：${error.message}`; toast(error.message); }
      finally { plannerSaveBusy = false; button.disabled = false; }
    });

    // 标签切换：普通待办 ↔ 生日纪念日
    const btnTabTask = document.getElementById('btnPlannerTabTask');
    const btnTabAnniv = document.getElementById('btnPlannerTabAnniv');
    const pForm = document.getElementById('plannerForm');
    const aForm = document.getElementById('anniversaryForm');

    if (btnTabTask && btnTabAnniv && pForm && aForm) {
      btnTabTask.addEventListener('click', () => {
        btnTabTask.classList.add('active');
        btnTabAnniv.classList.remove('active');
        pForm.style.display = 'block';
        aForm.style.display = 'none';
      });

      btnTabAnniv.addEventListener('click', () => {
        btnTabAnniv.classList.add('active');
        btnTabTask.classList.remove('active');
        pForm.style.display = 'none';
        aForm.style.display = 'block';
        if (calState.selectedDate && aForm.elements.date) {
          aForm.elements.date.value = calState.selectedDate;
        }
      });
    }

    // 农历模式与日历交互辅助函数
    window.setAnnivCalendarMode = function(mode) {
      const isLunar = mode === 'lunar';
      const btnSolar = document.getElementById('btnAnnivCalSolar');
      const btnLunar = document.getElementById('btnAnnivCalLunar');
      const solarFields = document.getElementById('annivSolarFields');
      const lunarFields = document.getElementById('annivLunarFields');
      const isLunarInput = document.getElementById('annivIsLunar');

      if (btnSolar) btnSolar.classList.toggle('active', !isLunar);
      if (btnLunar) btnLunar.classList.toggle('active', isLunar);
      if (isLunarInput) isLunarInput.value = isLunar ? '1' : '0';
      if (solarFields) solarFields.style.display = isLunar ? 'none' : 'block';
      if (lunarFields) lunarFields.style.display = isLunar ? 'block' : 'none';

      if (isLunar) {
        updateAnnivLunarPreview();
      }
    };

    window.updateAnnivLunarPreview = function() {
      const preview = document.getElementById('annivLunarPreview');
      if (!preview || !window.LunarCalendar) return;
      const yVal = document.getElementById('annivLunarYear')?.value;
      const mVal = parseInt(document.getElementById('annivLunarMonth')?.value || 1);
      const dVal = parseInt(document.getElementById('annivLunarDay')?.value || 1);
      const isLeap = document.getElementById('annivIsLeap')?.checked;
      const tVal = document.getElementById('annivLunarType')?.value || 'birthday';

      const pad = n => String(n).padStart(2, '0');
      const dateStr = yVal ? `${yVal}-${pad(mVal)}-${pad(dVal)}` : `${pad(mVal)}-${pad(dVal)}`;
      const dummy = {
        date: dateStr,
        is_lunar: 1,
        lunar_month: mVal,
        lunar_day: dVal,
        is_leap: isLeap ? 1 : 0,
        type: tVal
      };

      const occ = window.LunarCalendar.getNextOccurrence(dummy);
      if (occ) {
        const countTxt = occ.countLabel ? ` · <strong>${occ.countLabel}</strong>` : '';
        preview.innerHTML = `✨ 下一次到期：<strong>${occ.nextDate}</strong> (还有 <strong>${occ.diffDays}</strong> 天)${countTxt}`;
      } else {
        preview.textContent = '✨ 农历日期已就绪';
      }
    };

    // 初始化农历日期下拉列表 (初一到三十)
    const lunarDaySelect = document.getElementById('annivLunarDay');
    if (lunarDaySelect && window.LunarCalendar) {
      let optHtml = '';
      for (let i = 1; i <= 30; i++) {
        const name = window.LunarCalendar.lunarDayNames[i] || `${i}日`;
        optHtml += `<option value="${i}">${name}</option>`;
      }
      lunarDaySelect.innerHTML = optHtml;
    }

    // 绑定公历/农历切换按钮
    const btnAnnivSolar = document.getElementById('btnAnnivCalSolar');
    const btnAnnivLunar = document.getElementById('btnAnnivCalLunar');
    if (btnAnnivSolar) btnAnnivSolar.addEventListener('click', () => setAnnivCalendarMode('solar'));
    if (btnAnnivLunar) btnAnnivLunar.addEventListener('click', () => setAnnivCalendarMode('lunar'));

    // 农历输入变化时实时刷新今年公历预览
    ['annivLunarYear', 'annivLunarMonth', 'annivLunarDay', 'annivIsLeap', 'annivLunarType'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', updateAnnivLunarPreview);
        el.addEventListener('input', updateAnnivLunarPreview);
      }
    });

    if (aForm) {
      aForm.addEventListener('submit', e => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget));
        const editId = data.anniv_id;
        const isLunar = Number(data.is_lunar) === 1;

        let finalDate = '';
        let finalType = 'birthday';
        let lMonth = 0;
        let lDay = 0;
        let isLeap = 0;

        const pad = n => String(n).padStart(2, '0');

        if (isLunar) {
          finalType = data.lunar_type || 'birthday';
          lMonth = parseInt(data.lunar_month || 1);
          lDay = parseInt(data.lunar_day || 1);
          isLeap = data.is_leap ? 1 : 0;
          const y = data.lunar_year ? data.lunar_year.trim() : '';
          finalDate = y ? `${y}-${pad(lMonth)}-${pad(lDay)}` : `${pad(lMonth)}-${pad(lDay)}`;
        } else {
          finalDate = data.date || '';
          finalType = data.type || 'birthday';
        }

        if (editId) {
          updateAnniversary(editId, data.title, finalDate, finalType, data.remind_days, data.blessing, isLunar ? 1 : 0, lMonth, lDay, isLeap);
        } else {
          addAnniversary(data.title, finalDate, finalType, data.remind_days, data.blessing, isLunar ? 1 : 0, lMonth, lDay, isLeap);
        }

        e.currentTarget.reset();
        setAnnivCalendarMode('solar');
        const annivEditId = document.getElementById('annivEditId');
        if (annivEditId) annivEditId.value = '';
        const submitBtn = document.getElementById('annivSubmitBtn');
        if (submitBtn) {
          const span = submitBtn.querySelector('span');
          if (span) span.textContent = '🎂 保存重要日子';
        }
        const cancelBtn = document.getElementById('annivCancelEditBtn');
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (aForm.elements.date && calState.selectedDate) aForm.elements.date.value = calState.selectedDate;
      });

      const cancelBtn = document.getElementById('annivCancelEditBtn');
      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          aForm.reset();
          setAnnivCalendarMode('solar');
          const annivEditId = document.getElementById('annivEditId');
          if (annivEditId) annivEditId.value = '';
          const submitBtn = document.getElementById('annivSubmitBtn');
          if (submitBtn) {
            const span = submitBtn.querySelector('span');
            if (span) span.textContent = '🎂 保存重要日子';
          }
          cancelBtn.style.display = 'none';
          if (aForm.elements.date && calState.selectedDate) aForm.elements.date.value = calState.selectedDate;
        });
      }
    }
    document.getElementById('homeForm').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));if(addRecord('home',isoDate(),{name:data.name.trim(),quantity:data.quantity.trim(),category:data.category,price:Number(data.price||0),priority:data.priority,note:data.note.trim(),bought:false}))clearDraft(e.currentTarget);});
    const coverInput = document.getElementById('mediaCoverInput');
    const coverUpload = coverInput.closest('.cover-upload');
    coverUpload.addEventListener('dragover', e => { e.preventDefault(); coverUpload.classList.add('drag-over'); });
    coverUpload.addEventListener('dragleave', e => { e.preventDefault(); coverUpload.classList.remove('drag-over'); });
    coverUpload.addEventListener('drop', e => {
      e.preventDefault();
      coverUpload.classList.remove('drag-over');
      if(e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        coverInput.files = e.dataTransfer.files;
        coverInput.dispatchEvent(new Event('change'));
      }
    });
    coverInput.addEventListener('change',async e=>{const[file]=e.target.files;if(!file)return;if(file.size>12*1024*1024){toast('封面图片不能超过 12MB');e.target.value='';return;}try{pendingMediaCover=await compressCover(file);const preview=document.getElementById('mediaCoverPreview');preview.style.backgroundImage=`url(${pendingMediaCover})`;preview.closest('.cover-upload').classList.add('has-cover');toast('封面已保存');}catch(error){toast(error.message);resetMediaCover();}});
    document.getElementById('mediaForm').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));var newItem={id:uid(),name:data.name.trim(),type:data.type,status:data.status,rating:Number(data.rating||0),review:data.review.trim(),date:data.date,cover:pendingMediaCover,sample:false};state.mediaItems.push(newItem);pushMedia(newItem);state.settings.recordsSinceExport=Number(state.settings.recordsSinceExport||0)+1;const saved=saveState(true);renderAll();if(saved){clearDraft(e.currentTarget);resetMediaCover();toast('已加入书影音清单');}});
    document.getElementById('habitTypeSelect').addEventListener('change',e=>{const form=document.getElementById('habitSettingsForm'),isCheck=e.target.value==='check';form.elements.target.value=isCheck?'1':form.elements.target.value;form.elements.unit.value=isCheck?'次':form.elements.unit.value;document.getElementById('habitTargetFields').classList.toggle('is-check',isCheck);});
    document.getElementById('habitSettingsForm').addEventListener('submit',e=>{
      e.preventDefault();
      const data=Object.fromEntries(new FormData(e.currentTarget)),isCheck=data.type==='check';
      const newHabit = {id:uid(),key:`custom-${uid()}`,name:data.name.trim(),type:data.type,target:isCheck?1:Math.max(.1,Number(data.target||1)),unit:isCheck?'次':data.unit.trim()||'次',tone:data.tone,entries:{},sample:false};
      state.habits.push(newHabit);
      if(ONLINE && !LOCAL_ONLY){
        fetch('/api/habits', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            id: newHabit.id,
            name: newHabit.name,
            mode: newHabit.type === 'check' ? 'boolean' : (newHabit.type === 'counter' ? 'counter' : 'number'),
            target: newHabit.target,
            unit: newHabit.unit,
            icon: newHabit.tone || 'sage',
            order_idx: state.habits.length
          })
        }).catch(()=>{});
      }
      const saved=saveState();renderAll();renderHabitManageList();
      if(saved){e.currentTarget.reset();document.getElementById('habitTypeSelect').dispatchEvent(new Event('change'));toast('新习惯已加入');}
    });
    document.getElementById('planSettingsForm').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));state.settings.weeklyPlan.push({id:uid(),group:data.group,title:data.title.trim(),note:data.note.trim()||'按自己的节奏完成',done:false});const saved=saveState();renderFitness();renderPlanManageList();if(saved){e.currentTarget.reset();toast('新计划已加入');}});
    document.getElementById('fitnessProfileForm').addEventListener('submit',e=>{
      e.preventDefault();
      const data=Object.fromEntries(new FormData(e.currentTarget));
      state.settings.fitnessProfile={
        ...state.settings.fitnessProfile,
        height:Number(data.height),
        startWeight:Number(data.startWeight),
        target:Number(data.target),
        age:Number(data.age),
        sex:data.sex,
        activity:Number(data.activity)
      };
      const saved=saveState();
      renderFitness();
      closeFitnessProfile();
      if(saved)toast('目标设置已更新');
    });

    const fitnessForm = document.getElementById('fitnessForm');
    if (fitnessForm) {
      fitnessForm.addEventListener('submit', e => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(fitnessForm));
        const editId = document.getElementById('fitnessEditId')?.value;
        const weight = Number(data.weight);
        if (!(weight > 0)) return toast('请输入有效体重');
        const bodyFat = (data.bodyFat !== '' && data.bodyFat !== undefined && data.bodyFat !== null) ? Number(data.bodyFat) : null;
        const calories = Number(data.calories || 0);
        const duration = Number(data.duration || 0);
        const date = data.date || isoDate();
        const note = (data.note || '').trim();

        let targetRecord = null;
        if (editId) {
          targetRecord = state.records.find(r => r.id === editId && r.type === 'fitness');
        } else {
          // 实时修改今日体重：优先选当天的核心（含体重/餐食）记录就地更新，不产生重复条目
          targetRecord = pickCanonicalDayFitnessRecord(date);
        }

        if (targetRecord) {
          targetRecord.date = date;
          targetRecord.data = targetRecord.data || {};
          targetRecord.data.weight = weight;
          targetRecord.data.bodyFat = bodyFat;
          targetRecord.data.duration = duration;
          targetRecord.data.note = note;
          const existingMeals = parseMealsArray(targetRecord.data.meals);
          if (calories > 0) {
            targetRecord.data.intake_calories = calories;
            if (!/\[习惯打卡\]/.test(String(targetRecord.data.note || ''))) {
              targetRecord.data.calories = calories;
            }
            if (!existingMeals.length) {
              targetRecord.data.meals = [{
                id: 'manual-' + date,
                manual: true,
                name: (note && !/Apple Health|习惯打卡|专项运动/.test(note)) ? note : '饮食摄入餐',
                mealType: getMealTypeByHour(),
                time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
                calories: calories,
                macros: { protein: 0, carbs: 0, fat: 0 },
                items: []
              }];
            } else if (existingMeals.length === 1 && existingMeals[0].manual) {
              existingMeals[0].calories = calories;
              if (note && !/Apple Health|习惯打卡|专项运动/.test(note)) existingMeals[0].name = note;
              targetRecord.data.meals = existingMeals;
            }
          } else if (editId && !existingMeals.length) {
            targetRecord.data.intake_calories = 0;
            if (!(Number(targetRecord.data.burn_calories) > 0)) targetRecord.data.calories = 0;
          }
          updateRemoteFitness(targetRecord);
          saveState();
          renderAll();
          toast(editId ? '身体记录已修改' : '今日身体与饮食已更新');
        } else {
          const initialMeals = calories > 0 ? [{
            id: 'manual-' + date,
            manual: true,
            name: (note && !/Apple Health|习惯打卡|专项运动/.test(note)) ? note : '饮食摄入餐',
            mealType: getMealTypeByHour(),
            time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
            calories: calories,
            macros: { protein: 0, carbs: 0, fat: 0 },
            items: []
          }] : [];
          addRecord('fitness', date, {
            weight,
            bodyFat,
            calories,
            intake_calories: calories,
            burn_calories: 0,
            steps: 0,
            duration,
            meals: initialMeals,
            note
          });
        }

        if (duration >= 30 || /篮球|羽毛球|有氧|胸|背|腿|跑|球|健身|训练/.test(note)) {
          const exHabit = state.habits.find(h => h.key === 'exercise' || (h.name && h.name.includes('运动')));
          if (exHabit) {
            if (!exHabit.entries) exHabit.entries = {};
            exHabit.entries[date] = 1;
            pushHabit(exHabit, date);
          }
          const pendingWorkout = state.records.find(r => r.type === 'planner' && r.date === date && !r.data.done && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
          if (pendingWorkout) {
            pendingWorkout.data.done = true;
            pendingWorkout.data.status = 'done';
            updateRemotePlan(pendingWorkout);
          }
        }
        cancelFitnessEdit();
      });
    }

    const fitnessCancelBtn = document.getElementById('fitnessCancelEditBtn');
    if (fitnessCancelBtn) {
      fitnessCancelBtn.addEventListener('click', cancelFitnessEdit);
    }

    function getMealTypeByHour() {
      const h = new Date().getHours();
      if (h >= 5 && h < 10) return '早餐';
      if (h >= 10 && h < 14) return '午餐';
      if (h >= 14 && h < 17) return '下午加餐';
      if (h >= 17 && h < 21) return '晚餐';
      return '夜间加餐';
    }

    function handleMealScanResult(res) {
      if (!res) return;
      const today = isoDate();
      let todayRec = pickCanonicalDayFitnessRecord(today);
      if (!todayRec) {
        const recId = 'fit_' + today;
        todayRec = {
          id: recId,
          remoteId: recId,
          type: 'fitness',
          date: today,
          createdAt: Date.now(),
          sample: false,
          data: {
            weight: getLatestValidWeight(),
            bodyFat: null,
            calories: 0,
            intake_calories: 0,
            burn_calories: 0,
            steps: 0,
            duration: 0,
            meals: [],
            note: ''
          }
        };
        state.records.push(todayRec);
      }
      todayRec.data = todayRec.data || {};
      todayRec.data.meals = parseMealsArray(todayRec.data.meals).filter(m => !m.manual);

      const newMeal = {
        id: uid(),
        name: res.summary || '健康餐食',
        mealType: getMealTypeByHour(),
        time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        calories: Number(res.total_calories || 0),
        macros: res.macros || { protein: 0, carbs: 0, fat: 0 },
        items: Array.isArray(res.items) ? res.items : [],
        advice: res.advice || ''
      };

      todayRec.data.meals.push(newMeal);
      todayRec.data.intake_calories = sum(todayRec.data.meals, m => m.calories);
      if (!/\[习惯打卡\]/.test(String(todayRec.data.note || ''))) {
        todayRec.data.calories = todayRec.data.intake_calories;
      }

      const fForm = document.getElementById('fitnessForm');
      if (fForm && fForm.elements.calories) {
        fForm.elements.calories.value = todayRec.data.intake_calories;
      }

      saveState();
      updateRemoteFitness(todayRec);
      renderFitness();
      toast(`🥗 已将「${newMeal.name}」(${newMeal.calories} kcal) 成功记入今日饮食清单！`);
    }
    window.handleMealScanResult = handleMealScanResult;

    const btnCalorieScanner = document.getElementById('btnOpenCalorieScanner');
    if (btnCalorieScanner) {
      btnCalorieScanner.addEventListener('click', () => {
        if (typeof window.openCalorieScanner === 'function') {
          window.openCalorieScanner(handleMealScanResult);
        }
      });
    }

    const btnDualAddMeal = document.getElementById('btnDualAddMeal');
    if (btnDualAddMeal) {
      btnDualAddMeal.addEventListener('click', () => {
        if (typeof window.openCalorieScanner === 'function') {
          window.openCalorieScanner(handleMealScanResult);
        }
      });
    }

    document.addEventListener('click', e => {
      const delBtn = e.target.closest('[data-action="delete-meal"]');
      if (!delBtn) return;
      const mealId = delBtn.dataset.mealId;
      const today = isoDate();
      const todayRec = state.records.find(r => r.type === 'fitness' && r.date === today && Array.isArray(r.data?.meals) && r.data.meals.some(m => m.id === mealId));
      if (todayRec && todayRec.data && Array.isArray(todayRec.data.meals)) {
        const meal = todayRec.data.meals.find(m => m.id === mealId);
        if (!meal) return;
        if (!confirm(`确定删除「${meal.name || '这餐'}」吗？已为您移入数据回收站，可随时找回。`)) return;

        state.trash = state.trash || [];
        state.trash.unshift({
          id: meal.id,
          title: `餐食：${meal.name || '餐食'} (${meal.calories || 0} kcal)`,
          name: meal.name,
          type: 'meal',
          mealData: JSON.parse(JSON.stringify(meal)),
          recordDate: today,
          recordId: todayRec.id,
          _table: 'fitness_logs',
          _typeName: '餐食记录',
          _typeKey: 'fitness',
          _icon: '🥗',
          deleted_at: new Date().toISOString()
        });

        todayRec.data.meals = todayRec.data.meals.filter(m => m.id !== mealId);
        todayRec.data.intake_calories = sum(todayRec.data.meals, m => m.calories);
        if (!/\[习惯打卡\]/.test(String(todayRec.data.note || ''))) {
          todayRec.data.calories = todayRec.data.intake_calories;
        }
        const fForm = document.getElementById('fitnessForm');
        if (fForm && fForm.elements.calories) {
          fForm.elements.calories.value = todayRec.data.intake_calories || '';
        }
        saveState();
        updateRemoteFitness(todayRec);
        renderFitness();
        toast('已移入数据回收站，随时可找回');
      }
    });

    const taskEditForm = document.getElementById('taskEditForm');
    if (taskEditForm) {
      taskEditForm.addEventListener('submit', saveTaskEdit);
      const sInput = taskEditForm.elements['startTime'];
      const eInput = taskEditForm.elements['endTime'];
      const dInput = taskEditForm.elements['duration'];

      function syncEditTimes(source) {
        const sVal = sInput ? sInput.value : '';
        const eVal = eInput ? eInput.value : '';
        const dVal = dInput && dInput.value ? parseInt(dInput.value, 10) : null;

        if (source === 'duration' && sVal && dVal) {
          const [sh, sm] = sVal.split(':').map(Number);
          const totalMins = sh * 60 + sm + dVal;
          const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
          const em = String(totalMins % 60).padStart(2, '0');
          if (eInput) eInput.value = `${eh}:${em}`;
        } else if ((source === 'end' || source === 'start') && sVal && eVal) {
          const [sh, sm] = sVal.split(':').map(Number);
          const [eh, em] = eVal.split(':').map(Number);
          const diff = (eh * 60 + em) - (sh * 60 + sm);
          if (diff > 0 && dInput) dInput.value = diff;
        } else if (source === 'start' && sVal && dVal && !eVal) {
          const [sh, sm] = sVal.split(':').map(Number);
          const totalMins = sh * 60 + sm + dVal;
          const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
          const em = String(totalMins % 60).padStart(2, '0');
          if (eInput) eInput.value = `${eh}:${em}`;
        }
      }

      if (sInput) sInput.addEventListener('change', () => syncEditTimes('start'));
      if (eInput) eInput.addEventListener('change', () => syncEditTimes('end'));
      if (dInput) dInput.addEventListener('input', () => syncEditTimes('duration'));
    }
  }

  function updateHabit(id,operation,value){
    const h=state.habits.find(x=>x.id===id);
    if(!h)return;
    const today=isoDate(),current=Number(h.entries[today]||0);
    if(operation==='plus')h.entries[today]=current+1;
    if(operation==='minus')h.entries[today]=Math.max(0,current-1);
    if(operation==='toggle')h.entries[today]=habitDone(h)?0:1;
    if(operation==='quick')h.entries[today]=habitDone(h)?0:Number(h.target||1);
    if(operation==='number')h.entries[today]=clamp(Number(value||0),0,9999);
    pushHabit(h,today);
    const justDone=habitDone(h);

    // 习惯联动日程与健身：如果运动习惯打卡完成，同步完成今日待办专项运动
    if (justDone && (h.key === 'exercise' || (h.name && h.name.includes('运动')))) {
      const pendingWorkout = state.records.find(r => r.type === 'planner' && r.date === today && !r.data.done && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
      if (pendingWorkout) {
        pendingWorkout.data.done = true;
        pendingWorkout.data.status = 'done';
        updateRemotePlan(pendingWorkout);
      }
      let fRec = pickCanonicalDayFitnessRecord(today);
      if (fRec) {
        let changed = false;
        if (!(Number(fRec.data.duration) >= 90)) {
          fRec.data.duration = Math.max(Number(fRec.data.duration) || 0, 90);
          changed = true;
        }
        const curNote = String(fRec.data.note || '');
        if (!pendingWorkout && !curNote.includes('[习惯打卡]') && !(Number(fRec.data.calories) > 0) && !(Number(fRec.data.intake_calories) > 0)) {
          fRec.data.calories = 500;
          changed = true;
        }
        if (!curNote.includes('[习惯打卡]')) {
          fRec.data.note = curNote ? `${curNote}\n[习惯打卡] 专项运动达标` : '[习惯打卡] 专项运动达标';
          changed = true;
        }
        if (changed) updateRemoteFitness(fRec);
      } else {
        addRecord('fitness', today, {
          weight: getLatestValidWeight(),
          bodyFat: null,
          calories: pendingWorkout ? 0 : 500,
          burn_calories: 0,
          intake_calories: 0,
          steps: 0,
          meals: [],
          duration: 90,
          note: '[习惯打卡] 专项运动达标'
        });
      }
    }

    const saved=saveState();
    renderAll();
    if(saved&&justDone){
      celebrate();
      const name=HABIT_DEFS.some(def=>def.key===h.key)||h.sample?translateText(h.name):h.name;
      toast(LANG==='en'?`${name} completed — nicely done`:`${h.name}，完成得漂亮`);
    }
  }
  function toggleTask(id){
    const task=state.records.find(r=>r.id===id&&r.type==='planner');
    if(!task) return;
    task.data.done = !task.data.done;
    task.data.status = task.data.done ? 'done' : 'pending';
    if (task.data.done) { task.data.skip_reason = ''; task.data.skip_type = ''; }
    updateRemotePlan(task);

    let linkedNotice = '';
    const taskDate = task.date || isoDate();
    const title = (task.data.title || '').trim();

    if (task.data.done) {
      // 1. 联动习惯：“一次完成，多处更新”
      const habitRules = [
        { regex: /跑|步|有氧|慢跑|单车|骑行|马拉松/, key: 'exercise', nameMatch: ['运动', '跑步', '健身'] },
        { regex: /健身|训练|拉伸|运动|核心|深蹲|卧推|杠铃|哑铃|瑜伽|打球|羽毛球|篮球|游泳/, key: 'exercise', nameMatch: ['运动', '健身', '训练'] },
        { regex: /读|书|阅读|文献|小说|考研|备考/, key: 'reading', nameMatch: ['阅读', '读书'] },
        { regex: /喝水|饮水|补水|水杯/, key: 'water', nameMatch: ['水'] },
        { regex: /早起|晨起|晨光/, key: 'wake', nameMatch: ['早起'] },
        { regex: /记账|复盘|对账|理财/, key: 'money_log', nameMatch: ['记账', '复盘'] },
        { regex: /冥想|呼吸|正念|静坐|禅修/, key: 'mindful', nameMatch: ['冥想', '正念'] }
      ];

      let matchedHabit = null;
      for (const rule of habitRules) {
        if (rule.regex.test(title)) {
          matchedHabit = state.habits.find(h => h.key === rule.key || rule.nameMatch.some(nm => (h.name || '').includes(nm)));
          if (matchedHabit) break;
        }
      }
      if (!matchedHabit) {
        matchedHabit = state.habits.find(h => (h.name && title.includes(h.name)) || (title && (h.name || '').includes(title)));
      }

      if (matchedHabit) {
        if (!matchedHabit.entries) matchedHabit.entries = {};
        const curVal = Number(matchedHabit.entries[taskDate] || 0);
        let addVal = 1;
        if (matchedHabit.type === 'number' && task.data.duration) {
          addVal = task.data.duration;
        } else if (matchedHabit.type === 'counter') {
          addVal = 1;
        } else {
          addVal = Number(matchedHabit.target || 1);
        }
        matchedHabit.entries[taskDate] = Math.max(curVal, addVal);
        pushHabit(matchedHabit, taskDate);
        linkedNotice += `，已同步完成习惯【${matchedHabit.name}】`;
      }

      // 2. 联动健身周计划 (weeklyPlan)
      if (Array.isArray(state.settings.weeklyPlan) && /跑|运动|健身|训练|拉伸|骑行|球/.test(title)) {
        const wp = state.settings.weeklyPlan.find(p => p.group === '运动' && !p.done);
        if (wp) {
          wp.done = true;
          linkedNotice += `，周计划【${wp.title}】已达标`;
        }
      }

      // 3. 联动减脂健身 (fitness_logs): 增加 90 分钟运动时长与消耗卡路里
      const isWorkout = task.data.category === 'workout' || WORKOUT_PRESETS.some(p => title.includes(p.name)) || /跑|运动|健身|训练|篮球|羽毛球|有氧|胸|背|腿/.test(title);
      if (isWorkout) {
        const durToAdd = Number(task.data.duration || 90);
        const calToAdd = Number(task.data.calories || (WORKOUT_PRESETS.find(p => title.includes(p.name))?.calories || 500));
        let fRec = pickCanonicalDayFitnessRecord(taskDate);
        if (fRec) {
          fRec.data.duration = (Number(fRec.data.duration) || 0) + durToAdd;
          if (!(Number(fRec.data.intake_calories) > 0)) {
            fRec.data.calories = (Number(fRec.data.calories) || 0) + calToAdd;
          }
          const woTag = `[完成] ${title}`;
          if (!fRec.data.note) fRec.data.note = woTag;
          else if (!fRec.data.note.includes(woTag)) fRec.data.note += ` · ${woTag}`;
          updateRemoteFitness(fRec);
        } else {
          addRecord('fitness', taskDate, {
            weight: getLatestValidWeight(),
            bodyFat: null,
            calories: calToAdd,
            burn_calories: 0,
            intake_calories: 0,
            steps: 0,
            meals: [],
            duration: durToAdd,
            note: `[完成] ${title}`
          });
        }
        linkedNotice += `，健身运动时长 +${durToAdd}m (消耗 ${calToAdd}kcal)`;
      }
    } else {
      // 取消完成时的反向联动
      const isWorkout = task.data.category === 'workout' || WORKOUT_PRESETS.some(p => title.includes(p.name)) || /跑|运动|健身|训练|篮球|羽毛球|有氧|胸|背|腿/.test(title);
      if (isWorkout) {
        const durToSub = Number(task.data.duration || 90);
        const calToSub = Number(task.data.calories || 500);
        let fRec = pickCanonicalDayFitnessRecord(taskDate);
        if (fRec) {
          fRec.data.duration = Math.max(0, (Number(fRec.data.duration) || 0) - durToSub);
          if (!(Number(fRec.data.intake_calories) > 0)) {
            fRec.data.calories = Math.max(0, (Number(fRec.data.calories) || 0) - calToSub);
          }
          if (fRec.data.note) {
            fRec.data.note = fRec.data.note.replace(` · [完成] ${title}`, '').replace(`[完成] ${title}`, '').trim();
          }
          updateRemoteFitness(fRec);
        }
        const anyOtherDone = state.records.some(r => r.id !== task.id && r.type === 'planner' && r.date === taskDate && r.data.done && (r.data.category === 'workout' || /跑|运动|健身|训练/.test(r.data.title)));
        if (!anyOtherDone) {
          const exHabit = state.habits.find(h => h.key === 'exercise' || (h.name && h.name.includes('运动')));
          if (exHabit && exHabit.entries) {
            exHabit.entries[taskDate] = 0;
            pushHabit(exHabit, taskDate);
          }
        }
      }
    }

    const saved = saveState();
    renderAll();
    if (saved && task.data.done) {
      celebrate();
      toast(`完成一项，心里轻一点${linkedNotice}`);
    }
  }

  function closeTaskSkipPopover() {
    document.getElementById('taskSkipPopoverWrap')?.remove();
  }

  function openTaskSkipPopover(id, anchorEl) {
    closeTaskSkipPopover();
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;
    const d = task.data || {};
    const curReason = d.status === 'skipped' ? (d.skip_reason || '') : '';
    const objectiveReasons = [
      { icon: '🚨', label: '临时急事' },
      { icon: '🤒', label: '身体不适' },
      { icon: '🔄', label: '优先级让路' },
      { icon: '🌧️', label: '外部受限' }
    ];
    const subjectiveReasons = [
      { icon: '🔋', label: '精力耗尽' },
      { icon: '📱', label: '分心摸鱼' },
      { icon: '🧱', label: '畏难卡壳' },
      { icon: '😴', label: '犯困早睡' }
    ];

    const wrap = document.createElement('div');
    wrap.id = 'taskSkipPopoverWrap';
    wrap.innerHTML = `
      <div class="task-skip-popover-backdrop" data-action="close-skip-popover"></div>
      <div class="task-skip-popover" role="dialog" aria-label="任务状态与未达成归因">
        <div class="skip-pop-head">
          <strong>🍃 ${escapeHtml(d.title || '今日事项')} · 翻篇或改期</strong>
          <button type="button" class="skip-pop-close" data-action="close-skip-popover" aria-label="关闭">✕</button>
        </div>
        <button type="button" class="skip-pop-postpone-btn" data-action="postpone-task-tomorrow" data-id="${task.id}">
          <span>➡️ 顺延到明天做</span>
          <small style="opacity:0.75;font-weight:500;">一键移至明日日程</small>
        </button>
        <div class="skip-pop-section-label">🛡️ 客观受阻（外因打断 · 心安理得翻篇）</div>
        <div class="skip-pop-grid">
          ${objectiveReasons.map(r => `<button type="button" class="skip-reason-btn objective ${curReason === r.label ? 'active' : ''}" data-action="select-skip-reason" data-id="${task.id}" data-reason="${r.label}" data-skiptype="objective"><span>${r.icon}</span><span>${r.label}</span></button>`).join('')}
        </div>
        <div class="skip-pop-section-label">🪞 未能坚持（诚实复盘 · 明日再战）</div>
        <div class="skip-pop-grid">
          ${subjectiveReasons.map(r => `<button type="button" class="skip-reason-btn subjective ${curReason === r.label ? 'active' : ''}" data-action="select-skip-reason" data-id="${task.id}" data-reason="${r.label}" data-skiptype="subjective"><span>${r.icon}</span><span>${r.label}</span></button>`).join('')}
        </div>
        <form class="skip-pop-custom-row" id="skipCustomReasonForm">
          <input type="text" class="skip-pop-custom-input" name="customReason" maxlength="24" placeholder="或写一句话原因，回车即存..." value="${escapeHtml(curReason)}" />
          <button type="submit" class="skip-pop-custom-save">翻篇</button>
        </form>
        ${d.status === 'skipped' ? `<div class="skip-pop-footer-actions"><button type="button" class="skip-pop-restore-btn" data-action="restore-task-pending" data-id="${task.id}">↩️ 恢复为「待完成」状态</button></div>` : ''}
      </div>
    `;
    document.body.appendChild(wrap);

    const pop = wrap.querySelector('.task-skip-popover');
    if (pop && anchorEl) {
      const rect = anchorEl.getBoundingClientRect();
      const popW = 308;
      const popH = pop.offsetHeight || 310;
      let left = rect.right - popW;
      if (left < 12) left = 12;
      if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;
      let top = rect.bottom + 8;
      if (top + popH > window.innerHeight - 12) {
        top = Math.max(12, rect.top - popH - 8);
      }
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    }

    const customForm = wrap.querySelector('#skipCustomReasonForm');
    if (customForm) {
      customForm.addEventListener('submit', e => {
        e.preventDefault();
        const val = (customForm.elements['customReason'].value || '').trim() || '今日翻篇';
        setTaskSkipReason(task.id, val, 'objective');
      });
    }
  }

  function setTaskSkipReason(id, reason, skipType = 'objective') {
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;
    task.data.done = false;
    task.data.status = 'skipped';
    task.data.skip_reason = reason || '今日翻篇';
    task.data.skip_type = skipType;
    closeTaskSkipPopover();
    updateRemotePlan(task);
    saveState();
    renderAll();
    const prefix = skipType === 'subjective' ? '🪞 已诚实记录' : '🍃 已为你翻篇';
    toast(`${prefix}：${task.data.skip_reason}（日历已同步保留）`);
  }

  function postponeTaskToTomorrow(id) {
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;
    const baseDate = task.date && task.date >= isoDate() ? task.date : isoDate();
    const dObj = new Date(`${baseDate}T00:00:00`);
    dObj.setDate(dObj.getDate() + 1);
    const nextDate = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
    task.date = nextDate;
    task.data.done = false;
    task.data.status = 'pending';
    task.data.skip_reason = '';
    task.data.skip_type = '';
    closeTaskSkipPopover();
    updateRemotePlan(task);
    saveState();
    renderAll();
    toast(`➡️ 已顺延至明天 (${nextDate})`);
  }

  function restoreTaskPending(id) {
    const task = state.records.find(r => r.id === id && r.type === 'planner');
    if (!task) return;
    task.data.done = false;
    task.data.status = 'pending';
    task.data.skip_reason = '';
    task.data.skip_type = '';
    closeTaskSkipPopover();
    updateRemotePlan(task);
    saveState();
    renderAll();
    toast('↩️ 已恢复为待完成状态');
  }

  function bindEvents(){
    document.getElementById('brandSettingsBtn').addEventListener('click',openBrandSettings);
    document.getElementById('brandForm').addEventListener('input',updateBrandPreview);
    document.getElementById('brandForm').addEventListener('submit', async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      state.settings.brand = {
        name: data.name.trim() || '日常集',
        avatar: data.avatar.trim() || '日',
        tagline: data.tagline.trim() || '生活有迹可循',
        theme: data.theme || 'plum'
      };
      const pushWebhook = (data.push_webhook || '').trim();
      try {
        await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brand_name: state.settings.brand.name,
            brand_tagline: state.settings.brand.tagline,
            push_webhook: pushWebhook
          })
        });
      } catch(e) { console.error('Save settings to API error:', e); }

      const saved = saveState();
      applyBrand();
      closeBrandSettings();
      if(saved) toast('工作台外观与通知设置已保存');
    });
    document.getElementById('brandSettings').addEventListener('click',event=>{if(event.target.id==='brandSettings')closeBrandSettings();});
    document.getElementById('habitSettings').addEventListener('click',event=>{if(event.target.id==='habitSettings')closeHabitSettings();});
    document.getElementById('planSettings').addEventListener('click',event=>{if(event.target.id==='planSettings')closePlanSettings();});
    document.getElementById('fitnessProfileSettings').addEventListener('click',event=>{if(event.target.id==='fitnessProfileSettings')closeFitnessProfile();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeBrandSettings();closeHabitSettings();closePlanSettings();closeFitnessProfile();closeTaskEditModal();}});
    document.addEventListener('click',event=>{
      const nav=event.target.closest('[data-nav]');if(nav)switchView(nav.dataset.nav);
      const quick=event.target.closest('[data-quick]');if(quick){switchView(quick.dataset.quick);setTimeout(()=>document.querySelector(`#view-${quick.dataset.quick} input:not([type="radio"])`)?.focus(),200);}
      const action=event.target.closest('[data-action]');if(!action)return;const id=action.dataset.id,type=action.dataset.action;
      if(type==='delete')deleteRecord(id);if(type==='toggle-task')toggleTask(id);
      if(type==='open-skip-popover'){event.stopPropagation();openTaskSkipPopover(id,action);}
      if(type==='select-skip-reason'){event.stopPropagation();setTaskSkipReason(id,action.dataset.reason,action.dataset.skiptype||'objective');}
      if(type==='postpone-task-tomorrow'){event.stopPropagation();postponeTaskToTomorrow(id);}
      if(type==='restore-task-pending'){event.stopPropagation();restoreTaskPending(id);}
      if(type==='close-skip-popover'){event.stopPropagation();closeTaskSkipPopover();}
      if(type==='edit-task')openTaskEdit(id);
      if(type==='edit-fitness')editFitnessRecord(id);
      if(type==='quick-realtime-weight'){const todayRec=pickCanonicalDayFitnessRecord(isoDate());if(todayRec){editFitnessRecord(todayRec.id);}else{cancelFitnessEdit();const fForm=document.getElementById('fitnessForm');if(fForm){if(fForm.elements.date)fForm.elements.date.value=isoDate();fForm.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>{fForm.elements.weight?.focus();fForm.elements.weight?.select?.();},80);}}toast('✏️ 请直接输入最新实时体重并保存');}
      if(type==='clean-bogus-fitness'){const isEmptyOrSample=r=>{if(isSampleBogusFitness(r))return true;if(r.type!=='fitness')return false;const d=r.data||{};const hasAnyMetric=Number(d.weight)>0||Number(d.steps)>0||Number(d.burn_calories)>0||Number(d.intake_calories)>0||Number(d.calories)>0||Number(d.duration)>0||(Array.isArray(d.meals)&&d.meals.length>0)||Boolean(String(d.note||'').trim());return !hasAnyMetric;};const bogus=state.records.filter(isEmptyOrSample);if(!bogus.length){toast('当前没有异常或空白身体记录');return;}bogus.forEach(r=>{const rid=r.remoteId||r.id;if(rid)deleteRemoteFitness(rid);if(r.id&&r.id!==rid)deleteRemoteFitness(r.id);});state.records=state.records.filter(r=>!isEmptyOrSample(r));const fForm=document.getElementById('fitnessForm');if(fForm)fForm.reset();saveState();renderAll();toast(`🧹 已清理 ${bogus.length} 条异常/示例体重记录`);}
      if(type==='close-task-edit')closeTaskEditModal();
      if(type==='habit-plus')updateHabit(id,'plus');if(type==='habit-minus')updateHabit(id,'minus');if(type==='habit-toggle')updateHabit(id,'toggle');if(type==='habit-quick')updateHabit(id,'quick');
      if(type==='toggle-plan'){const item=state.settings.weeklyPlan.find(x=>x.id===id);if(item){item.done=!item.done;const saved=saveState();renderFitness();if(saved&&item.done)celebrate();}}
      if(type==='delete-habit-custom'){
        const habit=state.habits.find(h=>h.id===id);
        if(habit&&confirm(LANG==='en'?`Delete the habit “${habit.name}”? It will be moved to Recycle Bin.`:`确定删除习惯“${habit.name}”吗？已为您移入数据回收站，可随时找回。`)){
          state.trash = state.trash || [];
          state.trash.unshift({
            id: habit.id,
            name: habit.name,
            title: `习惯：${habit.name}`,
            type: 'habits',
            habitData: habit,
            _table: 'habits',
            deleted_at: new Date().toISOString()
          });
          state.habits=state.habits.filter(h=>h.id!==id);
          if(HABIT_DEFS.some(def=>def.key===habit.key)){
            state.settings.hiddenHabitKeys=[...new Set([...(state.settings.hiddenHabitKeys||[]),habit.key])];
          }
          if(ONLINE && !LOCAL_ONLY){
            fetch('/api/habits/' + encodeURIComponent(id), { method: 'DELETE' }).catch(()=>{});
          }
          const saved=saveState();renderAll();renderHabitManageList();if(saved)toast('已移入数据回收站');
        }
      }
      if(type==='delete-plan'){const item=state.settings.weeklyPlan.find(x=>x.id===id);if(item&&confirm(LANG==='en'?`Delete the plan “${item.title}”?`:`确定删除计划“${item.title}”吗？已为您移入数据回收站，可随时找回。`)){state.trash=state.trash||[];state.trash.unshift({id:item.id,name:item.title,title:`周计划：${item.title}`,type:'plan',planData:item,_table:'weekly_plan',deleted_at:new Date().toISOString()});state.settings.weeklyPlan=state.settings.weeklyPlan.filter(x=>x.id!==id);const saved=saveState();renderFitness();renderPlanManageList();if(saved)toast('已移入数据回收站');}}
      if(type==='toggle-shopping'){const item=state.records.find(r=>r.id===id&&r.type==='home');if(item){item.data.bought=!item.data.bought;item.data.boughtDate=item.data.bought?isoDate():null;updateRemoteShopping(item);const saved=saveState();renderAll();if(saved&&item.data.bought){celebrate();toast('买到了，已移入完成');}}}
      if(type==='delete-media'){const item=state.mediaItems.find(media=>media.id===id);if(item&&confirm(LANG==='en'?`Remove “${item.name}” from the list?`:`确定从清单中删除“${item.name}”吗？已为您移入数据回收站，可随时找回。`)){state.trash=state.trash||[];state.trash.unshift({id:item.id,name:item.name,title:`书影音：${item.name}`,type:'media',mediaData:item,_table:'media_records',deleted_at:new Date().toISOString()});if(item.remoteId)deleteRemoteMedia(item.remoteId);state.mediaItems=state.mediaItems.filter(media=>media.id!==id);const saved=saveState();renderMedia();if(saved)toast('已移入数据回收站');}}
      if(type==='set-media-rating'){const item=state.mediaItems.find(media=>media.id===id);if(item){const targetRating=Number(action.dataset.rating||0);item.rating=(item.rating===targetRating)?0:targetRating;updateRemoteMedia(item);saveState();renderAll();toast(item.rating?`评分已设为 ${item.rating} 星`:'已清除评分');}}
      if(type==='open-habit-settings')openHabitSettings();if(type==='close-habit-settings')closeHabitSettings();if(type==='open-plan-settings')openPlanSettings();if(type==='close-plan-settings')closePlanSettings();if(type==='open-fitness-profile')openFitnessProfile();if(type==='close-fitness-profile')closeFitnessProfile();
      if(type==='export-money')exportExcel('money');if(type==='export-fitness')exportExcel('fitness');if(type==='close-brand')closeBrandSettings();if(type==='reset-brand'){state.settings.brand={name:'日常集',avatar:'日',tagline:'生活有迹可循',theme:'plum'};saveState();applyBrand();openBrandSettings();toast('已恢复默认外观');}
      if(type==='delete-anniv'){if(confirm('确定从日历中移除这个重要日子吗？'))deleteAnniversary(id);}
      if(type==='edit-anniv')editAnniversary(id);
      if(type==='copy-blessing'){const txt=action.dataset.text||'';if(txt){navigator.clipboard.writeText(txt).then(()=>toast('📋 祝福语已复制到剪贴板')).catch(()=>toast(txt));}}
    });
    document.addEventListener('change',event=>{
      if(event.target.dataset.action==='habit-number')updateHabit(event.target.dataset.id,'number',event.target.value);
      if(event.target.dataset.action==='change-media-status'){
        const id=event.target.dataset.id;
        const item=state.mediaItems.find(media=>media.id===id);
        if(item){
          item.status=event.target.value;
          if(item.status==='看完'&&!item.date) item.date=isoDate();
          updateRemoteMedia(item);
          saveState();
          renderAll();
          toast(`状态已更改为「${item.status}」`);
        }
      }
    });
    document.getElementById('budgetInput').addEventListener('change',e=>{state.settings.budget=Math.max(0,Number(e.target.value||0));const saved=saveState();renderAll();if(saved)toast('月度预算已更新');});
    document.getElementById('moneyFilter').addEventListener('change',e=>{state.settings.moneyFilter=e.target.value;saveState();renderMoney();});
    document.getElementById('plannerFilters').addEventListener('click',e=>{const b=e.target.closest('[data-planner-filter]');if(!b)return;state.settings.plannerFilter=b.dataset.plannerFilter;saveState();renderPlanner();});

    // ---- 可视化日历交互绑定 ---- //
    const calPrev = document.getElementById('plannerCalPrev');
    if (calPrev) calPrev.addEventListener('click', () => changeCalMonth(-1));
    const calNext = document.getElementById('plannerCalNext');
    if (calNext) calNext.addEventListener('click', () => changeCalMonth(1));
    const calToday = document.getElementById('plannerCalToday');
    if (calToday) calToday.addEventListener('click', () => {
      calState.currentMonth = isoDate().slice(0, 7);
      calState.selectedDate = isoDate();
      renderPlanner();
    });

    const btnCalMonth = document.getElementById('btnCalModeMonth');
    if (btnCalMonth) btnCalMonth.addEventListener('click', () => switchCalMode('month'));
    const btnCalDay = document.getElementById('btnCalModeDay');
    if (btnCalDay) btnCalDay.addEventListener('click', () => switchCalMode('day'));

    const btnBackMonth = document.getElementById('plannerBackToMonth');
    if (btnBackMonth) btnBackMonth.addEventListener('click', () => switchCalMode('month'));

    // 全月大日历网格：点击任意日期格子下钻到单日详情
    const gridBody = document.getElementById('plannerGridBody');
    if (gridBody) {
      gridBody.addEventListener('click', e => {
        const cell = e.target.closest('.cal-cell');
        if (cell && cell.dataset.date) {
          selectCalDate(cell.dataset.date);
        }
      });
    }

    // 迷你小日历：点击切换日期
    const miniCells = document.getElementById('miniCalCells');
    if (miniCells) {
      miniCells.addEventListener('click', e => {
        const miniCell = e.target.closest('.mini-cell');
        if (miniCell && miniCell.dataset.miniDate) {
          selectCalDate(miniCell.dataset.miniDate);
        }
      });
    }
    const miniPrev = document.getElementById('miniCalPrev');
    if (miniPrev) miniPrev.addEventListener('click', () => changeCalMonth(-1));
    const miniNext = document.getElementById('miniCalNext');
    if (miniNext) miniNext.addEventListener('click', () => changeCalMonth(1));

    // 按 Escape 键快速返回月视图
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && calState.mode === 'day') {
        const plannerView = document.getElementById('view-planner');
        if (plannerView && plannerView.classList.contains('active')) {
          switchCalMode('month');
        }
      }
    });
    document.getElementById('shoppingFilters').addEventListener('click',e=>{const b=e.target.closest('[data-shopping-filter]');if(!b)return;state.settings.shoppingFilter=b.dataset.shoppingFilter;saveState();renderHome();});
    document.getElementById('archiveFilters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;state.settings.archiveFilter=b.dataset.filter;saveState();renderArchive();});
    document.querySelectorAll('[data-media-view]').forEach(button=>button.addEventListener('click',()=>{state.settings.mediaView=button.dataset.mediaView;saveState();renderMedia();}));
    document.getElementById('mediaStatusFilter').addEventListener('change',e=>{state.settings.mediaStatusFilter=e.target.value;saveState();renderMedia();});
    document.getElementById('mediaRatingFilter').addEventListener('change',e=>{state.settings.mediaRatingFilter=Number(e.target.value);saveState();renderMedia();});
    document.getElementById('clearSamplesBtn').addEventListener('click',()=>{const recordSamples=state.records.filter(r=>r.sample).length,mediaSamples=state.mediaItems.filter(item=>item.sample).length,sampleCount=recordSamples+mediaSamples;if(!sampleCount&&!state.habits.some(h=>h.sample))return;if(!confirm(`将清空 ${sampleCount} 条示例记录和示例打卡，你自己的内容会保留。是否继续？`))return;state.records=state.records.filter(r=>!r.sample);state.mediaItems=state.mediaItems.filter(item=>!item.sample);state.habits.forEach(h=>{if(h.sample){h.entries={};h.sample=false;}});state.settings.weeklyPlan=DEFAULT_PLAN.map(x=>({...x}));const saved=saveState();renderAll();if(saved)toast('示例内容已清空');});
    window.addEventListener('storage',e=>{if(e.key!==STORAGE_KEY||!e.newValue)return;try{state=normalizeState(JSON.parse(e.newValue));renderAll();toast('另一个页面的数据已同步');}catch{}});
  }

  // ---- AI 语音速记与明细确认修改交互模块 ---- //
  function setupVoiceAssistant() {
    const desktopBtn = document.getElementById('desktopVoiceBtn');
    const mobileBtn = document.getElementById('mobileVoiceBtn');
    const modal = document.getElementById('voiceModal');
    const closeBtn = document.getElementById('voiceCloseBtn');
    const cancelBtn = document.getElementById('voiceCancelBtn');
    const stepRecord = document.getElementById('voiceStepRecord');
    const stepConfirm = document.getElementById('voiceStepConfirm');
    const liveTextarea = document.getElementById('voiceLiveTextarea');
    const toggleMicBtn = document.getElementById('voiceToggleMicBtn');
    const micStatusDot = document.getElementById('voiceMicStatusDot');
    const micStatusText = document.getElementById('voiceMicStatusText');
    const toParseBtn = document.getElementById('voiceToParseBtn');
    const backToRecordBtn = document.getElementById('voiceBackToRecordBtn');
    const commitBtn = document.getElementById('voiceCommitBtn');
    const confirmContainer = document.getElementById('voiceConfirmContainer');
    const modalTitle = document.getElementById('voiceModalTitle');
    const statusEyebrow = document.getElementById('voiceStatusEyebrow');
    const pulseRingWrap = document.getElementById('voicePulseRingWrap');

    if (!modal) return;

    let recognition = null;
    let isRecording = false;
    let recognizedText = '';
    let currentParsedData = null;
    let voiceCommitId = null;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    function openVoiceModal() {
      modal.hidden = false;
      showStepRecord();
      recognizedText = '';
      liveTextarea.value = '';
      toParseBtn.disabled = true;
      startRecording();
    }

    function closeVoiceModal() {
      stopRecording();
      modal.hidden = true;
    }

    function showStepRecord() {
      stepRecord.hidden = false;
      stepConfirm.hidden = true;
      if (pulseRingWrap) pulseRingWrap.style.display = 'flex';
      modalTitle.textContent = isRecording ? '正在倾听...' : 'AI 语音速记';
      statusEyebrow.textContent = '🎙️ 第一步：说话或修改文字';
    }

    function showStepConfirm(parsed) {
      voiceCommitId = crypto.randomUUID();
      stepRecord.hidden = true;
      stepConfirm.hidden = false;
      if (pulseRingWrap) pulseRingWrap.style.display = 'none';
      modalTitle.textContent = '请确认并修改明细';
      statusEyebrow.textContent = '✨ 第二步：AI提取要素 · 点击存盘';
      renderConfirmCards(parsed);
    }

    window.removeVoiceItem = function(type, idx) {
      if (!currentParsedData) return;
      const edited = collectEditedData();
      if (edited) currentParsedData = edited;

      if (type === 'money' && currentParsedData.money_records) {
        currentParsedData.money_records.splice(idx, 1);
      } else if (type === 'planner' && currentParsedData.planner_tasks) {
        currentParsedData.planner_tasks.splice(idx, 1);
      } else if (type === 'fitness' && currentParsedData.fitness_logs) {
        currentParsedData.fitness_logs.splice(idx, 1);
      } else if (type === 'habit' && currentParsedData.habit_logs) {
        currentParsedData.habit_logs.splice(idx, 1);
      } else if (type === 'shopping' && currentParsedData.shopping_items) {
        currentParsedData.shopping_items.splice(idx, 1);
      } else if (type === 'media' && currentParsedData.media_records) {
        currentParsedData.media_records.splice(idx, 1);
      } else if (type === 'anniv' && currentParsedData.anniversaries) {
        currentParsedData.anniversaries.splice(idx, 1);
      }
      renderConfirmCards(currentParsedData);
      toast('已删除该事项');
    };

    function renderConfirmCards(parsed) {
      confirmContainer.innerHTML = '';
      let hasItem = false;

      // 1. 记账卡片
      if (Array.isArray(parsed.money_records) && parsed.money_records.length > 0) {
        hasItem = true;
        parsed.money_records.forEach((m, idx) => {
          m.flow = ({收入:'income',支出:'expense',退款:'refund',转账:'transfer'})[m.flow] || m.flow || 'expense';
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="margin: 0;">💰 记账理财明细</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('money', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item" style="max-width: 95px;">
                <label>类型</label>
                <select data-field="flow" data-type="money" data-idx="${idx}">
                  <option value="expense" ${!['income','refund','transfer'].includes(m.flow) ? 'selected' : ''}>支出</option>
                  <option value="income" ${m.flow === 'income' ? 'selected' : ''}>收入</option>
                  <option value="refund" ${m.flow === 'refund' ? 'selected' : ''}>退款</option>
                  <option value="transfer" ${m.flow === 'transfer' ? 'selected' : ''}>账户转账（到账户页补充双方）</option>
                </select>
              </div>
              <div class="voice-field-item">
                <label>金额（币种见下方）</label>
                <input class="voice-amount-highlight" type="number" step="0.01" data-field="amount" data-type="money" data-idx="${idx}" value="${m.amount || 0}">
                <select data-field="currency" data-type="money" data-idx="${idx}" aria-label="币种">${['SGD','MYR','CNY','USD','EUR','GBP','HKD','AUD','JPY'].map(c=>`<option value="${c}" ${c===(m.currency||document.querySelector('#financePreferences [name="default_currency"]')?.value||'SGD')?'selected':''}>${c}</option>`).join('')}</select>
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>分类</label>
                <input type="text" data-field="category" data-type="money" data-idx="${idx}" value="${m.category || '餐饮'}">
              </div>
              <div class="voice-field-item">
                <label>日期</label>
                <input type="date" data-field="date" data-type="money" data-idx="${idx}" value="${m.date || isoDate()}">
              </div>
            </div>
            <div class="voice-field-item">
              <label>备注说明</label>
              <input type="text" data-field="note" data-type="money" data-idx="${idx}" value="${m.note || ''}" placeholder="例如：手冲咖啡与贝果">
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 2. 日程待办卡片 (存到日历)
      if (Array.isArray(parsed.planner_tasks) && parsed.planner_tasks.length > 0) {
        hasItem = true;
        parsed.planner_tasks.forEach((t, idx) => {
          // 前端容错规范化：确保 start_time、end_time、duration 无论 LLM 以何种形式返回，都完美解析为 HTML5 HH:mm
          let startTime = (t.start_time || '').trim();
          let endTime = (t.end_time || '').trim();
          let duration = t.duration ? parseInt(t.duration, 10) : null;
          const rawTime = String(t.time || '').trim();

          function cleanTime(s) {
            if (!s) return '';
            s = String(s).trim();
            const rm = s.match(/(\d{1,2})[:：.](\d{2})/);
            if (rm) return `${rm[1].padStart(2, '0')}:${rm[2]}`;
            const hm = s.match(/(\d{1,2})点半/);
            if (hm) return `${hm[1].padStart(2, '0')}:30`;
            const h = s.match(/(\d{1,2})\s*点/);
            if (h) {
              const val = parseInt(h[1], 10);
              if (val >= 0 && val <= 24) return `${String(val).padStart(2, '0')}:00`;
            }
            return '';
          }

          startTime = cleanTime(startTime);
          endTime = cleanTime(endTime);

          if (!startTime && rawTime) {
            const rangeMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})\s*[-~至到]\s*(\d{1,2})[:：.](\d{2})/);
            if (rangeMatch) {
              startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
              endTime = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
            } else {
              startTime = cleanTime(rawTime);
            }
          }

          if (!duration) {
            const combinedText = `${t.title || ''} ${t.detail || ''} ${t.note || ''} ${rawTime}`;
            if (/半小时/.test(combinedText)) duration = 30;
            else if (/一个半小时|1\.5\s*小时/.test(combinedText)) duration = 90;
            else if (/两小时|2\s*小时/.test(combinedText)) duration = 120;
            else if (/1\s*小时|一小时/.test(combinedText)) duration = 60;
            else {
              const mMin = combinedText.match(/(\d+)\s*分钟/);
              if (mMin) duration = parseInt(mMin[1], 10);
            }
          }

          if (startTime && endTime) {
            const [sh, sm] = startTime.split(':').map(Number);
            const [eh, em] = endTime.split(':').map(Number);
            const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440;
            if (diff > 0) duration = diff;
          }

          if (startTime && duration && !endTime) {
            const [sh, sm] = startTime.split(':').map(Number);
            const totalMins = sh * 60 + sm + duration;
            const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
            const em = String(totalMins % 60).padStart(2, '0');
            endTime = `${eh}:${em}`;
          }

          if (startTime && !endTime && !duration) {
            duration = 60;
            const [sh, sm] = startTime.split(':').map(Number);
            const totalMins = sh * 60 + sm + duration;
            const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
            const em = String(totalMins % 60).padStart(2, '0');
            endTime = `${eh}:${em}`;
          }

          t.start_time = startTime;
          t.end_time = endTime;
          t.duration = duration;
          t.time = (startTime && endTime) ? `${startTime}-${endTime}` : startTime;

          const isRecurring = Boolean((t.repeat_type && t.repeat_type !== 'none') || t.end_date);
          const repeatDesc = ({ workday:'工作日', weekend:'周末', weekly:'每周', none:'单次', daily:'每日' })[t.repeat_type] || '每日';
          const badgeHtml = isRecurring
            ? `<div class="voice-confirm-badge" style="background:rgba(59,130,246,0.12);color:#2563eb;margin:0;">🔁 周期日程 (${repeatDesc})</div>`
            : `<div class="voice-confirm-badge" style="margin: 0;">📅 日程待办明细</div>`;

          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              ${badgeHtml}
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('planner', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-item">
              <label>待办事项</label>
              <input type="text" data-field="title" data-type="planner" data-idx="${idx}" value="${escapeHtml(t.title || '')}" placeholder="要做的事情...">
            </div>
            <!-- 第1排：开始时间 + 结束时间 (双栏排布，移动端不挤出) -->
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>开始时间</label>
                <input type="time" data-field="start_time" data-type="planner" data-idx="${idx}" value="${t.start_time || ''}">
              </div>
              <div class="voice-field-item">
                <label>结束时间</label>
                <input type="time" data-field="end_time" data-type="planner" data-idx="${idx}" value="${t.end_time || ''}">
              </div>
            </div>
            <!-- 第2排：持续时长 + 优先级 (双栏排布) -->
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>持续 (分钟)</label>
                <input type="number" min="0" step="5" data-field="duration" data-type="planner" data-idx="${idx}" value="${t.duration || ''}" placeholder="如 60">
              </div>
              <div class="voice-field-item">
                <label>优先级</label>
                <select data-field="priority" data-type="planner" data-idx="${idx}">
                  <option value="normal" ${t.priority !== '高' && t.priority !== '低' && t.priority !== 'high' && t.priority !== 'low' ? 'selected' : ''}>常规</option>
                  <option value="high" ${t.priority === '高' || t.priority === 'high' ? 'selected' : ''}>🔥 高优先级</option>
                  <option value="low" ${t.priority === '低' || t.priority === 'low' ? 'selected' : ''}>🌱 暂缓/低</option>
                </select>
              </div>
            </div>
            <!-- 第3排：日期与周期排布 -->
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>开始日期</label>
                <input type="date" data-field="start_date" data-type="planner" data-idx="${idx}" value="${t.start_date || t.date || isoDate()}">
              </div>
              <div class="voice-field-item">
                <label>结束日期</label>
                <input type="date" data-field="end_date" data-type="planner" data-idx="${idx}" value="${t.end_date || ''}" ${t.repeat_type === 'none' ? 'disabled' : ''}>
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>周期模式</label>
                <select data-field="repeat_type" data-type="planner" data-idx="${idx}">
                  <option value="daily" ${t.repeat_type === 'daily' || !t.repeat_type ? 'selected' : ''}>🔁 每天重复</option>
                  <option value="workday" ${t.repeat_type === 'workday' ? 'selected' : ''}>💼 工作日 (周一至五)</option>
                  <option value="weekend" ${t.repeat_type === 'weekend' ? 'selected' : ''}>🏖️ 周末 (周六日)</option>
                  <option value="weekly" ${t.repeat_type === 'weekly' ? 'selected' : ''}>每周（保留指定星期，未指定则按开始日期）</option>
                  <option value="none" ${t.repeat_type === 'none' ? 'selected' : ''}>仅当天 (不重复)</option>
                </select>
              </div>
              <div class="voice-field-item">
                <label>分类清单</label>
                <select data-field="category" data-type="planner" data-idx="${idx}">
                  <option value="生活" ${(t.category || t.list) === '生活' ? 'selected' : ''}>🌿 生活</option>
                  <option value="学习" ${(t.category || t.list) === '学习' ? 'selected' : ''}>📚 学习</option>
                  <option value="工作" ${(t.category || t.list) === '工作' ? 'selected' : ''}>💼 工作</option>
                  <option value="家庭" ${(t.category || t.list) === '家庭' ? 'selected' : ''}>🏠 家庭</option>
                  <option value="个人" ${(t.category || t.list) === '个人' ? 'selected' : ''}>🎯 个人</option>
                </select>
              </div>
            </div>
            <div class="voice-weekdays" data-idx="${idx}" ${t.repeat_type !== 'weekly' ? 'hidden' : ''}><p class="mini-note">重复星期</p><div style="display:flex;gap:10px;flex-wrap:wrap;">${[1,2,3,4,5,6,0].map(d=>`<label style="display:flex;gap:4px;align-items:center;"><input type="checkbox" data-weekday="${d}" data-idx="${idx}" ${(t.weekdays || []).includes(d) ? 'checked' : ''}>周${'日一二三四五六'[d]}</label>`).join('')}</div></div>
            <div class="voice-field-row"><button type="button" class="btn ghost compact" data-voice-range="month" data-idx="${idx}">接下来一个月</button><button type="button" class="btn ghost compact" data-voice-range="year" data-idx="${idx}">接下来一年</button></div>
            <p class="mini-note voice-recurrence-preview" data-idx="${idx}" data-user-content="true">${escapeHtml((() => { try { return PlannerRecurrence.describe(PlannerRecurrence.expand(t)); } catch (error) { return error.message; } })())}</p>
            ${t.source_text ? `<p class="mini-note" data-user-content="true">对应原话：${escapeHtml(t.source_text)}</p>` : ''}
            <!-- 第4排：补充说明 (全宽) -->
            <div class="voice-field-item">
              <label>补充备注</label>
              <input type="text" data-field="detail" data-type="planner" data-idx="${idx}" value="${escapeHtml(t.detail || t.note || '')}" placeholder="地点、准备事项或备忘说明">
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 3. 健身/体重卡片
      if (Array.isArray(parsed.fitness_logs) && parsed.fitness_logs.length > 0) {
        hasItem = true;
        parsed.fitness_logs.forEach((f, idx) => {
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="margin: 0;">🏃 健身减脂日志</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('fitness', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>体重 (kg)</label>
                <input type="number" step="0.1" data-field="weight" data-type="fitness" data-idx="${idx}" value="${f.weight || ''}" placeholder="未记录">
              </div>
              <div class="voice-field-item">
                <label>体脂率 (%)</label>
                <input type="number" step="0.1" data-field="body_fat" data-type="fitness" data-idx="${idx}" value="${f.body_fat || ''}" placeholder="未记录">
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>运动分钟</label>
                <input type="number" data-field="duration" data-type="fitness" data-idx="${idx}" value="${f.duration || ''}" placeholder="如 30">
              </div>
              <div class="voice-field-item">
                <label>日期</label>
                <input type="date" data-field="date" data-type="fitness" data-idx="${idx}" value="${f.date || isoDate()}">
              </div>
            </div>
            <div class="voice-field-item">
              <label>训练备注</label>
              <input type="text" data-field="note" data-type="fitness" data-idx="${idx}" value="${f.note || ''}">
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 4. 习惯打卡卡片
      if (Array.isArray(parsed.habit_logs) && parsed.habit_logs.length > 0) {
        hasItem = true;
        parsed.habit_logs.forEach((h, idx) => {
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="margin: 0;">✨ 习惯健康打卡</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('habit', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>习惯项目</label>
                <input type="text" data-field="habit_name" data-type="habit" data-idx="${idx}" value="${h.habit_name || ''}">
              </div>
              <div class="voice-field-item">
                <label>打卡数值</label>
                <input type="number" step="0.1" data-field="value" data-type="habit" data-idx="${idx}" value="${h.value || 1}">
              </div>
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 5. 待买清单卡片
      if (Array.isArray(parsed.shopping_items) && parsed.shopping_items.length > 0) {
        hasItem = true;
        parsed.shopping_items.forEach((s, idx) => {
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="margin: 0;">🛒 待买物品清单</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('shopping', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>物品名称</label>
                <input type="text" data-field="name" data-type="shopping" data-idx="${idx}" value="${s.name || ''}">
              </div>
              <div class="voice-field-item">
                <label>数量/规格</label>
                <input type="text" data-field="quantity" data-type="shopping" data-idx="${idx}" value="${s.quantity || '1'}">
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>预估价格 (¥)</label>
                <input type="number" step="0.1" data-field="price" data-type="shopping" data-idx="${idx}" value="${s.price || ''}">
              </div>
              <div class="voice-field-item">
                <label>紧急程度</label>
                <select data-field="priority" data-type="shopping" data-idx="${idx}">
                  <option value="normal" ${s.priority !== 'high' && s.priority !== 'low' ? 'selected' : ''}>普通</option>
                  <option value="high" ${s.priority === 'high' ? 'selected' : ''}>急需</option>
                  <option value="low" ${s.priority === 'low' ? 'selected' : ''}>有空再买</option>
                </select>
              </div>
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 6. 书影音卡片
      if (Array.isArray(parsed.media_records) && parsed.media_records.length > 0) {
        hasItem = true;
        parsed.media_records.forEach((m, idx) => {
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="margin: 0;">🎬 书影音作品</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('media', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>作品名称</label>
                <input type="text" data-field="title" data-type="media" data-idx="${idx}" value="${m.title || ''}">
              </div>
              <div class="voice-field-item" style="max-width: 95px;">
                <label>类型</label>
                <select data-field="type" data-type="media" data-idx="${idx}">
                  <option value="电影" ${m.type === '电影' ? 'selected' : ''}>电影</option>
                  <option value="剧" ${m.type === '剧' ? 'selected' : ''}>剧</option>
                  <option value="书" ${m.type === '书' ? 'selected' : ''}>书</option>
                  <option value="番" ${m.type === '番' ? 'selected' : ''}>番</option>
                  <option value="游戏" ${m.type === '游戏' ? 'selected' : ''}>游戏</option>
                  <option value="音乐" ${m.type === '音乐' ? 'selected' : ''}>音乐</option>
                </select>
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>状态</label>
                <select data-field="status" data-type="media" data-idx="${idx}">
                  <option value="想看" ${m.status === '想看' ? 'selected' : ''}>想看</option>
                  <option value="在看" ${m.status === '在看' ? 'selected' : ''}>在看</option>
                  <option value="看完" ${m.status === '看完' ? 'selected' : ''}>看完</option>
                  <option value="弃了" ${m.status === '弃了' ? 'selected' : ''}>弃了</option>
                </select>
              </div>
              <div class="voice-field-item">
                <label>评分 (1-5)</label>
                <input type="number" min="0" max="5" data-field="rating" data-type="media" data-idx="${idx}" value="${m.rating || 0}">
              </div>
            </div>
            <div class="voice-field-item">
              <label>短评</label>
              <input type="text" data-field="review" data-type="media" data-idx="${idx}" value="${m.review || ''}">
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      // 7. 生日与纪念日卡片
      if (Array.isArray(parsed.anniversaries) && parsed.anniversaries.length > 0) {
        hasItem = true;
        parsed.anniversaries.forEach((a, idx) => {
          const card = document.createElement('div');
          card.className = 'voice-confirm-card';
          card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <div class="voice-confirm-badge" style="background:rgba(244,63,94,0.12);color:#be123c;margin: 0;">🎂 家人生日与重要纪念日</div>
              <button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('anniv', ${idx})">🗑 删除此项</button>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>事件名称</label>
                <input type="text" data-field="title" data-type="anniv" data-idx="${idx}" value="${a.title || ''}" placeholder="如：妈妈生日">
              </div>
              <div class="voice-field-item">
                <label>日期 (MM-DD 或 YYYY-MM-DD)</label>
                <input type="text" data-field="date" data-type="anniv" data-idx="${idx}" value="${a.date || ''}" placeholder="如：10-15">
              </div>
            </div>
            <div class="voice-field-row">
              <div class="voice-field-item">
                <label>类型</label>
                <select data-field="type" data-type="anniv" data-idx="${idx}">
                  <option value="birthday" ${a.type === 'birthday' ? 'selected' : ''}>🎂 生日</option>
                  <option value="anniversary" ${a.type === 'anniversary' ? 'selected' : ''}>💍 纪念日</option>
                  <option value="holiday" ${a.type === 'holiday' ? 'selected' : ''}>🎈 特殊节日</option>
                </select>
              </div>
              <div class="voice-field-item">
                <label>提前几天提醒</label>
                <input type="number" min="0" max="365" data-field="remind_days" data-type="anniv" data-idx="${idx}" value="${a.remind_days || 0}">
              </div>
            </div>
            <div class="voice-field-item">
              <label>祝福备忘 / 礼物清单</label>
              <input type="text" data-field="blessing" data-type="anniv" data-idx="${idx}" value="${a.blessing || ''}" placeholder="发红包、买花、订蛋糕等">
            </div>
          `;
          confirmContainer.appendChild(card);
        });
      }

      if (!hasItem) {
        confirmContainer.innerHTML = `<div class="voice-confirm-card"><p style="margin:0;color:var(--muted);font-size:13.5px;">未能解析出具体的记录，您可以点击下方“重新说话”重新录入。</p></div>`;
      }
    }

    function collectEditedData() {
      if (!currentParsedData) return null;
      const data = JSON.parse(JSON.stringify(currentParsedData));

      confirmContainer.querySelectorAll('input, select').forEach(el => {
        const type = el.dataset.type;
        const idx = parseInt(el.dataset.idx, 10);
        const field = el.dataset.field;
        let val = el.value;

        if (type === 'money' && data.money_records && data.money_records[idx]) {
          if (field === 'amount') val = parseFloat(val) || 0;
          data.money_records[idx][field] = val;
        } else if (type === 'planner' && data.planner_tasks && data.planner_tasks[idx]) {
          if (field === 'duration') val = val ? parseInt(val, 10) : null;
          data.planner_tasks[idx][field] = val;
          if (field === 'start_time') data.planner_tasks[idx].time = val;
          if (field === 'start_date') data.planner_tasks[idx].date = val;
          if (field === 'date') data.planner_tasks[idx].start_date = val;
          if (field === 'repeat_type' && val !== 'weekly') data.planner_tasks[idx].weekdays = [];
        } else if (type === 'fitness' && data.fitness_logs && data.fitness_logs[idx]) {
          if (field === 'weight' || field === 'body_fat') val = val ? parseFloat(val) : null;
          if (field === 'duration') val = val ? parseInt(val, 10) : null;
          data.fitness_logs[idx][field] = val;
        } else if (type === 'habit' && data.habit_logs && data.habit_logs[idx]) {
          if (field === 'value') val = parseFloat(val) || 1;
          data.habit_logs[idx][field] = val;
        } else if (type === 'shopping' && data.shopping_items && data.shopping_items[idx]) {
          if (field === 'price') val = val ? parseFloat(val) : 0;
          data.shopping_items[idx][field] = val;
        } else if (type === 'media' && data.media_records && data.media_records[idx]) {
          if (field === 'rating') val = parseInt(val, 10) || 0;
          data.media_records[idx][field] = val;
        } else if (type === 'anniv' && data.anniversaries && data.anniversaries[idx]) {
          if (field === 'remind_days') val = parseInt(val, 10) || 0;
          data.anniversaries[idx][field] = val;
        }
      });

      if (Array.isArray(data.planner_tasks)) {
        data.planner_tasks.forEach(t => {
          if (t.start_time && t.end_time) {
            const [sh, sm] = t.start_time.split(':').map(Number);
            const [eh, em] = t.end_time.split(':').map(Number);
            const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440;
            if (diff > 0) t.duration = diff;
          }
          if (t.start_time && t.duration && !t.end_time) {
            const [sh, sm] = t.start_time.split(':').map(Number);
            const totalMins = sh * 60 + sm + t.duration;
            const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
            const em = String(totalMins % 60).padStart(2, '0');
            t.end_time = `${eh}:${em}`;
          }
          if (t.start_time && t.end_time) {
            t.time = `${t.start_time}-${t.end_time}`;
          } else if (t.start_time) {
            t.time = t.start_time;
          }
        });
      }

      (data.planner_tasks || []).forEach((task,index) => {
        if (task.repeat_type === 'weekly') task.weekdays = Array.from(confirmContainer.querySelectorAll(`[data-weekday][data-idx="${index}"]:checked`)).map(el=>Number(el.dataset.weekday));
      });
      return data;
    }

    function updateVoicePlannerPreviews() {
      const edited = collectEditedData();
      (edited?.planner_tasks || []).forEach((task, index) => {
        const output = confirmContainer.querySelector(`.voice-recurrence-preview[data-idx="${index}"]`);
        if (!output) return;
        try { output.textContent = PlannerRecurrence.describe(PlannerRecurrence.expand(task)); output.style.color = ''; }
        catch (error) { output.textContent = error.message; output.style.color = '#a94c35'; }
      });
    }
    function onVoicePlannerInput(event) {
      const input = event.target;
      if (input.dataset.type !== 'planner' && input.dataset.weekday === undefined) return;
      voiceCommitId = null;
      const card = input.closest('.voice-confirm-card');
      const start = card.querySelector('[data-field="start_time"]'), end = card.querySelector('[data-field="end_time"]'), duration = card.querySelector('[data-field="duration"]');
      const toMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
      if (input.dataset.field === 'duration' && start.value && Number(input.value) > 0 && Number(input.value) < 1440) {
        const minutes = (toMinutes(start.value) + Number(input.value)) % 1440;
        end.value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      } else if (['start_time','end_time'].includes(input.dataset.field) && start.value && end.value) duration.value = (toMinutes(end.value) - toMinutes(start.value) + 1440) % 1440;
      if (input.dataset.field === 'repeat_type') {
        const endDate = card.querySelector('[data-field="end_date"]'); endDate.disabled = input.value === 'none';
        if (!endDate.disabled && !endDate.value) endDate.value = PlannerRecurrence.futureRange(card.querySelector('[data-field="start_date"]').value || isoDate(), 'days', 30).end;
        const weekdayBox = card.querySelector('.voice-weekdays'); weekdayBox.hidden = input.value !== 'weekly';
        if (input.value === 'weekly' && !weekdayBox.querySelector(':checked')) {
          const day = new Date(`${card.querySelector('[data-field="start_date"]').value || isoDate()}T00:00:00Z`).getUTCDay();
          weekdayBox.querySelector(`[data-weekday="${day}"]`).checked = true;
        }
      }
      updateVoicePlannerPreviews();
    }
    confirmContainer.addEventListener('input', onVoicePlannerInput);
    confirmContainer.addEventListener('change', onVoicePlannerInput);
    confirmContainer.addEventListener('click', event => {
      const button = event.target.closest('[data-voice-range]'); if (!button) return;
      const card = button.closest('.voice-confirm-card'), start = card.querySelector('[data-field="start_date"]'), end = card.querySelector('[data-field="end_date"]'), repeat = card.querySelector('[data-field="repeat_type"]');
      const range = PlannerRecurrence.presetRange(button.dataset.voiceRange, start.value || isoDate());
      start.value = range.start; end.value = range.end; end.disabled = false; if (repeat.value === 'none') repeat.value = 'daily';
      voiceCommitId = null; updateVoicePlannerPreviews();
    });

    function startRecording() {
      if (isRecording) return;
      if (!SpeechRecognition) {
        setMicUI(false);
        if (toggleMicBtn) toggleMicBtn.style.display = 'none';
        return;
      }

      try {
        recognition = new SpeechRecognition();
        recognition.lang = 'zh-CN';
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onstart = function() {
          isRecording = true;
          setMicUI(true);
        };

        recognition.onresult = function(event) {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              recognizedText += event.results[i][0].transcript;
            } else {
              interim += event.results[i][0].transcript;
            }
          }
          const full = (recognizedText + interim).trim();
          if (full) {
            liveTextarea.value = full;
            toParseBtn.disabled = false;
          }
        };

        recognition.onerror = function(event) {
          console.warn('SpeechRecognition error:', event.error);
          setMicUI(false);
          if (event.error === 'not-allowed') {
            toast('请允许浏览器麦克风权限');
          }
        };

        recognition.onend = function() {
          isRecording = false;
          setMicUI(false);
        };

        recognition.start();
      } catch (err) {
        console.error('Failed to init SpeechRecognition:', err);
        setMicUI(false);
      }
    }

    function stopRecording() {
      if (recognition && isRecording) {
        try { recognition.stop(); } catch(e){}
      }
      isRecording = false;
      setMicUI(false);
    }

    function setMicUI(active) {
      if (active) {
        pulseRingWrap && pulseRingWrap.classList.add('recording');
        mobileBtn && mobileBtn.classList.add('recording');
        toggleMicBtn && toggleMicBtn.classList.add('recording');
        if (micStatusText) micStatusText.textContent = '正在录音...';
        modalTitle.textContent = '正在倾听...';
      } else {
        pulseRingWrap && pulseRingWrap.classList.remove('recording');
        mobileBtn && mobileBtn.classList.remove('recording');
        toggleMicBtn && toggleMicBtn.classList.remove('recording');
        if (micStatusText) micStatusText.textContent = '点击继续录音';
        modalTitle.textContent = liveTextarea.value ? '已暂停，可核对修改文字' : '准备就绪';
      }
    }

    liveTextarea.addEventListener('input', () => {
      recognizedText = liveTextarea.value;
      toParseBtn.disabled = !liveTextarea.value.trim();
    });

    if (toggleMicBtn) {
      toggleMicBtn.addEventListener('click', () => {
        if (isRecording) {
          stopRecording();
        } else {
          startRecording();
        }
      });
    }

    toParseBtn.addEventListener('click', async () => {
      const text = liveTextarea.value.trim();
      if (!text) {
        toast('请先说话或输入内容');
        return;
      }

      stopRecording();
      toParseBtn.disabled = true;
      const originSpan = toParseBtn.querySelector('span');
      if (originSpan) originSpan.textContent = 'AI 正在分析...';
      modalTitle.textContent = 'DeepSeek 正在拆解...';

      try {
        const resp = await fetch('/api/voice_parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
        });
        const res = await resp.json();

        if (res.success && res.data) {
          currentParsedData = res.data;
          showStepConfirm(res.data);
        } else {
          toast(res.error || 'AI 解析失败，请重试');
        }
      } catch (e) {
        toast('网络错误: ' + e.message);
      } finally {
        toParseBtn.disabled = false;
        if (originSpan) originSpan.textContent = 'AI 智能解析 ➔';
      }
    });

    if (backToRecordBtn) {
      backToRecordBtn.addEventListener('click', () => {
        showStepRecord();
      });
    }

    if (commitBtn) {
      commitBtn.addEventListener('click', async () => {
        let editedData;
        try {
          editedData = collectEditedData();
          if (Array.isArray(editedData?.planner_tasks)) editedData.planner_tasks = editedData.planner_tasks.map(t => PlannerRecurrence.expand(t).task);
        } catch (error) { toast(error.message); return; }
        if (!editedData) {
          toast('无可保存的数据');
          return;
        }

        commitBtn.disabled = true;
        const originSpan = commitBtn.querySelector('span');
        if (originSpan) originSpan.textContent = '正在存盘...';

        try {
          const resp = await fetch('/api/voice_commit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: editedData, request_id: voiceCommitId ||= crypto.randomUUID() })
          });
          const res = await resp.json();

          if (res.success) {
            // Use server IDs and actual saved occurrences; never create a second local copy.
            if (Array.isArray(editedData.planner_tasks) && editedData.planner_tasks.length > 0) {
              applyPlannerRows(res.planner_records || []);
            }

            if (Array.isArray(editedData.money_records) && editedData.money_records.length > 0) {
              await window.FinanceWorkbench?.refresh();
            }

            const synced = await new Promise(resolve => pullAllRemote(resolve));
            saveState();
            renderAll();
            const names = {planner_tasks:'日程',money_records:'账目',fitness_logs:'健身',habit_logs:'习惯',shopping_items:'待买',media_records:'书影音',anniversaries:'纪念日'};
            const countText = Object.entries(res.stats || {}).filter(([,n]) => n > 0).map(([key,n]) => `${names[key] || key} ${n} 条`).join('，') || '已有记录已同步';
            const feedback = res.errors?.length ? `部分记录未保存：${res.errors.join('；')}` : `已保存：${countText}${synced ? '' : '；部分页面同步失败，请刷新重试'}`;
            document.getElementById('plannerSaveStatus').textContent = feedback;
            toast(feedback);
            closeVoiceModal();
          } else {
            toast(res.error || '存盘失败，请重试');
          }
        } catch (e) {
          toast('网络错误: ' + e.message);
        } finally {
          commitBtn.disabled = false;
          if (originSpan) originSpan.textContent = '✓ 确认存盘';
        }
      });
    }

    desktopBtn && desktopBtn.addEventListener('click', openVoiceModal);
    mobileBtn && mobileBtn.addEventListener('click', openVoiceModal);
    closeBtn && closeBtn.addEventListener('click', closeVoiceModal);
    cancelBtn && cancelBtn.addEventListener('click', closeVoiceModal);

    // 跨设备即时自动同步：窗口聚焦、离开后台切回时自动从服务器拉取最新数据
    window.addEventListener('focus', function() {
      pullAllRemote(function(ok) {
        if (ok) {
          saveState();
          renderAll();
        }
      });
    });
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) {
        pullAllRemote(function(ok) {
          if (ok) {
            saveState();
            renderAll();
          }
        });
      }
    });
    // 每 20 秒轻量静默轮询，手机语音存盘后电脑端无需刷新也能自动同步展示
    setInterval(function() {
      if (!document.hidden && ONLINE && !LOCAL_ONLY) {
        pullAllRemote(function(ok) {
          if (ok) {
            saveState();
            renderAll();
          }
        });
      }
    }, 20000);
  }

  // ---- Web Audio Chime & Windows Notifications ---- //
  function playNotificationChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12); // A5
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.65);
    } catch(e) {}
  }

  function dispatchWindowsNotification(title, options) {
    try {
      playNotificationChime();
    } catch(e) {}
    try {
      const notif = new Notification(title, {
        body: options.body || '',
        icon: options.icon || '/favicon.svg'
      });
      notif.onclick = () => {
        window.focus();
        switchView('planner');
      };
      return notif;
    } catch (e) {
      console.warn('new Notification failed, fallback to SW:', e);
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(reg => {
          reg.showNotification(title, options);
        });
      }
    }
  }

  window.testWindowsNotificationDirect = function() {
    if (!('Notification' in window)) {
      alert('当前浏览器不支持桌面通知');
      return;
    }
    if (Notification.permission === 'granted') {
      toast('✅ 系统提醒已激活，到期前将自动发出通知');
    } else if (Notification.permission === 'denied') {
      alert('❌ 通知已被浏览器拦截，请点击浏览器地址栏左侧锁形图标允许通知');
    } else {
      Notification.requestPermission().then(p => {
        updateWindowsNotificationUI();
        if (p === 'granted') {
          toast('✅ 系统通知权限已开启！');
        } else {
          alert('未授予通知权限');
        }
      });
    }
  };

  function requestWindowsNotificationPermission() {
    window.testWindowsNotificationDirect();
  }

  function fireWindowsTestNotification() {
    window.testWindowsNotificationDirect();
  }

  function updateWindowsNotificationUI() {
    const btn = document.getElementById('btnReqWinNotify');
    const txt = document.getElementById('winNotifyStatusText');
    const plannerBtn = document.getElementById('btnPlannerWinNotify');
    if (!('Notification' in window)) {
      if (btn) { btn.textContent = '不支持'; btn.disabled = true; }
      if (txt) txt.textContent = '当前环境不支持桌面通知';
      if (plannerBtn) plannerBtn.style.display = 'none';
      return;
    }
    if (Notification.permission === 'granted') {
      if (btn) { btn.textContent = '✅ 已开启'; btn.className = 'btn ghost compact'; }
      if (txt) txt.textContent = '✅ Windows 桌面原生提醒已激活，到期前 15 分钟自动弹窗';
      if (plannerBtn) {
        plannerBtn.innerHTML = '🔔 桌面提醒已就绪';
        plannerBtn.className = 'btn ghost compact';
      }
    } else if (Notification.permission === 'denied') {
      if (btn) { btn.textContent = '❌ 已禁止'; btn.className = 'btn ghost compact'; }
      if (txt) txt.textContent = '❌ 通知已被浏览器拦截，请点击地址栏锁标开启';
      if (plannerBtn) {
        plannerBtn.innerHTML = '🔕 桌面提醒被拦截';
        plannerBtn.className = 'btn ghost compact';
      }
    } else {
      if (btn) { btn.textContent = '🔔 立即开启'; btn.className = 'btn primary compact'; }
      if (txt) txt.textContent = '提前 15 分钟在电脑右下角横幅弹窗并响铃';
      if (plannerBtn) {
        plannerBtn.innerHTML = '🔔 开启桌面提醒';
        plannerBtn.className = 'btn primary compact';
      }
    }
  }

  const notifiedTaskKeys = new Set();

  function checkUpcomingTaskAlerts() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const tasks = state.records.filter(r => r.type === 'planner' && !r.data.done && r.data.remind !== false);

    tasks.forEach(r => {
      if (r.date !== todayStr) return;
      const rawTime = String(r.data.start_time || r.data.time || '').trim();
      if (!rawTime) return;
      const match = rawTime.match(/(\d{1,2})[:：.](\d{2})/);
      if (!match) return;

      const taskMinutes = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
      const displayTime = `${match[1].padStart(2, '0')}:${match[2]}`;
      const diff = taskMinutes - currentMinutes;

      // 提前 15 分钟极简提醒 (直接以事件名称为标题，重点一目了然)
      if (diff > 0 && diff <= 15) {
        const key15 = `${r.id}_${todayStr}_15m`;
        if (!notifiedTaskKeys.has(key15)) {
          notifiedTaskKeys.add(key15);
          const noteText = r.data.note ? ` · ${r.data.note}` : '';
          dispatchWindowsNotification(r.data.title, {
            body: `${displayTime} (15分钟后)${noteText}`,
            icon: '/favicon.svg',
            tag: `task-${r.id}-15m`
          });
          playNotificationChime();
        }
      }

      // 到期极简即时提醒 (直接以事件名称为标题)
      if (diff <= 0 && diff >= -15) {
        const keyDue = `${r.id}_${todayStr}_due`;
        if (!notifiedTaskKeys.has(keyDue)) {
          notifiedTaskKeys.add(keyDue);
          const noteText = r.data.note ? ` · ${r.data.note}` : '';
          dispatchWindowsNotification(r.data.title, {
            body: `${displayTime} (时间到了)${noteText}`,
            icon: '/favicon.svg',
            tag: `task-${r.id}-due`
          });
          playNotificationChime();
        }
      }
    });
  }

  function getWebcalUrl(category) {
    const origin = window.location.origin;
    let url = origin.replace(/^https?:\/\//, 'webcal://') + '/api/calendar.ics';
    const params = [];
    if (category) {
      params.push('category=' + encodeURIComponent(category));
    }
    const calToken = window.ATOM_AUTH?.user?.calendarToken;
    if (calToken) {
      params.push('token=' + encodeURIComponent(calToken));
    }
    if (params.length > 0) {
      url += '?' + params.join('&');
    }
    return url;
  }

  window.subscribeCalCategory = function(cat) {
    window.location.href = getWebcalUrl(cat);
  };

  function openCalendarModal() {
    const modal = document.getElementById('calendarModal');
    if (!modal) return;
    const input = document.getElementById('calSubscribeUrlInput');
    const webcal = getWebcalUrl();
    if (input) input.value = webcal;
    const dlLink = document.getElementById('calStaticDownloadLink');
    if (dlLink) {
      const calToken = window.ATOM_AUTH?.user?.calendarToken;
      dlLink.href = '/api/calendar.ics?download=1' + (calToken ? '&token=' + encodeURIComponent(calToken) : '');
    }
    modal.hidden = false;
    modal.style.display = 'flex';
  }

  function closeCalendarModal() {
    const modal = document.getElementById('calendarModal');
    if (modal) {
      modal.hidden = true;
      modal.style.display = 'none';
    }
  }

  window.openCalendarModal = openCalendarModal;
  window.closeCalendarModal = closeCalendarModal;

  function setupNotificationSystem() {
    updateWindowsNotificationUI();
    
    const btnReq = document.getElementById('btnReqWinNotify');
    if (btnReq) btnReq.addEventListener('click', requestWindowsNotificationPermission);

    const btnPlanner = document.getElementById('btnPlannerWinNotify');
    if (btnPlanner) btnPlanner.addEventListener('click', requestWindowsNotificationPermission);

    // Windows 桌面提醒测试按钮绑定
    const btnTestWin = document.getElementById('btnTestWinNotify');
    if (btnTestWin) btnTestWin.addEventListener('click', fireWindowsTestNotification);

    const btnModalTestWin = document.getElementById('btnModalTestWinNotify');
    if (btnModalTestWin) btnModalTestWin.addEventListener('click', fireWindowsTestNotification);

    const btnModalCal = document.getElementById('btnModalCalSync');
    if (btnModalCal) {
      btnModalCal.addEventListener('click', () => {
        openCalendarModal();
      });
    }

    // 绑定日历同步弹窗与一键 Webcal 唤起
    const btnExportCal = document.getElementById('btnExportCalendar');
    if (btnExportCal) {
      btnExportCal.addEventListener('click', (e) => {
        e.preventDefault();
        openCalendarModal();
      });
    }

    const btnLaunchWebcal = document.getElementById('btnLaunchWebcal');
    if (btnLaunchWebcal) {
      btnLaunchWebcal.addEventListener('click', () => {
        window.location.href = getWebcalUrl();
      });
    }

    const btnCopyCal = document.getElementById('btnCopyCalUrl');
    if (btnCopyCal) {
      btnCopyCal.addEventListener('click', () => {
        const input = document.getElementById('calSubscribeUrlInput');
        if (input) {
          input.select();
          navigator.clipboard.writeText(input.value).then(() => {
            toast('✅ 已复制日历订阅链接！');
          }).catch(() => {
            toast('请手动全选复制链接');
          });
        }
      });
    }

    const calClose = document.getElementById('calCloseBtn');
    if (calClose) calClose.addEventListener('click', closeCalendarModal);
    const calModal = document.getElementById('calendarModal');
    if (calModal) {
      calModal.addEventListener('click', (e) => {
        if (e.target === calModal) closeCalendarModal();
      });
    }

    const btnTestBark = document.getElementById('btnTestBarkPush');
    if (btnTestBark) {
      btnTestBark.addEventListener('click', async () => {
        const input = document.getElementById('settingBarkWebhook');
        const webhook = (input?.value || '').trim();
        if (!webhook) {
          toast('请先在输入框中填入你的 Bark 推送链接或 Key');
          return;
        }
        toast('正在向你的 iPhone 发送测试通知...');
        try {
          const res = await fetch('/api/test_push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ webhook })
          }).then(r => r.json());

          if (res.success) {
            toast('🎉 测试推送已发出！请点亮 iPhone 检查锁屏通知');
          } else {
            toast('发送失败: ' + (res.error || '请检查 Bark Key'));
          }
        } catch(e) {
          toast('请求失败，请检查网络');
        }
      });
    }

    setInterval(checkUpcomingTaskAlerts, 15000);
    setTimeout(checkUpcomingTaskAlerts, 3000);
  }

  // ---- 🗑️ 数据回收站（误删一键找回） ---- //
  let currentTrashTab = 'all';
  let cachedTrashItems = [];

  window.openTrashModal = async function() {
    const modal = document.getElementById('trashModal');
    if (!modal) return;
    modal.hidden = false;
    modal.style.display = 'flex';
    currentTrashTab = 'all';
    updateTrashTabsUI();
    await loadTrashData();
  };

  window.closeTrashModal = function() {
    const modal = document.getElementById('trashModal');
    if (modal) {
      modal.hidden = true;
      modal.style.display = 'none';
    }
  };

  window.switchTrashTab = function(tab) {
    currentTrashTab = tab;
    updateTrashTabsUI();
    renderTrashItems();
  };

  function updateTrashTabsUI() {
    document.querySelectorAll('.trash-tab-btn').forEach(btn => {
      if (btn.getAttribute('data-tab') === currentTrashTab) {
        btn.classList.add('active');
        btn.style.background = 'var(--primary, #2563eb)';
        btn.style.color = '#fff';
      } else {
        btn.classList.remove('active');
        btn.style.background = 'transparent';
        btn.style.color = 'inherit';
      }
    });
  }

  async function loadTrashData() {
    const container = document.getElementById('trashListContainer');
    if (container) {
      container.innerHTML = '<div style="text-align: center; color: var(--muted, #64748b); padding: 30px 0; font-size: 0.85rem;">⏳ 正在读取回收站记录...</div>';
    }
    try {
      const endpoints = [
        { table: 'planner_tasks', type: 'planner', name: '日程待办', icon: '📅' },
        { table: 'money_records', type: 'money', name: '记账记录', icon: '💰' },
        { table: 'fitness_logs', type: 'fitness', name: '饮食身体', icon: '🥗' },
        { table: 'habits', type: 'habits', name: '习惯打卡', icon: '🌱' },
        { table: 'shopping_items', type: 'shopping', name: '购物清单', icon: '🛒' },
        { table: 'anniversaries', type: 'anniv', name: '生日纪念', icon: '🎂' },
        { table: 'media_records', type: 'media', name: '书影音', icon: '🎬' }
      ];

      const results = await Promise.all(endpoints.map(async ep => {
        try {
          const res = await fetch(`/api/${ep.table}?include_deleted=1`);
          if (res.ok) {
            const rows = await res.json();
            return (rows || [])
              .filter(r => r && (r.deleted_at || r._deleted))
              .map(r => {
                let title = r.title || r.name || r.note || '未命名事项';
                if (ep.type === 'fitness') {
                  const infoParts = [];
                  if (Number(r.weight) > 0) infoParts.push(`体重 ${r.weight}kg`);
                  if (Number(r.intake_calories) > 0) infoParts.push(`摄入 ${r.intake_calories}kcal`);
                  if (Number(r.burn_calories) > 0) infoParts.push(`活动消耗 ${r.burn_calories}kcal`);
                  if (Number(r.steps) > 0) infoParts.push(`${r.steps}步`);
                  if (!infoParts.length && Number(r.calories) > 0) infoParts.push(`热量 ${r.calories}kcal`);
                  title = `身体记录：${r.date || ''} (${infoParts.join(' · ') || '无数值'})`;
                }
                return {
                  ...r,
                  title,
                  _table: ep.table,
                  _typeName: ep.name,
                  _typeKey: ep.type,
                  _icon: ep.icon
                };
              });
          }
        } catch(e) {}
        return [];
      }));

      // 结合本地缓存的 state.trash（确保无论是否联网或示例数据，删完都能立刻在回收站看到）
      const localTrash = (state.trash || []).map(it => {
        const typeKey = it._typeKey || (it.type === 'planner' ? 'planner' : (it.type === 'money' ? 'money' : ((it.type === 'fitness' || it.type === 'meal') ? 'fitness' : (it.type === 'habits' ? 'habits' : (it.type === 'home' ? 'shopping' : (it.type === 'anniv' ? 'anniv' : (it.type === 'media' ? 'media' : 'planner')))))));
        const typeName = it._typeName || (it.type === 'planner' ? '日程待办' : (it.type === 'money' ? '记账记录' : (it.type === 'fitness' ? '身体记录' : (it.type === 'meal' ? '餐食记录' : (it.type === 'habits' ? '习惯打卡' : (it.type === 'home' ? '购物清单' : (it.type === 'anniv' ? '生日纪念' : '生活记录')))))));
        const icon = it._icon || (it.type === 'planner' ? '📅' : (it.type === 'money' ? '💰' : ((it.type === 'fitness' || it.type === 'meal') ? '🥗' : (it.type === 'habits' ? '🌱' : (it.type === 'home' ? '🛒' : (it.type === 'anniv' ? '🎂' : '📝'))))));
        const tbl = it._table || (it.type === 'planner' ? 'planner_tasks' : (it.type === 'money' ? 'money_records' : ((it.type === 'fitness' || it.type === 'meal') ? 'fitness_logs' : (it.type === 'habits' ? 'habits' : (it.type === 'home' ? 'shopping_items' : (it.type === 'anniv' ? 'anniversaries' : 'planner_tasks'))))));
        return {
          ...it,
          _table: tbl,
          _typeName: typeName,
          _typeKey: typeKey,
          _icon: icon
        };
      });

      const allItems = [...results.flat(), ...localTrash];
      const seen = new Set();
      cachedTrashItems = allItems.filter(item => {
        const key = `${item._table || ''}_${item.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).sort((a, b) => {
        const da = a.deleted_at || '';
        const db = b.deleted_at || '';
        return db.localeCompare(da);
      });

      renderTrashItems();
    } catch(err) {
      if (container) {
        container.innerHTML = `<div style="text-align: center; color: #ef4444; padding: 20px; font-size: 0.85rem;">加载回收站失败: ${err.message || '网络异常'}</div>`;
      }
    }
  }

  function renderTrashItems() {
    const container = document.getElementById('trashListContainer');
    if (!container) return;
    
    let items = cachedTrashItems;
    if (currentTrashTab !== 'all') {
      items = items.filter(it => it._typeKey === currentTrashTab);
    }

    const countLabel = document.getElementById('trashCountLabel');
    if (countLabel) {
      countLabel.textContent = `共 ${items.length} 条已删除记录`;
    }

    if (!items.length) {
      container.innerHTML = `
        <div style="text-align: center; color: var(--muted, #64748b); padding: 48px 10px; font-size: 0.85rem;">
          <div style="font-size: 2.2rem; margin-bottom: 10px;">✨</div>
          <strong style="font-size: 0.95rem; display: block; margin-bottom: 4px;">当前回收站为空</strong>
          <div style="font-size: 0.76rem; opacity: 0.75;">没有标记删除的记录，放心地继续生活吧</div>
        </div>
      `;
      return;
    }

    container.innerHTML = items.map(item => {
      let title = item.title || item.name || item.remark || item.note || '未命名事项';
      let subInfo = '';
      if (item._typeKey === 'money') {
        const amt = item.amount != null ? (item.type === 'income' ? `+¥${item.amount}` : `-¥${item.amount}`) : '';
        title = `${amt} ${item.category || ''} ${title}`.trim();
      } else if (item._typeKey === 'anniv') {
        title = `${item.target || item.title || item.name || ''} 的${item.type === 'birthday' ? '生日' : '纪念日'}: ${item.date || ''}`;
      } else if (item._typeKey === 'habits') {
        title = `习惯：${item.name || item.title || '习惯'}`;
        if (item.target) title += ` (目标 ${item.target} ${item.unit || '次'})`;
      } else if (item._typeKey === 'fitness') {
        if (item.mealData) {
          title = `餐食：${item.mealData.name || item.name} · ${item.mealData.calories || 0} kcal`;
          if (Array.isArray(item.mealData.items) && item.mealData.items.length) {
            subInfo = item.mealData.items.map(it => `${it.name} ${it.grams || it.portion || ''}`).join('、');
          }
        } else {
          title = `身体记录：${item.date || ''} (体重 ${item.weight || (item.data && item.data.weight) || '-'}kg, 热量 ${item.calories || (item.data && item.data.calories) || '-'}kcal)`;
        }
      }

      const delTime = item.deleted_at ? String(item.deleted_at).replace('T', ' ').slice(0, 19) : '近期删除';

      return `
        <div class="trash-item-card">
          <div style="flex: 1; min-width: 0;">
            <div style="font-size: 0.88rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text, #1e293b); display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 1.05rem; line-height: 1;">${item._icon}</span>
              <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(title)}</span>
            </div>
            ${subInfo ? `<div style="font-size: 0.74rem; color: var(--muted, #64748b); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">包含: ${escapeHtml(subInfo)}</div>` : ''}
            <div style="font-size: 0.72rem; color: var(--muted, #64748b); margin-top: 3px; display: flex; align-items: center; gap: 6px;">
              <span class="trash-item-badge">${item._typeName}</span>
              <span>·</span>
              <span>删除于 ${delTime}</span>
            </div>
          </div>
          <div style="display: flex; gap: 6px; align-items: center; flex-shrink: 0;">
            <button type="button" class="btn ghost compact" onclick="window.restoreDeletedItem('${item._table}', '${item.id}')" style="font-size: 0.76rem; padding: 5px 9px; border-color: #10b981; color: #059669; font-weight: 600; white-space: nowrap; border-radius: 6px; cursor: pointer;" title="恢复并放回原清单">
              ↩️ 恢复
            </button>
            <button type="button" class="btn ghost compact" onclick="window.permanentDeleteItem('${item._table}', '${item.id}')" style="font-size: 0.76rem; padding: 5px 9px; border-color: #f43f5e; color: #e11d48; font-weight: 600; white-space: nowrap; border-radius: 6px; cursor: pointer;" title="彻底从数据库抹除">
              🗑️ 彻底删除
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  window.restoreDeletedItem = async function(table, id) {
    try {
      toast('正在找回数据...');
      // 1. 本地 state.trash 恢复
      const localIdx = (state.trash || []).findIndex(it => String(it.id) === String(id));
      if (localIdx >= 0) {
        const localItem = state.trash[localIdx];
        state.trash.splice(localIdx, 1);
        if (localItem.type === 'meal' || localItem.mealData) {
          const mData = localItem.mealData;
          const targetDate = localItem.recordDate || isoDate();
          let fRec = pickCanonicalDayFitnessRecord(targetDate);
          if (!fRec) {
            fRec = {
              id: 'fit_' + targetDate,
              remoteId: 'fit_' + targetDate,
              type: 'fitness',
              date: targetDate,
              createdAt: Date.now(),
              sample: false,
              data: { meals: [], calories: 0, intake_calories: 0, burn_calories: 0, steps: 0, duration: 0, weight: getLatestValidWeight(), bodyFat: null, note: '' }
            };
            state.records.unshift(fRec);
          }
          fRec.data = fRec.data || {};
          fRec.data.meals = parseMealsArray(fRec.data.meals);
          if (!fRec.data.meals.some(m => m.id === mData.id)) {
            fRec.data.meals.push(mData);
          }
          fRec.data.intake_calories = sum(fRec.data.meals, m => m.calories);
          if (!/\[习惯打卡\]/.test(String(fRec.data.note || ''))) {
            fRec.data.calories = fRec.data.intake_calories;
          }
          updateRemoteFitness(fRec);
          renderFitness();
        } else if (localItem.type === 'fitness') {
          if (!state.records.some(r => r.id === localItem.id)) {
            state.records.unshift(localItem);
          }
          updateRemoteFitness(localItem);
          renderFitness();
        } else if (localItem.type === 'habits') {
          const hData = localItem.habitData || { id: localItem.id, name: localItem.name, type: 'check', target: 1, unit: '次', tone: 'sage', entries: {} };
          if (!state.habits.some(h => h.name === hData.name)) {
            state.habits.push(hData);
          }
          if (Array.isArray(state.settings.hiddenHabitKeys)) {
            state.settings.hiddenHabitKeys = state.settings.hiddenHabitKeys.filter(k => k !== hData.key);
          }
        } else if (localItem.type === 'anniv') {
          if (!state.anniversaries.some(a => a.id === localItem.id)) {
            state.anniversaries.push(localItem.annivData || localItem);
          }
        } else if (localItem.type === 'plan') {
          if (!state.settings.weeklyPlan.some(p => p.id === localItem.id)) {
            state.settings.weeklyPlan.push(localItem.planData || localItem);
          }
        } else {
          if (!state.records.some(r => r.id === localItem.id)) {
            state.records.unshift(localItem);
          }
        }
        saveState();
        renderAll();
      }

      // 2. 服务器恢复
      if (table && table !== 'weekly_plan' && !String(id).startsWith('meal_') && !String(id).startsWith('food_')) {
        try {
          await fetch(`/api/${table}/${id}/restore`, { method: 'POST' });
        } catch(e) {}
      }

      toast('🎉 找回成功！数据已恢复');
      cachedTrashItems = cachedTrashItems.filter(it => !(it._table === table && String(it.id) === String(id)));
      renderTrashItems();
      pullAllRemote(function(ok) {
        if (ok) {
          saveState();
          renderAll();
        }
      });
      if (table === 'money_records' && window.FinanceWorkbench?.refresh) {
        window.FinanceWorkbench.refresh();
      }
    } catch(err) {
      toast('网络请求失败: ' + err.message, true);
    }
  };

  window.permanentDeleteItem = async function(table, id) {
    if (!confirm('确定要彻底永久删除此记录吗？删除后将无法恢复！')) return;
    try {
      toast('正在永久删除...');
      // 1. 本地 state.trash 移除
      const localIdx = (state.trash || []).findIndex(it => String(it.id) === String(id));
      if (localIdx >= 0) {
        state.trash.splice(localIdx, 1);
        saveState();
      }

      // 2. 服务端硬删除 (?hard=1)
      if (table && table !== 'weekly_plan' && !String(id).startsWith('meal_') && !String(id).startsWith('food_')) {
        try {
          await fetch(`/api/${table}/${id}?hard=1`, { method: 'DELETE' });
        } catch(e) {}
      }

      toast('🗑️ 已彻底永久删除');
      cachedTrashItems = cachedTrashItems.filter(it => !(it._table === table && String(it.id) === String(id)));
      renderTrashItems();
      if (table === 'money_records' && window.FinanceWorkbench?.refresh) {
        window.FinanceWorkbench.refresh();
      }
    } catch(err) {
      toast('永久删除失败: ' + err.message, true);
    }
  };

  window.emptyTrash = async function() {
    let items = cachedTrashItems;
    if (currentTrashTab !== 'all') {
      items = items.filter(it => it._typeKey === currentTrashTab);
    }
    if (!items.length) {
      toast('当前分类回收站为空');
      return;
    }
    const tabLabels = {
      all: '全部',
      planner: '📅 日程',
      money: '💰 记账',
      fitness: '🥗 饮食身体',
      habits: '🌱 习惯',
      shopping: '🛒 物品',
      anniv: '🎂 纪念日',
      media: '🎬 书影音'
    };
    const tabName = tabLabels[currentTrashTab] || '当前分类';
    if (!confirm(`确定彻底清空【${tabName}】的 ${items.length} 条回收站记录吗？\n此操作将从数据库和本地永久彻底抹除，无法撤销！`)) return;

    try {
      toast('正在清空回收站...');
      // 1. 本地 state.trash 移除对应分类项
      state.trash = (state.trash || []).filter(it => {
        if (currentTrashTab === 'all') return false;
        const itType = it._typeKey || (it.type === 'fitness' || it.type === 'meal' ? 'fitness' : it.type);
        return itType !== currentTrashTab;
      });
      saveState();

      // 2. 服务端硬删除
      if (currentTrashTab === 'all') {
        await fetch('/api/trash/empty', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      } else {
        const tableMap = {
          planner: 'planner_tasks',
          money: 'money_records',
          fitness: 'fitness_logs',
          habits: 'habits',
          shopping: 'shopping_items',
          anniv: 'anniversaries',
          media: 'media_records'
        };
        const targetTable = tableMap[currentTrashTab];
        if (targetTable) {
          await fetch('/api/trash/empty', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table: targetTable }) });
        }
      }

      toast('🗑️ 回收站已彻底清空');
      await loadTrashData();
      if (window.FinanceWorkbench?.refresh) window.FinanceWorkbench.refresh();
    } catch(err) {
      toast('清空回收站失败: ' + err.message, true);
    }
  };

  // ---- 认证门禁与多账号/游客沙盒回调对接 ---- //
  window.onAtomAuthSuccess = function(user) {
    try {
      LOCAL_ONLY = false;
      STORAGE_KEY = getActiveStorageKey();
      state = loadState();
      if (user) {
        purgeSampleData(state);
      }
      restoreDrafts();
      renderAll();
      pullAllRemote(function(ok) {
        if (ok) {
          saveState();
          renderAll();
        }
      });
      if (window.FinanceWorkbench) {
        if (typeof window.FinanceWorkbench.init === 'function') window.FinanceWorkbench.init();
        else if (typeof window.FinanceWorkbench.refresh === 'function') window.FinanceWorkbench.refresh();
      }
    } catch (e) {
      console.error('[auth] onAtomAuthSuccess error:', e);
    }
  };

  window.onAtomAuthRequired = function() {
    LOCAL_ONLY = true;
  };

  window.onAtomEnterGuest = function() {
    LOCAL_ONLY = true;
    STORAGE_KEY = 'daily_atlas_state_v2_guest';
    state = makeInitialState();
    saveState();
    restoreDrafts();
    renderAll();
    if (window.FinanceWorkbench?.refresh) {
      window.FinanceWorkbench.refresh();
    }
  };

  window.addEventListener('online', function() {
    console.log('[network] Browser online event detected');
    if (window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest) {
      LOCAL_ONLY = false;
      syncPendingQueue();
      pullAllRemote(function(ok) { if (ok) { saveState(); renderAll(); } });
    }
  });

  function init(){const now=new Date(),weekdays=['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];document.getElementById('todayLabel').textContent=LANG==='en'?new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',weekday:'long'}).format(now):`${now.getMonth()+1} 月 ${now.getDate()} 日 · ${weekdays[now.getDay()]}`;setDateDefaults();updateMoneyCategories();restoreDrafts();bindForms();bindEvents();setupVoiceAssistant();setupNotificationSystem();renderAll();switchView(document.getElementById(`view-${location.hash.slice(1)}`)?location.hash.slice(1):'dashboard');if(!dataCorrupted)saveState();if(window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest){LOCAL_ONLY=false;purgeSampleData(state);pullAllRemote(function(ok){ if(ok){ saveState(); renderAll(); } });setInterval(function(){ if(window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest) syncPendingQueue(); }, 30000);}else{LOCAL_ONLY=true;}}
  window.addEventListener('hashchange', () => {
    const viewName = location.hash.slice(1);
    if (document.getElementById(`view-${viewName}`)) switchView(viewName);
  });
  startI18n();
  document.addEventListener('DOMContentLoaded',init);
})();

  


document.addEventListener('DOMContentLoaded', () => {
  const navWrap = document.getElementById('nav-logo-wrap');
  const navLink = document.querySelector('.navbar-logo-link');
  const seg_l = document.getElementById('nav_seg_l');
  const seg_r = document.getElementById('nav_seg_r');
  const seg_c = document.getElementById('nav_seg_c');

  if (navWrap && seg_l && seg_r && seg_c) {
    navWrap.style.opacity = '1';

    const playCoinFlip = () => {
      if(navWrap.getAnimations) navWrap.getAnimations().forEach(a => a.cancel());
      navWrap.animate([
        { opacity: 0, transform: 'perspective(600px) rotateY(-180deg) scale(0.5)' },
        { opacity: 1, transform: 'perspective(600px) rotateY(10deg) scale(1.05)', offset: 0.65 },
        { opacity: 1, transform: 'perspective(600px) rotateY(-5deg) scale(0.98)', offset: 0.82 },
        { opacity: 1, transform: 'perspective(600px) rotateY(2deg) scale(1.01)', offset: 0.92 },
        { opacity: 1, transform: 'perspective(600px) rotateY(0deg) scale(1)' }
      ], { duration: 1000, easing: 'ease-out', fill: 'forwards' });
    };
    
    setTimeout(playCoinFlip, 1000);
    navWrap.addEventListener('mouseenter', playCoinFlip);
    
    if (navLink) {
      navLink.addEventListener('touchstart', (e) => {
        playCoinFlip();
        navLink.classList.add('touch-active');
      }, { passive: true });
      navLink.addEventListener('touchend', () => {
        setTimeout(() => navLink.classList.remove('touch-active'), 4000);
      }, { passive: true });
    }

    seg_l.animate([
      { opacity: 0, transform: 'translateX(-40px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });

    seg_r.animate([
      { opacity: 0, transform: 'translateX(40px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });

    seg_c.animate([
      { opacity: 0, transform: 'translateY(-40px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });
  }
});
