// 主角的決策：不 import phaser。每個 tick 收輸入與著地狀態，決定狀態、要交給物理的速度、要顯示哪一格
import { addMp } from '../combat/attack';
import type { Box } from '../combat/hitbox';
import { resolveXMove, type XFoe, type XMoveMode, type XMoveQuery } from '../combat/resolveXMove';
import { breakWeb, catchWeb, cutWeb, newWeb, tickWeb, type Web } from '../combat/web';
import type { ArtFrame, ArtGroup } from '../data/manifest';
import { DASH, GRAVITY, HERO, ITEM, SFX_MIX, SUPER, SUPER_A, SUPER_D, SUPER_S, TICK_HZ, WEB, X_SPACING, ticks } from '../data/tuning';
import {
  anyButton,
  bufferPresses,
  direction,
  newRunTracker,
  takeBuffered,
  takePress,
  trackRun,
  type Buffered,
  type InputFrame,
  type RunTracker,
} from '../input/input';

export enum HeroState {
  Idle,
  Walk,
  Run,
  Air,
  Attack,
  /** 停止奔跑後的滑行 */
  Slide,
  /** 受擊硬直，往後退 */
  Hurt,
  /** HP 歸零，播完死亡動畫就要求重來 */
  Dead,
  /** 不動太久：打盹轉場接著打盹循環 */
  Doze,
  /** 打盹中按了遊戲鍵：播完驚醒才能行動 */
  Wake,
}

/** 站在地上、腳下沒了就會往下掉的狀態 */
const GROUNDED = new Set([HeroState.Idle, HeroState.Walk, HeroState.Run, HeroState.Slide]);

/** X 連段的三招；X3 沒有下一招 */
export type XMove = 'x1' | 'x2' | 'x3';
/** 出招的動作（manifest 的 hero/<動作>）：X 連段、C 裂空刃、A 爆破疾風斬、S 御劍術（擲劍、操控、接劍）、D 旋風刀 */
export type Move = XMove | 'c_dash' | 'a_slash' | 's_throw' | 's_control' | 's_catch' | 'd_slash';
const NEXT: Partial<Record<Move, XMove>> = { x1: 'x2', x2: 'x3' };
const isX = (m: Move): m is XMove => m === 'x1' || m === 'x2' || m === 'x3';

/** 技能鍵：C 裂空刃、必殺技 A 爆破疾風斬、S 御劍術、D 旋風刀 */
export type Skill = 'dash' | 'superA' | 'superS' | 'superD';
const SKILLS: Skill[] = ['dash', 'superA', 'superS', 'superD'];
/** 技能出的招與 MP 消耗 */
const SKILL_MOVE: Record<Skill, { move: Move; cost: number }> = {
  dash: { move: 'c_dash', cost: DASH.cost },
  superA: { move: 'a_slash', cost: SUPER_A.cost },
  superS: { move: 's_throw', cost: SUPER_S.cost },
  superD: { move: 'd_slash', cost: SUPER_D.cost },
};
/** 收招可以被哪些技能取消：X 被 C 與必殺技，D 被 C 與其他必殺技；A、S 整段施放不能取消 */
const CANCEL: Partial<Record<Move, Skill[]>> = { x1: SKILLS, x2: SKILLS, x3: SKILLS, d_slash: ['dash', 'superA', 'superS'] };
/** 必殺技：施放期間主角無敵、敵人與敵方發射物靜止、在空中就滯空 */
const SUPERS = new Set<Move>(['a_slash', 's_throw', 's_control', 's_catch', 'd_slash']);
/** A 的閃光與 cut-in：這段期間主角停在斬擊的第一格 */
const A_PRE = ticks(SUPER.flashMs) + ticks(SUPER_A.cutinMs);

/** 按下的技能鍵，和按下的 tick、當時按著的方向 */
export interface SkillPress {
  skill: Skill;
  dir: number;
  tick: number;
}

/** 正在出的招 */
export interface Attack {
  move: Move;
  /** 在空中出的招：揮砍期間飄浮往前、收招期間下落 */
  air: boolean;
  /** 出招時身上帶著滑行的速度：整招用滑步的圖 */
  sliding: boolean;
  /** 出招後經過的 tick；照 meta 的 hold 換算成第幾格 */
  t: number;
  /** 已經按了 X，判定結束就接下一招 */
  queued: boolean;
  /** X、D 的預備或判定中按的技能鍵，和按下時按著的方向：進入收招就取消 */
  queuedSkill: SkillPress | null;
  /** 記下裂空刃之後又按的 X：突刺一開始就停下接斬擊 */
  queuedX?: Buffered;
  /** X 連段中按的 Z：進入收招就起跳，之後按的 X 不再接招；已經按了 X 就帶到下一招 */
  queuedJump: boolean;
  /** 裂空刃判定期間的速度（沿著面向，px/s）：判定開始時照落點算；第一步停在敵人面前就重算 */
  dashV?: number;
  /** 突刺已經往前多少 px */
  dashGone?: number;
  /** 按了反方向＋X，已經碰到要穿過的敵人：過了牠就停下，不再管更前面的 */
  dashThrough?: boolean;
  /** 裂空刃從地面衝出平台邊緣的那個 tick（照 t 算） */
  leftAt?: number;
  /** 突刺中按了 C 或 X（slash，和按下時按著的方向）：不碰到敵人的那個 tick 就停下 */
  stop?: { slash: boolean; dir: number } | null;
  /** 空中出招、收招中落地：剩下的收招在地面繼續，顯示落地格 */
  landed: boolean;
  /** X 連段：和前方的敵人保持間距的位移紀錄 */
  xm?: XMoveStats;
  /** 御劍術：這次施放已經放出飛劍 */
  thrown?: boolean;
  /** 御劍術的接劍：飛劍回到手上的那個 tick（照 t 算），之後顯示接住格 */
  homeAt?: number;
}

/** X 連段一招的位移紀錄：往前還剩多少，以及開發模式看的累計 */
export interface XMoveStats {
  /** 這招往前的總量 */
  planned: number;
  remaining: number;
  /** 每個 tick 的位移往前、往後的累計（往後是正數） */
  moved: number;
  pushed: number;
  /** 最後一個 tick 的結果 */
  mode: XMoveMode;
  gap: number;
  targetId: string | null;
  /** 這招出現過的 mode */
  modes: XMoveMode[];
  /** 目標出現過的最小間距（現在的間距，不是預測的） */
  minGap: number;
}

/** X 出招期間的周遭：主角 hurtbox、會擋主角的敵人、這個 tick 往後最多能退多少 */
export interface XSpace {
  hero: Box;
  enemies: XFoe[];
  backRoom: number;
}

/** 主角各動作的 meta（manifest 的 hero/<動作>），出招與跳躍照它的格推進 */
export type HeroMoves = Record<string, ArtGroup>;

export interface HeroLogic {
  state: HeroState;
  /** 1＝面向右、−1＝面向左 */
  facing: 1 | -1;
  /** 邏輯自己的 tick 計數 */
  tick: number;
  run: RunTracker;
  buffer: Buffered[];
  moves: HeroMoves;
  /** 物理上一次回報的垂直速度，選跳躍的格用 */
  vy: number;
  /** 這次離地用過二段跳了沒 */
  doubleJumped: boolean;
  /** 這一段上升已經因為放開 Z 減速過 */
  jumpCut: boolean;
  /** 空中的水平速度：跑著起跳是跑速，其餘是走速；空中轉過向就是 airTurnSpeed */
  airSpeed: number;
  /** 起跳時的方向，用來判斷空中有沒有轉向 */
  airDir: number;
  /** 離地後經過的 tick */
  airTicks: number;
  /** 二段跳後經過的 tick；沒有二段跳是 Infinity */
  doubleJumpTicks: number;
  /** 走出平台邊緣後，按 Z 還算一般跳的剩餘 tick */
  coyoteTicks: number;
  /** 落地後還要顯示落地格的 tick 數 */
  landTicks: number;
  attack: Attack | null;
  /** 這次離地用過空中 X 了沒（停在 X1、X2、X3 都算一輪） */
  airAttackUsed: boolean;
  /** 這次離地用過空中 C 了沒 */
  airDashUsed: boolean;
  /** 用反方向取消收招後，地面的 X 從這個 tick 起才能再出：原本的收招做完的時候 */
  xReadyAt: number;
  /** MP 不夠時按了技能：MP 條還要閃幾個 tick */
  mpFlash: number;
  /** 滑行（停止奔跑、跑＋X）目前的速度，沿著面向；出招中照樣滑，滑完才停。滑行中轉身出招後是負的：往背後滑。滑行中起跳會帶到空中，在空中不減速 */
  slideV: number;
  /** 滑行每個 tick 減掉多少速度（按著反方向時再乘 brakeTurnFactor） */
  slideDecel: number;
  /** 空中出招當下的水平速度：出招期間一直保持 */
  carryVx: number;
  /** 上一個 tick 交給物理的水平速度 */
  lastVx: number;
  /** 空中揮砍期間由邏輯算的垂直速度（較小的重力） */
  airVy: number;
  hp: number;
  mp: number;
  /** 目前狀態經過的 tick（受擊、死亡、打盹、驚醒） */
  stateTicks: number;
  /** 在地面待機、沒按任何遊戲鍵經過的 tick；滿 dozeMs 就打盹 */
  idleTicks: number;
  /** 受擊後的無敵還剩幾個 tick */
  invulnTicks: number;
  /** 身上的蛛網 */
  web: Web;
  /** 被擊退的方向 */
  knockDir: number;
  /** 開發模式的無敵作弊 */
  invincible: boolean;
  /** 死亡動畫播完了，場景該顯示遊戲結束 */
  wantsRestart: boolean;
}

export interface HeroInput {
  frame: InputFrame;
  onGround: boolean;
  /** 腳下踩的是單向平台（不是地面） */
  onPlatform: boolean;
  /** 物理目前的垂直速度（+＝向下） */
  vy: number;
  /** 物理上一步被擋住的方向（牆、地圖兩端） */
  blocked: { left: boolean; right: boolean };
  /** 從目前的位置往 dir 突進，實際還能走多遠（場景照牆與敵人算）；gone＝這次突刺已經走了多少 px */
  dashReach: (dir: 1 | -1, gone: number) => number;
  /** 主角的 hurtbox 碰著裂空刃不能停在牠身上的敵人 */
  touching: () => boolean;
  /** 畫面內（鏡頭看得到）有不是待死亡的敵人：御劍術才能發動 */
  enemyInView: boolean;
  /** 御劍術的飛劍不在場上（飛回手上、或中止瞬間回到手上）：接劍顯示接住格 */
  swordHome: boolean;
  /** 御劍術的飛劍不再攻擊、正在飛回手上：操控姿勢結束，舉手等劍 */
  swordReturning: boolean;
  /** X 出招期間的周遭（場景照敵人、牆與平台算）；裂空刃停在敵人面前也用它 */
  xSpace: () => XSpace;
}

/** 交給物理的結果：vy 是 null 時保留物理自己的垂直速度 */
export interface HeroOutput {
  vx: number;
  vy: number | null;
  gravity: boolean;
  /** X3 判定開始的那個 tick：生成真空切劍氣 */
  spawnWave?: boolean;
  /** ↓＋Z：穿過腳下的單向平台往下掉 */
  dropThrough?: boolean;
  /** 必殺技發動的那個 tick：全畫面白閃 */
  superFlash?: boolean;
  /** 旋風刀的斬擊判定結束的那個 tick（被取消也算）：在扇形的圓心生成暴風圈 */
  spawnStorm?: boolean;
  /** 爆破疾風斬的斬擊判定開始的那個 tick：生成長條劍氣 */
  spawnBeam?: boolean;
  /** 御劍術的擲劍進入出手格的那個 tick：從手上放出飛劍 */
  throwSword?: boolean;
}

/**
 * 起跳速度：物理每一步先加重力再移動（60 Hz），照 v²＝2gh 算出的速度會跳不到指定高度，
 * 所以照同樣的積分順序，用二分搜尋解出剛好跳到 height 的速度。
 */
export function launchSpeed(height: number, gravity: number, hz = TICK_HZ): number {
  const peak = (v0: number) => {
    let v = -v0;
    let y = 0;
    let top = 0;
    while (v < 0) {
      v += gravity / hz;
      y += v / hz;
      top = Math.min(top, y);
    }
    return -top;
  };
  let lo = 0;
  let hi = 10 * Math.sqrt(2 * gravity * height);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (peak(mid) < height) lo = mid;
    else hi = mid;
  }
  return hi;
}

const JUMP_SPEED = launchSpeed(HERO.jumpHeight, HERO.gravity);
const DOUBLE_JUMP_SPEED = launchSpeed(HERO.doubleJumpHeight, HERO.gravity);
const WEB_JUMP_SPEED = launchSpeed(HERO.jumpHeight * WEB.slow, HERO.gravity);
const WEB_DOUBLE_JUMP_SPEED = launchSpeed(HERO.doubleJumpHeight * WEB.slow, HERO.gravity);

const jumpSpeed = (h: HeroLogic) => (h.web.on ? WEB_JUMP_SPEED : JUMP_SPEED);
/** 走、跑、空中移動的速度：被蛛網纏住時變慢 */
const slowed = (h: HeroLogic, speed: number) => (h.web.on ? speed * WEB.slow : speed);

/** 一個 hold 是幾個 tick（12 fps 的 1 格＝60 Hz 的 5 tick） */
const ticksPerHold = (g: ArtGroup) => TICK_HZ / g.fps;
const lengthOf = (g: ArtGroup) => (g.frames ?? []).reduce((n, f) => n + f.hold, 0) * ticksPerHold(g);

/** 從動作開始經過 t 個 tick 時的那一格；播完是 undefined */
export function frameAt(g: ArtGroup, t: number): ArtFrame | undefined {
  let left = Math.floor(t / ticksPerHold(g));
  for (const f of g.frames ?? []) {
    if (left < f.hold) return f;
    left -= f.hold;
  }
  return undefined;
}

export const newHero = (moves: HeroMoves): HeroLogic => ({
  state: HeroState.Idle,
  facing: 1,
  tick: 0,
  run: newRunTracker(),
  buffer: [],
  moves,
  vy: 0,
  doubleJumped: false,
  jumpCut: false,
  airSpeed: HERO.walkSpeed,
  airDir: 0,
  airTicks: 0,
  doubleJumpTicks: Infinity,
  coyoteTicks: 0,
  landTicks: 0,
  attack: null,
  airAttackUsed: false,
  airDashUsed: false,
  xReadyAt: 0,
  mpFlash: 0,
  slideV: 0,
  slideDecel: 0,
  carryVx: 0,
  lastVx: 0,
  airVy: 0,
  hp: HERO.hpMax,
  mp: 0,
  stateTicks: 0,
  idleTicks: 0,
  invulnTicks: 0,
  web: newWeb(),
  knockDir: 0,
  invincible: false,
  wantsRestart: false,
});

/** 擊退速度：硬直期間等速退完擊退距離 */
const KNOCK_SPEED = HERO.knockback / (HERO.hurtMs / 1000);

/**
 * 招式在出招後第 t tick 的格：照 meta 的 hold 推進；播完是 undefined。
 * A 的閃光與 cut-in 期間停在第一格，斬擊做完後收招格停到長條劍氣消失
 */
function moveFrame(h: HeroLogic, move: Move, t: number): ArtFrame | undefined {
  const g = h.moves[`hero/${move}`];
  // 御劍術的操控姿勢一直循環，直到飛劍開始飛回
  if (move === 's_control') return frameAt(g, t % lengthOf(g));
  if (move === 's_catch') return catchFrame(g, t, h.attack?.homeAt);
  if (move !== 'a_slash') return frameAt(g, t);
  if (t < A_PRE) return g.frames?.[0];
  return frameAt(g, t - A_PRE) ?? (t < A_PRE + beamCastTicks(g) ? g.frames?.at(-1) : undefined);
}

/** 標了這個 role 的那一格；沒有標就是最後一格 */
const roleFrame = (g: ArtGroup, role: ArtFrame['role']) => g.frames?.find((f) => f.role === role) ?? g.frames?.at(-1);

/**
 * 接劍：接住格（role: catch）之前的格照順序播，播到它的前一格（手高舉）就停住等劍；
 * 飛劍回到手上（homeAt）起顯示接住格，停滿它的 hold 就結束
 */
function catchFrame(g: ArtGroup, t: number, homeAt: number | undefined): ArtFrame | undefined {
  const caught = roleFrame(g, 'catch');
  if (!caught) return undefined;
  if (homeAt !== undefined) return t - homeAt < caught.hold * ticksPerHold(g) ? caught : undefined;
  const raise = (g.frames ?? []).slice(0, g.frames!.indexOf(caught));
  return frameAt({ ...g, frames: raise }, t) ?? raise.at(-1) ?? caught;
}

/** A 的長條劍氣在出招後第幾個 tick 生成：斬擊的判定開始之前 preRollMs */
const beamSpawnTick = (g: ArtGroup) => A_PRE + phaseTicks(g, ['startup']) - ticks(SUPER_A.beam.preRollMs);

/** 這個 tick 是判定的第一格 */
const activeStarts = (h: HeroLogic, a: Attack) => moveFrame(h, a.move, a.t)?.phase === 'active' && moveFrame(h, a.move, a.t - 1)?.phase !== 'active';

/** A 的 cut-in 進行到哪（0～1）；不在 cut-in 期間是 null */
export function cutinProgress(h: HeroLogic): number | null {
  const a = h.attack;
  const flash = ticks(SUPER.flashMs);
  if (a?.move !== 'a_slash' || a.t < flash || a.t >= A_PRE) return null;
  return (a.t - flash) / (A_PRE - flash);
}

/** 現在的格是哪一段（預備／判定／收招）；不在出招是 undefined */
export const phaseOf = (h: HeroLogic) => (h.attack ? moveFrame(h, h.attack.move, h.attack.t)?.phase : undefined);

/** 正在跑步或跑跳的方向（鏡頭往那邊多移一點）；走路、滑行、出招等等都是 0 */
export const runDirection = (h: HeroLogic) =>
  (h.state === HeroState.Run || h.state === HeroState.Air) && Math.abs(h.lastVx) === slowed(h, HERO.runSpeed) ? Math.sign(h.lastVx) : 0;

/** 停止奔跑的滑行中，身體往後仰的角度（順時針為正），照剩下的速度；其他時候是 0 */
export const slideLean = (h: HeroLogic) => (h.state === HeroState.Slide ? (-h.facing * HERO.brakeLean * h.slideV) / HERO.runSpeed : 0);

/** 裂空刃的突刺（判定期間）無敵 */
const dashing = (h: HeroLogic) => h.attack?.move === 'c_dash' && phaseOf(h) === 'active';

/** 必殺技施放中：主角無敵，敵人與敵方發射物靜止 */
export const casting = (h: HeroLogic) => h.attack !== null && SUPERS.has(h.attack.move);

/** A 的斬擊從預備開始到施放結束（長條劍氣不再造成傷害）幾個 tick */
const beamCastTicks = (g: ArtGroup) => phaseTicks(g, ['startup']) + ticks(SUPER_A.beam.lifeMs);

/** 施放中的必殺技直接跳到收招的開頭（御劍術是接住劍的那一格），之後的攻擊都不放了；已經在收招就照原本的做完 */
export function skipToRecovery(h: HeroLogic): void {
  const a = h.attack;
  if (!a || !casting(h)) return;
  const g = h.moves[`hero/${a.move}`];
  if (a.move === 'a_slash') a.t = Math.max(a.t, A_PRE + beamCastTicks(g) - phaseTicks(g, ['recovery']));
  else if (a.move === 'd_slash') a.t = Math.max(a.t, swingTicks(g));
  else if (a.homeAt === undefined) h.attack = { ...a, move: 's_catch', t: 0, homeAt: 0 };
}

/** 停下來面向 dir 說話，回到待機；出招、受擊、打盹中不行，回傳有沒有停下來 */
export function standFor(h: HeroLogic, dir: number): boolean {
  if (!GROUNDED.has(h.state)) return false;
  h.state = HeroState.Idle;
  h.slideV = 0;
  h.idleTicks = 0;
  if (dir) h.facing = dir > 0 ? 1 : -1;
  return true;
}

/** 忘掉還沒用到的按鍵：預先輸入，和出招中記下來的下一招 */
export function dropInputs(h: HeroLogic): void {
  h.buffer.length = 0;
  if (h.attack) Object.assign(h.attack, { queued: false, queuedSkill: null, queuedJump: false, stop: null });
}

/** 被打：無敵中不受傷；否則扣血、打斷出招、硬直並往 dir 擊退，之後無敵；HP 歸零就死亡。回傳有沒有受傷 */
export function hurtHero(h: HeroLogic, damage: number, dir: number): boolean {
  if (untouchable(h)) return false;
  h.hp = Math.max(0, h.hp - damage);
  const grounded = !airborne(h);
  h.attack = null;
  h.slideV = 0;
  h.xReadyAt = 0;
  h.stateTicks = 0;
  h.knockDir = dir;
  h.state = HeroState.Hurt;
  // 站在地上被打的，擊退掉出邊緣時是重新離地，不沿用跑步或上一次跳躍的速度與二段跳
  if (grounded) takeoff(h, 0);
  h.state = h.hp === 0 ? HeroState.Dead : HeroState.Hurt;
  h.invulnTicks = ticks(HERO.invulnMs);
  if (h.hp === 0) h.web = newWeb();
  return true;
}

/** 打不到：無敵中、倒下了、裂空刃或必殺技施放中 */
const untouchable = (h: HeroLogic) => h.invincible || h.invulnTicks > 0 || h.state === HeroState.Dead || dashing(h) || casting(h);

/** 被黏網打中：纏住，不扣血、不硬直。回傳網有沒有碰到人：打不到時網會穿過去 */
export function webHero(h: HeroLogic): boolean {
  if (untouchable(h)) return false;
  catchWeb(h.web);
  return true;
}

/** 碰到晶刺：什麼無敵都擋不住，扣最大 HP 的 1/10。回傳還活不活著：活著的要送回安全位置 */
export function spikeHero(h: HeroLogic): boolean {
  if (!h.invincible) h.hp = Math.max(0, h.hp - HERO.hpMax / 10);
  if (h.hp > 0) return true;
  Object.assign(h, { state: HeroState.Dead, attack: null, slideV: 0, stateTicks: 0, knockDir: 0, web: newWeb() });
  return false;
}

/** 送回安全位置：重新站好、短暫無敵；只留 HP、MP 與面向 */
export function standAgain(h: HeroLogic): void {
  const { tick, facing, hp, mp, mpFlash, invincible } = h;
  Object.assign(h, newHero(h.moves), { tick, facing, hp, mp, mpFlash, invincible, invulnTicks: ticks(HERO.invulnMs) });
}

/** 吃道具：HP +300、MP +100，超過上限的部分捨去，滿了也照吃；死亡時不吃。回傳有沒有吃掉 */
export function eatItem(h: HeroLogic, kind: 'hp' | 'mp'): boolean {
  if (h.state === HeroState.Dead) return false;
  if (kind === 'hp') h.hp = Math.min(HERO.hpMax, h.hp + ITEM.hp);
  else h.mp = addMp(h.mp, ITEM.mp);
  return true;
}

export function tickHero(h: HeroLogic, input: HeroInput): HeroOutput {
  tickWeb(h.web);
  const before = activeFrame(h)?.move;
  const out = decide(h, input);
  const now = activeFrame(h)?.move;
  if (before === 'd_slash' && now !== 'd_slash') out.spawnStorm = true;
  // 每揮出一段普攻就砍一下身上的蛛網，不用打中東西
  if (now && now !== before && isX(now)) cutWeb(h.web);
  h.lastVx = out.vx;
  return out;
}

function decide(h: HeroLogic, input: HeroInput): HeroOutput {
  const t = ++h.tick;
  const f = input.frame;
  trackRun(h.run, f, t);
  bufferPresses(h.buffer, f, t);
  h.vy = input.vy;
  const dir = direction(f);
  if (h.invulnTicks > 0) h.invulnTicks--;
  if (h.coyoteTicks > 0) h.coyoteTicks--;
  if (h.mpFlash > 0) h.mpFlash--;
  if (h.state !== HeroState.Idle || anyButton(f)) h.idleTicks = 0;
  // MP 自然回復：邏輯有前進才回（暫停、命中停頓不跑 tick），死亡時不回
  if (h.state !== HeroState.Dead && t % (TICK_HZ / HERO.mpPerSecond) === 0) h.mp = addMp(h.mp, 1);
  // 往滑行的方向被擋住（撞牆、到了地圖兩端），滑行就結束
  if (h.slideV && (h.facing * h.slideV > 0 ? input.blocked.right : input.blocked.left)) h.slideV = 0;
  // 地面滑行每個 tick 減速；按著反方向減速更快，轉身出招後往背後滑的另有倍率。帶到空中的不減速
  const inAir = airborne(h);
  if (h.slideV > 0 && !inAir) h.slideV = Math.max(0, h.slideV - h.slideDecel * (dir === -h.facing ? HERO.brakeTurnFactor : 1));
  else if (h.slideV < 0) h.slideV = Math.min(0, h.slideV + h.slideDecel * HERO.turnSlashBrakeFactor);

  switch (h.state) {
    case HeroState.Dead:
      if (++h.stateTicks >= lengthOf(h.moves['hero/death'])) h.wantsRestart = true;
      return { vx: 0, vy: null, gravity: true };
    case HeroState.Hurt:
      // 硬直的最後一個 tick 也照樣擊退，下一個 tick 才恢復行動
      if (++h.stateTicks >= ticks(HERO.hurtMs)) {
        h.state = input.onGround ? HeroState.Idle : HeroState.Air;
        if (input.onGround) touchDown(h);
      }
      return { vx: h.knockDir * KNOCK_SPEED, vy: null, gravity: true };
    case HeroState.Doze:
    case HeroState.Wake:
      return doze(h, f);
  }

  if (h.state === HeroState.Attack) {
    const out = attacking(h, input, dir);
    if (out) return out;
  }

  // 走、跑、滑行出平台邊緣：進入空中往下掉，coyoteMs 內按 Z 還是一般跳。往下的速度擋掉剛開場、物理還沒跑過的那個 tick
  if (GROUNDED.has(h.state) && !input.onGround && input.vy > 0) {
    leaveGround(h, dir);
    h.coyoteTicks = ticks(HERO.coyoteMs);
  }

  if (h.state === HeroState.Air) {
    h.airTicks++;
    h.doubleJumpTicks++;
    // 只認往下或靜止時的著地：起跳那一 tick 還貼著地面
    if (input.onGround && input.vy >= 0) land(h);
    else return air(h, input, dir);
  }

  if (h.landTicks > 0) h.landTicks--;
  // 待機、走路（含剛落地、剛收招、剛滑完）：先照按著的方向更新面向與走跑，再處理按鍵，出招與起跳才不會用到舊的
  if (h.state === HeroState.Slide && h.slideV === 0) h.state = HeroState.Idle;
  if (h.state === HeroState.Idle || h.state === HeroState.Walk) steer(h, dir);
  const skill = takeSkill(h, false);
  const skillOut = skill && startSkill(h, skill, input, dir, false);
  if (skillOut) return skillOut;
  const press = t >= h.xReadyAt ? takePress(h.buffer, 'attack', t) : null;
  if (press) {
    // 跑＋X：和停止奔跑一樣從跑速滑行；滑行中出招：剩下的滑行照原本的減速繼續
    const aim = dir || press.dir;
    const running = h.state === HeroState.Run;
    if (running) slide(h);
    // 按反方向：當下轉身，動能留著、往背後滑。跑步中直接按的，這個 tick 就開始減速，和滑行中按的一樣
    if (aim === -h.facing && h.slideV) h.slideV = (running ? h.slideDecel * HERO.turnSlashBrakeFactor : 0) - h.slideV;
    face(h, aim);
    return startAttack(h, 'x1', false, input);
  }
  if (takeBuffered(h.buffer, 'jump', t)) return jump(h, input, dir);
  if (h.state === HeroState.Slide) {
    // 往同方向按就不滑了，照一般的走跑
    if (dir === h.facing) h.slideV = 0;
    else return { vx: h.facing * h.slideV, vy: null, gravity: true };
  }
  // 停止奔跑：放開跑的方向（或兩個方向一起按）就滑行一小段
  if (h.state === HeroState.Run && !(dir && h.run.runDir === dir)) {
    h.state = HeroState.Slide;
    slide(h);
    return { vx: h.facing * h.slideV, vy: null, gravity: true };
  }
  steer(h, dir);
  if (dir) h.landTicks = 0;
  // 不動 10 秒就打盹
  if (h.state === HeroState.Idle && ++h.idleTicks >= ticks(HERO.dozeMs)) {
    h.state = HeroState.Doze;
    h.stateTicks = 0;
  }
  const speed = h.state === HeroState.Run ? HERO.runSpeed : HERO.walkSpeed;
  return { vx: dir * slowed(h, speed), vy: null, gravity: true };
}

/** 轉向 dir；沒有方向（0）就不變 */
function face(h: HeroLogic, dir: number) {
  if (dir) h.facing = dir > 0 ? 1 : -1;
}

/** 在地面照按著的方向轉身，決定待機、走或跑 */
function steer(h: HeroLogic, dir: number) {
  face(h, dir);
  h.state = !dir ? HeroState.Idle : h.run.runDir === dir ? HeroState.Run : HeroState.Walk;
}

/** 滑行中（或跑步中剛放開方向）離地：帶著滑行的速度，按著反方向就不帶。按著同方向時照這個速度走，但不會比走跑慢 */
function leaveGround(h: HeroLogic, dir: number) {
  if (h.state === HeroState.Run && !dir) slide(h);
  const v = dir === -h.facing ? 0 : h.slideV;
  if (h.state === HeroState.Slide && dir === h.facing) steer(h, dir);
  takeoff(h, dir);
  if (!v) return;
  h.slideV = v;
  h.airDir = h.facing;
  h.airSpeed = Math.max(h.airSpeed, v);
}

/** 從地面起跳；滑行中按著同方向，就是接著走、跑。站在單向平台上 ↓＋Z：往下穿過、不起跳 */
function jump(h: HeroLogic, input: HeroInput, dir: number): HeroOutput {
  leaveGround(h, dir);
  if (input.frame.held.down && input.onPlatform) return { ...air(h, input, dir), dropThrough: true };
  return air(h, input, dir, jumpSpeed(h));
}

/** 打盹：按任何遊戲鍵就驚醒；打盹與驚醒期間按的鍵留在預先輸入裡（不過期），驚醒後照常生效 */
function doze(h: HeroLogic, f: InputFrame): HeroOutput {
  for (const b of h.buffer) b.tick = h.tick;
  h.stateTicks++;
  if (h.state === HeroState.Doze && anyButton(f)) {
    h.state = HeroState.Wake;
    h.stateTicks = 0;
  } else if (h.state === HeroState.Wake && h.stateTicks >= lengthOf(h.moves['hero/wake'])) h.state = HeroState.Idle;
  return { vx: 0, vy: null, gravity: true };
}

/** 從跑速開始滑行：等減速，滑 brakeDistance 停下 */
function slide(h: HeroLogic) {
  h.slideV = slowed(h, HERO.runSpeed);
  h.slideDecel = (HERO.runSpeed * HERO.runSpeed) / (2 * HERO.brakeDistance) / TICK_HZ;
}

/** 出招：面向鎖定、不能自己左右移動（地面的滑行、X2／X3 往前照樣有）；空中每一招開始時，跳躍帶來的垂直速度變小 */
function startAttack(h: HeroLogic, move: Move, air: boolean, input: HeroInput): HeroOutput {
  h.state = HeroState.Attack;
  h.landTicks = 0;
  h.attack = { move, air, sliding: !air && h.slideV !== 0, t: 0, queued: false, queuedSkill: null, queuedJump: false, landed: false };
  if (isX(move)) {
    const planned = HERO.lunge[move];
    h.attack.xm = { planned, remaining: planned, moved: 0, pushed: 0, mode: 'free', gap: Infinity, targetId: null, modes: [], minGap: Infinity };
  }
  if (air && isX(move)) {
    h.airAttackUsed = true;
    h.airVy = h.vy * HERO.airSlashDamp;
  }
  return attackOutput(h, input);
}

/** 從預先輸入取出一個技能鍵（只看 allowed 裡的）。空中 C 每次離地 1 次，用過了就不取，留到落地 */
function takeSkill(h: HeroLogic, inAir: boolean, allowed: Skill[] = SKILLS): SkillPress | null {
  for (const skill of allowed) {
    const press = skill === 'dash' && inAir && h.airDashUsed ? null : takePress(h.buffer, skill, h.tick);
    if (press) return { skill, dir: press.dir, tick: press.tick };
  }
  return null;
}

/**
 * 發動技能：MP 不夠就不發動、不扣 MP，MP 條閃一下。按著方向就轉向那邊，沒按就轉向按下技能鍵時按著的方向。
 * 必殺技發動時要求全畫面白閃。發動不了回傳 null（按鍵已經用掉）
 */
function startSkill(h: HeroLogic, { skill, dir: pressDir }: SkillPress, input: HeroInput, dir: number, air: boolean): HeroOutput | null {
  const { move, cost } = SKILL_MOVE[skill];
  // 御劍術：畫面內沒有敵人就不發動、不扣 MP
  if (skill === 'superS' && !input.enemyInView) return null;
  if (h.mp < cost) {
    h.mpFlash = ticks(HERO.mpFlashMs);
    return null;
  }
  h.mp -= cost;
  breakWeb(h.web);
  face(h, dir || pressDir);
  if (skill === 'dash' && air) h.airDashUsed = true;
  h.slideV = 0;
  const out = startAttack(h, move, air, input);
  return SUPERS.has(move) ? { ...out, superFlash: true } : out;
}

/** 出招中的一個 tick；招式結束時回傳 null，讓這個 tick 照一般狀態處理 */
function attacking(h: HeroLogic, input: HeroInput, dir: number): HeroOutput | null {
  const a = h.attack!;
  a.t++;
  if (a.air && !a.landed && input.onGround && input.vy >= 0) {
    // 空中出招落地：剩下的招式在地面做完
    a.landed = true;
    h.carryVx = 0;
    touchDown(h);
  }
  const airDash = a.air && !a.landed;
  if (a.move === 'c_dash' && !airDash && !input.onGround && a.t < swingTicks(h.moves['hero/c_dash'])) {
    // 地面的裂空刃衝出平台邊緣：從這裡起就是空中的裂空刃，照原本的高度直飛
    takeoff(h, 0);
    h.state = HeroState.Attack;
    Object.assign(a, { air: true, landed: false, leftAt: a.t });
  }
  // 接劍：第一次看到飛劍回到手上，從這個 tick 起顯示接住格
  if (a.move === 's_catch' && input.swordHome) a.homeAt ??= a.t;
  if (a.move === 'c_dash') {
    const out = stopDash(h, a, input, dir);
    if (out) return out;
  }
  const frame = moveFrame(h, a.move, a.t);
  const recovering = !frame || frame.phase === 'recovery';
  const inAir = a.air && !a.landed && !input.onGround;
  const cancels = CANCEL[a.move];
  if (cancels) {
    // X、D 的預備、判定中按的技能記下來，進入收招就取消；收招中按的馬上取消。MP 不夠就照常做完
    a.queuedSkill ??= takeSkill(h, inAir, cancels);
    const { queuedSkill } = a;
    if (queuedSkill?.skill === 'dash') a.queuedX ??= h.buffer.find((b) => b.button === 'attack' && b.tick >= queuedSkill.tick);
    if (recovering && queuedSkill) {
      const out = startSkill(h, queuedSkill, input, dir, inAir);
      a.queuedSkill = null;
      if (out && a.queuedX && !(inAir && h.airAttackUsed)) h.attack!.stop = { slash: true, dir: a.queuedX.dir };
      if (out) return out;
    }
  }
  // 出招中任何時候按 X 都記下來；X3 沒有下一招，按鍵留在預先輸入裡，收招結束時還沒過期就接 X1
  const next = NEXT[a.move];
  if (next && !a.queued && !a.queuedJump && takeBuffered(h.buffer, 'attack', h.tick)) a.queued = true;
  // X 連段中按的 Z 也記下來；在空中是二段跳，用過了就留在預先輸入裡。招式剛做完的那個 tick 交給一般的處理
  if (isX(a.move) && frame && (input.onGround || !h.doubleJumped) && !a.queuedJump) a.queuedJump = takeBuffered(h.buffer, 'jump', h.tick);

  // X 的收招在地面時，按著反方向就取消；連按兩下的話，先按好的下一招也放棄
  const turnBack = isX(a.move) && frame?.phase === 'recovery' && input.onGround && dir === -h.facing;
  if (turnBack && h.run.runDir === dir) a.queued = false;

  // 空中揮砍期間：垂直速度照較小的重力變化
  if (isX(a.move) && a.air && !a.landed && frame && frame.phase !== 'recovery') {
    h.airVy = Math.min(HERO.maxFallSpeed, h.airVy + (GRAVITY * HERO.airSlashGravity) / TICK_HZ);
  }
  if (next && a.queued && recovering) {
    // 接招的那一刻按著反方向就轉過去；地面還在滑行時不轉
    if (dir === -h.facing) {
      if (inAir) airTurn(h);
      else if (h.slideV === 0) face(h, dir);
    }
    const out = startAttack(h, next, inAir, input);
    h.attack!.queuedJump = a.queuedJump;
    return out;
  }
  // 直接起跳，不繞回一般的處理：先按 Z、再按的 X 要等跳起來才出
  if (a.queuedJump && recovering) {
    endAttack(h, a, input);
    if (!input.onGround) return air(h, input, dir, doubleJump(h));
    if (h.state === HeroState.Idle) steer(h, dir);
    return jump(h, input, dir);
  }
  if (turnBack) {
    // 地面的 X 要等原本的收招時間過完，不然砍完點一下反方向就能跳過收招
    h.xReadyAt = h.tick + lengthOf(h.moves[`hero/${a.move}`]) - a.t;
    endAttack(h, a, input);
    return null;
  }
  // 御劍術：擲劍做完時，飛劍已經在飛回或回到手上就接劍，否則換成操控姿勢；操控中飛劍開始飛回就接劍
  const swordBack = input.swordReturning || input.swordHome;
  if (a.move === 's_throw' && !frame) return switchMove(h, swordBack ? 's_catch' : 's_control', input);
  if (a.move === 's_control' && swordBack) return switchMove(h, 's_catch', input);
  // 擲劍進入出手格的那個 tick 放出飛劍
  if (a.move === 's_throw' && !a.thrown && frame === roleFrame(h.moves['hero/s_throw'], 'release')) {
    a.thrown = true;
    return { ...attackOutput(h, input), throwSword: true };
  }
  if (frame) return attackOutput(h, input);
  endAttack(h, a, input);
  return null;
}

/**
 * 突刺中按 C：跳到收招停下；按 X：停下出 X1，方向照按著的，沒按就照按下 X 時的。至少突刺 1 個 tick。
 * 碰著敵人就照樣突刺，穿過去才停；打中的那一刻還在敵人面前，命中停頓中按 X 就是原地接，按反方向＋X 才穿過去回頭砍。預備中按的 C 不算，連點兩下才不會一出招就停；空中 X 用過就不能用 X 停。
 * 出 X1 時回傳它的結果，其他時候回傳 null，照常做 C
 */
function stopDash(h: HeroLogic, a: Attack, input: HeroInput, dir: number): HeroOutput | null {
  const g = h.moves['hero/c_dash'];
  const start = phaseTicks(g, ['startup']);
  const end = swingTicks(g);
  if (a.t > end) return null;
  if (a.t < end) {
    const again = takeBuffered(h.buffer, 'dash', h.tick);
    if (a.t <= start) return null;
    const slash = !input.onGround && h.airAttackUsed ? null : takePress(h.buffer, 'attack', h.tick);
    if (slash) a.stop = { slash: true, dir: slash.dir };
    else if (again) a.stop ??= { slash: false, dir: 0 };
    if (!a.stop) return null;
    if (input.touching()) {
      a.dashThrough = true;
      return null;
    }
    if (a.stop.slash && !a.dashThrough && (dir || a.stop.dir) === -h.facing) {
      const { rawGap } = dashSpace(h, input, 0);
      if (rawGap >= 0 && rawGap < DASH.near) return null;
    }
  }
  if (!a.stop?.slash) {
    a.t = end;
    return null;
  }
  const aim = dir || a.stop.dir;
  endAttack(h, a, input);
  face(h, aim);
  h.carryVx = 0;
  return startAttack(h, 'x1', !input.onGround, input);
}

/** 招式結束或收招被取消：回到空中、滑行或待機 */
function endAttack(h: HeroLogic, a: Attack, input: HeroInput) {
  h.attack = null;
  if (!input.onGround) {
    // 地面招式被帶出平台邊緣：照一般重力掉下來，做完時在空中就照走出邊緣進入空中（沒有 coyote time）
    if (!a.air || a.landed) takeoff(h, 0);
    h.state = HeroState.Air;
  } else {
    // 招式結束時還在滑，就回到滑行；往背後滑的到此為止
    h.slideV = Math.max(0, h.slideV);
    h.state = h.slideV > 0 ? HeroState.Slide : HeroState.Idle;
  }
}

/** 同一次施放換到下一個動作（御劍術的擲劍 → 操控 → 接劍） */
function switchMove(h: HeroLogic, move: Move, input: HeroInput): HeroOutput {
  h.attack = { ...h.attack!, move, t: 0 };
  // 換成接劍時飛劍已經回到手上：直接顯示接住格
  if (move === 's_catch' && input.swordHome) h.attack.homeAt = 0;
  return attackOutput(h, input);
}

/** 某幾段（預備、判定、收招）合計的 tick 數 */
const phaseTicks = (g: ArtGroup, phases: ArtFrame['phase'][]) =>
  (g.frames ?? []).filter((f) => phases.includes(f.phase)).reduce((n, f) => n + f.hold, 0) * ticksPerHold(g);
/** 揮砍期間（預備＋判定）的 tick 數 */
const swingTicks = (g: ArtGroup) => phaseTicks(g, ['startup', 'active']);

function attackOutput(h: HeroLogic, input: HeroInput): HeroOutput {
  const a = h.attack!;
  const g = h.moves[`hero/${a.move}`];
  const frame = moveFrame(h, a.move, a.t);
  if (a.move === 'c_dash') return dashOutput(h, input, g, frame);
  // 其餘是必殺技：原地施放；在空中就滯空，施放完才下落
  if (!isX(a.move)) {
    const spawnBeam = a.move === 'a_slash' && a.t === beamSpawnTick(g);
    return a.air && !a.landed ? { vx: 0, vy: 0, gravity: false, spawnBeam } : { vx: 0, vy: null, gravity: true, spawnBeam };
  }
  const spawnWave = a.move === 'x3' && activeStarts(h, a);
  const swinging = frame !== undefined && frame.phase !== 'recovery';
  // X2、X3 往前踏：判定開始前一點起步，等減速到判定結束剛好停下（left＝還剩幾個 tick）；每個 tick 的位移加起來就是 lunge
  const lungeTicks = Math.min(swingTicks(g), phaseTicks(g, ['active']) + ticks(HERO.lungeLeadMs));
  const left = swingTicks(g) - a.t;
  const lunge = swinging && left <= lungeTicks ? ((HERO.lunge[a.move] * (2 * left - 1)) / lungeTicks ** 2) * TICK_HZ : 0;
  const inAir = a.air && !a.landed;
  // 空中保持出招當下的水平速度、地面的滑行，都和往前相加，再一起和前方的敵人保持間距
  const vx = xMove(h, input, lunge, inAir ? h.facing * h.carryVx : h.slideV, inAir);
  if (inAir) {
    // 空中：揮砍期間垂直速度由邏輯算（重力較小），X2、X3 微幅往上帶，像在空中往前游
    if (!swinging) return { vx, vy: null, gravity: true, spawnWave };
    const lift = (HERO.lift[a.move] / swingTicks(g)) * TICK_HZ;
    return { vx, vy: h.airVy - lift, gravity: false, spawnWave };
  }
  return { vx, vy: null, gravity: true, spawnWave };
}

/**
 * X 出招期間這個 tick 的水平速度：往前（lunge）加上原本就有的速度（carry，沿著面向，都是 px/s），
 * 只走到和前方的敵人剩一段間距為止，敵人太近就往後退。地面的滑行被擋住就結束，和撞牆一樣：招式結束後不會再滑進敵人
 */
function xMove(h: HeroLogic, input: HeroInput, lunge: number, carry: number, inAir: boolean): number {
  const s = h.attack!.xm!;
  const space = input.xSpace();
  const q: XMoveQuery = {
    hero: space.hero,
    facing: h.facing,
    enemies: space.enemies,
    step: lunge / TICK_HZ,
    extraStep: carry / TICK_HZ,
    remaining: s.remaining,
    backRoom: space.backRoom,
    spacing: X_SPACING.gap,
    lookaheadMs: X_SPACING.lookaheadMs,
    maxPushPerTick: X_SPACING.pushSpeed / TICK_HZ,
  };
  let r = resolveXMove(q);
  // 在地面往背後滑：那一側的敵人也只滑到剩一段間距為止，但不會被牠往前推
  if (!inAir && r.mode === 'free' && h.facing * r.dx < 0) {
    const behind = resolveXMove({ ...q, facing: h.facing > 0 ? -1 : 1, step: 0, extraStep: Math.abs(r.dx), remaining: 0, backRoom: 0 });
    if (behind.mode !== 'free') r = { ...behind, remaining: r.remaining };
  }
  if (r.mode !== 'free') h.slideV = 0;
  s.remaining = r.remaining;
  const along = h.facing * r.dx;
  if (along > 0) s.moved += along;
  else s.pushed -= along;
  s.mode = r.mode;
  s.gap = r.gap;
  s.targetId = r.targetId;
  if (!s.modes.includes(r.mode)) s.modes.push(r.mode);
  s.minGap = Math.min(s.minGap, r.rawGap);
  return r.dx * TICK_HZ;
}

/**
 * 裂空刃：預備與收招不動；判定期間（突刺）照落點等速移動，速度在判定開始時算好。
 * 第一步會撞上前方的敵人就先停在牠面前：命中停頓時小悠還在牠前面，接得到斬擊。劍尖搆得比一步遠，之後才碰到的敵人都是先打中。
 * 空中的（包括從地面衝出平台邊緣的）：預備與突刺期間不受重力、不往下掉，收招期間照一般重力下落
 */
function dashOutput(h: HeroLogic, input: HeroInput, g: ArtGroup, frame: ArtFrame | undefined): HeroOutput {
  const a = h.attack!;
  const active = frame?.phase === 'active';
  let vx = 0;
  if (active) {
    const first = a.dashGone === undefined;
    a.dashGone ??= 0;
    a.dashV ??= (input.dashReach(h.facing, a.dashGone) / (swingTicks(g) - a.t)) * TICK_HZ;
    vx = h.facing * a.dashV;
    const r = first ? dashSpace(h, input, a.dashV / TICK_HZ) : null;
    if (r && r.mode !== 'free') {
      vx = r.dx * TICK_HZ;
      a.dashV = undefined;
    }
    a.dashGone += (h.facing * vx) / TICK_HZ;
  }
  // 離開地面的那個 tick 已經被重力往下帶了一步，補回來：不然對面一樣高的平台會踩不到、撞在邊上
  if (a.air && !a.landed && frame?.phase !== 'recovery') return { vx, vy: a.t === a.leftAt ? -GRAVITY / TICK_HZ : 0, gravity: false };
  return { vx, vy: null, gravity: true };
}

/** 突刺往前 step px 時和前方的敵人保持 X 出招的間距：這一步走多少、離牠多遠 */
function dashSpace(h: HeroLogic, input: HeroInput, step: number) {
  const { hero, enemies, backRoom } = input.xSpace();
  return resolveXMove({
    hero, facing: h.facing, enemies, step, extraStep: 0, remaining: step,
    backRoom, spacing: X_SPACING.gap, lookaheadMs: 0, maxPushPerTick: Math.max(step, X_SPACING.gap),
  });
}

/** X1～X3（地面與空中）的揮劍音效在這個 tick 播：第一個判定格的 swingLeadTicks 前，預備比這短就在招式開始時；揮空也播 */
export function swingSoundDue(h: HeroLogic): boolean {
  const a = h.attack;
  if (!a || !isX(a.move)) return false;
  let first = 0;
  for (let f = moveFrame(h, a.move, 0); f && f.phase !== 'active'; f = moveFrame(h, a.move, ++first));
  return a.t === Math.max(0, first - SFX_MIX.swingLeadTicks);
}

/** 判定中的那一格：招式、是不是空中招、格名；不在判定期間是 null */
export function activeFrame(h: HeroLogic): { move: Move; air: boolean; file: string } | null {
  const a = h.attack;
  if (!a) return null;
  const frame = moveFrame(h, a.move, a.t);
  return frame?.phase === 'active' ? { move: a.move, air: a.air && !a.landed, file: frame.file } : null;
}

/** 在空中：跳躍、掉落，或還沒落地的空中招式 */
const airborne = (h: HeroLogic) => h.state === HeroState.Air || !!(h.attack?.air && !h.attack.landed);

function takeoff(h: HeroLogic, dir: number) {
  h.airSpeed = h.state === HeroState.Run ? HERO.runSpeed : HERO.walkSpeed;
  h.slideV = 0;
  h.airDir = dir;
  h.state = HeroState.Air;
  h.airTicks = 0;
  h.doubleJumpTicks = Infinity;
  h.coyoteTicks = 0;
  h.jumpCut = false;
  h.landTicks = 0;
}

/** 踩到地面：二段跳、空中 X、空中 C 都重置 */
function touchDown(h: HeroLogic) {
  h.doubleJumped = false;
  h.airAttackUsed = false;
  h.airDashUsed = false;
}

function land(h: HeroLogic) {
  h.state = h.slideV > 0 ? HeroState.Slide : HeroState.Idle;
  touchDown(h);
  h.landTicks = ticksPerHold(h.moves['hero/jump']);
}

/** 用掉這次離地的二段跳，回傳起跳速度 */
function doubleJump(h: HeroLogic): number {
  h.doubleJumped = true;
  h.jumpCut = false;
  h.doubleJumpTicks = 0;
  return h.web.on ? WEB_DOUBLE_JUMP_SPEED : DOUBLE_JUMP_SPEED;
}

/** 空中出招前轉身：帶著的水平速度改成往新方向 */
function airTurn(h: HeroLogic) {
  h.facing = h.facing > 0 ? -1 : 1;
  h.airSpeed = HERO.airTurnSpeed;
  h.slideV = 0;
  h.carryVx = h.facing * slowed(h, h.airSpeed);
}

/** 空中：按著方向才移動，轉向後降速；二段跳；上升中放開 Z 減速一次 */
function air(h: HeroLogic, input: HeroInput, dir: number, launch?: number): HeroOutput {
  const f = input.frame;
  if (launch === undefined) {
    const skill = takeSkill(h, true);
    const out = skill && startSkill(h, skill, input, dir, true);
    if (out) return out;
  }
  // 空中 X 每次離地一輪；用完後按的 X 留在預先輸入裡，還沒過期就在落地時出招。出招時保持當下（上一個 tick）的水平速度；按著反方向就先轉身，速度和一般的空中轉向一樣
  const press = launch === undefined && !h.airAttackUsed ? takePress(h.buffer, 'attack', h.tick) : null;
  if (press) {
    h.carryVx = h.lastVx;
    if ((dir || press.dir) === -h.facing) airTurn(h);
    return startAttack(h, 'x1', true, input);
  }
  let vy: number | null = launch === undefined ? null : -launch;
  if (vy === null && h.coyoteTicks > 0 && takeBuffered(h.buffer, 'jump', h.tick)) {
    h.coyoteTicks = 0;
    vy = -jumpSpeed(h);
  }
  if (vy === null && !h.doubleJumped && takeBuffered(h.buffer, 'jump', h.tick)) vy = -doubleJump(h);
  if (vy === null && !f.held.jump && !h.jumpCut && h.vy < 0) {
    h.jumpCut = true;
    vy = h.vy / 2;
  }
  if (dir) {
    if (h.airDir && dir !== h.airDir) h.airSpeed = HERO.airTurnSpeed;
    face(h, dir);
    h.slideV = 0;
  }
  return { vx: dir ? dir * slowed(h, h.airSpeed) : h.facing * h.slideV, vy, gravity: true };
}

/** 要顯示的動作；frame 有值時由邏輯指定格，沒有時由薄殼循環播放 */
export interface HeroView {
  anim: string;
  frame?: string;
}

/** 出招的格：空中（還沒落地）有空中版、滑行中出招有滑步版時，顯示那一版的同一格；時間照舊由原本的動作推進 */
function attackView(h: HeroLogic, a: Attack, frame: ArtFrame | undefined): HeroView {
  const anim = `hero/${a.move}`;
  const version = a.air && !a.landed ? `${anim}_air` : a.sliding ? `hero/run_${a.move}` : anim;
  const same = frame && h.moves[version]?.frames?.[h.moves[anim].frames?.indexOf(frame) ?? -1];
  return same ? { anim: version, frame: same.file } : { anim, frame: frame?.file };
}

/** 上升、下落速度在這之內顯示頂點那一格；固定門檻，手繪的跳躍格多了再改成照速度分段 */
const APEX_VY = 300;

export function heroView(h: HeroLogic): HeroView {
  const jump = (role: ArtFrame['role']): HeroView => ({
    anim: 'hero/jump',
    frame: h.moves['hero/jump'].frames?.find((f) => f.role === role)?.file,
  });
  switch (h.state) {
    case HeroState.Air: {
      const dj = h.moves['hero/double_jump'];
      if (h.doubleJumpTicks < lengthOf(dj)) return { anim: 'hero/double_jump', frame: frameAt(dj, h.doubleJumpTicks)?.file };
      if (h.airTicks < ticksPerHold(h.moves['hero/jump'])) return jump('takeoff');
      return jump(h.vy < -APEX_VY ? 'rise' : h.vy > APEX_VY ? 'fall' : 'apex');
    }
    case HeroState.Attack: {
      const a = h.attack!;
      const frame = moveFrame(h, a.move, a.t);
      if (a.landed && frame?.phase === 'recovery') return jump('land');
      return attackView(h, a, frame);
    }
    case HeroState.Hurt:
      return { anim: 'hero/hurt', frame: frameAt(h.moves['hero/hurt'], h.stateTicks)?.file ?? h.moves['hero/hurt'].frames?.at(-1)?.file };
    case HeroState.Dead:
      return { anim: 'hero/death', frame: frameAt(h.moves['hero/death'], h.stateTicks)?.file ?? h.moves['hero/death'].frames?.at(-1)?.file };
    case HeroState.Slide:
      // 跑步煞車還沒有圖，先借用落地格
      return jump('land');
    case HeroState.Doze: {
      // 打盹轉場播完才進打盹循環（循環交給薄殼播）
      const into = frameAt(h.moves['hero/doze_in'], h.stateTicks);
      return into ? { anim: 'hero/doze_in', frame: into.file } : { anim: 'hero/doze' };
    }
    case HeroState.Wake:
      return { anim: 'hero/wake', frame: frameAt(h.moves['hero/wake'], h.stateTicks)?.file ?? h.moves['hero/wake'].frames?.at(-1)?.file };
    case HeroState.Walk:
      return { anim: 'hero/walk' };
    case HeroState.Run:
      return { anim: 'hero/run' };
    default:
      return h.landTicks > 0 ? jump('land') : { anim: 'hero/idle' };
  }
}
