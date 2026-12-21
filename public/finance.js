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
  const incomeBucketLabels = { redpacket: '转账红包', refund: '退款 / AA回款', salary: '工资劳务', wealth: '理财收益', other_income: '其他收入' };
  const categories = ['未分类', '吃饭', '交通', '日用', '购物', '住宿', '娱乐', '房租', '学习', '看病', '理财', '旅行', '手续费', '工资', '转账红包', '退款', '其他收入', '账户转账', '其他'];
  const DEFAULT_RATES = { CNY: 1.0, SGD: 5.35, MYR: 1.62, USD: 7.20, EUR: 7.80, GBP: 9.35, HKD: 0.92, JPY: 0.048, AUD: 4.70 };
  const CHANNEL_META = {
    wechat: { color: '#16a34a', bg: 'rgba(22, 163, 74, 0.08)', border: 'rgba(22, 163, 74, 0.25)', icon: '💬', cardTitle: '【微信支付】待解压账单', hint: '微信支付公众号服务通知中已发送解压码', btn: '🔑 输入微信解压码', modalTitle: '🔑 输入微信支付账单解压码', modalDesc: '请打开手机「微信」App ➜ 查看「微信支付」官方服务通知中收到的 6 位解压码：', submitBtn: '立即解压微信账单' },
    alipay: { color: '#2563eb', bg: 'rgba(37, 99, 235, 0.08)', border: 'rgba(37, 99, 235, 0.25)', icon: '💳', cardTitle: '【支付宝】待解压账单', hint: '手机支付宝 App「消息」已收到 6 位解压码', btn: '🔑 输入支付宝解压码', modalTitle: '🔑 输入支付宝账单解压码', modalDesc: '请打开手机「支付宝」App ➜ 底部「消息」➜ 查看「账单文件已生成」通知中的 6 位解压码：', submitBtn: '立即解压支付宝账单' }
  };

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const localDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const getRates = () => ({ ...DEFAULT_RATES, ...(data.preferences?.rates || {}) });
  const convert = (amount, fromCur, toCur) => {
    if (!amount || fromCur === toCur) return Number(amount) || 0;
    const rates = getRates();
    return ((Number(amount) || 0) * (rates[fromCur] ?? DEFAULT_RATES[fromCur] ?? 1)) / (rates[toCur] ?? DEFAULT_RATES[toCur] ?? 1);
  };
  const txRaw = t => (t.amount_minor != null ? t.amount_minor / 10 ** (currencies[t.currency] ?? 2) : (t.amount != null ? Number(t.amount) : null));
  const txInDisplay = (t, cur) => convert(txRaw(t) || 0, t.currency || 'CNY', cur);
  const getDisplayCurrency = () => localStorage.getItem('atom_display_currency') || data.preferences?.display_currency || 'CNY';
  const formatAmount = (val, cur) => { const p = currencies[cur] ?? 2; return `${cur} ${(Number(val) || 0).toLocaleString('zh-CN', { minimumFractionDigits: p, maximumFractionDigits: p })}`; };
  const format = (minor, cur) => formatAmount(Number(minor || 0) / 10 ** (currencies[cur] ?? 2), cur);
  const decimal = (minor, cur) => minor == null ? '' : (minor / 10 ** (currencies[cur] ?? 2)).toFixed(currencies[cur] ?? 2);
  const options = (values, selected) => Object.entries(values).map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const currencyOptions = selected => options(Object.fromEntries(Object.keys(currencies).map(c => [c, c])), selected);
  const getLocal = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };

  let data = { transactions: [], accounts: [], preferences: { default_currency: 'CNY', display_currency: 'CNY', budgets: {}, rates: DEFAULT_RATES } };
  let loaded = false, busy = false, preview = [], csvText = '', previewRequest = {}, outbox = getLocal('finance-outbox-v1', []);
  let refreshPromise = null, chartMode = 'expense', selectedCategory = '', selectedCategoryColor = '#f26444', otherCategoryNames = new Set(), selectedIncomeBucket = '', activePendingZip = null, notifLogsCache = [], notifChannel = '', notifMsgType = '', pendingScreenshot = null;

  root.setAttribute('data-user-content', 'true');
  root.innerHTML = `
    <div class="finance-toolbar"><div><p class="eyebrow">日常收支</p><h2>把钱花得明白</h2><p id="financeSync" class="mini-note" role="status">正在读取账目…</p></div><div style="display:flex;gap:8px;align-items:center;"><button type="button" class="btn ghost compact" data-finance="reclean" title="根据商户与商品说明，智能重析提取真实商家与分类">✨ 智能整理</button><button type="button" class="btn ghost compact" data-finance="refresh">刷新</button></div></div>
    <div id="financeMessage" class="finance-message" role="status" aria-live="polite" hidden></div>
    <div id="financeOutbox" hidden></div>
    <div class="finance-filters">
      <label>月份<input type="month" id="financeMonth" value="${localDay().slice(0, 7)}"></label>
      <label>全局折算视角<select id="financeCurrency">${currencyOptions('CNY')}</select></label>
      <div class="currency-pills" id="financeCurrencyPills">${['CNY|🇨🇳', 'SGD|🇸🇬', 'MYR|🇲🇾'].map(s => { const [c, f] = s.split('|'); return `<button type="button" class="pill-btn" data-currency="${c}">${f} ${c}</button>`; }).join('')}</div>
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
            <div class="finance-aa-actions"><button type="button" class="finance-aa-btn" data-aa-mode="aa_out">💸 我A给别人</button><button type="button" class="finance-aa-btn" data-aa-mode="aa_in">🤝 别人给我A钱</button><button type="button" class="finance-aa-btn" data-aa-mode="redpacket_in">🧧 纯收红包/转账</button></div>
            <div class="finance-aa-cats" id="financeAACats"><span class="mini-note">归属分类：</span>${['吃饭', '娱乐', '交通', '住宿', '日用', '购物', '看病', '旅行'].map(c => `<button type="button" class="finance-aa-cat" data-aa-cat="${c}">${c}</button>`).join('')}</div>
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
        <details class="panel finance-details finance-backfill-panel"><summary>📥 付款补录与账单导入（微信 / 支付宝 / 截图）</summary><p class="mini-note">接好手机自动化后，明确的付款通知自动入账。这里可直接上传/粘贴付款截图由 AI 识图，或导入账单对账。</p>
          <form id="financeImport">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
              <input type="file" id="financeScreenshotFile" accept="image/*" hidden>
              <button type="button" class="btn ghost compact" data-finance="pick-screenshot">📷 上传付款截图</button>
              <span class="mini-note">支持直接 Ctrl+V / 长按粘贴微信、支付宝或银行截图</span>
            </div>
            <div id="financeScreenshotPreview" hidden style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:8px 10px;margin-bottom:8px;border:1px dashed var(--border,rgba(148,163,184,0.45));border-radius:10px;background:var(--surface,rgba(255,255,255,0.5));">
              <img id="financeScreenshotThumb" alt="待识别付款截图" style="max-height:110px;max-width:120px;border-radius:8px;object-fit:contain;">
              <div style="flex:1;min-width:140px;"><div id="financeScreenshotMeta" class="mini-note" style="word-break:break-all;"></div><button type="button" class="btn ghost compact" data-finance="clear-screenshot" style="margin-top:6px;">❌ 移除截图</button></div>
            </div>
            <label class="field"><span>或粘贴截图识别文字、银行短信、邮件正文</span><textarea name="text" rows="3" maxlength="20000" placeholder="例如 DBS: You paid SGD 12.50 to FairPrice on 15/10/2026. Ref: ABC12345"></textarea></label>
            <div class="form-row"><label class="field"><span>所属账户</span><select name="account_id"></select></label><label class="field"><span>币种（可不指定）</span><select name="currency"><option value="">从内容 / 账户识别</option>${currencyOptions('')}</select></label></div>
            <details class="finance-details"><summary>导入账单文件 (微信/支付宝/银行 CSV & XLSX)</summary><label class="field"><span>文件编码 (仅 CSV)</span><select name="encoding"><option value="utf-8">UTF-8（常见英文/微信）</option><option value="gb18030">GB18030（支付宝/部分中文）</option></select></label><label class="field"><span>选择文件（支持 .csv / .xlsx / .xls，最大 10MB）</span><input type="file" name="file" accept=".csv,.tsv,.xlsx,.xls,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"></label><div class="form-row"><label class="field"><span>日期格式</span><select name="date_format"><option value="DMY">日/月/年（新加坡常见）</option><option value="MDY">月/日/年</option></select></label><label class="field"><span>无收支列时，正数表示</span><select name="positive_flow"><option value="">待确认</option><option value="expense">支出</option><option value="income">收入</option></select></label></div><div id="financeMapping"></div><p class="mini-note">原生支持微信支付生成的 .xlsx 流水文件及支付宝 .csv 账单文件，自动识别列名与表头信息。</p></details>
            <button class="btn ghost" type="submit">识别并预览</button>
          </form><div id="financePreview"></div>
        </details>
        <details class="panel finance-details email-sync-panel" id="financeEmailSyncPanel">
          <summary>📧 邮箱账单自动同步（每 2 小时检查一次）</summary>
          <div class="panel-head" style="margin-top:8px;"><div><p class="eyebrow">自动同步</p><h2>邮箱账单自动同步</h2></div><button type="button" class="btn ghost compact" id="btnEmailSyncNow" style="font-size:0.8rem;">🔄 检查新账单</button></div>
          <div id="emailPendingZipsContainer"></div>
          <div id="emailSyncStatusMsg" class="mini-note" style="color:#64748b;">正在读取邮箱同步配置 · 后台每 2 小时自动检查一次</div>
        </details>
      </div>
    </div>
    <details class="panel finance-details"><summary>账户与预算设置</summary><p class="mini-note">余额依据你录入的期初余额和已确认流水估算，不是银行实时余额。信用卡欠款的期初余额填负数。</p><div id="financeAccounts" class="finance-account-grid"></div>
      <form id="financeAccountForm"><input type="hidden" name="id"><div class="form-row"><label class="field"><span>账户名称</span><input name="name" required maxlength="80" placeholder="例如 新加坡银行卡"></label><label class="field"><span>币种</span><select name="currency">${currencyOptions('SGD')}</select></label></div><div class="form-row"><label class="field"><span>类型</span><select name="kind">${options({ bank: '银行账户', credit: '信用卡', wallet: '电子钱包', cash: '现金' }, 'bank')}</select></label><label class="field"><span>银行 / 钱包</span><input name="institution" list="financeInstitutions" maxlength="60" placeholder="银行未定可留空"></label></div><datalist id="financeInstitutions"><option value="DBS/POSB"><option value="OCBC"><option value="UOB"><option value="TNG"><option value="支付宝"></datalist><div class="form-row"><label class="field"><span>卡号末四位（可选）</span><input name="card_suffix" inputmode="numeric" maxlength="4" pattern="[0-9]{4}"></label><label class="field"><span>记账前期初余额（未知留空）</span><input name="opening_balance" type="number" step="0.01" inputmode="decimal"></label></div><label class="finance-check"><input name="archived" type="checkbox">归档账户，保留历史流水</label><button class="btn ghost" type="submit">保存账户</button><button class="btn ghost" type="button" data-finance="reset-account">新建账户</button></form>
      <form id="financePreferences" class="finance-prefs">
        <div class="form-row"><label class="field"><span>记账默认录入币种</span><select name="default_currency">${currencyOptions('CNY')}</select></label><label class="field"><span id="financeBudgetLabel">所选视角月预算</span><input name="budget" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0 表示不设预算"></label></div>
        <details class="finance-details"><summary>汇率设置（基准对人民币 CNY）</summary><p class="mini-note">切换视角或看总看板时，系统以此汇率折算多币种流水。</p><div class="finance-rates-grid" id="financeRatesGrid">${[['SGD', '0.001', 5.35], ['MYR', '0.001', 1.62], ['USD', '0.001', 7.20], ['HKD', '0.001', 0.92], ['JPY', '0.0001', 0.048]].map(([c, st, v]) => `<label><span>1 ${c} 相当于 (CNY)</span><input name="rate_${c}" type="number" step="${st}" min="${st}" value="${v}"></label>`).join('')}</div></details>
        <button class="btn ghost" type="submit">保存偏好与汇率</button>
      </form>
    </details>
    <details class="panel finance-details" id="financeNotifLogsPanel">
      <summary>📡 通知抓包与解析诊断（微信 / 支付宝分流 + 普通/付款隔离）</summary>
      <p id="financeNotifStats" class="mini-note" style="margin-top:8px;">展开后自动加载分桶抓包记录，自动隔离普通聊天与付款通知。</p>
      <div id="financeNotifChannelTabs" class="finance-notif-pillrow">
        <button type="button" class="btn ghost compact" data-finance="notif-channel" data-channel="">全部渠道</button>
        <button type="button" class="btn ghost compact" data-finance="notif-channel" data-channel="wechat">💬 微信</button>
        <button type="button" class="btn ghost compact" data-finance="notif-channel" data-channel="alipay">💙 支付宝</button>
        <button type="button" class="btn ghost compact" data-finance="notif-channel" data-channel="other">🌐 其他/截屏</button>
      </div>
      <div id="financeNotifTypeTabs" class="finance-notif-pillrow">
        <button type="button" class="btn ghost compact" data-finance="notif-type" data-type="">全部类型</button>
        <button type="button" class="btn ghost compact" data-finance="notif-type" data-type="payment">💳 付款消息</button>
        <button type="button" class="btn ghost compact" data-finance="notif-type" data-type="normal">💬 普通消息</button>
        <button type="button" class="btn ghost compact" data-finance="notif-type" data-type="live_card">⚡ 实时卡片</button>
      </div>
      <div class="finance-notif-controls">
        <select id="financeNotifFilter" aria-label="按解析结果筛选">
          <option value="">全部结果</option>
          <option value="error">报错 (error)</option>
          <option value="ignored">已跳过 (ignored)</option>
          <option value="needs_review">待确认 (needs_review)</option>
          <option value="recorded">已记账 (recorded)</option>
          <option value="live_card">实时卡片 (live_card)</option>
          <option value="pending">待入账 (pending)</option>
          <option value="duplicate">重复 (duplicate)</option>
        </select>
        <button type="button" class="btn ghost compact" data-finance="load-notif-logs">🔄 刷新</button>
        <button type="button" class="btn ghost compact" data-finance="copy-notif-logs">📋 复制当前异常样本</button>
        <button type="button" class="btn ghost compact" data-finance="clear-normal-logs">🧹 仅清普通消息</button>
        <button type="button" class="btn ghost compact" data-finance="clear-notif-logs">🗑️ 清空全部</button>
      </div>
      <div id="financeNotifLogsList" class="finance-notif-list"></div>
    </details>
    <details class="panel finance-details"><summary>接入 iPhone：通知为主，截图补录 + 账单兜底</summary><p id="financeConnection" class="mini-note"></p><p><b>为什么打开微信/支付宝时抓不到通知？</b> 这是 iOS 系统限制：你在 App 前台付款或停留在会话里时，系统不会弹出横幅通知，「收到通知」自动化不会被触发。推荐按 <b>3 层兜底</b>使用，不漏一笔：</p><ul class="mini-note" style="margin:6px 0 10px 18px;line-height:1.6;"><li><b>① 后台自动抓通知</b>：锁屏或在其他 App 时，由 iOS「收到通知」自动化发到下方接口，微信/支付宝付款通知自动入账。</li><li><b>② 前台付款轻点背面</b>：在微信/支付宝内刚付完款没弹通知时，轻点背面触发「截屏 → 提取文本 → 发送」，毫秒级补录。</li><li><b>③ 邮箱账单自动对账</b>：每周/每月在微信/支付宝导出账单发到已绑定的邮箱，后端自动去重并补齐漏掉的每一笔（不会重复记账）。</li></ul><code class="finance-endpoint">${esc(location.origin)}/api/shortcut/bill</code><p class="mini-note">方法 POST；请求头加 <code>Authorization: Bearer 你的设备凭证</code>（建议加 UUID 作为 <code>Idempotency-Key</code>）。</p><p class="mini-note"><b>⚡ 极速模式（推荐 · 耗时 &lt; 0.3 秒）</b>：快捷指令 ① 获取屏幕截图 → ② <b>从图像中提取文本</b>（本机芯片 ~80ms，仅上传几百字节文字）→ ③ 获取 URL 内容（POST，请求体直接选<b>文件 → 图像中的文本</b>，或词典 <code>{"source":"ocr","text":"提取的文本"}</code>）→ ④ 显示通知（词典 <code>message</code>）。常见微信/支付宝小票 <b>0 大模型延迟、毫秒级入账</b>。</p><p class="mini-note"><b>📷 传图模式</b>：若直接传截图文件，请在「获取屏幕截图」后加一步 <b>「调整图像大小（宽 1200）」</b>，且 URL 末尾加 <code>?async=1</code>（<code>.../api/shortcut/bill?async=1</code>），手机端立刻秒回执、后台异步 AI 识图入账。</p><pre class="finance-example">${esc(JSON.stringify({ source: 'notification', app: '通知来源 App 变量', title: '通知标题变量', subtitle: '通知副标题变量', body: '通知正文变量', received_at: '收到通知时的 ISO 8601 时间，含时区', account_id: '对应账户 ID（可选）' }, null, 2))}</pre><p class="mini-note">若账户 ID 留空或填错，服务端会自动降级为无账户入账，不再报错拒收。</p></details>
    <div id="emailUnlockModal" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:99999; align-items:center; justify-content:center;">
      <div style="background:var(--card-bg, #ffffff); color:var(--text, #0f172a); border-radius:14px; width:90%; max-width:400px; padding:22px; box-shadow:0 20px 25px -5px rgba(0,0,0,0.25);">
        <h3 id="emailUnlockModalTitle" style="margin-top:0; margin-bottom:8px; font-size:1.1rem;">输入账单解压码</h3>
        <p id="emailUnlockModalDesc" style="font-size:0.84rem; color:#64748b; margin-bottom:12px; line-height:1.5;">请输入 6 位解压码：</p>
        <div id="emailUnlockModalFile" style="font-size:0.8rem; color:#0284c7; background:rgba(2,132,199,0.08); padding:6px 10px; border-radius:6px; margin-bottom:14px; word-break:break-all;"></div>
        <input type="text" id="emailUnlockPasswordInput" maxlength="16" placeholder="例如：123456" style="width:100%; font-size:1.2rem; letter-spacing:4px; text-align:center; padding:10px; border:1px solid #cbd5e1; border-radius:8px; margin-bottom:16px; box-sizing:border-box;">
        <div style="display:flex; justify-content:flex-end; gap:8px;"><button type="button" class="btn ghost compact" id="btnCancelUnlockModal">取消</button><button type="button" class="btn primary compact" id="btnSubmitUnlockModal">立即解压入账</button></div>
      </div>
    </div>`;

  const entryPanel = root.querySelector('.finance-entry-panel') || root, entry = entryPanel.querySelector('#financeEntry'), importForm = root.querySelector('#financeImport');
  entryPanel.querySelector('[data-finance="reset"]')?.addEventListener('click', () => resetEntry());
  function message(text, error = false) { const el = root.querySelector('#financeMessage'); el.hidden = false; el.className = `finance-message ${error ? 'error' : ''}`; el.textContent = text; }
  async function api(path, body, method = 'POST') {
    const response = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(path.includes('/email/sync') ? 60000 : 35000) });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || '请求失败'), { http: response.status });
    return result;
  }
  const storeOutbox = () => localStorage.setItem('finance-outbox-v1', JSON.stringify(outbox));
  function notifyLegacy() {
    window.dispatchEvent(new CustomEvent('finance:updated', { detail: { transactions: data.transactions, preferences: data.preferences } }));
    try { window.renderDashboard?.(); } catch (_) {}
  }
  function updatePills() {
    const cur = getDisplayCurrency();
    root.querySelectorAll('#financeCurrencyPills .pill-btn').forEach(b => b.classList.toggle('active', b.dataset.currency === cur));
    document.querySelectorAll('#dashboardCurrencyPills .pill-btn').forEach(b => b.classList.toggle('active', b.dataset.currency === cur));
  }
  function setDisplayCurrency(cur) {
    if (!currencies[cur]) return;
    localStorage.setItem('atom_display_currency', cur);
    const select = root.querySelector('#financeCurrency');
    if (select && select.value !== cur) select.value = cur;
    updatePills(); render();
    window.dispatchEvent(new CustomEvent('finance:currency-changed', { detail: { currency: cur } }));
    window.renderDashboard?.();
  }
  function jumpToFreshReview() {
    try {
      const seen = new Set(JSON.parse(localStorage.getItem('finance-review-seen') || '[]'));
      const fresh = data.transactions.filter(r => r.status === 'needs_review' && ['ocr', 'notification', 'shortcut'].includes(r.source) && !seen.has(r.id) && Date.now() - Date.parse(String(r.created_at || '').replace(' ', 'T') + 'Z') < 600000);
      if (!fresh.length) return;
      fresh.forEach(r => seen.add(r.id));
      localStorage.setItem('finance-review-seen', JSON.stringify([...seen].slice(-200)));
      if (location.hash !== '#money') location.hash = 'money';
      const status = root.querySelector('#financeStatus');
      if (status) { status.value = 'needs_review'; render(); }
      setTimeout(() => root.querySelector('#financeList')?.scrollIntoView({ behavior: 'smooth' }), 300);
      message(`有 ${fresh.length} 笔刚收集的账目需要核对`);
    } catch {}
  }
  async function refresh() {
    if (refreshPromise) return refreshPromise;
    return (refreshPromise = (async () => {
      try {
        const next = await api('/finance/bootstrap'); data = next;
        if (!loaded) {
          const defCur = next.preferences.default_currency || 'CNY';
          root.querySelector('#financeCurrency').value = getDisplayCurrency();
          entry.elements.currency.value = defCur;
          root.querySelector('#financeAccountForm').elements.currency.value = defCur;
          root.querySelector('#financePreferences').elements.default_currency.value = defCur;
          loaded = true;
        }
        render(); updateAccountSelects(); notifyLegacy(); loadEmailStatus(); jumpToFreshReview();
        root.querySelector('#financeSync').textContent = `已同步 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
      } catch (e) { root.querySelector('#financeSync').textContent = loaded ? '同步失败，保留上次账目；可重试' : '暂时无法读取账目，请检查连接后刷新'; message(e.message, true); }
      finally { refreshPromise = null; }
    })());
  }
  async function loadEmailStatus() {
    try {
      const cfg = await api('/finance/email/config'), container = root.querySelector('#emailPendingZipsContainer'), msgEl = root.querySelector('#emailSyncStatusMsg');
      if (container) {
        const pendingList = cfg.pending_zips || (cfg.has_pending_zip && cfg.pending_zip_info ? [cfg.pending_zip_info] : []);
        container.innerHTML = pendingList.map(item => {
          const isWechat = item.channel === 'wechat' || /wechat|微信|tenpay/i.test(item.filename || '') || /微信/i.test(item.subject || '');
          const chKey = isWechat ? 'wechat' : 'alipay', m = CHANNEL_META[chKey];
          return `<div class="pending-zip-card" style="background:${m.bg}; border:1px solid ${m.border}; border-radius:10px; padding:12px 16px; margin: 10px 0;"><div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;"><div><div style="font-weight:600; color:${m.color}; font-size:0.92rem; display:flex; align-items:center; gap:6px;"><span>${m.icon}</span> ${m.cardTitle}：<span style="font-weight:500; color:inherit;">${esc(item.filename || '账单.zip')}</span></div><div style="font-size:0.8rem; color:#64748b; margin-top:3px;">${m.hint}${item.received_at ? ` · 接收时间：${esc(item.received_at.slice(0, 16).replace('T', ' '))}` : ''}</div></div><div style="display:flex; gap:8px;"><button type="button" class="btn compact btn-pending-unlock" style="background:${m.color}; color:#fff; border-color:${m.color}; font-size:0.85rem; padding:6px 14px;" data-id="${esc(item.id || '')}" data-channel="${chKey}" data-filename="${esc(item.filename || '')}">${m.btn}</button>${item.id && item.id !== 'legacy' ? `<button type="button" class="btn ghost compact btn-pending-dismiss" data-id="${esc(item.id)}" style="font-size:0.8rem; padding:6px 10px;">忽略</button>` : ''}</div></div></div>`;
        }).join('');
      }
      if (msgEl) msgEl.textContent = cfg.last_sync_message || (cfg.email ? `已绑定邮箱：${cfg.email} · 后台每 2 小时自动检查一次` : '尚未绑定邮箱 · 可在环境变量中配置 FINANCE_EMAIL_USER 与 GMAIL_APP_PASSWORD 开启自动同步');
    } catch {}
  }

  const accountName = id => data.accounts.find(a => a.id === id)?.name || '未指定账户';
  const accountOptions = (selected, includeArchived = false) => `<option value="">未指定账户</option>` + data.accounts.filter(a => includeArchived || !a.archived || a.id === selected).map(a => `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)} · ${a.currency}${a.archived ? '（已归档）' : ''}</option>`).join('');
  function updateAccountSelects() {
    for (const sel of [entry.elements.account_id, entry.elements.transfer_account_id, importForm.elements.account_id]) { const v = sel.value; sel.innerHTML = accountOptions(v); sel.value = v; }
    const filter = root.querySelector('#financeAccountFilter'), fv = filter.value;
    filter.innerHTML = '<option value="">全部账户</option>' + data.accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join(''); filter.value = fv;
    updateEntryMode();
  }
  function updateEntryMode() {
    const tf = entry.querySelector('#financeTransferFields'), rf = entry.querySelector('#financeRefundFields'), dl = entry.querySelector('#financeDestinationLabel');
    if (tf) tf.hidden = entry.elements.flow.value !== 'transfer';
    if (rf) rf.hidden = entry.elements.flow.value !== 'refund';
    const target = data.accounts.find(a => a.id === entry.elements.transfer_account_id.value);
    if (dl) dl.textContent = `实际到账金额${target ? `（${target.currency}）` : ''}`;
    entry.elements.destination_amount.step = target?.currency === 'JPY' ? '1' : '0.01';
    entry.elements.amount.step = entry.elements.currency.value === 'JPY' ? '1' : '0.01';
    entry.elements.amount.min = entry.elements.currency.value === 'JPY' ? '1' : '0.01';
    const rv = entry.elements.refund_of.value;
    entry.elements.refund_of.innerHTML = '<option value="">不关联，仅记录退款</option>' + data.transactions.filter(t => t.flow === 'expense' && t.status === 'confirmed' && t.currency === entry.elements.currency.value && (t.account_id || '') === entry.elements.account_id.value).map(t => `<option value="${esc(t.id)}">${esc(t.date)} · ${esc(t.merchant || t.note || t.category)} · ${format(t.amount_minor, t.currency)}</option>`).join('');
    entry.elements.refund_of.value = rv;
  }

  function incomeBucketOf(t) {
    if (t.flow === 'refund') return 'refund';
    if (t.flow !== 'income') return '';
    const text = `${t.category || ''} ${t.merchant || ''} ${t.product_desc || ''} ${t.note || ''}`;
    if (t.category === '转账红包' || /红包|好友转账|微信转账|收到转账|转账备注|群收款|转账收款|朋友转账/.test(text)) return 'redpacket';
    if (t.category === '工资' || /salary|payroll|工资|薪水|劳务|奖金/i.test(text)) return 'salary';
    if (t.category === '理财' || /wealth|fund|stock|interest|dividend|invest|收益|利息|分红|基金|理财|余额宝|零钱通|薪金宝|理财通/i.test(text)) return 'wealth';
    return 'other_income';
  }
  function getMonthlyConfirmed(month, account) {
    return data.transactions.filter(t => (!month || t.date.startsWith(month)) && t.status === 'confirmed' && (!account || t.account_id === account || t.transfer_account_id === account));
  }
  function filtered() {
    const month = root.querySelector('#financeMonth').value, account = root.querySelector('#financeAccountFilter').value;
    const status = root.querySelector('#financeStatus').value, query = root.querySelector('#financeSearch').value.toLowerCase();
    return data.transactions.filter(t =>
      (!selectedCategory || (selectedCategory === '__other__' ? otherCategoryNames.has(t.category) : t.category === selectedCategory))
      && (!selectedIncomeBucket || incomeBucketOf(t) === selectedIncomeBucket)
      && (status === 'needs_review' || !month || t.date.startsWith(month))
      && (!account || t.account_id === account || t.transfer_account_id === account)
      && (!status || t.status === status)
      && `${t.merchant} ${t.product_desc || ''} ${t.note} ${t.external_id} ${t.category}`.toLowerCase().includes(query)
    );
  }
  function rowHTML(t) {
    const cur = getDisplayCurrency(), sign = t.flow === 'transfer' ? '↔ ' : ['income', 'refund'].includes(t.flow) ? '+ ' : '− ', rawAmt = txRaw(t);
    const amountHtml = rawAmt == null ? '金额待补'
      : (t.currency !== cur ? `${esc(sign + `${cur} ${convert(rawAmt, t.currency, cur).toFixed(currencies[cur] ?? 2)}`)} <span class="finance-orig-tag" title="原始支付币种">(原 ${esc(`${t.currency} ${rawAmt.toFixed(currencies[t.currency] ?? 2)}`)})</span>`
        : esc(sign + `${t.currency} ${rawAmt.toFixed(currencies[t.currency] ?? 2)}`));
    const discountTag = t.discount_info ? `<span class="finance-badge" style="background:#fee2e2;color:#b91c1c;margin-left:6px;" title="优惠金额">省 ¥${esc(t.discount_info)}</span>` : '';
    const productLine = t.product_desc && t.product_desc !== t.merchant ? `<p class="finance-item-desc">📦 ${esc(t.product_desc)}${discountTag}</p>` : (discountTag ? `<p class="mini-note">${discountTag}</p>` : '');
    const hlClass = (selectedCategory || selectedIncomeBucket) ? ' is-cat-highlighted' : '';
    const hlStyle = (selectedCategory || selectedIncomeBucket) ? ` style="--cat-hl-color:${esc(selectedIncomeBucket ? '#16a34a' : selectedCategoryColor)}"` : '';
    const target = data.accounts.find(a => a.id === t.transfer_account_id);
    return `<div class="finance-row${hlClass}"${hlStyle}><div class="finance-row-head"><strong>${esc(t.merchant || t.note || t.category || '交易对象待补')}</strong><span class="finance-amount ${esc(t.flow)}">${amountHtml}</span></div>${productLine}<p class="mini-note">${esc(t.date)} · ${esc(flowNames[t.flow])} · ${esc(t.category)} · ${esc(accountName(t.account_id))}<span class="finance-badge ${esc(t.status)}">${esc(statusNames[t.status])}</span></p>${target ? `<p class="mini-note">→ ${esc(target.name)} · ${esc(format(t.destination_amount_minor, target.currency))}</p>` : ''}${t.note && t.merchant && t.note !== t.product_desc ? `<div class="atom-note-preview" data-note-toggle="1" role="button" tabindex="0" title="点击展开/收起完整备注"><span class="atom-note-preview-text">${esc(t.note)}</span></div>` : ''}${t.status === 'needs_review' ? `<p class="finance-warning">${esc((t.warnings || []).join('；'))}</p>` : ''}<div class="finance-row-actions"><button type="button" class="btn ghost compact" data-finance="edit" data-id="${esc(t.id)}">${t.status === 'needs_review' ? '核对并确认' : '编辑'}</button>${t.flow === 'expense' && t.status === 'confirmed' ? `<button type="button" class="btn ghost compact" data-finance="refund" data-id="${esc(t.id)}">记退款</button>` : ''}${t.duplicate_of && t.status === 'needs_review' ? `<button type="button" class="btn ghost compact" data-finance="merge" data-id="${esc(t.id)}">合并到已有记录</button>` : ''}<button type="button" class="btn ghost compact" data-finance="delete" data-id="${esc(t.id)}">删除</button><span class="mini-note">${esc(sourceNames[t.source] || t.source || '手动')}${t.source_app ? ` · ${esc(t.source_app)}` : ''}${t.parse_method ? ` · ${esc(parserNames[t.parse_method] || t.parse_method)}` : ''}</span></div></div>`;
  }
  function renderListHintAndRows(records, displayCurrency, monthly) {
    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    const pillLabel = chartMode === 'income' ? (incomeBucketLabels[activeKey] || activeKey) : (activeKey === '__other__' ? '其他' : activeKey);
    const pillColor = selectedIncomeBucket ? (selectedCategoryColor || '#16a34a') : selectedCategoryColor;
    const catPillHtml = activeKey ? `<button type="button" class="finance-cat-pill" data-finance-cat-clear="1" style="--cat-hl-color:${esc(pillColor)}"><i style="background:${esc(pillColor)}"></i><span>正在看：${esc(pillLabel)}（${records.length} 笔）</span><b>×</b></button>` : '';
    root.querySelector('#financeListHint').innerHTML = catPillHtml + (root.querySelector('#financeStatus').value === 'needs_review' ? '显示全部待确认记录；确认前不计入收支。' : `包含多币种流水，已统一折算为 ${esc(displayCurrency)} 展示；${monthly.filter(t => t.flow === 'transfer').length} 笔账户转账未计入消费。`);
    root.querySelector('#financeList').innerHTML = records.length ? records.map(rowHTML).join('') : '<p class="empty-state">这里还没有符合筛选条件的流水。</p>';
  }

  function render() {
    const displayCurrency = getDisplayCurrency(), month = root.querySelector('#financeMonth').value, account = root.querySelector('#financeAccountFilter').value;
    if (root.querySelector('#financeCurrency')) root.querySelector('#financeCurrency').value = displayCurrency;
    updatePills();
    const monthly = getMonthlyConfirmed(month, account), sumFlow = f => monthly.filter(t => t.flow === f).reduce((s, t) => s + txInDisplay(t, displayCurrency), 0);
    const expense = sumFlow('expense'), refund = sumFlow('refund'), income = sumFlow('income'), net = expense - refund;
    root.querySelector('#financeMetrics').innerHTML = [['折合净支出', net], ['折合收入', income], ['折合结余', income - net]].map(([l, v]) => `<article class="metric"><span>${l}</span><strong>${esc(formatAmount(v, displayCurrency))}</strong></article>`).join('');
    const budgetMinor = data.preferences?.budgets?.[displayCurrency] || 0, budget = budgetMinor ? budgetMinor / 10 ** (currencies[displayCurrency] ?? 2) : 0;
    root.querySelector('#financeBudget').innerHTML = budget
      ? `<span>月预算 ${esc(formatAmount(budget, displayCurrency))}${account ? '（全部账户）' : ''}</span><span>${account ? '已筛选账户' : `剩余 ${esc(formatAmount(budget - net, displayCurrency))}`}</span>${account ? '' : `<div class="large-progress"><span style="width:${Math.max(0, Math.min(100, net / budget * 100))}%"></span></div>`}`
      : `<span>${displayCurrency} 尚未设置月预算，可在下方设置（当前全币种折合净支出 ${esc(formatAmount(net, displayCurrency))}）。</span>`;
    root.querySelector('#financeReviewButton').textContent = `待确认 ${data.transactions.filter(t => t.status === 'needs_review').length}`;

    const grouped = {};
    for (const t of monthly.filter(t => chartMode === 'income' ? ['income', 'refund'].includes(t.flow) : ['expense', 'refund'].includes(t.flow))) {
      const k = chartMode === 'income' ? incomeBucketOf(t) : t.category;
      if (k) grouped[k] = (grouped[k] || 0) + (chartMode === 'expense' && t.flow === 'refund' ? -1 : 1) * txInDisplay(t, displayCurrency);
    }
    const entries = Object.entries(grouped).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...entries.map(e => e[1])), totalCat = entries.reduce((s, e) => s + e[1], 0);
    const pieColors = chartMode === 'income' ? ['#16a34a', '#0ea5e9', '#6366f1', '#f59e0b', '#8b5cf6', '#14b8a6'] : ['#f26444', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'];
    const labelOf = k => chartMode === 'income' ? (incomeBucketLabels[k] || k) : k;
    const topSlices = entries.slice(0, 6).map(([cat, amt]) => ({ key: cat, label: labelOf(cat), amt }));
    otherCategoryNames = chartMode === 'expense' ? new Set(entries.slice(6).map(e => e[0])) : new Set();
    const restSum = entries.slice(6).reduce((s, e) => s + e[1], 0);
    if (restSum > 0) topSlices.push({ key: '__other__', label: '其他', amt: restSum });
    if (chartMode === 'expense' && selectedCategory && !entries.some(([c]) => (selectedCategory === '__other__' ? otherCategoryNames.has(c) : c === selectedCategory))) selectedCategory = '';
    if (chartMode === 'income' && selectedIncomeBucket && !entries.some(([c]) => c === selectedIncomeBucket)) selectedIncomeBucket = '';

    const tabsEl = root.querySelector('#financeChartTabs');
    if (tabsEl) tabsEl.innerHTML = `<button type="button" class="finance-chart-tab${chartMode === 'expense' ? ' active' : ''}" data-finance-chart-mode="expense">💸 支出</button><button type="button" class="finance-chart-tab${chartMode === 'income' ? ' active' : ''}" data-finance-chart-mode="income">💰 收入与回款</button>`;
    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    renderListHintAndRows(filtered(), displayCurrency, monthly);

    let donutHtml = '';
    if (entries.length && totalCat > 0) {
      const r = 72, circ = 2 * Math.PI * r; let offsetRatio = 0;
      const segments = topSlices.map((item, idx) => {
        const ratio = item.amt / totalCat, segLen = Math.max(2, ratio * circ), color = pieColors[idx % pieColors.length];
        const midAngle = (offsetRatio + ratio / 2) * Math.PI * 2 - Math.PI / 2, isSelected = activeKey === item.key, isDimmed = Boolean(activeKey) && !isSelected;
        const attrs = `data-finance-cat="${esc(item.key)}" data-cat-label="${esc(item.label)}" data-cat-amt="${esc(formatAmount(item.amt, displayCurrency))}" data-cat-pct="${Math.round(ratio * 100)}" data-cat-color="${color}"`;
        const seg = `<g class="finance-donut-slice-wrap${isSelected ? ' is-selected' : ''}${isDimmed ? ' is-dimmed' : ''}" ${attrs} style="--pop-x:${(Math.cos(midAngle) * 10).toFixed(1)}px;--pop-y:${(Math.sin(midAngle) * 10).toFixed(1)}px;--hover-x:${(Math.cos(midAngle) * 4).toFixed(1)}px;--hover-y:${(Math.sin(midAngle) * 4).toFixed(1)}px;--slice-color:${color}"><circle class="finance-donut-slice" cx="106" cy="106" r="${r}" fill="none" stroke="${color}" stroke-width="28" stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}" stroke-dashoffset="${(-offsetRatio * circ).toFixed(2)}" transform="rotate(-90 106 106)" /></g>`;
        offsetRatio += ratio;
        return { ...item, ratio, color, seg, attrs, isSelected, isDimmed };
      });
      const activeSlice = segments.find(s => s.isSelected);
      donutHtml = `<div class="finance-donut-wrap" data-total-amt="${esc(formatAmount(totalCat, displayCurrency))}" data-top-pct="${Math.round(segments[0].ratio * 100)}%"><svg class="finance-donut-svg" viewBox="0 0 212 212" aria-label="消费占比饼图"><circle cx="106" cy="106" r="${r}" fill="none" stroke="rgba(128,128,128,0.14)" stroke-width="28" />${segments.map(s => s.seg).join('')}<g class="finance-donut-center" data-finance-cat-clear="1" style="cursor:pointer;"><circle cx="106" cy="106" r="50" fill="transparent" stroke="none" /><text x="106" y="102" text-anchor="middle" stroke="none" class="finance-donut-center-val" id="financeDonutCenterVal">${esc(activeSlice ? `${Math.round(activeSlice.ratio * 100)}%` : `${Math.round(segments[0].ratio * 100)}%`)}</text><text x="106" y="122" text-anchor="middle" stroke="none" class="finance-donut-center-sub" id="financeDonutCenterSub">${esc(activeSlice ? formatAmount(activeSlice.amt, displayCurrency) : formatAmount(totalCat, displayCurrency))}</text></g></svg><div class="finance-donut-legend">${segments.map(s => `<button type="button" class="finance-donut-leg-row${s.isSelected ? ' is-selected' : ''}${s.isDimmed ? ' is-dimmed' : ''}" ${s.attrs} style="--slice-color:${s.color}"><span class="finance-donut-leg-left"><i class="finance-donut-dot" style="background:${s.color}"></i><span>${esc(s.label)}</span></span><span class="finance-donut-pct">${Math.round(s.ratio * 100)}%</span></button>`).join('')}</div></div>`;
    }
    root.querySelector('#financeCategoriesChart').innerHTML = entries.length
      ? donutHtml + entries.map(([cat, amt], idx) => { const c = pieColors[idx % pieColors.length], label = labelOf(cat), isSel = activeKey === cat || (chartMode === 'expense' && activeKey === '__other__' && otherCategoryNames.has(cat)); return `<button type="button" class="finance-category finance-cat-btn${isSel ? ' is-selected' : ''}" data-finance-cat="${esc(cat)}" data-cat-label="${esc(label)}" data-cat-amt="${esc(formatAmount(amt, displayCurrency))}" data-cat-pct="${totalCat > 0 ? Math.round((amt / totalCat) * 100) : 0}" data-cat-color="${c}" style="--slice-color:${c}"><span>${esc(label)}</span><div><i style="width:${Math.max(0, amt / max * 100)}%;background:${c}"></i></div><strong>${esc(formatAmount(amt, displayCurrency))}</strong></button>`; }).join('')
      : `<p class="mini-note">${chartMode === 'income' ? '本月还没有朋友转账、红包、退款或其他入账记录。' : '有已确认消费后会显示饼图与分类占比。'}</p>`;

    root.querySelector('#financeAccounts').innerHTML = data.accounts.map(a => {
      const bal = a.balance_minor == null ? `已记录净变动 ${esc(format(a.recorded_change_minor, a.currency))}` : `估算余额 ${esc(format(a.balance_minor, a.currency))}`;
      const conv = a.currency !== displayCurrency && a.balance_minor != null ? `<small class="mini-note" style="display:block;margin-top:2px;">≈ ${esc(formatAmount(convert(a.balance_minor / 10 ** (currencies[a.currency] ?? 2), a.currency, displayCurrency), displayCurrency))}</small>` : '';
      return `<article><strong>${esc(a.name)}${a.archived ? '（已归档）' : ''}</strong><p>${bal}${conv}</p><small>${esc(a.institution)} ${a.card_suffix ? `尾号 ${esc(a.card_suffix)}` : ''}</small><div><button type="button" class="btn ghost compact" data-finance="edit-account" data-id="${esc(a.id)}">编辑</button><button type="button" class="btn ghost compact" data-finance="copy-account" data-id="${esc(a.id)}">复制账户 ID</button></div></article>`;
    }).join('') || '<p class="mini-note">先添加常用银行卡或钱包，今后导入时即可自动带上币种。</p>';

    const prefs = root.querySelector('#financePreferences');
    if (!prefs.contains(document.activeElement)) {
      prefs.elements.budget.value = decimal(budgetMinor, displayCurrency);
      prefs.elements.default_currency.value = data.preferences.default_currency || 'CNY';
      const rates = getRates();
      for (const cur of ['SGD', 'MYR', 'USD', 'HKD', 'JPY']) if (prefs.elements[`rate_${cur}`]) prefs.elements[`rate_${cur}`].value = rates[cur] ?? DEFAULT_RATES[cur];
    }
    root.querySelector('#financeBudgetLabel').textContent = `${displayCurrency} 月预算（全部账户）`;
    const captures = data.transactions.filter(r => r.source === 'notification' && r.captured_at).sort((a, b) => b.captured_at.localeCompare(a.captured_at));
    root.querySelector('#financeConnection').textContent = data.shortcut_ready ? `服务器设备凭证已配置。${captures.length ? `最近收到通知：${new Date(captures[0].captured_at).toLocaleString('zh-CN', { timeZone: 'Asia/Singapore' })}（${captures[0].source_app || '手机'}）。` : '尚无通知采集记录，请先配置手机自动化并测试。'}` : '服务器尚未配置设备凭证；手动记账、文字识别和账单导入可以使用。';
    renderOutbox();
  }
  function renderOutbox() {
    const el = root.querySelector('#financeOutbox'); el.hidden = !outbox.length;
    el.innerHTML = outbox.length ? `<div class="finance-message">有 ${outbox.length} 笔记录保存在本机，尚未上传，不计入云端统计。<button type="button" class="btn ghost compact" data-finance="retry">重试上传</button></div>${outbox.map(r => `<div class="finance-outbox-row">${esc(r.date)} · ${esc(r.merchant || r.note)} · ${esc(r.currency)} ${esc(r.amount)} <button type="button" class="btn ghost compact" data-finance="edit-outbox" data-id="${esc(r.id)}">修改</button></div>`).join('')}` : '';
  }
  function resetEntry() { entry.reset(); entry.elements.id.value = ''; entry.elements.duplicate_of.value = ''; entry.elements.currency.value = data.preferences.default_currency; entry.elements.date.value = localDay(); entry.querySelectorAll('.finance-aa-btn.active, .finance-aa-cat.active').forEach(b => b.classList.remove('active')); const t = entryPanel.querySelector('#financeEntryTitle'), w = entryPanel.querySelector('#financeEntryWarnings'); if (t) t.textContent = '记一笔'; if (w) w.textContent = ''; updateAccountSelects(); saveDraft(); }
  function edit(row, refund = false) {
    resetEntry();
    for (const [k, v] of Object.entries(row)) if (entry.elements[k] && k !== 'amount') entry.elements[k].value = v ?? '';
    entry.elements.amount.value = row.amount_minor != null ? decimal(row.amount_minor, row.currency) : row.amount ?? '';
    entry.elements.original_amount.value = row.original_currency ? decimal(row.original_amount_minor, row.original_currency) : '';
    updateAccountSelects(); entry.elements.refund_of.value = row.refund_of || '';
    const target = data.accounts.find(a => a.id === row.transfer_account_id);
    entry.elements.destination_amount.value = target ? decimal(row.destination_amount_minor, target.currency) : '';
    if (refund) { Object.assign(entry.elements.id, { value: '' }); entry.elements.flow.value = 'refund'; entry.elements.status.value = 'confirmed'; entry.elements.refund_of.value = row.id; entry.elements.external_id.value = ''; entry.elements.source.value = 'manual'; entry.elements.amount.value = ''; entry.elements.original_currency.value = ''; entry.elements.original_amount.value = ''; updateEntryMode(); entry.elements.refund_of.value = row.id; }
    else if (row.status === 'needs_review') entry.elements.status.value = 'confirmed';
    const titleEl = entryPanel.querySelector('#financeEntryTitle'), warnEl = entryPanel.querySelector('#financeEntryWarnings');
    if (titleEl) titleEl.textContent = refund ? '记录退款' : '编辑 / 核对这笔';
    if (warnEl) warnEl.textContent = (row.warnings || []).join('；');
    if (entryPanel.classList.contains('atom-form-drawer')) {
      entryPanel.scrollTop = 0;
      const studio = window.AtomThemeStudio || window.AtomTheme;
      if (studio?.openDrawer) studio.openDrawer('view-money');
      else if (!entryPanel.classList.contains('open')) root.querySelector('.atom-drawer-trigger')?.click();
    } else { entry.scrollIntoView({ behavior: 'smooth', block: 'center' }); entry.elements.amount.focus(); }
    saveDraft();
  }
  function saveDraft() { try { localStorage.setItem('finance-entry-draft-v1', JSON.stringify(Object.fromEntries(new FormData(entry)))); } catch { message('本机存储已满，请保持页面打开并尽快保存', true); } }
  async function flushOutbox() {
    if (busy || !outbox.length) return; busy = true;
    try { while (outbox.length) { await api('/finance/transactions', outbox[0]); outbox.shift(); storeOutbox(); } message('本机待上传记录已同步'); }
    catch (e) { message(`仍有 ${outbox.length} 笔未上传：${e.message}。可修改待上传记录后重试。`, true); }
    finally { busy = false; renderOutbox(); await refresh(); }
  }
  async function remove(id) {
    if (!confirm('删除这笔流水？重复导入同一份账单时，该记录仍会被跳过。')) return;
    try { await api(`/finance/transactions/${encodeURIComponent(id)}`, {}, 'DELETE'); await refresh(); message('流水已删除'); } catch (e) { message(e.message, true); }
  }
  function exportCSV() {
    const rows = [['日期', '类型', '币种', '金额', '交易对象', '账户', '分类', '状态', '来源', '交易编号', '备注'], ...filtered().map(t => [t.date, flowNames[t.flow], t.currency, decimal(t.amount_minor, t.currency), t.merchant, accountName(t.account_id), t.category, statusNames[t.status], t.source, t.external_id, t.note])];
    const csv = '\uFEFF' + rows.map(r => r.map(v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = `日常集-流水-${localDay()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function renderPreview(result) {
    preview = result.rows;
    if (result.headers) {
      const labels = { date: '日期', amount: '金额', debit: '支出列', credit: '收入列', merchant: '交易对象/描述', currency: '币种', external_id: '交易编号', flow: '收支类型' };
      root.querySelector('#financeMapping').innerHTML = '<p class="mini-note">调整列映射后，再点一次“识别并预览”。</p><div class="finance-mapping">' + Object.entries(labels).map(([k, l]) => `<label>${l}<select data-map="${k}"><option value="-1">不使用</option>${result.headers.map((h, i) => `<option value="${i}" ${Number(result.mapping[k]) === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`).join('') + '</div>';
    }
    if (result.mapping_required) { root.querySelector('#financePreview').innerHTML = '<p class="finance-warning">请在上方指定日期和金额列，再点“识别并预览”。</p>'; return; }
    root.querySelector('#financePreview').innerHTML = `<div class="finance-preview-head"><strong>预览 ${preview.length} 条 · 已存在 ${preview.filter(r => r.existing_id && !r.updatable).length} 条 · 可更新入账 ${preview.filter(r => r.updatable).length} 条</strong><p class="mini-note">金额、币种或日期不明的记录保留为待确认，不计入统计。可取消勾选不需要的记录。</p></div><div class="finance-preview-list">${preview.map((r, i) => `<article class="finance-preview-row" data-preview-row="${i}"><label class="finance-check"><input type="checkbox" data-include="${i}" ${r.existing_id && !r.updatable ? 'disabled' : 'checked'}>${r.updatable ? '更新原待入账流水' : r.existing_id ? '已存在，将跳过' : `第 ${i + 1} 条`}</label><div class="form-row"><input data-preview="amount" data-index="${i}" aria-label="第 ${i + 1} 条金额" type="number" inputmode="decimal" step="0.01" value="${esc(r.amount)}" placeholder="金额待补"><select data-preview="currency" data-index="${i}" aria-label="第 ${i + 1} 条币种"><option value="">币种待确认</option>${currencyOptions(r.currency)}</select></div><div class="form-row"><input data-preview="merchant" data-index="${i}" aria-label="第 ${i + 1} 条商户" value="${esc(r.merchant)}" placeholder="商户"><input data-preview="date" data-index="${i}" aria-label="第 ${i + 1} 条日期" type="date" value="${esc(r.date)}"></div><div class="form-row"><select data-preview="flow" data-index="${i}" aria-label="第 ${i + 1} 条类型">${options(flowNames, r.flow)}</select><select data-preview="status" data-index="${i}" aria-label="第 ${i + 1} 条状态">${options(statusNames, r.status)}</select></div><input data-preview="category" data-index="${i}" aria-label="第 ${i + 1} 条分类" list="financeCategories" value="${esc(r.category)}"><p class="finance-warning">${esc((r.warnings || []).join('；'))}</p></article>`).join('')}</div><button class="btn primary" type="button" data-finance="commit">保存勾选记录</button>`;
  }

  entry.addEventListener('click', e => {
    const modeBtn = e.target.closest('[data-aa-mode]');
    if (modeBtn) {
      const mode = modeBtn.dataset.aaMode, curCat = entry.elements.category.value, curNote = entry.elements.note.value || '';
      const isGeneric = !curCat || ['未分类', '账户转账', '转账红包', '退款', '其他收入'].includes(curCat);
      if (mode === 'redpacket_in') { entry.elements.flow.value = 'income'; entry.elements.category.value = '转账红包'; }
      else {
        const isOut = mode === 'aa_out', tag = isOut ? '[AA分摊]' : '[别人A钱]';
        entry.elements.flow.value = isOut ? 'expense' : 'refund';
        if (isGeneric) entry.elements.category.value = '吃饭';
        if (!curNote.includes(tag)) entry.elements.note.value = curNote ? `${curNote} ${tag}` : tag;
      }
      entry.querySelectorAll('[data-aa-mode]').forEach(b => b.classList.toggle('active', b === modeBtn));
      updateEntryMode(); saveDraft(); return;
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

  const setPendingScreenshot = shot => {
    pendingScreenshot = shot;
    const box = root.querySelector('#financeScreenshotPreview'), thumb = root.querySelector('#financeScreenshotThumb'), meta = root.querySelector('#financeScreenshotMeta');
    if (!box) return;
    box.hidden = !shot;
    if (shot) {
      if (thumb) thumb.src = shot.imageBase64;
      if (meta) meta.textContent = `${shot.name || '付款截图'}（${Math.round(shot.imageBase64.length * 0.75 / 1024)} KB）· 点击下方「识别并预览」自动识图`;
    } else {
      if (thumb) thumb.removeAttribute('src');
      const fileInput = root.querySelector('#financeScreenshotFile');
      if (fileInput) fileInput.value = '';
    }
  };
  const compressScreenshotFile = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve({ imageBase64: dataUrl, mimeType: file.type || 'image/jpeg', name: file.name });
      img.onload = () => {
        try {
          const maxSide = 1280, scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          const outUrl = canvas.toDataURL('image/jpeg', 0.85);
          resolve({ imageBase64: outUrl, mimeType: 'image/jpeg', name: file.name });
        } catch (_) { resolve({ imageBase64: dataUrl, mimeType: file.type || 'image/jpeg', name: file.name }); }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
  root.querySelector('#financeScreenshotFile')?.addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 15000000) return message('截图文件请控制在 15MB 内', true);
    try { setPendingScreenshot(await compressScreenshotFile(f)); } catch (err) { message(err.message, true); }
  });
  importForm.addEventListener('paste', async e => {
    const item = Array.from(e.clipboardData?.items || []).find(it => it.type && it.type.startsWith('image/'));
    if (!item) return;
    const f = item.getAsFile();
    if (!f) return;
    e.preventDefault();
    try { setPendingScreenshot(await compressScreenshotFile(f)); message('已粘贴付款截图，点「识别并预览」开始解析'); } catch (err) { message(err.message, true); }
  });
  importForm.elements.file.addEventListener('change', () => { csvText = ''; preview = []; root.querySelector('#financeMapping').innerHTML = ''; root.querySelector('#financePreview').innerHTML = ''; });
  importForm.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true;
    const submitBtn = importForm.querySelector('button[type="submit"]'), origBtnText = submitBtn?.textContent || '识别并预览';
    try {
      const file = importForm.elements.file.files[0], body = Object.fromEntries(new FormData(importForm)); delete body.file; delete body.encoding;
      if (file) {
        if (file.size > 10000000) throw new Error('文件请控制在 10MB 内');
        const arrayBuf = await file.arrayBuffer();
        if (/\.(xlsx|xls)$/i.test(file.name)) {
          const bytes = new Uint8Array(arrayBuf); let binary = '';
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
          Object.assign(body, { buffer: btoa(binary), filename: file.name }); delete body.csv; delete body.text;
        } else { csvText = new TextDecoder(importForm.elements.encoding.value).decode(arrayBuf); body.csv = csvText; delete body.text; }
      } else if (pendingScreenshot) {
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '⏳ 正在识别截图...'; }
        Object.assign(body, { imageBase64: pendingScreenshot.imageBase64, mimeType: pendingScreenshot.mimeType, source: 'ocr', fallback_date: localDay() });
      } else if (!body.text.trim()) throw new Error('请上传/粘贴付款截图、粘贴交易文字或选择账单文件 (CSV/XLSX)');
      const maps = root.querySelectorAll('[data-map]'); if (maps.length) body.mapping = Object.fromEntries(Array.from(maps).map(s => [s.dataset.map, Number(s.value)]));
      previewRequest = body; const result = await api('/finance/import/preview', body); renderPreview(result);
      if (pendingScreenshot && !file) setPendingScreenshot(null);
      message(result.mapping_required ? '请先指定账单的日期和金额列' : '识别完成，请核对预览');
    } catch (e) { message(e.message, true); } finally {
      busy = false;
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origBtnText; }
    }
  });

  root.addEventListener('change', e => {
    if (e.target.dataset.preview) preview[Number(e.target.dataset.index)][e.target.dataset.preview] = e.target.value || null;
    if (e.target.id === 'financeCurrency') return setDisplayCurrency(e.target.value);
    if (e.target.id === 'financeNotifFilter') return loadNotifLogs();
    if (['financeMonth', 'financeAccountFilter', 'financeStatus'].includes(e.target.id)) render();
  });
  const OUTCOME_BADGE = {
    recorded: ['✅ 已记账', '#16a34a'], live_card: ['⚡ 实时卡片', '#0284c7'], needs_review: ['🟡 待确认', '#d97706'], pending: ['⏳ 待入账', '#0284c7'],
    duplicate: ['♻️ 重复', '#64748b'], ignored: ['⏭️ 已跳过', '#64748b'], error: ['❌ 报错', '#dc2626']
  };
  const NOTIF_CHANNEL_META = {
    wechat: ['💬 微信', '#16a34a', 'rgba(22,163,74,0.12)'],
    alipay: ['💙 支付宝', '#0284c7', 'rgba(2,132,199,0.12)'],
    other: ['🌐 其他/截屏', '#475569', 'rgba(100,116,139,0.12)']
  };
  const NOTIF_TYPE_META = {
    payment: ['💳 付款消息', '#0f766e', 'rgba(15,118,110,0.12)'],
    normal: ['💬 普通消息', '#64748b', 'rgba(148,163,184,0.16)'],
    live_card: ['⚡ 实时卡片', '#7c3aed', 'rgba(124,58,237,0.12)']
  };
  function syncNotifTabsUI(stats = {}) {
    const byCh = stats.by_channel || {};
    const typeCounts = notifChannel ? (stats.matrix?.[notifChannel] || {}) : (stats.by_type || {});
    const totalInView = notifChannel ? (byCh[notifChannel] || 0) : (stats.total || 0);
    const chNames = { '': `全部 (${stats.total || 0})`, wechat: `💬 微信 (${byCh.wechat || 0})`, alipay: `💙 支付宝 (${byCh.alipay || 0})`, other: `🌐 其他 (${byCh.other || 0})` };
    const typeNames = { '': `全部类型 (${totalInView})`, payment: `💳 付款消息 (${typeCounts.payment || 0})`, normal: `💬 普通消息 (${typeCounts.normal || 0})`, live_card: `⚡ 实时卡片 (${typeCounts.live_card || 0})` };
    root.querySelectorAll('[data-finance="notif-channel"]').forEach(btn => {
      const k = btn.dataset.channel || '';
      const active = k === notifChannel;
      btn.textContent = chNames[k] || btn.textContent;
      btn.style.background = active ? 'var(--atom-accent, #2563eb)' : '';
      btn.style.color = active ? 'var(--atom-accent-ink, #fff)' : '';
      btn.style.borderColor = active ? 'transparent' : '';
    });
    root.querySelectorAll('[data-finance="notif-type"]').forEach(btn => {
      const k = btn.dataset.type || '';
      const active = k === notifMsgType;
      btn.textContent = typeNames[k] || btn.textContent;
      btn.style.background = active ? 'var(--atom-accent, #2563eb)' : '';
      btn.style.color = active ? 'var(--atom-accent-ink, #fff)' : '';
      btn.style.borderColor = active ? 'transparent' : '';
    });
  }
  async function loadNotifLogs() {
    const statsEl = root.querySelector('#financeNotifStats'), listEl = root.querySelector('#financeNotifLogsList');
    if (!statsEl || !listEl) return;
    const outcome = root.querySelector('#financeNotifFilter')?.value || '';
    const qs = new URLSearchParams({ limit: '100' });
    if (outcome) qs.set('outcome', outcome);
    if (notifChannel) qs.set('channel', notifChannel);
    if (notifMsgType) qs.set('message_type', notifMsgType);
    try {
      const res = await api(`/finance/notification-logs?${qs.toString()}`);
      const s = res.stats || {};
      notifLogsCache = res.logs || [];
      syncNotifTabsUI(s);
      const ret = s.retention || { payment_cap: 500, normal_cap: 100 };
      statsEl.textContent = `总抓包 ${s.total || 0} 条 · 💳付款 ${s.by_type?.payment || 0} · 💬普通 ${s.by_type?.normal || 0} · ⚡卡片 ${s.by_type?.live_card || 0} | ✅已记账 ${s.recorded || 0} · 🟡待确认 ${s.needs_review || 0} · ⏭️跳过 ${s.ignored || 0} · ❌报错 ${s.error || 0}（双桶缓存：付款/卡片留 ${ret.payment_cap} 条，普通消息独立留 ${ret.normal_cap} 条）`;
      listEl.innerHTML = notifLogsCache.length ? notifLogsCache.map(log => {
        const [label, color] = OUTCOME_BADGE[log.outcome] || [log.outcome, '#64748b'];
        const [chLabel, chColor, chBg] = NOTIF_CHANNEL_META[log.channel] || NOTIF_CHANNEL_META.other;
        const [tpLabel, tpColor, tpBg] = NOTIF_TYPE_META[log.message_type] || NOTIF_TYPE_META.normal;
        const ts = log.received_at ? new Date(log.received_at).toLocaleString('zh-CN', { timeZone: 'Asia/Singapore', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
        const textLines = [log.title && `标题: ${log.title}`, log.subtitle && `副标题: ${log.subtitle}`, log.body && `正文: ${log.body}`].filter(Boolean).join('\n') || '(无正文)';
        const meta = [log.app || '未知App', log.matched_rule && `规则:${log.matched_rule}`, log.parse_method && `解析:${log.parse_method}`, log.extracted?.elapsed_ms != null && `耗时:${log.extracted.elapsed_ms}ms`, log.http_status && `HTTP ${log.http_status}`].filter(Boolean).join(' · ');
        const tagStyle = 'display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:0.74rem;font-weight:700;white-space:nowrap;';
        return `<div class="finance-notif-card">
          <div class="finance-notif-card-head">
            <div class="finance-notif-badges">
              <span style="${tagStyle}color:${chColor};background:${chBg};">${esc(chLabel)}</span>
              <span style="${tagStyle}color:${tpColor};background:${tpBg};">${esc(tpLabel)}</span>
              <strong style="color:${color};font-size:0.86rem;">${esc(label)}</strong>
            </div>
            <span class="mini-note finance-notif-meta">${esc(ts)} · ${esc(meta)}</span>
          </div>
          <pre class="finance-notif-pre">${esc(textLines)}</pre>
          ${log.reason ? `<div class="mini-note" style="color:${log.outcome === 'error' ? '#dc2626' : 'var(--muted,#64748b)'};margin-top:4px;overflow-wrap:anywhere;">原因/结果：${esc(log.reason)}</div>` : ''}
          <div class="finance-notif-card-foot">
            ${(log.outcome !== 'recorded' && log.outcome !== 'live_card') ? `<button type="button" class="btn ghost compact" data-finance="replay-notif-log" data-id="${esc(log.id)}">🔁 重放解析</button>` : ''}
            <details class="finance-notif-raw"><summary class="mini-note" style="cursor:pointer;">原始报文</summary><pre>${esc(log.raw_payload || '{}')}</pre></details>
          </div>
        </div>`;
      }).join('') : '<p class="mini-note">当前筛选条件下暂无抓包记录。</p>';
    } catch (err) { statsEl.textContent = `加载抓包日志失败：${err.message}`; }
  }
  root.querySelector('#financeNotifLogsPanel')?.addEventListener('toggle', e => { if (e.currentTarget.open) loadNotifLogs(); });
  root.querySelector('#financeSearch').addEventListener('input', render);
  root.querySelector('#financeAccountForm').addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return; busy = true;
    const form = e.currentTarget;
    try { const row = Object.fromEntries(new FormData(form)); row.archived = form.elements.archived.checked; await api('/finance/accounts', row); form.reset(); form.elements.id.value = ''; await refresh(); message('账户已保存'); }
    catch (e) { message(e.message, true); } finally { busy = false; }
  });
  root.querySelector('#financePreferences').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const form = e.currentTarget, cur = getDisplayCurrency(), rates = {};
      for (const c of ['SGD', 'MYR', 'USD', 'HKD', 'JPY']) if (form.elements[`rate_${c}`]) rates[c] = Number(form.elements[`rate_${c}`].value) || DEFAULT_RATES[c];
      await api('/finance/preferences', { default_currency: form.elements.default_currency.value, display_currency: cur, rates, budgets: { [cur]: form.elements.budget.value || '0' } });
      await refresh(); message('默认币种、预算与汇率已保存');
    } catch (e) { message(e.message, true); }
  });
  root.querySelector('#btnEmailSyncNow')?.addEventListener('click', async () => {
    const btn = root.querySelector('#btnEmailSyncNow'); btn.disabled = true; btn.textContent = '正在检查...';
    try { const res = await api('/finance/email/sync', {}); message(res.message); await loadEmailStatus(); await refresh(); }
    catch (e) { message(e.message, true); } finally { btn.disabled = false; btn.textContent = '🔄 检查新账单'; }
  });

  function applyCategorySelectionInPlace(cat, color, pctText, amtText) {
    if (chartMode === 'income') { selectedCategory = ''; selectedIncomeBucket = cat || ''; }
    else { selectedIncomeBucket = ''; selectedCategory = cat || ''; }
    const activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
    selectedCategoryColor = color || (chartMode === 'income' ? '#16a34a' : '#f26444');
    const wrap = root.querySelector('.finance-donut-wrap'), valEl = root.querySelector('#financeDonutCenterVal'), subEl = root.querySelector('#financeDonutCenterSub');
    if (valEl && subEl) { valEl.textContent = activeKey ? (pctText || '') : (wrap?.dataset.topPct || ''); subEl.textContent = activeKey ? (amtText || '') : (wrap?.dataset.totalAmt || ''); }
    root.querySelectorAll('.finance-donut-slice-wrap[data-finance-cat], .finance-donut-leg-row[data-finance-cat]').forEach(el => {
      const match = activeKey && el.dataset.financeCat === activeKey;
      el.classList.toggle('is-selected', Boolean(match)); el.classList.toggle('is-dimmed', Boolean(activeKey) && !match);
    });
    root.querySelectorAll('.finance-cat-btn[data-finance-cat]').forEach(el => {
      const c = el.dataset.financeCat, match = activeKey && (chartMode === 'expense' && activeKey === '__other__' ? otherCategoryNames.has(c) : c === activeKey);
      el.classList.toggle('is-selected', Boolean(match));
    });
    renderListHintAndRows(filtered(), getDisplayCurrency(), getMonthlyConfirmed(root.querySelector('#financeMonth').value, root.querySelector('#financeAccountFilter').value));
  }

  root.addEventListener('mouseover', e => {
    if (e.target.closest('[data-finance-cat-clear]') && (selectedCategory || selectedIncomeBucket)) return applyCategorySelectionInPlace('');
    const t = e.target.closest('[data-finance-cat]'); if (!t) return;
    const cat = t.dataset.financeCat;
    if (cat !== (chartMode === 'income' ? selectedIncomeBucket : selectedCategory)) {
      applyCategorySelectionInPlace(cat, t.dataset.catColor, t.dataset.catPct ? `${t.dataset.catPct}%` : '', t.dataset.catAmt || '');
    }
  });

  root.querySelector('#btnCancelUnlockModal')?.addEventListener('click', () => { const m = root.querySelector('#emailUnlockModal'); if (m) m.style.display = 'none'; });
  root.querySelector('#btnSubmitUnlockModal')?.addEventListener('click', async () => {
    const input = root.querySelector('#emailUnlockPasswordInput'), pwd = (input?.value || '').trim();
    if (!pwd) return alert('请输入 6 位解压码');
    const btn = root.querySelector('#btnSubmitUnlockModal'); btn.disabled = true; btn.textContent = '解压中...';
    try {
      const res = await api('/finance/email/unlock', { id: activePendingZip?.id, channel: activePendingZip?.channel, password: pwd });
      message(res.message); root.querySelector('#emailUnlockModal').style.display = 'none'; if (input) input.value = '';
      await loadEmailStatus(); await refresh();
    } catch (e) { message(e.message, true); } finally { btn.disabled = false; btn.textContent = '立即解压入账'; }
  });

  root.addEventListener('click', async e => {
    const modeBtn = e.target.closest('[data-finance-chart-mode]');
    if (modeBtn) { if (modeBtn.dataset.financeChartMode !== chartMode) { chartMode = modeBtn.dataset.financeChartMode; selectedCategory = ''; selectedIncomeBucket = ''; render(); } return; }
    if (e.target.closest('[data-finance-cat-clear]')) return applyCategorySelectionInPlace('');
    const catTarget = e.target.closest('[data-finance-cat]');
    if (catTarget) {
      const cat = catTarget.dataset.financeCat, activeKey = chartMode === 'income' ? selectedIncomeBucket : selectedCategory;
      if (activeKey === cat) applyCategorySelectionInPlace('');
      else applyCategorySelectionInPlace(cat, catTarget.dataset.catColor, catTarget.dataset.catPct ? `${catTarget.dataset.catPct}%` : '', catTarget.dataset.catAmt || '');
      if ((selectedCategory || selectedIncomeBucket) && window.innerWidth <= 960) root.querySelector('.finance-ledger-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const unlockBtn = e.target.closest('.btn-pending-unlock');
    if (unlockBtn) {
      const { id, channel, filename } = unlockBtn.dataset; activePendingZip = { id, channel, filename };
      const m = CHANNEL_META[channel], modal = root.querySelector('#emailUnlockModal');
      const setT = (sel, txt) => { const el = root.querySelector(sel); if (el) el.textContent = txt; };
      setT('#emailUnlockModalTitle', m?.modalTitle || '🔑 输入账单解压码');
      setT('#emailUnlockModalDesc', m?.modalDesc || '请输入该账单压缩包的 6 位解压密码：');
      setT('#btnSubmitUnlockModal', m?.submitBtn || '立即解压入账');
      setT('#emailUnlockModalFile', `待解压文件：${filename}`);
      if (modal) { modal.style.display = 'flex'; const inp = root.querySelector('#emailUnlockPasswordInput'); if (inp) { inp.value = ''; inp.focus(); } }
      return;
    }
    const dismissBtn = e.target.closest('.btn-pending-dismiss');
    if (dismissBtn) { if (confirm('确定要忽略此待解压账单吗？')) try { await api(`/finance/email/pending/${encodeURIComponent(dismissBtn.dataset.id)}`, {}, 'DELETE'); await loadEmailStatus(); } catch (err) { message(err.message, true); } return; }
    const pill = e.target.closest('#financeCurrencyPills .pill-btn');
    if (pill) return setDisplayCurrency(pill.dataset.currency);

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
        button.disabled = true; const origText = button.textContent; button.textContent = '⏳ 整理中...';
        try {
          const res = await api('/finance/transactions/reclean', { method: 'POST' }); await refresh();
          const skipText = res.skipped_manual > 0 ? `（已跳过 ${res.skipped_manual} 笔手动编辑记录）` : '';
          message((res.updated > 0 ? `✨ 智能整理完成：已识别并优化 ${res.updated} 笔交易的商户与分类！` : `✨ 已检查 ${res.total} 笔自动采集流水，当前商户与分类均已是最优状态！`) + skipText);
        } catch (err) { message(err.message || '整理失败', true); } finally { button.disabled = false; button.textContent = origText; }
      }
      if (action === 'load-notif-logs') await loadNotifLogs();
      if (action === 'notif-channel') { notifChannel = button.dataset.channel || ''; await loadNotifLogs(); }
      if (action === 'notif-type') { notifMsgType = button.dataset.type || ''; await loadNotifLogs(); }
      if (action === 'pick-screenshot') root.querySelector('#financeScreenshotFile')?.click();
      if (action === 'clear-screenshot') setPendingScreenshot(null);
      if (action === 'clear-normal-logs' && confirm('仅清理「普通消息」（聊天/隐藏预览/空白/广告等），付款与实时卡片抓包保留，确认吗？')) {
        const qs = new URLSearchParams({ message_type: 'normal' });
        if (notifChannel) qs.set('channel', notifChannel);
        await api(`/finance/notification-logs?${qs.toString()}`, {}, 'DELETE'); await loadNotifLogs(); message('已清理普通消息抓包日志，付款消息已保留');
      }
      if (action === 'clear-notif-logs' && confirm('确定清空所有通知抓包诊断日志吗？（不会影响已入账流水）')) {
        await api('/finance/notification-logs', {}, 'DELETE'); await loadNotifLogs(); message('抓包日志已清空');
      }
      if (action === 'copy-notif-logs') {
        if (!notifLogsCache.length) await loadNotifLogs();
        const abnormal = notifLogsCache.filter(l => l.outcome !== 'recorded' && l.outcome !== 'live_card');
        const sample = (abnormal.length ? abnormal : notifLogsCache).slice(0, 30).map(l => ({
          channel: l.channel, message_type: l.message_type, app: l.app, title: l.title, subtitle: l.subtitle, body: l.body, outcome: l.outcome, http_status: l.http_status, reason: l.reason, matched_rule: l.matched_rule, received_at: l.received_at
        }));
        if (!sample.length) throw new Error('暂无可复制的抓包样本');
        await navigator.clipboard.writeText(JSON.stringify(sample, null, 2));
        message(`已复制 ${sample.length} 条${abnormal.length ? '异常/未入账' : ''}抓包样本，可直接发给我分析扩展规则`);
      }
      if (action === 'replay-notif-log') {
        button.disabled = true; button.textContent = '⏳ 重放中...';
        try {
          const res = await api(`/finance/notification-logs/${encodeURIComponent(id)}/replay`, {});
          await refresh(); await loadNotifLogs();
          message(`重放结果：${res.message || res.action || '完成'}`);
        } finally { button.disabled = false; button.textContent = '🔁 重放解析'; }
      }
      if (action === 'retry') await flushOutbox();
      if (action === 'edit-outbox') edit(outbox.find(r => r.id === id));
      if (action === 'reset-account') { const f = root.querySelector('#financeAccountForm'); f.reset(); f.elements.id.value = ''; }
      if (action === 'copy-account') { await navigator.clipboard.writeText(id); message('账户 ID 已复制'); }
      if (action === 'edit-account') { const a = data.accounts.find(a => a.id === id), f = root.querySelector('#financeAccountForm'); ['id', 'name', 'currency', 'institution', 'kind', 'card_suffix'].forEach(k => f.elements[k].value = a[k] || ''); f.elements.opening_balance.value = decimal(a.opening_balance_minor, a.currency); f.elements.archived.checked = Boolean(a.archived); f.scrollIntoView({ behavior: 'smooth' }); }
      if (action === 'commit') {
        if (busy) return; busy = true; button.disabled = true;
        try {
          const rows = preview.filter((_, i) => root.querySelector(`[data-include="${i}"]`)?.checked).map(r => ({ ...r, account_id: previewRequest.account_id || null }));
          if (!rows.length) throw new Error('没有勾选待保存的记录');
          const res = await api('/finance/import/commit', { rows });
          root.querySelector('#financePreview').innerHTML = ''; preview = []; await refresh();
          message(`新增 ${res.inserted} 条，更新入账 ${res.updated} 条，跳过重复 ${res.duplicates} 条；其中 ${res.review} 条待确认`);
        } finally { busy = false; button.disabled = false; }
      }
    } catch (error) { message(error.message, true); }
  });

  const draft = getLocal('finance-entry-draft-v1', null);
  window.FinanceWorkbench = {
    render: () => { if (loaded) render(); },
    remove, exportCSV, refresh, format, formatAmount, convert, getDisplayCurrency, setDisplayCurrency,
    dashboard(records) {
      const displayCurrency = getDisplayCurrency(), month = localDay().slice(0, 7);
      let expense = 0;
      const list = (loaded && Array.isArray(data.transactions)) ? data.transactions : (Array.isArray(records) ? records : []);
      for (const item of list) {
        if (!item.date?.startsWith(month)) continue;
        if (loaded && Array.isArray(data.transactions)) {
          if (item.status !== 'confirmed') continue;
          const conv = txInDisplay(item, displayCurrency);
          if (item.flow === 'expense') expense += conv; else if (item.flow === 'refund') expense -= conv;
        } else if (item.type === 'money') {
          const d = item.data || {}; if (d.status && d.status !== 'confirmed') continue;
          const conv = convert(Number(d.amount) || 0, d.currency || 'CNY', displayCurrency);
          if (d.flow === 'expense') expense += conv; else if (d.flow === 'refund') expense -= conv;
        }
      }
      const budgetMinor = data.preferences?.budgets?.[displayCurrency] || 0, budget = budgetMinor ? budgetMinor / 10 ** (currencies[displayCurrency] ?? 2) : 0;
      const prefix = displayCurrency === 'CNY' ? '¥' : `${displayCurrency} `;
      return { text: `${prefix}${expense.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, hint: budget ? `本月预算余量 ${prefix}${Math.max(0, budget - expense).toFixed(2)}` : `折合全币种总支出（${displayCurrency}视角）`, amount: expense, currency: displayCurrency };
    }
  };
  refresh().then(() => {
    if (draft && ['id', 'amount', 'merchant', 'note'].some(k => draft[k])) {
      for (const [k, v] of Object.entries(draft)) if (entry.elements[k]) { if (entry.elements[k].type === 'checkbox') entry.elements[k].checked = true; else entry.elements[k].value = v; }
      updateEntryMode();
    }
    if (outbox.length && navigator.onLine) flushOutbox();
  });
  window.addEventListener('online', flushOutbox);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden && document.getElementById('view-money')?.classList.contains('active')) refresh(); }, 20000);
})();
