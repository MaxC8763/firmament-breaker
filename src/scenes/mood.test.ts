import { describe, expect, test } from 'vitest';
import { STAGES } from '../data/maps';
import { MOODS } from '../data/tuning';
import { MOTES, moteAt, shadowAt } from './mood';

describe('空氣中的光點', () => {
  const view = { left: 1000, top: 200, width: 1920, height: 1080 };
  const all = (t: number, v = view) => Array.from({ length: MOTES }, (_, i) => moteAt(i, t, v));

  test('一直都在畫面附近，走多久都不會漂光', () => {
    for (const t of [0, 7, 600, 36_000])
      for (const m of all(t)) {
        expect(m.x).toBeGreaterThanOrEqual(view.left - 40);
        expect(m.x).toBeLessThanOrEqual(view.left + view.width + 40);
        expect(m.y).toBeGreaterThanOrEqual(view.top - 40);
        expect(m.y).toBeLessThanOrEqual(view.top + view.height + 40);
      }
  });

  test('鏡頭移動時留在原地，不會跟著人走；只有離開畫面的才從另一邊補進來', () => {
    const before = all(100);
    const after = all(100, { ...view, left: view.left + 100 });
    const stayed = before.filter((m, i) => Math.abs(m.x - after[i].x) < 0.001);
    expect(stayed.length).toBeGreaterThan(MOTES * 0.8);
    before.forEach((m, i) => expect(Math.abs(after[i].x - m.x) < 0.001 || Math.abs(after[i].x - m.x - (view.width + 80)) < 0.001).toBe(true));
  });

  test('不透明度在 0～1 之間慢慢明滅，不會一閃一閃', () => {
    for (let t = 0; t < 600; t++)
      all(t).forEach((m, i) => {
        expect(m.alpha).toBeGreaterThanOrEqual(0);
        expect(m.alpha).toBeLessThanOrEqual(1);
        expect(Math.abs(m.alpha - moteAt(i, t + 1, view).alpha)).toBeLessThan(0.03);
      });
  });
});

describe('腳下的陰影', () => {
  test('站著最濃，離地越高越淡、越小，太高或掉到底下就沒有', () => {
    expect(shadowAt(0)).toEqual({ alpha: 1, scale: 1 });
    expect(shadowAt(100).alpha).toBeLessThan(shadowAt(50).alpha);
    expect(shadowAt(100).scale).toBeLessThan(1);
    expect(shadowAt(200).alpha).toBe(0);
    expect(shadowAt(500).alpha).toBe(0);
    expect(shadowAt(-200).alpha).toBe(0);
  });
});

test('礦山與紅黑森林有整套光影，邂逅之森只有霧與光束，城鎮只有陰影，測試關沒有', () => {
  const moods = (id: keyof typeof STAGES) => [...new Set(STAGES[id].maps.map((m) => m.theme.mood))];
  expect(moods('mine-1')).toEqual(['mine']);
  expect(moods('forest-3')).toEqual(['forest_void']);
  for (const id of ['forest-1', 'forest-2', 'salgia-jump'] as const) expect(moods(id)).toEqual(['forest']);
  for (const id of ['salgia', 'salgia-practice'] as const) expect(moods(id)).toEqual(['salgia']);
  expect(moods('test')).toEqual([undefined]);
  expect(Object.keys(MOODS.forest).sort()).toEqual(['fog', 'shafts']);
  expect(Object.keys(MOODS.salgia)).toEqual(['shadow']);
  for (const id of ['mine', 'forest_void'] as const) expect(Object.keys(MOODS[id])).toEqual(expect.arrayContaining(['fog', 'grade', 'edge', 'halo', 'motes', 'shadow']));
});
