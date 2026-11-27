(() => {
  'use strict';
  function setupVoiceAssistant(ctx) {
    const { isOnline, saveState, renderAll, pullAllRemote, applyPlannerRows, toast, escapeHtml, isoDate, PlannerRecurrence } = ctx;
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
    let silentWatchdog = null;
    let gotAnyResult = false;
    const voiceHintEl = document.querySelector('#voiceStepRecord .voice-hints span');
    const DEFAULT_HINT_TEXT = '💡 说话内容可直接用键盘修改，桌面端也可按 Win + H 系统听写，按 Ctrl + Enter 快速解析';

    function setVoiceHint(text, isWarn = false) {
      if (!voiceHintEl) return;
      voiceHintEl.textContent = text;
      voiceHintEl.style.color = isWarn ? 'var(--atom-alert, #e57373)' : '';
    }

    function clearSilentWatchdog() {
      if (silentWatchdog) {
        clearTimeout(silentWatchdog);
        silentWatchdog = null;
      }
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    function openVoiceModal() {
      modal.hidden = false;
      showStepRecord();
      recognizedText = '';
      liveTextarea.value = '';
      toParseBtn.disabled = true;
      setVoiceHint(DEFAULT_HINT_TEXT, false);
      startRecording();
      setTimeout(() => { try { liveTextarea.focus({ preventScroll: true }); } catch {} }, 120);
    }

    function closeVoiceModal() {
      clearSilentWatchdog();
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
      clearSilentWatchdog();
      if (!SpeechRecognition) {
        setMicUI(false);
        if (toggleMicBtn) toggleMicBtn.style.display = 'none';
        setVoiceHint('当前浏览器不支持网页语音识别，可直接打字或按 Win + H 使用系统听写', true);
        return;
      }

      if (recognition) {
        try { recognition.abort(); } catch (_) {}
        recognition = null;
      }

      try {
        gotAnyResult = false;
        const baseText = liveTextarea.value.trim();
        recognizedText = baseText ? `${baseText} ` : '';

        recognition = new SpeechRecognition();
        recognition.lang = 'zh-CN';
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onstart = function() {
          isRecording = true;
          setMicUI(true);
          setVoiceHint(DEFAULT_HINT_TEXT, false);
          clearSilentWatchdog();
          silentWatchdog = setTimeout(() => {
            if (isRecording && !gotAnyResult) {
              setVoiceHint('⚠️ 说话未出字？Chrome / 内置浏览器语音依赖 Google 接口（未开代理会静默无字）。现在光标已在框内，直接按 Win + H 系统听写，或换 Edge / iPhone Safari 即可秒出字！', true);
              try { liveTextarea.focus({ preventScroll: true }); } catch {}
            }
          }, 6000);
        };

        recognition.onspeechstart = function() {
          if (modalTitle) modalTitle.textContent = '已听到人声，正在转文字...';
        };

        recognition.onresult = function(event) {
          gotAnyResult = true;
          clearSilentWatchdog();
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
            setVoiceHint(DEFAULT_HINT_TEXT, false);
          }
        };

        recognition.onerror = function(event) {
          console.warn('SpeechRecognition error:', event.error);
          clearSilentWatchdog();
          isRecording = false;
          setMicUI(false);
          const err = event.error;
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            setVoiceHint('⚠️ 浏览器未授予麦克风或语音服务权限；请允许麦克风，或直接按 Win + H 系统听写 / 打字输入', true);
            toast('请允许浏览器麦克风权限');
          } else if (err === 'network') {
            setVoiceHint('⚠️ 浏览器语音接口无法连网（Chrome 依赖 Google 语音服务）。请按 Win + H 使用 Windows 听写，或改用 Edge / iPhone Safari！', true);
            try { liveTextarea.focus({ preventScroll: true }); } catch {}
          } else if (err === 'audio-capture') {
            setVoiceHint('⚠️ 未检测到可用麦克风设备，请检查系统录音输入或直接打字输入', true);
          } else if (err === 'no-speech') {
            setVoiceHint('未检测到说话声音，可点击右下角「继续录音」重试，或按 Win + H 听写', false);
          }
        };

        recognition.onend = function() {
          clearSilentWatchdog();
          isRecording = false;
          setMicUI(false);
        };

        recognition.start();
      } catch (err) {
        console.error('Failed to init SpeechRecognition:', err);
        clearSilentWatchdog();
        isRecording = false;
        setMicUI(false);
        setVoiceHint('⚠️ 麦克风启动失败，请直接打字或按 Win + H 系统听写', true);
      }
    }

    function stopRecording() {
      clearSilentWatchdog();
      if (recognition) {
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
    liveTextarea.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !toParseBtn.disabled) {
        e.preventDefault();
        toParseBtn.click();
      }
    });
    modal.addEventListener('click', e => {
      if (e.target === modal) closeVoiceModal();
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
      if (!document.hidden && isOnline()) {
        pullAllRemote(function(ok) {
          if (ok) {
            saveState();
            renderAll();
          }
        });
      }
    }, 20000);
  }
  window.AtomVoice = { setup: setupVoiceAssistant };
})();
