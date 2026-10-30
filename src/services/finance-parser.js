const { createHash } = require('node:crypto');
const https = require('https');

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'REDACTED_DEEPSEEK_API_KEY';
const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

const CURRENCIES = { SGD: 2, MYR: 2, CNY: 2, USD: 2, EUR: 2, GBP: 2, HKD: 2, AUD: 2, JPY: 0 };
const hash = value => createHash('sha256').update(String(value)).digest('hex');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const merchantKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

function currencyCode(value) {
    const raw = String(value || '').trim().toUpperCase();
    return ({ 'RMB': 'CNY', '人民币': 'CNY', '元': 'CNY', '¥': 'CNY', '￥': 'CNY', 'RM': 'MYR', 'S$': 'SGD', 'US$': 'USD', 'HK$': 'HKD', '新币': 'SGD', '新加坡元': 'SGD', '马币': 'MYR', '马来西亚令吉': 'MYR' })[raw] || (Object.hasOwn(CURRENCIES, raw) ? raw : null);
}

// Money is stored and summed as integer minor units; never round an invalid input.
function toMinor(value, currency = 'CNY', signed = false) {
    const places = CURRENCIES[currency];
    if (places === undefined) throw new Error('不支持的币种');
    let raw = String(value ?? '').trim().replace(/,/g, '');
    if (typeof value === 'number' && Number.isFinite(value)) raw = value.toFixed(places + 4).replace(/0+$/, '').replace(/\.$/, '');
    if (!new RegExp(`^${signed ? '-?' : ''}\\d+(?:\\.\\d{1,${Math.max(1, places)}})?$`).test(raw)) throw new Error('金额格式或小数位数不正确');
    const negative = raw.startsWith('-');
    const [whole, fraction = ''] = raw.replace(/^-/, '').split('.');
    if (fraction.length > places) throw new Error('金额小数位数不正确');
    const result = Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0'));
    if (!Number.isSafeInteger(result) || result > 1e13) throw new Error('金额超出范围');
    return negative ? -result : result;
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value;
}

function parseDate(value, format = 'DMY') {
    const raw = String(value || '').trim();
    let m = raw.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    let parts;
    if (m) parts = [m[1], m[2], m[3]];
    else if ((m = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/))) parts = [m[3], format === 'MDY' ? m[1] : m[2], format === 'MDY' ? m[2] : m[1]];
    else if ((m = raw.match(/\b(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ ,/-]+(20\d{2})\b/i))) parts = [m[3], String(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase()) + 1), m[1]];
    if (!parts) return null;
    const result = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    return validDate(result) ? result : null;
}

function guessCategory(merchant, flow = 'expense') {
    const value = merchantKey(merchant);
    if (flow === 'transfer') return '账户转账';
    if (flow === 'refund') return '退款';
    if (flow === 'income') return /salary|payroll|工资/.test(value) ? '工资' : '其他收入';
    if (/mcdonald|starbucks|kopitiam|food|cafe|coffee|restaurant|麦当劳|肯德基|餐厅|咖啡|面馆|快餐|奶茶|餐饮|火锅|米线|小吃|外卖/.test(value)) return '吃饭';
    if (/fairprice|ntuc|cold storage|sheng siong|giant|超市|便利|便利店|良品铺子|屈臣氏|hot\s*maxx/.test(value)) return '日用';
    if (/simplygo|transit|mrt|bus|taxi|gojek|交通|地铁|公交|打车|高德|滴滴|哈啰|单车|加油|停车|车费/.test(value)) return '交通';
    if (/netflix|spotify|cinema|steam|电影|娱乐|音乐|apple|app store/.test(value)) return '娱乐';
    if (/rent|房租/.test(value)) return '房租';
    if (/hospital|clinic|pharmacy|医院|药房|门诊|医保/.test(value)) return '看病';
    return '未分类';
}

function normalizeBillCategory(rawCategory, flow = 'expense') {
    const raw = String(rawCategory || '').trim();
    if (!raw) return '';
    if (/餐饮|美食|外卖|小吃|咖啡|茶饮|快餐/.test(raw)) return '吃饭';
    if (/交通|出行|打车|公交|地铁|加油|停车|机票|火车|高德|滴滴/.test(raw)) return '交通';
    if (/日用|百货|超市|便利|买菜|果蔬/.test(raw)) return '日用';
    if (/娱乐|休闲|电影|游戏|演出|文化/.test(raw)) return '娱乐';
    if (/数码|电器|服饰|鞋包|美妆|购物/.test(raw)) return '购物';
    if (/房租|物业|水电|燃气/.test(raw)) return '房租';
    if (/看病|医疗|药|门诊|医院/.test(raw)) return '看病';
    if (/投资|理财|基金|股票|收益/.test(raw)) return '理财';
    if (/转账|红包|存取|提现|充值/.test(raw)) return '账户转账';
    if (/退款/.test(raw)) return '退款';
    return raw;
}

function parseBillText(rawText, options = {}) {
    const text = String(rawText || '').normalize('NFKC').trim().slice(0, 20000);
    const warnings = [];
    const institution = /\bDBS\b|\bPOSB\b/i.test(text) ? 'DBS/POSB' : /\bOCBC\b/i.test(text) ? 'OCBC' : /\bUOB\b/i.test(text) ? 'UOB' : /touch\s*'?n\s*go|\bTNG\b/i.test(text) ? 'TNG' : /支付宝|alipay/i.test(text) ? '支付宝' : '';
    const failed = /declined|unsuccessful|(?:transaction|payment) failed|交易失败|支付失败|已撤销|已取消/i.test(text);
    let flow = /refund|reversal|退款|退回/i.test(text) ? 'refund' : /credited|received|salary|payroll|收到|收款|工资|入账/i.test(text) ? 'income' : 'expense';
    if (/top[ -]?up|reload|cash withdrawal|还款|充值|提现|取现|own accounts?|本人账户/i.test(text)) { flow = 'transfer'; warnings.push('请确认转出和转入账户'); }
    const amounts = [];
    const re = /(?:(SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|AUD|EUR|GBP|JPY|人民币|新加坡元|新币|马币|[¥￥$])\s*([\d,]+(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])([\d,]+(?:\.\d{1,2})?)\s*(SGD|MYR|CNY|RMB|USD|HKD|AUD|EUR|GBP|JPY|元|新币|马币))/gi;
    for (const match of text.matchAll(re)) {
        const prefix = text.slice(Math.max(0, match.index - 45), match.index);
        const token = match[1] || match[4];
        const literal = match[2] || match[3];
        if (literal.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(literal) && !warnings.includes('金额数字分组不明确，请核对')) warnings.push('金额数字分组不明确，请核对');
        const currency = currencyCode(token) || currencyCode(options.currency);
        let score = /balance|available|limit|余额|可用额度|积分/i.test(prefix.slice(-28)) ? -20 : 0;
        if (/paid|spent|purchase|debited|credited|received|refund|amount|消费|扣款|支付|收款|退款|金额/i.test(prefix.slice(-35))) score += 5;
        amounts.push({ amount: (match[2] || match[3]).replace(/,/g, ''), currency, score });
    }
    if (!amounts.length) {
        const m = text.match(/(?:交易金额|支付金额|实付|消费|扣款|付款|amount|paid|spent|debited)\s*[:：]?\s*(\d+(?:\.\d{1,2})?)(?![\d.])/i);
        if (m) amounts.push({ amount: m[1], currency: currencyCode(options.currency), score: 0 });
    }
    const candidates = amounts.filter(a => a.score > -10).sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const tied = candidates.filter(a => best && a.score === best.score);
    if (new Set(tied.map(a => `${a.currency}:${a.amount}`)).size > 1) warnings.push('存在多个交易金额，请核对');
    let amount = best?.amount || null;
    const currency = best?.currency || currencyCode(options.currency);
    if (!amount) warnings.push('没有识别到交易金额');
    if (!currency) warnings.push('币种不明确，请选择');
    try { if (amount && currency && toMinor(amount, currency) <= 0) { amount = null; warnings.push('交易金额必须大于零'); } }
    catch { amount = null; warnings.push('金额格式需要核对'); }
    if (/one.time.password|verification code|\bOTP\b|验证码/i.test(text)) warnings.push('内容含验证码，请改用交易详情');
    let merchant = '';
    const merchantPatterns = [
        /(?:商户名称|商家名称|收款方|交易对象|商户|商家|merchant|payee)\s*[:：]\s*([^\n,，;]{2,90})/i,
        /(?:\bto\b|\bat\b)\s+(.{2,90}?)(?=\s+(?:on|via|using|with|ref|for)\b|[\n;]|$)/i,
        /(?:向|在)\s*(.{2,60}?)(?:支付|付款|消费|完成支付)/,
    ];
    for (const pattern of merchantPatterns) { const m = text.match(pattern); if (m) { merchant = m[1].trim(); break; } }
    merchant = merchant.replace(/\s+(?:SGD|MYR|CNY|USD|S\$|RM)\s*[\d,.]+.*$/i, '').slice(0, 100);
    if (!merchant) warnings.push('交易对象未识别');
    const explicitDate = parseDate(text, options.date_format);
    const fallbackDate = validDate(options.fallback_date) ? options.fallback_date : null;
    if (!explicitDate && !fallbackDate) warnings.push('未识别交易日期，暂用今天');
    const external = text.match(/(?:transaction\s*(?:id|no\.?|number)|reference(?:\s*(?:no\.?|number))?|ref\.?|交易[单流]水号|交易单号|订单号)\s*[:#：]?\s*([A-Z0-9][A-Z0-9_-]{4,70})/i);
    return {
        flow, amount, currency, merchant, category: guessCategory(merchant, flow), date: explicitDate || fallbackDate || today(),
        institution, external_id: external?.[1] || '', source: options.source || 'ocr', note: '', raw_text: text,
        status: failed ? 'excluded' : warnings.length ? 'needs_review' : /pending|处理中|待入账/i.test(text) ? 'pending' : 'confirmed',
        warnings: failed ? ['交易未成功，未计入收支'] : warnings
    };
}

function parseCSV(text) {
    const raw = String(text || '').replace(/^\uFEFF/, '');
    if (raw.length > 1000000) throw new Error('单次文件请控制在 1MB 内');
    const sample = raw.split(/\r?\n/).slice(0, 30);
    const score = delimiter => Math.max(...sample.map(line => line.split(delimiter).length));
    const delimiter = ['\t', ';', ','].sort((a, b) => score(b) - score(a))[0];
    const rows = []; let row = [], field = '', quoted = false;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (c === '"') {
            if (quoted && raw[i + 1] === '"') { field += '"'; i++; }
            else if (!quoted && field) throw new Error('CSV 引号格式不正确');
            else quoted = !quoted;
        } else if (!quoted && c === delimiter) { row.push(field.trim()); field = ''; }
        else if (!quoted && (c === '\n' || c === '\r')) {
            if (c === '\r' && raw[i + 1] === '\n') i++;
            row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = '';
        } else field += c;
    }
    if (quoted) throw new Error('CSV 引号没有闭合');
    row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
    if (!rows.length) throw new Error('文件没有内容');
    let headerIndex = rows.slice(0, 60).findIndex(r => r.some(v => /^(?:transaction\s*date|date|日期|交易时间|交易日期|posting date|value date)$/i.test(v)));
    if (headerIndex < 0) {
        if (rows[0].length < 2) throw new Error('没有找到表头，请移除账单说明行，并让第一行保留列名');
        headerIndex = 0;
    }
    const headers = rows[headerIndex];
    const data = rows.slice(headerIndex + 1).filter(r => r.join('\0') !== headers.join('\0'));
    if (data.length > 500) throw new Error('单次最多导入 500 行，请分批导入');
    return { headers, data, fingerprint: hash(raw) };
}

function guessMapping(headers) {
    const find = pattern => headers.findIndex(h => pattern.test(h));
    const flowIndex = find(/^(收支|收\/支|direction)$/i) >= 0 ? find(/^(收支|收\/支|direction)$/i) : find(/^(type|交易类型|类型)$/i);
    return {
        date: find(/^(transaction\s*date|date|日期|交易时间|交易日期|posting date|value date)$/i),
        amount: find(/^(amount|transaction amount|金额|交易金额|收支金额|金额\(元\))(?:\s*\([^)]*\))?$/i),
        debit: find(/debit|withdrawal|支出金额|借方/i), credit: find(/credit(?! card)|deposit|收入金额|贷方/i),
        merchant: find(/description|merchant|payee|narrative|交易对方|商户|摘要|交易说明/i),
        currency: find(/^(currency|币种|货币)$/i),
        external_id: find(/reference|transaction id|流水号|交易单号|交易订单号|订单号/i),
        merchant_order_id: find(/商户单号|商家订单号|商户订单号/i),
        flow: flowIndex,
        category: find(/^(category|分类|交易分类)$/i),
        payment_method: find(/^(payment\s*method|支付方式|收\/付款方式)$/i),
        order_status: find(/^(status|交易状态|当前状态|状态)$/i),
        product_desc: find(/^(product|商品说明|商品|商品名称)$/i),
        note: find(/^(note|remark|备注)$/i)
    };
}

function csvCandidates(csv, options = {}) {
    const parsed = parseCSV(csv);
    const mapping = { ...guessMapping(parsed.headers), ...(options.mapping || {}) };
    for (const index of Object.values(mapping)) if (!Number.isInteger(Number(index)) || Number(index) < -1 || Number(index) >= parsed.headers.length) throw new Error('列映射无效');
    if (Number(mapping.date) < 0 || (Number(mapping.amount) < 0 && Number(mapping.debit) < 0 && Number(mapping.credit) < 0)) return { headers: parsed.headers, mapping, rows: [], mapping_required: true };
    const headerStr = parsed.headers.join(',');
    const detectedApp = /交易订单号|商家订单号/.test(headerStr) ? 'alipay' : /交易单号|商户单号/.test(headerStr) ? 'wechat' : '';
    const defaultSourceApp = options.source_app || detectedApp || '';

    const rows = parsed.data.map((cells, index) => {
        const get = key => Number(mapping[key]) >= 0 ? (cells[Number(mapping[key])] || '') : '';
        const warnings = [];
        const numeric = value => Number(String(value || '').replace(/[^\d.-]/g, ''));
        const debit = get('debit') && numeric(get('debit')) !== 0 ? get('debit') : '';
        const credit = get('credit') && numeric(get('credit')) !== 0 ? get('credit') : '';
        const rawAmount = get('amount') || debit || credit;
        const embeddedCurrency = rawAmount.match(/SGD|S\$|MYR|\bRM\b|CNY|RMB|USD|US\$|HKD|AUD|EUR|GBP|JPY|[¥￥元]/i)?.[0];
        const amountColumn = get('amount') ? mapping.amount : debit ? mapping.debit : mapping.credit;
        const headerCurrency = parsed.headers[Number(amountColumn)]?.match(/SGD|MYR|CNY|USD|HKD|AUD|EUR|GBP|JPY|[¥￥元]/i)?.[0];
        const currency = currencyCode(get('currency')) || currencyCode(embeddedCurrency) || currencyCode(headerCurrency) || currencyCode(options.currency) || (detectedApp ? 'CNY' : null);
        const date = parseDate(get('date'), options.date_format);

        const rawExternalId = String(get('external_id') || '').trim();
        const rawMerchantOrderId = String(get('merchant_order_id') || '').trim();
        const payment_method = String(get('payment_method') || '').trim();
        const order_status = String(get('order_status') || '').trim();
        const product_desc = String(get('product_desc') || '').trim();
        const rawNote = String(get('note') || '').trim();
        let merchant = String(get('merchant') || '').trim().slice(0, 100);
        if ((!merchant || merchant === '/' || merchant === '-') && product_desc) {
            merchant = product_desc.slice(0, 100);
        }

        const cleanAmount = rawAmount.replace(/SGD|S\$|MYR|\bRM\b|CNY|RMB|USD|US\$|HKD|AUD|EUR|GBP|JPY|[¥￥$\s,]/gi, '').replace(/^\((.+)\)$/, '-$1');
        let amount = null;
        try {
            const minor = toMinor(cleanAmount, currency || 'CNY', true);
            amount = String(Math.abs(minor) / 10 ** CURRENCIES[currency || 'CNY']);
            if (minor === 0) warnings.push('零金额，请核对');
        } catch {
            warnings.push('金额无效');
        }

        const rawFlow = get('flow');
        let flow = /refund|退款/i.test(rawFlow) ? 'refund'
            : /transfer|转账|充值|还款|中性|不计收支/i.test(rawFlow) ? 'transfer'
            : /income|credit|deposit|收入|贷方|入账/i.test(rawFlow) ? 'income'
            : /expense|debit|withdrawal|支出|借方|消费|付款/i.test(rawFlow) ? 'expense'
            : credit && !debit ? 'income'
            : cleanAmount.startsWith('-') ? 'expense' : null;

        if (!flow && debit && !credit) flow = 'expense';
        if (!flow && ['expense', 'income'].includes(options.positive_flow)) flow = options.positive_flow;
        if (debit && credit) warnings.push('同一行同时有收入和支出，请核对');

        if (/退款成功|已全额退款|对方已退还|退款/.test(order_status)) {
            flow = 'refund';
        }
        const isClosedOrPending = /交易关闭|已关闭|等待付款|未付款/.test(order_status);

        if (!flow) { flow = 'expense'; warnings.push('正数金额未注明收支方向，请核对'); }
        if (!currency) warnings.push('币种不明确');
        if (!date) warnings.push('日期无效，请修改');
        if (!merchant) warnings.push('交易对象缺失');
        if (flow === 'transfer' && !options.account_id && !payment_method) warnings.push('请选择转入账户');

        const rawCategory = get('category');
        let category = '';
        if (rawCategory) category = normalizeBillCategory(rawCategory, flow);
        if (!category) category = guessCategory(merchant || product_desc, flow);

        let discount_info = '';
        const discountMatch = rawNote.match(/已优惠\s*[¥￥$]?([\d.]+)/);
        if (discountMatch) discount_info = discountMatch[1];

        let status = warnings.length ? 'needs_review' : 'confirmed';
        if (isClosedOrPending) {
            status = 'excluded';
            warnings.push('交易未完成或已关闭，未计入收支');
        }

        return {
            amount, currency, flow, date: date || today(), merchant, category, account_id: options.account_id || null,
            external_id: rawExternalId, merchant_order_id: rawMerchantOrderId,
            payment_method, order_status, product_desc, discount_info,
            source: 'statement', source_app: defaultSourceApp, note: rawNote,
            raw_text: cells.join(' | '),
            file_key: `${parsed.fingerprint}:${index}`,
            status, warnings
        };
    });
    return { headers: parsed.headers, mapping, rows };
}

const DEFAULT_RATES = { CNY: 1.0, SGD: 5.35, MYR: 1.62, USD: 7.20, EUR: 7.80, GBP: 9.35, HKD: 0.92, JPY: 0.048, AUD: 4.70 };

function convertAmount(amount, fromCur, toCur, rates = DEFAULT_RATES) {
    if (!amount || fromCur === toCur) return Number(amount) || 0;
    const from = currencyCode(fromCur) || 'CNY';
    const to = currencyCode(toCur) || 'CNY';
    if (from === to) return Number(amount) || 0;
    const rFrom = rates[from] ?? DEFAULT_RATES[from] ?? 1.0;
    const rTo = rates[to] ?? DEFAULT_RATES[to] ?? 1.0;
    const inCNY = (Number(amount) || 0) * rFrom;
    return inCNY / rTo;
}

function callDeepSeekBill(text, options = {}) {
    return new Promise((resolve, reject) => {
        const prompt = options.systemPrompt || `你是一个顶级的多币种记账与账单解析专家。
用户会提供手机付款后通过 OCR 识别出的文本（可能来自微信支付、支付宝、PayNow、DBS、OCBC、Grab、美团、淘宝、TNG 等）。
你的任务是从杂乱的 OCR 文字中精准提取记账要素，必须输出严格的 JSON 格式：
{
  "amount": 浮点数字（如 298.00，绝不要带货币符号，必须提取实际消费/支出/收入金额，排除余额、银行卡号、手机号、时间等数字。如果是余额查询或无有效交易，返回 null）,
  "currency": "币种代码，大写，仅限 SGD / CNY / MYR / USD / EUR / GBP / HKD / JPY / AUD。如果文字中没有直接写币种，根据应用和上下文智能推断：微信/支付宝/美团/淘宝/拼多多/银联默认为 CNY；PayNow/DBS/OCBC/UOB/Grab SG/NETS 默认为 SGD；TNG/Touch n Go/DuitNow/Maybank 默认为 MYR",
  "merchant": "商户或收款方名称，去除无用前缀如'商户全称'、'向...付款'等，保持干净简短（如'喜茶'、'全家便利店'、'海底捞'）",
  "category": "智能归类，仅限：吃饭 / 交通 / 购物 / 日用 / 娱乐 / 房租 / 看病 / 学习 / 理财 / 其他",
  "date": "YYYY-MM-DD，若文本中有明确交易日期请提取，若无则输出 null",
  "flow": "收支类型，仅限：expense（支出）/ income（收入）/ transfer（转账）/ refund（退款）",
  "note": "简要备注或商品说明，可为空字符串",
  "is_transaction": true/false（是否属于真实有效的记账交易，若是银行余额通知、还款提醒、验证码等请填 false）
}
注意：只输出合法的 JSON 对象，不要输出任何额外的解释或 Markdown 标记。`;

        const payload = JSON.stringify({
            model: DEEPSEEK_MODEL,
            messages: [
                { role: 'system', content: prompt },
                { role: 'user', content: text }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.1,
            ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
        });

        const targetUrl = new URL(DEEPSEEK_BASE_URL.replace(/\/+$/, '') + '/chat/completions');
        const req = https.request({
            hostname: targetUrl.hostname,
            port: targetUrl.port || 443,
            path: targetUrl.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`,
                'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 10000
        }, res => {
            let data = '';
            res.on('data', c => data += c);
            res.on('end', () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    return reject(new Error(`DeepSeek API Error (HTTP ${res.statusCode}): ${data}`));
                }
                try {
                    let content = JSON.parse(data).choices?.[0]?.message?.content || '{}';
                    if (content.startsWith('```')) {
                        content = content.replace(/^```json?\s*/i, '').replace(/\s*```$/, '');
                    }
                    resolve(JSON.parse(content));
                } catch (e) { reject(e); }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('DeepSeek timeout')); });
        req.write(payload);
        req.end();
    });
}

function mergeBillInterpretation(base, ai, options = {}) {
    if (!ai || typeof ai !== 'object' || ai.is_transaction === false) return base;
    const cur = base.currency || currencyCode(ai.currency) || currencyCode(options.currency);
    let validAmt = false;
    try { validAmt = Boolean(cur && toMinor(String(ai.amount), cur) > 0); } catch { /* Keep the draft. */ }
    const merchant = String(base.merchant || (typeof ai.merchant === 'string' ? ai.merchant : '')).slice(0, 100);
    const flow = base.flow;
    const category = typeof ai.category === 'string' && ai.category.trim() ? ai.category.trim().slice(0, 60) : base.category || guessCategory(merchant, flow);
    const warnings = base.warnings.filter(warning => warning !== '交易对象未识别' || !merchant);
    const status = ['pending', 'excluded'].includes(base.status) ? base.status : warnings.length ? 'needs_review' : 'confirmed';
    // AI may enrich descriptions; explicit amounts, dates, identities and warnings survive.
    return {
        ...base, flow, amount: base.amount || (validAmt ? String(ai.amount) : base.amount), currency: cur,
        merchant, category, date: base.date, note: String(ai.note || base.note || '').slice(0, 200), status, warnings
    };
}

async function parseBillTextSmart(rawText, options = {}) {
    const base = parseBillText(rawText, options);
    const isTest = process.execArgv.includes('--test') || process.argv.some(a => a.includes('.test.') || a.includes('\\test') || a.includes('/test'));
    if (isTest || process.env.ATOM_DB_PATH === ':memory:' || options.no_ai || options.source === 'notification' || base.status === 'excluded' || /验证码|\bOTP\b|verification code/i.test(String(rawText)) || !rawText || !String(rawText).trim()) {
        return base;
    }
    try {
        const ai = await callDeepSeekBill(String(rawText).slice(0, 5000));
        return mergeBillInterpretation(base, ai, options);
    } catch (e) {
        console.warn('DeepSeek bill parse fallback to regex');
        return base;
    }
}

function parseStatementBuffer(buffer, options = {}) {
    let buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) {
        let XLSX;
        try { XLSX = require('xlsx'); } catch (e) { throw new Error('解析 Excel 账单需要安装 xlsx 库'); }
        const wb = XLSX.read(buf, { type: 'buffer' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        return csvCandidates(csv, options);
    }
    let text = buf.toString('utf8');
    if (/\uFFFD/.test(text) || !/(?:交易时间|交易日期|日期|金额|收支)/.test(text)) {
        try {
            const gbkDecoder = new TextDecoder('gb18030');
            const gbkText = gbkDecoder.decode(buf);
            if (/(?:交易时间|交易日期|日期|金额|收支)/.test(gbkText)) {
                text = gbkText;
            }
        } catch {}
    }
    return csvCandidates(text, options);
}

module.exports = { CURRENCIES, DEFAULT_RATES, convertAmount, currencyCode, toMinor, today, validDate, parseDate, parseBillText, parseBillTextSmart, mergeBillInterpretation, callDeepSeekBill, parseCSV, guessMapping, csvCandidates, parseStatementBuffer, normalizeBillCategory, hash, merchantKey, guessCategory };
