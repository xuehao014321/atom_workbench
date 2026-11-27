(function () {
  'use strict';

  const STORAGE_MODE_KEY = 'atom_theme_mode'; // 'auto' | 'manual'
  const STORAGE_ID_KEY = 'atom_theme_id';     // 'kitty' | 'silver' | 'midnight'
  const ORDER = ['kitty', 'silver', 'midnight'];

  const THEMES = {
    kitty: {
      id: 'kitty',
      label: '晴空',
      fullName: '☀️ 晴空 Kitty',
      img: '/assets/theme-kitty.webp',
      themeColor: '#eef5fc',
      swatchClass: 'swatch-kitty'
    },
    silver: {
      id: 'silver',
      label: '银星',
      fullName: '🌑 银星专注',
      img: '/assets/theme-silver.webp',
      themeColor: '#f2f3f7',
      swatchClass: 'swatch-silver'
    },
    midnight: {
      id: 'midnight',
      label: '午夜',
      fullName: '🌌 午夜星环',
      img: '/assets/theme-midnight.webp',
      themeColor: '#080d1c',
      swatchClass: 'swatch-midnight'
    }
  };

  // 晚上 18:30 至次日 06:29 自动切入「午夜星环」，06:30–18:29 默认「晴空 Kitty」
  function isEveningSchedule(date = new Date()) {
    const mins = date.getHours() * 60 + date.getMinutes();
    return mins >= (18 * 60 + 30) || mins < (6 * 60 + 30);
  }

  function resolveScheduledTheme(date = new Date()) {
    return isEveningSchedule(date) ? 'midnight' : 'kitty';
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

  let currentMode = getSavedMode();
  let currentTheme = currentMode === 'auto' ? resolveScheduledTheme() : getSavedThemeId();

  function applyTheme(themeId, opts = {}) {
    if (!THEMES[themeId]) themeId = 'kitty';
    const prevTheme = currentTheme;
    currentTheme = themeId;
    if (opts.mode) currentMode = opts.mode;

    try {
      localStorage.setItem(STORAGE_MODE_KEY, currentMode);
      localStorage.setItem(STORAGE_ID_KEY, currentTheme);
    } catch {}

    document.documentElement.style.removeProperty('--plum');
    document.documentElement.style.removeProperty('--plum-soft');
    document.documentElement.setAttribute('data-atom-theme', currentTheme);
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
      const target = resolveScheduledTheme();
      applyTheme(target, {
        mode: 'auto',
        notify: true,
        notifyText: `已开启 18:30 自动切换 · 当前 ${THEMES[target].fullName}`
      });
    }
  }

  function cycleTheme() {
    const idx = ORDER.indexOf(currentTheme);
    const next = ORDER[(idx + 1) % ORDER.length];
    setThemeManual(next);
  }

  function syncThemeUI() {
    document.querySelectorAll('.atom-theme-btn[data-theme-id]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.themeId === currentTheme);
    });
    document.querySelectorAll('.atom-auto-btn').forEach(btn => {
      btn.classList.toggle('active', currentMode === 'auto');
      btn.title = currentMode === 'auto'
        ? '已开启自动切换：06:30 晴空 Kitty / 18:30 午夜星环'
        : '点击恢复 18:30 自动切换';
    });
    document.querySelectorAll('.hero-art-img').forEach(img => {
      img.classList.toggle('active', img.dataset.themeId === currentTheme);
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
  }

  // -------------------------------------------------------------------------
  // 1. 顶栏注入三态 iOS 主题切换胶囊
  // -------------------------------------------------------------------------
  function mountTopbarThemeSwitcher() {
    const topActions = document.querySelector('.top-actions');
    if (!topActions || document.getElementById('atomThemePillbar')) return;

    const bar = document.createElement('div');
    bar.id = 'atomThemePillbar';
    bar.className = 'atom-theme-pillbar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '主题配色切换');
    bar.innerHTML = ORDER.map(id => {
      const th = THEMES[id];
      return `<button type="button" class="atom-theme-btn" data-theme-id="${id}" title="切换至 ${th.fullName}"><span class="atom-theme-swatch ${th.swatchClass}"></span><span class="atom-theme-label">${th.label}</span></button>`;
    }).join('') + `<button type="button" class="atom-auto-btn" id="atomAutoSwitchBtn">18:30自动</button>`;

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
  }

  // -------------------------------------------------------------------------
  // 2. 首页 Hero 升级为三图 iOS 景深封面小组件
  // -------------------------------------------------------------------------
  function enhanceHeroCoverCard() {
    const hero = document.querySelector('#view-dashboard .hero-card');
    if (!hero || hero.dataset.iosCoverReady === '1') return;
    hero.dataset.iosCoverReady = '1';

    const artStack = document.createElement('div');
    artStack.className = 'hero-art-stack';
    artStack.setAttribute('aria-hidden', 'true');
    artStack.innerHTML = ORDER.map(id =>
      `<img class="hero-art-img" data-theme-id="${id}" src="${THEMES[id].img}" alt="${THEMES[id].fullName}" loading="eager" decoding="async">`
    ).join('');

    const scrim = document.createElement('div');
    scrim.className = 'hero-art-scrim';
    scrim.setAttribute('aria-hidden', 'true');

    const topBar = document.createElement('div');
    topBar.className = 'hero-cover-top';
    topBar.innerHTML = `
      <span class="hero-mood-badge" id="heroMoodBadgeText">☀️ 晴空 Kitty</span>
      <div class="hero-cover-dots" role="group" aria-label="切换封面主题">
        <button type="button" class="hero-dot-btn swatch-kitty" data-theme-id="kitty" title="☀️ 晴空 Kitty"></button>
        <button type="button" class="hero-dot-btn swatch-silver" data-theme-id="silver" title="🌑 银星专注"></button>
        <button type="button" class="hero-dot-btn swatch-midnight" data-theme-id="midnight" title="🌌 午夜星环"></button>
      </div>
    `;

    hero.prepend(topBar);
    hero.prepend(scrim);
    hero.prepend(artStack);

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

  // -------------------------------------------------------------------------
  // 3. 全宽主画布 + Q 弹侧滑录入抽屉（日程、减脂、待买、书影音）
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

      // 顶部注入 "+ 新建" 操作栏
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

      // 表单提交后丝滑收起抽屉
      drawerEl.querySelectorAll('form').forEach(form => {
        form.addEventListener('submit', () => {
          setTimeout(closeDrawer, 160);
        });
      });
    });

    // 联动：点击首页快速开始、编辑体重、编辑纪念日时自动弹出对应抽屉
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
  // 4. 减脂健身页：液态弹簧 3 分段聚焦视图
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

    // 切换到减脂页时校准滑块宽度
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
  // 5. 手机端底栏优化（补齐「减脂」 + 弹出 iOS 玻璃「更多」面板）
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
      <div style="display:flex;gap:8px;margin-top:10px;">
        <button type="button" class="atom-theme-btn" data-theme-id="kitty" style="flex:1;justify-content:center;border:1px solid var(--atom-border);"><span class="atom-theme-swatch swatch-kitty"></span>晴空</button>
        <button type="button" class="atom-theme-btn" data-theme-id="silver" style="flex:1;justify-content:center;border:1px solid var(--atom-border);"><span class="atom-theme-swatch swatch-silver"></span>银星</button>
        <button type="button" class="atom-theme-btn" data-theme-id="midnight" style="flex:1;justify-content:center;border:1px solid var(--atom-border);"><span class="atom-theme-swatch swatch-midnight"></span>午夜</button>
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
      if (tBtn) {
        setThemeManual(tBtn.dataset.themeId);
        return;
      }
      if (e.target.closest('#mobileAutoBtn')) {
        toggleAutoMode();
        return;
      }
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

  // -------------------------------------------------------------------------
  // 6. 18:30 / 06:30 定时自动切换监听（每 30 秒检查一次）
  // -------------------------------------------------------------------------
  function startAutoScheduleWatcher() {
    setInterval(() => {
      if (currentMode !== 'auto') return;
      const expected = resolveScheduledTheme();
      if (expected !== currentTheme) {
        applyTheme(expected, {
          mode: 'auto',
          notify: true,
          notifyText: expected === 'midnight'
            ? '🌌 已到 18:30，自动切换为「午夜星环」'
            : '☀️ 早安，已自动切换为「晴空 Kitty」'
        });
      }
    }, 30 * 1000);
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

  function init() {
    applyTheme(currentTheme, { mode: currentMode, notify: false });
    dockLanguageSwitchInSidebar();
    mountTopbarThemeSwitcher();
    enhanceHeroCoverCard();
    setupFormDrawers();
    setupFitnessTabs();
    upgradeMobileNav();
    syncThemeUI();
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

  // 先设置属性避免首屏闪烁
  document.documentElement.setAttribute('data-atom-theme', currentTheme);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
