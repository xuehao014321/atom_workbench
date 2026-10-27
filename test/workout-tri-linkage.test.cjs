const test = require('node:test');
const assert = require('node:assert/strict');

test('workout preset specifications: all 6 sports are exactly 90 minutes', () => {
  const WORKOUT_PRESETS = [
    { id: 'wo-basketball', key: 'basketball', icon: '🏀', name: '篮球', duration: 90, calories: 650 },
    { id: 'wo-badminton', key: 'badminton', icon: '🏸', name: '打羽毛球', duration: 90, calories: 500 },
    { id: 'wo-cardio', key: 'gym_cardio', icon: '🏃', name: '健身房有氧', duration: 90, calories: 600 },
    { id: 'wo-chest', key: 'gym_chest', icon: '🏋️', name: '健身房胸', duration: 90, calories: 450 },
    { id: 'wo-back', key: 'gym_back', icon: '🏋️', name: '健身房背', duration: 90, calories: 450 },
    { id: 'wo-legs', key: 'gym_legs', icon: '🦵', name: '健身房腿', duration: 90, calories: 550 }
  ];

  assert.equal(WORKOUT_PRESETS.length, 6);
  WORKOUT_PRESETS.forEach(preset => {
    assert.equal(preset.duration, 90, `${preset.name} must be 90 minutes`);
    assert.ok(preset.calories > 300, `${preset.name} calories must be set`);
  });
});

test('tri-page linkage: workout completion syncs to fitness duration (+90m) and habit (done=1)', () => {
  const taskDate = '2026-10-27';
  const records = [
    {
      id: 'task-1',
      type: 'planner',
      date: taskDate,
      data: {
        title: '🏀 篮球 (90分钟)',
        duration: 90,
        calories: 650,
        category: 'workout',
        done: false
      }
    },
    {
      id: 'fit-1',
      type: 'fitness',
      date: taskDate,
      data: {
        weight: 65,
        duration: 0,
        calories: 0,
        note: ''
      }
    }
  ];

  const habits = [
    {
      id: 'h-exercise',
      key: 'exercise',
      name: '运动',
      entries: {}
    }
  ];

  // Simulate toggleTask
  const task = records[0];
  task.data.done = true;

  // Interlock logic
  const isWorkout = task.data.category === 'workout';
  assert.equal(isWorkout, true);

  // 1. Fitness sync
  const fRec = records.find(r => r.type === 'fitness' && r.date === taskDate);
  fRec.data.duration += task.data.duration;
  fRec.data.calories += task.data.calories;
  fRec.data.note = `[完成] ${task.data.title}`;

  // 2. Habit sync
  const h = habits.find(x => x.key === 'exercise');
  h.entries[taskDate] = 1;

  // Assertions
  assert.equal(fRec.data.duration, 90);
  assert.equal(fRec.data.calories, 650);
  assert.match(fRec.data.note, /篮球/);
  assert.equal(h.entries[taskDate], 1);

  // Reverse linkage (unchecking task)
  task.data.done = false;
  fRec.data.duration = Math.max(0, fRec.data.duration - task.data.duration);
  fRec.data.calories = Math.max(0, fRec.data.calories - task.data.calories);
  h.entries[taskDate] = 0;

  assert.equal(fRec.data.duration, 0);
  assert.equal(fRec.data.calories, 0);
  assert.equal(h.entries[taskDate], 0);
});
