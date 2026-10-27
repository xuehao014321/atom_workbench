const express = require('express');
const router = express.Router();
const foodService = require('../services/food-calorie');

/**
 * POST /api/fitness/ai-calorie-scan
 * Analyze food image and return calories, macros, ingredient breakdown & advice
 */
router.post(['/ai-calorie-scan', '/fitness/ai-calorie-scan'], async (req, res) => {
  try {
    const { imageBase64, mimeType, hint, textHint, dish, visualMetrics } = req.body || {};
    const effectiveHint = (hint || textHint || dish || '').trim();
    console.log(`[calorie router] scan request: hint="${effectiveHint}", hasImage=${!!imageBase64}, deepseekKey=${!!process.env.DEEPSEEK_API_KEY}`);

    const result = await foodService.analyzeFoodImage({
      imageBase64,
      mimeType: mimeType || 'image/jpeg',
      hint: effectiveHint,
      visualMetrics: visualMetrics || null
    });

    res.json(result);
  } catch (err) {
    console.error('[calorie router] scan error:', err);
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
