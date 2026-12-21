// Independently written patterns based on the public samples listed in
// 微信支付宝TNG通知格式与筛选-2026-10-16.md. Android samples are not iPhone certification.
const decimal = '\\d[\\d,]*(?:\\.\\d{1,2})?(?![\\d.,折%积分里程])';
const yuan = `(?:[¥￥]\\s*${decimal}|${decimal}\\s*元)`;
const anyCurrencyAmount = `(?:(?:CNY|RMB|SGD|S\\$|MYR|RM|USD|US\\$|HKD|HK\\$|AUD|EUR|GBP|JPY|[¥￥$])\\s*${decimal}|${decimal}\\s*(?:元|CNY|RMB|SGD|MYR|USD|HKD))`;
const pattern = value => new RegExp(value, 'i');
const debitAmount = pattern(`(?:已支付|已付款|已扣款|付款成功|支付成功|扣款成功|消费成功|付款金额|支付金额|交易金额|消费金额|使用[^\\n，,。]{0,16}?(?:支付|付款|扣款)|零钱支付|零钱通支付|亲属卡支付|\\bpaid|\\bspent|\\bdebited|\\bcharged|\\bpayment\\s+(?:successful|succeeded|confirmed))\\s*[:：]?\\s*${anyCurrencyAmount}`);
const rules = [
    { id: 'wechat-person-transfer', channel: 'wechat', flow: 'income', re: pattern(`收到\\s*(?<merchant>[^\\n，,。]{1,60}?)\\s*的转账\\s*${yuan}`) },
    { id: 'wechat-refund', channel: 'wechat', flow: 'refund', re: pattern(`(?:收到退款|退款到账|退款成功|已退款|已原路退回(?:至[^\\n，,。]{1,20})?)\\s*[:：]?\\s*${yuan}`) },
    { id: 'wechat-received', channel: 'wechat', flow: 'income', re: pattern(`(?:向[你您]\\s*付款|成功收款|收款成功|收款到账|已收款|已收钱|已存入零钱)\\s*[:：]?\\s*${yuan}`) },
    { id: 'wechat-pay-to', channel: 'wechat', flow: 'expense', re: pattern(`向\\s*(?!你|您)(?<merchant>[^\\n，,。]{1,60}?)\\s*(?:付款|支付)\\s*[:：]?\\s*${yuan}`) },
    { id: 'wechat-paid', channel: 'wechat', flow: 'expense', re: pattern(`(?:已支付|支付成功|付款成功|消费成功|扣款成功|已扣款|付款金额|支付金额|交易金额|消费金额|使用[^\\n，,。]{0,16}?(?:支付|付款|扣款)|零钱支付|零钱通支付|亲属卡支付|商户消费|扫码付款|(?:付款|支付|扣款|消费|支出))\\s*[:：]?\\s*${yuan}`) },
    { id: 'wechat-en-paid', channel: 'wechat', flow: 'expense', re: pattern(`(?:you(?:['’]ve|\\s+have)?\\s+paid|\\bpaid\\b|\\bpayment\\s+(?:successful|succeeded|completed|confirmed)|\\bspent\\b|\\bcharged\\b)\\s*[:：]?\\s*${anyCurrencyAmount}(?:\\s+(?:to|at)\\s+(?<merchant>[^\\n.,。!！]{1,80}))?`) },
    { id: 'wechat-en-payment-of', channel: 'wechat', flow: 'expense', re: pattern(`payment\\s+of\\s+${anyCurrencyAmount}(?:\\s+(?:to|at)\\s+(?<merchant>[^\\n.,。!！]{1,80}))?\\s+(?:succeeded|successful|completed|confirmed)`) },
    { id: 'wechat-en-received', channel: 'wechat', flow: 'income', re: pattern(`(?:you\\s+received(?:\\s+a)?\\s+payment|payment\\s+received|received\\s+payment)(?:\\s+from\\s+(?<merchant>[^\\n:：.,。]{1,80}))?\\s*(?:of|[:：])?\\s*${anyCurrencyAmount}`) },
    { id: 'wechat-en-refund', channel: 'wechat', flow: 'refund', re: pattern(`(?:you\\s+received\\s+a\\s+refund|refund(?:ed)?)(?:\\s+of)?\\s*[:：]?\\s*${anyCurrencyAmount}`) },
    { id: 'alipay-refund', channel: 'alipay', flow: 'refund', re: pattern(`(?:收到退款|退款到账|退款成功|已退款|已原路退回(?:至[^\\n，,。]{1,20})?)\\s*[:：]?\\s*${yuan}`) },
    { id: 'alipay-received', channel: 'alipay', flow: 'income', re: pattern(`(?:成功收款|收款成功|已收款|收款到账|向[你您]\\s*付款)\\s*[:：]?\\s*${yuan}`) },
    { id: 'alipay-income', channel: 'alipay', flow: 'income', re: pattern(`你有一笔\\s*${yuan}\\s*的?收入`) },
    { id: 'alipay-expense', channel: 'alipay', flow: 'expense', re: pattern(`你有一笔\\s*${yuan}\\s*的?支出`) },
    { id: 'alipay-pay-to', channel: 'alipay', flow: 'expense', re: pattern(`向\\s*(?!你|您)(?<merchant>[^\\n，,。]{1,60}?)\\s*(?:付款|支付)\\s*[:：]?\\s*${yuan}`) },
    { id: 'alipay-paid', channel: 'alipay', flow: 'expense', re: pattern(`(?:付款成功|支付成功|扣款成功|消费成功|已支付|已付款|已扣款|免密扣款|已支出|你支付了|付款金额|支付金额|交易金额|支出金额|消费金额)\\s*[:：]?\\s*${yuan}(?:[ \\t]+(?<merchant>[^\\n，,。]{2,100}))?`) },
    // Official TNG payroll handbook, p. 11: a received-payment notification.
    // Outgoing TNG wording has not been verified; it stays on the generic/AI path.
    { id: 'tng-payment-received', channel: 'tng', flow: 'income', re: pattern(`you have received payment from\\s+(?<merchant>[^\\n:：]{1,100}?)\\s*[:：]\\s*RM\\s*${decimal}`) }
];

function stripNotificationNoise(text) {
    return String(text || '')
        .replace(/[。；;，,\n]\s*(?:享受|可享|享|点击领取|点此领取|最高可得|立减|再领|领)[^\n。；;]*/g, '')
        .replace(/[(（]\s*(?:约(?:合|折合)?|折合)[^)）]*[)）]/g, '')
        .trim();
}

function channelOf(app) {
    if (/^(?:微信|微信支付|wechat(?: pay)?|weixin|com\.tencent\.(?:mm|xin))$/i.test(app)) return 'wechat';
    if (/^(?:支付宝|alipay|zfb|com\.(?:eg\.android\.AlipayGphone|alipay\.iphoneclient))$/i.test(app)) return 'alipay';
    if (/^(?:TNG(?:\s*eWallet)?|Touch\s*['’‘]?\s*n\s*['’‘]?\s*Go(?:\s*eWallet)?|(?:my\.)?com\.tngdigital\.ewallet)$/i.test(app)) return 'tng';
    return '';
}

function normalizeCaptureChannel(app, text = '') {
    const base = channelOf(String(app || '').normalize('NFKC').trim());
    if (base === 'wechat' || base === 'alipay') return base;
    const raw = String(text || '').normalize('NFKC');
    if (/微信支付|微信收款助手|微信零钱|微信记账本|wechat\s*pay|weixin\s*pay/i.test(raw)) return 'wechat';
    if (/支付宝|花呗|余额宝|alipay/i.test(raw)) return 'alipay';
    return 'other';
}

function matchNotificationFormat(input) {
    const clean = value => String(value || '').normalize('NFKC').trim();
    const channel = channelOf(clean(input.app));
    const title = clean(input.title), subtitle = clean(input.subtitle), body = clean(input.body);
    const text = [title, subtitle, body].filter(Boolean).join('\n');
    const result = { channel, id: '', completed: false, debitAmount: debitAmount.test(text), warnings: [], skipAI: false };
    if (!channel) return result;

    if (channel === 'wechat') {
        const sender = value => value.replace(/^\[?\d+(?:条(?:新?消息)?|\s*messages?)\]?\s*/i, '');
        const official = /^\[?(?:微信支付(?:通知|凭证)?|微信收款助手|微信零钱|WeChat\s*Pay(?:\s*(?:Notification|Receipt))?|Weixin\s*Pay|QR\s*Code\s*Payment)\]?(?:\s*[:：]|$)/i;
        const bodyOfficial = /^\[?(?:微信支付(?:通知|凭证)?|微信收款助手|WeChat\s*Pay(?:\s*(?:Notification|Receipt))?|Weixin\s*Pay|QR\s*Code\s*Payment)\]?(?:\s*[:：\n]|\s+(?:已支付|支付成功|付款成功|消费成功|扣款成功|已扣款|使用|向|收到|退款|成功收款|收款成功|已收款|付款|支付|消费|扣款|支出))/i;
        const isServiceNotice = /^(?:服务通知|Service\s*Notifications?)$/i.test(sender(title));
        const hasBodyOfficialHint = /(?:微信支付|微信收款助手|WeChat\s*Pay|Weixin\s*Pay|微信记账本)/i.test([subtitle, body].filter(Boolean).join('\n'));
        const hasSender = [title, subtitle].some(value => official.test(sender(value)))
            || bodyOfficial.test(sender(body))
            || (isServiceNotice && hasBodyOfficialHint);
        if (!hasSender) {
            if (title && !/^(?:微信|wechat|weixin)$/i.test(sender(title)) && !(isServiceNotice && /支付|付款|扣款|消费|收款|退款|转账/.test(body))) {
                return { ...result, ignored: true, reason: 'wechat_sender', message: '微信通知不是已配置的支付来源，已跳过' };
            }
            if (/^(?:你)?收到(?:了)?[一\d]+条(?:新)?消息$|^you have a new message$/i.test(body || text)) {
                return { ...result, ignored: true, reason: 'wechat_preview_hidden', message: '微信未开启「通知显示消息详情」，仅收到占位提示（请在微信设置→消息通知中开启）' };
            }
            result.warnings.push('微信通知未显示支付来源，请核对通知标题或正文');
            result.skipAI = true;
        } else {
            const bodyWithoutPrefix = sender(body || '').replace(/^\[?(?:微信支付|微信收款助手|WeChat\s*Pay|Weixin\s*Pay)\]?\s*[:：\s]\s*/i, '').trim();
            if (/(?:微信支付凭证|付款凭证|支付凭证|扣款凭证|交易凭证|消费凭证|收款到账通知|动账通知)/i.test(bodyWithoutPrefix || text) && !/\d/.test(text)) {
                return { ...result, ignored: true, reason: 'wechat_voucher_no_amount', message: '微信支付推送仅含「支付凭证」未附金额，已归入付款消息（请截屏补录或等账单同步）' };
            }
        }
    }

    const summaryLine = /^(?:微信记账本|记账日报|账单汇总|交易汇总|账单周报|账单月报|消费周报|消费月报|(?:今日|昨日|本日|本月).{0,8}(?:累计|合计|总支出|消费汇总|统计)|(?:昨日|今日|本月)(?:支出|入账).{0,24}共\s*\d+\s*笔|daily\s+(?:summary|spending)|monthly\s+summary)/i;
    if ([title, subtitle, body].some(value => value.split(/\r?\n/).some(line => summaryLine.test(line.trim())))) {
        return { ...result, ignored: true, reason: 'summary', message: '这是账单汇总或记账日报，未重复创建单笔流水' };
    }
    const hasGroupedBadge = [title, subtitle, body].some(val =>
        /^\s*\[?\s*([2-9]|\d{2,})\s*(?:条(?:新?消息)?|\s*messages?)\s*\]?/i.test(val)
    ) || /\[\s*([2-9]|\d{2,})\s*(?:条(?:新?消息)?|\s*messages?)\s*\]/i.test(text)
      || /(?:^|\s)([2-9]|\d{2,})\s*(?:条(?:新)?消息|\s+new\s+messages?)/i.test(text);
    if (hasGroupedBadge) {
        result.warnings.push('通知合并了多条消息，请逐笔核对，未自动计入');
        result.skipAI = true;
    }

    for (const rule of rules) {
        if (rule.channel !== channel) continue;
        const match = text.match(rule.re);
        if (!match) continue;
        result.id = rule.id;
        result.flow = rule.flow;
        result.completed = true;
        result.merchant = match.groups?.merchant?.trim() || '';
        if (/优惠|领取|点击|专属|积分/.test(result.merchant)) result.merchant = '';
        break;
    }

    if (channel === 'wechat' && result.completed && !result.merchant && /(?:使用[^\n，,。]{0,16}?(?:支付|付款|扣款)|(?:零钱|零钱通|亲属卡)支付)/i.test(body)) {
        const bodyLines = [subtitle, body].filter(Boolean).join('\n').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const payIdx = bodyLines.findIndex(l => /(?:使用[^\n，,。]{0,16}?(?:支付|付款|扣款)|(?:零钱|零钱通|亲属卡)支付)/i.test(l));
        if (payIdx > 0) {
            const candidate = bodyLines[payIdx - 1].replace(/^\[?(?:微信支付|微信收款助手|WeChat\s*Pay|Weixin\s*Pay)\]?\s*[:：\s]\s*/i, '').trim();
            if (candidate && candidate.length <= 40 && !/^(?:微信|微信支付|微信收款助手|服务通知|支付成功|付款成功|账单详情|零钱|零钱通|亲属卡|￥|¥|[+-]?\d)/.test(candidate)) {
                result.merchant = candidate;
            }
        }
    }

    // These are transaction kinds, not spending categories. Keep uncertain
    // person-to-person transfers for review instead of assuming a purchase.
    // Alipay's receipt can end with "享免费提现等更多专属服务". That
    // promotional sentence does not change a completed receipt into a withdrawal.
    const kindText = stripNotificationNoise(text);
    result.cleanText = kindText;
    if (/退款|退回|\brefund|\breversal/i.test(kindText)) result.flow = 'refund';
    else if (/充值|提现|取现|本人账户|自有账户|还款|\breload\b|\btop[ -]?up\b|\bwithdrawal\b|own accounts?/i.test(kindText)) result.flow = 'transfer';
    else if (/转账|汇款|\btransfer(?:red)?\b|\bsent\s+money\b/i.test(text)) {
        result.warnings.push('个人转账用途未确认，请核对消费、借还款或本人账户转账');
        result.skipAI = true;
    }
    if (/请收款|请收钱|待收款|未收款|待领取|未领取|等待.{0,8}(?:收款|领取)|付款请求|收款请求|request(?:ed)?\s+(?:a\s+)?payment|payment\s+request|request(?:ed)?\s+money/i.test(text)) {
        result.completed = false;
        result.warnings.push('这是一条收款或付款请求，尚未确认资金到账');
        result.skipAI = true;
    }
    return result;
}

function classifyNotificationCapture(entry = {}) {
    const clean = v => String(v == null ? '' : v).normalize('NFKC').trim();
    const app = clean(entry.app);
    const title = clean(entry.title);
    const subtitle = clean(entry.subtitle);
    const body = clean(entry.body);
    const text = [title, subtitle, body].filter(Boolean).join('\n');
    const channel = normalizeCaptureChannel(app, text);
    const outcome = clean(entry.outcome);
    const reason = clean(entry.reason);

    if (outcome === 'live_card') return { channel, message_type: 'live_card' };
    if (['recorded', 'needs_review', 'pending', 'duplicate'].includes(outcome) || clean(entry.matched_rule)) {
        return { channel, message_type: 'payment' };
    }
    if (/(?:wechat_voucher_no_amount|unsuccessful)/i.test(reason)) {
        return { channel, message_type: 'payment' };
    }
    if (/(?:wechat_sender|wechat_preview_hidden|empty|security|summary|unrelated|not_transaction)/i.test(reason)) {
        return { channel, message_type: 'normal' };
    }

    const isSecurityOrSummary = /验证码|动态口令|登录验证|安全校验|记账日报|微信记账本|账单汇总|交易汇总|\b(?:OTP|TAC)\b/i.test(text);
    if (isSecurityOrSummary) return { channel, message_type: 'normal' };

    if (channel === 'wechat') {
        const hasPaySender = /(?:微信支付|微信收款助手|WeChat\s*Pay|Weixin\s*Pay)/i.test(`${title}\n${subtitle}\n${body.slice(0, 40)}`);
        return { channel, message_type: hasPaySender ? 'payment' : 'normal' };
    }
    const hasPayWords = /付款成功|支付成功|已支付|已付款|已扣款|支出|收入|收款|退款|转账|动账|花呗|余额宝|交易提醒|支付凭证|\b(?:paid|payment|debited|credited|refund)\b/i.test(text);
    if (channel === 'alipay') {
        return { channel, message_type: hasPayWords ? 'payment' : 'normal' };
    }
    if (entry.source === 'ocr' || hasPayWords) {
        return { channel, message_type: 'payment' };
    }
    return { channel, message_type: 'normal' };
}

module.exports = { matchNotificationFormat, stripNotificationNoise, channelOf, normalizeCaptureChannel, classifyNotificationCapture };
