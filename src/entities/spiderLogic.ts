// 礦坑蜘蛛的決策：在自己站的那塊地面上走，靠近了往前跳起來咬，隔著一段距離就吐黏網。受擊、死亡、掉落和其他雜兵共用 enemyLogic；不 import phaser，數值從 tuning 來
import { dropSpot, leapSpot, roamOn } from '../combat/hazards';
import { lob, type Projectile } from '../combat/projectile';
import { toWorld, type Box } from '../combat/hitbox';
import { footingAt } from '../combat/terrain';
import hitboxes from '../data/hitboxes.json';
import type { Platform } from '../data/maps';
import type { SafeSpot } from '../data/mine';
import { ENEMIES, GRAVITY, TICK_HZ, ticks, WEB } from '../data/tuning';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyLogic';
import { airborne, flightTicks, frameIn, slideSpeed } from './forestLogic';
import { launchSpeed } from './heroLogic';

const SPIDER = ENEMIES.mine_spider;
const { body, bullet } = hitboxes.enemies.mine_spider;
const [BITE, SPIT, LEAP] = [0, 1, 2];

/** 每個 tick 看一次周遭：主角腳底多高、有沒有被纏住、自己是不是踩在岩石上、從左邊或右邊走下去會落在哪個高度（不能下去是 null） */
export interface Sense {
  heroY: number;
  /** 主角被蛛網纏住 */
  heroCaught: boolean;
  onRock: boolean;
  drop: (dir: 1 | -1) => number | null;
  /** 從腳底中心在 x 的地方這樣跳出去會落在哪個高度 */
  leap: (x: number, vx: number, vy: number) => number | null;
}

export const isSpider = (e: EnemyLogic) => e.kind === 'mine_spider';

/** 礦山裡：在 (x, y) 的蜘蛛走得到哪、看得到什麼。每個 tick 決策之前呼叫 */
export function lookAround(e: EnemyLogic, { x, y }: { x: number; y: number }, hero: { y: number; caught: boolean }, cave: { solids: Box[]; platforms: Platform[]; crystals: Box[]; safe: SafeSpot[] }): void {
  const on = footingAt(toWorld(body, x, y, 1), cave.solids, cave.platforms);
  e.roam = on && roamOn(on, x, body, cave.crystals, cave.safe);
  e.sense = { heroY: hero.y, heroCaught: hero.caught, onRock: on !== null && !cave.platforms.includes(on), drop: (dir) => on && dropSpot(on, dir, body, cave), leap: (x, vx, vy) => leapSpot(x, y, vx, vy, body, cave) };
}

/** 被纏住時，速度與跳躍都變小 */
const slowed = (e: EnemyLogic, v: number) => (e.webbed ? v * WEB.slow : v);

const walk = (e: EnemyLogic, dir: number, vx: number): EnemyOutput => {
  e.state = EnemyState.Walk;
  e.facing = dir > 0 ? 1 : -1;
  return { vx };
};
const wait = (e: EnemyLogic): EnemyOutput => {
  e.state = EnemyState.Idle;
  return { vx: 0 };
};

/** 往 dir 還走得了多遠 */
const room = (e: EnemyLogic, dir: number) => (e.roam ? Math.max(0, dir > 0 ? e.roam.right - e.x : e.x - e.roam.left) : Infinity);

/** 從哪一邊下去：照順序看兩邊，第一個落點合用的；都不行是 undefined */
const wayDown = (e: EnemyLogic, first: number, ok: (y: number) => boolean) =>
  ([first, -first] as (1 | -1)[]).find((dir) => {
    const y = e.sense!.drop(dir);
    return y !== null && ok(y);
  });

/** 跳過空隙到底下的平台：走到邊緣，預備一下跳出去。沒有合用的落點是 null */
function leapDown(e: EnemyLogic, first: number, speed: number, ok: (y: number) => boolean): EnemyOutput | null {
  const vy = -launchSpeed(slowed(e, SPIDER.bite.height), GRAVITY);
  for (const dir of [first, -first]) {
    const edge = dir > 0 ? e.roam!.right : e.roam!.left;
    const leap = SPIDER.leaps.map((v) => dir * slowed(e, v)).find((vx) => {
      const y = e.sense!.leap(edge, vx, vy);
      return y !== null && y > e.y + 1 && ok(y);
    });
    if (leap === undefined) continue;
    const rest = edge - e.x;
    if (Math.abs(rest) >= 0.5) return walk(e, rest, slideSpeed(rest, speed));
    e.facing = dir > 0 ? 1 : -1;
    e.state = EnemyState.Attack;
    e.move = { i: LEAP, phase: 'startup', t: 0, vx: 0, leap };
    return { vx: 0 };
  }
  return null;
}

/** 能自由行動的一個 tick */
export function tickSpider(e: EnemyLogic, dx: number, mayAttack: boolean): EnemyOutput {
  if (airborne(e)) return wait(e);
  e.falling = false;
  const { sense, roam } = e;
  const dir = dx < 0 ? -1 : 1;
  // 從柱子生在平台上的：先下到地面
  if (e.descend && sense && roam) {
    if (sense.onRock) e.descend = false;
    else {
      const down = wayDown(e, e.x - roam.left < roam.right - e.x ? -1 : 1, () => true);
      if (down) return walk(e, down, down * slowed(e, SPIDER.speed));
    }
  }
  const dy = sense ? Math.abs(sense.heroY - e.y) : 0;
  const far = Math.abs(dx);
  // 主角被纏住：趕過去咬，不噴網；主角在底下，就挑一邊安全的下去，不會下到比主角低的地方
  const seen = far <= SPIDER.sight.x && dy <= SPIDER.sight.y + 0.5;
  const rush = seen && !!sense?.heroCaught;
  const speed = slowed(e, rush ? SPIDER.rushSpeed : SPIDER.speed);
  if (rush && sense!.heroY > e.y + 1) {
    const ok = (y: number) => y <= sense!.heroY + 1;
    const down = wayDown(e, dir, ok);
    if (down) return walk(e, down, down * speed);
    const leap = mayAttack && roam && leapDown(e, dir, speed, ok);
    if (leap) return leap;
  }
  // 半個身體在外面，或被打進不能待的地方：先走回來
  if (roam && (e.x < roam.left - 0.5 || e.x > roam.right + 0.5)) {
    const rest = (e.x < roam.left ? roam.left : roam.right) - e.x;
    return walk(e, rest, slideSpeed(rest, slowed(e, SPIDER.speed)));
  }
  if (!seen) return wait(e);
  const i = far > SPIDER.bite.range ? (rush || e.webbed ? null : SPIT) : dy <= SPIDER.bite.reachY ? BITE : null;
  if (mayAttack && i !== null && e.cool[i] === 0) {
    e.facing = dir;
    e.state = EnemyState.Attack;
    e.move = { i, phase: 'startup', t: 0, vx: 0 };
    e.cool[i] = ticks((i === BITE ? SPIDER.bite : SPIDER.spit).everyMs);
    return { vx: 0 };
  }
  e.facing = dir;
  const rest = Math.min(room(e, dir), far - SPIDER.stopRange);
  return rest < 0.5 ? wait(e) : walk(e, dir, slideSpeed(dir * rest, speed));
}

/** 出招中的一個 tick。跳的方向在預備結束那一刻決定，落點不會超出走得到的範圍 */
export function spiderAttacking(e: EnemyLogic, dx: number): EnemyOutput {
  const m = e.move!;
  const { sfx } = SPIDER.bite;
  const [px, height] = [slowed(e, SPIDER.bite.px), slowed(e, SPIDER.bite.height)];
  const { windupMs, recoverMs } = m.i === SPIT ? SPIDER.spit : SPIDER.bite;
  m.t++;
  const enter = (phase: typeof m.phase, vx: number) => Object.assign(m, { phase, vx, t: 0 });
  if (m.phase === 'startup' && m.t >= ticks(windupMs)) {
    if (dx && m.i !== LEAP) e.facing = dx > 0 ? 1 : -1;
    if (m.i === SPIT) {
      enter('recovery', 0);
      return { vx: 0, shoot: true, sfx: SPIDER.spit.sfx };
    }
    e.swingHit = false;
    enter('active', m.leap ?? (e.facing * Math.min(px, room(e, e.facing)) * TICK_HZ) / flightTicks(height));
    return { vx: m.vx, vy: -launchSpeed(height, GRAVITY), sfx };
  }
  if (m.phase === 'active' && !airborne(e)) enter('recovery', 0);
  else if (m.phase === 'recovery' && m.t >= ticks(recoverMs)) {
    e.move = null;
    return wait(e);
  }
  return { vx: m.vx };
}

/** 吐出來的黏網：瞄準主角這一刻的腳底，主角站得比較高時弧度跟著變高 */
export function webBall(e: EnemyLogic, hero: { x: number; y: number }): Projectile {
  const { muzzleX, muzzleY, peak, flyMs } = SPIDER.spit;
  const x = e.x + e.facing * muzzleX;
  const y = e.y - muzzleY;
  const drop = hero.y - (bullet.y + bullet.h) - y;
  return { x, y, damage: 0, ...lob(hero.x - x, drop, Math.max(peak, 60 - drop), ticks(flyMs)) };
}

/** 跳咬在空中、從天花板掉下來時碰到主角的傷害；其他時候是 null */
export const biteHit = (e: EnemyLogic): number | null => (e.falling ? ENEMIES.abyss_spider.rain.spiderDamage : e.state === EnemyState.Attack && e.move?.phase === 'active' ? SPIDER.bite.damage : null);

/** 出招播哪個動作 */
export const spiderAction = (e: EnemyLogic) => (e.move?.i === SPIT ? 'spit' : 'attack');

/** 出招顯示哪一格 */
export function spiderFrame(e: EnemyLogic) {
  const m = e.move!;
  const { windupMs, recoverMs } = m.i === SPIT ? SPIDER.spit : SPIDER.bite;
  const length = m.phase === 'startup' ? ticks(windupMs) : m.phase === 'active' ? flightTicks(slowed(e, SPIDER.bite.height)) : ticks(recoverMs);
  return frameIn(m.i === SPIT ? e.spit : e.attack, m.phase, m.t / length);
}
