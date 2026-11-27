/**
 * =========================================================================
 * 日常集 (ATOMIC LIFE) · iOS 桌面小组件 (Scriptable v2.1 交互版)
 * =========================================================================
 * 审美规范：高级极简 + 温润 Q 弹圆润字感 (SF Rounded + Ceramic / Obsidian Adaptive)
 *
 * 使用方式（任选其一，无需硬编码泄漏密钥）：
 *   1. 【推荐】桌面长按 Scriptable 小组件 → 编辑小组件 → Parameter 粘贴你的 FINANCE_INGEST_TOKEN
 *   2. 或在下方 WIDGET_TOKEN 填入你的 FINANCE_INGEST_TOKEN 后保存脚本
 *
 * 桌面分区交互（配合 1 个名为「日常集打卡」的 iOS 快捷指令）：
 *   - 轻点任意日程卡片 → 直接勾选完成 / 取消完成并同步服务器
 *   - 轻点「💧 喝水」胶囊 → 自动 +250ml（或 +1杯）并刷新进度条
 *   - 轻点任意习惯胶囊 → 直接打卡 / +1 计数
 *   - 轻点顶部「日常集 ↗」或底部状态条 → 直接打开日常集
 *
 * 支持尺寸：大号 (4×4 Large，推荐) / 中号 (4×2 Medium) 自动适配
 * =========================================================================
 */

const SERVER_URL = "https://your-atom-server.example.com";
const WIDGET_TOKEN = "请填入你的FINANCE_INGEST_TOKEN";
const SHORTCUT_NAME = "日常集打卡";
// 外观主题："auto" 跟随系统深浅色 | "light" 始终温润陶瓷白 | "dark" 始终深空黑
const FORCE_THEME = "auto";

function buildActionUrl(command) {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${encodeURIComponent(command)}`;
}

function pickColor(lightHex, darkHex, alpha = 1) {
  const light = new Color(lightHex, alpha);
  const dark = new Color(darkHex, alpha);
  if (FORCE_THEME === "light") return light;
  if (FORCE_THEME === "dark") return dark;
  return Color.dynamic(light, dark);
}

// 自适应昼夜双色板：浅色温润陶瓷纸感，深色邃黑磨砂玻璃感
const PALETTE = {
  bgTop: pickColor("#FBF9F5", "#121318"),
  bgBottom: pickColor("#F4F0E8", "#0C0D11"),
  surface: pickColor("#FFFFFF", "#1B1D25", 0.92),
  surfaceSoft: pickColor("#F2EEE6", "#161820", 0.78),
  border: pickColor("#E6DFD3", "#2B2E3B", 0.85),
  divider: pickColor("#DED6C8", "#262936", 0.75),

  ink: pickColor("#191816", "#F6F5F1"),
  inkSub: pickColor("#6E6A63", "#9A9DA9"),
  inkMute: pickColor("#A49F96", "#5E6270"),

  coral: pickColor("#F26444", "#FF7A5C"),
  coralTint: pickColor("#F26444", "#FF7A5C", 0.14),
  aqua: pickColor("#0EA5E9", "#38BDF8"),
  aquaTint: pickColor("#0EA5E9", "#38BDF8", 0.14),
  mint: pickColor("#10B981", "#34D399"),
  mintTint: pickColor("#10B981", "#34D399", 0.14),
  amber: pickColor("#D97706", "#FBBF24"),
  amberTint: pickColor("#F59E0B", "#FBBF24", 0.14),
  lavender: pickColor("#8B5CF6", "#A78BFA"),
  rose: pickColor("#F43F5E", "#FB7185"),
  track: pickColor("#E8E3D9", "#272A36")
};

async function main() {
  const widget = await createWidget();
  if (typeof config !== "undefined" && (config.runsInWidget || config.runsWithSiri)) {
    Script.setWidget(widget);
  } else if (typeof widget.presentLarge === "function") {
    await widget.presentLarge();
  }
  if (typeof Script !== "undefined" && typeof Script.complete === "function") {
    Script.complete();
  }
}

function resolveToken() {
  const param = (typeof args !== "undefined" && args && (args.widgetParameter || args.shortcutParameter))
    ? String(args.widgetParameter || args.shortcutParameter).trim()
    : "";
  if (param && param.length >= 12) return param;
  const fallback = String(WIDGET_TOKEN || "").trim();
  if (fallback && !fallback.includes("请填入")) return fallback;
  return "";
}

async function createWidget() {
  const family = (typeof config !== "undefined" && config.widgetFamily) || "large";
  const widget = new ListWidget();
  widget.url = SERVER_URL;
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  // 柔和渐变背景（高级简约纸感 / 深空磨砂）
  const bgGradient = new LinearGradient();
  bgGradient.locations = [0, 1];
  bgGradient.colors = [PALETTE.bgTop, PALETTE.bgBottom];
  widget.backgroundGradient = bgGradient;
  widget.setPadding(15, 16, 14, 16);

  const token = resolveToken();
  if (!token) {
    return renderNoticeWidget(
      widget,
      "🫧 连接日常集",
      "长按此小组件 → 编辑小组件 → 在 Parameter 中粘贴你的 FINANCE_INGEST_TOKEN 即可同步今日日程、习惯与 Apple Health。"
    );
  }

  const data = await fetchWidgetPayload(token);
  if (!data || !data.success) {
    const errTip = data && data.status === 401
      ? "Token 校验失败（401），请检查小组件 Parameter 中的 FINANCE_INGEST_TOKEN 是否与服务器一致。"
      : "暂时无法连接服务器，请稍后自动刷新或轻点打开日常集。";
    return renderNoticeWidget(widget, "☁️ 同步暂缓", errTip);
  }

  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const habits = Array.isArray(data.habits) ? data.habits : [];
  const fitness = data.fitness || { steps: 0, burn_calories: 0, duration: 0, synced: false };

  const waterHabit = habits.find(h => String(h.name || "").includes("水"));
  const normalHabits = habits.filter(h => h !== waterHabit);

  // ====================================================
  // Header: 圆润极简日期 + Apple Health 呼吸感胶囊
  // ====================================================
  renderHeader(widget, fitness, tasks);
  widget.addSpacer(family === "medium" ? 8 : 10);

  if (family === "medium") {
    renderMediumBody(widget, tasks, waterHabit, normalHabits);
    return widget;
  }

  // ====================================================
  // Large 4×4 Body: 左时间轴 + 细丝分隔 + 右健康习惯胶囊
  // ====================================================
  const body = widget.addStack();
  body.layoutHorizontally();
  body.topAlignContent();

  // 左栏：今日时间轴
  const leftCol = body.addStack();
  leftCol.layoutVertically();
  leftCol.spacing = 7;

  const leftHead = leftCol.addStack();
  leftHead.layoutHorizontally();
  leftHead.centerAlignContent();
  const leftTitle = leftHead.addText("TODAY · 日程");
  leftTitle.font = Font.boldRoundedSystemFont(9.5);
  leftTitle.textColor = PALETTE.inkMute;
  leftHead.addSpacer();
  const doneTasks = tasks.filter(t => t.done).length;
  const taskCounter = leftHead.addText(tasks.length ? `${doneTasks}/${tasks.length}` : "留白");
  taskCounter.font = Font.boldRoundedSystemFont(9.5);
  taskCounter.textColor = PALETTE.coral;

  if (tasks.length === 0) {
    const emptyCard = leftCol.addStack();
    emptyCard.layoutVertically();
    emptyCard.backgroundColor = PALETTE.surface;
    emptyCard.cornerRadius = 14;
    emptyCard.borderWidth = 1;
    emptyCard.borderColor = PALETTE.border;
    emptyCard.setPadding(16, 12, 16, 12);
    emptyCard.spacing = 4;

    const eIcon = emptyCard.addText("🫧");
    eIcon.font = Font.systemFont(18);
    const eMain = emptyCard.addText("今日留白");
    eMain.font = Font.boldRoundedSystemFont(12);
    eMain.textColor = PALETTE.ink;
    const eSub = emptyCard.addText("按自己的节奏慢慢来");
    eSub.font = Font.systemFont(10);
    eSub.textColor = PALETTE.inkSub;
  } else {
    const nextPendingIndex = tasks.findIndex(t => !t.done);
    for (let i = 0; i < Math.min(4, tasks.length); i++) {
      renderTimelineCard(leftCol, tasks[i], i === nextPendingIndex);
    }
    if (tasks.length <= 2) {
      leftCol.addSpacer();
      const calmCard = leftCol.addStack();
      calmCard.layoutVertically();
      calmCard.backgroundColor = PALETTE.surfaceSoft;
      calmCard.cornerRadius = 13;
      calmCard.borderWidth = 1;
      calmCard.borderColor = PALETTE.border;
      calmCard.setPadding(10, 10, 10, 10);
      calmCard.spacing = 3;
      calmCard.url = SERVER_URL;

      const allDone = tasks.every(t => t.done);
      const cTitle = calmCard.addText(allDone ? "✨ 今日日程已完成" : "🫧 留白时段");
      cTitle.font = Font.boldRoundedSystemFont(10.5);
      cTitle.textColor = allDone ? PALETTE.mint : PALETTE.inkSub;
      const cSub = calmCard.addText(allDone ? "轻点打开日常集规划明日 ↗" : "轻点这里添加新日程 ↗");
      cSub.font = Font.mediumRoundedSystemFont(8.5);
      cSub.textColor = PALETTE.inkMute;
    }
  }

  // 中轴极细呼吸分隔线
  body.addSpacer(10);
  const divider = body.addStack();
  divider.backgroundColor = PALETTE.divider;
  divider.size = new Size(1, 250);
  body.addSpacer(10);

  // 右栏：液态喝水 + 习惯胶囊 + 晚间状态
  const rightCol = body.addStack();
  rightCol.layoutVertically();
  rightCol.spacing = 5.5;

  const rightHead = rightCol.addStack();
  rightHead.layoutHorizontally();
  rightHead.centerAlignContent();
  const rightTitle = rightHead.addText("PULSE · 习惯");
  rightTitle.font = Font.boldRoundedSystemFont(9.5);
  rightTitle.textColor = PALETTE.inkMute;
  rightHead.addSpacer();
  const doneHabits = habits.filter(h => h.done).length;
  const habitCounter = rightHead.addText(`${doneHabits}/${habits.length}`);
  habitCounter.font = Font.boldRoundedSystemFont(9.5);
  habitCounter.textColor = PALETTE.mint;

  // 1. 液态喝水进度胶囊
  renderWaterCapsule(rightCol, waterHabit);

  // 2. 习惯微胶囊列表（最多展示 4 条常规习惯，配合喝水共完整展示 5 项习惯）
  const showHabits = normalHabits.slice(0, 4);
  if (showHabits.length === 0) {
    const hint = rightCol.addStack();
    hint.backgroundColor = PALETTE.surfaceSoft;
    hint.cornerRadius = 12;
    hint.setPadding(8, 10, 8, 10);
    const ht = hint.addText("✨ 轻点打开日常集添加习惯");
    ht.font = Font.systemFont(10);
    ht.textColor = PALETTE.inkSub;
  } else {
    for (const h of showHabits) {
      renderHabitPill(rightCol, h);
    }
  }

  rightCol.addSpacer();

  // 3. 底部 Apple Health / 晚安轻提示胶囊
  renderFooterPulse(rightCol, fitness);

  return widget;
}

function renderHeader(widget, fitness, tasks) {
  const now = new Date();
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  header.url = SERVER_URL;

  // 圆润数字日期
  const dayNum = header.addText(String(now.getDate()).padStart(2, "0"));
  dayNum.font = Font.heavyRoundedSystemFont(28);
  dayNum.textColor = PALETTE.ink;

  header.addSpacer(7);

  const dateCol = header.addStack();
  dateCol.layoutVertically();
  dateCol.spacing = 1;

  const topLine = dateCol.addStack();
  topLine.layoutHorizontally();
  topLine.centerAlignContent();
  topLine.spacing = 5;

  const wkText = topLine.addText(weekdays[now.getDay()]);
  wkText.font = Font.boldRoundedSystemFont(12);
  wkText.textColor = PALETTE.ink;

  const brandBadge = topLine.addStack();
  brandBadge.backgroundColor = PALETTE.coralTint;
  brandBadge.cornerRadius = 6;
  brandBadge.setPadding(1.5, 5, 1.5, 5);
  const brandLabel = brandBadge.addText("日常集 ↗");
  brandLabel.font = Font.boldRoundedSystemFont(8.5);
  brandLabel.textColor = PALETTE.coral;

  const monthText = dateCol.addText(`${now.getMonth() + 1}月 · ${tasks.filter(t => !t.done).length} 待办`);
  monthText.font = Font.mediumRoundedSystemFont(9.5);
  monthText.textColor = PALETTE.inkSub;

  header.addSpacer();

  // 右侧 Apple Health 活力微胶囊
  const healthPill = header.addStack();
  healthPill.layoutHorizontally();
  healthPill.centerAlignContent();
  healthPill.backgroundColor = PALETTE.surface;
  healthPill.cornerRadius = 14;
  healthPill.borderWidth = 1;
  healthPill.borderColor = PALETTE.border;
  healthPill.setPadding(5, 9, 5, 9);
  healthPill.spacing = 6;

  const stepsNum = Number(fitness.steps) || 0;
  const burnNum = Number(fitness.burn_calories) || 0;
  const stepsLabel = stepsNum >= 1000 ? `${(stepsNum / 1000).toFixed(1)}k` : String(stepsNum);

  const burnTxt = healthPill.addText(`🔥${burnNum}`);
  burnTxt.font = Font.boldRoundedSystemFont(10.5);
  burnTxt.textColor = burnNum > 0 ? PALETTE.coral : PALETTE.inkMute;

  const stepTxt = healthPill.addText(`👟${stepsLabel}`);
  stepTxt.font = Font.boldRoundedSystemFont(10.5);
  stepTxt.textColor = stepsNum > 0 ? PALETTE.ink : PALETTE.inkMute;
}

function renderTimelineCard(container, task, isCurrentFocus) {
  const card = container.addStack();
  card.layoutHorizontally();
  card.centerAlignContent();
  card.backgroundColor = task.done ? PALETTE.surfaceSoft : PALETTE.surface;
  card.cornerRadius = 13;
  card.borderWidth = isCurrentFocus ? 1.2 : 1;
  card.borderColor = isCurrentFocus ? PALETTE.coral : PALETTE.border;
  card.setPadding(7, 9, 7, 9);
  card.spacing = 7;
  if (task && task.id) {
    card.url = buildActionUrl(`toggle_task:${task.id}`);
  }

  // 状态圆点（Q 弹极简信号灯）
  const dot = card.addStack();
  dot.size = new Size(7, 7);
  dot.cornerRadius = 3.5;
  dot.backgroundColor = task.done
    ? PALETTE.mint
    : (isCurrentFocus ? PALETTE.coral : PALETTE.inkMute);

  const info = card.addStack();
  info.layoutVertically();
  info.spacing = 1.5;

  const title = info.addText(task.title || "未命名日程");
  title.font = Font.boldRoundedSystemFont(11);
  title.textColor = task.done ? PALETTE.inkMute : PALETTE.ink;
  title.lineLimit = 1;

  const timeStr = task.start_time && task.end_time
    ? `${task.start_time}–${task.end_time}`
    : (task.start_time || task.time || "全天");
  const subText = info.addText(task.duration ? `${timeStr} · ${task.duration}m` : timeStr);
  subText.font = Font.mediumRoundedSystemFont(8.5);
  subText.textColor = isCurrentFocus ? PALETTE.coral : PALETTE.inkSub;
  subText.lineLimit = 1;

  card.addSpacer();

  const checkMark = card.addText(task.done ? "✓" : "○");
  checkMark.font = Font.boldRoundedSystemFont(10.5);
  checkMark.textColor = task.done
    ? PALETTE.mint
    : (isCurrentFocus ? PALETTE.coral : PALETTE.inkMute);
}

function renderWaterCapsule(container, waterHabit) {
  const cur = waterHabit ? Number(waterHabit.value || 0) : 0;
  const tgt = waterHabit ? Number(waterHabit.target || 2000) : 2000;
  const pct = Math.min(1, Math.max(0, tgt > 0 ? cur / tgt : 0));

  const card = container.addStack();
  card.layoutVertically();
  card.backgroundColor = PALETTE.surface;
  card.cornerRadius = 14;
  card.borderWidth = 1;
  card.borderColor = PALETTE.border;
  card.setPadding(8, 10, 8, 10);
  card.spacing = 6;
  card.url = buildActionUrl(`add_water:${waterHabit && waterHabit.id ? waterHabit.id : "water"}`);

  const top = card.addStack();
  top.layoutHorizontally();
  top.centerAlignContent();
  const title = top.addText("💧 喝水");
  title.font = Font.boldRoundedSystemFont(10.5);
  title.textColor = PALETTE.ink;
  top.addSpacer();

  const valBadge = top.addStack();
  valBadge.backgroundColor = PALETTE.aquaTint;
  valBadge.cornerRadius = 7;
  valBadge.setPadding(1.5, 5.5, 1.5, 5.5);
  const valTxt = valBadge.addText(`${cur}/${tgt} +`);
  valTxt.font = Font.boldRoundedSystemFont(8.5);
  valTxt.textColor = PALETTE.aqua;

  // 高清圆角液态进度胶囊 (DrawContext 避免硬角锯齿)
  const barImg = card.addImage(drawCapsuleBar(132, 7, pct));
  barImg.imageSize = new Size(132, 7);
}

function drawCapsuleBar(width, height, pct) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const r = height / 2;
  const trackPath = new Path();
  trackPath.addRoundedRect(new Rect(0, 0, width, height), r, r);
  ctx.addPath(trackPath);
  ctx.setFillColor(PALETTE.track);
  ctx.fillPath();

  const fillW = Math.max(pct > 0 ? height : 0, Math.round(width * pct));
  if (fillW > 0) {
    const fillPath = new Path();
    fillPath.addRoundedRect(new Rect(0, 0, fillW, height), r, r);
    ctx.addPath(fillPath);
    ctx.setFillColor(pct >= 1 ? PALETTE.mint : PALETTE.aqua);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function resolveHabitColor(token, done) {
  if (done) return PALETTE.mint;
  const key = String(token || "").trim().toLowerCase();
  const map = {
    sage: PALETTE.mint,
    mint: PALETTE.mint,
    green: PALETTE.mint,
    sky: PALETTE.aqua,
    blue: PALETTE.aqua,
    aqua: PALETTE.aqua,
    coral: PALETTE.coral,
    orange: PALETTE.coral,
    amber: PALETTE.amber,
    gold: PALETTE.amber,
    yellow: PALETTE.amber,
    lavender: PALETTE.lavender,
    purple: PALETTE.lavender,
    rose: PALETTE.rose,
    pink: PALETTE.rose,
    red: PALETTE.rose
  };
  return map[key] || PALETTE.amber;
}

function renderHabitPill(container, habit) {
  const card = container.addStack();
  card.layoutHorizontally();
  card.centerAlignContent();
  card.backgroundColor = habit.done ? PALETTE.surfaceSoft : PALETTE.surface;
  card.cornerRadius = 12;
  card.borderWidth = 1;
  card.borderColor = PALETTE.border;
  card.setPadding(5, 9, 5, 9);
  card.spacing = 6;
  if (habit && habit.id) {
    card.url = buildActionUrl(`toggle_habit:${habit.id}`);
  }

  const rawIcon = String(habit.icon || "").trim();
  const isColorToken = !rawIcon || /^[a-z0-9_-]+$/i.test(rawIcon);
  if (isColorToken) {
    const dot = card.addStack();
    dot.size = new Size(7, 7);
    dot.cornerRadius = 3.5;
    dot.backgroundColor = resolveHabitColor(rawIcon, habit.done);
  } else {
    const icon = card.addText(rawIcon);
    icon.font = Font.systemFont(11);
  }

  const name = card.addText(habit.name || "习惯");
  name.font = Font.boldRoundedSystemFont(10.5);
  name.textColor = habit.done ? PALETTE.inkMute : PALETTE.ink;
  name.lineLimit = 1;

  card.addSpacer();

  const pill = card.addStack();
  pill.backgroundColor = habit.done ? PALETTE.mintTint : PALETTE.amberTint;
  pill.cornerRadius = 7;
  pill.setPadding(2, 5.5, 2, 5.5);

  const label = pill.addText(habit.done ? "✓" : `${habit.value}/${habit.target || 1}`);
  label.font = Font.boldRoundedSystemFont(8.5);
  label.textColor = habit.done ? PALETTE.mint : PALETTE.amber;
}

function renderFooterPulse(container, fitness) {
  const hr = new Date().getHours();
  const card = container.addStack();
  card.layoutHorizontally();
  card.centerAlignContent();
  card.backgroundColor = PALETTE.surfaceSoft;
  card.cornerRadius = 12;
  card.borderWidth = 1;
  card.borderColor = PALETTE.border;
  card.setPadding(5, 9, 5, 9);
  card.spacing = 6;
  card.url = SERVER_URL;

  const isNight = hr >= 22 || hr < 5;
  const emoji = card.addText(isNight ? "🌙" : (fitness.synced ? "🍏" : "✨"));
  emoji.font = Font.systemFont(11);

  let msg = "打开日常集";
  if (isNight) msg = "23:30 前入睡 · 好梦";
  else if (fitness.duration > 0) msg = `运动 ${fitness.duration}m · 打开`;
  else if (fitness.synced) msg = "健康已同步 · 打开";

  const txt = card.addText(msg);
  txt.font = Font.mediumRoundedSystemFont(9);
  txt.textColor = PALETTE.inkSub;
  txt.lineLimit = 1;

  card.addSpacer();

  const openArrow = card.addText("↗");
  openArrow.font = Font.boldRoundedSystemFont(9.5);
  openArrow.textColor = PALETTE.inkMute;
}

function renderMediumBody(widget, tasks, waterHabit, normalHabits) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.spacing = 10;

  const left = row.addStack();
  left.layoutVertically();
  left.spacing = 5;
  const nextTasks = tasks.filter(t => !t.done).slice(0, 2);
  if (nextTasks.length === 0) {
    const t = left.addText("🫧 今日待办已清空");
    t.font = Font.boldRoundedSystemFont(11);
    t.textColor = PALETTE.inkSub;
  } else {
    for (let i = 0; i < nextTasks.length; i++) {
      renderTimelineCard(left, nextTasks[i], i === 0);
    }
  }

  const right = row.addStack();
  right.layoutVertically();
  right.spacing = 5;
  renderWaterCapsule(right, waterHabit);
  if (normalHabits[0]) renderHabitPill(right, normalHabits[0]);
}

function renderNoticeWidget(widget, titleText, descText) {
  widget.addSpacer();
  const card = widget.addStack();
  card.layoutVertically();
  card.backgroundColor = PALETTE.surface;
  card.cornerRadius = 18;
  card.borderWidth = 1;
  card.borderColor = PALETTE.border;
  card.setPadding(16, 16, 16, 16);
  card.spacing = 6;

  const t = card.addText(titleText);
  t.font = Font.boldRoundedSystemFont(15);
  t.textColor = PALETTE.ink;

  const d = card.addText(descText);
  d.font = Font.systemFont(11);
  d.textColor = PALETTE.inkSub;
  widget.addSpacer();
  return widget;
}

async function fetchWidgetPayload(token) {
  try {
    const req = new Request(`${SERVER_URL}/api/shortcut/widget`);
    req.method = "GET";
    req.timeoutInterval = 10;
    req.headers = {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/json"
    };
    const json = await req.loadJSON();
    const status = req.response ? req.response.statusCode : 200;
    if (status >= 400) return { success: false, status };
    return json;
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

main();
