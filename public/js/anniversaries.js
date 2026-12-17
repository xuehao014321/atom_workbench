(() => {
  'use strict';
  function createAnniversaries(ctx) {
    const {
      getState, saveState, renderPlanner, toast, escapeHtml, isoDate, uid,
      setAnnivCalendarMode, updateAnnivLunarPreview, updateAnnivSolarPreview, resetAnnivZodiacAssistant
    } = ctx;
  function applyAnniversariesRows(rows, { skipRender = false } = {}) {
    if (!Array.isArray(rows)) return;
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
    if (!skipRender) {
      saveState();
      renderPlanner();
    }
  }

  async function syncAnniversaries() {
    try {
      const res = await fetch('/api/anniversaries');
      if (res.ok) {
        const rows = await res.json();
        applyAnniversariesRows(rows);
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
    resetAnnivZodiacAssistant?.();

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
      setAnnivCalendarMode('lunar');
      updateAnnivLunarPreview();
    } else {
      if (aForm.elements.date) aForm.elements.date.value = item.date || '';
      const sType = document.getElementById('annivSolarType');
      if (sType) sType.value = item.type || 'birthday';
      setAnnivCalendarMode('solar');
      updateAnnivSolarPreview?.();
    }

    const submitBtn = document.getElementById('annivSubmitBtn');
    if (submitBtn) {
      const span = submitBtn.querySelector('span');
      if (span) span.textContent = '💾 保存修改';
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
        <div class="anniv-empty-state">
          <div style="font-size: 28px; margin-bottom: 6px;">🎂</div>
          <div style="font-weight: 600; font-size: 13.5px; color: var(--ink);">暂无家人生日与纪念日</div>
          <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;">在左侧表单录入公历或农历生日，不记得出生年份还可以用“属相 + 大概年龄”推算～</div>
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
      const typeKey = item.type === 'birthday' ? 'birthday' : (item.type === 'anniversary' ? 'anniversary' : 'holiday');
      const emoji = typeKey === 'birthday' ? '🎂' : (typeKey === 'anniversary' ? '💍' : '🎈');
      const isToday = diffDays === 0;
      let badgeHtml = '';
      if (isToday) {
        badgeHtml = `<span class="anniv-countdown-badge today">🎉 今天到期</span>`;
      } else if (diffDays <= 7) {
        badgeHtml = `<span class="anniv-countdown-badge urgent">还有 <strong>${diffDays}</strong> 天</span>`;
      } else {
        badgeHtml = `<span class="anniv-countdown-badge normal">还有 ${diffDays} 天</span>`;
      }

      const lunarTag = Number(item.is_lunar) === 1
        ? `<span class="anniv-cal-tag is-lunar">🌙 农历</span>`
        : `<span class="anniv-cal-tag is-solar">🌞 公历</span>`;

      const nextDateTip = occ ? `下一次：${occ.nextDate}` : '';
      const zodiacPill = (occ && occ.zodiacLabel)
        ? `<span class="anniv-zodiac-pill">${occ.zodiacLabel}</span>`
        : '';
      const agePill = (occ && occ.countLabel)
        ? `<span class="anniv-age-pill">${occ.countLabel}</span>`
        : '';
      const metaPills = (zodiacPill || agePill)
        ? `<div class="anniv-meta-pills">${zodiacPill}${agePill}</div>`
        : '';
      const dateDesc = occ ? occ.dateDescription : item.date;

      return `
        <div class="anniv-list-card ${isToday ? 'is-today' : ''}">
          <div class="anniv-card-top">
            <div class="anniv-card-head-left">
              <div class="anniv-card-emoji type-${typeKey}">${emoji}</div>
              <div class="anniv-card-title-wrap">
                <strong class="anniv-card-title">${escapeHtml(item.title || item.name || '重要日子')}</strong>
                ${metaPills}
              </div>
            </div>
            ${badgeHtml}
          </div>
          <div class="anniv-date-row">
            ${lunarTag}
            <span>${escapeHtml(dateDesc || '')}</span>
          </div>
          ${item.blessing ? `<div class="anniv-blessing-box">💌 ${escapeHtml(item.blessing)}</div>` : ''}
          <div class="anniv-card-footer">
            <span>${nextDateTip}</span>
            <div class="anniv-card-footer-actions">
              <button type="button" class="anniv-edit-btn" data-action="edit-anniv" data-id="${item.id}">✏️ 编辑</button>
              ${item.blessing ? `<button type="button" class="anniv-copy-btn" data-action="copy-blessing" data-text="${escapeHtml(item.blessing)}">📋 复制</button>` : ''}
              <button type="button" class="anniv-del-btn" data-action="delete-anniv" data-id="${item.id}" style="min-width:28px;min-height:28px;padding:2px;" title="删除">🗑</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
    return { syncAnniversaries, applyAnniversariesRows, addAnniversary, deleteAnniversary, updateAnniversary, editAnniversary, renderAnniversariesList };
  }
  window.AtomAnniversaries = { create: createAnniversaries };
})();
