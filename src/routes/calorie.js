const express = require('express');
const router = express.Router();
const foodService = require('../services/food-calorie');

/**
 * POST /api/fitness/ai-calorie-scan
 * Analyze food image and return calories, macros, ingredient breakdown & advice
 */
router.post(['/ai-calorie-scan', '/fitness/ai-calorie-scan'], async (req, res) => {
  try {
    const { imageBase64, mimeType, hint, textHint, dish, visualMetrics, userProfile } = req.body || {};
    const effectiveHint = (hint || textHint || dish || '').trim();

    console.log('\n================================================================================');
    console.log(`[AI-Calorie-Scan] 🔔 收到客户端识别请求 | 时间: ${new Date().toLocaleTimeString('zh-CN')}`);
    console.log(`[AI-Calorie-Scan] 📝 菜品描述 (hint): "${effectiveHint || '(未输入文字，走视觉/通用估算)'}"`);
    console.log(`[AI-Calorie-Scan] 👤 用户画像: 身高 ${userProfile?.height || 180}cm | 体重 ${userProfile?.weight || 80}kg | 年龄 ${userProfile?.age || 21}岁 | 性别 ${userProfile?.sex || 'male'}`);
    console.log(`[AI-Calorie-Scan] 📸 图片数据: ${imageBase64 ? `已上传 Base64 (${Math.round(imageBase64.length / 1024)} KB)` : '未提供图片'}`);
    console.log(`[AI-Calorie-Scan] 🔑 DEEPSEEK_KEY: ${process.env.DEEPSEEK_API_KEY ? '已配置 (正常)' : '❌ 未配置'}`);

    const result = await foodService.analyzeFoodImage({
      imageBase64,
      mimeType: mimeType || 'image/jpeg',
      hint: effectiveHint,
      visualMetrics: visualMetrics || null,
      userProfile: userProfile || null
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
