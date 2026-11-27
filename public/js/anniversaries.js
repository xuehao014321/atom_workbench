(() => {
  'use strict';
  function createAnniversaries(ctx) {
    const { getState, saveState, renderPlanner, toast, escapeHtml, isoDate, uid, setAnnivCalendarMode, updateAnnivLunarPreview } = ctx;
  async function syncAnniversaries() {
    try {
      const res = await fetch('/api/anniversaries');
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) {
          const remoteMap = new Map(rows.map(r => [r.id || (r.title + '_' + r.date), r]));
          // 保留本地尚未同步到远端的纪念日，防止意外被旧备份覆盖
          const localOnly = (getState().anniversaries || []).filter(a => !remoteMap.has(a.id) && !remoteMap.has(a.title + '_' + a.date));
          getState().anniversaries = rows.concat(localOnly);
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
    getState().anniversaries.push(item);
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
    const item = (getState().anniversaries || []).find(a => a.id === id);
    if (item) {
      getState().trash = getState().trash || [];
      getState().trash.unshift({
        id: item.id,
        name: item.title || item.name,
        title: `纪念日：${item.title || item.name}`,
        type: 'anniv',
        annivData: item,
        _table: 'anniversaries',
        deleted_at: new Date().toISOString()
      });
    }
    getState().anniversaries = (getState().anniversaries || []).filter(a => a.id !== id);
    saveState();
    try {
      await fetch('/api/anniversaries/' + id, { method: 'DELETE' });
    } catch(e) {}
    renderPlanner();
    toast('已移入数据回收站');
  }

  async function updateAnniversary(id, title, date, type, remind_days, blessing, is_lunar, lunar_month, lunar_day, is_leap) {
    const item = (getState().anniversaries || []).find(a => a.id === id);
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
    const item = (getState().anniversaries || []).find(a => a.id === id);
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

    const list = getState().anniversaries || [];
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
    return { syncAnniversaries, addAnniversary, deleteAnniversary, updateAnniversary, editAnniversary, renderAnniversariesList };
  }
  window.AtomAnniversaries = { create: createAnniversaries };
})();
