const fs = require('fs');
const html = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html', 'utf8');
const js = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', 'utf8');

const idMatches = js.matchAll(/document\.getElementById\(['"]([^'"]+)['"]\)/g);
const missing = new Set();
for(const m of idMatches) {
    const id = m[1];
    if (!html.includes('id="' + id + '"') && !html.includes("id='" + id + "'")) {
        missing.add(id);
    }
}
console.log('Missing IDs:', Array.from(missing));
