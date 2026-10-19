(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PlannerRecurrence = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000, MAX_DAYS = 3660;
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const iso = date => date.toISOString().slice(0, 10);
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.valueOf()) && iso(date) === value;
  }
  function date(value) { if (!validDate(value)) throw new Error('请输入有效的日程日期'); return new Date(`${value}T00:00:00Z`); }
  const addDays = (value, count) => iso(new Date(date(value).valueOf() + count * DAY));
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const monthLast = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function number(value) {
    if (/^\d+$/.test(value)) return Number(value);
    const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (Object.hasOwn(digits, value)) return digits[value];
    const parts = value.split('十');
    return parts.length === 2 ? (parts[0] ? digits[parts[0]] : 1) * 10 + (parts[1] ? digits[parts[1]] : 0) : NaN;
  }
  function futureRange(start, unit, count = 1) {
    const first = date(start);
    if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) throw new Error('重复日程的时长无效');
    if (unit === 'days' || unit === 'weeks') return { start, end: addDays(start, count * (unit === 'weeks' ? 7 : 1) - 1) };
    const months = count * (unit === 'years' ? 12 : 1);
    const target = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months, 1));
    const y = target.getUTCFullYear(), m = target.getUTCMonth() + 1, last = monthLast(y, m), d = first.getUTCDate();
    // A missing anniversary day reaches the last day of that month.
    return { start, end: d > last ? ymd(y, m, last) : addDays(ymd(y, m, d), -1) };
  }
  function presetRange(key, start = today(), reference = today()) {
    if (key === 'month') return futureRange(start, 'months');
    if (key === 'year') return futureRange(start, 'years');
    if (key === '7days' || key === '30days') return futureRange(start, 'days', key === '7days' ? 7 : 30);
    const base = date(key === 'selected_month' ? start : reference);
    const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + (key === 'next_month' ? 1 : 0), 1));
    const y = target.getUTCFullYear(), m = target.getUTCMonth() + 1;
    return { start: ymd(y, m, 1), end: ymd(y, m, monthLast(y, m)) };
  }
  function textRange(raw, reference = today(), suggestedStart = reference) {
    const text = String(raw || '').normalize('NFKC').replace(/\s+/g, '');
    const base = date(reference), year = base.getUTCFullYear(), month = base.getUTCMonth() + 1;
    let match = text.match(/(20\d{2}-\d{1,2}-\d{1,2})(?:到|至|~|—)(20\d{2}-\d{1,2}-\d{1,2})/);
    if (match) return { start: match[1].split('-').map((n, i) => i ? n.padStart(2, '0') : n).join('-'), end: match[2].split('-').map((n, i) => i ? n.padStart(2, '0') : n).join('-') };
    match = text.match(/(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})(?:日|号)?(?:到|至|~|—)(?:(20\d{2})年)?(?:(\d{1,2})月)?(\d{1,2})(?:日|号)?/);
    if (match) {
      const sm = Number(match[2]), sd = Number(match[3]), sy = Number(match[1] || year + (sm < month ? 1 : 0));
      const em = Number(match[5] || sm), ed = Number(match[6]);
      return { start: ymd(sy, sm, sd), end: ymd(Number(match[4] || sy + (em < sm ? 1 : 0)), em, ed) };
    }
    match = text.match(/(\d{1,2})(?:号|日)(?:到|至)(\d{1,2})(?:号|日)/);
    if (match) {
      const startMonth = new Date(Date.UTC(year, month - 1 + (/下个?月/.test(text) ? 1 : 0), 1));
      const endMonth = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + (Number(match[2]) < Number(match[1]) ? 1 : 0), 1));
      return { start: ymd(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + 1, Number(match[1])), end: ymd(endMonth.getUTCFullYear(), endMonth.getUTCMonth() + 1, Number(match[2])) };
    }
    match = text.match(/(?:接下来|未来|往后|今后|后续|之后)(?:的)?([一二三四五六七八九十两\d]+)(?:个)?(天|周|星期|月|年)/);
    if (match) {
      let start = reference;
      if (/(?:从)?后天(?:开始|起)/.test(text)) start = addDays(reference, 2);
      else if (/(?:从)?明天(?:开始|起)/.test(text)) start = addDays(reference, 1);
      else if (/从.+(?:开始|起)/.test(text) && validDate(suggestedStart)) start = suggestedStart;
      return futureRange(start, { 天: 'days', 周: 'weeks', 星期: 'weeks', 月: 'months', 年: 'years' }[match[2]], number(match[1]));
    }
    match = text.match(/(?:整个|整)(?:(20\d{2})年)?([一二三四五六七八九十\d]{1,3})月/);
    if (match) {
      const m = number(match[2]);
      if (m < 1 || m > 12) throw new Error('月份无效');
      const y = Number(match[1] || year + (m < month ? 1 : 0));
      return { start: ymd(y, m, 1), end: ymd(y, m, monthLast(y, m)) };
    }
    if (/(?:整个|整)(?:下个?月|本月|这个月)|下个月.*(?:每天|每日|每周|工作日|周末)|(?:本月|这个月).*(?:每天|每日)/.test(text)) return presetRange(/下个?月/.test(text) ? 'next_month' : 'this_month', reference, reference);
    match = text.match(/(?:整个|整)(20\d{2})年/);
    if (match || /整个明年|明年全年|今年全年|整个今年/.test(text)) {
      const y = match ? Number(match[1]) : year + (/明年/.test(text) ? 1 : 0);
      return { start: `${y}-01-01`, end: `${y}-12-31` };
    }
    return null;
  }
  function normalize(task, options = {}) {
    const reference = options.today || today();
    let start = task.start_date || task.date || reference, end = task.end_date || '';
    let repeat = ({ whole_month: 'daily', custom_range: 'daily' })[task.repeat_type] || task.repeat_type || 'none';
    const text = String(options.text || '');
    const range = textRange(text, reference, start);
    if (range) { start = range.start; end = range.end; if (repeat === 'none') repeat = 'daily'; }
    let weekdays = Array.isArray(task.weekdays) ? task.weekdays.map(Number) : [];
    if (/工作日|周一(?:到|至)周?五/.test(text)) repeat = 'workday';
    else if (/每个?周末|周六(?:和|、|及)?周?日/.test(text) || (range && /周末/.test(text))) repeat = 'weekend';
    else if (/每周|每星期|每逢周/.test(text)) {
      repeat = 'weekly';
      const days = text.match(/每(?:周|星期)([一二三四五六日天1-7、,，和及]+)(?!次)/);
      if (days) weekdays = Array.from(days[1]).filter(c => /[一二三四五六日天1-7]/.test(c)).map(c => ({ 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 })[c] ?? Number(c) % 7);
      else weekdays = [];
    } else if (/每天|每日/.test(text)) repeat = 'daily';
    if (!['none', 'daily', 'workday', 'weekend', 'weekly'].includes(repeat)) throw new Error('不支持的重复方式');
    date(start);
    if (repeat !== 'none' && !end) end = futureRange(start, 'days', 30).end;
    if (repeat === 'none') end = start;
    date(end);
    if (end < start) throw new Error('结束日期不能早于开始日期');
    if ((date(end) - date(start)) / DAY + 1 > MAX_DAYS) throw new Error(`日期范围最多支持 ${MAX_DAYS} 天，请分段创建`);
    if (repeat === 'weekly' && weekdays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('重复星期无效');
    weekdays = repeat === 'weekly' ? Array.from(new Set(weekdays.length ? weekdays : [date(start).getUTCDay()])).sort() : [];
    const frequency = text.match(/每(?:周|星期)([一二三四五六七两\d]+)次/);
    const required_weekday_count = frequency ? number(frequency[1]) : task.required_weekday_count || null;
    return { ...task, date: start, start_date: start, end_date: repeat === 'none' ? '' : end, repeat_type: repeat, weekdays, required_weekday_count };
  }
  function expand(task, options = {}) {
    const normalized = normalize(task, options), start = normalized.start_date, end = normalized.end_date || start;
    if (normalized.repeat_type === 'weekly' && Array.isArray(task.weekdays) && !task.weekdays.length && !options.text) throw new Error('请至少选择一个重复星期');
    if (normalized.repeat_type === 'weekly' && normalized.required_weekday_count > 1 && normalized.weekdays.length !== normalized.required_weekday_count) throw new Error(`每周 ${normalized.required_weekday_count} 次，请选择 ${normalized.required_weekday_count} 个重复星期`);
    const dates = [];
    for (let day = start; day <= end; day = addDays(day, 1)) {
      const weekday = date(day).getUTCDay(), repeat = normalized.repeat_type;
      if (repeat === 'workday' && (weekday === 0 || weekday === 6)) continue;
      if (repeat === 'weekend' && weekday !== 0 && weekday !== 6) continue;
      if (repeat === 'weekly' && !normalized.weekdays.includes(weekday)) continue;
      dates.push(day);
    }
    if (!dates.length) throw new Error('所选日期范围内没有符合重复规则的日程，请调整日期');
    return { task: normalized, start, end, dates, count: dates.length };
  }
  function describe(result) {
    const names = { none: '单次', daily: '每天', workday: '工作日', weekend: '周末', weekly: '每周' };
    const days = result.task.repeat_type === 'weekly' ? result.task.weekdays.map(d => '日一二三四五六'[d]).join('、') : '';
    return `${result.start} 至 ${result.end}（包含首尾）· ${names[result.task.repeat_type]}${days} · 共 ${result.count} 次`;
  }
  return { MAX_DAYS, today, validDate, addDays, futureRange, presetRange, textRange, normalize, expand, describe };
});
