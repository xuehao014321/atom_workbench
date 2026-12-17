(() => {
  'use strict';
  let activeOffset = 0;
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const formatMoney = (c, a) => `${({ CNY: '¥', SGD: 'S$', MYR: 'RM ', USD: '$', HKD: 'HK$', EUR: '€', GBP: '£', JPY: '¥', AUD: 'A$' }[c] || `${c} `)}${Number(a || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  function renderWeeklyReview(review) {
    const bodyEl = document.getElementById('dashboardWeeklyReviewBody'), badgeEl = document.getElementById('weeklyReviewDateBadge'), footEl = document.getElementById('weeklyReviewFootnote');
    if (!bodyEl) return;
    if (!review) {
      if (badgeEl) badgeEl.textContent = '登录后自动汇总';
      bodyEl.innerHTML = '<div class="weekly-review-tile-sub">登录后将自动联动记账、减脂热量、习惯打卡与 AI 日报生成每周复盘卡片（每周日 21:00 自动存档并推送）。</div>';
      if (footEl) footEl.textContent = '';
      return;
    }
    if (badgeEl) badgeEl.textContent = `${review.weekStart.slice(5)} ~ ${review.weekEnd.slice(5)}`;
    const { spending, fitness, habits, aiAndTasks } = review;
    const spendDelta = spending.deltaPct == null ? `${spending.count} 笔确认支出` : `${spending.count} 笔 · 较上周 ${spending.deltaPct >= 0 ? '+' : ''}${spending.deltaPct}%`;
    const topCats = (spending.topCategories || []).slice(0, 2).map(c => `${c.category} ${c.sharePct}%`).join(' / ');
    const goalLabels = { cut: '减脂期', bulk: '增肌期', maintain: '维持期' };
    const weightNote = fitness.latestWeight ? `最新 ${fitness.latestWeight}kg${fitness.weightDelta != null ? ` (${fitness.weightDelta > 0 ? '+' : ''}${fitness.weightDelta}kg)` : ''}` : '尚未录入体重';
    const topHabitNote = habits.topHabit ? `最佳：${habits.topHabit.name} (${habits.topHabit.days}/7天)` : '暂无活跃习惯';
    const aiChips = (aiAndTasks.aiItems || []).slice(0, 5).map(i => `<span class="weekly-review-chip" title="${esc(i.note)}">🤖 ${esc(i.title)}</span>`).join('');
    const tile = (cls, lbl, tag, val, sub) => `<div class="weekly-review-tile ${cls}"><div class="weekly-review-tile-label"><span>${lbl}</span><span>${tag}</span></div><div class="weekly-review-tile-value">${val}</div><div class="weekly-review-tile-sub">${sub}</div></div>`;

    bodyEl.innerHTML = `<div class="weekly-review-grid">` +
      tile('terracotta', '💰 本周开销', esc(spending.displayCurrency), esc(formatMoney(spending.displayCurrency, spending.total)), `${esc(spendDelta)}${topCats ? `<br/>${esc(topCats)}` : ''}`) +
      tile('sage', '🔥 热量达标天数', esc(goalLabels[fitness.goalMode] || '平衡'), `${fitness.goalMetDays} <small style="font-size:0.78rem;font-weight:500;">/ ${fitness.totalDays} 天</small>`, esc(`运动 ${fitness.totalDuration} 分钟 · ${weightNote}`)) +
      tile('sand', '🌱 习惯完成率', `${habits.completedCheckins}/${habits.possibleCheckins}`, `${habits.completionRate}%`, esc(topHabitNote)) +
      tile('plum', '🤖 AI 协作交付', `${aiAndTasks.aiCompletedCount} 项`, `${aiAndTasks.aiCompletedCount} <small style="font-size:0.78rem;font-weight:500;">项</small>`, esc(`日程完成 ${aiAndTasks.tasksDone}/${aiAndTasks.tasksTotal} (${aiAndTasks.taskCompletionRate}%)`)) +
      `</div>${aiChips ? `<div class="weekly-review-ai-chips">${aiChips}</div>` : ''}`;
    if (footEl) footEl.textContent = review.headline || '';
  }

  async function loadWeeklyReviewCard(offset = activeOffset, forceSave = false) {
    activeOffset = Number(offset) || 0;
    document.querySelectorAll('[data-weekly-offset]').forEach(b => b.classList.toggle('active', Number(b.dataset.weeklyOffset) === activeOffset));
    if (!window.ATOM_AUTH?.authenticated || window.ATOM_AUTH.isGuest) return renderWeeklyReview(null);
    try {
      const url = forceSave ? '/api/weekly-review/generate' : `/api/weekly-review?offset=${activeOffset}`;
      const resp = await fetch(url, forceSave ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offset: activeOffset }) } : { method: 'GET' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success && data.review) renderWeeklyReview(data.review);
    } catch (err) { console.warn('[weekly-review] load failed:', err.message); }
  }

  window.loadWeeklyReviewCard = loadWeeklyReviewCard;
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-weekly-offset]').forEach(b => b.addEventListener('click', () => loadWeeklyReviewCard(Number(b.dataset.weeklyOffset) || 0, false)));
    const saveBtn = document.getElementById('btnGenerateWeeklyReview');
    saveBtn?.addEventListener('click', async () => {
      saveBtn.disabled = true; const old = saveBtn.textContent; saveBtn.textContent = '生成中...';
      try { await loadWeeklyReviewCard(activeOffset, true); } finally { saveBtn.disabled = false; saveBtn.textContent = old; }
    });
    if (window.ATOM_AUTH?.authenticated && !window.ATOM_AUTH.isGuest) loadWeeklyReviewCard(0, false);
    else renderWeeklyReview(null);
  });
})();
