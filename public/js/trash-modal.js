(() => {
  'use strict';
  function initTrashModal(ctx) {
    const { getState, saveState, renderAll, renderFitness, pullAllRemote, toast, escapeHtml, isoDate, sum, pickCanonicalDayFitnessRecord, getLatestValidWeight, parseMealsArray, updateRemoteFitness } = ctx;
    let currentTrashTab = 'all', cachedTrashItems = [];
    const $ = id => document.getElementById(id);

    const ENDPOINTS = [
      { table: 'planner_tasks', type: 'planner', name: '日程待办', icon: '📅' },
      { table: 'money_records', type: 'money', name: '记账记录', icon: '💰' },
      { table: 'fitness_logs', type: 'fitness', name: '饮食身体', icon: '🥗' },
      { table: 'habits', type: 'habits', name: '习惯打卡', icon: '🌱' },
      { table: 'shopping_items', type: 'shopping', name: '购物清单', icon: '🛒' },
      { table: 'anniversaries', type: 'anniv', name: '生日纪念', icon: '🎂' },
      { table: 'media_records', type: 'media', name: '书影音', icon: '🎬' }
    ];
    const LOCAL_META = {
      planner: ['planner', '日程待办', '📅', 'planner_tasks'],
      money: ['money', '记账记录', '💰', 'money_records'],
      fitness: ['fitness', '身体记录', '🥗', 'fitness_logs'],
      meal: ['fitness', '餐食记录', '🥗', 'fitness_logs'],
      habits: ['habits', '习惯打卡', '🌱', 'habits'],
      home: ['shopping', '购物清单', '🛒', 'shopping_items'],
      anniv: ['anniv', '生日纪念', '🎂', 'anniversaries'],
      media: ['media', '书影音', '📝', 'media_records']
    };

    const setModalVis = (open) => { const m = $('trashModal'); if (m) { m.hidden = !open; m.style.display = open ? 'flex' : 'none'; } };
    window.openTrashModal = async () => { setModalVis(true); currentTrashTab = 'all'; updateTrashTabsUI(); await loadTrashData(); };
    window.closeTrashModal = () => setModalVis(false);
    window.switchTrashTab = (tab) => { currentTrashTab = tab; updateTrashTabsUI(); renderTrashItems(); };

    function updateTrashTabsUI() {
      document.querySelectorAll('.trash-tab-btn').forEach(btn => {
        const active = btn.getAttribute('data-tab') === currentTrashTab;
        btn.classList.toggle('active', active);
        btn.style.background = active ? 'var(--primary, #2563eb)' : 'transparent';
        btn.style.color = active ? '#fff' : 'inherit';
      });
    }

    async function loadTrashData() {
      const box = $('trashListContainer');
      if (box) box.innerHTML = '<div style="text-align:center;color:var(--muted,#64748b);padding:30px 0;font-size:0.85rem;">⏳ 正在读取回收站记录...</div>';
      try {
        const results = await Promise.all(ENDPOINTS.map(async ep => {
          try {
            const res = await fetch(`/api/${ep.table}?include_deleted=1`);
            if (!res.ok) return [];
            return ((await res.json()) || []).filter(r => r && (r.deleted_at || r._deleted)).map(r => {
              let title = r.title || r.name || r.note || '未命名事项';
              if (ep.type === 'fitness') {
                const p = [];
                if (Number(r.weight) > 0) p.push(`体重 ${r.weight}kg`);
                if (Number(r.intake_calories) > 0) p.push(`摄入 ${r.intake_calories}kcal`);
                if (Number(r.burn_calories) > 0) p.push(`活动消耗 ${r.burn_calories}kcal`);
                if (Number(r.steps) > 0) p.push(`${r.steps}步`);
                if (!p.length && Number(r.calories) > 0) p.push(`热量 ${r.calories}kcal`);
                title = `身体记录：${r.date || ''} (${p.join(' · ') || '无数值'})`;
              }
              return { ...r, title, _table: ep.table, _typeName: ep.name, _typeKey: ep.type, _icon: ep.icon };
            });
          } catch { return []; }
        }));

        const localTrash = (getState().trash || []).map(it => {
          const [tk, tn, ic, tbl] = LOCAL_META[it.type] || ['planner', '生活记录', '📝', 'planner_tasks'];
          return { ...it, _table: it._table || tbl, _typeName: it._typeName || tn, _typeKey: it._typeKey || tk, _icon: it._icon || ic };
        });

        const seen = new Set();
        cachedTrashItems = [...results.flat(), ...localTrash].filter(item => {
          const key = `${item._table || ''}_${item.id}`;
          if (seen.has(key)) return false;
          seen.add(key); return true;
        }).sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
        renderTrashItems();
      } catch (err) {
        if (box) box.innerHTML = `<div style="text-align:center;color:#ef4444;padding:20px;font-size:0.85rem;">加载回收站失败: ${err.message || '网络异常'}</div>`;
      }
    }

    function renderTrashItems() {
      const box = $('trashListContainer');
      if (!box) return;
      const items = currentTrashTab === 'all' ? cachedTrashItems : cachedTrashItems.filter(it => it._typeKey === currentTrashTab);
      const countEl = $('trashCountLabel');
      if (countEl) countEl.textContent = `共 ${items.length} 条已删除记录`;
      if (!items.length) {
        box.innerHTML = `<div style="text-align:center;color:var(--muted,#64748b);padding:48px 10px;font-size:0.85rem;"><div style="font-size:2.2rem;margin-bottom:10px;">✨</div><strong style="font-size:0.95rem;display:block;margin-bottom:4px;">当前回收站为空</strong><div style="font-size:0.76rem;opacity:0.75;">没有标记删除的记录，放心地继续生活吧</div></div>`;
        return;
      }

      box.innerHTML = items.map(item => {
        let title = item.title || item.name || item.remark || item.note || '未命名事项', subInfo = '';
        if (item._typeKey === 'money') title = `${item.amount != null ? (item.type === 'income' ? `+¥${item.amount}` : `-¥${item.amount}`) : ''} ${item.category || ''} ${title}`.trim();
        else if (item._typeKey === 'anniv') title = `${item.target || item.title || item.name || ''} 的${item.type === 'birthday' ? '生日' : '纪念日'}: ${item.date || ''}`;
        else if (item._typeKey === 'habits') title = `习惯：${item.name || item.title || '习惯'}${item.target ? ` (目标 ${item.target} ${item.unit || '次'})` : ''}`;
        else if (item._typeKey === 'fitness') {
          if (item.mealData) {
            title = `餐食：${item.mealData.name || item.name} · ${item.mealData.calories || 0} kcal`;
            if (item.mealData.items?.length) subInfo = item.mealData.items.map(i => `${i.name} ${i.grams || i.portion || ''}`).join('、');
          } else title = `身体记录：${item.date || ''} (体重 ${item.weight || item.data?.weight || '-'}kg, 热量 ${item.calories || item.data?.calories || '-'}kcal)`;
        }
        const delTime = item.deleted_at ? String(item.deleted_at).replace('T', ' ').slice(0, 19) : '近期删除';
        return `
          <div class="trash-item-card">
            <div style="flex:1;min-width:0;">
              <div style="font-size:0.88rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text,#1e293b);display:flex;align-items:center;gap:6px;"><span style="font-size:1.05rem;line-height:1;">${item._icon}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(title)}</span></div>
              ${subInfo ? `<div style="font-size:0.74rem;color:var(--muted,#64748b);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">包含: ${escapeHtml(subInfo)}</div>` : ''}
              <div style="font-size:0.72rem;color:var(--muted,#64748b);margin-top:3px;display:flex;align-items:center;gap:6px;"><span class="trash-item-badge">${item._typeName}</span><span>·</span><span>删除于 ${delTime}</span></div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
              <button type="button" class="btn ghost compact" onclick="window.restoreDeletedItem('${item._table}','${item.id}')" style="font-size:0.76rem;padding:5px 9px;border-color:#10b981;color:#059669;font-weight:600;white-space:nowrap;border-radius:6px;cursor:pointer;" title="恢复并放回原清单">↩️ 恢复</button>
              <button type="button" class="btn ghost compact" onclick="window.permanentDeleteItem('${item._table}','${item.id}')" style="font-size:0.76rem;padding:5px 9px;border-color:#f43f5e;color:#e11d48;font-weight:600;white-space:nowrap;border-radius:6px;cursor:pointer;" title="彻底从数据库抹除">🗑️ 彻底删除</button>
            </div>
          </div>`;
      }).join('');
    }

    const canRemoteSync = (table, id) => table && table !== 'weekly_plan' && !String(id).startsWith('meal_') && !String(id).startsWith('food_');

    window.restoreDeletedItem = async function(table, id) {
      try {
        toast('正在找回数据...');
        const trash = getState().trash || [], localIdx = trash.findIndex(it => String(it.id) === String(id));
        if (localIdx >= 0) {
          const item = trash.splice(localIdx, 1)[0];
          if (item.type === 'meal' || item.mealData) {
            const mData = item.mealData, targetDate = item.recordDate || isoDate();
            let fRec = pickCanonicalDayFitnessRecord(targetDate);
            if (!fRec) {
              fRec = { id: 'fit_' + targetDate, remoteId: 'fit_' + targetDate, type: 'fitness', date: targetDate, createdAt: Date.now(), sample: false, data: { meals: [], calories: 0, intake_calories: 0, burn_calories: 0, steps: 0, duration: 0, weight: getLatestValidWeight(), bodyFat: null, note: '' } };
              getState().records.unshift(fRec);
            }
            fRec.data = fRec.data || {};
            fRec.data.meals = parseMealsArray(fRec.data.meals);
            if (!fRec.data.meals.some(m => m.id === mData.id)) fRec.data.meals.push(mData);
            fRec.data.intake_calories = sum(fRec.data.meals, m => m.calories);
            if (!/\[习惯打卡\]/.test(String(fRec.data.note || ''))) fRec.data.calories = fRec.data.intake_calories;
            updateRemoteFitness(fRec); renderFitness();
          } else if (item.type === 'fitness') {
            if (!getState().records.some(r => r.id === item.id)) getState().records.unshift(item);
            updateRemoteFitness(item); renderFitness();
          } else if (item.type === 'habits') {
            const hData = item.habitData || { id: item.id, name: item.name, type: 'check', target: 1, unit: '次', tone: 'sage', entries: {} };
            if (!getState().habits.some(h => h.name === hData.name)) getState().habits.push(hData);
            if (Array.isArray(getState().settings.hiddenHabitKeys)) getState().settings.hiddenHabitKeys = getState().settings.hiddenHabitKeys.filter(k => k !== hData.key);
          } else if (item.type === 'anniv') {
            if (!getState().anniversaries.some(a => a.id === item.id)) getState().anniversaries.push(item.annivData || item);
          } else if (item.type === 'plan') {
            if (!getState().settings.weeklyPlan.some(p => p.id === item.id)) getState().settings.weeklyPlan.push(item.planData || item);
          } else if (!getState().records.some(r => r.id === item.id)) {
            getState().records.unshift(item);
          }
          saveState(); renderAll();
        }
        if (canRemoteSync(table, id)) { try { await fetch(`/api/${table}/${id}/restore`, { method: 'POST' }); } catch {} }
        toast('🎉 找回成功！数据已恢复');
        cachedTrashItems = cachedTrashItems.filter(it => !(it._table === table && String(it.id) === String(id)));
        renderTrashItems();
        pullAllRemote(ok => { if (ok) { saveState(); renderAll(); } });
        if (table === 'money_records') window.FinanceWorkbench?.refresh?.();
      } catch (err) { toast('网络请求失败: ' + err.message, true); }
    };

    window.permanentDeleteItem = async function(table, id) {
      if (!confirm('确定要彻底永久删除此记录吗？删除后将无法恢复！')) return;
      try {
        toast('正在永久删除...');
        const idx = (getState().trash || []).findIndex(it => String(it.id) === String(id));
        if (idx >= 0) { getState().trash.splice(idx, 1); saveState(); }
        if (canRemoteSync(table, id)) { try { await fetch(`/api/${table}/${id}?hard=1`, { method: 'DELETE' }); } catch {} }
        toast('🗑️ 已彻底永久删除');
        cachedTrashItems = cachedTrashItems.filter(it => !(it._table === table && String(it.id) === String(id)));
        renderTrashItems();
        if (table === 'money_records') window.FinanceWorkbench?.refresh?.();
      } catch (err) { toast('永久删除失败: ' + err.message, true); }
    };

    window.emptyTrash = async function() {
      const items = currentTrashTab === 'all' ? cachedTrashItems : cachedTrashItems.filter(it => it._typeKey === currentTrashTab);
      if (!items.length) return toast('当前分类回收站为空');
      const labels = { all: '全部', planner: '📅 日程', money: '💰 记账', fitness: '🥗 饮食身体', habits: '🌱 习惯', shopping: '🛒 物品', anniv: '🎂 纪念日', media: '🎬 书影音' };
      if (!confirm(`确定彻底清空【${labels[currentTrashTab] || '当前分类'}】的 ${items.length} 条回收站记录吗？\n此操作将从数据库和本地永久彻底抹除，无法撤销！`)) return;
      try {
        toast('正在清空回收站...');
        getState().trash = (getState().trash || []).filter(it => currentTrashTab !== 'all' && (it._typeKey || (it.type === 'fitness' || it.type === 'meal' ? 'fitness' : it.type)) !== currentTrashTab);
        saveState();
        const tblMap = { planner: 'planner_tasks', money: 'money_records', fitness: 'fitness_logs', habits: 'habits', shopping: 'shopping_items', anniv: 'anniversaries', media: 'media_records' };
        const body = currentTrashTab === 'all' ? {} : (tblMap[currentTrashTab] ? { table: tblMap[currentTrashTab] } : null);
        if (body) await fetch('/api/trash/empty', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        toast('🗑️ 回收站已彻底清空');
        await loadTrashData();
        window.FinanceWorkbench?.refresh?.();
      } catch (err) { toast('清空回收站失败: ' + err.message, true); }
    };
  }
  window.AtomTrashModal = { init: initTrashModal };
  window.AtomTrash = window.AtomTrashModal;
})();
