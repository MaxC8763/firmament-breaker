import { describe, expect, test } from 'vitest';
import { newAttack, strike } from '../combat/attack';
import { toWorld } from '../combat/hitbox';
import { MOVE_HIT } from '../combat/moves';
import { stepProjectile } from '../combat/projectile';
import hitboxes from '../data/hitboxes.json';
import { ENEMY, FOREST, GRAVITY, GROUND_Y, HERO, TICK_HZ, ticks, type ForestKind } from '../data/tuning';
import { contact, EnemyState, hurtEnemy, newEnemy, tickEnemy, type EnemyLogic } from './enemyLogic';
import { hopView, spitBall } from './forestLogic';

const DEATH_TICKS = 40;
const foe = (kind: ForestKind, x = 1000) => newEnemy(kind, x, DEATH_TICKS);

const falling = new WeakMap<EnemyLogic, number>();
/** 跑一個 tick，照 Arcade 的順序套用物理：先決定速度，再「先加重力、再移動」一步；靜止中停在原地、速度留著 */
function step(e: EnemyLogic, heroX: number, mayAttack = false, frozen = false) {
  const out = tickEnemy(e, heroX, mayAttack, frozen);
  if (frozen) return out;
  const vy = (out.vy ?? falling.get(e) ?? 0) + GRAVITY / TICK_HZ;
  e.x += out.vx / TICK_HZ;
  e.y = Math.min(GROUND_Y, e.y + vy / TICK_HZ);
  falling.set(e, e.y === GROUND_Y ? 0 : vy);
  return out;
}
/** 一直跑到 done 成立；回傳跑了幾個 tick */
function until(e: EnemyLogic, heroX: number, done: () => boolean, mayAttack = true) {
  let n = 0;
  while (!done()) {
    step(e, heroX, mayAttack);
    if (++n > 1000) throw new Error('等不到');
  }
  return n;
}
const phase = (e: EnemyLogic) => (e.state === EnemyState.Attack ? e.move?.phase : undefined);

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

describe('飛撲撞擊', () => {
  const [pounce] = FOREST.slime.attacks;
  if (pounce.type !== 'leap') throw new Error('史萊姆的攻擊是飛撲');

  test('主角在範圍內就壓扁預備，滿了才撲出去；落地後停一下才恢復行動', () => {
    const e = foe('slime');
    step(e, 1000 + pounce.range, true);
    expect(phase(e)).toBe('startup');
    expect(until(e, 1200, () => phase(e) === 'active')).toBe(ticks(pounce.windupMs));
    let top = GROUND_Y;
    until(e, 1200, () => {
      top = Math.min(top, e.y);
      return phase(e) === 'recovery';
    });
    expect(GROUND_Y - top).toBeCloseTo(pounce.height, 0);
    expect(e.x).toBeCloseTo(1000 + pounce.px, 0);
    expect(e.y).toBe(GROUND_Y);
    expect(until(e, 1200, () => e.state !== EnemyState.Attack)).toBe(ticks(pounce.recoverMs));
  });

  test('範圍外不撲；兩次飛撲的開始至少隔 everyMs', () => {
    const far = foe('slime');
    for (let i = 0; i < 30; i++) step(far, 1000 + pounce.range + 60, true);
    expect(far.state).toBe(EnemyState.Walk);

    const e = foe('slime');
    let t = 0;
    const starts: number[] = [];
    let was: string | undefined;
    for (; starts.length < 3; t++) {
      step(e, e.x + 100, true);
      if (phase(e) === 'startup' && was !== 'startup') starts.push(t);
      was = phase(e);
    }
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(ticks(pounce.everyMs));
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(ticks(pounce.everyMs));
  });

  test('方向在預備結束時決定，之後主角怎麼動落點都一樣', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'startup');
    // 預備中繞到背後：撲向背後
    until(e, 850, () => phase(e) === 'active');
    until(e, 1400, () => phase(e) === 'recovery');
    expect(e.x).toBeCloseTo(1000 - pounce.px, 0);
  });

  test('預備中被打就取消，不撲出去', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'startup');
    hurtEnemy(e, -1);
    expect(e.state).toBe(EnemyState.Hurt);
    until(e, 5000, () => e.state !== EnemyState.Hurt);
    expect(e).toMatchObject({ state: EnemyState.Idle, y: GROUND_Y });
  });

  test('一次飛撲只造成一次傷害，打中之後到落地前也沒有碰撞傷害；預備與收招照一般的碰撞傷害', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'startup');
    expect(contact(e)).toEqual({ damage: ENEMY.contactDamage, attack: false });
    until(e, 1200, () => phase(e) === 'active');
    expect(contact(e)).toEqual({ damage: pounce.damage, attack: true });
    e.swingHit = true;
    until(e, 1200, () => {
      if (phase(e) === 'active') expect(contact(e)).toBeNull();
      return phase(e) === 'recovery';
    });
    expect(contact(e)).toEqual({ damage: ENEMY.contactDamage, attack: false });
  });

  test('空中被打：中斷飛撲，照重力落下，落地前不會再行動', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'active' && e.y < GROUND_Y - 60);
    hurtEnemy(e, -1);
    expect(e.state).toBe(EnemyState.Hurt);
    until(e, 1200, () => {
      if (e.y < GROUND_Y) expect([EnemyState.Hurt, EnemyState.Idle]).toContain(e.state);
      return e.y === GROUND_Y;
    });
  });

  test('空中 HP 歸零：先落地，再播死亡動畫', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'active' && e.y < GROUND_Y - 100);
    e.hp = 0;
    e.dying = true;
    hurtEnemy(e, -1);
    until(e, 1200, () => {
      if (e.y < GROUND_Y) expect(e.state).toBe(EnemyState.Dying);
      return e.state === EnemyState.Death;
    });
    expect(e.y).toBe(GROUND_Y);
  });

  test('在最高點靜止：停在原地，解除後照原本的速度落在同一個地方', () => {
    const e = foe('slime');
    until(e, 1200, () => phase(e) === 'active' && (falling.get(e) ?? 0) >= 0 && e.y < GROUND_Y);
    const { x, y } = e;
    for (let i = 0; i < 90; i++) step(e, 500, true, true);
    expect(e).toMatchObject({ x, y });
    until(e, 500, () => phase(e) === 'recovery');
    expect(Math.abs(e.x - (1000 + pounce.px))).toBeLessThanOrEqual(2);
  });
});

describe('大史萊姆的重壓', () => {
  const [slam] = FOREST.big_slime.attacks;
  if (slam.type !== 'leap') throw new Error('重壓是飛撲');
  const landing = (heroX: number) => {
    const e = foe('big_slime');
    e.move = { i: 0, phase: 'startup', t: 0, vx: 0 };
    e.state = EnemyState.Attack;
    until(e, heroX, () => phase(e) === 'recovery');
    return e.x;
  };

  test('撲向起跳那一刻主角的位置，最遠到 px', () => {
    expect(landing(1300)).toBeCloseTo(1300, 0);
    expect(landing(800)).toBeCloseTo(800, 0);
    expect(landing(1600)).toBeCloseTo(1000 + slam.px, 0);
  });

  test('霸體中被打照常撲出；在空中被打破霸體就落下，硬直比照破甲', () => {
    const e = foe('big_slime');
    until(e, 1300, () => phase(e) === 'startup');
    hurtEnemy(e, 1);
    until(e, 1300, () => phase(e) === 'active' && e.y < GROUND_Y - 100);
    for (let i = 1; i < FOREST.big_slime.armorHits; i++) hurtEnemy(e, 1);
    expect(e.state).toBe(EnemyState.Hurt);
    expect(until(e, 1300, () => e.state !== EnemyState.Hurt)).toBe(ticks(FOREST.big_slime.breakStaggerMs));
    expect(e.y).toBe(GROUND_Y);
  });
});

describe('角兔的頂角突刺', () => {
  const [stab] = FOREST.horned_rabbit.attacks;
  if (stab.type !== 'dash') throw new Error('頂角突刺是衝刺');

  test('預備滿了就貼地衝出去：時間、距離照數值，之後不追蹤', () => {
    const e = foe('horned_rabbit');
    until(e, 1200, () => phase(e) === 'startup');
    expect(until(e, 850, () => phase(e) === 'active')).toBe(ticks(stab.windupMs));
    const n = until(e, 1400, () => {
      expect(e.y).toBe(GROUND_Y);
      return phase(e) === 'recovery';
    });
    expect(n).toBe(ticks(stab.ms));
    expect(e.x).toBeCloseTo(1000 - stab.px, 0);
    expect(until(e, 1400, () => e.state !== EnemyState.Attack)).toBe(ticks(stab.recoverMs));
  });

  test('一次突刺只打中一次', () => {
    const e = foe('horned_rabbit');
    until(e, 1200, () => phase(e) === 'active');
    expect(contact(e)).toEqual({ damage: stab.damage, attack: true });
    e.swingHit = true;
    expect(contact(e)).toBeNull();
  });

  test('X 連段 3 下打倒；預備中被打就取消', () => {
    const e = foe('horned_rabbit');
    until(e, 1200, () => phase(e) === 'startup');
    for (const x of ['x1', 'x2', 'x3'] as const) {
      expect(e.dying).toBe(false);
      strike(newAttack(MOVE_HIT[x].spec), e, 0);
      hurtEnemy(e, 1);
      if (x === 'x1') expect(e.state).toBe(EnemyState.Hurt);
    }
    expect(e).toMatchObject({ hp: 0, state: EnemyState.Dying });
  });
});

describe('毒液史萊姆的酸液球', () => {
  const [spit] = FOREST.poison_slime.attacks;
  if (spit.type !== 'spit') throw new Error('毒液史萊姆的攻擊是吐球');
  const shape = hitboxes.enemies.poison_slime.bullet;
  const bounds = { left: 24, right: 3816, bottom: GROUND_Y };
  const heroBox = (x: number) => toWorld(hitboxes.hurtbox, x, GROUND_Y, 1);

  /** 走到吐球的那個 tick，回傳球 */
  function shot(heroX: number) {
    const e = foe('poison_slime');
    for (let i = 0; i < 1000; i++) if (step(e, heroX, true).shoot) return { e, ball: spitBall(e, heroX) };
    throw new Error('沒有吐球');
  }

  test('靠近到 stopRange 就停下，範圍內照樣吐球', () => {
    const { chaseRange, stopRange } = FOREST.poison_slime;
    const e = foe('poison_slime');
    for (let i = 0; i < 1000; i++) step(e, 1000 + chaseRange);
    const gap = 1000 + chaseRange - e.x;
    expect(gap).toBeLessThanOrEqual(stopRange!);
    expect(gap).toBeGreaterThan(stopRange! - FOREST.poison_slime.hop.px - 1);
    expect(e.state).toBe(EnemyState.Idle);
  });

  test('預備滿了吐一顆，收招後恢復行動；兩顆至少隔 everyMs', () => {
    const e = foe('poison_slime');
    const shots: number[] = [];
    let start = -1;
    for (let t = 0; shots.length < 2; t++) {
      const out = step(e, 1400, true);
      if (start < 0 && phase(e) === 'startup') start = t;
      if (out.shoot) shots.push(t);
      if (shots.length === 1 && t === shots[0] + ticks(spit.recoverMs)) expect(e.state).not.toBe(EnemyState.Attack);
    }
    expect(shots[0] - start).toBe(ticks(spit.windupMs));
    expect(shots[1] - shots[0]).toBeGreaterThanOrEqual(ticks(spit.everyMs));
  });

  test('落在出手當下主角的水平位置；主角太近時至少飛 minPx', () => {
    for (const heroX of [400, 1300, 1650]) {
      const { ball } = shot(heroX);
      while (stepProjectile(ball, shape, bounds, heroBox(0), []) === 'fly');
      expect(Math.abs(ball.x - heroX)).toBeLessThanOrEqual(2);
    }
    const { e, ball } = shot(1030);
    const from = ball.x;
    expect(from).toBeGreaterThan(e.x);
    while (stepProjectile(ball, shape, bounds, heroBox(0), []) === 'fly');
    expect(ball.x - from).toBeCloseTo(spit.minPx, 0);
  });

  test('出手那一刻開始走路，往哪邊走球都打不中', () => {
    // 再近就先撞到怪物本身
    for (let gap = 180; gap <= spit.range; gap += 10)
      for (const dir of [1, -1]) {
        let x = 1000 + gap;
        const { ball } = shot(x);
        let result;
        do {
          x += (dir * HERO.walkSpeed) / TICK_HZ;
          result = stepProjectile(ball, shape, bounds, heroBox(x), []);
        } while (result === 'fly');
        expect({ gap, dir, result }).toEqual({ gap, dir, result: 'wall' });
      }
  });

  test('預備中被打就不吐；吐球的動作碰到主角只算一般的碰撞傷害', () => {
    const e = foe('poison_slime');
    until(e, 1400, () => phase(e) === 'startup');
    expect(contact(e)).toEqual({ damage: ENEMY.contactDamage, attack: false });
    hurtEnemy(e, -1);
    for (let i = 0; i < ticks(spit.windupMs); i++) expect(step(e, 1400).shoot).toBeFalsy();
  });

  test('X1 打中一次就 HP 歸零', () => {
    const e = foe('poison_slime');
    strike(newAttack(MOVE_HIT.x1.spec), e, 0);
    expect(e.hp).toBe(0);
  });
});

test('每一種森林怪物的每一招，預備都不短於 400 ms', () => {
  for (const { attacks } of Object.values(FOREST)) for (const a of attacks) expect(a.windupMs).toBeGreaterThanOrEqual(400);
});
