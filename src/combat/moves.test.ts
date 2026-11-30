import { describe, expect, test } from 'vitest';
import { ticks } from '../data/tuning';
import { newAttack, newTarget, strike } from './attack';
import { MOVE_HIT } from './moves';

describe('命中停頓', () => {
  test('單段斬擊（X 連段、C、A、D）造成傷害時停 60 ms；御劍術每刺中一下停 50 ms', () => {
    for (const m of ['x1', 'x2', 'x3', 'c_dash', 'a_slash', 'd_slash'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(60);
    for (const m of ['s_throw', 's_control', 's_catch'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(50);
    expect(ticks(MOVE_HIT.s_control.hitstopMs)).toBe(3);
  });

  test('御劍術的刺擊：同一個敵人可以被刺好幾下，每下 40 傷害、回 10 MP', () => {
    const sword = newAttack(MOVE_HIT.s_control.spec);
    const enemy = newTarget(1000);
    for (let t = 0; t < 10; t++) expect(strike(sword, enemy, t * 8)).toEqual({ result: 'damage', mp: 10 });
    expect(enemy.hp).toBe(1000 - 10 * 40);
  });
});
