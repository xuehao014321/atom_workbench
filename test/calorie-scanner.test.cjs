const test = require('node:test');
const assert = require('node:assert/strict');
const foodService = require('../src/services/food-calorie');

test('food calorie service: calculates single item nutrition accurately', () => {
  const chicken = foodService.calculateItemNutrition('鸡胸肉', 180);
  assert.equal(chicken.name, '鸡胸肉');
  assert.equal(chicken.portion, '180g');
  assert.equal(chicken.grams, 180);
  // 133 kcal per 100g * 1.8 = ~239 kcal
  assert.equal(chicken.calories, 239);
  assert.equal(chicken.protein, 55.8);
  assert.equal(chicken.carbs, 0);
  assert.equal(chicken.fat, 4.5);
});

test('food calorie service: heuristic meal assembly matches meal hints', () => {
  const result = foodService.heuristicAnalyze('今天吃了牛排和紫薯');
  assert.equal(result.success, true);
  assert.match(result.summary, /牛排/);
  assert.ok(result.total_calories > 300);
  assert.ok(result.macros.protein > 20);
  assert.ok(result.items.length >= 3);
});

test('food calorie service: calculates balanced meal presets correctly', () => {
  const defaultMeal = foodService.heuristicAnalyze('');
  assert.equal(defaultMeal.success, true);
  assert.ok(defaultMeal.total_calories > 400);
  assert.ok(defaultMeal.items.some(i => i.name === '鸡胸肉'));
  assert.ok(defaultMeal.items.some(i => i.name === '糙米饭'));
});
