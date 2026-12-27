import { describe, expect, test } from 'vitest';
import { eat, FOODS, foodLine, take, type Food } from './food';
import { levelStart } from './maps';
import { HERO } from './tuning';

describe('食物', () => {
  test.each<[string, Food | null, Food, Food]>([
    ['沒帶東西：帶著拿到的', null, 'skewer', 'skewer'],
    ['野莓派取代角兔燒烤', 'skewer', 'pie', 'pie'],
    ['野莓派不會被角兔燒烤換掉', 'pie', 'skewer', 'pie'],
    ['同一份再拿一次還是一份', 'pie', 'pie', 'pie'],
  ])('只帶一份——%s', (_name, now, got, after) => expect(take(now, got)).toBe(after));

  test('角兔燒烤開場 MP 100，野莓派全滿', () => {
    expect([FOODS.skewer.mp, FOODS.pie.mp]).toEqual([100, HERO.mpMax]);
  });

  test('進戰鬥的關卡：開場就有 MP，吃完就沒了', () => {
    for (const food of ['skewer', 'pie'] as const) expect(eat(levelStart('forest-1'), food)).toEqual({ entry: { ...levelStart('forest-1'), mp: FOODS[food].mp }, food: null });
  });

  test('進城不會吃掉；沒帶食物就照舊', () => {
    expect(eat(levelStart('salgia'), 'pie')).toEqual({ entry: levelStart('salgia'), food: 'pie' });
    expect(eat(levelStart('forest-1'), null)).toEqual({ entry: levelStart('forest-1'), food: null });
  });

  test('大地圖上寫得出帶著什麼、有什麼效果', () => {
    expect(foodLine('skewer')).toBe('帶著角兔燒烤：下一關開場 MP 100');
    expect(foodLine('pie')).toBe('帶著野莓派：下一關開場 MP 300');
  });
});
