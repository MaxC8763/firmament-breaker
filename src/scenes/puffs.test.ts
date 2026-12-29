import { describe, expect, test } from 'vitest';
import { DUST_TICKS, dustAt, makeDust, ringsAt } from './puffs';

describe('咆哮的霧圈', () => {
  test('張口之後才有；每 8 個 tick 一圈，一圈 32 個 tick 散完；全部散完就沒有了', () => {
    expect(ringsAt(0)).toEqual([]);
    const counts = Array.from({ length: 127 }, (_, t) => ringsAt(t).length);
    expect(Math.max(...counts)).toBe(4);
    // 咆哮結束前就散完：張口後 126 個 tick 是站好的時候
    expect(counts.slice(112)).toEqual(counts.slice(112).map(() => 0));
  });

  test('越往外越淡，先放的在外面；最濃也不超過三成；同時出現的不搶同一張圖', () => {
    for (let t = 0; t < 127; t++) {
      const rings = ringsAt(t);
      expect(new Set(rings.map((r) => r.slot)).size).toBe(rings.length);
      for (const r of rings) expect(r.alpha).toBeLessThanOrEqual(0.3);
      for (let i = 1; i < rings.length; i++) expect(rings[i].radius).toBeLessThan(rings[i - 1].radius);
    }
  });
});

describe('重擊的揚塵', () => {
  const seen = (width: number, t: number) => dustAt(makeDust(width), t).filter((p) => p !== null);

  test('打到的地面越寬，塵團越多、撒得越寬', () => {
    const spread = (width: number) => Math.max(...seen(width, 20).map((p) => Math.abs(p.x)));
    for (const [small, big] of [[300, 620], [620, 900]]) {
      expect(makeDust(big).length).toBeGreaterThan(makeDust(small).length);
      expect(spread(big)).toBeGreaterThan(spread(small));
    }
  });

  test('往兩邊散開、越來越淡，1 秒內全部散完；碎石不會掉進地面', () => {
    for (const width of [300, 620, 900]) {
      const dense = (t: number) => seen(width, t).filter((p) => p.look !== 'stone').reduce((sum, p) => sum + p.alpha, 0);
      expect(dense(8)).toBeGreaterThan(dense(30));
      expect(seen(width, 8).some((p) => p.x < -50) && seen(width, 8).some((p) => p.x > 50)).toBe(true);
      expect(seen(width, DUST_TICKS)).toEqual([]);
      for (let t = 0; t < DUST_TICKS; t++) for (const p of seen(width, t)) if (p.look === 'stone') expect(p.y).toBeLessThanOrEqual(0);
    }
    expect(DUST_TICKS).toBe(60);
  });
});
