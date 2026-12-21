const { currencyCode, dollarCurrency, hasBareDollar, validDate, guessCategory, toMinor } = require('./finance-parser');
const { interpretNotification } = require('./finance-notification-ai');
const { matchNotificationFormat, normalizeCaptureChannel } = require('./finance-notification-rules');

const fail = message => Object.assign(new Error(message), { status: 400 });
const securityNotice = /验证码|动态口令|登录验证|one[ -]?time[ -]?(?:password|code)|verification code|security code|\b(?:OTP|TAC)\b/i;
const failedPayment = /declined|unsuccessful|(?:transaction|payment) failed|交易失败|支付失败|付款失败|交易关闭|订单已关闭|已关闭订单|已失效|已撤销|已取消|\bgagal\b|tidak berjaya/i;
const completedPayment = /支付成功|付款成功|消费成功|扣款成功|交易成功|已支付|已付款|已扣款|已消费|免密扣款|已收钱|已存入零钱|你有一笔.{0,30}(?:支出|收入)|收款到账|退款(?:成功|到账)|已退款|已退回|已原路退回|(?:已收到|收入|支出)\s*[:：]?\s*(?:[¥￥]|人民币|\d)|\b(?:paid|spent|debited|credited|charged|received)\b|\bpayment\s+(?:successful|completed)|\btransaction\s+(?:successful|completed)|\b(?:trip fare|fare charged)\b/i;
const transactionHint = /付款|支付|消费|扣款|交易|收款|退款|退回|转账|充值|提现|到账|动账|借记|借記|贷记|出账|\b(?:payment|purchase|transaction|refund|transfer|debit|credit|deducted|settled|pembayaran|bayaran|transaksi|belian|top[ -]?up|reload|fare)\b/i;
const promotion = /优惠券|满减|立减|抽奖|限时优惠|领取|折扣|返现活动|蚂蚁森林|蚂蚁庄园|消费金|集福|领红包|天天签到|积分到期|能量保护罩|\b(?:offer|promotion|discount|coupon|win|reward points)\b/i;
const completedDebit = /你有一笔.{0,30}支出|你支付了|支付成功|付款成功|扣款成功|消费成功|已支付|已付款|已扣款|免密扣款|(?:付款|支付|扣款|消费)\s*[:：]?\s*(?:[¥￥]|CNY|RMB|SGD|MYR|RM|USD|S\$)\s*\d|\b(?:you(?:'ve| have)?\s+paid|you\s+spent|was\s+debited|has been charged|payment\s+(?:successful|completed))\b/i;
const pendingPayment = /\bpending\b|\bprocessing\b|\bauthori[sz]ation\b|待入账|处理中|预授权|支付中|待付款/i;
const paymentReminder = /\b(?:reminder|due|scheduled|upcoming|awaiting)\b|还款提醒|付款提醒|本期应还|账单已出|待还金额|自动还款通知|将于.{0,12}扣款|还款日将至|请(?:付款|支付)|尚未(?:支付|付款)/i;

function notificationTime(value) {
    const raw = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(raw) || !validDate(raw.slice(0, 10))) {
        throw fail('通知需要带时区的 received_at；失败重试请沿用首次收到通知的时间');
    }
    const iso = raw.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    if (!Number.isFinite(Date.parse(iso))) {
        throw fail('通知需要带时区的 received_at；失败重试请沿用首次收到通知的时间');
    }
    const date = new Date(iso);
    return {
        captured_at: date.toISOString(),
        fallback_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
    };
}

// Only the phone automation can supply notifications. This does not read an iPhone remotely.
async function prepareNotification(finance, input, dependencies = {}) {
    const app = String(input.app || '').trim().slice(0, 100);
    if (!app) throw fail('请传入通知来源 app');
    if (typeof input.idempotency_key !== 'string' || !input.idempotency_key.trim() || input.idempotency_key.length > 200) throw fail('每条通知需要一个 Idempotency-Key，失败重试沿用原值');
    const fields = ['title', 'subtitle', 'body'].map(key => {
        if (input[key] != null && typeof input[key] !== 'string') throw fail(`通知 ${key} 必须是文字`);
        return String(input[key] || '').normalize('NFKC').trim();
    });
    const text = fields.filter(Boolean).join('\n');
    if (text.length > 20000) throw fail('通知文字不能超过 20000 字符');
    let matchedFormat = null;
    const detectedChannel = normalizeCaptureChannel(app, text);
    const ignored = (reason, message) => ({ ignored: true, reason, message, matched_rule: matchedFormat?.id || '', channel: matchedFormat?.channel || detectedChannel });
    if (!text) return ignored('empty', '通知标题与正文均为空（请检查快捷指令变量映射或微信通知详情开关）');
    if (securityNotice.test(text)) return ignored('security', '验证码或安全通知，已跳过');
    if (failedPayment.test(text)) return ignored('unsuccessful', '未成功的付款，未计入收支');
    const format = matchedFormat = matchNotificationFormat({ app, title: fields[0], subtitle: fields[1], body: fields[2] });
    if (format.ignored) return ignored(format.reason, format.message);
    let completed = format.completed || completedPayment.test(text);
    // A valid receipt can end with a promotion, e.g. Alipay's "成功收款…优惠券".
    // Keep the generic explicit-debit path (including TNG); a promotional amount
    // under a "付款成功" title alone is insufficient transaction evidence.
    const completedWithPromotion = format.channel ? format.completed || format.debitAmount : completedDebit.test(text);
    if ((promotion.test(text) && !completedWithPromotion) || (!completed && !transactionHint.test(text))) return ignored('unrelated', '非付款通知，已跳过');
    const time = notificationTime(input.received_at);
    const previewText = (completed && format.cleanText) ? format.cleanText : text;
    const result = await finance.preview({
        text: previewText, source: 'notification', source_app: app, no_ai: true, ...time,
        account_id: input.account_id, currency: input.currency,
        idempotency_key: String(input.idempotency_key)
    });
    const row = result.rows[0];
    row.parse_method = 'rule';
    row.source_app = app;
    row.captured_at = time.captured_at;
    row.institution ||= app;
    if (format.merchant && !row.merchant) {
        row.merchant = format.merchant;
        row.warnings = row.warnings.filter(warning => warning !== '交易对象未识别');
    }
    if (format.flow) {
        if (format.id && format.flow !== 'transfer' && row.flow === 'transfer') {
            row.warnings = row.warnings.filter(warning => warning !== '请确认转出和转入账户');
        }
        row.flow = format.flow;
    }
    row.category = guessCategory(row.merchant, row.flow);
    row.warnings = [...new Set([...row.warnings, ...format.warnings])];
    // Expense-only entry must not become income just because a bank says "支出入账".
    if (row.flow === 'income' && /支出|已支付|已付款|已扣款|\b(?:paid|spent|debited|charged)\b/i.test(text) && !/收款|收到|退款|\b(?:received|credited|refund)\b/i.test(text)) {
        row.flow = 'expense';
        if (row.category === '其他收入') row.category = guessCategory(row.merchant, 'expense');
    }
    if (/credit[ -]?card\s+(?:repayment|payment)|payment\s+(?:to|for)\s+(?:your\s+)?(?:credit[ -]?card|card balance)|还款|还信用卡/i.test(text)) {
        row.flow = 'transfer';
        row.category = '账户转账';
        if (!row.warnings.includes('请确认转出和转入账户')) row.warnings.push('请确认转出和转入账户');
    }
    const account = input.account_id ? (await finance.accounts()).find(item => item.id === input.account_id) : null;
    const currencyHint = currencyCode(input.currency) || account?.currency || (hasBareDollar(text) ? dollarCurrency(text) : null);
    const needsAI = !completed || !row.amount || !row.currency || row.warnings.some(warning => warning !== '交易对象未识别');
    if (needsAI && !format.skipAI && !row.duplicate_of && !(row.existing_id && row.existing_status !== 'pending') && !pendingPayment.test(text) && !['transfer', 'refund'].includes(row.flow)) {
        const ai = await interpretNotification({ text, app, currency_hint: currencyHint, date: row.date }, dependencies.requestAI);
        if (ai.kind === 'not_transaction' && !completed && !row.amount) return ignored('not_transaction', 'AI 判断不是实际交易，已跳过');
        if (ai.kind === 'parsed') {
            row.parse_method = 'deepseek';
            const fields = ai.fields;
            let conflict = false;
            if (row.currency && row.currency !== fields.currency) conflict = true;
            if (row.amount && row.currency) {
                try { if (toMinor(row.amount, row.currency) !== toMinor(fields.amount, fields.currency)) conflict = true; } catch { conflict = true; }
            }
            row.amount ||= fields.amount;
            row.currency ||= fields.currency;
            row.merchant ||= fields.merchant;
            if (row.category === '未分类') row.category = fields.category;
            const explicitFlow = /\b(?:received|credited|refund)\b|收款|收到|退款|收入/i.test(text) || completedDebit.test(text);
            if (row.flow !== fields.flow && explicitFlow) conflict = true;
            else row.flow = fields.flow;
            const resolved = new Set();
            if (row.amount) resolved.add('没有识别到交易金额');
            if (row.currency) resolved.add('币种不明确，请选择');
            if (row.merchant) resolved.add('交易对象未识别');
            row.warnings = row.warnings.filter(warning => !resolved.has(warning));
            if (conflict) row.warnings.push('AI 结果与原文规则识别不一致，请核对');
            completed = completed || ai.status === 'completed';
            if (ai.status === 'pending') { row.status = 'pending'; completed = false; }
            else if (ai.status !== 'completed') { completed = false; row.warnings.push('AI 尚不能确认交易已完成，请核对'); }
        } else {
            row.parse_method = 'review';
            row.warnings.push(ai.message || 'DeepSeek 不能确定交易，请核对或截图补录');
        }
    }
    if (pendingPayment.test(text)) { row.status = 'pending'; completed = false; }
    if (paymentReminder.test(text)) { completed = false; row.warnings.push('通知是付款提醒或计划，尚未确认完成'); }
    if (row.flow === 'transfer') {
        row.category = '账户转账';
        if (!row.warnings.includes('请确认转出和转入账户')) row.warnings.push('请确认转出和转入账户');
    }
    if (!completed && row.status !== 'pending') row.warnings.push('尚不能确定是已完成交易，请核对');
    if (row.flow === 'refund' && !row.refund_of) row.warnings.push('请核对退款并关联原消费');
    if (account && row.currency && row.currency !== account.currency) {
        row.account_id = null;
        row.warnings.push('通知币种与账户不同，暂不关联账户，请核对实际扣款金额');
    }
    if (input.currency && row.currency !== currencyCode(input.currency)) row.warnings.push('通知币种与配置币种不同，请核对实际扣款币种');
    // Missing merchant/category alone does not force the user to confirm every payment.
    const blocking = row.warnings.filter(warning => warning !== '交易对象未识别');
    if (completed && row.status !== 'pending' && !blocking.length) row.status = 'confirmed';
    else if (blocking.length) row.status = 'needs_review';
    if (!row.merchant && row.status === 'confirmed') row.note = `${app}${row.flow === 'income' ? '收入' : '付款'}，交易对象待补`;
    return { row, matched_rule: format.id || '', channel: format.channel || '' };
}

module.exports = { prepareNotification };
