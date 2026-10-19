const fs = require('fs');
let html = fs.readFileSync('public/index.html', 'utf8');

// 1. Extract the SVG a-tag block
const aTagRegex = /<a href="https:\/\/xuehao\.vercel\.app" class="navbar-logo-link brand-mark"[\s\S]*?<\/a>/;
const aTagMatch = html.match(aTagRegex);
if (!aTagMatch) {
  console.log("Could not find the SVG a tag.");
  process.exit(1);
}
const logoHtml = aTagMatch[0];

// 2. Extract the text block
const textBlockRegex = /(<div><strong id="brandName">[\s\S]*?<\/div>)/;
const textBlockMatch = html.match(textBlockRegex);
if (!textBlockMatch) {
  console.log("Could not find text block.");
  process.exit(1);
}
const textHtml = textBlockMatch[1];

// 3. Extract the brand-edit element
const editRegex = /(<i class="brand-edit">[\s\S]*?<\/i>)/;
const editMatch = html.match(editRegex);
const editHtml = editMatch ? editMatch[1] : '<i class="brand-edit">自定义</i>';

// 4. Construct the new, perfectly separated structure
const newStructure = `
<div class="brand-wrapper" style="display:flex; align-items:center; gap:16px; padding: 0 4px 20px 8px;">
  ${logoHtml}
  <div id="brandAvatar" style="display:none"></div>
  
  <button aria-label="自定义工作台外观" class="brand" id="brandSettingsBtn" type="button" style="padding:0; margin:0; width:auto; text-align:left; flex:1;">
    ${textHtml}
    ${editHtml}
  </button>
</div>
`;

// 5. Replace the old button structure
const oldButtonRegex = /<button aria-label="自定义工作台外观" class="brand" id="brandSettingsBtn" type="button">[\s\S]*?<\/button>/;
html = html.replace(oldButtonRegex, newStructure);

// 6. Update cache version to v22
html = html.replace(/v=21/g, 'v=22');
fs.writeFileSync('public/index.html', html);

let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/atom-v21/g, 'atom-v22');
fs.writeFileSync('public/sw.js', sw);

console.log('Structure restructured successfully and bumped to v22');
