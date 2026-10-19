const fs = require('fs');
const html = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');

// EXTRACT CSS
const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
if(styleMatch) {
    let css = styleMatch[1];
    // Apply monochromatic styling
    css = css.replace(/--terra:\s*[^;]+;/g, '--terra: #333;');
    css = css.replace(/--sage:\s*[^;]+;/g, '--sage: #555;');
    css = css.replace(/--plum:\s*[^;]+;/g, '--plum: #111;');
    css = css.replace(/--sand:\s*[^;]+;/g, '--sand: #777;');
    css = css.replace(/--terra-bg:\s*[^;]+;/g, '--terra-bg: #EFEFEF;');
    css = css.replace(/--sage-bg:\s*[^;]+;/g, '--sage-bg: #F4F4F4;');
    css = css.replace(/--plum-bg:\s*[^;]+;/g, '--plum-bg: #E5E5E5;');
    css = css.replace(/--sand-bg:\s*[^;]+;/g, '--sand-bg: #FAFAFA;');
    css = css.replace(/--bg:\s*[^;]+;/g, '--bg: #F8F6F1;'); // Keep the warm beige background!
    
    // Additional styling for the hero bg and logo
    css += `\n
    .hero-card { position: relative; overflow: hidden; }
    .hero-card::before { content: ''; position: absolute; inset: -20px; background: url('/assets/hero.png') center/cover; opacity: 0.15; mix-blend-mode: multiply; pointer-events: none; z-index: 0;}
    .hero-card > * { position: relative; z-index: 1; }
    #brandAvatar { background: transparent !important; }
    `;
    
    fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css', css);
}

// EXTRACT HTML
const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/);
if(bodyMatch) {
    let bodyHtml = bodyMatch[1];
    // Remove original script block
    bodyHtml = bodyHtml.replace(/<script>[\s\S]*?<\/script>/g, '');
    
    // Replace text logo with SVG logo
    bodyHtml = bodyHtml.replace(
        /<div class="brand-mark" id="brandAvatar">.*?<\/div>/g,
        '<div class="brand-mark" id="brandAvatar"><svg viewBox="0 0 150 150" style="width: 32px; height: 32px; fill: var(--ink);"><path d="m141.6 109.1-24.3-20.8v-29.3l24.9-21.3c0.3-0.4 0.1-0.4 0.1-2.1v-31.6c0-1.5-1.6-2-2.6-1.1l-50.9 39.9c-0.4 0.4-0.6 0.8-0.6 1.2v8.8h-25.9v-9.4c0-0.5-0.3-0.9-0.6-1.1l-51.4-39.5c-1-0.8-2.7-0.1-2.7 1.2v31.9c0 0.5 0.2 1 0.6 1.3l24.7 21.1v29.8l-24.8 21.1c-0.4 0.3-0.5 0.7-0.5 1.2v35.6c0 1.5 1.9 2.2 2.9 1.3l51.2-43.6c0.4-0.3 0.6-0.8 0.6-1.2v-19.5l13.1 10.6 12.8-10.4v19.1c0 0.5 0.2 1 0.6 1.3l50.5 43.6c1 1 3.1 0.4 3.1-1.1v-35.7c0-0.5-0.4-1-0.8-1.3zm-50.2-64.5 47.6-36.9v28.4l-47.6 40.4v-31.9zm-80.7-37.3 48.4 36.8v32l-48.4-41.1v-27.7zm25.5 53.8 14.9 12.5-15 11.9 0.1-24.4zm22.9 40.3-48.4 41.2v-31.5l43-35.3 5.4 4.4v21.2zm16.2-11.8-13-10.8v-22.6h25.9v22.9l-12.9 10.5zm16.1-9 5.7-4.7 41.9 35.2v31.4l-47.6-41.2v-20.7zm22.9 5-14.7-11.7 14.7-12.3v24z"/></svg></div>'
    );
    
    // Write out new index.html
    const headHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>日常集 - 生活工作台</title>
    <link rel="stylesheet" href="/style.css?v=3">
    <link rel="manifest" href="/manifest.json">
</head>
<body>
`;
    const footerHtml = `\n<script src="/app.js?v=3"></script>\n</body>\n</html>`;
    fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html', headHtml + bodyHtml + footerHtml);
}

// Write the mock app.js which just runs janus_script_2.js logic but overrides db fetch
const originalJs = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/janus_script_2.js', 'utf8');

// We intercept the window.__SMART_PAGE__.database
const mockDbSetup = `
window.__SMART_PAGE__ = {
  database: {
    query: async function({databaseId, pageSize, startCursor}) {
      try {
        let endpoint = '/api/' + (
          databaseId === 'db_money' ? 'money_records' :
          databaseId === 'db_planner' ? 'planner_tasks' :
          databaseId === 'db_fitness' ? 'fitness_logs' :
          databaseId === 'db_home' ? 'shopping_items' :
          databaseId === 'db_habit' ? 'habits' :
          databaseId === 'db_media' ? 'media_records' : databaseId
        );
        let res = await fetch(endpoint);
        let data = await res.json();
        // Format for janus: array of {id, properties: {}}
        let results = data.map(row => {
          let properties = {};
          if (databaseId === 'db_money') {
            properties['日期'] = {date: row.date};
            properties['分类'] = {text: row.category};
            properties['金额'] = {currency: row.amount};
            properties['备注'] = {text: (row.flow === 'income' ? '收入：' : '') + row.note};
          } else if (databaseId === 'db_habit') {
            properties['习惯'] = {text: row.name};
            properties['日期'] = {date: '2026-08-20'}; // placeholder
            properties['数值'] = {number: 0};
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
          return { id: row.id, properties };
        });
        return { results: results, hasMore: false };
      } catch(e) {
        console.error(e);
        return { results: [], hasMore: false };
      }
    },
    addRecord: async function({databaseId, properties}) {
        let endpoint = '/api/' + (
          databaseId === 'db_money' ? 'money_records' :
          databaseId === 'db_planner' ? 'planner_tasks' :
          databaseId === 'db_fitness' ? 'fitness_logs' :
          databaseId === 'db_home' ? 'shopping_items' :
          databaseId === 'db_habit' ? 'habits' :
          databaseId === 'db_media' ? 'media_records' : databaseId
        );
        let payload = {};
        if (databaseId === 'db_money') {
            payload = {
                id: Date.now().toString(),
                date: properties['日期']?.date,
                amount: properties['金额']?.currency,
                category: properties['分类']?.text,
                note: properties['备注']?.text,
                flow: properties['备注']?.text?.startsWith('收入') ? 'income' : 'expense'
            };
        } else if (databaseId === 'db_planner') {
            payload = {
                id: Date.now().toString(),
                date: properties['日期']?.date,
                title: properties['要做什么']?.text,
                time: properties['时间']?.text,
                priority: properties['优先级']?.select?.name,
                list: properties['清单']?.select?.name,
                note: properties['备注']?.text,
                remind: properties['提醒']?.checkbox ? 1 : 0,
                done: properties['完成']?.checkbox ? 1 : 0
            };
        } else if (databaseId === 'db_fitness') {
            payload = {
                id: Date.now().toString(),
                date: properties['日期']?.date,
                weight: properties['体重']?.number,
                body_fat: properties['体脂率']?.number,
                calories: properties['热量']?.number,
                duration: properties['运动']?.number,
                note: properties['备注']?.text
            };
        } else if (databaseId === 'db_home') {
            payload = {
                id: Date.now().toString(),
                name: properties['物品']?.text,
                quantity: properties['数量']?.text,
                category: properties['分类']?.select?.name,
                price: properties['金额']?.number,
                priority: properties['优先级']?.select?.name,
                note: properties['备注']?.text,
                bought: properties['状态']?.checkbox ? 1 : 0
            };
        }
        try {
            await fetch(endpoint, {
                method: 'POST', 
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload)
            });
            return { id: payload.id };
        } catch(e) {
            return { id: payload.id };
        }
    },
    updateRecord: async function({databaseId, recordId, properties}) {
       // Just mock success, the app holds state locally anyway
       return {};
    },
    deleteRecord: async function({databaseId, recordId}) {
       return {};
    }
  }
};
`;

const modifiedJs = originalJs.replace(
    'try { if (window.__SMART_PAGE__ && window.__SMART_PAGE__.database)', 
    'try { if (window.__SMART_PAGE__ && window.__SMART_PAGE__.database)'
); // we just prepend our mockDbSetup

fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', mockDbSetup + '\\n' + originalJs);
