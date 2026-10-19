const fs = require('fs');

let html = fs.readFileSync('public/index.html', 'utf8');

// 1. Reduce size to 48px
html = html.replace(/width:56px;height:56px;/g, 'width:48px;height:48px;');

// 2. Prevent click bubbling
if (!html.includes('event.stopPropagation()')) {
  html = html.replace('class="navbar-logo-link brand-mark"', 'class="navbar-logo-link brand-mark" onclick="event.stopPropagation();"');
}

// 3. Bump version
html = html.replace(/v=20/g, 'v=21');
fs.writeFileSync('public/index.html', html);

let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/atom-v20/g, 'atom-v21');
fs.writeFileSync('public/sw.js', sw);

console.log('Fixed size and click overlap');
