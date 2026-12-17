(() => {
  'use strict';
  function setupVoiceAssistant(ctx) {
    const { isOnline, saveState, renderAll, pullAllRemote, applyPlannerRows, toast, escapeHtml, isoDate, PlannerRecurrence } = ctx;
    const $ = id => document.getElementById(id);
    const desktopBtn = $('desktopVoiceBtn'), mobileBtn = $('mobileVoiceBtn'), modal = $('voiceModal');
    const closeBtn = $('voiceCloseBtn'), cancelBtn = $('voiceCancelBtn'), stepRecord = $('voiceStepRecord'), stepConfirm = $('voiceStepConfirm');
    const liveTextarea = $('voiceLiveTextarea'), toggleMicBtn = $('voiceToggleMicBtn'), micStatusText = $('voiceMicStatusText');
    const toParseBtn = $('voiceToParseBtn'), backToRecordBtn = $('voiceBackToRecordBtn'), commitBtn = $('voiceCommitBtn');
    const confirmContainer = $('voiceConfirmContainer'), modalTitle = $('voiceModalTitle'), statusEyebrow = $('voiceStatusEyebrow'), pulseRingWrap = $('voicePulseRingWrap');
    if (!modal) return;

    let recognition = null, isRecording = false, recognizedText = '', currentParsedData = null, voiceCommitId = null, silentWatchdog = null, gotAnyResult = false;
    const voiceHintEl = document.querySelector('#voiceStepRecord .voice-hints span');
    const DEFAULT_HINT = '💡 说话内容可直接用键盘修改，桌面端也可按 Win + H 系统听写，按 Ctrl + Enter 快速解析';
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const esc = s => escapeHtml(String(s ?? '')).replaceAll('"', '&quot;');

    const setVoiceHint = (text, warn = false) => { if (voiceHintEl) { voiceHintEl.textContent = text; voiceHintEl.style.color = warn ? 'var(--atom-alert, #e57373)' : ''; } };
    const clearSilentWatchdog = () => { if (silentWatchdog) { clearTimeout(silentWatchdog); silentWatchdog = null; } };

    function showStepRecord() {
      stepRecord.hidden = false; stepConfirm.hidden = true;
      if (pulseRingWrap) pulseRingWrap.style.display = 'flex';
      modalTitle.textContent = isRecording ? '正在倾听...' : 'AI 语音速记';
      statusEyebrow.textContent = '🎙️ 第一步：说话或修改文字';
    }

    function showStepConfirm(parsed) {
      voiceCommitId = crypto.randomUUID();
      stepRecord.hidden = true; stepConfirm.hidden = false;
      if (pulseRingWrap) pulseRingWrap.style.display = 'none';
      modalTitle.textContent = '请确认并修改明细';
      statusEyebrow.textContent = '✨ 第二步：AI提取要素 · 点击存盘';
      renderConfirmCards(parsed);
    }

    function openVoiceModal() {
      modal.hidden = false; showStepRecord(); recognizedText = ''; liveTextarea.value = ''; toParseBtn.disabled = true;
      setVoiceHint(DEFAULT_HINT, false); startRecording();
      setTimeout(() => { try { liveTextarea.focus({ preventScroll: true }); } catch {} }, 120);
    }
    function closeVoiceModal() { clearSilentWatchdog(); stopRecording(); modal.hidden = true; }

    const TYPE_KEYS = { money: 'money_records', planner: 'planner_tasks', fitness: 'fitness_logs', habit: 'habit_logs', shopping: 'shopping_items', media: 'media_records', anniv: 'anniversaries' };
    window.removeVoiceItem = function(type, idx) {
      if (!currentParsedData) return;
      currentParsedData = collectEditedData() || currentParsedData;
      currentParsedData[TYPE_KEYS[type]]?.splice(idx, 1);
      renderConfirmCards(currentParsedData);
      toast('已删除该事项');
    };

    const cardHead = (badge, delType, idx, style = '') =>
      `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><div class="voice-confirm-badge" style="margin:0;${style}">${badge}</div><button type="button" class="voice-del-item-btn" onclick="window.removeVoiceItem('${delType}',${idx})">🗑 删除此项</button></div>`;
    const fInp = (label, type, idx, field, val, itype = 'text', extra = '', wrapStyle = '') =>
      `<div class="voice-field-item" ${wrapStyle ? `style="${wrapStyle}"` : ''}><label>${label}</label><input type="${itype}" data-field="${field}" data-type="${type}" data-idx="${idx}" value="${esc(val)}" ${extra}></div>`;
    const fSel = (label, type, idx, field, opts, curVal, wrapStyle = '') =>
      `<div class="voice-field-item" ${wrapStyle ? `style="${wrapStyle}"` : ''}><label>${label}</label><select data-field="${field}" data-type="${type}" data-idx="${idx}">${opts.map(([v, txt, sel]) => `<option value="${esc(v)}" ${(sel ?? (curVal === v)) ? 'selected' : ''}>${txt}</option>`).join('')}</select></div>`;
    const row = (...cols) => `<div class="voice-field-row">${cols.join('')}</div>`;

    function cleanTime(s) {
      if (!s) return '';
      s = String(s).trim();
      const rm = s.match(/(\d{1,2})[:：.](\d{2})/), hm = s.match(/(\d{1,2})点半/), h = s.match(/(\d{1,2})\s*点/);
      if (rm) return `${rm[1].padStart(2, '0')}:${rm[2]}`;
      if (hm) return `${hm[1].padStart(2, '0')}:30`;
      if (h) { const val = parseInt(h[1], 10); if (val >= 0 && val <= 24) return `${String(val).padStart(2, '0')}:00`; }
      return '';
    }

    function normalizeClientTask(t) {
      let start = cleanTime(t.start_time), end = cleanTime(t.end_time), dur = t.duration ? parseInt(t.duration, 10) : null;
      const raw = String(t.time || '').trim();
      if (!start && raw) {
        const rm = raw.match(/(\d{1,2})[:：.](\d{2})\s*[-~至到]\s*(\d{1,2})[:：.](\d{2})/);
        if (rm) { start = `${rm[1].padStart(2, '0')}:${rm[2]}`; end = `${rm[3].padStart(2, '0')}:${rm[4]}`; }
        else start = cleanTime(raw);
      }
      if (!dur) {
        const txt = `${t.title || ''} ${t.detail || ''} ${t.note || ''} ${raw}`;
        if (/半小时/.test(txt)) dur = 30;
        else if (/一个半小时|1\.5\s*小时/.test(txt)) dur = 90;
        else if (/两小时|2\s*小时/.test(txt)) dur = 120;
        else if (/1\s*小时|一小时/.test(txt)) dur = 60;
        else { const m = txt.match(/(\d+)\s*分钟/); if (m) dur = parseInt(m[1], 10); }
      }
      if (start && end) {
        const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number);
        const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440;
        if (diff > 0) dur = diff;
      }
      if (start && !end) {
        if (!dur) dur = 60;
        const [sh, sm] = start.split(':').map(Number), tot = sh * 60 + sm + dur;
        end = `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
      }
      t.start_time = start; t.end_time = end; t.duration = dur; t.time = (start && end) ? `${start}-${end}` : start;
    }

    function renderConfirmCards(parsed) {
      confirmContainer.innerHTML = '';
      let hasItem = false;
      const addCard = html => { hasItem = true; const card = document.createElement('div'); card.className = 'voice-confirm-card'; card.innerHTML = html; confirmContainer.appendChild(card); };
      const defCur = document.querySelector('#financePreferences [name="default_currency"]')?.value || 'SGD';

      (parsed.money_records || []).forEach((m, idx) => {
        m.flow = ({ 收入: 'income', 支出: 'expense', 退款: 'refund', 转账: 'transfer' })[m.flow] || m.flow || 'expense';
        const curOpts = ['SGD','MYR','CNY','USD','EUR','GBP','HKD','AUD','JPY'].map(c => `<option value="${c}" ${c === (m.currency || defCur) ? 'selected' : ''}>${c}</option>`).join('');
        addCard(
          cardHead('💰 记账理财明细', 'money', idx) +
          row(
            fSel('类型', 'money', idx, 'flow', [['expense','支出',!['income','refund','transfer'].includes(m.flow)],['income','收入'],['refund','退款'],['transfer','账户转账（到账户页补充双方）']], m.flow, 'max-width:95px;'),
            `<div class="voice-field-item"><label>金额（币种见下方）</label><input class="voice-amount-highlight" type="number" step="0.01" data-field="amount" data-type="money" data-idx="${idx}" value="${esc(m.amount || 0)}"><select data-field="currency" data-type="money" data-idx="${idx}" aria-label="币种">${curOpts}</select></div>`
          ) +
          row(fInp('分类', 'money', idx, 'category', m.category || '餐饮'), fInp('日期', 'money', idx, 'date', m.date || isoDate(), 'date')) +
          fInp('备注说明', 'money', idx, 'note', m.note || '', 'text', 'placeholder="例如：手冲咖啡与贝果"')
        );
      });

      (parsed.planner_tasks || []).forEach((t, idx) => {
        normalizeClientTask(t);
        const isRec = Boolean((t.repeat_type && t.repeat_type !== 'none') || t.end_date);
        const rDesc = ({ workday: '工作日', weekend: '周末', weekly: '每周', none: '单次', daily: '每日' })[t.repeat_type] || '每日';
        let previewTxt = '';
        try { previewTxt = PlannerRecurrence.describe(PlannerRecurrence.expand(t)); } catch (err) { previewTxt = err.message; }
        addCard(
          cardHead(isRec ? `🔁 周期日程 (${rDesc})` : '📅 日程待办明细', 'planner', idx, isRec ? 'background:rgba(59,130,246,0.12);color:#2563eb;' : '') +
          fInp('待办事项', 'planner', idx, 'title', t.title || '', 'text', 'placeholder="要做的事情..."') +
          row(fInp('开始时间', 'planner', idx, 'start_time', t.start_time || '', 'time'), fInp('结束时间', 'planner', idx, 'end_time', t.end_time || '', 'time')) +
          row(
            fInp('持续 (分钟)', 'planner', idx, 'duration', t.duration || '', 'number', 'min="0" step="5" placeholder="如 60"'),
            fSel('优先级', 'planner', idx, 'priority', [['normal','常规',!['高','低','high','low'].includes(t.priority)],['high','🔥 高优先级',t.priority==='高'||t.priority==='high'],['low','🌱 暂缓/低',t.priority==='低'||t.priority==='low']])
          ) +
          row(
            fInp('开始日期', 'planner', idx, 'start_date', t.start_date || t.date || isoDate(), 'date'),
            fInp('结束日期', 'planner', idx, 'end_date', t.end_date || '', 'date', t.repeat_type === 'none' ? 'disabled' : '')
          ) +
          row(
            fSel('周期模式', 'planner', idx, 'repeat_type', [['daily','🔁 每天重复',t.repeat_type==='daily'||!t.repeat_type],['workday','💼 工作日 (周一至五)'],['weekend','🏖️ 周末 (周六日)'],['weekly','每周（保留指定星期，未指定则按开始日期）'],['none','仅当天 (不重复)']], t.repeat_type),
            fSel('分类清单', 'planner', idx, 'category', [['生活','🌿 生活'],['学习','📚 学习'],['工作','💼 工作'],['家庭','🏠 家庭'],['个人','🎯 个人']], t.category || t.list || '生活')
          ) +
          `<div class="voice-weekdays" data-idx="${idx}" ${t.repeat_type !== 'weekly' ? 'hidden' : ''}><p class="mini-note">重复星期</p><div style="display:flex;gap:10px;flex-wrap:wrap;">${[1,2,3,4,5,6,0].map(d => `<label style="display:flex;gap:4px;align-items:center;"><input type="checkbox" data-weekday="${d}" data-idx="${idx}" ${(t.weekdays || []).includes(d) ? 'checked' : ''}>周${'日一二三四五六'[d]}</label>`).join('')}</div></div>` +
          row(`<button type="button" class="btn ghost compact" data-voice-range="month" data-idx="${idx}">接下来一个月</button>`, `<button type="button" class="btn ghost compact" data-voice-range="year" data-idx="${idx}">接下来一年</button>`) +
          `<p class="mini-note voice-recurrence-preview" data-idx="${idx}" data-user-content="true">${escapeHtml(previewTxt)}</p>` +
          (t.source_text ? `<p class="mini-note" data-user-content="true">对应原话：${escapeHtml(t.source_text)}</p>` : '') +
          fInp('补充备注', 'planner', idx, 'detail', t.detail || t.note || '', 'text', 'placeholder="地点、准备事项或备忘说明"')
        );
      });

      (parsed.fitness_logs || []).forEach((f, idx) => addCard(
        cardHead('🏃 健身减脂日志', 'fitness', idx) +
        row(fInp('体重 (kg)', 'fitness', idx, 'weight', f.weight || '', 'number', 'step="0.1" placeholder="未记录"'), fInp('体脂率 (%)', 'fitness', idx, 'body_fat', f.body_fat || '', 'number', 'step="0.1" placeholder="未记录"')) +
        row(fInp('运动分钟', 'fitness', idx, 'duration', f.duration || '', 'number', 'placeholder="如 30"'), fInp('日期', 'fitness', idx, 'date', f.date || isoDate(), 'date')) +
        fInp('训练备注', 'fitness', idx, 'note', f.note || '')
      ));

      (parsed.habit_logs || []).forEach((h, idx) => addCard(
        cardHead('✨ 习惯健康打卡', 'habit', idx) +
        row(fInp('习惯项目', 'habit', idx, 'habit_name', h.habit_name || ''), fInp('打卡数值', 'habit', idx, 'value', h.value || 1, 'number', 'step="0.1"'))
      ));

      (parsed.shopping_items || []).forEach((s, idx) => addCard(
        cardHead('🛒 待买物品清单', 'shopping', idx) +
        row(fInp('物品名称', 'shopping', idx, 'name', s.name || ''), fInp('数量/规格', 'shopping', idx, 'quantity', s.quantity || '1')) +
        row(fInp('预估价格 (¥)', 'shopping', idx, 'price', s.price || '', 'number', 'step="0.1"'), fSel('紧急程度', 'shopping', idx, 'priority', [['normal','普通',s.priority!=='high'&&s.priority!=='low'],['high','急需'],['low','有空再买']], s.priority))
      ));

      (parsed.media_records || []).forEach((m, idx) => addCard(
        cardHead('🎬 书影音作品', 'media', idx) +
        row(fInp('作品名称', 'media', idx, 'title', m.title || ''), fSel('类型', 'media', idx, 'type', ['电影','剧','书','番','游戏','音乐'].map(v => [v, v]), m.type, 'max-width:95px;')) +
        row(fSel('状态', 'media', idx, 'status', ['想看','在看','看完','弃了'].map(v => [v, v]), m.status), fInp('评分 (1-5)', 'media', idx, 'rating', m.rating || 0, 'number', 'min="0" max="5"')) +
        fInp('短评', 'media', idx, 'review', m.review || '')
      ));

      (parsed.anniversaries || []).forEach((a, idx) => {
        const isLunar = Number(a.is_lunar) === 1;
        const lM = isLunar && window.LunarCalendar?.lunarMonthNames?.[a.lunar_month] ? `${a.is_leap ? '闰' : ''}${window.LunarCalendar.lunarMonthNames[a.lunar_month]}` : (a.lunar_month ? `${a.lunar_month}月` : '');
        const lD = isLunar && window.LunarCalendar?.lunarDayNames?.[a.lunar_day] ? window.LunarCalendar.lunarDayNames[a.lunar_day] : (a.lunar_day ? `${a.lunar_day}日` : '');
        const lunarText = (lM && lD) ? `🌙 农历 ${lM}${lD}` : (isLunar ? '🌙 农历' : '');
        const curYear = Number(String(a.date || '').match(/^(\d{4})-/)?.[1] || 0);
        const cands = Array.isArray(a.zodiac_candidates) ? a.zodiac_candidates : [];
        const zodiacBar = cands.length
          ? `<div class="voice-zodiac-bar"><div class="voice-zodiac-head"><span>${esc(a.zodiac_emoji || cands[0].emoji || '🔮')} 属${esc(a.zodiac || cands[0].zodiac)} · 已推算候选出生年（点选切换）</span>${lunarText ? `<span class="voice-lunar-chip">${esc(lunarText)}</span>` : ''}</div><div class="voice-zodiac-picks">${cands.map(c => `<button type="button" class="voice-zodiac-pick-btn ${curYear === Number(c.fillYear) ? 'active' : ''}" data-voice-zodiac-idx="${idx}" data-fill-year="${c.fillYear}">${c.fillYear}年 · ${c.zhouSui}周岁/${c.xuSui}虚岁</button>`).join('')}</div></div>`
          : (lunarText ? `<div class="voice-zodiac-bar"><div class="voice-zodiac-head"><span class="voice-lunar-chip">${esc(lunarText)}</span></div></div>` : '');

        addCard(
          cardHead('🎂 家人生日与重要纪念日', 'anniv', idx, 'background:rgba(244,63,94,0.12);color:#be123c;') +
          zodiacBar +
          row(fInp('事件名称', 'anniv', idx, 'title', a.title || '', 'text', 'placeholder="如：妈妈生日"'), fInp('日期 (MM-DD 或 YYYY-MM-DD)', 'anniv', idx, 'date', a.date || '', 'text', 'placeholder="如：1987-05-08"')) +
          row(
            fSel('历法规则', 'anniv', idx, 'is_lunar', [['0','🌞 公历 (阳历)',!isLunar],['1','🌙 农历 (阴历)',isLunar]]),
            fSel('类型', 'anniv', idx, 'type', [['birthday','🎂 生日'],['anniversary','💍 纪念日'],['holiday','🎈 特殊节日']], a.type || 'birthday'),
            fInp('提前几天提醒', 'anniv', idx, 'remind_days', Number(a.remind_days || 0), 'number', 'min="0" max="365"')
          ) +
          fInp('祝福备忘 / 礼物清单', 'anniv', idx, 'blessing', a.blessing || '', 'text', 'placeholder="发红包、买花、订蛋糕等"')
        );
      });

      if (!hasItem) confirmContainer.innerHTML = `<div class="voice-confirm-card"><p style="margin:0;color:var(--muted);font-size:13.5px;">未能解析出具体的记录，您可以点击下方“重新说话”重新录入。</p></div>`;
    }

    function collectEditedData() {
      if (!currentParsedData) return null;
      const data = JSON.parse(JSON.stringify(currentParsedData));
      confirmContainer.querySelectorAll('input, select').forEach(el => {
        const { type, field } = el.dataset, idx = parseInt(el.dataset.idx, 10), arr = data[TYPE_KEYS[type]];
        if (!arr || !arr[idx]) return;
        let val = el.value;
        if (type === 'money' && field === 'amount') val = parseFloat(val) || 0;
        else if (type === 'planner') {
          if (field === 'duration') val = val ? parseInt(val, 10) : null;
          if (field === 'start_time') arr[idx].time = val;
          if (field === 'start_date') arr[idx].date = val;
          if (field === 'date') arr[idx].start_date = val;
          if (field === 'repeat_type' && val !== 'weekly') arr[idx].weekdays = [];
        } else if (type === 'fitness') {
          if (field === 'weight' || field === 'body_fat') val = val ? parseFloat(val) : null;
          if (field === 'duration') val = val ? parseInt(val, 10) : null;
        } else if (type === 'habit' && field === 'value') val = parseFloat(val) || 1;
        else if (type === 'shopping' && field === 'price') val = val ? parseFloat(val) : 0;
        else if (type === 'media' && field === 'rating') val = parseInt(val, 10) || 0;
        else if (type === 'anniv') {
          if (field === 'remind_days') val = parseInt(val, 10) || 0;
          if (field === 'is_lunar') val = Number(val) === 1 ? 1 : 0;
        }
        arr[idx][field] = val;
      });

      (data.planner_tasks || []).forEach((t, index) => {
        if (t.start_time && t.end_time) {
          const [sh, sm] = t.start_time.split(':').map(Number), [eh, em] = t.end_time.split(':').map(Number);
          const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440;
          if (diff > 0) t.duration = diff;
        }
        if (t.start_time && t.duration && !t.end_time) {
          const [sh, sm] = t.start_time.split(':').map(Number), tot = sh * 60 + sm + t.duration;
          t.end_time = `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
        }
        t.time = (t.start_time && t.end_time) ? `${t.start_time}-${t.end_time}` : (t.start_time || t.time);
        if (t.repeat_type === 'weekly') t.weekdays = [...confirmContainer.querySelectorAll(`[data-weekday][data-idx="${index}"]:checked`)].map(el => Number(el.dataset.weekday));
      });

      (data.anniversaries || []).forEach(anniv => {
        if (Number(anniv.is_lunar) === 1) {
          const parts = String(anniv.date || '').trim().split('-');
          if (parts.length === 3) { anniv.lunar_month = parseInt(parts[1], 10) || anniv.lunar_month || 0; anniv.lunar_day = parseInt(parts[2], 10) || anniv.lunar_day || 0; }
          else if (parts.length === 2) { anniv.lunar_month = parseInt(parts[0], 10) || anniv.lunar_month || 0; anniv.lunar_day = parseInt(parts[1], 10) || anniv.lunar_day || 0; }
        } else { anniv.lunar_month = 0; anniv.lunar_day = 0; anniv.is_leap = 0; }
      });
      return data;
    }

    function updateVoicePlannerPreviews() {
      const edited = collectEditedData();
      (edited?.planner_tasks || []).forEach((task, idx) => {
        const out = confirmContainer.querySelector(`.voice-recurrence-preview[data-idx="${idx}"]`);
        if (!out) return;
        try { out.textContent = PlannerRecurrence.describe(PlannerRecurrence.expand(task)); out.style.color = ''; }
        catch (err) { out.textContent = err.message; out.style.color = '#a94c35'; }
      });
    }

    function onVoicePlannerInput(event) {
      const input = event.target;
      if (input.dataset.type !== 'planner' && input.dataset.weekday === undefined) return;
      voiceCommitId = null;
      const card = input.closest('.voice-confirm-card'), start = card.querySelector('[data-field="start_time"]'), end = card.querySelector('[data-field="end_time"]'), duration = card.querySelector('[data-field="duration"]');
      const toMin = v => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
      if (input.dataset.field === 'duration' && start.value && Number(input.value) > 0 && Number(input.value) < 1440) {
        const m = (toMin(start.value) + Number(input.value)) % 1440;
        end.value = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      } else if (['start_time', 'end_time'].includes(input.dataset.field) && start.value && end.value) duration.value = (toMin(end.value) - toMin(start.value) + 1440) % 1440;
      if (input.dataset.field === 'repeat_type') {
        const endDate = card.querySelector('[data-field="end_date"]'); endDate.disabled = input.value === 'none';
        if (!endDate.disabled && !endDate.value) endDate.value = PlannerRecurrence.futureRange(card.querySelector('[data-field="start_date"]').value || isoDate(), 'days', 30).end;
        const wBox = card.querySelector('.voice-weekdays'); wBox.hidden = input.value !== 'weekly';
        if (input.value === 'weekly' && !wBox.querySelector(':checked')) {
          const day = new Date(`${card.querySelector('[data-field="start_date"]').value || isoDate()}T00:00:00Z`).getUTCDay();
          wBox.querySelector(`[data-weekday="${day}"]`).checked = true;
        }
      }
      updateVoicePlannerPreviews();
    }
    confirmContainer.addEventListener('input', onVoicePlannerInput);
    confirmContainer.addEventListener('change', onVoicePlannerInput);
    confirmContainer.addEventListener('click', event => {
      const zodiacBtn = event.target.closest('.voice-zodiac-pick-btn');
      if (zodiacBtn) {
        const card = zodiacBtn.closest('.voice-confirm-card'), fillYear = zodiacBtn.dataset.fillYear, dateInput = card?.querySelector('[data-field="date"]');
        if (dateInput && fillYear) {
          const md = String(dateInput.value || '').trim().match(/^(?:\d{4}-)?(\d{1,2}-\d{1,2})$/);
          dateInput.value = `${fillYear}-${md ? md[1] : '01-01'}`;
          card.querySelectorAll('.voice-zodiac-pick-btn').forEach(b => b.classList.toggle('active', b === zodiacBtn));
          voiceCommitId = null;
        }
        return;
      }
      const button = event.target.closest('[data-voice-range]'); if (!button) return;
      const card = button.closest('.voice-confirm-card'), start = card.querySelector('[data-field="start_date"]'), end = card.querySelector('[data-field="end_date"]'), repeat = card.querySelector('[data-field="repeat_type"]');
      const range = PlannerRecurrence.presetRange(button.dataset.voiceRange, start.value || isoDate());
      start.value = range.start; end.value = range.end; end.disabled = false; if (repeat.value === 'none') repeat.value = 'daily';
      voiceCommitId = null; updateVoicePlannerPreviews();
    });

    function setMicUI(active) {
      [pulseRingWrap, mobileBtn, toggleMicBtn].forEach(n => n?.classList.toggle('recording', active));
      if (micStatusText) micStatusText.textContent = active ? '正在录音...' : '点击继续录音';
      modalTitle.textContent = active ? '正在倾听...' : (liveTextarea.value ? '已暂停，可核对修改文字' : '准备就绪');
    }

    function startRecording() {
      if (isRecording) return;
      clearSilentWatchdog();
      if (!SpeechRecognition) {
        setMicUI(false); if (toggleMicBtn) toggleMicBtn.style.display = 'none';
        return setVoiceHint('当前浏览器不支持网页语音识别，可直接打字或按 Win + H 使用系统听写', true);
      }
      if (recognition) { try { recognition.abort(); } catch {} recognition = null; }
      try {
        gotAnyResult = false;
        const base = liveTextarea.value.trim();
        recognizedText = base ? `${base} ` : '';
        recognition = new SpeechRecognition();
        recognition.lang = 'zh-CN'; recognition.continuous = true; recognition.interimResults = true;
        recognition.onstart = () => {
          isRecording = true; setMicUI(true); setVoiceHint(DEFAULT_HINT, false); clearSilentWatchdog();
          silentWatchdog = setTimeout(() => {
            if (isRecording && !gotAnyResult) {
              setVoiceHint('⚠️ 说话未出字？Chrome 语音依赖 Google 接口；可直接按 Win + H 系统听写，或换 Edge / iPhone Safari！', true);
              try { liveTextarea.focus({ preventScroll: true }); } catch {}
            }
          }, 6000);
        };
        recognition.onspeechstart = () => { if (modalTitle) modalTitle.textContent = '已听到人声，正在转文字...'; };
        recognition.onresult = event => {
          gotAnyResult = true; clearSilentWatchdog();
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) recognizedText += event.results[i][0].transcript;
            else interim += event.results[i][0].transcript;
          }
          const full = (recognizedText + interim).trim();
          if (full) { liveTextarea.value = full; toParseBtn.disabled = false; setVoiceHint(DEFAULT_HINT, false); }
        };
        const errTips = {
          'not-allowed': '⚠️ 浏览器未授予麦克风权限；请允许麦克风或按 Win + H 系统听写 / 打字输入',
          'service-not-allowed': '⚠️ 浏览器未授予语音服务权限；请按 Win + H 系统听写 / 打字输入',
          network: '⚠️ 浏览器语音接口无法连网，请按 Win + H 使用 Windows 听写或改用 Edge / Safari',
          'audio-capture': '⚠️ 未检测到可用麦克风设备，请直接打字输入',
          'no-speech': '未检测到说话声音，可点击右下角「继续录音」重试，或按 Win + H 听写'
        };
        recognition.onerror = event => {
          clearSilentWatchdog(); isRecording = false; setMicUI(false);
          if (errTips[event.error]) setVoiceHint(errTips[event.error], event.error !== 'no-speech');
          if (event.error === 'not-allowed') toast('请允许浏览器麦克风权限');
        };
        recognition.onend = () => { clearSilentWatchdog(); isRecording = false; setMicUI(false); };
        recognition.start();
      } catch (err) {
        clearSilentWatchdog(); isRecording = false; setMicUI(false);
        setVoiceHint('⚠️ 麦克风启动失败，请直接打字或按 Win + H 系统听写', true);
      }
    }

    function stopRecording() {
      clearSilentWatchdog();
      if (recognition) { try { recognition.stop(); } catch {} }
      isRecording = false; setMicUI(false);
    }

    liveTextarea.addEventListener('input', () => { recognizedText = liveTextarea.value; toParseBtn.disabled = !liveTextarea.value.trim(); });
    liveTextarea.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !toParseBtn.disabled) { e.preventDefault(); toParseBtn.click(); } });
    modal.addEventListener('click', e => { if (e.target === modal) closeVoiceModal(); });
    toggleMicBtn?.addEventListener('click', () => (isRecording ? stopRecording() : startRecording()));

    toParseBtn.addEventListener('click', async () => {
      const text = liveTextarea.value.trim();
      if (!text) return toast('请先说话或输入内容');
      stopRecording(); toParseBtn.disabled = true;
      const span = toParseBtn.querySelector('span');
      if (span) span.textContent = 'AI 正在分析...';
      modalTitle.textContent = 'DeepSeek 正在拆解...';
      try {
        const res = await fetch('/api/voice_parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).then(r => r.json());
        if (res.success && res.data) { currentParsedData = res.data; showStepConfirm(res.data); }
        else toast(res.error || 'AI 解析失败，请重试');
      } catch (e) { toast('网络错误: ' + e.message); }
      finally { toParseBtn.disabled = false; if (span) span.textContent = 'AI 智能解析 ➔'; }
    });

    backToRecordBtn?.addEventListener('click', showStepRecord);
    commitBtn?.addEventListener('click', async () => {
      let editedData;
      try {
        editedData = collectEditedData();
        if (Array.isArray(editedData?.planner_tasks)) editedData.planner_tasks = editedData.planner_tasks.map(t => PlannerRecurrence.expand(t).task);
      } catch (err) { return toast(err.message); }
      if (!editedData) return toast('无可保存的数据');

      commitBtn.disabled = true;
      const span = commitBtn.querySelector('span');
      if (span) span.textContent = '正在存盘...';
      try {
        const res = await fetch('/api/voice_commit', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: editedData, request_id: voiceCommitId ||= crypto.randomUUID() })
        }).then(r => r.json());
        if (res.success) {
          if (editedData.planner_tasks?.length) applyPlannerRows(res.planner_records || []);
          if (editedData.money_records?.length) await window.FinanceWorkbench?.refresh();
          const synced = await new Promise(resolve => pullAllRemote(resolve));
          saveState(); renderAll();
          const names = { planner_tasks: '日程', money_records: '账目', fitness_logs: '健身', habit_logs: '习惯', shopping_items: '待买', media_records: '书影音', anniversaries: '纪念日' };
          const countText = Object.entries(res.stats || {}).filter(([, n]) => n > 0).map(([k, n]) => `${names[k] || k} ${n} 条`).join('，') || '已有记录已同步';
          const feedback = res.errors?.length ? `部分记录未保存：${res.errors.join('；')}` : `已保存：${countText}${synced ? '' : '；部分页面同步失败，请刷新重试'}`;
          $('plannerSaveStatus').textContent = feedback; toast(feedback); closeVoiceModal();
        } else toast(res.error || '存盘失败，请重试');
      } catch (e) { toast('网络错误: ' + e.message); }
      finally { commitBtn.disabled = false; if (span) span.textContent = '✓ 确认存盘'; }
    });

    [desktopBtn, mobileBtn].forEach(b => b?.addEventListener('click', openVoiceModal));
    [closeBtn, cancelBtn].forEach(b => b?.addEventListener('click', closeVoiceModal));

    const refreshFromRemote = () => pullAllRemote(ok => { if (ok) { saveState(); renderAll(); } });
    window.addEventListener('focus', refreshFromRemote);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshFromRemote(); });
    setInterval(() => { if (!document.hidden && isOnline()) refreshFromRemote(); }, 20000);
  }
  window.AtomVoiceAssistant = { setup: setupVoiceAssistant };
  window.AtomVoice = window.AtomVoiceAssistant;
})();
