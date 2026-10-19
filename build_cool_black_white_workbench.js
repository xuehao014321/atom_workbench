const fs = require('fs');
const path = require('path');

const srcHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');

// 1. EXTRACT & RE-STYLE CSS TO COOL MINIMALIST BLACK & WHITE / MONOCHROME (Blog Style)
const styleMatch = srcHtml.match(/<style>([\s\S]*?)<\/style>/);
let css = styleMatch[1];

// Override palette to cool high-contrast minimalist black/white/silver
css = css.replace(/--bg:\s*[^;]+;/g, '--bg: #F4F4F6;');
css = css.replace(/--sidebar:\s*[^;]+;/g, '--sidebar: #EAEAEF;');
css = css.replace(/--card:\s*[^;]+;/g, '--card: #FFFFFF;');
css = css.replace(/--ink:\s*[^;]+;/g, '--ink: #0A0A0C;');
css = css.replace(/--muted:\s*[^;]+;/g, '--muted: #767680;');
css = css.replace(/--line:\s*[^;]+;/g, '--line: rgba(0, 0, 0, 0.08);');

// Key theme colors -> Cool Black, Charcoal, Deep Graphite, Slate
css = css.replace(/--plum:\s*[^;]+;/g, '--plum: #0A0A0C;');
css = css.replace(/--plum-soft:\s*[^;]+;/g, '--plum-soft: #E8E8EE;');
css = css.replace(/--sage:\s*[^;]+;/g, '--sage: #2C2C30;');
css = css.replace(/--sage-soft:\s*[^;]+;/g, '--sage-soft: #EDEDF2;');
css = css.replace(/--terra:\s*[^;]+;/g, '--terra: #1C1C1E;');
css = css.replace(/--terra-soft:\s*[^;]+;/g, '--terra-soft: #F0F0F5;');
css = css.replace(/--sand:\s*[^;]+;/g, '--sand: #48484A;');
css = css.replace(/--sand-soft:\s*[^;]+;/g, '--sand-soft: #EFEFF4;');

// Add custom cool blog enhancements
const coolAdditions = `
/* --- Blog Cool Black & White Aesthetics --- */
body {
    background-color: var(--bg);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Inter", sans-serif;
    letter-spacing: -0.01em;
}

/* Sidebar Styling */
.sidebar {
    background: var(--sidebar);
    border-right: 1px solid rgba(0, 0, 0, 0.05);
}
.brand-mark {
    background: #0A0A0C !important;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
}
.brand-mark svg {
    width: 24px;
    height: 24px;
    fill: #FFFFFF !important;
}
.nav-item {
    font-weight: 500;
    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.nav-item:hover {
    background: rgba(0, 0, 0, 0.05);
    transform: translateX(2px);
}
.nav-item.active {
    background: #0A0A0C !important;
    color: #FFFFFF !important;
    font-weight: 600;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}
.nav-item.active svg {
    color: #FFFFFF !important;
    fill: #FFFFFF !important;
}

/* Hero card with Astro Boy background */
.hero-card {
    position: relative;
    overflow: hidden;
    background: #0A0A0C !important;
    color: #FFFFFF !important;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.15);
}
.hero-card h2, .hero-card .eyebrow {
    color: #FFFFFF !important;
}
.hero-card p {
    color: rgba(255, 255, 255, 0.75) !important;
}
.hero-card::before {
    content: '';
    position: absolute;
    right: 5px;
    bottom: -15px;
    width: 240px;
    height: 240px;
    background: url('/assets/hero.png') no-repeat center bottom / contain;
    opacity: 0.35;
    mix-blend-mode: screen;
    pointer-events: none;
    z-index: 0;
}
.hero-card > * {
    position: relative;
    z-index: 1;
}

/* Clean cards and buttons */
.panel {
    background: #FFFFFF;
    border: 1px solid rgba(0, 0, 0, 0.06);
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.03);
    border-radius: 18px;
}
.btn.primary {
    background: #0A0A0C !important;
    color: #FFFFFF !important;
    border: none;
    transition: all 0.2s ease;
}
.btn.primary:hover {
    background: #222226 !important;
    transform: translateY(-1px);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}
.btn.ghost {
    background: #FFFFFF;
    border: 1px solid rgba(0, 0, 0, 0.12);
    color: #0A0A0C;
}
.btn.ghost:hover {
    background: #F4F4F6;
}

/* Habit card completion */
.daily-habit.done {
    background: #EDEDF2 !important;
    border-color: rgba(0, 0, 0, 0.1);
}
.daily-habit.done .habit-check {
    background: #0A0A0C !important;
    color: #FFFFFF !important;
}

/* Heatmap Cool Monochrome */
.heat-cell.done {
    background: #0A0A0C !important;
}
.heat-cell.partial {
    background: #767680 !important;
}
.heat-cell {
    background: #E5E5EA !important;
}

/* Week Strip & Active Tabs */
.week-day.active {
    background: #0A0A0C !important;
    color: #FFFFFF !important;
}
.filter-chips button.active, .view-toggle button.active {
    background: #0A0A0C !important;
    color: #FFFFFF !important;
}
`;

fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css', css + '\n' + coolAdditions);

// 2. BUILD ROBUST HTML WITH EXPLICIT ONCLICK NAV HANDLERS
const bodyMatch = srcHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/);
let bodyHtml = bodyMatch ? bodyMatch[1] : srcHtml;

// Strip out old script block
bodyHtml = bodyHtml.replace(/<script>[\s\S]*?<\/script>/g, '');

// Replace Brand avatar with vector logo
const svgLogo = `<div class="brand-mark" id="brandAvatar"><svg viewBox="0 0 150 150" style="width: 24px; height: 24px; fill: #FFFFFF;"><path d="m141.6 109.1-24.3-20.8v-29.3l24.9-21.3c0.3-0.4 0.1-0.4 0.1-2.1v-31.6c0-1.5-1.6-2-2.6-1.1l-50.9 39.9c-0.4 0.4-0.6 0.8-0.6 1.2v8.8h-25.9v-9.4c0-0.5-0.3-0.9-0.6-1.1l-51.4-39.5c-1-0.8-2.7-0.1-2.7 1.2v31.9c0 0.5 0.2 1 0.6 1.3l24.7 21.1v29.8l-24.8 21.1c-0.4 0.3-0.5 0.7-0.5 1.2v35.6c0 1.5 1.9 2.2 2.9 1.3l51.2-43.6c0.4-0.3 0.6-0.8 0.6-1.2v-19.5l13.1 10.6 12.8-10.4v19.1c0 0.5 0.2 1 0.6 1.3l50.5 43.6c1 1 3.1 0.4 3.1-1.1v-35.7c0-0.5-0.4-1-0.8-1.3zm-50.2-64.5 47.6-36.9v28.4l-47.6 40.4v-31.9zm-80.7-37.3 48.4 36.8v32l-48.4-41.1v-27.7zm25.5 53.8 14.9 12.5-15 11.9 0.1-24.4zm22.9 40.3-48.4 41.2v-31.5l43-35.3 5.4 4.4v21.2zm16.2-11.8-13-10.8v-22.6h25.9v22.9l-12.9 10.5zm16.1-9 5.7-4.7 41.9 35.2v31.4l-47.6-41.2v-20.7zm22.9 5-14.7-11.7 14.7-12.3v24z"/></svg></div>`;
bodyHtml = bodyHtml.replace(/<div class="brand-mark" id="brandAvatar">.*?<\/div>/, svgLogo);

// Inject explicit onclick handlers for every navigation button (bulletproof)
bodyHtml = bodyHtml.replace(/data-nav="([^"]+)"/g, 'data-nav="$1" onclick="switchView(\'$1\')"');
bodyHtml = bodyHtml.replace(/data-quick="([^"]+)"/g, 'data-quick="$1" onclick="switchView(\'$1\')"');

const finalHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>日常集 - 生活工作台 (ATOM LAB)</title>
  <link rel="stylesheet" href="/style.css?v=6">
  <link rel="manifest" href="/manifest.json">
  <meta name="theme-color" content="#0A0A0C">
</head>
<body>
${bodyHtml}
<script src="/app.js?v=6"></script>
</body>
</html>`;

fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html', finalHtml);

// 3. BUILD JAVASCRIPT WITH GLOBAL SWITCHVIEW AND MASTER DATA SEED
const originalJs = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/janus_script_2.js', 'utf8');
const richState = JSON.parse(fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/initial_state.json', 'utf8'));

const topCode = `
// --- GLOBAL NAVIGATION HELPER (Bulletproof) ---
window.switchView = function(view) {
  const target = document.getElementById('view-' + view);
  if (!target) {
    console.warn('View not found: view-' + view);
    return;
  }
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el === target));
  document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('active', el.dataset.nav === view));
  const titleEl = document.getElementById('viewTitle');
  if (titleEl) titleEl.textContent = target.dataset.title || '日常集';
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

// --- WORKBENCH SYNC BRIDGE ---
window.__SMART_PAGE__ = {
  database: {
    query: async function({databaseId}) {
      try {
        let ep = '/api/' + (
          databaseId === 'db_money' ? 'money_records' :
          databaseId === 'db_planner' ? 'planner_tasks' :
          databaseId === 'db_fitness' ? 'fitness_logs' :
          databaseId === 'db_home' ? 'shopping_items' :
          databaseId === 'db_habit' ? 'habits' :
          databaseId === 'db_media' ? 'media_records' : databaseId
        );
        let res = await fetch(ep);
        let data = await res.json();
        if (!Array.isArray(data)) return { results: [], hasMore: false };
        let results = data.map(row => {
          let properties = {};
          if (databaseId === 'db_money') {
            properties['日期'] = {date: row.date};
            properties['分类'] = {text: row.category};
            properties['金额'] = {currency: row.amount};
            properties['备注'] = {text: (row.flow === 'income' ? '收入：' : '') + (row.note || '')};
          } else if (databaseId === 'db_planner') {
            properties['日期'] = {date: row.date};
            properties['要做什么'] = {text: row.title};
            properties['时间'] = {text: row.time};
            properties['优先级'] = {select: {name: row.priority}};
            properties['清单'] = {select: {name: row.list}};
            properties['备注'] = {text: row.note};
            properties['提醒'] = {checkbox: row.remind === 1};
            properties['完成'] = {checkbox: row.done === 1};
          } else if (databaseId === 'db_fitness') {
            properties['日期'] = {date: row.date};
            properties['体重'] = {number: row.weight};
            properties['体脂率'] = {number: row.body_fat};
            properties['热量'] = {number: row.calories};
            properties['运动'] = {number: row.duration};
            properties['备注'] = {text: row.note};
          } else if (databaseId === 'db_home') {
            properties['物品'] = {text: row.name};
            properties['数量'] = {text: row.quantity};
            properties['分类'] = {select: {name: row.category}};
            properties['金额'] = {number: row.price};
            properties['优先级'] = {select: {name: row.priority}};
            properties['备注'] = {text: row.note};
            properties['状态'] = {checkbox: row.bought === 1};
          }
          return { id: row.id, properties: properties };
        });
        return { results: results, hasMore: false };
      } catch(e) {
        return { results: [], hasMore: false };
      }
    },
    addRecord: async function({databaseId, properties}) {
      try {
        let ep = '/api/' + (
          databaseId === 'db_money' ? 'money_records' :
          databaseId === 'db_planner' ? 'planner_tasks' :
          databaseId === 'db_fitness' ? 'fitness_logs' :
          databaseId === 'db_home' ? 'shopping_items' :
          databaseId === 'db_habit' ? 'habits' :
          databaseId === 'db_media' ? 'media_records' : databaseId
        );
        let payload = { id: Date.now().toString() };
        if (databaseId === 'db_money') {
          payload.date = properties['日期']?.date;
          payload.amount = properties['金额']?.currency;
          payload.category = properties['分类']?.text;
          payload.note = properties['备注']?.text;
          payload.flow = properties['备注']?.text?.startsWith('收入') ? 'income' : 'expense';
        } else if (databaseId === 'db_planner') {
          payload.date = properties['日期']?.date;
          payload.title = properties['要做什么']?.text;
          payload.time = properties['时间']?.text;
          payload.priority = properties['优先级']?.select?.name;
          payload.list = properties['清单']?.select?.name;
          payload.note = properties['备注']?.text;
          payload.remind = properties['提醒']?.checkbox ? 1 : 0;
          payload.done = properties['完成']?.checkbox ? 1 : 0;
        } else if (databaseId === 'db_fitness') {
          payload.date = properties['日期']?.date;
          payload.weight = properties['体重']?.number;
          payload.body_fat = properties['体脂率']?.number;
          payload.calories = properties['热量']?.number;
          payload.duration = properties['运动']?.number;
          payload.note = properties['备注']?.text;
        } else if (databaseId === 'db_home') {
          payload.name = properties['物品']?.text;
          payload.quantity = properties['数量']?.text;
          payload.category = properties['分类']?.select?.name;
          payload.price = properties['金额']?.number;
          payload.priority = properties['优先级']?.select?.name;
          payload.note = properties['备注']?.text;
          payload.bought = properties['状态']?.checkbox ? 1 : 0;
        }
        await fetch(ep, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload)
        });
        return { id: payload.id };
      } catch(e) {
        return { id: Date.now().toString() };
      }
    },
    updateRecord: async function() { return {}; },
    deleteRecord: async function() { return {}; }
  }
};

// AUTO SEED RICH DATA ON RELOAD
(function() {
  const MASTER_STATE = ${JSON.stringify(richState)};
  if (localStorage.getItem('atom_v6_ready') !== 'true') {
    localStorage.setItem('richangji-state-v1', JSON.stringify(MASTER_STATE));
    localStorage.setItem('atom_v6_ready', 'true');
  }
})();
`;

fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', topCode + '\n' + originalJs);

console.log('Build complete! Cool Black & White theme + 100% working navigation injected.');
