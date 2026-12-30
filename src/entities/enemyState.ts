// 雜兵的狀態：每一種怪物的決策都讀寫它，所以自己一個檔、只匯入型別
import type { Armor } from '../combat/armor';
import type { Target } from '../combat/attack';
import type { ArtGroup } from '../data/manifest';
import type { EnemyKind, FoeSfx } from '../data/tuning';
import type { Abyss } from './abyssLogic';
import type { ForestMove } from './forestLogic';
import type { Sense } from './spiderLogic';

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

