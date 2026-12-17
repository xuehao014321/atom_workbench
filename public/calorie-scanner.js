/**
 * Calorie Vision Scanner Component
 */
(function () {
  let modalOverlay = null, currentResult = null, onCompleteCallback = null, selectedBase64 = '';
  const $ = id => document.getElementById(id);

  function ensureModal() {
    if (modalOverlay) return;
    modalOverlay = document.createElement('div');
    modalOverlay.className = 'calorie-modal-overlay'; modalOverlay.id = 'calorieScanModal';
    modalOverlay.innerHTML = `
      <div class="calorie-modal-container">
        <div class="calorie-modal-header"><div><h3>📸 AI 拍照与拖拽识算卡路里</h3><p>基于视觉多模态分析与中国营养学会数据库 · 自动估算热量与三大营养素</p></div><button type="button" class="calorie-modal-close" id="calorieModalCloseBtn">&times;</button></div>
        <div class="calorie-modal-body">
          <input type="file" id="calorieCameraInput" accept="image/*" capture="environment" style="display:none;" />
          <input type="file" id="calorieGalleryInput" accept="image/*" style="display:none;" />
          <div class="calorie-viewfinder" id="calorieViewfinder" title="直接点击取景框拍照，或使用下方按钮">
            <button type="button" class="calorie-repick-pill" id="btnRepickPhoto">🔄 重新拍照 / 选图</button>
            <div class="calorie-scanner-laser"></div><img id="caloriePreviewImg" alt="食物照片预览" />
            <div class="calorie-viewfinder-placeholder"><span class="cam-icon">🍽️</span><strong>点击取景框拍照，或从相册选择照片</strong><small>支持手机直接现场实拍、选择相册照片，或电脑拖拽/粘贴截图</small></div>
            <div class="calorie-drop-overlay"><span>📂 松开鼠标立即识别</span></div>
          </div>
          <div class="calorie-action-buttons-row">
            <button type="button" class="btn-source-cam" id="btnTriggerCamera" title="唤起手机后置摄像头直接拍照"><span class="btn-source-icon">📷</span><span class="btn-source-text"><strong>现场拍照</strong><small>调用摄像头实时拍摄</small></span></button>
            <button type="button" class="btn-source-gallery" id="btnTriggerGallery" title="从手机相册或电脑文件中选择照片"><span class="btn-source-icon">🖼️</span><span class="btn-source-text"><strong>从相册选择</strong><small>选取已拍摄的美食照片</small></span></button>
          </div>
          <div class="calorie-hint-wrap"><input type="text" id="calorieHintInput" placeholder="补充文字说明（可选，如：少油、半碗饭、全麦等）..." /><button type="button" class="btn-scan-action" id="btnStartScan"><span>⚡ 开始识别</span></button></div>
          <div class="calorie-quick-presets"><small>常用减脂增肌健康餐快速填入：</small><div class="calorie-preset-pills">
            <button type="button" class="calorie-preset-pill" data-preset="鸡胸">🍗 香煎鸡胸糙米便当</button><button type="button" class="calorie-preset-pill" data-preset="牛排">🥩 西冷牛排紫薯餐</button><button type="button" class="calorie-preset-pill" data-preset="三文鱼">🐟 三文鱼牛油果能量碗</button>
            <button type="button" class="calorie-preset-pill" data-preset="早餐">🍳 水煮蛋全麦吐司早餐</button><button type="button" class="calorie-preset-pill" data-preset="酸奶">🥣 希腊酸奶蓝莓燕麦</button><button type="button" class="calorie-preset-pill" data-preset="意面">🍝 鲜虾荞麦面</button>
          </div></div>
          <div class="calorie-result-card" id="calorieResultCard">
            <div class="calorie-result-summary"><div><h4 id="calorieMealTitle">识别结果</h4><small id="calorieMealTime" style="color:var(--muted);font-size:11.5px;"></small></div><div class="calorie-total-badge" id="calorieTotalBadge">0 kcal</div></div>
            <div class="calorie-macro-bar">
              <div class="calorie-macro-pill"><span>🥩 蛋白质</span><strong id="calorieProteinVal">0g</strong></div>
              <div class="calorie-macro-pill"><span>🍚 碳水化合物</span><strong id="calorieCarbsVal">0g</strong></div>
              <div class="calorie-macro-pill"><span>🥑 脂肪</span><strong id="calorieFatVal">0g</strong></div>
            </div>
            <div class="calorie-items-list" id="calorieItemsList"></div><div class="calorie-advice-box" id="calorieAdviceBox"></div>
          </div>
        </div>
        <div class="calorie-modal-footer"><button type="button" class="btn" id="btnCancelScan" style="border:1px solid var(--border,#d5cdc3);background:#fff;">取消</button><button type="button" class="btn-fill-calorie" id="btnApplyCalorie" style="display:none;"><span>✅ 一键填入今日饮食卡路里</span></button></div>
      </div>`;
    document.body.appendChild(modalOverlay);
    bindModalEvents();
  }

  function compressImage(file, maxW = 1200, maxH = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => {
        const img = new Image();
        img.onload = () => {
          let { width: w, height: h } = img;
          if (w > maxW || h > maxH) {
            if (w > h) { h = Math.round((h * maxW) / w); w = maxW; }
            else { w = Math.round((w * maxH) / h); h = maxH; }
          }
          const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
          try { window.__LAST_FOOD_VISUAL_STATS__ = analyzeCanvasVisuals(ctx, w, h); } catch {}
          resolve(canvas.toDataURL(file.type || 'image/jpeg', quality));
        };
        img.onerror = reject; img.src = e.target.result;
      };
      reader.onerror = reject; reader.readAsDataURL(file);
    });
  }

  async function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return alert('请选择或拖入有效的图片文件（JPG, PNG, WebP 等）');
    const vf = $('calorieViewfinder'), hint = $('calorieHintInput'), btn = $('btnStartScan');
    try {
      const b64 = await compressImage(file);
      selectedBase64 = b64; $('caloriePreviewImg').src = b64; vf.classList.add('has-image');
      if (hint?.value.trim()) performScan();
      else {
        if (btn) btn.innerHTML = '<span>🚀 开始智能解析 (可先补充菜品)</span>';
        if (hint) { hint.placeholder = '📸 照片已载入！在此输入菜品（如：牛肉面），识别更精准'; hint.focus(); }
      }
    } catch { alert('图片处理失败，请重试'); }
  }

  function bindModalEvents() {
    const vf = $('calorieViewfinder'), cam = $('calorieCameraInput'), gal = $('calorieGalleryInput'), hint = $('calorieHintInput');
    const closeModal = () => modalOverlay.classList.remove('active');
    $('calorieModalCloseBtn').addEventListener('click', closeModal);
    $('btnCancelScan').addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', e => e.target === modalOverlay && closeModal());
    $('btnRepickPhoto')?.addEventListener('click', e => { e.stopPropagation(); gal?.click(); });
    vf.addEventListener('click', () => gal?.click());
    $('btnTriggerCamera')?.addEventListener('click', e => { e.stopPropagation(); cam?.click(); });
    $('btnTriggerGallery')?.addEventListener('click', e => { e.stopPropagation(); gal?.click(); });
    [cam, gal].forEach(inp => inp?.addEventListener('change', e => e.target.files?.[0] && handleFile(e.target.files[0])));

    ['dragenter', 'dragover'].forEach(ev => vf.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); vf.classList.add('is-dragover'); }));
    ['dragleave', 'drop'].forEach(ev => vf.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); vf.classList.remove('is-dragover'); }));
    vf.addEventListener('drop', e => e.dataTransfer?.files?.[0] && handleFile(e.dataTransfer.files[0]));
    const box = modalOverlay.querySelector('.calorie-modal-container');
    box?.addEventListener('dragover', e => e.preventDefault());
    box?.addEventListener('drop', e => { e.preventDefault(); e.dataTransfer?.files?.[0] && handleFile(e.dataTransfer.files[0]); });

    document.addEventListener('paste', e => {
      if (!modalOverlay.classList.contains('active')) return;
      for (const item of (e.clipboardData?.items || [])) {
        if (item.type?.includes('image')) { const f = item.getAsFile(); if (f) { handleFile(f); break; } }
      }
    });
    $('btnStartScan').addEventListener('click', () => performScan());
    modalOverlay.querySelectorAll('.calorie-preset-pill').forEach(pill => pill.addEventListener('click', () => { hint.value = pill.textContent.trim(); performScan(pill.dataset.preset); }));
    $('btnApplyCalorie').addEventListener('click', () => { if (currentResult) { onCompleteCallback?.(currentResult); closeModal(); } });
  }

  async function performScan(forcedHint) {
    const vf = $('calorieViewfinder'), btn = $('btnStartScan'), card = $('calorieResultCard'), apply = $('btnApplyCalorie');
    const hint = forcedHint || $('calorieHintInput').value.trim();
    vf.classList.add('is-scanning'); btn.disabled = true; btn.innerHTML = '<span>⚡ 正在调用 DeepSeek-V3 解析...</span>';
    try {
      const headers = { 'Content-Type': 'application/json', Authorization: window.ATOM_AUTH?.token ? `Bearer ${window.ATOM_AUTH.token}` : '' };
      const body = JSON.stringify({ imageBase64: selectedBase64 || '', hint, textHint: hint, visualMetrics: window.__LAST_FOOD_VISUAL_STATS__ || null, userProfile: window.getFitnessProfile?.() || null });
      let resp = await fetch('/api/fitness/ai-calorie-scan', { method: 'POST', headers, body });
      if (resp.status === 404) resp = await fetch('/api/ai-calorie-scan', { method: 'POST', headers, body });
      if (!resp.ok) throw new Error(`服务器响应 HTTP ${resp.status}`);
      const data = await resp.json();
      if (!data?.success) throw new Error('未获取到有效营养数据');
      currentResult = data; renderResult(data);
    } catch (err) {
      const fb = await clientFallbackAnalyze(hint, window.__LAST_FOOD_VISUAL_STATS__);
      fb.advice = `⚠️ 提示：${err.message || '网络连接异常'}。已启用离线视觉反推。请按 Ctrl+F5 刷新网页加载最新版本！`;
      currentResult = fb; renderResult(fb);
    } finally {
      card.classList.add('active'); apply.style.display = 'flex';
      vf.classList.remove('is-scanning'); btn.disabled = false; btn.innerHTML = '<span>⚡ 重新识别</span>';
    }
  }

  function updateSummaryUI(cal, p, c, f) {
    $('calorieTotalBadge').textContent = `${cal} kcal`;
    $('calorieProteinVal').textContent = `${p}g`;
    $('calorieCarbsVal').textContent = `${c}g`;
    $('calorieFatVal').textContent = `${f}g`;
  }

  function renderResult(data) {
    const engine = data.engine || (data.visual_metrics ? '视觉色谱像素反推' : 'DeepSeek 智能解析');
    const safeSum = String(data.summary || '餐食识别结果').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
    $('calorieMealTitle').innerHTML = `${safeSum} <span style="font-size:11px;font-weight:600;color:#16a34a;background:#eef8f1;border:1px solid #c2e9ca;padding:2px 7px;border-radius:6px;margin-left:6px;vertical-align:middle;">⚡ ${engine}</span>`;
    $('calorieMealTime').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    updateSummaryUI(data.total_calories, data.macros.protein, data.macros.carbs, data.macros.fat);
    $('calorieAdviceBox').textContent = `💡 营养师建议：${data.advice}`;

    currentResult.items = (data.items || []).map(o => {
      const bg = Math.max(1, Number(o.grams) || 100);
      return { ...o, grams: bg, baseGrams: bg, baseCalories: Number(o.calories) || 0, baseProtein: Number(o.protein) || 0, baseCarbs: Number(o.carbs) || 0, baseFat: Number(o.fat) || 0 };
    });

    const listEl = $('calorieItemsList');
    listEl.innerHTML = currentResult.items.map((it, idx) => `
      <div class="calorie-item-row" data-idx="${idx}">
        <div class="calorie-item-left"><strong>${it.name}</strong><small style="color:var(--muted);">${it.desc || ''}</small></div>
        <div class="calorie-item-slider-wrap">
          <input type="range" min="30" max="400" step="10" value="${it.grams}" data-item-name="${it.name}" class="calorie-portion-slider" />
          <small class="portion-val-text">${it.portion || it.grams + 'g'}</small>
          <span class="calorie-item-cal" style="font-weight:700;color:var(--plum,#734f68);min-width:55px;text-align:right;">${it.calories} kcal</span>
        </div>
      </div>`).join('');

    listEl.querySelectorAll('.calorie-portion-slider').forEach(slider => slider.addEventListener('input', e => {
      const g = Number(e.target.value), row = e.target.closest('.calorie-item-row'), idx = Number(row.dataset.idx);
      row.querySelector('.portion-val-text').textContent = `${g}g`;
      if (currentResult.items[idx]) { currentResult.items[idx].grams = g; currentResult.items[idx].portion = `${g}g`; }
      recalculateCurrentTotals();
    }));
  }

  function recalculateCurrentTotals() {
    if (!currentResult?.items) return;
    let totalCal = 0, totalP = 0, totalC = 0, totalF = 0;
    const round1 = v => Math.round(v * 10) / 10;
    currentResult.items.forEach((it, idx) => {
      const bg = Math.max(1, Number(it.baseGrams) || Number(it.grams) || 100), g = Math.max(1, Number(it.grams) || bg), ratio = g / bg;
      it.calories = Math.round((Number(it.baseCalories ?? it.calories) || 0) * ratio);
      it.protein = round1((Number(it.baseProtein ?? it.protein) || 0) * ratio);
      it.carbs = round1((Number(it.baseCarbs ?? it.carbs) || 0) * ratio);
      it.fat = round1((Number(it.baseFat ?? it.fat) || 0) * ratio);
      it.portion = `${g}g`;
      const rowCal = document.querySelector(`#calorieItemsList .calorie-item-row[data-idx="${idx}"]`)?.querySelector('.calorie-item-cal');
      if (rowCal) rowCal.textContent = `${it.calories} kcal`;
      totalCal += it.calories; totalP += it.protein; totalC += it.carbs; totalF += it.fat;
    });
    currentResult.total_calories = totalCal;
    currentResult.macros = { protein: round1(totalP), carbs: round1(totalC), fat: round1(totalF) };
    updateSummaryUI(totalCal, currentResult.macros.protein, currentResult.macros.carbs, currentResult.macros.fat);
  }

  function analyzeCanvasVisuals(ctx, width, height) {
    const step = Math.max(4, Math.floor(Math.min(width, height) / 60));
    const d = ctx.getImageData(Math.floor(width * 0.1), Math.floor(height * 0.1), Math.floor(width * 0.8), Math.floor(height * 0.8)).data;
    let greenPx = 0, proteinPx = 0, carbPx = 0, totalFoodPx = 0, totalSampled = 0;
    for (let i = 0; i < d.length; i += 4 * step) {
      const r = d[i], g = d[i + 1], b = d[i + 2]; totalSampled++;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max === 0 ? 0 : (max - min) / max;
      if ((r > 238 && g > 238 && b > 238) || (r < 25 && g < 25 && b < 25)) continue;
      totalFoodPx++;
      if (g > r * 1.08 && g > b * 1.15) greenPx++;
      else if (r > g * 1.12 && r > b * 1.25 && sat > 0.22) proteinPx++;
      else carbPx++;
    }
    const fillRatio = totalSampled ? totalFoodPx / totalSampled : 0.65, scaleFactor = Math.max(0.75, Math.min(1.35, 0.7 + fillRatio * 0.75));
    const greenRatio = totalFoodPx ? greenPx / totalFoodPx : 0.25, proteinRatio = totalFoodPx ? proteinPx / totalFoodPx : 0.4, carbRatio = totalFoodPx ? carbPx / totalFoodPx : 0.35;
    const plateOccupancyPct = Math.round(fillRatio * 100);
    return {
      fillRatio: plateOccupancyPct, plateOccupancyPct, estimatedTotalGrams: Math.round(450 * scaleFactor), scaleFactor: Math.round(scaleFactor * 100) / 100,
      greenRatio, proteinRatio, carbRatio, vegPct: Math.round(greenRatio * 100), proteinPct: Math.round(proteinRatio * 100), carbPct: Math.round(carbRatio * 100), warmRedRatio: proteinRatio
    };
  }

  const LOCAL_MEAL_DB = [
    { keys: ['牛排', '牛肉', 'steak', 'beef'], summary: '黑椒西冷牛排配粗粮健康餐', advice: '富含天然肌酸与血红素铁，配合复合慢碳，适合力量训练后恢复。', items: [{ name: '香煎牛排', baseG: 180, cal100: 180, p100: 26, c100: 0, f100: 8.5, desc: '瘦牛肉/西冷' }, { name: '清蒸紫薯', baseG: 150, cal100: 106, p100: 1.5, c100: 25, f100: 0.2, desc: '低GI复合碳水' }, { name: '清炒芦笋西兰花', baseG: 120, cal100: 30, p100: 2.6, c100: 5, f100: 0.3, desc: '膳食纤维蔬菜' }] },
    { keys: ['三文鱼', '波奇', '鱼', '虾', '海鲜', 'salmon', 'poke'], summary: '香煎三文鱼牛油果波奇能量碗', advice: '优质 Omega-3 不饱和脂肪酸占比高，抗炎且饱腹感持久。', items: [{ name: '香煎三文鱼', baseG: 150, cal100: 208, p100: 20, c100: 0, f100: 13, desc: '深海优质蛋白' }, { name: '杂粮糙米饭', baseG: 140, cal100: 112, p100: 2.6, c100: 23.5, f100: 0.9, desc: '慢碳主食' }, { name: '成熟牛油果', baseG: 60, cal100: 160, p100: 2, c100: 8.5, f100: 14.7, desc: '优质健康脂肪' }, { name: '混合蔬菜沙拉', baseG: 100, cal100: 25, p100: 1.5, c100: 4.5, f100: 0.3, desc: '时令鲜蔬' }] },
    { keys: ['早餐', '蛋', '吐司', '面包', '燕麦', '酸奶', 'breakfast'], summary: '高蛋白水煮蛋全麦燕麦活力餐', advice: '快慢碳水与优质卵磷脂搭配，平稳血糖，开启全天代谢。', items: [{ name: '水煮鸡蛋', baseG: 100, cal100: 143, p100: 12.6, c100: 0.8, f100: 9.5, desc: '水煮蛋2枚' }, { name: '全麦吐司面包', baseG: 70, cal100: 247, p100: 13, c100: 41, f100: 3.4, desc: '全麦吐司2片' }, { name: '无糖希腊酸奶', baseG: 130, cal100: 73, p100: 10, c100: 3.6, f100: 2, desc: '高蛋白乳制品' }] },
    { keys: ['面', '意面', '荞麦', '拉面', '粉', 'noodle', 'pasta'], summary: '鲜虾鸡丝荞麦面高纤低卡餐', advice: '荞麦面升糖指数低，配合高蛋白虾仁，训练前后补充糖原佳选。', items: [{ name: '熟制荞麦面', baseG: 180, cal100: 135, p100: 5, c100: 27, f100: 0.8, desc: '粗粮面条' }, { name: '白灼大虾仁', baseG: 120, cal100: 99, p100: 20.5, c100: 0.5, f100: 1, desc: '高蛋白海鲜' }, { name: '烫青菜与菌菇', baseG: 110, cal100: 28, p100: 2, c100: 4.5, f100: 0.3, desc: '高纤配菜' }] },
    { keys: ['鸡', '便当', '减脂', '沙拉', '饭', 'chicken', 'salad'], summary: '香煎鸡胸肉糙米高蛋白减脂餐', advice: '基于盘面占比智能测算：高蛋白低脂慢碳配比，极佳的减脂增肌标准餐！', items: [{ name: '香煎鸡胸肉', baseG: 180, cal100: 133, p100: 31, c100: 0, f100: 2.5, desc: '去皮高蛋白鸡胸' }, { name: '杂粮糙米饭', baseG: 150, cal100: 112, p100: 2.6, c100: 23.5, f100: 0.9, desc: '复合碳水主食' }, { name: '水煮西兰花', baseG: 120, cal100: 35, p100: 2.8, c100: 6.6, f100: 0.4, desc: '十字花科蔬菜' }, { name: '橄榄油调味', baseG: 6, cal100: 884, p100: 0, c100: 0, f100: 100, desc: '烹饪用油估算' }] }
  ];

  async function clientFallbackAnalyze(hint, vs) {
    const clean = (hint || '').toLowerCase();
    let scale = vs?.scaleFactor || 1;
    if (/大份|大碗|加量|双份|多/.test(clean)) scale *= 1.25;
    if (/小份|半碗|少|半份|轻食/.test(clean)) scale *= 0.75;
    let matched = LOCAL_MEAL_DB.find(p => p.keys.some(k => clean.includes(k)));
    if (!matched) matched = (!clean && vs?.proteinRatio > 0.48) ? LOCAL_MEAL_DB[0] : LOCAL_MEAL_DB[LOCAL_MEAL_DB.length - 1];
    const items = matched.items.map(it => {
      const grams = Math.max(5, Math.round((it.baseG * scale) / 5) * 5), f = grams / 100;
      return { name: it.name, portion: `${grams}g`, grams, calories: Math.round(it.cal100 * f), protein: Math.round(it.p100 * f * 10) / 10, carbs: Math.round(it.c100 * f * 10) / 10, fat: Math.round(it.f100 * f * 10) / 10, desc: it.desc };
    });
    const sumBy = k => Math.round(items.reduce((s, x) => s + x[k], 0) * 10) / 10;
    return {
      success: true, summary: hint ? hint.slice(0, 14) : matched.summary, total_calories: items.reduce((s, x) => s + x.calories, 0),
      macros: { protein: sumBy('protein'), carbs: sumBy('carbs'), fat: sumBy('fat') }, items,
      advice: `${matched.advice}${vs ? `（盘面占空比约 ${vs.fillRatio}%，分量系数 ${scale.toFixed(2)}x）` : ''}`
    };
  }

  window.openCalorieScanner = function (callback) {
    ensureModal(); onCompleteCallback = callback; selectedBase64 = ''; currentResult = null; window.__LAST_FOOD_VISUAL_STATS__ = null;
    $('calorieViewfinder')?.classList.remove('has-image', 'is-scanning');
    $('caloriePreviewImg')?.removeAttribute('src');
    const hint = $('calorieHintInput');
    if (hint) { hint.value = ''; hint.placeholder = '输入菜品名称/做法更精准，例：减脂餐牛排、麻辣香锅、拿铁...'; }
    $('calorieResultCard')?.classList.remove('active');
    if ($('btnApplyCalorie')) $('btnApplyCalorie').style.display = 'none';
    if ($('btnStartScan')) $('btnStartScan').innerHTML = '<span>⚡ 开始智能解析</span>';
    modalOverlay.classList.add('active');
  };

  document.addEventListener('DOMContentLoaded', () => {
    const form = $('fitnessForm');
    if (!form) return;
    form.addEventListener('dragover', e => e.preventDefault());
    form.addEventListener('drop', e => {
      const file = e.dataTransfer?.files?.[0];
      if (!file?.type.startsWith('image/')) return;
      e.preventDefault();
      window.openCalorieScanner(res => {
        if (typeof window.handleMealScanResult === 'function') return window.handleMealScanResult(res);
        if (form.elements.calories) form.elements.calories.value = res.total_calories || '';
        if (form.elements.note) {
          const cur = (form.elements.note.value || '').trim(), tag = `[饮食] ${res.summary} (${res.total_calories}kcal)`;
          form.elements.note.value = cur ? `${cur} · ${tag}` : tag;
        }
      });
      handleFile(file);
    });
  });
})();
