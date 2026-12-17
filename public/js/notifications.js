(() => {
  'use strict';
  function createNotifications(ctx) {
    const { getState, switchView, toast } = ctx;
    const $ = id => document.getElementById(id);

    function playNotificationChime() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const c = new AudioCtx(), osc = c.createOscillator(), gain = c.createGain();
        osc.type = 'sine'; osc.frequency.setValueAtTime(587.33, c.currentTime); osc.frequency.setValueAtTime(880, c.currentTime + 0.12);
        gain.gain.setValueAtTime(0.18, c.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.65);
        osc.connect(gain); gain.connect(c.destination); osc.start(); osc.stop(c.currentTime + 0.65);
      } catch {}
    }

    function dispatchWindowsNotification(title, options) {
      try { playNotificationChime(); } catch {}
      try {
        const n = new Notification(title, { body: options.body || '', icon: options.icon || '/favicon.svg' });
        n.onclick = () => { window.focus(); switchView('planner'); };
        return n;
      } catch {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then(reg => reg.showNotification(title, options));
        }
      }
    }

    window.testWindowsNotificationDirect = function() {
      if (!('Notification' in window)) return alert('当前浏览器不支持桌面通知');
      if (Notification.permission === 'granted') toast('✅ 系统提醒已激活，到期前将自动发出通知');
      else if (Notification.permission === 'denied') alert('❌ 通知已被浏览器拦截，请点击浏览器地址栏左侧锁形图标允许通知');
      else Notification.requestPermission().then(p => { updateWindowsNotificationUI(); if (p === 'granted') toast('✅ 系统通知权限已开启！'); else alert('未授予通知权限'); });
    };

    function updateWindowsNotificationUI() {
      const btn = $('btnReqWinNotify'), txt = $('winNotifyStatusText'), pBtn = $('btnPlannerWinNotify');
      if (!('Notification' in window)) {
        if (btn) { btn.textContent = '不支持'; btn.disabled = true; }
        if (txt) txt.textContent = '当前环境不支持桌面通知';
        if (pBtn) pBtn.style.display = 'none';
        return;
      }
      const perm = Notification.permission;
      const cfg = perm === 'granted'
        ? ['✅ 已开启', 'btn ghost compact', '✅ Windows 桌面原生提醒已激活，到期前 15 分钟自动弹窗', '🔔 桌面提醒已就绪']
        : perm === 'denied'
        ? ['❌ 已禁止', 'btn ghost compact', '❌ 通知已被浏览器拦截，请点击地址栏锁标开启', '🔕 桌面提醒被拦截']
        : ['🔔 立即开启', 'btn primary compact', '提前 15 分钟在电脑右下角横幅弹窗并响铃', '🔔 开启桌面提醒'];
      if (btn) { btn.textContent = cfg[0]; btn.className = cfg[1]; }
      if (txt) txt.textContent = cfg[2];
      if (pBtn) { pBtn.innerHTML = cfg[3]; pBtn.className = cfg[1]; }
    }

    const notifiedTaskKeys = new Set();
    function checkUpcomingTaskAlerts() {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const now = new Date(), pad = n => String(n).padStart(2, '0');
      const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const curMin = now.getHours() * 60 + now.getMinutes();

      (getState().records || []).filter(r => r.type === 'planner' && !r.data.done && r.data.remind !== false).forEach(r => {
        if (r.date !== todayStr) return;
        const m = String(r.data.start_time || r.data.time || '').trim().match(/(\d{1,2})[:：.](\d{2})/);
        if (!m) return;
        const diff = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) - curMin, disp = `${m[1].padStart(2, '0')}:${m[2]}`;
        const fire = (suffix, label) => {
          const key = `${r.id}_${todayStr}_${suffix}`;
          if (notifiedTaskKeys.has(key)) return;
          notifiedTaskKeys.add(key);
          dispatchWindowsNotification(r.data.title, { body: `${disp} (${label})${r.data.note ? ` · ${r.data.note}` : ''}`, icon: '/favicon.svg', tag: `task-${r.id}-${suffix}` });
          playNotificationChime();
        };
        if (diff > 0 && diff <= 15) fire('15m', '15分钟后');
        if (diff <= 0 && diff >= -15) fire('due', '时间到了');
      });
    }

    function getWebcalUrl(category) {
      let url = window.location.origin.replace(/^https?:\/\//, 'webcal://') + '/api/calendar.ics';
      const params = [];
      if (category) params.push('category=' + encodeURIComponent(category));
      const calToken = window.ATOM_AUTH?.user?.calendarToken;
      if (calToken) params.push('token=' + encodeURIComponent(calToken));
      return params.length ? `${url}?${params.join('&')}` : url;
    }

    window.subscribeCalCategory = cat => { window.location.href = getWebcalUrl(cat); };
    function openCalendarModal() {
      const m = $('calendarModal'); if (!m) return;
      if ($('calSubscribeUrlInput')) $('calSubscribeUrlInput').value = getWebcalUrl();
      const dl = $('calStaticDownloadLink'), calToken = window.ATOM_AUTH?.user?.calendarToken;
      if (dl) dl.href = '/api/calendar.ics?download=1' + (calToken ? '&token=' + encodeURIComponent(calToken) : '');
      m.hidden = false; m.style.display = 'flex';
    }
    function closeCalendarModal() { const m = $('calendarModal'); if (m) { m.hidden = true; m.style.display = 'none'; } }
    window.openCalendarModal = openCalendarModal;
    window.closeCalendarModal = closeCalendarModal;

    function setupNotificationSystem() {
      updateWindowsNotificationUI();
      ['btnReqWinNotify', 'btnPlannerWinNotify', 'btnTestWinNotify', 'btnModalTestWinNotify'].forEach(id => $(id)?.addEventListener('click', window.testWindowsNotificationDirect));
      $('btnModalCalSync')?.addEventListener('click', openCalendarModal);
      $('btnExportCalendar')?.addEventListener('click', e => { e.preventDefault(); openCalendarModal(); });
      $('btnLaunchWebcal')?.addEventListener('click', () => { window.location.href = getWebcalUrl(); });
      $('btnCopyCalUrl')?.addEventListener('click', () => {
        const inp = $('calSubscribeUrlInput');
        if (inp) { inp.select(); navigator.clipboard.writeText(inp.value).then(() => toast('✅ 已复制日历订阅链接！')).catch(() => toast('请手动全选复制链接')); }
      });
      $('calCloseBtn')?.addEventListener('click', closeCalendarModal);
      $('calendarModal')?.addEventListener('click', e => e.target.id === 'calendarModal' && closeCalendarModal());
      $('btnTestBarkPush')?.addEventListener('click', async () => {
        const webhook = ($('settingBarkWebhook')?.value || '').trim();
        if (!webhook) return toast('请先在输入框中填入你的 Bark 推送链接或 Key');
        toast('正在向你的 iPhone 发送测试通知...');
        try {
          const res = await fetch('/api/test_push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webhook }) }).then(r => r.json());
          toast(res.success ? '🎉 测试推送已发出！请点亮 iPhone 检查锁屏通知' : ('发送失败: ' + (res.error || '请检查 Bark Key')));
        } catch { toast('请求失败，请检查网络'); }
      });
      setInterval(checkUpcomingTaskAlerts, 15000);
      setTimeout(checkUpcomingTaskAlerts, 3000);
    }

    return { playNotificationChime, dispatchWindowsNotification, updateWindowsNotificationUI, checkUpcomingTaskAlerts, getWebcalUrl, openCalendarModal, closeCalendarModal, setupNotificationSystem };
  }
  window.AtomNotifications = { create: createNotifications };
})();
