const fs = require('fs');

const navFix = `

// ======== ROBUST NAV FIX ========
document.addEventListener('DOMContentLoaded', function() {
  ['brandSettings', 'habitSettings', 'planSettings', 'fitnessProfileSettings'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) { el.hidden = true; el.style.display = 'none'; }
  });

  document.querySelectorAll('[data-nav]').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var view = btn.dataset.nav;
      var target = document.getElementById('view-' + view);
      if (!target) return;
      document.querySelectorAll('.view').forEach(function(el) {
        el.classList.toggle('active', el === target);
      });
      document.querySelectorAll('[data-nav]').forEach(function(el) {
        el.classList.toggle('active', el.dataset.nav === view);
      });
      var titleEl = document.getElementById('viewTitle');
      if (titleEl) titleEl.textContent = target.dataset.title || '';
      if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, true);
  });

  console.log('[NAV FIX] Bound', document.querySelectorAll('[data-nav]').length, 'nav items');
});
`;

let js = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', 'utf8');
js = js + navFix;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', js);

// Verify syntax by trying to parse
try {
  new Function(js);
  console.log('Syntax OK. File size:', js.length, 'bytes');
} catch(e) {
  console.error('SYNTAX ERROR:', e.message);
}
