(function () {
  'use strict';

  const STORAGE_MODE_KEY = 'atom_theme_mode'; // 'auto' | 'manual'
  const STORAGE_ID_KEY = 'atom_theme_id';     // 'kitty' | 'silver' | 'silver-dark' | 'midnight'
  const STORAGE_PAIR_KEY = 'atom_theme_pair'; // 'kitty' (晴空↔星金) | 'silver' (银白↔银夜)
  const ORDER = ['kitty', 'silver', 'silver-dark', 'midnight'];

  const THEMES = {
    kitty: {
      id: 'kitty',
      label: '晴空',
      fullName: '☀️ 云雾晴空',
      artKey: 'kitty',
      pair: 'kitty',
      isDark: false,
      img: '/assets/theme-kitty.webp',
      themeColor: '#f5f7fa',
      sparkColor: '#4a7ec7',
      sparkAltColor: '#de5560',
      swatchClass: 'swatch-kitty'
    },
    silver: {
      id: 'silver',
      label: '银白',
      fullName: '⚪ 银星白天',
      artKey: 'silver',
      pair: 'silver',
      isDark: false,
      img: '/assets/theme-silver.webp',
      themeColor: '#f3f4f6',
      sparkColor: '#18191f',
      swatchClass: 'swatch-silver'
    },
    'silver-dark': {
      id: 'silver-dark',
      label: '银夜',
      fullName: '⚫ 银星暗夜',
      artKey: 'silver',
      pair: 'silver',
      isDark: true,
      img: '/assets/theme-silver.webp',
      themeColor: '#0c0d10',
      sparkColor: '#e5e9f2',
      swatchClass: 'swatch-silver-dark'
    },
    midnight: {
      id: 'midnight',
      label: '星金',
      fullName: '🌌 午夜星金',
      artKey: 'midnight',
      pair: 'kitty',
      isDark: true,
      img: '/assets/theme-midnight.webp',
      themeColor: '#0e1117',
      sparkColor: '#d6be8a',
      swatchClass: 'swatch-midnight'
    }
  };

  const ART_LAYERS = [
    { artKey: 'kitty', img: '/assets/theme-kitty.webp', alt: '云雾晴空 Kitty' },
    { artKey: 'silver', img: '/assets/theme-silver.webp', alt: '月石银星' },
    { artKey: 'midnight', img: '/assets/theme-midnight.webp', alt: '星曜午夜星环' }
  ];

  // 晚上 18:30 至次日 06:29 自动切入暗夜态，06:30–18:29 自动切入白天态
  function isEveningSchedule(date = new Date()) {
    const mins = date.getHours() * 60 + date.getMinutes();
    return mins >= (18 * 60 + 30) || mins < (6 * 60 + 30);
  }

  function getSavedPair() {
    try {
      return localStorage.getItem(STORAGE_PAIR_KEY) === 'silver' ? 'silver' : 'kitty';
    } catch {
      return 'kitty';
    }
  }

  function resolveScheduledTheme(date = new Date(), pair = getSavedPair()) {
    const evening = isEveningSchedule(date);
    if (pair === 'silver') return evening ? 'silver-dark' : 'silver';
    return evening ? 'midnight' : 'kitty';
  }

  function getSavedMode() {
    try {
      const m = localStorage.getItem(STORAGE_MODE_KEY);
      return m === 'manual' ? 'manual' : 'auto';
    } catch {
      return 'auto';
    }
  }

  function getSavedThemeId() {
    try {
      const id = localStorage.getItem(STORAGE_ID_KEY);
      return THEMES[id] ? id : 'kitty';
    } catch {
      return 'kitty';
    }
  }

  let currentPair = getSavedPair();
  let currentMode = getSavedMode();
  let currentTheme = currentMode === 'auto' ? resolveScheduledTheme(new Date(), currentPair) : getSavedThemeId();

  function moveThemeSlider() {
    const bar = document.getElementById('atomThemePillbar');
    const slider = document.getElementById('atomThemeSlider');
    if (!bar || !slider) return;
    const activeBtn = bar.querySelector(`.atom-theme-btn[data-theme-id="${currentTheme}"]`);
    if (!activeBtn || !activeBtn.offsetWidth) return;
    slider.style.width = `${activeBtn.offsetWidth}px`;
    slider.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
  }

  function applyTheme(themeId, opts = {}) {
    if (!THEMES[themeId]) themeId = 'kitty';
    const prevTheme = currentTheme;
    currentTheme = themeId;
    if (opts.mode) currentMode = opts.mode;
    if (THEMES[currentTheme].pair) currentPair = THEMES[currentTheme].pair;

    try {
      localStorage.setItem(STORAGE_MODE_KEY, currentMode);
      localStorage.setItem(STORAGE_ID_KEY, currentTheme);
      localStorage.setItem(STORAGE_PAIR_KEY, currentPair);
    } catch {}

    document.documentElement.style.removeProperty('--plum');
    document.documentElement.style.removeProperty('--plum-soft');
    document.documentElement.setAttribute('data-atom-theme', currentTheme);
    document.documentElement.setAttribute('data-atom-dark', THEMES[currentTheme].isDark ? '1' : '0');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEMES[currentTheme].themeColor);

    syncThemeUI();

    if (opts.notify && prevTheme !== currentTheme && typeof window.toast === 'function') {
      window.toast(opts.notifyText || `已切换至 ${THEMES[currentTheme].fullName}`);
    }
  }

  function setThemeManual(themeId) {
    applyTheme(themeId, { mode: 'manual', notify: true });
  }

  function toggleAutoMode() {
    if (currentMode === 'auto') {
      currentMode = 'manual';
      try { localStorage.setItem(STORAGE_MODE_KEY, 'manual'); } catch {}
      syncThemeUI();
      if (typeof window.toast === 'function') window.toast('已固定当前主题配色');
    } else {
      const pair = THEMES[currentTheme]?.pair || currentPair || 'kitty';
      currentPair = pair;
      const target = resolveScheduledTheme(new Date(), pair);
      const pairLabel = pair === 'silver' ? '银白 ↔ 18:30 银夜' : '晴空 ↔ 18:30 星金';
      applyTheme(target, {
        mode: 'auto',
        notify: true,
        notifyText: `已开启自动昼夜（${pairLabel}）· 当前 ${THEMES[target].fullName}`
      });
    }
  }

  function cycleTheme() {
    const idx = ORDER.indexOf(currentTheme);
    const next = ORDER[(idx + 1) % ORDER.length];
    setThemeManual(next);
  }

  function syncThemeUI() {
    const activeArtKey = THEMES[currentTheme].artKey;
    document.querySelectorAll('.atom-theme-btn[data-theme-id]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.themeId === currentTheme);
    });
    document.querySelectorAll('.atom-auto-btn').forEach(btn => {
      btn.classList.toggle('active', currentMode === 'auto');
      btn.title = currentMode === 'auto'
        ? '已开启自动切换：06:30 云雾晴空 / 18:30 午夜星金'
        : '点击恢复 18:30 自动切换';
    });
    document.querySelectorAll('.hero-art-img').forEach(img => {
      img.classList.toggle('active', img.dataset.artKey === activeArtKey);
    });
    document.querySelectorAll('.hero-dot-btn').forEach(dot => {
      dot.classList.toggle('active', dot.dataset.themeId === currentTheme);
    });
    const moodBadge = document.getElementById('heroMoodBadgeText');
    if (moodBadge) {
      moodBadge.textContent = currentMode === 'auto'
        ? `${THEMES[currentTheme].fullName} · 18:30自动`
        : THEMES[currentTheme].fullName;
    }
    requestAnimationFrame(moveThemeSlider);
  }

  // -------------------------------------------------------------------------
  // 1. 顶栏注入 4 态液态弹簧主题切换胶囊
  // -------------------------------------------------------------------------
  function mountTopbarThemeSwitcher() {
    const topActions = document.querySelector('.top-actions');
    if (!topActions || document.getElementById('atomThemePillbar')) return;

    const bar = document.createElement('div');
    bar.id = 'atomThemePillbar';
    bar.className = 'atom-theme-pillbar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '主题配色切换');
    bar.innerHTML =
      `<div class="atom-theme-slider" id="atomThemeSlider" aria-hidden="true"></div>` +
      ORDER.map(id => {
        const th = THEMES[id];
        return `<button type="button" class="atom-theme-btn" data-theme-id="${id}" title="切换至 ${th.fullName}"><span class="atom-theme-swatch ${th.swatchClass}"></span><span class="atom-theme-label">${th.label}</span></button>`;
      }).join('') +
      `<button type="button" class="atom-auto-btn" id="atomAutoSwitchBtn">18:30自动</button>`;

    bar.addEventListener('click', e => {
      const tBtn = e.target.closest('.atom-theme-btn');
      if (tBtn) {
        setThemeManual(tBtn.dataset.themeId);
        return;
      }
      if (e.target.closest('.atom-auto-btn')) {
        toggleAutoMode();
      }
    });

    const authMount = document.getElementById('topbarAuthMount');
    if (authMount && authMount.nextSibling) {
      topActions.insertBefore(bar, authMount.nextSibling);
    } else {
      topActions.prepend(bar);
    }
    window.addEventListener('resize', moveThemeSlider);
  }

  // -------------------------------------------------------------------------
  // 2. 首页 1:1 纯净插画小组件 + 生活指数进度条联动
  // -------------------------------------------------------------------------
  function enhanceHeroCoverCard() {
    const hero = document.getElementById('heroArtCard') || document.querySelector('#view-dashboard .hero-card');
    if (!hero || hero.dataset.iosCoverReady === '1') return;
    hero.dataset.iosCoverReady = '1';

    const artStack = document.createElement('div');
    artStack.className = 'hero-art-stack';
    artStack.setAttribute('aria-hidden', 'true');
    artStack.innerHTML = ART_LAYERS.map(layer =>
      `<img class="hero-art-img" data-art-key="${layer.artKey}" src="${layer.img}" alt="${layer.alt}" loading="eager" decoding="async">`
    ).join('');

    const dots = document.createElement('div');
    dots.className = 'hero-cover-dots-float';
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', '切换封面配色');
    dots.innerHTML = ORDER.map(id =>
      `<button type="button" class="hero-dot-btn ${THEMES[id].swatchClass}" data-theme-id="${id}" title="${THEMES[id].fullName}"></button>`
    ).join('');

    hero.appendChild(artStack);
    hero.appendChild(dots);

    hero.addEventListener('click', e => {
      const dot = e.target.closest('.hero-dot-btn');
      if (dot) {
        e.stopPropagation();
        setThemeManual(dot.dataset.themeId);
        return;
      }
      cycleTheme();
    });
  }

  function bindLifeScoreBarSync() {
    const scoreEl = document.getElementById('lifeScore');
    const barEl = document.getElementById('lifeScoreBar');
    if (!scoreEl || !barEl) return;

    const update = () => {
      const n = Math.max(0, Math.min(100, parseInt(scoreEl.textContent, 10) || 0));
      barEl.style.width = `${n}%`;
    };
    update();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(update).observe(scoreEl, { childList: true, characterData: true, subtree: true });
    }
  }

  // -------------------------------------------------------------------------
  // 3. 果冻 Q 弹打卡反馈与克制微粒子火花
  // -------------------------------------------------------------------------
  function spawnMicroSparks(cx, cy) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const th = THEMES[currentTheme] || THEMES.kitty;
    const primaryColor = th.sparkColor || '#4a7ec7';
    const altColor = th.sparkAltColor || primaryColor;
    for (let i = 0; i < 6; i++) {
      const sp = document.createElement('div');
      sp.className = 'atom-spark';
      sp.style.background = i % 2 === 1 ? altColor : primaryColor;
      sp.style.left = `${cx}px`;
      sp.style.top = `${cy}px`;
      document.body.appendChild(sp);

      const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.45;
      const speed = 2.0 + Math.random() * 2.1;
      let vx = Math.cos(angle) * speed;
      let vy = Math.sin(angle) * speed - 1.2;
      let x = 0, y = 0, op = 0.92;

      function tick() {
        vy += 0.2;
        x += vx;
        y += vy;
        op -= 0.042;
        if (op <= 0) { sp.remove(); return; }
        sp.style.transform = `translate(${x}px, ${y}px) scale(${op})`;
        sp.style.opacity = String(op);
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }
  }

  function bindTactileMotion() {
    document.addEventListener('click', e => {
      const checkBtn = e.target.closest('.check-btn, .habit-check');
      if (checkBtn) {
        const wasChecked = checkBtn.classList.contains('checked');
        checkBtn.classList.remove('atom-jelly-pop');
        void checkBtn.offsetWidth;
        checkBtn.classList.add('atom-jelly-pop');
        if (!wasChecked && e.clientX > 0 && e.clientY > 0) {
          spawnMicroSparks(e.clientX, e.clientY);
        }
      }
    }, true);
  }

  // -------------------------------------------------------------------------
  // 4. 全宽主画布 + Q 弹侧滑录入抽屉
  // -------------------------------------------------------------------------
  let drawerBackdrop = null;
  let activeDrawer = null;
  const drawerByView = {};

  function ensureDrawerBackdrop() {
    if (drawerBackdrop) return drawerBackdrop;
    drawerBackdrop = document.createElement('div');
    drawerBackdrop.className = 'atom-drawer-backdrop';
    drawerBackdrop.addEventListener('click', closeDrawer);
    document.body.appendChild(drawerBackdrop);
    return drawerBackdrop;
  }

  function openDrawer(viewId) {
    const view = document.getElementById(viewId);
    const drawer = drawerByView[viewId] || (view && view.querySelector('.atom-form-drawer'));
    if (!drawer) return;
    if (activeDrawer === drawer && drawer.classList.contains('open')) return;
    closeDrawer();
    ensureDrawerBackdrop().classList.add('open');
    if (drawer.parentElement !== document.body) {
      document.body.appendChild(drawer);
      void drawer.offsetHeight;
    }
    drawer.scrollTop = 0;
    drawer.classList.add('open');
    document.documentElement.classList.add('atom-drawer-open');
    activeDrawer = drawer;
    drawer.querySelectorAll('textarea').forEach(resizeTextareaEl);
    const firstInput = drawer.querySelector('input:not([type="hidden"]):not([type="checkbox"]), select');
    if (firstInput) setTimeout(() => { try { firstInput.focus({ preventScroll: true }); } catch {} }, 220);
  }

  function closeDrawer() {
    if (activeDrawer) {
      activeDrawer.classList.remove('open');
      activeDrawer = null;
    }
    if (drawerBackdrop) drawerBackdrop.classList.remove('open');
    document.documentElement.classList.remove('atom-drawer-open');
  }

  function setupFinanceDrawerInPlace() {
    const wb = document.getElementById('financeWorkbench');
    if (!wb) return;

    const attach = () => {
      const drawerEl = wb.querySelector('.finance-entry-panel');
      const mainEl = wb.querySelector('.finance-main');
      if (!drawerEl || !mainEl || drawerEl.dataset.drawerReady === '1') return;
      if (drawerByView['view-money'] && drawerByView['view-money'] !== drawerEl && document.body.contains(drawerByView['view-money'])) {
        drawerByView['view-money'].remove();
      }

      drawerEl.dataset.drawerReady = '1';
      drawerEl.classList.add('atom-form-drawer');
      drawerByView['view-money'] = drawerEl;
      ensureDrawerBackdrop();
      if (drawerEl.parentElement !== document.body) {
        document.body.appendChild(drawerEl);
      }

      if (!drawerEl.querySelector('.atom-drawer-close-btn')) {
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'atom-drawer-close-btn';
        closeBtn.setAttribute('aria-label', '收起记账抽屉');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', closeDrawer);
        drawerEl.prepend(closeBtn);
      }

      if (!wb.querySelector('.atom-view-actionbar')) {
        const bar = document.createElement('div');
        bar.className = 'atom-view-actionbar';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'atom-drawer-trigger';
        trigger.textContent = '＋ 记一笔收支';
        trigger.addEventListener('click', () => openDrawer('view-money'));
        const hint = document.createElement('span');
        hint.className = 'mini-note';
        hint.textContent = '全宽收支视野 · 点此展开记账卡片';
        bar.appendChild(trigger);
        bar.appendChild(hint);
        wb.prepend(bar);
      }

      drawerEl.querySelectorAll('form').forEach(form => {
        form.addEventListener('submit', () => setTimeout(closeDrawer, 160));
      });
    };

    attach();
    if (typeof MutationObserver === 'function' && !wb.dataset.drawerObserved) {
      wb.dataset.drawerObserved = '1';
      new MutationObserver(attach).observe(wb, { childList: true });
    }
  }

  function resizeTextareaEl(el) {
    if (!el || el.tagName !== 'TEXTAREA') return;
    el.style.height = 'auto';
    const next = Math.min(Math.max(el.scrollHeight, 56), 240);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 240 ? 'auto' : 'hidden';
  }

  function setupAutoGrowTextareas() {
    document.querySelectorAll('textarea').forEach(resizeTextareaEl);
    if (!document.body.dataset.autoGrowBound) {
      document.body.dataset.autoGrowBound = '1';
      document.addEventListener('input', e => {
        if (e.target && e.target.tagName === 'TEXTAREA') resizeTextareaEl(e.target);
      });
      document.addEventListener('focusin', e => {
        if (e.target && e.target.tagName === 'TEXTAREA') resizeTextareaEl(e.target);
      });
    }
    if (!document.body.dataset.noteToggleBound) {
      document.body.dataset.noteToggleBound = '1';
      document.addEventListener('click', e => {
        const noteToggle = e.target.closest('[data-note-toggle="1"]');
        if (!noteToggle) return;
        e.stopPropagation();
        noteToggle.classList.toggle('is-expanded');
      });
      document.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const noteToggle = e.target.closest('[data-note-toggle="1"]');
        if (!noteToggle) return;
        e.preventDefault();
        e.stopPropagation();
        noteToggle.classList.toggle('is-expanded');
      });
    }
  }

  function setupFormDrawers() {
    const configs = [
      { viewId: 'view-planner', selector: '.module-layout > .form-panel', btnLabel: '＋ 新建日程 / 纪念日', hint: '全宽日历视野 · 点此展开录入抽屉' },
      { viewId: 'view-fitness', selector: '.module-layout > .sticky-stack', btnLabel: '＋ 记录体重与热量', hint: '全宽吃练视图 · 支持拍照识算卡路里' },
      { viewId: 'view-home', selector: '.module-layout > .form-panel', btnLabel: '＋ 添加待买物品', hint: '全宽清单视图' },
      { viewId: 'view-media', selector: '.module-layout > .form-panel', btnLabel: '＋ 记下一部作品', hint: '全宽书影音封面墙' }
    ];

    configs.forEach(cfg => {
      const view = document.getElementById(cfg.viewId);
      if (!view) return;
      const drawerEl = view.querySelector(cfg.selector);
      const mainEl = view.querySelector('.module-main');
      if (!drawerEl || !mainEl || drawerEl.dataset.drawerReady === '1') return;

      drawerEl.dataset.drawerReady = '1';
      drawerEl.classList.add('atom-form-drawer');
      drawerByView[cfg.viewId] = drawerEl;
      ensureDrawerBackdrop();
      document.body.appendChild(drawerEl);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'atom-drawer-close-btn';
      closeBtn.setAttribute('aria-label', '收起录入抽屉');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', closeDrawer);
      drawerEl.prepend(closeBtn);

      const bar = document.createElement('div');
      bar.className = 'atom-view-actionbar';
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'atom-drawer-trigger';
      trigger.textContent = cfg.btnLabel;
      trigger.addEventListener('click', () => openDrawer(cfg.viewId));

      const hint = document.createElement('span');
      hint.className = 'mini-note';
      hint.textContent = cfg.hint;

      bar.appendChild(trigger);
      bar.appendChild(hint);
      mainEl.prepend(bar);

      drawerEl.querySelectorAll('form').forEach(form => {
        form.addEventListener('submit', () => setTimeout(closeDrawer, 160));
      });
    });

    setupFinanceDrawerInPlace();
    setupAutoGrowTextareas();

    document.addEventListener('click', e => {
      const quickBtn = e.target.closest('[data-quick]');
      if (quickBtn) {
        const q = quickBtn.dataset.quick;
        if (q === 'money' || q === 'planner' || q === 'fitness' || q === 'home') {
          setTimeout(() => openDrawer(`view-${q}`), 110);
        }
        return;
      }
      if (e.target.closest('[data-action="edit-fitness"]')) {
        setTimeout(() => openDrawer('view-fitness'), 60);
      } else if (e.target.closest('[data-action="edit-anniv"]')) {
        setTimeout(() => openDrawer('view-planner'), 60);
      } else if (e.target.closest('[data-finance="edit"]')) {
        setTimeout(() => openDrawer('view-money'), 60);
      } else if (e.target.closest('#fitnessCancelEditBtn') || e.target.closest('#annivCancelEditBtn')) {
        closeDrawer();
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        closeDrawer();
        closeMoreSheet();
      }
    });
  }

  // -------------------------------------------------------------------------
  // 5. 减脂健身页：液态弹簧 3 分段聚焦视图
  // -------------------------------------------------------------------------
  function setupFitnessTabs() {
    const view = document.getElementById('view-fitness');
    if (!view || document.getElementById('atomFitnessTabs')) return;
    const main = view.querySelector('.module-main');
    if (!main) return;

    const metricRow = main.querySelector('.metric-row');
    const targetProgress = main.querySelector('.target-progress');
    const energyPanel = document.getElementById('energyBalancePanel');
    const dualCols = main.querySelector('.fitness-dual-columns');
    const weightChartPanel = document.getElementById('weightChart')?.closest('.panel');
    const workoutDockPanel = document.getElementById('fitnessWorkoutDockPanel');
    const fitnessListPanel = document.getElementById('fitnessList')?.closest('.panel');

    if (!metricRow || !energyPanel) return;

    const tabsWrap = document.createElement('div');
    tabsWrap.id = 'atomFitnessTabs';
    tabsWrap.className = 'atom-fitness-tabs';
    tabsWrap.setAttribute('role', 'tablist');
    tabsWrap.innerHTML = `
      <div class="atom-fitness-tab-thumb" id="atomFitThumb"></div>
      <button type="button" class="atom-fitness-tab active" data-fit-tab="daily">🥗 今日吃练</button>
      <button type="button" class="atom-fitness-tab" data-fit-tab="trend">📈 体重趋势</button>
      <button type="button" class="atom-fitness-tab" data-fit-tab="plan">⚡ 90分钟排程</button>
    `;

    metricRow.insertAdjacentElement('afterend', tabsWrap);

    const panes = {
      daily: [targetProgress, energyPanel, dualCols].filter(Boolean),
      trend: [weightChartPanel, fitnessListPanel].filter(Boolean),
      plan: [workoutDockPanel].filter(Boolean)
    };

    const thumb = document.getElementById('atomFitThumb');
    const btns = [...tabsWrap.querySelectorAll('.atom-fitness-tab')];

    function moveThumb(btn) {
      if (!thumb || !btn || !btn.offsetWidth) return;
      thumb.style.width = `${btn.offsetWidth}px`;
      thumb.style.transform = `translateX(${btn.offsetLeft - 4}px)`;
    }

    function activateTab(tabKey) {
      btns.forEach(b => b.classList.toggle('active', b.dataset.fitTab === tabKey));
      Object.entries(panes).forEach(([k, els]) => {
        els.forEach(el => el.classList.toggle('atom-fit-pane-hidden', k !== tabKey));
      });
      const activeBtn = btns.find(b => b.dataset.fitTab === tabKey);
      requestAnimationFrame(() => moveThumb(activeBtn));
    }

    tabsWrap.addEventListener('click', e => {
      const btn = e.target.closest('.atom-fitness-tab');
      if (btn) activateTab(btn.dataset.fitTab);
    });

    document.addEventListener('click', e => {
      const nav = e.target.closest('[data-nav="fitness"], [data-quick="fitness"]');
      if (nav) {
        setTimeout(() => moveThumb(btns.find(b => b.classList.contains('active'))), 60);
      }
    });
    window.addEventListener('resize', () => moveThumb(btns.find(b => b.classList.contains('active'))));

    activateTab('daily');
  }

  // -------------------------------------------------------------------------
  // 6. 手机端底栏优化（补齐「减脂」 + 弹出 iOS 玻璃「更多」面板）
  // -------------------------------------------------------------------------
  let moreBackdrop = null;
  let moreSheet = null;

  function closeMoreSheet() {
    if (moreBackdrop) moreBackdrop.classList.remove('open');
    if (moreSheet) moreSheet.classList.remove('open');
    const mb = document.getElementById('mobileMoreBtn');
    if (mb) mb.classList.remove('is-chain-open');
  }

  function openMoreSheet() {
    if (moreBackdrop) moreBackdrop.classList.add('open');
    if (moreSheet) moreSheet.classList.add('open');
    const mb = document.getElementById('mobileMoreBtn');
    if (mb) mb.classList.add('is-chain-open');
  }

  function upgradeMobileNav() {
    const nav = document.querySelector('.mobile-nav');
    if (!nav || nav.dataset.mobileUpgraded === '1') return;
    nav.dataset.mobileUpgraded = '1';

    nav.innerHTML = `
      <button class="active" data-nav="dashboard"><svg><use href="#i-home"/></svg><span>今天</span></button>
      <button data-nav="planner"><svg><use href="#i-calendar"/></svg><span>日程</span></button>
      <button data-nav="money"><svg><use href="#i-wallet"/></svg><span>记账</span></button>
      <button data-nav="fitness"><svg><use href="#i-fitness"/></svg><span>减脂</span></button>
      <button type="button" id="mobileMoreBtn"><span class="more-dots-placeholder" aria-hidden="true">×</span><span>更多</span></button>
    `;

    moreBackdrop = document.createElement('div');
    moreBackdrop.className = 'atom-more-backdrop';
    moreBackdrop.addEventListener('click', closeMoreSheet);

    moreSheet = document.createElement('div');
    moreSheet.className = 'atom-more-sheet atom-chain-dock';
    // 4 颗真实珠点：收起时精准落在「更多」按钮里的 2×2 四个小点上；展开时像鞭子一样甩飞到弧线目标位置
    const chainItems = [
      { nav: 'habits', ico: '🌱', label: '习惯健康', cy: 196, dx: -5, dy: 5, delay: 0 },
      { nav: 'home', ico: '🛒', label: '待买清单', cy: 140, dx: 5, dy: 5, delay: 45 },
      { nav: 'media', ico: '🎬', label: '书影音', cy: 84, dx: -5, dy: -5, delay: 90 },
      { nav: 'archive', ico: '🗂️', label: '时光档案', cy: 30, dx: 5, dy: -5, delay: 135 }
    ];
    moreSheet.innerHTML = `
      <div class="atom-chain-rail">
        <svg class="atom-chain-svg" viewBox="0 0 240 238" aria-hidden="true">
          <path class="atom-chain-path" d="M 212,262 L 212,30" />
        </svg>
        ${chainItems.map((item, idx) => `
          <div class="atom-chain-item" data-chain-idx="${idx}" data-dx="${item.dx}" data-dy="${item.dy}" style="--cx:212px;--cy:${item.cy}px;--dot-x:${212 + item.dx}px;--dot-y:${262 + item.dy}px;--chain-delay:${item.delay}ms">
            <button type="button" class="atom-chain-pill" data-more-nav="${item.nav}">
              <span class="ico">${item.ico}</span>
              <span>${item.label}</span>
            </button>
            <span class="atom-chain-bead" aria-hidden="true"></span>
          </div>
        `).join('')}
      </div>
    `;

    document.body.appendChild(moreBackdrop);
    document.body.appendChild(moreSheet);

    // 实时校准 4 颗圆点与垂直直线在收起/展开态下的精确坐标，确保 4 颗点 100% 严丝合缝串在直线上
    const syncOriginDots = () => {
      const ph = document.querySelector('#mobileMoreBtn .more-dots-placeholder');
      const dockRect = moreSheet.getBoundingClientRect();
      if (!ph || !dockRect.width) return;
      const phRect = ph.getBoundingClientRect();
      const ox = (phRect.left + phRect.width / 2) - dockRect.left;
      const oy = (phRect.top + phRect.height / 2) - dockRect.top;
      moreSheet.querySelectorAll('.atom-chain-item').forEach(el => {
        const dx = Number(el.dataset.dx || 0);
        const dy = Number(el.dataset.dy || 0);
        el.style.setProperty('--cx', `${ox.toFixed(1)}px`);
        el.style.setProperty('--dot-x', `${(ox + dx).toFixed(1)}px`);
        el.style.setProperty('--dot-y', `${(oy + dy).toFixed(1)}px`);
      });
      const path = moreSheet.querySelector('.atom-chain-path');
      if (path) {
        path.setAttribute('d', `M ${ox.toFixed(1)},${oy.toFixed(1)} L ${ox.toFixed(1)},30`);
        path.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
      }
    };
    requestAnimationFrame(syncOriginDots);
    window.addEventListener('resize', syncOriginDots);

    const moreBtn = document.getElementById('mobileMoreBtn');
    moreBtn.addEventListener('click', () => {
      if (moreSheet.classList.contains('open')) closeMoreSheet();
      else openMoreSheet();
    });

    // 支持按住「更多」按钮直直往上拉出链条并滑选页面
    let pullingChain = false;
    let pullStartY = 0;
    let pullMoved = false;
    let hoveredChainItem = null;

    const hitChainItem = (x, y) => {
      const items = Array.from(moreSheet.querySelectorAll('.atom-chain-item'));
      let found = null;
      for (const it of items) {
        const r = it.getBoundingClientRect();
        if (y >= r.top - 6 && y <= r.bottom + 6 && x >= r.left - 24 && x <= r.right + 20) {
          found = it;
          break;
        }
      }
      items.forEach(it => it.classList.toggle('is-hovered', it === found));
      hoveredChainItem = found;
    };

    moreBtn.addEventListener('touchstart', e => {
      if (!e.touches[0]) return;
      pullingChain = true;
      pullMoved = false;
      pullStartY = e.touches[0].clientY;
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!pullingChain || !e.touches[0]) return;
      const t = e.touches[0];
      if (!pullMoved && pullStartY - t.clientY > 14) {
        pullMoved = true;
        openMoreSheet();
      }
      if (pullMoved) {
        hitChainItem(t.clientX, t.clientY);
      }
    }, { passive: true });
    document.addEventListener('touchend', () => {
      if (!pullingChain) return;
      pullingChain = false;
      if (pullMoved && hoveredChainItem) {
        const pill = hoveredChainItem.querySelector('[data-more-nav]');
        hoveredChainItem.classList.remove('is-hovered');
        hoveredChainItem = null;
        if (pill) pill.click();
      } else {
        moreSheet.querySelectorAll('.atom-chain-item.is-hovered').forEach(it => it.classList.remove('is-hovered'));
        hoveredChainItem = null;
      }
    });

    moreSheet.addEventListener('click', e => {
      const navTile = e.target.closest('[data-more-nav]');
      if (navTile) {
        const target = navTile.dataset.moreNav;
        const sideBtn = document.querySelector(`.sidebar [data-nav="${target}"]`);
        if (sideBtn) sideBtn.click();
        closeMoreSheet();
        return;
      }
    });
  }

  function dockLanguageSwitchInSidebar() {
    const lang = document.querySelector('.lang-switch');
    const sidebar = document.querySelector('.sidebar');
    const footer = document.getElementById('sidebarAuthMount');
    if (lang && sidebar && lang.parentElement !== sidebar) {
      if (footer) sidebar.insertBefore(lang, footer);
      else sidebar.appendChild(lang);
    }
  }

  function startAutoScheduleWatcher() {
    setInterval(() => {
      if (currentMode !== 'auto') return;
      const expected = resolveScheduledTheme(new Date(), currentPair);
      if (expected !== currentTheme) {
        applyTheme(expected, {
          mode: 'auto',
          notify: true,
          notifyText: THEMES[expected].isDark
            ? `🌌 已到 18:30，自动切换为「${THEMES[expected].fullName}」`
            : `☀️ 早安，已自动切换为「${THEMES[expected].fullName}」`
        });
      }
    }, 30 * 1000);
  }

  function setupPlannerWorkoutFan() {
    const dock = document.querySelector('#view-planner .planner-workout-dock');
    const head = dock && dock.querySelector('.planner-dock-head');
    if (!dock || !head || dock.dataset.fanReady === '1') return;
    dock.dataset.fanReady = '1';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'atom-fan-trigger';
    btn.id = 'atomPlannerFanBtn';
    btn.innerHTML = '<span>＋ 扇形选运动</span>';
    head.appendChild(btn);

    const backdrop = document.createElement('div');
    backdrop.className = 'atom-fan-backdrop';
    const stage = document.createElement('div');
    stage.className = 'atom-fan-stage';
    stage.innerHTML = '<button type="button" class="atom-fan-hub" aria-label="收起">×</button><div class="atom-fan-caption">轻点直接排入，或按住花瓣拖到日历任意一天</div>';
    document.body.appendChild(backdrop);
    document.body.appendChild(stage);

    const captionEl = stage.querySelector('.atom-fan-caption');
    const defaultCaption = '轻点直接排入，或按住花瓣拖到日历任意一天';

    const clearDropHighlights = () => {
      document.querySelectorAll('.cal-cell.is-drop-target').forEach(c => c.classList.remove('is-drop-target'));
    };

    const closeFan = () => {
      backdrop.classList.remove('open', 'dragging');
      stage.classList.remove('open', 'dragging');
      clearDropHighlights();
      if (captionEl) captionEl.textContent = defaultCaption;
    };

    const findCalCellAt = (x, y) => {
      const els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
      for (const el of els) {
        const cell = el.closest && el.closest('.cal-cell[data-date]');
        if (cell) return cell;
      }
      return null;
    };

    const openFan = () => {
      stage.querySelectorAll('.atom-fan-petal').forEach(el => el.remove());
      const chips = Array.from(document.querySelectorAll('#plannerWorkoutSliderRow .planner-workout-chip'));
      const total = chips.length;
      if (!total) return;

      // 6 片花瓣按对称折扇弧线排布，保证 390px 竖屏与电脑端均零重叠
      const slots = total <= 6 ? [
        { tx: -98, ty: -56 },
        { tx: -106, ty: -128 },
        { tx: -76, ty: -198 },
        { tx: 76, ty: -198 },
        { tx: 106, ty: -128 },
        { tx: 98, ty: -56 }
      ] : null;

      chips.forEach((chip, i) => {
        let tx, ty;
        if (slots && slots[i]) {
          tx = slots[i].tx;
          ty = slots[i].ty;
        } else {
          const radius = Math.min(168, Math.max(132, window.innerWidth * 0.4));
          const angleDeg = total === 1 ? -90 : -162 + (144 * i) / (total - 1);
          const rad = (angleDeg * Math.PI) / 180;
          tx = Math.round(Math.cos(rad) * radius);
          ty = Math.round(Math.sin(rad) * radius * 1.15);
        }

        const spans = chip.querySelectorAll('span');
        const icon = spans[0] ? spans[0].textContent.trim() : '⚡';
        const label = spans[1] ? spans[1].textContent.trim() : '运动';
        const workoutId = chip.dataset.workoutId || '';

        const petal = document.createElement('button');
        petal.type = 'button';
        petal.className = 'atom-fan-petal';
        petal.style.setProperty('--tx', `${tx}px`);
        petal.style.setProperty('--ty', `${ty}px`);
        petal.style.setProperty('--fan-delay', `${i * 36}ms`);
        petal.innerHTML = `<span>${icon}</span><span>${label}</span><small>+90m</small>`;

        // 统一支持手机触控 & 电脑鼠标：轻点直接排入，按住拖到日历任意一天格子松手即排入该天！
        let dragState = null;
        const beginPetalDrag = (x, y) => {
          dragState = { startX: x, startY: y, dragging: false, ghost: null, targetCell: null };
        };
        const movePetalDrag = (x, y) => {
          if (!dragState) return;
          const dist = Math.hypot(x - dragState.startX, y - dragState.startY);
          if (!dragState.dragging && dist >= 9) {
            dragState.dragging = true;
            backdrop.classList.add('dragging');
            stage.classList.add('dragging');
            const ghost = document.createElement('div');
            ghost.className = 'atom-fan-drag-ghost';
            ghost.innerHTML = `<span>${icon}</span><span>${label} · 90m</span>`;
            document.body.appendChild(ghost);
            dragState.ghost = ghost;
          }
          if (dragState.dragging && dragState.ghost) {
            dragState.ghost.style.left = `${x}px`;
            dragState.ghost.style.top = `${y}px`;
            const cell = findCalCellAt(x, y);
            clearDropHighlights();
            dragState.targetCell = cell;
            if (cell) {
              cell.classList.add('is-drop-target');
              if (captionEl) captionEl.textContent = `松手排入 ${cell.dataset.date}`;
            } else if (captionEl) {
              captionEl.textContent = '拖到任意日历格子上松手';
            }
          }
        };
        const endPetalDrag = (x, y) => {
          if (!dragState) return;
          const stateSnap = dragState;
          dragState = null;
          if (stateSnap.ghost) stateSnap.ghost.remove();
          if (stateSnap.dragging) {
            const cell = stateSnap.targetCell || findCalCellAt(x, y);
            if (cell && cell.dataset.date && workoutId && typeof window.scheduleWorkoutToDay === 'function') {
              window.scheduleWorkoutToDay(workoutId, cell.dataset.date);
              spawnMicroSparks(x, y);
            }
            closeFan();
            return;
          }
          // 轻点（未拖动）
          spawnMicroSparks(x, y);
          chip.click();
          closeFan();
        };

        petal.addEventListener('mousedown', e => {
          if (e.button !== 0) return;
          e.preventDefault();
          beginPetalDrag(e.clientX, e.clientY);
          const onMove = ev => movePetalDrag(ev.clientX, ev.clientY);
          const onUp = ev => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            endPetalDrag(ev.clientX, ev.clientY);
          };
          document.addEventListener('mousemove', onMove);
          document.addEventListener('mouseup', onUp);
        });

        petal.addEventListener('touchstart', e => {
          if (!e.touches[0]) return;
          e.stopPropagation();
          beginPetalDrag(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true });
        petal.addEventListener('touchmove', e => {
          if (!dragState || !e.touches[0]) return;
          if (e.cancelable) e.preventDefault();
          movePetalDrag(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
        petal.addEventListener('touchend', e => {
          if (!dragState) return;
          const t = (e.changedTouches && e.changedTouches[0]) || { clientX: dragState.startX, clientY: dragState.startY };
          endPetalDrag(t.clientX, t.clientY);
        });

        stage.appendChild(petal);
      });

      backdrop.classList.add('open');
      requestAnimationFrame(() => stage.classList.add('open'));
    };

    btn.addEventListener('click', openFan);
    backdrop.addEventListener('click', closeFan);
    stage.querySelector('.atom-fan-hub').addEventListener('click', closeFan);

    // 支持手指/鼠标按住扇形滑选：从按钮或中心圆钮按住划向花瓣，划过放大高亮，松手直接排入
    let swipingFan = false;
    let hoveredPetal = null;
    const hitPetal = (x, y) => {
      const petals = Array.from(stage.querySelectorAll('.atom-fan-petal'));
      let found = null;
      for (const p of petals) {
        const r = p.getBoundingClientRect();
        if (x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14) {
          found = p;
          break;
        }
      }
      petals.forEach(p => p.classList.toggle('is-hovered', p === found));
      hoveredPetal = found;
    };

    const startFanSwipe = (x, y) => {
      swipingFan = true;
      if (!stage.classList.contains('open')) openFan();
      hitPetal(x, y);
    };
    const moveFanSwipe = (x, y) => {
      if (!swipingFan) return;
      hitPetal(x, y);
    };
    const endFanSwipe = () => {
      if (!swipingFan) return;
      swipingFan = false;
      if (hoveredPetal) {
        const target = hoveredPetal;
        hoveredPetal = null;
        target.classList.remove('is-hovered');
        target.click();
      }
    };

    btn.addEventListener('touchstart', e => {
      if (e.touches[0]) startFanSwipe(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (swipingFan && e.touches[0]) moveFanSwipe(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    document.addEventListener('touchend', endFanSwipe);

    stage.querySelector('.atom-fan-hub').addEventListener('mousedown', e => startFanSwipe(e.clientX, e.clientY));
    document.addEventListener('mousemove', e => {
      if (swipingFan) moveFanSwipe(e.clientX, e.clientY);
    });
    document.addEventListener('mouseup', endFanSwipe);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeFan();
    });
  }

  function setupMobileBriefToggle() {
    const card = document.getElementById('dashboardAiBriefCard');
    if (!card || card.dataset.mobileToggleBound) return;
    card.dataset.mobileToggleBound = '1';
    const head = card.querySelector('.panel-head');
    if (!head) return;
    head.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      if (window.innerWidth <= 860) {
        card.classList.toggle('is-expanded');
      }
    });
  }

  function init() {
    applyTheme(currentTheme, { mode: currentMode, notify: false });
    dockLanguageSwitchInSidebar();
    mountTopbarThemeSwitcher();
    enhanceHeroCoverCard();
    bindLifeScoreBarSync();
    bindTactileMotion();
    setupFormDrawers();
    setupFitnessTabs();
    upgradeMobileNav();
    setupMobileBriefToggle();
    setupPlannerWorkoutFan();
    syncThemeUI();
    setTimeout(moveThemeSlider, 80);
    startAutoScheduleWatcher();
  }

  window.AtomThemeStudio = {
    THEMES,
    isEveningSchedule,
    resolveScheduledTheme,
    setTheme: setThemeManual,
    setAutoMode: () => {
      const t = resolveScheduledTheme();
      applyTheme(t, { mode: 'auto', notify: false });
    },
    toggleAutoMode,
    cycleTheme,
    openDrawer,
    closeDrawer,
    resizeTextarea: resizeTextareaEl,
    getState: () => ({ mode: currentMode, theme: currentTheme })
  };
  window.AtomTheme = window.AtomThemeStudio;

  document.documentElement.setAttribute('data-atom-theme', currentTheme);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
