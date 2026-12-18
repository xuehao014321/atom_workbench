'use strict';
// Transcribed audit excerpts with substituted identifiers. No live credentials or network.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseLiveCardText: parse,parseLiveCardSmart}=require('../src/services/live-cards-parser');
const {computeCardPriority,createLiveCardsService}=require('../src/services/live-cards');
const samples={
  "S06": "luckincoffee瑞幸咖啡  ...\n排队提醒\n取餐号    774\n预计等待时长    13分钟\n商品数量    1\n商品详情    小白梨拿铁\n进入小程序查看  >",
  "S10": "体育西路店   07月16日-午市\n当前叫号 19\n我的排号 18\n桌型  小桌\n若过号，以现场过号客数乘以三加当前叫号\n去点餐",
  "S11": "楠火锅（太古里总店） | 小桌(1-4人) 1161桌 --分钟 | 大桌(5-8人) 24桌 | 就餐人数 2人\n小桌: 预计等待1161桌, -- 分钟 | 手机号 必填 |  确认取号\n楠火锅（太古里总店） | 小桌 684桌 | 大桌 2桌 | 就餐人数 请选择人数 | 手机号 *** |  确认取号",
  "S12": "石灰石烧鸡公\n营业中 11:00-23:00，当前等位2桌，可在线...   餐厅详情 >\n付费停车  有卫生间  有Wi-Fi...\n距您1.9公里  步行22分钟  骑行7分钟\n排队   外卖",
  "S13": "< 订单详情\n订单号: EX00000001   下单时间: 2023.08.17\n18:15 景德镇北   D6263 历时2时26分   20:41 南昌\n发车时间: 2023.08.20 星期日   车票当日当次有效\n检票口二层2号检票口\n变更到站 | 改签 | 退票",
  "S14": "D1008  计划14天后出发\n08:59 呼和浩特东   5月10日(周五) 历时2时46分   11:45 清河   \n检票口：二层候车室8号口、二层候车室8号口   座位号：04车01F 二等座\n车站大屏  铁路e卡通  酒店住宿  餐饮·特产...",
  "S17": "南方航空 CZ8847  里程 1697km | 时长 2h22m\n到达  航班提前48分钟到达\n北京大兴机场  实际起飞 09:00 (计划03/20 09:00) → 成都双流机场T1  实际到达 11:22 (计划03/20 12:10)\n值机柜台 4层A / U   登机口 B31   登机方式 靠廊桥   餐食 正餐\n已截止登机 08:41  ->  已起飞 09:00  ->  飞机已落地 11:22",
  "S19": "东方航空 MU5477   2022-10-27 周四   已值机\n21:00 上海虹桥T2  ———  +1天 00:05 成都天府T2\n登机口 38   预计起飞时间 21:00   登机时间 20:20   座位号 36H\n经济舱Y  舱位等级 Y  空客332   值机柜台 C01-D07\n***   MU5477   2022-10-27\n上海虹桥T2 -> 成都天府T2   座位号 36H   登机口 38   登机序号 20   客票号 \n二维码实时更新，请勿截屏使用",
  "S22": "金逸影城（光美抱石IMAX店）| 捕风追影 | 国语 IMAX2D 2张\n今天 08-18 21:50~00:11 | 5号IMAX厅 8排18座 8排17座",
  "S24": "< 本人票信息\n李宇春 2025 皇后与梦想巡回演唱会-重庆站\n2025.12.06 19:00   重庆市 | 华熙生物·润百颜中心\n已使用\n五层看台 · C520区 · 5排 · 8号   580.00元",
  "S27": "10:57\n< 订单详情\n待到店使用   请在2024/02/08(含)前到店消费\n烧饼 2 选 1   周一至周日 到店吃 随时退 过期自动退 免预约   ¥1.5\n券码信息(1张可用)   2024-02-08 23:59 到期\n0123 0000 0001   待使用\n适用门店：燕枫馄饨（宏远花园店）  营业中 06:30-23:00\n距您 1.3km · 栾城区宏远路与太行南大街交口东行100米路南",
  "S28": "我的优惠券  折扣券名称 5.5折  剩6张  2023.05.20  适用条件占位文案\n抖音来客 PC 端后台 · 服务应用授权界面",
  "E04": "G6034  历时18分   退款详情 >\n状态: 已成功退款至支付宝,如超过15个工作日尚未到账..."
};

for (const id of ['S11','S12','S17','S24','S28','E04']) test(id+' must not activate',async()=>{
  assert.equal(parse(samples[id]),null);
  assert.equal(await parseLiveCardSmart(samples[id],{callAI:async()=>({kind:'ticket',title:'wrong'})}),null);
});
test('S06 drink and wait',()=>{
  const d=parse(samples.S06).details;
  assert.equal(d.items,'小白梨拿铁'); assert.equal(d.wait_minutes,13); assert.equal(d.item_count,1);
});
test('S10 relative call numbers are not a terminal status',()=>{
  const d=parse(samples.S10).details;
  assert.equal(d.queue_no,'18'); assert.equal(d.current_calling_no,'19');
  assert.ok(!['calling','passed'].includes(d.queue_status));
});
test('S13/S14 rail labels',()=>{
  const a=parse(samples.S13).details,b=parse(samples.S14).details;
  assert.deepEqual([a.from_station,a.to_station,a.event_date,a.check_in_gate,a.duration],['景德镇北','南昌','2023-08-20','2','2时26分']);
  assert.deepEqual([b.from_station,b.to_station,b.check_in_gate,b.duration],['呼和浩特东','清河','8','2时46分']);
});
test('S19 seat is not hours',()=>{
  const a=parse(samples.S19);assert.equal(a.details.seat,'36H');assert.notEqual(a.details.duration,'36H');
  assert.equal(Date.parse(a.end_time)-Date.parse(a.event_time),185*60000);
});
test('S22 multiple seats and midnight',()=>{
  const a=parse(samples.S22);assert.deepEqual(a.details.seats,['8排18座','8排17座']);
  assert.equal(Date.parse(a.end_time)-Date.parse(a.event_time),141*60000);
  assert.equal(parse('电影票\n《演示》\n星光影城\n19:30\n7排13列').details.seat,'7排13列');
});
test('S27 code and expiry',()=>{
  const a=parse(samples.S27);assert.equal(a.details.pickup_code,'012300000001');
  assert.equal(a.details.valid_until,'2024-02-08'); assert.match(a.details.venue,/燕枫馄饨/);
  assert.match(a.title,/烧饼/);
});
test('priority does not assert readiness',()=>{
  const a=parse('瑞幸咖啡\n取餐号 123\n前方还有2杯');
  assert.notEqual(computeCardPriority(a).state_label,'请取餐');
  assert.notEqual(computeCardPriority(parse('餐厅排队\n星光餐厅\n我的排队号 A12\n前方还有0桌')).state_label,'请就餐');
});

process.env.ATOM_DB_PATH=':memory:';
process.env.FINANCE_INGEST_TOKEN='audit-test-only';
const {initDb}=require('../src/config/db');
const sqlite3=require('sqlite3');
async function service(t) {
  const db=new sqlite3.Database(':memory:');
  initDb(db);
  const svc=createLiveCardsService(db);
  await svc.ready;
  t.after(()=>new Promise((resolve,reject)=>db.close(err=>err?reject(err):resolve())));
  return svc;
}
test('S01 repeated locker rows are idempotent',async t=>{
  const svc=await service(t);
  const text='菜鸟驿站测试店\n2-1-5016 中通快递\n3-1-1200 中通快递\n3-1-1200 中通快递';
  for(let i=0;i<2;i++){
    const result=await svc.ingestInput({text},{no_ai:true});
    assert.deepEqual(result.cards.map(c=>c.primary_code),['2-1-5016','3-1-1200']);
  }
  assert.equal((await svc.listCards({status:'active'})).length,2);
});
test('only one exact active order can be closed',async t=>{
  const svc=await service(t);
  const text='瑞幸咖啡\n取餐号 123\n订单号 A1234567';
  const a=await svc.ingestInput({text},{no_ai:true});
  for(const raw of ['已取餐','已取餐 订单号 A1234568','已取餐 订单号 A1234567 订单号 A1234568']){
    assert.equal((await svc.ingestInput(raw)).action,'ignored');
  }
  assert.equal((await svc.ingestInput('已取餐 订单号 A1234567')).action,'completed');
  assert.equal((await svc.ingestInput('已取餐 订单号 A1234567')).action,'ignored');
  assert.equal((await svc.listCards({status:'active'})).length,0);
  assert.equal(await svc.enrichCardInPlace(a.card.id,text),null);
});
for(const path of ['/capture','/bill','/live-card'])test(path+' ignores refunded OCR before billing',async t=>{
  const svc=await service(t);
  const router=require('../src/routes/shortcut').createShortcutRouter({}, {liveCards:svc});
  const handler=router.stack.find(x=>x.route?.path===path).route.stack[0].handle;
  const req={query:{token:'audit-test-only'},body:{text:samples.E04},get:()=>''};
  const res={status(n){this.code=n;return this},json(data){this.data=data;return data}};
  await handler(req,res);
  assert.equal(res.data.action,'ignored',JSON.stringify(res.data));
});

test('S04 S15 S23 entry points, dynamic codes and used tickets never invoke AI',async()=>{
  for(const text of ['菜鸟 取包裹 寄包裹 出库码 获取取件码 扫码取件','铁路e卡通 扫码进/出站 乘车码每分钟自动更新','票夹 票详情 扫码入场\n已使用 117通道16排15号']){
    assert.equal(await parseLiveCardSmart(text,{callAI:async()=>({kind:'ticket',title:'wrong'})}),null);
  }
});
test('S05 S08 S21 free orders and real additional payments',()=>{
  const {isZeroYuanPayment}=require('../src/services/live-cards-parser');
  for(const text of ['新人免费券 -¥27 合计：¥0','小计: ¥0.00','0兑换']){
    assert.equal(isZeroYuanPayment(text),true);
    assert.equal(isZeroYuanPayment(text+' 实付 ¥3.00'),false);
  }
});
test('mixed history tabs, partial refunds, masked and ambiguous references are safe',async t=>{
  const svc=await service(t);
  for(const code of ['123','124']){
    await svc.ingestInput('瑞幸咖啡\n取餐号 '+code+'\n订单号 A1234567',{no_ai:true});
  }
  for(const text of ['部分退款成功','待使用 已核销 团购券','已取餐','已取餐 订单号 A1234567****']){
    assert.equal((await svc.ingestInput(text+' 订单号 A1234567')).action,'ignored');
  }
  assert.equal((await svc.listCards({status:'active'})).length,2);
});

for(const path of ['/capture','/bill'])for(const text of ['小计: ¥0.00','0兑换','已成功退款至支付宝'])test(path+' blocks false image charge '+text,async t=>{
  const svc=await service(t);
  let writes=0;
  const finance={preview:async()=>({rows:[{raw_text:text,amount:27,status:'confirmed'}]}),ingest:async()=>{writes++;throw Error('unexpected write')}};
  const router=require('../src/routes/shortcut').createShortcutRouter(finance,{liveCards:svc,callLiveAI:async()=>null});
  const handler=router.stack.find(x=>x.route?.path===path).route.stack[0].handle;
  const req={query:{token:'audit-test-only'},body:{imageBase64:'dGVzdA=='},get:()=>''};
  const res={status(n){this.code=n;return this},json(data){this.data=data;return data}};
  await handler(req,res);
  assert.equal(writes,0);
  assert.equal(res.data.action,'ignored',JSON.stringify(res.data));
});

