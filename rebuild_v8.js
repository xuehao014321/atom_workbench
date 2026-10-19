const fs = require('fs');

// 1. Extract PRISTINE original CSS from reconstructed.html - NO modifications
const rawHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');
const styleMatch = rawHtml.match(/<style>([\s\S]*?)<\/style>/);
const pristineCss = styleMatch[1];

// 2. Add ONLY color overrides at the end - nothing structural
const colorOverrideOnly = `

/* === ATOM LAB COLOR THEME OVERRIDE - MONOCHROME COOL === */
:root {
  --paper: #F4F4F6;
  --card: #FFFFFF;
  --ink: #0A0A0C;
  --muted: #6E6E73;
  --line: rgba(0,0,0,0.08);
  --plum: #0A0A0C;
  --plum-soft: #EDEDF2;
  --terra: #2C2C30;
  --terra-soft: #EFEFF4;
  --sage: #48484A;
  --sage-soft: #E8E8EE;
  --sand: #636366;
  --sand-soft: #F2F2F7;
  --red: #D70015;
  --green: #248A3D;
  --shadow: 0 8px 24px rgba(0,0,0,0.04);
}

/* Sidebar background */
.sidebar { background: #EAEAEF; border-right: 1px solid rgba(0,0,0,0.06); }

/* Active nav item - black pill */
.nav-item.active {
  background: #0A0A0C !important;
  color: #FFFFFF !important;
}
.nav-item.active svg { color: #FFFFFF; fill: #FFFFFF; }

/* Brand mark - pure black */
.brand-mark { background: #0A0A0C !important; }
.brand-mark svg { fill: #FFFFFF !important; }

/* Hero card - black background with astro boy */
.hero-card {
  background: #0A0A0C !important;
  color: #FFFFFF !important;
  position: relative;
  overflow: hidden;
}
.hero-card h2 { color: #FFFFFF !important; }
.hero-card .eyebrow { color: rgba(255,255,255,0.6) !important; }
.hero-card p { color: rgba(255,255,255,0.8) !important; }
.hero-card::after {
  content: '';
  position: absolute;
  right: 10px;
  bottom: -10px;
  width: 130px;
  height: 130px;
  background: url('/assets/hero.png') no-repeat center bottom / contain;
  opacity: 0.8;
  pointer-events: none;
  z-index: 0;
}
.hero-card > div { position: relative; z-index: 1; }

/* Heatmap cool monochrome */
.heat-cell { background: #E5E5EA !important; }
.heat-cell.done { background: #0A0A0C !important; }
.heat-cell.partial { background: #8E8E93 !important; }

/* Habit done state */
.daily-habit.done .habit-check { background: #0A0A0C !important; color: #FFFFFF !important; }
.habit-check.checked { background: #0A0A0C !important; color: #FFFFFF !important; }

/* Week day active */
.week-day.active, .week-day[aria-selected=true] { background: #0A0A0C !important; color: #FFFFFF !important; }

/* Filter active buttons */
.filter-chips button.active { background: #0A0A0C !important; color: #FFFFFF !important; }
.view-toggle button.active { background: #0A0A0C !important; color: #FFFFFF !important; }

/* Primary buttons */
.btn.primary, button[type=submit].btn { background: #0A0A0C !important; color: #FFFFFF !important; }

/* Check buttons */
.check-btn.checked { background: #0A0A0C !important; color: #FFFFFF !important; border-color: #0A0A0C !important; }

/* Annual card */
.annual-card { background: linear-gradient(135deg, #0A0A0C, #2C2C30) !important; }
`;

fs.writeFileSync(
  'd:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css',
  pristineCss + colorOverrideOnly
);

// 3. Rebuild index.html with original body + minimal changes
const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/);
let bodyHtml = bodyMatch[1];
bodyHtml = bodyHtml.replace(/<script>[\s\S]*?<\/script>/g, '');

// Replace brand avatar with SVG logo
bodyHtml = bodyHtml.replace(
  /<div class="brand-mark" id="brandAvatar">.*?<\/div>/,
  '<div class="brand-mark" id="brandAvatar"><svg viewBox="0 0 150 150" style="width:22px;height:22px;fill:#fff"><path d="m141.6 109.1-24.3-20.8v-29.3l24.9-21.3c0.3-0.4 0.1-0.4 0.1-2.1v-31.6c0-1.5-1.6-2-2.6-1.1l-50.9 39.9c-0.4 0.4-0.6 0.8-0.6 1.2v8.8h-25.9v-9.4c0-0.5-0.3-0.9-0.6-1.1l-51.4-39.5c-1-0.8-2.7-0.1-2.7 1.2v31.9c0 0.5 0.2 1 0.6 1.3l24.7 21.1v29.8l-24.8 21.1c-0.4 0.3-0.5 0.7-0.5 1.2v35.6c0 1.5 1.9 2.2 2.9 1.3l51.2-43.6c0.4-0.3 0.6-0.8 0.6-1.2v-19.5l13.1 10.6 12.8-10.4v19.1c0 0.5 0.2 1 0.6 1.3l50.5 43.6c1 1 3.1 0.4 3.1-1.1v-35.7c0-0.5-0.4-1-0.8-1.3zm-50.2-64.5 47.6-36.9v28.4l-47.6 40.4v-31.9zm-80.7-37.3 48.4 36.8v32l-48.4-41.1v-27.7zm25.5 53.8 14.9 12.5-15 11.9 0.1-24.4zm22.9 40.3-48.4 41.2v-31.5l43-35.3 5.4 4.4v21.2zm16.2-11.8-13-10.8v-22.6h25.9v22.9l-12.9 10.5zm16.1-9 5.7-4.7 41.9 35.2v31.4l-47.6-41.2v-20.7zm22.9 5-14.7-11.7 14.7-12.3v24z"/></svg></div>'
);

// Add onclick to nav items
bodyHtml = bodyHtml.replace(/data-nav="([^"]+)"/g, 'data-nav="$1" onclick="if(window.switchView)window.switchView(\'$1\')"');
bodyHtml = bodyHtml.replace(/data-quick="([^"]+)"/g, 'data-quick="$1" onclick="if(window.switchView)window.switchView(\'$1\')"');

const finalHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>日常集 · ATOM LAB</title>
  <link rel="stylesheet" href="/style.css?v=8">
  <link rel="manifest" href="/manifest.json">
  <meta name="theme-color" content="#0A0A0C">
</head>
<body>
${bodyHtml}
<script src="/app.js?v=8"></script>
</body>
</html>`;

fs.writeFileSync(
  'd:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html',
  finalHtml
);

// 4. Rebuild app.js with global switchView + original JS
const originalJs = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/janus_script_2.js', 'utf8');
const richState = JSON.parse(fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/initial_state.json', 'utf8'));

const header = `
window.__SMART_PAGE__ = {
  database: {
    query: async function({databaseId}) {
      try {
        const epMap = { db_money:'money_records', db_planner:'planner_tasks', db_fitness:'fitness_logs', db_home:'shopping_items', db_habit:'habits', db_media:'media_records' };
        const ep = '/api/' + (epMap[databaseId] || databaseId);
        const data = await fetch(ep).then(r=>r.json());
        if (!Array.isArray(data)) return { results: [], hasMore: false };
        const results = data.map(row => {
          const p = {};
          if (databaseId==='db_money') { p['日期']={date:row.date}; p['分类']={text:row.category}; p['金额']={currency:row.amount}; p['备注']={text:(row.flow==='income'?'收入：':'')+(row.note||'')}; }
          if (databaseId==='db_planner') { p['日期']={date:row.date}; p['要做什么']={text:row.title}; p['时间']={text:row.time}; p['优先级']={select:{name:row.priority}}; p['清单']={select:{name:row.list}}; p['备注']={text:row.note}; p['提醒']={checkbox:row.remind===1}; p['完成']={checkbox:row.done===1}; }
          if (databaseId==='db_fitness') { p['日期']={date:row.date}; p['体重']={number:row.weight}; p['体脂率']={number:row.body_fat}; p['热量']={number:row.calories}; p['运动']={number:row.duration}; p['备注']={text:row.note}; }
          if (databaseId==='db_home') { p['物品']={text:row.name}; p['数量']={text:row.quantity}; p['分类']={select:{name:row.category}}; p['金额']={number:row.price}; p['优先级']={select:{name:row.priority}}; p['备注']={text:row.note}; p['状态']={checkbox:row.bought===1}; }
          return { id: row.id, properties: p };
        });
        return { results, hasMore: false };
      } catch(e) { return { results: [], hasMore: false }; }
    },
    addRecord: async function({databaseId, properties:p}) {
      try {
        const epMap = { db_money:'money_records', db_planner:'planner_tasks', db_fitness:'fitness_logs', db_home:'shopping_items', db_media:'media_records' };
        const ep = '/api/' + (epMap[databaseId] || databaseId);
        let payload = { id: Date.now().toString() };
        if (databaseId==='db_money') { payload = {...payload, date:p['日期']?.date, amount:p['金额']?.currency, category:p['分类']?.text, note:p['备注']?.text, flow:p['备注']?.text?.startsWith('收入')?'income':'expense' }; }
        if (databaseId==='db_planner') { payload = {...payload, date:p['日期']?.date, title:p['要做什么']?.text, time:p['时间']?.text, priority:p['优先级']?.select?.name, list:p['清单']?.select?.name, note:p['备注']?.text, remind:p['提醒']?.checkbox?1:0, done:p['完成']?.checkbox?1:0 }; }
        if (databaseId==='db_fitness') { payload = {...payload, date:p['日期']?.date, weight:p['体重']?.number, body_fat:p['体脂率']?.number, calories:p['热量']?.number, duration:p['运动']?.number, note:p['备注']?.text }; }
        if (databaseId==='db_home') { payload = {...payload, name:p['物品']?.text, quantity:p['数量']?.text, category:p['分类']?.select?.name, price:p['金额']?.number, priority:p['优先级']?.select?.name, note:p['备注']?.text, bought:p['状态']?.checkbox?1:0 }; }
        await fetch(ep, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
        return { id: payload.id };
      } catch(e) { return { id: Date.now().toString() }; }
    },
    updateRecord: async function() { return {}; },
    deleteRecord: async function() { return {}; }
  }
};

// Seed state on first load
(function() {
  const MS = ${JSON.stringify(richState)};
  if (localStorage.getItem('atom_v8') !== '1') {
    localStorage.setItem('richangji-state-v1', JSON.stringify(MS));
    localStorage.setItem('atom_v8', '1');
  }
})();

// Expose switchView globally so onclick handlers work
window.switchView = function(view) {
  const target = document.getElementById('view-' + view);
  if (!target) return;
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el === target));
  document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('active', el.dataset.nav === view));
  const titleEl = document.getElementById('viewTitle');
  if (titleEl) titleEl.textContent = target.dataset.title || '';
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
`;

fs.writeFileSync(
  'd:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js',
  header + '\n' + originalJs
);

// Bump SW
let sw = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/sw.js', 'utf8');
sw = sw.replace(/CACHE_NAME = '[^']+'/,'CACHE_NAME = \'atom-v8\'');
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/sw.js', sw);

console.log('Done. Pristine CSS + color-only overrides + working nav.');
