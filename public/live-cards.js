(() => {
  'use strict';

  const KIND_INFO = {
    parcel: { label: '快递取件', emoji: '📦', accent: '#FBBF24' },
    food: { label: '餐饮取餐', emoji: '🧋', accent: '#FB923C' },
    train: { label: '火车高铁', emoji: '🚄', accent: '#38BDF8' },
    flight: { label: '航班动态', emoji: '✈️', accent: '#60A5FA' },
    ticket: { label: '电影演出', emoji: '🎬', accent: '#A78BFA' },
    medicine: { label: '用药提醒', emoji: '💊', accent: '#34D399' }
  };

  const VOUCHER_INFO = { label: '团购核销', emoji: '🎫', accent: '#2DD4BF' };
  const URGENT_HEX = '#FB7185';

  function resolveKindMeta(item) {
    if (!item) return { label: '实时提醒', emoji: '⚡', accent: '#38BDF8' };
    const isVoucher = item.kind === 'ticket' && item.details?.subtype === 'voucher';
    const base = isVoucher ? VOUCHER_INFO : (KIND_INFO[item.kind] || { label: '实时提醒', emoji: '⚡', accent: '#94A3B8' });
    const customHex = (typeof item.accent_hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(item.accent_hex)) ? item.accent_hex : base.accent;
    return { ...base, accent: customHex };
  }

  const SAMPLES = [
    {
      label: '📦 菜鸟驿站',
      text: '【菜鸟驿站】您的顺丰快递(尾号8821)已到菜鸟驿站(南门3号店)，地址：北苑A栋楼下东侧，A架2层，取件码3-2-1048，请及时取件。'
    },
    {
      label: '📦 丰巢智能柜',
      text: '【丰巢】凭取件码882914至西区2栋门口丰巢智能柜2号柜B区12格取中通包裹。'
    },
    {
      label: '🧋 霸王茶姬',
      text: '霸王茶姬(万达店) 订单制作中，取茶码 A086，商品：伯牙绝弦(少冰)，预计 15:20 可取，请前往自取台'
    },
    {
      label: '🚄 G1234高铁',
      text: `【铁路12306】您购买的${new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)} G1234次 深圳北23:10开-广州南23:46到，05车12F号，检票口B12。`
    },
    {
      label: '✈️ 携程吉祥航班',
      text: '1月4日 周一 前往 新加坡\nAI行程规划\n吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 XUE/HAO 预订号 PHNYJX\n在线选座 行李规定 退改政策'
    },
    {
      label: '✈️ 亚航航班',
      text: `【航旅纵横】亚航 AK520 ${new Date(Date.now() + 32 * 3600000).toISOString().slice(0, 10)} 吉隆坡T2 16:40起飞 - 广州T2 20:55到达，登机口 G18，值机柜台 L12，座位 12A。`
    },
    {
      label: '🎬 猫眼电影票',
      text: `【猫眼电影】《星际穿越》${new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)} 22:30 万达影城(南山店) IMAX 3号厅 7排08座，取票码 849201`
    },
    {
      label: '🎫 美团团购券',
      text: '【美团团购】太二酸菜鱼双人套餐券，券码 6291 8832，万象城店可用，有效期至 2027-01-20'
    },
    {
      label: '🎟️ 抖音核销券',
      text: '抖音团购：星聚会KTV 3小时欢唱代金券，核销码 DY884920，有效期至 2027-01-15'
    }
  ];

  const state = {
    cards: [],
    deck: [],
    lockSummary: [],
    history: [],
    pendingLinks: [],
    medicinePlans: [],
    brandLinks: [],
    financeHints: [],
    stats: { active_count: 0, deck_count: 0, urgent_count: 0, by_kind: {} },
    deckIndex: 0,
    focusedParcelId: '',
    islandExpanded: true,
    activeTab: 'cards',
    kindFilter: 'all',
    showManualForm: false,
    schedulingCardId: '',
    loading: false,
    lastMsg: ''
  };

  const esc = s => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  function formatCountdown(isoStr, compact = false) {
    if (!isoStr) return '';
    const diff = Date.parse(isoStr) - Date.now();
    if (!Number.isFinite(diff)) return '';
    if (diff <= 0) {
      const over = Math.abs(Math.floor(diff / 60000));
      if (compact) return over > 0 ? '已到点' : '现在';
      return over > 0 ? `已到点 ${over}m` : '现在';
    }
    const totalMins = Math.max(1, Math.ceil(diff / 60000));
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hrs >= 24) return `${Math.floor(hrs / 24)}天后`;
    if (hrs > 0) {
      return compact ? `${hrs}h${mins > 0 ? `${mins}m` : ''}` : `剩 ${hrs}h ${String(mins).padStart(2, '0')}m`;
    }
    return compact ? `${mins}m` : `剩 ${mins} 分钟`;
  }

  function currentDeckItem() {
    if (!state.deck.length) return null;
    if (state.deckIndex >= state.deck.length) state.deckIndex = 0;
    if (state.deckIndex < 0) state.deckIndex = state.deck.length - 1;
    return state.deck[state.deckIndex];
  }

  function safeHref(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    if (/^(?:https?:|dianping:|imeituan:|snssdk1128:|xhsdiscover:|ctripwireless:|ctrip:|fliggy:|openapp\.jdmobile:|pinduoduo:|diditaxi:|taobao:|fleamarket:|iosamap:|grab:|cn\.12306:|cainiao:|sfexpress:|umetrip:|taopiaopiao:|meituanmovie:|alipays:|weixin:|eleme:|damai:|qunariphone:|variflight:|luckincoffee:|mcdonaldscn:|kfcapp:|wdkhema:|dewuapp:|hellobike:|baidumap:|maps:|shoebox:|shopeemy:|shopee:|lazada:|foodpanda:|klook:|tngdwallet:)/i.test(s)) {
      return s;
    }
    return '';
  }

  function renderJumpButtons(item, btnClass, extraStyle = '') {
    const rawLink = String(item.deep_link || '').trim();
    const isWxHash = rawLink.startsWith('#小程序://');
    const href = isWxHash ? 'weixin://' : safeHref(rawLink);
    const navHref = safeHref(item.nav_link);
    const jumpLabel = item.deep_link_label || '打开原App';
    const copyCode = (item.primary_code && !/^(?:待核销|1次|待取件)$/.test(item.primary_code)) ? item.primary_code : '';
    const styleAttr = extraStyle ? ` style="${extraStyle}"` : '';
    const jumpBtn = href
      ? `<a class="${btnClass}"${styleAttr} href="${esc(href)}" target="_blank" rel="noopener" data-lc-jump="1" data-copy-code="${esc(copyCode)}" data-wx-hash="${esc(isWxHash ? rawLink : '')}" data-app-label="${esc(jumpLabel)}">↗ ${esc(jumpLabel)}</a>`
      : '';
    const navBtn = (navHref && !href.toLowerCase().startsWith('iosamap:'))
      ? `<a class="${btnClass}"${styleAttr} href="${esc(navHref)}" target="_blank" rel="noopener" data-lc-jump="1" data-copy-code="" data-wx-hash="" data-app-label="打开高德地图" title="高德导航：${esc(item.nav_label || '')}">🧭 导航</a>`
      : '';
    return `${jumpBtn}${navBtn}`;
  }

  function updateBadge() {
    const badge = document.getElementById('navLiveBadge');
    if (!badge) return;
    const count = state.stats?.active_count || state.cards.length || 0;
    badge.textContent = String(count);
    badge.hidden = count <= 0;
  }

  function notifyToast(msg) {
    if (!msg) return;
    if (window.AtomApp?.toast) window.AtomApp.toast(msg);
    else if (typeof window.toast === 'function') window.toast(msg);
  }

  async function api(url, options = {}) {
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || data.message || `请求失败 (${resp.status})`);
    return data;
  }

  async function refresh() {
    if (!window.ATOM_AUTH?.authenticated || window.ATOM_AUTH.isGuest) {
      state.cards = [];
      state.deck = [];
      state.lockSummary = [];
      updateBadge();
      renderAll();
      return;
    }
    state.loading = true;
    try {
      const data = await api('/api/live-cards');
      state.cards = (data.cards || []).filter(c => c.kind !== 'queue');
      state.deck = (data.deck || []).filter(d => d.kind !== 'queue');
      state.lockSummary = data.lock_screen_summary || [];
      state.history = (data.history || []).filter(h => h.kind !== 'queue');
      state.pendingLinks = (data.pending_links || []).filter(p => p.kind !== 'queue');
      state.medicinePlans = data.medicine_plans || [];
      state.brandLinks = data.brand_links || [];
      state.financeHints = data.recent_finance_hints || [];
      state.stats = data.stats || { active_count: state.cards.length, deck_count: state.deck.length, urgent_count: 0, by_kind: {} };
      if (state.deckIndex >= state.deck.length) state.deckIndex = 0;
      const activeDeck = currentDeckItem();
      if (!activeDeck || !activeDeck.is_bundle || !activeDeck.items?.some(p => p.id === state.focusedParcelId)) {
        state.focusedParcelId = '';
      }
      updateBadge();
      renderAll();
    } catch (err) {
      console.warn('[live-cards] refresh failed:', err.message);
    } finally {
      state.loading = false;
    }
  }

  function renderManualFormHtml() {
    if (!state.showManualForm) return '';
    return `
      <form id="lcManualForm" class="lc-inline-form" style="margin-top:10px;margin-bottom:0;">
        <select class="lc-input" name="kind">
          <option value="parcel">📦 快递取件</option>
          <option value="food">🧋 餐饮取餐</option>
          <option value="train">🚄 火车高铁</option>
          <option value="flight">✈️ 航班信息</option>
          <option value="ticket">🎬 电影演出</option>
          <option value="medicine">💊 用药提醒</option>
        </select>
        <input class="lc-input" name="title" placeholder="标题/驿站/门店" required>
        <input class="lc-input" name="primary_code" placeholder="核心码（取件码/取餐码/检票口）" required>
        <input class="lc-input" name="subtitle" placeholder="地点/柜号/详情">
        <button type="submit" class="btn primary compact" style="min-height:42px;">写入卡片</button>
      </form>`;
  }

  function ensureLiveDrawer() {
    let backdrop = document.getElementById('lcDrawerBackdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'lcDrawerBackdrop';
      backdrop.className = 'atom-drawer-backdrop';
      backdrop.addEventListener('click', closeLiveDrawer);
      document.body.appendChild(backdrop);
    }

    let drawer = document.getElementById('lcIngestDrawer');
    if (!drawer) {
      drawer = document.createElement('aside');
      drawer.id = 'lcIngestDrawer';
      drawer.className = 'atom-form-drawer lc-ingest-drawer';
      drawer.setAttribute('aria-label', '粘贴解析与录入实时卡片');
      drawer.innerHTML = `
        <button type="button" class="atom-drawer-close-btn" data-lc-action="close-drawer" aria-label="收起录卡抽屉">×</button>
        <div class="panel-head">
          <div>
            <p class="eyebrow">实时动态录入</p>
            <h2>粘贴解析 &amp; 6 类场景试跑</h2>
          </div>
          <span class="lc-subchip">零假进度 · 自动去重</span>
        </div>
        <div class="lc-sample-pills">
          ${SAMPLES.map((s, i) => `<button type="button" class="lc-sample-btn" data-lc-action="fill-sample" data-idx="${i}">${esc(s.label)}</button>`).join('')}
        </div>
        <form id="lcIngestForm">
          <textarea class="lc-textarea" id="lcRawInput" name="text" rows="4" placeholder="任意 App 通用：粘贴快递短信（取件码/驿站/地点/柜号）、奶茶取餐码、高铁/航班、电影票、美团/抖音/小红书团购券或用药文本…"></textarea>
          <div class="lc-input-row">
            <input class="lc-input" id="lcUrlInput" name="url" placeholder="可选：原订单 / 核销详情网页链接">
            <button type="submit" class="btn primary" style="min-height:42px;padding:0 16px;white-space:nowrap;">⚡ 识别并上卡</button>
          </div>
        </form>
        <div style="margin-top:10px;font-size:11.5px;color:var(--atom-ink-sub);line-height:1.5;">
          💡 <b>一拍双用接口：</b>快捷指令请求 <code>POST /api/shortcut/capture</code> 时，系统会自动判断「只建卡片 / 只记账 / 记账+建卡+联动日程同步完成」。
        </div>
        <div style="margin-top:12px;">
          <button type="button" class="btn ghost compact" id="lcToggleManualBtn" data-lc-action="toggle-manual" style="min-height:32px;padding:0 12px;font-size:12px;">+ 手动精确录卡 ▼</button>
          <div id="lcManualFormBox"></div>
        </div>
      `;
      document.body.appendChild(drawer);
    }
    return { backdrop, drawer };
  }

  function openLiveDrawer() {
    document.querySelectorAll('.atom-form-drawer.open').forEach(el => {
      if (el.id !== 'lcIngestDrawer') el.classList.remove('open');
    });
    document.querySelectorAll('.atom-drawer-backdrop.open').forEach(el => {
      if (el.id !== 'lcDrawerBackdrop') el.classList.remove('open');
    });
    const { backdrop, drawer } = ensureLiveDrawer();
    backdrop.classList.add('open');
    drawer.scrollTop = 0;
    drawer.classList.add('open');
    document.documentElement.classList.add('atom-drawer-open');
    setTimeout(() => {
      try { document.getElementById('lcRawInput')?.focus({ preventScroll: true }); } catch {}
    }, 220);
  }

  function closeLiveDrawer() {
    const backdrop = document.getElementById('lcDrawerBackdrop');
    const drawer = document.getElementById('lcIngestDrawer');
    drawer?.classList.remove('open');
    backdrop?.classList.remove('open');
    if (!document.querySelector('.atom-form-drawer.open')) {
      document.documentElement.classList.remove('atom-drawer-open');
    }
  }

  function syncManualFormBox() {
    const box = document.getElementById('lcManualFormBox');
    const btn = document.getElementById('lcToggleManualBtn');
    if (btn) btn.textContent = state.showManualForm ? '收起手动录卡 ▲' : '+ 手动精确录卡 ▼';
    if (box) box.innerHTML = renderManualFormHtml();
  }

  function renderDashboardCard() {
    const host = document.getElementById('dashboardLiveCard');
    if (!host) return;
    const isGuest = !window.ATOM_AUTH?.authenticated || window.ATOM_AUTH.isGuest;
    if (isGuest) {
      host.innerHTML = `<div class="live-dash-head"><h2 class="live-dash-title">⚡ 实时动态 · 锁屏与灵动岛中心</h2><button type="button" class="text-btn" data-nav="live">查看模块 →</button></div><div class="live-dash-row"><span style="font-size:12.5px;color:var(--atom-ink-sub);">登录后可集中管理快递、取餐码、高铁、航班、电影演出票与每日用药计划，并联动日程与记账。</span></div>`;
      return;
    }

    const top = currentDeckItem();
    const total = state.deck.length;
    const urgentCls = top?.urgent ? 'urgent' : '';

    if (!top) {
      const hint = state.financeHints[0];
      host.innerHTML = `
        <div class="live-dash-head">
          <h2 class="live-dash-title">⚡ 实时动态 <span class="live-dash-pill">暂无待办卡片</span></h2>
          <button type="button" class="text-btn" data-nav="live">粘贴/测试 6 类场景 →</button>
        </div>
        <div class="live-dash-row">
          <span style="font-size:12.5px;color:var(--atom-ink-sub);">${hint ? `💳 检测到刚有一笔「${esc(hint.merchant)}」消费 · ${esc(hint.hint)}` : '短信、iOS 通知或双击截屏写入的快递/取餐/行程会按优先级自动置顶到这里。'}</span>
          <button type="button" class="btn ghost compact" data-lc-action="open-live-drawer-from-dash" style="min-height:30px;padding:0 12px;font-size:12px;">+ 上一张卡</button>
        </div>`;
      return;
    }

    const emoji = top.meta?.emoji || KIND_INFO[top.kind]?.emoji || '⚡';
    const countdown = top.countdown_target ? formatCountdown(top.countdown_target) : '';
    const href = safeHref(top.deep_link);
    const targetId = top.representative_id || top.id;

    host.innerHTML = `
      <div class="live-dash-head">
        <h2 class="live-dash-title">
          ⚡ 实时动态
          <span class="live-dash-pill ${urgentCls}">${esc(top.page_label || `1/${total}`)} · ${esc(top.state_label || top.badge_text)}</span>
          ${state.pendingLinks.length ? `<button type="button" class="live-dash-pill urgent" data-nav="live" style="border:none;cursor:pointer;">🔎 ${state.pendingLinks.length}条待确认关联</button>` : ''}
        </h2>
        <div style="display:flex;align-items:center;gap:8px;">
          ${total > 1 ? `<button type="button" class="btn ghost compact" data-lc-action="prev-deck" style="min-height:28px;padding:0 9px;font-size:11px;">▲</button><button type="button" class="btn ghost compact" data-lc-action="next-deck" style="min-height:28px;padding:0 9px;font-size:11px;">▼</button>` : ''}
          <button type="button" class="text-btn" data-nav="live">展开全部 (${state.cards.length}) →</button>
        </div>
      </div>
      <div class="live-dash-row">
        <div class="live-dash-main">
          <span style="font-size:20px;">${emoji}</span>
          <span class="live-dash-code">${esc(top.primary_code)}</span>
          <div class="live-dash-meta">
            <strong>${esc(top.title)}</strong>
            <span>${esc(top.subtitle || (top.kind === 'parcel' && top.items?.[0]?.details?.location) || '')}</span>
          </div>
        </div>
        <div class="live-dash-actions">
          ${countdown ? `<span class="live-dash-pill" data-lc-countdown="${esc(top.countdown_target)}">${esc(countdown)}</span>` : ''}
          ${href ? `<a class="btn ghost compact" href="${esc(href)}" target="_blank" rel="noopener" style="min-height:30px;padding:0 10px;font-size:11.5px;text-decoration:none;">↗ 直达</a>` : ''}
          <button type="button" class="btn primary compact" data-lc-action="complete" data-id="${esc(targetId)}" style="min-height:30px;padding:0 12px;font-size:11.5px;">✓ 完成</button>
        </div>
      </div>`;
  }

  function resolveFocusedParcel(item) {
    if (!item || item.kind !== 'parcel' || !item.is_bundle || !Array.isArray(item.items) || !state.focusedParcelId) {
      return null;
    }
    const sub = item.items.find(p => p.id === state.focusedParcelId);
    if (!sub) return null;
    const d = sub.details || {};
    const title = sub.title || d.station_name || '快递驿站';
    const subParts = [
      d.location,
      d.cabinet_info,
      d.courier ? `${d.courier}${d.tracking_tail ? `(${d.tracking_tail})` : ''}` : ''
    ].filter(v => v && v !== title);
    return {
      ...item,
      id: sub.id,
      representative_id: sub.id,
      is_bundle: false,
      _focusedFromBundle: true,
      _bundleTotal: item.items.length,
      count: 1,
      title,
      subtitle: subParts.join(' · ') || sub.subtitle || d.station_name || '',
      primary_code: sub.primary_code,
      badge_text: sub.badge_text || '待取件',
      state_label: sub.badge_text || '待取件',
      compact_trailing_text: sub.primary_code,
      deep_link: sub.deep_link || item.deep_link || '',
      deep_link_label: sub.deep_link_label || item.deep_link_label || '',
      nav_link: sub.nav_link || item.nav_link || '',
      nav_label: sub.nav_label || item.nav_label || '',
      details: d,
      items: undefined
    };
  }

  function renderLockCardContent(rawItem) {
    const focused = resolveFocusedParcel(rawItem);
    const item = focused || rawItem;
    const meta = resolveKindMeta(item);
    const emoji = item.meta?.emoji || meta.emoji || '⚡';
    const iconCls = (item.kind === 'ticket' && item.details?.subtype === 'voucher') ? 'voucher' : item.kind;
    const statusCls = item.urgent ? 'urgent' : '';
    const href = safeHref(item.deep_link);
    const countdown = item.countdown_target ? formatCountdown(item.countdown_target) : '';
    const details = item.details || {};
    const targetId = item.representative_id || item.id;

    if (item.kind === 'parcel' && Array.isArray(item.items) && item.items.length > 1) {
      const total = item.items.length;
      const visible = total > 4 ? item.items.slice(0, 3) : item.items.slice(0, 4);
      return `
        <div class="lc-lock-head">
          <div class="lc-lock-brand">
            <span class="lc-kind-ico parcel">${emoji}</span>
            <strong>快递待取 · ${total} 件</strong>
          </div>
          <span class="lc-lock-status ${statusCls}">${esc(item.state_label || `共 ${total} 件待取`)}</span>
        </div>
        <div class="lc-parcel-grid">
          ${visible.map(p => {
            const d = p.details || {};
            const placeText = [d.station_name || p.title, d.cabinet_info || d.courier].filter(Boolean).join(' · ') || p.subtitle || '快递驿站';
            return `
              <div class="lc-parcel-cell">
                <button type="button" class="lc-parcel-cell-main" data-lc-action="focus-parcel" data-id="${esc(p.id)}" title="点此放大查看 ${esc(p.primary_code)}">
                  <span class="lc-parcel-cell-code-row">
                    <span class="lc-parcel-cell-code">${esc(p.primary_code)}</span>
                    <span class="lc-parcel-cell-chev">›</span>
                  </span>
                  <span class="lc-parcel-cell-station">${esc(placeText)}</span>
                </button>
                <button type="button" class="lc-parcel-cell-check" data-lc-action="complete" data-id="${esc(p.id)}" title="标记此件已取">✓</button>
              </div>`;
          }).join('')}
          ${total > 4 ? `
            <div class="lc-parcel-cell lc-parcel-cell-more">
              <strong>+${total - 3} 件</strong>
              <span>在下方卡片查看</span>
            </div>` : ''}
        </div>
        <div class="lc-lock-foot">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${renderJumpButtons(item, 'lc-lock-btn')}
          </div>
          <span style="font-size:11px;color:rgba(246,247,251,0.56);">点取件码可放大单件</span>
        </div>`;
    }

    if (item.kind === 'train' || item.kind === 'flight') {
      const fromName = item.kind === 'train'
        ? (details.from_station || '出发站')
        : `${details.from_airport || '出发'}${details.from_terminal && !String(details.from_airport || '').endsWith(details.from_terminal) ? ' ' + details.from_terminal : ''}`;
      const toName = item.kind === 'train'
        ? (details.to_station || '到达站')
        : `${details.to_airport || '到达'}${details.to_terminal && !String(details.to_airport || '').endsWith(details.to_terminal) ? ' ' + details.to_terminal : ''}`;

      const metrics = [];
      const INVALID_METRIC_RE = /^(待公布|待定|待分配|暂未公布|暂未分配|暂无|无|未知|未选座|未分配|n\/a|tbd|none|null)$/i;
      const NON_CLOCK_LABELS = new Set(['登机口', '值机柜台', '座位', '检票口', '柜台', '站台', '候车室', '行李转盘']);
      const pushM = (l, v) => {
        const clean = String(v || '').trim();
        if (!clean || clean === '—' || clean === '-' || INVALID_METRIC_RE.test(clean)) return;
        if (NON_CLOCK_LABELS.has(l) && /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(clean)) return;
        metrics.push({ l, v: clean });
      };
      if (item.kind === 'train') {
        const seatJoined = [details.carriage, details.seat].filter(Boolean).join(' ');
        if (item.phase === 'boarding' || item.phase === 'in_transit') {
          pushM('席位', seatJoined);
          pushM(details.platform_track ? '站台' : '候车室', details.platform_track || details.waiting_room);
          pushM('检票口', details.check_in_gate);
        } else {
          pushM('检票口', details.check_in_gate);
          pushM('席位', seatJoined);
          pushM(details.platform_track ? '站台' : '候车室', details.platform_track || details.waiting_room);
        }
        pushM('席别', details.seat_class);
      } else {
        const checkedIn = ['已值机', '正在登机', '登机中', '即将登机', '催促登机'].includes(details.ticket_status || '');
        const nearFlight = item.minutes_to_event !== null && item.minutes_to_event !== undefined && item.minutes_to_event <= 180 && item.minutes_to_event >= -30;
        const isLanded = item.phase === 'landed' || (item.minutes_to_event !== null && item.minutes_to_event !== undefined && item.minutes_to_event < -30);
        if (isLanded) {
          pushM('行李转盘', details.baggage_carousel);
          pushM('到达航站楼', details.to_terminal);
          pushM('座位', details.seat);
        } else if (item.phase === 'boarding_seat') {
          pushM('座位', details.seat);
          pushM('登机口', details.boarding_gate);
          pushM('登机时间', details.boarding_time);
        } else if (item.phase === 'boarding_gate' || checkedIn || nearFlight) {
          pushM('登机口', details.boarding_gate);
          pushM('登机时间', details.boarding_time);
          pushM('座位', details.seat);
          pushM('值机柜台', details.checkin_counter);
        } else {
          pushM('值机柜台', details.checkin_counter);
          pushM('登机口', details.boarding_gate);
          pushM('舱位', details.cabin_class);
          pushM('座位', details.seat);
        }
      }

      const routeCode = item.kind === 'flight' ? (details.flight_no || item.primary_code) : (details.train_no || item.primary_code);
      const brandLabel = item.kind === 'flight'
        ? `${details.airline || '航班出行'}${routeCode ? ' ' + routeCode : ''}`
        : `${item.title}`;
      const rightStatus = details.event_date_label
        ? `${details.event_date_label}${details.ticket_status ? ' · ' + details.ticket_status : ''}`
        : (item.state_label || item.badge_text);

      let metaHtml = '';
      if (metrics.length >= 4) {
        metaHtml = `<div class="lc-metric-quad">${metrics.slice(0, 4).map(m => `<div class="lc-trio-cell"><small>${esc(m.l)}</small><strong>${esc(m.v)}</strong></div>`).join('')}</div>`;
      } else if (metrics.length > 0) {
        metaHtml = `<div class="lc-metric-trio" style="grid-template-columns:repeat(${metrics.length},minmax(0,1fr));">${metrics.map(m => `<div class="lc-trio-cell"><small>${esc(m.l)}</small><strong>${esc(m.v)}</strong></div>`).join('')}</div>`;
      } else if (details.passenger || details.booking_ref) {
        metaHtml = `
          <div class="lc-boarding-strip">
            ${details.passenger ? `<span><small>${item.kind === 'train' ? '乘车人' : '出行人'}</small><b>${esc(details.passenger)}</b></span>` : '<span></span>'}
            ${details.booking_ref ? `<span><small>${item.kind === 'train' ? '取票号' : '预订号'}</small><b class="mono">${esc(details.booking_ref)}</b></span>` : ''}
          </div>`;
      }

      return `
        <div class="lc-lock-head">
          <div class="lc-lock-brand">
            <span class="lc-kind-ico ${esc(iconCls)}">${emoji}</span>
            <strong>${esc(brandLabel)}</strong>
          </div>
          <span class="lc-lock-status ${statusCls}">${esc(rightStatus)}</span>
        </div>
        <div class="lc-route-track">
          <div class="lc-route-stop">
            <div class="lc-route-time">${esc(details.depart_time || '--:--')}</div>
            <div class="lc-route-place">${esc(fromName)}</div>
          </div>
          <div class="lc-route-mid">
            <div class="lc-route-line"><span>${emoji}</span></div>
            ${details.duration ? `<div class="lc-route-dur">${esc(details.duration)}</div>` : ''}
          </div>
          <div class="lc-route-stop" style="text-align:right;">
            <div class="lc-route-time">${esc(details.arrive_time || '--:--')}</div>
            <div class="lc-route-place">${esc(toName)}</div>
          </div>
        </div>
        ${metaHtml}
        <div class="lc-lock-foot">
          ${countdown ? `<span class="lc-countdown-val" data-lc-countdown="${esc(item.countdown_target)}">${esc(countdown)}</span>` : `<span style="font-size:11px;color:rgba(246,247,251,0.58);">${esc(details.event_date || '')}</span>`}
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${renderJumpButtons(item, 'lc-lock-btn')}
            <button type="button" class="lc-lock-btn primary" data-lc-action="complete" data-id="${esc(targetId)}">✓ 已完成</button>
          </div>
        </div>`;
    }

    const nonRouteSpecs = (() => {
      const d = details || {};
      const list = [];
      const addChip = (l, v) => {
        const clean = String(v ?? '').trim();
        if (!clean || clean === '—' || clean === '-' || /^(待公布|暂无|无|未知|待定)$/i.test(clean)) return;
        list.push({ l, v: clean });
      };
      if (item.kind === 'food') {
        addChip('取餐点', d.pickup_spot);
        addChip('餐品', d.items);
        if (item.state_label !== '请取餐' && d.food_status !== 'ready') {
          addChip('预计可取', d.estimated_pickup_time);
        }
        addChip('门店', d.store_name);
      } else if (item.kind === 'parcel') {
        addChip('柜号', d.cabinet_info);
        addChip('快递', d.courier);
        addChip('地点', d.location);
        addChip('状态', d.pickup_status);
      } else if (item.kind === 'ticket') {
        if (d.subtype === 'voucher') {
          if (d.remaining_count > 0) addChip('可用张数', `余 ${d.remaining_count} 张`);
          addChip('有效期', d.valid_until);
          addChip('门店', d.venue);
          addChip('平台', d.platform);
        } else {
          addChip('开场', d.start_time);
          addChip('影厅', d.hall);
          addChip('座位', d.seat);
          addChip('影院', d.venue);
        }
      } else if (item.kind === 'medicine') {
        addChip('剂量', d.dosage);
        addChip('时机', d.timing_note);
        addChip('定时', d.schedule_time);
      }
      return list.slice(0, 3);
    })();

    return `
      <div class="lc-lock-head">
        <div class="lc-lock-brand">
          <span class="lc-kind-ico ${esc(iconCls)}">${emoji}</span>
          ${item._focusedFromBundle
            ? `<button type="button" class="lc-lock-back-btn" data-lc-action="unfocus-parcel">← 全部${item._bundleTotal}件</button>`
            : `<strong>${esc(meta.label)}</strong>`}
        </div>
        <span class="lc-lock-status ${statusCls}">${esc(item.state_label || item.badge_text || meta.label)}</span>
      </div>
      <div class="lc-lock-voucher-row">
        <div class="lc-lock-voucher-left">
          <div class="lc-lock-voucher-title">${esc(item.title)}</div>
          <div class="lc-lock-voucher-sub">${esc(item.subtitle || '点击下方直达或完成后打勾消卡')}</div>
        </div>
        ${item.primary_code ? `<span class="lc-lock-code-pill ${statusCls}">${esc(item.primary_code)}</span>` : ''}
      </div>
      ${nonRouteSpecs.length ? `<div class="lc-metric-trio" style="grid-template-columns:repeat(${nonRouteSpecs.length},minmax(0,1fr));">${nonRouteSpecs.map(c => `<div class="lc-trio-cell"><small>${esc(c.l)}</small><strong>${esc(c.v)}</strong></div>`).join('')}</div>` : ''}
      <div class="lc-lock-foot">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${renderJumpButtons(item, 'lc-lock-btn')}
        </div>
        <button type="button" class="lc-lock-btn primary" data-lc-action="complete" data-id="${esc(targetId)}">✓ ${item.kind === 'medicine' ? '已服药' : '已完成'}</button>
      </div>`;
  }

  function astroAvatarSrc(item) {
    if (!item) return '/assets/astro-daozai-happy.png';
    if (item.urgent) return '/assets/astro-daozai-focused.png';
    if (item.kind === 'food') return '/assets/astro-daozai-wink.png';
    return '/assets/astro-daozai.png';
  }

  function renderDynamicIslandAndLock(rawItem) {
    const astroSrc = astroAvatarSrc(rawItem);
    if (!rawItem) {
      return `
        <div class="lc-island-stage">
          <div class="lc-island-pill">
            <div class="lc-island-compact-row">
              <span class="lc-island-leading"><img class="lc-island-astro" src="${astroSrc}" alt="阿童木">日常集 Live</span>
              <span class="lc-island-camera" aria-hidden="true"></span>
              <span class="lc-island-trailing" style="color:rgba(255,255,255,0.55);">空闲中</span>
            </div>
          </div>
          <span style="font-size:11.5px;color:var(--atom-ink-sub);text-align:center;">点上方「＋ 粘贴 / 录入实时卡片」试跑 6 类场景，这里会实时呈现阿童木灵动岛 &amp; 锁屏卡片</span>
        </div>`;
    }

    const item = resolveFocusedParcel(rawItem) || rawItem;
    const meta = resolveKindMeta(item);
    const total = state.deck.length;
    const emoji = item.meta?.emoji || meta.emoji || '⚡';
    const showDynamicHm = item.countdown_mode === 'hm_no_seconds' && item.countdown_target;
    const countdownCompact = showDynamicHm ? formatCountdown(item.countdown_target, true) : '';
    const d = item.details || {};
    const isRouteItem = (item.kind === 'flight' || item.kind === 'train') && (d.from_airport || d.from_station || d.to_airport || d.to_station);
    const routeCode = item.kind === 'flight' ? (d.flight_no || item.primary_code) : (d.train_no || item.primary_code);
    const leadingText = isRouteItem ? `${d.airline || (item.kind === 'train' ? '高铁' : '航班')} ${routeCode}`.trim() : `${emoji} ${item.title}`;
    const trailing = countdownCompact || item.compact_trailing_text || (isRouteItem ? routeCode : (item.badge_text || item.primary_code));
    const targetId = item.representative_id || item.id;
    const fromPlace = item.kind === 'flight'
      ? `${d.from_airport || '出发'}${d.from_terminal && !String(d.from_airport || '').endsWith(d.from_terminal) ? ' ' + d.from_terminal : ''}`
      : (d.from_station || '出发站');
    const toPlace = item.kind === 'flight'
      ? `${d.to_airport || '到达'}${d.to_terminal && !String(d.to_airport || '').endsWith(d.to_terminal) ? ' ' + d.to_terminal : ''}`
      : (d.to_station || '到达站');
    const isBundleOverview = item.kind === 'parcel' && Array.isArray(item.items) && item.items.length > 1;

    return `
      <div class="lc-island-stage">
        <div class="lc-island-pill ${state.islandExpanded ? 'expanded' : ''}" style="--lc-accent:${esc(meta.accent)};" data-lc-action="toggle-island" title="点击切换收起/展开灵动岛">
          <div class="lc-island-compact-row">
            <span class="lc-island-leading"><img class="lc-island-astro" src="${astroSrc}" alt="阿童木">${esc(leadingText)}</span>
            <span class="lc-island-camera" aria-hidden="true"></span>
            <span class="lc-island-trailing ${item.urgent ? 'urgent' : ''}" ${showDynamicHm ? `data-lc-countdown="${esc(item.countdown_target)}" data-lc-countdown-compact="1"` : ''}>${esc(trailing)}</span>
          </div>
          ${state.islandExpanded ? `
            <div class="lc-island-expanded-body">
              ${isRouteItem ? `
                <div class="lc-island-route">
                  <div>
                    <div class="lc-island-rtime">${esc(d.depart_time || '--:--')}</div>
                    <div class="lc-island-rplace">${esc(fromPlace)}</div>
                  </div>
                  <div class="lc-island-rmid">
                    <span>${emoji}</span>
                    ${d.duration ? `<small>${esc(d.duration)}</small>` : ''}
                  </div>
                  <div style="text-align:right;">
                    <div class="lc-island-rtime">${esc(d.arrive_time || '--:--')}</div>
                    <div class="lc-island-rplace">${esc(toPlace)}</div>
                  </div>
                </div>
                <div class="lc-island-exp-foot">
                  <span style="font-size:11px;color:rgba(248,249,251,0.78);">${d.boarding_gate ? `登机口 <b>${esc(d.boarding_gate)}</b>` : (d.check_in_gate ? `检票口 <b>${esc(d.check_in_gate)}</b>` : (d.booking_ref ? `预订号 <b>${esc(d.booking_ref)}</b>` : esc(d.event_date_label || '')))}${d.passenger ? ` · ${esc(d.passenger)}` : ''}</span>
                  <div style="display:flex;gap:6px;align-items:center;" onclick="event.stopPropagation()">
                    ${total > 1 ? `<button type="button" class="lc-island-btn" data-lc-action="prev-deck">▲</button><button type="button" class="lc-island-btn" data-lc-action="next-deck">▼</button>` : ''}
                    ${renderJumpButtons(item, 'lc-island-btn')}
                    <button type="button" class="lc-island-btn done" data-lc-action="complete" data-id="${esc(targetId)}">✓</button>
                  </div>
                </div>
              ` : isBundleOverview ? `
                <div style="font-size:13px;font-weight:700;color:#fff;">共 ${item.items.length} 件待取 · 点码看单件</div>
                <div class="lc-island-bundle-pills" onclick="event.stopPropagation()">
                  ${item.items.slice(0, 3).map(p => `<button type="button" class="lc-island-bundle-pill" data-lc-action="focus-parcel" data-id="${esc(p.id)}">${esc(p.primary_code)}</button>`).join('')}
                  ${item.items.length > 3 ? `<span class="lc-island-bundle-more">+${item.items.length - 3}件</span>` : ''}
                </div>
                <div class="lc-island-exp-foot" onclick="event.stopPropagation()">
                  <div style="display:flex;gap:6px;align-items:center;">
                    ${renderJumpButtons(item, 'lc-island-btn')}
                    ${total > 1 ? `<button type="button" class="lc-island-btn" data-lc-action="prev-deck">▲ 上一张</button><button type="button" class="lc-island-btn" data-lc-action="next-deck">▼ 下一张</button>` : ''}
                  </div>
                </div>
              ` : `
                <div class="lc-island-exp-top">
                  <div style="min-width:0;flex:1;">
                    <div style="font-size:13.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.title)}</div>
                    <div class="lc-island-exp-sub">${esc(item.subtitle || '')}</div>
                  </div>
                  <span class="lc-island-exp-code">${esc(item.primary_code)}</span>
                </div>
                <div class="lc-island-exp-foot" onclick="event.stopPropagation()">
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    ${item._focusedFromBundle ? `<button type="button" class="lc-lock-back-btn" data-lc-action="unfocus-parcel">← 全部${item._bundleTotal}件</button>` : ''}
                    ${renderJumpButtons(item, 'lc-island-btn')}
                    ${total > 1 ? `<button type="button" class="lc-island-btn" data-lc-action="prev-deck">▲</button><button type="button" class="lc-island-btn" data-lc-action="next-deck">▼</button>` : ''}
                  </div>
                  <button type="button" class="lc-island-btn done" data-lc-action="complete" data-id="${esc(targetId)}">✓ ${item.kind === 'medicine' ? '已服药' : '已完成'}</button>
                </div>
              `}
            </div>
          ` : ''}
        </div>
        <span style="font-size:11px;color:var(--atom-ink-mute);">轻点黑岛切换「收起 / 展开」，右侧 ▲ ▼ 模拟单岛竖向翻页</span>
      </div>

      <div class="lc-lock-wrapper">
        <div class="lc-lock-card" style="--lc-accent:${esc(meta.accent)};">${renderLockCardContent(rawItem)}</div>
        <div class="lc-pager-rail" aria-label="竖向切换卡片">
          <button type="button" class="lc-pager-btn" data-lc-action="prev-deck" ${total <= 1 ? 'disabled' : ''} title="上一张">▲</button>
          <div class="lc-pager-dots">
            ${state.deck.map((d, idx) => `<button type="button" class="lc-pager-dot ${idx === state.deckIndex ? 'active' : ''}" data-lc-action="set-deck" data-index="${idx}" title="${esc(d.title)}"></button>`).join('')}
          </div>
          <span class="lc-pager-label">${state.deckIndex + 1}/${total}</span>
          <button type="button" class="lc-pager-btn" data-lc-action="next-deck" ${total <= 1 ? 'disabled' : ''} title="下一张">▼</button>
        </div>
      </div>

      ${state.lockSummary.length ? `
        <div class="lc-summary-box">
          <strong style="color:var(--atom-ink);display:block;margin-bottom:3px;">🔒 锁屏时钟下方小组件常驻摘要：</strong>
          ${state.lockSummary.map(line => `<div>${esc(line)}</div>`).join('')}
        </div>
      ` : ''}`;
  }

  function renderFullCardFields(card) {
    const d = card.details || {};
    const pairs = [];
    const addField = (label, raw) => {
      const val = String(raw ?? '').trim();
      if (!val || val === '—' || val === '-' || /^(待公布|暂无|无|未知|待定)$/i.test(val)) return;
      pairs.push({ label, val });
    };

    if (card.kind === 'train') {
      addField('车次', d.train_no);
      addField('日期', d.event_date_label || d.event_date);
      addField('出发站', d.from_station);
      addField('到达站', d.to_station);
      addField('出发时间', d.depart_time);
      addField('到达时间', d.arrive_time);
      addField('总历时', d.duration);
      addField('检票口', d.check_in_gate);
      addField('候车室', d.waiting_room);
      addField('站台/上车点', d.platform_track);
      addField('车厢座位', [d.carriage, d.seat].filter(Boolean).join(' '));
      addField('席别', d.seat_class);
      addField('乘车人', d.passenger);
      if (Array.isArray(d.passengers) && d.passengers.length > 1) {
        addField('全部同行座位', d.passengers.map(p => [p.name || '乘车人', [p.carriage, p.seat].filter(Boolean).join('')].filter(Boolean).join(' ')).join('；'));
      }
      addField('取票号', d.booking_ref);
      addField('状态', d.ticket_status);
    } else if (card.kind === 'flight') {
      addField('航司航班', [d.airline, d.flight_no].filter(Boolean).join(' '));
      addField('日期', d.event_date_label || d.event_date);
      addField('出发机场', [d.from_airport, d.from_terminal].filter(Boolean).join(' '));
      addField('到达机场', [d.to_airport, d.to_terminal].filter(Boolean).join(' '));
      addField('起飞时间', d.depart_time);
      addField('到达时间', d.arrive_time);
      addField('飞行时长', d.duration);
      addField('登机时间', d.boarding_time);
      addField('登机口', d.boarding_gate);
      addField('值机柜台', d.checkin_counter);
      addField('行李转盘', d.baggage_carousel);
      addField('座位', d.seat);
      if (Array.isArray(d.passengers) && d.passengers.length > 1) {
        addField('全部同行座位', d.passengers.map(p => [p.name || '出行人', p.seat].filter(Boolean).join(' ')).join('；'));
      }
      addField('舱位', d.cabin_class);
      addField('预订号', d.booking_ref);
      addField('出行人', d.passenger);
      addField('状态', d.ticket_status);
    } else if (card.kind === 'food') {
      addField('取餐码', d.pickup_code || (d.code_type === 'qrcode' ? '扫码取餐' : ''));
      addField('制作状态', d.status_text || card.state_label);
      addField('预计取餐', d.estimated_pickup_time);
      addField('品牌', d.brand);
      addField('门店', d.store_name);
      addField('餐品/饮品', d.items);
      if (d.item_count > 0) addField('数量', `${d.item_count}份`);
      addField('取餐位置', d.pickup_spot);
      addField('订单号', d.order_no);
    } else if (card.kind === 'parcel') {
      addField('取件码', d.pickup_code);
      addField('运单号', d.waybill_no);
      addField('取件状态', d.pickup_status);
      addField('驿站名称', d.station_name);
      addField('柜号/货架', d.cabinet_info);
      addField('详细地址', d.location);
      addField('快递公司', d.courier);
      if (d.package_count > 0) addField('包裹数量', `${d.package_count}件`);
      addField('尾号', d.tracking_tail);
      addField('平台', d.platform);
    } else if (card.kind === 'ticket') {
      addField(d.subtype === 'voucher' ? '核销码' : '取票码', d.pickup_code);
      addField('名称', d.event_name);
      addField('状态', d.voucher_status || d.entry_status);
      if (d.subtype === 'voucher') {
        addField('有效期至', d.valid_until);
        addField('适用门店', d.venue);
        addField('使用限制', d.usage_rules);
        if (d.remaining_count !== null && d.remaining_count !== undefined) addField('可用张数', `${d.remaining_count}张`);
      } else {
        addField('开场时间', [d.event_date_label || d.event_date, d.start_time].filter(Boolean).join(' '));
        addField('场馆/影院', d.venue);
        addField('影厅', d.hall);
        addField('座位', d.seat);
        if (d.ticket_count > 0) addField('张数', `${d.ticket_count}张`);
      }
      addField('平台', d.platform);
    } else if (card.kind === 'medicine') {
      addField('药品名称', d.medicine_name);
      addField('每次剂量', d.dosage);
      addField('服药时机', d.timing_note);
      addField('定时提醒', d.schedule_time);
    }

    if (!pairs.length) return '';
    return `<div class="lc-detail-kv-grid">${pairs.map(p => `<div class="lc-detail-kv-item"><small>${esc(p.label)}</small><span>${esc(p.val)}</span></div>`).join('')}</div>`;
  }

  function renderPendingLinksHtml() {
    if (!state.pendingLinks.length) return '';
    return state.pendingLinks.map(pl => {
      const emoji = KIND_INFO[pl.kind]?.emoji || '🔎';
      const cands = Array.isArray(pl.candidates) ? pl.candidates : [];
      return `
        <form class="lc-pending-link-form" data-pending-id="${esc(pl.id)}" style="margin-bottom:12px;padding:12px 14px;border-radius:16px;border:1px solid rgba(59,130,246,0.28);background:rgba(59,130,246,0.06);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13px;">${emoji} 识别到新补充信息：${esc(pl.summary || '待确认关联')}</strong>
            <button type="button" class="btn ghost compact" data-lc-action="dismiss-pending-link" data-id="${esc(pl.id)}" style="min-height:26px;padding:0 8px;font-size:11px;">忽略</button>
          </div>
          <div style="font-size:12px;color:var(--atom-ink-sub);margin-bottom:8px;">请选择要补充的订单或乘客。待确认信息保留 24 小时。</div>
          <div style="display:grid;gap:6px;margin-bottom:10px;">
            ${cands.map((c, idx) => `
              <label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--atom-card-bg,#fff);border:1px solid rgba(15,23,42,0.08);cursor:pointer;font-size:12.5px;">
                <input type="radio" name="card_id" value="${esc(c.card_id)}" data-passenger="${esc(c.passenger || '')}" required>
                <span style="font-weight:700;">${esc(c.title)}</span>
                <span style="color:var(--atom-ink-sub);">${esc(c.subtitle || c.primary_code || '')}</span>
              </label>
            `).join('')}
          </div>
          <button type="submit" class="btn primary compact" style="min-height:32px;padding:0 14px;font-size:12px;">确认关联</button>
        </form>`;
    }).join('');
  }

  function renderCardsTab() {
    const filtered = state.kindFilter === 'all'
      ? state.cards
      : state.cards.filter(c => c.kind === state.kindFilter);

    const filterButtons = [
      { key: 'all', label: `全部 (${state.cards.length})` },
      ...Object.keys(KIND_INFO).map(k => ({
        key: k,
        label: `${KIND_INFO[k].emoji} ${KIND_INFO[k].label} (${state.stats.by_kind?.[k] || 0})`
      }))
    ];

    const listHtml = filtered.length
      ? `<div class="lc-card-grid">${filtered.map(card => {
          const meta = resolveKindMeta(card);
          const emoji = meta.emoji || '⚡';
          const countdown = card.event_time ? formatCountdown(card.event_time) : '';
          const cd = card.details || {};
          const hasRouteMini = (card.kind === 'flight' || card.kind === 'train') && (cd.from_airport || cd.from_station);
          const fromMini = card.kind === 'flight'
            ? `${cd.from_airport || ''}${cd.from_terminal && !String(cd.from_airport || '').endsWith(cd.from_terminal) ? ' ' + cd.from_terminal : ''}`
            : (cd.from_station || '');
          const toMini = card.kind === 'flight'
            ? `${cd.to_airport || ''}${cd.to_terminal && !String(cd.to_airport || '').endsWith(cd.to_terminal) ? ' ' + cd.to_terminal : ''}`
            : (cd.to_station || '');
          return `
            <article class="lc-item-card ${card.urgent ? 'urgent' : ''}" style="--lc-accent:${esc(meta.accent)};">
              <div class="lc-item-top">
                <strong style="font-size:14px;">${emoji} ${esc(card.title)}</strong>
                <span class="live-dash-pill ${card.urgent ? 'urgent' : ''}" style="${card.urgent ? '' : `background:${esc(meta.accent)}22;color:${esc(meta.accent)};`}">${esc(card.state_label || card.badge_text)}</span>
              </div>
              <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
                <span class="lc-item-code" style="color:${esc(card.urgent ? URGENT_HEX : meta.accent)};">${esc(card.primary_code)}</span>
                ${countdown ? `<span style="font-size:12px;font-weight:700;color:${esc(meta.accent)};" data-lc-countdown="${esc(card.event_time)}">${esc(countdown)}</span>` : ''}
              </div>
              ${hasRouteMini ? `
                <div class="lc-item-route">
                  <span><b>${esc(cd.depart_time || '--:--')}</b> ${esc(fromMini)}</span>
                  <span class="lc-item-route-dur" style="color:${esc(meta.accent)};">${esc(cd.duration || emoji)}</span>
                  <span style="text-align:right;"><b>${esc(cd.arrive_time || '--:--')}</b> ${esc(toMini)}</span>
                </div>
              ` : ''}
              <div class="lc-item-sub">${esc(card.subtitle || '暂无补充说明')}</div>
              ${renderFullCardFields(card)}
              <div class="lc-item-tags">
                <span class="lc-mini-tag">优先级 ${esc(card.tier || 'P2')}</span>
                <span class="lc-mini-tag">${card.parse_method === 'ai' ? 'AI结构化' : card.parse_method === 'plan' ? '周期计划' : card.parse_method === 'manual' ? '手动创建' : '本地秒解析'}</span>
                ${card.planner_task_id ? `<span class="lc-mini-tag">📅 已联动日程</span>` : ''}
                ${card.linked_finance ? `<span class="lc-mini-tag">💳 ${esc(card.linked_finance.currency || 'CNY')} ${esc(card.linked_finance.amount)}</span>` : ''}
              </div>
              <div class="lc-item-actions">
                <button type="button" class="btn primary compact" data-lc-action="complete" data-id="${esc(card.id)}" style="min-height:30px;padding:0 11px;font-size:11.5px;">✓ 完成</button>
                ${(card.kind === 'ticket' || card.details?.subtype === 'voucher') ? `<button type="button" class="btn ghost compact" data-lc-action="toggle-schedule" data-id="${esc(card.id)}" style="min-height:30px;padding:0 10px;font-size:11.5px;">📅 排进日程</button>` : ''}
                ${renderJumpButtons(card, 'btn ghost compact', 'min-height:30px;padding:0 10px;font-size:11.5px;text-decoration:none;')}
                <button type="button" class="btn ghost compact" data-lc-action="delete-card" data-id="${esc(card.id)}" style="min-height:30px;padding:0 9px;font-size:11.5px;margin-left:auto;color:var(--red);">删除</button>
              </div>
              ${state.schedulingCardId === card.id ? `
                <form class="lc-schedule-form lc-inline-form" data-card-id="${esc(card.id)}" style="margin-top:8px;margin-bottom:0;grid-template-columns:1fr 1fr auto;">
                  <input class="lc-input" type="date" name="date" value="${esc(card.details?.planned_date || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10))}" required>
                  <input class="lc-input" type="time" name="time" value="${esc(card.details?.planned_time || '12:00')}" required>
                  <button type="submit" class="btn primary compact" style="min-height:38px;padding:0 12px;">确定</button>
                </form>` : ''}
            </article>`;
        }).join('')}</div>`
      : `<div style="padding:20px;text-align:center;color:var(--atom-ink-sub);font-size:13px;">当前筛选暂无进行中卡片。</div>`;

    const histHtml = state.history.length
      ? `<details style="margin-top:14px;">
          <summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--atom-ink-sub);">已完成 / 已过期记录（${state.history.length} 条）</summary>
          <div class="lc-list-stack" style="margin-top:10px;">
            ${state.history.slice(0, 15).map(h => `
              <div class="lc-list-row">
                <div style="min-width:0;flex:1;">
                  <strong>${KIND_INFO[h.kind]?.emoji || '⚡'} ${esc(h.title)} · ${esc(h.primary_code)}</strong>
                  <div style="font-size:11.5px;color:var(--atom-ink-sub);">${esc(h.subtitle)} · ${h.status === 'completed' ? '已完成' : '已自动归档'}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn ghost compact" data-lc-action="reopen" data-id="${esc(h.id)}" style="min-height:28px;padding:0 9px;font-size:11px;">↺ 恢复</button>
                  <button type="button" class="btn ghost compact" data-lc-action="delete-card" data-id="${esc(h.id)}" style="min-height:28px;padding:0 9px;font-size:11px;color:var(--red);">移除</button>
                </div>
              </div>`).join('')}
          </div>
        </details>`
      : '';

    return `
      ${renderPendingLinksHtml()}
      <div class="lc-sample-pills" style="margin-bottom:12px;">
        ${filterButtons.map(b => `<button type="button" class="lc-sample-btn ${state.kindFilter === b.key ? 'active' : ''}" style="${state.kindFilter === b.key ? 'background:var(--atom-accent);color:var(--atom-accent-ink);border-color:transparent;' : ''}" data-lc-action="filter-kind" data-kind="${esc(b.key)}">${esc(b.label)}</button>`).join('')}
      </div>
      ${listHtml}
      ${histHtml}`;
  }

  function renderMedicineTab() {
    return `
      <form id="lcMedicineForm" class="lc-inline-form">
        <input class="lc-input" name="name" placeholder="药名，例如 维生素D3" required>
        <input class="lc-input" name="dosage" placeholder="剂量，例如 1粒 / 2片" value="1粒">
        <input class="lc-input" name="timing_note" placeholder="时机，例如 午饭后30分钟">
        <input class="lc-input" name="schedule_times" placeholder="每天时间，逗号隔开 08:30,20:00" value="08:30" required>
        <button type="submit" class="btn primary compact" style="min-height:38px;">+ 添加每日用药计划</button>
      </form>
      <div class="lc-list-stack">
        ${state.medicinePlans.length ? state.medicinePlans.map(p => `
          <div class="lc-list-row">
            <div style="min-width:0;flex:1;">
              <strong>💊 ${esc(p.name)} · ${esc(p.dosage)}</strong>
              <div style="font-size:11.5px;color:var(--atom-ink-sub);">每日时间：${esc((p.schedule_times || []).join(', '))}${p.timing_note ? ` · ${esc(p.timing_note)}` : ''} · ${p.sync_planner ? '已同步日程' : '仅实时卡'}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <button type="button" class="btn ghost compact" data-lc-action="toggle-med" data-id="${esc(p.id)}" data-active="${p.active ? '1' : '0'}" style="min-height:30px;padding:0 10px;font-size:11.5px;">${p.active ? '⏸ 暂停' : '▶ 启用'}</button>
              <button type="button" class="btn ghost compact" data-lc-action="delete-med" data-id="${esc(p.id)}" style="min-height:30px;padding:0 10px;font-size:11.5px;color:var(--red);">删除</button>
            </div>
          </div>`).join('') : '<div style="font-size:12.5px;color:var(--atom-ink-sub);">暂无每日用药计划。添加后系统每天自动生成今日待服药实时卡片并联动日程。</div>'}
      </div>`;
  }

  function renderBrandLinksTab() {
    return `
      <div style="font-size:12px;color:var(--atom-ink-sub);margin-bottom:10px;line-height:1.6;">
        已预置 39 个国内外常用 App 直达协议（涵盖抖音/美团/点评/12306/携程/滴滴/淘宝/闲鱼/小红书/高德/京东/拼多多/饿了么/大麦/瑞幸/麦当劳/肯德基/盒马/得物/Shopee/Lazada/Klook/TNG/Grab 等）。常用微信小程序可粘贴 <code>https://wxaurl.cn/xxx</code>、<code>weixin://dl/business/?t=xxx</code>、<code>#小程序://...</code>，或使用永久有效的支付宝小程序 <code>alipays://platformapi/startapp?appId=...</code>。
      </div>
      <form id="lcBrandForm" class="lc-inline-form">
        <input class="lc-input" name="display_name" placeholder="品牌名，例如 霸王茶姬" required>
        <input class="lc-input" name="target_url" placeholder="微信小程序短链 / URL Scheme" required>
        <input class="lc-input" name="keywords" placeholder="触发关键词（逗号分隔）">
        <button type="submit" class="btn primary compact" style="min-height:38px;">保存直达绑定</button>
      </form>
      <div class="lc-list-stack">
        ${state.brandLinks.map(b => `
          <div class="lc-list-row">
            <div style="min-width:0;flex:1;">
              <strong>🔗 ${esc(b.display_name)} <span class="lc-mini-tag">${b.link_type === 'wechat_miniprogram' ? '微信小程序' : b.link_type === 'h5' ? 'H5网页' : '原生App'}</span></strong>
              <div style="font-size:11.5px;color:var(--atom-ink-sub);overflow-wrap:anywhere;">${esc(b.target_url)} · 关键词：${esc(b.keywords || b.display_name)}</div>
            </div>
            <button type="button" class="btn ghost compact" data-lc-action="delete-brand" data-id="${esc(b.id)}" style="min-height:28px;padding:0 10px;font-size:11px;color:var(--red);">删除</button>
          </div>`).join('')}
      </div>`;
  }

  function renderWorkbench() {
    const mount = document.getElementById('liveCardsWorkbench');
    if (!mount) return;
    const isGuest = !window.ATOM_AUTH?.authenticated || window.ATOM_AUTH.isGuest;
    if (isGuest) {
      mount.innerHTML = `<div class="lc-panel"><div class="lc-panel-head"><h2>⚡ 实时动态中心</h2></div><p style="font-size:13.5px;color:var(--atom-ink-sub);margin:0;">请先登录日常集账号以管理实时卡片、每日用药计划与微信小程序直达绑定。</p></div>`;
      return;
    }

    ensureLiveDrawer();
    const activeItem = currentDeckItem();
    const tabHtml = state.activeTab === 'medicine'
      ? renderMedicineTab()
      : state.activeTab === 'brands'
        ? renderBrandLinksTab()
        : renderCardsTab();

    mount.innerHTML = `
      <div class="lc-shell">
        <div class="atom-view-actionbar">
          <button type="button" class="atom-drawer-trigger" data-lc-action="open-drawer">＋ 粘贴 / 录入实时卡片</button>
          <span class="mini-note">全宽灵动岛视野 · 点此展开录卡与 6 类场景试跑</span>
        </div>

        <div class="lc-top-stats">
          <div class="lc-stat-box"><span>进行中卡片</span><strong>${state.stats.active_count || 0}</strong></div>
          <div class="lc-stat-box"><span>岛卡页数 (选项一)</span><strong>${state.deck.length}</strong></div>
          <div class="lc-stat-box"><span>高优/临界提醒</span><strong style="color:${state.stats.urgent_count ? 'var(--red)' : 'var(--atom-ink)'};">${state.stats.urgent_count || 0}</strong></div>
        </div>

        <div class="lc-stage-grid">
          <section class="lc-panel">
            <div class="lc-panel-head">
              <h2>选项一 · 灵动岛与锁屏实景预览</h2>
              <button type="button" class="btn ghost compact" data-lc-action="reload" style="min-height:30px;padding:0 11px;font-size:11.5px;">↻ 同步最新</button>
            </div>
            ${renderDynamicIslandAndLock(activeItem)}
            ${state.financeHints.length ? `
              <div class="lc-hint-banner">
                <span>💳 <b>记账联动：</b>检测到 ${esc(state.financeHints[0].merchant)} (${esc(state.financeHints[0].currency)} ${esc(state.financeHints[0].amount)})，${esc(state.financeHints[0].hint)}</span>
              </div>` : ''}
          </section>
        </div>

        <section class="lc-panel">
          <div class="lc-tabs">
            <button type="button" class="lc-tab-btn ${state.activeTab === 'cards' ? 'active' : ''}" data-lc-action="tab" data-tab="cards">📋 卡片队列 (${state.cards.length})</button>
            <button type="button" class="lc-tab-btn ${state.activeTab === 'medicine' ? 'active' : ''}" data-lc-action="tab" data-tab="medicine">💊 用药计划 (${state.medicinePlans.length})</button>
            <button type="button" class="lc-tab-btn ${state.activeTab === 'brands' ? 'active' : ''}" data-lc-action="tab" data-tab="brands">🔗 App直达 (${state.brandLinks.length})</button>
          </div>
          ${tabHtml}
        </section>
      </div>`;
  }

  function renderAll() {
    renderDashboardCard();
    renderWorkbench();
  }

  function tickCountdowns() {
    document.querySelectorAll('[data-lc-countdown]').forEach(el => {
      const target = el.getAttribute('data-lc-countdown');
      if (!target) return;
      const compact = el.getAttribute('data-lc-countdown-compact') === '1';
      const text = formatCountdown(target, compact);
      if (text) el.textContent = text;
    });
  }

  async function handleAction(btn) {
    const action = btn.dataset.lcAction;
    if (!action) return;
    if (action === 'toggle-island') {
      state.islandExpanded = !state.islandExpanded;
      renderWorkbench();
    } else if (action === 'next-deck') {
      state.focusedParcelId = '';
      if (state.deck.length) state.deckIndex = (state.deckIndex + 1) % state.deck.length;
      renderAll();
    } else if (action === 'prev-deck') {
      state.focusedParcelId = '';
      if (state.deck.length) state.deckIndex = (state.deckIndex - 1 + state.deck.length) % state.deck.length;
      renderAll();
    } else if (action === 'set-deck') {
      state.focusedParcelId = '';
      state.deckIndex = Number(btn.dataset.index) || 0;
      renderAll();
    } else if (action === 'focus-parcel') {
      state.focusedParcelId = btn.dataset.id || '';
      renderWorkbench();
    } else if (action === 'unfocus-parcel') {
      state.focusedParcelId = '';
      renderWorkbench();
    } else if (action === 'open-drawer') {
      openLiveDrawer();
    } else if (action === 'close-drawer') {
      closeLiveDrawer();
    } else if (action === 'open-live-drawer-from-dash') {
      document.querySelector('.sidebar [data-nav="live"], .mobile-nav [data-nav="live"]')?.click();
      setTimeout(openLiveDrawer, 80);
    } else if (action === 'tab') {
      state.activeTab = btn.dataset.tab || 'cards';
      renderWorkbench();
    } else if (action === 'filter-kind') {
      state.kindFilter = btn.dataset.kind || 'all';
      renderWorkbench();
    } else if (action === 'toggle-manual') {
      state.showManualForm = !state.showManualForm;
      syncManualFormBox();
    } else if (action === 'reload') {
      await refresh();
      notifyToast('⚡ 已同步最新实时卡片');
    } else if (action === 'fill-sample') {
      const s = SAMPLES[Number(btn.dataset.idx)];
      openLiveDrawer();
      const ta = document.getElementById('lcRawInput');
      if (s && ta) { ta.value = s.text; ta.focus(); }
    } else if (action === 'complete') {
      const id = btn.dataset.id;
      if (!id) return;
      btn.disabled = true;
      try {
        const res = await api(`/api/live-cards/${encodeURIComponent(id)}/complete`, { method: 'POST' });
        notifyToast(res.message || '✓ 已完成');
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      } finally { btn.disabled = false; }
    } else if (action === 'toggle-schedule') {
      const id = btn.dataset.id;
      state.schedulingCardId = state.schedulingCardId === id ? '' : id;
      renderWorkbench();
    } else if (action === 'reopen') {
      const id = btn.dataset.id;
      if (!id) return;
      const res = await api(`/api/live-cards/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
      notifyToast(res.message || '↺ 已恢复卡片');
      await refresh();
    } else if (action === 'delete-card') {
      const id = btn.dataset.id;
      if (!id) return;
      await api(`/api/live-cards/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notifyToast('已移除实时卡片');
      await refresh();
    } else if (action === 'toggle-med') {
      const id = btn.dataset.id;
      const cur = btn.dataset.active === '1';
      await api(`/api/medicine-plans/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ active: !cur }) });
      await refresh();
    } else if (action === 'delete-med') {
      await api(`/api/medicine-plans/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      await refresh();
    } else if (action === 'delete-brand') {
      await api(`/api/live-brand-links/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      await refresh();
    } else if (action === 'dismiss-pending-link') {
      const id = btn.dataset.id;
      if (!id) return;
      await api(`/api/live-cards/pending-links/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notifyToast('已忽略该待关联补充信息');
      await refresh();
    }
  }

  document.addEventListener('click', e => {
    const jumpLink = e.target.closest('a[data-lc-jump]');
    if (jumpLink) {
      const href = jumpLink.getAttribute('href') || '';
      const code = jumpLink.dataset.copyCode || '';
      const wxHash = jumpLink.dataset.wxHash || '';
      const appLabel = jumpLink.dataset.appLabel || '打开原App';
      const inWeChat = /MicroMessenger/i.test(navigator.userAgent || '');
      if (wxHash) {
        navigator.clipboard?.writeText(wxHash).catch(() => {});
        notifyToast('📋 已复制小程序链接，正在打开微信（粘贴到文件传输助手点开即达）');
        return;
      }
      if (inWeChat && !/^https?:/i.test(href) && !/^weixin:/i.test(href)) {
        e.preventDefault();
        if (code) navigator.clipboard?.writeText(code).catch(() => {});
        notifyToast(`⚠️ 微信内置浏览器会拦截跳外部App，${code ? `已复制「${code}」，` : ''}请用 Safari 或桌面日常集打开即可一键直跳！`);
        return;
      }
      if (code) {
        navigator.clipboard?.writeText(code).catch(() => {});
        notifyToast(`📋 已复制「${code}」，正在${appLabel}…`);
      }
      return;
    }
    const actionBtn = e.target.closest('[data-lc-action]');
    if (actionBtn) {
      handleAction(actionBtn).catch(err => notifyToast(err.message));
      return;
    }
    const navBtn = e.target.closest('[data-nav="live"], [data-nav="dashboard"]');
    if (navBtn) {
      closeLiveDrawer();
      setTimeout(refresh, 40);
    } else if (e.target.closest('[data-quick], .atom-drawer-trigger:not([data-lc-action])')) {
      closeLiveDrawer();
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeLiveDrawer();
  });

  document.addEventListener('submit', async e => {
    if (e.target.id === 'lcIngestForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const text = String(fd.get('text') || '').trim();
      const url = String(fd.get('url') || '').trim();
      if (!text) return notifyToast('请先粘贴内容或点上方场景示例');
      try {
        const res = await api('/api/live-cards', {
          method: 'POST',
          body: JSON.stringify({ source: 'web', text, url })
        });
        notifyToast(res.message || '✓ 已上实时卡片');
        state.deckIndex = 0;
        e.target.reset();
        closeLiveDrawer();
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    } else if (e.target.id === 'lcManualForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api('/api/live-cards', {
          method: 'POST',
          body: JSON.stringify({
            source: 'manual',
            kind: fd.get('kind'),
            title: fd.get('title'),
            primary_code: fd.get('primary_code'),
            subtitle: fd.get('subtitle')
          })
        });
        notifyToast(res.message || '✓ 已添加');
        state.showManualForm = false;
        syncManualFormBox();
        closeLiveDrawer();
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    } else if (e.target.id === 'lcMedicineForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/medicine-plans', {
          method: 'POST',
          body: JSON.stringify({
            name: fd.get('name'),
            dosage: fd.get('dosage'),
            timing_note: fd.get('timing_note'),
            schedule_times: fd.get('schedule_times'),
            sync_planner: true
          })
        });
        notifyToast('💊 已保存每日用药计划并生成今日卡片');
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    } else if (e.target.classList?.contains('lc-schedule-form')) {
      e.preventDefault();
      const cardId = e.target.dataset.cardId;
      const fd = new FormData(e.target);
      try {
        const res = await api(`/api/live-cards/${encodeURIComponent(cardId)}/schedule`, {
          method: 'POST',
          body: JSON.stringify({ date: fd.get('date'), time: fd.get('time') })
        });
        state.schedulingCardId = '';
        notifyToast(res.message || '📅 已排入日程');
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    } else if (e.target.classList?.contains('lc-pending-link-form')) {
      e.preventDefault();
      const pendingId = e.target.dataset.pendingId;
      const fd = new FormData(e.target);
      const cardId = String(fd.get('card_id') || '').trim();
      if (!pendingId || !cardId) return;
      try {
        const res = await api(`/api/live-cards/pending-links/${encodeURIComponent(pendingId)}/confirm`, {
          method: 'POST',
          body: JSON.stringify({ card_id: cardId, passenger: e.target.querySelector('input[name=card_id]:checked')?.dataset.passenger || '' })
        });
        notifyToast(res.message || '✓ 已确认关联并融合卡片');
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    } else if (e.target.id === 'lcBrandForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/live-brand-links', {
          method: 'POST',
          body: JSON.stringify({
            display_name: fd.get('display_name'),
            target_url: fd.get('target_url'),
            keywords: fd.get('keywords')
          })
        });
        notifyToast('🔗 已绑定品牌直达链接');
        await refresh();
      } catch (err) {
        notifyToast(err.message);
      }
    }
  });

  window.LiveCardsApp = { refresh, renderAll, getState: () => state };

  document.addEventListener('DOMContentLoaded', () => {
    renderAll();
    setTimeout(refresh, 120);
    setInterval(tickCountdowns, 15000);
  });
})();
