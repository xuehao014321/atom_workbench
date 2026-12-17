(function () {
  'use strict';

  const STORAGE_MODE_KEY = 'atom_theme_mode', STORAGE_ID_KEY = 'atom_theme_id', STORAGE_PAIR_KEY = 'atom_theme_pair';
  const ORDER = ['kitty', 'silver', 'silver-dark', 'midnight'];
  const THEMES = {
    kitty: { id: 'kitty', label: '晴空', fullName: '☀️ 云雾晴空', artKey: 'kitty', pair: 'kitty', isDark: false, themeColor: '#f5f7fa', sparkColor: '#4a7ec7', sparkAltColor: '#de5560', swatchClass: 'swatch-kitty' },
    silver: { id: 'silver', label: '银白', fullName: '⚪ 银星白天', artKey: 'silver', pair: 'silver', isDark: false, themeColor: '#f3f4f6', sparkColor: '#18191f', swatchClass: 'swatch-silver' },
    'silver-dark': { id: 'silver-dark', label: '银夜', fullName: '⚫ 银星暗夜', artKey: 'silver', pair: 'silver', isDark: true, themeColor: '#0c0d10', sparkColor: '#e5e9f2', swatchClass: 'swatch-silver-dark' },
    midnight: { id: 'midnight', label: '星金', fullName: '🌌 午夜星金', artKey: 'midnight', pair: 'kitty', isDark: true, themeColor: '#0e1117', sparkColor: '#d6be8a', swatchClass: 'swatch-midnight' }
  };
  const ART_LAYERS = [
    { artKey: 'kitty', img: '/assets/theme-kitty.webp', alt: '云雾晴空 Kitty' },
    { artKey: 'silver', img: '/assets/theme-silver.webp', alt: '月石银星' },
    { artKey: 'midnight', img: '/assets/theme-midnight.webp', alt: '星曜午夜星环' }
  ];

  const storeGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const storeSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html !== undefined) n.innerHTML = html; return n; };

  function isEveningSchedule(date = new Date()) {
    const mins = date.getHours() * 60 + date.getMinutes();
    return mins >= (18 * 60 + 30) || mins < (6 * 60 + 30);
  }
  const getSavedPair = () => (storeGet(STORAGE_PAIR_KEY, 'kitty') === 'silver' ? 'silver' : 'kitty');
  function resolveScheduledTheme(date = new Date(), pair = getSavedPair()) {
    const ev = isEveningSchedule(date);
    return pair === 'silver' ? (ev ? 'silver-dark' : 'silver') : (ev ? 'midnight' : 'kitty');
  }
  const getSavedMode = () => (storeGet(STORAGE_MODE_KEY, 'auto') === 'manual' ? 'manual' : 'auto');
  const getSavedThemeId = () => { const id = storeGet(STORAGE_ID_KEY, 'kitty'); return THEMES[id] ? id : 'kitty'; };

  let currentPair = getSavedPair(), currentMode = getSavedMode();
  let currentTheme = currentMode === 'auto' ? resolveScheduledTheme(new Date(), currentPair) : getSavedThemeId();

  function moveSlider(wrapSel, btnSel, thumbId) {
    const bar = document.getElementById(wrapSel), thumb = document.getElementById(thumbId);
    const active = bar && bar.querySelector(btnSel);
    if (!bar || !thumb || !active || !active.offsetWidth) return;
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translateX(${active.offsetLeft - 4}px)`;
  }
  const moveThemeSlider = () => moveSlider('atomThemePillbar', `.atom-theme-btn[data-theme-id="${currentTheme}"]`, 'atomThemeSlider');

  function applyTheme(themeId, opts = {}) {
    if (!THEMES[themeId]) themeId = 'kitty';
    const prev = currentTheme;
    currentTheme = themeId;
    if (opts.mode) currentMode = opts.mode;
    if (THEMES[currentTheme].pair) currentPair = THEMES[currentTheme].pair;
    storeSet(STORAGE_MODE_KEY, currentMode);
    storeSet(STORAGE_ID_KEY, currentTheme);
    storeSet(STORAGE_PAIR_KEY, currentPair);

    const root = document.documentElement;
    root.style.removeProperty('--plum'); root.style.removeProperty('--plum-soft');
    root.setAttribute('data-atom-theme', currentTheme);
    root.setAttribute('data-atom-dark', THEMES[currentTheme].isDark ? '1' : '0');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[currentTheme].themeColor);
    syncThemeUI();
    if (opts.notify && prev !== currentTheme && typeof window.toast === 'function') {
      window.toast(opts.notifyText || `已切换至 ${THEMES[currentTheme].fullName}`);
    }
  }
  const setThemeManual = (id) => applyTheme(id, { mode: 'manual', notify: true });
  function toggleAutoMode() {
    if (currentMode === 'auto') {
      currentMode = 'manual'; storeSet(STORAGE_MODE_KEY, 'manual'); syncThemeUI();
      if (typeof window.toast === 'function') window.toast('已固定当前主题配色');
      return;
    }
    const pair = THEMES[currentTheme]?.pair || currentPair || 'kitty';
    currentPair = pair;
    const target = resolveScheduledTheme(new Date(), pair);
    applyTheme(target, { mode: 'auto', notify: true, notifyText: `已开启自动昼夜（${pair === 'silver' ? '银白 ↔ 18:30 银夜' : '晴空 ↔ 18:30 星金'}）· 当前 ${THEMES[target].fullName}` });
  }
  const cycleTheme = () => setThemeManual(ORDER[(ORDER.indexOf(currentTheme) + 1) % ORDER.length]);

  function syncThemeUI() {
    const activeArtKey = THEMES[currentTheme].artKey;
    document.querySelectorAll('.atom-theme-btn[data-theme-id]').forEach(b => b.classList.toggle('active', b.dataset.themeId === currentTheme));
    document.querySelectorAll('.atom-auto-btn').forEach(b => {
      b.classList.toggle('active', currentMode === 'auto');
      b.title = currentMode === 'auto' ? '已开启自动切换：06:30 云雾晴空 / 18:30 午夜星金' : '点击恢复 18:30 自动切换';
    });
    document.querySelectorAll('.hero-art-img').forEach(img => img.classList.toggle('active', img.dataset.artKey === activeArtKey));
    document.querySelectorAll('.hero-dot-btn').forEach(dot => dot.classList.toggle('active', dot.dataset.themeId === currentTheme));
    const badge = document.getElementById('heroMoodBadgeText');
    if (badge) badge.textContent = currentMode === 'auto' ? `${THEMES[currentTheme].fullName} · 18:30自动` : THEMES[currentTheme].fullName;
    requestAnimationFrame(moveThemeSlider);
  }

  function mountTopbarThemeSwitcher() {
    const topActions = document.querySelector('.top-actions');
    if (!topActions || document.getElementById('atomThemePillbar')) return;
    const bar = el('div', 'atom-theme-pillbar',
      `<div class="atom-theme-slider" id="atomThemeSlider" aria-hidden="true"></div>` +
      ORDER.map(id => `<button type="button" class="atom-theme-btn" data-theme-id="${id}" title="切换至 ${THEMES[id].fullName}"><span class="atom-theme-swatch ${THEMES[id].swatchClass}"></span><span class="atom-theme-label">${THEMES[id].label}</span></button>`).join('') +
      `<button type="button" class="atom-auto-btn" id="atomAutoSwitchBtn">18:30自动</button>`
    );
    bar.id = 'atomThemePillbar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '主题配色切换');
    bar.addEventListener('click', e => {
      const tBtn = e.target.closest('.atom-theme-btn');
      if (tBtn) return setThemeManual(tBtn.dataset.themeId);
      if (e.target.closest('.atom-auto-btn')) toggleAutoMode();
    });
    const authMount = document.getElementById('topbarAuthMount');
    if (authMount && authMount.nextSibling) topActions.insertBefore(bar, authMount.nextSibling);
    else topActions.prepend(bar);
    window.addEventListener('resize', moveThemeSlider);
  }

  function enhanceHeroCoverCard() {
    const hero = document.getElementById('heroArtCard') || document.querySelector('#view-dashboard .hero-card');
    if (!hero || hero.dataset.iosCoverReady === '1') return;
    hero.dataset.iosCoverReady = '1';
    const artStack = el('div', 'hero-art-stack', ART_LAYERS.map(l => `<img class="hero-art-img" data-art-key="${l.artKey}" src="${l.img}" alt="${l.alt}" loading="eager" decoding="async">`).join(''));
    artStack.setAttribute('aria-hidden', 'true');
    const dots = el('div', 'hero-cover-dots-float', ORDER.map(id => `<button type="button" class="hero-dot-btn ${THEMES[id].swatchClass}" data-theme-id="${id}" title="${THEMES[id].fullName}"></button>`).join(''));
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', '切换封面配色');
    hero.append(artStack, dots);
    hero.addEventListener('click', e => {
      const dot = e.target.closest('.hero-dot-btn');
      if (dot) { e.stopPropagation(); setThemeManual(dot.dataset.themeId); return; }
      cycleTheme();
    });
  }

  function bindLifeScoreBarSync() {
    const scoreEl = document.getElementById('lifeScore'), barEl = document.getElementById('lifeScoreBar');
    if (!scoreEl || !barEl) return;
    const update = () => { barEl.style.width = `${Math.max(0, Math.min(100, parseInt(scoreEl.textContent, 10) || 0))}%`; };
    update();
    if (typeof MutationObserver === 'function') new MutationObserver(update).observe(scoreEl, { childList: true, characterData: true, subtree: true });
  }

  function spawnMicroSparks(cx, cy) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const th = THEMES[currentTheme] || THEMES.kitty;
    for (let i = 0; i < 6; i++) {
      const sp = el('div', 'atom-spark');
      sp.style.cssText = `background:${i % 2 ? (th.sparkAltColor || th.sparkColor) : th.sparkColor};left:${cx}px;top:${cy}px`;
      document.body.appendChild(sp);
      const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.45, speed = 2 + Math.random() * 2.1;
      let vx = Math.cos(angle) * speed, vy = Math.sin(angle) * speed - 1.2, x = 0, y = 0, op = 0.92;
      const tick = () => {
        vy += 0.2; x += vx; y += vy; op -= 0.042;
        if (op <= 0) return sp.remove();
        sp.style.transform = `translate(${x}px, ${y}px) scale(${op})`;
        sp.style.opacity = String(op);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  let drawerBackdrop = null, activeDrawer = null;
  const drawerByView = {};
  const ensureDrawerBackdrop = () => drawerBackdrop || (drawerBackdrop = document.body.appendChild(Object.assign(el('div', 'atom-drawer-backdrop'), { onclick: closeDrawer })));

  function resizeTextareaEl(ta) {
    if (!ta || ta.tagName !== 'TEXTAREA') return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(Math.max(ta.scrollHeight, 56), 240)}px`;
    ta.style.overflowY = ta.scrollHeight > 240 ? 'auto' : 'hidden';
  }

  function openDrawer(viewId) {
    const view = document.getElementById(viewId), drawer = drawerByView[viewId] || view?.querySelector('.atom-form-drawer');
    if (!drawer || (activeDrawer === drawer && drawer.classList.contains('open'))) return;
    closeDrawer();
    ensureDrawerBackdrop().classList.add('open');
    if (drawer.parentElement !== document.body) { document.body.appendChild(drawer); void drawer.offsetHeight; }
    drawer.scrollTop = 0; drawer.classList.add('open');
    document.documentElement.classList.add('atom-drawer-open');
    activeDrawer = drawer;
    drawer.querySelectorAll('textarea').forEach(resizeTextareaEl);
    const first = drawer.querySelector('input:not([type="hidden"]):not([type="checkbox"]), select');
    if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch {} }, 220);
  }
  function closeDrawer() {
    if (activeDrawer) { activeDrawer.classList.remove('open'); activeDrawer = null; }
    drawerBackdrop?.classList.remove('open');
    document.documentElement.classList.remove('atom-drawer-open');
  }

  function mountDrawerInstance(viewId, drawerEl, hostEl, btnLabel, hintText, closeAria) {
    if (!drawerEl || !hostEl || drawerEl.dataset.drawerReady === '1') return;
    if (drawerByView[viewId] && drawerByView[viewId] !== drawerEl && document.body.contains(drawerByView[viewId])) drawerByView[viewId].remove();
    drawerEl.dataset.drawerReady = '1';
    drawerEl.classList.add('atom-form-drawer');
    drawerByView[viewId] = drawerEl;
    ensureDrawerBackdrop();
    if (drawerEl.parentElement !== document.body) document.body.appendChild(drawerEl);

    if (!drawerEl.querySelector('.atom-drawer-close-btn')) {
      const cBtn = el('button', 'atom-drawer-close-btn', '×');
      cBtn.type = 'button'; cBtn.setAttribute('aria-label', closeAria); cBtn.onclick = closeDrawer;
      drawerEl.prepend(cBtn);
    }
    if (!hostEl.querySelector('.atom-view-actionbar')) {
      const bar = el('div', 'atom-view-actionbar');
      const trigger = el('button', 'atom-drawer-trigger', btnLabel);
      trigger.type = 'button'; trigger.onclick = () => openDrawer(viewId);
      const hint = el('span', 'mini-note', hintText);
      bar.append(trigger, hint);
      hostEl.prepend(bar);
    }
    drawerEl.querySelectorAll('form').forEach(f => f.addEventListener('submit', () => setTimeout(closeDrawer, 160)));
  }

  function setupFormDrawers() {
    [
      { id: 'view-planner', sel: '.module-layout > .form-panel', btn: '＋ 新建日程 / 纪念日', hint: '全宽日历视野 · 点此展开录入抽屉' },
      { id: 'view-fitness', sel: '.module-layout > .sticky-stack', btn: '＋ 记录体重与热量', hint: '全宽吃练视图 · 支持拍照识算卡路里' },
      { id: 'view-home', sel: '.module-layout > .form-panel', btn: '＋ 添加待买物品', hint: '全宽清单视图' },
      { id: 'view-media', sel: '.module-layout > .form-panel', btn: '＋ 记下一部作品', hint: '全宽书影音封面墙' }
    ].forEach(c => {
      const view = document.getElementById(c.id);
      if (view) mountDrawerInstance(c.id, view.querySelector(c.sel), view.querySelector('.module-main'), c.btn, c.hint, '收起录入抽屉');
    });

    const wb = document.getElementById('financeWorkbench');
    if (wb) {
      const attach = () => mountDrawerInstance('view-money', wb.querySelector('.finance-entry-panel'), wb.querySelector('.finance-main') && wb, '＋ 记一笔收支', '全宽收支视野 · 点此展开记账卡片', '收起记账抽屉');
      attach();
      if (typeof MutationObserver === 'function' && !wb.dataset.drawerObserved) {
        wb.dataset.drawerObserved = '1'; new MutationObserver(attach).observe(wb, { childList: true });
      }
    }

    document.querySelectorAll('textarea').forEach(resizeTextareaEl);
    if (!document.body.dataset.autoGrowBound) {
      document.body.dataset.autoGrowBound = '1';
      document.addEventListener('input', e => e.target?.tagName === 'TEXTAREA' && resizeTextareaEl(e.target));
      document.addEventListener('focusin', e => e.target?.tagName === 'TEXTAREA' && resizeTextareaEl(e.target));
    }
    if (!document.body.dataset.noteToggleBound) {
      document.body.dataset.noteToggleBound = '1';
      document.addEventListener('click', e => { const n = e.target.closest('[data-note-toggle="1"]'); if (n) { e.stopPropagation(); n.classList.toggle('is-expanded'); } });
      document.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const n = e.target.closest('[data-note-toggle="1"]');
        if (n) { e.preventDefault(); e.stopPropagation(); n.classList.toggle('is-expanded'); }
      });
    }

    document.addEventListener('click', e => {
      const q = e.target.closest('[data-quick]')?.dataset.quick;
      if (q && ['money', 'planner', 'fitness', 'home'].includes(q)) return setTimeout(() => openDrawer(`view-${q}`), 110);
      if (e.target.closest('[data-action="edit-fitness"]')) setTimeout(() => openDrawer('view-fitness'), 60);
      else if (e.target.closest('[data-action="edit-anniv"]')) setTimeout(() => openDrawer('view-planner'), 60);
      else if (e.target.closest('[data-finance="edit"]')) setTimeout(() => openDrawer('view-money'), 60);
      else if (e.target.closest('#fitnessCancelEditBtn, #annivCancelEditBtn')) closeDrawer();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeDrawer(); closeMoreSheet(); } });
  }

  function setupFitnessTabs() {
    const view = document.getElementById('view-fitness'), main = view?.querySelector('.module-main');
    if (!view || !main || document.getElementById('atomFitnessTabs')) return;
    const metricRow = main.querySelector('.metric-row'), energyPanel = document.getElementById('energyBalancePanel');
    if (!metricRow || !energyPanel) return;

    const tabsWrap = el('div', 'atom-fitness-tabs',
      `<div class="atom-fitness-tab-thumb" id="atomFitThumb"></div>` +
      `<button type="button" class="atom-fitness-tab active" data-fit-tab="daily">🥗 今日吃练</button>` +
      `<button type="button" class="atom-fitness-tab" data-fit-tab="trend">📈 体重趋势</button>` +
      `<button type="button" class="atom-fitness-tab" data-fit-tab="plan">⚡ 90分钟排程</button>`
    );
    tabsWrap.id = 'atomFitnessTabs'; tabsWrap.setAttribute('role', 'tablist');
    metricRow.insertAdjacentElement('afterend', tabsWrap);

    const panes = {
      daily: [main.querySelector('.target-progress'), energyPanel, main.querySelector('.fitness-dual-columns')].filter(Boolean),
      trend: [document.getElementById('weightChart')?.closest('.panel'), document.getElementById('fitnessList')?.closest('.panel')].filter(Boolean),
      plan: [document.getElementById('fitnessWorkoutDockPanel')].filter(Boolean)
    };
    const btns = [...tabsWrap.querySelectorAll('.atom-fitness-tab')];
    const moveFit = () => moveSlider('atomFitnessTabs', '.atom-fitness-tab.active', 'atomFitThumb');
    const activateTab = (key) => {
      btns.forEach(b => b.classList.toggle('active', b.dataset.fitTab === key));
      Object.entries(panes).forEach(([k, els]) => els.forEach(e => e.classList.toggle('atom-fit-pane-hidden', k !== key)));
      requestAnimationFrame(moveFit);
    };
    tabsWrap.addEventListener('click', e => { const b = e.target.closest('.atom-fitness-tab'); if (b) activateTab(b.dataset.fitTab); });
    document.addEventListener('click', e => { if (e.target.closest('[data-nav="fitness"], [data-quick="fitness"]')) setTimeout(moveFit, 60); });
    window.addEventListener('resize', moveFit);
    activateTab('daily');
  }

  let moreBackdrop = null, moreSheet = null;
  function closeMoreSheet() { moreBackdrop?.classList.remove('open'); moreSheet?.classList.remove('open'); document.getElementById('mobileMoreBtn')?.classList.remove('is-chain-open'); }
  function openMoreSheet() { moreBackdrop?.classList.add('open'); moreSheet?.classList.add('open'); document.getElementById('mobileMoreBtn')?.classList.add('is-chain-open'); }

  function upgradeMobileNav() {
    const nav = document.querySelector('.mobile-nav');
    if (!nav || nav.dataset.mobileUpgraded === '1') return;
    nav.dataset.mobileUpgraded = '1';
    nav.innerHTML = `<button class="active" data-nav="dashboard"><svg><use href="#i-home"/></svg><span>今天</span></button><button data-nav="planner"><svg><use href="#i-calendar"/></svg><span>日程</span></button><button data-nav="money"><svg><use href="#i-wallet"/></svg><span>记账</span></button><button data-nav="fitness"><svg><use href="#i-fitness"/></svg><span>减脂</span></button><button type="button" id="mobileMoreBtn"><span class="more-dots-placeholder" aria-hidden="true">×</span><span>更多</span></button>`;

    moreBackdrop = document.body.appendChild(Object.assign(el('div', 'atom-more-backdrop'), { onclick: closeMoreSheet }));
    const chainItems = [
      { nav: 'live', ico: '⚡', label: '实时动态', cy: 244, dx: -5, dy: 5, delay: 0 },
      { nav: 'habits', ico: '🌱', label: '习惯健康', cy: 190, dx: 5, dy: 5, delay: 38 },
      { nav: 'home', ico: '🛒', label: '待买清单', cy: 136, dx: -5, dy: 0, delay: 76 },
      { nav: 'media', ico: '🎬', label: '书影音', cy: 82, dx: 5, dy: -5, delay: 114 },
      { nav: 'archive', ico: '🗂️', label: '时光档案', cy: 28, dx: -5, dy: -5, delay: 152 }
    ];
    moreSheet = document.body.appendChild(el('div', 'atom-more-sheet atom-chain-dock',
      `<div class="atom-chain-rail"><svg class="atom-chain-svg" viewBox="0 0 240 288" aria-hidden="true"><path class="atom-chain-path" d="M 212,312 L 212,28" /></svg>` +
      chainItems.map((it, idx) => `<div class="atom-chain-item" data-chain-idx="${idx}" data-dx="${it.dx}" data-dy="${it.dy}" style="--cx:212px;--cy:${it.cy}px;--dot-x:${212 + it.dx}px;--dot-y:${312 + it.dy}px;--chain-delay:${it.delay}ms"><button type="button" class="atom-chain-pill" data-more-nav="${it.nav}"><span class="ico">${it.ico}</span><span>${it.label}</span></button><span class="atom-chain-bead" aria-hidden="true"></span></div>`).join('') +
      `</div>`
    ));

    const syncOriginDots = () => {
      const ph = document.querySelector('#mobileMoreBtn .more-dots-placeholder'), dr = moreSheet.getBoundingClientRect();
      if (!ph || !dr.width) return;
      const pr = ph.getBoundingClientRect(), ox = (pr.left + pr.width / 2) - dr.left, oy = (pr.top + pr.height / 2) - dr.top;
      moreSheet.querySelectorAll('.atom-chain-item').forEach(node => {
        node.style.setProperty('--cx', `${ox.toFixed(1)}px`);
        node.style.setProperty('--dot-x', `${(ox + Number(node.dataset.dx || 0)).toFixed(1)}px`);
        node.style.setProperty('--dot-y', `${(oy + Number(node.dataset.dy || 0)).toFixed(1)}px`);
      });
      const p = moreSheet.querySelector('.atom-chain-path');
      if (p) { p.setAttribute('d', `M ${ox.toFixed(1)},${oy.toFixed(1)} L ${ox.toFixed(1)},28`); p.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`; }
    };
    requestAnimationFrame(syncOriginDots);
    window.addEventListener('resize', syncOriginDots);

    const moreBtn = document.getElementById('mobileMoreBtn');
    moreBtn.addEventListener('click', () => (moreSheet.classList.contains('open') ? closeMoreSheet() : openMoreSheet()));

    let pulling = false, moved = false, startY = 0, hovered = null;
    moreBtn.addEventListener('touchstart', e => { if (e.touches[0]) { pulling = true; moved = false; startY = e.touches[0].clientY; } }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!pulling || !e.touches[0]) return;
      const t = e.touches[0];
      if (!moved && startY - t.clientY > 14) { moved = true; openMoreSheet(); }
      if (moved) {
        const items = [...moreSheet.querySelectorAll('.atom-chain-item')];
        hovered = items.find(it => { const r = it.getBoundingClientRect(); return t.clientY >= r.top - 6 && t.clientY <= r.bottom + 6 && t.clientX >= r.left - 24 && t.clientX <= r.right + 20; }) || null;
        items.forEach(it => it.classList.toggle('is-hovered', it === hovered));
      }
    }, { passive: true });
    document.addEventListener('touchend', () => {
      if (!pulling) return;
      pulling = false;
      if (moved && hovered) { hovered.classList.remove('is-hovered'); hovered.querySelector('[data-more-nav]')?.click(); }
      else moreSheet.querySelectorAll('.atom-chain-item.is-hovered').forEach(it => it.classList.remove('is-hovered'));
      hovered = null;
    });
    moreSheet.addEventListener('click', e => {
      const tile = e.target.closest('[data-more-nav]');
      if (tile) { document.querySelector(`.sidebar [data-nav="${tile.dataset.moreNav}"]`)?.click(); closeMoreSheet(); }
    });
  }

  function setupPlannerWorkoutFan() {
    const dock = document.querySelector('#view-planner .planner-workout-dock'), head = dock?.querySelector('.planner-dock-head');
    if (!dock || !head || dock.dataset.fanReady === '1') return;
    dock.dataset.fanReady = '1';

    const btn = el('button', 'atom-fan-trigger', '<span>＋ 扇形选运动</span>');
    btn.type = 'button'; btn.id = 'atomPlannerFanBtn'; head.appendChild(btn);
    const defaultCaption = '轻点直接排入，或按住花瓣拖到日历任意一天';
    const backdrop = document.body.appendChild(el('div', 'atom-fan-backdrop'));
    const stage = document.body.appendChild(el('div', 'atom-fan-stage', `<button type="button" class="atom-fan-hub" aria-label="收起">×</button><div class="atom-fan-caption">${defaultCaption}</div>`));
    const captionEl = stage.querySelector('.atom-fan-caption');

    const clearDrops = () => document.querySelectorAll('.cal-cell.is-drop-target').forEach(c => c.classList.remove('is-drop-target'));
    const closeFan = () => { backdrop.classList.remove('open', 'dragging'); stage.classList.remove('open', 'dragging'); clearDrops(); if (captionEl) captionEl.textContent = defaultCaption; };
    const findCalCell = (x, y) => (document.elementsFromPoint ? document.elementsFromPoint(x, y) : []).map(n => n.closest?.('.cal-cell[data-date]')).find(Boolean) || null;

    const openFan = () => {
      stage.querySelectorAll('.atom-fan-petal').forEach(n => n.remove());
      const chips = [...document.querySelectorAll('#plannerWorkoutSliderRow .planner-workout-chip')], total = chips.length;
      if (!total) return;
      const slots = total <= 6 ? [{ tx: -98, ty: -56 }, { tx: -106, ty: -128 }, { tx: -76, ty: -198 }, { tx: 76, ty: -198 }, { tx: 106, ty: -128 }, { tx: 98, ty: -56 }] : null;

      chips.forEach((chip, i) => {
        const radius = Math.min(168, Math.max(132, window.innerWidth * 0.4));
        const rad = ((total === 1 ? -90 : -162 + (144 * i) / (total - 1)) * Math.PI) / 180;
        const tx = slots?.[i]?.tx ?? Math.round(Math.cos(rad) * radius), ty = slots?.[i]?.ty ?? Math.round(Math.sin(rad) * radius * 1.15);
        const spans = chip.querySelectorAll('span'), icon = spans[0]?.textContent.trim() || '⚡', label = spans[1]?.textContent.trim() || '运动', wid = chip.dataset.workoutId || '';

        const petal = el('button', 'atom-fan-petal', `<span>${icon}</span><span>${label}</span><small>+90m</small>`);
        petal.type = 'button';
        petal.style.setProperty('--tx', `${tx}px`); petal.style.setProperty('--ty', `${ty}px`); petal.style.setProperty('--fan-delay', `${i * 36}ms`);

        let ds = null;
        const moveDrag = (x, y) => {
          if (!ds) return;
          if (!ds.dragging && Math.hypot(x - ds.sx, y - ds.sy) >= 9) {
            ds.dragging = true; backdrop.classList.add('dragging'); stage.classList.add('dragging');
            ds.ghost = document.body.appendChild(el('div', 'atom-fan-drag-ghost', `<span>${icon}</span><span>${label} · 90m</span>`));
          }
          if (ds.dragging && ds.ghost) {
            ds.ghost.style.left = `${x}px`; ds.ghost.style.top = `${y}px`;
            const cell = findCalCell(x, y); clearDrops(); ds.cell = cell;
            if (cell) { cell.classList.add('is-drop-target'); if (captionEl) captionEl.textContent = `松手排入 ${cell.dataset.date}`; }
            else if (captionEl) captionEl.textContent = '拖到任意日历格子上松手';
          }
        };
        const endDrag = (x, y) => {
          if (!ds) return;
          const snap = ds; ds = null; snap.ghost?.remove();
          if (snap.dragging) {
            const cell = snap.cell || findCalCell(x, y);
            if (cell?.dataset.date && wid && typeof window.scheduleWorkoutToDay === 'function') {
              window.scheduleWorkoutToDay(wid, cell.dataset.date); spawnMicroSparks(x, y);
            }
          } else { spawnMicroSparks(x, y); chip.click(); }
          closeFan();
        };

        petal.addEventListener('mousedown', e => {
          if (e.button !== 0) return; e.preventDefault();
          ds = { sx: e.clientX, sy: e.clientY, dragging: false };
          const onM = ev => moveDrag(ev.clientX, ev.clientY);
          const onU = ev => { document.removeEventListener('mousemove', onM); document.removeEventListener('mouseup', onU); endDrag(ev.clientX, ev.clientY); };
          document.addEventListener('mousemove', onM); document.addEventListener('mouseup', onU);
        });
        petal.addEventListener('touchstart', e => { if (e.touches[0]) { e.stopPropagation(); ds = { sx: e.touches[0].clientX, sy: e.touches[0].clientY, dragging: false }; } }, { passive: true });
        petal.addEventListener('touchmove', e => { if (ds && e.touches[0]) { if (e.cancelable) e.preventDefault(); moveDrag(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
        petal.addEventListener('touchend', e => { const t = e.changedTouches?.[0] || { clientX: ds?.sx || 0, clientY: ds?.sy || 0 }; endDrag(t.clientX, t.clientY); });
        stage.appendChild(petal);
      });

      backdrop.classList.add('open');
      requestAnimationFrame(() => stage.classList.add('open'));
    };

    btn.addEventListener('click', openFan); backdrop.addEventListener('click', closeFan); stage.querySelector('.atom-fan-hub').addEventListener('click', closeFan);

    let swiping = false, hovered = null;
    const hitPetal = (x, y) => {
      const petals = [...stage.querySelectorAll('.atom-fan-petal')];
      hovered = petals.find(p => { const r = p.getBoundingClientRect(); return x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14; }) || null;
      petals.forEach(p => p.classList.toggle('is-hovered', p === hovered));
    };
    const startSwipe = (x, y) => { swiping = true; if (!stage.classList.contains('open')) openFan(); hitPetal(x, y); };
    const endSwipe = () => { if (!swiping) return; swiping = false; if (hovered) { const t = hovered; hovered = null; t.classList.remove('is-hovered'); t.click(); } };
    btn.addEventListener('touchstart', e => e.touches[0] && startSwipe(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    document.addEventListener('touchmove', e => swiping && e.touches[0] && hitPetal(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    document.addEventListener('touchend', endSwipe);
    stage.querySelector('.atom-fan-hub').addEventListener('mousedown', e => startSwipe(e.clientX, e.clientY));
    document.addEventListener('mousemove', e => swiping && hitPetal(e.clientX, e.clientY));
    document.addEventListener('mouseup', endSwipe);
    document.addEventListener('keydown', e => e.key === 'Escape' && closeFan());
  }

  function init() {
    applyTheme(currentTheme, { mode: currentMode, notify: false });
    const lang = document.querySelector('.lang-switch'), sb = document.querySelector('.sidebar'), footer = document.getElementById('sidebarAuthMount');
    if (lang && sb && lang.parentElement !== sb) { if (footer) sb.insertBefore(lang, footer); else sb.appendChild(lang); }
    mountTopbarThemeSwitcher(); enhanceHeroCoverCard(); bindLifeScoreBarSync();
    document.addEventListener('click', e => {
      const b = e.target.closest('.check-btn, .habit-check');
      if (!b) return;
      const was = b.classList.contains('checked');
      b.classList.remove('atom-jelly-pop'); void b.offsetWidth; b.classList.add('atom-jelly-pop');
      if (!was && e.clientX > 0 && e.clientY > 0) spawnMicroSparks(e.clientX, e.clientY);
    }, true);
    setupFormDrawers(); setupFitnessTabs(); upgradeMobileNav();
    const card = document.getElementById('dashboardAiBriefCard'), bHead = card?.querySelector('.panel-head');
    if (bHead && !card.dataset.mobileToggleBound) {
      card.dataset.mobileToggleBound = '1';
      bHead.addEventListener('click', e => { if (!e.target.closest('button, a') && window.innerWidth <= 860) card.classList.toggle('is-expanded'); });
    }
    setupPlannerWorkoutFan(); syncThemeUI(); setTimeout(moveThemeSlider, 80);
    setInterval(() => {
      if (currentMode !== 'auto') return;
      const exp = resolveScheduledTheme(new Date(), currentPair);
      if (exp !== currentTheme) applyTheme(exp, { mode: 'auto', notify: true, notifyText: THEMES[exp].isDark ? `🌌 已到 18:30，自动切换为「${THEMES[exp].fullName}」` : `☀️ 早安，已自动切换为「${THEMES[exp].fullName}」` });
    }, 30000);
  }

  window.AtomThemeStudio = {
    THEMES, isEveningSchedule, resolveScheduledTheme, setTheme: setThemeManual,
    setAutoMode: () => applyTheme(resolveScheduledTheme(), { mode: 'auto', notify: false }),
    toggleAutoMode, cycleTheme, openDrawer, closeDrawer, resizeTextarea: resizeTextareaEl,
    getState: () => ({ mode: currentMode, theme: currentTheme })
  };
  window.AtomTheme = window.AtomThemeStudio;
  document.documentElement.setAttribute('data-atom-theme', currentTheme);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
