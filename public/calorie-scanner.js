/**
 * Calorie Vision Scanner Component
 * Multi-modal food photo recognition, portion adjustment & calorie/macro calculation
 * Features:
 * - Desktop drag-and-drop file upload
 * - Clipboard image paste (Ctrl + V)
 * - Automatic image compression before upload
 * - Real-time ingredient portion sliders
 * - Dual-route resilient API dispatch
 */

(function () {
  let modalOverlay = null;
  let currentResult = null;
  let onCompleteCallback = null;
  let selectedBase64 = null;

  function ensureModal() {
    if (modalOverlay) return;

    modalOverlay = document.createElement('div');
    modalOverlay.className = 'calorie-modal-overlay';
    modalOverlay.id = 'calorieScanModal';

    modalOverlay.innerHTML = `
      <div class="calorie-modal-container">
        <div class="calorie-modal-header">
          <div>
            <h3>📸 AI 拍照与拖拽识算卡路里</h3>
            <p>基于视觉多模态分析与中国营养学会数据库 · 自动估算热量与三大营养素</p>
          </div>
          <button type="button" class="calorie-modal-close" id="calorieModalCloseBtn">&times;</button>
        </div>

        <div class="calorie-modal-body">
          <!-- 📷 拍照专用的 input：带 capture="environment" 唤起后置摄像头 -->
          <input type="file" id="calorieCameraInput" accept="image/*" capture="environment" style="display:none;" />
          <!-- 🖼️ 选相册/文件的 input：不带 capture，唤起照片图库与文件选择 -->
          <input type="file" id="calorieGalleryInput" accept="image/*" style="display:none;" />

          <div class="calorie-viewfinder" id="calorieViewfinder" title="直接点击取景框拍照，或使用下方按钮">
            <button type="button" class="calorie-repick-pill" id="btnRepickPhoto">🔄 重新拍照 / 选图</button>
            <div class="calorie-scanner-laser"></div>
            <img id="caloriePreviewImg" alt="食物照片预览" />
            <div class="calorie-viewfinder-placeholder">
              <span class="cam-icon">🍽️</span>
              <strong>点击取景框拍照，或从相册选择照片</strong>
              <small>支持手机直接现场实拍、选择相册照片，或电脑拖拽/粘贴截图</small>
            </div>
            <div class="calorie-drop-overlay">
              <span>📂 松开鼠标立即识别</span>
            </div>
          </div>

          <!-- 📱 手机端专属快捷按钮组：明确区分【实时拍照】与【相册选取】 -->
          <div class="calorie-action-buttons-row">
            <button type="button" class="btn-source-cam" id="btnTriggerCamera" title="唤起手机后置摄像头直接拍照">
              <span class="btn-source-icon">📷</span>
              <span class="btn-source-text"><strong>现场拍照</strong><small>调用摄像头实时拍摄</small></span>
            </button>
            <button type="button" class="btn-source-gallery" id="btnTriggerGallery" title="从手机相册或电脑文件中选择照片">
              <span class="btn-source-icon">🖼️</span>
              <span class="btn-source-text"><strong>从相册选择</strong><small>选取已拍摄的美食照片</small></span>
            </button>
          </div>

          <div class="calorie-hint-wrap">
            <input type="text" id="calorieHintInput" placeholder="补充文字说明（可选，如：少油、半碗饭、全麦等）..." />
            <button type="button" class="btn-scan-action" id="btnStartScan">
              <span>⚡ 开始识别</span>
            </button>
          </div>

          <div class="calorie-quick-presets">
            <small>常用减脂增肌健康餐快速填入：</small>
            <div class="calorie-preset-pills">
              <button type="button" class="calorie-preset-pill" data-preset="鸡胸">🍗 香煎鸡胸糙米便当</button>
              <button type="button" class="calorie-preset-pill" data-preset="牛排">🥩 西冷牛排紫薯餐</button>
              <button type="button" class="calorie-preset-pill" data-preset="三文鱼">🐟 三文鱼牛油果能量碗</button>
              <button type="button" class="calorie-preset-pill" data-preset="早餐">🍳 水煮蛋全麦吐司早餐</button>
              <button type="button" class="calorie-preset-pill" data-preset="酸奶">🥣 希腊酸奶蓝莓燕麦</button>
              <button type="button" class="calorie-preset-pill" data-preset="意面">🍝 鲜虾荞麦面</button>
            </div>
          </div>

          <div class="calorie-result-card" id="calorieResultCard">
            <div class="calorie-result-summary">
              <div>
                <h4 id="calorieMealTitle">识别结果</h4>
                <small id="calorieMealTime" style="color:var(--muted);font-size:11.5px;"></small>
              </div>
              <div class="calorie-total-badge" id="calorieTotalBadge">0 kcal</div>
            </div>

            <div class="calorie-macro-bar">
              <div class="calorie-macro-pill">
                <span>🥩 蛋白质</span>
                <strong id="calorieProteinVal">0g</strong>
              </div>
              <div class="calorie-macro-pill">
                <span>🍚 碳水化合物</span>
                <strong id="calorieCarbsVal">0g</strong>
              </div>
              <div class="calorie-macro-pill">
                <span>🥑 脂肪</span>
                <strong id="calorieFatVal">0g</strong>
              </div>
            </div>

            <div class="calorie-items-list" id="calorieItemsList"></div>

            <div class="calorie-advice-box" id="calorieAdviceBox"></div>
          </div>
        </div>

        <div class="calorie-modal-footer">
          <button type="button" class="btn" id="btnCancelScan" style="border:1px solid var(--border,#d5cdc3);background:#fff;">取消</button>
          <button type="button" class="btn-fill-calorie" id="btnApplyCalorie" style="display:none;">
            <span>✅ 一键填入今日饮食卡路里</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);
    bindModalEvents();
  }

  function compressImage(file, maxWidth = 1200, maxHeight = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > maxWidth || height > maxHeight) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          try {
            window.__LAST_FOOD_VISUAL_STATS__ = analyzeCanvasVisuals(ctx, width, height);
          } catch (e) {}
          const dataUrl = canvas.toDataURL(file.type || 'image/jpeg', quality);
          resolve(dataUrl);
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      alert('请选择或拖入有效的图片文件（JPG, PNG, WebP 等）');
      return;
    }
    const viewfinder = document.getElementById('calorieViewfinder');
    const previewImg = document.getElementById('caloriePreviewImg');
    const hintInput = document.getElementById('calorieHintInput');
    const startScanBtn = document.getElementById('btnStartScan');
    try {
      const compressedBase64 = await compressImage(file);
      selectedBase64 = compressedBase64;
      previewImg.src = compressedBase64;
      viewfinder.classList.add('has-image');

      if (hintInput && hintInput.value.trim()) {
        performScan();
      } else {
        if (startScanBtn) {
          startScanBtn.innerHTML = '<span>🚀 开始智能解析 (可先补充菜品)</span>';
        }
        if (hintInput) {
          hintInput.placeholder = '📸 照片已载入！在此输入菜品（如：牛肉面），识别更精准';
          hintInput.focus();
        }
      }
    } catch (err) {
      console.error('Image compression failed:', err);
      alert('图片处理失败，请重试');
    }
  }

  function bindModalEvents() {
    const closeBtn = document.getElementById('calorieModalCloseBtn');
    const cancelBtn = document.getElementById('btnCancelScan');
    const viewfinder = document.getElementById('calorieViewfinder');
    const cameraInput = document.getElementById('calorieCameraInput');
    const galleryInput = document.getElementById('calorieGalleryInput');
    const triggerCamBtn = document.getElementById('btnTriggerCamera');
    const triggerGalBtn = document.getElementById('btnTriggerGallery');
    const startScanBtn = document.getElementById('btnStartScan');
    const hintInput = document.getElementById('calorieHintInput');
    const applyBtn = document.getElementById('btnApplyCalorie');

    const closeModal = () => {
      modalOverlay.classList.remove('active');
    };

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) closeModal();
    });

    // 重新选图/拍照浮动按钮
    const repickBtn = document.getElementById('btnRepickPhoto');
    if (repickBtn) {
      repickBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (galleryInput) galleryInput.click();
      });
    }

    // 点击大取景框：默认唤起相册/文件选择器（用户可以选照片或选拍照）
    viewfinder.addEventListener('click', () => {
      if (galleryInput) galleryInput.click();
    });

    // 专属按钮 1：明确现场拍照
    if (triggerCamBtn && cameraInput) {
      triggerCamBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        cameraInput.click();
      });
    }

    // 专属按钮 2：明确相册选取
    if (triggerGalBtn && galleryInput) {
      triggerGalBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        galleryInput.click();
      });
    }

    if (cameraInput) {
      cameraInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleFile(file);
      });
    }

    if (galleryInput) {
      galleryInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleFile(file);
      });
    }

    // 🖥️ 电脑端拖拽图片支持 (Drag & Drop)
    ['dragenter', 'dragover'].forEach(name => {
      viewfinder.addEventListener(name, (e) => {
        e.preventDefault();
        e.stopPropagation();
        viewfinder.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach(name => {
      viewfinder.addEventListener(name, (e) => {
        e.preventDefault();
        e.stopPropagation();
        viewfinder.classList.remove('is-dragover');
      });
    });

    viewfinder.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFile(file);
    });

    // 弹窗整体容器支持拖放
    const modalContainer = modalOverlay.querySelector('.calorie-modal-container');
    if (modalContainer) {
      modalContainer.addEventListener('dragover', (e) => e.preventDefault());
      modalContainer.addEventListener('drop', (e) => {
        e.preventDefault();
        const file = e.dataTransfer?.files?.[0];
        if (file) handleFile(file);
      });
    }

    // 📋 剪贴板粘贴图片支持 (Ctrl + V)
    document.addEventListener('paste', (e) => {
      if (!modalOverlay.classList.contains('active')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.indexOf('image') !== -1) {
          const file = item.getAsFile();
          if (file) {
            handleFile(file);
            break;
          }
        }
      }
    });

    startScanBtn.addEventListener('click', () => {
      performScan();
    });

    // Preset pills click
    modalOverlay.querySelectorAll('.calorie-preset-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const hint = pill.dataset.preset;
        hintInput.value = pill.textContent.trim();
        performScan(hint);
      });
    });

    applyBtn.addEventListener('click', () => {
      if (!currentResult) return;
      if (typeof onCompleteCallback === 'function') {
        onCompleteCallback(currentResult);
      }
      closeModal();
    });
  }

  async function performScan(forcedHint) {
    const viewfinder = document.getElementById('calorieViewfinder');
    const hintInput = document.getElementById('calorieHintInput');
    const startScanBtn = document.getElementById('btnStartScan');
    const resultCard = document.getElementById('calorieResultCard');
    const applyBtn = document.getElementById('btnApplyCalorie');

    const hint = forcedHint || hintInput.value.trim();

    viewfinder.classList.add('is-scanning');
    startScanBtn.disabled = true;
    startScanBtn.innerHTML = '<span>⚡ 正在调用 DeepSeek-V3 解析...</span>';

    try {
      const reqHeaders = {
        'Content-Type': 'application/json',
        'Authorization': window.ATOM_AUTH && window.ATOM_AUTH.token ? `Bearer ${window.ATOM_AUTH.token}` : ''
      };
      const userProfile = (typeof window.getFitnessProfile === 'function')
        ? window.getFitnessProfile()
        : { height: 180, weight: 80.0, age: 21, birthday: '2005-03-08', sex: 'male', target: 72.0, bmr: 1825 };
      const reqBody = JSON.stringify({
        imageBase64: selectedBase64 || '',
        hint: hint,
        textHint: hint,
        visualMetrics: window.__LAST_FOOD_VISUAL_STATS__ || null,
        userProfile: userProfile
      });

      // 弹性双路由保障：优先请求 /api/fitness/ai-calorie-scan，404时自动降级到 /api/ai-calorie-scan
      let resp = await fetch('/api/fitness/ai-calorie-scan', {
        method: 'POST',
        headers: reqHeaders,
        body: reqBody
      });

      if (resp.status === 404) {
        resp = await fetch('/api/ai-calorie-scan', {
          method: 'POST',
          headers: reqHeaders,
          body: reqBody
        });
      }

      let data = null;
      if (resp.ok) {
        data = await resp.json();
      } else {
        const errDetail = await resp.text().catch(() => '');
        console.warn(`[CalorieScanner] Server returned HTTP ${resp.status}:`, errDetail);
        throw new Error(`服务器响应 HTTP ${resp.status}`);
      }

      if (!data || !data.success) {
        throw new Error('未获取到有效营养数据');
      }

      currentResult = data;
      renderResult(data);
      resultCard.classList.add('active');
      applyBtn.style.display = 'flex';
    } catch (err) {
      console.warn('Backend scan failed, running client fallback:', err);
      const fallbackData = await clientFallbackAnalyze(hint, window.__LAST_FOOD_VISUAL_STATS__);
      fallbackData.advice = `⚠️ 提示：${err.message || '网络连接异常'}。已启用离线视觉反推。请按 Ctrl+F5 刷新网页加载最新版本！`;
      currentResult = fallbackData;
      renderResult(fallbackData);
      resultCard.classList.add('active');
      applyBtn.style.display = 'flex';
    } finally {
      viewfinder.classList.remove('is-scanning');
      startScanBtn.disabled = false;
      startScanBtn.innerHTML = '<span>⚡ 重新识别</span>';
    }
  }

  function renderResult(data) {
    const engineText = data.engine || (data.visual_metrics ? '视觉色谱像素反推' : 'DeepSeek 智能解析');
    const safeSummary = String(data.summary || '餐食识别结果').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
    document.getElementById('calorieMealTitle').innerHTML = `${safeSummary} <span style="font-size:11px;font-weight:600;color:#16a34a;background:#eef8f1;border:1px solid #c2e9ca;padding:2px 7px;border-radius:6px;margin-left:6px;vertical-align:middle;">⚡ ${engineText}</span>`;
    document.getElementById('calorieMealTime').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('calorieTotalBadge').textContent = `${data.total_calories} kcal`;
    document.getElementById('calorieProteinVal').textContent = `${data.macros.protein}g`;
    document.getElementById('calorieCarbsVal').textContent = `${data.macros.carbs}g`;
    document.getElementById('calorieFatVal').textContent = `${data.macros.fat}g`;
    document.getElementById('calorieAdviceBox').textContent = `💡 营养师建议：${data.advice}`;

    currentResult.items = (data.items || []).map(orig => {
      const baseGrams = Math.max(1, Number(orig.grams) || 100);
      return {
        ...orig,
        grams: baseGrams,
        baseGrams,
        baseCalories: Number(orig.calories) || 0,
        baseProtein: Number(orig.protein) || 0,
        baseCarbs: Number(orig.carbs) || 0,
        baseFat: Number(orig.fat) || 0
      };
    });

    const listEl = document.getElementById('calorieItemsList');
    listEl.innerHTML = currentResult.items.map((it, idx) => `
      <div class="calorie-item-row" data-idx="${idx}">
        <div class="calorie-item-left">
          <strong>${it.name}</strong>
          <small style="color:var(--muted);">${it.desc || ''}</small>
        </div>
        <div class="calorie-item-slider-wrap">
          <input type="range" min="30" max="400" step="10" value="${it.grams}" data-item-name="${it.name}" class="calorie-portion-slider" />
          <small class="portion-val-text">${it.portion || it.grams + 'g'}</small>
          <span class="calorie-item-cal" style="font-weight:700;color:var(--plum,#734f68);min-width:55px;text-align:right;">${it.calories} kcal</span>
        </div>
      </div>
    `).join('');

    // Bind real-time portion sliders
    listEl.querySelectorAll('.calorie-portion-slider').forEach(slider => {
      slider.addEventListener('input', (e) => {
        const newGrams = Number(e.target.value);
        const row = e.target.closest('.calorie-item-row');
        row.querySelector('.portion-val-text').textContent = `${newGrams}g`;

        const idx = Number(row.dataset.idx);
        if (currentResult.items[idx]) {
          currentResult.items[idx].grams = newGrams;
          currentResult.items[idx].portion = `${newGrams}g`;
        }

        recalculateCurrentTotals();
      });
    });
  }

  function recalculateCurrentTotals() {
    if (!currentResult || !currentResult.items) return;

    let totalCal = 0;
    let totalP = 0;
    let totalC = 0;
    let totalF = 0;

    currentResult.items.forEach((it, idx) => {
      const baseG = Math.max(1, Number(it.baseGrams) || Number(it.grams) || 100);
      const grams = Math.max(1, Number(it.grams) || baseG);
      const ratio = grams / baseG;
      const itemCal = Math.round((Number(it.baseCalories ?? it.calories) || 0) * ratio);
      const itemP = Math.round((Number(it.baseProtein ?? it.protein) || 0) * ratio * 10) / 10;
      const itemC = Math.round((Number(it.baseCarbs ?? it.carbs) || 0) * ratio * 10) / 10;
      const itemF = Math.round((Number(it.baseFat ?? it.fat) || 0) * ratio * 10) / 10;

      it.calories = itemCal;
      it.protein = itemP;
      it.carbs = itemC;
      it.fat = itemF;
      it.portion = `${grams}g`;

      const row = document.querySelector(`#calorieItemsList .calorie-item-row[data-idx="${idx}"]`);
      const rowCalEl = row?.querySelector('.calorie-item-cal');
      if (rowCalEl) rowCalEl.textContent = `${itemCal} kcal`;

      totalCal += itemCal;
      totalP += itemP;
      totalC += itemC;
      totalF += itemF;
    });

    totalP = Math.round(totalP * 10) / 10;
    totalC = Math.round(totalC * 10) / 10;
    totalF = Math.round(totalF * 10) / 10;
    currentResult.total_calories = totalCal;
    currentResult.macros = { protein: totalP, carbs: totalC, fat: totalF };

    document.getElementById('calorieTotalBadge').textContent = `${totalCal} kcal`;
    document.getElementById('calorieProteinVal').textContent = `${totalP}g`;
    document.getElementById('calorieCarbsVal').textContent = `${totalC}g`;
    document.getElementById('calorieFatVal').textContent = `${totalF}g`;
  }

  /**
   * Pixel-area ratio visual analyzer (inspired by open-source FoodSAM / ECUSTFD / Nutrition5k)
   * Estimates green (veggies), warm/brown (protein), and light/neutral (carbs) area coverage
   */
  function analyzeCanvasVisuals(ctx, width, height) {
    const step = Math.max(4, Math.floor(Math.min(width, height) / 60));
    const imgData = ctx.getImageData(Math.floor(width * 0.1), Math.floor(height * 0.1), Math.floor(width * 0.8), Math.floor(height * 0.8)).data;
    let greenPx = 0, proteinPx = 0, carbPx = 0, totalFoodPx = 0, totalSampled = 0;
    for (let i = 0; i < imgData.length; i += 4 * step) {
      const r = imgData[i], g = imgData[i + 1], b = imgData[i + 2];
      totalSampled++;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      // Ignore pure white plate / very dark background
      if ((r > 238 && g > 238 && b > 238) || (r < 25 && g < 25 && b < 25)) continue;
      totalFoodPx++;
      if (g > r * 1.08 && g > b * 1.15) greenPx++;
      else if (r > g * 1.12 && r > b * 1.25 && sat > 0.22) proteinPx++;
      else carbPx++;
    }
    const fillRatio = totalSampled > 0 ? totalFoodPx / totalSampled : 0.65;
    // Scale factor between 0.75x (small portion) and 1.35x (large portion) based on plate fill
    const scaleFactor = Math.max(0.75, Math.min(1.35, 0.7 + fillRatio * 0.75));
    const greenRatio = totalFoodPx ? greenPx / totalFoodPx : 0.25;
    const proteinRatio = totalFoodPx ? proteinPx / totalFoodPx : 0.4;
    const carbRatio = totalFoodPx ? carbPx / totalFoodPx : 0.35;
    const plateOccupancyPct = Math.round(fillRatio * 100);
    return {
      fillRatio: plateOccupancyPct,
      plateOccupancyPct,
      estimatedTotalGrams: Math.round(450 * scaleFactor),
      scaleFactor: Math.round(scaleFactor * 100) / 100,
      greenRatio,
      proteinRatio,
      carbRatio,
      vegPct: Math.round(greenRatio * 100),
      proteinPct: Math.round(proteinRatio * 100),
      carbPct: Math.round(carbRatio * 100),
      warmRedRatio: proteinRatio
    };
  }

  const LOCAL_MEAL_DB = [
    {
      keys: ['牛排', '牛肉', 'steak', 'beef'],
      summary: '黑椒西冷牛排配粗粮健康餐',
      advice: '富含天然肌酸与血红素铁，配合复合慢碳，适合力量训练后恢复。',
      items: [
        { name: '香煎牛排', baseG: 180, cal100: 180, p100: 26, c100: 0, f100: 8.5, desc: '瘦牛肉/西冷' },
        { name: '清蒸紫薯', baseG: 150, cal100: 106, p100: 1.5, c100: 25, f100: 0.2, desc: '低GI复合碳水' },
        { name: '清炒芦笋西兰花', baseG: 120, cal100: 30, p100: 2.6, c100: 5, f100: 0.3, desc: '膳食纤维蔬菜' }
      ]
    },
    {
      keys: ['三文鱼', '波奇', '鱼', '虾', '海鲜', 'salmon', 'poke'],
      summary: '香煎三文鱼牛油果波奇能量碗',
      advice: '优质 Omega-3 不饱和脂肪酸占比高，抗炎且饱腹感持久。',
      items: [
        { name: '香煎三文鱼', baseG: 150, cal100: 208, p100: 20, c100: 0, f100: 13, desc: '深海优质蛋白' },
        { name: '杂粮糙米饭', baseG: 140, cal100: 112, p100: 2.6, c100: 23.5, f100: 0.9, desc: '慢碳主食' },
        { name: '成熟牛油果', baseG: 60, cal100: 160, p100: 2, c100: 8.5, f100: 14.7, desc: '优质健康脂肪' },
        { name: '混合蔬菜沙拉', baseG: 100, cal100: 25, p100: 1.5, c100: 4.5, f100: 0.3, desc: '时令鲜蔬' }
      ]
    },
    {
      keys: ['早餐', '蛋', '吐司', '面包', '燕麦', '酸奶', 'breakfast'],
      summary: '高蛋白水煮蛋全麦燕麦活力餐',
      advice: '快慢碳水与优质卵磷脂搭配，平稳血糖，开启全天代谢。',
      items: [
        { name: '水煮鸡蛋', baseG: 100, cal100: 143, p100: 12.6, c100: 0.8, f100: 9.5, desc: '水煮蛋2枚' },
        { name: '全麦吐司面包', baseG: 70, cal100: 247, p100: 13, c100: 41, f100: 3.4, desc: '全麦吐司2片' },
        { name: '无糖希腊酸奶', baseG: 130, cal100: 73, p100: 10, c100: 3.6, f100: 2, desc: '高蛋白乳制品' }
      ]
    },
    {
      keys: ['面', '意面', '荞麦', '拉面', '粉', 'noodle', 'pasta'],
      summary: '鲜虾鸡丝荞麦面高纤低卡餐',
      advice: '荞麦面升糖指数低，配合高蛋白虾仁，训练前后补充糖原佳选。',
      items: [
        { name: '熟制荞麦面', baseG: 180, cal100: 135, p100: 5, c100: 27, f100: 0.8, desc: '粗粮面条' },
        { name: '白灼大虾仁', baseG: 120, cal100: 99, p100: 20.5, c100: 0.5, f100: 1, desc: '高蛋白海鲜' },
        { name: '烫青菜与菌菇', baseG: 110, cal100: 28, p100: 2, c100: 4.5, f100: 0.3, desc: '高纤配菜' }
      ]
    },
    {
      keys: ['鸡', '便当', '减脂', '沙拉', '饭', 'chicken', 'salad'],
      summary: '香煎鸡胸肉糙米高蛋白减脂餐',
      advice: '基于盘面占比智能测算：高蛋白低脂慢碳配比，极佳的减脂增肌标准餐！',
      items: [
        { name: '香煎鸡胸肉', baseG: 180, cal100: 133, p100: 31, c100: 0, f100: 2.5, desc: '去皮高蛋白鸡胸' },
        { name: '杂粮糙米饭', baseG: 150, cal100: 112, p100: 2.6, c100: 23.5, f100: 0.9, desc: '复合碳水主食' },
        { name: '水煮西兰花', baseG: 120, cal100: 35, p100: 2.8, c100: 6.6, f100: 0.4, desc: '十字花科蔬菜' },
        { name: '橄榄油调味', baseG: 6, cal100: 884, p100: 0, c100: 0, f100: 100, desc: '烹饪用油估算' }
      ]
    }
  ];

  async function clientFallbackAnalyze(hint, visualStats) {
    const clean = (hint || '').toLowerCase();
    let scale = visualStats?.scaleFactor || 1.0;
    if (/大份|大碗|加量|双份|多/.test(clean)) scale *= 1.25;
    if (/小份|半碗|少|半份|轻食/.test(clean)) scale *= 0.75;

    let matched = LOCAL_MEAL_DB[LOCAL_MEAL_DB.length - 1];
    let foundByKey = false;
    for (const preset of LOCAL_MEAL_DB) {
      if (preset.keys.some(k => clean.includes(k))) {
        matched = preset;
        foundByKey = true;
        break;
      }
    }
    if (!foundByKey && visualStats && !clean) {
      if (visualStats.proteinRatio > 0.48) matched = LOCAL_MEAL_DB[0];
      else if (visualStats.greenRatio > 0.42) matched = LOCAL_MEAL_DB[4];
    }

    const items = matched.items.map(it => {
      const grams = Math.max(5, Math.round((it.baseG * scale) / 5) * 5);
      const f = grams / 100;
      return {
        name: it.name,
        portion: `${grams}g`,
        grams,
        calories: Math.round(it.cal100 * f),
        protein: Math.round(it.p100 * f * 10) / 10,
        carbs: Math.round(it.c100 * f * 10) / 10,
        fat: Math.round(it.f100 * f * 10) / 10,
        desc: it.desc
      };
    });

    const totalCalories = items.reduce((s, x) => s + x.calories, 0);
    const protein = Math.round(items.reduce((s, x) => s + x.protein, 0) * 10) / 10;
    const carbs = Math.round(items.reduce((s, x) => s + x.carbs, 0) * 10) / 10;
    const fat = Math.round(items.reduce((s, x) => s + x.fat, 0) * 10) / 10;

    const fillNote = visualStats ? `（盘面占空比约 ${visualStats.fillRatio}%，分量系数 ${scale.toFixed(2)}x）` : '';
    return {
      success: true,
      summary: hint ? `${hint.slice(0, 14)}` : matched.summary,
      total_calories: totalCalories,
      macros: { protein, carbs, fat },
      items,
      advice: `${matched.advice}${fillNote}`
    };
  }

  window.openCalorieScanner = function (callback) {
    ensureModal();
    onCompleteCallback = callback;
    selectedBase64 = '';
    currentResult = null;
    window.__LAST_FOOD_VISUAL_STATS__ = null;

    const viewfinder = document.getElementById('calorieViewfinder');
    const previewImg = document.getElementById('caloriePreviewImg');
    const hintInput = document.getElementById('calorieHintInput');
    const resultCard = document.getElementById('calorieResultCard');
    const applyBtn = document.getElementById('btnApplyCalorie');
    const startScanBtn = document.getElementById('btnStartScan');
    if (viewfinder) viewfinder.classList.remove('has-image', 'is-scanning');
    if (previewImg) previewImg.removeAttribute('src');
    if (hintInput) {
      hintInput.value = '';
      hintInput.placeholder = '输入菜品名称/做法更精准，例：减脂餐牛排、麻辣香锅、拿铁...';
    }
    if (resultCard) resultCard.classList.remove('active');
    if (applyBtn) applyBtn.style.display = 'none';
    if (startScanBtn) startScanBtn.innerHTML = '<span>⚡ 开始智能解析</span>';

    modalOverlay.classList.add('active');
  };

  // 支持从主界面减脂表单直接拖拽图片激活弹窗
  document.addEventListener('DOMContentLoaded', () => {
    const fitnessForm = document.getElementById('fitnessForm');
    if (fitnessForm) {
      fitnessForm.addEventListener('dragover', (e) => e.preventDefault());
      fitnessForm.addEventListener('drop', (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file && file.type.startsWith('image/')) {
          e.preventDefault();
          window.openCalorieScanner((res) => {
            if (typeof window.handleMealScanResult === 'function') {
              window.handleMealScanResult(res);
              return;
            }
            if (fitnessForm.elements.calories) {
              fitnessForm.elements.calories.value = res.total_calories || '';
            }
            if (fitnessForm.elements.note) {
              const cur = (fitnessForm.elements.note.value || '').trim();
              const mealTag = `[饮食] ${res.summary} (${res.total_calories}kcal)`;
              fitnessForm.elements.note.value = cur ? `${cur} · ${mealTag}` : mealTag;
            }
          });
          handleFile(file);
        }
      });
    }
  });
})();
