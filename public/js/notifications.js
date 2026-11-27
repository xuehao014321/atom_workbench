(() => {
  'use strict';

  function createNotifications(ctx) {
    const { getState, switchView, toast } = ctx;

    function playNotificationChime() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const audioCtx = new AudioCtx();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.12); // A5
        gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.65);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.65);
      } catch (e) {}
    }

    function dispatchWindowsNotification(title, options) {
      try {
        playNotificationChime();
      } catch (e) {}
      try {
        const notif = new Notification(title, {
          body: options.body || '',
          icon: options.icon || '/favicon.svg'
        });
        notif.onclick = () => {
          window.focus();
          switchView('planner');
        };
        return notif;
      } catch (e) {
        console.warn('new Notification failed, fallback to SW:', e);
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then(reg => {
            reg.showNotification(title, options);
          });
        }
      }
    }

    window.testWindowsNotificationDirect = function() {
      if (!('Notification' in window)) {
        alert('当前浏览器不支持桌面通知');
        return;
      }
      if (Notification.permission === 'granted') {
        toast('✅ 系统提醒已激活，到期前将自动发出通知');
      } else if (Notification.permission === 'denied') {
        alert('❌ 通知已被浏览器拦截，请点击浏览器地址栏左侧锁形图标允许通知');
      } else {
        Notification.requestPermission().then(p => {
          updateWindowsNotificationUI();
          if (p === 'granted') {
            toast('✅ 系统通知权限已开启！');
          } else {
            alert('未授予通知权限');
          }
        });
      }
    };

    function requestWindowsNotificationPermission() {
      window.testWindowsNotificationDirect();
    }

    function fireWindowsTestNotification() {
      window.testWindowsNotificationDirect();
    }

    function updateWindowsNotificationUI() {
      const btn = document.getElementById('btnReqWinNotify');
      const txt = document.getElementById('winNotifyStatusText');
      const plannerBtn = document.getElementById('btnPlannerWinNotify');
      if (!('Notification' in window)) {
        if (btn) { btn.textContent = '不支持'; btn.disabled = true; }
        if (txt) txt.textContent = '当前环境不支持桌面通知';
        if (plannerBtn) plannerBtn.style.display = 'none';
        return;
      }
      if (Notification.permission === 'granted') {
        if (btn) { btn.textContent = '✅ 已开启'; btn.className = 'btn ghost compact'; }
        if (txt) txt.textContent = '✅ Windows 桌面原生提醒已激活，到期前 15 分钟自动弹窗';
        if (plannerBtn) {
          plannerBtn.innerHTML = '🔔 桌面提醒已就绪';
          plannerBtn.className = 'btn ghost compact';
        }
      } else if (Notification.permission === 'denied') {
        if (btn) { btn.textContent = '❌ 已禁止'; btn.className = 'btn ghost compact'; }
        if (txt) txt.textContent = '❌ 通知已被浏览器拦截，请点击地址栏锁标开启';
        if (plannerBtn) {
          plannerBtn.innerHTML = '🔕 桌面提醒被拦截';
          plannerBtn.className = 'btn ghost compact';
        }
      } else {
        if (btn) { btn.textContent = '🔔 立即开启'; btn.className = 'btn primary compact'; }
        if (txt) txt.textContent = '提前 15 分钟在电脑右下角横幅弹窗并响铃';
        if (plannerBtn) {
          plannerBtn.innerHTML = '🔔 开启桌面提醒';
          plannerBtn.className = 'btn primary compact';
        }
      }
    }

    const notifiedTaskKeys = new Set();

    function checkUpcomingTaskAlerts() {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const todayStr = `${year}-${month}-${day}`;
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      const state = getState();
      const tasks = (state.records || []).filter(r => r.type === 'planner' && !r.data.done && r.data.remind !== false);

      tasks.forEach(r => {
        if (r.date !== todayStr) return;
        const rawTime = String(r.data.start_time || r.data.time || '').trim();
        if (!rawTime) return;
        const match = rawTime.match(/(\d{1,2})[:：.](\d{2})/);
        if (!match) return;

        const taskMinutes = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
        const displayTime = `${match[1].padStart(2, '0')}:${match[2]}`;
        const diff = taskMinutes - currentMinutes;

        if (diff > 0 && diff <= 15) {
          const key15 = `${r.id}_${todayStr}_15m`;
          if (!notifiedTaskKeys.has(key15)) {
            notifiedTaskKeys.add(key15);
            const noteText = r.data.note ? ` · ${r.data.note}` : '';
            dispatchWindowsNotification(r.data.title, {
              body: `${displayTime} (15分钟后)${noteText}`,
              icon: '/favicon.svg',
              tag: `task-${r.id}-15m`
            });
            playNotificationChime();
          }
        }

        if (diff <= 0 && diff >= -15) {
          const keyDue = `${r.id}_${todayStr}_due`;
          if (!notifiedTaskKeys.has(keyDue)) {
            notifiedTaskKeys.add(keyDue);
            const noteText = r.data.note ? ` · ${r.data.note}` : '';
            dispatchWindowsNotification(r.data.title, {
              body: `${displayTime} (时间到了)${noteText}`,
              icon: '/favicon.svg',
              tag: `task-${r.id}-due`
            });
            playNotificationChime();
          }
        }
      });
    }

    function getWebcalUrl(category) {
      const origin = window.location.origin;
      let url = origin.replace(/^https?:\/\//, 'webcal://') + '/api/calendar.ics';
      const params = [];
      if (category) params.push('category=' + encodeURIComponent(category));
      const calToken = window.ATOM_AUTH?.user?.calendarToken;
      if (calToken) params.push('token=' + encodeURIComponent(calToken));
      if (params.length > 0) url += '?' + params.join('&');
      return url;
    }

    window.subscribeCalCategory = function(cat) {
      window.location.href = getWebcalUrl(cat);
    };

    function openCalendarModal() {
      const modal = document.getElementById('calendarModal');
      if (!modal) return;
      const input = document.getElementById('calSubscribeUrlInput');
      const webcal = getWebcalUrl();
      if (input) input.value = webcal;
      const dlLink = document.getElementById('calStaticDownloadLink');
      if (dlLink) {
        const calToken = window.ATOM_AUTH?.user?.calendarToken;
        dlLink.href = '/api/calendar.ics?download=1' + (calToken ? '&token=' + encodeURIComponent(calToken) : '');
      }
      modal.hidden = false;
      modal.style.display = 'flex';
    }

    function closeCalendarModal() {
      const modal = document.getElementById('calendarModal');
      if (modal) {
        modal.hidden = true;
        modal.style.display = 'none';
      }
    }

    window.openCalendarModal = openCalendarModal;
    window.closeCalendarModal = closeCalendarModal;

    function setupNotificationSystem() {
      updateWindowsNotificationUI();

      const btnReq = document.getElementById('btnReqWinNotify');
      if (btnReq) btnReq.addEventListener('click', requestWindowsNotificationPermission);

      const btnPlanner = document.getElementById('btnPlannerWinNotify');
      if (btnPlanner) btnPlanner.addEventListener('click', requestWindowsNotificationPermission);

      const btnTestWin = document.getElementById('btnTestWinNotify');
      if (btnTestWin) btnTestWin.addEventListener('click', fireWindowsTestNotification);

      const btnModalTestWin = document.getElementById('btnModalTestWinNotify');
      if (btnModalTestWin) btnModalTestWin.addEventListener('click', fireWindowsTestNotification);

      const btnModalCal = document.getElementById('btnModalCalSync');
      if (btnModalCal) btnModalCal.addEventListener('click', () => openCalendarModal());

      const btnExportCal = document.getElementById('btnExportCalendar');
      if (btnExportCal) {
        btnExportCal.addEventListener('click', (e) => {
          e.preventDefault();
          openCalendarModal();
        });
      }

      const btnLaunchWebcal = document.getElementById('btnLaunchWebcal');
      if (btnLaunchWebcal) {
        btnLaunchWebcal.addEventListener('click', () => {
          window.location.href = getWebcalUrl();
        });
      }

      const btnCopyCal = document.getElementById('btnCopyCalUrl');
      if (btnCopyCal) {
        btnCopyCal.addEventListener('click', () => {
          const input = document.getElementById('calSubscribeUrlInput');
          if (input) {
            input.select();
            navigator.clipboard.writeText(input.value).then(() => {
              toast('✅ 已复制日历订阅链接！');
            }).catch(() => {
              toast('请手动全选复制链接');
            });
          }
        });
      }

      const calClose = document.getElementById('calCloseBtn');
      if (calClose) calClose.addEventListener('click', closeCalendarModal);
      const calModal = document.getElementById('calendarModal');
      if (calModal) {
        calModal.addEventListener('click', (e) => {
          if (e.target === calModal) closeCalendarModal();
        });
      }

      const btnTestBark = document.getElementById('btnTestBarkPush');
      if (btnTestBark) {
        btnTestBark.addEventListener('click', async () => {
          const input = document.getElementById('settingBarkWebhook');
          const webhook = (input?.value || '').trim();
          if (!webhook) {
            toast('请先在输入框中填入你的 Bark 推送链接或 Key');
            return;
          }
          toast('正在向你的 iPhone 发送测试通知...');
          try {
            const res = await fetch('/api/test_push', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ webhook })
            }).then(r => r.json());

            if (res.success) {
              toast('🎉 测试推送已发出！请点亮 iPhone 检查锁屏通知');
            } else {
              toast('发送失败: ' + (res.error || '请检查 Bark Key'));
            }
          } catch (e) {
            toast('请求失败，请检查网络');
          }
        });
      }

      setInterval(checkUpcomingTaskAlerts, 15000);
      setTimeout(checkUpcomingTaskAlerts, 3000);
    }

    return {
      playNotificationChime,
      dispatchWindowsNotification,
      updateWindowsNotificationUI,
      checkUpcomingTaskAlerts,
      getWebcalUrl,
      openCalendarModal,
      closeCalendarModal,
      setupNotificationSystem
    };
  }

  window.AtomNotifications = { create: createNotifications };
})();
