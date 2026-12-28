// 深淵巨蛛的決策與姿勢：站得很高、可以從底下走過去；出招把頭或前腳伸下來，破甲就趴倒。受擊、霸體、死亡和其他敵人共用 enemyLogic；不 import phaser，數值從 tuning 來
import type { Rect } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import { ENEMIES, ENEMY, ticks } from '../data/tuning';
import { FRONT, pullFoot, standing, turned, walkFeet, type Foot, type Point } from './abyssLegs';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyLogic';
import { slideSpeed } from './forestLogic';

const ABYSS = ENEMIES.abyss_spider;
const { bite: BITE, stomp: STOMP, rain: RAIN } = ABYSS;
const { hurtbox: BODY, head: HEAD, foot: FOOT, plunge: PLUNGE } = hitboxes.enemies.abyss_spider;
type Area = Omit<Rect, 'type'>;

/** 身體比站著時往前、往下移多少，往前傾幾度；頭的中心相對腳底中心在哪 */
export interface AbyssPose {
  x: number;
  y: number;
  tilt: number;
  head: Point;
}

/**
 * stand＝可以自由行動；back、lunge、low＝斜咬的後拉、咬下、頭停在低處；raise、slam、planted＝重踏的抬起、踩下、前腳停在地上；
 * center、climb、drum、aim、plunge、landed＝天花板落蛛的走到中央、往上爬、敲天花板、影子固定、落下、落地；down＝趴倒；rise＝站起來
 */
export type AbyssPhase = 'stand' | 'turn' | 'back' | 'lunge' | 'low' | 'raise' | 'slam' | 'planted' | 'center' | 'climb' | 'drum' | 'aim' | 'plunge' | 'landed' | 'down' | 'rise';

export interface Abyss {
  phase: AbyssPhase;
  /** 這一段經過幾個 tick */
  t: number;
  pose: AbyssPose;
  /** 這一段開始時的姿勢 */
  from: AbyssPose;
  /** 斜咬鎖定的位置（相對腳底中心，x 往前方） */
  target: Point;
  feet: Foot[];
  /** 還沒開戰 */
  asleep: boolean;
  /** 地面的高度 */
  ground: number;
  /** 腳底中心最左、最右走得到哪 */
  room: { left: number; right: number };
  /** 主角的腳底 */
  heroY: number;
  /** 場上沒有其他活著的敵人 */
  alone: boolean;
}

const REST: AbyssPose = { x: 0, y: 0, tilt: 0, head: { x: 230, y: -430 } };
const shifted = (x: number, y: number, tilt: number): AbyssPose => ({ x, y, tilt, head: { x: REST.head.x + x, y: REST.head.y + y } });
/** 後拉、抬起前半身、踩下之後、落地時蹲低、趴在地上 */
const BACK = shifted(-60, -20, -6);
const RAISED = { ...shifted(-40, -50, -16), head: { x: 200, y: -560 } };
const STOMPED = { ...shifted(40, 60, 8), head: { x: 290, y: -330 } };
const CROUCH = shifted(0, 110, 0);
const DOWN = { ...shifted(0, 325, 0), head: { x: 290, y: -92 } };

export const newAbyss = (x: number, y: number): Abyss => ({
  phase: 'stand', t: 0, pose: REST, from: REST, target: { x: 0, y: 0 },
  feet: standing(x, y, -1).map((p) => ({ ...p, step: null })),
  asleep: true, ground: y, room: { left: -Infinity, right: Infinity }, heroY: y, alone: true,
});

/** 放到 (x, y) */
export function placeAbyss(a: Abyss, x: number, y: number, facing: number): void {
  Object.assign(a, { ground: y, feet: standing(x, y, facing).map((p) => ({ ...p, step: null })) });
}

/** 每個 tick 決策之前：場地多寬、主角站在多高、場上是不是沒有別的敵人、是不是還沒開戰 */
export function watchArena(a: Abyss, { width, ...seen }: { width: number } & Pick<Abyss, 'heroY' | 'alone' | 'asleep'>): void {
  Object.assign(a, { room: { left: ABYSS.margin, right: width - ABYSS.margin }, ...seen });
}

const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const blend = (a: AbyssPose, b: AbyssPose, u: number): AbyssPose => ({
  x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), tilt: mix(a.tilt, b.tilt, u), head: { x: mix(a.head.x, b.head.x, u), y: mix(a.head.y, b.head.y, u) },
});
/** 頭伸到 target：身體跟著往前、往下壓一部分，差的靠伸長脖子 */
const reaching = ({ x, y }: Point): AbyssPose => ({ x: (x - REST.head.x) * 0.7, y: (y - REST.head.y) * 0.6, tilt: 12, head: { x, y } });

/** 每一段多長（毫秒）；沒列的是看狀況結束的 */
const LENGTH: Partial<Record<AbyssPhase, number>> = {
  turn: ABYSS.turnMs,
  back: BITE.windupMs, lunge: BITE.lungeMs, low: BITE.holdMs,
  raise: STOMP.windupMs, slam: STOMP.downMs, planted: STOMP.holdMs,
  climb: RAIN.climbMs, drum: RAIN.beats * RAIN.beatMs, aim: RAIN.aimMs, plunge: RAIN.fallMs, landed: RAIN.landMs,
  rise: ABYSS.riseMs,
};
const progress = ({ phase, t }: Abyss) => Math.min(1, t / ticks(LENGTH[phase]!));

function enter(e: EnemyLogic, phase: AbyssPhase): void {
  const a = e.abyss!;
  Object.assign(a, { phase, t: 0, from: a.pose });
  e.state = phase === 'stand' ? EnemyState.Idle : phase === 'center' ? EnemyState.Walk : EnemyState.Attack;
}

/** 一招做完：回到站著，隔一下才出下一招 */
function finish(e: EnemyLogic): EnemyOutput {
  enter(e, 'stand');
  e.cool = e.cool.map((t) => Math.max(t, ticks(ABYSS.gapMs)));
  return { vx: 0 };
}

/** 站著的一個 tick：能出招就出招，不然走到打得到主角的地方。前方的距離 ahead 是負的就是在背後 */
function stand(e: EnemyLogic, dx: number, mayAttack: boolean): EnemyOutput {
  const a = e.abyss!;
  const ahead = e.facing * dx;
  const attack = (i: number, phase: AbyssPhase, everyMs: number) => {
    e.cool[i] = ticks(everyMs);
    enter(e, phase);
    return { vx: 0 };
  };
  if (mayAttack) {
    if (e.hp <= ABYSS.hp / 2 && a.alone && e.cool[2] === 0) return attack(2, 'center', RAIN.everyMs);
    if (ahead >= STOMP.minRange && ahead <= STOMP.range && e.cool[1] === 0) return attack(1, 'raise', STOMP.everyMs);
    if (ahead >= BITE.minRange && ahead <= BITE.range && e.cool[0] === 0) return attack(0, 'back', BITE.everyMs);
  }
  const walk = (vx: number): EnemyOutput => {
    const rest = (vx > 0 ? a.room.right : a.room.left) - e.x;
    if (Math.abs(rest) < 0.5 || rest * vx < 0) {
      e.state = EnemyState.Idle;
      return { vx: 0 };
    }
    e.state = EnemyState.Walk;
    return { vx: slideSpeed(rest, ABYSS.speed) };
  };
  if (ahead <= -BITE.minRange) {
    enter(e, 'turn');
    return { vx: 0 };
  }
  if (ahead > BITE.range) return walk(e.facing * ABYSS.speed);
  // 太近：往後退到咬得到；後面退不夠，就往前走過她頭上再轉身
  if (ahead < BITE.minRange) {
    const behind = e.facing > 0 ? e.x - a.room.left : a.room.right - e.x;
    return walk((behind >= BITE.minRange - ahead ? -1 : 1) * e.facing * ABYSS.speed);
  }
  e.state = EnemyState.Idle;
  return { vx: 0 };
}

/** 沒有趴倒、沒有被打倒時的一個 tick */
export function tickAbyss(e: EnemyLogic, dx: number, mayAttack: boolean): EnemyOutput {
  const a = e.abyss!;
  if (a.asleep) {
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  // 破甲結束
  if (a.phase === 'down') enter(e, 'rise');
  if (a.phase === 'stand') {
    a.pose = blend(a.pose, REST, 0.12);
    return stand(e, dx, mayAttack);
  }
  a.t++;
  const u = a.phase === 'center' ? 0 : progress(a);
  const done = u >= 1;
  switch (a.phase) {
    case 'turn':
      if (a.t === Math.round(ticks(ABYSS.turnMs) / 2)) {
        e.facing = e.facing > 0 ? -1 : 1;
        a.feet = turned(a.feet);
      }
      a.pose = blend(a.pose, REST, 0.12);
      if (done) enter(e, 'stand');
      return { vx: 0 };
    case 'back':
      a.pose = blend(a.from, BACK, 1 - (1 - u) ** 2);
      if (a.t === ticks(BITE.lockMs)) a.target = { x: Math.min(BITE.range, Math.max(BITE.minRange, e.facing * dx)), y: Math.min(-105, a.heroY - e.y - 111) };
      if (!done) return { vx: 0 };
      e.swingHit = false;
      enter(e, 'lunge');
      return { vx: 0, sfx: BITE.sfx };
    case 'lunge':
      // 前三成的時間加速，最後停在目標上一下
      a.pose = blend(a.from, reaching(a.target), Math.min(1, (u / 0.7) ** 2));
      if (done) enter(e, 'low');
      return { vx: 0 };
    case 'low':
      return done ? finish(e) : { vx: 0 };
    case 'raise':
      a.pose = blend(a.from, RAISED, 1 - (1 - u) ** 2);
      if (!done) return { vx: 0 };
      e.swingHit = false;
      enter(e, 'slam');
      return { vx: 0 };
    case 'slam':
      a.pose = blend(a.from, STOMPED, u * u);
      if (!done) return { vx: 0 };
      enter(e, 'planted');
      return { vx: 0, wall: true, sfx: STOMP.sfx };
    case 'planted':
      return done ? finish(e) : { vx: 0 };
    case 'center': {
      a.pose = blend(a.pose, REST, 0.12);
      const rest = (a.room.left + a.room.right) / 2 - e.x;
      if (Math.abs(rest) >= 0.5) return { vx: slideSpeed(rest, RAIN.walkSpeed) };
      enter(e, 'climb');
      return { vx: 0, sfx: RAIN.climbSfx };
    }
    case 'climb':
      if (done) enter(e, 'drum');
      return { vx: 0, y: a.ground - RAIN.lift * u * u };
    case 'drum': {
      // 每敲一下震一次
      const beat = (a.t - 1) % ticks(RAIN.beatMs);
      a.pose = shifted(0, 30 * Math.max(0, 1 - beat / 10), 0);
      const hit = beat === 0 && !done;
      if (done) enter(e, 'aim');
      return { vx: 0, y: a.ground - RAIN.lift, ...(hit ? { drop: true, wall: true, sfx: RAIN.beatSfx } : {}) };
    }
    case 'aim':
      if (done) {
        e.swingHit = false;
        enter(e, 'plunge');
      }
      return { vx: 0, y: a.ground - RAIN.lift };
    case 'plunge':
      if (!done) return { vx: 0, y: a.ground - RAIN.lift * (1 - u * u) };
      enter(e, 'landed');
      return { vx: 0, y: a.ground, wall: true, sfx: STOMP.sfx };
    case 'landed':
      a.pose = blend(a.pose, CROUCH, 0.4);
      return done ? finish(e) : { vx: 0 };
    case 'rise':
      a.pose = blend(a.from, REST, u * u * (3 - 2 * u));
      return done ? finish(e) : { vx: 0 };
  }
  return { vx: 0 };
}

/** 每個 tick 最後：趴倒的姿勢與八隻腳 */
export function settleAbyss(e: EnemyLogic): void {
  const a = e.abyss!;
  const beaten = e.state === EnemyState.Dying || e.state === EnemyState.Death;
  if (beaten || e.state === EnemyState.Hurt) {
    if (a.phase !== 'down') Object.assign(a, { phase: 'down', t: 0 });
    a.t++;
    a.pose = blend(a.pose, DOWN, 0.2);
  }
  // 靠牆時腳踩在牆邊，不伸進岩石裡
  const wall = ABYSS.margin - 80;
  const goal = standing(e.x + e.facing * a.pose.x * 0.3, a.ground, e.facing).map(({ x, y }) => ({ x: Math.min(a.room.right + wall, Math.max(a.room.left - wall, x)), y }));
  // 落地的那一刻，八隻腳一起踩到地上
  if (a.phase === 'landed' && a.t === 0) a.feet = goal.map((p) => ({ ...p, step: null }));
  if (['climb', 'drum', 'aim', 'plunge'].includes(a.phase) || (a.phase === 'down' && e.y < a.ground - 1)) {
    // 懸在半空：腳跟著身體，輪流划
    goal.forEach((g, i) => pullFoot(a.feet[i], { x: e.x + (g.x - e.x) * 0.8, y: e.y - 60 + 40 * Math.sin(a.t / 5 + i * 1.9) }, 0.35));
  } else if (a.phase === 'down') {
    // 倒下時腳縮起來
    goal.forEach((g, i) => pullFoot(a.feet[i], { x: e.x + (g.x - e.x) * (e.state === EnemyState.Death ? 0.45 : 1.15), y: a.ground }, 0.15));
  } else {
    walkFeet(a.feet, goal);
    if (a.phase === 'raise') for (const i of FRONT) pullFoot(a.feet[i], { x: e.x + e.facing * (i ? 260 : 380), y: a.ground - 420 }, 0.12);
    if (a.phase === 'slam' || a.phase === 'planted') for (const i of FRONT) pullFoot(a.feet[i], { x: e.x + e.facing * (i ? 170 : 330), y: a.ground }, 0.4);
  }
}

const at = (r: Area, x: number, y: number): Area => ({ x: r.x + x, y: r.y + y, w: r.w, h: r.h });
const trunk = ({ pose }: Abyss): Area[] => [at(BODY, pose.x, pose.y), at(HEAD, pose.head.x, pose.head.y)];

/** 打得到的範圍（相對腳底中心）：身體與頭，重踏之後還有停在地上的前腳。在畫面外的天花板上打不到 */
export function abyssHurt({ abyss }: EnemyLogic): Area[] {
  const a = abyss!;
  if (a.phase === 'drum' || a.phase === 'aim') return [];
  return a.phase === 'planted' ? [...trunk(a), FOOT] : trunk(a);
}

/** 這個 tick 碰到主角會怎樣：哪些範圍、多少傷害；沒事是 null。出招伸下來的時候只有那個部位傷人，趴著、停著都不傷人 */
export function abyssHarm(e: EnemyLogic): { boxes: Area[]; damage: number; attack: boolean } | null {
  const a = e.abyss!;
  if (e.dying || e.state === EnemyState.Hurt) return null;
  const hit = (damage: number, box: Area) => (e.swingHit ? null : { boxes: [box], damage, attack: true });
  switch (a.phase) {
    case 'lunge':
      return hit(BITE.damage, at(HEAD, a.pose.head.x, a.pose.head.y));
    case 'slam':
      return hit(STOMP.damage, STOMP.area);
    case 'plunge':
      return hit(RAIN.damage, PLUNGE);
    case 'stand': case 'turn': case 'back': case 'raise': case 'center':
      return { boxes: trunk(a), damage: ENEMY.contactDamage, attack: false };
  }
  return null;
}
