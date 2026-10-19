const html = require('fs').readFileSync('public/index.html', 'utf8');
const sidebarStart = html.indexOf('<nav class="sidebar"');
console.log('Sidebar starts at index:', sidebarStart);
console.log('--- Sidebar HTML ---');
console.log(html.substring(sidebarStart, sidebarStart + 800));
