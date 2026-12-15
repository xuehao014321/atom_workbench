/* The finance module owns its forms and server sync. Legacy views receive read-only snapshots. */
(function () {
  'use strict';
  const root = document.getElementById('financeWorkbench');
  if (!root) return;
  const currencies = { SGD: 2, MYR: 2, CNY: 2, USD: 2, EUR: 2, GBP: 2, HKD: 2, AUD: 2, JPY: 0 };
  const flowNames = { expense: '支出', income: '收入', transfer: '账户转账', refund: '退款' };
  const statusNames = { confirmed: '已确认', needs_review: '待确认', pending: '待入账', excluded: '不计入' };
  const sourceNames = { notification: '通知自动收集', ocr: '截图补录', wallet: 'Apple Pay', statement: '账单导入', manual: '手动', shortcut: '快捷指令' };
  const parserNames = { rule: '规则识别', deepseek: 'DeepSeek 补识别', review: '解析待核对' };
  const categories = ['未分类', '吃饭', '交通', '日用', '购物', '住宿', '娱乐', '房租', '学习', '看病', '理财', '旅行', '手续费', '工资', '转账红包', '退款', '其他收入', '账户转账', '其他'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const localDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const DEFAULT_RATES = { CNY: 1.0, SGD: 5.35, MYR: 1.62, USD: 7.20, EUR: 7.80, GBP: 9.35, HKD: 0.92, JPY: 0.048, AUD: 4.70 };
  const getRates = () => ({ ...DEFAULT_RATES, ...(data.preferences?.rates || {}) });
  const convert = (amount, fromCur, toCur) => {
    if (!amount || fromCur === toCur) return Number(amount) || 0;
    const rates = getRates();
    const fromRate = rates[fromCur] ?? DEFAULT_RATES[fromCur] ?? 1.0;
    const toRate = rates[toCur] ?? DEFAULT_RATES[toCur] ?? 1.0;
    const inCNY = (Number(amount) || 0) * fromRate;
    return inCNY / toRate;
  };
  const getDisplayCurrency = () => localStorage.getItem('atom_display_currency') || data.preferences?.display_currency || 'CNY';
  const format = (minor, currency) => `${currency} ${(Number(minor || 0) / 10 ** currencies[currency]).toLocaleString('zh-CN', { minimumFractionDigits: currencies[currency], maximumFractionDigits: currencies[currency] })}`;
  const formatAmount = (val, cur) => {
    const places = currencies[cur] ?? 2;
    return `${cur} ${(Number(val) || 0).toLocaleString('zh-CN', { minimumFractionDigits: places, maximumFractionDigits: places })}`;
  };
  const decimal = (minor, currency) => minor == null ? '' : (minor / 10 ** currencies[currency]).toFixed(currencies[currency]);
  const options = (values, selected) => Object.entries(values).map(([value, label]) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`).join('');
  const currencyOptions = selected => options(Object.fromEntries(Object.keys(currencies).map(c => [c, c])), selected);
  const getLocal = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  let data = { transactions: [], accounts: [], preferences: { default_currency: 'CNY', display_currency: 'CNY', budgets: {}, rates: DEFAULT_RATES } };
  let loaded = false, busy = false, preview = [], csvText = '', previewRequest = {}, outbox = getLocal('finance-outbox-v1', []);
  let refreshPromise = null;
  root.setAttribute('data-user-content', 'true');
  root.innerHTML = `
    <div class="finance-toolbar"><div><p class="eyebrow">日常收支</p><h2>把钱花得明白</h2><p id="financeSync" class="mini-note" role="status">正在读取账目…</p></div><div style="display:flex;gap:8px;align-items:center;"><button type="button" class="btn ghost compact" data-finance="reclean" title="根据商户与商品说明，智能重析提取真实商家与分类">✨ 智能整理</button><button type="button" class="btn ghost compact" data-finance="refresh">刷新</button></div></div>
    <div id="financeMessage" class="finance-message" role="status" aria-live="polite" hidden></div>
    <div id="financeOutbox" hidden></div>
    <div class="finance-filters">
      <label>月份<input type="month" id="financeMonth" value="${localDay().slice(0, 7)}"></label>
      <label>全局折算视角<select id="financeCurrency">${currencyOptions('CNY')}</select></label>
      <div class="currency-pills" id="financeCurrencyPills">
        <button type="button" class="pill-btn" data-currency="CNY">🇨🇳 CNY</button>
        <button type="button" class="pill-btn" data-currency="SGD">🇸🇬 SGD</button>
        <button type="button" class="pill-btn" data-currency="MYR">🇲🇾 MYR</button>
      </div>
      <label>账户<select id="financeAccountFilter"><option value="">全部账户</option></select></label>
      <button class="btn ghost" type="button" data-finance="review" id="financeReviewButton">待确认 0</button>
    </div>
    <div class="metric-row finance-metrics" id="financeMetrics"></div>
    <div class="finance-budget" id="financeBudget"></div>
    <div class="finance-layout">
      <article class="panel finance-entry-panel"><div class="panel-head"><h2 id="financeEntryTitle">记一笔</h2><button type="button" class="btn ghost compact" data-finance="reset">清空</button></div>
        <form id="financeEntry"><input type="hidden" name="id"><input type="hidden" name="duplicate_of"><input type="hidden" name="source" value="manual">
          <div class="form-row"><label class="field"><span>类型</span><select name="flow">${options(flowNames, 'expense')}</select></label><label class="field"><span>币种</span><select name="currency">${currencyOptions('SGD')}</select></label></div>
          <label class="field"><span>金额</span><input name="amount" inputmode="decimal" type="number" min="0.01" step="0.01" required placeholder="0.00"></label>
          <label class="field"><span>付款 / 入账账户</span><select name="account_id"></select></label>
          <div id="financeTransferFields" hidden><label class="field"><span>转入账户</span><select name="transfer_account_id"></select></label><label class="field"><span id="financeDestinationLabel">实际到账金额</span><input name="destination_amount" inputmode="decimal" type="number" min="0.01" step="0.01" placeholder="跨币种时必填"></label><p class="mini-note">充值、还款和本人账户间转账都不计为消费。手续费另记支出。</p></div>
          <div id="financeRefundFields" hidden><label class="field"><span>关联原消费（退款 / 别人A钱可关联垫付那笔）</span><select name="refund_of"></select></label><p class="mini-note">退款或别人A钱会冲减对应分类消费，不虚增工资等收入。</p></div>
          <label class="field"><span>商户 / 交易对象</span><input name="merchant" maxlength="100" placeholder="例如 FairPrice、食堂、房东"></label>
          <div class="form-row"><label class="field"><span>分类</span><input name="category" list="financeCategories" value="未分类" maxlength="60"></label><label class="field"><span>交易日期</span><input name="date" type="date" required value="${localDay()}"></label></div>
          <div class="finance-aa-box" id="financeAABox">
            <div class="finance-aa-head"><span>⚡ 转账 / 红包快捷归类（AA分摊）</span></div>
            <div class="finance-aa-actions">
              <button type="button" class="finance-aa-btn" data-aa-mode="aa_out">💸 我A给别人</button>
              <button type="button" class="finance-aa-btn" data-aa-mode="aa_in">🤝 别人给我A钱</button>
              <button type="button" class="finance-aa-btn" data-aa-mode="redpacket_in">🧧 纯收红包/转账</button>
            </div>
            <div class="finance-aa-cats" id="financeAACats">
              <span class="mini-note">归属分类：</span>
              ${['吃饭', '娱乐', '交通', '住宿', '日用', '购物', '看病', '旅行'].map(c => `<button type="button" class="finance-aa-cat" data-aa-cat="${c}">${c}</button>`).join('')}
            </div>
          </div>
          <datalist id="financeCategories">${categories.map(c => `<option value="${c}">`).join('')}</datalist>
          <details class="finance-details"><summary>备注与状态</summary><label class="field"><span>备注</span><textarea name="note" rows="2" maxlength="1000"></textarea></label><label class="field"><span>状态</span><select name="status">${options(statusNames, 'confirmed')}</select></label><label class="field"><span>交易编号（可选）</span><input name="external_id" maxlength="120"></label></details>
          <details class="finance-details"><summary>境外消费原币信息（可选）</summary><p class="mini-note">上方金额填写银行实际扣款币种与金额；这里保留商户原价，不自动推算汇率。</p><div class="form-row"><label class="field"><span>原始币种</span><select name="original_currency"><option value="">无</option>${currencyOptions('')}</select></label><label class="field"><span>原始金额</span><input name="original_amount" type="number" inputmode="decimal" step="0.01" min="0.01"></label></div></details>
          <label class="finance-check"><input name="remember_merchant" type="checkbox">记住这个商户的分类</label>
          <div id="financeEntryWarnings" class="mini-note"></div><button class="btn primary full" type="submit">保存这笔</button>
        </form>
      </article>
      <div class="finance-main">
        <article class="panel finance-ledger-panel"><div class="panel-head"><h2>流水</h2><div style="display:flex;gap:6px;"><button class="btn ghost compact" type="button" data-finance="reclean" title="根据商户与商品说明，智能重析提取真实商家与分类">✨ 智能整理</button><button class="btn ghost compact" type="button" data-finance="export">导出当前筛选</button></div></div><div class="finance-list-filters"><input id="financeSearch" type="search" placeholder="搜索商户、商品、备注、编号" aria-label="搜索流水"><select id="financeStatus" aria-label="流水状态"><option value="">全部状态</option>${options(statusNames, '')}</select></div><p class="mini-note" id="financeListHint"></p><div id="financeList" class="finance-list"></div></article>
        <article class="panel finance-categories-panel"><div class="panel-head"><h2>收支占比</h2><div class="finance-chart-tabs" id="financeChartTabs"></div></div><div id="financeCategoriesChart"></div></article>
        <details class="panel finance-details finance-backfill-panel"><summary>📥 付款补录与账单导入（微信 / 支付宝 / 截图）</summary><p class="mini-note">接好手机自动化后，明确的付款通知自动入账。这里只补通知漏掉的消费，或导入账单对账。</p>
          <form id="financeImport"><label class="field"><span>粘贴截图识别文字、银行短信或邮件正文</span><textarea name="text" rows="3" maxlength="20000" placeholder="例如 DBS: You paid SGD 12.50 to FairPrice on 15/10/2026. Ref: ABC12345"></textarea></label>
            <div class="form-row"><label class="field"><span>所属账户</span><select name="account_id"></select></label><label class="field"><span>币种（可不指定）</span><select name="currency"><option value="">从内容 / 账户识别</option>${currencyOptions('')}</select></label></div>
            <details class="finance-details"><summary>导入账单文件 (微信/支付宝/银行 CSV & XLSX)</summary><label class="field"><span>文件编码 (仅 CSV)</span><select name="encoding"><option value="utf-8">UTF-8（常见英文/微信）</option><option value="gb18030">GB18030（支付宝/部分中文）</option></select></label><label class="field"><span>选择文件（支持 .csv / .xlsx / .xls，最大 10MB）</span><input type="file" name="file" accept=".csv,.tsv,.xlsx,.xls,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"></label><div class="form-row"><label class="field"><span>日期格式</span><select name="date_format"><option value="DMY">日/月/年（新加坡常见）</option><option value="MDY">月/日/年</option></select></label><label class="field"><span>无收支列时，正数表示</span><select name="positive_flow"><option value="">待确认</option><option value="expense">支出</option><option value="income">收入</option></select></label></div><div id="financeMapping"></div><p class="mini-note">原生支持微信支付生成的 .xlsx 流水文件及支付宝 .csv 账单文件，自动识别列名与表头信息。</p></details>
            <button class="btn ghost" type="submit">识别并预览</button>
          </form><div id="financePreview"></div>
        </details>
        <details class="panel finance-details email-sync-panel" id="financeEmailSyncPanel">
          <summary>📧 邮箱账单自动同步（每 2 小时检查一次）</summary>
          <div class="panel-head" style="margin-top:8px;">
            <div>
              <p class="eyebrow">自动同步</p>
              <h2>邮箱账单自动同步</h2>
            </div>
            <button type="button" class="btn ghost compact" id="btnEmailSyncNow" style="font-size:0.8rem;">🔄 检查新账单</button>
          </div>
          <div id="emailPendingZipsContainer"></div>
          <div id="emailSyncStatusMsg" class="mini-note" style="color:#64748b;">
            正在读取邮箱同步配置 · 后台每 2 小时自动检查一次
          </div>
        </details>
      </div>
    </div>
    <details class="panel finance-details"><summary>账户与预算设置</summary><p class="mini-note">余额依据你录入的期初余额和已确认流水估算，不是银行实时余额。信用卡欠款的期初余额填负数。</p><div id="financeAccounts" class="finance-account-grid"></div>
      <form id="financeAccountForm"><input type="hidden" name="id"><div class="form-row"><label class="field"><span>账户名称</span><input name="name" required maxlength="80" placeholder="例如 新加坡银行卡"></label><label class="field"><span>币种</span><select name="currency">${currencyOptions('SGD')}</select></label></div><div class="form-row"><label class="field"><span>类型</span><select name="kind">${options({ bank: '银行账户', credit: '信用卡', wallet: '电子钱包', cash: '现金' }, 'bank')}</select></label><label class="field"><span>银行 / 钱包</span><input name="institution" list="financeInstitutions" maxlength="60" placeholder="银行未定可留空"></label></div><datalist id="financeInstitutions"><option value="DBS/POSB"><option value="OCBC"><option value="UOB"><option value="TNG"><option value="支付宝"></datalist><div class="form-row"><label class="field"><span>卡号末四位（可选）</span><input name="card_suffix" inputmode="numeric" maxlength="4" pattern="[0-9]{4}"></label><label class="field"><span>记账前期初余额（未知留空）</span><input name="opening_balance" type="number" step="0.01" inputmode="decimal"></label></div><label class="finance-check"><input name="archived" type="checkbox">归档账户，保留历史流水</label><button class="btn ghost" type="submit">保存账户</button><button class="btn ghost" type="button" data-finance="reset-account">新建账户</button></form>
      <form id="financePreferences" class="finance-prefs">
        <div class="form-row">
          <label class="field"><span>记账默认录入币种</span><select name="default_currency">${currencyOptions('CNY')}</select></label>
          <label class="field"><span id="financeBudgetLabel">所选视角月预算</span><input name="budget" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0 表示不设预算"></label>
        </div>
        <details class="finance-details"><summary>汇率设置（基准对人民币 CNY）</summary>
          <p class="mini-note">切换视角或看总看板时，系统以此汇率折算多币种流水。</p>
          <div class="finance-rates-grid" id="financeRatesGrid">
            <label><span>1 SGD 相当于 (CNY)</span><input name="rate_SGD" type="number" step="0.001" min="0.001" value="5.35"></label>
            <label><span>1 MYR 相当于 (CNY)</span><input name="rate_MYR" type="number" step="0.001" min="0.001" value="1.62"></label>
            <label><span>1 USD 相当于 (CNY)</span><input name="rate_USD" type="number" step="0.001" min="0.001" value="7.20"></label>
            <label><span>1 HKD 相当于 (CNY)</span><input name="rate_HKD" type="number" step="0.001" min="0.001" value="0.92"></label>
            <label><span>1 JPY 相当于 (CNY)</span><input name="rate_JPY" type="number" step="0.0001" min="0.0001" value="0.048"></label>
          </div>
        </details>
        <button class="btn ghost" type="submit">保存偏好与汇率</button>
      </form>
    </details>
    <details class="panel finance-details"><summary>接入 iPhone：通知为主，截图补录</summary><p id="financeConnection" class="mini-note"></p><p>iOS 27：设置“收到通知”自动化，选择微信、支付宝或银行 App，把通知文字发送到工作台。是否能采集付款取决于对应 App 实际提供的通知内容，需要先测试。iOS 26 或更早先用 Wallet 交易或银行短信自动化。</p><code class="finance-endpoint">${esc(location.origin)}/api/shortcut/bill</code><p class="mini-note">方法 POST；Content-Type: application/json；Authorization: Bearer 你的设备凭证。每条通知生成 UUID 作为 Idempotency-Key，失败重试沿用 UUID 和首次 received_at。</p><pre class="finance-example">${esc(JSON.stringify({ source: 'notification', app: '通知来源 App 变量', title: '通知标题变量', subtitle: '通知副标题变量', body: '通知正文变量', received_at: '收到通知时的 ISO 8601 时间，含时区', account_id: '对应账户 ID（见上方）' }, null, 2))}</pre><p class="mini-note">常见通知先用规则直接记账；陌生格式由 DeepSeek 补识别，仍不明确才进入待确认。缺商户先记录明确金额，分类可留未分类。截图补录：轻点背面触发“截屏 → 提取文字 → 上传”，发送 text、account_id 和 source: ocr。网页不能代替手机自动化，服务器凭证就绪也不代表手机已接通。</p></details>
    <div id="emailUnlockModal" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:99999; align-items:center; justify-content:center;">
      <div style="background:var(--card-bg, #ffffff); color:var(--text, #0f172a); border-radius:14px; width:90%; max-width:400px; padding:22px; box-shadow:0 20px 25px -5px rgba(0,0,0,0.25);">
        <h3 id="emailUnlockModalTitle" style="margin-top:0; margin-bottom:8px; font-size:1.1rem;">输入账单解压码</h3>
        <p id="emailUnlockModalDesc" style="font-size:0.84rem; color:#64748b; margin-bottom:12px; line-height:1.5;">
          请输入 6 位解压码：
        </p>
        <div id="emailUnlockModalFile" style="font-size:0.8rem; color:#0284c7; background:rgba(2,132,199,0.08); padding:6px 10px; border-radius:6px; margin-bottom:14px; word-break:break-all;"></div>
        <input type="text" id="emailUnlockPasswordInput" maxlength="16" placeholder="例如：123456" style="width:100%; font-size:1.2rem; letter-spacing:4px; text-align:center; padding:10px; border:1px solid #cbd5e1; border-radius:8px; margin-bottom:16px; box-sizing:border-box;">
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn ghost compact" id="btnCancelUnlockModal">取消</button>
          <button type="button" class="btn primary compact" id="btnSubmitUnlockModal">立即解压入账</button>
        </div>
      </div>
    </div>`;

  const entryPanel = root.querySelector('.finance-entry-panel') || root;
  const entry = entryPanel.querySelector('#financeEntry'), importForm = root.querySelector('#financeImport');
  entryPanel.querySelector('[data-finance="reset"]')?.addEventListener('click', () => resetEntry());
  function message(text, error = false) { const el = root.querySelector('#financeMessage'); el.hidden = false; el.className = `finance-message ${error ? 'error' : ''}`; el.textContent = text; }
  async function api(path, body, method = 'POST') {
    const timeoutMs = path.includes('/email/sync') ? 60000 : 25000;
    const response = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeoutMs) });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || '请求失败'), { http: response.status });
    return result;
  }
  function storeOutbox() { localStorage.setItem('finance-outbox-v1', JSON.stringify(outbox)); }
  function notifyLegacy() {
    window.dispatchEvent(new CustomEvent('finance:updated', { detail: { transactions: data.transactions, preferences: data.preferences } }));
    if (typeof window.renderDashboard === 'function') {
      try { window.renderDashboard(); } catch (_) {}
    }
  }
  function setDisplayCurrency(cur) {
    if (!currencies[cur]) return;
    localStorage.setItem('atom_display_currency', cur);
    const select = root.querySelector('#financeCurrency');
    if (select && select.value !== cur) select.value = cur;
    updatePills();
    render();
    window.dispatchEvent(new CustomEvent('finance:currency-changed', { detail: { currency: cur } }));
    if (window.renderDashboard) window.renderDashboard();
  }
  function updatePills() {
    const cur = getDisplayCurrency();
    root.querySelectorAll('#financeCurrencyPills .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.currency === cur);
    });
    document.querySelectorAll('#dashboardCurrencyPills .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.currency === cur);
    });
  }
  // When the home-screen app is opened right after a phone capture that needs
  // review, land directly on the 记账 view with the 待确认 filter (once per record).
  function jumpToFreshReview() {
    try {
      const seen = new Set(JSON.parse(localStorage.getItem('finance-review-seen') || '[]'));
      const fresh = data.transactions.filter(r => r.status === 'needs_review' && ['ocr', 'notification', 'shortcut'].includes(r.source) && !seen.has(r.id)
        && Date.now() - Date.parse(String(r.created_at || '').replace(' ', 'T') + 'Z') < 10 * 60 * 1000);
      if (!fresh.length) return;
      fresh.forEach(r => seen.add(r.id));
      localStorage.setItem('finance-review-seen', JSON.stringify([...seen].slice(-200)));
      if (location.hash !== '#money') location.hash = 'money';
      const status = root.querySelector('#financeStatus');
      if (status) { status.value = 'needs_review'; render(); }
      setTimeout(() => root.querySelector('#financeList')?.scrollIntoView({ behavior: 'smooth' }), 300);
      message(`有 ${fresh.length} 笔刚收集的账目需要核对`);
    } catch { /* never block the ledger */ }
  }
  async function refresh() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        const next = await api('/finance/bootstrap'); data = next;
        if (!loaded) {
          const cur = getDisplayCurrency();
          root.querySelector('#financeCurrency').value = cur;
          entry.elements.currency.value = next.preferences.default_currency || 'CNY';
          root.querySelector('#financeAccountForm').elements.currency.value = next.preferences.default_currency || 'CNY';
          root.querySelector('#financePreferences').elements.default_currency.value = next.preferences.default_currency || 'CNY';
          loaded = true;
        }
        render(); updateAccountSelects(); notifyLegacy(); loadEmailStatus(); jumpToFreshReview();
        root.querySelector('#financeSync').textContent = `已同步 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
      } catch (e) { root.querySelector('#financeSync').textContent = loaded ? '同步失败，保留上次账目；可重试' : '暂时无法读取账目，请检查连接后刷新'; message(e.message, true); }
      finally { refreshPromise = null; }
    })();
    return refreshPromise;
  }
  async function loadEmailStatus() {
    try {
      const cfg = await api('/finance/email/config');
      const container = root.querySelector('#emailPendingZipsContainer');
      const msgEl = root.querySelector('#emailSyncStatusMsg');

      if (container) {
        const pendingList = cfg.pending_zips || (cfg.has_pending_zip && cfg.pending_zip_info ? [cfg.pending_zip_info] : []);
        if (pendingList.length > 0) {
          container.innerHTML = pendingList.map(item => {
            const isWechat = item.channel === 'wechat' || /wechat|微信|tenpay/i.test(item.filename || '') || /微信/i.test(item.subject || '');
            const isAlipay = item.channel === 'alipay' || /alipay|支付宝/i.test(item.filename || '') || /支付宝/i.test(item.subject || '') || !isWechat;
            const themeColor = isWechat ? '#16a34a' : '#2563eb';
            const themeBg = isWechat ? 'rgba(22, 163, 74, 0.08)' : 'rgba(37, 99, 235, 0.08)';
            const themeBorder = isWechat ? 'rgba(22, 163, 74, 0.25)' : 'rgba(37, 99, 235, 0.25)';
            const title = isWechat ? '【微信支付】待解压账单' : isAlipay ? '【支付宝】待解压账单' : '【待解压账单】';
            const hint = isWechat 
              ? '微信支付公众号服务通知中已发送解压码' 
              : '手机支付宝 App「消息」已收到 6 位解压码';
            const btnText = isWechat ? '🔑 输入微信解压码' : '🔑 输入支付宝解压码';
            const channelKey = isWechat ? 'wechat' : 'alipay';

            return `
              <div class="pending-zip-card" style="background:${themeBg}; border:1px solid ${themeBorder}; border-radius:10px; padding:12px 16px; margin: 10px 0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                  <div>
                    <div style="font-weight:600; color:${themeColor}; font-size:0.92rem; display:flex; align-items:center; gap:6px;">
                      <span>${isWechat ? '💬' : '💳'}</span> ${title}：<span style="font-weight:500; color:inherit;">${esc(item.filename || '账单.zip')}</span>
                    </div>
                    <div style="font-size:0.8rem; color:#64748b; margin-top:3px;">
                      ${hint}${item.received_at ? ` · 接收时间：${esc(item.received_at.slice(0, 16).replace('T', ' '))}` : ''}
                    </div>
                  </div>
                  <div style="display:flex; gap:8px;">
                    <button type="button" class="btn compact btn-pending-unlock" style="background:${themeColor}; color:#fff; border-color:${themeColor}; font-size:0.85rem; padding:6px 14px;" 
                      data-id="${esc(item.id || '')}" data-channel="${channelKey}" data-filename="${esc(item.filename || '')}">
                      ${btnText}
                    </button>
                    ${item.id && item.id !== 'legacy' ? `<button type="button" class="btn ghost compact btn-pending-dismiss" data-id="${esc(item.id)}" style="font-size:0.8rem; padding:6px 10px;">忽略</button>` : ''}
                  </div>
                </div>
              </div>
            `;
          }).join('');
        } else {
          container.innerHTML = '';
        }
      }
      if (msgEl && cfg.last_sync_message) {
        msgEl.textContent = cfg.last_sync_message;
      } else if (msgEl) {
        msgEl.textContent = cfg.email
          ? `已绑定邮箱：${cfg.email} · 后台每 2 小时自动检查一次`
          : '尚未绑定邮箱 · 可在环境变量中配置 FINANCE_EMAIL_USER 与 GMAIL_APP_PASSWORD 开启自动同步';
      }
    } catch {}
  }
  const accountName = id => data.accounts.find(a => a.id === id)?.name || '未指定账户';
  function accountOptions(selected, includeArchived = false) { return `<option value="">未指定账户</option>` + data.accounts.filter(a => includeArchived || !a.archived || a.id === selected).map(a => `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)} · ${a.currency}${a.archived ? '（已归档）' : ''}</option>`).join(''); }
  function updateAccountSelects() {
    for (const select of [entry.elements.account_id, entry.elements.transfer_account_id, importForm.elements.account_id]) { const value = select.value; select.innerHTML = accountOptions(value); select.value = value; }
    const filter = root.querySelector('#financeAccountFilter'), value = filter.value;
    filter.innerHTML = '<option value="">全部账户</option>' + data.accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join(''); filter.value = value;
    updateEntryMode();
  }
  function updateEntryMode() {
    const transferFields = entry.querySelector('#financeTransferFields');
    const refundFields = entry.querySelector('#financeRefundFields');
    const destLabel = entry.querySelector('#financeDestinationLabel');
    if (transferFields) transferFields.hidden = entry.elements.flow.value !== 'transfer';
    if (refundFields) refundFields.hidden = entry.elements.flow.value !== 'refund';
    const target = data.accounts.find(a => a.id === entry.elements.transfer_account_id.value);
    if (destLabel) destLabel.textContent = `实际到账金额${target ? `（${target.currency}）` : ''}`;
    entry.elements.destination_amount.step = target?.currency === 'JPY' ? '1' : '0.01';
    entry.elements.amount.step = entry.elements.currency.value === 'JPY' ? '1' : '0.01';
    entry.elements.amount.min = entry.elements.currency.value === 'JPY' ? '1' : '0.01';
    const refundValue = entry.elements.refund_of.value;
    entry.elements.refund_of.innerHTML = '<option value="">不关联，仅记录退款</option>' + data.transactions.filter(t => t.flow === 'expense' && t.status === 'confirmed' && t.currency === entry.elements.currency.value && (t.account_id || '') === entry.elements.account_id.value).map(t => `<option value="${esc(t.id)}">${esc(t.date)} · ${esc(t.merchant || t.note || t.category)} · ${format(t.amount_minor, t.currency)}</option>`).join('');
    entry.elements.refund_of.value = refundValue;
  }
  let chartMode = 'expense';
  let selectedCategory = '';
  let selectedCategoryColor = '#f26444';
  let otherCategoryNames = new Set();
  let selectedIncomeBucket = '';

  function incomeBucketOf(t) {
    if (t.flow === 'refund') return 'refund';
    if (t.flow !== 'income') return '';
    const text = `${t.category || ''} ${t.merchant || ''} ${t.product_desc || ''} ${t.note || ''}`;
    if (t.category === '转账红包' || /红包|好友转账|微信转账|收到转账|转账备注|群收款|转账收款|朋友转账/.test(text)) return 'redpacket';
    if (t.category === '工资' || /salary|payroll|工资|薪水|劳务|奖金/i.test(text)) return 'salary';
    if (t.category === '理财' || /wealth|fund|stock|interest|dividend|invest|收益|利息|分红|基金|理财|余额宝|零钱通|薪金宝|理财通/i.test(text)) return 'wealth';
    return 'other_income';
  }

  function filtered() {
    const month = root.querySelector('#financeMonth').value;
    const account = root.querySelector('#financeAccountFilter').value;
    const status = root.querySelector('#financeStatus').value;
    const query = root.querySelector('#financeSearch').value.toLowerCase();
    return data.transactions.filter(t => {
      const catOk = !selectedCategory
        || (selectedCategory === '__other__' ? otherCategoryNames.has(t.category) : t.category === selectedCategory);
      const incOk = !selectedIncomeBucket || incomeBucketOf(t) === selectedIncomeBucket;
      return catOk
        && incOk
        && (status === 'needs_review' || (!month || t.date.startsWith(month)))
        && (!account || t.account_id === account || t.transfer_account_id === account)
        && (!status || t.status === status)
        && `${t.merchant} ${t.product_desc || ''} ${t.note} ${t.external_id} ${t.category}`.toLowerCase().includes(query);
    });
  }
  function rowHTML(t) {
    const displayCurrency = getDisplayCurrency();
    const sign = t.flow === 'transfer' ? '↔ ' : ['income', 'refund'].includes(t.flow) ? '+ ' : '− ';
    const warning = t.status === 'needs_review' ? `<p class="finance-warning">${esc((t.warnings || []).join('；'))}</p>` : '';
    const target = data.accounts.find(a => a.id === t.transfer_account_id);
    const rawAmt = t.amount_minor != null ? (t.amount_minor / 10 ** (currencies[t.currency] ?? 2)) : (t.amount != null ? Number(t.amount) : null);
    let amountHtml = '';
    if (rawAmt == null) {
      amountHtml = '金额待补';
    } else {
      const origFormatted = `${t.currency} ${rawAmt.toFixed(currencies[t.currency] ?? 2)}`;
      if (t.currency !== displayCurrency) {
        const conv = convert(rawAmt, t.currency, displayCurrency);
        const convFormatted = `${displayCurrency} ${conv.toFixed(currencies[displayCurrency] ?? 2)}`;
        amountHtml = `${esc(sign + convFormatted)} <span class="finance-orig-tag" title="原始支付币种">(原 ${esc(origFormatted)})</span>`;
      } else {
        amountHtml = `${esc(sign + origFormatted)}`;
      }
    }
    const discountTag = t.discount_info ? `<span class="finance-badge" style="background:#fee2e2;color:#b91c1c;margin-left:6px;" title="优惠金额">省 ¥${esc(t.discount_info)}</span>` : '';
    const productLine = t.product_desc && t.product_desc !== t.merchant ? `<p class="finance-item-desc">📦 ${esc(t.product_desc)}${discountTag}</p>` : (discountTag ? `<p class="mini-note">${discountTag}</p>` : '');
    const hlClass = (selectedCategory || selectedIncomeBucket) ? ' is-cat-highlighted' : '';
    const hlStyle = (selectedCategory || selectedIncomeBucket) ? ` style="--cat-hl-color:${esc(selectedIncomeBucket ? '#16a34a' : selectedCategoryColor)}"` : '';
    return `<div class="finance-row${hlClass}"${hlStyle}><div class="finance-row-head"><strong>${esc(t.merchant || t.note || t.category || '交易对象待补')}</strong><span class="finance-amount ${esc(t.flow)}">${amountHtml}</span></div>${productLine}<p class="mini-note">${esc(t.date)} · ${esc(flowNames[t.flow])} · ${esc(t.category)} · ${esc(accountName(t.account_id))}<span class="finance-badge ${esc(t.status)}">${esc(statusNames[t.status])}</span></p>${target ? `<p class="mini-note">→ ${esc(target.name)} · ${esc(format(t.destination_amount_minor, target.currency))}</p>` : ''}${t.note && t.merchant && t.note !== t.product_desc ? `<div class="atom-note-preview" data-note-toggle="1" role="button" tabindex="0" title="点击展开/收起完整备注"><span class="atom-note-preview-text">${esc(t.note)}</span></div>` : ''}${warning}<div class="finance-row-actions"><button type="button" class="btn ghost compact" data-finance="edit" data-id="${esc(t.id)}">${t.status === 'needs_review' ? '核对并确认' : '编辑'}</button>${t.flow === 'expense' && t.status === 'confirmed' ? `<button type="button" class="btn ghost compact" data-finance="refund" data-id="${esc(t.id)}">记退款</button>` : ''}${t.duplicate_of && t.status === 'needs_review' ? `<button type="button" class="btn ghost compact" data-finance="merge" data-id="${esc(t.id)}">合并到已有记录</button>` : ''}<button type="button" class="btn ghost compact" data-finance="delete" data-id="${esc(t.id)}">删除</button><span class="mini-note">${esc(sourceNames[t.source] || t.source || '手动')}${t.source_app ? ` · ${esc(t.source_app)}` : ''}${t.parse_method ? ` · ${esc(parserNames[t.parse_method] || t.parse_method)}` : ''}</span></div></div>`;
  }
  function render() {
    const displayCurrency = getDisplayCurrency();
    const month = root.querySelector('#financeMonth').value;
    const account = root.querySelector('#financeAccountFilter').value;
    if (root.querySelector('#financeCurrency')) root.querySelector('#financeCurrency').value = displayCurrency;
    updatePills();

    const monthly = data.transactions.filter(t => (!month || t.date.startsWith(month)) && t.status === 'confirmed' && (!account || t.account_id === account || t.transfer_account_id === account));
    const totalInDisplay = flow => monthly.filter(t => t.flow === flow).reduce((sum, t) => {
      const raw = t.amount_minor != null ? (t.amount_minor / 10 ** (currencies[t.currency] ?? 2)) : (Number(t.amount) || 0);
      return sum + convert(raw, t.currency, displayCurrency);
    }, 0);

    const expense = totalInDisplay('expense');
    const refund = totalInDisplay('refund');
    const income = totalInDisplay('income');
    const net = expense - refund;

    root.querySelector('#financeMetrics').innerHTML = [
      ['折合净支出', net],
      ['折合收入', income],
      ['折合结余', income - net]
    ].map(([label, value]) => `<article class="metric"><span>${label}</span><strong>${esc(formatAmount(value, displayCurrency))}</strong></article>`).join('');

    const budgetMinor = data.preferences?.budgets?.[displayCurrency] || 0;
    const budget = budgetMinor ? budgetMinor / 10 ** (currencies[displayCurrency] ?? 2) : 0;
    root.querySelector('#financeBudget').innerHTML = budget ? 
      `<span>月预算 ${esc(formatAmount(budget, displayCurrency))}${account ? '（全部账户）' : ''}</span><span>${account ? '已筛选账户' : `剩余 ${esc(formatAmount(budget - net, displayCurrency))}`}</span>${account ? '' : `<div class="large-progress"><span style="width:${Math.max(0, Math.min(100, net / budget * 100))}%"></span></div>`}` : 
      `<span>${displayCurrency} 尚未设置月预算，可在下方设置（当前全币种折合净支出 ${esc(formatAmount(net, displayCurrency))}）。</span>`;

    root.querySelector('#financeReviewButton').textContent = `待确认 ${data.transactions.filter(t => t.status === 'needs_review').length}`;

    const grouped = {};
    const incomeBucketLabels = { redpacket: '转账红包', refund: '退款 / AA回款', salary: '工资劳务', wealth: '理财收益', other_income: '其他收入' };
    if (chartMode === 'income') {
      for (const t of monthly.filter(t => ['income', 'refund'].includes(t.flow))) {
        const raw = t.amount_minor != null ? (t.amount_minor / 10 ** (currencies[t.currency] ?? 2)) : (Number(t.amount) || 0);
        const conv = convert(raw, t.currency, displayCurrency);
        const bk = incomeBucketOf(t);
        if (bk) grouped[bk] = (grouped[bk] || 0) + conv;
      }
    } else {
      for (const t of monthly.filter(t => ['expense', 'refund'].includes(t.flow))) {
        const raw = t.amount_minor != null ? (t.amount_minor / 10 ** (currencies[t.currency] ?? 2)) : (Number(t.amount) || 0);
        const conv = convert(raw, t.currency, displayCurrency);
        const sign = t.flow === 'refund' ? -1 : 1;
        grouped[t.category] = (grouped[t.category] || 0) + sign * conv;
      }
    }

    const entries = Object.entries(grouped).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...entries.map(e => e[1]));
    const totalCat = entries.reduce((s, e) => s + e[1], 0);
    const pieColors = chartMode === 'income'
      ? ['#16a34a', '#0ea5e9', '#6366f1', '#f59e0b', '#8b5cf6', '#14b8a6']
      : ['#f26444', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'];

    const labelOf = key => (chartMode === 'income' ? (incomeBucketLabels[key] || key) : key);
    const topSlices = entries.slice(0, 6).map(([cat, amt]) => ({ key: cat, label: labelOf(cat), amt }));
    otherCategoryNames = chartMode === 'expense' ? new Set(entries.slice(6).map(e => e[0])) : new Set();
    const restSum = entries.slice(6).reduce((s, e) => s + e[1], 0);
    if (restSum > 0) topSlices.push({ key: '__other__', label: '其他', amt: restSum });

    // 如果切换月份或模式后原选中分类已不存在，自动复位
    if (chartMode === 'expense' && selectedCategory && !entries.some(([c]) => (selectedCategory === '__other__' ? otherCategoryNames.has(c) : c === selectedCategory))) {
      selectedCategory = '';
    }
    if (chartMode === 'income' && selectedIncomeBucket && !entries.some(([c]) => c === selectedIncomeBucket)) {
      selectedIncomeBucket = '';
    }

    const tabsEl = root.querySelector('#financeChartTabs');
    if (tabsEl) {
      tabsEl.innerHTML = `
        <button type="button" class="finance-chart-tab${chartMode === 'expense' ? ' active' : ''}" data-finance-chart-mode="expense">💸 支出</button>
        <button type="button" class="finance-chart-tab${chartMode === 'income' ? ' active' : ''}" data-finance-chart-mode="income">💰 收入与回款</button>
      `;
    }

    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    const records = filtered();
    const catPillHtml = selectedCategory
      ? `<button type="button" class="finance-cat-pill" data-finance-cat-clear="1" style="--cat-hl-color:${esc(selectedCategoryColor)}"><i style="background:${esc(selectedCategoryColor)}"></i><span>正在看：${esc(selectedCategory === '__other__' ? '其他' : selectedCategory)}（${records.length} 笔）</span><b>×</b></button>`
      : selectedIncomeBucket
        ? `<button type="button" class="finance-cat-pill" data-finance-cat-clear="1" style="--cat-hl-color:${esc(selectedCategoryColor || '#16a34a')}"><i style="background:${esc(selectedCategoryColor || '#16a34a')}"></i><span>正在看：${esc(incomeBucketLabels[selectedIncomeBucket] || '入账')}（${records.length} 笔）</span><b>×</b></button>`
        : '';
    root.querySelector('#financeListHint').innerHTML = catPillHtml + (root.querySelector('#financeStatus').value === 'needs_review' ? '显示全部待确认记录；确认前不计入收支。' : `包含多币种流水，已统一折算为 ${esc(displayCurrency)} 展示；${monthly.filter(t => t.flow === 'transfer').length} 笔账户转账未计入消费。`);
    root.querySelector('#financeList').innerHTML = records.length ? records.map(rowHTML).join('') : '<p class="empty-state">这里还没有符合筛选条件的流水。</p>';

    let donutHtml = '';
    if (entries.length && totalCat > 0) {
      const r = 72;
      const circ = 2 * Math.PI * r;
      let offsetRatio = 0;

      const segments = topSlices.map((item, idx) => {
        const ratio = item.amt / totalCat;
        const segLen = Math.max(2, ratio * circ);
        const color = pieColors[idx % pieColors.length];
        const midAngle = (offsetRatio + ratio / 2) * Math.PI * 2 - Math.PI / 2;
        const popX = (Math.cos(midAngle) * 10).toFixed(1);
        const popY = (Math.sin(midAngle) * 10).toFixed(1);
        const hoverX = (Math.cos(midAngle) * 4).toFixed(1);
        const hoverY = (Math.sin(midAngle) * 4).toFixed(1);
        const isSelected = activeKey === item.key;
        const isDimmed = Boolean(activeKey) && !isSelected;
        offsetRatio += ratio;

        const seg = `<g class="finance-donut-slice-wrap${isSelected ? ' is-selected' : ''}${isDimmed ? ' is-dimmed' : ''}" data-finance-cat="${esc(item.key)}" data-cat-label="${esc(item.label)}" data-cat-amt="${esc(formatAmount(item.amt, displayCurrency))}" data-cat-pct="${Math.round(ratio * 100)}" data-cat-color="${color}" style="--pop-x:${popX}px;--pop-y:${popY}px;--hover-x:${hoverX}px;--hover-y:${hoverY}px;--slice-color:${color}"><circle class="finance-donut-slice" cx="106" cy="106" r="${r}" fill="none" stroke="${color}" stroke-width="28" stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}" stroke-dashoffset="${(-(offsetRatio - ratio) * circ).toFixed(2)}" transform="rotate(-90 106 106)" /></g>`;
        return { ...item, ratio, color, seg, isSelected, isDimmed };
      });

      const activeSlice = segments.find(s => s.isSelected);
      const centerPct = activeSlice ? `${Math.round(activeSlice.ratio * 100)}%` : `${Math.round(segments[0].ratio * 100)}%`;
      const centerAmt = activeSlice ? formatAmount(activeSlice.amt, displayCurrency) : formatAmount(totalCat, displayCurrency);

      donutHtml = `
        <div class="finance-donut-wrap" data-total-amt="${esc(formatAmount(totalCat, displayCurrency))}" data-top-pct="${Math.round(segments[0].ratio * 100)}%">
          <svg class="finance-donut-svg" viewBox="0 0 212 212" aria-label="消费占比饼图">
            <circle cx="106" cy="106" r="${r}" fill="none" stroke="rgba(128,128,128,0.14)" stroke-width="28" />
            ${segments.map(s => s.seg).join('')}
            <g class="finance-donut-center" data-finance-cat-clear="1" style="cursor:pointer;">
              <circle cx="106" cy="106" r="50" fill="transparent" stroke="none" />
              <text x="106" y="102" text-anchor="middle" stroke="none" class="finance-donut-center-val" id="financeDonutCenterVal">${esc(centerPct)}</text>
              <text x="106" y="122" text-anchor="middle" stroke="none" class="finance-donut-center-sub" id="financeDonutCenterSub">${esc(centerAmt)}</text>
            </g>
          </svg>
          <div class="finance-donut-legend">
            ${segments.map(s => `
              <button type="button" class="finance-donut-leg-row${s.isSelected ? ' is-selected' : ''}${s.isDimmed ? ' is-dimmed' : ''}" data-finance-cat="${esc(s.key)}" data-cat-label="${esc(s.label)}" data-cat-amt="${esc(formatAmount(s.amt, displayCurrency))}" data-cat-pct="${Math.round(s.ratio * 100)}" data-cat-color="${s.color}" style="--slice-color:${s.color}">
                <span class="finance-donut-leg-left"><i class="finance-donut-dot" style="background:${s.color}"></i><span>${esc(s.label)}</span></span>
                <span class="finance-donut-pct">${Math.round(s.ratio * 100)}%</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }

    root.querySelector('#financeCategoriesChart').innerHTML = entries.length
      ? donutHtml + entries.map(([category, amount], idx) => {
          const color = pieColors[idx % pieColors.length];
          const pct = totalCat > 0 ? Math.round((amount / totalCat) * 100) : 0;
          const label = labelOf(category);
          const isSel = activeKey === category || (chartMode === 'expense' && activeKey === '__other__' && otherCategoryNames.has(category));
          return `<button type="button" class="finance-category finance-cat-btn${isSel ? ' is-selected' : ''}" data-finance-cat="${esc(category)}" data-cat-label="${esc(label)}" data-cat-amt="${esc(formatAmount(amount, displayCurrency))}" data-cat-pct="${pct}" data-cat-color="${color}" style="--slice-color:${color}"><span>${esc(label)}</span><div><i style="width:${Math.max(0, amount / max * 100)}%;background:${color}"></i></div><strong>${esc(formatAmount(amount, displayCurrency))}</strong></button>`;
        }).join('')
      : (chartMode === 'income'
        ? '<p class="mini-note">本月还没有朋友转账、红包、退款或其他入账记录。</p>'
        : '<p class="mini-note">有已确认消费后会显示饼图与分类占比。</p>');

    root.querySelector('#financeAccounts').innerHTML = data.accounts.map(a => {
      const balanceStr = a.balance_minor == null ? `已记录净变动 ${esc(format(a.recorded_change_minor, a.currency))}` : `估算余额 ${esc(format(a.balance_minor, a.currency))}`;
      let convertedBalance = '';
      if (a.currency !== displayCurrency && a.balance_minor != null) {
        const conv = convert(a.balance_minor / 10 ** (currencies[a.currency] ?? 2), a.currency, displayCurrency);
        convertedBalance = `<small class="mini-note" style="display:block;margin-top:2px;">≈ ${esc(formatAmount(conv, displayCurrency))}</small>`;
      }
      return `<article><strong>${esc(a.name)}${a.archived ? '（已归档）' : ''}</strong><p>${balanceStr}${convertedBalance}</p><small>${esc(a.institution)} ${a.card_suffix ? `尾号 ${esc(a.card_suffix)}` : ''}</small><div><button type="button" class="btn ghost compact" data-finance="edit-account" data-id="${esc(a.id)}">编辑</button><button type="button" class="btn ghost compact" data-finance="copy-account" data-id="${esc(a.id)}">复制账户 ID</button></div></article>`;
    }).join('') || '<p class="mini-note">先添加常用银行卡或钱包，今后导入时即可自动带上币种。</p>';

    const prefs = root.querySelector('#financePreferences');
    if (!prefs.contains(document.activeElement)) {
      prefs.elements.budget.value = decimal(budgetMinor, displayCurrency);
      prefs.elements.default_currency.value = data.preferences.default_currency || 'CNY';
      const rates = getRates();
      for (const cur of ['SGD', 'MYR', 'USD', 'HKD', 'JPY']) {
        if (prefs.elements[`rate_${cur}`]) prefs.elements[`rate_${cur}`].value = rates[cur] ?? DEFAULT_RATES[cur];
      }
    }
    root.querySelector('#financeBudgetLabel').textContent = `${displayCurrency} 月预算（全部账户）`;
    const captures = data.transactions.filter(row => row.source === 'notification' && row.captured_at).sort((a, b) => b.captured_at.localeCompare(a.captured_at));
    root.querySelector('#financeConnection').textContent = data.shortcut_ready ? `服务器设备凭证已配置。${captures.length ? `最近收到通知：${new Date(captures[0].captured_at).toLocaleString('zh-CN', { timeZone: 'Asia/Singapore' })}（${captures[0].source_app || '手机'}）。` : '尚无通知采集记录，请先配置手机自动化并测试。'}` : '服务器尚未配置设备凭证；手动记账、文字识别和账单导入可以使用。';
    renderOutbox();
  }
  function renderOutbox() {
    const el = root.querySelector('#financeOutbox'); el.hidden = !outbox.length;
    el.innerHTML = outbox.length ? `<div class="finance-message">有 ${outbox.length} 笔记录保存在本机，尚未上传，不计入云端统计。<button type="button" class="btn ghost compact" data-finance="retry">重试上传</button></div>${outbox.map(r => `<div class="finance-outbox-row">${esc(r.date)} · ${esc(r.merchant || r.note)} · ${esc(r.currency)} ${esc(r.amount)} <button type="button" class="btn ghost compact" data-finance="edit-outbox" data-id="${esc(r.id)}">修改</button></div>`).join('')}` : '';
  }
  function resetEntry() { entry.reset(); entry.elements.id.value = ''; entry.elements.duplicate_of.value = ''; entry.elements.currency.value = data.preferences.default_currency; entry.elements.date.value = localDay(); entry.querySelectorAll('.finance-aa-btn.active, .finance-aa-cat.active').forEach(b => b.classList.remove('active')); const titleEl = entryPanel.querySelector('#financeEntryTitle'); if (titleEl) titleEl.textContent = '记一笔'; const warnEl = entryPanel.querySelector('#financeEntryWarnings'); if (warnEl) warnEl.textContent = ''; updateAccountSelects(); saveDraft(); }
  function edit(row, refund = false) {
    resetEntry();
    for (const [key, value] of Object.entries(row)) if (entry.elements[key] && key !== 'amount') entry.elements[key].value = value ?? '';
    entry.elements.amount.value = row.amount_minor != null ? decimal(row.amount_minor, row.currency) : row.amount ?? '';
    entry.elements.original_amount.value = row.original_currency ? decimal(row.original_amount_minor, row.original_currency) : '';
    updateAccountSelects(); entry.elements.refund_of.value = row.refund_of || '';
    const target = data.accounts.find(a => a.id === row.transfer_account_id);
    entry.elements.destination_amount.value = target ? decimal(row.destination_amount_minor, target.currency) : '';
    if (refund) { entry.elements.id.value = ''; entry.elements.flow.value = 'refund'; entry.elements.status.value = 'confirmed'; entry.elements.refund_of.value = row.id; entry.elements.external_id.value = ''; entry.elements.source.value = 'manual'; entry.elements.amount.value = ''; entry.elements.original_currency.value = ''; entry.elements.original_amount.value = ''; updateEntryMode(); entry.elements.refund_of.value = row.id; }
    else if (row.status === 'needs_review') entry.elements.status.value = 'confirmed';
    const titleEl = entryPanel.querySelector('#financeEntryTitle');
    if (titleEl) titleEl.textContent = refund ? '记录退款' : '编辑 / 核对这笔';
    const warnEl = entryPanel.querySelector('#financeEntryWarnings');
    if (warnEl) warnEl.textContent = (row.warnings || []).join('；');
    if (entryPanel.classList.contains('atom-form-drawer')) {
      entryPanel.scrollTop = 0;
      const studio = window.AtomThemeStudio || window.AtomTheme;
      if (studio && typeof studio.openDrawer === 'function') {
        studio.openDrawer('view-money');
      } else if (!entryPanel.classList.contains('open')) {
        root.querySelector('.atom-drawer-trigger')?.click();
      }
    } else {
      entry.scrollIntoView({ behavior: 'smooth', block: 'center' });
      entry.elements.amount.focus();
    }
    saveDraft();
  }
  function saveDraft() { try { localStorage.setItem('finance-entry-draft-v1', JSON.stringify(Object.fromEntries(new FormData(entry)))); } catch { message('本机存储已满，请保持页面打开并尽快保存', true); } }
  async function flushOutbox() {
    if (busy || !outbox.length) return; busy = true;
    try {
      while (outbox.length) { await api('/finance/transactions', outbox[0]); outbox.shift(); storeOutbox(); }
      message('本机待上传记录已同步');
    } catch (e) { message(`仍有 ${outbox.length} 笔未上传：${e.message}。可修改待上传记录后重试。`, true); }
    finally { busy = false; renderOutbox(); await refresh(); }
  }
  async function remove(id) {
    if (!confirm('删除这笔流水？重复导入同一份账单时，该记录仍会被跳过。')) return;
    try { await api(`/finance/transactions/${encodeURIComponent(id)}`, {}, 'DELETE'); await refresh(); message('流水已删除'); } catch (e) { message(e.message, true); }
  }
  function exportCSV() {
    const rows = [['日期', '类型', '币种', '金额', '交易对象', '账户', '分类', '状态', '来源', '交易编号', '备注'], ...filtered().map(t => [t.date, flowNames[t.flow], t.currency, decimal(t.amount_minor, t.currency), t.merchant, accountName(t.account_id), t.category, statusNames[t.status], t.source, t.external_id, t.note])];
    const csv = '\uFEFF' + rows.map(row => row.map(value => { let text = String(value ?? ''); if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a'); a.href = url; a.download = `日常集-流水-${localDay()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function renderPreview(result) {
    preview = result.rows;
    if (result.headers) {
      const labels = { date: '日期', amount: '金额', debit: '支出列', credit: '收入列', merchant: '交易对象/描述', currency: '币种', external_id: '交易编号', flow: '收支类型' };
      root.querySelector('#financeMapping').innerHTML = '<p class="mini-note">调整列映射后，再点一次“识别并预览”。</p><div class="finance-mapping">' + Object.entries(labels).map(([key, label]) => `<label>${label}<select data-map="${key}"><option value="-1">不使用</option>${result.headers.map((h, i) => `<option value="${i}" ${Number(result.mapping[key]) === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`).join('') + '</div>';
    }
    if (result.mapping_required) { root.querySelector('#financePreview').innerHTML = '<p class="finance-warning">请在上方指定日期和金额列，再点“识别并预览”。</p>'; return; }
    root.querySelector('#financePreview').innerHTML = `<div class="finance-preview-head"><strong>预览 ${preview.length} 条 · 已存在 ${preview.filter(r => r.existing_id && !r.updatable).length} 条 · 可更新入账 ${preview.filter(r => r.updatable).length} 条</strong><p class="mini-note">金额、币种或日期不明的记录保留为待确认，不计入统计。可取消勾选不需要的记录。</p></div><div class="finance-preview-list">${preview.map((r, i) => `<article class="finance-preview-row" data-preview-row="${i}"><label class="finance-check"><input type="checkbox" data-include="${i}" ${r.existing_id && !r.updatable ? 'disabled' : 'checked'}>${r.updatable ? '更新原待入账流水' : r.existing_id ? '已存在，将跳过' : `第 ${i + 1} 条`}</label><div class="form-row"><input data-preview="amount" data-index="${i}" aria-label="第 ${i + 1} 条金额" type="number" inputmode="decimal" step="0.01" value="${esc(r.amount)}" placeholder="金额待补"><select data-preview="currency" data-index="${i}" aria-label="第 ${i + 1} 条币种"><option value="">币种待确认</option>${currencyOptions(r.currency)}</select></div><div class="form-row"><input data-preview="merchant" data-index="${i}" aria-label="第 ${i + 1} 条商户" value="${esc(r.merchant)}" placeholder="商户"><input data-preview="date" data-index="${i}" aria-label="第 ${i + 1} 条日期" type="date" value="${esc(r.date)}"></div><div class="form-row"><select data-preview="flow" data-index="${i}" aria-label="第 ${i + 1} 条类型">${options(flowNames, r.flow)}</select><select data-preview="status" data-index="${i}" aria-label="第 ${i + 1} 条状态">${options(statusNames, r.status)}</select></div><input data-preview="category" data-index="${i}" aria-label="第 ${i + 1} 条分类" list="financeCategories" value="${esc(r.category)}"><p class="finance-warning">${esc((r.warnings || []).join('；'))}</p></article>`).join('')}</div><button class="btn primary" type="button" data-finance="commit">保存勾选记录</button>`;
  }
  entry.addEventListener('click', e => {
    const modeBtn = e.target.closest('[data-aa-mode]');
    if (modeBtn) {
      const mode = modeBtn.dataset.aaMode;
      const curCat = entry.elements.category.value;
      const isGeneric = !curCat || ['未分类', '账户转账', '转账红包', '退款', '其他收入'].includes(curCat);
      const curNote = entry.elements.note.value || '';
      if (mode === 'aa_out') {
        entry.elements.flow.value = 'expense';
        if (isGeneric) entry.elements.category.value = '吃饭';
        if (!/\[AA分摊\]/.test(curNote)) entry.elements.note.value = curNote ? `${curNote} [AA分摊]` : '[AA分摊]';
      } else if (mode === 'aa_in') {
        entry.elements.flow.value = 'refund';
        if (isGeneric) entry.elements.category.value = '吃饭';
        if (!/\[别人A钱\]/.test(curNote)) entry.elements.note.value = curNote ? `${curNote} [别人A钱]` : '[别人A钱]';
      } else if (mode === 'redpacket_in') {
        entry.elements.flow.value = 'income';
        entry.elements.category.value = '转账红包';
      }
      entry.querySelectorAll('[data-aa-mode]').forEach(b => b.classList.toggle('active', b === modeBtn));
      updateEntryMode(); saveDraft();
      return;
    }
    const catBtn = e.target.closest('[data-aa-cat]');
    if (catBtn) {
      if (entry.elements.flow.value === 'transfer') entry.elements.flow.value = 'expense';
      entry.elements.category.value = catBtn.dataset.aaCat;
      entry.querySelectorAll('[data-aa-cat]').forEach(b => b.classList.toggle('active', b === catBtn));
      updateEntryMode(); saveDraft();
    }
  });
  entry.addEventListener('input', saveDraft);
  entry.addEventListener('change', e => {
    if (e.target.name === 'account_id') { const a = data.accounts.find(a => a.id === e.target.value); if (a) entry.elements.currency.value = a.currency; }
    if (e.target.name === 'currency') { const a = data.accounts.find(a => a.id === entry.elements.account_id.value); if (a && a.currency !== e.target.value) entry.elements.account_id.value = ''; }
    if (e.target.name === 'transfer_account_id') entry.elements.destination_amount.value = '';
    updateEntryMode(); saveDraft();
  });
  entry.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true;
    const row = Object.fromEntries(new FormData(entry)); row.id ||= crypto.randomUUID(); row.remember_merchant = entry.elements.remember_merchant.checked;
    const existingOutbox = outbox.findIndex(r => r.id === row.id);
    try {
      await api('/finance/transactions', row);
      if (existingOutbox >= 0) { outbox.splice(existingOutbox, 1); storeOutbox(); }
      resetEntry(); await refresh(); message('已保存并同步');
    } catch (error) {
      if (!error.http || error.http >= 500) {
        try { if (existingOutbox >= 0) outbox[existingOutbox] = row; else outbox.push(row); storeOutbox(); resetEntry(); renderOutbox(); message('已保存在本机，联网后补传'); }
        catch { message('本机存储不可用，记录尚未保存，请保留当前输入', true); }
      } else message(error.message, true);
    } finally { busy = false; }
  });
  importForm.elements.file.addEventListener('change', () => { csvText = ''; preview = []; root.querySelector('#financeMapping').innerHTML = ''; root.querySelector('#financePreview').innerHTML = ''; });
  importForm.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true;
    try {
      const file = importForm.elements.file.files[0];
      const body = Object.fromEntries(new FormData(importForm)); delete body.file; delete body.encoding;
      if (file) {
        if (file.size > 10000000) throw new Error('文件请控制在 10MB 内');
        const isExcel = /\.(xlsx|xls)$/i.test(file.name);
        const arrayBuf = await file.arrayBuffer();
        if (isExcel) {
          const bytes = new Uint8Array(arrayBuf);
          let binary = '';
          const chunk = 8192;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
          }
          body.buffer = btoa(binary);
          body.filename = file.name;
          delete body.csv;
          delete body.text;
        } else {
          csvText = new TextDecoder(importForm.elements.encoding.value).decode(arrayBuf);
          body.csv = csvText;
          delete body.text;
        }
      }
      else if (!body.text.trim()) throw new Error('请粘贴交易文字或选择账单文件 (CSV/XLSX)');
      const maps = root.querySelectorAll('[data-map]'); if (maps.length) body.mapping = Object.fromEntries(Array.from(maps).map(s => [s.dataset.map, Number(s.value)]));
      previewRequest = body; const result = await api('/finance/import/preview', body); renderPreview(result); message(result.mapping_required ? '请先指定账单的日期和金额列' : '识别完成，请核对预览');
    } catch (e) { message(e.message, true); } finally { busy = false; }
  });
  root.addEventListener('change', e => {
    if (e.target.dataset.preview) { const row = preview[Number(e.target.dataset.index)]; row[e.target.dataset.preview] = e.target.value || null; }
    if (e.target.id === 'financeCurrency') { setDisplayCurrency(e.target.value); return; }
    if (['financeMonth', 'financeAccountFilter', 'financeStatus'].includes(e.target.id)) render();
  });
  root.querySelector('#financeSearch').addEventListener('input', render);
  root.querySelector('#financeAccountForm').addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true;
    const form = e.currentTarget;
    try { const row = Object.fromEntries(new FormData(form)); row.archived = form.elements.archived.checked; await api('/finance/accounts', row); form.reset(); form.elements.id.value = ''; await refresh(); message('账户已保存'); } catch (e) { message(e.message, true); } finally { busy = false; }
  });
  root.querySelector('#financePreferences').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const form = e.currentTarget, cur = getDisplayCurrency();
      const rates = {};
      for (const c of ['SGD', 'MYR', 'USD', 'HKD', 'JPY']) {
        if (form.elements[`rate_${c}`]) rates[c] = Number(form.elements[`rate_${c}`].value) || DEFAULT_RATES[c];
      }
      await api('/finance/preferences', {
        default_currency: form.elements.default_currency.value,
        display_currency: cur,
        rates,
        budgets: { [cur]: form.elements.budget.value || '0' }
      });
      await refresh(); message('默认币种、预算与汇率已保存');
    } catch (e) { message(e.message, true); }
  });
  root.querySelector('#btnEmailSyncNow')?.addEventListener('click', async () => {
    const btn = root.querySelector('#btnEmailSyncNow');
    btn.disabled = true; btn.textContent = '正在检查...';
    try {
      const res = await api('/finance/email/sync', {});
      message(res.message);
      await loadEmailStatus();
      await refresh();
    } catch (e) {
      message(e.message, true);
    } finally {
      btn.disabled = false; btn.textContent = '🔄 检查新账单';
    }
  });
  // 原地无闪烁更新选中态与联动流水（保证鼠标悬浮切换时 SVG 弹簧弹出动效 60fps 流畅不断）
  function applyCategorySelectionInPlace(cat, color, pctText, amtText) {
    if (chartMode === 'income') {
      selectedCategory = '';
      selectedIncomeBucket = cat || '';
    } else {
      selectedIncomeBucket = '';
      selectedCategory = cat || '';
    }
    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    selectedCategoryColor = color || (chartMode === 'income' ? '#16a34a' : '#f26444');

    const wrap = root.querySelector('.finance-donut-wrap');
    const valEl = root.querySelector('#financeDonutCenterVal');
    const subEl = root.querySelector('#financeDonutCenterSub');
    if (valEl && subEl) {
      if (activeKey) {
        valEl.textContent = pctText || '';
        subEl.textContent = amtText || '';
      } else if (wrap) {
        valEl.textContent = wrap.dataset.topPct || '';
        subEl.textContent = wrap.dataset.totalAmt || '';
      }
    }

    root.querySelectorAll('.finance-donut-slice-wrap[data-finance-cat], .finance-donut-leg-row[data-finance-cat]').forEach(el => {
      const match = activeKey && el.dataset.financeCat === activeKey;
      el.classList.toggle('is-selected', Boolean(match));
      el.classList.toggle('is-dimmed', Boolean(activeKey) && !match);
    });
    root.querySelectorAll('.finance-cat-btn[data-finance-cat]').forEach(el => {
      const c = el.dataset.financeCat;
      const match = activeKey && (chartMode === 'expense' && activeKey === '__other__' ? otherCategoryNames.has(c) : c === activeKey);
      el.classList.toggle('is-selected', Boolean(match));
    });

    const records = filtered();
    const displayCurrency = getDisplayCurrency();
    const month = root.querySelector('#financeMonth').value;
    const account = root.querySelector('#financeAccountFilter').value;
    const monthly = data.transactions.filter(t => (!month || t.date.startsWith(month)) && t.status === 'confirmed' && (!account || t.account_id === account || t.transfer_account_id === account));
    const incomeBucketLabels = { redpacket: '转账红包', refund: '退款 / AA回款', salary: '工资劳务', wealth: '理财收益', other_income: '其他收入' };
    const pillLabel = chartMode === 'income' ? (incomeBucketLabels[activeKey] || activeKey) : (activeKey === '__other__' ? '其他' : activeKey);
    const catPillHtml = activeKey
      ? `<button type="button" class="finance-cat-pill" data-finance-cat-clear="1" style="--cat-hl-color:${esc(selectedCategoryColor)}"><i style="background:${esc(selectedCategoryColor)}"></i><span>正在看：${esc(pillLabel)}（${records.length} 笔）</span><b>×</b></button>`
      : '';
    root.querySelector('#financeListHint').innerHTML = catPillHtml + (root.querySelector('#financeStatus').value === 'needs_review' ? '显示全部待确认记录；确认前不计入收支。' : `包含多币种流水，已统一折算为 ${esc(displayCurrency)} 展示；${monthly.filter(t => t.flow === 'transfer').length} 笔账户转账未计入消费。`);
    root.querySelector('#financeList').innerHTML = records.length ? records.map(rowHTML).join('') : '<p class="empty-state">这里还没有符合筛选条件的流水。</p>';
  }

  let activePendingZip = null;
  root.addEventListener('mouseover', e => {
    const clearHover = e.target.closest('[data-finance-cat-clear]');
    if (clearHover && (selectedCategory || selectedIncomeBucket)) {
      applyCategorySelectionInPlace('');
      return;
    }
    const target = e.target.closest('[data-finance-cat]');
    if (!target) return;
    const cat = target.dataset.financeCat;
    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    if (cat === activeKey) return;
    applyCategorySelectionInPlace(
      cat,
      target.dataset.catColor || (chartMode === 'income' ? '#16a34a' : '#f26444'),
      target.dataset.catPct ? `${target.dataset.catPct}%` : '',
      target.dataset.catAmt || ''
    );
  });
  root.addEventListener('click', async e => {
    const modeBtn = e.target.closest('[data-finance-chart-mode]');
    if (modeBtn) {
      const nextMode = modeBtn.dataset.financeChartMode;
      if (nextMode && nextMode !== chartMode) {
        chartMode = nextMode;
        selectedCategory = '';
        selectedIncomeBucket = '';
        render();
      }
      return;
    }
    const catClear = e.target.closest('[data-finance-cat-clear]');
    if (catClear) {
      applyCategorySelectionInPlace('');
      return;
    }
    const catTarget = e.target.closest('[data-finance-cat]');
    if (catTarget) {
      const cat = catTarget.dataset.financeCat;
      const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
      if (activeKey === cat) {
        applyCategorySelectionInPlace('');
      } else {
        applyCategorySelectionInPlace(
          cat,
          catTarget.dataset.catColor || (chartMode === 'income' ? '#16a34a' : '#f26444'),
          catTarget.dataset.catPct ? `${catTarget.dataset.catPct}%` : '',
          catTarget.dataset.catAmt || ''
        );
      }
      if ((selectedCategory || selectedIncomeBucket) && window.innerWidth <= 960) {
        const ledger = root.querySelector('.finance-ledger-panel');
        if (ledger) ledger.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    const unlockBtn = e.target.closest('.btn-pending-unlock');
    if (unlockBtn) {
      const id = unlockBtn.dataset.id;
      const channel = unlockBtn.dataset.channel;
      const filename = unlockBtn.dataset.filename;
      activePendingZip = { id, channel, filename };

      const modal = root.querySelector('#emailUnlockModal');
      const titleEl = root.querySelector('#emailUnlockModalTitle');
      const descEl = root.querySelector('#emailUnlockModalDesc');
      const fileEl = root.querySelector('#emailUnlockModalFile');
      const submitBtn = root.querySelector('#btnSubmitUnlockModal');

      if (channel === 'wechat') {
        if (titleEl) titleEl.textContent = '🔑 输入微信支付账单解压码';
        if (descEl) descEl.textContent = '请打开手机「微信」App ➜ 查看「微信支付」官方服务通知中收到的 6 位解压码：';
        if (submitBtn) submitBtn.textContent = '立即解压微信账单';
      } else if (channel === 'alipay') {
        if (titleEl) titleEl.textContent = '🔑 输入支付宝账单解压码';
        if (descEl) descEl.textContent = '请打开手机「支付宝」App ➜ 底部「消息」➜ 查看「账单文件已生成」通知中的 6 位解压码：';
        if (submitBtn) submitBtn.textContent = '立即解压支付宝账单';
      } else {
        if (titleEl) titleEl.textContent = '🔑 输入账单解压码';
        if (descEl) descEl.textContent = '请输入该账单压缩包的 6 位解压密码：';
        if (submitBtn) submitBtn.textContent = '立即解压入账';
      }
      if (fileEl) fileEl.textContent = `待解压文件：${filename}`;

      if (modal) {
        modal.style.display = 'flex';
        const input = root.querySelector('#emailUnlockPasswordInput');
        if (input) { input.value = ''; input.focus(); }
      }
      return;
    }

    const dismissBtn = e.target.closest('.btn-pending-dismiss');
    if (dismissBtn) {
      const id = dismissBtn.dataset.id;
      if (confirm('确定要忽略此待解压账单吗？')) {
        try {
          await api(`/finance/email/pending/${encodeURIComponent(id)}`, {}, 'DELETE');
          await loadEmailStatus();
        } catch (err) {
          message(err.message, true);
        }
      }
      return;
    }
  });

  root.querySelector('#btnCancelUnlockModal')?.addEventListener('click', () => {
    const modal = root.querySelector('#emailUnlockModal');
    if (modal) modal.style.display = 'none';
  });
  root.querySelector('#btnSubmitUnlockModal')?.addEventListener('click', async () => {
    const input = root.querySelector('#emailUnlockPasswordInput');
    const pwd = (input?.value || '').trim();
    if (!pwd) { alert('请输入 6 位解压码'); return; }
    const btn = root.querySelector('#btnSubmitUnlockModal');
    btn.disabled = true; btn.textContent = '解压中...';
    try {
      const res = await api('/finance/email/unlock', {
        id: activePendingZip?.id,
        channel: activePendingZip?.channel,
        password: pwd
      });
      message(res.message);
      root.querySelector('#emailUnlockModal').style.display = 'none';
      if (input) input.value = '';
      await loadEmailStatus();
      await refresh();
    } catch (e) {
      message(e.message, true);
    } finally {
      btn.disabled = false; btn.textContent = '立即解压入账';
    }
  });
  root.addEventListener('click', async e => {
    const pill = e.target.closest('#financeCurrencyPills .pill-btn');
    if (pill) { setDisplayCurrency(pill.dataset.currency); return; }
    const button = e.target.closest('[data-finance]'); if (!button) return;
    const action = button.dataset.finance, id = button.dataset.id, row = data.transactions.find(r => r.id === id);
    try {
      if (action === 'refresh') await refresh();
      if (action === 'review') { root.querySelector('#financeStatus').value = 'needs_review'; render(); root.querySelector('#financeList').scrollIntoView({ behavior: 'smooth' }); }
      if (action === 'reset' && !entryPanel.contains(button)) resetEntry();
      if (action === 'edit') edit(row);
      if (action === 'refund') edit(row, true);
      if (action === 'delete') await remove(id);
      if (action === 'merge' && confirm('确认这是同一笔交易？合并后保留已有流水及导入去重信息。')) { await api(`/finance/transactions/${encodeURIComponent(id)}/merge`, { target_id: row.duplicate_of }); await refresh(); message('已合并，收支只计算一次'); }
      if (action === 'export') exportCSV();
      if (action === 'reclean') {
        button.disabled = true;
        const origText = button.textContent;
        button.textContent = '⏳ 整理中...';
        try {
          const res = await api('/finance/transactions/reclean', { method: 'POST' });
          await refresh();
          const skipText = res.skipped_manual > 0 ? `（已跳过 ${res.skipped_manual} 笔手动编辑记录）` : '';
          message((res.updated > 0 ? `✨ 智能整理完成：已识别并优化 ${res.updated} 笔交易的商户与分类！` : `✨ 已检查 ${res.total} 笔自动采集流水，当前商户与分类均已是最优状态！`) + skipText);
        } catch (err) {
          message(err.message || '整理失败', true);
        } finally {
          button.disabled = false;
          button.textContent = origText;
        }
      }
      if (action === 'retry') await flushOutbox();
      if (action === 'edit-outbox') edit(outbox.find(r => r.id === id));
      if (action === 'reset-account') { const f = root.querySelector('#financeAccountForm'); f.reset(); f.elements.id.value = ''; }
      if (action === 'copy-account') { await navigator.clipboard.writeText(id); message('账户 ID 已复制'); }
      if (action === 'edit-account') { const a = data.accounts.find(a => a.id === id), f = root.querySelector('#financeAccountForm'); for (const key of ['id','name','currency','institution','kind','card_suffix']) f.elements[key].value = a[key] || ''; f.elements.opening_balance.value = decimal(a.opening_balance_minor, a.currency); f.elements.archived.checked = Boolean(a.archived); f.scrollIntoView({ behavior: 'smooth' }); }
      if (action === 'commit') {
        if (busy) return; busy = true; button.disabled = true;
        try {
          const rows = preview.filter((r, i) => root.querySelector(`[data-include="${i}"]`)?.checked).map(r => ({ ...r, account_id: previewRequest.account_id || null }));
          if (!rows.length) throw new Error('没有勾选待保存的记录');
          const result = await api('/finance/import/commit', { rows });
          root.querySelector('#financePreview').innerHTML = ''; preview = []; await refresh(); message(`新增 ${result.inserted} 条，更新入账 ${result.updated} 条，跳过重复 ${result.duplicates} 条；其中 ${result.review} 条待确认`);
        } finally { busy = false; button.disabled = false; }
      }
    } catch (error) { message(error.message, true); }
  });
  const draft = getLocal('finance-entry-draft-v1', null);
  window.FinanceWorkbench = {
    render: () => { if (loaded) render(); },
    remove, exportCSV, refresh, format, formatAmount, convert, getDisplayCurrency, setDisplayCurrency,
    dashboard(records) {
      const displayCurrency = getDisplayCurrency();
      const month = localDay().slice(0, 7);
      let expense = 0;
      // 权威数据源：当后端账目已加载完成时，直接以 data.transactions 为唯一准绳，与记账模块 100% 对齐
      if (loaded && Array.isArray(data.transactions)) {
        const monthly = data.transactions.filter(t => t.date && t.date.startsWith(month) && t.status === 'confirmed');
        for (const t of monthly) {
          const raw = t.amount_minor != null ? (t.amount_minor / 10 ** (currencies[t.currency] ?? 2)) : (Number(t.amount) || 0);
          const cur = t.currency || 'CNY';
          const conv = convert(raw, cur, displayCurrency);
          if (t.flow === 'expense') expense += conv;
          else if (t.flow === 'refund') expense -= conv;
        }
      } else {
        const list = Array.isArray(records) ? records : [];
        for (const r of list) {
          if (r.type === 'money' && r.date && r.date.startsWith(month)) {
            const d = r.data || {};
            if (d.status && d.status !== 'confirmed') continue;
            const raw = Number(d.amount) || 0;
            const cur = d.currency || 'CNY';
            const conv = convert(raw, cur, displayCurrency);
            if (d.flow === 'expense') expense += conv;
            else if (d.flow === 'refund') expense -= conv;
          }
        }
      }
      const budgetMinor = data.preferences?.budgets?.[displayCurrency] || 0;
      const budget = budgetMinor ? budgetMinor / 10 ** (currencies[displayCurrency] ?? 2) : 0;
      const prefix = displayCurrency === 'CNY' ? '¥' : `${displayCurrency} `;
      const formatted = `${prefix}${expense.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const hint = budget ? `本月预算余量 ${prefix}${Math.max(0, budget - expense).toFixed(2)}` : `折合全币种总支出（${displayCurrency}视角）`;
      return { text: formatted, hint, amount: expense, currency: displayCurrency };
    }
  };
  refresh().then(() => { if (draft && ['id', 'amount', 'merchant', 'note'].some(key => draft[key])) { for (const [key, value] of Object.entries(draft)) if (entry.elements[key]) { if (entry.elements[key].type === 'checkbox') entry.elements[key].checked = true; else entry.elements[key].value = value; } updateEntryMode(); } if (outbox.length && navigator.onLine) flushOutbox(); });
  window.addEventListener('online', flushOutbox);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden && document.getElementById('view-money')?.classList.contains('active')) refresh(); }, 20000);
})();
