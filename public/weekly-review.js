(() => {
  'use strict';

  let activeOffset = 0;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(currency, amount) {
    const symbols = { CNY: '¥', SGD: 'S$', MYR: 'RM ', USD: '$', HKD: 'HK$', EUR: '€', GBP: '£', JPY: '¥', AUD: 'A$' };
    const sym = symbols[currency] || `${currency} `;
    return `${sym}${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function renderWeeklyReview(review) {
    const bodyEl = document.getElementById('dashboardWeeklyReviewBody');
    const badgeEl = document.getElementById('weeklyReviewDateBadge');
    const footEl = document.getElementById('weeklyReviewFootnote');
    if (!bodyEl) return;

    if (!review) {
      if (badgeEl) badgeEl.textContent = '登录后自动汇总';
      bodyEl.innerHTML = '<div class="weekly-review-tile-sub">登录后将自动联动记账、减脂热量、习惯打卡与 AI 日报生成每周复盘卡片（每周日 21:00 自动存档并推送）。</div>';
      if (footEl) footEl.textContent = '';
      return;
    }

    if (badgeEl) {
      badgeEl.textContent = `${review.weekStart.slice(5)} ~ ${review.weekEnd.slice(5)}`;
    }

    const { spending, fitness, habits, aiAndTasks } = review;
    const spendDelta = spending.deltaPct == null
      ? `${spending.count} 笔确认支出`
      : `${spending.count} 笔 · 较上周 ${spending.deltaPct >= 0 ? '+' : ''}${spending.deltaPct}%`;
    const topCats = (spending.topCategories || []).slice(0, 2)
      .map(c => `${c.category} ${c.sharePct}%`)
      .join(' / ');

    const goalLabels = { cut: '减脂期', bulk: '增肌期', maintain: '维持期' };
    const weightNote = fitness.latestWeight
      ? `最新 ${fitness.latestWeight}kg${fitness.weightDelta != null ? ` (${fitness.weightDelta > 0 ? '+' : ''}${fitness.weightDelta}kg)` : ''}`
      : '尚未录入体重';
    const fitSub = `运动 ${fitness.totalDuration} 分钟 · ${weightNote}`;

    const topHabitNote = habits.topHabit
      ? `最佳：${habits.topHabit.name} (${habits.topHabit.days}/7天)`
      : '暂无活跃习惯';

    const aiSub = `日程完成 ${aiAndTasks.tasksDone}/${aiAndTasks.tasksTotal} (${aiAndTasks.taskCompletionRate}%)`;

    const aiChips = (aiAndTasks.aiItems || []).slice(0, 5)
      .map(item => `<span class="weekly-review-chip" title="${esc(item.note)}">🤖 ${esc(item.title)}</span>`)
      .join('');

    bodyEl.innerHTML = `
      <div class="weekly-review-grid">
        <div class="weekly-review-tile terracotta">
          <div class="weekly-review-tile-label"><span>💰 本周开销</span><span>${esc(spending.displayCurrency)}</span></div>
          <div class="weekly-review-tile-value">${esc(formatMoney(spending.displayCurrency, spending.total))}</div>
          <div class="weekly-review-tile-sub">${esc(spendDelta)}${topCats ? `<br/>${esc(topCats)}` : ''}</div>
        </div>
        <div class="weekly-review-tile sage">
          <div class="weekly-review-tile-label"><span>🔥 热量达标天数</span><span>${esc(goalLabels[fitness.goalMode] || '平衡')}</span></div>
          <div class="weekly-review-tile-value">${fitness.goalMetDays} <small style="font-size:0.78rem;font-weight:500;">/ ${fitness.totalDays} 天</small></div>
          <div class="weekly-review-tile-sub">${esc(fitSub)}</div>
        </div>
        <div class="weekly-review-tile sand">
          <div class="weekly-review-tile-label"><span>🌱 习惯完成率</span><span>${habits.completedCheckins}/${habits.possibleCheckins}</span></div>
          <div class="weekly-review-tile-value">${habits.completionRate}%</div>
          <div class="weekly-review-tile-sub">${esc(topHabitNote)}</div>
        </div>
        <div class="weekly-review-tile plum">
          <div class="weekly-review-tile-label"><span>🤖 AI 协作交付</span><span>${aiAndTasks.aiCompletedCount} 项</span></div>
          <div class="weekly-review-tile-value">${aiAndTasks.aiCompletedCount} <small style="font-size:0.78rem;font-weight:500;">项</small></div>
          <div class="weekly-review-tile-sub">${esc(aiSub)}</div>
        </div>
      </div>
      ${aiChips ? `<div class="weekly-review-ai-chips">${aiChips}</div>` : ''}
    `;

    if (footEl) {
      footEl.textContent = review.headline || '';
    }
  }

  async function loadWeeklyReviewCard(offset = activeOffset, forceSave = false) {
    activeOffset = Number(offset) || 0;
    document.querySelectorAll('[data-weekly-offset]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.weeklyOffset) === activeOffset);
    });

    if (!window.ATOM_AUTH || !window.ATOM_AUTH.authenticated || window.ATOM_AUTH.isGuest) {
      renderWeeklyReview(null);
      return;
    }

    try {
      const url = forceSave ? '/api/weekly-review/generate' : `/api/weekly-review?offset=${activeOffset}`;
      const resp = await fetch(url, forceSave
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offset: activeOffset }) }
        : { method: 'GET' }
      );
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.success && data.review) {
        renderWeeklyReview(data.review);
      }
    } catch (err) {
      console.warn('[weekly-review] load failed:', err.message);
    }
  }

  function bindWeeklyReviewControls() {
    document.querySelectorAll('[data-weekly-offset]').forEach(btn => {
      btn.addEventListener('click', () => {
        loadWeeklyReviewCard(Number(btn.dataset.weeklyOffset) || 0, false);
      });
    });
    const saveBtn = document.getElementById('btnGenerateWeeklyReview');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        const oldText = saveBtn.textContent;
        saveBtn.textContent = '生成中...';
        try {
          await loadWeeklyReviewCard(activeOffset, true);
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = oldText;
        }
      });
    }
  }

  window.loadWeeklyReviewCard = loadWeeklyReviewCard;

  document.addEventListener('DOMContentLoaded', () => {
    bindWeeklyReviewControls();
    if (window.ATOM_AUTH && window.ATOM_AUTH.authenticated && !window.ATOM_AUTH.isGuest) {
      loadWeeklyReviewCard(0, false);
    } else {
      renderWeeklyReview(null);
    }
  });
})();
