// 雜兵的決策：受擊、霸體、死亡全部共用，每一種怎麼行動查 BRAINS；測試雜兵的移動與出招也在這裡（森林怪物的在 forestLogic）。不 import phaser；數值依種類從 tuning 來，薄殼只負責套用結果
import { armorDamage, armored, newArmor, tickArmor } from '../combat/armor';
import type { Rect } from '../combat/hitbox';
import { canDie, newTarget } from '../combat/attack';
import { turnTo } from '../combat/motion';
import type { Projectile } from '../combat/projectile';
import { FOES, type Foe } from '../data/foes';
import type hitboxes from '../data/hitboxes.json';
import { frameAt, type ArtFrame, type ArtGroup } from '../data/manifest';
import { abyssHarm, newAbyss, settleAbyss, tickAbyss } from './abyssLogic';
import { ENEMIES, ENEMY, FOREST, GROUND_Y, TICK_HZ, ticks, type EnemyKind, type ForestKind } from '../data/tuning';
import { airborne, attackAction, forestAttacking, forestFrame, forestHit, harmless, isForest, openingCool, spitBall, tickForest } from './forestLogic';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyState';
import { isPillar, tickPillar } from './pillarLogic';
import { biteHit, spiderAction, spiderAttacking, spiderFrame, tickSpider, webBall } from './spiderLogic';

/** 一種行動方式要會的事 */
interface Brain {
  /** 站著、走著時的一個 tick；may＝准不准出招 */
  act: (e: EnemyLogic, dx: number, may: boolean) => EnemyOutput;
  /** 出招中的一個 tick */
  attack: (e: EnemyLogic, dx: number, may: boolean) => EnemyOutput;
  /** 出招播哪個動作 */
  action: (e: EnemyLogic) => string;
  /** 出招顯示哪一格 */
  frame: (e: EnemyLogic) => ArtFrame | undefined;
  /** 現在碰到主角算不算出招打中：算的話是多少傷害，不算是 null */
  strike: (e: EnemyLogic) => number | null;
  /** 剛出現時，每一招還要等幾個 tick */
  cool: (kind: EnemyKind) => number[];
}

/** 只有一個攻擊動作、照 meta 的格播完的；不出招的也用這一套 */
const plain = {
  attack: (e: EnemyLogic) => attacking(e),
  action: () => 'attack',
  frame: (e: EnemyLogic) => frameAt(e.attack!, e.attackT),
  strike: () => null,
  cool: () => [],
};

const BRAINS: Record<Foe['brain'], Brain> = {
  grunt: { ...plain, act: (e, dx) => chase(e, dx, ENEMIES.grunt.chaseRange, ENEMIES.grunt.speed) },
  gunner: { ...plain, act: gunner, attack: shooting },
  heavy: { ...plain, act: heavy },
  dummy: { ...plain, act: sway },
  pillar: { ...plain, act: tickPillar },
  forest: { act: tickForest, attack: forestAttacking, action: attackAction, frame: forestFrame, strike: forestHit, cool: (kind) => openingCool(kind as ForestKind) },
  spider: { act: tickSpider, attack: spiderAttacking, action: spiderAction, frame: spiderFrame, strike: biteHit, cool: () => [0, 0] },
  // 用部件拼的，沒有一格一格的圖
  abyss: { ...plain, act: tickAbyss, attack: tickAbyss, frame: () => undefined, cool: () => [0, 0, 0] },
};
const brainOf = (kind: EnemyKind) => BRAINS[FOES[kind].brain];

type Boxes = typeof hitboxes.enemies;
/** 會射東西的怪物：判定框有 bullet 的那幾種 */
export type Shooter = { [K in EnemyKind]: Boxes[K] extends { bullet: object } ? K : never }[EnemyKind];
interface Shot {
  /** 從哪裡出來、怎麼飛 */
  fire: (e: EnemyLogic, hero: { x: number; y: number }) => Projectile;
  /** 射出的音效；出招的動作自己有音效的不用 */
  sfx?: 'gunner_shot';
  /** 黏網：不傷人，會纏住 */
  web: boolean;
  /** 打到地形會濺開 */
  splash: boolean;
}
/** 每一種射出的東西 */
export const SHOTS: Record<Shooter, Shot> = {
  gunner: { fire: bolt, sfx: 'gunner_shot', web: false, splash: false },
  poison_slime: { fire: (e, hero) => spitBall(e, hero.x), web: false, splash: true },
  mine_spider: { fire: webBall, web: true, splash: true },
};

export const newEnemy = (kind: EnemyKind, x: number, deathTicks: number, attack?: ArtGroup, charge?: ArtGroup, stun?: ArtGroup): EnemyLogic => ({
  ...newTarget(ENEMIES[kind].hp),
  kind,
  mimic: false,
  state: EnemyState.Idle,
  x,
  y: GROUND_Y,
  floor: GROUND_Y,
  roam: null,
  sense: null,
  descend: false,
  webbed: false,
  facing: -1,
  ticks: 0,
  knockVx: 0,
  knockTicks: 0,
  deathTicks,
  attack,
  charge,
  stun,
  attackT: 0,
  timer: 0,
  spawned: 0,
  emerge: 0,
  hopT: 0,
  move: null,
  cool: brainOf(kind).cool(kind),
  wake: 0,
  abyss: kind === 'abyss_spider' ? newAbyss(x, GROUND_Y) : null,
  falling: false,
  armor: newArmor(ENEMIES[kind].armorHits),
  swingHit: false,
  frozen: false,
  pendingHurt: null,
});

/** 回到原點、解除警覺：換一份新的狀態，只留 HP、打過牠的攻擊、身上的蛛網 */
export function resetEnemy(e: EnemyLogic, home: { x: number; facing: 1 | -1 }): void {
  const { hp, hitBy, floor, roam, webbed } = e;
  Object.assign(e, newEnemy(e.kind, home.x, e.deathTicks, e.attack, e.charge, e.stun), { hp, hitBy, floor, roam, webbed, y: floor, facing: home.facing, mimic: e.mimic, burst: e.burst, slam: e.slam, spit: e.spit });
}

/** 用哪一組圖：enemies/<這個>/<動作> */
export const skinOf = (e: EnemyLogic) => (e.mimic ? `void_${e.kind}` : e.kind);

/** 倒下時融化，不播死亡動作 */
export const melts = (e: EnemyLogic) => e.mimic || FOES[e.kind].melts;

/**
 * 被打中（damaged＝這一段有造成傷害；命中但不計段是 false）：硬直、往 dir 擊退，正在做的攻擊中斷、砲手的計時重來；
 * knockback＝擊退的距離，在 hurtMs 內等速退完；接連被打中時，擊退以最後一下為準，硬直取剩下的和這一下的較長的；
 * HP 已歸零就進入待死亡。霸體中只扣血：不硬直、不被擊退、出招照常；造成傷害的段才計入霸體段數，打破霸體的那一擊照正常受擊，但硬直 breakStaggerMs。
 * 靜止中：傷害照算（呼叫前已經扣了）、姿勢不變，解除靜止才硬直，被打幾次都只硬直一次
 */
export function hurtEnemy(e: EnemyLogic, dir: number, damaged = true, knockback: number = ENEMY.knockback): void {
  if (e.state === EnemyState.Death || e.state === EnemyState.Gone) return;
  const { hit } = FOES[e.kind];
  if (hit === 'sway') {
    e.hp = ENEMIES.dummy.hp;
    e.dying = false;
    e.hitBy.clear();
    // 還在晃就接著晃，不重來：連續的刺擊每幾個 tick 一下，每次都從正中間開始會看不出來在晃
    if (e.ticks === 0) {
      e.attackT = 0;
      e.knockVx = dir;
    }
    e.ticks = ticks(ENEMIES.dummy.swayMs);
    return;
  }
  if (hit === 'brittle' && !e.dying) return;
  if (hit !== 'stagger') knockback = 0;
  // 推不動的：趴著的時候再被打，也不會比較晚起來
  let hurtTicks = hit === 'steady' ? 0 : ticks(ENEMY.hurtMs);
  if (!e.dying) {
    const { breakMs, breakStaggerMs } = ENEMIES[e.kind];
    if (damaged && armorDamage(e.armor, ticks(breakMs))) hurtTicks = ticks(breakStaggerMs);
    if (armored(e.armor)) return;
  }
  const vx = (dir * knockback) / (ENEMY.hurtMs / 1000);
  if (e.frozen) e.pendingHurt = { vx, ticks: Math.max(hurtTicks, e.pendingHurt?.ticks ?? 0) };
  else stagger(e, vx, hurtTicks);
}

function stagger(e: EnemyLogic, vx: number, hurtTicks: number) {
  e.ticks = e.state === EnemyState.Hurt ? Math.max(e.ticks, hurtTicks) : hurtTicks;
  e.state = e.dying ? EnemyState.Dying : EnemyState.Hurt;
  e.knockVx = vx;
  e.knockTicks = ticks(ENEMY.hurtMs);
  e.timer = 0;
}

/** 這個 tick 的擊退速度；退完是 0 */
const knock = (e: EnemyLogic) => (e.knockTicks-- > 0 ? e.knockVx : 0);

/** 木樁現在歪幾度（＋＝往右）：被打的方向先歪，來回晃、越晃越小 */
export function dummySway(e: EnemyLogic): number {
  const { swayMs, swayDeg } = ENEMIES.dummy;
  if (e.kind !== 'dummy' || e.ticks <= 0) return 0;
  return e.knockVx * swayDeg * (e.ticks / ticks(swayMs)) * Math.sin((e.attackT * 4 * Math.PI) / ticks(swayMs));
}

/** 硬直中與待死亡的雜兵、剛冒出來的擬體不造成碰撞傷害；霸體中被打不會硬直，所以照樣有碰撞傷害 */
export const enemyHarmful = (e: EnemyLogic) => FOES[e.kind].harmful && e.emerge === 0 && (e.state === EnemyState.Idle || e.state === EnemyState.Walk || e.state === EnemyState.Attack);

/** 出招中播哪個動作 */
export const attackMotion = (e: EnemyLogic) => brainOf(e.kind).action(e);
/** 出招中顯示哪一格；不在出招是 undefined */
export const attackFrame = (e: EnemyLogic) => (e.state === EnemyState.Attack && e.attack ? brainOf(e.kind).frame(e) : undefined);

/** 這個 tick 碰到主角會造成多少傷害；attack＝算出招打中（一次攻擊只算一次），boxes＝碰到哪裡才算（沒給就是被打的範圍）。碰到也沒事是 null */
export function contact(e: EnemyLogic): { damage: number; attack: boolean; boxes?: Omit<Rect, 'type'>[] } | null {
  if (e.abyss) return abyssHarm(e);
  if (!enemyHarmful(e) || harmless(e)) return null;
  const damage = brainOf(e.kind).strike(e);
  if (damage === null) return { damage: ENEMY.contactDamage, attack: false };
  return e.swingHit ? null : { damage, attack: true };
}

/** 重甲兵揮擊的判定格 */
export const swingActive = (e: EnemyLogic) => e.kind === 'heavy' && attackFrame(e)?.phase === 'active';

/**
 * heroInReach＝主角在揮擊範圍內（重甲兵的揮擊框碰到主角的 hurtbox），由場景算好傳進來；森林怪物自己看距離，這裡是准不准出招；異空柱是准不准生怪。
 * frozen＝必殺技的靜止中：什麼都不前進；解除後的第一個 tick 才套用靜止中被打的硬直
 */
export function tickEnemy(e: EnemyLogic, heroX: number, heroInReach = false, frozen = false): EnemyOutput {
  const out = decide(e, heroX, heroInReach, frozen);
  if (e.abyss && !frozen) settleAbyss(e);
  return out;
}

function decide(e: EnemyLogic, heroX: number, heroInReach: boolean, frozen: boolean): EnemyOutput {
  e.frozen = frozen;
  if (frozen) return { vx: 0 };
  if (e.pendingHurt !== null) {
    stagger(e, e.pendingHurt.vx, e.pendingHurt.ticks);
    e.pendingHurt = null;
  }
  if (e.armor.broken > 0 && isForest(e.kind)) e.wake = ticks(FOREST[e.kind].wakeMs ?? 0);
  else if (e.wake > 0) e.wake--;
  tickArmor(e.armor);
  if (e.kind === 'heavy' && e.timer > 0) e.timer--;
  e.cool = e.cool.map((t) => Math.max(0, t - 1));
  switch (e.state) {
    case EnemyState.Hurt:
      if (--e.ticks <= 0) e.state = EnemyState.Idle;
      return { vx: knock(e) };
    case EnemyState.Dying:
      // 在空中被打倒：先落地才倒下
      if (canDie(e) && !airborne(e)) {
        // 融化是場景另外播的，本體直接離場
        if (melts(e)) {
          e.state = EnemyState.Gone;
          return { vx: 0 };
        }
        e.state = EnemyState.Death;
        e.ticks = e.deathTicks;
        return isPillar(e) ? { vx: 0, sfx: 'void_pillar_break' } : { vx: 0 };
      }
      return { vx: knock(e) };
    case EnemyState.Death:
      if (--e.ticks <= 0) e.state = EnemyState.Gone;
      return { vx: 0 };
    case EnemyState.Gone:
      return { vx: 0 };
    case EnemyState.Attack:
      return brainOf(e.kind).attack(e, heroX - e.x, heroInReach);
  }
  if (e.emerge > 0) {
    e.emerge--;
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  return brainOf(e.kind).act(e, heroX - e.x, heroInReach);
}

/** 木樁：站著不動，被打了就晃 */
function sway(e: EnemyLogic): EnemyOutput {
  e.ticks = Math.max(0, e.ticks - 1);
  e.attackT++;
  return { vx: 0 };
}

/** 重甲兵：朝主角走；主角在揮擊範圍內、距上次揮擊滿 swingEveryMs 就揮 */
function heavy(e: EnemyLogic, dx: number, heroInReach: boolean): EnemyOutput {
  if (heroInReach && e.timer === 0) {
    turnTo(e, dx);
    e.state = EnemyState.Attack;
    e.attackT = 0;
    e.timer = ticks(ENEMIES.heavy.swingEveryMs);
    e.swingHit = false;
    return { vx: 0 };
  }
  return chase(e, dx, ENEMIES.heavy.chaseRange, ENEMIES.heavy.speed);
}

/** 主角在水平 range 內就以 speed 朝主角走 */
function chase(e: EnemyLogic, dx: number, range: number, speed: number): EnemyOutput {
  e.state = Math.abs(dx) <= range ? EnemyState.Walk : EnemyState.Idle;
  if (e.state === EnemyState.Idle || dx === 0) return { vx: 0 };
  turnTo(e, dx);
  return { vx: e.facing * speed };
}

/** 砲手：不動、面向主角那側；主角在射程內滿 intervalMs 就出招，射擊動作的發射格生成彈丸 */
function gunner(e: EnemyLogic, dx: number): EnemyOutput {
  turnTo(e, dx);
  if (Math.abs(dx) > ENEMIES.gunner.range) e.timer = 0;
  else if (++e.timer >= ticks(ENEMIES.gunner.intervalMs)) {
    e.state = EnemyState.Attack;
    e.attackT = 0;
    e.timer = 0;
  }
  return { vx: 0 };
}

/** 砲手的彈丸：從腳底前方、上方出來，朝面向的方向水平飛 */
function bolt(e: EnemyLogic): Projectile {
  const { muzzleX, muzzleY, bulletSpeed, bulletDamage } = ENEMIES.gunner;
  return { x: e.x + e.facing * muzzleX, y: e.y - muzzleY, vx: (e.facing * bulletSpeed) / TICK_HZ, damage: bulletDamage };
}

/** 砲手出招中：計時照樣算，兩發之間剛好 intervalMs */
function shooting(e: EnemyLogic): EnemyOutput {
  e.timer++;
  return attacking(e, true);
}

/** 出招中：照攻擊動作的格推進，出招期間不動；播完回到待機。shoots＝第一個判定格要射出東西 */
function attacking(e: EnemyLogic, shoots = false): EnemyOutput {
  e.attackT++;
  const frame = attackFrame(e);
  if (!frame) {
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  const firstActive = frame.phase === 'active' && frameAt(e.attack!, e.attackT - 1)?.phase !== 'active';
  return { vx: 0, shoot: shoots && firstActive };
}
