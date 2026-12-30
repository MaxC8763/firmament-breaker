// 深淵巨蛛的決策與姿勢：站得很高、可以從底下走過去；出招把頭或前腳伸下來，破甲就趴倒。受擊、霸體、死亡和其他敵人共用 enemyLogic；不 import phaser，數值從 tuning 來
import type { Span } from '../combat/dash';
import { toWorld, type Box, type Rect } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import { ENEMIES, ENEMY, TICK_HZ, ticks, type FoeSfx } from '../data/tuning';
import { FRONT, pullFoot, standing, strideFeet, turned, walkFeet, type Foot, type Point } from './abyssLegs';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyLogic';
import { slideSpeed } from './forestLogic';

const ABYSS = ENEMIES.abyss_spider;
const { enter: ENTER, roar: ROAR, bite: BITE, stomp: STOMP, rain: RAIN } = ABYSS;
const { hurtbox: BODY, head: HEAD, foot: FOOT, plunge: PLUNGE } = hitboxes.enemies.abyss_spider;
type Area = Omit<Rect, 'type'>;

/** 身體比站著時往前、往下移多少，往前傾幾度。頭直接長在身體前端，跟著身體動 */
export interface AbyssPose {
  x: number;
  y: number;
  tilt: number;
}

/**
 * enter＝進場；roar＝走到定位後的咆哮；stand＝可以自由行動；back、lunge、low＝斜咬的後拉、咬下、頭停在低處；raise、slam、planted＝重踏的抬起、踩下、前腳停在地上；
 * center、crouch、leap、drum、aim、plunge、landed＝天花板落蛛的走到中央、蹲下蓄力、往上跳、敲天花板、影子固定、落下、落地；down＝趴倒；rise＝站起來
 */
export type AbyssPhase = 'enter' | 'roar' | 'stand' | 'turn' | 'back' | 'lunge' | 'low' | 'raise' | 'slam' | 'planted' | 'center' | 'crouch' | 'leap' | 'drum' | 'aim' | 'plunge' | 'landed' | 'down' | 'rise';

export interface Abyss {
  phase: AbyssPhase;
  /** 這一段經過幾個 tick */
  t: number;
  pose: AbyssPose;
  /** 這一段開始時的姿勢 */
  from: AbyssPose;
  /** 斜咬時頭要到的位置（相對腳底中心，x 往前方）；進場時是走到世界座標的哪個 x */
  target: Point;
  /** 進場從世界座標的哪個 x 開始走 */
  start: number;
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

/** 傾斜時繞著轉的點、站著時頭的中心（相對腳底中心） */
const HEART: Point = { x: -20, y: -470 };
const HEAD_AT: Point = { x: 185, y: -440 };
/** 站著時身體上的一點 p，在這個姿勢移到哪裡（面向右、相對腳底中心） */
export function bodyPoint({ x, y, tilt }: AbyssPose, p: Point): Point {
  const [dx, dy, a] = [p.x - HEART.x, p.y - HEART.y, (tilt * Math.PI) / 180];
  return { x: HEART.x + dx * Math.cos(a) - dy * Math.sin(a) + x, y: HEART.y + dx * Math.sin(a) + dy * Math.cos(a) + y };
}
export const headOf = (pose: AbyssPose): Point => bodyPoint(pose, HEAD_AT);

const REST: AbyssPose = { x: 0, y: 0, tilt: 0 };
const shifted = (x: number, y: number, tilt: number): AbyssPose => ({ x, y, tilt });
/** 後拉、抬起前半身、踩下之後、落地時蹲低、起跳前蹲到最低、跳起來時伸直、趴在地上 */
const BACK = shifted(-60, -20, -6);
const RAISED = shifted(-40, -50, -16);
const STOMPED = shifted(40, 60, 8);
const CROUCH = shifted(0, 110, 0);
const COILED = shifted(0, 215, 0);
const STRETCHED = shifted(0, -40, 0);
/** 起跳後身體離地這麼高，腳才離地：先看到腿整個蹬直 */
const PUSH_OFF = 230;
const DOWN = shifted(0, 325, 0);
/** 咆哮：蓄力時往後仰、吼的時候頭衝到最前面 */
const REARED = shifted(-50, -35, -11);
const ROARING = shifted(135, 85, 13);
/** 吼的時候近的前兩隻腳往後撐、遠的前腳往前撐，臉才不會被腳擋住 */
const BRACE = [-330, -130, 0, 0, 60, 0, 0, 0];

export const newAbyss = (x: number, y: number): Abyss => ({
  phase: 'stand', t: 0, pose: REST, from: REST, target: { x: 0, y: 0 },
  feet: standing(x, y, -1).map((p) => ({ ...p, step: null })),
  start: x, asleep: true, ground: y, room: { left: -Infinity, right: Infinity }, heroY: y, alone: true,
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
  x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), tilt: mix(a.tilt, b.tilt, u),
});
/** 咬 target：整個身體往前撲，咬越低就前傾越多，讓頭剛好到那裡 */
function reaching(target: Point): AbyssPose {
  const tilt = Math.min(28, (target.y - HEAD_AT.y) / 12);
  const head = headOf(shifted(0, 0, tilt));
  return shifted(target.x - head.x, target.y - head.y, tilt);
}

/** 每一段多長（毫秒）；沒列的是看狀況結束的 */
const LENGTH: Partial<Record<AbyssPhase, number>> = {
  roar: ROAR.windupMs + ROAR.pressMs + ROAR.holdMs + ROAR.riseMs,
  turn: ABYSS.turnMs,
  back: BITE.windupMs, lunge: BITE.lungeMs, low: BITE.holdMs,
  raise: STOMP.windupMs, slam: STOMP.downMs, planted: STOMP.holdMs,
  crouch: RAIN.crouchMs, leap: RAIN.leapMs, drum: RAIN.beats * RAIN.beatMs, aim: RAIN.aimMs, plunge: RAIN.fallMs, landed: RAIN.landMs,
  rise: ABYSS.riseMs,
};
const progress = ({ phase, t }: Abyss) => Math.min(1, t / ticks(LENGTH[phase]!));

function enter(e: EnemyLogic, phase: AbyssPhase): void {
  const a = e.abyss!;
  Object.assign(a, { phase, t: 0, from: a.pose });
  e.state = phase === 'stand' ? EnemyState.Idle : phase === 'center' ? EnemyState.Walk : EnemyState.Attack;
}

/** 進場：從畫面外跨幾大步走到 x，每一步停一下、震一下 */
export function walkIn(e: EnemyLogic, x: number): void {
  Object.assign(e.abyss!, { start: e.x, target: { x, y: 0 } });
  enter(e, 'enter');
  e.state = EnemyState.Walk;
}

/** 正在進場：走進來，或走到定位後的咆哮。還不能開戰 */
export const entering = ({ abyss }: EnemyLogic): boolean => abyss?.phase === 'enter' || abyss?.phase === 'roar';

/** 進場走到第幾步（從 0 開始）、這一步跨到幾成、踩下去之後幾個 tick */
function strideOf({ t }: Abyss) {
  const [every, move] = [ticks(ENTER.stepMs), ticks(ENTER.moveMs)];
  const step = Math.floor((t - 1) / every);
  const into = t - step * every;
  return { step, u: Math.min(1, into / move), landed: into - move };
}

/** 咆哮的時間表：開始壓低頭、壓到底、吼完、站好，各在第幾個 tick */
const [PRESS, HOLD, RISE, END] = [0, ROAR.pressMs, ROAR.pressMs + ROAR.holdMs, ROAR.pressMs + ROAR.holdMs + ROAR.riseMs].map((ms) => ticks(ROAR.windupMs + ms));

/** 正在咆哮：張口之後第幾個 tick（還沒張口是負的）、吼聲多強（1 → 0.25，沒在吼是 0）、大顎有沒有張開；沒在咆哮是 null */
export function roarOf({ phase, t }: Abyss): { t: number; level: number; open: boolean } | null {
  if (phase !== 'roar') return null;
  const level = t < PRESS || t >= RISE ? 0 : t < HOLD ? 1 : 1 - (0.75 * (t - HOLD)) / (RISE - HOLD);
  return { t: t - PRESS, level, open: t >= PRESS && t < RISE + 6 };
}

/** 咆哮時嘴的位置（世界座標）：兩根獠牙中間 */
export function roarMouth(e: EnemyLogic): Point {
  const { x, y } = headOf(ROARING);
  return { x: e.x + e.facing * (x + 40), y: e.y + y + 45 };
}

/** 咆哮第 t 個 tick 的姿勢 */
function roarPose({ t, from }: Abyss): AbyssPose {
  if (t < PRESS) return blend(from, REARED, 1 - (1 - t / PRESS) ** 2);
  if (t < HOLD) return blend(REARED, ROARING, ((t - PRESS) / (HOLD - PRESS)) ** 2);
  if (t < RISE) return shifted(ROARING.x + (t % 4 < 2 ? 4 : -4), ROARING.y + 5 * Math.sin(t / 3), ROARING.tilt);
  const u = (t - RISE) / (END - RISE);
  return blend(ROARING, REST, u * u * (3 - 2 * u));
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
  const attack = (i: number, phase: AbyssPhase, everyMs: number, sfx?: FoeSfx): EnemyOutput => {
    e.cool[i] = ticks(everyMs);
    enter(e, phase);
    return { vx: 0, sfx };
  };
  if (mayAttack) {
    if (e.hp <= ABYSS.hp / 2 && a.alone && e.cool[2] === 0) return attack(2, 'center', RAIN.everyMs);
    if (ahead >= STOMP.minRange && ahead <= STOMP.range && e.cool[1] === 0) return attack(1, 'raise', STOMP.everyMs, STOMP.warnSfx);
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
  if (a.phase === 'enter') {
    const whole = a.target.x - a.start;
    a.t++;
    const { step, u, landed } = strideOf(a);
    // 沒有路要走就是跳過了進場：連咆哮一起跳過
    if (whole === 0) return finish(e);
    if (step === ENTER.steps) {
      enter(e, 'roar');
      return { vx: 0 };
    }
    // 跨步時身體跟著往前、稍微抬高；踩下去往下一沉
    a.pose = shifted(0, landed < 0 ? -18 * Math.sin(Math.PI * u) : 34 * Math.max(0, 1 - landed / 18), 0);
    const x = a.start + (whole * (step + u * u * (3 - 2 * u))) / ENTER.steps;
    return { vx: (x - e.x) * TICK_HZ, ...(landed === 0 ? { wall: true, sfx: ENTER.sfx } : {}) };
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
    case 'roar':
      if (done) return finish(e);
      a.pose = roarPose(a);
      return { vx: 0, ...(a.t === ticks(ROAR.soundMs) ? { sfx: ROAR.sfx } : {}) };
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
      // 太高的不追：頭最多到平常的高度。再高的話，身體會跟著抬起來撞到最高的平台
      if (a.t === ticks(BITE.lockMs)) a.target = { x: Math.min(BITE.range, Math.max(BITE.minRange, e.facing * dx)), y: Math.min(-105, Math.max(HEAD_AT.y, a.heroY - e.y - 111)) };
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
      return { vx: 0, wall: true, sfx: STOMP.sfx, dust: { x: e.x + e.facing * STOMP.dust.x, y: a.ground, width: STOMP.dust.width } };
    case 'planted':
      return done ? finish(e) : { vx: 0 };
    case 'center': {
      a.pose = blend(a.pose, REST, 0.12);
      const rest = (a.room.left + a.room.right) / 2 - e.x;
      if (Math.abs(rest) >= 0.5) return { vx: slideSpeed(rest, RAIN.walkSpeed) };
      enter(e, 'crouch');
      return { vx: 0, sfx: RAIN.warnSfx };
    }
    case 'crouch':
      // 前六成的時間沉下去，之後壓在最低處發抖
      a.pose = blend(a.from, COILED, 1 - (1 - Math.min(1, u / 0.6)) ** 2);
      if (u > 0.6) a.pose = { ...a.pose, x: a.t % 4 < 2 ? 3 : -3 };
      if (!done) return { vx: 0 };
      enter(e, 'leap');
      return { vx: 0, wall: true, sfx: RAIN.leapSfx };
    case 'leap':
      // 一離地就是最快的，越往上越慢
      a.pose = blend(a.pose, STRETCHED, 0.45);
      if (done) enter(e, 'drum');
      return { vx: 0, y: a.ground - RAIN.lift * (1 - (1 - u) ** 2) };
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
      return { vx: 0, y: a.ground, wall: true, sfx: STOMP.sfx, dust: { x: e.x, y: a.ground, width: RAIN.dustWidth } };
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
  const goal = standing(e.x + e.facing * a.pose.x * 0.5, a.ground, e.facing).map(({ x, y }) => ({ x: Math.min(a.room.right + wall, Math.max(a.room.left - wall, x)), y }));
  // 落地的那一刻，八隻腳一起踩到地上
  if (a.phase === 'landed' && a.t === 0) a.feet = goal.map((p) => ({ ...p, step: null }));
  if (a.phase === 'leap') {
    // 腳先踩著把身體蹬上去，離地後併攏拖在下面
    if (e.y < a.ground - PUSH_OFF) goal.forEach((g, i) => pullFoot(a.feet[i], { x: e.x + (g.x - e.x) * 0.5, y: e.y + 90 }, 0.5));
  } else if (['drum', 'aim', 'plunge'].includes(a.phase) || (a.phase === 'down' && e.y < a.ground - 1)) {
    // 懸在半空：腳跟著身體，輪流划
    goal.forEach((g, i) => pullFoot(a.feet[i], { x: e.x + (g.x - e.x) * 0.8, y: e.y - 60 + 40 * Math.sin(a.t / 5 + i * 1.9) }, 0.35));
  } else if (a.phase === 'down') {
    // 倒下時腳縮起來
    goal.forEach((g, i) => pullFoot(a.feet[i], { x: e.x + (g.x - e.x) * (e.state === EnemyState.Death ? 0.45 : 1.15), y: a.ground }, 0.15));
  } else if (a.phase === 'enter') {
    // 踩到身體下一步的前面半步；最後一步剛好站定
    const { step, u } = strideOf(a);
    const stride = (a.target.x - a.start) / ENTER.steps;
    strideFeet(a.feet, step % 2, standing(a.start + stride * (step + (step === ENTER.steps - 1 ? 1 : 1.5)), a.ground, e.facing), u);
  } else if (a.phase === 'roar') {
    const planted = standing(e.x, a.ground, e.facing);
    walkFeet(a.feet, a.t < RISE ? planted.map(({ x, y }, i) => ({ x: x + e.facing * BRACE[i], y })) : planted);
  } else {
    walkFeet(a.feet, goal);
    if (a.phase === 'raise') for (const i of FRONT) pullFoot(a.feet[i], { x: e.x + e.facing * (i ? 620 : 560), y: a.ground - 600 }, 0.12);
    if (a.phase === 'slam' || a.phase === 'planted') for (const i of FRONT) pullFoot(a.feet[i], { x: e.x + e.facing * (i ? 440 : 370), y: a.ground }, 0.4);
  }
}

const at = (r: Area, x: number, y: number): Area => ({ x: r.x + x, y: r.y + y, w: r.w, h: r.h });
const headArea = (pose: AbyssPose): Area => at(HEAD, headOf(pose).x, headOf(pose).y);
const trunk = (pose: AbyssPose): Area[] => [at(BODY, pose.x, pose.y), headArea(pose)];

/** 在天花板上等著落下：離落下還有多近（0～1）；沒有要落下是 null */
export const aiming = (a: Abyss): number | null => (a.phase === 'aim' ? progress(a) : null);

/** 打得到的範圍（相對腳底中心）：身體與頭，重踏之後還有停在地上的前腳。在畫面外的天花板上打不到 */
export function abyssHurt({ abyss }: EnemyLogic): Area[] {
  const a = abyss!;
  if (a.phase === 'drum' || a.phase === 'aim') return [];
  return a.phase === 'planted' ? [...trunk(a.pose), FOOT] : trunk(a.pose);
}

/** 趴著、正要站起來：碰到牠不受傷，主角可以停在牠身上 */
export const abyssProne = ({ abyss }: EnemyLogic): boolean => abyss?.phase === 'down' || abyss?.phase === 'rise';

/**
 * 裂空刃不能停的範圍：touched 是衝刺會碰到的那幾塊。站著的時候再加上牠收回姿勢後的樣子，
 * 和這段時間（毫秒）裡牠可能走到的地方：衝到一半牠還在走，落點才不會剛好被牠踩上
 */
export function abyssSpan(e: EnemyLogic, touched: Box[], ms: number): Span {
  const { room, phase } = e.abyss!;
  const boxes = abyssProne(e) ? touched : [...touched, ...trunk(REST).map((b) => toWorld(b, e.x, e.y, e.facing))];
  const roam = abyssProne(e) ? 0 : ((phase === 'center' ? RAIN.walkSpeed : ABYSS.speed) * ms) / 1000;
  return {
    left: Math.min(...boxes.map((b) => b.left)) - Math.max(0, Math.min(roam, e.x - room.left)),
    right: Math.max(...boxes.map((b) => b.right)) + Math.max(0, Math.min(roam, room.right - e.x)),
  };
}

/** 這個 tick 碰到主角會怎樣：哪些範圍、多少傷害；沒事是 null。出招伸下來的時候只有那個部位傷人，趴著、停著都不傷人 */
export function abyssHarm(e: EnemyLogic): { boxes: Area[]; damage: number; attack: boolean } | null {
  const a = e.abyss!;
  if (e.dying || e.state === EnemyState.Hurt) return null;
  const hit = (damage: number, box: Area) => (e.swingHit ? null : { boxes: [box], damage, attack: true });
  switch (a.phase) {
    case 'lunge':
      return hit(BITE.damage, headArea(a.pose));
    case 'slam':
      return hit(STOMP.damage, STOMP.area);
    case 'plunge':
      return hit(RAIN.damage, PLUNGE);
    case 'stand': case 'turn': case 'back': case 'raise': case 'center':
      // 撲低之後正要站起來：還沒站高就不算碰到
      if (a.pose.y > 40) return null;
      return { boxes: trunk(a.pose), damage: ENEMY.contactDamage, attack: false };
  }
  return null;
}
