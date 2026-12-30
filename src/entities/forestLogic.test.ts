import { describe, expect, test } from 'vitest';
import chargeMeta from '../../art/placeholder/enemies/rabbit_chief/charge/meta.json';
import dizzyMeta from '../../art/placeholder/enemies/rabbit_chief/dizzy/meta.json';
import burstMeta from '../../art/placeholder/enemies/void_rabbit/burst/meta.json';
import kingAttackMeta from '../../art/placeholder/enemies/slime_king/attack/meta.json';
import kingDizzyMeta from '../../art/placeholder/enemies/slime_king/dizzy/meta.json';
import { newAttack, strike } from '../combat/attack';
import { overlaps, toWorld } from '../combat/hitbox';
import { MOVE_HIT } from '../combat/moves';
import { stepProjectile } from '../combat/projectile';
import hitboxes from '../data/hitboxes.json';
import type { ArtGroup } from '../data/manifest';
import { ENEMY, FOREST, GRAVITY, GROUND_Y, HERO, TICK_HZ, ticks, type ForestAttack, type ForestKind } from '../data/tuning';
import { contact, hurtEnemy, newEnemy, tickEnemy } from './enemyLogic';
import { EnemyState, type EnemyLogic } from './enemyState';
import { attackAction, bounceLift, forestFrame, gravityOf, hopView, hurtRect, spitBall, starTicks } from './forestLogic';
import { launchSpeed } from '../combat/motion';

const DEATH_TICKS = 40;
const foe = (kind: ForestKind, x = 1000) => newEnemy(kind, x, DEATH_TICKS);

/** 身體中心最左、最右能到哪 */
const WALLS = [110, 3700];
const falling = new WeakMap<EnemyLogic, number>();
/** 跑一個 tick，照 Arcade 的順序套用物理：先決定速度，再「先加重力、再移動」一步；靜止中停在原地、速度留著 */
function step(e: EnemyLogic, heroX: number, mayAttack = false, frozen = false) {
  const out = tickEnemy(e, heroX, mayAttack, frozen);
  if (frozen) return out;
  const vy = (out.vy ?? falling.get(e) ?? 0) + gravityOf(e) / TICK_HZ;
  e.x = Math.max(WALLS[0], Math.min(WALLS[1], e.x + out.vx / TICK_HZ));
  e.y = Math.min(e.floor, e.y + vy / TICK_HZ);
  falling.set(e, e.y === e.floor ? 0 : vy);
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

  test('出手那一刻開始走路，往哪邊走球都打不中；貼在 200 以內迎面走才會撞上', () => {
    for (let gap = 200; gap <= spit.range; gap += 10)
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

describe('站在平台上的毒液史萊姆', () => {
  const TOP = GROUND_Y - 400;
  const spit = FOREST.poison_slime.attacks[0] as Extract<ForestAttack, { type: 'spit' }>;
  const ROAM = { left: 900, right: 1100 };
  const perched = () => Object.assign(foe('poison_slime'), { y: TOP, floor: TOP, roam: ROAM });

  test('照樣靠近主角，走到平台邊緣就停；主角在另一頭時走得回來', () => {
    const e = perched();
    for (let i = 0; i < 600; i++) step(e, 300);
    expect(e.state).toBe(EnemyState.Idle);
    expect(e.x).toBeLessThan(1000);
    expect(e.x).toBeGreaterThanOrEqual(ROAM.left);
    const left = e.x;
    for (let i = 0; i < 600; i++) {
      step(e, 1750);
      expect(e.x).toBeLessThanOrEqual(ROAM.right);
    }
    expect(e.x).toBeGreaterThan(left + 60);
    expect(e.y).toBe(TOP);
  });

  test('吐的球從平台的高度飛出，照樣在 flyMs 後落在主角那裡的地面', () => {
    const e = perched();
    const heroX = 600;
    until(e, heroX, () => phase(e) === 'recovery');
    const p = spitBall(e, heroX);
    expect(p.y).toBe(TOP - spit.muzzleY);
    let top = p.y;
    let n = 0;
    const far = { left: 0, right: 200, top: 0, bottom: 1 };
    for (let result = 'fly'; result === 'fly'; n++) {
      result = stepProjectile(p, hitboxes.enemies.poison_slime.bullet, { left: 0, right: 3840, bottom: GROUND_Y }, far, []);
      top = Math.min(top, p.y);
    }
    expect(n).toBe(ticks(spit.flyMs));
    expect(p.x).toBeCloseTo(heroX, 0);
    expect(TOP - spit.muzzleY - top).toBeCloseTo(spit.peak, 0);
  });

  test('出手那一刻開始走路，往哪邊走球都打不中地面的主角', () => {
    for (let gap = 40; gap <= spit.range; gap += 20)
      for (const side of [1, -1])
        for (const dir of [1, -1]) {
          let x = 1000 + side * gap;
          const e = perched();
          while (!step(e, x, true).shoot);
          const ball = spitBall(e, x);
          let result;
          do {
            x += (dir * HERO.walkSpeed) / TICK_HZ;
            result = stepProjectile(ball, hitboxes.enemies.poison_slime.bullet, { left: 24, right: 3816, bottom: GROUND_Y }, toWorld(hitboxes.hurtbox, x, GROUND_Y, 1), []);
          } while (result === 'fly');
          expect({ gap, side, dir, result }).toEqual({ gap, side, dir, result: 'wall' });
        }
  });

  test('打倒後在平台上倒下、離場', () => {
    const e = perched();
    e.hp = 0;
    e.dying = true;
    hurtEnemy(e, 1);
    until(e, 600, () => e.state === EnemyState.Death);
    expect(e.y).toBe(TOP);
    until(e, 600, () => e.state === EnemyState.Gone);
  });
});

describe('角兔頭目', () => {
  const { attacks, gapMs, wakeMs, breakStaggerMs, armorHits } = FOREST.rabbit_chief;
  const charge = attacks.find((a) => a.type === 'charge') as Extract<ForestAttack, { type: 'charge' }>;
  const stab = attacks.find((a) => a.type === 'dash')!;
  const CHARGE = attacks.indexOf(charge);
  /** 開場的等待已經過了 */
  const chief = (heroX: number) => {
    const e = foe('rabbit_chief');
    e.cool.fill(0);
    step(e, heroX, true);
    return e;
  };

  test('開戰後 firstMs 內不會長衝刺，貼近照樣突刺；滿了，遠的就衝，之後的間隔照 everyMs', () => {
    expect(charge).toMatchObject({ firstMs: 2000, everyMs: 4000 });
    const e = foe('rabbit_chief');
    // 主角一直保持在長衝刺的距離
    const far = () => e.x + 600;
    const starts: number[] = [];
    for (let t = 1; starts.length < 2; t++) {
      const was = e.move;
      step(e, far(), true);
      if (e.move && e.move !== was && e.move.phase === 'startup') {
        expect(e.move.i).toBe(CHARGE);
        starts.push(t);
      }
    }
    expect(starts[0]).toBeGreaterThanOrEqual(ticks(2000));
    // 正在跳的那一步要先跳完
    const { px, speed } = FOREST.rabbit_chief.hop;
    expect(starts[0]).toBeLessThanOrEqual(ticks(2000) + ticks((px / speed) * 1000));
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(ticks(4000));

    const near = foe('rabbit_chief');
    step(near, 1000 + stab.range, true);
    expect(near.move?.i).toBe(attacks.indexOf(stab));
  });

  test('近的用突刺、遠的用長衝刺，中間就靠近', () => {
    expect(chief(1000 + stab.range).move?.i).toBe(attacks.indexOf(stab));
    expect(chief(1000 + charge.minRange!).move?.i).toBe(CHARGE);
    const between = chief(1000 + (stab.range + charge.minRange!) / 2);
    expect(between).toMatchObject({ state: EnemyState.Walk, move: null });
  });

  test('刨地預備 → 一路衝到牆 → 撞牆暈住；暈的時候碰到不受傷，霸體段數照算', () => {
    const e = chief(400);
    expect(until(e, 400, () => phase(e) === 'active')).toBe(ticks(charge.windupMs));
    expect(contact(e)).toEqual({ damage: charge.damage, attack: true });
    const from = e.x;
    const n = until(e, 1200, () => phase(e) === 'recovery');
    expect(e.x).toBe(WALLS[0]);
    expect(n).toBeCloseTo(((from - WALLS[0]) / charge.speed) * TICK_HZ, -1);
    expect(contact(e)).toBeNull();
    hurtEnemy(e, 1);
    expect(e.armor.left).toBe(armorHits - 1);
    expect(until(e, 1200, () => e.state !== EnemyState.Attack)).toBe(ticks(charge.recoverMs));
  });

  test('撞牆通知一次；坐倒時往回彈 → 倒下 → 趴倒時頭上轉星星 → 甩頭兩次 → 起身，總長照 recoverMs', () => {
    const e = newEnemy('rabbit_chief', 1000, DEATH_TICKS, undefined, chargeMeta as unknown as ArtGroup, dizzyMeta as unknown as ArtGroup);
    e.cool.fill(0);
    let walls = 0;
    const log: { file: string; x: number; lift: number; star: number | null }[] = [];
    for (let i = 0; i < 1000 && !(walls > 0 && e.state !== EnemyState.Attack); i++) {
      if (step(e, 400, true).wall) walls++;
      if (walls === 0 || e.state !== EnemyState.Attack) continue;
      const file = forestFrame(e)!.file;
      expect(file.startsWith(attackAction(e))).toBe(true);
      expect(contact(e)).toBeNull();
      log.push({ file, x: e.x, lift: bounceLift(e), star: starTicks(e) });
    }
    expect(walls).toBe(1);
    expect(log).toHaveLength(ticks(charge.recoverMs));
    const order = log.map((l) => l.file).filter((f, i, all) => f !== all[i - 1]);
    expect(order).toEqual(['charge_04', 'charge_05', 'dizzy_00', 'dizzy_01', 'dizzy_02', 'dizzy_03', 'dizzy_04', 'dizzy_03', 'dizzy_04', 'dizzy_05']);

    const { px, height } = charge.bounce;
    const of = (...files: string[]) => log.filter((l) => files.includes(l.file));
    // 撞上的那一張貼著牆，坐倒那一張彈完，之後都留在原地
    for (const l of of('charge_04')) expect(l).toMatchObject({ x: WALLS[0], lift: 0 });
    expect(Math.max(...of('charge_05').map((l) => l.lift))).toBeCloseTo(height, 0);
    expect(of('charge_05').at(-1)!.x).toBeCloseTo(WALLS[0] + px);
    for (const l of log.filter((l) => l.file.startsWith('dizzy'))) {
      expect(l.x).toBeCloseTo(WALLS[0] + px);
      expect(l.lift).toBe(0);
    }
    // 星星只在趴倒的那兩張
    for (const l of log) expect(l.star !== null, l.file).toBe(['dizzy_01', 'dizzy_02'].includes(l.file));
  });

  test('衝刺中必殺技靜止：停在原地，解除後繼續衝，不會當成撞牆', () => {
    const e = chief(400);
    until(e, 400, () => phase(e) === 'active');
    for (let i = 0; i < 5; i++) step(e, 400, true);
    const { x } = e;
    for (let i = 0; i < 90; i++) step(e, 400, true, true);
    expect(e.x).toBe(x);
    for (let i = 0; i < 5; i++) step(e, 400, true);
    expect(phase(e)).toBe('active');
    expect(e.x).toBeLessThan(x);
  });

  test('衝刺中被打破霸體就停下硬直', () => {
    const e = chief(400);
    until(e, 400, () => phase(e) === 'active');
    for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
    expect(e.state).toBe(EnemyState.Hurt);
    const { x } = e;
    expect(until(e, 400, () => e.state !== EnemyState.Hurt)).toBe(ticks(breakStaggerMs));
    expect(e.x).toBeCloseTo(x);
  });

  test('破甲中不出招也不走動；霸體回復後再站 wakeMs 才行動', () => {
    const e = foe('rabbit_chief');
    for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
    // 主角一直貼在突刺的範圍內
    const hero = () => e.x - 150;
    while (e.armor.broken > 0) {
      step(e, hero(), true);
      expect([EnemyState.Hurt, EnemyState.Idle]).toContain(e.state);
    }
    const { x } = e;
    let n = 0;
    while (e.state === EnemyState.Idle) {
      step(e, hero(), true);
      n++;
    }
    expect(n).toBe(ticks(wakeMs!));
    expect(phase(e)).toBe('startup');
    expect(e.x).toBe(x);
  });

  test('打完一招至少隔 gapMs 才出下一招，兩次長衝刺的開始至少隔 everyMs', () => {
    const e = foe('rabbit_chief');
    let ended = -Infinity;
    let lastCharge = -Infinity;
    let was: string | undefined;
    let starts = 0;
    for (let t = 0; t < 3000; t++) {
      // 一直在遠處，只會用長衝刺
      step(e, e.x > 1900 ? e.x - 1000 : e.x + 1000, true);
      const now = phase(e);
      if (now === 'startup' && was === undefined) {
        starts++;
        expect(t - ended).toBeGreaterThanOrEqual(ticks(gapMs!));
        expect(t - lastCharge).toBeGreaterThanOrEqual(ticks(charge.everyMs));
        lastCharge = t;
      }
      if (now === undefined && was !== undefined) ended = t;
      was = now;
    }
    expect(starts).toBeGreaterThan(3);
  });

  test('一段跳就躲得過長衝刺，至少有 4 個 tick 可以起跳', () => {
    const heroX = 400;
    /** 衝刺開始後第 jumpAt 個 tick 起跳，整段衝刺都沒碰到就是躲過 */
    const dodged = (jumpAt: number) => {
      const e = chief(heroX);
      until(e, heroX, () => phase(e) === 'active');
      let y = GROUND_Y;
      let vy = 0;
      for (let t = 0; phase(e) === 'active'; t++) {
        if (t === jumpAt) vy = -launchSpeed(HERO.jumpHeight, HERO.gravity);
        if (vy !== 0) {
          vy += HERO.gravity / TICK_HZ;
          y += vy / TICK_HZ;
          if (y >= GROUND_Y) [y, vy] = [GROUND_Y, 0];
        }
        step(e, heroX);
        if (contact(e)?.attack && overlaps(toWorld(hitboxes.hurtbox, heroX, y, 1), toWorld(hurtRect(e)!, e.x, e.y, e.facing))) return false;
      }
      return true;
    };
    const ok = Array.from({ length: 60 }, (_, t) => t).filter(dodged);
    expect(ok.length).toBeGreaterThanOrEqual(4);
    expect(ok.length).toBeLessThan(60);
  });
});

describe('異空角兔頭目的融化突襲', () => {
  const { attacks, armorHits } = FOREST.void_rabbit;
  const burst = attacks.find((a) => a.type === 'burst') as Extract<ForestAttack, { type: 'burst' }>;
  const BURST = attacks.indexOf(burst);
  const STEP = burst.speed / TICK_HZ;
  /** 站在 1000，主角在 heroX：開始刨地 */
  const paw = (heroX: number) => {
    const e = foe('void_rabbit');
    e.charge = chargeMeta as unknown as ArtGroup;
    e.burst = burstMeta as unknown as ArtGroup;
    step(e, heroX, true);
    expect(e.move?.i).toBe(BURST);
    return e;
  };
  const heroBox = (x: number, y = GROUND_Y) => toWorld(hitboxes.hurtbox, x, y, 1);
  const hits = (e: EnemyLogic, x: number, y?: number) => {
    const rect = hurtRect(e);
    return !!contact(e)?.attack && rect !== null && overlaps(heroBox(x, y), toWorld(rect, e.x, e.y, e.facing));
  };

  test('刨地 → 融化滑到主角的位置 → 冒泡 → 竄出 → 重新成形，時間照數值；不會出現長衝刺', () => {
    const e = paw(1600);
    expect(attackAction(e)).toBe('charge');
    expect(until(e, 1600, () => phase(e) !== 'startup')).toBe(ticks(burst.windupMs));
    expect(phase(e)).toBe('slide');
    const slide = until(e, 1600, () => phase(e) !== 'slide');
    expect(slide).toBeCloseTo(600 / STEP, -0.5);
    expect(e.x).toBeCloseTo(1600, 0);
    expect(phase(e)).toBe('bubble');
    expect(until(e, 1600, () => phase(e) !== 'bubble')).toBe(ticks(burst.bubbleMs));
    expect(phase(e)).toBe('active');
    expect(until(e, 1600, () => phase(e) !== 'active')).toBe(ticks(burst.riseMs));
    expect(until(e, 1600, () => e.state !== EnemyState.Attack)).toBe(ticks(burst.recoverMs));
    expect(attacks.some((a) => a.type === 'charge')).toBe(false);
  });

  test('融化後主角移動：竄出的位置不變', () => {
    const e = paw(1600);
    until(e, 1500, () => phase(e) === 'slide');
    until(e, 700, () => phase(e) === 'active');
    expect(e.x).toBeCloseTo(1500, 0);
  });

  test('一灘的時候不造成傷害、也打不到；竄出與成形時打得到', () => {
    const e = paw(1600);
    until(e, 1600, () => phase(e) === 'slide');
    for (; phase(e) !== 'active'; step(e, 1600)) {
      expect(hurtRect(e)).toBeNull();
      expect(contact(e)).toBeNull();
    }
    for (; e.state === EnemyState.Attack; step(e, 1600)) expect(hurtRect(e)).not.toBeNull();
  });

  test('竄出一次只打中一次；重新成形時碰到不受傷', () => {
    const e = paw(1600);
    until(e, 1600, () => phase(e) === 'active');
    expect(contact(e)).toEqual({ damage: burst.damage, attack: true });
    e.swingHit = true;
    expect(contact(e)).toBeNull();
    until(e, 1600, () => phase(e) === 'recovery');
    expect(contact(e)).toBeNull();
  });

  test('主角貼在牆邊：滑到牆就停下，照樣竄出、打得到牆邊的主角', () => {
    const heroX = WALLS[0] - 56;
    const e = paw(heroX);
    until(e, heroX, () => phase(e) === 'active');
    expect(e.x).toBe(WALLS[0]);
    expect(hits(e, heroX)).toBe(true);
  });

  test('滑行中必殺技靜止：停在原地，解除後照樣滑到同一個位置', () => {
    const e = paw(1600);
    until(e, 1600, () => phase(e) === 'slide');
    for (let i = 0; i < 5; i++) step(e, 1600);
    const { x } = e;
    for (let i = 0; i < 90; i++) step(e, 1600, false, true);
    expect(e.x).toBe(x);
    until(e, 1600, () => phase(e) === 'active');
    expect(e.x).toBeCloseTo(1600, 0);
  });

  test('站著、原地一段跳（不管何時起跳）都會被竄出打中；融化後用走的離開就打不中', () => {
    /** 主角在融化後第 jumpAt 個 tick 原地起跳，或往 dir 走開 */
    const struck = (gap: number, { jumpAt = Infinity, dir = 0 }) => {
      let x = 1000 + gap;
      let y = GROUND_Y;
      let vy = 0;
      const e = paw(x);
      until(e, x, () => phase(e) === 'slide');
      let hit = false;
      for (let t = 0; phase(e) !== 'recovery'; t++) {
        x += (dir * HERO.walkSpeed) / TICK_HZ;
        if (t === jumpAt) vy = -launchSpeed(HERO.jumpHeight, HERO.gravity);
        if (vy !== 0) {
          vy += HERO.gravity / TICK_HZ;
          y += vy / TICK_HZ;
          if (y >= GROUND_Y) [y, vy] = [GROUND_Y, 0];
        }
        step(e, x);
        hit ||= hits(e, x, y);
      }
      return hit;
    };
    for (const gap of [burst.minRange!, 700, 1200]) {
      expect(struck(gap, {})).toBe(true);
      for (let jumpAt = 0; jumpAt < 120; jumpAt += 3) expect({ jumpAt, hit: struck(gap, { jumpAt }) }).toEqual({ jumpAt, hit: true });
      for (const dir of [1, -1]) expect({ gap, dir, hit: struck(gap, { dir }) }).toEqual({ gap, dir, hit: false });
    }
  });

  test('顯示的圖：刨地兩張 → 塌下 → 一灘 → 冒泡 → 竄出兩張 → 成形', () => {
    const e = paw(1600);
    const seen: string[] = [];
    for (; e.state === EnemyState.Attack; step(e, 1600)) {
      const f = `${attackAction(e)}/${forestFrame(e)!.file}`;
      if (seen.at(-1) !== f) seen.push(f);
    }
    expect(seen).toEqual(['charge/charge_00', 'charge/charge_01', ...[0, 1, 2, 3, 4, 5].map((i) => `burst/burst_0${i}`)]);
  });

  test('刨地中被打破霸體就取消', () => {
    const e = paw(1600);
    for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
    expect(e.state).toBe(EnemyState.Hurt);
  });

  test('倒下時融化，直接離場', () => {
    const e = foe('void_rabbit');
    e.hp = 0;
    e.dying = true;
    hurtEnemy(e, 0);
    until(e, 1200, () => e.state !== EnemyState.Dying);
    expect(e.state).toBe(EnemyState.Gone);
  });
});

describe('史萊姆王的飛撲重壓', () => {
  const { attacks, armorHits } = FOREST.slime_king;
  const leap = attacks.find((a) => a.type === 'leap') as Extract<ForestAttack, { type: 'leap' }>;
  /** 站在 1500，主角在 heroX：開始預備 */
  const crouch = (heroX: number) => {
    const e = foe('slime_king', 1500);
    e.attack = kingAttackMeta as unknown as ArtGroup;
    e.stun = kingDizzyMeta as unknown as ArtGroup;
    step(e, heroX, true);
    expect(e.move?.i).toBe(attacks.indexOf(leap));
    return e;
  };

  test('落在起跳那一刻主角的位置，之後不追蹤；最遠 px，跳到 height 高', () => {
    const e = crouch(2000);
    until(e, 1900, () => phase(e) === 'active');
    let top = e.y;
    until(e, 1000, () => ((top = Math.min(top, e.y)), phase(e) === 'recovery'));
    expect(e.x).toBeCloseTo(1900, 0);
    expect(GROUND_Y - top).toBeCloseTo(leap.height, -1);

    const far = crouch(1500 + leap.range);
    until(far, 1500 + leap.range, () => phase(far) === 'recovery');
    expect(far.x).toBeCloseTo(1500 + leap.px, 0);
  });

  test('落地後暈住：打得到、碰到不受傷，站滿收招的時間；先顯示砸扁的圖再換成暈眩', () => {
    const e = crouch(2000);
    until(e, 2000, () => phase(e) === 'recovery');
    const seen: string[] = [];
    let n = 0;
    for (; e.state === EnemyState.Attack; step(e, 2000), n++) {
      expect(contact(e)).toBeNull();
      expect(hurtRect(e)).not.toBeNull();
      const f = `${attackAction(e)}/${forestFrame(e)!.file}`;
      if (seen.at(-1) !== f) seen.push(f);
    }
    expect(n).toBe(ticks(leap.recoverMs));
    expect(seen).toEqual(['attack/attack_03', 'dizzy/dizzy_00']);
  });

  /** 主角離 gap，起跳後過 late 個 tick 用 speed 往外（dir＝1）或往牠底下（dir＝-1）移動：有沒有被壓到 */
  const struck = (gap: number, dir: number, speed: number = HERO.runSpeed, late = 0) => {
    let x = 1500 + gap;
    const e = crouch(x);
    until(e, x, () => phase(e) === 'active');
    for (let t = 0; phase(e) === 'active'; step(e, x), t++) {
      const rect = hurtRect(e)!;
      if (contact(e) && overlaps(toWorld(hitboxes.hurtbox, x, GROUND_Y, 1), toWorld(rect, e.x, e.y, e.facing))) return true;
      if (t >= late) x += (dir * speed) / TICK_HZ;
    }
    return false;
  };

  test('跳到 480 高，在空中的時間和跳 320 高的一般重力差不到 2 個 tick；其他怪的飛撲照一般重力', () => {
    const e = crouch(2000);
    until(e, 2000, () => phase(e) === 'active');
    let top = e.y;
    const n = until(e, 2000, () => ((top = Math.min(top, e.y)), phase(e) !== 'active'));
    expect(Math.abs(GROUND_Y - top - 480)).toBeLessThanOrEqual(5);
    expect(Math.abs(n - 2 * Math.sqrt((2 * 320) / GRAVITY) * TICK_HZ)).toBeLessThan(2);
    // 落地後、被打斷後都回到一般重力
    expect(gravityOf(e)).toBe(GRAVITY);
    for (const kind of ['slime', 'big_slime'] as const) {
      const other = foe(kind);
      until(other, 1100, () => phase(other) === 'active');
      expect(gravityOf(other)).toBe(GRAVITY);
    }
  });

  test('起跳那一刻往牠底下跑就穿得過去，晚 0.1 秒也可以', () => {
    for (const late of [0, ticks(100)])
      for (let gap = 450; gap <= 650; gap += 10) expect({ gap, late, hit: struck(gap, -1, HERO.runSpeed, late) }).toEqual({ gap, late, hit: false });
  });

  test('起跳那一刻就往外走躲得開；晚 0.25 秒才走就躲不開，要用跑的', () => {
    for (let gap = 350; gap <= 500; gap += 10)
      expect({ gap, now: struck(gap, 1, HERO.walkSpeed), late: struck(gap, 1, HERO.walkSpeed, ticks(250)), run: struck(gap, 1, HERO.runSpeed, ticks(250)) }).toEqual({ gap, now: false, late: true, run: false });
  });

  test('在空中被打破霸體：回到一般重力落下', () => {
    const e = crouch(2000);
    until(e, 2000, () => phase(e) === 'active');
    for (let i = 0; i < 20; i++) step(e, 2000);
    expect(gravityOf(e)).toBe(GRAVITY * leap.gravity!);
    for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
    expect(gravityOf(e)).toBe(GRAVITY);
    until(e, 2000, () => e.y === GROUND_Y);
  });

  test('起跳那一刻開始往外跑就躲得開；站著會被壓到', () => {
    for (let gap = 300; gap <= leap.range; gap += 20) {
      expect({ gap, hit: struck(gap, 1) }).toEqual({ gap, hit: false });
      if (gap <= leap.px) expect({ gap, hit: struck(gap, 1, 0) }).toEqual({ gap, hit: true });
    }
  });

  test('預備中被打破霸體就取消，硬直比雜兵久', () => {
    const e = crouch(2000);
    for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
    expect(e).toMatchObject({ state: EnemyState.Hurt, ticks: ticks(1500) });
  });

  test('判定框的寬不超過 560', () => {
    for (const { w } of Object.values(hitboxes.enemies.slime_king)) expect(w).toBeLessThanOrEqual(560);
  });
});

test('頭目破甲時的硬直不超過破甲時間', () => {
  for (const f of Object.values(FOREST)) if (f.boss) expect(f.breakStaggerMs).toBeLessThanOrEqual(f.breakMs);
});

test('頭目都有霸體，段數互不重複', () => {
  const hits = Object.values(FOREST).filter((f) => f.boss).map((f) => f.armorHits);
  expect(hits).toContain(14);
  expect(hits.length).toBeGreaterThan(0);
  expect(Math.min(...hits)).toBeGreaterThan(0);
  expect(new Set(hits).size).toBe(hits.length);
});

test('長衝刺的刨地聲在刨下去的那一格出現時給一次', () => {
  const e = newEnemy('rabbit_chief', 1000, DEATH_TICKS, undefined, chargeMeta as unknown as ArtGroup, dizzyMeta as unknown as ArtGroup);
  e.cool.fill(0);
  until(e, 400, () => e.state === EnemyState.Attack);
  const log: { t: number; file: string }[] = [];
  for (let t = 1; phase(e) === 'startup' && t < 1000; t++) {
    const { sfx } = step(e, 400, true);
    if (sfx === 'rabbit_chief_paw') log.push({ t, file: forestFrame(e)!.file });
  }
  expect(log).toEqual([{ t: ticks(FOREST.rabbit_chief.attacks[1].windupMs) / 2, file: 'charge_01' }]);
});

test('每一招在預備結束的那個 tick 給一次音效；長衝刺撞牆、大史萊姆落地時再給一次撞擊聲', () => {
  expect(FOREST.big_slime.attacks[0]).toMatchObject({ landSfx: 'giant_slime_body_slam' });
  for (const [kind, spec] of Object.entries(FOREST) as [ForestKind, (typeof FOREST)[ForestKind]][]) {
    for (const [i, a] of spec.attacks.entries()) {
      // 三連泰山壓頂每一跳都有音效，自己另外測
      if (a.type === 'slam') continue;
      const e = foe(kind);
      e.cool[i] = 0;
      const heroX = 1000 - (a.minRange ?? 100);
      const log: { phase?: string; sfx: string }[] = [];
      let was: string | undefined;
      until(e, heroX, () => e.state === EnemyState.Attack);
      expect(e.move?.i).toBe(i);
      for (let t = 0; e.state === EnemyState.Attack && t < 1000; t++) {
        const { sfx } = step(e, heroX, true);
        if (sfx) log.push({ phase: `${was}>${phase(e)}`, sfx });
        was = phase(e);
      }
      expect(log).toEqual([
        { phase: { spit: 'startup>recovery', burst: 'startup>slide' }[a.type as string] ?? 'startup>active', sfx: a.sfx },
        ...(a.type === 'burst' ? [{ phase: 'bubble>active', sfx: a.riseSfx }] : []),
        ...(a.type === 'charge' ? [{ phase: 'active>recovery', sfx: a.wallSfx }] : []),
        ...(a.type === 'leap' && a.landSfx ? [{ phase: 'active>recovery', sfx: a.landSfx }] : []),
      ]);
    }
  }
});

test('每一種森林怪物的每一招，預備都不短於 400 ms', () => {
  for (const { attacks } of Object.values(FOREST)) for (const a of attacks) expect(a.windupMs).toBeGreaterThanOrEqual(400);
});
