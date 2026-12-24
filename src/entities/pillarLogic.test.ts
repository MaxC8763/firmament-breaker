import { describe, expect, test } from 'vitest';
import { newAttack, strike } from '../combat/attack';
import { MOVE_HIT } from '../combat/moves';
import { ENEMIES } from '../data/tuning';
import { doorOpen } from '../data/maps';
import { contact, EnemyState, hurtEnemy, newEnemy, tickEnemy } from './enemyLogic';
import { pillarAction } from './pillarLogic';

const DEATH_TICKS = 30;
const pillar = () => newEnemy('void_pillar', 1000, DEATH_TICKS);
/** 用 X1 打一下（攻擊馬上結束） */
const slash = (e: ReturnType<typeof pillar>) => {
  const a = newAttack(MOVE_HIT.x1.spec);
  const r = strike(a, e, 0);
  hurtEnemy(e, 1, r.result === 'damage');
  a.ended = true;
  return r;
};

describe('異空柱', () => {
  test('被打只扣血、照樣回 MP：不硬直、不被擊退、不移動', () => {
    const e = pillar();
    expect(slash(e)).toEqual({ result: 'damage', mp: 5 });
    expect(e.hp).toBe(ENEMIES.void_pillar.hp - MOVE_HIT.x1.spec.damage);
    expect(e.state).toBe(EnemyState.Idle);
    for (let t = 0; t < 60; t++) expect(tickEnemy(e, 900).vx).toBe(0);
  });

  test('碰到不受傷', () => {
    expect(contact(pillar())).toBeNull();
  });

  test('HP 剩一半以下換成受損的圖', () => {
    const e = pillar();
    expect(pillarAction(e)).toBe('idle');
    e.hp = ENEMIES.void_pillar.hp / 2 + 1;
    expect(pillarAction(e)).toBe('idle');
    e.hp = ENEMIES.void_pillar.hp / 2;
    expect(pillarAction(e)).toBe('hurt');
  });

  test('HP 歸零就碎：碎的那一刻播音效，播完離場', () => {
    const e = pillar();
    e.hp = 1;
    slash(e);
    expect(tickEnemy(e, 900)).toEqual({ vx: 0, sfx: 'void_pillar_break' });
    expect(e.state).toBe(EnemyState.Death);
    for (let t = 0; t < DEATH_TICKS; t++) tickEnemy(e, 900);
    expect(e.state).toBe(EnemyState.Gone);
  });

  test('敵人都倒下、但還有異空柱：門不開', () => {
    expect(doorOpen([0, 0, pillar().hp])).toBe(false);
  });
});
