import { describe, expect, test } from 'vitest';
import kingDizzyMeta from '../../art/placeholder/enemies/slime_king/dizzy/meta.json';
import slamMeta from '../../art/placeholder/enemies/slime_king/slam/meta.json';
import { overlaps, toWorld } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import type { ArtGroup } from '../data/manifest';
import { FOREST, GROUND_Y, HERO, TICK_HZ, ticks, type ForestAttack } from '../data/tuning';
import { contact, hurtEnemy, newEnemy, tickEnemy } from './enemyLogic';
import { EnemyState, type EnemyLogic } from './enemyState';
import { attackAction, forestFrame, hurtRect, openingCool } from './forestLogic';
import { shadowOf } from './slimeKing';

const { attacks, armorHits } = FOREST.slime_king;
const slam = attacks.find((a) => a.type === 'slam') as Extract<ForestAttack, { type: 'slam' }>;
const SLAM = attacks.indexOf(slam);
const JUMPS = slam.trackMs.length;
/** 場地左右的牆，與身體中心最左、最右能到哪 */
const ARENA = [1944, 3816];
const { body } = hitboxes.enemies.slime_king;
const WALLS = [ARENA[0] - body.x, ARENA[1] - (body.x + body.w)];

/** 跑一個 tick：高度由邏輯直接指定，左右照速度移動、被場地的牆擋住 */
function step(e: EnemyLogic, heroX: number, frozen = false) {
  const out = tickEnemy(e, heroX, true, frozen);
  if (frozen) return out;
  e.x = Math.max(WALLS[0], Math.min(WALLS[1], e.x + out.vx / TICK_HZ));
  e.y = out.y ?? GROUND_Y;
  return out;
}
const phase = (e: EnemyLogic) => (e.state === EnemyState.Attack ? e.move?.phase : undefined);
function until(e: EnemyLogic, heroX: number, done: () => boolean) {
  let n = 0;
  while (!done()) {
    step(e, heroX);
    if (++n > 1000) throw new Error('等不到');
  }
  return n;
}
/** 站在 2800、可以用三連跳了：開始深蹲 */
function crouch(heroX: number) {
  const e = newEnemy('slime_king', 2800, 40);
  e.slam = slamMeta as unknown as ArtGroup;
  e.stun = kingDizzyMeta as unknown as ArtGroup;
  e.cool = e.cool.map(() => 0);
  step(e, heroX);
  expect(e.move).toMatchObject({ i: SLAM, phase: 'startup' });
  return e;
}
const heroBox = (x: number) => toWorld(hitboxes.hurtbox, x, GROUND_Y, 1);
const touching = (e: EnemyLogic, x: number) => {
  const rect = hurtRect(e);
  return !!contact(e) && rect !== null && overlaps(heroBox(x), toWorld(rect, e.x, e.y, e.facing));
};

describe('三連泰山壓頂', () => {
  test('深蹲之後連跳三次，每一段的時間照數值；第三跳落地停得最久', () => {
    const e = crouch(2300);
    const log: [string, number][] = [];
    for (let t = 0; e.state === EnemyState.Attack && t < 2000; t++) {
      if (log.at(-1)?.[0] !== phase(e)) log.push([phase(e)!, 0]);
      log.at(-1)![1]++;
      step(e, 2300);
    }
    const jump = (n: number) => [
      ['rise', ticks(slam.riseMs)],
      ['track', ticks(slam.trackMs[n])],
      ['lock', ticks(slam.lockMs)],
      ['fall', ticks(slam.fallMs)],
      ['land', ticks(n < JUMPS - 1 ? slam.landMs : slam.recoverMs)],
    ];
    expect(JUMPS).toBe(3);
    expect(log).toEqual([['startup', ticks(slam.windupMs)], ...jump(0), ...jump(1), ...jump(2)]);
  });

  test('影子跟著主角，最快 speed，不超出場地', () => {
    const e = crouch(3500);
    e.x = 3500;
    until(e, 3500, () => phase(e) === 'track');
    let was = e.x;
    for (; phase(e) === 'track'; step(e, 1974)) {
      expect(Math.abs(e.x - was)).toBeLessThanOrEqual(slam.speed / TICK_HZ + 1e-6);
      expect(shadowOf(e)).toEqual({ x: e.x, locked: false });
      was = e.x;
    }
    expect(e.x).toBeCloseTo(3500 - (slam.speed * slam.trackMs[0]) / 1000, -1.5);
    until(e, 1974, () => e.move?.n === 1 && phase(e) === 'lock');
    expect(e.x).toBe(WALLS[0]);
  });

  test('影子固定後主角移動：落點不變', () => {
    const e = crouch(2500);
    until(e, 2500, () => phase(e) === 'lock');
    const { x } = e;
    expect(x).toBeCloseTo(2500, 0);
    until(e, 3500, () => {
      expect(shadowOf(e)).toEqual({ x, locked: true });
      return phase(e) === 'fall';
    });
    until(e, 3500, () => phase(e) === 'land');
    expect(e).toMatchObject({ x, y: GROUND_Y });
    expect(shadowOf(e)).toBeNull();
  });

  test('影子固定後開始跑：從正中央往左右、從牆角都跑得掉；站著會被壓到', () => {
    const struck = (from: number, dir: number) => {
      const e = crouch(from);
      until(e, from, () => e.move?.n === 1 && phase(e) === 'lock');
      let x = from;
      for (; phase(e) !== 'land'; step(e, x)) {
        if (touching(e, x)) return true;
        x += (dir * HERO.runSpeed) / TICK_HZ;
      }
      return false;
    };
    const center = 2800;
    const corners = [ARENA[0] + 30, ARENA[1] - 30];
    expect([struck(center, -1), struck(center, 1), struck(corners[0], 1), struck(corners[1], -1)]).toEqual([false, false, false, false]);
    expect([struck(center, 0), struck(corners[0], 0), struck(corners[1], 0)]).toEqual([true, true, true]);
  });

  test('在畫面外時打不到、也不造成傷害；墜落才算攻擊，落地停頓打得到、碰到不受傷', () => {
    const e = crouch(2800);
    until(e, 2800, () => phase(e) === 'track');
    for (; phase(e) !== 'fall'; step(e, 2800)) {
      expect(hurtRect(e)).toBeNull();
      expect(contact(e)).toBeNull();
    }
    expect(contact(e)).toEqual({ damage: slam.damage, attack: true });
    until(e, 2800, () => phase(e) === 'land');
    expect(contact(e)).toBeNull();
    expect(hurtRect(e)).not.toBeNull();
  });

  test('每一跳各自最多打中主角一次', () => {
    const e = crouch(2800);
    let hits = 0;
    for (; e.state === EnemyState.Attack; step(e, 2800)) {
      if (!touching(e, 2800) || !contact(e)!.attack) continue;
      e.swingHit = true;
      hits++;
    }
    expect(hits).toBe(JUMPS);
  });

  test('深蹲、前兩跳落地停頓時打破霸體 → 不再跳', () => {
    for (const at of [undefined, 0, 1]) {
      const e = crouch(2800);
      if (at !== undefined) until(e, 2800, () => e.move?.n === at && phase(e) === 'land');
      for (let i = 0; i < armorHits; i++) hurtEnemy(e, 0);
      expect(e.state).toBe(EnemyState.Hurt);
      for (let t = 0; t < ticks(FOREST.slime_king.breakMs); t++) {
        step(e, 2800);
        expect(e.state).not.toBe(EnemyState.Attack);
        expect(e.y).toBe(GROUND_Y);
      }
    }
  });

  test('必殺技靜止中，計時與影子都停', () => {
    const e = crouch(2300);
    until(e, 2300, () => phase(e) === 'track');
    for (let i = 0; i < 5; i++) step(e, 2300);
    const was = { x: e.x, move: { ...e.move } };
    for (let i = 0; i < 90; i++) step(e, 2300, true);
    expect(e).toMatchObject(was);
  });

  test('開戰滿 firstMs 才會用，之後兩次的開始至少隔 everyMs', () => {
    expect(slam).toMatchObject({ firstMs: 20_000, everyMs: 20_000 });
    const e = newEnemy('slime_king', 2800, 40);
    // 開戰之前等多久都不算
    for (let t = 0; t < 3000; t++) tickEnemy(e, 2800, false);
    e.cool = openingCool('slime_king');
    const starts: number[] = [];
    for (let t = 1; starts.length < 3 && t < 10_000; t++) {
      const was = e.move;
      step(e, 2300);
      if (e.move !== was && e.move?.i === SLAM && e.move.phase === 'startup') starts.push(t);
    }
    expect(starts[0]).toBeGreaterThanOrEqual(ticks(20_000));
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(ticks(20_000));
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(ticks(20_000));
  });

  test('每次起跳與落地各給一次音效，落地時震動', () => {
    const e = crouch(2300);
    const log: string[] = [];
    while (e.state === EnemyState.Attack) {
      const out = step(e, 2300);
      if (out.sfx) log.push(`${phase(e)} ${out.sfx}${out.wall ? ' 震動' : ''}`);
    }
    expect(log).toEqual(Array(JUMPS).fill(['rise slime_king_jump', 'land large_monster_impact 震動']).flat());
  });

  test('揚塵：每次落地的那個 tick 一次，就在牠腳下', () => {
    const e = crouch(2300);
    const log: string[] = [];
    while (e.state === EnemyState.Attack) {
      const { dust } = step(e, 2300);
      if (dust) log.push(`${phase(e)} ${dust.width} ${dust.x === e.x} ${dust.y === e.floor}`);
    }
    expect(log).toEqual(Array(JUMPS).fill('land 620 true true'));
  });

  test('顯示的圖：深蹲 → 拉長 → 墜落 → 砸扁，第三跳之後換成暈眩', () => {
    const e = crouch(2300);
    const seen: string[] = [];
    for (; e.state === EnemyState.Attack; step(e, 2300)) {
      const f = `${attackAction(e)}/${forestFrame(e)!.file}`;
      if (seen.at(-1) !== f) seen.push(f);
    }
    const jump = ['slam/slam_01', 'slam/slam_02', 'slam/slam_03'];
    expect(seen).toEqual(['slam/slam_00', ...jump, ...jump, ...jump, 'dizzy/dizzy_00']);
  });
});
