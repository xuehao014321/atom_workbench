const { createHash } = require('node:crypto');
const http = require('http');
const https = require('https');
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 16 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 16 });

const getDeepSeekConfig = () => ({ apiKey: String(process.env.DEEPSEEK_API_KEY || '').trim(), baseUrl: String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim(), model: String(process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim() });
const CURRENCIES = { SGD: 2, MYR: 2, CNY: 2, USD: 2, EUR: 2, GBP: 2, HKD: 2, AUD: 2, JPY: 0 };
const DEFAULT_RATES = { CNY: 1.0, SGD: 5.35, MYR: 1.62, USD: 7.20, EUR: 7.80, GBP: 9.35, HKD: 0.92, JPY: 0.048, AUD: 4.70 };
const hash = v => createHash('sha256').update(String(v)).digest('hex');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const merchantKey = v => String(v || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const isTestEnv = () => process.execArgv.includes('--test') || process.argv.some(a => a.includes('.test.') || a.includes('\\test') || a.includes('/test')) || process.env.ATOM_DB_PATH === ':memory:';

function currencyCode(value) {
  const raw = String(value || '').trim().toUpperCase();
  return ({ RMB: 'CNY', '人民币': 'CNY', '元': 'CNY', '¥': 'CNY', '￥': 'CNY', RM: 'MYR', 'S$': 'SGD', 'US$': 'USD', 'HK$': 'HKD', '新币': 'SGD', '新加坡元': 'SGD', '马币': 'MYR', '马来西亚令吉': 'MYR' })[raw] || (Object.hasOwn(CURRENCIES, raw) ? raw : null);
}

const USD_MERCHANTS = /openai|chatgpt|anthropic|claude|midjourney|cursor|github|copilot|perplexity|notion|figma|vercel|replit|poe\.com|\bpoe\b|google\s*cloud|\bgcp\b|\baws\b|amazon web services|digitalocean|heroku|cloudflare|netlify|railway|render\.com|stripe|patreon|steam|itch\.io|jetbrains|grammarly|deepl|elevenlabs|runway|suno|x\.ai|\bgrok\b|gemini advanced|google one/i;
const dollarCurrency = text => (/US\$|\bUSD\b/i.test(String(text || '')) || USD_MERCHANTS.test(String(text || ''))) ? 'USD' : (currencyCode(process.env.FINANCE_DOLLAR_DEFAULT) || 'SGD');
const hasBareDollar = text => /(?<![A-Z])\$/i.test(String(text || '').replace(/(?:US|S|HK|A|NZ)\$/gi, ''));

function toMinor(value, currency = 'CNY', signed = false) {
  const places = CURRENCIES[currency];
  if (places === undefined) throw new Error('不支持的币种');
  let raw = String(value ?? '').trim().replace(/,/g, '');
  if (typeof value === 'number' && Number.isFinite(value)) raw = value.toFixed(places + 4).replace(/0+$/, '').replace(/\.$/, '');
  if (!new RegExp(`^${signed ? '-?' : ''}\\d+(?:\\.\\d{1,${Math.max(1, places)}})?$`).test(raw)) throw new Error('金额格式或小数位数不正确');
  const negative = raw.startsWith('-'), [whole, fraction = ''] = raw.replace(/^-/, '').split('.');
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
  let m = raw.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/), parts;
  if (m) parts = [m[1], m[2], m[3]];
  else if ((m = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/))) parts = [m[3], format === 'MDY' ? m[1] : m[2], format === 'MDY' ? m[2] : m[1]];
  else if ((m = raw.match(/\b(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ ,/-]+(20\d{2})\b/i))) parts = [m[3], String(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase()) + 1), m[1]];
  if (!parts) return null;
  const res = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  return validDate(res) ? res : null;
}

const SMART_CATEGORY_RULES = [
  [/撸猫|撸狗|猫咖|狗咖|桌游|剧本杀|密室|ktv|电玩|网吧|网咖|游戏厅|游乐场|游乐园|迪士尼|环球影城|欢乐谷|电影|影院|影城|万达影城|百老汇|大地影院|淘票票|猫眼|大麦|演出|话剧|音乐会|演唱会|门票|景区|公园|动物园|水族馆|滑雪|温泉|汤泉|洗浴|足浴|spa|台球|羽毛球|网球|球馆|健身|铁馆|私教|瑜伽|普拉提|拳击|游泳|netflix|spotify|cinema|theater|steam|playstation|nintendo|switch|epic|bilibili|网易|腾讯游戏|米哈游|原神|崩坏|王者荣耀|和平精英|b站|哔哩哔哩|爱奇艺|腾讯视频|优酷|芒果tv|apple\s*music|app\s*store/, '娱乐'],
  [/hotel|inn|hostel|resort|motel|airbnb|booking|agoda|酒店|宾馆|旅馆|民宿|客栈|度假村|亚朵|全季|汉庭|如家|锦江之星|希尔顿|万豪|洲际|喜来登|凯悦|香格里拉|威斯汀|桔子酒店|维也纳酒店|宜必思|青年旅舍|钟点房|房费|宿费|押金|预授权/, '住宿'],
  [/mcdonald|kfc|starbucks|burger\s*king|pizza|subway|food|cafe|coffee|restaurant|diner|bistro|dining|tea|bakery|麦当劳|肯德基|汉堡王|必胜客|赛百味|星巴克|瑞幸|库迪|喜茶|奈雪|茶百道|霸王茶姬|古茗|蜜雪冰城|一点点|coco都可|爷爷不泡茶|沪上阿姨|书亦烧仙草|益禾堂|茶颜悦色|7分甜|泡茶|茶饮|果茶|柠檬茶|餐饮|餐厅|饭店|面馆|小吃|快餐|火锅|米线|麻辣烫|烧烤|烤肉|烤鸭|串串|料理|日料|寿司|拉面|居酒屋|泰餐|西餐|牛排|披萨|意面|烘焙|面包|蛋糕|甜品|甜点|奶茶|咖啡|点心|早茶|酒楼|茶餐厅|大排档|食堂|盒饭|外卖|美团外卖|饿了么|堂食|点餐|肉蟹煲|煲仔饭|沙县|兰州拉面|黄焖鸡|老盛昌|大娘水饺|海底捞|呷哺|西贝|太二|老乡鸡|大米先生|真功夫|永和大王|春桃奶奶|烤鱼|水饺|馄饨|盖浇饭|生煎|锅贴|炸鸡|排条|酸菜鱼|小馆|百岁山|矿泉水|饮料|售卖机|智能货柜/, '吃饭'],
  [/simplygo|transit|mrt|bus|taxi|gojek|grab|flight|airline|subway|railway|train|metro|交通|出行|地铁|公交|打车|出租车|网约车|高德|滴滴|滴滴出行|花小猪|t3出行|曹操出行|享道出行|哈啰|美团单车|青桔|单车|骑行|铁路|12306|火车|高铁|动车|机票|机场|航空|东航|南航|国航|春秋航空|吉祥航空|海航|加油|中石化|中石油|壳牌|加油站|停车|停车场|泊车|高速|etc|过路费|过桥费|乘车码|交通卡|公交卡|岭南通|深圳通|天府通|一卡通/, '交通'],
  [/fairprice|ntuc|cold storage|sheng siong|giant|supermarket|grocery|mart|convenience|watsons|guardian|超市|便利|便利店|全家|family\s*mart|罗森|lawson|7-eleven|711|喜士多|美宜佳|好特卖|hot\s*maxx|良品铺子|屈臣氏|万宁|盒马|盒马鲜生|大润发|沃尔玛|家乐福|永辉|永旺|山姆|costco|开市客|买菜|生鲜|菜场|农贸|果蔬|水果|叮咚买菜|朴朴|日用品|杂货|百货|纸巾|抽纸|卷纸|洗衣液|洗衣凝珠|洗洁精|洗发水|沐浴露|牙膏|牙刷|毛巾|肥皂|垃圾袋|保鲜膜|湿巾|卫生巾|洗手液|洁厕灵|消毒液|发泥|发胶|定型喷雾|素颜霜|眉笔|台灯|护眼灯|小夜灯|宿舍灯|肌酸|蛋白粉|维生素|美发|理发|剪发|洗剪吹/, '日用'],
  [/taobao|tmall|jd\.com|jd|pinduoduo|amazon|shopee|lazada|uniqlo|zara|h&m|nike|adidas|apple|淘宝|天猫|京东|拼多多|唯品会|得物|闲鱼|微店|小红书|抖音电商|抖音商城|商场|百货大楼|奥特莱斯|购物中心|专柜|服饰|服装|男装|女装|童装|内衣|睡衣|外套|大衣|羽绒服|裤子|牛仔裤|西裤|休闲裤|t恤|衬衫|卫衣|毛衣|裙子|鞋|运动鞋|皮鞋|帆布鞋|靴子|拖鞋|包包|箱包|双肩包|月牙包|帆布包|流浪包|饺子包|钱包|皮带|腰带|首饰|珠宝|黄金|银饰|手表|眼镜|眼罩|按摩眼罩|按摩仪|美妆|化妆品|护肤品|口红|面膜|防晒|数码|电子|手机|iphone|华为|小米|米家|oppo|vivo|荣耀|ipad|平板|电脑|笔记本|macbook|thinkpad|键盘|鼠标|显卡|显示器|耳机|airpods|充电宝|数据线/, '购物'],
  [/rent|rental|landlord|housing|utilities|water\s*bill|electric\s*bill|gas\s*bill|房租|租房|自如|相寓|链家|中介费|物业|物业费|水费|电费|燃气|燃气费|供暖|供暖费|国家电网|南方电网|宽带|电信|联通|移动|话费|话费充值/, '房租'],
  [/hospital|clinic|pharmacy|medical|doctor|dentist|healthcare|医院|门诊|诊所|卫生院|急诊|药房|药店|大药房|国大药房|益丰|老百姓大药房|海王星辰|同仁堂|叮当快药|医保|挂号|体检|化验|看病|医疗|买药|药品|牙科|口腔|眼科|心理/, '看病'],
  [/tuition|course|book|training|exam|exam\s*fee|学费|培训|课程|考研|雅思|托福|gre|四六级|驾校|考驾照|书店|图书|新华书店|教材|课本|考试|报名费/, '学习'],
  [/wealth|fund|stock|interest|dividend|invest|investment|理财|基金|股票|证券|收益|利息|分红|余额宝|零钱通|薪金宝|理财通/, '理财']
];

function guessCategorySmart(options = {}) {
  const merchant = typeof options === 'string' ? options : options.merchant || '';
  const flow = typeof options === 'string' ? 'expense' : options.flow || 'expense';
  const product_desc = typeof options === 'object' ? options.product_desc || '' : '';
  const note = typeof options === 'object' ? options.note || '' : '';
  if (flow === 'transfer') return '账户转账';
  if (flow === 'refund') return '退款';
  const text = `${merchant} ${product_desc} ${note}`.normalize('NFKC').toLowerCase();
  if (/微信转账|转账备注|好友转账|收到转账|转账支出|转账给|发给|红包提现|微信红包|支付宝红包|群收款|转账收款|朋友转账/.test(text)) return flow === 'income' ? '转账红包' : '账户转账';
  if (flow === 'income') {
    if (/红包|转账|群收款|收款/.test(text)) return '转账红包';
    if (/salary|payroll|工资|薪水|劳务|奖金/.test(text)) return '工资';
    if (/wealth|fund|stock|interest|dividend|invest|收益|利息|分红|基金|理财|余额宝|零钱通|薪金宝|理财通/.test(text)) return '理财';
    return '其他收入';
  }
  return SMART_CATEGORY_RULES.find(([re]) => re.test(text))?.[1] || '未分类';
}
const guessCategory = (merchant, flow = 'expense') => guessCategorySmart({ merchant, flow });

function summarizeProductTitle(rawTitle) {
  let t = String(rawTitle || '').trim();
  const isRefund = /^退款[-_：:]|\(退款\)$/.test(t);
  t = t.replace(/^退款[-_：:\s]*/, '').replace(/\s*\(退款\)$/, '').replace(/【[^】]*】/g, '').replace(/\[[^\]]*\]/g, '').trim();
  const multiMatch = t.match(/\s*(等多件)$/), multiSuffix = multiMatch ? ' 等多件' : '';
  if (multiMatch) t = t.slice(0, multiMatch.index).trim();
  const parts = t.split(/[，,；;！!。]/).map(s => s.trim()).filter(Boolean);
  if (parts.length > 1 && parts[0].length >= 4) t = parts[0];
  t = t.replace(/(?:复古通勤.*|潮流小众.*|学生寝室.*|可上飞机.*|眼部按摩仪器.*|睡眠舒缓.*|脂溢性头皮.*|全新官方正品.*|全新未拆封.*|清仓包邮.*|旗舰店货源.*|假一赔十.*|官方正品.*|顺丰包邮.*|现货速发.*|送礼长辈.*|通勤休闲.*)$/i, '').replace(/(?:官方)?正品$/, '').trim();
  if (t.length > 22) t = t.slice(0, 22).trim();
  return t + multiSuffix + (isRefund ? ' (退款)' : '');
}

const BILL_CAT_RULES = [
  [/餐饮|美食|外卖|小吃|咖啡|茶饮|快餐/, '吃饭'], [/交通|出行|打车|公交|地铁|加油|停车|机票|火车|高德|滴滴/, '交通'],
  [/日用|百货|超市|便利|买菜|果蔬|家居|家装|美容|美发/, '日用'], [/酒店|旅游|住宿|民宿/, '住宿'],
  [/娱乐|休闲|电影|游戏|演出|文化|运动|健身/, '娱乐'], [/数码|电器|服饰|装扮|鞋包|美妆|购物/, '购物'],
  [/房租|物业|水电|燃气/, '房租'], [/看病|医疗|药|门诊|医院|健康/, '看病'],
  [/投资|理财|基金|股票|收益/, '理财'], [/转账|红包|存取|提现|充值|亲友/, '账户转账'], [/退款/, '退款']
];
const normalizeBillCategory = rawCategory => { const raw = String(rawCategory || '').trim(); return raw ? (BILL_CAT_RULES.find(([re]) => re.test(raw))?.[1] || '') : ''; };

function deconstructTransaction({ merchant = '', product_desc = '', note = '', flow = 'expense', rawCategory = '' }) {
  let rawM = String(merchant || '').trim(), rawP = String(product_desc || '').trim(), cleanNote = String(note || '').trim();
  if (rawP === '/') rawP = '';
  if (rawM === '/' || rawM === '-') rawM = '';
  let cleanMerchant = rawM, cleanProduct = rawP, channelTag = '';
  const isMaskedSeller = /\*{2,}/.test(rawM);
  const isAggregator = /^(美团平台商户|美团|大众点评|北京三快在线科技有限公司|美团外卖|美团买菜|美团优选|美团单车|收钱吧|拉卡拉|富友支付|银联商户|微信支付商户|扫码微客|盛付通|快钱|商户|特约商户|扫码支付|条码支付|个人收款码|抖音生活服务商家|抖音电商商家)$/i.test(rawM) || !rawM;
  const mtMatch = rawP.match(/^(.*?)\s*[-_]\s*(大众点评(?:App)?|美团(?:外卖|买菜|优选|单车|App)?|外卖订单|团购券?|团购套餐)(?:[-_].*?)?$/i);
  if (mtMatch && isAggregator) { cleanMerchant = mtMatch[1].trim(); channelTag = mtMatch[2].trim(); cleanProduct = `${channelTag}消费`; }
  else if (/^抖音生活服务商家$/.test(rawM) && rawP) { cleanMerchant = `抖音团购 · ${/撸猫|撸狗/.test(rawP) && /桌游|switch/i.test(rawP) ? '撸猫撸狗桌游Switch套餐' : summarizeProductTitle(rawP)}`; cleanProduct = rawP; channelTag = '抖音团购'; }
  else if (/^抖音电商商家$/.test(rawM)) { cleanMerchant = '抖音商城购物'; cleanProduct = rawP === '抖音电商-订单编号' ? '抖音商城订单' : rawP; channelTag = '抖音电商'; }
  else if (/^小红书$/.test(rawM) && /小红书订单/.test(rawP)) { cleanMerchant = '小红书商城购物'; cleanProduct = rawP; channelTag = '小红书'; }
  else if (/旅行社|旅游|携程|飞猪|去哪儿|同程/.test(rawM) && /酒店|宾馆|客栈|民宿/.test(rawP)) { cleanMerchant = rawP; cleanProduct = `酒店预订 (${rawM})`; }
  else if (/智能货柜消费_([^_]+)_/.test(rawP)) { const itemName = rawP.match(/智能货柜消费_([^_]+)_/)?.[1]?.trim() || ''; if (itemName && !cleanMerchant.includes(itemName)) cleanMerchant = `${cleanMerchant} · ${itemName}`; cleanProduct = `智能货柜自助消费 (${itemName})`; }
  else if (isMaskedSeller && rawP && rawP !== '商品') { cleanMerchant = summarizeProductTitle(rawP); cleanProduct = `${rawP.replace(/^退款[-_：:\s]*/, '').replace(/【[^】]*】/g, '').trim()} (商户: ${rawM})`; }
  else if (isMaskedSeller && rawP === '商品') { cleanMerchant = `闲鱼/淘宝交易 (${rawM})`; cleanProduct = flow === 'income' ? '二手闲置/商品收款' : '商品消费'; }
  else if (/有限公司|分公司|商贸|科技/.test(rawM) && rawP && rawP.length >= 2 && rawP.length <= 24 && !/^\d+$/.test(rawP) && !/订单|商品|条码|收款|提现|转入|转出/.test(rawP)) { cleanMerchant = `${rawP} (${rawM.replace(/(?:有限责任|股份有限|有限)公司.*$/, '')})`; cleanProduct = `${rawM} · ${rawP}`; }
  else if (isAggregator && rawP) {
    const pParts = rawP.split(/[-_]/);
    if (pParts.length > 1 && !/^\d+$/.test(pParts[0]) && !/^转账备注/.test(rawP)) {
      cleanMerchant = pParts[0].trim();
      cleanProduct = pParts.slice(1).join(' - ').replace(/\b(?:\d{10,}|[a-f0-9]{16,})\b/gi, '').replace(/[-_\s]+$/, '').trim() || `${cleanMerchant}消费`;
    } else if (!/^\d+$/.test(rawP)) { cleanMerchant = rawP.replace(/\b(?:\d{10,}|[a-f0-9]{16,})\b/gi, '').trim() || rawP; cleanProduct = ''; }
    if (rawM && rawM !== cleanMerchant) channelTag = rawM;
  }

  if (/^KFC_PRE_/i.test(cleanProduct)) cleanProduct = '肯德基点餐';
  else if (/^McDonalds_/i.test(cleanProduct)) cleanProduct = '麦当劳点餐';
  else if (/^luckin/i.test(cleanProduct)) cleanProduct = '瑞幸咖啡点餐';
  else cleanProduct = cleanProduct.replace(/[-_]?(?:WX\d{10,}|\b\d{12,}\b|[a-f0-9]{20,})/gi, '').replace(/^[ -]+|[ -]+$/g, '').trim();

  const hotelFreezeMatch = cleanProduct.match(/^(\d{2,4})[号房_].*?(?:冻结|押金|预授权)/);
  if (hotelFreezeMatch) cleanProduct = `${hotelFreezeMatch[1]}房 (预授权押金)`;
  const transitMatch = cleanProduct.match(/^([^\d\s\-_—–]{2,10})\s*[-—–~至到]\s*([^\d\s\-_—–]{2,10})$/);
  if (transitMatch && /地铁|站|火车站|机场|路/.test(cleanProduct)) cleanProduct = `${transitMatch[1]} ➔ ${transitMatch[2]}`;
  if (!isMaskedSeller) cleanProduct = cleanProduct.startsWith('退款-') ? cleanProduct.replace(/^退款-/, '').replace(/【.*?】/g, '').trim() + ' (退款)' : cleanProduct.replace(/【(?:官旗直发|百亿补贴|品牌正品|顺丰包邮|现货速发|官方正品|新品首发|假一赔十)】/g, '').trim();
  if (/收益发放|利息发放|分红/.test(cleanProduct) || /薪金宝|余额宝|理财通/.test(cleanMerchant)) { if (/余额宝/.test(cleanProduct) && !/余额宝/.test(cleanMerchant)) cleanMerchant = `余额宝 (${cleanMerchant})`; if (/收益发放/.test(cleanProduct)) cleanProduct = '收益发放'; }
  if (/^转账备注[:：]/.test(cleanMerchant)) cleanMerchant = flow === 'refund' ? '微信转账退回' : '微信好友转账';
  if (/^转账备注[:：]/.test(cleanProduct)) cleanProduct = cleanProduct.replace(/^转账备注[:：]/, '').trim() || '微信转账';
  if (/^收款方备注[:：]二维码收款$/.test(cleanProduct)) cleanProduct = '线下扫码付款';
  cleanMerchant = cleanMerchant.replace(/\s+/g, ' ').trim();

  let category = guessCategorySmart({ merchant: cleanMerchant, product_desc: cleanProduct, note: cleanNote, flow });
  if (!category || category === '未分类') {
    const normalizedRaw = normalizeBillCategory(rawCategory);
    if (normalizedRaw && !/^(商户消费|二维码收款|其他|收入|支出|商品)$/.test(normalizedRaw)) category = normalizedRaw;
  }
  return { merchant: cleanMerchant || rawM || '', product_desc: cleanProduct, note: cleanNote, category: category || '未分类', channel_tag: channelTag };
}

function splitGluedDiscountToken(numStr) {
  const s = String(numStr || '').replace(/,/g, '').trim();
  if (!s) return { amount: null, discount: '', ambiguous: false };
  if (/^[1-9](?:\.\d)?$/.test(s)) return { amount: null, discount: `${s}折`, ambiguous: false };
  const dec = s.match(/^(\d+)([1-9]\.\d)$/);
  if (dec && Number(dec[1]) > 0) {
    return { amount: dec[1], discount: `${dec[2]}折`, ambiguous: Number(dec[1]) < 10 };
  }
  const intD = s.match(/^(\d+(?:\.\d)?)([1-9])$/);
  if (intD && Number(intD[1]) > 0) {
    return { amount: intD[1], discount: `${intD[2]}折`, ambiguous: true };
  }
  return { amount: null, discount: `${s}折`, ambiguous: true };
}

function parseBillText(rawText, options = {}) {
  const text = String(rawText || '').normalize('NFKC').trim().slice(0, 20000), warnings = [];
  const instRules = [[/\bDBS\b|\bPOSB\b/i, 'DBS/POSB'], [/\bOCBC\b/i, 'OCBC'], [/\bUOB\b/i, 'UOB'], [/touch\s*'?n\s*go|\bTNG\b/i, 'TNG'], [/支付宝|alipay/i, '支付宝'], [/微信支付|财付通|wechat\s*pay/i, '微信支付']];
  const institution = instRules.find(([re]) => re.test(text))?.[1] || '';
  const failed = /declined|unsuccessful|(?:transaction|payment) failed|交易失败|支付失败|已撤销|已取消/i.test(text);
  const flowText = text
    .replace(/(?:申请|我要|支持[^\n]*|不可|不予|无法)退款|退款\s*[\/／]\s*售后|退款(?:政策|规则|说明)|refund\s*policy|non[ -]?refundable/gi, '')
    .replace(/对方已收(?:款|钱)|已收(?:款|钱)|收款(?:方|人|商户|机构|账户|码|备注|通道|银行|店员|终端|单|时间)|二维码收款|扫二维码付款|赞赏码|发起(?:群)?收款|群收款|商家收款|商户收款|个人收款|收钱码/g, '')
    .replace(/(?:已|待|未|支出|消费|扣款|交易)入账|入账(?:日期|时间|金额|币种|状态|账户)/g, '').replace(/(?:申请|不可|无法|禁止)提现/g, '');
  const hasNeg = /(?:^|[\n\s:])[-−]\s*(?:(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*)?\d+(?:,\d{3})*(?:\.\d{1,2})?(?=\s|$|元|新币|马币|人民币|[A-Z])|(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*[-−]\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/i.test(text);
  const hasPos = /(?:^|[\n\s:])\+\s*(?:(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*)?\d+(?:,\d{3})*(?:\.\d{1,2})?(?=\s|$|元|新币|马币|人民币|[A-Z])|(?:SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|[¥￥$])\s*\+\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/i.test(text);
  const isRefund = /fully\s+refunded|refund\s+(?:successful|completed|issued|records|amount)|refunded\s*[·:：]?|\breversal\b|退款成功|已(?:全额)?退款|退款到账|退回(?:至|原支付|银行卡|零钱|账户)|退款(?:详情|金额|记录)|完成退款|^退款$/im.test(flowText)
    || (!hasNeg && /\brefund\b|退款|退回/i.test(flowText) && !/支付成功|付款成功|消费成功|扣款成功|交易成功|\bpayment\s+(?:successful|completed)/i.test(flowText));
  const isExplicitExp = /支付成功|付款成功|消费成功|扣款成功|已支付|已付款|已扣款|你有一笔.{0,30}支出|\b(?:you(?:'ve| have)?\s+paid|you\s+spent|was\s+debited|has been charged|payment\s+(?:successful|completed))\b/i.test(flowText);
  let flow = isRefund ? 'refund' : (hasNeg || isExplicitExp) ? 'expense' : (hasPos || /\b(?:credited|received|salary|payroll)\b|收到|收款|工资|入账|转入/i.test(flowText)) ? 'income' : 'expense';
  if (flow !== 'refund' && /top[ -]?up|reload|cash withdrawal|还款|充值|提现|取现|own accounts?|本人账户/i.test(flowText)) { flow = 'transfer'; warnings.push('请确认转出和转入账户'); }

  const amountScanText = text
    .replace(/((?:[¥￥]|CNY|RMB)\s*)(\d+\.\d)([1-9]\.\d)折/gi, '$1$2 $3折')
    .replace(/满\s*\d+(?:\.\d+)?\s*(?:元)?\s*减\s*\d+(?:\.\d+)?\s*(?:元)?/g, ' ');
  const amounts = [], re = /(?:(SGD|S\$|MYR|RM|CNY|RMB|USD|US\$|HKD|HK\$|AUD|EUR|GBP|JPY|人民币|新加坡元|新币|马币|[¥￥$])\s*[-−+]?\s*([\d,]+(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])[-−+]?\s*([\d,]+(?:\.\d{1,2})?)\s*(SGD|MYR|CNY|RMB|USD|HKD|AUD|EUR|GBP|JPY|元|新币|马币))/gi;
  const badAmtRe = /balance|available|limit|余额|可用额度|积分|里程|淘金币|京豆|成长值|已优惠|优惠|立减|满减|抵扣|减免|原价|省了|已省|立省|共省|补贴|津贴|划线价|票面价|总价|返现|红包抵扣|积分抵扣|discount|saved|coupon|voucher|取茶码|取餐码|取杯码|取餐号|取茶号|取件码|提货码|排号|排队号|核销码|取票码|券码|预订号|预定号|单号|桌号|前方|前面|还有|共\s*\d+\s*杯/i;
  const isZeroPay = /(?:(?:实付|实付款|实际支付|合计实付|实付金额|支付金额|已支付|付款金额|应付金额|需付)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*0+(?:\.0{1,2})?(?=\s|$|元|块|[^\d.])|(?:团购抵扣|券抵扣|优惠券抵扣|免单|0元购|全额抵扣|积分全额抵扣)[\s\S]{0,24}(?:[¥￥]\s*0+(?:\.0{1,2})?|0+(?:\.0{1,2})?\s*元))/i.test(text)
    && !/(?:实付|实付款|实际支付|已支付|支付金额|扣款金额|已扣款)[：:\s]*(?:[¥￥]|CNY|RMB|RM|MYR|SGD|S\$|\$)?\s*(?!0+(?:\.0{1,2})?(?:\s|$|元|块|[^\d.]))\d+(?:,\d{3})*(?:\.\d{1,2})?(?![\d.折%积分里程])/i.test(text);
  const sanitizedForBareAmt = amountScanText
    .replace(/(?:^|\n)\s*[A-Za-z]?\d{2,6}(?:-\d{1,3})?\s*\n+\s*(?:取茶码|取餐码|取杯码|取餐号|取茶号|取件码|提货码|取货码|排号|排队号|等位号|核销码|取票码|券码|预订号|预定号)(?=\s|$|[：:，,。])[^\n]*/g, '\n')
    .replace(/[^\n]*(?:取茶码|取餐码|取杯码|取餐号|取茶号|取件码|提货码|取货码|排号|排队号|等位号|核销码|取票码|券码|预订号|预定号|航班号|车次|检票口|登机口|桌号|座位|车厢|站台|候车室|货架|格口|号厅|12306|电子客票)[^\n]*/gi, '');
  const fallbackOcrCur = currencyCode(options.currency) || (['ocr', 'shortcut'].includes(options.source) && /[\u4e00-\u9fa5]/.test(text) && !/(?:SGD|MYR|USD|EUR|GBP|AUD|JPY|RM|S\$)\b/i.test(text) ? 'CNY' : null);
  const pushAmount = (rawAmt, cur, score) => {
    if (!rawAmt) return;
    amounts.push({ amount: String(rawAmt).replace(/,/g, ''), currency: cur || null, score });
  };
  for (const m of amountScanText.matchAll(re)) {
    const prefix = amountScanText.slice(Math.max(0, m.index - 45), m.index), token = m[1] || m[4];
    let literal = m[2] || m[3];
    const suffix = !m[4] ? amountScanText.slice(m.index + m[0].length, m.index + m[0].length + 6) : '';
    if (suffix && /^折/.test(suffix)) {
      const split = splitGluedDiscountToken(literal);
      if (!split.amount) continue;
      literal = split.amount;
      if (split.ambiguous && !warnings.includes('检测到金额与折扣粘连，请核对实付')) warnings.push('检测到金额与折扣粘连，请核对实付');
    } else if (suffix && /^(?:%|积分|里程|公里|km|期|倍|张|件|人|天|小时|分钟)/i.test(suffix)) {
      continue;
    }
    if (literal.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(literal) && !warnings.includes('金额数字分组不明确，请核对')) warnings.push('金额数字分组不明确，请核对');
    const recentPrefix = prefix.slice(-28);
    const sepMatch = recentPrefix.match(/.*(?:[\n，,;；]|(?:\d+(?:\.\d{1,2})?\s*(?:元|块|折)?)\s+)(.*)$/);
    const clausePrefix = sepMatch ? sepMatch[1] : recentPrefix;
    const isImmediateActualPay = /(?:实付|实付款|实际支付|合计实付|实付金额|支付金额|已支付|已付款|付款成功|支付成功|扣款成功|已扣款|交易金额|paid|total\s*paid)\s*[:：·]?\s*$/i.test(prefix.slice(-20))
      || /(?:^|[\s，,;；])(?:支付|付款|扣款)\s*[:：·]?\s*$/i.test(prefix.slice(-20));
    let score = isImmediateActualPay ? 5 : (badAmtRe.test(clausePrefix) ? -20 : 0);
    if (!isImmediateActualPay && /paid|spent|purchase|debited|credited|received|refund|amount|消费|扣款|支付|收款|退款|实付|金额/i.test(clausePrefix)) score += 5;
    pushAmount(literal, currencyCode(token) || currencyCode(options.currency) || (token === '$' ? dollarCurrency(text) : null), score);
  }
  for (const m of amountScanText.matchAll(/(?:^|\n)\s*([¥￥]|RM|S\$|SGD|MYR|CNY|USD)\s*\n+\s*[-−+]?\s*(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?=\n|$)/gi)) {
    const prefix = amountScanText.slice(Math.max(0, m.index - 45), m.index);
    if (!badAmtRe.test(prefix.slice(-28))) pushAmount(m[2], currencyCode(m[1]) || fallbackOcrCur, 6);
  }
  for (const m of amountScanText.matchAll(/(?:^|\n)\s*([-−+])\s*(\d{1,9}(?:,\d{3})*\.\d{2})\s*(?=\n|$)/g)) {
    const prefix = amountScanText.slice(Math.max(0, m.index - 45), m.index);
    if (!badAmtRe.test(prefix.slice(-28))) pushAmount(m[2], fallbackOcrCur, 6);
  }
  for (const m of sanitizedForBareAmt.matchAll(/(?:支付成功|付款成功|已支付|实付金额|支付金额|交易金额)\s*\n+\s*[-−+]?\s*(?:[¥￥]\s*)?(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?=\n|$)/gi)) {
    const prefix = sanitizedForBareAmt.slice(Math.max(0, m.index - 45), m.index);
    if (!badAmtRe.test(prefix.slice(-28))) pushAmount(m[1], fallbackOcrCur, 6);
  }
  const hasLiveCardCodeContext = /(?:取茶码|取餐码|取杯码|取餐号|取茶号|取件码|提货码|取货码|出库码|排号|排队号|等位号|核销码|取票码|券码|登机口|检票口|航班号|预订号|车厢|站台|候车室|货架|格口|号厅)/i.test(text);
  const hasSettlementVerb = /(?:支付成功|付款成功|已支付|实付|实付款|扣款成功|已扣款|交易成功|Paid)/i.test(text);
  if (!amounts.length) {
    const labeled = sanitizedForBareAmt.match(/(?:交易金额|支付金额|实付金额|退款金额|实付|消费|扣款|付款|退款|amount|paid|spent|debited|refunded)[ \t]*[:：·]?[ \t]*[-−+]?[ \t]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?![\d./-])/i);
    if (labeled) {
      const labeledSuffix = sanitizedForBareAmt.slice(labeled.index + labeled[0].length, labeled.index + labeled[0].length + 6);
      if (/^折/.test(labeledSuffix)) {
        const split = splitGluedDiscountToken(labeled[1]);
        if (split.amount) {
          pushAmount(split.amount, currencyCode(options.currency), 0);
          if (split.ambiguous && !warnings.includes('检测到金额与折扣粘连，请核对实付')) warnings.push('检测到金额与折扣粘连，请核对实付');
        }
      } else if (!/^(?:%|积分|里程|公里|km|期|倍)/i.test(labeledSuffix)) {
        pushAmount(labeled[1], currencyCode(options.currency), 0);
      }
    } else {
      const bareDecimalOrSigned = (!hasLiveCardCodeContext || hasSettlementVerb)
        ? sanitizedForBareAmt.match(/(?:^|\n)\s*(?:([-−+])\s*(\d{1,7}(?:,\d{3})*(?:\.\d{1,2})?)|(\d{1,7}(?:,\d{3})*\.\d{2}))\s*(?=\n|$)/)
        : null;
      if (bareDecimalOrSigned) pushAmount(bareDecimalOrSigned[2] || bareDecimalOrSigned[3], currencyCode(options.currency), 0);
    }
  }
  const dedupMap = new Map();
  for (const a of amounts) {
    const dk = `${a.currency || ''}:${a.amount}`;
    const prev = dedupMap.get(dk);
    if (!prev || a.score > prev.score) dedupMap.set(dk, a);
  }
  const candidates = [...dedupMap.values()].filter(a => a.score > -10).sort((a, b) => b.score - a.score), best = candidates[0];
  const nonSettledLiveCard = hasLiveCardCodeContext && !hasSettlementVerb && !hasNeg;
  if (new Set(candidates.filter(a => best && a.score === best.score).map(a => `${a.currency}:${a.amount}`)).size > 1) warnings.push('存在多个交易金额，请核对');
  let amount = (isZeroPay || nonSettledLiveCard) ? null : (best?.amount || null), currency = best?.currency || currencyCode(options.currency);
  if (!currency && ['ocr', 'shortcut'].includes(options.source) && /[\u4e00-\u9fa5]/.test(text) && !/[¥￥$]|(?:SGD|MYR|USD|EUR|GBP|AUD|JPY|RM|S\$)\b/i.test(text)) currency = 'CNY';
  if (isZeroPay) warnings.push('实付 0 元（团购/优惠抵扣），无需记账');
  else if (nonSettledLiveCard) warnings.push('识别为取餐/取件/行程码页面且无实付结算凭证，未记入账本');
  else if (!amount) warnings.push('没有识别到交易金额');
  if (!currency) warnings.push('币种不明确，请选择');
  try { if (amount && currency && toMinor(amount, currency) <= 0) { amount = null; warnings.push('交易金额必须大于零'); } } catch { amount = null; warnings.push('金额格式需要核对'); }
  if (/one.time.password|verification code|\bOTP\b|验证码/i.test(text)) warnings.push('内容含验证码，请改用交易详情');

  let merchant = '';
  const skipM = /^(?:merchant|supporting\s*merchant|acquirer|payment|products?|status|amount|records?|transactions?|商户|商家|收款方|当前状态|商品|支付方式|你|您|我|TA|自己)$/i;
  for (const pat of [/(?:商户全称|商户名称|商家名称|收款方全称|收款方|交易对象|merchant(?:\s*name)?|payee|supporting\s*merchant)\s*[:：]\s*([^\n,，;]{2,90})/i, /(?:商户|商家)\s*[:：]\s*([^\n,，;]{2,90})/i, /(?:\bto\b|\bat\b)\s+(.{2,90}?)(?=\s+(?:on|via|using|with|ref|for)\b|[\n;]|$)/i, /(?:向|在|给|来自)\s*(?:商户|商家)?\s*([^\n,，;]{2,60}?)(?:\s*(?:支付|付款|消费|完成支付|转账|发红包|扣款))/]) {
    const c = text.match(pat)?.[1]?.trim();
    if (c && !skipM.test(c) && !/(?:付款|支付|收款)\s*[\d¥￥$]/i.test(c)) { merchant = c; break; }
  }
  if (!merchant) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean), lblRe = /^(?:商户全称|商户名称|商家名称|收款方全称|收款方|交易对象|merchant(?:\s*name)?|payee|supporting\s*merchant)[:：]?$/i;
    const skipLine = /^(?:merchant|supporting\s*merchant|acquirer|payment|products?|status|amount|records?|transactions?|商户|商家|收款方|当前状态|商品|支付方式)[:：]?$/i;
    for (let i = 0; i < lines.length - 1; i++) if (lblRe.test(lines[i])) {
      let next = skipLine.test(lines[i + 1]) ? (lines[i + 2] || '') : lines[i + 1];
      if (next && next.length >= 2 && !skipLine.test(next)) { merchant = next; break; }
    }
    if (!merchant && ['ocr', 'shortcut'].includes(options.source)) {
      const uiChrome = /^(?:完成|返回|详情|账单详情|支付方式|付款方式|零钱|余额宝|花呗|微信支付|支付宝|优惠|立减|已优惠.*|当前状态|收款方|商品|全部账单|查看账单|继续支付|申请退款|退款\/售后|商家优惠|付款成功|支付成功|已支付|对方已收钱|\d{1,2}:\d{2}(?::\d{2})?|[¥￥$RM\s\d.,+-]+)$/i;
      const isCleanCandidate = s => s && s.length >= 2 && s.length <= 40 && !uiChrome.test(s) && !/^\d[\d\s:-]*$/.test(s) && !/^¥\s*\d/.test(s);
      for (let i = 0; i < lines.length; i++) {
        if (/^(?:支付成功|付款成功|已支付|付款给|向商家付款)$/i.test(lines[i])) {
          for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
            if (isCleanCandidate(lines[j])) { merchant = lines[j]; break; }
          }
          if (merchant) break;
        }
      }
      if (!merchant) {
        const amtIdx = lines.findIndex(l => /^[-−+]?\s*(?:[¥￥]|CNY|SGD|MYR|RM|S\$|USD)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?\s*元?$/.test(l));
        if (amtIdx > 0 && isCleanCandidate(lines[amtIdx - 1])) merchant = lines[amtIdx - 1];
      }
    }
  }
  merchant = merchant.replace(/\s+(?:SGD|MYR|CNY|USD|S\$|RM)\s*[\d,.]+.*$/i, '').slice(0, 100);
  if (!merchant) warnings.push('交易对象未识别');
  const explicitDate = parseDate(text, options.date_format), fallbackDate = validDate(options.fallback_date) ? options.fallback_date : null;
  if (!explicitDate && !fallbackDate) warnings.push('未识别交易日期，暂用今天');
  const external = text.match(/(?:transaction\s*(?:order\s*)?(?:id|no\.?|number)|merchant\s*(?:order\s*)?(?:id|no\.?|number)|reference(?:\s*(?:no\.?|number))?|\bref(?:\.|\b)|交易[单流]水号|商户单号|交易单号|转账单号|订单号)\s*[:#：]?\s*([A-Z0-9][A-Z0-9_-]{4,70})/i);
  return {
    flow, amount, currency, merchant, category: guessCategorySmart({ merchant, product_desc: '', note: '', flow }), date: explicitDate || fallbackDate || today(),
    institution, external_id: external?.[1] || '', source: options.source || 'ocr', note: '', raw_text: text,
    status: (failed || isZeroPay || nonSettledLiveCard) ? 'excluded' : warnings.length ? 'needs_review' : /pending|处理中|待入账/i.test(text) ? 'pending' : 'confirmed',
    warnings: failed ? ['交易未成功，未计入收支'] : warnings
  };
}

function parseCSV(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  if (raw.length > 1000000) throw new Error('单次文件请控制在 1MB 内');
  const sample = raw.split(/\r?\n/).slice(0, 30), delimiter = ['\t', ';', ','].sort((a, b) => Math.max(...sample.map(l => l.split(b).length)) - Math.max(...sample.map(l => l.split(a).length)))[0];
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') { if (quoted && raw[i + 1] === '"') { field += '"'; i++; } else if (!quoted && field) throw new Error('CSV 引号格式不正确'); else quoted = !quoted; }
    else if (!quoted && c === delimiter) { row.push(field.trim()); field = ''; }
    else if (!quoted && (c === '\n' || c === '\r')) { if (c === '\r' && raw[i + 1] === '\n') i++; row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('CSV 引号没有闭合');
  row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
  if (!rows.length) throw new Error('文件没有内容');
  let headerIndex = rows.slice(0, 60).findIndex(r => r.some(v => /^(?:transaction\s*date|date|日期|交易时间|交易日期|posting date|value date)$/i.test(v)));
  if (headerIndex < 0) { if (rows[0].length < 2) throw new Error('没有找到表头，请移除账单说明行，并让第一行保留列名'); headerIndex = 0; }
  const headers = rows[headerIndex], data = rows.slice(headerIndex + 1).filter(r => r.join('\0') !== headers.join('\0'));
  if (data.length > 500) throw new Error('单次最多导入 500 行，请分批导入');
  return { headers, data, fingerprint: hash(raw) };
}

function guessMapping(headers) {
  const find = p => headers.findIndex(h => p.test(h)), flowIdx = find(/^(收支|收\/支|direction)$/i);
  return {
    date: find(/^(transaction\s*date|date|日期|交易时间|交易日期|posting date|value date)$/i),
    amount: find(/^(amount|transaction amount|金额|交易金额|收支金额|金额\(元\))(?:\s*\([^)]*\))?$/i),
    debit: find(/debit|withdrawal|支出金额|借方/i), credit: find(/credit(?! card)|deposit|收入金额|贷方/i),
    merchant: find(/description|merchant|payee|narrative|交易对方|商户|摘要|交易说明/i), currency: find(/^(currency|币种|货币)$/i),
    external_id: find(/reference|transaction id|流水号|交易单号|交易订单号|订单号/i), merchant_order_id: find(/商户单号|商家订单号|商户订单号/i),
    flow: flowIdx >= 0 ? flowIdx : find(/^(type|交易类型|类型)$/i), category: find(/^(category|分类|交易分类)$/i),
    payment_method: find(/^(payment\s*method|支付方式|收\/付款方式)$/i), order_status: find(/^(status|交易状态|当前状态|状态)$/i),
    product_desc: find(/^(product|商品说明|商品|商品名称)$/i), note: find(/^(note|remark|备注)$/i)
  };
}

function csvCandidates(csv, options = {}) {
  const parsed = parseCSV(csv), mapping = { ...guessMapping(parsed.headers), ...(options.mapping || {}) };
  for (const idx of Object.values(mapping)) if (!Number.isInteger(Number(idx)) || Number(idx) < -1 || Number(idx) >= parsed.headers.length) throw new Error('列映射无效');
  if (Number(mapping.date) < 0 || (Number(mapping.amount) < 0 && Number(mapping.debit) < 0 && Number(mapping.credit) < 0)) return { headers: parsed.headers, mapping, rows: [], mapping_required: true };
  const headerStr = parsed.headers.join(','), detectedApp = /交易订单号|商家订单号/.test(headerStr) ? 'alipay' : /交易单号|商户单号/.test(headerStr) ? 'wechat' : '';
  const defaultSourceApp = options.source_app || detectedApp || '';

  const rows = parsed.data.map((cells, index) => {
    const get = k => Number(mapping[k]) >= 0 ? (cells[Number(mapping[k])] || '') : '', warnings = [];
    const numVal = v => Number(String(v || '').replace(/[^\d.-]/g, ''));
    const debit = get('debit') && numVal(get('debit')) !== 0 ? get('debit') : '', credit = get('credit') && numVal(get('credit')) !== 0 ? get('credit') : '';
    const rawAmount = get('amount') || debit || credit, amountCol = get('amount') ? mapping.amount : debit ? mapping.debit : mapping.credit;
    const embCur = rawAmount.match(/SGD|S\$|MYR|\bRM\b|CNY|RMB|USD|US\$|HKD|AUD|EUR|GBP|JPY|[¥￥元]/i)?.[0];
    const hdrCur = parsed.headers[Number(amountCol)]?.match(/SGD|MYR|CNY|USD|HKD|AUD|EUR|GBP|JPY|[¥￥元]/i)?.[0];
    const currency = currencyCode(get('currency')) || currencyCode(embCur) || currencyCode(hdrCur) || currencyCode(options.currency) || (detectedApp ? 'CNY' : null);
    const date = parseDate(get('date'), options.date_format), product_desc = String(get('product_desc') || '').trim(), rawNote = String(get('note') || '').trim();
    const order_status = String(get('order_status') || '').trim();
    let merchant = String(get('merchant') || '').trim().slice(0, 100);
    if ((!merchant || merchant === '/' || merchant === '-') && product_desc) merchant = product_desc.slice(0, 100);
    const cleanAmount = rawAmount.replace(/SGD|S\$|MYR|\bRM\b|CNY|RMB|USD|US\$|HKD|AUD|EUR|GBP|JPY|[¥￥$\s,]/gi, '').replace(/^\((.+)\)$/, '-$1');
    let amount = null;
    try { const minor = toMinor(cleanAmount, currency || 'CNY', true); amount = String(Math.abs(minor) / 10 ** CURRENCIES[currency || 'CNY']); if (minor === 0) warnings.push('零金额，请核对'); }
    catch { warnings.push('金额无效'); }

    const rawFlow = get('flow');
    let flow = /refund|退款/i.test(rawFlow) ? 'refund' : /收益发放|理财收益|现金分红/i.test(product_desc + merchant) ? 'income'
      : /transfer|转账|充值|还款|中性|不计收支/i.test(rawFlow) ? 'transfer' : /income|credit|deposit|收入|贷方|入账/i.test(rawFlow) ? 'income'
      : /expense|debit|withdrawal|支出|借方|消费|付款/i.test(rawFlow) ? 'expense' : credit && !debit ? 'income' : cleanAmount.startsWith('-') ? 'expense' : null;
    if (!flow && debit && !credit) flow = 'expense';
    if (!flow && ['expense', 'income'].includes(options.positive_flow)) flow = options.positive_flow;
    if (debit && credit) warnings.push('同一行同时有收入和支出，请核对');
    if (/退款成功|已全额退款|对方已退还|退款/.test(order_status)) flow = 'refund';
    if (!flow) { flow = 'expense'; warnings.push('正数金额未注明收支方向，请核对'); }
    if (!currency) warnings.push('币种不明确');
    if (!date) warnings.push('日期无效，请修改');
    if (!merchant) warnings.push('交易对象缺失');
    if (flow === 'transfer' && (!options.account_id || !options.transfer_account_id)) warnings.push('转账或不计收支流水，需核对转入/转出账户');

    const dec = deconstructTransaction({ merchant, product_desc, note: rawNote, flow, rawCategory: get('category') });
    let status = warnings.length ? 'needs_review' : 'confirmed';
    if (/交易关闭|已关闭|等待付款|未付款/.test(order_status)) { status = 'excluded'; warnings.push('交易未完成或已关闭，未计入收支'); }
    return {
      amount, currency, flow, date: date || today(), merchant: dec.merchant, category: dec.category, account_id: options.account_id || null,
      external_id: String(get('external_id') || '').trim(), merchant_order_id: String(get('merchant_order_id') || '').trim(),
      payment_method: String(get('payment_method') || '').trim(), order_status, product_desc: dec.product_desc,
      discount_info: rawNote.match(/已优惠\s*[¥￥$]?([\d.]+)/)?.[1] || '', source: 'statement', source_app: defaultSourceApp,
      note: rawNote, channel_tag: dec.channel_tag, raw_text: cells.join(' | '), file_key: `${parsed.fingerprint}:${index}`, status, warnings
    };
  });
  return { headers: parsed.headers, mapping, rows };
}

function convertAmount(amount, fromCur, toCur, rates = DEFAULT_RATES) {
  if (!amount || fromCur === toCur) return Number(amount) || 0;
  const from = currencyCode(fromCur) || 'CNY', to = currencyCode(toCur) || 'CNY';
  return from === to ? (Number(amount) || 0) : ((Number(amount) || 0) * (rates[from] ?? DEFAULT_RATES[from] ?? 1)) / (rates[to] ?? DEFAULT_RATES[to] ?? 1);
}

function callDeepSeekBill(text, options = {}) {
  return new Promise((resolve, reject) => {
    const prompt = options.systemPrompt || (options.fast
      ? '提取付款文字JSON，不要解释：{"amount":数字或null,"currency":"CNY|SGD|MYR|USD|EUR|GBP|HKD|AUD|JPY","merchant":"简短商户名","category":"吃饭|交通|购物|日用|娱乐|房租|看病|学习|理财|账户转账|退款|其他收入|其他","date":"YYYY-MM-DD或null","flow":"expense|income|transfer|refund","note":"","is_transaction":true}'
      : `你是一个顶级的多币种记账与账单解析专家。
用户会提供手机付款后通过 OCR 识别出的文本（可能来自微信支付、支付宝、PayNow、DBS、OCBC、Grab、美团、淘宝、TNG 等）。
你的任务是从杂乱的 OCR 文字中精准提取记账要素，必须输出严格的 JSON 格式：
{
  "amount": 浮点数字（如 298.00，绝不要带货币符号，必须提取实际消费/支出/收入金额，排除余额、银行卡号、手机号、时间等数字；严禁把取茶码/取餐码/取件码/排号/桌号/核销码/航班号/车次号如 296、A086 当成金额！若页面写明实付0元、¥0.00、团购抵扣0元、免单、全额抵扣或无有效消费，必须返回 null）,
  "currency": "币种代码，大写，仅限 SGD / CNY / MYR / USD / EUR / GBP / HKD / JPY / AUD。如果文字中没有直接写币种，根据应用和上下文智能推断：微信/支付宝/美团/淘宝/拼多多/银联默认为 CNY；PayNow/DBS/OCBC/UOB/Grab SG/NETS 默认为 SGD；TNG/Touch n Go/DuitNow/Maybank 默认为 MYR",
  "merchant": "商户或收款方名称，去除无用前缀如'商户全称'、'向...付款'等，保持干净简短（如'喜茶'、'全家便利店'、'海底捞'）",
  "category": "智能归类，仅限：吃饭 / 交通 / 购物 / 日用 / 娱乐 / 房租 / 看病 / 学习 / 理财 / 其他",
  "date": "YYYY-MM-DD，若文本中有明确交易日期请提取，若无则输出 null",
  "flow": "收支类型，仅限：expense（支出）/ income（收入）/ transfer（转账）/ refund（退款）。重要规则：微信/支付宝/银行中带负号如'-280.00'、或者页面含有'收款方'、'二维码收款'、'已入账'、'申请退款'字样但属于消费扣款的，收支类型必须是 expense（支出），切勿识别为 income 或 refund！",
  "note": "简要备注或商品说明，可为空字符串",
  "is_transaction": true/false（是否属于真实有效的记账交易；若为实付0元/团购全额抵扣/免单、取餐码/取茶码/取件码/排队号/机票火车票页面、银行余额通知、验证码等，必须填 false）
}
注意：只输出合法的 JSON 对象，不要输出任何额外的解释或 Markdown 标记。`);
    const dsCfg = getDeepSeekConfig();
    const useSeparateVision = Boolean(options.imageBase64 && process.env.VISION_API_KEY);
    const apiKey = useSeparateVision ? String(process.env.VISION_API_KEY).trim() : dsCfg.apiKey;
    const baseUrl = useSeparateVision ? String(process.env.VISION_API_URL || 'https://api.openai.com/v1').trim() : dsCfg.baseUrl;
    const model = useSeparateVision ? String(process.env.VISION_MODEL || 'gpt-4o-mini').trim() : dsCfg.model;
    if (!apiKey) return reject(new Error('DEEPSEEK_API_KEY is not configured'));
    const userContent = options.imageBase64 ? [
      { type: 'text', text: text || '请识别这张付款或账单截图中的交易明细，并输出 JSON。' },
      { type: 'image_url', image_url: { url: String(options.imageBase64).startsWith('data:') ? options.imageBase64 : `data:${options.mimeType || 'image/jpeg'};base64,${options.imageBase64}` } }
    ] : text;
    const maxTokens = options.maxTokens || (options.fast ? 260 : undefined);
    const payload = JSON.stringify({ model, messages: [{ role: 'system', content: prompt }, { role: 'user', content: userContent }], ...(options.imageBase64 ? {} : { response_format: { type: 'json_object' } }), temperature: 0.1, ...(maxTokens ? { max_tokens: maxTokens } : {}) });
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const targetUrl = new URL(/\/chat\/completions$/i.test(cleanBase) ? cleanBase : `${cleanBase}/chat/completions`);
    const client = targetUrl.protocol === 'http:' ? http : https;
    const req = client.request({ hostname: targetUrl.hostname, port: targetUrl.port || (targetUrl.protocol === 'http:' ? 80 : 443), path: targetUrl.pathname + targetUrl.search, method: 'POST', agent: targetUrl.protocol === 'http:' ? httpAgent : httpsAgent, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'Content-Length': Buffer.byteLength(payload) }, timeout: options.timeout || 25000 }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`DeepSeek API Error (HTTP ${res.statusCode}): ${data}`));
        try {
          const content = String(JSON.parse(data).choices?.[0]?.message?.content || '{}').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```json?\s*/i, '').replace(/\s*```$/, '').trim();
          const m = content.match(/\{[\s\S]*\}/);
          resolve(JSON.parse(m ? m[0] : content));
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('DeepSeek timeout')); });
    req.write(payload); req.end();
  });
}

async function enrichTransactionsBatchAI(rows) {
  if (isTestEnv() || !Array.isArray(rows) || !rows.length) return rows;
  const candidates = rows.flatMap((r, i) => ((!r.category || r.category === '未分类' || /\*{2,}/.test(`${r.merchant || ''}${r.product_desc || ''}`) || r.product_desc?.length > 16 || /有限公司|分公司|商贸|科技|抖音|小红书/.test(r.merchant || '')) && (r.merchant || r.product_desc))
    ? [{ i, m: String(r.merchant || '').slice(0, 60), p: String(r.product_desc || '').slice(0, 100), c: String(r.category || ''), f: String(r.flow || 'expense') }] : []);
  if (!candidates.length) return rows;
  const systemPrompt = `你是一个顶级个人记账账单语义拆解与归类专家。\n用户会提供一批微信/支付宝账单条目 items，每项包含：{ i, m (当前商户/标题), p (商品说明/备注), c (当前分类), f (收支方向: expense/income/refund/transfer) }。\n请结合 m 和 p 深度分析这笔交易到底买了什么商品或服务，输出严格 JSON 格式：\n{\n  "items": [\n    {\n      "i": 对应输入的 i,\n      "merchant": "直观简短的主标题（6~16字）：如果是电商长标题、脱敏卖家（含**）、公司名或平台单，提炼出【品牌+核心商品名】或【真实店名】（例如'黑田矢卫帆布月牙包'、'质润去屑洗发水'、'撸猫桌游Switch套餐'、'小米米家按摩眼罩'）；如果是正常餐饮/交通/转账则保持干净名称",\n      "product_desc": "精炼副标题（保留具体款式规格、门店分店、平台或卖家备注，去除无意义数字单号）",\n      "category": "精准分类，仅限：吃饭 / 交通 / 日用 / 购物 / 住宿 / 娱乐 / 房租 / 看病 / 学习 / 理财 / 账户转账 / 退款 / 其他收入"\n    }\n  ]\n}\n只输出合法 JSON，不要任何多余文字。`;
  for (let start = 0; start < candidates.length; start += 35) {
    try {
      const aiRes = await callDeepSeekBill(JSON.stringify({ items: candidates.slice(start, start + 35) }), { systemPrompt, maxTokens: 3000 });
      for (const item of (aiRes?.items || [])) {
        const t = rows[item.i]; if (!t) continue;
        if (typeof item.merchant === 'string' && item.merchant.trim()) t.merchant = item.merchant.trim().slice(0, 100);
        if (typeof item.product_desc === 'string' && item.product_desc.trim()) t.product_desc = item.product_desc.trim().slice(0, 200);
        if (typeof item.category === 'string' && item.category.trim()) t.category = item.category.trim().slice(0, 60);
      }
    } catch (err) { console.warn('[finance-parser] Batch AI enrichment fallback to rule engine:', err.message); }
  }
  return rows;
}

function mergeBillInterpretation(base, ai, options = {}) {
  if (!ai || typeof ai !== 'object') return base;
  const rawNote = String(ai.note || base.note || '');
  const aiZeroOrNonTx = ai.is_transaction === false
    || (ai.amount != null && ai.amount !== '' && Number(ai.amount) <= 0)
    || (!base.amount && /实付\s*[¥￥]?\s*0+(?:\.0{1,2})?(?:\s|$|元|块)|全额抵扣|免单|0元购/i.test(rawNote));
  if (aiZeroOrNonTx) {
    return { ...base, amount: null, note: rawNote.slice(0, 200), status: 'excluded', warnings: ['实付 0 元或非有效收支交易，未计入账本'] };
  }
  const cur = base.currency || currencyCode(ai.currency) || currencyCode(options.currency) || (/[\u4e00-\u9fa5]/.test(base.raw_text) ? 'CNY' : null);
  let validAmt = false;
  try { validAmt = Boolean(cur && toMinor(String(ai.amount), cur) > 0); } catch {}
  const merchant = String(base.merchant || (typeof ai.merchant === 'string' ? ai.merchant : '')).slice(0, 100);
  const category = typeof ai.category === 'string' && ai.category.trim() ? ai.category.trim().slice(0, 60) : base.category || guessCategory(merchant, base.flow);
  const warnings = base.warnings.filter(w => !(w === '交易对象未识别' && merchant) && !(w === '没有识别到交易金额' && (base.amount || validAmt)) && !(w === '币种不明确，请选择' && cur));
  return {
    ...base, amount: base.amount || (validAmt ? String(ai.amount) : base.amount), currency: cur, merchant, category,
    note: rawNote.slice(0, 200),
    status: ['pending', 'excluded'].includes(base.status) ? base.status : warnings.length ? 'needs_review' : 'confirmed', warnings
  };
}

async function parseBillImage(imageBase64, options = {}) {
  const cleanB64 = String(imageBase64 || '').trim();
  if (!cleanB64) throw Object.assign(new Error('未提供截图内容'), { status: 400 });
  const mimeType = options.mimeType || (cleanB64.match(/^data:(image\/[a-z0-9.+-]+);base64,/i)?.[1]) || 'image/jpeg';
  const baseDate = validDate(options.fallback_date) ? options.fallback_date : today();
  const baseYear = baseDate.slice(0, 4);
  const systemPrompt = `你是手机截图总控路由专家（同时识别付款账单与实时生活卡片）。请仔细查看截图并一次返回严格纯 JSON：
{
  "page_type": "bill|live_card|both|ignore",
  "is_transaction": true,
  "flow": "expense|income|transfer|refund",
  "amount": 18.50,
  "currency": "CNY|SGD|MYR|USD|EUR|GBP|HKD|AUD|JPY",
  "merchant": "商户名",
  "product_desc": "商品说明",
  "category": "吃饭|交通|日用|购物|住宿|娱乐|房租|看病|学习|理财|账户转账|退款|其他收入|其他",
  "date": "YYYY-MM-DD或null",
  "order_date": "YYYY-MM-DD或null（截图中的下单/支付/出票日期，仅用于与出行日期区分，严禁填进 live_card.event_date）",
  "payment_method": "零钱|银行卡等或空",
  "external_id": "交易单号或空",
  "note": "补充说明",
  "raw_text": "完整抄录截图上的关键文字（包含来源App、机场/航站楼、取餐码/取件码/排号等）",
  "live_card": null 或 {"kind":"parcel|food|train|flight|ticket|medicine","title":"","subtitle":"","primary_code":"","badge_text":"","source_app":"","event_date":"YYYY-MM-DD或null","event_time":"HH:MM或null","end_time":"HH:MM或null","details":{}}
}
6 大实时生活场景 live_card.details 全字段标准（有则完整提取，原图没有的必须留空 "" 或 null，严禁补造）：
- parcel: pickup_code, station_name(驿站全称), pickup_status(待取件/已入柜/滞留等), cabinet_info(柜号/货架/格口), location(详细地址/楼栋), courier, package_count(整数或null), platform
- food: pickup_code, brand, store_name(具体分店名，绝不填“自提门店”), food_status("preparing"|"near"|"ready"), status_text(制作中/已出餐等), estimated_pickup_time(HH:MM), items, item_count(整数或null), cups_ahead(整数或null), pickup_spot, order_no, code_type("code"|"qrcode")
- train: train_no, event_date, event_date_label, from_station, to_station, depart_time(HH:MM), arrive_time(HH:MM), duration, check_in_gate(检票口), waiting_room(候车室), platform_track(站台/上车点), carriage(如05车), seat(如08F), seat_class(二等座等), passenger, booking_ref, ticket_status, platform
- flight: flight_no, airline, event_date, event_date_label, from_airport, from_terminal, to_airport, to_terminal, depart_time(HH:MM), arrive_time(HH:MM), duration, boarding_time(HH:MM登机时间), boarding_gate(登机口), checkin_counter(值机柜台), baggage_carousel(行李转盘), seat, cabin_class, booking_ref, passenger, ticket_status, platform
- ticket: subtype("show"|"voucher"), event_name, venue, hall, seat, pickup_code, valid_until(YYYY-MM-DD或""), event_date, start_time(HH:MM), end_time(HH:MM), entry_status, voucher_status, usage_rules, ticket_count(整数或null), remaining_count(整数或null), platform
- medicine: medicine_name, dosage, timing_note, schedule_time(HH:MM)

铁律：
1. 若页面是纯取餐码/取茶码/快递取件码/机票/高铁/团购核销券且没有明确的实付支付成功记录，或实付0元/全额抵扣：page_type="live_card", is_transaction=false, amount=null！绝不可把取茶码/取餐码/商品标价填进 amount！
2. 充分利用原图空间位置：左侧为出发地/出发时间，右侧为目的地/到达时间；大字号为取餐码/核心车次；忽略截图顶部状态栏时间；不要把「自提门店」标签当成门店名。
3. live_card.details 里没有的字段必须留空 "" 或 null，严禁填写“待公布”、“无”、“未知”，严禁把起飞时间（如 09:30）填进 seat/boarding_gate/checkin_counter！
4. 若车票/账单价格旁有 8.8折、9.5折 等折扣角标，严禁把折扣数字拼进 amount（例如 ¥48 旁有 8.8折 必须返回 amount: 48 而非 488.8，可将折扣写入 note）；同时排除积分、里程、满减门槛与立减金额。
5. 日期参考基准为今天 ${baseDate}（年份 ${baseYear}）：当截图日期省略年份（如仅写 12月22日、1月2日、1月2号、01-02、01.02 或 明天）时，按 ${baseDate} 就近推算正确年份（跨年则取 ${Number(baseYear) + 1}），例如当前参考日期为 ${baseDate}，若车票仅写「1月2日 / 1月2号 / 01-02 / 01.02」，必须跨年推算为 ${Number(baseYear) + 1}-01-02，严禁填成 ${baseYear}-01-02 或编造 2023/2024/2025 等过去年份；严禁把下单时间/购票日期/出票日期（应单独写入 order_date）当成出行日期 event_date。
6. 只返回纯 JSON 对象。`;
  try {
    if (!options.requestAI && isTestEnv()) {
      if (options.text && String(options.text).trim()) return parseBillText(options.text, options);
      return { flow: 'expense', amount: null, currency: currencyCode(options.currency) || 'CNY', merchant: '', product_desc: '', category: '未分类', date: validDate(options.fallback_date) ? options.fallback_date : today(), institution: '', external_id: '', payment_method: '', source: options.source || 'ocr', note: '', raw_text: '', status: 'needs_review', warnings: ['测试环境未调用视觉模型，请核对截图'], parse_method: 'review', page_type: '', live_card: null };
    }
    const baseHint = options.text ? `附带OCR文字辅助核对（OCR可能丢失排版或漏字，请以原图视觉布局为准）：\n${String(options.text).slice(0, 3000)}` : '请识别截图属于记账账单、实时生活卡片（航班/高铁/快递/取餐/票券/用药），还是两者兼有，并提取全部客观存在的字段输出完整 JSON。';
    const hint = `当前日期：${baseDate}。\n${baseHint}`;
    const ai = await (options.requestAI || callDeepSeekBill)(hint, { systemPrompt, imageBase64: cleanB64, mimeType, maxTokens: 1400 });
    if (!ai || typeof ai !== 'object') throw new Error('模型未返回有效 JSON');
    const warnings = [];
    const aiRawText = String(ai.raw_text || options.text || '').slice(0, 5000);
    const aiNote = String(ai.note || '');
    const pageType = ['bill', 'live_card', 'both', 'ignore'].includes(ai.page_type) ? ai.page_type : '';
    const liveCard = (ai.live_card && typeof ai.live_card === 'object' && !Array.isArray(ai.live_card) && ai.live_card.kind) ? ai.live_card : null;
    const hasPosSettlement = /(?:实付|实付款|已支付|支付成功|付款成功|扣款成功)[：:\s]*(?:[¥￥]|CNY|RMB|RM|SGD|USD|\$)?\s*[1-9]\d*(?:\.\d{1,2})?(?![\d.折%积分里程])/i.test(aiRawText);
    const liveCodeNum = liveCard?.primary_code ? String(liveCard.primary_code).replace(/[^0-9]/g, '') : '';
    const amtMatchesLiveCode = Boolean(liveCodeNum && ai.amount != null && Number(ai.amount) === Number(liveCodeNum) && !hasPosSettlement);
    const zeroOrPickupBlocked = ai.is_transaction === false
      || pageType === 'live_card'
      || pageType === 'ignore'
      || amtMatchesLiveCode
      || (ai.amount != null && ai.amount !== '' && Number(ai.amount) <= 0)
      || (/实付\s*[¥￥]?\s*0+(?:\.0{1,2})?(?:\s|$|元|块)|团购抵扣[\s\S]{0,16}0+(?:\.0{1,2})?\s*元?|全额抵扣|免单/i.test(`${aiNote}\n${aiRawText}`) && !hasPosSettlement);
    if (zeroOrPickupBlocked) {
      return { flow: 'expense', amount: null, currency: currencyCode(options.currency) || 'CNY', merchant: String(ai.merchant || '').trim().slice(0, 100), product_desc: '', category: '未分类', date: validDate(options.fallback_date) ? options.fallback_date : today(), institution: '', external_id: '', payment_method: '', source: options.source || 'ocr', note: '实付0元抵扣或非交易截图', raw_text: aiRawText, status: 'excluded', warnings: ['实付 0 元或非有效交易截图，未计入收支'], parse_method: 'deepseek', page_type: pageType || (liveCard ? 'live_card' : 'ignore'), live_card: liveCard };
    }
    const rawText = aiRawText;
    const cur = currencyCode(ai.currency) || currencyCode(options.currency) || (/MYR|\bRM\b/i.test(rawText) ? 'MYR' : /SGD|S\$/i.test(rawText) ? 'SGD' : 'CNY');
    let amount = null;
    try { if (ai.amount != null && ai.amount !== '' && toMinor(String(ai.amount), cur) > 0) amount = (toMinor(String(ai.amount), cur) / 10 ** CURRENCIES[cur]).toFixed(CURRENCIES[cur]); } catch {}
    if (amount) {
      const rawAiAmt = String(ai.amount).trim().replace(/,/g, '');
      const escapedAiAmt = rawAiAmt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const gluedInRawRe = new RegExp(`(?:[¥￥]|CNY|RMB|实付|支付|\\b)${escapedAiAmt}折`, 'i');
      if (gluedInRawRe.test(rawText)) {
        const split = splitGluedDiscountToken(rawAiAmt);
        if (split.amount) {
          try {
            amount = (toMinor(split.amount, cur) / 10 ** CURRENCIES[cur]).toFixed(CURRENCIES[cur]);
            warnings.push('检测到票价与折扣粘连，已自动拆分，请核对');
          } catch {}
        } else {
          amount = null;
          warnings.push('识别到的数字为折扣而非实付金额，请核对');
        }
      }
    }
    if (!amount) warnings.push('没有识别到交易金额');
    const flow = ['expense', 'income', 'transfer', 'refund'].includes(ai.flow) ? ai.flow : 'expense';
    const dec = deconstructTransaction({ merchant: String(ai.merchant || '').trim(), product_desc: String(ai.product_desc || '').trim(), note: String(ai.note || '').trim(), flow, rawCategory: String(ai.category || '') });
    const merchant = dec.merchant;
    if (!merchant) warnings.push('交易对象未识别');
    const explicitDate = ai.date ? parseDate(String(ai.date), options.date_format) : null;
    const fallbackDate = validDate(options.fallback_date) ? options.fallback_date : null;
    if (!explicitDate && !fallbackDate) warnings.push('未识别交易日期，暂用今天');
    if (flow === 'transfer') warnings.push('请确认转出和转入账户');
    if (flow === 'refund') warnings.push('请核对退款并关联原消费');
    const blocking = warnings.filter(w => w !== '交易对象未识别');
    return {
      flow, amount, currency: cur, merchant, product_desc: dec.product_desc || '',
      category: dec.category && dec.category !== '未分类' ? dec.category : guessCategorySmart({ merchant, product_desc: dec.product_desc, note: ai.note, flow }),
      date: explicitDate || fallbackDate || today(),
      institution: /支付宝/.test(rawText + (ai.payment_method || '')) ? '支付宝' : /微信/.test(rawText + (ai.payment_method || '')) ? '微信支付' : '',
      external_id: String(ai.external_id || '').trim().slice(0, 120),
      payment_method: String(ai.payment_method || '').trim().slice(0, 100),
      source: options.source || 'ocr', note: String(ai.note || '').trim().slice(0, 200),
      raw_text: rawText, status: blocking.length ? 'needs_review' : 'confirmed', warnings, parse_method: 'deepseek',
      page_type: pageType || (liveCard ? 'both' : 'bill'),
      live_card: liveCard
    };
  } catch (err) {
    if (options.text && String(options.text).trim()) return parseBillTextSmart(options.text, options);
    throw Object.assign(new Error(`截图视觉识别失败：${err.message}`), { status: 400 });
  }
}

async function parseBillTextSmart(rawText, options = {}) {
  const base = parseBillText(rawText, options);
  const isCleanLocalHit = Boolean(base.amount && base.currency && base.merchant && base.status === 'confirmed' && (!base.warnings || !base.warnings.length));
  if (isCleanLocalHit && !options.force_ai) return { ...base, parse_method: 'rule' };
  if (isTestEnv() || options.no_ai || options.source === 'notification' || base.status === 'excluded' || /验证码|\bOTP\b|verification code/i.test(String(rawText)) || !String(rawText || '').trim()) return base;
  try {
    const ai = await (options.requestAI || callDeepSeekBill)(String(rawText).slice(0, 3000), { fast: true, maxTokens: 260 });
    return { ...mergeBillInterpretation(base, ai, options), parse_method: 'deepseek' };
  } catch {
    console.warn('DeepSeek bill parse fallback to regex');
    return base;
  }
}

function parseStatementBuffer(buffer, options = {}) {
  let buf;
  if (Buffer.isBuffer(buffer)) buf = buffer;
  else if (typeof buffer === 'string') {
    const clean = buffer.replace(/^data:.*?;base64,/, '').trim();
    buf = /^[A-Za-z0-9+/=]+$/.test(clean) && clean.length % 4 === 0 && (clean.startsWith('UEsDB') || clean.startsWith('0M8R4')) ? Buffer.from(clean, 'base64') : Buffer.from(buffer, 'binary');
  } else buf = Buffer.from(buffer);
  const isZipOrXlsx = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
  const isOldXls = buf.length > 4 && buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0;
  if (isZipOrXlsx || isOldXls) {
    let XLSX; try { XLSX = require('xlsx'); } catch { throw new Error('解析 Excel 账单需要安装 xlsx 库'); }
    const wb = XLSX.read(buf, { type: 'buffer' });
    return csvCandidates(XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]), options);
  }
  let text = buf.toString('utf8');
  if (/\uFFFD/.test(text) || !/(?:交易时间|交易日期|日期|金额|收支)/.test(text)) {
    try { const gbk = new TextDecoder('gb18030').decode(buf); if (/(?:交易时间|交易日期|日期|金额|收支)/.test(gbk)) text = gbk; } catch {}
  }
  return csvCandidates(text, options);
}

module.exports = { CURRENCIES, DEFAULT_RATES, convertAmount, currencyCode, dollarCurrency, hasBareDollar, toMinor, today, validDate, parseDate, splitGluedDiscountToken, parseBillText, parseBillTextSmart, parseBillImage, mergeBillInterpretation, callDeepSeekBill, enrichTransactionsBatchAI, parseCSV, guessMapping, csvCandidates, parseStatementBuffer, normalizeBillCategory, hash, merchantKey, guessCategory, guessCategorySmart, deconstructTransaction, isTestEnv };
