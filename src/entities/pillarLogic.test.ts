import { describe, expect, test } from 'vitest';
import { newAttack, strike } from '../combat/attack';
import { MOVE_HIT } from '../combat/moves';
import { ENEMIES, ticks } from '../data/tuning';
import { doorOpen } from '../data/maps';
import { contact, hurtEnemy, newEnemy, tickEnemy } from './enemyLogic';
import { EnemyState } from './enemyState';
import { maySpawn, pillarAction, spawnKinds } from './pillarLogic';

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

const { everyMs, warnMs, range, max, emergeMs } = ENEMIES.void_pillar;
const EVERY = ticks(everyMs);
/** 跑 n 個 tick（主角在 heroX），回傳生怪的 tick */
const spawns = (e: ReturnType<typeof pillar>, heroX: number, n: number, may = true, frozen = false) => {
  const at: number[] = [];
  for (let t = 1; t <= n; t++) if (tickEnemy(e, heroX, may, frozen).spawn !== undefined) at.push(t);
  return at;
};

describe('異空柱生怪', () => {
  test('可生的種類：地圖上有的雜兵，不含頭目、有霸體的和柱子本身；每種只算一次、照出現的順序', () => {
    const map = [{ kind: 'slime' }, { kind: 'void_pillar' }, { kind: 'poison_slime' }, { kind: 'slime' }, { kind: 'horned_rabbit' }, { kind: 'big_slime' }, { kind: 'rabbit_chief' }] as const;
    expect(spawnKinds(map)).toEqual(['slime', 'poison_slime', 'horned_rabbit']);
  });

  test('沒有可生的種類就不生', () => {
    expect(spawnKinds([{ kind: 'big_slime' }, { kind: 'void_pillar' }, { kind: 'grunt' }])).toEqual([]);
    expect(maySpawn([], 0)).toBe(false);
  });

  test('主角在範圍內每 6 秒生 1 隻，照順序編號；生之前換成生怪的樣子預告', () => {
    const e = pillar();
    expect(spawns(e, 1000 - range, EVERY - ticks(warnMs))).toEqual([]);
    expect(pillarAction(e)).toBe('spawn');
    const order: (number | undefined)[] = [];
    for (let t = EVERY - ticks(warnMs) + 1; t <= EVERY * 3; t++) {
      const { spawn, sfx } = tickEnemy(e, 900, true);
      if (spawn === undefined) continue;
      expect(t % EVERY).toBe(0);
      expect(sfx).toBe('void_emerge');
      order.push(spawn);
    }
    expect(order).toEqual([0, 1, 2]);
    expect(pillarAction(e)).toBe('idle');
  });

  test('從靠主角的那一側冒出', () => {
    const e = pillar();
    spawns(e, 1200, EVERY);
    expect(e.facing).toBe(1);
    spawns(e, 800, EVERY);
    expect(e.facing).toBe(-1);
  });

  test('主角在範圍外、必殺技靜止中都不倒數，回來接著算', () => {
    const e = pillar();
    const half = EVERY / 2;
    spawns(e, 900, half);
    expect(spawns(e, 1000 - range - 1, EVERY * 2)).toEqual([]);
    expect(spawns(e, 900, EVERY * 2, true, true)).toEqual([]);
    expect(spawns(e, 900, half)).toEqual([half]);
  });

  test('自己生的還活著 3 隻就不倒數；少一隻才接著算', () => {
    expect(max).toBe(3);
    expect(maySpawn(['slime'], max - 1)).toBe(true);
    expect(maySpawn(['slime'], max)).toBe(false);
    const e = pillar();
    expect(spawns(e, 900, EVERY * 3, false)).toEqual([]);
    expect(spawns(e, 900, EVERY)).toEqual([EVERY]);
  });

  test('打碎後不再生', () => {
    const e = pillar();
    spawns(e, 900, EVERY - 1);
    e.hp = 1;
    slash(e);
    expect(spawns(e, 900, EVERY * 2)).toEqual([]);
  });

  test('剛冒出的擬體 500 ms 內不動、不傷人，之後照原版行動；HP 讀原版的數值', () => {
    const e = newEnemy('horned_rabbit', 1000, DEATH_TICKS);
    e.mimic = true;
    e.emerge = ticks(emergeMs);
    expect(e.hp).toBe(ENEMIES.horned_rabbit.hp);
    for (let t = 0; t < ticks(emergeMs); t++) {
      expect(contact(e)).toBeNull();
      expect(tickEnemy(e, 900, true)).toEqual({ vx: 0 });
      expect(e.state).toBe(EnemyState.Idle);
    }
    tickEnemy(e, 900, true);
    expect(e.state).toBe(EnemyState.Attack);
    expect(contact(e)).not.toBeNull();
  });
});
