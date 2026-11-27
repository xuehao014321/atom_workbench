(function () {
  'use strict';

  const STORAGE_MODE_KEY = 'atom_theme_mode'; // 'auto' | 'manual'
  const STORAGE_ID_KEY = 'atom_theme_id';     // 'kitty' | 'silver' | 'silver-dark' | 'midnight' | 'midnight-blue'
  const STORAGE_PAIR_KEY = 'atom_theme_pair'; // 'kitty' (晴空↔星金) | 'silver' (银白↔银夜)
  const ORDER = ['kitty', 'silver', 'silver-dark', 'midnight', 'midnight-blue'];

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
    },
    'midnight-blue': {
      id: 'midnight-blue',
      label: '月蓝',
      fullName: '🌙 午夜月蓝',
      artKey: 'midnight',
      pair: 'kitty',
      isDark: true,
      img: '/assets/theme-midnight.webp',
      themeColor: '#0d1119',
      sparkColor: '#7aa2e3',
      swatchClass: 'swatch-midnight-blue'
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
    if (!view) return;
    const drawer = view.querySelector('.atom-form-drawer');
    if (!drawer) return;
    closeDrawer();
    ensureDrawerBackdrop().classList.add('open');
    drawer.classList.add('open');
    activeDrawer = drawer;
    const firstInput = drawer.querySelector('input:not([type="hidden"]):not([type="checkbox"]), select');
    if (firstInput) setTimeout(() => { try { firstInput.focus({ preventScroll: true }); } catch {} }, 220);
  }

  function closeDrawer() {
    if (activeDrawer) {
      activeDrawer.classList.remove('open');
      activeDrawer = null;
    }
    if (drawerBackdrop) drawerBackdrop.classList.remove('open');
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

    document.addEventListener('click', e => {
      const quickBtn = e.target.closest('[data-quick]');
      if (quickBtn) {
        const q = quickBtn.dataset.quick;
        if (q === 'planner' || q === 'fitness' || q === 'home') {
          setTimeout(() => openDrawer(`view-${q}`), 90);
        }
        return;
      }
      if (e.target.closest('[data-action="edit-fitness"]')) {
        setTimeout(() => openDrawer('view-fitness'), 60);
      } else if (e.target.closest('[data-action="edit-anniv"]')) {
        setTimeout(() => openDrawer('view-planner'), 60);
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
  }

  function openMoreSheet() {
    if (moreBackdrop) moreBackdrop.classList.add('open');
    if (moreSheet) moreSheet.classList.add('open');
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
      <button type="button" id="mobileMoreBtn"><svg><use href="#i-more"/></svg><span>更多</span></button>
    `;

    moreBackdrop = document.createElement('div');
    moreBackdrop.className = 'atom-more-backdrop';
    moreBackdrop.addEventListener('click', closeMoreSheet);

    moreSheet = document.createElement('div');
    moreSheet.className = 'atom-more-sheet';
    moreSheet.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <strong style="font-size:15px;">更多模块与配色</strong>
        <button type="button" class="atom-auto-btn" id="mobileAutoBtn" style="display:inline-flex;align-items:center;">18:30 自动切换</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-top:10px;">
        ${ORDER.map(id => `<button type="button" class="atom-theme-btn" data-theme-id="${id}" style="justify-content:center;padding:0 4px;font-size:11px;border:1px solid var(--atom-border);"><span class="atom-theme-swatch ${THEMES[id].swatchClass}"></span>${THEMES[id].label}</button>`).join('')}
      </div>
      <div class="atom-more-grid">
        <button type="button" class="atom-more-tile" data-more-nav="habits"><span class="ico">🌱</span><span>习惯健康</span></button>
        <button type="button" class="atom-more-tile" data-more-nav="home"><span class="ico">🛒</span><span>待买清单</span></button>
        <button type="button" class="atom-more-tile" data-more-nav="media"><span class="ico">🎬</span><span>书影音</span></button>
        <button type="button" class="atom-more-tile" data-more-nav="archive"><span class="ico">🗂️</span><span>时光档案</span></button>
        <button type="button" class="atom-more-tile" data-more-action="trash"><span class="ico">🗑️</span><span>回收站</span></button>
        <a class="atom-more-tile" href="/widget_preview.html"><span class="ico">📱</span><span>iOS 组件</span></a>
      </div>
    `;

    document.body.appendChild(moreBackdrop);
    document.body.appendChild(moreSheet);

    document.getElementById('mobileMoreBtn').addEventListener('click', () => {
      if (moreSheet.classList.contains('open')) closeMoreSheet();
      else openMoreSheet();
    });

    moreSheet.addEventListener('click', e => {
      const tBtn = e.target.closest('.atom-theme-btn[data-theme-id]');
      if (tBtn) { setThemeManual(tBtn.dataset.themeId); return; }
      if (e.target.closest('#mobileAutoBtn')) { toggleAutoMode(); return; }
      const navTile = e.target.closest('[data-more-nav]');
      if (navTile) {
        const target = navTile.dataset.moreNav;
        const sideBtn = document.querySelector(`.sidebar [data-nav="${target}"]`);
        if (sideBtn) sideBtn.click();
        closeMoreSheet();
        return;
      }
      if (e.target.closest('[data-more-action="trash"]')) {
        closeMoreSheet();
        if (typeof window.openTrashModal === 'function') window.openTrashModal();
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
    getState: () => ({ mode: currentMode, theme: currentTheme })
  };

  document.documentElement.setAttribute('data-atom-theme', currentTheme);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
