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
          <input type="file" id="calorieFileInput" accept="image/*" capture="environment" style="display:none;" />

          <div class="calorie-viewfinder" id="calorieViewfinder" title="点击选择照片，或直接将食物图片拖拽至此">
            <div class="calorie-scanner-laser"></div>
            <img id="caloriePreviewImg" alt="食物照片预览" />
            <div class="calorie-viewfinder-placeholder">
              <span class="cam-icon">📷</span>
              <strong>点击拍摄、选择照片，或直接将图片拖拽至此</strong>
              <small>支持桌面拖拽图片文件，或直接 Ctrl + V 粘贴截图</small>
            </div>
            <div class="calorie-drop-overlay">
              <span>📂 松开鼠标立即识别</span>
            </div>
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
    try {
      const compressedBase64 = await compressImage(file);
      selectedBase64 = compressedBase64;
      previewImg.src = compressedBase64;
      viewfinder.classList.add('has-image');
      performScan();
    } catch (err) {
      console.error('Image compression failed:', err);
      alert('图片处理失败，请重试');
    }
  }

  function bindModalEvents() {
    const closeBtn = document.getElementById('calorieModalCloseBtn');
    const cancelBtn = document.getElementById('btnCancelScan');
    const viewfinder = document.getElementById('calorieViewfinder');
    const fileInput = document.getElementById('calorieFileInput');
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

    viewfinder.addEventListener('click', () => {
      fileInput.click();
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    });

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
    startScanBtn.innerHTML = '<span>⏳ 识别中...</span>';

    try {
      const reqHeaders = {
        'Content-Type': 'application/json',
        'Authorization': window.ATOM_AUTH && window.ATOM_AUTH.token ? `Bearer ${window.ATOM_AUTH.token}` : ''
      };
      const reqBody = JSON.stringify({
        imageBase64: selectedBase64 || '',
        hint: hint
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

      if (!resp.ok) {
        const text = await resp.text();
        let errJson = null;
        try { errJson = JSON.parse(text); } catch (e) {}
        throw new Error(errJson?.error || `接口响应异常 (HTTP ${resp.status})`);
      }

      const data = await resp.json();
      if (!data.success) {
        throw new Error(data.error || '识别失败');
      }

      currentResult = data;
      renderResult(data);
      resultCard.classList.add('active');
      applyBtn.style.display = 'flex';
    } catch (err) {
      console.error('Calorie scan error:', err);
      alert('识别失败: ' + err.message);
    } finally {
      viewfinder.classList.remove('is-scanning');
      startScanBtn.disabled = false;
      startScanBtn.innerHTML = '<span>⚡ 重新识别</span>';
    }
  }

  function renderResult(data) {
    document.getElementById('calorieMealTitle').textContent = data.summary || '餐食识别结果';
    document.getElementById('calorieMealTime').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('calorieTotalBadge').textContent = `${data.total_calories} kcal`;
    document.getElementById('calorieProteinVal').textContent = `${data.macros.protein}g`;
    document.getElementById('calorieCarbsVal').textContent = `${data.macros.carbs}g`;
    document.getElementById('calorieFatVal').textContent = `${data.macros.fat}g`;
    document.getElementById('calorieAdviceBox').textContent = `💡 营养师建议：${data.advice}`;

    const listEl = document.getElementById('calorieItemsList');
    listEl.innerHTML = (data.items || []).map((it, idx) => `
      <div class="calorie-item-row" data-idx="${idx}">
        <div class="calorie-item-left">
          <strong>${it.name}</strong>
          <small style="color:var(--muted);">${it.desc || ''}</small>
        </div>
        <div class="calorie-item-slider-wrap">
          <input type="range" min="30" max="400" step="10" value="${it.grams || 100}" data-item-name="${it.name}" class="calorie-portion-slider" />
          <small class="portion-val-text">${it.portion || it.grams + 'g'}</small>
          <span style="font-weight:700;color:var(--plum,#734f68);min-width:55px;text-align:right;">${it.calories} kcal</span>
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

    currentResult.items.forEach(it => {
      const grams = it.grams || 100;
      const factor = grams / 100;
      const baseCal = (it.calories / (it.prevGrams || grams)) * 100 || 120;
      const itemCal = Math.round(baseCal * factor);
      totalCal += itemCal;
      totalP += (it.protein || 0);
      totalC += (it.carbs || 0);
      totalF += (it.fat || 0);
    });

    currentResult.total_calories = totalCal;
    document.getElementById('calorieTotalBadge').textContent = `${totalCal} kcal`;
  }

  window.openCalorieScanner = function (callback) {
    ensureModal();
    onCompleteCallback = callback;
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
