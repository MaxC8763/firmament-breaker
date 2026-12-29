// 雜兵的決策：受擊、霸體、死亡全部共用，測試雜兵的移動與出招也在這裡（森林怪物的在 forestLogic）。不 import phaser；數值依種類從 tuning 來，薄殼只負責套用結果
import { armorDamage, armored, newArmor, tickArmor, type Armor } from '../combat/armor';
import type { Rect } from '../combat/hitbox';
import { canDie, newTarget, type Target } from '../combat/attack';
import type { ArtFrame, ArtGroup } from '../data/manifest';
import { abyssHarm, newAbyss, settleAbyss, tickAbyss, type Abyss } from './abyssLogic';
import { ENEMIES, ENEMY, FOREST, GROUND_Y, TICK_HZ, ticks, type EnemyKind, type FoeSfx } from '../data/tuning';
import { airborne, forestAttacking, forestFrame, forestHit, harmless, isForest, openingCool, tickForest, type ForestMove } from './forestLogic';
import { frameAt } from './heroLogic';
import { isPillar, tickPillar } from './pillarLogic';
import { biteHit, isSpider, spiderAttacking, spiderFrame, tickSpider, type Sense } from './spiderLogic';

export enum EnemyState {
  Idle,
  Walk,
  /** 出招中（砲手的射擊、重甲兵的揮擊）：格照攻擊動作 meta 的 hold／phase 推進 */
  Attack,
  /** 受擊硬直，往後退 */
  Hurt,
  /** HP 歸零，維持受擊反應，等打它的攻擊都結束 */
  Dying,
  /** 播死亡動畫 */
  Death,
  /** 死亡動畫播完，從場上移除 */
  Gone,
}

export interface EnemyLogic extends Target {
  kind: EnemyKind;
  /** 異空擬體：仿照這種怪物的紅黑色複製品，數值與行動都和原版一樣，倒下時融化 */
  mimic: boolean;
  state: EnemyState;
  /** 腳底的 x，薄殼每個 tick 寫入 */
  x: number;
  /** 腳底的 y，薄殼每個 tick 寫入；比 floor 高就是在空中 */
  y: number;
  /** 站的地方的 y：地面，或單向平台的上緣 */
  floor: number;
  /** 腳底中心最左、最右走得到哪：站在平台上、或在礦山裡的才有 */
  roam: { left: number; right: number } | null;
  /** 礦山的蜘蛛看到的周遭；平地是 null */
  sense: Sense | null;
  /** 從平台上的異空柱生出來，還沒下到地面 */
  descend: boolean;
  /** 被彈回來的黏網纏住：變慢、不再噴網，不會解除 */
  webbed: boolean;
  /** 1＝面向右、−1＝面向左 */
  facing: 1 | -1;
  /** 目前狀態還剩幾個 tick（硬直、死亡動畫） */
  ticks: number;
  /** 被擊退的水平速度（px/s，+＝往右） */
  knockVx: number;
  /** 擊退還剩幾個 tick：硬直比較久時，退完就站在原地 */
  knockTicks: number;
  /** 死亡動畫的長度（tick） */
  deathTicks: number;
  /** 攻擊動作的 meta；小兵沒有 */
  attack?: ArtGroup;
  /** 長衝刺動作的 meta；只有頭目有 */
  charge?: ArtGroup;
  /** 暈住的動作 meta：角兔頭目是撞牆之後倒地、甩頭起身，史萊姆王是落地之後的那一張 */
  stun?: ArtGroup;
  /** 融化突襲的動作 meta；只有異空角兔頭目有 */
  burst?: ArtGroup;
  /** 泰山壓頂的動作 meta；只有史萊姆王有 */
  slam?: ArtGroup;
  /** 噴網的動作 meta；只有礦坑蜘蛛有 */
  spit?: ArtGroup;
  /** 出招後經過的 tick；木樁是開始晃之後 */
  attackT: number;
  /** 砲手：主角在射程內經過的 tick，滿了就射；重甲兵：還要幾個 tick 才能再揮；異空柱：距上次生怪經過的 tick */
  timer: number;
  /** 異空柱：生過幾隻 */
  spawned: number;
  /** 剛從異空柱冒出來，還要站在原地幾個 tick；這段時間不傷人 */
  emerge: number;
  /** 森林怪物：這一下小跳經過幾個 tick */
  hopT: number;
  /** 森林怪物、蜘蛛：正在出的招；沒在出招是 null */
  move: ForestMove | null;
  /** 森林怪物：每一招還要幾個 tick 才能再出，順序同數值裡的 attacks */
  cool: number[];
  /** 森林怪物：被破甲之後還要站在原地幾個 tick 才能行動，破甲期間不倒數 */
  wake: number;
  /** 深淵巨蛛的招式與姿勢；其他的是 null */
  abyss: Abyss | null;
  /** 從天花板掉下來，還沒落地 */
  falling: boolean;
  /** 霸體；armorHits 是 0 的雜兵沒有霸體 */
  armor: Armor;
  /** 這次攻擊打中主角了沒：一次攻擊只打中一次 */
  swingHit: boolean;
  /** 必殺技的靜止中：邏輯不前進（移動、計時、破甲時間都停），被打的硬直等解除才生效 */
  frozen: boolean;
  /** 靜止中被打：解除時才硬直，用這個速度擊退、硬直這麼多 tick；沒有是 null */
  pendingHurt: { vx: number; ticks: number } | null;
}

/** 一個 tick 的結果：水平速度；vy＝這個 tick 起跳的垂直速度（沒給就照重力）；y＝腳底直接放在這個高度，不照重力；shoot＝這個 tick 該生成彈丸（砲手到了發射格、毒液史萊姆吐球）；wall＝長衝刺在這個 tick 撞牆、泰山壓頂落地，畫面要震動；spawn＝異空柱在這個 tick 生第幾隻（0 起算）；drop＝巨蛛敲了一下天花板；sfx＝這個 tick 要播的音效；dust＝重擊在這個 tick 打到地面，揚塵的中心與打到的寬度 */
export interface EnemyOutput {
  vx: number;
  vy?: number;
  y?: number;
  shoot?: boolean;
  wall?: boolean;
  spawn?: number;
  drop?: boolean;
  sfx?: FoeSfx;
  dust?: { x: number; y: number; width: number };
}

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
  cool: isForest(kind) ? openingCool(kind) : kind === 'mine_spider' ? [0, 0] : kind === 'abyss_spider' ? [0, 0, 0] : [],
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
export const melts = (e: EnemyLogic) => e.mimic || e.kind === 'void_rabbit';

/**
 * 被打中（damaged＝這一段有造成傷害；命中但不計段是 false）：硬直、往 dir 擊退，正在做的攻擊中斷、砲手的計時重來；
 * knockback＝擊退的距離，在 hurtMs 內等速退完；接連被打中時，擊退以最後一下為準，硬直取剩下的和這一下的較長的；
 * HP 已歸零就進入待死亡。霸體中只扣血：不硬直、不被擊退、出招照常；造成傷害的段才計入霸體段數，打破霸體的那一擊照正常受擊，但硬直 breakStaggerMs。
 * 靜止中：傷害照算（呼叫前已經扣了）、姿勢不變，解除靜止才硬直，被打幾次都只硬直一次
 */
export function hurtEnemy(e: EnemyLogic, dir: number, damaged = true, knockback: number = ENEMY.knockback): void {
  if (e.state === EnemyState.Death || e.state === EnemyState.Gone) return;
  if (e.kind === 'dummy') {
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
  // 柱子不硬直、不被擊退：只有打碎時才有反應
  if (isPillar(e)) {
    if (!e.dying) return;
    knockback = 0;
  }
  // 巨蛛太重，推不動；趴著的時候再被打，也不會比較晚起來
  if (e.abyss) knockback = 0;
  let hurtTicks = e.abyss ? 0 : ticks(ENEMY.hurtMs);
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

/** 硬直中與待死亡的雜兵、異空柱、木樁、剛冒出來的擬體不造成碰撞傷害；霸體中被打不會硬直，所以照樣有碰撞傷害 */
export const enemyHarmful = (e: EnemyLogic) => !isPillar(e) && e.kind !== 'dummy' && e.emerge === 0 && (e.state === EnemyState.Idle || e.state === EnemyState.Walk || e.state === EnemyState.Attack);

/** 出招中顯示哪一格；不在出招是 undefined */
export const attackFrame = (e: EnemyLogic): ArtFrame | undefined => {
  if (e.state !== EnemyState.Attack || !e.attack) return undefined;
  if (e.abyss) return undefined;
  if (isSpider(e)) return spiderFrame(e);
  return isForest(e.kind) ? forestFrame(e) : frameAt(e.attack, e.attackT);
};

/** 這個 tick 碰到主角會造成多少傷害；attack＝算出招打中（一次攻擊只算一次），boxes＝碰到哪裡才算（沒給就是被打的範圍）。碰到也沒事是 null */
export function contact(e: EnemyLogic): { damage: number; attack: boolean; boxes?: Omit<Rect, 'type'>[] } | null {
  if (e.abyss) return abyssHarm(e);
  if (!enemyHarmful(e) || harmless(e)) return null;
  const damage = isSpider(e) ? biteHit(e) : forestHit(e);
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
      if (e.abyss) return tickAbyss(e, heroX - e.x, heroInReach);
      if (isSpider(e)) return spiderAttacking(e, heroX - e.x);
      return isForest(e.kind) ? forestAttacking(e, heroX - e.x) : attacking(e);
  }
  const dx = heroX - e.x;
  if (e.abyss) return tickAbyss(e, dx, heroInReach);
  if (isPillar(e)) return tickPillar(e, dx, heroInReach);
  if (e.kind === 'dummy') {
    e.ticks = Math.max(0, e.ticks - 1);
    e.attackT++;
    return { vx: 0 };
  }
  if (e.emerge > 0) {
    e.emerge--;
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  if (isSpider(e)) return tickSpider(e, dx, heroInReach);
  if (isForest(e.kind)) return tickForest(e, dx, heroInReach);
  switch (e.kind) {
    case 'gunner':
      return gunner(e, dx);
    case 'heavy':
      return heavy(e, dx, heroInReach);
    default:
      return chase(e, dx, ENEMIES.grunt.chaseRange, ENEMIES.grunt.speed);
  }
}

/** 重甲兵：朝主角走；主角在揮擊範圍內、距上次揮擊滿 swingEveryMs 就揮 */
function heavy(e: EnemyLogic, dx: number, heroInReach: boolean): EnemyOutput {
  if (heroInReach && e.timer === 0) {
    if (dx) e.facing = dx > 0 ? 1 : -1;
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
  e.facing = dx > 0 ? 1 : -1;
  return { vx: e.facing * speed };
}

/** 砲手：不動、面向主角那側；主角在射程內滿 intervalMs 就出招，射擊動作的發射格生成彈丸 */
function gunner(e: EnemyLogic, dx: number): EnemyOutput {
  if (dx) e.facing = dx > 0 ? 1 : -1;
  if (Math.abs(dx) > ENEMIES.gunner.range) e.timer = 0;
  else if (++e.timer >= ticks(ENEMIES.gunner.intervalMs)) {
    e.state = EnemyState.Attack;
    e.attackT = 0;
    e.timer = 0;
  }
  return { vx: 0 };
}

/** 出招中：照攻擊動作的格推進，出招期間不動；播完回到待機。砲手的計時在出招中照樣算，兩發之間剛好 intervalMs */
function attacking(e: EnemyLogic): EnemyOutput {
  e.attackT++;
  if (e.kind === 'gunner') e.timer++;
  const frame = attackFrame(e);
  if (!frame) {
    e.state = EnemyState.Idle;
    return { vx: 0 };
  }
  const firstActive = frame.phase === 'active' && frameAt(e.attack!, e.attackT - 1)?.phase !== 'active';
  return { vx: 0, shoot: e.kind === 'gunner' && firstActive };
}

/** 死亡動畫的長度：meta 的 hold 合計換成 tick */
export const holdTicks = (holds: number[], fps: number) => (holds.reduce((a, b) => a + b, 0) * TICK_HZ) / fps;
