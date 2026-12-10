import { describe, expect, test } from 'vitest';
import hitboxes from '../data/hitboxes.json';
import { BEAM, BEAM_EMITTER, BEAM_SCALE, beamBox, beamReach, keyAt } from './beam';

const BOX = hitboxes.attacks.a_beam;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** 這個 tick 有沒有要畫的圖 */
const drawn = (f: number) => {
  const k = keyAt(f);
  return !!k && (k.body !== null || k.eye !== null || k.crests.length > 0);
};

describe('長條劍氣的時間表', () => {
  test('停格從 0 連續涵蓋到結束，沒有重疊', () => {
    let end = 0;
    for (const k of BEAM.keys) {
      expect(k.start).toBe(end);
      expect(k.hold).toBeGreaterThan(0);
      end = k.start + k.hold;
    }
    expect(end).toBe(BEAM.ticks);
    expect(keyAt(0)).toBe(BEAM.keys[0]);
    expect(keyAt(BEAM.ticks - 1)).toBe(BEAM.keys.at(-1));
    expect(keyAt(BEAM.ticks)).toBeUndefined();
  });

  test('用到的圖格都存在，矩形在圖集頁的範圍內', () => {
    const used = BEAM.keys.flatMap((k) => [k.body, k.eye, ...k.crests.map((c) => c.frame)]);
    for (const name of used) if (name !== null) expect(BEAM.frames[name], name).toBeDefined();
    for (const [name, f] of Object.entries(BEAM.frames)) {
      const page = BEAM.pages[f.page];
      const [x, y, w, h] = f.rect;
      expect(page, name).toBeDefined();
      expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= page.w && y + h <= page.h, name).toBe(true);
    }
  });

  test('每格最多 4 道白齒', () => {
    for (const k of BEAM.keys) expect(k.crests.length).toBeLessThanOrEqual(4);
  });

  test('回收格之後沒有任何圖，前一格還有', () => {
    expect(BEAM.clearAt).toBe(114);
    expect(drawn(BEAM.clearAt - 1)).toBe(true);
    for (let f = BEAM.clearAt; f < BEAM.ticks; f++) expect(drawn(f)).toBe(false);
  });
});

describe('長條劍氣的判定', () => {
  test('生成後 6 tick 起打得到，射程分四步射到最遠；施放結束起打不到', () => {
    for (let f = 0; f < 6; f++) expect(beamReach(f)).toBeNull();
    const steps: [number, number][] = [[6, 74], [9, 1134], [12, 2008], [15, 2656], [17, 2880]];
    for (const [f, reach] of steps) expect(Math.abs(beamReach(f)! - reach), `f${f}`).toBeLessThanOrEqual(1);
    expect(beamReach(59)).not.toBeNull();
    for (let f = 60; f < BEAM.ticks + 10; f++) expect(beamReach(f)).toBeNull();
  });

  test('最遠射程就是判定框的長度，圖的束徑換成遊戲 px 就是判定框的高', () => {
    const farthest = Math.max(...range(BEAM.ticks).map((f) => beamReach(f) ?? 0));
    expect(Math.abs(farthest - BOX.w)).toBeLessThanOrEqual(1);
    expect(BEAM_SCALE * BEAM.diameter).toBe(BOX.h);
  });

  test('面向左的框在發射點左邊，和面向右的左右對稱；束的中線通過發射點', () => {
    const [x, y] = [1000, 900];
    for (const f of [6, 12, 17, 59]) {
      const right = beamBox(f, x, y, 1)!;
      const left = beamBox(f, x, y, -1)!;
      expect(right.left).toBe(x + BEAM_EMITTER.x);
      expect(left.right).toBe(x - BEAM_EMITTER.x);
      expect(left.left).toBeCloseTo(2 * x - right.right);
      expect([left.top, left.bottom]).toEqual([right.top, right.bottom]);
      expect((right.top + right.bottom) / 2).toBe(y + BEAM_EMITTER.y);
    }
    expect(beamBox(5, x, y, 1)).toBeNull();
    expect(beamBox(60, x, y, -1)).toBeNull();
  });
});
