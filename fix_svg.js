const fs = require('fs');

// 1. Fix CSS so SVG takes full width of container, overriding global `svg { width: 20px }`
let css = fs.readFileSync('public/style.css', 'utf8');
css += '\n.brand-mark svg { width: 100% !important; height: 100% !important; }\n';
fs.writeFileSync('public/style.css', css);

// 2. Bump cache version again in SW and Index
let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/CACHE_NAME = 'atom-v19'/g, "CACHE_NAME = 'atom-v20'");
fs.writeFileSync('public/sw.js', sw);

let html = fs.readFileSync('public/index.html', 'utf8');
html = html.replace(/v=19/g, 'v=20');
// ensure nav-logo-wrap has 56px (it should already from earlier but just in case)
html = html.replace(/width:51px;height:51px;/g, 'width:56px;height:56px;');
fs.writeFileSync('public/index.html', html);

console.log('Fixed SVG size and bumped to v20');
