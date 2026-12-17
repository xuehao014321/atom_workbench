/* 日常集 · Daily Atlas 认证门禁与多账号沙盒引擎 */
(function () {
  'use strict';
  const TOKEN_KEY = 'atom_auth_token', USER_CACHE_KEY = 'atom_auth_user_cache', GUEST_MODE_KEY = 'atom_auth_guest_mode';
  const nativeFetch = window.fetch.bind(window);
  const $ = id => document.getElementById(id);
  const escapeText = str => String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let cachedUser = null;
  try { const raw = localStorage.getItem(USER_CACHE_KEY); if (raw) cachedUser = JSON.parse(raw); } catch {}
  const initialGuest = sessionStorage.getItem(GUEST_MODE_KEY) === '1';
  let lastAuthSuccessTime = 0, authDebounceTimer = null, currentGateMode = 'login';

  window.ATOM_AUTH = {
    initialized: false,
    authenticated: Boolean(localStorage.getItem(TOKEN_KEY) && cachedUser && !initialGuest),
    isGuest: initialGuest,
    user: initialGuest ? null : cachedUser,
    getStorageKey() {
      if (this.isGuest) return 'daily_atlas_state_v2_guest';
      if (this.user && !this.user.isOwner && this.user.id) return 'daily_atlas_state_v2_u_' + this.user.id;
      return 'daily_atlas_state_v2';
    },
    openLoginGate, openAccountModal, enterGuestMode, logout
  };

  try {
    if (!localStorage.getItem('daily_atlas_state_v2') && localStorage.getItem('richangji-state-v1')) {
      localStorage.setItem('daily_atlas_state_v2', localStorage.getItem('richangji-state-v1'));
    }
  } catch {}

  const setOverlayVisible = (el, visible) => {
    if (!el) return;
    el.hidden = !visible;
    el.style.setProperty('display', visible ? 'flex' : 'none', 'important');
    el.style.setProperty('pointer-events', visible ? 'auto' : 'none', 'important');
    el.style.setProperty('visibility', visible ? 'visible' : 'hidden', 'important');
    el.style.setProperty('opacity', visible ? '1' : '0', 'important');
  };

  window.fetch = async function (input, init = {}) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApi = url.startsWith('/api/') || url.includes(location.origin + '/api/');
    const isAuthApi = url.startsWith('/api/auth/') || url.includes(location.origin + '/api/auth/');

    if (isApi && !isAuthApi && window.ATOM_AUTH.isGuest) {
      const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
      const jsonResp = obj => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/api/finance/bootstrap')) {
        return jsonResp({
          transactions: [],
          accounts: [{ id: 'guest-acc-1', name: '日常主账户 (示例)', currency: 'CNY', kind: 'bank', institution: '招商银行', balance_minor: 1280000, recorded_change_minor: 0 }],
          preferences: { default_currency: 'CNY', display_currency: 'CNY', budgets: { CNY: 500000 }, rates: { CNY: 1, SGD: 5.35, MYR: 1.62, USD: 7.2, HKD: 0.92, JPY: 0.048 } },
          shortcut_ready: false
        });
      }
      return jsonResp(method === 'GET' ? [] : { success: true, id: 'guest-' + Date.now(), tasks: [], stats: {} });
    }

    if (isApi) {
      const token = localStorage.getItem(TOKEN_KEY);
      if (token) {
        const headers = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined) || {});
        if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
        init = { ...init, headers };
      }
    }

    const response = await nativeFetch(input, init);
    if (isApi && !isAuthApi && response.status === 401 && !window.ATOM_AUTH.isGuest && Date.now() - lastAuthSuccessTime >= 3500) {
      window.ATOM_AUTH.authenticated = false;
      window.ATOM_AUTH.user = null;
      window.onAtomAuthRequired?.();
      clearTimeout(authDebounceTimer);
      authDebounceTimer = setTimeout(() => openLoginGate('login'), 120);
    }
    return response;
  };

  function ensureAuthDOM() {
    if ($('authGateBackdrop')) return;
    const banner = document.createElement('div');
    banner.id = 'guestModeBanner'; banner.className = 'guest-mode-banner'; banner.hidden = true;
    banner.innerHTML = `<div class="guest-mode-banner-text"><span>👀 <strong>当前为游客演示模式</strong> — 数据仅保存在您的浏览器本地，不会同步或影响主人的云端数据库</span></div><button type="button" class="guest-mode-login-btn" id="guestBannerLoginBtn">🔐 登录账号</button>`;
    document.body.prepend(banner);

    const gate = document.createElement('div');
    gate.id = 'authGateBackdrop'; gate.className = 'auth-gate-backdrop';
    gate.innerHTML = `
      <div class="auth-card" role="dialog" aria-modal="true" aria-labelledby="authCardTitle">
        <div class="auth-brand-header"><div class="auth-brand-left"><span class="auth-brand-mark">日</span><div class="auth-brand-titles"><strong>日常集 | 私人生活工作台</strong><span>Daily Atlas · Private Space</span></div></div><span class="auth-lock-badge">🔒 安全门禁</span></div>
        <div class="auth-title-area"><h2 id="authCardTitle">解锁进入工作台</h2><p id="authCardSubtitle">输入您的私人账号密码，开启 90 天持久免登同步。</p></div>
        <div id="authInitNotice" class="auth-init-notice" hidden>👑 <strong>首次创建将自动成为工作台主帅</strong>，并完整接管服务器现有全部历史数据，无需填写邀请码。</div>
        <form id="authGateForm" class="auth-form">
          <label class="auth-field"><span>登录账号 (Username)</span><input type="text" name="username" id="authUsernameInput" required autocomplete="username" placeholder="请输入用户名"></label>
          <label class="auth-field" id="authDisplayNameField" hidden><span>您的称呼 / 昵称</span><input type="text" name="displayName" id="authDisplayNameInput" maxlength="24" placeholder="例如：日常主理人"></label>
          <label class="auth-field"><span>安全密码</span><input type="password" name="password" id="authPasswordInput" required autocomplete="current-password" placeholder="请输入密码（至少 6 位）"></label>
          <label class="auth-field" id="authInviteCodeField" hidden><span>主人邀请码</span><input type="text" name="inviteCode" id="authInviteCodeInput" placeholder="请向工作台主人索取邀请码"></label>
          <div id="authGateError" class="auth-error-msg" hidden></div>
          <button type="submit" class="auth-submit-btn" id="authSubmitBtn">解锁进入工作台</button>
        </form>
        <div class="auth-mode-switch" id="authModeSwitchRow"><span id="authModeSwitchHint">收到主人邀请？</span><button type="button" class="auth-link-btn" id="authSwitchModeBtn">凭邀请码注册新账号</button></div>
        <div class="auth-guest-divider"><span>或者先随便逛逛</span></div>
        <button type="button" class="auth-guest-btn" id="authEnterGuestBtn"><span>👀 以游客身份体验（仅本地示例数据，不读写云端）</span></button>
      </div>`;
    setOverlayVisible(gate, false);
    document.body.appendChild(gate);

    const modal = document.createElement('div');
    modal.id = 'authAccountModal'; modal.className = 'auth-account-modal';
    modal.innerHTML = `
      <section class="auth-account-sheet" role="dialog" aria-modal="true" aria-labelledby="authAccountModalTitle">
        <div class="auth-account-head"><div><p class="eyebrow" style="margin:0;">身份与数据隔离</p><h2 id="authAccountModalTitle">账号与权限中心</h2></div><button type="button" class="sheet-close" id="authCloseAccountModalBtn" aria-label="关闭">×</button></div>
        <div class="auth-section-card"><h3>👤 当前登录身份</h3><div class="auth-profile-row"><div class="auth-profile-meta"><strong id="authModalUserDisplay">—</strong><small id="authModalUserSub">—</small></div><button type="button" class="auth-danger-btn" id="authLogoutBtn">退出登录 / 锁定工作台</button></div></div>
        <div class="auth-section-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;"><div><h3 style="margin:0 0 4px;font-size:0.95rem;">🗑️ 数据回收站（误删找回）</h3><small style="color:var(--muted);display:block;">查看标记删除的日程、账目、购物清单及纪念日，随时一键找回</small></div><button type="button" class="btn ghost compact" id="authOpenTrashBtn" style="padding:6px 14px;font-size:0.82rem;font-weight:600;white-space:nowrap;border:1px solid var(--line,#cbd5e1);border-radius:6px;cursor:pointer;">打开回收站</button></div></div>
        <div class="auth-section-card"><h3>🔐 修改登录密码</h3><form id="authChangePwdForm" class="auth-form" style="gap:8px;"><div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><label class="auth-field"><span>当前旧密码</span><input type="password" name="oldPassword" required placeholder="输入旧密码"></label><label class="auth-field"><span>设置新密码</span><input type="password" name="newPassword" required minlength="6" placeholder="至少 6 位新密码"></label></div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;"><small id="authPwdFeedback" style="font-size:12px;color:var(--muted);"></small><button type="submit" class="btn primary compact">更新密码</button></div></form></div>
        <div class="auth-section-card" id="authOwnerInviteSection" hidden><h3>🔑 邀请码管理（仅主人可见）</h3><p class="mini-note" style="margin:0 0 6px;font-size:12px;">朋友凭此邀请码可注册完全隔离的独立账号空间，无法查看或修改您的数据。</p><div class="auth-inline-row"><input type="text" id="authOwnerInviteInput" placeholder="设置专属邀请码"><button type="button" class="btn ghost compact" id="authCopyInviteBtn">复制</button><button type="button" class="btn primary compact" id="authSaveInviteBtn">保存新码</button></div><small id="authInviteFeedback" style="display:block;margin-top:4px;font-size:11.5px;color:var(--sage);"></small></div>
        <div class="auth-section-card" id="authOwnerUsersSection" hidden><h3>👥 已注册成员列表</h3><div id="authOwnerUsersList" class="auth-member-list"></div></div>
      </section>`;
    setOverlayVisible(modal, false);
    document.body.appendChild(modal);
    bindAuthDOMEvents();
    renderUserBadges();
  }

  function setGateMode(mode) {
    ensureAuthDOM();
    if (!window.ATOM_AUTH.initialized) mode = 'init';
    currentGateMode = mode;
    const cfg = {
      init: { title: '初始化主人账号', sub: '设置您的主帅登录凭证，开启私人生活工作台安全保护。', init: true, disp: true, inv: false, btn: '👑 创建主人账号并接管数据', sw: false },
      register: { title: '凭邀请码注册新账号', sub: '创建您专属的独立日常集空间，数据与主人及其他成员完全隔离。', init: false, disp: true, inv: true, btn: '✨ 注册并进入独立工作台', sw: true, hint: '已有工作台账号？', swBtn: '返回账号登录' },
      login: { title: '解锁进入工作台', sub: '输入您的私人账号密码，默认保持 90 天持久登录。', init: false, disp: false, inv: false, btn: '🔓 解锁进入工作台', sw: true, hint: '收到主人邀请？', swBtn: '凭邀请码注册新账号' }
    }[mode] || {};
    $('authGateError').hidden = true;
    $('authCardTitle').textContent = cfg.title;
    $('authCardSubtitle').textContent = cfg.sub;
    $('authInitNotice').hidden = !cfg.init;
    $('authDisplayNameField').hidden = !cfg.disp;
    $('authInviteCodeField').hidden = !cfg.inv;
    $('authSubmitBtn').textContent = cfg.btn;
    $('authModeSwitchRow').hidden = !cfg.sw;
    if (cfg.hint) $('authModeSwitchHint').textContent = cfg.hint;
    if (cfg.swBtn) $('authSwitchModeBtn').textContent = cfg.swBtn;
  }

  function openLoginGate(preferredMode) {
    ensureAuthDOM();
    setGateMode(!window.ATOM_AUTH.initialized ? 'init' : (preferredMode || 'login'));
    setOverlayVisible($('authGateBackdrop'), true);
    document.body.classList.add('auth-locked');
    setTimeout(() => $('authUsernameInput')?.focus(), 60);
  }
  function closeLoginGate() { setOverlayVisible($('authGateBackdrop'), false); document.body.classList.remove('auth-locked'); }

  function renderUserBadges() {
    const banner = $('guestModeBanner'), sb = $('sidebarAuthMount'), tb = $('topbarAuthMount'), a = window.ATOM_AUTH;
    if (banner) banner.hidden = !a.isGuest;
    const label = a.isGuest ? '👀 游客演示' : (a.authenticated && a.user ? (a.user.isOwner ? `👑 主人 · ${a.user.displayName || a.user.username}` : `👤 ${a.user.displayName || a.user.username}`) : '🔐 未登录');
    const onBadge = () => ((a.isGuest || !a.authenticated) ? openLoginGate('login') : openAccountModal());
    if (sb) {
      sb.innerHTML = `<button type="button" class="auth-user-badge sidebar-full" id="sidebarAuthBadgeBtn" title="账号与权限中心"><span class="auth-user-badge-name">${escapeText(label)}</span><span style="font-size:11px;color:var(--muted);">管理 ➔</span></button>`;
      sb.querySelector('#sidebarAuthBadgeBtn')?.addEventListener('click', onBadge);
    }
    if (tb) {
      tb.innerHTML = `<button type="button" class="auth-user-badge" id="topbarAuthBadgeBtn" title="账号与权限中心"><span class="auth-user-badge-name">${escapeText(label)}</span></button>`;
      tb.querySelector('#topbarAuthBadgeBtn')?.addEventListener('click', onBadge);
    }
  }

  async function openAccountModal() {
    ensureAuthDOM();
    if (!window.ATOM_AUTH.authenticated || !window.ATOM_AUTH.user) return openLoginGate('login');
    const u = window.ATOM_AUTH.user;
    $('authModalUserDisplay').textContent = `${u.isOwner ? '👑 主人' : '👤 成员'} · ${u.displayName || u.username}`;
    $('authModalUserSub').textContent = `登录账号：@${u.username} · 独立云端数据空间`;
    $('authOwnerInviteSection').hidden = !u.isOwner;
    $('authOwnerUsersSection').hidden = !u.isOwner;
    if (u.isOwner) { $('authOwnerInviteInput').value = u.inviteCode || ''; loadOwnerUsersList(); }
    setOverlayVisible($('authAccountModal'), true);
  }
  const closeAccountModal = () => setOverlayVisible($('authAccountModal'), false);

  async function loadOwnerUsersList() {
    const listEl = $('authOwnerUsersList');
    if (!listEl) return;
    listEl.innerHTML = `<small style="color:var(--muted);">正在读取成员列表…</small>`;
    try {
      const users = (await window.fetch('/api/auth/users').then(r => r.json())).users || [];
      listEl.innerHTML = !users.length ? `<small style="color:var(--muted);">暂无成员</small>` : users.map(u => `
        <div class="auth-member-item"><div class="auth-member-info"><strong>${u.isOwner ? '👑 ' : '👤 '}${escapeText(u.displayName || u.username)} <span style="font-weight:normal;color:var(--muted);">(@${escapeText(u.username)})</span></strong><small>${u.isOwner ? '工作台主人 · 拥有最高管理权限' : `注册时间：${escapeText((u.createdAt || '').slice(0, 10) || '近期')}`}</small></div>${u.isOwner ? '' : `<button type="button" class="auth-danger-btn" data-remove-user="${escapeText(u.id)}" data-remove-name="${escapeText(u.displayName || u.username)}">移除</button>`}</div>`).join('');
    } catch { listEl.innerHTML = `<small style="color:var(--red);">读取失败</small>`; }
  }

  function enterGuestMode() {
    sessionStorage.setItem(GUEST_MODE_KEY, '1');
    localStorage.removeItem('daily_atlas_state_v2_guest');
    Object.assign(window.ATOM_AUTH, { isGuest: true, authenticated: false, user: null });
    closeLoginGate(); closeAccountModal(); renderUserBadges();
    window.onAtomEnterGuest?.();
  }

  async function logout() {
    try { await window.fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_CACHE_KEY); sessionStorage.removeItem(GUEST_MODE_KEY);
    Object.assign(window.ATOM_AUTH, { authenticated: false, isGuest: false, user: null });
    closeAccountModal(); renderUserBadges(); window.onAtomAuthRequired?.(); openLoginGate('login');
  }

  function bindAuthDOMEvents() {
    $('guestBannerLoginBtn')?.addEventListener('click', () => openLoginGate('login'));
    $('authSwitchModeBtn')?.addEventListener('click', () => setGateMode(currentGateMode === 'login' ? (!window.ATOM_AUTH.initialized ? 'init' : 'register') : 'login'));
    $('authEnterGuestBtn')?.addEventListener('click', enterGuestMode);
    $('authCloseAccountModalBtn')?.addEventListener('click', closeAccountModal);
    $('authAccountModal')?.addEventListener('click', e => e.target.id === 'authAccountModal' && closeAccountModal());
    $('authOpenTrashBtn')?.addEventListener('click', () => { closeAccountModal(); window.openTrashModal?.(); });
    $('authLogoutBtn')?.addEventListener('click', logout);

    $('authGateForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const errEl = $('authGateError'), btn = $('authSubmitBtn'), orig = btn.textContent;
      errEl.hidden = true; btn.disabled = true; btn.textContent = '正在验证身份…';
      try {
        const res = await window.fetch(currentGateMode === 'login' ? '/api/auth/login' : '/api/auth/register', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: $('authUsernameInput').value.trim(), password: $('authPasswordInput').value,
            displayName: $('authDisplayNameInput').value.trim(), inviteCode: $('authInviteCodeInput').value.trim()
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) throw new Error(data.error || '认证失败，请检查输入信息');
        if (data.token) localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(data.user));
        sessionStorage.removeItem(GUEST_MODE_KEY);
        Object.assign(window.ATOM_AUTH, { initialized: true, authenticated: true, isGuest: false, user: data.user });
        lastAuthSuccessTime = Date.now();
        closeLoginGate(); renderUserBadges();
        window.onAtomAuthSuccess?.(data.user);
      } catch (err) { errEl.textContent = err.message || '网络异常，请稍后重试'; errEl.hidden = false; }
      finally { btn.disabled = false; btn.textContent = orig; }
    });

    $('authChangePwdForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.currentTarget, fb = $('authPwdFeedback');
      fb.textContent = '正在提交…'; fb.style.color = 'var(--muted)';
      try {
        const res = await window.fetch('/api/auth/password', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldPassword: form.elements.oldPassword.value, newPassword: form.elements.newPassword.value })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '密码修改失败');
        form.reset(); fb.textContent = '✅ 密码已更新'; fb.style.color = 'var(--sage)';
      } catch (err) { fb.textContent = '❌ ' + err.message; fb.style.color = 'var(--red)'; }
    });

    $('authCopyInviteBtn')?.addEventListener('click', () => {
      const val = $('authOwnerInviteInput')?.value || '', fb = $('authInviteFeedback');
      if (val) navigator.clipboard.writeText(val).then(() => { if (fb) fb.textContent = '✅ 邀请码已复制到剪贴板'; });
    });

    $('authSaveInviteBtn')?.addEventListener('click', async () => {
      const inviteCode = ($('authOwnerInviteInput')?.value || '').trim(), fb = $('authInviteFeedback');
      if (!inviteCode) return;
      try {
        const res = await window.fetch('/api/auth/invite-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inviteCode }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '保存失败');
        if (window.ATOM_AUTH.user) { window.ATOM_AUTH.user.inviteCode = data.inviteCode; localStorage.setItem(USER_CACHE_KEY, JSON.stringify(window.ATOM_AUTH.user)); }
        if (fb) { fb.style.color = 'var(--sage)'; fb.textContent = '✅ 新邀请码已生效'; }
      } catch (err) { if (fb) { fb.style.color = 'var(--red)'; fb.textContent = '❌ ' + err.message; } }
    });

    $('authOwnerUsersList')?.addEventListener('click', async e => {
      const btn = e.target.closest('[data-remove-user]');
      if (!btn || !confirm(`确定要移除成员「${btn.dataset.removeName}」及其关联数据吗？`)) return;
      try {
        const res = await window.fetch('/api/auth/users/' + encodeURIComponent(btn.dataset.removeUser), { method: 'DELETE' });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '移除失败');
        loadOwnerUsersList();
      } catch (err) { alert(err.message); }
    });
  }

  async function bootstrapAuth() {
    ensureAuthDOM();
    if (window.ATOM_AUTH.isGuest) { renderUserBadges(); return window.onAtomEnterGuest?.(); }
    try {
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 6000);
      const res = await window.fetch('/api/auth/me', { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        window.ATOM_AUTH.initialized = Boolean(data.initialized);
        if (data.authenticated && data.user) {
          Object.assign(window.ATOM_AUTH, { authenticated: true, isGuest: false, user: data.user });
          lastAuthSuccessTime = Date.now();
          localStorage.setItem(USER_CACHE_KEY, JSON.stringify(data.user));
          closeLoginGate(); renderUserBadges();
          return window.onAtomAuthSuccess?.(data.user);
        }
        Object.assign(window.ATOM_AUTH, { authenticated: false, user: null });
        localStorage.removeItem(TOKEN_KEY); renderUserBadges(); window.onAtomAuthRequired?.();
        return openLoginGate(data.initialized ? 'login' : 'init');
      }
    } catch {
      if (localStorage.getItem(TOKEN_KEY) && cachedUser) {
        Object.assign(window.ATOM_AUTH, { authenticated: true, user: cachedUser });
        closeLoginGate(); renderUserBadges();
        return window.onAtomAuthSuccess?.(cachedUser);
      }
    }
    window.onAtomAuthRequired?.();
    openLoginGate(window.ATOM_AUTH.initialized ? 'login' : 'init');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrapAuth); else bootstrapAuth();
})();
