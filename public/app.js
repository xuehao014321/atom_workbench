// Core Workbench Runtime (modularized with /js/*.js)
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

  function applyHabitDefinitionsRows(rows, { skipRender = false } = {}) {
    if (Array.isArray(rows) && rows.length > 0) {
      const modeToType = { 'boolean': 'check', 'check': 'check', 'counter': 'counter', 'duration': 'number', 'number': 'number' };
      const validTones = new Set(['sage', 'terracotta', 'sand', 'plum']);
      const existingById = new Map((state.habits || []).map(h => [h.id, h]));
      const existingByName = new Map((state.habits || []).map(h => [h.name, h]));
      const nextHabits = [];
      const seenIds = new Set();
      rows.forEach((rh, idx) => {
        if (!rh || rh.deleted_at) return;
        const existing = existingById.get(rh.id) || existingByName.get(rh.name);
        const defMatch = HABIT_DEFS.find(d => d.name === rh.name || `habit-${d.key}` === rh.id);
        const tone = validTones.has(rh.icon) ? rh.icon : (existing?.tone || defMatch?.tone || 'sage');
        const merged = {
          ...(defMatch || {}),
          ...(existing || {}),
          id: rh.id,
          key: existing?.key || defMatch?.key || `custom-${rh.id || idx}`,
          name: rh.name || existing?.name || '习惯',
          type: modeToType[rh.mode] || existing?.type || defMatch?.type || 'check',
          target: Number(rh.target) > 0 ? Number(rh.target) : (existing?.target || defMatch?.target || 1),
          unit: rh.unit || existing?.unit || defMatch?.unit || '次',
          tone,
          entries: existing?.entries || {},
          sample: false
        };
        nextHabits.push(merged);
        seenIds.add(merged.id);
      });
      // 保留仅在本地新建但尚未同步的自定义习惯
      (state.habits || []).forEach(h => {
        if (h && h._syncPending && !seenIds.has(h.id)) {
          nextHabits.push(h);
        }
      });
      state.habits = nextHabits;
    }
    if (!skipRender) {
      saveState();
      renderHabits();
      renderHabitManageList();
    }
  }

  async function syncHabitDefinitions() {
    try {
      const res = await fetch('/api/habits');
      if (res.ok) {
        const rows = await res.json();
        applyHabitDefinitionsRows(rows);
      } else {
        saveState();
        renderHabits();
        renderHabitManageList();
      }
    } catch(e) {}
  }

  function applyRemoteSettingsPayload(s, { skipRender = false } = {}) {
    if (!s || typeof s !== 'object') return;
    state.settings = state.settings || {};
    if (s.brand_name || s.brand_tagline) {
      state.settings.brand = {
        ...(state.settings.brand || { name: '日常集', avatar: '日', tagline: '生活有迹可循', theme: 'plum' }),
        ...(s.brand_name ? { name: s.brand_name } : {}),
        ...(s.brand_tagline ? { tagline: s.brand_tagline } : {})
      };
    }
    const fp = s.fitness_profile;
    if (fp && typeof fp === 'object' && Object.keys(fp).length > 0) {
      state.settings.fitnessProfile = {
        ...(state.settings.fitnessProfile || {}),
        ...fp
      };
    }
    if (!skipRender) {
      saveState();
      applyBrand();
      renderFitness();
    }
  }

  async function syncRemoteSettings() {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) return;
      const s = await res.json();
      applyRemoteSettingsPayload(s);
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
    if (typeof db.bootstrap === 'function' && typeof db.transformRows === 'function') {
      db.bootstrap().then(function(payload) {
        if (payload.settings) applyRemoteSettingsPayload(payload.settings, { skipRender: true });
        if (Array.isArray(payload.habits)) applyHabitDefinitionsRows(payload.habits, { skipRender: true });
        if (Array.isArray(payload.anniversaries) && typeof applyAnniversariesRows === 'function') {
          applyAnniversariesRows(payload.anniversaries, { skipRender: true });
        }
        if (Array.isArray(payload.money_records)) mergeMoney(db.transformRows('money_records', payload.money_records));
        if (Array.isArray(payload.habit_logs)) mergeHabit(db.transformRows('habit_logs', payload.habit_logs));
        if (Array.isArray(payload.planner_tasks)) mergePlan(db.transformRows('planner_tasks', payload.planner_tasks));
        if (Array.isArray(payload.fitness_logs)) mergeFitness(db.transformRows('fitness_logs', payload.fitness_logs));
        if (Array.isArray(payload.shopping_items)) mergeShopping(db.transformRows('shopping_items', payload.shopping_items));
        if (Array.isArray(payload.media_records)) mergeMedia(db.transformRows('media_records', payload.media_records));
        syncPendingQueue();
        if (cb) cb(true);
      }).catch(function() {
        pullAllRemoteLegacy(cb);
      });
      return;
    }
    pullAllRemoteLegacy(cb);
  }

  function pullAllRemoteLegacy(cb){
    if (!ONLINE || LOCAL_ONLY) { if(cb) cb(false); return; }
    if (typeof syncAnniversaries === 'function') syncAnniversaries();
    syncRemoteSettings();
    const habitDefsPromise = syncHabitDefinitions();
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
    dbFetchAll(DB_HABIT, function(rows){
      Promise.resolve(habitDefsPromise).finally(function(){
        if(rows){ mergeHabit(rows); oneDone(true); } else oneDone(false);
      });
    });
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
    const nt = String(r.data?.note || '');
    return /示例|sample/i.test(nt);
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
    return Number(rec?.data?.weight) || Number(state.settings?.fitnessProfile?.startWeight) || 65.0;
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
      return (!r.remoteId || r._syncPending) && !remoteIds.has(r.remoteId || r.id);
    });
    state.records = state.records.filter(function(r){return r.type!=='fitness';}).concat(remoteRecords).concat(unsynced);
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

  function pushEntity(dbId, rec, props, cb) {
    if (!ONLINE || LOCAL_ONLY) { rec._syncPending = true; if (cb) cb(false); return; }
    props.id = rec.remoteId || rec.id;
    dbAdd(dbId, props, rid => {
      rec._syncPending = !rid;
      if (rid) rec.remoteId = rid;
      saveState();
      if (cb) cb(Boolean(rid), rid);
    });
  }

  function pushMoney(rec, cb) {
    const d = rec.data || {};
    pushEntity(DB_MONEY, rec, {
      "日期": { date: rec.date }, "分类": { text: d.category || "" }, "金额": { currency: d.amount || 0 },
      "备注": { text: (d.flow === 'income' ? '收入：' : '') + (d.note || "") },
      __money: { ...d, id: rec.remoteId || rec.id, date: rec.date, currency: d.currency || 'CNY' }
    }, cb);
  }

  function pushHabit(h, date) {
    if (!ONLINE || LOCAL_ONLY) return;
    dbAdd(DB_HABIT, {
      habit_id: h.id || ('habit-' + h.key), "日期": { date }, "习惯": { text: h.name || "" },
      "数值": { number: Number(h.entries[date] || 0) }, "目标": { number: Number(h.target || 1) }, "备注": { text: h.unit || "" }
    });
  }

  function pushPlan(rec, cb) {
    const d = rec.data || {};
    const props = {
      "日期": { date: rec.date }, "内容": { text: d.title || "" }, "类型": { text: d.list || "生活" },
      "状态": { text: d.done ? "已完成" : (d.status === 'skipped' ? "已翻篇" : "待完成") },
      "时间": { text: d.time || "" }, "开始时间": { text: d.start_time || d.time || "" }, "结束时间": { text: d.end_time || "" },
      "持续时长": { number: d.duration || 0 }, "备注": { text: d.note || "" }, "优先级": { text: d.priority || "normal" },
      "提醒": { checkbox: Boolean(d.remind) }
    };
    if (d.repeat_type) props["重复"] = { text: d.repeat_type };
    if (d.recurring_id) props["周期ID"] = { text: d.recurring_id };
    if (d.status) props["status"] = d.status;
    if (d.skip_reason) props["skip_reason"] = d.skip_reason;
    if (d.skip_type) props["skip_type"] = d.skip_type;
    pushEntity(DB_PLAN, rec, props, cb);
  }

  const fitnessProps = rec => ({
    "日期": { date: rec.date },
    "体重": { number: (rec.data.weight && Number(rec.data.weight) > 0) ? Number(rec.data.weight) : null },
    "体脂率": { number: (rec.data.bodyFat && Number(rec.data.bodyFat) > 0) ? Number(rec.data.bodyFat) : null },
    "备注": { text: rec.data.note || "" }, "热量": { number: rec.data.calories || 0 },
    "burn_calories": rec.data.burn_calories || 0, "intake_calories": rec.data.intake_calories || 0,
    "steps": rec.data.steps || 0, "meals": JSON.stringify(rec.data.meals || []), "运动": { number: rec.data.duration || 0 }
  });
  function pushFitness(rec, cb) { pushEntity(DB_FITNESS, rec, fitnessProps(rec), cb); }

  function pushShopping(rec, cb) {
    pushEntity(DB_SHOPPING, rec, {
      "物品名称": { text: rec.data.name || "" }, "数量": { number: parseInt(rec.data.quantity) || 0 },
      "预估价格": { currency: rec.data.price || 0 }, "是否已买": { select: rec.data.bought ? "已买" : "待买" },
      "备注": { text: rec.data.note || "" }
    }, cb);
  }

  function pushMedia(item, cb) {
    const typeMap = {'书':'书籍','电影':'电影','剧':'电视剧','番':'动漫'};
    const statusMap = {'想看':'想看','在看':'在看','看完':'看过','弃了':'在看'};
    pushEntity(DB_MEDIA, item, {
      "标题": { text: item.name || "" }, "类型": { select: typeMap[item.type] || "电影" },
      "状态": { select: statusMap[item.status] || "想看" }, "评分": { number: item.rating || 0 }, "短评": { text: item.review || "" }
    }, cb);
  }

  function syncPendingQueue() {
    if (!ONLINE || LOCAL_ONLY || !window.ATOM_AUTH?.authenticated || window.ATOM_AUTH?.isGuest) return;
    const pushMap = { planner: pushPlan, money: pushMoney, fitness: pushFitness, home: pushShopping };
    (state.records || []).forEach(rec => { if (!rec.sample && (!rec.remoteId || rec._syncPending)) pushMap[rec.type]?.(rec); });
    (state.mediaItems || []).forEach(item => { if (!item.sample && (!item.remoteId || item._syncPending)) pushMedia(item); });
  }

  const updRemote = (dbId, rec, props, useIdFallback = true) => {
    const rid = useIdFallback ? (rec.remoteId || rec.id) : rec.remoteId;
    if (ONLINE && !LOCAL_ONLY && rid) dbUpdate(dbId, rid, props);
  };
  const delRemote = (dbId, rid) => { if (rid) dbDelete(dbId, rid); };

  function updateRemoteMoney(rec) {
    const d = rec.data || {};
    updRemote(DB_MONEY, rec, { "分类": { text: d.category || "" }, "金额": { currency: d.amount || 0 }, "备注": { text: (d.flow === 'income' ? '收入：' : '') + (d.note || "") }, __money: { ...d, date: rec.date, currency: d.currency || 'CNY' } }, false);
  }
  function deleteRemoteMoney(rid) { delRemote(DB_MONEY, rid); }

  function updateRemotePlan(rec) {
    const isSk = !rec.data.done && rec.data.status === 'skipped';
    updRemote(DB_PLAN, rec, { "状态": { text: rec.data.done ? "已完成" : (isSk ? "已翻篇" : "待完成") }, done: rec.data.done ? 1 : 0, status: rec.data.done ? 'done' : (isSk ? 'skipped' : 'pending'), skip_reason: isSk ? (rec.data.skip_reason || '') : '', skip_type: isSk ? (rec.data.skip_type || 'objective') : '', date: rec.date });
  }
  function deleteRemotePlan(rid) { delRemote(DB_PLAN, rid); }

  function updateRemoteFitness(rec) { updRemote(DB_FITNESS, rec, fitnessProps(rec)); }
  function deleteRemoteFitness(rid) { delRemote(DB_FITNESS, rid); }

  function updateRemoteShopping(rec) {
    const d = rec.data || {};
    updRemote(DB_SHOPPING, rec, { "是否已买": { select: d.bought ? "已买" : "待买" }, bought: d.bought ? 1 : 0, "物品名称": { text: d.name || "" }, "数量": { text: String(d.quantity || "") }, "预估价格": { number: d.price || 0 }, "分类": { text: d.category || "日用品" }, "优先级": { text: d.priority || "normal" }, "备注": { text: d.note || "" } });
  }
  function deleteRemoteShopping(rid) { delRemote(DB_SHOPPING, rid); }

  function updateRemoteMedia(item) {
    const statusMap = {'想看':'想看','在看':'在看','看完':'看完','看过':'看完','弃了':'弃了'};
    const st = statusMap[item.status] || item.status || "想看";
    updRemote(DB_MEDIA, item, { "状态": { select: st }, status: st, "评分": { number: item.rating || 0 }, rating: item.rating || 0, "短评": { text: item.review || "" }, review: item.review || "", "标题": { text: item.name || "" } });
  }
  function deleteRemoteMedia(rid) { delRemote(DB_MEDIA, rid); }

  // Modular i18n runtime loaded from /js/i18n.js
  const { LANG, EN_I18N, I18N, t, translateText, localizeSubtree, startI18n } = window.AtomI18n;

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
      sample: true,
      data: { weight: 65.0, bodyFat: null, calories: 0, duration: 0, note: '示例体重记录（可在目标设置中自定义个人身体档案）' }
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
      settings:{budget:5000,recordsSinceExport:0,moneySinceExport:0,lastExportAt:null,archiveFilter:'all',moneyFilter:'all',plannerFilter:'all',shoppingFilter:'pending',mediaView:'wall',mediaStatusFilter:'all',mediaRatingFilter:0,hiddenHabitKeys:[],brand:{name:'日常集',avatar:'日',tagline:'生活有迹可循',theme:'plum'},fitnessProfile:{height:170,target:65,startWeight:65,age:25,birthday:'',sex:'male',activity:1.55},weeklyPlan:DEFAULT_PLAN.map(x=>({...x}))}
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
    const defaultHabits = [
      { key: 'water', name: '喝水', nameEn: 'Drink water', type: 'counter', target: 8, unit: '杯', tone: 'sage' },
      { key: 'exercise', name: '运动', nameEn: 'Exercise', type: 'check', target: 1, unit: '次', tone: 'terracotta' },
      { key: 'english', name: '英语', nameEn: 'English', type: 'check', target: 1, unit: '次', tone: 'sand' },
      { key: 'finance_story', name: '金融小故事', nameEn: 'Finance story', type: 'check', target: 1, unit: '次', tone: 'plum' },
      { key: 'sleep_8h', name: '睡够8小时', nameEn: 'Sleep 8h', type: 'check', target: 1, unit: '次', tone: 'plum' }
    ];
    let habits;
    if (existing.length > 0) {
      const seen = new Set();
      habits = existing.filter(h => {
        if (!h || !h.name) return false;
        const k = h.id || h.key || h.name;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    } else {
      habits = defaultHabits.map(def => ({ ...def, id: `habit-${def.key}`, entries: {}, sample: false }));
    }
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
    // 仅清除带示例标记的假体重记录，绝不误删用户真实身体记录
    const cleanRecords = records.filter(record => !isSampleBogusFitness(record));
    const rawProfile = candidate.settings?.fitnessProfile || {};
    const userProfile = {
      height: Number(rawProfile.height) > 0 ? Number(rawProfile.height) : 170,
      target: Number(rawProfile.target) > 0 ? Number(rawProfile.target) : 65.0,
      startWeight: Number(rawProfile.startWeight) > 0 ? Number(rawProfile.startWeight) : 65.0,
      age: Number(rawProfile.age) > 0 ? Number(rawProfile.age) : 25,
      birthday: typeof rawProfile.birthday === 'string' ? rawProfile.birthday : '',
      sex: rawProfile.sex === 'female' ? 'female' : 'male',
      activity: Number(rawProfile.activity) > 0 ? Number(rawProfile.activity) : 1.55
    };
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
  let saveStateTimer = null;
  let hasPendingSave = false;

  function flushSaveStateNow() {
    if (saveStateTimer) {
      clearTimeout(saveStateTimer);
      saveStateTimer = null;
    }
    hasPendingSave = false;
    try {
      STORAGE_KEY = getActiveStorageKey();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      document.querySelector('.save-state')?.classList.remove('error');
      const saveTextEl = document.getElementById('saveText');
      if (saveTextEl) saveTextEl.textContent = '已自动保存';
      return true;
    } catch (error) {
      document.querySelector('.save-state')?.classList.add('error');
      const saveTextEl = document.getElementById('saveText');
      if (saveTextEl) saveTextEl.textContent = '保存失败';
      toast('存储空间不足，无法保存');
      return false;
    }
  }

  function saveState(showSaved = false, immediate = false) {
    document.querySelector('.save-state')?.classList.remove('error');
    const saveTextEl = document.getElementById('saveText');
    if (saveTextEl) saveTextEl.textContent = '已自动保存';
    if (showSaved) pulseSaved();

    if (immediate || window.__ATOM_SYNC_SAVE__) {
      return flushSaveStateNow();
    }

    hasPendingSave = true;
    if (saveStateTimer) clearTimeout(saveStateTimer);
    saveStateTimer = setTimeout(() => {
      flushSaveStateNow();
    }, 80);
    return true;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => { if (hasPendingSave) flushSaveStateNow(); });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && hasPendingSave) flushSaveStateNow();
    });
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
  const dirtyViews = new Set();
  const VIEW_RENDERERS = {
    dashboard: () => renderDashboard(),
    money: () => renderMoney(),
    habits: () => { renderHabits(); renderHabitManageList(); },
    fitness: () => renderFitness(),
    planner: () => renderPlanner(),
    home: () => renderHome(),
    media: () => renderMedia(),
    archive: () => { renderArchive(); renderBackupStatus(); }
  };

  function getActiveViewName() {
    const activeEl = document.querySelector?.('.view.active');
    return activeEl && activeEl.id ? activeEl.id.replace(/^view-/, '') : null;
  }

  function flushViewRender(view) {
    const fn = VIEW_RENDERERS[view];
    if (fn) {
      fn();
      dirtyViews.delete(view);
    }
  }

  function switchView(view){
    const target=document.getElementById(`view-${view}`);
    if(!target)return;
    document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el===target));
    document.querySelectorAll('[data-nav]').forEach(el=>el.classList.toggle('active',el.dataset.nav===view));
    document.getElementById('viewTitle').textContent=target.dataset.title||'日常集';
    if (dirtyViews.has(view)) flushViewRender(view);
    if(location.hash!==`#${view}`)history.replaceState(null,'',`#${view}`);
    scrollTo({top:0,behavior:'smooth'});
  }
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
  function inlineNoteHtml(rawText, isSample = false) {
    const text = String(rawText || '').trim();
    if (!text) return '';
    const html = isSample ? localizedHtml(text) : userHtml(text);
    return `<div class="atom-note-preview" data-note-toggle="1" role="button" tabindex="0" title="点击展开/收起完整备注"><span class="atom-note-preview-text">${html}</span></div>`;
  }
  function taskRow(record,deletable=false){
    const d=record.data||{};
    const isSkipped=!d.done&&d.status==='skipped';
    const isSubj=d.skip_type==='subjective';
    const overdue=!d.done&&!isSkipped&&record.date<isoDate();
    const title=record.sample?(LANG==='en'&&d.titleEn?d.titleEn:localizedHtml(d.title)):userHtml(d.title);
    const hasNote=Boolean(String(d.note||d.detail||'').trim());
    const noteFlagHtml=hasNote?'<span class="task-note-flag" title="有备注 · 点击查看详情" aria-label="有备注">📝</span>':'';
    const inlineNote = inlineNoteHtml(d.note || d.detail, record.sample);
    const rowCls=`task-row ${hasNote?'has-note':''} ${d.done?'done':''} ${isSkipped?`skipped ${isSubj?'skipped-subjective':'skipped-objective'}`:''} ${overdue?'overdue':''}`;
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
    return`<div class="${rowCls}" data-task-id="${record.id}"><button class="${checkCls}" data-action="toggle-task" data-id="${record.id}" aria-label="${t('切换完成状态')}" title="${d.done?'点击取消完成':'点击标记完成'}">${checkInner}</button><span class="task-title" data-action="edit-task" data-id="${record.id}" style="cursor:pointer;" title="${hasNote?'有备注 · 点击查看或编辑':'点击编辑日程'}">${title}${noteFlagHtml} <i class="list-tag">${localizedHtml(d.list||d.category||'生活')}</i><small>${escapeHtml(formatTaskTime(d))}${d.remind&&!d.done&&!isSkipped?` · ${t('到时提醒')}`:''}</small></span>${statusActionHtml}<button type="button" class="task-edit-trigger-btn" data-action="edit-task" data-id="${record.id}" title="编辑日程" style="background:none;border:none;cursor:pointer;padding:4px 6px;font-size:13px;opacity:0.6;display:inline-flex;align-items:center;">✏️</button><span class="priority-flag ${d.priority==='high'?'high':''}"></span>${deletable?`<button class="delete-btn" data-action="delete" data-id="${record.id}" aria-label="${t('删除')}">${icon('i-trash')}</button>`:''}${inlineNote}</div>`;
  }
  function recordRow(record){const meta=TYPE_META[record.type]||TYPE_META.home;const flowClass=record.type==='money'?record.data.flow:'';const editBtn=record.type==='fitness'?`<button type="button" class="task-edit-trigger-btn" data-action="edit-fitness" data-id="${record.id}" title="编辑记录" style="background:none;border:none;cursor:pointer;padding:4px 6px;font-size:13px;opacity:0.7;display:inline-flex;align-items:center;">✏️</button>`:'';return`<div class="record-row"><span class="record-icon ${meta.tone}">${icon(meta.icon)}</span><span class="record-main"><strong>${recordTitleHtml(record)}</strong><small>${escapeHtml(formatDateHeading(record.date))} · ${recordDetailHtml(record)}</small></span><span class="record-amount ${flowClass}">${escapeHtml(valueFor(record))}</span>${editBtn}<button class="delete-btn" data-action="delete" data-id="${record.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></div>`;}

  function habitNameHtml(habit){const def=HABIT_DEFS.find(d=>d.key===habit.key);if(def)return escapeHtml(resolveHabitName(def));return habit.sample?localizedHtml(habit.name):userHtml(habit.name);}
  function habitDone(habit,date=isoDate()){return Number(habit.entries?.[date]||0)>=Number(habit.target||1);}
  function habitStreak(habit){let streak=0;const cursor=new Date();while(habitDone(habit,isoDate(cursor))){streak++;cursor.setDate(cursor.getDate()-1);}return streak;}
  function habitBestStreak(habit){let best=0,current=0;Object.keys(habit.entries||{}).sort().forEach((date,index,dates)=>{if(!habitDone(habit,date)){current=0;return;}const previous=dates[index-1];current=previous&&Math.round((new Date(date)-new Date(previous))/86400000)===1?current+1:1;best=Math.max(best,current);});return best;}

  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  function renderDashboard() {
    const today = isoDate(), month = today.slice(0, 7);
    const monthExpense = sum(state.records.filter(r => r.type === 'money' && r.date.startsWith(month) && r.data.flow === 'expense'), r => r.data.amount);
    const todayTasks = sortedRecords('planner').filter(r => r.date === today), doneTasks = todayTasks.filter(r => r.data.done).length;
    const completed = state.habits.filter(h => habitDone(h)).length;
    const fitnessToday = state.records.some(r => r.type === 'fitness' && r.date === today);
    const score = Math.min(100, Math.max(60, Math.round(60 + (state.habits.length ? completed / state.habits.length : 0) * 20 + (todayTasks.length ? doneTasks / todayTasks.length : 0) * 12 + (fitnessToday ? 8 : 0))));
    setTxt('lifeScore', score);
    setTxt('heroSummary', t(score >= 85 ? '今天的节奏很好，也记得留一点空白。' : score >= 70 ? '已经在稳稳推进，继续保持自己的节奏。' : '今天先从一件小事开始，慢慢来就好。'));
    const displayCur = window.FinanceWorkbench?.getDisplayCurrency?.() || localStorage.getItem('atom_display_currency') || 'CNY';
    document.querySelectorAll('#dashboardCurrencyPills .pill-btn').forEach(b => b.classList.toggle('active', b.dataset.currency === displayCur));
    if (window.FinanceWorkbench) {
      const summary = window.FinanceWorkbench.dashboard(state.records);
      setTxt('monthExpense', summary.text); setTxt('budgetHint', summary.hint);
    } else {
      setTxt('monthExpense', money(monthExpense));
      setTxt('budgetHint', monthExpense > state.settings.budget ? '已超出本月预算' : `还可安排 ${money(Math.max(0, state.settings.budget - monthExpense))}`);
    }
    setTxt('habitProgress', `${completed} / ${state.habits.length}`);
    setTxt('habitHint', completed === state.habits.length ? '今天全部完成' : '从一件小事开始');
    setTxt('taskProgress', `${todayTasks.filter(r => !r.data.done && r.data.status !== 'skipped').length} 件`);
    setTxt('taskHint', doneTasks ? `已经完成 ${doneTasks} 件` : '节奏刚刚好');
    document.getElementById('dashboardTasks').innerHTML = todayTasks.length ? todayTasks.slice(0, 4).map(r => taskRow(r)).join('') : empty('今天还没有待办，给自己留点空间');
    renderDashboardAiBrief(today);
    document.getElementById('dashboardHabits').innerHTML = state.habits.slice(0, 5).map(h => `<div class="habit-pill"><span class="habit-dot ${h.tone}"></span><strong>${habitNameHtml(h)}</strong><small>${t(habitDone(h) ? '已完成' : '待打卡')}</small><button class="check-btn ${habitDone(h) ? 'checked' : ''}" data-action="habit-quick" data-id="${h.id}">${habitDone(h) ? icon('i-check') : ''}</button></div>`).join('');
    const recent = sortedRecords().slice(0, 5);
    document.getElementById('recentRecords').innerHTML = recent.length ? recent.map(r => { const meta = TYPE_META[r.type] || TYPE_META.home; return `<div class="timeline-item"><span class="record-icon ${meta.tone}">${icon(meta.icon)}</span><span><strong>${recordTitleHtml(r)}</strong><small>${escapeHtml(formatDateHeading(r.date))} · ${t(meta.label)}</small></span><span class="record-value">${escapeHtml(valueFor(r))}</span></div>`; }).join('') : empty('第一条记录，会从这里开始');
    setTxt('insightText', completed ? '你不是在追赶完美，而是在让好习惯慢慢变得自然。' : '规律不是把每天塞满，而是知道什么值得留下。');
  }
  function renderDashboardAiBrief(today = isoDate()) {
    const listEl = document.getElementById('dashboardAiBriefList'), badgeEl = document.getElementById('aiBriefDateBadge');
    if (!listEl || !badgeEl) return;
    const yesterday = shiftDate(-1), aiRows = sortedRecords('planner').filter(r => r.data?.list === 'AI日报' || r.data?.category === 'AI日报');
    const yestRows = aiRows.filter(r => r.date === yesterday), pastRows = aiRows.filter(r => r.date < today);
    let targetDate = yesterday, targetItems = yestRows, prefix = '昨天';
    if (!targetItems.length && pastRows.length) { targetDate = pastRows[0].date; targetItems = pastRows.filter(r => r.date === targetDate); prefix = '最近'; }
    else if (!targetItems.length && aiRows.length) { targetDate = aiRows[0].date; targetItems = aiRows.filter(r => r.date === targetDate); prefix = targetDate === today ? '今日预览' : '最近'; }
    if (!targetItems.length) { badgeEl.textContent = '等待同步'; listEl.innerHTML = empty('昨日暂无 AI 协作记录；电脑开启后会自动汇总并推入日程。'); return; }
    badgeEl.textContent = `${prefix} · ${targetDate.slice(5)}`;
    listEl.innerHTML = targetItems.map(r => {
      const hasNote = Boolean(String(r.data?.note || r.data?.detail || '').trim());
      return `<div class="ai-brief-item" data-action="edit-task" data-id="${escapeHtml(r.id)}" title="${hasNote ? '含详细备注 · 点击查看或编辑' : '点击编辑这条 AI 日报'}"><div class="ai-brief-item-head"><strong class="ai-brief-item-title">${escapeHtml(r.data?.title || 'AI日报')}</strong><span class="ai-brief-meta-group">${hasNote ? '<span class="ai-brief-note-flag" title="有详细备注 · 点击查看">📝</span>' : ''}<span class="ai-brief-item-tag">AI日报</span></span></div>${inlineNoteHtml(r.data?.note || r.data?.detail, r.sample)}</div>`;
    }).join('');
  }
  window.renderDashboard = renderDashboard;
  window.getFitnessProfile = function() {
    const p = state.settings?.fitnessProfile || {}, latestRec = sortedRecords('fitness', false).find(r => Number(r.data?.weight) > 0);
    const curWeight = Number(latestRec?.data?.weight) || Number(p.startWeight) || 65.0, h = Number(p.height) || 170, a = Number(p.age) || 25, sex = p.sex === 'female' ? 'female' : 'male';
    return { height: h, weight: curWeight, startWeight: Number(p.startWeight) || curWeight, target: Number(p.target) || curWeight, age: a, birthday: typeof p.birthday === 'string' ? p.birthday : '', sex, bmr: Math.round(10 * curWeight + 6.25 * h - 5 * a + (sex === 'female' ? -161 : 5)), activity: Number(p.activity) || 1.55 };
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

  let selectedEnergyDate = isoDate();

  function computeDayEnergyBalance(dateStr, bmrVal, activity = 1.55) {
    const daySummary = getDayFitnessSummary(dateStr);
    const dayIntake = daySummary.intakeCalories, dayBurn = daySummary.totalBurn;
    const hasAppleHealth = daySummary.appleHealthBurn > 0 || daySummary.steps > 0 || Boolean(daySummary.appleHealthNote);
    const neatVal = hasAppleHealth ? 0 : Math.round(bmrVal * 0.2);
    const totalExp = bmrVal + neatVal + dayBurn;
    return { dateStr, daySummary, dayIntake, dayBurn, hasAppleHealth, neatVal, bmrVal, tdeeVal: Math.round(bmrVal * Number(activity || 1.55)), totalExp, netDeficit: totalExp - dayIntake };
  }

  function getFitnessRecordIntake(r) {
    if (!r || !r.data) return 0;
    const meals = parseMealsArray(r.data.meals);
    return meals.length > 0 ? sum(meals, m => Number(m.calories) || 0) : (Number(r.data.intake_calories) || 0);
  }

  function fitnessStats() {
    const seenDates = new Set(), records = [];
    sortedRecords('fitness', true).filter(r => Number(r.data?.weight) > 0).forEach(r => {
      if (!seenDates.has(r.date)) { seenDates.add(r.date); records.push(pickCanonicalDayFitnessRecord(r.date) || r); }
    });
    const profile = state.settings.fitnessProfile || {};
    const current = Number(records.at(-1)?.data?.weight) || Number(profile.startWeight) || 80.0;
    const start = Number(profile.startWeight) || Number(records[0]?.data?.weight) || current;
    const target = Number(profile.target) || 72.0, height = Number(profile.height) || 180, age = Number(profile.age) || 21;
    const sex = profile.sex === 'female' ? 'female' : 'male', activity = Number(profile.activity) || 1.55;
    const bmi = height > 0 ? current / ((height / 100) ** 2) : 22.0, isGain = target > start;
    let dailyRate = 0, spanDays = 0;
    if (records.length >= 2) {
      const first = records[0], last = records.at(-1);
      spanDays = Math.max(1, Math.round((new Date(last.date) - new Date(first.date)) / 86400000));
      dailyRate = (isGain ? last.data.weight - first.data.weight : first.data.weight - last.data.weight) / spanDays;
    }
    const bmr = Math.round(10 * current + 6.25 * height - 5 * age + (sex === 'female' ? -161 : 5)), tdee = Math.round(bmr * activity);
    const fitnessDates = [...new Set((state.records || []).filter(r => r.type === 'fitness' && !isSampleBogusFitness(r)).map(r => r.date))];
    const dayBalances = fitnessDates.map(d => computeDayEnergyBalance(d, bmr, activity));
    const intakeDays = dayBalances.filter(b => b.dayIntake > 0), fullIntakeDays = dayBalances.filter(b => b.dayIntake >= 600);
    const hasPartialIntakeOnly = fullIntakeDays.length === 0 && intakeDays.length > 0;
    const avgIntake = fullIntakeDays.length ? Math.round(sum(fullIntakeDays, b => b.dayIntake) / fullIntakeDays.length) : 0;
    const avgExpenditure = fullIntakeDays.length ? Math.round(sum(fullIntakeDays, b => b.totalExp) / fullIntakeDays.length) : tdee;
    const deficit = fullIntakeDays.length ? (avgExpenditure - avgIntake) : 0;
    if (!isGain && dailyRate <= 0 && deficit > 0) dailyRate = deficit / 7700;
    if (isGain && dailyRate <= 0 && deficit < 0) dailyRate = Math.abs(deficit) / 7700;
    const remaining = Math.abs(current - target), totalDiff = Math.abs(target - start);
    const progress = totalDiff === 0 ? 100 : clamp(((isGain ? current - start : start - current) / totalDiff) * 100, 0, 100);
    return {
      records, profile, current, start, target, height, age, sex, activity, bmi, bmr, tdee, avgIntake, avgExpenditure, deficit,
      hasPartialIntakeOnly, fullIntakeDaysCount: fullIntakeDays.length, remaining,
      days: remaining > 0.05 && dailyRate > 0 ? Math.ceil(remaining / dailyRate) : null, spanDays, dailyRate,
      healthyMinDays: remaining > 0.05 ? Math.ceil((remaining * 7700) / 750) : 0,
      healthyMaxDays: remaining > 0.05 ? Math.ceil((remaining * 7700) / 500) : 0, isGain, progress
    };
  }
  function drawWeightChart(records) {
    const svg = document.getElementById('weightChart'), points = records.slice(-30);
    if (points.length < 2) { svg.innerHTML = '<text x="380" y="140" text-anchor="middle" fill="#8f8579" font-size="14" font-family="Inter, PingFang SC, sans-serif">再记录一天，就能看到趋势</text>'; return; }
    const values = points.map(r => Number(r.data.weight));
    const averages = values.map((_, i) => { const s = values.slice(Math.max(0, i - 6), i + 1); return sum(s, x => x) / s.length; });
    const rawMin = Math.min(...values, ...averages), rawMax = Math.max(...values, ...averages), step = Math.max(.2, Math.ceil((rawMax - rawMin) / 4 * 10) / 10);
    const axisMin = Math.floor((rawMin - step) * 10) / 10, axisMax = Math.ceil((rawMax + step) * 10) / 10;
    const w = 760, h = 280, pad = { l: 62, r: 24, t: 20, b: 42 }, x = i => pad.l + i * (w - pad.l - pad.r) / (points.length - 1), y = v => pad.t + (axisMax - v) * (h - pad.t - pad.b) / (axisMax - axisMin);
    const path = arr => arr.map((v, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const grid = Array.from({ length: 5 }, (_, i) => { const gy = pad.t + i * (h - pad.t - pad.b) / 4, val = axisMax - i * (axisMax - axisMin) / 4; return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${gy}" y2="${gy}" stroke="#e7dfd5" stroke-width="1"/><text x="${pad.l - 12}" y="${gy + 4}" text-anchor="end" fill="#81776d" font-size="11" font-weight="500" font-family="Inter, PingFang SC, sans-serif">${val.toFixed(1)}</text>`; }).join('');
    const every = Math.max(1, Math.ceil(points.length / 5));
    const labels = points.map((r, i) => (i % every === 0 || i === points.length - 1) ? `<text x="${x(i)}" y="${h - 12}" text-anchor="middle" fill="#81776d" font-size="10" font-weight="500" font-family="Inter, PingFang SC, sans-serif">${r.date.slice(5).replace('-', '/')}</text>` : '').join('');
    svg.innerHTML = `${grid}<path d="${path(values)}" fill="none" stroke="var(--plum)" stroke-width="3" vector-effect="non-scaling-stroke"/><path d="${path(averages)}" fill="none" stroke="#b65f42" stroke-width="2.5" stroke-dasharray="7 5" vector-effect="non-scaling-stroke"/>${values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="#fff" stroke="var(--plum)" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('')}${labels}`;
  }
  const workoutDock = window.AtomWorkoutDock.create({
    WORKOUT_PRESETS, DB_PLAN, getState: () => state, getCalState: () => calState,
    dbAdd, saveState, renderAll, celebrate, toast, isoDate, uid, escapeHtml
  });
  const { scheduleWorkoutToDay, renderWorkoutSliderDock, renderWorkoutWeekBoard, bindWorkoutSlideEvents, bindPlannerWorkoutChipEvents, bindCalendarCellDropEvents, cleanWorkoutTitle } = workoutDock;

  function getDayFitnessSummary(dateStr = isoDate()) {
    const dayRecords = (state.records || []).filter(r => r.type === 'fitness' && r.date === dateStr);
    const primaryRec = pickCanonicalDayFitnessRecord(dateStr), todayHasWeight = dayRecords.some(r => Number(r.data?.weight) > 0);
    const meals = mergeMealsList(dayRecords);
    const intakeCalories = meals.length ? sum(meals, m => Number(m.calories) || 0) : dayRecords.reduce((m, r) => Math.max(m, Number(r.data?.intake_calories) || 0), 0);
    const planWorkouts = (state.records || []).filter(r => r.type === 'planner' && r.date === dateStr && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
    const donePlanWorkouts = planWorkouts.filter(w => w.data.done);
    const planBurnCal = sum(donePlanWorkouts, w => Number(w.data.calories || (WORKOUT_PRESETS.find(p => (w.data.title || '').includes(p.name))?.calories || 500)));
    const planDoneDur = sum(donePlanWorkouts, w => Number(w.data.duration || 90));
    let appleHealthBurn = 0, steps = 0, appleHealthNote = '', extraWorkoutBurn = 0;
    const logWorkouts = [];
    dayRecords.forEach(r => {
      const d = r.data || {}, noteStr = String(d.note || ''), ahLine = noteStr.split('\n').map(l => l.trim()).find(l => l.includes('Apple Health'));
      if (ahLine) appleHealthNote = ahLine;
      let rSteps = Number(d.steps) || 0;
      if (!rSteps && ahLine) rSteps = Number(ahLine.match(/步数\s*([\d,]+)\s*步/)?.[1]?.replace(/,/g, '') || 0);
      if (rSteps > steps) steps = rSteps;
      const rBurn = Number(d.burn_calories) || 0;
      if (rBurn > 0) {
        if (noteStr.includes('Apple Health') || rSteps > 0) appleHealthBurn = Math.max(appleHealthBurn, rBurn);
        else { extraWorkoutBurn += rBurn; logWorkouts.push({ id: r.id, title: cleanWorkoutTitle(noteStr), duration: Number(d.duration) || 0, calories: rBurn }); }
      } else if (ahLine && !(Number(d.intake_calories) > 0) && Number(d.calories) > 0) appleHealthBurn = Math.max(appleHealthBurn, Number(d.calories) || 0);
      else if (ahLine) { const cm = ahLine.match(/活动消耗\s*([\d,]+)\s*kcal/i); if (cm) appleHealthBurn = Math.max(appleHealthBurn, Number(cm[1].replace(/,/g, '')) || 0); }
      const nonAh = noteStr.split('\n').map(l => l.trim()).filter(l => l && !l.includes('Apple Health') && !l.includes('[完成]'));
      const legacyCal = Number(d.calories) || 0;
      const looksLikeWo = nonAh.some(l => l.includes('[习惯打卡]')) || (!(Number(d.intake_calories) > 0) && ((Number(d.duration) > 0) || nonAh.some(l => /运动|训练|健身|跑|球|有氧|胸|背|腿/.test(l))));
      if (donePlanWorkouts.length === 0 && legacyCal > 0 && legacyCal !== rBurn && looksLikeWo) {
        extraWorkoutBurn += legacyCal;
        logWorkouts.push({ id: r.id, title: cleanWorkoutTitle(noteStr) || '专项运动打卡', duration: Number(d.duration) || 0, calories: legacyCal });
      }
    });
    const fitnessDur = dayRecords.reduce((m, r) => Math.max(m, Number(r.data?.duration) || 0), 0);
    return { dayRecords, primaryRec, todayHasWeight, meals, intakeCalories, planWorkouts, donePlanWorkouts, planBurnCal, appleHealthBurn, steps, appleHealthNote, logWorkouts, totalBurn: planBurnCal + appleHealthBurn + extraWorkoutBurn, totalDur: Math.max(planDoneDur, fitnessDur) };
  }

  function renderFitness() {
    const s = fitnessStats(), allFitness = sortedRecords('fitness', false), todayStr = isoDate();
    if (!selectedEnergyDate) selectedEnergyDate = todayStr;
    const todaySummary = getDayFitnessSummary(todayStr), todayRec = todaySummary.primaryRec, today = todaySummary.todayHasWeight;
    const isViewingToday = selectedEnergyDate === todayStr, viewDateLabel = isViewingToday ? '今日' : `${selectedEnergyDate.slice(5).replace('-', '月')}日`;
    const eb = computeDayEnergyBalance(selectedEnergyDate, s.bmr, s.activity), daySummary = eb.daySummary;
    setTxt('latestWeight', `${Number(s.current).toFixed(1)} kg`);
    setTxt('weightRemain', s.remaining <= 0.05 ? '已达成' : `${s.isGain ? (LANG === 'en' ? 'to gain ' : '还需增 ') : (LANG === 'en' ? 'to lose ' : '还需减 ')}${LANG === 'en' ? `${s.remaining.toFixed(1)} kg` : `${(s.remaining * 2).toFixed(1)} 斤`}`);
    const bmiLabel = s.bmi < 18.5 ? (LANG === 'en' ? ' (Underweight)' : ' (偏瘦)') : s.bmi < 24 ? (LANG === 'en' ? ' (Normal)' : ' (正常)') : s.bmi < 28 ? (LANG === 'en' ? ' (Overweight)' : ' (偏重)') : (LANG === 'en' ? ' (Obese)' : ' (超重)');
    setTxt('currentBmi', `${s.bmi.toFixed(1)}${bmiLabel}`);
    setTxt('fitnessPercent', `${Math.round(s.progress)}%`);
    document.getElementById('fitnessProgressBar').style.width = `${s.progress}%`;
    setTxt('fitnessStartText', `起点 ${s.start} kg`);
    setTxt('fitnessTargetText', `目标 ${s.target} kg`);
    if (s.remaining <= 0.05) setTxt('fitnessEstimate', '目标已达成，进入稳定期');
    else if (s.days) setTxt('fitnessEstimate', `按当前趋势，约还需 ${s.days} 天${!s.isGain && s.dailyRate > 0.15 && s.healthyMinDays ? `（近 ${s.spanDays || 1} 天波动较快；按健康缺口 500–750 kcal 约需 ${s.healthyMinDays}–${s.healthyMaxDays} 天）` : ''}`);
    else setTxt('fitnessEstimate', `稳稳向 ${s.target} kg ${s.isGain ? '增肌' : '减脂'}前进`);

    const advice = document.getElementById('calorieAdvice');
    if (s.hasPartialIntakeOnly) { advice.className = 'health-note'; advice.textContent = `按 Mifflin–St Jeor 公式，静息 BMR ${s.bmr} kcal · 日常维持 TDEE ${s.tdee} kcal。检测到历史仅有单餐零星饮食（<600 kcal），暂不估算全天平均缺口，记全三餐后自动核算。`; }
    else if (!s.avgIntake) { advice.className = 'health-note'; advice.textContent = `按 Mifflin–St Jeor 公式，静息 BMR ${s.bmr} kcal · 日常维持 TDEE ${s.tdee} kcal。记录完整饮食（或同步 Apple Health）后可核算热量缺口。`; }
    else if (!s.isGain && (s.deficit < 500 || s.deficit > 750)) { advice.className = 'health-note warning'; advice.textContent = `近 ${s.fullIntakeDaysCount} 个完整记录日平均总消耗 ${s.avgExpenditure} kcal − 平均摄入 ${s.avgIntake} kcal = 日均缺口 ${Math.round(s.deficit)} kcal，不在减脂推荐的 500–750 kcal 范围内。`; }
    else if (s.isGain && s.deficit > 0) { advice.className = 'health-note warning'; advice.textContent = `近 ${s.fullIntakeDaysCount} 个完整记录日平均处于热量缺口 ${Math.round(s.deficit)} kcal（总消耗 ${s.avgExpenditure} − 摄入 ${s.avgIntake}），增肌建议维持 200–400 kcal 盈余。`; }
    else { advice.className = 'health-note'; advice.textContent = s.isGain ? `近 ${s.fullIntakeDaysCount} 个完整记录日平均处于热量盈余（摄入 ${s.avgIntake} vs 总消耗 ${s.avgExpenditure} kcal），配合训练有助增肌。` : `近 ${s.fullIntakeDaysCount} 个完整记录日日均热量缺口 ${Math.round(s.deficit)} kcal（总消耗 ${s.avgExpenditure} − 摄入 ${s.avgIntake}），在建议的 500–750 kcal 范围内。`; }

    const alert = document.getElementById('fitnessAlert'), planLeft = state.settings.weeklyPlan.filter(x => !x.done).length;
    alert.className = `module-alert ${today && planLeft === 0 ? 'good' : ''}`;
    alert.innerHTML = !today ? '<div><strong>今天还没称重</strong><span>尽量在相似时间、相似状态下记录，关注 7 天平均线。</span></div>' : planLeft ? `<div><strong>本周计划还有 ${planLeft} 项</strong><span>不用追赶，选一项适合今天状态的完成。</span></div>` : '<div><strong>今天已记录，本周计划也完成了</strong><span>做得很好，记得给身体留恢复时间。</span></div>';
    drawWeightChart(s.records); renderWorkoutSliderDock(); renderWorkoutWeekBoard();
    const thisWeekWorkouts = state.records.filter(r => r.type === 'planner' && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
    const doneWorkouts = thisWeekWorkouts.filter(x => x.data.done).length;
    setTxt('planProgress', thisWeekWorkouts.length > 0 ? `专项运动 · 已完成 ${doneWorkouts} / ${thisWeekWorkouts.length} 次 (每次90m)` : `专项运动 · 已达成 ${doneWorkouts} 次 (各90m)`);
    if (document.getElementById('weeklyPlan')) document.getElementById('weeklyPlan').style.display = 'none';

    const todayIntake = eb.dayIntake, todayPlanWorkouts = daySummary.planWorkouts, todayBurn = eb.dayBurn, bmrVal = eb.bmrVal, totalExp = eb.totalExp, netDeficit = eb.netDeficit;
    const ebDatePickerEl = document.getElementById('ebDatePicker');
    if (ebDatePickerEl && ebDatePickerEl.value !== selectedEnergyDate) ebDatePickerEl.value = selectedEnergyDate;
    const ebTodayBtnEl = document.getElementById('ebTodayBtn');
    if (ebTodayBtnEl) ebTodayBtnEl.style.display = isViewingToday ? 'none' : 'inline-flex';
    setTxt('ebPanelTitle', `🔥 ${viewDateLabel}能量与热量缺口`);
    setTxt('ebIntakeLabel', `🥗 ${viewDateLabel}饮食摄入`);
    setTxt('mealPanelTitle', `🥗 ${viewDateLabel}饮食摄入清单`);
    setTxt('workoutPanelTitle', `🏃 ${viewDateLabel}运动消耗清单`);
    setTxt('ebTodayIntake', `${todayIntake} kcal`);
    setTxt('ebTodayBurn', `${todayBurn} kcal`);
    setTxt('ebTodayBmr', `${bmrVal} kcal`);
    setTxt('ebBmrMeta', `日常维持 TDEE ${eb.tdeeVal} kcal (×${s.activity})`);
    setTxt('ebTodayDeficit', (todayIntake > 0 || todayBurn > 0) ? `${netDeficit > 0 ? '-' : '+'}${Math.abs(netDeficit)} kcal` : '-- kcal');

    const ebFormulaEl = document.getElementById('ebFormulaNote');
    if (ebFormulaEl) {
      const expB = eb.hasAppleHealth ? `总消耗 ${totalExp} kcal（静息 BMR ${bmrVal} + 运动/Apple Health ${todayBurn}，已含日常步数活动）` : `总消耗 ${totalExp} kcal（静息 BMR ${bmrVal} + 日常基础活动 ${eb.neatVal} + 运动 ${todayBurn}）`;
      ebFormulaEl.textContent = (todayIntake === 0 && todayBurn === 0) ? `公式自洽：${expB}；录入饮食或同步 Apple Health 后即自动核算实时净缺口。` : `公式自洽：${expB} − 饮食摄入 ${todayIntake} kcal = ${netDeficit >= 0 ? `净缺口 -${netDeficit} kcal` : `热量盈余 +${Math.abs(netDeficit)} kcal`}`;
    }
    const defBadgeEl = document.getElementById('deficitBadge');
    if (defBadgeEl) {
      const st = (todayIntake === 0 && todayBurn === 0) ? ['rgba(115,79,104,0.08)', '#734f68', 'rgba(115,79,104,0.2)', `⏳ 等待${viewDateLabel}饮食与运动打卡`]
        : (netDeficit >= 500 && netDeficit <= 750) ? ['rgba(91,130,102,0.15)', '#1b4324', 'rgba(91,130,102,0.4)', '🎯 完美黄金减脂期 (-500~-750 kcal)']
        : netDeficit > 750 ? ['rgba(196,104,73,0.12)', '#87351a', 'rgba(196,104,73,0.35)', `⚡ 强力缺口 (-${netDeficit} kcal) · 注意补充蛋白质`]
        : netDeficit > 0 ? ['rgba(91,130,102,0.1)', '#2d5337', 'rgba(91,130,102,0.25)', `🌱 温和缺口 (-${netDeficit} kcal)`]
        : ['rgba(239,68,68,0.1)', '#b91c1c', 'rgba(239,68,68,0.3)', `🍰 热量盈余 (+${Math.abs(netDeficit)} kcal) · 建议增加运动`];
      Object.assign(defBadgeEl.style, { background: st[0], color: st[1], borderColor: st[2] });
      defBadgeEl.innerHTML = `<span>${st[3]}</span>`;
    }

    const mealIntakeEl = document.getElementById('mealIntakeContainer');
    if (mealIntakeEl) {
      let meals = daySummary.meals.slice();
      if (!meals.length && todayIntake > 0) {
        const manualNote = cleanWorkoutTitle(daySummary.primaryRec?.data?.note || '');
        meals = [{ id: 'manual-' + selectedEnergyDate, name: (manualNote && !/习惯打卡|专项运动|每日运动/.test(manualNote)) ? manualNote : `${viewDateLabel}手动录入饮食`, mealType: '手动摄入', time: viewDateLabel, calories: todayIntake, macros: { protein: 0, carbs: 0, fat: 0 }, items: [] }];
      }
      mealIntakeEl.innerHTML = !meals.length
        ? `<div style="padding:28px 16px; text-align:center; color:var(--muted); font-size:13px; background:var(--surface-soft,#faf7f2); border-radius:12px; border:1px dashed var(--border,#eee7df);"><span style="font-size:32px; display:block; margin-bottom:6px;">🍽️</span><strong style="color:var(--text); font-size:13.5px;">${isViewingToday ? '今天' : viewDateLabel}还没有记录饮食摄入</strong><p style="margin:4px 0 10px; font-size:11.5px; opacity:0.85;">点击上方【📸 拍照记餐】一键拍照识别菜品与食物克重</p></div>`
        : meals.map(m => {
          const itemsHtml = Array.isArray(m.items) && m.items.length ? `<div class="meal-items-wrap">${m.items.map(it => `<div class="meal-item-chip"><span>${escapeHtml(it.name)}</span><b>${escapeHtml(it.portion || (it.grams ? it.grams + 'g' : ''))}</b>${it.calories ? `<span class="cal">${it.calories}kcal</span>` : ''}</div>`).join('')}</div>` : '';
          const mac = m.macros || {};
          const macrosHtml = (mac.protein || mac.carbs || mac.fat) ? `<div class="meal-macros-row"><span>🥩 蛋白: <strong>${mac.protein || 0}g</strong></span><span>🍚 碳水: <strong>${mac.carbs || 0}g</strong></span><span>🥑 脂肪: <strong>${mac.fat || 0}g</strong></span></div>` : '';
          const adviceHtml = m.advice ? `<div class="meal-advice-note">💡 <b>AI点评:</b> ${escapeHtml(m.advice)}</div>` : '';
          return `<div class="meal-card"><div class="meal-card-head"><div class="meal-card-title"><span class="meal-type-badge">${escapeHtml(m.mealType || '餐食')}</span><span>${escapeHtml(m.name)}</span><small style="color:var(--muted); font-size:11px; font-weight:400;">${escapeHtml(m.time || '')}</small></div><div style="display:flex; align-items:center; gap:8px;"><span class="meal-cal-badge">${m.calories} kcal</span><button type="button" class="meal-delete-btn" data-action="delete-meal" data-meal-id="${escapeHtml(m.id)}" title="删除此餐">${icon('i-trash')}</button></div></div>${itemsHtml}${macrosHtml}${adviceHtml}</div>`;
        }).join('');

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
            <strong style="color:var(--text); font-size:13.5px;">${isViewingToday ? '今天' : viewDateLabel}还没有运动打卡</strong>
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
        if (!fForm.elements.calories.value && todaySummary.intakeCalories > 0) fForm.elements.calories.value = todaySummary.intakeCalories;
        if (!fForm.elements.duration.value && todayRec.data.duration > 0) fForm.elements.duration.value = todayRec.data.duration;
        if (!fForm.elements.note.value && todayRec.data.note) fForm.elements.note.value = todayRec.data.note;
        if (fForm.elements.date) fForm.elements.date.value = todayRec.date;
        const submitSpan = document.querySelector('#fitnessSubmitBtn span');
        if (submitSpan) submitSpan.textContent = today ? '💾 更新今日数据' : '💾 保存今日数据';
      } else {
        if (fForm.elements.date && (!fForm.elements.date.value || (!fForm.elements.weight.value && !fForm.elements.calories.value && !fForm.elements.duration.value && !fForm.elements.note.value))) {
          fForm.elements.date.value = isoDate();
        }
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

  // Modular birthdays & anniversaries engine loaded from /js/anniversaries.js
  const annivModule = window.AtomAnniversaries.create({
    getState: () => state, saveState, renderPlanner, toast, escapeHtml, isoDate, uid,
    setAnnivCalendarMode: (m) => window.setAnnivCalendarMode?.(m),
    updateAnnivLunarPreview: () => window.updateAnnivLunarPreview?.(),
    updateAnnivSolarPreview: () => window.updateAnnivSolarPreview?.(),
    resetAnnivZodiacAssistant: () => window.resetAnnivZodiacAssistant?.()
  });
  const {
    syncAnniversaries, applyAnniversariesRows, addAnniversary, deleteAnniversary,
    updateAnniversary, editAnniversary, renderAnniversariesList
  } = annivModule;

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
        const hasNote = Boolean(String(d.note || d.detail || '').trim());
        const noteDot = hasNote ? '<span class="pill-note-flag" title="含备注">📝</span>' : '';
        return `<div class="cal-task-pill ${catClass} ${stateCls}" title="${escapeHtml(tipText)}">${stateIcon}${timeBadge}<span class="pill-title-text">${title}</span>${noteDot}</div>`;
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

  function buildMonthSlots(ym) {
    const [curYear, curMonth] = ym.split('-').map(Number);
    const startOffset = (new Date(curYear, curMonth - 1, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(curYear, curMonth, 0).getDate(), prevDays = new Date(curYear, curMonth - 1, 0).getDate();
    const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7, pad = n => String(n).padStart(2, '0');
    const slots = [];
    for (let i = 0; i < totalSlots; i++) {
      let y = curYear, m = curMonth, num, isOther = false;
      if (i < startOffset) { num = prevDays - startOffset + 1 + i; m = curMonth === 1 ? 12 : curMonth - 1; y = curMonth === 1 ? curYear - 1 : curYear; isOther = true; }
      else if (i < startOffset + daysInMonth) { num = i - startOffset + 1; }
      else { num = i - startOffset - daysInMonth + 1; m = curMonth === 12 ? 1 : curMonth + 1; y = curMonth === 12 ? curYear + 1 : curYear; isOther = true; }
      slots.push({ date: `${y}-${pad(m)}-${pad(num)}`, num, isOther });
    }
    return { curYear, curMonth, slots };
  }

  function renderPlannerDayView(records) {
    const selDate = calState.selectedDate || isoDate();
    const tasksStream = document.getElementById('plannerDayTasksStream'), bannerEl = document.getElementById('plannerDayAnniversaryBanner');
    const miniCells = document.getElementById('miniCalCells'), miniTitle = document.getElementById('miniCalTitle');
    if (!tasksStream) return;
    const dayTasks = records.filter(r => r.date === selDate).sort((a, b) => (a.data.start_time || a.data.time || '99:99').trim().localeCompare((b.data.start_time || b.data.time || '99:99').trim()));
    const doneCount = dayTasks.filter(r => r.data.done).length, skippedCount = dayTasks.filter(r => !r.data.done && r.data.status === 'skipped').length, pendingCount = Math.max(0, dayTasks.length - doneCount - skippedCount);
    const selMMDD = selDate.slice(5), selYear = parseInt(selDate.slice(0, 4));
    const hitAnnivs = (state.anniversaries || []).filter(a => window.LunarCalendar ? window.LunarCalendar.isAnniversaryOnSolarDate(a, selDate) : ((a.date || '').length > 5 ? a.date.slice(5) : (a.date || '')) === selMMDD);
    setTxt('plannerDayHeading', formatDateHeading(selDate));
    setTxt('plannerDayBadge', `${dayTasks.length} 项日程 (${pendingCount} 待办${doneCount ? ` · ${doneCount} 完成` : ''}${skippedCount ? ` · ${skippedCount} 翻篇` : ''})${hitAnnivs.length ? ' · 🎂重要日子' : ''}`);
    setTxt('plannerDayProgress', dayTasks.length ? `${Math.round((doneCount / dayTasks.length) * 100)}% 已完成 (${doneCount}/${dayTasks.length}${skippedCount ? `，${skippedCount}项已翻篇` : ''})` : (hitAnnivs.length ? '🎂 今日有重要纪念日' : '暂无待办'));

    if (bannerEl) {
      bannerEl.style.display = hitAnnivs.length ? 'flex' : 'none';
      bannerEl.innerHTML = hitAnnivs.map(a => {
        let ageLabel = '';
        if (a.date?.length === 10 && selYear >= parseInt(a.date.slice(0, 4))) {
          const diff = selYear - parseInt(a.date.slice(0, 4));
          ageLabel = a.type === 'birthday' ? ` · 迎第 ${diff} 岁生日` : ` · 迎第 ${diff} 周年`;
        }
        const zInfo = window.LunarCalendar?.getAnniversaryZodiac?.(a), emoji = a.type === 'birthday' ? '🎂' : (a.type === 'anniversary' ? '💍' : '🎈');
        const typeName = a.type === 'birthday' ? '生日快乐' : (a.type === 'anniversary' ? '美好纪念日' : '特别节日');
        return `<div class="anniv-card"><div class="anniv-card-left"><div class="anniv-icon-box">${emoji}</div><div class="anniv-info"><h4>${escapeHtml(a.title)}${zInfo ? ` · ${zInfo.label}` : ''}${ageLabel} <span style="font-weight:normal;opacity:0.85;font-size:11px;">[${a.is_lunar ? '🌙 农历 · ' : '🌞 公历 · '}${typeName}]</span></h4><p>${escapeHtml(a.blessing || '记得送上温暖的祝福与惊喜问候～')}</p></div></div><div class="anniv-card-actions"><button type="button" class="anniv-edit-btn" data-action="edit-anniv" data-id="${a.id}" title="编辑此纪念日" style="border:none;background:rgba(0,0,0,0.06);cursor:pointer;padding:4px 8px;border-radius:6px;font-size:12px;font-weight:500;">✏️ 编辑</button>${a.blessing ? `<button type="button" class="anniv-copy-btn" data-action="copy-blessing" data-text="${escapeHtml(a.blessing)}">📋 复制祝福</button>` : ''}<button type="button" class="anniv-del-btn" data-action="delete-anniv" data-id="${a.id}" title="删除此纪念日">🗑</button></div></div>`;
      }).join('');
    }
    tasksStream.innerHTML = dayTasks.length ? dayTasks.map(r => taskRow(r, true)).join('') : `<div class="day-empty-state"><div class="day-empty-icon">${hitAnnivs.length ? '🎂' : icon('i-calendar')}</div><p>${hitAnnivs.length ? '今天是重要日子，尽情庆祝吧！' : '这一天暂无具体日程安排'}</p><small>${hitAnnivs.length ? '可在上方查看祝福备忘，或在左侧添加今日庆祝安排。' : '在左侧表单写下一件具体的事，享受生活的从容与留白。'}</small></div>`;
    if (miniCells && miniTitle) {
      const { curYear, curMonth, slots } = buildMonthSlots(calState.currentMonth || selDate.slice(0, 7));
      miniTitle.textContent = `${curYear}年 ${curMonth}月`;
      const dateHasTask = {};
      records.forEach(r => { dateHasTask[r.date] = true; });
      (state.anniversaries || []).forEach(a => { const ad = a.date || ''; dateHasTask[`${curYear}-${ad.length > 5 ? ad.slice(5) : ad}`] = true; });
      miniCells.innerHTML = slots.map(s => `<div class="mini-cell ${s.isOther ? 'other' : ''} ${s.date === selDate ? 'selected' : ''}" data-mini-date="${s.date}"><span>${s.num}</span>${dateHasTask[s.date] ? '<span class="mini-dot"></span>' : ''}</div>`).join('');
    }
  }

  function renderPlanner() {
    renderWorkoutSliderDock();
    const records = sortedRecords('planner'), today = isoDate(), weekEnd = shiftDate(6), filter = state.settings.plannerFilter;
    setTxt('plannerToday', records.filter(r => r.date === today && !r.data.done && r.data.status !== 'skipped').length);
    setTxt('plannerOverdue', records.filter(r => r.date < today && !r.data.done && r.data.status !== 'skipped').length);
    setTxt('plannerWeek', records.filter(r => r.date >= today && r.date <= weekEnd && !r.data.done && r.data.status !== 'skipped').length);
    renderPlannerMonthView(records); renderPlannerDayView(records); renderAnniversariesList(); switchCalMode(calState.mode);
    document.querySelectorAll('[data-planner-filter]').forEach(b => b.classList.toggle('active', b.dataset.plannerFilter === filter));
    const filtered = records.filter(r => filter === 'all' || (filter === 'today' && r.date === today) || (filter === 'scheduled' && r.date >= today && !r.data.done && r.data.status !== 'skipped') || (filter === 'done' && r.data.done) || (filter === 'skipped' && !r.data.done && r.data.status === 'skipped'));
    const groups = groupByDate(filtered);
    document.getElementById('plannerList').innerHTML = Object.keys(groups).length ? Object.entries(groups).map(([date, items], i) => { const p = items.filter(x => !x.data.done && x.data.status !== 'skipped').length, d = items.filter(x => x.data.done).length, s = items.filter(x => !x.data.done && x.data.status === 'skipped').length; return `<details class="date-group" ${i < 3 ? 'open' : ''}><summary><strong>${formatDateHeading(date)}</strong><span>${p} 待办${d ? ` · ${d} 完成` : ''}${s ? ` · ${s} 翻篇` : ''}</span></summary><div class="group-body">${items.map(r => taskRow(r, true)).join('')}</div></details>`; }).join('') : empty('这个智能清单里暂时没有事项');
  }

  function renderHome() {
    const records = sortedRecords('home'), filter = state.settings.shoppingFilter, month = isoDate().slice(0, 7), pending = records.filter(r => !r.data.bought), bought = records.filter(r => r.data.bought);
    setTxt('homeTotal', pending.length); setTxt('homeBudget', money(sum(pending, r => r.data.price))); setTxt('homeBought', bought.filter(r => (r.data.boughtDate || r.date).startsWith(month)).length);
    document.querySelectorAll('[data-shopping-filter]').forEach(b => b.classList.toggle('active', b.dataset.shoppingFilter === filter));
    const filtered = records.filter(r => filter === 'all' || (filter === 'pending' && !r.data.bought) || (filter === 'bought' && r.data.bought));
    document.getElementById('homeList').innerHTML = filtered.length ? filtered.map(r => `<div class="shopping-row ${r.data.bought ? 'bought' : ''}"><button class="check-btn ${r.data.bought ? 'checked' : ''}" data-action="toggle-shopping" data-id="${r.id}">${r.data.bought ? icon('i-check') : ''}</button><span class="shopping-main"><strong>${r.data.priority === 'high' ? '<i class="urgent-dot"></i>' : ''}${r.sample ? localizedHtml(r.data.name) : userHtml(r.data.name)}</strong><small>${r.sample ? localizedHtml(r.data.quantity || '数量未填') : userHtml(r.data.quantity || t('数量未填'))} · ${localizedHtml(r.data.category || '其他')}</small>${inlineNoteHtml(r.data.note, r.sample)}</span><span class="shopping-price"><strong>${r.data.price ? money(r.data.price) : t('待定')}</strong><small>${t(r.data.bought ? '已买' : '预计')}</small></span><button class="delete-btn" data-action="delete" data-id="${r.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></div>`).join('') : empty(filter === 'pending' ? '待买清单已经清空' : '这里还没有物品');
  }

  function renderMedia() {
    const year = String(new Date().getFullYear()), items = [...(state.mediaItems || [])].sort((a, b) => b.date.localeCompare(a.date)), finished = items.filter(i => i.status === '看完' && i.date.startsWith(year)), rated = finished.filter(i => i.rating > 0);
    const average = rated.length ? sum(rated, i => i.rating) / rated.length : 0, typeCounts = {}; finished.forEach(i => typeCounts[i.type] = (typeCounts[i.type] || 0) + 1);
    setTxt('mediaYear', year); setTxt('mediaFinished', `${finished.length} 部`); setTxt('mediaAverage', average ? `${average.toFixed(1)} ★` : '—'); setTxt('mediaFavorite', Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—');
    const dist = Array.from({ length: 5 }, (_, i) => rated.filter(it => it.rating === i + 1).length), max = Math.max(1, ...dist);
    document.getElementById('ratingDistribution').innerHTML = dist.map((c, i) => `<div class="rating-bar"><b>${c}</b><span style="--h:${Math.max(4, c / max * 72)}px"></span><small>${i + 1} 星</small></div>`).join('');
    document.querySelectorAll('[data-media-view]').forEach(b => b.classList.toggle('active', b.dataset.mediaView === state.settings.mediaView));
    document.getElementById('mediaStatusFilter').value = state.settings.mediaStatusFilter;
    document.getElementById('mediaRatingFilter').value = String(state.settings.mediaRatingFilter || 0);
    const filtered = items.filter(it => (state.settings.mediaStatusFilter === 'all' || it.status === state.settings.mediaStatusFilter) && (!Number(state.settings.mediaRatingFilter) || it.rating >= Number(state.settings.mediaRatingFilter)));
    const collection = document.getElementById('mediaCollection'); collection.className = state.settings.mediaView === 'list' ? 'media-list' : 'media-wall';
    collection.innerHTML = filtered.length ? filtered.map(item => {
      const name = item.sample ? localizedHtml(item.name) : userHtml(item.name), plainName = item.sample ? translateText(item.name) : item.name, review = item.sample ? localizedHtml(item.review) : userHtml(item.review);
      return `<article class="media-card"><div class="media-cover">${item.cover ? `<img src="${item.cover}" alt="${escapeHtml(plainName)}${t('封面')}">` : `<div class="media-placeholder">${name}</div>`}</div><div class="media-card-body"><h3 title="${escapeHtml(plainName)}" ${item.sample ? '' : 'data-user-content'}>${name}</h3><div class="media-meta"><span class="media-type-tag">${t(item.type)}</span> · <select class="media-status-select" data-action="change-media-status" data-id="${item.id}">${['想看', '在看', '看完', '弃了'].map(st => `<option value="${st}" ${item.status === st ? 'selected' : ''}>${t(st)}</option>`).join('')}</select><div class="stars-interactive">${[1, 2, 3, 4, 5].map(st => `<button type="button" class="star-btn ${item.rating >= st ? 'active' : ''}" data-action="set-media-rating" data-id="${item.id}" data-rating="${st}" title="${st} 星">★</button>`).join('')}</div></div>${item.review ? `<p class="media-review" data-note-toggle="1" role="button" tabindex="0" title="点击展开/收起短评">“${review}”</p>` : ''}</div><button class="media-delete" data-action="delete-media" data-id="${item.id}" aria-label="${t('删除')}">${icon('i-trash')}</button></article>`;
    }).join('') : empty('这个筛选条件下还没有作品');
  }

  function renderArchive() { const filter = state.settings.archiveFilter || 'all', groups = groupByDate(sortedRecords().filter(r => filter === 'all' || r.type === filter)); document.querySelectorAll('#archiveFilters button').forEach(b => b.classList.toggle('active', b.dataset.filter === filter)); document.getElementById('archiveList').innerHTML = Object.keys(groups).length ? Object.entries(groups).map(([date, items], i) => `<details class="archive-day" ${i < 3 ? 'open' : ''}><summary><strong>${formatDateHeading(date)}</strong><span>${LANG === 'en' ? `${items.length} entries` : `${items.length} 条记录`}</span></summary><div class="group-body">${items.map(r => `<div class="archive-record"><span class="type-tag">${t((TYPE_META[r.type] || TYPE_META.home).label)}</span><span><strong>${recordTitleHtml(r)}</strong><small>${recordDetailHtml(r)}</small></span><span>${escapeHtml(valueFor(r))}</span></div>`).join('')}</div></details>`).join('') : empty('这个范围还没有记录'); }
  function renderBackupStatus() { document.getElementById('clearSamplesBtn').hidden = !state.records.some(r => r.sample) && !state.habits.some(h => h.sample) && !state.mediaItems.some(i => i.sample); }
  function renderHabitManageList() { document.getElementById('habitManageList').innerHTML = state.habits.length ? state.habits.map(h => { const isBuiltIn = HABIT_DEFS.some(d => d.key === h.key) || h.sample, hdef = HABIT_DEFS.find(d => d.key === h.key), unit = h.type === 'check' ? localizedHtml('次') : hdef ? escapeHtml(resolveHabitUnit(hdef)) : isBuiltIn ? localizedHtml(h.unit) : userHtml(h.unit); return `<div class="custom-manage-row"><span><strong>${habitNameHtml(h)}</strong><small>${t(h.type === 'check' ? '完成 / 未完成' : h.type === 'counter' ? '计数累加' : '填写数值')} · ${LANG === 'en' ? 'Target' : '目标'} ${h.target} ${unit}</small></span><button type="button" data-action="delete-habit-custom" data-id="${h.id}" aria-label="${t('删除习惯')}">${icon('i-trash')}</button></div>`; }).join('') : empty('还没有习惯'); }
  function openHabitSettings() { renderHabitManageList(); document.getElementById('habitSettings').hidden = false; setTimeout(() => document.getElementById('habitSettingsForm').elements.name.focus(), 80); }
  function closeHabitSettings() { document.getElementById('habitSettings').hidden = true; }
  function renderPlanManageList() { document.getElementById('planManageList').innerHTML = state.settings.weeklyPlan.length ? state.settings.weeklyPlan.map(item => { const isDef = DEFAULT_PLAN.some(p => p.id === item.id); return `<div class="custom-manage-row"><span><strong>${isDef ? (LANG === 'en' && item.titleEn ? item.titleEn : localizedHtml(item.title)) : userHtml(item.title)}</strong><small>${t(item.group)} · ${isDef ? (LANG === 'en' && item.noteEn ? item.noteEn : localizedHtml(item.note || '无补充说明')) : userHtml(item.note || t('无补充说明'))}</small></span><button type="button" data-action="delete-plan" data-id="${item.id}" aria-label="${t('删除计划')}">${icon('i-trash')}</button></div>`; }).join('') : empty('还没有周计划'); }
  function openPlanSettings() { renderPlanManageList(); document.getElementById('planSettings').hidden = false; setTimeout(() => document.getElementById('planSettingsForm').elements.title.focus(), 80); }
  function closePlanSettings() { document.getElementById('planSettings').hidden = true; }
  function openFitnessProfile() {
    const form = document.getElementById('fitnessProfileForm'), profile = state.settings.fitnessProfile || {}, records = sortedRecords('fitness', true).filter(r => r.data.weight);
    ['height', 'target', 'age', 'sex', 'activity'].forEach(k => form.elements[k].value = profile[k] || '');
    form.elements.startWeight.value = profile.startWeight || records[0]?.data.weight || records.at(-1)?.data.weight || 70;
    document.getElementById('fitnessProfileSettings').hidden = false; setTimeout(() => form.elements.startWeight.focus(), 80);
  }
  function closeFitnessProfile() { document.getElementById('fitnessProfileSettings').hidden = true; }

  function editFitnessRecord(id) {
    const rec = state.records.find(r => r.id === id && r.type === 'fitness'), form = document.getElementById('fitnessForm');
    if (!rec || !form) return;
    if (document.getElementById('fitnessEditId')) document.getElementById('fitnessEditId').value = rec.id;
    if (form.elements.weight) form.elements.weight.value = rec.data.weight > 0 ? rec.data.weight : '';
    if (form.elements.bodyFat) form.elements.bodyFat.value = rec.data.bodyFat > 0 ? rec.data.bodyFat : '';
    if (form.elements.calories) { const inCal = getFitnessRecordIntake(rec); form.elements.calories.value = inCal > 0 ? inCal : ''; }
    if (form.elements.duration) form.elements.duration.value = rec.data.duration || '';
    if (form.elements.date) form.elements.date.value = rec.date;
    if (form.elements.note) form.elements.note.value = rec.data.note || '';
    const cancelBtn = document.getElementById('fitnessCancelEditBtn'), span = document.querySelector('#fitnessSubmitBtn span');
    if (cancelBtn) cancelBtn.style.display = 'block';
    if (span) span.textContent = `💾 保存修改 (${rec.date === isoDate() ? '今日实时' : rec.date})`;
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { form.elements.weight?.focus(); form.elements.weight?.select?.(); }, 100);
  }
  function cancelFitnessEdit() {
    const form = document.getElementById('fitnessForm'); if (!form) return;
    if (document.getElementById('fitnessEditId')) document.getElementById('fitnessEditId').value = '';
    form.reset();
    const cancelBtn = document.getElementById('fitnessCancelEditBtn'), span = document.querySelector('#fitnessSubmitBtn span');
    if (cancelBtn) cancelBtn.style.display = 'none';
    if (span) span.textContent = '保存今日数据';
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

    const noteVal = String(d.note || d.detail || '');
    const noteInput = form.elements['note'];
    const noteReader = document.getElementById('taskNoteReader');
    const noteReaderBody = document.getElementById('taskNoteReaderBody');
    const noteTools = document.getElementById('taskNoteTools');
    const toggleBtn = document.getElementById('btnToggleTaskNoteEdit');
    const copyBtn = document.getElementById('btnCopyTaskNote');

    form.elements['title'].value = d.title || '';
    form.elements['date'].value = task.date || isoDate();
    form.elements['startTime'].value = startTime;
    form.elements['endTime'].value = endTime;
    form.elements['duration'].value = duration;
    form.elements['list'].value = d.list || d.category || '生活';
    form.elements['priority'].value = d.priority || 'normal';
    form.elements['remind'].checked = d.remind !== false;
    noteInput.value = noteVal;

    const setNoteMode = (mode) => {
      const hasVal = Boolean(noteInput.value.trim());
      if (noteTools) noteTools.hidden = !hasVal;
      if (mode === 'read' && hasVal && noteReader && noteReaderBody) {
        noteReaderBody.textContent = noteInput.value.trim();
        noteReader.hidden = false;
        noteInput.hidden = true;
        if (toggleBtn) toggleBtn.textContent = '✏️ 编辑备注';
      } else {
        if (noteReader) noteReader.hidden = true;
        noteInput.hidden = false;
        if (toggleBtn) toggleBtn.textContent = '📖 预览便签';
        window.AtomThemeStudio?.resizeTextarea?.(noteInput);
      }
    };

    if (form.dataset.noteReaderBound !== '1') {
      form.dataset.noteReaderBound = '1';
      toggleBtn?.addEventListener('click', () => {
        const nextMode = noteInput.hidden ? 'edit' : 'read';
        setNoteMode(nextMode);
        if (nextMode === 'edit') {
          window.AtomThemeStudio?.resizeTextarea?.(noteInput);
          noteInput.focus();
        }
      });
      noteReader?.addEventListener('click', () => {
        setNoteMode('edit');
        window.AtomThemeStudio?.resizeTextarea?.(noteInput);
        noteInput.focus();
      });
      copyBtn?.addEventListener('click', async () => {
        const txt = noteInput.value.trim();
        if (!txt) return;
        try {
          await navigator.clipboard.writeText(txt);
          toast('已复制备注内容');
        } catch {
          toast('请长按备注内容手动复制');
        }
      });
    }

    const isRichNote = Boolean(noteVal.trim()) && (d.list === 'AI日报' || d.category === 'AI日报' || noteVal.includes('\n') || noteVal.length > 36);
    setNoteMode(isRichNote ? 'read' : 'edit');

    modal.hidden = false;
    if (!isRichNote) {
      setTimeout(() => {
        form.elements['title'].focus();
      }, 80);
    }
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
    if(!document.documentElement?.getAttribute?.('data-atom-theme')){document.documentElement.style.setProperty('--plum',theme.primary);document.documentElement.style.setProperty('--plum-soft',theme.soft);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme.primary);}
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
  function renderAll(){
    applyBrand();
    const active = getActiveViewName();
    if (!active) {
      Object.keys(VIEW_RENDERERS).forEach(v => flushViewRender(v));
      return;
    }
    Object.keys(VIEW_RENDERERS).forEach(v => dirtyViews.add(v));
    flushViewRender(active);
  }

  function setDateDefaults(){document.querySelectorAll('input[type="date"][name="date"]').forEach(input=>{if(!input.value)input.value=isoDate();});}
  function serializeForm(form){const values={};Array.from(form.elements).forEach(field=>{if(!field.name||field.type==='submit'||(field.type==='radio'&&!field.checked))return;values[field.name]=field.type==='checkbox'?field.checked:field.value;});return values;}
  function restoreDrafts(){document.querySelectorAll('form[data-draft]').forEach(form=>{const draft=state.drafts[form.dataset.draft];if(!draft)return;const todayStr=isoDate();const isEmptyFitnessDraft=form.id==='fitnessForm'&&!draft.weight&&!draft.bodyFat&&!draft.calories&&!draft.duration&&!String(draft.note||'').trim();Object.entries(draft).forEach(([name,value])=>{if(isEmptyFitnessDraft&&name==='date'&&value!==todayStr){value=todayStr;draft.date=todayStr;}form.querySelectorAll(`[name="${CSS.escape(name)}"]`).forEach(field=>{if(field.type==='radio')field.checked=field.value===value;else if(field.type==='checkbox')field.checked=Boolean(value);else field.value=value;});});});updateMoneyCategories();}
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

    // 属相 + 大概年龄反推年份助手状态
    const zodiacAssistState = {
      open: false,
      zodiac: '',
      minAge: null,
      maxAge: null,
      selectedYear: null,
      customMode: false
    };

    function getActiveAnnivType() {
      const isLunar = document.getElementById('annivIsLunar')?.value === '1';
      return isLunar
        ? (document.getElementById('annivLunarType')?.value || 'birthday')
        : (document.getElementById('annivSolarType')?.value || 'birthday');
    }

    function syncZodiacAssistantVisibility() {
      const wrap = document.getElementById('annivZodiacAssistant');
      if (!wrap) return;
      const isBirthday = getActiveAnnivType() === 'birthday';
      wrap.style.display = isBirthday ? 'block' : 'none';
      if (!isBirthday && zodiacAssistState.open) {
        zodiacAssistState.open = false;
        const panel = document.getElementById('annivZodiacPanel');
        const toggle = document.getElementById('btnToggleZodiacHelper');
        if (panel) panel.hidden = true;
        if (toggle) {
          toggle.classList.remove('is-open');
          toggle.setAttribute('aria-expanded', 'false');
        }
      }
    }

    function updatePickedZodiacTag(zodiacInfo, year) {
      const tag = document.getElementById('zodiacHelperPickedTag');
      if (!tag) return;
      tag.textContent = (year && zodiacInfo) ? `已选 ${year}年 · ${zodiacInfo.emoji}属${zodiacInfo.animal}` : '';
      tag.hidden = !(year && zodiacInfo);
    }

    function getZodiacTargetDateContext() {
      if (document.getElementById('annivIsLunar')?.value === '1') {
        return { isLunar: true, month: parseInt(document.getElementById('annivLunarMonth')?.value || 1, 10), day: parseInt(document.getElementById('annivLunarDay')?.value || 1, 10), isLeap: !!document.getElementById('annivIsLeap')?.checked };
      }
      const sDate = document.getElementById('annivSolarDate')?.value || '';
      return /^\d{4}-\d{2}-\d{2}$/.test(sDate)
        ? { isLunar: false, month: parseInt(sDate.slice(5, 7), 10), day: parseInt(sDate.slice(8, 10), 10), isLeap: false }
        : { isLunar: false, month: null, day: null, isLeap: false };
    }

    function renderZodiacCandidates() {
      const box = document.getElementById('zodiacCandidatesBox'); if (!box) return;
      if (!window.LunarCalendar?.inferBirthYearsByZodiac) { box.innerHTML = `<div class="zodiac-empty-tip">农历引擎载入中，请稍候…</div>`; return; }
      if (!zodiacAssistState.zodiac || zodiacAssistState.minAge === null || zodiacAssistState.maxAge === null) {
        box.innerHTML = `<div class="zodiac-empty-tip">${!zodiacAssistState.zodiac ? '先点选上面的属相，再选大概年龄段' : '再点选一个大概年龄段（或输入自定义区间），马上给出候选年份'}</div>`;
        return;
      }
      const dateCtx = getZodiacTargetDateContext();
      const candidates = window.LunarCalendar.inferBirthYearsByZodiac({ zodiac: zodiacAssistState.zodiac, minAge: zodiacAssistState.minAge, maxAge: zodiacAssistState.maxAge, isLunar: dateCtx.isLunar, month: dateCtx.month, day: dateCtx.day, isLeap: dateCtx.isLeap });
      if (!candidates.length) { box.innerHTML = `<div class="zodiac-empty-tip">1900–2100 年内未找到符合条件的出生年份，请调整年龄区间试试</div>`; return; }
      box.innerHTML = candidates.map(cand => {
        const isPicked = Number(zodiacAssistState.selectedYear) === Number(cand.fillYear);
        const matchCls = cand.matchType === 'exact' ? 'match-exact' : (cand.matchType === 'xusui' ? 'match-xusui' : 'match-nearby');
        const solarDiffHint = (!dateCtx.isLunar && cand.solarYear !== cand.lunarYear) ? `（阳历春节前，农历属${cand.zodiac}）` : '';
        return `<button type="button" class="zodiac-cand-btn ${isPicked ? 'active' : ''}" data-fill-year="${cand.fillYear}" data-lunar-year="${cand.lunarYear}" data-zodiac="${cand.zodiac}" data-emoji="${cand.emoji}"><div class="zodiac-cand-top"><div><span class="zodiac-cand-year">${cand.emoji} ${cand.fillYear} 年出生</span><span class="zodiac-cand-ganzhi">${cand.ganZhiYear}年${solarDiffHint}</span></div><span class="zodiac-match-pill ${matchCls}">${cand.matchLabel}</span></div><div class="zodiac-cand-sub"><span>按今年算：<strong>${cand.zhouSui} 周岁</strong> · 虚岁 ${cand.xuSui} 岁</span><span class="zodiac-cand-action">${isPicked ? '✓ 已填入' : '点选填入 →'}</span></div></button>`;
      }).join('');
    }

    function resetAnnivZodiacAssistant() {
      Object.assign(zodiacAssistState, { open: false, zodiac: '', minAge: null, maxAge: null, selectedYear: null, customMode: false });
      const panel = document.getElementById('annivZodiacPanel'), toggle = document.getElementById('btnToggleZodiacHelper'), customBtn = document.getElementById('btnZodiacCustomRange'), customRow = document.getElementById('zodiacCustomRangeRow');
      if (panel) panel.hidden = true;
      if (toggle) { toggle.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
      if (customBtn) customBtn.classList.remove('active');
      if (customRow) customRow.hidden = true;
      ['zodiacAgeMin', 'zodiacAgeMax'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
      document.querySelectorAll('#zodiacAnimalGrid .zodiac-animal-btn.active, #zodiacDecadeGrid .zodiac-decade-btn.active').forEach(b => b.classList.remove('active'));
      updatePickedZodiacTag(null, null); renderZodiacCandidates(); syncZodiacAssistantVisibility();
    }
    window.resetAnnivZodiacAssistant = resetAnnivZodiacAssistant;

    window.setAnnivCalendarMode = function(mode) {
      const isLunar = mode === 'lunar';
      document.getElementById('btnAnnivCalSolar')?.classList.toggle('active', !isLunar);
      document.getElementById('btnAnnivCalLunar')?.classList.toggle('active', isLunar);
      const isLunarInput = document.getElementById('annivIsLunar'), solarFields = document.getElementById('annivSolarFields'), lunarFields = document.getElementById('annivLunarFields');
      if (isLunarInput) isLunarInput.value = isLunar ? '1' : '0';
      if (solarFields) solarFields.style.display = isLunar ? 'none' : 'block';
      if (lunarFields) lunarFields.style.display = isLunar ? 'block' : 'none';
      isLunar ? updateAnnivLunarPreview() : updateAnnivSolarPreview();
      syncZodiacAssistantVisibility();
      if (zodiacAssistState.open) renderZodiacCandidates();
    };

    const renderOccPills = occ => `${occ.zodiacLabel ? `<span class="anniv-zodiac-pill">${occ.zodiacLabel}</span>` : ''}${occ.countLabel ? `<span class="anniv-age-pill">${occ.countLabel}</span>` : ''}`;
    window.updateAnnivSolarPreview = function() {
      const preview = document.getElementById('annivSolarPreview'); if (!preview || !window.LunarCalendar) return;
      const dateVal = document.getElementById('annivSolarDate')?.value || '', tVal = document.getElementById('annivSolarType')?.value || 'birthday';
      const occ = /^\d{4}-\d{2}-\d{2}$/.test(dateVal) ? window.LunarCalendar.getNextOccurrence({ date: dateVal, is_lunar: 0, type: tVal }) : null;
      if (!occ) { preview.style.display = 'none'; preview.innerHTML = ''; return; }
      preview.style.display = 'flex';
      preview.innerHTML = `<span>✨ 下一次到期：<strong>${occ.nextDate}</strong>（还有 <strong>${occ.diffDays}</strong> 天）</span>${renderOccPills(occ)}`;
    };

    window.updateAnnivLunarPreview = function() {
      const preview = document.getElementById('annivLunarPreview'); if (!preview || !window.LunarCalendar) return;
      const yVal = document.getElementById('annivLunarYear')?.value, mVal = parseInt(document.getElementById('annivLunarMonth')?.value || 1), dVal = parseInt(document.getElementById('annivLunarDay')?.value || 1);
      const isLeap = document.getElementById('annivIsLeap')?.checked, tVal = document.getElementById('annivLunarType')?.value || 'birthday', pad = n => String(n).padStart(2, '0');
      const occ = window.LunarCalendar.getNextOccurrence({ date: yVal ? `${yVal}-${pad(mVal)}-${pad(dVal)}` : `${pad(mVal)}-${pad(dVal)}`, is_lunar: 1, lunar_month: mVal, lunar_day: dVal, is_leap: isLeap ? 1 : 0, type: tVal });
      preview.innerHTML = occ ? `<span>✨ 下一次到期：<strong>${occ.nextDate}</strong> (还有 <strong>${occ.diffDays}</strong> 天)</span>${renderOccPills(occ)}` : '✨ 农历日期已就绪';
    };

    const lunarDaySelect = document.getElementById('annivLunarDay');
    if (lunarDaySelect && window.LunarCalendar) {
      lunarDaySelect.innerHTML = Array.from({ length: 30 }, (_, k) => `<option value="${k + 1}">${window.LunarCalendar.lunarDayNames[k + 1] || `${k + 1}日`}</option>`).join('');
    }

    document.getElementById('btnAnnivCalSolar')?.addEventListener('click', () => setAnnivCalendarMode('solar'));
    document.getElementById('btnAnnivCalLunar')?.addEventListener('click', () => setAnnivCalendarMode('lunar'));

    const btnToggleZodiac = document.getElementById('btnToggleZodiacHelper'), annivZodiacPanel = document.getElementById('annivZodiacPanel');
    btnToggleZodiac && annivZodiacPanel && btnToggleZodiac.addEventListener('click', () => {
      zodiacAssistState.open = !zodiacAssistState.open;
      annivZodiacPanel.hidden = !zodiacAssistState.open;
      btnToggleZodiac.classList.toggle('is-open', zodiacAssistState.open);
      btnToggleZodiac.setAttribute('aria-expanded', zodiacAssistState.open ? 'true' : 'false');
      if (zodiacAssistState.open) renderZodiacCandidates();
    });

    document.getElementById('zodiacAnimalGrid')?.addEventListener('click', e => {
      const btn = e.target.closest('.zodiac-animal-btn'); if (!btn) return;
      zodiacAssistState.zodiac = btn.dataset.zodiac || ''; zodiacAssistState.selectedYear = null;
      document.querySelectorAll('#zodiacAnimalGrid .zodiac-animal-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderZodiacCandidates();
    });

    document.getElementById('zodiacDecadeGrid')?.addEventListener('click', e => {
      const btn = e.target.closest('.zodiac-decade-btn'); if (!btn) return;
      Object.assign(zodiacAssistState, { minAge: parseInt(btn.dataset.min, 10), maxAge: parseInt(btn.dataset.max, 10), selectedYear: null, customMode: false });
      const customRow = document.getElementById('zodiacCustomRangeRow'); if (customRow) customRow.hidden = true;
      document.getElementById('btnZodiacCustomRange')?.classList.remove('active');
      document.querySelectorAll('#zodiacDecadeGrid .zodiac-decade-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderZodiacCandidates();
    });

    const btnZodiacCustom = document.getElementById('btnZodiacCustomRange'), zodiacCustomRow = document.getElementById('zodiacCustomRangeRow');
    btnZodiacCustom && zodiacCustomRow && btnZodiacCustom.addEventListener('click', () => {
      zodiacAssistState.customMode = !zodiacAssistState.customMode;
      zodiacCustomRow.hidden = !zodiacAssistState.customMode;
      btnZodiacCustom.classList.toggle('active', zodiacAssistState.customMode);
      if (zodiacAssistState.customMode) {
        document.querySelectorAll('#zodiacDecadeGrid .zodiac-decade-btn.active').forEach(b => b.classList.remove('active'));
        const minEl = document.getElementById('zodiacAgeMin'), maxEl = document.getElementById('zodiacAgeMax');
        if (minEl && zodiacAssistState.minAge !== null) minEl.value = zodiacAssistState.minAge;
        if (maxEl && zodiacAssistState.maxAge !== null) maxEl.value = zodiacAssistState.maxAge;
        minEl?.focus();
      }
    });

    ['zodiacAgeMin', 'zodiacAgeMax'].forEach(id => document.getElementById(id)?.addEventListener('input', () => {
      const minRaw = document.getElementById('zodiacAgeMin')?.value, maxRaw = document.getElementById('zodiacAgeMax')?.value;
      zodiacAssistState.minAge = minRaw !== '' ? parseInt(minRaw, 10) : (maxRaw !== '' ? parseInt(maxRaw, 10) : null);
      zodiacAssistState.maxAge = maxRaw !== '' ? parseInt(maxRaw, 10) : (minRaw !== '' ? parseInt(minRaw, 10) : null);
      zodiacAssistState.selectedYear = null; renderZodiacCandidates();
    }));

    document.getElementById('zodiacCandidatesBox')?.addEventListener('click', e => {
      const btn = e.target.closest('.zodiac-cand-btn'); if (!btn) return;
      const fillYear = parseInt(btn.dataset.fillYear, 10), zodiac = btn.dataset.zodiac || '', emoji = btn.dataset.emoji || '';
      if (!Number.isInteger(fillYear)) return;
      zodiacAssistState.selectedYear = fillYear;
      if (document.getElementById('annivIsLunar')?.value === '1') {
        const yInput = document.getElementById('annivLunarYear'); if (yInput) yInput.value = String(fillYear);
        updateAnnivLunarPreview(); toast(`🔮 已填入农历 ${fillYear} 年（${emoji} 属${zodiac}）`);
      } else {
        const sInput = document.getElementById('annivSolarDate');
        if (sInput) {
          const curVal = sInput.value || '', hadValidMd = /^\d{4}-\d{2}-\d{2}$/.test(curVal);
          let mm = hadValidMd ? curVal.slice(5, 7) : '01', dd = hadValidMd ? curVal.slice(8, 10) : '01';
          if (mm === '02' && dd === '29' && !((fillYear % 4 === 0 && fillYear % 100 !== 0) || fillYear % 400 === 0)) dd = '28';
          sInput.value = `${fillYear}-${mm}-${dd}`;
          updateAnnivSolarPreview();
          toast(hadValidMd ? `🔮 已改为 ${fillYear}-${mm}-${dd}（${emoji} 属${zodiac}）` : `🔮 已填入 ${fillYear} 年（${emoji} 属${zodiac}），请顺手确认月日`);
        }
      }
      updatePickedZodiacTag({ emoji, animal: zodiac }, fillYear); renderZodiacCandidates();
    });

    const bindAnnivLive = (ids, updateFn) => ids.forEach(id => {
      const el = document.getElementById(id); if (!el) return;
      const fn = () => { updateFn(); syncZodiacAssistantVisibility(); if (zodiacAssistState.open) renderZodiacCandidates(); };
      el.addEventListener('change', fn); el.addEventListener('input', fn);
    });
    bindAnnivLive(['annivSolarDate', 'annivSolarType'], updateAnnivSolarPreview);
    bindAnnivLive(['annivLunarYear', 'annivLunarMonth', 'annivLunarDay', 'annivIsLeap', 'annivLunarType'], updateAnnivLunarPreview);
    syncZodiacAssistantVisibility();

    const resetAnnivFormUI = () => {
      aForm.reset(); resetAnnivZodiacAssistant(); setAnnivCalendarMode('solar');
      const editEl = document.getElementById('annivEditId'), span = document.querySelector('#annivSubmitBtn span'), cancelBtn = document.getElementById('annivCancelEditBtn');
      if (editEl) editEl.value = '';
      if (span) span.textContent = '🎂 保存重要日子';
      if (cancelBtn) cancelBtn.style.display = 'none';
      if (aForm.elements.date && calState.selectedDate) { aForm.elements.date.value = calState.selectedDate; updateAnnivSolarPreview(); }
    };
    if (aForm) {
      aForm.addEventListener('submit', e => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget)), isLunar = Number(data.is_lunar) === 1, pad = n => String(n).padStart(2, '0');
        let finalDate = '', finalType = 'birthday', lMonth = 0, lDay = 0, isLeap = 0;
        if (isLunar) {
          finalType = data.lunar_type || 'birthday'; lMonth = parseInt(data.lunar_month || 1); lDay = parseInt(data.lunar_day || 1);
          isLeap = data.is_leap ? 1 : 0; const y = (data.lunar_year || '').trim();
          finalDate = y ? `${y}-${pad(lMonth)}-${pad(lDay)}` : `${pad(lMonth)}-${pad(lDay)}`;
        } else { finalDate = data.date || ''; finalType = data.type || 'birthday'; }
        const fn = data.anniv_id ? updateAnniversary : addAnniversary;
        fn(...(data.anniv_id ? [data.anniv_id] : []), data.title, finalDate, finalType, data.remind_days, data.blessing, isLunar ? 1 : 0, lMonth, lDay, isLeap);
        resetAnnivFormUI();
      });
      document.getElementById('annivCancelEditBtn')?.addEventListener('click', resetAnnivFormUI);
    }

    document.getElementById('homeForm').addEventListener('submit', e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); if (addRecord('home', isoDate(), { name: data.name.trim(), quantity: data.quantity.trim(), category: data.category, price: Number(data.price || 0), priority: data.priority, note: data.note.trim(), bought: false })) clearDraft(e.currentTarget); });
    const coverInput = document.getElementById('mediaCoverInput'), coverUpload = coverInput.closest('.cover-upload');
    coverUpload.addEventListener('dragover', e => { e.preventDefault(); coverUpload.classList.add('drag-over'); });
    coverUpload.addEventListener('dragleave', e => { e.preventDefault(); coverUpload.classList.remove('drag-over'); });
    coverUpload.addEventListener('drop', e => { e.preventDefault(); coverUpload.classList.remove('drag-over'); if (e.dataTransfer.files?.length) { coverInput.files = e.dataTransfer.files; coverInput.dispatchEvent(new Event('change')); } });
    coverInput.addEventListener('change', async e => { const [file] = e.target.files; if (!file) return; if (file.size > 12 * 1024 * 1024) { toast('封面图片不能超过 12MB'); e.target.value = ''; return; } try { pendingMediaCover = await compressCover(file); const preview = document.getElementById('mediaCoverPreview'); preview.style.backgroundImage = `url(${pendingMediaCover})`; preview.closest('.cover-upload').classList.add('has-cover'); toast('封面已保存'); } catch (error) { toast(error.message); resetMediaCover(); } });
    document.getElementById('mediaForm').addEventListener('submit', e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)), newItem = { id: uid(), name: data.name.trim(), type: data.type, status: data.status, rating: Number(data.rating || 0), review: data.review.trim(), date: data.date, cover: pendingMediaCover, sample: false }; state.mediaItems.push(newItem); pushMedia(newItem); state.settings.recordsSinceExport = Number(state.settings.recordsSinceExport || 0) + 1; const saved = saveState(true); renderAll(); if (saved) { clearDraft(e.currentTarget); resetMediaCover(); toast('已加入书影音清单'); } });
    document.getElementById('habitTypeSelect').addEventListener('change', e => { const form = document.getElementById('habitSettingsForm'), isCheck = e.target.value === 'check'; form.elements.target.value = isCheck ? '1' : form.elements.target.value; form.elements.unit.value = isCheck ? '次' : form.elements.unit.value; document.getElementById('habitTargetFields').classList.toggle('is-check', isCheck); });
    document.getElementById('habitSettingsForm').addEventListener('submit', e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget)), isCheck = data.type === 'check';
      const newHabit = { id: uid(), key: `custom-${uid()}`, name: data.name.trim(), type: data.type, target: isCheck ? 1 : Math.max(.1, Number(data.target || 1)), unit: isCheck ? '次' : data.unit.trim() || '次', tone: data.tone, entries: {}, sample: false };
      state.habits.push(newHabit);
      if (ONLINE && !LOCAL_ONLY) fetch('/api/habits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: newHabit.id, name: newHabit.name, mode: newHabit.type === 'check' ? 'boolean' : (newHabit.type === 'counter' ? 'counter' : 'number'), target: newHabit.target, unit: newHabit.unit, icon: newHabit.tone || 'sage', order_idx: state.habits.length }) }).catch(() => {});
      const saved = saveState(); renderAll(); renderHabitManageList();
      if (saved) { e.currentTarget.reset(); document.getElementById('habitTypeSelect').dispatchEvent(new Event('change')); toast('新习惯已加入'); }
    });
    document.getElementById('planSettingsForm').addEventListener('submit', e => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)); state.settings.weeklyPlan.push({ id: uid(), group: data.group, title: data.title.trim(), note: data.note.trim() || '按自己的节奏完成', done: false }); const saved = saveState(); renderFitness(); renderPlanManageList(); if (saved) { e.currentTarget.reset(); toast('新计划已加入'); } });
    document.getElementById('fitnessProfileForm').addEventListener('submit', async e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget)), nextProfile = { ...state.settings.fitnessProfile, height: Number(data.height), startWeight: Number(data.startWeight), target: Number(data.target), age: Number(data.age), sex: data.sex, activity: Number(data.activity) };
      state.settings.fitnessProfile = nextProfile;
      if (ONLINE && !LOCAL_ONLY) try { await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fitness_profile: nextProfile }) }); } catch (err) { console.error('Save fitness profile to API error:', err); }
      const saved = saveState(); renderFitness(); closeFitnessProfile(); if (saved) toast('目标设置已更新');
    });

    const getMealTypeByHour = () => { const h = new Date().getHours(); return h >= 5 && h < 10 ? '早餐' : h >= 10 && h < 14 ? '午餐' : h >= 14 && h < 17 ? '下午加餐' : h >= 17 && h < 21 ? '晚餐' : '夜间加餐'; };
    const mkManualMeal = (date, calories, note) => ({ id: 'manual-' + date, manual: true, name: (note && !/Apple Health|习惯打卡|专项运动/.test(note)) ? note : '饮食摄入餐', mealType: getMealTypeByHour(), time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), calories, macros: { protein: 0, carbs: 0, fat: 0 }, items: [] });

    const fitnessForm = document.getElementById('fitnessForm');
    if (fitnessForm) {
      fitnessForm.addEventListener('submit', e => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(fitnessForm)), editId = document.getElementById('fitnessEditId')?.value, weight = Number(data.weight);
        if (!(weight > 0)) return toast('请输入有效体重');
        const bodyFat = (data.bodyFat !== '' && data.bodyFat != null) ? Number(data.bodyFat) : null, calories = Number(data.calories || 0), duration = Number(data.duration || 0), date = data.date || isoDate(), note = (data.note || '').trim();
        const targetRecord = editId ? state.records.find(r => r.id === editId && r.type === 'fitness') : pickCanonicalDayFitnessRecord(date);
        if (targetRecord) {
          Object.assign(targetRecord, { date }); targetRecord.data = targetRecord.data || {};
          Object.assign(targetRecord.data, { weight, bodyFat, duration, note });
          const existingMeals = parseMealsArray(targetRecord.data.meals);
          if (calories > 0) {
            targetRecord.data.intake_calories = calories;
            if (!/\[习惯打卡\]/.test(note)) targetRecord.data.calories = calories;
            if (!existingMeals.length) targetRecord.data.meals = [mkManualMeal(date, calories, note)];
            else if (existingMeals.length === 1 && existingMeals[0].manual) { existingMeals[0].calories = calories; if (note && !/Apple Health|习惯打卡|专项运动/.test(note)) existingMeals[0].name = note; targetRecord.data.meals = existingMeals; }
          } else if (editId && !existingMeals.length) {
            targetRecord.data.intake_calories = 0; if (!(Number(targetRecord.data.burn_calories) > 0)) targetRecord.data.calories = 0;
          }
          updateRemoteFitness(targetRecord); saveState(); renderAll(); toast(editId ? '身体记录已修改' : '今日身体与饮食已更新');
        } else {
          addRecord('fitness', date, { weight, bodyFat, calories, intake_calories: calories, burn_calories: 0, steps: 0, duration, meals: calories > 0 ? [mkManualMeal(date, calories, note)] : [], note });
        }
        if (duration >= 30 || /篮球|羽毛球|有氧|胸|背|腿|跑|球|健身|训练/.test(note)) {
          const exHabit = state.habits.find(h => h.key === 'exercise' || h.name?.includes('运动'));
          if (exHabit) { (exHabit.entries ||= {})[date] = 1; pushHabit(exHabit, date); }
          const pendingWo = state.records.find(r => r.type === 'planner' && r.date === date && !r.data.done && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
          if (pendingWo) { pendingWo.data.done = true; pendingWo.data.status = 'done'; updateRemotePlan(pendingWo); }
        }
        cancelFitnessEdit();
      });
    }
    document.getElementById('fitnessCancelEditBtn')?.addEventListener('click', cancelFitnessEdit);

    function handleMealScanResult(res) {
      if (!res) return;
      const today = isoDate();
      let todayRec = pickCanonicalDayFitnessRecord(today);
      if (!todayRec) {
        todayRec = { id: 'fit_' + today, remoteId: 'fit_' + today, type: 'fitness', date: today, createdAt: Date.now(), sample: false, data: { weight: getLatestValidWeight(), bodyFat: null, calories: 0, intake_calories: 0, burn_calories: 0, steps: 0, duration: 0, meals: [], note: '' } };
        state.records.push(todayRec);
      }
      todayRec.data = todayRec.data || {};
      todayRec.data.meals = parseMealsArray(todayRec.data.meals).filter(m => !m.manual);
      const newMeal = { id: uid(), name: res.summary || '健康餐食', mealType: getMealTypeByHour(), time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), calories: Number(res.total_calories || 0), macros: res.macros || { protein: 0, carbs: 0, fat: 0 }, items: Array.isArray(res.items) ? res.items : [], advice: res.advice || '' };
      todayRec.data.meals.push(newMeal);
      todayRec.data.intake_calories = sum(todayRec.data.meals, m => m.calories);
      if (!/\[习惯打卡\]/.test(String(todayRec.data.note || ''))) todayRec.data.calories = todayRec.data.intake_calories;
      const fForm = document.getElementById('fitnessForm'); if (fForm?.elements.calories) fForm.elements.calories.value = todayRec.data.intake_calories;
      saveState(); updateRemoteFitness(todayRec); renderFitness();
      toast(`🥗 已将「${newMeal.name}」(${newMeal.calories} kcal) 成功记入今日饮食清单！`);
    }
    window.handleMealScanResult = handleMealScanResult;

    ['btnOpenCalorieScanner', 'btnDualAddMeal'].forEach(id => document.getElementById(id)?.addEventListener('click', () => window.openCalorieScanner?.(handleMealScanResult)));
    document.addEventListener('click', e => {
      const mealId = e.target.closest('[data-action="delete-meal"]')?.dataset.mealId; if (!mealId) return;
      const today = isoDate(), todayRec = state.records.find(r => r.type === 'fitness' && r.date === today && Array.isArray(r.data?.meals) && r.data.meals.some(m => m.id === mealId));
      const meal = todayRec?.data?.meals?.find(m => m.id === mealId); if (!meal || !confirm(`确定删除「${meal.name || '这餐'}」吗？已为您移入数据回收站，可随时找回。`)) return;
      (state.trash ||= []).unshift({ id: meal.id, title: `餐食：${meal.name || '餐食'} (${meal.calories || 0} kcal)`, name: meal.name, type: 'meal', mealData: JSON.parse(JSON.stringify(meal)), recordDate: today, recordId: todayRec.id, _table: 'fitness_logs', _typeName: '餐食记录', _typeKey: 'fitness', _icon: '🥗', deleted_at: new Date().toISOString() });
      todayRec.data.meals = todayRec.data.meals.filter(m => m.id !== mealId);
      todayRec.data.intake_calories = sum(todayRec.data.meals, m => m.calories);
      if (!/\[习惯打卡\]/.test(String(todayRec.data.note || ''))) todayRec.data.calories = todayRec.data.intake_calories;
      const fForm = document.getElementById('fitnessForm'); if (fForm?.elements.calories) fForm.elements.calories.value = todayRec.data.intake_calories || '';
      saveState(); updateRemoteFitness(todayRec); renderFitness(); toast('已移入数据回收站，随时可找回');
    });

    const taskEditForm = document.getElementById('taskEditForm');
    if (taskEditForm) {
      taskEditForm.addEventListener('submit', saveTaskEdit);
      const sInput = taskEditForm.elements['startTime'], eInput = taskEditForm.elements['endTime'], dInput = taskEditForm.elements['duration'];
      const syncEditTimes = source => {
        const sVal = sInput?.value || '', eVal = eInput?.value || '', dVal = dInput?.value ? parseInt(dInput.value, 10) : null;
        if ((source === 'duration' || (source === 'start' && !eVal)) && sVal && dVal) {
          const [sh, sm] = sVal.split(':').map(Number), totalMins = sh * 60 + sm + dVal;
          if (eInput) eInput.value = `${String(Math.floor(totalMins / 60) % 24).padStart(2, '0')}:${String(totalMins % 60).padStart(2, '0')}`;
        } else if ((source === 'end' || source === 'start') && sVal && eVal) {
          const [sh, sm] = sVal.split(':').map(Number), [eh, em] = eVal.split(':').map(Number), diff = (eh * 60 + em) - (sh * 60 + sm);
          if (diff > 0 && dInput) dInput.value = diff;
        }
      };
      sInput?.addEventListener('change', () => syncEditTimes('start'));
      eInput?.addEventListener('change', () => syncEditTimes('end'));
      dInput?.addEventListener('input', () => syncEditTimes('duration'));
    }
  }

  function updateHabit(id, operation, value) {
    const h = state.habits.find(x => x.id === id); if (!h) return;
    const today = isoDate(), cur = Number(h.entries[today] || 0);
    const ops = { plus: cur + 1, minus: Math.max(0, cur - 1), toggle: habitDone(h) ? 0 : 1, quick: habitDone(h) ? 0 : Number(h.target || 1), number: clamp(Number(value || 0), 0, 9999) };
    if (operation in ops) h.entries[today] = ops[operation];
    pushHabit(h, today);
    const justDone = habitDone(h);
    if (justDone && (h.key === 'exercise' || h.name?.includes('运动'))) {
      const pendingWo = state.records.find(r => r.type === 'planner' && r.date === today && !r.data.done && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
      if (pendingWo) { pendingWo.data.done = true; pendingWo.data.status = 'done'; updateRemotePlan(pendingWo); }
      const fRec = pickCanonicalDayFitnessRecord(today);
      if (fRec) {
        let changed = false;
        if (!(Number(fRec.data.duration) >= 90)) { fRec.data.duration = Math.max(Number(fRec.data.duration) || 0, 90); changed = true; }
        const curNote = String(fRec.data.note || '');
        if (!pendingWo && !curNote.includes('[习惯打卡]') && !(Number(fRec.data.calories) > 0) && !(Number(fRec.data.intake_calories) > 0)) { fRec.data.calories = 500; changed = true; }
        if (!curNote.includes('[习惯打卡]')) { fRec.data.note = curNote ? `${curNote}\n[习惯打卡] 专项运动达标` : '[习惯打卡] 专项运动达标'; changed = true; }
        if (changed) updateRemoteFitness(fRec);
      } else {
        addRecord('fitness', today, { weight: getLatestValidWeight(), bodyFat: null, calories: pendingWo ? 0 : 500, burn_calories: 0, intake_calories: 0, steps: 0, meals: [], duration: 90, note: '[习惯打卡] 专项运动达标' });
      }
    }
    const saved = saveState(); renderAll();
    if (saved && justDone) {
      celebrate();
      const name = HABIT_DEFS.some(d => d.key === h.key) || h.sample ? translateText(h.name) : h.name;
      toast(LANG === 'en' ? `${name} completed — nicely done` : `${h.name}，完成得漂亮`);
    }
  }

  function toggleTask(id) {
    const task = state.records.find(r => r.id === id && r.type === 'planner'); if (!task) return;
    task.data.done = !task.data.done; task.data.status = task.data.done ? 'done' : 'pending';
    if (task.data.done) { task.data.skip_reason = ''; task.data.skip_type = ''; }
    updateRemotePlan(task);
    let linkedNotice = '';
    const taskDate = task.date || isoDate(), title = (task.data.title || '').trim();
    const isWorkout = task.data.category === 'workout' || WORKOUT_PRESETS.some(p => title.includes(p.name)) || /跑|运动|健身|训练|篮球|羽毛球|有氧|胸|背|腿/.test(title);
    if (task.data.done) {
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
      for (const r of habitRules) { if (r.regex.test(title)) { matchedHabit = state.habits.find(h => h.key === r.key || r.nameMatch.some(nm => (h.name || '').includes(nm))); if (matchedHabit) break; } }
      matchedHabit ||= state.habits.find(h => (h.name && title.includes(h.name)) || (title && (h.name || '').includes(title)));
      if (matchedHabit) {
        matchedHabit.entries ||= {};
        const addVal = matchedHabit.type === 'number' && task.data.duration ? task.data.duration : matchedHabit.type === 'counter' ? 1 : Number(matchedHabit.target || 1);
        matchedHabit.entries[taskDate] = Math.max(Number(matchedHabit.entries[taskDate] || 0), addVal);
        pushHabit(matchedHabit, taskDate); linkedNotice += `，已同步完成习惯【${matchedHabit.name}】`;
      }
      if (Array.isArray(state.settings.weeklyPlan) && /跑|运动|健身|训练|拉伸|骑行|球/.test(title)) {
        const wp = state.settings.weeklyPlan.find(p => p.group === '运动' && !p.done);
        if (wp) { wp.done = true; linkedNotice += `，周计划【${wp.title}】已达标`; }
      }
      if (isWorkout) {
        const durToAdd = Number(task.data.duration || 90), calToAdd = Number(task.data.calories || (WORKOUT_PRESETS.find(p => title.includes(p.name))?.calories || 500));
        const fRec = pickCanonicalDayFitnessRecord(taskDate);
        if (fRec) {
          fRec.data.duration = (Number(fRec.data.duration) || 0) + durToAdd;
          if (!(Number(fRec.data.intake_calories) > 0)) fRec.data.calories = (Number(fRec.data.calories) || 0) + calToAdd;
          const woTag = `[完成] ${title}`;
          if (!fRec.data.note) fRec.data.note = woTag; else if (!fRec.data.note.includes(woTag)) fRec.data.note += ` · ${woTag}`;
          updateRemoteFitness(fRec);
        } else {
          addRecord('fitness', taskDate, { weight: getLatestValidWeight(), bodyFat: null, calories: calToAdd, burn_calories: 0, intake_calories: 0, steps: 0, meals: [], duration: durToAdd, note: `[完成] ${title}` });
        }
        linkedNotice += `，健身运动时长 +${durToAdd}m (消耗 ${calToAdd}kcal)`;
      }
    } else if (isWorkout) {
      const durToSub = Number(task.data.duration || 90), calToSub = Number(task.data.calories || 500), fRec = pickCanonicalDayFitnessRecord(taskDate);
      if (fRec) {
        fRec.data.duration = Math.max(0, (Number(fRec.data.duration) || 0) - durToSub);
        if (!(Number(fRec.data.intake_calories) > 0)) fRec.data.calories = Math.max(0, (Number(fRec.data.calories) || 0) - calToSub);
        if (fRec.data.note) fRec.data.note = fRec.data.note.replace(` · [完成] ${title}`, '').replace(`[完成] ${title}`, '').trim();
        updateRemoteFitness(fRec);
      }
      if (!state.records.some(r => r.id !== task.id && r.type === 'planner' && r.date === taskDate && r.data.done && (r.data.category === 'workout' || /跑|运动|健身|训练/.test(r.data.title)))) {
        const exHabit = state.habits.find(h => h.key === 'exercise' || h.name?.includes('运动'));
        if (exHabit?.entries) { exHabit.entries[taskDate] = 0; pushHabit(exHabit, taskDate); }
      }
    }
    const saved = saveState(); renderAll();
    if (saved && task.data.done) { celebrate(); toast(`完成一项，心里轻一点${linkedNotice}`); }
  }

  const closeTaskSkipPopover = () => document.getElementById('taskSkipPopoverWrap')?.remove();
  function openTaskSkipPopover(id, anchorEl) {
    closeTaskSkipPopover();
    const task = state.records.find(r => r.id === id && r.type === 'planner'); if (!task) return;
    const d = task.data || {}, curReason = d.status === 'skipped' ? (d.skip_reason || '') : '';
    const mkBtns = (list, cls) => list.map(([ic, lb]) => `<button type="button" class="skip-reason-btn ${cls} ${curReason === lb ? 'active' : ''}" data-action="select-skip-reason" data-id="${task.id}" data-reason="${lb}" data-skiptype="${cls}"><span>${ic}</span><span>${lb}</span></button>`).join('');
    const wrap = document.createElement('div'); wrap.id = 'taskSkipPopoverWrap';
    wrap.innerHTML = `<div class="task-skip-popover-backdrop" data-action="close-skip-popover"></div><div class="task-skip-popover" role="dialog" aria-label="任务状态与未达成归因"><div class="skip-pop-head"><strong>🍃 ${escapeHtml(d.title || '今日事项')} · 翻篇或改期</strong><button type="button" class="skip-pop-close" data-action="close-skip-popover" aria-label="关闭">✕</button></div><button type="button" class="skip-pop-postpone-btn" data-action="postpone-task-tomorrow" data-id="${task.id}"><span>➡️ 顺延到明天做</span><small style="opacity:0.75;font-weight:500;">一键移至明日日程</small></button><div class="skip-pop-section-label">🛡️ 客观受阻（外因打断 · 心安理得翻篇）</div><div class="skip-pop-grid">${mkBtns([['🚨', '临时急事'], ['🤒', '身体不适'], ['🔄', '优先级让路'], ['🌧️', '外部受限']], 'objective')}</div><div class="skip-pop-section-label">🪞 未能坚持（诚实复盘 · 明日再战）</div><div class="skip-pop-grid">${mkBtns([['🔋', '精力耗尽'], ['📱', '分心摸鱼'], ['🧱', '畏难卡壳'], ['😴', '犯困早睡']], 'subjective')}</div><form class="skip-pop-custom-row" id="skipCustomReasonForm"><input type="text" class="skip-pop-custom-input" name="customReason" maxlength="24" placeholder="或写一句话原因，回车即存..." value="${escapeHtml(curReason)}" /><button type="submit" class="skip-pop-custom-save">翻篇</button></form>${d.status === 'skipped' ? `<div class="skip-pop-footer-actions"><button type="button" class="skip-pop-restore-btn" data-action="restore-task-pending" data-id="${task.id}">↩️ 恢复为「待完成」状态</button></div>` : ''}</div>`;
    document.body.appendChild(wrap);
    const pop = wrap.querySelector('.task-skip-popover');
    if (pop && anchorEl) {
      const rect = anchorEl.getBoundingClientRect(), popW = 308, popH = pop.offsetHeight || 310;
      const left = Math.min(Math.max(12, rect.right - popW), window.innerWidth - popW - 12);
      const top = rect.bottom + 8 + popH > window.innerHeight - 12 ? Math.max(12, rect.top - popH - 8) : rect.bottom + 8;
      pop.style.left = `${left}px`; pop.style.top = `${top}px`;
    }
    wrap.querySelector('#skipCustomReasonForm')?.addEventListener('submit', e => { e.preventDefault(); setTaskSkipReason(task.id, (e.currentTarget.elements['customReason'].value || '').trim() || '今日翻篇', 'objective'); });
  }

  const updateSkipTask = (id, patch, msg) => {
    const task = state.records.find(r => r.id === id && r.type === 'planner'); if (!task) return;
    if (patch.date) task.date = patch.date;
    Object.assign(task.data, { done: false, status: patch.status, skip_reason: patch.skip_reason || '', skip_type: patch.skip_type || '' });
    closeTaskSkipPopover(); updateRemotePlan(task); saveState(); renderAll(); toast(msg);
  };
  const setTaskSkipReason = (id, reason, skipType = 'objective') => updateSkipTask(id, { status: 'skipped', skip_reason: reason || '今日翻篇', skip_type: skipType }, `${skipType === 'subjective' ? '🪞 已诚实记录' : '🍃 已为你翻篇'}：${reason || '今日翻篇'}（日历已同步保留）`);
  function postponeTaskToTomorrow(id) {
    const task = state.records.find(r => r.id === id && r.type === 'planner'); if (!task) return;
    const baseDate = task.date && task.date >= isoDate() ? task.date : isoDate(), dObj = new Date(`${baseDate}T00:00:00`);
    dObj.setDate(dObj.getDate() + 1);
    const nextDate = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
    updateSkipTask(id, { date: nextDate, status: 'pending' }, `➡️ 已顺延至明天 (${nextDate})`);
  }
  const restoreTaskPending = id => updateSkipTask(id, { status: 'pending' }, '↩️ 已恢复为待完成状态');

  function bindEvents() {
    document.getElementById('brandSettingsBtn').addEventListener('click', openBrandSettings);
    document.getElementById('brandForm').addEventListener('input', updateBrandPreview);
    document.getElementById('brandForm').addEventListener('submit', async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      state.settings.brand = { name: data.name.trim() || '日常集', avatar: data.avatar.trim() || '日', tagline: data.tagline.trim() || '生活有迹可循', theme: data.theme || 'plum' };
      try { await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand_name: state.settings.brand.name, brand_tagline: state.settings.brand.tagline, push_webhook: (data.push_webhook || '').trim() }) }); } catch (e) { console.error('Save settings to API error:', e); }
      const saved = saveState(); applyBrand(); closeBrandSettings(); if (saved) toast('工作台外观与通知设置已保存');
    });
    const backdropClose = { brandSettings: closeBrandSettings, habitSettings: closeHabitSettings, planSettings: closePlanSettings, fitnessProfileSettings: closeFitnessProfile };
    Object.entries(backdropClose).forEach(([id, fn]) => document.getElementById(id).addEventListener('click', e => { if (e.target.id === id) fn(); }));
    document.getElementById('ebDatePicker')?.addEventListener('change', e => { const val = String(e.target.value || '').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(val)) { selectedEnergyDate = val; renderFitness(); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeBrandSettings(); closeHabitSettings(); closePlanSettings(); closeFitnessProfile(); closeTaskEditModal(); } });
    document.addEventListener('click', event => {
      const nav = event.target.closest('[data-nav]'); if (nav) switchView(nav.dataset.nav);
      const quick = event.target.closest('[data-quick]'); if (quick) { switchView(quick.dataset.quick); setTimeout(() => document.querySelector(`#view-${quick.dataset.quick} input:not([type="radio"])`)?.focus(), 200); }
      const action = event.target.closest('[data-action]'); if (!action) return;
      const id = action.dataset.id, type = action.dataset.action;
      if (type === 'delete') deleteRecord(id); if (type === 'toggle-task') toggleTask(id);
      if (['open-skip-popover', 'select-skip-reason', 'postpone-task-tomorrow', 'restore-task-pending', 'close-skip-popover'].includes(type)) event.stopPropagation();
      if (type === 'open-skip-popover') openTaskSkipPopover(id, action);
      if (type === 'select-skip-reason') setTaskSkipReason(id, action.dataset.reason, action.dataset.skiptype || 'objective');
      if (type === 'postpone-task-tomorrow') postponeTaskToTomorrow(id);
      if (type === 'restore-task-pending') restoreTaskPending(id);
      if (type === 'close-skip-popover') closeTaskSkipPopover();
      if (type === 'edit-task') openTaskEdit(id); if (type === 'edit-fitness') editFitnessRecord(id);
      if (type === 'eb-prev-day' || type === 'eb-next-day') { const d = new Date(`${selectedEnergyDate || isoDate()}T00:00:00`); d.setDate(d.getDate() + (type === 'eb-prev-day' ? -1 : 1)); const nextStr = isoDate(d); if (type === 'eb-prev-day' || nextStr <= isoDate()) { selectedEnergyDate = nextStr; renderFitness(); } }
      if (type === 'eb-today') { selectedEnergyDate = isoDate(); renderFitness(); }
      if (type === 'quick-realtime-weight') { const todayRec = pickCanonicalDayFitnessRecord(isoDate()); if (todayRec) editFitnessRecord(todayRec.id); else { cancelFitnessEdit(); const fForm = document.getElementById('fitnessForm'); if (fForm) { if (fForm.elements.date) fForm.elements.date.value = isoDate(); fForm.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => { fForm.elements.weight?.focus(); fForm.elements.weight?.select?.(); }, 80); } } toast('✏️ 请直接输入最新实时体重并保存'); }
      if (type === 'clean-bogus-fitness') { const isEmptyOrSample = r => isSampleBogusFitness(r) || (r.type === 'fitness' && !(Number(r.data?.weight) > 0 || Number(r.data?.steps) > 0 || Number(r.data?.burn_calories) > 0 || Number(r.data?.intake_calories) > 0 || Number(r.data?.calories) > 0 || Number(r.data?.duration) > 0 || r.data?.meals?.length > 0 || String(r.data?.note || '').trim())); const bogus = state.records.filter(isEmptyOrSample); if (!bogus.length) return toast('当前没有异常或空白身体记录'); bogus.forEach(r => { const rid = r.remoteId || r.id; if (rid) deleteRemoteFitness(rid); if (r.id && r.id !== rid) deleteRemoteFitness(r.id); }); state.records = state.records.filter(r => !isEmptyOrSample(r)); document.getElementById('fitnessForm')?.reset(); saveState(); renderAll(); toast(`🧹 已清理 ${bogus.length} 条异常/示例体重记录`); }
      if (type === 'close-task-edit') closeTaskEditModal();
      if (['habit-plus', 'habit-minus', 'habit-toggle', 'habit-quick'].includes(type)) updateHabit(id, type.replace('habit-', ''));
      if (type === 'toggle-plan') { const item = state.settings.weeklyPlan.find(x => x.id === id); if (item) { item.done = !item.done; const saved = saveState(); renderFitness(); if (saved && item.done) celebrate(); } }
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

  // Modular AI voice assistant loaded from /js/voice-assistant.js
  function setupVoiceAssistant() {
    window.AtomVoice?.setup({
      isOnline: () => ONLINE && !LOCAL_ONLY,
      saveState, renderAll, pullAllRemote, applyPlannerRows, toast, escapeHtml, isoDate, PlannerRecurrence
    });
  }

  // Modular notifications & calendar sync modal loaded from /js/notifications.js
  const notifyModule = window.AtomNotifications.create({
    getState: () => state, switchView, toast
  });
  const {
    updateWindowsNotificationUI, openCalendarModal, closeCalendarModal, setupNotificationSystem
  } = notifyModule;

  // Modular recycle bin modal loaded from /js/trash-modal.js
  window.AtomTrash?.init({
    getState: () => state, saveState, renderAll, renderFitness, pullAllRemote,
    toast, escapeHtml, isoDate, sum, pickCanonicalDayFitnessRecord,
    getLatestValidWeight, parseMealsArray, updateRemoteFitness
  });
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
      if (typeof window.loadWeeklyReviewCard === 'function') {
        window.loadWeeklyReviewCard(0, false);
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
    saveState(false, true);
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

  function init(){const now=new Date(),weekdays=['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];document.getElementById('todayLabel').textContent=LANG==='en'?new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',weekday:'long'}).format(now):`${now.getMonth()+1} 月 ${now.getDate()} 日 · ${weekdays[now.getDay()]}`;setDateDefaults();updateMoneyCategories();restoreDrafts();bindForms();bindEvents();setupVoiceAssistant();setupNotificationSystem();renderAll();switchView(document.getElementById(`view-${location.hash.slice(1)}`)?location.hash.slice(1):'dashboard');if(!dataCorrupted)saveState(false,true);if(window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest){LOCAL_ONLY=false;purgeSampleData(state);pullAllRemote(function(ok){ if(ok){ saveState(); renderAll(); } });setInterval(function(){ if(window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH?.isGuest) syncPendingQueue(); }, 30000);}else{LOCAL_ONLY=true;}}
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
