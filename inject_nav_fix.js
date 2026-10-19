const fs = require('fs');

let js = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', 'utf8');

const navFix = `

// ======== ROBUST NAV FIX ========
// After DOM loaded, directly re-attach click listeners to ALL nav items
// This bypasses any IIFE scope issues and overlay blocking
document.addEventListener('DOMContentLoaded', function() {
  // 1. Force-hide any settings-backdrop modals that might be blocking clicks
  ['brandSettings', 'habitSettings', 'planSettings', 'fitnessProfileSettings'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) {
      el.hidden = true;
      el.setAttribute('hidden', '');
      el.style.display = 'none';
    }
  });

  // 2. Directly bind every [data-nav] button with a capturing click handler
  document.querySelectorAll('[data-nav]').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var view = btn.dataset.nav;
      var target = document.getElementById('view-' + view);
      if (!target) {
        console.warn('[NAV] view not found:', 'view-' + view);
        return;
      }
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
    }, true); // useCapture=true ensures this fires before any blocking handlers
  });

  console.log('[NAV FIX] Bound', document.querySelectorAll('[data-nav]').length, 'nav items OK');
});
`;

js = js + navFix;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', js);
console.log('Nav fix appended to app.js OK');
