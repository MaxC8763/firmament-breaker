// 森林怪物的決策：一彈一彈地前進，出招分成預備、攻擊、收招三段。受擊、霸體、死亡和其他雜兵共用 enemyLogic；不 import phaser，數值從 tuning 來
import { lob, type Projectile } from '../combat/projectile';
import hitboxes from '../data/hitboxes.json';
import type { ArtFrame, ArtGroup } from '../data/manifest';
import { FOREST, GRAVITY, GROUND_Y, TICK_HZ, ticks, type ForestAttack, type ForestKind } from '../data/tuning';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyLogic';
import { launchSpeed } from './heroLogic';
import { offscreen, slamDazed, slamJump, tickSlam } from './slimeKing';

/**
 * 正在出的招：i＝數值裡的第幾招，t＝這一段經過幾個 tick，vx＝攻擊期間的水平速度，x＝上一個 tick 的位置（長衝刺與融化滑行看有沒有撞牆），
 * to＝融化滑行的目的地。slide、bubble 只有融化突襲有：一灘滑行、停下冒泡。rise 到 land 只有泰山壓頂有，n＝第幾跳（0 起算）
 */
export interface ForestMove {
  i: number;
  phase: 'startup' | 'slide' | 'bubble' | 'active' | 'recovery' | 'rise' | 'track' | 'lock' | 'fall' | 'land';
  t: number;
  vx: number;
  x?: number;
  to?: number;
  n?: number;
  /** 礦坑蜘蛛跳下平台：水平速度 */
  leap?: number;
}

export const isForest = (kind: string): kind is ForestKind => Object.hasOwn(FOREST, kind);
const specOf = (e: EnemyLogic) => FOREST[e.kind as ForestKind];
/** 開戰時每一招還要等幾個 tick */
export const openingCool = (kind: ForestKind) => FOREST[kind].attacks.map((a) => ticks(a.firstMs ?? 0));
/** 離地：只看高度。物理的 blocked 在靜止那段時間會被清掉，不能拿來判斷 */
export const airborne = (e: EnemyLogic) => e.y < e.floor - 0.5;

/** 一下小跳分三段：壓扁、離地、落地緩衝，各占多少；只有離地那段往前 */
const HOP = { squat: 0.2, air: 0.6 };

/** 一下小跳幾個 tick */
const hopTicks = ({ px, speed }: { px: number; speed: number }) => Math.round((px / speed) * TICK_HZ);

/** 小跳進行到哪：離地那段的進度（0～1），不在離地那段是 null */
function hopAir(t: number, n: number): number | null {
  const u = (t / n - HOP.squat) / HOP.air;
  return u >= 0 && u < 1 ? u : null;
}

/**
 * 小跳的畫面：圖往上移 lift px（身體的判定框留在地面）、顯示移動動作的第幾格（壓扁、彈起、騰空、落地）；沒在跳是 null
 */
export function hopView(e: EnemyLogic): { lift: number; frame: number } | null {
  if (!isForest(e.kind) || e.state !== EnemyState.Walk) return null;
  const { hop } = specOf(e);
  const u = hopAir(e.hopT - 1, hopTicks(hop));
  if (u === null) return { lift: 0, frame: e.hopT - 1 < hopTicks(hop) * HOP.squat ? 0 : 3 };
  return { lift: hop.height * 4 * u * (1 - u), frame: u < 0.5 ? 1 : 2 };
}

/** 能自由行動的一個 tick：這一下跳完才重新看主角在哪，可以出招就出招 */
export function tickForest(e: EnemyLogic, dx: number, mayAttack: boolean): EnemyOutput {
  // 空中被打斷，硬直結束了還沒落地
  if (airborne(e)) return { vx: 0 };
  // 被破甲之後還沒回神
  if (e.wake > 0) {
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  const { chaseRange, stopRange = 0, hop, attacks } = specOf(e);
  const n = hopTicks(hop);
  if (e.state !== EnemyState.Walk || e.hopT >= n) {
    e.hopT = 0;
    if (dx) e.facing = dx > 0 ? 1 : -1;
    const i = mayAttack ? attacks.findIndex((a, k) => e.cool[k] === 0 && Math.abs(dx) <= a.range && Math.abs(dx) >= (a.minRange ?? 0)) : -1;
    if (i >= 0) {
      e.state = EnemyState.Attack;
      e.move = { i, phase: 'startup', t: 0, vx: 0 };
      e.cool[i] = ticks(attacks[i].everyMs);
      return { vx: 0 };
    }
    e.state = Math.abs(dx) > stopRange && Math.abs(dx) <= chaseRange ? EnemyState.Walk : EnemyState.Idle;
    // 站在平台上的：這一下會跳出邊緣就停下來等
    const next = e.x + e.facing * hop.px;
    if (e.roam && (next < e.roam.left || next > e.roam.right)) e.state = EnemyState.Idle;
    if (e.state === EnemyState.Idle) return { vx: 0 };
  }
  const air = hopAir(e.hopT++, n);
  // 往前的 tick 數是整數：用實際的格數分攤，一下剛好前進 px
  return { vx: air === null ? 0 : (e.facing * hop.px * TICK_HZ) / airTicks(n) };
}

const airTicks = (n: number) => Array.from({ length: n }, (_, t) => hopAir(t, n)).filter((u) => u !== null).length;

/** 現在受多大的重力：飛撲在空中時照那一招的，其他都是一般重力 */
export function gravityOf(e: EnemyLogic): number {
  const a = current(e);
  return a?.type === 'leap' && e.move!.phase === 'active' ? leapGravity(a) : GRAVITY;
}
const leapGravity = (a: { gravity?: number }) => GRAVITY * (a.gravity ?? 1);

/** 跳到 height 高、落回原本高度，要幾個 tick（和物理同樣的順序：先加重力再移動） */
export function flightTicks(height: number, gravity: number = GRAVITY): number {
  let v = -launchSpeed(height, gravity);
  let n = 0;
  for (let y = 0; n === 0 || y < -0.5; n++) {
    v += gravity / TICK_HZ;
    y += v / TICK_HZ;
  }
  return n;
}

/** 攻擊那一段幾個 tick */
const activeTicks = (a: ForestAttack) => (a.type === 'leap' ? flightTicks(a.height, leapGravity(a)) : a.type === 'dash' ? ticks(a.ms) : a.type === 'burst' ? ticks(a.riseMs) : 0);

/** 正在出的招；沒在出招是 undefined */
const current = (e: EnemyLogic) => (e.state === EnemyState.Attack && e.move && isForest(e.kind) ? specOf(e).attacks[e.move.i] : undefined);

/** 出招播哪個動作：長衝刺另有一組，撞牆坐倒之後再換成倒地的那一組；融化突襲借用長衝刺的刨地，之後是自己的一組 */
export function attackAction(e: EnemyLogic) {
  const type = current(e)?.type;
  if (type === 'burst') return e.move!.phase === 'startup' ? 'charge' : 'burst';
  if (kingDazed(e) && e.move!.t >= SPLAT_TICKS) return 'dizzy';
  if (type === 'slam') return 'slam';
  return type !== 'charge' ? 'attack' : dizzyStep(e)?.stun ? 'dizzy' : 'charge';
}

/** 史萊姆王落地後暈住：飛撲、最後一次泰山壓頂。先顯示砸扁的那一張 SPLAT_TICKS，再換成暈眩 */
const kingDazed = (e: EnemyLogic) => {
  const a = current(e);
  return a?.type === 'leap' ? !!a.dazed && e.move!.phase === 'recovery' : slamDazed(e);
};
const SPLAT_TICKS = 15;

/** 融化成一灘（滑行與冒泡）：不傷人，也打不到 */
const puddle = (e: EnemyLogic) => e.move?.phase === 'slide' || e.move?.phase === 'bubble';

/** 出招中碰到也不受傷：長衝刺撞牆或史萊姆王落地暈住、融化成一灘、竄出之後重新成形、泰山壓頂除了深蹲與落下以外 */
export const harmless = (e: EnemyLogic) =>
  dizzy(e) || kingDazed(e) || (current(e)?.type === 'slam' && !['startup', 'fall'].includes(e.move!.phase)) ||
  (current(e)?.type === 'burst' && (puddle(e) || e.move!.phase === 'recovery'));

/** 長衝刺撞牆後暈住 */
const dizzy = (e: EnemyLogic) => current(e)?.type === 'charge' && e.move!.phase === 'recovery';

/** 坐倒之後照順序顯示倒地動作的第幾張：倒下 → 趴倒兩張 → 甩頭兩張來回兩次 → 起身 */
const STUN_ORDER = [0, 1, 2, 3, 4, 3, 4, 5];
/** 趴倒的那兩張：頭上轉星星 */
const STUN_DOWN = [1, 2];

/**
 * 撞牆暈住時演到哪：長衝刺的收招格接著倒地的格，照 hold 的比例分掉整段 recoverMs。
 * t＝這一張已經過了幾個 tick，sat＝坐倒的那一張（收招的最後一格），down＝趴在地上。沒在暈是 null
 */
function dizzyStep(e: EnemyLogic): { frame: ArtFrame; t: number; sat: boolean; down: boolean; stun: boolean } | null {
  if (!dizzy(e)) return null;
  const hit = (e.charge?.frames ?? []).filter((f) => f.phase === 'recovery');
  const steps = [
    ...hit.map((frame, i) => ({ frame, sat: i === hit.length - 1, down: false, stun: false })),
    ...STUN_ORDER.flatMap((i) => (e.stun?.frames?.[i] ? { frame: e.stun.frames[i], sat: false, down: STUN_DOWN.includes(i), stun: true } : [])),
  ];
  const total = steps.reduce((n, s) => n + s.frame.hold, 0);
  const at = (hold: number) => Math.ceil((ticks(current(e)!.recoverMs) * hold) / total);
  let hold = 0;
  for (const s of steps) {
    const from = at(hold);
    hold += s.frame.hold;
    if (e.move!.t < at(hold)) return { ...s, t: e.move!.t - from };
  }
  return null;
}

/** 趴在地上時，頭上的星星轉了幾個 tick；其他時候是 null */
export const starTicks = (e: EnemyLogic): number | null => (dizzyStep(e)?.down ? e.move!.t : null);

/** 坐倒時往回彈的進度（0～1）；沒在彈是 null */
function bounceU(e: EnemyLogic): number | null {
  const a = current(e);
  const step = dizzyStep(e);
  if (a?.type !== 'charge' || !step?.sat) return null;
  const u = step.t / ticks(a.bounce.ms);
  return u < 1 ? u : null;
}

/** 坐倒時往回彈，圖離地多高；判定框留在地面 */
export function bounceLift(e: EnemyLogic): number {
  const a = current(e);
  const u = bounceU(e);
  return a?.type === 'charge' && u !== null ? a.bounce.height * 4 * u * (1 - u) : 0;
}

/** 被打的範圍，也是碰到主角的範圍：長衝刺時身體壓低，跳得過去；融化突襲竄出時又高又直。打不到的時候（融化成一灘、跳到畫面外）是 null */
export function hurtRect(e: EnemyLogic) {
  const type = current(e)?.type;
  if ((type === 'burst' && puddle(e)) || offscreen(e)) return null;
  if (type === 'slam' && e.move!.phase === 'fall') return hitboxes.enemies.slime_king.slam;
  if (e.state === EnemyState.Attack && e.move?.phase === 'active') {
    if (type === 'charge') return hitboxes.enemies.rabbit_chief.charge;
    if (type === 'burst') return hitboxes.enemies.void_rabbit.burst;
  }
  return hitboxes.enemies[e.kind].hurtbox;
}

/** 滑向還差 rest px 的目的地：最後一個 tick 剛好停在上面 */
export const slideSpeed = (rest: number, speed: number) => Math.sign(rest) * Math.min(speed, Math.abs(rest) * TICK_HZ);

/** 塌下的那一張顯示幾個 tick，之後都是一灘 */
const COLLAPSE_TICKS = 8;

/** 出招中的一個 tick。攻擊的方向在預備結束那一刻決定，之後不追蹤 */
export function forestAttacking(e: EnemyLogic, dx: number): EnemyOutput {
  const m = e.move!;
  const { attacks, gapMs = 0 } = specOf(e);
  const a = attacks[m.i];
  const shown = forestFrame(e);
  m.t++;
  const finish = () => {
    e.state = EnemyState.Idle;
    e.move = null;
    e.cool = e.cool.map((t) => Math.max(t, ticks(gapMs)));
  };
  if (a.type === 'slam' && m.phase !== 'startup') {
    const out = tickSlam(e, a, dx);
    if (out) return out;
    finish();
    return { vx: 0 };
  }
  const enter = (phase: ForestMove['phase'], vx: number) => {
    m.phase = phase;
    m.t = 0;
    m.vx = vx;
  };
  if (m.phase === 'startup' && m.t >= ticks(a.windupMs)) {
    if (dx) e.facing = dx > 0 ? 1 : -1;
    // 吐球只是動作，傷害在球上：吐完直接收招
    if (a.type === 'spit') {
      enter('recovery', 0);
      return { vx: 0, shoot: true, sfx: a.sfx };
    }
    e.swingHit = false;
    if (a.type === 'slam') return slamJump(e, a, 0);
    if (a.type === 'charge') {
      enter('active', e.facing * a.speed);
      m.x = undefined;
      return { vx: m.vx, sfx: a.sfx };
    }
    if (a.type === 'burst') {
      m.to = e.x + dx;
      m.x = undefined;
      enter('slide', 0);
      return { vx: slideSpeed(m.to - e.x, a.speed), sfx: a.sfx };
    }
    const px = a.type === 'leap' && a.aim ? Math.min(Math.abs(dx), a.px) : a.px;
    enter('active', (e.facing * px * TICK_HZ) / activeTicks(a));
    return a.type === 'leap' ? { vx: m.vx, vy: -launchSpeed(a.height, leapGravity(a)), sfx: a.sfx } : { vx: m.vx, sfx: a.sfx };
  }
  // 刨地：聲音跟著刨下去的那一格
  if ((a.type === 'charge' || a.type === 'burst') && m.phase === 'startup' && forestFrame(e) !== shown) return { vx: 0, sfx: a.pawSfx };
  if (a.type === 'burst' && m.phase === 'slide') {
    // 到了，或被牆擋住
    const rest = m.to! - e.x;
    if (Math.abs(rest) < 0.5 || (m.x !== undefined && Math.abs(e.x - m.x) < 0.5)) enter('bubble', 0);
    m.x = e.x;
    return { vx: m.phase === 'slide' ? slideSpeed(rest, a.speed) : 0 };
  }
  if (a.type === 'burst' && m.phase === 'bubble') {
    if (m.t < ticks(a.bubbleMs)) return { vx: 0 };
    enter('active', 0);
    return { vx: 0, sfx: a.riseSfx };
  }
  // 長衝刺：一個 tick 走不到一半的路就是撞牆了
  const hitWall = m.x !== undefined && Math.abs(e.x - m.x) < Math.abs(m.vx) / TICK_HZ / 2;
  m.x = e.x;
  if (m.phase === 'active' && (a.type === 'leap' ? !airborne(e) : a.type === 'charge' ? hitWall : m.t >= activeTicks(a))) {
    enter('recovery', 0);
    if (a.type === 'charge') return { vx: 0, wall: true, sfx: a.wallSfx };
    if (a.type === 'leap') return { vx: 0, sfx: a.landSfx };
  } else if (m.phase === 'recovery' && m.t >= ticks(a.recoverMs)) finish();
  if (a.type === 'charge' && bounceU(e) !== null) return { vx: (-e.facing * a.bounce.px * TICK_HZ) / ticks(a.bounce.ms) };
  return { vx: m.vx };
}

/** 吐球的那個 tick 生成的球：瞄準主角當下水平位置的地面，之後不追蹤；站在平台上的從平台的高度吐 */
export function spitBall(e: EnemyLogic, heroX: number): Projectile {
  const a = specOf(e).attacks.find((x) => x.type === 'spit')!;
  const x = e.x + e.facing * a.muzzleX;
  const y = e.floor - a.muzzleY;
  const { y: top, h } = hitboxes.enemies.poison_slime.bullet;
  const dx = e.facing * Math.max(a.minPx, e.facing * (heroX - x));
  return { x, y, damage: a.damage, ...lob(dx, GROUND_Y - y - (top + h), a.peak, ticks(a.flyMs)) };
}

/** 攻擊期間碰到主角的傷害；不在攻擊期間是 null */
export const forestHit = (e: EnemyLogic): number | null =>
  e.state === EnemyState.Attack && (e.move?.phase === 'active' || e.move?.phase === 'fall') ? specOf(e).attacks[e.move.i].damage : null;

/** 出招顯示哪一格：這一段的時間由數值決定，照 hold 的比例分給標了同一段的格；衝刺的長度不一定，兩格輪流 */
export function forestFrame(e: EnemyLogic): ArtFrame | undefined {
  const m = e.move!;
  const a = specOf(e).attacks[m.i];
  if (dizzy(e)) return dizzyStep(e)?.frame;
  if (a.type === 'burst' && puddle(e)) return e.burst?.frames?.[m.phase === 'bubble' ? 2 : m.t < COLLAPSE_TICKS ? 0 : 1];
  if (attackAction(e) === 'dizzy') return e.stun?.frames?.[0];
  if (a.type === 'slam') return e.slam?.frames?.[{ startup: 0, fall: 2, land: 3 }[m.phase as string] ?? 1];
  const g = { attack: e.attack, charge: e.charge, burst: e.burst }[attackAction(e) as 'attack' | 'charge' | 'burst'];
  const length = { startup: ticks(a.windupMs), active: activeTicks(a), recovery: ticks(a.recoverMs) }[m.phase as 'startup' | 'active' | 'recovery'];
  if (a.type === 'charge' && m.phase === 'active') {
    const frames = (g?.frames ?? []).filter((f) => f.phase === m.phase);
    return frames[Math.floor(m.t / 6) % frames.length];
  }
  return frameIn(g, m.phase, m.t / length);
}

/** 標了這一段的格，照 hold 的比例走到 u（0～1）時是哪一格 */
export function frameIn(g: ArtGroup | undefined, phase: string, u: number): ArtFrame | undefined {
  const frames = (g?.frames ?? []).filter((f) => f.phase === phase);
  let left = u * frames.reduce((n, f) => n + f.hold, 0);
  return frames.find((f) => (left -= f.hold) < 0) ?? frames.at(-1);
}
