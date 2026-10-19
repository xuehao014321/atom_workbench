const fs = require('fs');

const rawHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');

// 1. CSS
const styleMatch = rawHtml.match(/<style>([\s\S]*?)<\/style>/);
const css = styleMatch[1];
const overrides = `
/* === ATOM LAB THEME === */
:root {
  --paper: #F4F4F6; --card: #FFFFFF; --ink: #0A0A0C; --muted: #6E6E73;
  --line: rgba(0,0,0,0.08); --plum: #0A0A0C; --plum-soft: #EDEDF2;
  --terra: #2C2C30; --terra-soft: #EFEFF4; --sage: #48484A; --sage-soft: #E8E8EE;
  --sand: #636366; --sand-soft: #F2F2F7; --red: #D70015; --green: #248A3D;
}
.sidebar { background: #EAEAEF; border-right: 1px solid rgba(0,0,0,0.06); }

/* --- NAV ACTIVE STRIPE (No black background) --- */
.nav-item.active { 
  background: transparent !important; 
  color: #0A0A0C !important; 
  font-weight: bold;
  position: relative;
}
.nav-item.active svg { color: #0A0A0C !important; fill: #0A0A0C !important; }
.nav-item.active::before {
  content: '';
  position: absolute;
  left: 0px; 
  top: 15%;
  height: 70%;
  width: 4px;
  background: #0A0A0C;
  border-radius: 0 4px 4px 0;
}

/* --- LOGO FIX (No black background) --- */
.brand-mark { background: transparent !important; box-shadow: none !important; }
.brand-mark svg { fill: #0A0A0C !important; width: 34px !important; height: 34px !important; }

/* --- OTHER THEME ELEMENTS --- */
.hero-card { background: #0A0A0C !important; color: #FFFFFF !important; position: relative; overflow: hidden; }
.hero-card h2 { color: #FFFFFF !important; }
.hero-card .eyebrow { color: rgba(255,255,255,0.6) !important; }
.hero-card p { color: rgba(255,255,255,0.8) !important; }
.hero-card::after {
  content: ''; position: absolute; right: 10px; bottom: -10px; width: 130px; height: 130px;
  background: url('/assets/hero.png') no-repeat center bottom / contain;
  opacity: 0.8; pointer-events: none; z-index: 0;
}
.hero-card > div { position: relative; z-index: 1; }
.heat-cell { background: #E5E5EA !important; }
.heat-cell.done { background: #0A0A0C !important; }
.heat-cell.partial { background: #8E8E93 !important; }
.daily-habit.done .habit-check { background: #0A0A0C !important; color: #FFFFFF !important; }
.habit-check.checked { background: #0A0A0C !important; color: #FFFFFF !important; }
.week-day.active, .week-day[aria-selected=true] { background: #0A0A0C !important; color: #FFFFFF !important; }
.filter-chips button.active { background: #0A0A0C !important; color: #FFFFFF !important; }
.view-toggle button.active { background: #0A0A0C !important; color: #FFFFFF !important; }
.btn.primary, button[type=submit].btn { background: #0A0A0C !important; color: #FFFFFF !important; }
.check-btn.checked { background: #0A0A0C !important; color: #FFFFFF !important; border-color: #0A0A0C !important; }
.annual-card { background: linear-gradient(135deg, #0A0A0C, #2C2C30) !important; }
[hidden] { display: none !important; }
`;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css', css + overrides);

// 2. HTML
const bodyStart = rawHtml.indexOf('<body');
const bodyEnd = rawHtml.lastIndexOf('</body>');
let bodyHtml = rawHtml.substring(rawHtml.indexOf('>', bodyStart) + 1, bodyEnd);
const scriptStart = bodyHtml.indexOf('<script>');
const scriptEnd = bodyHtml.lastIndexOf('</script>');
if (scriptStart !== -1 && scriptEnd !== -1) {
  bodyHtml = bodyHtml.substring(0, scriptStart) + bodyHtml.substring(scriptEnd + 9);
}
const blogLogoPath = 'm141.6 109.1-24.3-20.8v-29.3l24.9-21.3c0.3-0.4 0.1-0.4 0.1-2.1v-31.6c0-1.5-1.6-2-2.6-1.1l-50.9 39.9c-0.4 0.4-0.6 0.8-0.6 1.2v8.8h-25.9v-9.4c0-0.5-0.3-0.9-0.6-1.1l-51.4-39.5c-1-0.8-2.7-0.1-2.7 1.2v31.9c0 0.5 0.2 1 0.6 1.3l24.7 21.1v29.8l-24.8 21.1c-0.4 0.3-0.5 0.7-0.5 1.2v35.6c0 1.5 1.9 2.2 2.9 1.3l51.2-43.6c0.4-0.3 0.6-0.8 0.6-1.2v-19.5l13.1 10.6 12.8-10.4v19.1c0 0.5 0.2 1 0.6 1.3l50.5 43.6c1 1 3.1 0.4 3.1-1.1v-35.7c0-0.5-0.4-1-0.8-1.3zm-50.2-64.5 47.6-36.9v28.4l-47.6 40.4v-31.9zm-80.7-37.3 48.4 36.8v32l-48.4-41.1v-27.7zm25.5 53.8 14.9 12.5-15 11.9 0.1-24.4zm22.9 40.3-48.4 41.2v-31.5l43-35.3 5.4 4.4v21.2zm16.2-11.8-13-10.8v-22.6h25.9v22.9l-12.9 10.5zm16.1-9 5.7-4.7 41.9 35.2v31.4l-47.6-41.2v-20.7zm22.9 5-14.7-11.7 14.7-12.3v24z';
bodyHtml = bodyHtml.replace(
  /<div class="brand-mark" id="brandAvatar">.*?<\/div>/,
  '<div class="brand-mark"><svg viewBox="0 0 150 150"><path d="' + blogLogoPath + '"/></svg></div><div id="brandAvatar" style="display:none"></div>'
);
const finalHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>日常集 · ATOM LAB</title>
  <link rel="stylesheet" href="/style.css?v=15">
  <link rel="manifest" href="/manifest.json">
  <meta name="theme-color" content="#EAEAEF">
</head>
<body>
${bodyHtml}
<script src="/app.js?v=15"></script>
</body>
</html>`;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html', finalHtml);

// 3. JS
const originalJs = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/janus_script_2.js', 'utf8');
const richState = JSON.parse(fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/initial_state.json', 'utf8'));

const appJs = `
window.__SMART_PAGE__ = {
  database: {
    query: async function({databaseId}) {
      // Return null for habit to prevent overwriting local initial_state habits, since server sqlite doesn't have them in the expected format yet.
      if (databaseId === 'kfEDRZCc2mxiJSYx7sdMYJ') return { results: [], hasMore: false };

      try {
        var epMap = {
          'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
          '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
          'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
          'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
          'BKWwKXS1xqnYvm3aJymRKs': 'media_records'
        };
        var ep = '/api/' + epMap[databaseId];
        var data = await fetch(ep).then(function(r){return r.json();});
        if (!Array.isArray(data)) return { results: [], hasMore: false };
        
        var results = data.map(function(row) {
          // CRITICAL FIX: The original JS dbFetchAll expects properties directly on the root object, mapped to Chinese Notion names!
          var p = { record_id: row.id };
          if (epMap[databaseId]==='money_records') {
            p["日期"] = row.date;
            p["分类"] = row.category;
            p["金额"] = row.amount;
            p["备注"] = (row.flow === 'income' ? '收入：' : '') + (row.note || '');
          } else if (epMap[databaseId]==='planner_tasks') {
            p["日期"] = row.date;
            p["内容"] = row.title;
            p["类型"] = row.list;
            p["状态"] = row.done === 1 ? '已完成' : '待完成';
          } else if (epMap[databaseId]==='fitness_logs') {
            p["日期"] = row.date;
            p["体重"] = row.weight;
            p["体脂率"] = row.body_fat;
            p["备注"] = row.note;
          } else if (epMap[databaseId]==='shopping_items') {
            p["物品名称"] = row.name;
            p["数量"] = row.quantity;
            p["预估价格"] = row.price;
            p["备注"] = row.note;
            p["是否已买"] = row.bought === 1 ? '已买' : '想买';
          } else if (epMap[databaseId]==='media_records') {
            p["标题"] = row.title;
            p["类型"] = row.type; 
            p["状态"] = row.status;
            p["评分"] = row.rating;
            p["短评"] = row.review;
          }
          return p;
        });
        return { results: results, hasMore: false };
      } catch(e) { return { results: [], hasMore: false }; }
    },
    addRecord: async function({databaseId, properties}) {
      try {
        var epMap = {
          'XDJ9kkEBnREX9CUtUfEylL': 'money_records',
          '1n7fUHrSSCo22FzkBxqvwS': 'planner_tasks',
          'xvLETFHPJf2bVZ4TsaSfQB': 'fitness_logs',
          'qka5QurPgidUyG1XOW6PYd': 'shopping_items',
          'BKWwKXS1xqnYvm3aJymRKs': 'media_records'
        };
        var ep = '/api/' + epMap[databaseId];
        if (!epMap[databaseId]) return { id: Date.now().toString() };
        
        var p = properties;
        var payload = { id: Date.now().toString() };
        
        // Maps Chinese properties back to English keys for our SQLite backend
        if (epMap[databaseId]==='money_records') {
          payload.date = p['日期']?.date; 
          payload.amount = p['金额']?.currency; 
          payload.category = p['分类']?.text; 
          payload.note = p['备注']?.text || ''; 
          payload.flow = payload.note.startsWith('收入') ? 'income' : 'expense';
        } else if (epMap[databaseId]==='planner_tasks') {
          payload.date = p['日期']?.date; 
          payload.title = p['要做什么']?.text || p['内容']?.text; 
          payload.time = p['时间']?.text || ''; 
          payload.priority = p['优先级']?.select?.name || 'normal'; 
          payload.list = p['清单']?.select?.name || p['类型']?.select?.name || '生活'; 
          payload.note = p['备注']?.text || ''; 
          payload.remind = p['提醒']?.checkbox ? 1 : 0; 
          payload.done = p['完成']?.checkbox || p['状态']?.select?.name === '已完成' ? 1 : 0;
        } else if (epMap[databaseId]==='fitness_logs') {
          payload.date = p['日期']?.date; 
          payload.weight = p['体重']?.number; 
          payload.body_fat = p['体脂率']?.number; 
          payload.calories = p['热量']?.number || 0; 
          payload.duration = p['运动']?.number || 0; 
          payload.note = p['备注']?.text || '';
        } else if (epMap[databaseId]==='shopping_items') {
          payload.name = p['物品']?.text || p['物品名称']?.text; 
          payload.quantity = p['数量']?.text || ''; 
          payload.category = p['分类']?.select?.name || '日用品'; 
          payload.price = p['金额']?.number || p['预估价格']?.number || 0; 
          payload.priority = p['优先级']?.select?.name || 'normal'; 
          payload.note = p['备注']?.text || ''; 
          payload.bought = p['状态']?.checkbox || p['是否已买']?.select?.name === '已买' ? 1 : 0;
        } else if (epMap[databaseId]==='media_records') {
          // original logic actually doesn't add media items from frontend UI yet, but just in case
          payload.title = p['标题']?.text || p['name']?.text;
          payload.type = p['类型']?.select?.name || '电影';
          payload.rating = p['评分']?.number || 0;
          payload.review = p['短评']?.text || '';
          payload.cover_url = p['封面']?.text || '';
        }

        await fetch(ep, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
        return { id: payload.id };
      } catch(e) { return { id: Date.now().toString() }; }
    },
    updateRecord: async function() { return {}; },
    deleteRecord: async function() { return {}; }
  }
};

(function() {
  var MS = ${JSON.stringify(richState)};
  // Force load local storage with rich data on refresh
  if (localStorage.getItem('atom_v15') !== '1') {
    localStorage.setItem('richangji-state-v1', JSON.stringify(MS));
    localStorage.setItem('atom_v15', '1');
  }
})();

${originalJs}
`;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', appJs);

let sw = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/sw.js', 'utf8');
sw = sw.replace(/CACHE_NAME = '[^']+'/g, "CACHE_NAME = 'atom-v15'");
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/sw.js', sw);

console.log('Rebuild v15 done.');
