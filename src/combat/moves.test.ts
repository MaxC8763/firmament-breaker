import { describe, expect, test } from 'vitest';
import { SUPER_A, ticks } from '../data/tuning';
import { multiHit, newAttack, newTarget, strike } from './attack';
import { MOVE_HIT } from './moves';

describe('命中停頓', () => {
  test('單段斬擊（X 連段、A、D）造成傷害時停 60 ms；裂空刃停 150 ms，停頓中來得及按 X；御劍術每刺中一下停 50 ms', () => {
    for (const m of ['x1', 'x2', 'x3', 'a_slash', 'd_slash'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(60);
    expect(MOVE_HIT.c_dash.hitstopMs).toBe(150);
    for (const m of ['s_throw', 's_control', 's_catch'] as const) expect(MOVE_HIT[m].hitstopMs, m).toBe(50);
    expect(ticks(MOVE_HIT.s_control.hitstopMs)).toBe(3);
  });

  test('御劍術的刺擊：同一個敵人可以被刺好幾下，每下 60 傷害、回 5 MP', () => {
    const sword = newAttack(MOVE_HIT.s_control.spec);
    const enemy = newTarget(1000);
    for (let t = 0; t < 10; t++) expect(strike(sword, enemy, t * 8)).toEqual({ result: 'damage', mp: 5 });
    expect(enemy.hp).toBe(1000 - 10 * 60);
  });

  test('爆破疾風斬貼近打單一敵人：斬擊 1 段加劍氣 14 段，合計 1160 傷害、回 47 MP', () => {
    const enemy = newTarget(5000);
    let mp = strike(newAttack(MOVE_HIT.a_slash.spec), enemy, 0).mp;
    const beam = newAttack(multiHit(SUPER_A.beam));
    for (let t = 0; t < ticks(SUPER_A.beam.lifeMs); t++) mp += strike(beam, enemy, t).mp;
    expect(5000 - enemy.hp).toBe(1160);
    expect(mp).toBe(47);
  });
});
