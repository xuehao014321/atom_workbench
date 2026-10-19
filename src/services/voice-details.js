const { randomUUID } = require('node:crypto');
const { today, validDate } = require('../../public/planner-recurrence');
async function saveVoiceDetails(db, parsed) {
  const run = (sql, values) => new Promise((resolve, reject) => db.run(sql, values, e => e ? reject(e) : resolve()));
  const get = (sql, values) => new Promise((resolve, reject) => db.get(sql, values, (e, row) => e ? reject(e) : resolve(row)));
  const stats = { fitness_logs:0, habit_logs:0, shopping_items:0, media_records:0, anniversaries:0 }, errors = [];
  const number = (value, fallback = null) => { if (value == null || value === '') return fallback; const n = Number(value); if (!Number.isFinite(n) || n < 0) throw new Error('数值必须为非负数字'); return n; };
  const day = value => { const d = value || today(); if (!validDate(d)) throw new Error('日期无效'); return d; };
  const persist = async (key, work) => { for (const item of Array.isArray(parsed[key]) ? parsed[key] : []) { try { await work(item); stats[key]++; } catch (e) { errors.push(`${key}：${e.message}`); } } };
  await persist('fitness_logs', async item => {
    await run('INSERT INTO fitness_logs (id,date,weight,body_fat,calories,duration,note) VALUES (?,?,?,?,?,?,?)',
      [randomUUID(),day(item.date),number(item.weight),number(item.body_fat),number(item.calories),number(item.duration),String(item.note || '')]);
  });
  await persist('habit_logs', async item => {
    const name = String(item.habit_name || '').trim(); if (!name) throw new Error('习惯名称为空');
    const value = number(item.value,1), date = day(item.date);
    let habit = await get('SELECT id,target FROM habits WHERE name=? LIMIT 1',[name]);
    if (!habit) {
      habit = {id:randomUUID(),target:1};
      await run('INSERT INTO habits (id,name,mode,target,unit,icon,order_idx) VALUES (?,?,?,?,?,?,?)',
        [habit.id,name,value !== 1 || (item.unit && item.unit !== '次') ? 'count' : 'boolean',1,item.unit || '次','✨',99]);
    }
    const existing = await get('SELECT id FROM habit_logs WHERE habit_id=? AND date=?',[habit.id,date]);
    await run('INSERT INTO habit_logs (id,habit_id,date,value,done) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,done=excluded.done,updated_at=CURRENT_TIMESTAMP',
      [existing?.id || `${habit.id}_${date}`,habit.id,date,value,value >= Number(habit.target || 1) ? 1 : 0]);
  });
  await persist('shopping_items', async item => {
    if (!String(item.name || '').trim()) throw new Error('物品名称为空');
    const raw = item.priority || item.urgency, priority = ['紧急','高','high'].includes(raw) ? 'high' : ['低','暂缓','low'].includes(raw) ? 'low' : 'normal';
    await run('INSERT INTO shopping_items (id,name,quantity,price,urgency,priority,category,note,bought) VALUES (?,?,?,?,?,?,?,?,0)',
      [randomUUID(),String(item.name),String(item.quantity || ''),number(item.price,0),priority,priority,item.category || '日用品',item.note || '']);
  });
  await persist('media_records', async item => {
    if (!String(item.title || '').trim()) throw new Error('作品名称为空');
    const type = ({书:'书籍',剧:'电视剧',番:'动漫',book:'书籍',movie:'电影',music:'音乐',game:'游戏'})[item.type] || item.type || '电影';
    const status = ({看完:'看过',done:'看过',doing:'在看',wish:'想看'})[item.status] || item.status || '想看';
    const rating = number(item.rating,0); if (rating > 5) throw new Error('评分不能超过5');
    const finish = item.finish_date ? day(item.finish_date) : status === '看过' ? today() : '';
    await run("INSERT INTO media_records (id,title,type,status,rating,review,cover_url,finish_date) VALUES (?,?,?,?,?,?,'',?)",
      [randomUUID(),item.title,type,status,rating,item.review || '',finish]);
  });
  await persist('anniversaries', async item => {
    const date = item.date || today().slice(5), sample = /^\d{2}-\d{2}$/.test(date) ? `2000-${date}` : date;
    if (!validDate(sample)) throw new Error('纪念日日期无效');
    const remind = number(item.remind_days,0); if (!Number.isInteger(remind) || remind > 365) throw new Error('提前提醒应为0–365天');
    await run('INSERT INTO anniversaries (id,name,title,date,type,remind_days,blessing) VALUES (?,?,?,?,?,?,?)',
      [randomUUID(),item.name || '',item.title || '纪念日',date,item.type || 'birthday',remind,item.blessing || '']);
  });
  return { stats, errors };
}
module.exports = { saveVoiceDetails };
