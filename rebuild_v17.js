const fs = require('fs');

const rawHtml = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/ae4f5f6f-627c-4118-8324-fd69369cfcab/scratch/reconstructed.html', 'utf8');

// 1. CSS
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
.nav-item.active { 
  background: transparent !important; 
  color: #0A0A0C !important; 
  font-weight: bold;
  position: relative;
}
.nav-item.active svg { color: #0A0A0C !important; fill: #0A0A0C !important; }
.nav-item.active::before {
  content: '';
  position: absolute;
  left: 0px; 
  top: 15%;
  height: 70%;
  width: 4px;
  background: #0A0A0C;
  border-radius: 0 4px 4px 0;
}

/* --- LOGO FIX --- */
.brand-mark { background: transparent !important; box-shadow: none !important; }
.brand-mark svg { fill: #0A0A0C !important; width: 34px !important; height: 34px !important; }

/* --- HERO CARD COMPACT & ASTRO BOY CENTERED --- */
.hero-card { 
  background: #0A0A0C !important; 
  color: #FFFFFF !important; 
  position: relative; 
  overflow: hidden;
  min-height: 140px !important; /* Compact height */
  padding: 24px !important;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.hero-card > div { position: relative; z-index: 1; }
.hero-card h2 { 
  color: #FFFFFF !important; 
  margin: 6px 0 6px !important;
  font-size: 46px !important;
}
.hero-card .eyebrow { color: rgba(255,255,255,0.6) !important; }
.hero-card p { color: rgba(255,255,255,0.8) !important; }
.hero-card p:last-child { max-width: 200px !important; margin-bottom: 0 !important; }

/* Astro boy */
.hero-card::after {
  content: ''; 
  position: absolute; 
  right: 20px; 
  top: 50%; 
  transform: translateY(-50%); /* perfectly centered vertically */
  width: 100px; 
  height: 100px;
  background: url('/assets/hero.png') no-repeat right center / contain;
  opacity: 1; 
  pointer-events: none; 
  z-index: 0;
}

/* Hide original score orbit to keep it clean */
.score-orbit { display: none !important; }


/* --- LEFT COMPONENT (QUICK PANEL) COORDINATION --- */
.quick-panel {
  padding: 16px !important;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.quick-panel .panel-head {
  margin-bottom: 12px !important;
}
.quick-action {
  min-height: 70px !important;
  padding: 12px 10px !important;
}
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
console.log('CSS updated successfully.');
