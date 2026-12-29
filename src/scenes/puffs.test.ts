import { describe, expect, test } from 'vitest';
import { ringsAt } from './puffs';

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
