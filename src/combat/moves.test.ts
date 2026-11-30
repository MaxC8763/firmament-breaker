import { describe, expect, test } from 'vitest';
import { ticks } from '../data/tuning';
import { newAttack, newTarget, strike } from './attack';
import { MOVE_HIT } from './moves';

describe('命中停頓', () => {
  test('單段斬擊（X 連段、C、A、D）造成傷害時停 60 ms；御劍術的刺擊停 100 ms', () => {
    for (const m of ['x1', 'x2', 'x3', 'c_dash', 'a_slash', 'd_slash'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(60);
    for (const m of ['s_throw', 's_control', 's_catch'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(100);
    expect(ticks(MOVE_HIT.s_control.hitstopMs)).toBe(6);
  });

  test('御劍術的刺擊：每個敵人只刺 1 段，200 傷害、回 10 MP', () => {
    const sword = newAttack(MOVE_HIT.s_control.spec);
    const enemy = newTarget(1000);
    expect(strike(sword, enemy, 0)).toEqual({ result: 'damage', mp: 10 });
    expect(enemy.hp).toBe(800);
    expect(strike(sword, enemy, 600).result).toBe('none');
  });
});
