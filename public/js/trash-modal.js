(() => {
  'use strict';
  function initTrashModal(ctx) {
    const { getState, saveState, renderAll, renderFitness, pullAllRemote, toast, escapeHtml, isoDate, sum, pickCanonicalDayFitnessRecord, getLatestValidWeight, parseMealsArray, updateRemoteFitness } = ctx;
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

      // 结合本地缓存的 getState().trash（确保无论是否联网或示例数据，删完都能立刻在回收站看到）
      const localTrash = (getState().trash || []).map(it => {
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
      // 1. 本地 getState().trash 恢复
      const localIdx = (getState().trash || []).findIndex(it => String(it.id) === String(id));
      if (localIdx >= 0) {
        const localItem = getState().trash[localIdx];
        getState().trash.splice(localIdx, 1);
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
            getState().records.unshift(fRec);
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
          if (!getState().records.some(r => r.id === localItem.id)) {
            getState().records.unshift(localItem);
          }
          updateRemoteFitness(localItem);
          renderFitness();
        } else if (localItem.type === 'habits') {
          const hData = localItem.habitData || { id: localItem.id, name: localItem.name, type: 'check', target: 1, unit: '次', tone: 'sage', entries: {} };
          if (!getState().habits.some(h => h.name === hData.name)) {
            getState().habits.push(hData);
          }
          if (Array.isArray(getState().settings.hiddenHabitKeys)) {
            getState().settings.hiddenHabitKeys = getState().settings.hiddenHabitKeys.filter(k => k !== hData.key);
          }
        } else if (localItem.type === 'anniv') {
          if (!getState().anniversaries.some(a => a.id === localItem.id)) {
            getState().anniversaries.push(localItem.annivData || localItem);
          }
        } else if (localItem.type === 'plan') {
          if (!getState().settings.weeklyPlan.some(p => p.id === localItem.id)) {
            getState().settings.weeklyPlan.push(localItem.planData || localItem);
          }
        } else {
          if (!getState().records.some(r => r.id === localItem.id)) {
            getState().records.unshift(localItem);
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
      // 1. 本地 getState().trash 移除
      const localIdx = (getState().trash || []).findIndex(it => String(it.id) === String(id));
      if (localIdx >= 0) {
        getState().trash.splice(localIdx, 1);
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
      // 1. 本地 getState().trash 移除对应分类项
      getState().trash = (getState().trash || []).filter(it => {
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

  }
  window.AtomTrash = { init: initTrashModal };
})();
