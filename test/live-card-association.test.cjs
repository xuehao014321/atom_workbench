'use strict';
process.env.ATOM_DB_PATH=':memory:';
process.env.FINANCE_INGEST_TOKEN='fusion-regression-only';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initDb}=require('../src/config/db');
const {createLiveCardsService}=require('../src/services/live-cards');
const {createShortcutRouter}=require('../src/routes/shortcut');
const {matchActiveCard,parseSupplementalFragment}=require('../src/services/live-card-fusion');
const sqlite=require('sqlite3');
const order='2030-01-04 吉祥航空 HO1601 已出票\n09:30 15:10\n上海浦东T2 5小时40分 新加坡樟宜T4\n出行人 TEST/ONE 预订号 DEMOAB';
const add=(svc,text)=>svc.ingestInput({text},{no_ai:true});
async function setup(t){
  const db=new sqlite.Database(':memory:');initDb(db);
  const svc=createLiveCardsService(db);await svc.ready;
  t.after(()=>new Promise((resolve,reject)=>db.close(err=>err?reject(err):resolve())));
  return svc;
}
test('one booking, separate legs despite the same reference',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const b=await add(svc,order.replace('01-04','01-11').replace('HO1601','HO1602'));
  const c=await add(svc,order.replace('01-04','01-15'));
  assert.equal(new Set([a.card.id,b.card.id,c.card.id]).size,3);
  const p=await add(svc,'预订号 DEMOAB\n座位 36H');
  assert.equal(p.action,'needs_confirmation');
  assert.equal(p.candidates.length,3);
  const one=await add(svc,'预订号 DEMOAB\n2030-01-11\n座位 36H');
  assert.equal(one.card.id,b.card.id);
});
test('different bookings never collapse on same flight and day',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const b=await add(svc,order.replace('DEMOAB','DEMOCD').replace('TEST/ONE','TEST/TWO'));
  assert.notEqual(a.card.id,b.card.id);
  const p=await add(svc,'航班 HO1601\n座位号 36H');
  assert.equal(p.action,'needs_confirmation');
});
test('shared booking with missing primary seat requires traveller choice for unlabeled seat',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const b=await add(svc,order.replace('TEST/ONE','TEST/TWO')+'\n座位号 22C');
  assert.equal(a.card.id,b.card.id);
  assert.ok(!b.card.details.seat);
  const p=await add(svc,'预订号 DEMOAB 座位号 36H');
  assert.equal(p.action,'needs_confirmation');
  assert.deepEqual(p.candidates.map(c=>c.passenger),['TEST/ONE','TEST/TWO']);
  await assert.rejects(svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id}));
  const r=await svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id,passenger:'TEST/TWO'});
  assert.ok(!r.card.details.seat);
  assert.equal(r.card.details.passengers.find(x=>x.name==='TEST/TWO').seat,'36H');
});
test('bare seat, repeated import, stale candidate and unrelated card',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const p=await add(svc,'36H');
  assert.equal(p.action,'needs_confirmation');
  assert.equal((await add(svc,'36H')).pending_link_id,p.pending_link_id);
  const other=await add(svc,'瑞幸咖啡 取餐码 760');
  await assert.rejects(svc.resolvePendingLink(p.pending_link_id,{card_id:other.card.id}));
  await svc.updateCard(a.card.id,{details:{seat:'10A'}});
  await assert.rejects(svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id}));
  assert.equal((await svc.listCards({status:'active'})).find(x=>x.id===a.card.id).details.seat,'10A');
});
test('cannot associate to completed card',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const p=await add(svc,'座位 36H');
  await svc.completeCard(a.card.id);
  await assert.rejects(svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id}));
});
test('gate, counter and seat photos retain route, date, and each other',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  const seat=await add(svc,'在线选座\n吉祥航空 HO1601\n出行人 WITA TEST/ONE\n座位号 36H');
  assert.equal(seat.card.details.passenger,'TEST/ONE');
  assert.equal(seat.card.details.seat,'36H');
  const p=await add(svc,'登机时间 08:50 登机口 D68 值机柜台 H01–H12');
  assert.equal(p.action,'needs_confirmation');
  const r=await svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id});
  const d=r.card.details;
  assert.deepEqual([d.flight_no,d.event_date,d.from_airport,d.boarding_gate,d.boarding_time,d.checkin_counter,d.seat],
    ['HO1601','2030-01-04','上海浦东','D68','08:50','H01-H12','36H']);
  assert.equal((await svc.listCards({status:'active'})).length,1);
});
test('no cross-match through shared dedupe keys or courier name',()=>{
  for(const [kind,key] of [['food','order_no'],['parcel','waybill_no'],['ticket','order_no'],['train','train_no']]){
    const match=matchActiveCard({kind,details:{[key]:'A12345'},dedupe_key:'same'},[{id:'1',kind,status:'active',details:{[key]:'B12345'},dedupe_key:'same'}]);
    assert.equal(match.decision,'create_new');
  }
  const p=matchActiveCard({kind:'parcel',details:{courier:'顺丰',pickup_code:'123456'}},[{kind:'parcel',id:'a',status:'active',details:{waybill_no:'SF12345678',courier:'顺丰'}}]);
  assert.equal(p.decision,'needs_confirmation');
});
test('gate is not a train number, and WITA as a surname is preserved',()=>{
  assert.equal(parseSupplementalFragment('登机口 D68').kind,'flight');
  assert.equal(parseSupplementalFragment('值机柜台 G12').kind,'flight');
  assert.equal(parseSupplementalFragment('座位号 12A 出行人 WITA/ANN').details.passenger,'WITA/ANN');
});
for(const path of ['/capture','/bill']) for(const image of [false,true])test(path+' supplement, image='+image,async t=>{
  const svc=await setup(t);
  const first=await add(svc,order);
  let writes=0;
  const text='预订号 DEMOAB\n座位 36H';
  const finance={preview:async()=>({rows:[{raw_text:text,status:'confirmed',amount:36}]}),ingest:async()=>{writes++;throw Error('unexpected financial record')}};
  const router=createShortcutRouter(finance,{liveCards:svc});
  const handler=router.stack.find(x=>x.route?.path===path).route.stack[0].handle;
  const req={body:image?{imageBase64:'dGVzdA=='}:{text},query:{token:process.env.FINANCE_INGEST_TOKEN},get:()=>''};
  const res={status(n){this.code=n;return this},json(data){this.data=data;return data}};
  await handler(req,res);
  assert.equal(writes,0);
  assert.equal(res.data.card?.id,first.card.id,JSON.stringify(res.data));
  assert.equal(res.data.card.details.seat,'36H');
});

test('medicine: require confirmation, update only the selected reminder',async t=>{
  const svc=await setup(t);
  const a=await add(svc,'用药提醒 测试药品 服药时间 08:30');
  const b=await add(svc,'用药提醒 测试药品 服药时间 20:30');
  const p=await add(svc,'剂量 2片');
  assert.equal(p.action,'needs_confirmation');
  assert.equal(p.candidates.length,2);
  const r=await svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id});
  assert.equal(r.card.details.dosage,'2片');
  assert.equal(r.card.event_time,a.card.event_time);
  const other=(await svc.listCards({status:'active'})).find(x=>x.id===b.card.id);
  assert.equal(other.details.dosage,b.card.details.dosage);
});

test('gate change notification and re-seat without a name',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order+'\n座位号 36H');
  const g=await add(svc,'吉祥航空 HO1601 登机口已变更为 D72');
  assert.equal(g.card.details.boarding_gate,'D72');
  assert.equal(g.card.id,a.card.id);
  const p=await add(svc,'预订号 DEMOAB 座位号 35A');
  assert.equal(p.action,'needs_confirmation');
  assert.equal((await svc.listCards({status:'active'}))[0].details.seat,'36H');
  const result=await svc.resolvePendingLink(p.pending_link_id,{card_id:a.card.id});
  assert.equal(result.card.details.seat,'35A');
});
test('passenger disambiguates two active departures without assuming today',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  await add(svc,order.replace('DEMOAB','DEMOCD').replace('TEST/ONE','TEST/TWO').replace('01-04','01-10'));
  const result=await add(svc,'吉祥航空 HO1601 出行人 TEST/ONE 座位号 36H');
  assert.equal(result.card.id,a.card.id);
  assert.equal(result.card.details.event_date,'2030-01-04');
});
test('old AI response does not undo an existing seat or travel date',async t=>{
  const svc=await setup(t);
  const a=await add(svc,order);
  await add(svc,'预订号 DEMOAB 座位号 36H');
  await svc.enrichCardInPlace(a.card.id,'吉祥航空 HO1601 座位 22C',{preparsed_ai_card:{kind:'flight',event_time:'2020-01-01T06:00:00Z',details:{seat:'22C',flight_no:'HO1601'}}});
  const card=(await svc.listCards({status:'active'}))[0];
  assert.equal(card.details.seat,'36H');
  assert.equal(card.event_time,a.card.event_time);
});

