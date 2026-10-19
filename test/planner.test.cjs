const { test } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const R = require('../public/planner-recurrence');
const { createPlannerService } = require('../src/services/planner');
const reference = '2026-10-16';
const task = extra => ({ title:'背单词', start_date:reference, repeat_type:'daily', start_time:'20:00', duration:60, category:'学习', ...extra });
test('rolling month and year use calendar boundaries, not fixed 30 days', () => {
  const month = R.expand(task({ end_date:'2026-11-14' }), { today:reference, text:'接下来一个月每晚八点背单词' });
  assert.equal(month.start, reference); assert.equal(month.end, '2026-11-15'); assert.equal(month.count, 31);
  const year = R.expand(task(), { today:reference, text:'接下来一年每天晚上八点背单词' });
  assert.equal(year.end, '2027-10-15'); assert.equal(year.count, 365);
  assert.equal(R.expand(task(), { today:'2027-10-16', text:'接下来一年每天学习' }).count, 366);
});
test('month end, leap day and explicit year are preserved', () => {
  assert.deepEqual(R.futureRange('2027-01-31', 'months'), { start:'2027-01-31', end:'2027-02-28' });
  const leap = R.expand(task(), { today:reference, text:'整个2028年每天学习' });
  assert.equal(leap.count,366); assert.equal(leap.dates.includes('2028-02-29'),true);
  const old = R.expand(task(), { today:reference, text:'整个2025年11月每天学习' });
  assert.equal(old.start,'2025-11-01'); assert.equal(old.end,'2025-11-30');
  assert.equal(R.textRange('整个一月每天读书', reference).start,'2027-01-01');
});
test('explicit ranges include endpoints and roll across months or years', () => {
  for (const [text,start,end,count] of [
    ['10月20号到11月5号每天学习','2026-10-20','2026-11-05',17],
    ['20号到25号每天学习','2026-10-20','2026-10-25',6],
    ['28号到5号每天学习','2026-10-28','2026-11-05',9],
    ['下个月5号到8号每天学习','2026-11-05','2026-11-08',4],
    ['12月28日到1月5日每天学习','2026-12-28','2027-01-05',9],
    ['2026-10-20至2026-10-25每天学习','2026-10-20','2026-10-25',6]
  ]) { const result=R.expand(task(),{today:reference,text}); assert.equal(result.start,start,text); assert.equal(result.end,end,text); assert.equal(result.count,count,text); }
});
test('tomorrow shifts the rolling-year start and week/day counts are inclusive', () => {
  const result=R.expand(task(),{today:reference,text:'从明天起接下来一年每天读书'});
  assert.equal(result.start,'2026-10-17'); assert.equal(result.end,'2027-10-16');
  assert.equal(R.expand(task(),{today:reference,text:'未来一周每天学习'}).count,7);
  assert.equal(R.expand(task(),{today:reference,text:'未来三十天每天学习'}).count,30);
});
test('weekly and weekday rules filter dates, and empty ranges never invent an occurrence', () => {
  const weekly=R.expand(task(),{today:reference,text:'接下来一个月每周一、三、五背单词'});
  assert.equal(weekly.task.repeat_type,'weekly'); assert.deepEqual(weekly.task.weekdays,[1,3,5]);
  assert.equal(weekly.count,13); assert.ok(weekly.dates.every(d=>[1,3,5].includes(new Date(`${d}T00:00:00Z`).getUTCDay())));
  assert.equal(R.expand(task(),{today:reference,text:'接下来一个月周末跑步'}).count,10);
  assert.throws(()=>R.expand(task({start_date:'2026-10-17',end_date:'2026-10-18',repeat_type:'workday'})),/没有符合/);
  assert.throws(()=>R.expand(task({end_date:'2026-10-15'})),/早于/);
  assert.throws(()=>R.expand(task({end_date:'2026-02-30'})),/有效/);
  const once=R.expand(task({weekdays:[1,3,5]}),{today:reference,text:'接下来一个月每周一次学习'});
  assert.deepEqual(once.task.weekdays,[5]);
  const ambiguous=R.normalize(task(),{today:reference,text:'接下来一个月每周三次学习'});
  assert.throws(()=>R.expand(ambiguous),/选择 3 个/);
  assert.equal(R.expand({...ambiguous,weekdays:[1,3,5]}).count,13);
  assert.throws(()=>R.expand(task({repeat_type:'weekly',weekdays:[],end_date:'2026-11-15'})),/至少选择/);
});
test('a range longer than 366 days is complete or rejected explicitly', () => {
  const result=R.expand(task({end_date:'2028-10-15'})); assert.equal(result.count,731);
  assert.throws(()=>R.expand(task({end_date:'2037-10-16'})),/最多支持/);
  assert.equal(R.expand(task({end_date:'2027-10-15',repeat_type:'none'})).count,1);
});
async function fixture(t) {
  const db=new sqlite3.Database(':memory:'); t.after(()=>new Promise(resolve=>db.close(resolve)));
  await new Promise((resolve,reject)=>db.exec('CREATE TABLE planner_tasks (id TEXT PRIMARY KEY,title TEXT,date TEXT,time TEXT,start_time TEXT,end_time TEXT,duration INTEGER,priority TEXT,list TEXT,category TEXT,note TEXT,detail TEXT,remind INTEGER,repeat_type TEXT,recurring_id TEXT,done INTEGER)',e=>e?reject(e):resolve()));
  return {db,service:createPlannerService(db)};
}
test('a full year saves with unique IDs, actual server rows and safe retry', async t => {
  const {service}=await fixture(t), input=task({end_date:'2027-10-15'});
  const saved=await service.create(input,'year-request-001');
  assert.equal(saved.created,365); assert.equal(new Set(saved.tasks.map(t=>t.id)).size,365);
  assert.equal(new Set(saved.tasks.map(t=>t.recurring_id)).size,1); assert.equal(saved.tasks.at(-1).date,'2027-10-15');
  assert.equal(saved.tasks[0].start_time,'20:00'); assert.equal(saved.tasks[0].end_time,'21:00'); assert.equal(saved.tasks[0].category,'学习');
  assert.equal((await service.create(input,'year-request-001')).created,0);
  await assert.rejects(service.create({...input,end_date:'2027-11-15'},'year-request-001'),/请求已保存/);
});
test('one bad occurrence rolls back its entire series', async t => {
  const {db,service}=await fixture(t);
  await new Promise((resolve,reject)=>db.exec("CREATE TRIGGER reject_day BEFORE INSERT ON planner_tasks WHEN NEW.date='2026-10-18' BEGIN SELECT RAISE(ABORT,'reject date'); END",e=>e?reject(e):resolve()));
  await assert.rejects(service.create(task({end_date:'2026-10-20'}),'rollback-request-001'),/reject date/);
  const count=await new Promise((resolve,reject)=>db.get('SELECT COUNT(*) AS n FROM planner_tasks',(e,r)=>e?reject(e):resolve(r.n)));
  assert.equal(count,0);
});
