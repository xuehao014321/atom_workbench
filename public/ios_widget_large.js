/**
 * =========================================================================
 * 日常集 (ATOMIC LIFE) · iOS 桌面大组件 (Scriptable 脚本)
 * =========================================================================
 * 风格规范：GitHub 顶流轻微毛玻璃质感 (iOS Translucent Glassmorphism)
 * 
 * 1. 【底色质感】支持半透明轻微毛玻璃模糊与微白反光边框
 * 2. 【左侧】iPhone 原生每小时时间轴 (Hourly Timeline)
 * 3. 【中间】1px 半透细线物理分割
 * 4. 【右侧】完整习惯全家桶 + 喝水进度条 + 睡眠备忘
 * =========================================================================
 */

// 你的云服务器 API 基础地址
const SERVER_URL = "http://192.0.2.1:3002";

// 苹果原生毛玻璃调色盘 (Apple Glass Palette)
const THEME = {
  bg: new Color("#121216", 0.88),             // 半透深邃毛玻璃底
  card: new Color("#FFFFFF", 0.08),           // 悬浮毛玻璃层
  cardMuted: new Color("#FFFFFF", 0.03),      // 淡化层
  textPrimary: new Color("#FFFFFF"),          // 纯白主字
  textSecondary: new Color("#FFFFFF", 0.65),  // 柔和副字
  textTertiary: new Color("#FFFFFF", 0.40),   // 辅助字
  border: new Color("#FFFFFF", 0.14),         // 微白光泽边框
  badgeDone: new Color("#FFFFFF", 0.10),      // 达成背景
  barBg: new Color("#FFFFFF", 0.12),          // 进度槽
  barFill: new Color("#FFFFFF")               // 纯白高光填充
};

// 启动渲染
if (config.runsInWidget) {
  const widget = await createWidget();
  Script.setWidget(widget);
  Script.complete();
} else {
  const widget = await createWidget();
  await widget.presentLarge();
  Script.complete();
}

/**
 * 组装大组件视图
 */
async function createWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = THEME.bg;
  widget.setPadding(14, 15, 14, 15);

  // 1. 获取网络数据
  const todayStr = getTodayDateString();
  const [tasks, habits, habitLogs] = await Promise.all([
    fetchData(`${SERVER_URL}/api/planner_tasks`),
    fetchData(`${SERVER_URL}/api/habits`),
    fetchData(`${SERVER_URL}/api/habit_logs`)
  ]);

  const taskList = Array.isArray(tasks) ? tasks : [];
  const habitList = Array.isArray(habits) ? habits : [];
  const habitLogList = Array.isArray(habitLogs) ? habitLogs : [];

  // 筛选今天任务并按开始时间排序
  const todayTasks = taskList
    .filter(t => t && t.date === todayStr)
    .sort((a, b) => (a.start_time || a.time || "99:99").localeCompare(b.start_time || b.time || "99:99"));

  // 组装习惯完成数据
  const todayLogsMap = {};
  habitLogList.filter(l => l && l.date === todayStr).forEach(l => {
    todayLogsMap[l.habit_id] = l;
  });

  const habitsWithProgress = habitList.map(h => {
    const log = todayLogsMap[h.id];
    const value = log ? (log.value || 0) : 0;
    const isDone = log ? (log.done === 1 || value >= (h.target || 1)) : false;
    return { ...h, currentVal: value, isDone };
  });

  const waterHabit = habitsWithProgress.find(h => (h.name || '').includes('水'));
  const normalHabits = habitsWithProgress.filter(h => h !== waterHabit);

  // ----------------------------------------------------
  // Header: 顶部标题栏 + 黑白醒目日期
  // ----------------------------------------------------
  const now = new Date();
  const days = ['周日','周一','周二','周三','周四','周五','周六'];
  
  const headerStack = widget.addStack();
  headerStack.layoutHorizontally();
  headerStack.centerAlignContent();

  const numText = headerStack.addText(String(now.getDate()));
  numText.font = Font.boldSystemFont(24);
  numText.textColor = THEME.textPrimary;

  headerStack.addSpacer(5);

  const dayText = headerStack.addText(days[now.getDay()]);
  dayText.font = Font.boldSystemFont(13);
  dayText.textColor = THEME.textPrimary;

  headerStack.addSpacer(6);

  const brandPill = headerStack.addStack();
  brandPill.backgroundColor = THEME.textPrimary;
  brandPill.cornerRadius = 5;
  brandPill.setPadding(2, 6, 2, 6);
  const brandPillText = brandPill.addText("日常集");
  brandPillText.font = Font.boldSystemFont(9.5);
  brandPillText.textColor = new Color("#000000");

  headerStack.addSpacer();

  const metaText = headerStack.addText(`${now.getMonth() + 1}月${now.getDate()}日`);
  metaText.font = Font.mediumSystemFont(11);
  metaText.textColor = THEME.textSecondary;

  widget.addSpacer(8);

  // ----------------------------------------------------
  // Body: 左右双栏结构，显式中轴线彻底区分
  // ----------------------------------------------------
  const bodyStack = widget.addStack();
  bodyStack.layoutHorizontally();
  bodyStack.spacing = 0;

  // ===== 左栏：iPhone 原生每小时时间轴 (占 53% 宽度) =====
  const leftCol = bodyStack.addStack();
  leftCol.layoutVertically();
  leftCol.spacing = 6;

  const leftTitle = leftCol.addText("时间轴 · 日程");
  leftTitle.font = Font.boldSystemFont(10);
  leftTitle.textColor = THEME.textTertiary;

  if (todayTasks.length === 0) {
    const emptyBox = leftCol.addStack();
    emptyBox.backgroundColor = THEME.card;
    emptyBox.cornerRadius = 10;
    emptyBox.borderWidth = 1;
    emptyBox.borderColor = THEME.border;
    emptyBox.setPadding(14, 10, 14, 10);
    const emptyText = emptyBox.addText("今日暂无日程\n尽情享受慢生活～");
    emptyText.font = Font.systemFont(11);
    emptyText.textColor = THEME.textSecondary;
  } else {
    for (const task of todayTasks.slice(0, 4)) {
      renderHourlyEvent(leftCol, task);
    }
  }

  // ===== 中轴显式分割线 =====
  bodyStack.addSpacer(8);
  const divider = bodyStack.addStack();
  divider.backgroundColor = THEME.border;
  divider.size = new Size(1, 0); // 1px 细线
  bodyStack.addSpacer(10);

  // ===== 右栏：习惯追踪全家桶 + 喝水 + 睡眠 (占 45% 宽度) =====
  const rightCol = bodyStack.addStack();
  rightCol.layoutVertically();
  rightCol.spacing = 6;

  const rightTitle = rightCol.addText("习惯 · 健康");
  rightTitle.font = Font.boldSystemFont(10);
  rightTitle.textColor = THEME.textTertiary;

  // 1. 喝水卡片
  renderWaterWidget(rightCol, waterHabit);

  // 2. 习惯打卡列表
  for (const h of normalHabits.slice(0, 3)) {
    renderHabitItem(rightCol, h);
  }

  rightCol.addSpacer();

  // 3. 睡眠健康提醒
  renderSleepBox(rightCol);

  return widget;
}

/**
 * 渲染左侧毛玻璃时间轴事件
 */
function renderHourlyEvent(container, task) {
  const row = container.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 6;

  const start = task.start_time || (task.time ? task.time.split('-')[0] : "全天");

  // 时间刻度轴
  const axis = row.addStack();
  axis.layoutVertically();
  axis.size = new Size(34, 0);
  const timeLabel = axis.addText(start);
  timeLabel.font = Font.boldSystemFont(10);
  timeLabel.textColor = task.done === 1 ? THEME.textTertiary : THEME.textSecondary;

  // 悬浮半透明毛玻璃卡片
  const card = row.addStack();
  card.layoutVertically();
  card.backgroundColor = task.done === 1 ? THEME.cardMuted : THEME.card;
  card.cornerRadius = 8;
  card.borderWidth = 1;
  card.borderColor = THEME.border;
  card.setPadding(4, 7, 4, 7);

  const title = card.addText(task.title || "未命名待办");
  title.font = Font.boldSystemFont(11);
  title.textColor = task.done === 1 ? THEME.textTertiary : THEME.textPrimary;
  title.lineLimit = 1;

  let rangeStr = "";
  if (task.start_time && task.end_time) rangeStr = `${task.start_time} - ${task.end_time}`;
  else if (task.time) rangeStr = task.time;
  if (task.duration) rangeStr += ` · ${task.duration}m`;

  if (rangeStr) {
    const rangeText = card.addText(rangeStr);
    rangeText.font = Font.systemFont(8.5);
    rangeText.textColor = THEME.textSecondary;
  }
}

/**
 * 渲染右侧毛玻璃喝水卡片
 */
function renderWaterWidget(container, waterHabit) {
  const card = container.addStack();
  card.layoutVertically();
  card.backgroundColor = THEME.card;
  card.cornerRadius = 10;
  card.borderWidth = 1;
  card.borderColor = THEME.border;
  card.setPadding(6, 8, 6, 8);
  card.spacing = 3;

  const top = card.addStack();
  top.layoutHorizontally();
  const title = top.addText("💧 每日喝水");
  title.font = Font.boldSystemFont(10.5);
  title.textColor = THEME.textPrimary;
  top.addSpacer();

  const cur = waterHabit ? waterHabit.currentVal : 1500;
  const tgt = waterHabit ? (waterHabit.target || 2000) : 2000;
  const val = top.addText(`${cur}/${tgt}ml`);
  val.font = Font.boldSystemFont(9.5);
  val.textColor = THEME.textPrimary;

  // 进度条
  const bar = card.addStack();
  bar.backgroundColor = THEME.barBg;
  bar.cornerRadius = 3;
  bar.size = new Size(0, 5);
  
  const pct = Math.min(1, Math.max(0, cur / tgt));
  const fill = bar.addStack();
  fill.backgroundColor = THEME.barFill;
  fill.cornerRadius = 3;
  fill.size = new Size(Math.floor(120 * pct), 5);
}

/**
 * 渲染右侧习惯项
 */
function renderHabitItem(container, habit) {
  const card = container.addStack();
  card.layoutHorizontally();
  card.centerAlignContent();
  card.backgroundColor = habit.isDone ? THEME.cardMuted : THEME.card;
  card.cornerRadius = 9;
  card.borderWidth = 1;
  card.borderColor = THEME.border;
  card.setPadding(4, 7, 4, 7);
  card.spacing = 4;

  const icon = card.addText(habit.icon || "✨");
  icon.font = Font.systemFont(10);
  const name = card.addText(habit.name || "习惯");
  name.font = Font.mediumSystemFont(10.5);
  name.textColor = habit.isDone ? THEME.textSecondary : THEME.textPrimary;
  name.lineLimit = 1;
  card.addSpacer();

  const badge = card.addText(habit.isDone ? "达成 ✓" : `${habit.currentVal}/${habit.target || 1}`);
  badge.font = Font.boldSystemFont(8.5);
  badge.textColor = habit.isDone ? THEME.textSecondary : THEME.textPrimary;
}

/**
 * 渲染毛玻璃睡眠备忘
 */
function renderSleepBox(container) {
  const card = container.addStack();
  card.layoutVertically();
  card.backgroundColor = THEME.card;
  card.cornerRadius = 10;
  card.borderWidth = 1;
  card.borderColor = THEME.border;
  card.setPadding(6, 8, 6, 8);
  card.spacing = 2;

  const head = card.addStack();
  head.layoutHorizontally();
  head.spacing = 3;
  const moon = head.addText("🌙 睡眠备忘");
  moon.font = Font.boldSystemFont(9.5);
  moon.textColor = THEME.textPrimary;

  const now = new Date();
  const hr = now.getHours();
  let tip = "建议 23:30 前入睡，保证 8 小时精力";
  if (hr >= 22) tip = "已进入睡前预备期，远离蓝光准备入眠～";

  const tipText = card.addText(tip);
  tipText.font = Font.systemFont(8.5);
  tipText.textColor = THEME.textSecondary;
  tipText.lineLimit = 2;
}

function getTodayDateString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function fetchData(url) {
  try {
    const req = new Request(url);
    req.timeoutInterval = 8;
    const res = await req.loadJSON();
    return Array.isArray(res) ? res : [];
  } catch (e) {
    return [];
  }
}
