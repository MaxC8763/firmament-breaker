import { describe, expect, test } from 'vitest';
import { eat, FOODS, foodLine, take, type Food } from './food';
import { levelStart } from './maps';
import { HERO } from './tuning';

describe('食物', () => {
  test.each<[string, Food[], Food, Food[]]>([
    ['沒帶東西：帶著拿到的', [], 'skewer', ['skewer']],
    ['拿到野莓派，角兔燒烤還在；剛拿到的排前面', ['skewer'], 'pie', ['pie', 'skewer']],
    ['帶著野莓派也能再拿角兔燒烤', ['pie'], 'skewer', ['skewer', 'pie']],
    ['同一種只帶一份', ['skewer', 'pie'], 'pie', ['pie', 'skewer']],
  ])('不同的食物各帶一份——%s', (_name, now, got, after) => expect(take(now, got)).toEqual(after));

  test('角兔燒烤開場 MP 100，野莓派全滿', () => {
    expect([FOODS.skewer.mp, FOODS.pie.mp]).toEqual([100, HERO.mpMax]);
  });

  test('進戰鬥的關卡：吃掉選的那一份，開場就有 MP，另一份留著', () => {
    for (const [picked, left] of [['skewer', 'pie'], ['pie', 'skewer']] as const)
      expect(eat(levelStart('forest-1'), ['pie', 'skewer'], picked)).toEqual({ entry: { ...levelStart('forest-1'), mp: FOODS[picked].mp }, foods: [left] });
  });

  test('選了先不吃、或進城：都留著', () => {
    expect(eat(levelStart('mine-1'), ['pie'], 'pie').entry.mp).toBe(FOODS.pie.mp);
    expect(eat(levelStart('forest-1'), ['pie'], null)).toEqual({ entry: levelStart('forest-1'), foods: ['pie'] });
    expect(eat(levelStart('salgia'), ['pie'], 'pie')).toEqual({ entry: levelStart('salgia'), foods: ['pie'] });
  });

  test('大地圖上寫得出要吃什麼、有什麼效果', () => {
    expect(foodLine('skewer')).toBe('下一關吃角兔燒烤（開場 MP 100）　　↑↓ 更換');
    expect(foodLine('pie')).toBe('下一關吃野莓派（開場 MP 300）　　↑↓ 更換');
    expect(foodLine(null)).toBe('下一關先不吃，食物留著　　↑↓ 更換');
  });
});
