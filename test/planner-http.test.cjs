const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
process.env.ATOM_DB_PATH=':memory:';
const {db}=require('../src/config/db');
const finance=require('../src/services/finance-store');
const voice=require('../src/routes/voice');
let server,origin;
before(async()=>{
  await finance.ready;
  const app=express(); app.use(express.json());
  app.use('/api',require('../src/routes/planner')); app.use('/api',voice); app.use('/api',require('../src/routes/crud')); app.use('/api',require('../src/routes/calendar'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));}); origin=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>db.close(resolve));});
const base=extra=>({title:'语音背单词',start_date:'2026-10-16',end_date:'2027-10-15',repeat_type:'daily',start_time:'20:00',end_time:'21:00',category:'学习',...extra});
async function post(path,body){const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
test('all repeated prompt placeholders are replaced and single-task original speech corrects the range',()=>{
  assert.doesNotMatch(voice.buildVoicePrompt('2026-10-16'),/\{current_(date|year|time)\}|\{weekday\}/);
  const parsed=voice.normalizeParsedData({planner_tasks:[base({end_date:'2026-11-14',repeat_type:'none'})]},'接下来一个月每晚八点背单词','2026-10-16');
  assert.equal(parsed.planner_tasks[0].end_date,'2026-11-15'); assert.equal(parsed.planner_tasks[0].repeat_type,'daily');
});
test('mixed voice tasks retain their own range and category, never inherit the summary',()=>{
  const data=voice.normalizeParsedData({summary:'接下来一年每天学习，明天开会',planner_tasks:[
    base({source_text:'接下来一年每天晚上八点背单词'}),
    base({title:'开会',date:'2026-10-17',start_date:'2026-10-17',end_date:'',repeat_type:'none',source_text:'明天下午两点开会',start_time:'14:00',end_time:'15:00',category:'工作'})
  ]},'接下来一年每天晚上八点背单词，明天下午两点开会','2026-10-16');
  assert.equal(data.planner_tasks[0].end_date,'2027-10-15'); assert.equal(data.planner_tasks[1].repeat_type,'none'); assert.equal(data.planner_tasks[1].end_date,''); assert.equal(data.planner_tasks[1].category,'工作');
});
test('voice time, duration and overnight end time stay consistent',()=>{
  const parsed=voice.normalizeParsedData({planner_tasks:[base({source_text:'每天晚上八点跑步一个半小时',end_time:'',duration:null})]},'','2026-10-16');
  assert.equal(parsed.planner_tasks[0].duration,90);assert.equal(parsed.planner_tasks[0].end_time,'21:30');
  const overnight=voice.normalizeParsedData({planner_tasks:[base({start_time:'23:00',end_time:'01:00',duration:60})]},'','2026-10-16');
  assert.equal(overnight.planner_tasks[0].duration,120);
});
test('voice confirmation saves a full year once and exposes all occurrences to calendar subscriptions',async()=>{
  const payload={data:{planner_tasks:[base()]},request_id:'voice-year-request-001'};
  const saved=await post('/api/voice_commit',payload);
  assert.equal(saved.status,200);assert.equal(saved.data.stats.planner_tasks,365);assert.equal(saved.data.planner_records.length,365);
  const retry=await post('/api/voice_commit',payload);assert.equal(retry.data.stats.planner_tasks,0);
  const rows=await (await fetch(origin+'/api/planner_tasks')).json();assert.equal(rows.length,365);
  const ics=await (await fetch(origin+'/api/calendar.ics?category='+encodeURIComponent('学习'))).text();
  assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,365);assert.match(ics,/20271015T200000/);
});
test('invalid or empty recurrence is rejected rather than becoming a one-off event',async()=>{
  const invalid=await post('/api/planner/series',{task:base({start_date:'2026-10-20',end_date:'2026-10-19'}),request_id:'invalid-date-001'});assert.equal(invalid.status,400);
  const empty=await post('/api/planner/series',{task:base({start_date:'2026-10-17',end_date:'2026-10-18',repeat_type:'workday'}),request_id:'empty-weekdays-001'});assert.equal(empty.status,400);
  const rows=await (await fetch(origin+'/api/planner_tasks')).json();assert.equal(rows.length,365);
});

test('mixed voice fields persist before success: quantities, priorities, media aliases, calories and reminders',async()=>{
  const response=await post('/api/voice_commit',{data:{
    shopping_items:[{name:'买牛奶',quantity:'2盒',price:6,priority:'high',category:'食品',note:'低脂'}],
    media_records:[{title:'测试书籍',type:'书',status:'看完',rating:4,finish_date:'2026-10-16'}],
    fitness_logs:[{date:'2026-10-16',weight:65,calories:320,duration:45}],
    habit_logs:[{habit_name:'测试阅读',value:0,date:'2026-10-16',unit:'次'}],
    anniversaries:[{title:'测试生日',name:'测试',date:'11-20',type:'birthday',remind_days:7}]
  }});
  assert.equal(response.status,200); assert.deepEqual(response.data.errors,[]);
  for(const key of ['shopping_items','media_records','fitness_logs','habit_logs','anniversaries']) assert.equal(response.data.stats[key],1,key);
  const get=async table=>(await (await fetch(origin+'/api/'+table)).json()).at(0);
  const shopping=await get('shopping_items');assert.equal(shopping.quantity,'2盒');assert.equal(shopping.priority,'high');assert.equal(shopping.category,'食品');
  const media=await get('media_records');assert.equal(media.type,'书籍');assert.equal(media.status,'看过');assert.equal(media.finish_date,'2026-10-16');
  assert.equal((await get('fitness_logs')).calories,320);
  const habit=await get('habit_logs');assert.equal(habit.value,0);assert.equal(habit.done,0);
  assert.equal((await get('anniversaries')).remind_days,7);
});
