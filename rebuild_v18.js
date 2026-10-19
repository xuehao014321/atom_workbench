const fs = require('fs');

const rawHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');

// ================= CSS =================
const styleMatch = rawHtml.match(/<style>([\s\S]*?)<\/style>/);
const css = styleMatch[1];
const overrides = `
/* === ATOM LAB THEME === */
:root {
  --paper: #F4F4F6; --card: #FFFFFF; --ink: #0A0A0C; --muted: #6E6E73;
  --line: rgba(0,0,0,0.08); --plum: #0A0A0C; --plum-soft: #EDEDF2;
  --terra: #2C2C30; --terra-soft: #EFEFF4; --sage: #48484A; --sage-soft: #E8E8EE;
  --sand: #636366; --sand-soft: #F2F2F7; --red: #D70015; --green: #248A3D;
}
.sidebar { background: #EAEAEF; border-right: 1px solid rgba(0,0,0,0.06); }

/* --- NAV ACTIVE STRIPE --- */
.nav-item.active { background: transparent !important; color: #0A0A0C !important; font-weight: bold; position: relative; }
.nav-item.active svg { color: #0A0A0C !important; fill: #0A0A0C !important; }
.nav-item.active::before { content: ''; position: absolute; left: 0px; top: 15%; height: 70%; width: 4px; background: #0A0A0C; border-radius: 0 4px 4px 0; }

/* --- LOGO ANIMATION & STYLES --- */
.brand-mark { background: transparent !important; box-shadow: none !important; margin: 0; padding: 0; }
.navbar-logo-link { display: flex; align-items: center; justify-content: center; text-decoration: none; color: inherit; }
.nav-draw-path {
  fill: currentColor;
  stroke: none;
  stroke-width: 2px;
  stroke-dasharray: 820;
  stroke-dashoffset: 0;
  transition: fill 0.4s ease;
  transform-box: fill-box;
  transform-origin: center;
}
.navbar-logo-link:hover .navbar-logo-svg .nav-draw-path,
.navbar-logo-link:active .navbar-logo-svg .nav-draw-path,
.navbar-logo-link.touch-active .navbar-logo-svg .nav-draw-path {
  fill: none;
  stroke: currentColor;
  stroke-dashoffset: 820;
  animation: strokeDraw 4s cubic-bezier(0.4, 0, 0.2, 1) forwards;
}
@keyframes strokeDraw {
  0% { stroke-dashoffset: 820; }
  100% { stroke-dashoffset: 0; }
}

/* --- HERO CARD COMPACT & ASTRO BOY CENTERED --- */
.hero-card { background: #0A0A0C !important; color: #FFFFFF !important; position: relative; overflow: hidden; min-height: 140px !important; padding: 24px !important; display: flex; flex-direction: column; justify-content: center; }
.hero-card > div { position: relative; z-index: 1; }
.hero-card h2 { color: #FFFFFF !important; margin: 6px 0 6px !important; font-size: 46px !important; }
.hero-card .eyebrow { color: rgba(255,255,255,0.6) !important; }
.hero-card p { color: rgba(255,255,255,0.8) !important; }
.hero-card p:last-child { max-width: 200px !important; margin-bottom: 0 !important; }
.hero-card::after {
  content: ''; position: absolute; right: 20px; top: 50%; transform: translateY(-50%); 
  width: 100px; height: 100px; background: url('/assets/hero.png') no-repeat right center / contain; opacity: 1; pointer-events: none; z-index: 0;
}
.score-orbit { display: none !important; }

/* --- LEFT COMPONENT (QUICK PANEL) COORDINATION --- */
.quick-panel { padding: 16px !important; display: flex; flex-direction: column; justify-content: center; }
.quick-panel .panel-head { margin-bottom: 12px !important; }
.quick-action { min-height: 70px !important; padding: 12px 10px !important; }
.quick-action>svg { width: 18px !important; height: 18px !important; }
.quick-action i { top: 8px !important; right: 8px !important; font-size: 14px !important; }

/* --- OTHER THEME ELEMENTS --- */
.heat-cell { background: #E5E5EA !important; }
.heat-cell.done { background: #0A0A0C !important; }
.heat-cell.partial { background: #8E8E93 !important; }
.daily-habit.done .habit-check { background: #0A0A0C !important; color: #FFFFFF !important; }
.habit-check.checked { background: #0A0A0C !important; color: #FFFFFF !important; }
.week-day.active, .week-day[aria-selected=true] { background: #0A0A0C !important; color: #FFFFFF !important; }
.filter-chips button.active { background: #0A0A0C !important; color: #FFFFFF !important; }
.view-toggle button.active { background: #0A0A0C !important; color: #FFFFFF !important; }
.btn.primary, button[type=submit].btn { background: #0A0A0C !important; color: #FFFFFF !important; }
.check-btn.checked { background: #0A0A0C !important; color: #FFFFFF !important; border-color: #0A0A0C !important; }
.annual-card { background: linear-gradient(135deg, #0A0A0C, #2C2C30) !important; }
[hidden] { display: none !important; }
`;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/style.css', css + overrides);


// ================= HTML =================
const bodyStart = rawHtml.indexOf('<body');
const bodyEnd = rawHtml.lastIndexOf('</body>');
let bodyHtml = rawHtml.substring(rawHtml.indexOf('>', bodyStart) + 1, bodyEnd);
const scriptStart = bodyHtml.indexOf('<script>');
const scriptEnd = bodyHtml.lastIndexOf('</script>');
if (scriptStart !== -1 && scriptEnd !== -1) {
  bodyHtml = bodyHtml.substring(0, scriptStart) + bodyHtml.substring(scriptEnd + 9);
}

const logoPathD = 'm141.6 109.1-24.3-20.8v-29.3l24.9-21.3c0.3-0.4 0.1-0.4 0.1-2.1v-31.6c0-1.5-1.6-2-2.6-1.1l-50.9 39.9c-0.4 0.4-0.6 0.8-0.6 1.2v8.8h-25.9v-9.4c0-0.5-0.3-0.9-0.6-1.1l-51.4-39.5c-1-0.8-2.7-0.1-2.7 1.2v31.9c0 0.5 0.2 1 0.6 1.3l24.7 21.1v29.8l-24.8 21.1c-0.4 0.3-0.5 0.7-0.5 1.2v35.6c0 1.5 1.9 2.2 2.9 1.3l51.2-43.6c0.4-0.3 0.6-0.8 0.6-1.2v-19.5l13.1 10.6 12.8-10.4v19.1c0 0.5 0.2 1 0.6 1.3l50.5 43.6c1 1 3.1 0.4 3.1-1.1v-35.7c0-0.5-0.4-1-0.8-1.3zm-50.2-64.5 47.6-36.9v28.4l-47.6 40.4v-31.9zm-80.7-37.3 48.4 36.8v32l-48.4-41.1v-27.7zm25.5 53.8 14.9 12.5-15 11.9 0.1-24.4zm22.9 40.3-48.4 41.2v-31.5l43-35.3 5.4 4.4v21.2zm16.2-11.8-13-10.8v-22.6h25.9v22.9l-12.9 10.5zm16.1-9 5.7-4.7 41.9 35.2v31.4l-47.6-41.2v-20.7zm22.9 5-14.7-11.7 14.7-12.3v24z';

const animatedLogoHtml = `
<a href="https://example.com" class="navbar-logo-link brand-mark" style="text-decoration:none; color:inherit; display:flex; align-items:center;">
  <div id="nav-logo-wrap" style="opacity:0; width:34px;height:34px;display:flex;align-items:center;justify-content:center;transform-origin:center; cursor:pointer;">
    <svg class="navbar-logo-svg" viewBox="0 0 150 150" width="100%" height="100%" style="overflow:visible;color:#0A0A0C;">
      <defs>
        <clipPath id="nav_cp_left"><rect x="0" y="-10" width="55" height="170"/></clipPath>
        <clipPath id="nav_cp_right"><rect x="95" y="-10" width="55" height="170"/></clipPath>
        <clipPath id="nav_cp_center"><rect x="55" y="-10" width="40" height="170"/></clipPath>
      </defs>
      <path id="nav_seg_l" class="nav-draw-path" clip-path="url(#nav_cp_left)" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="${logoPathD}"/>
      <path id="nav_seg_r" class="nav-draw-path" clip-path="url(#nav_cp_right)" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="${logoPathD}"/>
      <path id="nav_seg_c" class="nav-draw-path" clip-path="url(#nav_cp_center)" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="${logoPathD}"/>
    </svg>
  </div>
</a>
<div id="brandAvatar" style="display:none"></div>
`;

bodyHtml = bodyHtml.replace(/<div class="brand-mark" id="brandAvatar">.*?<\/div>/, animatedLogoHtml);

// Hide form fields as before
bodyHtml = bodyHtml.replace(/<label class="field"><span>头像文字<\/span><input maxlength="2" name="avatar" placeholder="日" required=""><\/input><\/label>/g, '<label class="field" style="display:none;"><span>头像文字</span><input maxlength="2" name="avatar" placeholder="日" value="日"></input></label>');
bodyHtml = bodyHtml.replace(/<div class="field"><span>主题色<\/span><div class="theme-swatches">[\s\S]*?<\/div><\/div>/, '<div class="field" style="display:none;"><span>主题色</span><div class="theme-swatches"><label><input name="theme" type="radio" value="plum" checked></input><i></i></label></div></div>');

// Static logo for preview modal
bodyHtml = bodyHtml.replace(/<div class="brand-mark" id="previewAvatar">.*?<\/div>/, `<div class="brand-mark"><svg viewBox="0 0 150 150"><path d="${logoPathD}"/></svg></div><div id="previewAvatar" style="display:none"></div>`);

const finalHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>日常集 · ATOM LAB</title>
  <link rel="stylesheet" href="/style.css?v=18">
  <link rel="manifest" href="/manifest.json">
  <meta name="theme-color" content="#EAEAEF">
</head>
<body>
${bodyHtml}
<script src="/app.js?v=18"></script>
</body>
</html>`;
fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/index.html', finalHtml);


// ================= JS =================
let originalJs = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/janus_script_2.js', 'utf8');

const logoAnimJs = `
document.addEventListener('DOMContentLoaded', () => {
  const navWrap = document.getElementById('nav-logo-wrap');
  const navLink = document.querySelector('.navbar-logo-link');
  const seg_l = document.getElementById('nav_seg_l');
  const seg_r = document.getElementById('nav_seg_r');
  const seg_c = document.getElementById('nav_seg_c');

  if (navWrap && seg_l && seg_r && seg_c) {
    navWrap.style.opacity = '1';

    const playCoinFlip = () => {
      if(navWrap.getAnimations) navWrap.getAnimations().forEach(a => a.cancel());
      navWrap.animate([
        { opacity: 0, transform: 'perspective(600px) rotateY(-180deg) scale(0.5)' },
        { opacity: 1, transform: 'perspective(600px) rotateY(10deg) scale(1.05)', offset: 0.65 },
        { opacity: 1, transform: 'perspective(600px) rotateY(-5deg) scale(0.98)', offset: 0.82 },
        { opacity: 1, transform: 'perspective(600px) rotateY(2deg) scale(1.01)', offset: 0.92 },
        { opacity: 1, transform: 'perspective(600px) rotateY(0deg) scale(1)' }
      ], { duration: 1000, easing: 'ease-out', fill: 'forwards' });
    };
    
    setTimeout(playCoinFlip, 1000);
    navWrap.addEventListener('mouseenter', playCoinFlip);
    
    if (navLink) {
      navLink.addEventListener('touchstart', (e) => {
        playCoinFlip();
        navLink.classList.add('touch-active');
      }, { passive: true });
      navLink.addEventListener('touchend', () => {
        setTimeout(() => navLink.classList.remove('touch-active'), 4000);
      }, { passive: true });
    }

    seg_l.animate([
      { opacity: 0, transform: 'translateX(-40px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });

    seg_r.animate([
      { opacity: 0, transform: 'translateX(40px)' },
      { opacity: 1, transform: 'translateX(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });

    seg_c.animate([
      { opacity: 0, transform: 'translateY(-40px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 700, delay: 80, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });
  }
});
`;

let appJs = fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', 'utf8');

if(!appJs.includes('playCoinFlip')) {
  appJs += '\n' + logoAnimJs;
  fs.writeFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/app.js', appJs);
}

console.log('Rebuild v18 done.');
