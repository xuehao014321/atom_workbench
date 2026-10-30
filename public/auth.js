/* ================= 日常集 · Daily Atlas 认证门禁与多账号沙盒引擎 ================= */
(function () {
  'use strict';

  const TOKEN_KEY = 'atom_auth_token';
  const USER_CACHE_KEY = 'atom_auth_user_cache';
  const GUEST_MODE_KEY = 'atom_auth_guest_mode';

  const nativeFetch = window.fetch.bind(window);

  // 初始化全局认证上下文
  let cachedUser = null;
  try {
    const rawUser = localStorage.getItem(USER_CACHE_KEY);
    if (rawUser) cachedUser = JSON.parse(rawUser);
  } catch (e) {}

  const initialGuest = sessionStorage.getItem(GUEST_MODE_KEY) === '1';
  const hasToken = Boolean(localStorage.getItem(TOKEN_KEY));
  let lastAuthSuccessTime = 0;
  let authDebounceTimer = null;

  window.ATOM_AUTH = {
    initialized: false,
    authenticated: Boolean(hasToken && cachedUser && !initialGuest),
    isGuest: initialGuest,
    user: initialGuest ? null : cachedUser,
    getStorageKey() {
      if (this.isGuest) return 'daily_atlas_state_v2_guest';
      if (this.user && !this.user.isOwner && this.user.id) {
        return 'daily_atlas_state_v2_u_' + this.user.id;
      }
      // 主人账号：兼容老版本已有数据但统一迁移/读取 'daily_atlas_state_v2'
      return 'daily_atlas_state_v2';
    },
    openLoginGate,
    openAccountModal,
    enterGuestMode,
    logout
  };

  // 若主人账号首次升级到 daily_atlas_state_v2，无缝继承旧键 richangji-state-v1
  try {
    if (!localStorage.getItem('daily_atlas_state_v2') && localStorage.getItem('richangji-state-v1')) {
      localStorage.setItem('daily_atlas_state_v2', localStorage.getItem('richangji-state-v1'));
    }
  } catch (e) {}

  // ================= 全局 Fetch 拦截器 =================
  window.fetch = async function (input, init = {}) {
    let url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApi = url.startsWith('/api/') || url.includes(location.origin + '/api/');
    const isAuthApi = url.startsWith('/api/auth/') || url.includes(location.origin + '/api/auth/');

    // 1. 游客模式严禁向服务器 /api/* (除 /api/auth/*) 发送任何真实读写请求
    if (isApi && !isAuthApi && window.ATOM_AUTH.isGuest) {
      const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
      if (url.includes('/api/finance/bootstrap')) {
        return new Response(
          JSON.stringify({
            transactions: [],
            accounts: [
              { id: 'guest-acc-1', name: '日常主账户 (示例)', currency: 'CNY', kind: 'bank', institution: '招商银行', balance_minor: 1280000, recorded_change_minor: 0 }
            ],
            preferences: { default_currency: 'CNY', display_currency: 'CNY', budgets: { CNY: 500000 }, rates: { CNY: 1, SGD: 5.35, MYR: 1.62, USD: 7.2, HKD: 0.92, JPY: 0.048 } },
            shortcut_ready: false
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(
        JSON.stringify({ success: true, id: 'guest-' + Date.now(), tasks: [], stats: {} }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. 自动为所有 /api/ 请求注入 Authorization: Bearer <token>
    if (isApi) {
      const token = localStorage.getItem(TOKEN_KEY);
      if (token) {
        const headers = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined) || {});
        if (!headers.has('Authorization')) {
          headers.set('Authorization', 'Bearer ' + token);
        }
        init = { ...init, headers };
      }
    }

    const response = await nativeFetch(input, init);

    // 3. 非 /api/auth/ 返回 401 时，自动唤起锁屏门禁 (带防抖与刚登录保护)
    if (isApi && !isAuthApi && response.status === 401 && !window.ATOM_AUTH.isGuest) {
      if (Date.now() - lastAuthSuccessTime < 3500) {
        console.warn('[auth] 忽略刚完成认证时的瞬态 401 并发竞争响应');
      } else {
        window.ATOM_AUTH.authenticated = false;
        window.ATOM_AUTH.user = null;
        if (typeof window.onAtomAuthRequired === 'function') {
          window.onAtomAuthRequired();
        }
        clearTimeout(authDebounceTimer);
        authDebounceTimer = setTimeout(() => {
          openLoginGate('login');
        }, 120);
      }
    }

    return response;
  };

  // ================= UI 注入与状态管理 =================
  let currentGateMode = 'login'; // 'init' | 'login' | 'register'

  function ensureAuthDOM() {
    if (document.getElementById('authGateBackdrop')) return;

    // 1. 顶部游客模式提示横幅
    const banner = document.createElement('div');
    banner.id = 'guestModeBanner';
    banner.className = 'guest-mode-banner';
    banner.hidden = true;
    banner.innerHTML = `
      <div class="guest-mode-banner-text">
        <span>👀 <strong>当前为游客演示模式</strong> — 数据仅保存在您的浏览器本地，不会同步或影响主人的云端数据库</span>
      </div>
      <button type="button" class="guest-mode-login-btn" id="guestBannerLoginBtn">🔐 登录账号</button>
    `;
    document.body.prepend(banner);

    // 2. 全屏毛玻璃锁屏门禁卡片
    const gate = document.createElement('div');
    gate.id = 'authGateBackdrop';
    gate.className = 'auth-gate-backdrop';
    gate.hidden = true;
    gate.style.setProperty('display', 'none', 'important');
    gate.style.setProperty('pointer-events', 'none', 'important');
    gate.style.setProperty('visibility', 'hidden', 'important');
    gate.innerHTML = `
      <div class="auth-card" role="dialog" aria-modal="true" aria-labelledby="authCardTitle">
        <div class="auth-brand-header">
          <div class="auth-brand-left">
            <span class="auth-brand-mark">日</span>
            <div class="auth-brand-titles">
              <strong>日常集 | 私人生活工作台</strong>
              <span>Daily Atlas · Private Space</span>
            </div>
          </div>
          <span class="auth-lock-badge">🔒 安全门禁</span>
        </div>

        <div class="auth-title-area">
          <h2 id="authCardTitle">解锁进入工作台</h2>
          <p id="authCardSubtitle">输入您的私人账号密码，开启 90 天持久免登同步。</p>
        </div>

        <div id="authInitNotice" class="auth-init-notice" hidden>
          👑 <strong>首次创建将自动成为工作台主帅</strong>，并完整接管服务器现有全部历史数据，无需填写邀请码。
        </div>

        <form id="authGateForm" class="auth-form">
          <label class="auth-field">
            <span>登录账号 (Username)</span>
            <input type="text" name="username" id="authUsernameInput" required autocomplete="username" placeholder="请输入用户名 (如 argon)">
          </label>

          <label class="auth-field" id="authDisplayNameField" hidden>
            <span>您的称呼 / 昵称</span>
            <input type="text" name="displayName" id="authDisplayNameInput" maxlength="24" placeholder="例如：日常主理人">
          </label>

          <label class="auth-field">
            <span>安全密码</span>
            <input type="password" name="password" id="authPasswordInput" required autocomplete="current-password" placeholder="请输入密码（至少 6 位）">
          </label>

          <label class="auth-field" id="authInviteCodeField" hidden>
            <span>主人邀请码</span>
            <input type="text" name="inviteCode" id="authInviteCodeInput" placeholder="请向工作台主人索取邀请码">
          </label>

          <div id="authGateError" class="auth-error-msg" hidden></div>

          <button type="submit" class="auth-submit-btn" id="authSubmitBtn">解锁进入工作台</button>
        </form>

        <div class="auth-mode-switch" id="authModeSwitchRow">
          <span id="authModeSwitchHint">收到主人邀请？</span>
          <button type="button" class="auth-link-btn" id="authSwitchModeBtn">凭邀请码注册新账号</button>
        </div>

        <div class="auth-guest-divider"><span>或者先随便逛逛</span></div>
        <button type="button" class="auth-guest-btn" id="authEnterGuestBtn">
          <span>👀 以游客身份体验（仅本地示例数据，不读写云端）</span>
        </button>
      </div>
    `;
    document.body.appendChild(gate);

    // 3. 账号与权限中心弹窗 (.auth-account-modal)
    const modal = document.createElement('div');
    modal.id = 'authAccountModal';
    modal.className = 'auth-account-modal';
    modal.hidden = true;
    modal.style.setProperty('display', 'none', 'important');
    modal.style.setProperty('pointer-events', 'none', 'important');
    modal.style.setProperty('visibility', 'hidden', 'important');
    modal.innerHTML = `
      <section class="auth-account-sheet" role="dialog" aria-modal="true" aria-labelledby="authAccountModalTitle">
        <div class="auth-account-head">
          <div>
            <p class="eyebrow" style="margin:0;">身份与数据隔离</p>
            <h2 id="authAccountModalTitle">账号与权限中心</h2>
          </div>
          <button type="button" class="sheet-close" id="authCloseAccountModalBtn" aria-label="关闭">×</button>
        </div>

        <!-- 当前登录账号信息 -->
        <div class="auth-section-card">
          <h3>👤 当前登录身份</h3>
          <div class="auth-profile-row">
            <div class="auth-profile-meta">
              <strong id="authModalUserDisplay">—</strong>
              <small id="authModalUserSub">—</small>
            </div>
            <button type="button" class="auth-danger-btn" id="authLogoutBtn">退出登录 / 锁定工作台</button>
          </div>
        </div>

        <!-- 数据回收站快捷入口 -->
        <div class="auth-section-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <h3 style="margin:0 0 4px;font-size:0.95rem;">🗑️ 数据回收站（误删找回）</h3>
              <small style="color:var(--muted);display:block;">查看标记删除的日程、账目、购物清单及纪念日，随时一键找回</small>
            </div>
            <button type="button" class="btn ghost compact" onclick="if(window.openTrashModal){window.openTrashModal();} const m=document.getElementById('authAccountModal'); if(m){m.hidden=true;m.style.display='none';}" style="padding:6px 14px;font-size:0.82rem;font-weight:600;white-space:nowrap;border:1px solid var(--line, #cbd5e1);border-radius:6px;cursor:pointer;">打开回收站</button>
          </div>
        </div>

        <!-- 修改密码表单 -->
        <div class="auth-section-card">
          <h3>🔐 修改登录密码</h3>
          <form id="authChangePwdForm" class="auth-form" style="gap:8px;">
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <label class="auth-field">
                <span>当前旧密码</span>
                <input type="password" name="oldPassword" required placeholder="输入旧密码">
              </label>
              <label class="auth-field">
                <span>设置新密码</span>
                <input type="password" name="newPassword" required minlength="6" placeholder="至少 6 位新密码">
              </label>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
              <small id="authPwdFeedback" style="font-size:12px;color:var(--muted);"></small>
              <button type="submit" class="btn primary compact">更新密码</button>
            </div>
          </form>
        </div>

        <!-- 主人专属：邀请码管理 -->
        <div class="auth-section-card" id="authOwnerInviteSection" hidden>
          <h3>🔑 邀请码管理（仅主人可见）</h3>
          <p class="mini-note" style="margin:0 0 6px;font-size:12px;">朋友凭此邀请码可注册完全隔离的独立账号空间，无法查看或修改您的数据。</p>
          <div class="auth-inline-row">
            <input type="text" id="authOwnerInviteInput" placeholder="设置专属邀请码">
            <button type="button" class="btn ghost compact" id="authCopyInviteBtn">复制</button>
            <button type="button" class="btn primary compact" id="authSaveInviteBtn">保存新码</button>
          </div>
          <small id="authInviteFeedback" style="display:block;margin-top:4px;font-size:11.5px;color:var(--sage);"></small>
        </div>

        <!-- 主人专属：已注册成员列表 -->
        <div class="auth-section-card" id="authOwnerUsersSection" hidden>
          <h3>👥 已注册成员列表</h3>
          <div id="authOwnerUsersList" class="auth-member-list"></div>
        </div>
      </section>
    `;
    document.body.appendChild(modal);

    bindAuthDOMEvents();
    renderUserBadges();
  }

  function setGateMode(mode) {
    ensureAuthDOM();
    if (!window.ATOM_AUTH.initialized) {
      mode = 'init';
    }
    currentGateMode = mode;

    const title = document.getElementById('authCardTitle');
    const sub = document.getElementById('authCardSubtitle');
    const initNotice = document.getElementById('authInitNotice');
    const dispField = document.getElementById('authDisplayNameField');
    const invField = document.getElementById('authInviteCodeField');
    const submitBtn = document.getElementById('authSubmitBtn');
    const switchRow = document.getElementById('authModeSwitchRow');
    const switchHint = document.getElementById('authModeSwitchHint');
    const switchBtn = document.getElementById('authSwitchModeBtn');
    const errEl = document.getElementById('authGateError');

    if (errEl) errEl.hidden = true;

    if (mode === 'init') {
      title.textContent = '初始化主人账号';
      sub.textContent = '设置您的主帅登录凭证，开启私人生活工作台安全保护。';
      initNotice.hidden = false;
      dispField.hidden = false;
      invField.hidden = true;
      submitBtn.textContent = '👑 创建主人账号并接管数据';
      switchRow.hidden = true;
    } else if (mode === 'register') {
      title.textContent = '凭邀请码注册新账号';
      sub.textContent = '创建您专属的独立日常集空间，数据与主人及其他成员完全隔离。';
      initNotice.hidden = true;
      dispField.hidden = false;
      invField.hidden = false;
      submitBtn.textContent = '✨ 注册并进入独立工作台';
      switchRow.hidden = false;
      switchHint.textContent = '已有工作台账号？';
      switchBtn.textContent = '返回账号登录';
    } else {
      title.textContent = '解锁进入工作台';
      sub.textContent = '输入您的私人账号密码，默认保持 90 天持久登录。';
      initNotice.hidden = true;
      dispField.hidden = true;
      invField.hidden = true;
      submitBtn.textContent = '🔓 解锁进入工作台';
      switchRow.hidden = false;
      switchHint.textContent = '收到主人邀请？';
      switchBtn.textContent = '凭邀请码注册新账号';
    }
  }

  function openLoginGate(preferredMode) {
    ensureAuthDOM();
    const mode = !window.ATOM_AUTH.initialized ? 'init' : (preferredMode || 'login');
    setGateMode(mode);
    const gate = document.getElementById('authGateBackdrop');
    if (gate) {
      gate.hidden = false;
      gate.style.setProperty('display', 'flex', 'important');
      gate.style.setProperty('pointer-events', 'auto', 'important');
      gate.style.setProperty('visibility', 'visible', 'important');
      gate.style.setProperty('opacity', '1', 'important');
    }
    document.body.classList.add('auth-locked');
    setTimeout(() => {
      document.getElementById('authUsernameInput')?.focus();
    }, 60);
  }

  function closeLoginGate() {
    const gate = document.getElementById('authGateBackdrop');
    if (gate) {
      gate.hidden = true;
      gate.style.setProperty('display', 'none', 'important');
      gate.style.setProperty('pointer-events', 'none', 'important');
      gate.style.setProperty('visibility', 'hidden', 'important');
      gate.style.setProperty('opacity', '0', 'important');
    }
    document.body.classList.remove('auth-locked');
  }

  function renderUserBadges() {
    const banner = document.getElementById('guestModeBanner');
    const sidebarMount = document.getElementById('sidebarAuthMount');
    const topbarMount = document.getElementById('topbarAuthMount');

    if (banner) {
      banner.hidden = !window.ATOM_AUTH.isGuest;
    }

    let badgeLabel = '';
    if (window.ATOM_AUTH.isGuest) {
      badgeLabel = '👀 游客演示';
    } else if (window.ATOM_AUTH.authenticated && window.ATOM_AUTH.user) {
      const u = window.ATOM_AUTH.user;
      const name = u.displayName || u.username;
      badgeLabel = u.isOwner ? `👑 主人 · ${name}` : `👤 ${name}`;
    } else {
      badgeLabel = '🔐 未登录';
    }

    if (sidebarMount) {
      sidebarMount.innerHTML = `
        <button type="button" class="auth-user-badge sidebar-full" id="sidebarAuthBadgeBtn" title="账号与权限中心">
          <span class="auth-user-badge-name">${escapeText(badgeLabel)}</span>
          <span style="font-size:11px;color:var(--muted);">管理 ➔</span>
        </button>
      `;
      sidebarMount.querySelector('#sidebarAuthBadgeBtn')?.addEventListener('click', handleBadgeClick);
    }

    if (topbarMount) {
      topbarMount.innerHTML = `
        <button type="button" class="auth-user-badge" id="topbarAuthBadgeBtn" title="账号与权限中心">
          <span class="auth-user-badge-name">${escapeText(badgeLabel)}</span>
        </button>
      `;
      topbarMount.querySelector('#topbarAuthBadgeBtn')?.addEventListener('click', handleBadgeClick);
    }
  }

  function handleBadgeClick() {
    if (window.ATOM_AUTH.isGuest || !window.ATOM_AUTH.authenticated) {
      openLoginGate('login');
    } else {
      openAccountModal();
    }
  }

  function escapeText(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function openAccountModal() {
    ensureAuthDOM();
    if (!window.ATOM_AUTH.authenticated || !window.ATOM_AUTH.user) {
      openLoginGate('login');
      return;
    }
    const u = window.ATOM_AUTH.user;
    const modal = document.getElementById('authAccountModal');
    document.getElementById('authModalUserDisplay').textContent = u.isOwner
      ? `👑 主人 · ${u.displayName || u.username}`
      : `👤 成员 · ${u.displayName || u.username}`;
    document.getElementById('authModalUserSub').textContent = `登录账号：@${u.username} · 独立云端数据空间`;

    const inviteSec = document.getElementById('authOwnerInviteSection');
    const usersSec = document.getElementById('authOwnerUsersSection');

    if (u.isOwner) {
      inviteSec.hidden = false;
      usersSec.hidden = false;
      document.getElementById('authOwnerInviteInput').value = u.inviteCode || '';
      loadOwnerUsersList();
    } else {
      inviteSec.hidden = true;
      usersSec.hidden = true;
    }

    modal.hidden = false;
    modal.style.setProperty('display', 'flex', 'important');
    modal.style.setProperty('pointer-events', 'auto', 'important');
    modal.style.setProperty('visibility', 'visible', 'important');
    modal.style.setProperty('opacity', '1', 'important');
  }

  function closeAccountModal() {
    const modal = document.getElementById('authAccountModal');
    if (modal) {
      modal.hidden = true;
      modal.style.setProperty('display', 'none', 'important');
      modal.style.setProperty('pointer-events', 'none', 'important');
      modal.style.setProperty('visibility', 'hidden', 'important');
      modal.style.setProperty('opacity', '0', 'important');
    }
  }

  async function loadOwnerUsersList() {
    const listEl = document.getElementById('authOwnerUsersList');
    if (!listEl) return;
    listEl.innerHTML = `<small style="color:var(--muted);">正在读取成员列表…</small>`;
    try {
      const res = await window.fetch('/api/auth/users');
      const data = await res.json();
      const users = data.users || [];
      if (!users.length) {
        listEl.innerHTML = `<small style="color:var(--muted);">暂无成员</small>`;
        return;
      }
      listEl.innerHTML = users.map(item => `
        <div class="auth-member-item">
          <div class="auth-member-info">
            <strong>${item.isOwner ? '👑 ' : '👤 '}${escapeText(item.displayName || item.username)} <span style="font-weight:normal;color:var(--muted);">(@${escapeText(item.username)})</span></strong>
            <small>${item.isOwner ? '工作台主人 · 拥有最高管理权限' : `注册时间：${escapeText((item.createdAt || '').slice(0, 10) || '近期')}`}</small>
          </div>
          ${item.isOwner ? '' : `<button type="button" class="auth-danger-btn" data-remove-user="${escapeText(item.id)}" data-remove-name="${escapeText(item.displayName || item.username)}">移除</button>`}
        </div>
      `).join('');
    } catch (e) {
      listEl.innerHTML = `<small style="color:var(--red);">读取失败</small>`;
    }
  }

  function enterGuestMode() {
    sessionStorage.setItem(GUEST_MODE_KEY, '1');
    // 重置游客沙盒缓存为最新静态示例数据，确保干净且绝不触碰真实数据
    localStorage.removeItem('daily_atlas_state_v2_guest');
    window.ATOM_AUTH.isGuest = true;
    window.ATOM_AUTH.authenticated = false;
    window.ATOM_AUTH.user = null;
    closeLoginGate();
    closeAccountModal();
    renderUserBadges();
    if (typeof window.onAtomEnterGuest === 'function') {
      window.onAtomEnterGuest();
    }
  }

  async function logout() {
    try {
      await window.fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_CACHE_KEY);
    sessionStorage.removeItem(GUEST_MODE_KEY);
    window.ATOM_AUTH.authenticated = false;
    window.ATOM_AUTH.isGuest = false;
    window.ATOM_AUTH.user = null;
    closeAccountModal();
    renderUserBadges();
    if (typeof window.onAtomAuthRequired === 'function') {
      window.onAtomAuthRequired();
    }
    openLoginGate('login');
  }

  function bindAuthDOMEvents() {
    document.getElementById('guestBannerLoginBtn')?.addEventListener('click', () => {
      openLoginGate('login');
    });

    document.getElementById('authSwitchModeBtn')?.addEventListener('click', () => {
      if (currentGateMode === 'login') {
        setGateMode(!window.ATOM_AUTH.initialized ? 'init' : 'register');
      } else {
        setGateMode('login');
      }
    });

    document.getElementById('authEnterGuestBtn')?.addEventListener('click', () => {
      enterGuestMode();
    });

    document.getElementById('authCloseAccountModalBtn')?.addEventListener('click', closeAccountModal);
    document.getElementById('authAccountModal')?.addEventListener('click', e => {
      if (e.target.id === 'authAccountModal') closeAccountModal();
    });

    document.getElementById('authLogoutBtn')?.addEventListener('click', logout);

    // 登录 / 注册 / 初始化提交
    document.getElementById('authGateForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const errEl = document.getElementById('authGateError');
      const submitBtn = document.getElementById('authSubmitBtn');
      errEl.hidden = true;

      const username = document.getElementById('authUsernameInput').value.trim();
      const password = document.getElementById('authPasswordInput').value;
      const displayName = document.getElementById('authDisplayNameInput').value.trim();
      const inviteCode = document.getElementById('authInviteCodeInput').value.trim();

      const endpoint = (currentGateMode === 'init' || currentGateMode === 'register')
        ? '/api/auth/register'
        : '/api/auth/login';

      submitBtn.disabled = true;
      const origText = submitBtn.textContent;
      submitBtn.textContent = '正在验证身份…';

      try {
        const res = await window.fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, displayName, inviteCode })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) {
          throw new Error(data.error || '认证失败，请检查输入信息');
        }

        if (data.token) {
          localStorage.setItem(TOKEN_KEY, data.token);
        }
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(data.user));
        sessionStorage.removeItem(GUEST_MODE_KEY);

        window.ATOM_AUTH.initialized = true;
        window.ATOM_AUTH.authenticated = true;
        window.ATOM_AUTH.isGuest = false;
        window.ATOM_AUTH.user = data.user;
        lastAuthSuccessTime = Date.now();

        closeLoginGate();
        renderUserBadges();

        if (typeof window.onAtomAuthSuccess === 'function') {
          window.onAtomAuthSuccess(data.user);
        }
      } catch (err) {
        errEl.textContent = err.message || '网络异常，请稍后重试';
        errEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });

    // 修改密码
    document.getElementById('authChangePwdForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.currentTarget;
      const feedback = document.getElementById('authPwdFeedback');
      const oldPassword = form.elements.oldPassword.value;
      const newPassword = form.elements.newPassword.value;
      feedback.textContent = '正在提交…';
      feedback.style.color = 'var(--muted)';
      try {
        const res = await window.fetch('/api/auth/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldPassword, newPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '密码修改失败');
        form.reset();
        feedback.textContent = '✅ 密码已更新';
        feedback.style.color = 'var(--sage)';
      } catch (err) {
        feedback.textContent = '❌ ' + err.message;
        feedback.style.color = 'var(--red)';
      }
    });

    // 复制与保存邀请码
    document.getElementById('authCopyInviteBtn')?.addEventListener('click', () => {
      const val = document.getElementById('authOwnerInviteInput')?.value || '';
      const fb = document.getElementById('authInviteFeedback');
      if (!val) return;
      navigator.clipboard.writeText(val).then(() => {
        if (fb) fb.textContent = '✅ 邀请码已复制到剪贴板';
      });
    });

    document.getElementById('authSaveInviteBtn')?.addEventListener('click', async () => {
      const input = document.getElementById('authOwnerInviteInput');
      const fb = document.getElementById('authInviteFeedback');
      const inviteCode = (input?.value || '').trim();
      if (!inviteCode) return;
      try {
        const res = await window.fetch('/api/auth/invite-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inviteCode })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '保存失败');
        if (window.ATOM_AUTH.user) {
          window.ATOM_AUTH.user.inviteCode = data.inviteCode;
          localStorage.setItem(USER_CACHE_KEY, JSON.stringify(window.ATOM_AUTH.user));
        }
        if (fb) {
          fb.style.color = 'var(--sage)';
          fb.textContent = '✅ 新邀请码已生效';
        }
      } catch (err) {
        if (fb) {
          fb.style.color = 'var(--red)';
          fb.textContent = '❌ ' + err.message;
        }
      }
    });

    // 移除成员
    document.getElementById('authOwnerUsersList')?.addEventListener('click', async e => {
      const btn = e.target.closest('[data-remove-user]');
      if (!btn) return;
      const uid = btn.dataset.removeUser;
      const uname = btn.dataset.removeName;
      if (!confirm(`确定要移除成员「${uname}」及其关联数据吗？`)) return;
      try {
        const res = await window.fetch('/api/auth/users/' + encodeURIComponent(uid), { method: 'DELETE' });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || '移除失败');
        }
        loadOwnerUsersList();
      } catch (err) {
        alert(err.message);
      }
    });
  }

  // ================= 启动自检流程 =================
  async function bootstrapAuth() {
    ensureAuthDOM();

    // 若当前在当前标签页已明确选择游客体验模式
    if (window.ATOM_AUTH.isGuest) {
      renderUserBadges();
      if (typeof window.onAtomEnterGuest === 'function') {
        window.onAtomEnterGuest();
      }
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await window.fetch('/api/auth/me', { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        window.ATOM_AUTH.initialized = Boolean(data.initialized);
        if (data.authenticated && data.user) {
          window.ATOM_AUTH.authenticated = true;
          window.ATOM_AUTH.isGuest = false;
          window.ATOM_AUTH.user = data.user;
          lastAuthSuccessTime = Date.now();
          localStorage.setItem(USER_CACHE_KEY, JSON.stringify(data.user));
          closeLoginGate();
          renderUserBadges();
          if (typeof window.onAtomAuthSuccess === 'function') {
            window.onAtomAuthSuccess(data.user);
          }
          return;
        } else {
          // 未认证：清除失效缓存并弹出对应模式门禁
          window.ATOM_AUTH.authenticated = false;
          window.ATOM_AUTH.user = null;
          localStorage.removeItem(TOKEN_KEY);
          renderUserBadges();
          if (typeof window.onAtomAuthRequired === 'function') {
            window.onAtomAuthRequired();
          }
          openLoginGate(data.initialized ? 'login' : 'init');
          return;
        }
      }
    } catch (err) {
      // 完全断网或超时保护：若本地已有 token 与缓存用户，则允许离线进入
      const savedToken = localStorage.getItem(TOKEN_KEY);
      if (savedToken && cachedUser) {
        window.ATOM_AUTH.authenticated = true;
        window.ATOM_AUTH.user = cachedUser;
        closeLoginGate();
        renderUserBadges();
        if (typeof window.onAtomAuthSuccess === 'function') {
          window.onAtomAuthSuccess(cachedUser);
        }
        return;
      }
    }

    // 兜底：展示登录门禁
    if (typeof window.onAtomAuthRequired === 'function') {
      window.onAtomAuthRequired();
    }
    openLoginGate(window.ATOM_AUTH.initialized ? 'login' : 'init');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapAuth);
  } else {
    bootstrapAuth();
  }
})();
