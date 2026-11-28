(() => {
  'use strict';
  function createWorkoutDock(ctx) {
    const { WORKOUT_PRESETS, DB_PLAN, getState, getCalState, dbAdd, saveState, renderAll, celebrate, toast, isoDate, uid, escapeHtml } = ctx;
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

    getState().records.push(taskRecord);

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

      const dayWorkouts = getState().records.filter(r =>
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
        const targetDate = getCalState().selectedDate || isoDate();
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
    if (typeof window !== 'undefined') {
    window.scheduleWorkoutToDay = scheduleWorkoutToDay;
  }

  return { scheduleWorkoutToDay, renderWorkoutSliderDock, renderWorkoutWeekBoard, bindWorkoutSlideEvents, bindPlannerWorkoutChipEvents, bindCalendarCellDropEvents, cleanWorkoutTitle };
  }
  window.AtomWorkoutDock = { create: createWorkoutDock };
})();
