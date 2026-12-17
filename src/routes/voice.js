const express = require('express');
const router = express.Router();
const https = require('https');
const { db } = require('../config/db');
const finance = require('../services/finance-store');
const LunarCalendar = require('../services/lunar');

// ---- Voice Recognition & DeepSeek LLM Parser ---- //
function getDeepSeekConfig() {
    return {
        apiKey: String(process.env.DEEPSEEK_API_KEY || '').trim(),
        baseUrl: String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(),
        model: String(process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim()
    };
}

const VOICE_SYSTEM_PROMPT = `你是一个智能个人助理。你的任务是将用户的口语化输入（语音识别结果），精准提取并拆解为适合日常管理系统 (atom_workbench) 的结构化 JSON 数据。

今天是：{current_date}，星期{weekday}，当前时间：{current_time}。

请将用户的输入解析为以下 JSON 格式（只返回包含指定键的纯 JSON 对象，不要 markdown 标记）：

{
  "summary": "简短的一句话人类可读摘要，如：记下一笔餐饮支出25元，或：为整个11月安排每日运动日程",
  "planner_tasks": [
    {
      "title": "待办/日程标题 (简短有力，如：背单词、做运动)",
      "source_text": "只复制对应这一项日程的原话，保留它自己的日期范围、频率和时间，不要混入其他事项",
      "date": "开始日期 YYYY-MM-DD",
      "start_date": "开始日期 YYYY-MM-DD (若为单日日程与 date 相同)",
      "end_date": "结束日期 YYYY-MM-DD。重复范围包含首尾；未来一周=开始+6天；一个月/一年=下月/明年同一日期前一天（月末无对应日期时到目标月月底）；单次填空；只有未给截止日的每天重复才默认30天。",
      "repeat_type": "none" | "daily" | "workday" | "weekend" | "weekly",
      "weekdays": [1, 3, 5],
      "start_time": "开始时间 (24小时制 HH:mm，例如 14:00，未提及则为空)",
      "end_time": "结束时间 (24小时制 HH:mm，例如 15:30，未提及可结合持续时间推算或为空)",
      "duration": 持续分钟数纯数字 (例如开会1.5小时填90，打球2小时填120；若有开始和结束时间则自动计算差值；若仅提及2点开会且未提时长可默认60或留空),
      "time": "时间概要 (例如 14:00 或 14:00-15:30，与开始结束时间呼应)",
      "priority": "高" | "中" | "低",
      "category": "工作" | "学习" | "生活" | "个人",
      "detail": "补充说明"
    }
  ],
  "money_records": [
    {
      "flow": "支出" | "收入" | "退款" | "转账",
      "amount": 25.0,
      "currency": "明确提到时填写 SGD、MYR、CNY 等币种代码，否则留空",
      "merchant": "明确的商户或交易对象，没有则留空",
      "category": "餐饮" | "购物" | "交通" | "娱乐" | "居家" | "数码" | "其它",
      "date": "YYYY-MM-DD",
      "note": "账单备注"
    }
  ],
  "fitness_logs": [
    {
      "date": "YYYY-MM-DD",
      "weight": null 或 数字,
      "body_fat": null 或 数字,
      "calories": null 或 数字,
      "duration": null 或 纯数字分钟,
      "note": "细节说明"
    }
  ],
  "habit_logs": [
    {
      "habit_name": "习惯名称",
      "value": 1.0,
      "unit": "明确提到的单位，例如 ml、步、次；未知留空",
      "date": "YYYY-MM-DD"
    }
  ],
  "shopping_items": [
    {
      "name": "物品名称",
      "quantity": "数量",
      "price": null 或 预估价格,
      "priority": "high" | "normal" | "low",
      "category": "分类",
      "note": "备注细节"
    }
  ],
  "media_records": [
    {
      "title": "书/影/音名称",
      "type": "电影" | "剧" | "书" | "番" | "游戏" | "音乐",
      "status": "想看" | "在看" | "看完" | "弃了",
      "rating": null 或 1到5的整数,
      "review": "评价或感想",
      "finish_date": "YYYY-MM-DD"
    }
  ],
  "anniversaries": [
    {
      "title": "事件全称，如：妈妈生日、二舅生日、结婚纪念日",
      "name": "对象或人物，如：妈妈、二舅",
      "date": "MM-DD 或 YYYY-MM-DD（农历写对应的农历月日，如 05-08 或 1987-05-08）",
      "type": "birthday" | "anniversary" | "holiday",
      "is_lunar": 0 或 1（明确提到农历/阴历/正月/腊月/初几/廿几时为1，否则为0）,
      "lunar_month": 0 或 1到12的整数（农历月份）,
      "lunar_day": 0 或 1到30的整数（农历日期）,
      "is_leap": 0 或 1（是否闰月）,
      "zodiac": "" 或 "鼠|牛|虎|兔|龙|蛇|马|羊|猴|鸡|狗|猪",
      "age_min": null 或 整数（如“40多岁”填40，“五十几岁”填50，“42岁”填42）,
      "age_max": null 或 整数（如“40多岁”填49，“五十几岁”填59，“42岁”填42）,
      "remind_days": 提前提醒天数的整数，例如0、1、3、7,
      "blessing": "祝福备忘或礼物计划",
      "source_text": "对应这句话原文"
    }
  ]
}

注意事项与推理准则：
1. 【多事项与混合输入】：若用户一次性说出多个事项（例如：“买了25块钱午饭，明天下午2点开会，另外晚上8点打羽毛球一个半小时”），必须把每一件事分别拆解进对应的数组中（记账1条、日程2条），绝不可漏项合并！
2. 【日期推算】：
   - 今天是 {current_date}（星期{weekday}）。
   - “今天/今晚/待会” = {current_date}
   - “明天” = 今天+1天，“后天” = 今天+2天，“大后天” = 今天+3天
   - “这周五/本周六” = 当前周内的对应星期
   - “下周一/下周三” = 下一周对应的准确 YYYY-MM-DD
3. 【周期与跨日期范围日程识别（特别核心）】：
   - 用户表述如“之后每天……”、“未来X天每天……”、“整个11月每天……”、“整个1月每天……”、“整个2027年每天……”、“每周一至周五……”、“工作日每天……”、“每天下午2点到3点做运动”：
     - repeat_type:
       - 每天 / 每日 / 整月每天 / 之后每天 / 整年每天：填 "daily"
       - 工作日 / 周一至周五：填 "workday"
       - 周末 / 周六周日：填 "weekend"
       - 每周一/每周三/每周一三五：填 "weekly"，weekdays 使用 0=周日、1=周一…6=周六；其他模式 weekdays=[]。
       - “每周一次”未指定星期时按开始日期的星期；“每周三次”未指定星期时只生成一个 weekly 条目，不猜星期，在 detail 标注需要用户选择三个星期。
       - 单次单日事件：填 "none"
     - start_date 与 end_date 精准推算：
       - “整个11月”：start_date 为 "{current_year}-11-01"，end_date 为 "{current_year}-11-30"。
       - “整个1月”：若当前为 10 月，推算为即将到来的 1 月（即 2027-01-01 至 2027-01-31）；若指明具体年份（如2025年整个1月）则按该年份。
       - “整个2027年（或某年）”：start_date 为 "2027-01-01"，end_date 为 "2027-12-31"。
       - “之后每天” / “从今天起每天”：start_date 为 {current_date}，end_date 默认推算 30 天后。
       - “未来一周每天”：start_date 为 {current_date}，end_date 为 今天 + 6 天。
       - “接下来一个月”：从今天起到下个月同一日期前一天，不能一律当成30天；“接下来一年”：到明年同一日期前一天。
       - “10月20日到11月5日每天”：准确保留两个日期，含首尾。“20号到25号每天”：按当前月份解析；结束月份/年份跨界时正确进位。
       - “从明天起接下来一年”：开始日期为明天，结束日期按该开始日期计算。
       - 每条日程各自保留原句 source_text。一次语音里的单次事项不能继承其他事项的重复范围。
     - 若提到具体时间段（如“每天下午2点到3点”），务必准确提取 start_time="14:00", end_time="15:00", duration=60。
4. 【时间与持续时长推算】：
   - 一律转换为 24 小时制 HH:mm（如“下午 3 点”是 15:00，“晚上 8 点半”是 20:30，“上午 9 点 15”是 09:15）。
   - 若提及时间段（如“下午2点到3点半”）：start_time 为 "14:00"，end_time 为 "15:30"，duration 为 90，time 为 "14:00-15:30"。
   - 若提及开始时间与时长（如“晚上8点打球2小时”）：start_time 为 "20:00"，end_time 为 "22:00"，duration 为 120，time 为 "20:00-22:00"。
   - 若仅提及单点开始时间（如“明天下午2点开会”）：start_time 为 "14:00"，end_time 为 "15:00"，duration 为 60，time 为 "14:00-15:00"。
   - 若未提及任何具体时间（如“明天交作业”）：start_time 为 ""，end_time 为 ""，duration 为 null，time 为 ""（全天事件）。
5. 【分类推断】：
   - 工作：会议、开会、周会、邮件、需求、评审、代码、上线、客户、汇报、总结
   - 学习：上课、作业、复习、阅读、考试、论文、NTU、拉曼大学、UTAR、备考
   - 生活：买菜、家务、做饭、看病、体检、快递、缴费、换卡、居家生活
   - 个人：运动、健身、跑步、打球、冥想、露营、聚会、理发、电影
6. 【优先级推断】：
   - 高：含“重要、紧急、Deadline、截止、必须、千万别忘、马上”
   - 低：含“有空再做、不急、随便、暂缓”
   - 中：其他常规事项
7. 金额必须为纯数字（Float/Int）。生日/纪念日若是月日请规范为 MM-DD（若含年份如1998年写为 YYYY-MM-DD）。
8. 【农历生日与属相年龄反推】：如果用户提到农历/阴历生日（如“农历五月初八”），请设置 is_lunar=1 与 lunar_month/lunar_day；若未说具体年份但说了属相或大概年龄（如“40多岁属兔”、“五十多岁属猴”），请提取 zodiac、age_min、age_max，系统会按参考日期精准推算出生年份。
9. 若输入未提及某一类，对应数组输出为 []。
10. 必须输出合法可解析的纯 JSON，不要带有 Markdown 语法或包裹符号。`;

function callDeepSeek(prompt, userText) {
    return new Promise((resolve, reject) => {
        const { apiKey, baseUrl, model } = getDeepSeekConfig();
        if (!apiKey) {
            return reject(new Error('服务未配置 DEEPSEEK_API_KEY，请在 .env 中配置后重启服务'));
        }

        const payload = JSON.stringify({
            model,
            messages: [
                { role: "system", content: prompt },
                { role: "user", content: userText }
            ],
            response_format: { type: "json_object" },
            temperature: 0.2,
            max_tokens: 2048
        });

        const targetUrl = new URL(baseUrl.replace(/\/+$/, '') + '/chat/completions');
        const options = {
            hostname: targetUrl.hostname,
            port: targetUrl.port || 443,
            path: targetUrl.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 60000
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    return reject(new Error(`DeepSeek API Error (HTTP ${res.statusCode}): ${data}`));
                }
                try {
                    const result = JSON.parse(data);
                    let content = result.choices?.[0]?.message?.content || '{}';
                    if (content.startsWith('```')) {
                        content = content.replace(/^```json?\s*/i, '').replace(/\s*```$/, '');
                    }
                    resolve(JSON.parse(content));
                } catch (e) {
                    reject(new Error(`解析 AI 回复失败: ${e.message}`));
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('DeepSeek 请求超时，请重试'));
        });

        req.write(payload);
        req.end();
    });
}

const { randomUUID } = require('node:crypto');
const recurrence = require('../../public/planner-recurrence');
const planner = require('../services/planner-store');
const { saveVoiceDetails } = require('../services/voice-details');
function generateVoiceId() { return randomUUID(); }

function cleanTimeHHMM(str) {
    if (!str) return '';
    str = String(str).trim();
    const rangeMatch = str.match(/(\d{1,2})[:：.](\d{2})/);
    if (rangeMatch) {
        return `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
    }
    const halfMatch = str.match(/(\d{1,2})点半/);
    if (halfMatch) {
        return `${halfMatch[1].padStart(2, '0')}:30`;
    }
    const hourMatch = str.match(/(\d{1,2})\s*点/);
    if (hourMatch) {
        const h = parseInt(hourMatch[1], 10);
        if (h >= 0 && h <= 24) {
            return `${String(h).padStart(2, '0')}:00`;
        }
    }
    return '';
}

function normalizeParsedData(parsed, sourceText = '', reference = recurrence.today()) {
    if (!parsed || typeof parsed !== 'object') return parsed;
    const todayStr = reference;

    if (Array.isArray(parsed.planner_tasks)) {
        parsed.planner_tasks.forEach(task => {
            let startTime = cleanTimeHHMM(task.start_time);
            let endTime = cleanTimeHHMM(task.end_time);
            let duration = task.duration ? parseInt(task.duration, 10) : null;
            const rawTime = String(task.time || '').trim();

            if (!startTime && rawTime) {
                const rangeMatch = rawTime.match(/(\d{1,2})[:：.](\d{2})\s*[-~至到]\s*(\d{1,2})[:：.](\d{2})/);
                if (rangeMatch) {
                    startTime = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
                    endTime = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
                } else {
                    startTime = cleanTimeHHMM(rawTime);
                }
            }

            // 口语持续时间自然语言补全 (例如 AI 漏传 duration 但标题或备注包含“半小时”、“2小时”)
            if (!duration) {
            const combinedText = `${task.title || ''} ${task.detail || ''} ${task.note || ''} ${rawTime} ${task.source_text || (parsed.planner_tasks.length === 1 ? sourceText : '')}`;
                if (/一个半小时|1\.5\s*小时/.test(combinedText)) duration = 90;
                else if (/半小时/.test(combinedText)) duration = 30;
                else if (/两小时|2\s*小时/.test(combinedText)) duration = 120;
                else if (/1\s*小时|一小时/.test(combinedText)) duration = 60;
                else {
                    const mMin = combinedText.match(/(\d+)\s*分钟/);
                    if (mMin) duration = parseInt(mMin[1], 10);
                }
            }

            // 开始 + 结束 => 时长
            if (startTime && endTime) {
                const [sh, sm] = startTime.split(':').map(Number);
                const [eh, em] = endTime.split(':').map(Number);
                const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440;
                if (diff > 0) duration = diff;
            }

            // 开始 + 时长 => 结束
            if (startTime && duration && !endTime) {
                const [sh, sm] = startTime.split(':').map(Number);
                const totalMins = sh * 60 + sm + duration;
                const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
                const em = String(totalMins % 60).padStart(2, '0');
                endTime = `${eh}:${em}`;
            }

            // 仅有开始时间 => 默认 60 分钟并推导结束时间
            if (startTime && !endTime && !duration) {
                duration = 60;
                const [sh, sm] = startTime.split(':').map(Number);
                const totalMins = sh * 60 + sm + duration;
                const eh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
                const em = String(totalMins % 60).padStart(2, '0');
                endTime = `${eh}:${em}`;
            }

            task.start_time = startTime;
            task.end_time = endTime;
            task.duration = duration;
            task.time = (startTime && endTime) ? `${startTime}-${endTime}` : startTime;

            // Apply only this task's source clause; a global summary can contaminate other tasks.
            const clause = task.source_text || (parsed.planner_tasks.length === 1 ? sourceText : '') || `${task.title || ''} ${task.detail || ''} ${task.note || ''}`;
            Object.assign(task, recurrence.normalize(task, { today: todayStr, text: clause }));
        });
    }

    if (Array.isArray(parsed.anniversaries)) {
        const pad = n => String(n).padStart(2, '0');
        parsed.anniversaries.forEach(item => {
            if (!item || typeof item !== 'object') return;
            item.type = ['birthday', 'anniversary', 'holiday'].includes(item.type) ? item.type : 'birthday';
            const clause = item.source_text || (parsed.anniversaries.length === 1 ? sourceText : '') || `${item.title || ''} ${item.blessing || ''}`;
            const nlp = LunarCalendar.parseZodiacAgeFromText(clause);

            item.is_lunar = (Number(item.is_lunar) === 1 || nlp.isLunar) ? 1 : 0;
            item.is_leap = item.is_lunar && (Number(item.is_leap) === 1 || nlp.isLeap === 1) ? 1 : 0;

            let year = null;
            let month = 0;
            let day = 0;
            const rawDate = String(item.date || '').trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
                const parts = rawDate.split('-').map(Number);
                year = parts[0];
                month = parts[1];
                day = parts[2];
            } else if (/^\d{1,2}-\d{1,2}$/.test(rawDate)) {
                const parts = rawDate.split('-').map(Number);
                month = parts[0];
                day = parts[1];
            }

            if (item.is_lunar) {
                const lm = Number(item.lunar_month) || nlp.lunarMonth || month || 0;
                const ld = Number(item.lunar_day) || nlp.lunarDay || day || 0;
                item.lunar_month = lm >= 1 && lm <= 12 ? lm : 0;
                item.lunar_day = ld >= 1 && ld <= 30 ? ld : 0;
                if (item.lunar_month) month = item.lunar_month;
                if (item.lunar_day) day = item.lunar_day;
            } else {
                item.lunar_month = 0;
                item.lunar_day = 0;
            }

            const rawZodiac = item.zodiac || nlp.zodiac || '';
            const zodiacIdx = LunarCalendar.normalizeZodiacIndex(rawZodiac);
            const minAge = item.age_min != null && item.age_min !== '' ? Number(item.age_min) : nlp.minAge;
            const maxAge = item.age_max != null && item.age_max !== '' ? Number(item.age_max) : nlp.maxAge;

            if (zodiacIdx >= 0 && (minAge != null || maxAge != null)) {
                const candidates = LunarCalendar.inferBirthYearsByZodiac({
                    zodiac: zodiacIdx,
                    minAge: minAge != null ? minAge : maxAge,
                    maxAge: maxAge != null ? maxAge : (minAge + 9),
                    isLunar: item.is_lunar === 1,
                    month: month || null,
                    day: day || null,
                    isLeap: item.is_leap === 1,
                    referenceDate: todayStr
                });
                if (candidates.length > 0) {
                    const top = candidates[0];
                    item.zodiac_candidates = candidates;
                    item.zodiac = top.zodiac;
                    item.zodiac_emoji = top.emoji;
                    const curZodiac = year ? LunarCalendar.getAnniversaryZodiac({ ...item, date: `${year}-${pad(month || 6)}-${pad(day || 15)}` }) : null;
                    if (!year || !curZodiac || curZodiac.index !== zodiacIdx) {
                        const targetYear = top.fillYear;
                        const safeMonth = month || 1;
                        let safeDay = day || 1;
                        if (!item.is_lunar && safeMonth === 2 && safeDay === 29) {
                            const isLeapYr = (targetYear % 4 === 0 && targetYear % 100 !== 0) || (targetYear % 400 === 0);
                            if (!isLeapYr) safeDay = 28;
                        }
                        item.date = `${targetYear}-${pad(safeMonth)}-${pad(safeDay)}`;
                        item.inferred_year = targetYear;
                        year = targetYear;
                    }
                }
            }

            if (item.is_lunar === 1 && item.lunar_month && item.lunar_day && !item.inferred_year) {
                item.date = year
                    ? `${year}-${pad(item.lunar_month)}-${pad(item.lunar_day)}`
                    : `${pad(item.lunar_month)}-${pad(item.lunar_day)}`;
            }
        });
    }
    return parsed;
}

async function insertVoiceRecords(parsed, requestId = randomUUID()) {
    const plannerRows = [], plannerErrors = [];
    let plannerSaved = 0;
    // Validate every recurrence before saving any series from this confirmation.
    for (const task of Array.isArray(parsed.planner_tasks) ? parsed.planner_tasks : []) planner.preview(task);
    for (const [index, task] of (Array.isArray(parsed.planner_tasks) ? parsed.planner_tasks : []).entries()) {
        try {
            const result = await planner.create(task, `${requestId}-${index}`);
            plannerSaved += result.created; plannerRows.push(...result.tasks);
        } catch (error) { plannerErrors.push(`日程[${task.title || ''}]：${error.message}`); }
    }
    const moneyErrors = [];
    let moneySaved = 0;
    const prefs = await finance.preferences();
    for (const item of Array.isArray(parsed.money_records) ? parsed.money_records : []) {
        try {
            const transfer = ['transfer', '转账'].includes(item.flow);
            await finance.save({ ...item, id: generateVoiceId(), source: 'voice', currency: item.currency || prefs.default_currency,
                ...(transfer && (!item.account_id || !item.transfer_account_id) ? { status: 'needs_review', warnings: ['请补充转出和转入账户'] } : {}) });
            moneySaved++;
        } catch (error) { moneyErrors.push(`账目：${error.message}`); }
    }
    const details = await saveVoiceDetails(db, parsed);
    return { stats: { ...details.stats, planner_tasks: plannerSaved, money_records: moneySaved },
        errors: [...plannerErrors, ...moneyErrors, ...details.errors], planner_records: plannerRows };
}

function buildVoicePrompt(reference = recurrence.today()) {
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    return VOICE_SYSTEM_PROMPT.replaceAll('{current_date}', reference)
        .replaceAll('{current_year}', reference.slice(0, 4))
        .replaceAll('{weekday}', ['日','一','二','三','四','五','六'][new Date(`${reference}T00:00:00Z`).getUTCDay()])
        .replaceAll('{current_time}', time);
}

router.post('/voice_parse', async (req, res) => {
    const { text, auto_commit } = req.body;
    if (!text || !text.trim()) {
        return res.status(400).json({ error: "请输入或说出内容" });
    }

    try {
        const prompt = buildVoicePrompt();

        let parsed = await callDeepSeek(prompt, text.trim());
        parsed = normalizeParsedData(parsed, text.trim());
        let stats = null;
        let errors = [];
        let planner_records = [];
        if (auto_commit) {
            const commitRes = await insertVoiceRecords(parsed);
            stats = commitRes.stats;
            errors = commitRes.errors;
            planner_records = commitRes.planner_records;
        }

        res.json({
            success: true,
            summary: parsed.summary || "已解析内容",
            stats,
            errors,
            planner_records,
            data: parsed
        });
    } catch (err) {
        console.error("Voice parse error:", err);
        res.status(500).json({ error: err.message || "智能解析失败，请稍后重试" });
    }
});

router.post('/voice_commit', async (req, res) => {
    const { data } = req.body;
    if (!data || typeof data !== 'object') {
        return res.status(400).json({ error: "无效的确认数据" });
    }

    try {
        const { stats, errors, planner_records } = await insertVoiceRecords(data, req.body.request_id);
        const totalSuccess = Object.values(stats).reduce((a, b) => a + b, 0);

        if (errors && errors.length > 0) {
            console.error("Voice commit errors:", errors);
            if (totalSuccess === 0) {
                return res.status(500).json({
                    error: "数据保存失败: " + errors[0],
                    stats,
                    errors
                });
            }
        }

        res.json({
            success: true,
            summary: data.summary || "已确认并存入日常集",
            stats,
            planner_records,
            errors: errors || []
        });
    } catch (err) {
        console.error("Voice commit error:", err);
        res.status(500).json({ error: err.message || "入库保存失败，请稍后重试" });
    }
});

module.exports = router;
module.exports.normalizeParsedData = normalizeParsedData;
module.exports.buildVoicePrompt = buildVoicePrompt;
