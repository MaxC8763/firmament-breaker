import { describe, expect, test } from 'vitest';
import { KO, ticks } from '../data/tuning';
import { koAt } from './ko';

describe('打倒頭目的演出', () => {
  test('演出長 3 秒：第 179 個 tick 還在演，第 180 個結束', () => {
    expect(ticks(KO.ms)).toBe(180);
    expect(koAt(0).over).toBe(false);
    expect(koAt(179).over).toBe(false);
    expect(koAt(180).over).toBe(true);
  });
});
