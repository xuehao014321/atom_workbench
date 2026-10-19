const fs = require('fs');
let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/CACHE_NAME = '[^']+'/g, "CACHE_NAME = 'atom-v19'");
fs.writeFileSync('public/sw.js', sw);

// also let's make sure the size in index.html is 51px (or maybe 56px to be safe)
let html = fs.readFileSync('public/index.html', 'utf8');
html = html.replace(/width:51px;height:51px;/g, 'width:56px;height:56px;');
// and in style.css ensure brand-inner gap is larger to accommodate the big logo
let css = fs.readFileSync('public/style.css', 'utf8');
css = css.replace('.brand-inner{display:flex;align-items:center;gap:12px}', '.brand-inner{display:flex;align-items:center;gap:16px}');
fs.writeFileSync('public/index.html', html);
fs.writeFileSync('public/style.css', css);

console.log('Cache busted and size increased to 56px');
