const fs = require('fs');

// 1. Update index.html
let html = fs.readFileSync('public/index.html', 'utf8');
if (!html.includes('favicon.svg')) {
  html = html.replace('</head>', '  <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=23">\n</head>');
}
html = html.replace(/v=22/g, 'v=23');
fs.writeFileSync('public/index.html', html);

// 2. Update sw.js
let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/atom-v22/g, 'atom-v23');
if (!sw.includes('/favicon.svg')) {
  sw = sw.replace("'/manifest.json'", "'/manifest.json',\n  '/favicon.svg'");
}
fs.writeFileSync('public/sw.js', sw);

console.log('Successfully set favicon and bumped SW to v23');
