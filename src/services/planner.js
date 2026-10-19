const { createHash, randomUUID } = require('node:crypto');
const recurrence = require('../../public/planner-recurrence');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function createPlannerService(db) {
  const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (e, rows) => e ? reject(e) : resolve(rows)));
  let queue = Promise.resolve();
  function preview(input, options = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('日程格式不正确');
    return recurrence.expand(input, options);
  }
  async function create(input, requestId = randomUUID(), options = {}) {
    const work = async () => {
      if (!/^[\w-]{8,100}$/.test(String(requestId))) throw fail('日程请求编号无效');
      const result = preview(input, options), task = result.task;
      if (!String(task.title || '').trim()) throw fail('请填写日程标题');
      let start = String(task.start_time || task.time || '').trim(), end = String(task.end_time || '').trim();
      const range = start.match(/^(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})$/);
      if (range) { start = range[1]; end ||= range[2]; }
      const clean = value => { if (!value) return ''; const m = value.match(/^(\d{1,2}):(\d{2})$/); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw fail('日程时间无效'); return `${m[1].padStart(2, '0')}:${m[2]}`; };
      start = clean(start); end = clean(end);
      let duration = task.duration == null || task.duration === '' ? null : Number(task.duration);
      if (duration != null && (!Number.isInteger(duration) || duration < 1 || duration >= 1440)) throw fail('时长应为 1–1439 分钟');
      if (!start && end) throw fail('请填写开始时间');
      const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
      if (start && end) { duration = (minutes(end) - minutes(start) + 1440) % 1440; if (!duration) throw fail('开始时间和结束时间不能相同'); }
      else if (start) { duration ||= 60; const value = (minutes(start) + duration) % 1440; end = `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`; }
      else duration = null;
      const category = String(task.category || task.list || '生活').slice(0, 40);
      const note = String(task.note || task.detail || '').slice(0, 2000);
      const common = { title: String(task.title).trim().slice(0, 120), time: start ? `${start}-${end}` : '', start_time: start, end_time: end, duration,
        priority: ['高', 'high', '紧急'].includes(task.priority) ? 'high' : ['低', 'low'].includes(task.priority) ? 'low' : 'normal',
        list: category, category, note, detail: note, remind: task.remind === false || task.remind === 0 ? 0 : 1,
        repeat_type: task.repeat_type, recurring_id: task.repeat_type === 'none' ? null : `rec_${requestId}`, done: 0 };
      const signature = createHash('sha256').update(JSON.stringify({ common, dates: result.dates })).digest('hex').slice(0, 16);
      const prefix = `planner_${requestId}_`, idPrefix = `${prefix}${signature}:`;
      const existing = await all('SELECT * FROM planner_tasks WHERE id GLOB ? ORDER BY date', [`${prefix}*`]);
      if (existing.length) {
        if (!existing[0].id.startsWith(idPrefix)) throw fail('该请求已保存，请使用新的请求编号创建修改后的日程', 409);
        return { success: true, created: 0, duplicate: true, tasks: existing, preview: { ...result, task: undefined } };
      }
      const columns = Object.keys(common);
      // One SQLite statement makes the entire series atomic, with common values bound once.
      const sql = `WITH dates(date) AS (VALUES ${result.dates.map(() => '(?)').join(',')}) INSERT INTO planner_tasks (id,date,${columns.join(',')}) SELECT (? || date),date,${columns.map(() => '?').join(',')} FROM dates WHERE 1 ON CONFLICT(id) DO NOTHING`;
      const created = await new Promise((resolve, reject) => db.run(sql, [...result.dates, idPrefix, ...Object.values(common)], function (e) { e ? reject(e) : resolve(this.changes); }));
      const tasks = await all('SELECT * FROM planner_tasks WHERE id GLOB ? ORDER BY date', [`${prefix}*`]);
      return { success: true, created, duplicate: created === 0, tasks, preview: { ...result, task: undefined } };
    };
    const next = queue.then(work); queue = next.catch(() => {}); return next;
  }
  return { preview, create };
}
module.exports = { createPlannerService };
