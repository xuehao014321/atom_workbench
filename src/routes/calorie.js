const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const foodService = require('../services/food-calorie');

const NEUTRAL_FITNESS_PROFILE = {
  height: 170,
  weight: 65,
  startWeight: 65,
  target: 65,
  age: 25,
  sex: 'male',
  activity: 1.55
};

function loadUserFitnessProfile(overrideProfile = null) {
  return new Promise((resolve) => {
    db.get('SELECT fitness_profile FROM settings ORDER BY id DESC LIMIT 1', [], (err, row) => {
      let saved = {};
      if (!err && row && row.fitness_profile) {
        try {
          const parsed = JSON.parse(row.fitness_profile);
          if (parsed && typeof parsed === 'object') saved = parsed;
        } catch {}
      }
      db.get(
        'SELECT weight FROM fitness_logs WHERE weight > 0 AND (deleted_at IS NULL OR deleted_at = "") ORDER BY date DESC, created_at DESC LIMIT 1',
        [],
        (wErr, wRow) => {
          const merged = {
            ...NEUTRAL_FITNESS_PROFILE,
            ...saved,
            ...(overrideProfile && typeof overrideProfile === 'object' ? overrideProfile : {})
          };
          const latestWeight = (!wErr && wRow && Number(wRow.weight) > 0) ? Number(wRow.weight) : null;
          merged.height = Number(merged.height) || NEUTRAL_FITNESS_PROFILE.height;
          merged.age = Number(merged.age) || NEUTRAL_FITNESS_PROFILE.age;
          merged.sex = merged.sex === 'female' ? 'female' : 'male';
          merged.weight = Number(overrideProfile?.weight) || latestWeight || Number(merged.startWeight) || NEUTRAL_FITNESS_PROFILE.weight;
          merged.target = Number(merged.target) || merged.weight;
          merged.activity = Number(merged.activity) || NEUTRAL_FITNESS_PROFILE.activity;
          merged.bmr = Math.round(10 * merged.weight + 6.25 * merged.height - 5 * merged.age + (merged.sex === 'female' ? -161 : 5));
          resolve(merged);
        }
      );
    });
  });
}

/**
 * POST /api/fitness/ai-calorie-scan
 * Analyze food image and return calories, macros, ingredient breakdown & advice
 */
router.post(['/ai-calorie-scan', '/fitness/ai-calorie-scan'], async (req, res) => {
  try {
    const { imageBase64, mimeType, hint, textHint, dish, visualMetrics, userProfile } = req.body || {};
    const effectiveHint = (hint || textHint || dish || '').trim();
    const resolvedProfile = await loadUserFitnessProfile(userProfile);

    console.log('\n================================================================================');
    console.log(`[AI-Calorie-Scan] 🔔 收到客户端识别请求 | 时间: ${new Date().toLocaleTimeString('zh-CN')}`);
    console.log(`[AI-Calorie-Scan] 📝 菜品描述 (hint): "${effectiveHint || '(未输入文字，走视觉/通用估算)'}"`);
    console.log(`[AI-Calorie-Scan] 👤 用户画像: 身高 ${resolvedProfile.height}cm | 体重 ${resolvedProfile.weight}kg | 年龄 ${resolvedProfile.age}岁 | 性别 ${resolvedProfile.sex}`);
    console.log(`[AI-Calorie-Scan] 📸 图片数据: ${imageBase64 ? `已上传 Base64 (${Math.round(imageBase64.length / 1024)} KB)` : '未提供图片'}`);
    console.log(`[AI-Calorie-Scan] 🔑 DEEPSEEK_KEY: ${process.env.DEEPSEEK_API_KEY ? '已配置 (正常)' : '❌ 未配置'}`);

    const result = await foodService.analyzeFoodImage({
      imageBase64,
      mimeType: mimeType || 'image/jpeg',
      hint: effectiveHint,
      visualMetrics: visualMetrics || null,
      userProfile: resolvedProfile
    });

    console.log(`[AI-Calorie-Scan] ✅ 最终返回引擎: [${result.engine || '默认营养库'}]`);
    console.log('================================================================================\n');

    res.json(result);
  } catch (err) {
    console.error('\n[AI-Calorie-Scan] ❌ 处理异常:', err.message);
    console.log('================================================================================\n');
    res.status(500).json({
      success: false,
      error: '拍照识别热量失败，请稍后重试',
      details: err.message
    });
  }
});

/**
 * POST /api/fitness/calculate-macros
 * Recalculate totals and macros when user adjusts portion sliders
 */
router.post(['/calculate-macros', '/fitness/calculate-macros'], (req, res) => {
  try {
    const { items, summary, advice } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ success: false, error: 'items 必须为数组' });
    }

    const calculatedItems = items.map(it => foodService.calculateItemNutrition(it.name, Number(it.grams || 100)));
    const totalCalories = calculatedItems.reduce((acc, it) => acc + it.calories, 0);
    const totalProtein = Math.round(calculatedItems.reduce((acc, it) => acc + it.protein, 0) * 10) / 10;
    const totalCarbs = Math.round(calculatedItems.reduce((acc, it) => acc + it.carbs, 0) * 10) / 10;
    const totalFat = Math.round(calculatedItems.reduce((acc, it) => acc + it.fat, 0) * 10) / 10;

    res.json({
      success: true,
      summary: summary || '自定义餐食',
      total_calories: totalCalories,
      macros: {
        protein: totalProtein,
        carbs: totalCarbs,
        fat: totalFat
      },
      items: calculatedItems,
      advice: advice || '自定义摄入记录'
    });
  } catch (err) {
    console.error('[calorie router] calculate-macros error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/fitness/food-presets
 * Popular fitness meals for quick selection
 */
router.get(['/food-presets', '/fitness/food-presets'], (req, res) => {
  res.json({
    success: true,
    presets: foodService.PRESET_MEALS,
    nutrition_keys: Object.keys(foodService.NUTRITION_DB)
  });
});

module.exports = router;
