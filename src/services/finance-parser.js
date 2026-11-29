const { createHash } = require('node:crypto');
const https = require('https');

function getDeepSeekConfig() {
    return {
        apiKey: String(process.env.DEEPSEEK_API_KEY || '').trim(),
        baseUrl: String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(),
        model: String(process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim()
    };
}

const CURRENCIES = { SGD: 2, MYR: 2, CNY: 2, USD: 2, EUR: 2, GBP: 2, HKD: 2, AUD: 2, JPY: 0 };
const hash = value => createHash('sha256').update(String(value)).digest('hex');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const merchantKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

function currencyCode(value) {
    const raw = String(value || '').trim().toUpperCase();
    return ({ 'RMB': 'CNY', '人民币': 'CNY', '元': 'CNY', '¥': 'CNY', '￥': 'CNY', 'RM': 'MYR', 'S$': 'SGD', 'US$': 'USD', 'HK$': 'HKD', '新币': 'SGD', '新加坡元': 'SGD', '马币': 'MYR', '马来西亚令吉': 'MYR' })[raw] || (Object.hasOwn(CURRENCIES, raw) ? raw : null);
}

// A bare "$" is ambiguous. The owner lives in Singapore, so default to SGD
// (override with FINANCE_DOLLAR_DEFAULT), except for merchants that are known
// to bill in US dollars (AI tools, overseas SaaS subscriptions).
const USD_MERCHANTS = /openai|chatgpt|anthropic|claude|midjourney|cursor|github|copilot|perplexity|notion|figma|vercel|replit|poe\.com|\bpoe\b|google\s*cloud|\bgcp\b|\baws\b|amazon web services|digitalocean|heroku|cloudflare|netlify|railway|render\.com|stripe|patreon|steam|itch\.io|jetbrains|grammarly|deepl|elevenlabs|runway|suno|x\.ai|\bgrok\b|gemini advanced|google one/i;
function dollarCurrency(text) {
    const raw = String(text || '');
    if (/US\$|\bUSD\b/i.test(raw) || USD_MERCHANTS.test(raw)) return 'USD';
    return currencyCode(process.env.FINANCE_DOLLAR_DEFAULT) || 'SGD';
}
const hasBareDollar = text => /(?<![A-Z])\$/i.test(String(text || '').replace(/(?:US|S|HK|A|NZ)\$/gi, ''));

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

function guessCategorySmart(options = {}) {
    const merchant = typeof options === 'string' ? options : options.merchant || '';
    const flow = typeof options === 'string' ? 'expense' : options.flow || 'expense';
    const product_desc = typeof options === 'object' ? options.product_desc || '' : '';
    const note = typeof options === 'object' ? options.note || '' : '';

    if (flow === 'transfer') return '账户转账';
    if (flow === 'refund') return '退款';

    const text = `${merchant} ${product_desc} ${note}`.normalize('NFKC').toLowerCase();

    if (/微信转账|转账备注|好友转账|收到转账|转账支出|转账给|发给|红包提现|微信红包|支付宝红包|群收款|转账收款|朋友转账/.test(text)) {
        return flow === 'income' ? '转账红包' : '账户转账';
    }

    if (flow === 'income') {
        if (/红包|转账|群收款|收款/.test(text)) return '转账红包';
        if (/salary|payroll|工资|薪水|劳务|奖金/.test(text)) return '工资';
        if (/wealth|fund|stock|interest|dividend|invest|收益|利息|分红|基金|理财|余额宝|零钱通|薪金宝|理财通/.test(text)) return '理财';
        return '其他收入';
    }

    if (/撸猫|撸狗|猫咖|狗咖|桌游|剧本杀|密室|ktv|电玩|网吧|网咖|游戏厅|游乐场|游乐园|迪士尼|环球影城|欢乐谷|电影|影院|影城|万达影城|百老汇|大地影院|淘票票|猫眼|大麦|演出|话剧|音乐会|演唱会|门票|景区|公园|动物园|水族馆|滑雪|温泉|汤泉|洗浴|足浴|spa|台球|羽毛球|网球|球馆|健身|铁馆|私教|瑜伽|普拉提|拳击|游泳|netflix|spotify|cinema|theater|steam|playstation|nintendo|switch|epic|bilibili|网易|腾讯游戏|米哈游|原神|崩坏|王者荣耀|和平精英|b站|哔哩哔哩|爱奇艺|腾讯视频|优酷|芒果tv|apple\s*music|app\s*store/.test(text)) return '娱乐';

    if (/hotel|inn|hostel|resort|motel|airbnb|booking|agoda|酒店|宾馆|旅馆|民宿|客栈|度假村|亚朵|全季|汉庭|如家|锦江之星|希尔顿|万豪|洲际|喜来登|凯悦|香格里拉|威斯汀|桔子酒店|维也纳酒店|宜必思|青年旅舍|钟点房|房费|宿费|押金|预授权/.test(text)) return '住宿';

    if (/mcdonald|kfc|starbucks|burger\s*king|pizza|subway|food|cafe|coffee|restaurant|diner|bistro|dining|tea|bakery|麦当劳|肯德基|汉堡王|必胜客|赛百味|星巴克|瑞幸|库迪|喜茶|奈雪|茶百道|霸王茶姬|古茗|蜜雪冰城|一点点|coco都可|爷爷不泡茶|沪上阿姨|书亦烧仙草|益禾堂|茶颜悦色|7分甜|泡茶|茶饮|果茶|柠檬茶|餐饮|餐厅|饭店|面馆|小吃|快餐|火锅|米线|麻辣烫|烧烤|烤肉|烤鸭|串串|料理|日料|寿司|拉面|居酒屋|泰餐|西餐|牛排|披萨|意面|烘焙|面包|蛋糕|甜品|甜点|奶茶|咖啡|点心|早茶|酒楼|茶餐厅|大排档|食堂|盒饭|外卖|美团外卖|饿了么|堂食|点餐|肉蟹煲|煲仔饭|沙县|兰州拉面|黄焖鸡|老盛昌|大娘水饺|海底捞|呷哺|西贝|太二|老乡鸡|大米先生|真功夫|永和大王|春桃奶奶|烤鱼|水饺|馄饨|盖浇饭|生煎|锅贴|炸鸡|排条|酸菜鱼|小馆|百岁山|矿泉水|饮料|售卖机|智能货柜/.test(text)) return '吃饭';

    if (/simplygo|transit|mrt|bus|taxi|gojek|grab|flight|airline|subway|railway|train|metro|交通|出行|地铁|公交|打车|出租车|网约车|高德|滴滴|滴滴出行|花小猪|t3出行|曹操出行|享道出行|哈啰|美团单车|青桔|单车|骑行|铁路|12306|火车|高铁|动车|机票|机场|航空|东航|南航|国航|春秋航空|吉祥航空|海航|加油|中石化|中石油|壳牌|加油站|停车|停车场|泊车|高速|etc|过路费|过桥费|乘车码|交通卡|公交卡|岭南通|深圳通|天府通|一卡通/.test(text)) return '交通';

    if (/fairprice|ntuc|cold storage|sheng siong|giant|supermarket|grocery|mart|convenience|watsons|guardian|超市|便利|便利店|全家|family\s*mart|罗森|lawson|7-eleven|711|喜士多|美宜佳|好特卖|hot\s*maxx|良品铺子|屈臣氏|万宁|盒马|盒马鲜生|大润发|沃尔玛|家乐福|永辉|永旺|山姆|costco|开市客|买菜|生鲜|菜场|农贸|果蔬|水果|叮咚买菜|朴朴|日用品|杂货|百货|纸巾|抽纸|卷纸|洗衣液|洗衣凝珠|洗洁精|洗发水|沐浴露|牙膏|牙刷|毛巾|肥皂|垃圾袋|保鲜膜|湿巾|卫生巾|洗手液|洁厕灵|消毒液|发泥|发胶|定型喷雾|素颜霜|眉笔|台灯|护眼灯|小夜灯|宿舍灯|肌酸|蛋白粉|维生素|美发|理发|剪发|洗剪吹/.test(text)) return '日用';

    if (/taobao|tmall|jd\.com|jd|pinduoduo|amazon|shopee|lazada|uniqlo|zara|h&m|nike|adidas|apple|淘宝|天猫|京东|拼多多|唯品会|得物|闲鱼|微店|小红书|抖音电商|抖音商城|商场|百货大楼|奥特莱斯|购物中心|专柜|服饰|服装|男装|女装|童装|内衣|睡衣|外套|大衣|羽绒服|裤子|牛仔裤|西裤|休闲裤|t恤|衬衫|卫衣|毛衣|裙子|鞋|运动鞋|皮鞋|帆布鞋|靴子|拖鞋|包包|箱包|双肩包|月牙包|帆布包|流浪包|饺子包|钱包|皮带|腰带|首饰|珠宝|黄金|银饰|手表|眼镜|眼罩|按摩眼罩|按摩仪|美妆|化妆品|护肤品|口红|面膜|防晒|数码|电子|手机|iphone|华为|小米|米家|oppo|vivo|荣耀|ipad|平板|电脑|笔记本|macbook|thinkpad|键盘|鼠标|显卡|显示器|耳机|airpods|充电宝|数据线/.test(text)) return '购物';

    if (/rent|rental|landlord|housing|utilities|water\s*bill|electric\s*bill|gas\s*bill|房租|租房|自如|相寓|链家|中介费|物业|物业费|水费|电费|燃气|燃气费|供暖|供暖费|国家电网|南方电网|宽带|电信|联通|移动|话费|话费充值/.test(text)) return '房租';

    if (/hospital|clinic|pharmacy|medical|doctor|dentist|healthcare|医院|门诊|诊所|卫生院|急诊|药房|药店|大药房|国大药房|益丰|老百姓大药房|海王星辰|同仁堂|叮当快药|医保|挂号|体检|化验|看病|医疗|买药|药品|牙科|口腔|眼科|心理/.test(text)) return '看病';

    if (/tuition|course|book|training|exam|exam\s*fee|学费|培训|课程|考研|雅思|托福|gre|四六级|驾校|考驾照|书店|图书|新华书店|教材|课本|考试|报名费/.test(text)) return '学习';

    if (/wealth|fund|stock|interest|dividend|invest|investment|理财|基金|股票|证券|收益|利息|分红|余额宝|零钱通|薪金宝|理财通/.test(text)) return '理财';

    return '未分类';
}

function guessCategory(merchant, flow = 'expense') {
    return guessCategorySmart({ merchant, flow });
}

function summarizeProductTitle(rawTitle) {
    let t = String(rawTitle || '').trim();
    const isRefund = /^退款[-_：:]|\(退款\)$/.test(t);
    t = t.replace(/^退款[-_：:\s]*/, '').replace(/\s*\(退款\)$/, '');
    t = t.replace(/【[^】]*】/g, '').replace(/\[[^\]]*\]/g, '').trim();

    const multiMatch = t.match(/\s*(等多件)$/);
    const multiSuffix = multiMatch ? ' 等多件' : '';
    if (multiMatch) t = t.slice(0, multiMatch.index).trim();

    const parts = t.split(/[，,；;！!。]/).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1 && parts[0].length >= 4) {
        t = parts[0];
    }

    t = t.replace(/(?:复古通勤.*|潮流小众.*|学生寝室.*|可上飞机.*|眼部按摩仪器.*|睡眠舒缓.*|脂溢性头皮.*|全新官方正品.*|全新未拆封.*|清仓包邮.*|旗舰店货源.*|假一赔十.*|官方正品.*|顺丰包邮.*|现货速发.*|送礼长辈.*|通勤休闲.*)$/i, '').trim();
    t = t.replace(/(?:官方)?正品$/, '').trim();

    if (t.length > 22) {
        t = t.slice(0, 22).trim();
    }
    return t + multiSuffix + (isRefund ? ' (退款)' : '');
}

function deconstructTransaction({ merchant = '', product_desc = '', note = '', flow = 'expense', rawCategory = '' }) {
    let rawM = String(merchant || '').trim();
    let rawP = String(product_desc || '').trim();
    let rawN = String(note || '').trim();
    if (rawP === '/') rawP = '';
    if (rawM === '/' || rawM === '-') rawM = '';

    let cleanMerchant = rawM;
    let cleanProduct = rawP;
    let cleanNote = rawN;
    let channelTag = '';

    const isMaskedSeller = /\*{2,}/.test(rawM);
    const isAggregator = /^(美团平台商户|美团|大众点评|北京三快在线科技有限公司|美团外卖|美团买菜|美团优选|美团单车|收钱吧|拉卡拉|富友支付|银联商户|微信支付商户|扫码微客|盛付通|快钱|商户|特约商户|扫码支付|条码支付|个人收款码|抖音生活服务商家|抖音电商商家)$/i.test(rawM) || !rawM;

    // 1. Meituan / Dianping order pattern
    const meituanOrderMatch = rawP.match(/^(.*?)\s*[-_]\s*(大众点评(?:App)?|美团(?:外卖|买菜|优选|单车|App)?|外卖订单|团购券?|团购套餐)(?:[-_].*?)?$/i);
    if (meituanOrderMatch && isAggregator) {
        cleanMerchant = meituanOrderMatch[1].trim();
        channelTag = meituanOrderMatch[2].trim();
        cleanProduct = `${channelTag}消费`;
    } else if (/^抖音生活服务商家$/.test(rawM) && rawP) {
        const shortItem = /撸猫|撸狗/.test(rawP) && /桌游|switch/i.test(rawP)
            ? '撸猫撸狗桌游Switch套餐'
            : summarizeProductTitle(rawP);
        cleanMerchant = `抖音团购 · ${shortItem}`;
        cleanProduct = rawP;
        channelTag = '抖音团购';
    } else if (/^抖音电商商家$/.test(rawM)) {
        cleanMerchant = '抖音商城购物';
        cleanProduct = rawP === '抖音电商-订单编号' ? '抖音商城订单' : rawP;
        channelTag = '抖音电商';
    } else if (/^小红书$/.test(rawM) && /小红书订单/.test(rawP)) {
        cleanMerchant = '小红书商城购物';
        cleanProduct = rawP;
        channelTag = '小红书';
    } else if (/旅行社|旅游|携程|飞猪|去哪儿|同程/.test(rawM) && /酒店|宾馆|客栈|民宿/.test(rawP)) {
        cleanMerchant = rawP;
        cleanProduct = `酒店预订 (${rawM})`;
    } else if (/智能货柜消费_([^_]+)_/.test(rawP)) {
        const itemMatch = rawP.match(/智能货柜消费_([^_]+)_/);
        const itemName = itemMatch ? itemMatch[1].trim() : '';
        cleanMerchant = itemName && !cleanMerchant.includes(itemName) ? `${cleanMerchant} · ${itemName}` : cleanMerchant;
        cleanProduct = `智能货柜自助消费 (${itemName})`;
    } else if (isMaskedSeller && rawP && rawP !== '商品') {
        const shortTitle = summarizeProductTitle(rawP);
        cleanMerchant = shortTitle;
        const cleanFull = rawP.replace(/^退款[-_：:\s]*/, '').replace(/【[^】]*】/g, '').trim();
        cleanProduct = `${cleanFull} (商户: ${rawM})`;
    } else if (isMaskedSeller && rawP === '商品') {
        cleanMerchant = `闲鱼/淘宝交易 (${rawM})`;
        cleanProduct = flow === 'income' ? '二手闲置/商品收款' : '商品消费';
    } else if (/有限公司|分公司|商贸|科技/.test(rawM) && rawP && rawP.length >= 2 && rawP.length <= 24 && !/^\d+$/.test(rawP) && !/订单|商品|条码|收款|提现|转入|转出/.test(rawP)) {
        const shortCorp = rawM.replace(/(?:有限责任|股份有限|有限)公司.*$/, '');
        cleanMerchant = `${rawP} (${shortCorp})`;
        cleanProduct = `${rawM} · ${rawP}`;
    } else if (isAggregator && rawP) {
        const pParts = rawP.split(/[-_]/);
        if (pParts.length > 1 && !/^\d+$/.test(pParts[0]) && !/^转账备注/.test(rawP)) {
            cleanMerchant = pParts[0].trim();
            const remainder = pParts.slice(1).join(' - ').replace(/\b(?:\d{10,}|[a-f0-9]{16,})\b/gi, '').replace(/[-_\s]+$/, '').trim();
            cleanProduct = remainder || `${cleanMerchant}消费`;
        } else if (!/^\d+$/.test(rawP)) {
            cleanMerchant = rawP.replace(/\b(?:\d{10,}|[a-f0-9]{16,})\b/gi, '').trim() || rawP;
            cleanProduct = '';
        }
        if (rawM && rawM !== cleanMerchant) channelTag = rawM;
    }

    if (/^KFC_PRE_/i.test(cleanProduct)) {
        cleanProduct = '肯德基点餐';
    } else if (/^McDonalds_/i.test(cleanProduct)) {
        cleanProduct = '麦当劳点餐';
    } else if (/^luckin/i.test(cleanProduct)) {
        cleanProduct = '瑞幸咖啡点餐';
    } else {
        cleanProduct = cleanProduct
            .replace(/[-_]?(?:WX\d{10,}|\b\d{12,}\b|[a-f0-9]{20,})/gi, '')
            .replace(/^[ -]+|[ -]+$/g, '')
            .trim();
    }

    const hotelFreezeMatch = cleanProduct.match(/^(\d{2,4})[号房_].*?(?:冻结|押金|预授权)/);
    if (hotelFreezeMatch) {
        cleanProduct = `${hotelFreezeMatch[1]}房 (预授权押金)`;
    }

    const transitRouteMatch = cleanProduct.match(/^([^\d\s\-_—–]{2,10})\s*[-—–~至到]\s*([^\d\s\-_—–]{2,10})$/);
    if (transitRouteMatch && /地铁|站|火车站|机场|路/.test(cleanProduct)) {
        cleanProduct = `${transitRouteMatch[1]} ➔ ${transitRouteMatch[2]}`;
    }

    if (!isMaskedSeller) {
        if (cleanProduct.startsWith('退款-')) {
            cleanProduct = cleanProduct.replace(/^退款-/, '').replace(/【.*?】/g, '').trim() + ' (退款)';
        } else {
            cleanProduct = cleanProduct.replace(/【(?:官旗直发|百亿补贴|品牌正品|顺丰包邮|现货速发|官方正品|新品首发|假一赔十)】/g, '').trim();
        }
    }

    if (/收益发放|利息发放|分红/.test(cleanProduct) || /薪金宝|余额宝|理财通/.test(cleanMerchant)) {
        if (/余额宝/.test(cleanProduct) && !/余额宝/.test(cleanMerchant)) {
            cleanMerchant = `余额宝 (${cleanMerchant})`;
        }
        if (/收益发放/.test(cleanProduct)) {
            cleanProduct = '收益发放';
        }
    }

    if (/^转账备注[:：]/.test(cleanMerchant)) {
        cleanMerchant = flow === 'refund' ? '微信转账退回' : '微信好友转账';
    }
    if (/^转账备注[:：]/.test(cleanProduct)) {
        cleanProduct = cleanProduct.replace(/^转账备注[:：]/, '').trim() || '微信转账';
    }
    if (/^收款方备注[:：]二维码收款$/.test(cleanProduct)) {
        cleanProduct = '线下扫码付款';
    }

    cleanMerchant = cleanMerchant.replace(/\s+/g, ' ').trim();

    let category = guessCategorySmart({
        merchant: cleanMerchant,
        product_desc: cleanProduct,
        note: cleanNote,
        flow
    });
    if (!category || category === '未分类') {
        const normalizedRaw = normalizeBillCategory(rawCategory, flow);
        if (normalizedRaw && !/^(商户消费|二维码收款|其他|收入|支出|商品)$/.test(normalizedRaw)) {
            category = normalizedRaw;
        }
    }

    return {
        merchant: cleanMerchant || rawM || '',
        product_desc: cleanProduct,
        note: cleanNote,
        category: category || '未分类',
        channel_tag: channelTag
    };
}

function normalizeBillCategory(rawCategory, flow = 'expense') {
    const raw = String(rawCategory || '').trim();
    if (!raw) return '';
    if (/餐饮|美食|外卖|小吃|咖啡|茶饮|快餐/.test(raw)) return '吃饭';
    if (/交通|出行|打车|公交|地铁|加油|停车|机票|火车|高德|滴滴/.test(raw)) return '交通';
    if (/日用|百货|超市|便利|买菜|果蔬|家居|家装|美容|美发/.test(raw)) return '日用';
    if (/酒店|旅游|住宿|民宿/.test(raw)) return '住宿';
    if (/娱乐|休闲|电影|游戏|演出|文化|运动|健身/.test(raw)) return '娱乐';
    if (/数码|电器|服饰|装扮|鞋包|美妆|购物/.test(raw)) return '购物';
    if (/房租|物业|水电|燃气/.test(raw)) return '房租';
    if (/看病|医疗|药|门诊|医院|健康/.test(raw)) return '看病';
    if (/投资|理财|基金|股票|收益/.test(raw)) return '理财';
    if (/转账|红包|存取|提现|充值|亲友/.test(raw)) return '账户转账';
    if (/退款/.test(raw)) return '退款';
    return '';
}

function parseBillText(rawText, options = {}) {
    const text = String(rawText || '').normalize('NFKC').trim().slice(0, 20000);
    const warnings = [];
    const institution = /\bDBS\b|\bPOSB\b/i.test(text) ? 'DBS/POSB' : /\bOCBC\b/i.test(text) ? 'OCBC' : /\bUOB\b/i.test(text) ? 'UOB' : /touch\s*'?n\s*go|\bTNG\b/i.test(text) ? 'TNG' : /支付宝|alipay/i.test(text) ? '支付宝' : /微信支付|财付通|wechat\s*pay/i.test(text) ? '微信支付' : '';
    const failed = /declined|unsuccessful|(?:transaction|payment) failed|交易失败|支付失败|已撤销|已取消/i.test(text);
    const flowText = text
        .replace(/(?:申请|我要|支持[^\n]*|不可|不予|无法)退款|退款\s*[\/／]\s*售后|退款(?:政策|规则|说明)|refund\s*policy|non[ -]?refundable/gi, '')
        .replace(/对方已收(?:款|钱)|已收(?:款|钱)|收款(?:方|人|商户|机构|账户|码|备注|通道|银行|店员|终端|单|时间)|二维码收款|扫二维码付款|赞赏码|发起(?:群)?收款|群收款|商家收款|商户收款|个人收款|收钱码/g, '')
        .replace(/(?:已|待|未|支出|消费|扣款|交易)入账|入账(?:日期|时间|金额|币种|状态|账户)/g, '')
        .replace(/(?:申请|不可|无法|禁止)提现/g, '');
    const hasNegativeAmount = /(?:^|[\n\s:])[-−]\s*(?:(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*)?\d+(?:,\d{3})*(?:\.\d{1,2})?(?=\s|$|元|新币|马币|人民币|[A-Z])|(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*[-−]\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/i.test(text);
    const hasPositiveAmount = /(?:^|[\n\s:])\+\s*(?:(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*)?\d+(?:,\d{3})*(?:\.\d{1,2})?(?=\s|$|元|新币|马币|人民币|[A-Z])|(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*\+\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/i.test(text);
    const isCompletedRefund = /fully\s+refunded|refund\s+(?:successful|completed|issued|records|amount)|refunded\s*[·:：]?|\breversal\b|退款成功|已(?:全额)?退款|退款到账|退回(?:至|原支付|银行卡|零钱|账户)|退款(?:详情|金额|记录)|完成退款|^退款$/im.test(flowText);
    const isRefund = isCompletedRefund || (!hasNegativeAmount && /\brefund\b|退款|退回/i.test(flowText) && !/支付成功|付款成功|消费成功|扣款成功|交易成功|\bpayment\s+(?:successful|completed)/i.test(flowText));
    const isExplicitExpense = /支付成功|付款成功|消费成功|扣款成功|已支付|已付款|已扣款|你有一笔.{0,30}支出|\b(?:you(?:'ve| have)?\s+paid|you\s+spent|was\s+debited|has been charged|payment\s+(?:successful|completed))\b/i.test(flowText);
    let flow = isRefund ? 'refund' : (hasNegativeAmount || isExplicitExpense) ? 'expense' : (hasPositiveAmount || /\b(?:credited|received|salary|payroll)\b|收到|收款|工资|入账|转入/i.test(flowText)) ? 'income' : 'expense';
    if (flow !== 'refund' && /top[ -]?up|reload|cash withdrawal|还款|充值|提现|取现|own accounts?|本人账户/i.test(flowText)) { flow = 'transfer'; warnings.push('请确认转出和转入账户'); }
    const amounts = [];
    const re = /(?:(SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|AUD|EUR|GBP|JPY|人民币|新加坡元|新币|马币|[¥￥$])\s*[-−+]?\s*([\d,]+(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])[-−+]?\s*([\d,]+(?:\.\d{1,2})?)\s*(SGD|MYR|CNY|RMB|USD|HKD|AUD|EUR|GBP|JPY|元|新币|马币))/gi;
    for (const match of text.matchAll(re)) {
        const prefix = text.slice(Math.max(0, match.index - 45), match.index);
        const token = match[1] || match[4];
        const literal = match[2] || match[3];
        if (literal.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(literal) && !warnings.includes('金额数字分组不明确，请核对')) warnings.push('金额数字分组不明确，请核对');
        const currency = currencyCode(token) || currencyCode(options.currency) || (token === '$' ? dollarCurrency(text) : null);
        let score = /balance|available|limit|余额|可用额度|积分/i.test(prefix.slice(-28)) ? -20 : 0;
        if (/paid|spent|purchase|debited|credited|received|refund|amount|消费|扣款|支付|收款|退款|金额/i.test(prefix.slice(-35))) score += 5;
        amounts.push({ amount: (match[2] || match[3]).replace(/,/g, ''), currency, score });
    }
    if (!amounts.length) {
        const m = text.match(/(?:^|\n)\s*[-−+]?\s*(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?=\n|$)/)
            || text.match(/(?:交易金额|支付金额|实付金额|退款金额|实付|消费|扣款|付款|退款|amount|paid|spent|debited|refunded)[ \t]*[:：·]?[ \t]*[-−+]?[ \t]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d./-])/i);
        if (m) amounts.push({ amount: m[1].replace(/,/g, ''), currency: currencyCode(options.currency), score: 0 });
    }
    const candidates = amounts.filter(a => a.score > -10).sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const tied = candidates.filter(a => best && a.score === best.score);
    if (new Set(tied.map(a => `${a.currency}:${a.amount}`)).size > 1) warnings.push('存在多个交易金额，请核对');
    let amount = best?.amount || null;
    let currency = best?.currency || currencyCode(options.currency);
    if (!currency && ['ocr', 'shortcut'].includes(options.source) && /[\u4e00-\u9fa5]/.test(text) && !/[¥￥$]|(?:SGD|MYR|USD|EUR|GBP|AUD|JPY|RM|S\$)\b/i.test(text)) {
        currency = 'CNY';
    }
    if (!amount) warnings.push('没有识别到交易金额');
    if (!currency) warnings.push('币种不明确，请选择');
    try { if (amount && currency && toMinor(amount, currency) <= 0) { amount = null; warnings.push('交易金额必须大于零'); } }
    catch { amount = null; warnings.push('金额格式需要核对'); }
    if (/one.time.password|verification code|\bOTP\b|验证码/i.test(text)) warnings.push('内容含验证码，请改用交易详情');
    let merchant = '';
    const merchantPatterns = [
        /(?:商户全称|商户名称|商家名称|收款方全称|收款方|交易对象|merchant(?:\s*name)?|payee|supporting\s*merchant)\s*[:：]\s*([^\n,，;]{2,90})/i,
        /(?:商户|商家)\s*[:：]\s*([^\n,，;]{2,90})/i,
        /(?:\bto\b|\bat\b)\s+(.{2,90}?)(?=\s+(?:on|via|using|with|ref|for)\b|[\n;]|$)/i,
        /(?:向|在|给|来自)\s*(?:商户|商家)?\s*([^\n,，;]{2,60}?)(?:\s*(?:支付|付款|消费|完成支付|转账|发红包|扣款))/,
    ];
    for (const pattern of merchantPatterns) {
        const m = text.match(pattern);
        if (m && m[1]) {
            const candidate = m[1].trim();
            if (!/^(?:merchant|supporting\s*merchant|acquirer|payment|products?|status|amount|records?|transactions?|商户|商家|收款方|当前状态|商品|支付方式|你|您|我|TA|自己)$/i.test(candidate) && !/(?:付款|支付|收款)\s*[\d¥￥$]/i.test(candidate)) {
                merchant = candidate;
                break;
            }
        }
    }
    if (!merchant) {
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (let i = 0; i < lines.length - 1; i++) {
            if (/^(?:商户全称|商户名称|商家名称|收款方全称|收款方|交易对象|merchant(?:\s*name)?|payee|supporting\s*merchant)[:：]?$/i.test(lines[i])) {
                let next = lines[i + 1];
                if (/^(?:merchant|supporting\s*merchant|acquirer|payment|products?|status|amount|records?|transactions?|商户|商家|收款方|当前状态|商品|支付方式)[:：]?$/i.test(next)) {
                    next = lines[i + 2] || '';
                }
                if (next && next.length >= 2 && !/^(?:merchant|supporting\s*merchant|acquirer|payment|products?|status|amount|records?|transactions?|商户|商家|收款方|当前状态|商品|支付方式)[:：]?$/i.test(next)) {
                    merchant = next;
                    break;
                }
            }
        }
    }
    merchant = merchant.replace(/\s+(?:SGD|MYR|CNY|USD|S\$|RM)\s*[\d,.]+.*$/i, '').slice(0, 100);
    if (!merchant) warnings.push('交易对象未识别');
    const explicitDate = parseDate(text, options.date_format);
    const fallbackDate = validDate(options.fallback_date) ? options.fallback_date : null;
    if (!explicitDate && !fallbackDate) warnings.push('未识别交易日期，暂用今天');
    const external = text.match(/(?:transaction\s*(?:order\s*)?(?:id|no\.?|number)|merchant\s*(?:order\s*)?(?:id|no\.?|number)|reference(?:\s*(?:no\.?|number))?|\bref(?:\.|\b)|交易[单流]水号|商户单号|交易单号|转账单号|订单号)\s*[:#：]?\s*([A-Z0-9][A-Z0-9_-]{4,70})/i);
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
            : /收益发放|理财收益|现金分红/i.test(product_desc + merchant) ? 'income'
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
        if (flow === 'transfer' && (!options.account_id || !options.transfer_account_id)) {
            warnings.push('转账或不计收支流水，需核对转入/转出账户');
        }

        const deconstructed = deconstructTransaction({
            merchant,
            product_desc,
            note: rawNote,
            flow,
            rawCategory: get('category')
        });
        merchant = deconstructed.merchant;
        const cleanProductDesc = deconstructed.product_desc;
        const category = deconstructed.category;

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
            payment_method, order_status, product_desc: cleanProductDesc, discount_info,
            source: 'statement', source_app: defaultSourceApp, note: rawNote,
            channel_tag: deconstructed.channel_tag,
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
  "flow": "收支类型，仅限：expense（支出）/ income（收入）/ transfer（转账）/ refund（退款）。重要规则：微信/支付宝/银行中带负号如'-280.00'、或者页面含有'收款方'、'二维码收款'、'已入账'、'申请退款'字样但属于消费扣款的，收支类型必须是 expense（支出），切勿识别为 income 或 refund！",
  "note": "简要备注或商品说明，可为空字符串",
  "is_transaction": true/false（是否属于真实有效的记账交易，若是银行余额通知、还款提醒、验证码等请填 false）
}
注意：只输出合法的 JSON 对象，不要输出任何额外的解释或 Markdown 标记。`;

        const { apiKey, baseUrl, model } = getDeepSeekConfig();
        if (!apiKey) {
            return reject(new Error('DEEPSEEK_API_KEY is not configured'));
        }

        const payload = JSON.stringify({
            model,
            messages: [
                { role: 'system', content: prompt },
                { role: 'user', content: text }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.1,
            ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
        });

        const targetUrl = new URL(baseUrl.replace(/\/+$/, '') + '/chat/completions');
        const req = https.request({
            hostname: targetUrl.hostname,
            port: targetUrl.port || 443,
            path: targetUrl.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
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

async function enrichTransactionsBatchAI(rows) {
    const isTest = process.execArgv.includes('--test') || process.argv.some(a => a.includes('.test.') || a.includes('\\test') || a.includes('/test'));
    if (isTest || process.env.ATOM_DB_PATH === ':memory:' || !Array.isArray(rows) || !rows.length) {
        return rows;
    }

    const candidates = [];
    rows.forEach((r, idx) => {
        const needsHelp = !r.category || r.category === '未分类'
            || /\*{2,}/.test(r.merchant || '')
            || /\*{2,}/.test(r.product_desc || '')
            || (r.product_desc && r.product_desc.length > 16)
            || /有限公司|分公司|商贸|科技|抖音|小红书/.test(r.merchant || '');
        if (needsHelp && (r.merchant || r.product_desc)) {
            candidates.push({
                i: idx,
                m: String(r.merchant || '').slice(0, 60),
                p: String(r.product_desc || '').slice(0, 100),
                c: String(r.category || ''),
                f: String(r.flow || 'expense')
            });
        }
    });

    if (!candidates.length) return rows;

    const systemPrompt = `你是一个顶级个人记账账单语义拆解与归类专家。
用户会提供一批微信/支付宝账单条目 items，每项包含：{ i, m (当前商户/标题), p (商品说明/备注), c (当前分类), f (收支方向: expense/income/refund/transfer) }。
请结合 m 和 p 深度分析这笔交易到底买了什么商品或服务，输出严格 JSON 格式：
{
  "items": [
    {
      "i": 对应输入的 i,
      "merchant": "直观简短的主标题（6~16字）：如果是电商长标题、脱敏卖家（含**）、公司名或平台单，提炼出【品牌+核心商品名】或【真实店名】（例如'黑田矢卫帆布月牙包'、'质润去屑洗发水'、'撸猫桌游Switch套餐'、'小米米家按摩眼罩'）；如果是正常餐饮/交通/转账则保持干净名称",
      "product_desc": "精炼副标题（保留具体款式规格、门店分店、平台或卖家备注，去除无意义数字单号）",
      "category": "精准分类，仅限：吃饭 / 交通 / 日用 / 购物 / 住宿 / 娱乐 / 房租 / 看病 / 学习 / 理财 / 账户转账 / 退款 / 其他收入"
    }
  ]
}
只输出合法 JSON，不要任何多余文字。`;

    const BATCH_SIZE = 35;
    for (let start = 0; start < candidates.length; start += BATCH_SIZE) {
        const chunk = candidates.slice(start, start + BATCH_SIZE);
        try {
            const aiRes = await callDeepSeekBill(JSON.stringify({ items: chunk }), { systemPrompt, maxTokens: 3000 });
            if (aiRes && Array.isArray(aiRes.items)) {
                for (const item of aiRes.items) {
                    const target = rows[item.i];
                    if (!target) continue;
                    if (typeof item.merchant === 'string' && item.merchant.trim()) {
                        target.merchant = item.merchant.trim().slice(0, 100);
                    }
                    if (typeof item.product_desc === 'string' && item.product_desc.trim()) {
                        target.product_desc = item.product_desc.trim().slice(0, 200);
                    }
                    if (typeof item.category === 'string' && item.category.trim()) {
                        target.category = item.category.trim().slice(0, 60);
                    }
                }
            }
        } catch (err) {
            console.warn('[finance-parser] Batch AI enrichment fallback to rule engine:', err.message);
        }
    }
    return rows;
}

function mergeBillInterpretation(base, ai, options = {}) {
    if (!ai || typeof ai !== 'object' || ai.is_transaction === false) return base;
    const cur = base.currency || currencyCode(ai.currency) || currencyCode(options.currency) || (/[\u4e00-\u9fa5]/.test(base.raw_text) ? 'CNY' : null);
    let validAmt = false;
    try { validAmt = Boolean(cur && toMinor(String(ai.amount), cur) > 0); } catch { /* Keep the draft. */ }
    const merchant = String(base.merchant || (typeof ai.merchant === 'string' ? ai.merchant : '')).slice(0, 100);
    const flow = base.flow;
    const category = typeof ai.category === 'string' && ai.category.trim() ? ai.category.trim().slice(0, 60) : base.category || guessCategory(merchant, flow);
    const warnings = base.warnings.filter(warning => {
        if (warning === '交易对象未识别' && merchant) return false;
        if (warning === '没有识别到交易金额' && (base.amount || validAmt)) return false;
        if (warning === '币种不明确，请选择' && cur) return false;
        return true;
    });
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
    let buf;
    if (Buffer.isBuffer(buffer)) {
        buf = buffer;
    } else if (typeof buffer === 'string') {
        const clean = buffer.replace(/^data:.*?;base64,/, '').trim();
        buf = /^[A-Za-z0-9+/=]+$/.test(clean) && clean.length % 4 === 0 && (clean.startsWith('UEsDB') || clean.startsWith('0M8R4'))
            ? Buffer.from(clean, 'base64')
            : Buffer.from(buffer, 'binary');
    } else {
        buf = Buffer.from(buffer);
    }
    const isZipOrXlsx = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
    const isOldXls = buf.length > 4 && buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0;
    if (isZipOrXlsx || isOldXls) {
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

module.exports = { CURRENCIES, DEFAULT_RATES, convertAmount, currencyCode, dollarCurrency, hasBareDollar, toMinor, today, validDate, parseDate, parseBillText, parseBillTextSmart, mergeBillInterpretation, callDeepSeekBill, enrichTransactionsBatchAI, parseCSV, guessMapping, csvCandidates, parseStatementBuffer, normalizeBillCategory, hash, merchantKey, guessCategory, guessCategorySmart, deconstructTransaction };
