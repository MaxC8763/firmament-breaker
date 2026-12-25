import { describe, expect, test } from 'vitest';
import { FOREST, KO, ticks } from '../data/tuning';
import hitboxes from '../data/hitboxes.json';
import { koLines } from './koLines';

const SETS = Array.from({ length: 40 }, (_, n) => n);

describe('打倒頭目的集中線', () => {
  test('同一組每次畫出來都一樣，相鄰兩組不同', () => {
    for (const n of SETS) {
      expect(koLines(n)).toEqual(koLines(n));
      expect(koLines(n)).not.toEqual(koLines(n + 1));
    }
  });

  test('尖端朝著頭目、都不進入頭目的範圍（最大的頭目，再加上震動的幅度）', () => {
    const bosses = Object.entries(FOREST).filter(([, f]) => f.boss).map(([kind]) => hitboxes.enemies[kind as 'slime_king'].hurtbox);
    expect(bosses).toHaveLength(3);
    for (const { w, h } of bosses) {
      const halfW = (w / 2) * KO.zoom + KO.shake;
      const halfH = (h / 2) * KO.zoom + KO.shake;
      for (const { tip: [x, y] } of SETS.flatMap(koLines)) expect(Math.abs(x) > halfW || Math.abs(y) > halfH, `${x},${y}`).toBe(true);
    }
  });

  test('底邊在畫面外，頭目不在畫面中間也一樣；尖端比底邊靠近頭目', () => {
    for (const { tip, base } of SETS.flatMap(koLines)) {
      for (const p of base) expect(Math.hypot(...p)).toBeGreaterThan(Math.hypot(1920, 1080));
      expect(Math.hypot(...tip)).toBeLessThan(1000);
    }
  });

  test('四面八方都有', () => {
    for (const n of SETS) {
      const angles = koLines(n).map(({ base: [a, b] }) => Math.atan2(a[1] + b[1], a[0] + b[0])).sort((a, b) => a - b);
      const gaps = angles.map((a, i) => (i ? a - angles[i - 1] : a + 2 * Math.PI - angles.at(-1)!));
      expect(Math.max(...gaps)).toBeLessThan(0.35);
    }
  });

  test('約每 80 ms 換一組', () => {
    expect(ticks(KO.lineMs)).toBe(5);
  });
});
