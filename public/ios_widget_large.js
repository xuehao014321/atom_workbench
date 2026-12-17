/**
 * 日常集 (ATOMIC LIFE) · iOS 桌面小组件 (Scriptable v2.1 交互版)
 */
const SERVER_URL = "https://your-atom-server.example.com";
const WIDGET_TOKEN = "请填入你的FINANCE_INGEST_TOKEN";
const SHORTCUT_NAME = "日常集打卡";
const FORCE_THEME = "auto"; // "auto" | "light" | "dark"

const buildActionUrl = (cmd) => `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${encodeURIComponent(cmd)}`;
const pickColor = (lightHex, darkHex, alpha = 1) => {
  const light = new Color(lightHex, alpha), dark = new Color(darkHex, alpha);
  return FORCE_THEME === "light" ? light : FORCE_THEME === "dark" ? dark : Color.dynamic(light, dark);
};

const PALETTE = {
  bgTop: pickColor("#FBF9F5", "#121318"), bgBottom: pickColor("#F4F0E8", "#0C0D11"),
  surface: pickColor("#FFFFFF", "#1B1D25", 0.92), surfaceSoft: pickColor("#F2EEE6", "#161820", 0.78),
  border: pickColor("#E6DFD3", "#2B2E3B", 0.85), divider: pickColor("#DED6C8", "#262936", 0.75),
  ink: pickColor("#191816", "#F6F5F1"), inkSub: pickColor("#6E6A63", "#9A9DA9"), inkMute: pickColor("#A49F96", "#5E6270"),
  coral: pickColor("#F26444", "#FF7A5C"), coralTint: pickColor("#F26444", "#FF7A5C", 0.14),
  aqua: pickColor("#0EA5E9", "#38BDF8"), aquaTint: pickColor("#0EA5E9", "#38BDF8", 0.14),
  mint: pickColor("#10B981", "#34D399"), mintTint: pickColor("#10B981", "#34D399", 0.14),
  amber: pickColor("#D97706", "#FBBF24"), amberTint: pickColor("#F59E0B", "#FBBF24", 0.14),
  lavender: pickColor("#8B5CF6", "#A78BFA"), rose: pickColor("#F43F5E", "#FB7185"),
  track: pickColor("#E8E3D9", "#272A36")
};

function mkStack(parent, { horiz = true, vertical = false, align = "center", bg, radius, bw, bc, pad, spacing = 0, url } = {}) {
  const s = parent.addStack();
  if (vertical || !horiz) s.layoutVertically(); else s.layoutHorizontally();
  if (align === "center") s.centerAlignContent(); else if (align === "top") s.topAlignContent();
  if (bg) s.backgroundColor = bg;
  if (radius !== undefined) s.cornerRadius = radius;
  if (bw !== undefined) s.borderWidth = bw;
  if (bc) s.borderColor = bc;
  if (pad) s.setPadding(...pad);
  if (spacing) s.spacing = spacing;
  if (url) s.url = url;
  return s;
}

function addTxt(parent, text, font, color, limit) {
  const t = parent.addText(String(text));
  t.font = font;
  if (color) t.textColor = color;
  if (limit) t.lineLimit = limit;
  return t;
}

async function main() {
  const widget = await createWidget();
  if (typeof config !== "undefined" && (config.runsInWidget || config.runsWithSiri)) Script.setWidget(widget);
  else if (typeof widget.presentLarge === "function") await widget.presentLarge();
  if (typeof Script !== "undefined" && typeof Script.complete === "function") Script.complete();
}

function resolveToken() {
  const param = (typeof args !== "undefined" && args && (args.widgetParameter || args.shortcutParameter)) ? String(args.widgetParameter || args.shortcutParameter).trim() : "";
  if (param.length >= 12) return param;
  const fallback = String(WIDGET_TOKEN || "").trim();
  return fallback && !fallback.includes("请填入") ? fallback : "";
}

async function createWidget() {
  const family = (typeof config !== "undefined" && config.widgetFamily) || "large";
  const widget = new ListWidget();
  widget.url = SERVER_URL;
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  const bg = new LinearGradient();
  bg.locations = [0, 1];
  bg.colors = [PALETTE.bgTop, PALETTE.bgBottom];
  widget.backgroundGradient = bg;
  widget.setPadding(15, 16, 14, 16);

  const token = resolveToken();
  if (!token) return renderNoticeWidget(widget, "🫧 连接日常集", "长按此小组件 → 编辑小组件 → 在 Parameter 中粘贴你的 FINANCE_INGEST_TOKEN 即可同步今日日程、习惯与 Apple Health。");
  const data = await fetchWidgetPayload(token);
  if (!data || !data.success) {
    return renderNoticeWidget(widget, "☁️ 同步暂缓", data && data.status === 401 ? "Token 校验失败（401），请检查小组件 Parameter 中的 FINANCE_INGEST_TOKEN。" : "暂时无法连接服务器，请稍后自动刷新或轻点打开日常集。");
  }

  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const habits = Array.isArray(data.habits) ? data.habits : [];
  const fitness = data.fitness || { steps: 0, burn_calories: 0, duration: 0, synced: false };
  const waterHabit = habits.find(h => String(h.name || "").includes("水"));
  const normalHabits = habits.filter(h => h !== waterHabit);

  renderHeader(widget, fitness, tasks);
  widget.addSpacer(family === "medium" ? 8 : 10);
  if (family === "medium") {
    const row = mkStack(widget, { spacing: 10 });
    const left = mkStack(row, { vertical: true, spacing: 5, align: "none" });
    const nextTasks = tasks.filter(t => !t.done).slice(0, 2);
    if (!nextTasks.length) addTxt(left, "🫧 今日待办已清空", Font.boldRoundedSystemFont(11), PALETTE.inkSub);
    else nextTasks.forEach((t, i) => renderTimelineCard(left, t, i === 0));
    const right = mkStack(row, { vertical: true, spacing: 5, align: "none" });
    renderWaterCapsule(right, waterHabit);
    if (normalHabits[0]) renderHabitPill(right, normalHabits[0]);
    return widget;
  }

  const body = mkStack(widget, { align: "top" });
  const leftCol = mkStack(body, { vertical: true, spacing: 7, align: "none" });
  const leftHead = mkStack(leftCol);
  addTxt(leftHead, "TODAY · 日程", Font.boldRoundedSystemFont(9.5), PALETTE.inkMute);
  leftHead.addSpacer();
  addTxt(leftHead, tasks.length ? `${tasks.filter(t => t.done).length}/${tasks.length}` : "留白", Font.boldRoundedSystemFont(9.5), PALETTE.coral);

  if (!tasks.length) {
    const emptyCard = mkStack(leftCol, { vertical: true, align: "none", bg: PALETTE.surface, radius: 14, bw: 1, bc: PALETTE.border, pad: [16, 12, 16, 12], spacing: 4 });
    addTxt(emptyCard, "🫧", Font.systemFont(18));
    addTxt(emptyCard, "今日留白", Font.boldRoundedSystemFont(12), PALETTE.ink);
    addTxt(emptyCard, "按自己的节奏慢慢来", Font.systemFont(10), PALETTE.inkSub);
  } else {
    const nextPending = tasks.findIndex(t => !t.done);
    for (let i = 0; i < Math.min(4, tasks.length); i++) renderTimelineCard(leftCol, tasks[i], i === nextPending);
    if (tasks.length <= 2) {
      leftCol.addSpacer();
      const calm = mkStack(leftCol, { vertical: true, align: "none", bg: PALETTE.surfaceSoft, radius: 13, bw: 1, bc: PALETTE.border, pad: [10, 10, 10, 10], spacing: 3, url: SERVER_URL });
      const allDone = tasks.every(t => t.done);
      addTxt(calm, allDone ? "✨ 今日日程已完成" : "🫧 留白时段", Font.boldRoundedSystemFont(10.5), allDone ? PALETTE.mint : PALETTE.inkSub);
      addTxt(calm, allDone ? "轻点打开日常集规划明日 ↗" : "轻点这里添加新日程 ↗", Font.mediumRoundedSystemFont(8.5), PALETTE.inkMute);
    }
  }

  body.addSpacer(10);
  const divider = mkStack(body, { bg: PALETTE.divider, align: "none" });
  divider.size = new Size(1, 250);
  body.addSpacer(10);

  const rightCol = mkStack(body, { vertical: true, spacing: 5.5, align: "none" });
  const rightHead = mkStack(rightCol);
  addTxt(rightHead, "PULSE · 习惯", Font.boldRoundedSystemFont(9.5), PALETTE.inkMute);
  rightHead.addSpacer();
  addTxt(rightHead, `${habits.filter(h => h.done).length}/${habits.length}`, Font.boldRoundedSystemFont(9.5), PALETTE.mint);

  renderWaterCapsule(rightCol, waterHabit);
  const showHabits = normalHabits.slice(0, 4);
  if (!showHabits.length) {
    const hint = mkStack(rightCol, { bg: PALETTE.surfaceSoft, radius: 12, pad: [8, 10, 8, 10], align: "none" });
    addTxt(hint, "✨ 轻点打开日常集添加习惯", Font.systemFont(10), PALETTE.inkSub);
  } else {
    showHabits.forEach(h => renderHabitPill(rightCol, h));
  }
  rightCol.addSpacer();
  renderFooterPulse(rightCol, fitness);
  return widget;
}

function renderHeader(widget, fitness, tasks) {
  const now = new Date(), weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const header = mkStack(widget, { url: SERVER_URL });
  addTxt(header, String(now.getDate()).padStart(2, "0"), Font.heavyRoundedSystemFont(28), PALETTE.ink);
  header.addSpacer(7);

  const dateCol = mkStack(header, { vertical: true, spacing: 1, align: "none" });
  const topLine = mkStack(dateCol, { spacing: 5 });
  addTxt(topLine, weekdays[now.getDay()], Font.boldRoundedSystemFont(12), PALETTE.ink);
  const badge = mkStack(topLine, { bg: PALETTE.coralTint, radius: 6, pad: [1.5, 5, 1.5, 5], align: "none" });
  addTxt(badge, "日常集 ↗", Font.boldRoundedSystemFont(8.5), PALETTE.coral);
  addTxt(dateCol, `${now.getMonth() + 1}月 · ${tasks.filter(t => !t.done).length} 待办`, Font.mediumRoundedSystemFont(9.5), PALETTE.inkSub);
  header.addSpacer();

  const healthPill = mkStack(header, { bg: PALETTE.surface, radius: 14, bw: 1, bc: PALETTE.border, pad: [5, 9, 5, 9], spacing: 6 });
  const steps = Number(fitness.steps) || 0, burn = Number(fitness.burn_calories) || 0;
  addTxt(healthPill, `🔥${burn}`, Font.boldRoundedSystemFont(10.5), burn > 0 ? PALETTE.coral : PALETTE.inkMute);
  addTxt(healthPill, `👟${steps >= 1000 ? `${(steps / 1000).toFixed(1)}k` : steps}`, Font.boldRoundedSystemFont(10.5), steps > 0 ? PALETTE.ink : PALETTE.inkMute);
}

function renderTimelineCard(container, task, isFocus) {
  const card = mkStack(container, {
    bg: task.done ? PALETTE.surfaceSoft : PALETTE.surface, radius: 13,
    bw: isFocus ? 1.2 : 1, bc: isFocus ? PALETTE.coral : PALETTE.border, pad: [7, 9, 7, 9], spacing: 7,
    url: task && task.id ? buildActionUrl(`toggle_task:${task.id}`) : undefined
  });
  const dot = mkStack(card, { bg: task.done ? PALETTE.mint : (isFocus ? PALETTE.coral : PALETTE.inkMute), radius: 3.5, align: "none" });
  dot.size = new Size(7, 7);

  const info = mkStack(card, { vertical: true, spacing: 1.5, align: "none" });
  addTxt(info, task.title || "未命名日程", Font.boldRoundedSystemFont(11), task.done ? PALETTE.inkMute : PALETTE.ink, 1);
  const tStr = task.start_time && task.end_time ? `${task.start_time}–${task.end_time}` : (task.start_time || task.time || "全天");
  addTxt(info, task.duration ? `${tStr} · ${task.duration}m` : tStr, Font.mediumRoundedSystemFont(8.5), isFocus ? PALETTE.coral : PALETTE.inkSub, 1);
  card.addSpacer();
  addTxt(card, task.done ? "✓" : "○", Font.boldRoundedSystemFont(10.5), task.done ? PALETTE.mint : (isFocus ? PALETTE.coral : PALETTE.inkMute));
}

function renderWaterCapsule(container, waterHabit) {
  const cur = waterHabit ? Number(waterHabit.value || 0) : 0, tgt = waterHabit ? Number(waterHabit.target || 2000) : 2000;
  const pct = Math.min(1, Math.max(0, tgt > 0 ? cur / tgt : 0));
  const card = mkStack(container, {
    vertical: true, align: "none", bg: PALETTE.surface, radius: 14, bw: 1, bc: PALETTE.border,
    pad: [8, 10, 8, 10], spacing: 6, url: buildActionUrl(`add_water:${waterHabit?.id || "water"}`)
  });
  const top = mkStack(card);
  addTxt(top, "💧 喝水", Font.boldRoundedSystemFont(10.5), PALETTE.ink);
  top.addSpacer();
  const badge = mkStack(top, { bg: PALETTE.aquaTint, radius: 7, pad: [1.5, 5.5, 1.5, 5.5], align: "none" });
  addTxt(badge, `${cur}/${tgt} +`, Font.boldRoundedSystemFont(8.5), PALETTE.aqua);
  const bar = card.addImage(drawCapsuleBar(132, 7, pct));
  bar.imageSize = new Size(132, 7);
}

function drawCapsuleBar(w, h, pct) {
  const ctx = new DrawContext(), r = h / 2;
  ctx.size = new Size(w, h); ctx.opaque = false; ctx.respectScreenScale = true;
  const fill = (bw, color) => { const p = new Path(); p.addRoundedRect(new Rect(0, 0, bw, h), r, r); ctx.addPath(p); ctx.setFillColor(color); ctx.fillPath(); };
  fill(w, PALETTE.track);
  const fw = Math.max(pct > 0 ? h : 0, Math.round(w * pct));
  if (fw > 0) fill(fw, pct >= 1 ? PALETTE.mint : PALETTE.aqua);
  return ctx.getImage();
}

const HABIT_TONES = {
  sage: PALETTE.mint, mint: PALETTE.mint, green: PALETTE.mint, sky: PALETTE.aqua, blue: PALETTE.aqua, aqua: PALETTE.aqua,
  coral: PALETTE.coral, orange: PALETTE.coral, amber: PALETTE.amber, gold: PALETTE.amber, yellow: PALETTE.amber,
  lavender: PALETTE.lavender, purple: PALETTE.lavender, rose: PALETTE.rose, pink: PALETTE.rose, red: PALETTE.rose
};

function renderHabitPill(container, habit) {
  const card = mkStack(container, {
    bg: habit.done ? PALETTE.surfaceSoft : PALETTE.surface, radius: 12, bw: 1, bc: PALETTE.border,
    pad: [5, 9, 5, 9], spacing: 6, url: habit?.id ? buildActionUrl(`toggle_habit:${habit.id}`) : undefined
  });
  const rawIcon = String(habit.icon || "").trim();
  if (!rawIcon || /^[a-z0-9_-]+$/i.test(rawIcon)) {
    const dot = mkStack(card, { bg: habit.done ? PALETTE.mint : (HABIT_TONES[rawIcon.toLowerCase()] || PALETTE.amber), radius: 3.5, align: "none" });
    dot.size = new Size(7, 7);
  } else {
    addTxt(card, rawIcon, Font.systemFont(11));
  }
  addTxt(card, habit.name || "习惯", Font.boldRoundedSystemFont(10.5), habit.done ? PALETTE.inkMute : PALETTE.ink, 1);
  card.addSpacer();
  const pill = mkStack(card, { bg: habit.done ? PALETTE.mintTint : PALETTE.amberTint, radius: 7, pad: [2, 5.5, 2, 5.5], align: "none" });
  addTxt(pill, habit.done ? "✓" : `${habit.value}/${habit.target || 1}`, Font.boldRoundedSystemFont(8.5), habit.done ? PALETTE.mint : PALETTE.amber);
}

function renderFooterPulse(container, fitness) {
  const hr = new Date().getHours(), isNight = hr >= 22 || hr < 5;
  const card = mkStack(container, { bg: PALETTE.surfaceSoft, radius: 12, bw: 1, bc: PALETTE.border, pad: [5, 9, 5, 9], spacing: 6, url: SERVER_URL });
  addTxt(card, isNight ? "🌙" : (fitness.synced ? "🍏" : "✨"), Font.systemFont(11));
  const msg = isNight ? "23:30 前入睡 · 好梦" : (fitness.duration > 0 ? `运动 ${fitness.duration}m · 打开` : (fitness.synced ? "健康已同步 · 打开" : "打开日常集"));
  addTxt(card, msg, Font.mediumRoundedSystemFont(9), PALETTE.inkSub, 1);
  card.addSpacer();
  addTxt(card, "↗", Font.boldRoundedSystemFont(9.5), PALETTE.inkMute);
}

function renderNoticeWidget(widget, titleText, descText) {
  widget.addSpacer();
  const card = mkStack(widget, { vertical: true, align: "none", bg: PALETTE.surface, radius: 18, bw: 1, bc: PALETTE.border, pad: [16, 16, 16, 16], spacing: 6 });
  addTxt(card, titleText, Font.boldRoundedSystemFont(15), PALETTE.ink);
  addTxt(card, descText, Font.systemFont(11), PALETTE.inkSub);
  widget.addSpacer();
  return widget;
}

async function fetchWidgetPayload(token) {
  try {
    const req = new Request(`${SERVER_URL}/api/shortcut/widget`);
    req.method = "GET"; req.timeoutInterval = 10;
    req.headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const json = await req.loadJSON();
    const status = req.response ? req.response.statusCode : 200;
    return status >= 400 ? { success: false, status } : json;
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

main();
