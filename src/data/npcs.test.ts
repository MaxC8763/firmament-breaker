import { describe, expect, test } from 'vitest';
import { STAGES } from './maps';
import { SALGIA_NPCS } from './npcs';

const lines = SALGIA_NPCS.flatMap((n) => n.talks.flatMap((t) => t.lines));

describe('薩爾吉亞的居民', () => {
  test('七位，由左到右站在自己的位置', () => {
    expect(SALGIA_NPCS.map((n) => [n.name, n.x])).toEqual([
      ['旅店老闆娘', 620],
      ['藥草舖的奶奶', 1080],
      ['打瞌睡的老爺爺', 1500],
      ['烤肉攤大叔', 2050],
      ['礦工的女兒', 2600],
      ['退役的劍士教練', 2850],
      ['採莓少年', 3400],
    ]);
    expect(STAGES.salgia.maps[0].npcs).toBe(SALGIA_NPCS);
  });

  test('每一位都有圖、至少兩段話', () => {
    const images = Object.keys(import.meta.glob('../../assets/town/*'));
    for (const { art, talks } of SALGIA_NPCS) {
      expect(images).toContain(`../../assets/town/${art}.webp`);
      expect(talks.length).toBeGreaterThanOrEqual(2);
    }
  });

  test('每一句都用引號包起來、放得進一行；不是居民自己說的，就是小悠說的（有表情）', () => {
    for (const { name, talks } of SALGIA_NPCS)
      for (const { text, who, face } of talks.flatMap((t) => t.lines)) {
        expect(text).toMatch(/^「.+」$/);
        expect(text.length).toBeLessThanOrEqual(36);
        expect([who, !!face]).toEqual(face ? [undefined, true] : [name, false]);
      }
    expect(lines.length).toBeGreaterThan(20);
  });
});
