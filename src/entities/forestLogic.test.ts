import { describe, expect, test } from 'vitest';
import { newAttack, strike } from '../combat/attack';
import { MOVE_HIT } from '../combat/moves';
import { FOREST, TICK_HZ, ticks, type ForestKind } from '../data/tuning';
import { EnemyState, hurtEnemy, newEnemy, tickEnemy, type EnemyLogic } from './enemyLogic';
import { hopView } from './forestLogic';

const DEATH_TICKS = 40;
const foe = (kind: ForestKind, x = 1000) => newEnemy(kind, x, DEATH_TICKS);

/** 跑一個 tick 並照 vx 移動；回傳這個 tick 的結果 */
function step(e: EnemyLogic, heroX: number, mayAttack = false) {
  const out = tickEnemy(e, heroX, mayAttack);
  e.x += out.vx / TICK_HZ;
  return out;
}

describe('小彈跳前進', () => {
  test('主角在追擊範圍內就朝主角跳，平均速度照數值；範圍外待機不動', () => {
    const { chaseRange, hop } = FOREST.slime;
    const e = foe('slime');
    const n = ticks((hop.px / hop.speed) * 1000) * 4;
    for (let i = 0; i < n; i++) step(e, 1000 + chaseRange);
    expect(e.x - 1000).toBeCloseTo(hop.px * 4, 0);
    expect(e).toMatchObject({ state: EnemyState.Walk, facing: 1 });

    const far = foe('slime');
    for (let i = 0; i < 100; i++) step(far, 1000 - chaseRange - 1);
    expect(far).toMatchObject({ x: 1000, state: EnemyState.Idle });
  });

  test('一下跳起再落地：最高離地照數值，前後都貼著地面，四格照順序顯示', () => {
    const e = foe('slime');
    const n = ticks((FOREST.slime.hop.px / FOREST.slime.hop.speed) * 1000);
    const seen: { lift: number; frame: number }[] = [];
    for (let i = 0; i < n; i++) {
      step(e, 1300);
      seen.push(hopView(e)!);
    }
    expect(Math.max(...seen.map((s) => s.lift))).toBeCloseTo(FOREST.slime.hop.height, 0);
    expect(seen[0].lift).toBe(0);
    expect(seen.at(-1)!.lift).toBe(0);
    expect([...new Set(seen.map((s) => s.frame))]).toEqual([0, 1, 2, 3]);
  });

  test('這一下跳完才會轉向', () => {
    const e = foe('slime');
    step(e, 1300);
    step(e, 700);
    expect(e.facing).toBe(1);
    for (let i = 0; i < ticks(1000); i++) step(e, 700);
    expect(e.facing).toBe(-1);
  });
});

describe('史萊姆', () => {
  test('X1 打中一次就 HP 歸零，回 5 MP', () => {
    const e = foe('slime');
    const { result, mp } = strike(newAttack(MOVE_HIT.x1.spec), e, 0);
    hurtEnemy(e, 1);
    expect({ result, mp, hp: e.hp, state: e.state }).toEqual({ result: 'damage', mp: 5, hp: 0, state: EnemyState.Dying });
  });
});
