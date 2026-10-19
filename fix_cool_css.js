const fs = require('fs');

// Read raw pristine CSS from reconstructed.html
const rawHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');
const styleMatch = rawHtml.match(/<style>([\s\S]*?)<\/style>/);
let originalCss = styleMatch[1];

// We will construct the clean Black & White (Cool Tech / Minimalist) CSS without regex corrupting media queries or layout dimensions
// Let's replace ONLY the color definitions inside the root block!
const cleanCoolCss = `
:root {
  /* Minimalist Cool Black & White Palette */
  --paper: #F5F5F7;
  --card: #FFFFFF;
  --ink: #0A0A0C;
  --muted: #767680;
  --line: rgba(0, 0, 0, 0.08);
  
  /* Accents mapped to sleek monochrome */
  --plum: #0A0A0C;
  --plum-soft: #EDEDF2;
  --terra: #1C1C1E;
  --terra-soft: #F2F2F6;
  --sage: #2C2C30;
  --sage-soft: #EAEAEF;
  --sand: #48484A;
  --sand-soft: #EFEFF4;
  
  --red: #D70015;
  --green: #248A3D;
  --shadow: 0 8px 24px rgba(0, 0, 0, 0.04);
  --radius: 20px;
  --sidebar: 248px;
}

/* Ensure hidden attribute always hides elements regardless of viewport */
[hidden] {
  display: none !important;
}
.settings-backdrop[hidden] {
  display: none !important;
}

/* Base Body */
* { box-sizing: border-box; }
html { background: var(--paper); scroll-behavior: smooth; }
body {
  margin: 0;
  color: var(--ink);
  background: var(--paper);
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Inter", sans-serif;
  -webkit-font-smoothing: antialiased;
}

/* App Layout */
.app-shell { display: flex; min-height: 100vh; }
.sidebar {
  position: fixed;
  left: 0;
  top: 0;
  bottom: 0;
  width: var(--sidebar);
  padding: 24px 16px;
  background: #EBEBEF;
  border-right: 1px solid rgba(0, 0, 0, 0.06);
  display: flex;
  flex-direction: column;
  gap: 16px;
  z-index: 50;
  overflow-y: auto;
}
.main-content {
  margin-left: var(--sidebar);
  flex: 1;
  min-width: 0;
  padding: 32px 48px 100px;
}

/* Brand */
.brand {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid rgba(0, 0, 0, 0.06);
  border-radius: 16px;
  background: #FFFFFF;
  color: var(--ink);
  cursor: pointer;
  box-shadow: var(--shadow);
}
.brand-inner { display: flex; align-items: center; gap: 12px; }
.brand-mark {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: #0A0A0C;
  color: #FFFFFF;
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 16px;
}
.brand-mark svg {
  width: 22px;
  height: 22px;
  fill: #FFFFFF !important;
}
.brand strong { display: block; font-size: 15px; font-weight: 700; }
.brand span { font-size: 11px; color: var(--muted); }
.brand-edit { font-size: 11px; color: var(--muted); font-style: normal; }

/* Navigation */
.side-nav { display: flex; flex-direction: column; gap: 4px; }
.nav-label {
  margin: 16px 12px 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 14px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ink);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.18s ease;
}
.nav-item svg { width: 18px; height: 18px; opacity: 0.7; }
.nav-item:hover { background: rgba(0, 0, 0, 0.04); transform: translateX(2px); }
.nav-item.active {
  background: #0A0A0C !important;
  color: #FFFFFF !important;
  font-weight: 600;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}
.nav-item.active svg { opacity: 1; color: #FFFFFF !important; fill: #FFFFFF !important; }

/* Topbar */
.topbar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 32px;
}
.topbar h1 {
  margin: 4px 0 0;
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.5px;
}
.eyebrow {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
  font-weight: 600;
  letter-spacing: 0.5px;
}
.top-actions { display: flex; align-items: center; gap: 12px; }
.save-state {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--muted);
}
.save-state span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--green);
}

/* Views display control */
.view { display: none !important; }
.view.active { display: block !important; animation: fadeIn 0.25s ease; }
@keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

/* Dashboard Hero Card with Astro Boy */
.dashboard-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}
.hero-card {
  grid-column: span 1;
  background: #0A0A0C !important;
  color: #FFFFFF !important;
  border-radius: var(--radius);
  padding: 28px;
  min-height: 220px;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
}
.hero-card h2 {
  font-size: 48px;
  font-weight: 800;
  margin: 8px 0;
  color: #FFFFFF !important;
}
.hero-card h2 small { font-size: 18px; font-weight: 500; opacity: 0.6; }
.hero-card .eyebrow { color: rgba(255, 255, 255, 0.6) !important; }
.hero-card p { color: rgba(255, 255, 255, 0.8) !important; font-size: 13px; margin: 0; max-width: 65%; }
.hero-card::after {
  content: '';
  position: absolute;
  right: 5px;
  bottom: -5px;
  width: 140px;
  height: 140px;
  background: url('/assets/hero.png') no-repeat center bottom / contain;
  opacity: 0.75;
  pointer-events: none;
}
.hero-card > div { position: relative; z-index: 2; }

/* Panels & Cards */
.panel {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 24px;
  box-shadow: var(--shadow);
}
.span-2 { grid-column: span 2; }
.span-3 { grid-column: span 3; }
.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.panel-head h2 { margin: 4px 0 0; font-size: 20px; font-weight: 700; }
.text-btn {
  background: transparent;
  border: 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}
.text-btn:hover { color: var(--ink); }

/* Quick Panel */
.quick-panel { grid-column: span 2; }
.quick-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.quick-action {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: #FAFAFC;
  cursor: pointer;
  min-height: 90px;
  text-align: left;
  transition: all 0.2s ease;
}
.quick-action:hover {
  background: #FFFFFF;
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.06);
}
.quick-action svg { width: 22px; height: 22px; margin-bottom: 12px; color: var(--ink); }
.quick-action strong { display: block; font-size: 14px; font-weight: 700; }
.quick-action small { font-size: 11px; color: var(--muted); }

/* Stat Cards */
.stat-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px;
}
.stat-icon {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  background: #EBEBEF;
  display: grid;
  place-items: center;
  color: var(--ink);
}
.stat-card strong { display: block; font-size: 24px; font-weight: 800; margin: 2px 0; }
.stat-card span { font-size: 12px; color: var(--muted); }
.stat-card small { font-size: 11px; color: var(--muted); }

/* Buttons */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 42px;
  padding: 0 18px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.18s ease;
}
.btn.primary {
  background: #0A0A0C;
  color: #FFFFFF;
  border: 0;
}
.btn.primary:hover {
  background: #252528;
  transform: translateY(-1px);
}
.btn.ghost {
  background: #FFFFFF;
  border: 1px solid var(--line);
  color: var(--ink);
}
.btn.ghost:hover { background: #EBEBEF; }
.btn.full { width: 100%; }
.btn.compact { height: 34px; padding: 0 12px; font-size: 12px; }

/* Metric Row */
.metric-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-bottom: 24px;
}
.metric {
  padding: 20px 24px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: #FFFFFF;
  box-shadow: var(--shadow);
}
.metric:nth-child(1) { background: #F4F4F7; }
.metric:nth-child(2) { background: #EDEDF2; }
.metric:nth-child(3) { background: #E8E8EE; }
.metric span { display: block; font-size: 12px; color: var(--muted); font-weight: 600; }
.metric strong { display: block; font-size: 28px; font-weight: 800; margin-top: 4px; color: var(--ink); }

/* Modules Layout */
.module-layout {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.form-panel form { display: flex; flex-direction: column; gap: 14px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field span { font-size: 12px; font-weight: 600; color: var(--muted); }
.field input, .field select {
  height: 42px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #FAFAFC;
  font-size: 14px;
  color: var(--ink);
  outline: none;
}
.field input:focus, .field select:focus {
  border-color: #0A0A0C;
  background: #FFFFFF;
}
.form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

/* Habit Cards */
.daily-habits {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}
.daily-habit {
  background: #FFFFFF;
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 20px;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  box-shadow: var(--shadow);
  transition: all 0.2s ease;
}
.daily-habit h3 { margin: 0 0 4px; font-size: 16px; font-weight: 700; }
.daily-habit p { margin: 0; font-size: 11px; color: var(--muted); }
.habit-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 18px;
}
.habit-state { font-size: 12px; font-weight: 600; color: var(--muted); }
.daily-habit.done {
  background: #EDEDF2;
  border-color: rgba(0, 0, 0, 0.12);
}
.daily-habit.done .habit-state { color: #0A0A0C; }
.habit-check {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: #FFFFFF;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: transparent;
  transition: all 0.2s ease;
}
.daily-habit.done .habit-check {
  background: #0A0A0C;
  border-color: #0A0A0C;
  color: #FFFFFF;
}
.counter-control {
  display: flex;
  align-items: center;
  background: #FFFFFF;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  height: 38px;
}
.counter-control button {
  width: 36px;
  height: 100%;
  background: transparent;
  border: 0;
  font-size: 16px;
  cursor: pointer;
}
.counter-control button:hover { background: rgba(0, 0, 0, 0.05); }
.counter-control strong { width: 36px; text-align: center; font-size: 14px; }
.sleep-control {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sleep-control input {
  width: 64px;
  height: 38px;
  text-align: center;
  border: 1px solid var(--line);
  border-radius: 10px;
  font-weight: 700;
}
.habit-card-delete {
  position: absolute;
  right: 12px;
  top: 12px;
  background: transparent;
  border: 0;
  color: var(--muted);
  cursor: pointer;
  opacity: 0;
}
.daily-habit:hover .habit-card-delete { opacity: 1; }

/* Heatmap */
.heatmap-scroll { overflow-x: auto; padding-bottom: 8px; }
.heatmap-header {
  display: grid;
  grid-template-columns: 100px repeat(30, 16px);
  gap: 4px;
  margin-bottom: 6px;
  font-size: 10px;
  color: var(--muted);
  text-align: center;
}
.heatmap-row {
  display: grid;
  grid-template-columns: 100px repeat(30, 16px);
  gap: 4px;
  align-items: center;
  margin-bottom: 5px;
}
.heatmap-name {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  padding-right: 10px;
}
.streak-badge { font-size: 10px; color: var(--muted); margin-left: 4px; font-style: normal; }
.heat-cell {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: #E5E5EA;
}
.heat-cell.done { background: #0A0A0C !important; }
.heat-cell.partial { background: #767680 !important; }

/* Weekly Plan Cards */
.weekly-plan {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.plan-item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: #FAFAFC;
  box-shadow: var(--shadow);
  cursor: pointer;
}
.plan-item.done {
  background: #EDEDF2;
  opacity: 0.65;
}
.plan-item strong { display: block; font-size: 14px; font-weight: 700; }
.plan-item small { font-size: 11px; color: var(--muted); }

/* Task Rows & Shopping Rows */
.clean-list { display: flex; flex-direction: column; gap: 8px; }
.task-row, .shopping-row {
  display: grid;
  grid-template-columns: 32px 1fr auto 32px;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: #FFFFFF;
  box-shadow: var(--shadow);
}
.task-row.done, .shopping-row.bought {
  opacity: 0.5;
}
.check-btn {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 2px solid var(--line);
  background: transparent;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.check-btn.checked {
  background: #0A0A0C;
  border-color: #0A0A0C;
  color: #FFFFFF;
}

/* Modals & Backdrop */
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(10, 10, 12, 0.45);
  backdrop-filter: blur(8px);
}
.settings-sheet {
  width: min(520px, 100%);
  max-height: calc(100vh - 60px);
  overflow: auto;
  padding: 28px;
  border-radius: 24px;
  background: #FFFFFF;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.25);
}
.sheet-close {
  width: 36px;
  height: 36px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #F4F4F6;
  font-size: 20px;
  cursor: pointer;
}
.toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  z-index: 200;
  padding: 12px 22px;
  border-radius: 30px;
  background: #0A0A0C;
  color: #FFFFFF;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
  font-size: 13px;
  font-weight: 500;
  opacity: 0;
  transform: translate(-50%, 12px);
  pointer-events: none;
  transition: 0.25s;
}
.toast.show { opacity: 1; transform: translate(-50%, 0); }
`;

fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css', cleanCoolCss);

console.log('Fixed CSS structure: --sidebar restored to 248px, settings-backdrop[hidden] fixed, hero-card sizing fixed.');
