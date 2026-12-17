(() => {
  'use strict';
  function createWorkoutDock(ctx) {
    const { WORKOUT_PRESETS, DB_PLAN, getState, getCalState, dbAdd, saveState, renderAll, celebrate, toast, isoDate, uid, escapeHtml } = ctx;

    function scheduleWorkoutToDay(workoutKeyOrId, targetDate, customTime) {
      const preset = WORKOUT_PRESETS.find(p => p.id === workoutKeyOrId || p.key === workoutKeyOrId) || WORKOUT_PRESETS[0];
      const date = targetDate || isoDate(), startTime = customTime || '19:00';
      const [h, m] = startTime.split(':').map(Number), endMin = (isNaN(h) ? 19 : h) * 60 + (isNaN(m) ? 0 : m) + 90;
      const endTime = `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
      const newTaskId = uid(), title = `${preset.icon} ${preset.name} (90分钟)`, note = `专项运动 90 分钟 · 预估消耗 ${preset.calories} kcal`;
      const taskRecord = { id: newTaskId, type: 'planner', date, createdAt: Date.now(), sample: false, data: { title, duration: 90, time: startTime, startTime, endTime, list: '生活', category: 'workout', workoutKey: preset.key, calories: preset.calories, priority: 'high', status: 'pending', done: false, remind: true, note } };
      getState().records.push(taskRecord);
      dbAdd(DB_PLAN, { id: newTaskId, title, date, time: startTime, start_time: startTime, end_time: endTime, duration: 90, list: '生活', category: 'workout', priority: 'high', status: 'pending', done: 0, remind: 1, note }, remoteId => { if (remoteId) { taskRecord.remoteId = remoteId; saveState(); } });
      saveState(); renderAll(); celebrate();
      toast(`已将「${title}」排入 ${date} 日程！`);
      return taskRecord;
    }

    function bindDrag(el, idGetter) {
      el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', idGetter()); el.style.opacity = '0.5'; });
      el.addEventListener('dragend', () => { el.style.opacity = '1'; });
    }

    function renderWorkoutSliderDock() {
      const dockEl = document.getElementById('workoutSliderDock');
      if (dockEl) {
        dockEl.innerHTML = WORKOUT_PRESETS.map(p => `<div class="workout-slider-card" data-workout-id="${p.id}" draggable="true" title="按住可拖入日历，或向右滑入今日"><div class="workout-card-top"><div class="workout-card-icon">${p.icon}</div><div class="workout-card-meta"><strong>${p.name}</strong><small>${p.desc}</small></div><span class="workout-duration-tag">⏱ 90m</span></div><div class="workout-slide-track" data-action="slide-workout-track" data-id="${p.id}" title="向右轻滑立即排入今日日程"><div class="workout-slide-thumb"><span class="slide-arrow">➔</span></div><span class="workout-slide-hint">向右滑入今日日程 ➔</span></div></div>`).join('');
        dockEl.querySelectorAll('.workout-slide-track').forEach(track => {
          const thumb = track.querySelector('.workout-slide-thumb'), wid = track.dataset.id;
          if (!thumb || !wid) return;
          let dragging = false, startX = 0, maxDist = 0;
          const start = x => { dragging = true; startX = x; maxDist = track.clientWidth - thumb.clientWidth - 6; thumb.style.transition = 'none'; };
          const move = x => { if (dragging && maxDist > 0) thumb.style.transform = `translateX(${Math.max(0, Math.min(maxDist, x - startX))}px)`; };
          const end = x => {
            if (!dragging) return;
            dragging = false;
            const delta = Math.max(0, Math.min(maxDist, x - startX));
            thumb.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)';
            if (delta >= maxDist * 0.45) {
              thumb.style.transform = `translateX(${maxDist}px)`; scheduleWorkoutToDay(wid, isoDate());
              setTimeout(() => { thumb.style.transform = 'translateX(0px)'; }, 380);
            } else thumb.style.transform = 'translateX(0px)';
          };
          thumb.addEventListener('mousedown', e => {
            e.stopPropagation(); start(e.clientX);
            const onM = ev => move(ev.clientX), onU = ev => { end(ev.clientX); document.removeEventListener('mousemove', onM); document.removeEventListener('mouseup', onU); };
            document.addEventListener('mousemove', onM); document.addEventListener('mouseup', onU);
          });
          thumb.addEventListener('touchstart', e => e.touches.length && start(e.touches[0].clientX), { passive: true });
          thumb.addEventListener('touchmove', e => dragging && e.touches.length && move(e.touches[0].clientX), { passive: true });
          thumb.addEventListener('touchend', e => e.changedTouches.length && end(e.changedTouches[0].clientX));
        });
        dockEl.querySelectorAll('.workout-slider-card').forEach(c => bindDrag(c, () => c.dataset.workoutId));
      }

      const plannerDockEl = document.getElementById('plannerWorkoutSliderRow');
      if (plannerDockEl) {
        plannerDockEl.innerHTML = WORKOUT_PRESETS.map(p => `<div class="planner-workout-chip" data-workout-id="${p.id}" draggable="true" title="拖拽到下方日历格子排期，或点击直接排入当前日期"><span style="font-size:16px;">${p.icon}</span><span>${p.name}</span><span class="planner-chip-action">+ 90m</span></div>`).join('');
        plannerDockEl.querySelectorAll('.planner-workout-chip').forEach(chip => {
          chip.addEventListener('click', () => scheduleWorkoutToDay(chip.dataset.workoutId, getCalState().selectedDate || isoDate()));
          bindDrag(chip, () => chip.dataset.workoutId);
        });
      }
    }

    function renderWorkoutWeekBoard() {
      const boardEl = document.getElementById('workoutWeekBoard');
      if (!boardEl) return;
      const now = new Date(), monday = new Date(now);
      monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'], todayStr = isoDate();
      boardEl.innerHTML = dayNames.map((name, i) => {
        const d = new Date(monday); d.setDate(monday.getDate() + i);
        const dateStr = isoDate(d);
        const wos = getState().records.filter(r => r.type === 'planner' && r.date === dateStr && (r.data.category === 'workout' || WORKOUT_PRESETS.some(p => (r.data.title || '').includes(p.name))));
        return `<div class="workout-week-day-col ${dateStr === todayStr ? 'is-today' : ''}" data-date="${dateStr}"><div class="workout-day-title">${name} <small style="font-size:10px;color:var(--muted);">${d.getMonth() + 1}/${d.getDate()}</small></div><div class="workout-day-items">${wos.length ? wos.map(w => `<div class="workout-day-item-tag ${w.data.done ? 'done' : ''}" title="${escapeHtml(w.data.title)} · 点击切换完成状态" data-action="toggle-planner-task" data-id="${w.id}" style="cursor:pointer;"><span>${escapeHtml(w.data.title.replace(' (90分钟)', ''))}</span><span>${w.data.done ? '✅' : '⏳'}</span></div>`).join('') : '<small style="font-size:10.5px;color:var(--muted);text-align:center;margin:auto;">休息日</small>'}</div></div>`;
      }).join('');
    }

    function bindCalendarCellDropEvents() {
      const grid = document.getElementById('plannerGridBody');
      if (!grid) return;
      grid.querySelectorAll('.cal-cell').forEach(cell => {
        cell.addEventListener('dragover', e => { e.preventDefault(); cell.classList.add('cal-drop-hover'); });
        cell.addEventListener('dragleave', () => cell.classList.remove('cal-drop-hover'));
        cell.addEventListener('drop', e => {
          e.preventDefault(); cell.classList.remove('cal-drop-hover');
          const wid = e.dataTransfer.getData('text/plain');
          if (wid && cell.dataset.date) scheduleWorkoutToDay(wid, cell.dataset.date);
        });
      });
    }

    const cleanWorkoutTitle = raw => String(raw || '').split('\n').map(s => s.trim()).find(s => s && !s.includes('Apple Health') && !s.startsWith('[饮食]')) || '日常运动消耗';
    if (typeof window !== 'undefined') window.scheduleWorkoutToDay = scheduleWorkoutToDay;
    return { scheduleWorkoutToDay, renderWorkoutSliderDock, renderWorkoutWeekBoard, bindCalendarCellDropEvents, cleanWorkoutTitle };
  }
  window.AtomWorkoutDock = { create: createWorkoutDock };
})();
