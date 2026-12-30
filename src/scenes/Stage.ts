import Phaser from 'phaser';
import { addMp, hitSoundDue, multiHit, newAttack, strike, type AttackInstance, type HitResult } from '../combat/attack';
import { BEAM, BEAM_EMITTER, BEAM_LIFE, BEAM_PRE, BEAM_SCALE, beamBox as beamBoxAt, beamTexture, keyAt, type BeamKey } from '../combat/beam';
import { dashSpan, resolveDash, type Span } from '../combat/dash';
import { blackout, RETURN_END, RETURN_MOVE, safeAt, ventBox, ventPhase } from '../combat/hazards';
import { koAt, koCenter, koSfx } from '../combat/ko';
import { koLines } from './koLines';
import { moveRails, railAt, type Rail } from '../combat/mover';
import { MOVE_HIT } from '../combat/moves';
import { stepProjectile, type Projectile } from '../combat/projectile';
import { backRoom } from '../combat/resolveXMove';
import { dropped, footingAt, slide, solidsOf, wallsAt, zoneBox } from '../combat/terrain';
import { handPoint, newSword, stepSword, type Sword } from '../combat/sword';
import { hitVolume, mixTick, nextKey, type HitSound, type SfxVariants } from '../combat/sfx';
import { areaOf, attackShape, overlaps, toWorld, touches, type Area, type Box, type Circle, type HitboxData } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import { DIALOGUE, STAGE_TALK, type DialogueId, type Talk } from '../data/dialogue';
import type { Manifest } from '../data/manifest';
import { DEMO, DEMO_ROWS, demoFrame, litCaps, rowAt, TOUR_END, tourAt } from '../data/demo';
import { FOOD_KEY, take, type Food } from '../data/food';
import { DOOR, doorOf, doorOpen, FIRST_STAGE, levelStart, MINE_DOOR, nextEntry, PLATFORM_THICKNESS, ROUTE, STAGES, startOf, widthOf, type Entry, type MapData, type Platform, type StageData, type StageId } from '../data/maps';
import { talkOf } from '../data/npcs';
import { CAMERA, CAVE_FOLLOW_Y, DASH, bossOf, ENEMIES, GROUND_Y, HERO, KO, KO_SFX, MUSIC, MUSIC_GAIN, SFX_EVENTS, SFX_GAIN, SOUND, SPIDER_SFX, SUPER, SUPER_A, SUPER_D, SUPER_S, TICK_HZ, VENT, WALL_SHAKE, WAVE, ticks, type EnemyKind, type FoeSfx, type KoSfx, type Music, type SfxEvent } from '../data/tuning';
import { installDevTools } from '../dev/devTools';
import { abyssProne, abyssSpan, aiming, entering, roarMouth, roarOf, walkIn, watchArena } from '../entities/abyssLogic';
import { Enemy } from '../entities/Enemy';
import { contact, EnemyState, hurtEnemy, melts, swingActive } from '../entities/enemyLogic';
import { airborne, isForest, openingCool, spitBall } from '../entities/forestLogic';
import { isPillar, maySpawn, spawnKinds } from '../entities/pillarLogic';
import { isSpider, lookAround, webBall } from '../entities/spiderLogic';
import { Hero } from '../entities/Hero';
import { Npc, TALK_HINT, TALK_HINT_UP, TALK_RANGE } from '../entities/Npc';
import { activeFrame, casting, cutinProgress, dropInputs, eatItem, frameAt, HeroState, hurtHero, runDirection, skipToRecovery, spikeHero, standAgain, standFor, swingSoundDue, webHero, type Attack, type Move, type XSpace } from '../entities/heroLogic';
import { direction, followRate, noButtons, snapFrame, TICK_MS, type Button, type InputFrame } from '../input/input';
import { cleared, saveClear } from '../save';
import type { Dialogue, DialogueData } from './Dialogue';
import { CUTIN_PARTS, CUTIN_SIZE, drawCutin, type CutinLayers } from './cutin';
import { drawBossSilk, drawCave, drawRails, drawVents, dropShadow, showDrop } from './caveView';
import { keyHint, lightCaps } from './keyHint';
import { drawFog, drawMood, drawShafts, type Standing } from './mood';
import { drawAfterimage } from './afterimage';
import { drawDust, drawRings, DUST_TICKS } from './puffs';
import { FADE_MS, fadeOut } from './Title';

const HITBOXES = hitboxes as unknown as HitboxData;
const { storm } = SUPER_D;
const { beam } = SUPER_A;
/** 彈丸；kind＝誰射的，決定圖與判定框 */
type Bullet = { p: Projectile; kind: 'gunner' | 'poison_slime' | 'mine_spider'; sprite: Phaser.GameObjects.Sprite };

/** 跟著關卡停住、換場時清掉的音效：暴風圈的循環風聲、長條劍氣的風聲、打倒頭目的音效、深淵巨蛛自己的音效（其他音效都很短，照常播完） */
const STAGE_SOUNDS = ['storm', ...SFX_EVENTS.a_beam_wind.keys, ...KO_SFX, ...SPIDER_SFX];
/** 集中線的物件名稱：開發模式用來找它 */
export const KO_LINES = 'ko_lines';
/** 融化的動畫：哪一組圖、第一格畫成多高 */
export const MELT = { group: 'enemies/void_melt/melt', height: 300 };

/** 命中時播斬擊那一組音效的招式（裂空刃、旋風刀的斬擊照舊播 hit） */
const SLASH_HIT_MOVES: readonly Move[] = ['x1', 'x2', 'x3', 'a_slash'];

/** 道具被吃到的範圍（相對腳底）：和藥瓶的圖差不多大 */
const ITEM_BOX = { x: -32, y: -88, w: 64, h: 88 };

/**
 * 背景與地形的圖放多大：遠景放大到圖裡的地平線落在地面的高度；地面的圖塊放大一些；
 * platformBoard＝平台圖上半部那塊板子的高度（原圖 px），縮到平台的厚度
 */
const BACKDROP = { farScale: 1.45, midScale: 0.7, groundScale: 1.5, platformBoard: 40 };
/** 手繪那一套的大小：地面與平台的圖上方有突出的草，surface＝草皮上緣在圖上的 y；擺設的底部在每格由上往下 460 */
const PAINTED = { groundScale: 0.7, groundSurface: 300, tuft: 11, platformScale: 0.4, platformSurface: 7, propScale: 0.45, propBase: 460, decorScale: 0.6 };

/** 門上面的「↑」 */
const UP = { fontFamily: 'sans-serif', fontSize: '72px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 8 };

/** 頭目的血條：畫面上方中央 */
const BOSS_BAR = { y: 40, w: 800, h: 26 };
/** HUD 的位置與大小（畫面座標） */
const HUD = { x: 48, hpY: 40, hpWidth: 480, mpY: 84, mpWidth: 360 };

/** 旋風刀的暴風圈：往 dir 前進，對碰到的敵人多段傷害，碰到敵方彈丸就反射 */
export interface Storm {
  sprite: Phaser.GameObjects.Sprite;
  /** 發動時的面向：擊退的方向 */
  dir: 1 | -1;
  age: number;
  attack: AttackInstance;
}

/** 爆破疾風斬的長條劍氣：固定在生成的位置（施放時的腳底 x、y 與面向）；age＝生成後第幾個 tick */
export interface Beam {
  /** 放在發射點，放大到遊戲的大小；面向左時左右鏡射 */
  view: Phaser.GameObjects.Container;
  /** 依序畫：風眼在發射點右邊的部分、束身、白齒 ×4、風眼在發射點左邊的部分 */
  parts: Phaser.GameObjects.Image[];
  x: number;
  y: number;
  dir: 1 | -1;
  age: number;
  attack: AttackInstance;
}

/**
 * 照時間表的一格擺好長條劍氣的每張圖：位置是相對發射點、面向右的圖 px（容器負責放大與鏡射）。
 * 風眼切成發射點左右兩半，白齒只畫發射點與前端之間的欄
 */
function showBeam(parts: Phaser.GameObjects.Image[], k: BeamKey) {
  const [eyeRight, body, ...rest] = parts;
  const eyeLeft = rest.pop()!;
  const place = (image: Phaser.GameObjects.Image, name: string | null, dx = 0, alpha = 1) => {
    image.setVisible(name !== null);
    if (name === null) return null;
    const f = BEAM.frames[name];
    image.setTexture(beamTexture(f.page), name).setPosition(dx + f.at[0], f.at[1]).setAlpha(alpha);
    return f;
  };
  place(body, k.body);
  const eye = place(eyeRight, k.eye, 0, k.eyeAlpha);
  place(eyeLeft, k.eye, 0, k.eyeAlpha);
  if (eye) {
    const [, , w, h] = eye.rect;
    const cut = Math.min(Math.max(-eye.at[0], 0), w);
    eyeRight.setCrop(cut, 0, w - cut, h);
    eyeLeft.setCrop(0, 0, cut, h);
  }
  rest.forEach((image, i) => {
    const c = k.crests[i];
    const f = place(image, c?.frame ?? null, c?.x, c?.alpha);
    if (f) image.setCrop(c.from, 0, c.to - c.from, f.rect[3]);
  });
}

/** 飛劍追擊的對象：刺 hurtbox 的中心 */
interface SwordFoe {
  e: Enemy;
  readonly x: number;
  readonly y: number;
  readonly dying: boolean;
}

/** 御劍術的飛劍：只打目前的目標，刺完飛回手上 */
export interface FlyingSword {
  s: Sword<SwordFoe>;
  sprite: Phaser.GameObjects.Sprite;
  attack: AttackInstance;
}

/** 命中時發給開發模式的事件：(雜兵, 結果, 這一段的傷害, 攻擊實例) */
export const HIT_EVENT = 'hit';
/** 播音效時發給開發模式的事件：(音效的鍵) */
export const SOUND_EVENT = 'sound';
/** 飛劍轉向時十字閃光的圖（atlas 的格名） */
export const FLASH_FRAME = 'effects/s_flash/s_flash_00';
/** A 的 cut-in 畫在這張場景自己的畫布貼圖上；場景結束時拿掉，下一個場景重建一張 */
export const CUTIN_TEXTURE = 'cutin_canvas';

/** 單獨一個檔的音效（assets/sfx/ 的檔名）：裂空刃與旋風刀的斬擊命中、飛劍刺中、暴風圈的風聲、技能與事件。有一組檔輪流播的見 SFX_EVENTS */
export type Sfx = FoeSfx | KoSfx | 'slime_land' | 'hit' | 'stab' | 'storm' | 'dash' | 'super' | 'armor_break' | 'armor_recover' | 'gunner_shot' | 'reflect' | 'pickup' | 'door' | 'void_melt';
/** 音效管理器建立的音效（瀏覽器支援哪一種就是哪一種） */
type GameSound = Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound | Phaser.Sound.NoAudioSound;

/** 卡頓後最多補多少時間，避免一次補跑太多 tick */
const MAX_DELTA_MS = 100;
/** 兩端的邊界離地圖邊緣多遠；邊界看不見，背景一直畫到地圖邊緣 */
const WALL = 24;
/** 頭目戰開始時，鏡頭滑到場地的時間 */
const ARENA_PAN_MS = 500;
/** 城鎮兩端的「離開城鎮」：離邊緣多近才顯示、離邊緣與地面多遠 */
const EXIT = { near: 400, margin: 40, up: 380 };
/** 回起點的路牌：離多近看得到提示、按 ↑ 有用，提示離地多高 */
const SIGN = { near: 240, hintUp: 290 };

/** 飛行中的劍氣 */
export interface Wave {
  sprite: Phaser.GameObjects.Sprite;
  /** 生成時的 x */
  fromX: number;
  dir: 1 | -1;
  age: number;
  attack: AttackInstance;
}

const KEYS: Record<Button, number> = {
  left: Phaser.Input.Keyboard.KeyCodes.LEFT,
  right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
  up: Phaser.Input.Keyboard.KeyCodes.UP,
  down: Phaser.Input.Keyboard.KeyCodes.DOWN,
  jump: Phaser.Input.Keyboard.KeyCodes.Z,
  attack: Phaser.Input.Keyboard.KeyCodes.X,
  dash: Phaser.Input.Keyboard.KeyCodes.C,
  superA: Phaser.Input.Keyboard.KeyCodes.A,
  superS: Phaser.Input.Keyboard.KeyCodes.S,
  superD: Phaser.Input.Keyboard.KeyCodes.D,
  talk: Phaser.Input.Keyboard.KeyCodes.SPACE,
};

/**
 * 按一下 code 就呼叫 fn，同一個按鍵事件只處理一次：Phaser 4.2.1 的鍵盤外掛在同一幀收到下一個按鍵時，
 * 會把這一幀已經處理過的按鍵事件從頭重播。開關暫停畫面的鍵、選單的鍵、作弊鍵共用這份記錄，一次按鍵不會被處理兩次。
 * 按鍵在場景關閉時連同監聽一起移除
 */
const handledKeys = new WeakSet<KeyboardEvent>();
export function onKey(scene: Phaser.Scene, code: number, fn: () => void) {
  scene.input.keyboard!.addKey(code).on(Phaser.Input.Keyboard.Events.DOWN, (_key: Phaser.Input.Keyboard.Key, event: KeyboardEvent) => {
    // 換場景時還按著的鍵會一直重複送出，在新場景裡不算按了一下
    if (event.repeat || handledKeys.has(event)) return;
    handledKeys.add(event);
    fn();
  });
}

/** 換成這首音樂（同時只播一首），沒給就停掉。已經在播的接著播；停在暫停畫面裡、從那裡離開的，在這裡恢復 */
export function playMusic({ sound }: Phaser.Scene, key: Music | undefined) {
  for (const other of MUSIC) if (other !== key) sound.removeByKey(other);
  if (!key) return;
  const now = sound.get(key);
  if (!now) sound.add(key, { loop: true, volume: MUSIC_GAIN[key] }).play();
  else if (now.isPaused) now.resume();
}

/** 記在 registry：開發模式從網址或選關清單進的關卡，過關不記進度。從大地圖進關卡時關掉 */
export const PRACTICE_KEY = 'practice';
/** 記在 registry，只有開發模式開得了：打過的關、不記進度的關，初遇的台詞也照樣播 */
export const FIRST_TALK_KEY = 'firstTalk';
/** 這次開遊戲播過的對話：死亡重來、再進同一關都不重播 */
const played = new Set<DialogueId>();
/** 這次開遊戲和每位居民說過幾次話：每次換下一段 */
const talked = new Map<string, number>();
/** 忘掉播過的對話，下一次進關卡當成第一次來 */
export function forgetTalks() {
  played.clear();
  talked.clear();
}

export class Stage extends Phaser.Scene {
  /** 這張地圖和進入時的 HP／MP（死亡重來用） */
  entry: Entry;
  /** 走進最後一張的門：關卡停住，等按 Z 回大地圖（測試關是再玩一次） */
  complete: boolean;
  /** 對話中：關卡停住。over＝對話剛結束，下一幀接著做 then */
  private talking: { over: boolean; then: () => void } | null;
  hero: Hero;
  enemies: Enemy[];
  /** 居民：畫在角色後面 */
  npcs: Npc[];
  /** 這張地圖的異空柱生得出哪些怪 */
  private spawnKinds: EnemyKind[];
  /** 開場之後加進來幾隻敵人：編號用 */
  private added: number;
  /** 地圖上還沒吃掉的道具 */
  items: { kind: 'hp' | 'mp'; sprite: Phaser.GameObjects.Sprite }[];
  waves: Wave[];
  /** 這一局生成過幾道劍氣 */
  wavesSpawned: number;
  /** 飛行中的彈丸：敵方的，和被主角反射的 */
  bullets: Bullet[];
  /** 正在融化的異空擬體：t＝融化了幾個 tick */
  private melting: { sprite: Phaser.GameObjects.Sprite; t: number }[];
  storms: Storm[];
  /** 暴風圈的風聲：場上有暴風圈時循環播放的那一個 */
  private wind: GameSound | null;
  /** 淡出中的風聲：left＝還剩幾個 tick，到 0 就清掉 */
  private fadingWinds: { sound: GameSound; left: number }[];
  /** 有一組檔的音效，每個事件下一次播第幾個 */
  private variants: SfxVariants;
  /** 這個 tick 要播的命中音效：tick 結尾一起播，才知道同一個 tick 裡有哪些聲音疊在一起 */
  private hitSounds: HitSound[];
  beams: Beam[];
  /** 正要掉下來的蜘蛛：落在 (x, y)，影子出現了幾個 tick */
  drops: { x: number; y: number; t: number; view: Phaser.GameObjects.Container }[];
  /** 重擊落地的揚塵：揚起來幾個 tick 了 */
  dust: ({ x: number; width: number; t: number } & ReturnType<typeof drawDust>)[];
  sword: FlyingSword | null;
  /** 正在出的招和它的攻擊實例；換招時舊的實例結束。stopped＝這一招已經因為造成傷害停頓過 */
  private slash: { move: Attack; attack: AttackInstance; stopped: boolean } | null;
  /** 命中停頓還剩幾個 tick：期間邏輯與物理都不前進 */
  private hitstop: number;
  /** 已經要求重來，或主角倒下、等玩家選要不要重來：這一幀剩下的 tick 不再跑 */
  private restarting: boolean;
  /** 必殺技施放中：敵人與敵方發射物靜止 */
  frozen: boolean;
  /** 主角吃到碰撞傷害的次數（開發模式看） */
  contactHits: number;
  /** 敵人出不出招：關掉時重甲兵不揮擊、砲手不射擊、森林怪物不出招。只有開發模式的除錯函式會關（瀏覽器測試用） */
  enemyAttacks: boolean;
  /** 一幀最多補跑多少毫秒的邏輯。只有開發模式的除錯函式會改成一個 tick 的長度：瀏覽器測試逐 tick 取樣、定格在指定的 tick */
  maxDeltaMs: number;
  /** ↓＋Z 往下穿時腳底的 y：腳底掉過平台的厚度、或又回到上面之前，上緣在這個高度的平台都不擋 */
  private drop: { top: number } | null;
  /** 移動平台，與它們的圖 */
  rails: Rail[];
  private railViews: Phaser.GameObjects.Image[];
  /** 主角踩得到的單向平台：固定的與移動的 */
  private ledges: Platform[];
  /** 跳躍挑戰的示範：t＝第幾個 tick，row＝頭上的鍵帽，skip＝右上角的「ESC 跳過」；沒在示範是 null */
  demo: { t: number; row: Phaser.GameObjects.Container; skip: Phaser.GameObjects.Container; then: () => void } | null;
  /** 進跳躍挑戰的開場鏡頭：t＝第幾個 tick，skip＝右上角的「ESC 跳過」；沒在播是 null */
  tour: { t: number; skip: Phaser.GameObjects.Container; then: () => void } | null;
  /** 城鎮左端、右端的「離開城鎮」；不是城鎮就是空的 */
  exitHints: Phaser.GameObjects.Container[];
  /** 回起點的路牌上面的「↑ 回到起點」，順序同地圖的 signs */
  signHints: Phaser.GameObjects.Container[];
  /** 終點的野莓上面的「SPACE」 */
  goalHint: Phaser.GameObjects.Text | null;
  door: Phaser.GameObjects.Image;
  /** 門上面的字：開了是「↑」；礦坑的門關著時按 ↑，寫還剩幾隻敵人 */
  doorHint: Phaser.GameObjects.Text;
  /** 第一關起點的四行操作提示；其他地圖是空的 */
  startHints: Phaser.GameObjects.Container[];
  /** 右上角的「ENTER 操作說明」 */
  pauseHint: Phaser.GameObjects.Container;
  /** 門上次畫成開著還是關著；沒變就不重畫 */
  private doorShown: boolean | null;
  private leftTimer?: Phaser.Time.TimerEvent;
  hud: Phaser.GameObjects.Graphics;
  /**
   * A 的 cut-in：場景自己的畫布貼圖、放它的 Image（畫面座標）、還原成原尺寸的 5 層。
   * shown＝上次畫的進度；draws、totalMs、maxMs＝這個場景重畫＋上傳了幾次、花了多少毫秒（開發模式看）
   */
  cutin: { texture: Phaser.Textures.CanvasTexture; image: Phaser.GameObjects.Image; layers: CutinLayers; shown: number | null; draws: number; totalMs: number; maxMs: number };
  private mpText: Phaser.GameObjects.Text;
  /** HUD 上次畫的 HP、MP；沒變就不重畫 */
  private hudShown: string;
  /** 主角、頭目與發射物能到的左右邊界：平常是地圖兩端的牆，頭目戰時是場地的兩端 */
  bounds: { left: number; right: number };
  /** 礦山的岩石；平地的地圖是空的 */
  solids: Box[];
  /** 晶刺的範圍 */
  private crystals: Box[];
  /** 最後走過的安全位置 */
  safe: { x: number; y: number };
  /** 礦山的機關走到第幾個 tick：必殺技靜止、關卡停住時不走 */
  caveT: number;
  /** 噴口與毒煙；礦山才有 */
  private showVents: (t: number) => void;
  /** 裂空刃的殘影與劍光 */
  afterimage: ReturnType<typeof drawAfterimage>;
  /** 深淵巨蛛咆哮的霧圈；沒有牠的地圖不建 */
  private showRings: ReturnType<typeof drawRings> | null;
  /** 深淵巨蛛自己落下之前飄下來的蛛絲；一樣只有牠的地圖才有 */
  private showSilk: ReturnType<typeof drawBossSilk> | null;
  /** 正在送回安全位置：經過幾個 tick、蓋住畫面的黑幕 */
  returning: { t: number; black: Phaser.GameObjects.Rectangle } | null;
  /** 主角、敵人最後站過的高度：腳下的陰影留在那裡 */
  private readonly stoodAt = new WeakMap<object, number>();
  /** 礦山裡，主角腳下的單向平台；踩著岩石或在空中是 null */
  private heroLedge: Platform | null;
  /** 這張地圖的頭目戰：waiting＝主角還沒走進場地，頭目不行動也打不到；沒有頭目的地圖是 null */
  fight: { boss: Enemy; state: 'waiting' | 'on' | 'over' } | null;
  /** 頭目正從畫面外走進來：主角不能動，走到定位才開戰。按 Esc 跳過 */
  entrance: { skip: Phaser.GameObjects.Container } | null;
  bossName: Phaser.GameObjects.Text;
  /** 打倒頭目的演出：t＝過了幾個 tick（1/60 秒），shots＝淡出中的招式，wait＝慢動作中還要幾個 1/60 秒才跑下一個邏輯 tick，from＝開始時鏡頭的中心，lines＝四周的集中線；沒有在演是 null。演完才解除場地、開門 */
  ko: { t: number; wait: number; from: { x: number; y: number }; lines: Phaser.GameObjects.Graphics; shots: { setAlpha(alpha: number): unknown; destroy(): void }[] } | null;
  /** 打倒頭目的那一下是哪一招揮劍打的；劍氣、暴風圈這類是 null */
  private finisher: Move | null;
  private keys: Record<Button, Phaser.Input.Keyboard.Key>;
  /** 還沒累積滿一個 tick 的時間 */
  private elapsed: number;
  /** 剛按下、還沒被 tick 讀到的鍵：這一幀沒有跑 tick 時留給下一幀 */
  private pressed: Record<Button, boolean>;

  constructor() {
    super('Stage');
  }

  /** 這一關平常的音樂 */
  private get stageMusic(): Music | undefined {
    return (STAGES[this.entry.stage] as StageData).music;
  }

  /** 現在這張小地圖的資料 */
  private get map(): MapData {
    return STAGES[this.entry.stage].maps[this.entry.map];
  }

  private get mapWidth() {
    return widthOf(this.map);
  }

  private get manifest(): Manifest {
    return this.cache.json.get('manifest');
  }

  /** 換地圖、死亡重來、從頭再玩都用 scene.restart 帶進入口的值 */
  init(entry: Entry) {
    this.entry = entry;
    this.complete = false;
    this.talking = null;
    this.doorShown = null;
    this.elapsed = 0;
    this.pressed = noButtons();
    this.waves = [];
    this.wavesSpawned = 0;
    this.melting = [];
    this.added = 0;
    this.bullets = [];
    this.storms = [];
    this.wind = null;
    this.fadingWinds = [];
    this.variants = {};
    this.hitSounds = [];
    this.beams = [];
    this.drops = [];
    this.dust = [];
    this.sword = null;
    this.slash = null;
    this.hitstop = 0;
    this.restarting = false;
    this.frozen = false;
    this.contactHits = 0;
    this.enemyAttacks = true;
    this.maxDeltaMs = MAX_DELTA_MS;
    this.drop = null;
    this.hudShown = '';
    this.bounds = { left: WALL, right: this.mapWidth - WALL };
    const { cave } = this.map;
    this.solids = cave ? solidsOf({ width: this.mapWidth, ...cave }) : [];
    this.heroLedge = null;
    this.crystals = cave ? cave.crystals.map(zoneBox) : [];
    this.safe = { ...startOf(this.map) };
    this.returning = null;
    this.caveT = 0;
    this.rails = (cave?.movers ?? []).map((m) => railAt(m, 0));
    this.ledges = [...this.map.platforms, ...this.rails.map((r) => r.ledge)];
    this.fight = null;
    this.entrance = null;
    this.ko = null;
    this.finisher = null;
    this.demo = null;
    this.tour = null;
  }

  create() {
    const { map } = this;
    this.drawBackground(map);
    this.physics.world.setBounds(WALL, 0, this.mapWidth - WALL * 2, GROUND_Y, true, true, false, true);
    // 礦山：岩石自己擋，接在物理每一步的結尾
    if (map.cave) this.physics.world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, this.collideCave, this);
    // 物理不自己跟著幀跑：每個邏輯 tick 跑一步，邏輯讀到的永遠是上一步的結果（場景重來會重新連上，所以每次都關）
    this.physics.disableUpdate();

    this.railViews = drawRails(this, this.rails);
    // 光影畫在門、道具與所有角色後面。對話中、關卡完成後也照樣動
    const showMood = drawMood(this, map);
    const onDrawn = (_time: number, delta: number) => showMood(delta, this.hero, () => this.standing());
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, onDrawn);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.POST_UPDATE, onDrawn));
    this.showVents = drawVents(this, map.cave?.vents ?? []);
    const { manifest } = this;
    // 第一關起點的路牌上方：開頭用得到的操作，畫在角色後面，跟著地圖捲動。技能等有 MP 才放得出來，留給操作說明
    this.startHints =
      this.entry.stage === FIRST_STAGE && this.entry.map === 0
        ? [
            keyHint(this, 354, 414, ['←', '→'], '移動'),
            keyHint(this, 354, 483, ['→', '→'], '跑步（連按兩下，第二下按住）'),
            keyHint(this, 414, 552, ['Z'], '跳躍（長按跳更高，空中再按：二段跳）'),
            keyHint(this, 414, 621, ['X'], '攻擊（連按：三段斬）'),
          ]
        : [];
    // 門畫在角色後面
    const door = doorOf(map);
    const size = map.cave ? MINE_DOOR : DOOR;
    this.door = this.add.image(door.x, door.y, map.cave ? 'mine_door' : 'common_door', 'closed').setOrigin(0.5, 1).setDisplaySize(size.w, size.h).setVisible(!map.noDoor);
    this.doorHint = this.add
      .text(door.x, door.y - size.h - (map.cave ? 36 : 56), '↑', UP)
      .setOrigin(0.5);
    // 城鎮的兩端：走近才顯示，再往外走就離開
    this.exitHints = map.town ? ['←', '→'].map((cap) => keyHint(this, EXIT.margin, GROUND_Y - EXIT.up, [cap], '離開城鎮').setVisible(false)) : [];
    this.exitHints[1]?.setX(this.mapWidth - EXIT.margin - this.exitHints[1].getBounds().width);
    // 回起點的路牌：擺設的箭頭指向右邊，左右翻過來。鏡頭縮小，字也一樣大
    this.signHints = (map.signs ?? []).map((x) => {
      this.add.image(x, GROUND_Y, 'forest_props', 'sign').setOrigin(0.5, PAINTED.propBase / 512).setScale(PAINTED.propScale).setFlipX(true);
      const hint = keyHint(this, 0, GROUND_Y - SIGN.hintUp, ['↑'], '回到起點').setScale(1 / this.zoom);
      return hint.setX(x - hint.getBounds().width / 2).setVisible(false);
    });
    this.npcs = (map.npcs ?? []).map((n) => new Npc(this, n));
    const { goal } = map;
    // 野莓靠近右端的牆，字靠右對齊才不會超出畫面。鏡頭縮小也一樣大
    this.goalHint = goal ? this.add.text(this.mapWidth - WALL, goal.y - TALK_HINT_UP, 'SPACE', TALK_HINT).setOrigin(1, 0.5).setScale(1 / this.zoom).setVisible(false) : null;
    if (goal) this.add.image(goal.x, goal.y, 'forest_props', 'bush').setOrigin(0.5, PAINTED.propBase / 512).setScale(PAINTED.propScale);
    this.items = map.items.map(({ kind, x, y }) => {
      const g = manifest.groups[`items/${kind}`];
      const [cw, ch] = g.canvas;
      const [px, py] = g.pivot ?? [cw / 2, ch];
      return { kind, sprite: this.add.sprite(x, y, 'art', `items/${kind}/${g.frames?.[0]?.file}`).setOrigin(px / cw, py / ch) };
    });
    const isBoss = (kind: EnemyKind) => 'boss' in ENEMIES[kind];
    this.enemies = map.enemies.filter((e) => !this.entry.boss || isBoss(e.kind)).map((e, i) => {
      const enemy = new Enemy(this, manifest, e.kind, e.x, `${e.kind}${i}`, e.mimic);
      if (map.cave) enemy.placeAt(e.x, e.y!);
      const platform = !map.cave && map.platforms.find((p) => p.top === e.y && p.x <= e.x && e.x <= p.x + p.w);
      if (platform) enemy.standOn(platform);
      return enemy;
    });
    this.spawnKinds = spawnKinds(map.enemies);
    const boss = map.arena && this.enemies.find((e) => isBoss(e.logic.kind));
    if (boss) this.fight = { boss, state: 'waiting' };
    this.showRings = boss?.logic.abyss ? drawRings(this) : null;
    this.showSilk = boss?.logic.abyss ? drawBossSilk(this) : null;
    this.hero = new Hero(this, manifest);
    this.afterimage = drawAfterimage(this, this.hero);
    if (map.cave) this.hero.setPosition(this.safe.x, this.safe.y);
    if (this.entry.boss) this.hero.setX(map.arena!.start - 100);
    if (this.entry.x !== undefined) this.hero.setX(this.entry.x);
    const asked = played.has('jumpAsk') || this.beenTo(this.entry.stage);
    const demo = this.entry.intro === 'demo' || (this.entry.intro === 'talk' && !asked);
    if (demo) this.hero.body.reset(DEMO.x, map.platforms[0].top);
    playMusic(this, this.stageMusic);
    this.hero.logic.hp = this.entry.hp;
    this.hero.logic.mp = this.entry.mp;
    this.hero.show();

    // 單向平台：static body 只開上緣的碰撞，從下面與側面都穿得過；只有主角會踩；站在平台上的敵人是用自己的邊界留在上面
    const platforms = map.platforms.map((p) => {
      const body = this.physics.add.staticBody(p.x, p.top, p.w, PLATFORM_THICKNESS);
      body.checkCollision.down = body.checkCollision.left = body.checkCollision.right = false;
      return body;
    });
    if (map.cave) this.hero.body.setCollideWorldBounds(false);
    else this.physics.add.collider(this.hero, platforms, undefined, (_hero, p) => this.drop === null || Math.abs((p as Phaser.Physics.Arcade.StaticBody).y - this.drop.top) > 1);

    // HUD 畫在關卡場景裡、不跟鏡頭捲動；死亡重來時跟著場景重畫
    this.hud = this.add.graphics().setScrollFactor(0).setDepth(900);
    this.mpText = this.add
      .text(HUD.x + HUD.mpWidth + 16, HUD.mpY - 6, '', { fontFamily: 'sans-serif', fontSize: '26px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 5 })
      .setScrollFactor(0)
      .setDepth(900);
    this.bossName = this.add
      .text(this.scale.width / 2, BOSS_BAR.y + 34, '', { fontFamily: 'sans-serif', fontSize: '30px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 6 })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(900);
    this.pauseHint = this.cornerHint('ENTER', '操作說明');
    this.drawHud();
    this.showHud(true);
    // A 的 cut-in：整張畫在場景自己的畫布上，貼著畫面底部、等比放大到畫面寬，蓋在 HUD 上面；面向左時整張左右鏡射，平常藏起來
    const layers = Object.fromEntries(CUTIN_PARTS.map((part) => [part, this.unpackFrame(`cutin/cutin_${part}`)])) as CutinLayers;
    const texture = this.textures.createCanvas(CUTIN_TEXTURE, CUTIN_SIZE.width, CUTIN_SIZE.height)!;
    const image = this.add
      .image(0, this.scale.height, CUTIN_TEXTURE)
      .setOrigin(0, 1)
      .setScale(this.scale.width / CUTIN_SIZE.width)
      .setScrollFactor(0)
      .setDepth(960)
      .setVisible(false);
    this.cutin = { texture, image, layers, shown: null, draws: 0, totalMs: 0, maxMs: 0 };
    for (const o of [this.hud, this.mpText, this.bossName, image]) this.pin(o);

    // 鏡頭只水平跟隨；縮小的時候，多看到的都在上面
    const { top } = this.view;
    this.cameras.main.setZoom(this.zoom).setBounds(0, top, this.mapWidth, (map.cave?.height ?? this.scale.height) - top);
    this.cameras.main.startFollow(this.hero, false, CAMERA.follow, map.cave ? CAVE_FOLLOW_Y : 0);

    this.keys = this.input.keyboard!.addKeys(KEYS) as Record<Button, Phaser.Input.Keyboard.Key>;
    // 用按下事件記「剛按下」：同一幀裡按下又放開時，JustDown 讀不到。場景關閉時鍵盤外掛會連同監聽一起移除
    // 按住不放的重複不算：關卡停住時按著的鍵都會放開，解除暫停的那個鍵還按著的話，重複送出的會被當成又按了一下
    for (const b of Object.keys(KEYS) as Button[]) this.keys[b].on(Phaser.Input.Keyboard.Events.DOWN, (_key: Phaser.Input.Keyboard.Key, e: KeyboardEvent) => e.repeat || (this.pressed[b] = true));

    // Enter、Esc：暫停畫面疊在關卡上面、關卡停住。對話中轉交給對話：同一次按鍵只有先收到的場景處理得到。
    // 關卡停住時鍵盤外掛會把按著的鍵都放開；恢復時丟掉累積的時間與剛按下的鍵，不會一次補跑好幾個 tick
    const pauseOr = (code: number, inDialogue: (d: Dialogue) => void) =>
      onKey(this, code, () => {
        if (this.talking) return inDialogue(this.scene.get('Dialogue') as Dialogue);
        if (this.complete || this.restarting) return;
        // 開場鏡頭、示範與頭目進場中不能暫停，只能用 Esc 跳過
        if (this.entrance) return code === Phaser.Input.Keyboard.KeyCodes.ESC ? this.skipEntrance() : undefined;
        if (this.tour) return code === Phaser.Input.Keyboard.KeyCodes.ESC ? this.endTour(this.tour) : undefined;
        if (this.demo) return code === Phaser.Input.Keyboard.KeyCodes.ESC ? this.startCourse() : undefined;
        this.scene.launch('Pause');
        this.scene.pause();
      });
    pauseOr(Phaser.Input.Keyboard.KeyCodes.ENTER, (d) => d.next());
    pauseOr(Phaser.Input.Keyboard.KeyCodes.ESC, (d) => d.skip());
    // 風聲與音樂跟著關卡停住、繼續。不用 pauseAll：從暫停畫面回到大地圖不會有 RESUME，其他音效會一直停著
    // 播完、被清掉的音效會在清單裡多留一幀，對它呼叫 pause、resume 會出錯，所以跳過
    const stageSounds = () => [...STAGE_SOUNDS, ...MUSIC].flatMap((key) => this.sound.getAll(key)).filter((s) => !s.pendingRemove);
    const onPause = () => stageSounds().forEach((s) => s.pause());
    const onResume = () => {
      this.elapsed = 0;
      this.pressed = noButtons();
      stageSounds().forEach((s) => s.resume());
    };
    this.events.on(Phaser.Scenes.Events.PAUSE, onPause);
    this.events.on(Phaser.Scenes.Events.RESUME, onResume);
    // 死亡重來、換地圖、回到大地圖：風聲連同淡出中的一起清掉，cut-in 的畫布貼圖也拿掉
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.PAUSE, onPause);
      this.events.off(Phaser.Scenes.Events.RESUME, onResume);
      for (const key of STAGE_SOUNDS) this.sound.removeByKey(key);
      this.anims.globalTimeScale = 1;
      this.textures.remove(CUTIN_TEXTURE);
      this.scene.stop('Dialogue');
    });

    // 進場就說話的時候關卡停住，門要先畫好
    this.drawDoor(this.isDoorOpen());
    if (map.fullMp) this.hero.logic.mp = HERO.mpMax;
    // 城鎮沒有過關：第一次進城的對話播完就算來過
    if (this.entry.pie) this.say({ lines: DIALOGUE.pie }, () => this.takeFood('pie'));
    else if (this.entry.intro === 'demo') this.startDemo(() => this.startCourse());
    else if (this.entry.intro) this.startTour(() => (demo ? this.introduce() : this.askAgain()));
    else if (this.entry.map === 0) this.talk('enter', () => map.town && this.save());

    if (import.meta.env.DEV) installDevTools(this, manifest);

    // smoke 與 e2e 靠這個旗標判斷遊戲已經起來
    document.body.dataset.game = 'ready';
  }

  /** 打過這一關了；要播初遇的台詞時一律當成還沒 */
  private beenTo(stage: StageId) {
    return !this.registry.get(FIRST_TALK_KEY) && cleared().includes(stage);
  }

  /** 把這一關記成打過；從選關清單進的不記 */
  private save() {
    if (!this.registry.get(PRACTICE_KEY)) saveClear(this.entry.stage);
  }

  /**
   * 這一關在這個時機有對話就播，播完做 then；回傳有沒有播。還沒打過這一關、這次開遊戲也沒播過才播，不然就不播。
   */
  private talk(when: 'enter' | 'boss' | 'clear', then: () => void = () => {}): boolean {
    const id = STAGE_TALK[this.entry.stage]?.[when];
    const practice = this.registry.get(PRACTICE_KEY) && !this.registry.get(FIRST_TALK_KEY);
    if (!id || practice || played.has(id) || this.beenTo(this.entry.stage)) return false;
    played.add(id);
    this.say({ lines: DIALOGUE[id] }, then);
    return true;
  }

  /**
   * 播一段對話，關掉之後做 then（有選項的，pick＝選了第幾項；skipped＝按 Esc 跳過的）。
   * 不用 scene.pause()：那會連音樂一起停。風聲與 HUD 在對話中收起來
   */
  say(talk: Talk, then: (pick: number, skipped: boolean) => void = () => {}) {
    const winds = STAGE_SOUNDS.flatMap((key) => this.sound.getAll(key)).filter((s) => !s.pendingRemove);
    winds.forEach((s) => s.pause());
    this.showHud(false);
    let result: [number, boolean] = [0, false];
    const talking = {
      over: false,
      then: () => {
        winds.forEach((s) => s.pendingRemove || s.resume());
        this.showHud(true);
        then(...result);
      },
    };
    this.talking = talking;
    const done = (...r: typeof result) => {
      result = r;
      talking.over = true;
    };
    this.scene.launch('Dialogue', { ...talk, done } satisfies DialogueData);
  }

  /** 和居民說話：兩個人面對面，每次換下一段 */
  private talkTo(npc: Npc) {
    if (!standFor(this.hero.logic, npc.x - this.hero.x)) return;
    npc.face(this.hero.x - npc.x);
    npc.hint.setVisible(false);
    const { name, job } = npc.who;
    const times = talked.get(name) ?? 0;
    talked.set(name, times + 1);
    const foods: Food[] = this.registry.get(FOOD_KEY) ?? [];
    const talk = talkOf(npc.who, times, { food: foods.includes('skewer'), jumped: this.beenTo('salgia-jump') });
    this.say(talk, (pick) => {
      if (!talk.choices || pick !== 0) return;
      if (job === 'food') this.takeFood('skewer');
      if (job === 'jump') this.fadeTo({ ...levelStart('salgia-jump'), intro: 'talk' });
      if (job === 'practice') this.fadeTo(levelStart('salgia-practice'));
      if (job === 'back') this.fadeTo(this.backInTown);
    });
  }

  /** 從跳躍挑戰、練習場回到鎮上：站在帶路的人旁邊 */
  private get backInTown(): Entry {
    const guide = STAGES.salgia.maps[0].npcs!.find((n) => n.name === this.map.npcs![0].name)!;
    return { ...levelStart('salgia'), x: guide.x - 70 };
  }

  /** 摘下野莓：當下就記成完成，說完話回鎮上拿派 */
  private pickBerries() {
    if (!standFor(this.hero.logic, this.map.goal!.x - this.hero.x)) return;
    this.sfx('pickup');
    this.save();
    this.say({ lines: DIALOGUE.berries }, () => this.fadeTo({ ...this.backInTown, pie: true }));
  }

  /** 從鎮上進跳躍挑戰：鏡頭先移到終點的野莓再移回來，看完整條路線才做 then。HP、MP 條收起來，之後的對話會放回來 */
  private startTour(then: () => void) {
    this.showHud(false);
    this.cameras.main.stopFollow();
    this.tour = { t: 0, skip: this.cornerHint('ESC', '跳過'), then };
  }

  /** 開場鏡頭的一個 tick：沒有按鍵，主角與少年照樣待機 */
  private tickTour(tour: NonNullable<Stage['tour']>) {
    this.tick({ held: noButtons(), pressed: noButtons() });
    const { width } = this.view;
    this.cameras.main.centerOnX(width / 2 + (this.mapWidth - width) * tourAt(++tour.t));
    if (tour.t === TOUR_END) this.endTour(tour);
  }

  private endTour({ skip, then }: NonNullable<Stage['tour']>) {
    skip.destroy();
    this.tour = null;
    this.cameras.main.startFollow(this.hero, false, CAMERA.follow, 0);
    then();
  }

  /** 第一次進跳躍挑戰：少年先說話，小悠示範，再說話。任何時候按 Esc 都直接開始 */
  private introduce() {
    played.add('jumpAsk');
    this.say({ lines: DIALOGUE.jumpAsk }, (_, skipped) => {
      if (skipped) this.startCourse();
      else this.startDemo(() => this.say({ lines: DIALOGUE.jumpPraise }, () => this.startCourse()));
    });
  }

  /** 之後再進來：直接開始，或再看一次示範 */
  private askAgain() {
    this.say({ lines: DIALOGUE.jumpAgain, choices: ['開始', '再看一次示範'] }, (pick, skipped) => {
      if (pick === 1 && !skipped) this.fadeTo({ ...this.entry, intro: 'demo' });
    });
  }

  /** 從入口開始：重開這張圖 */
  private startCourse() {
    this.fadeTo(levelStart(this.entry.stage));
  }

  /** 示範：接下來的 tick 用按鍵清單代替鍵盤，演完做 then */
  private startDemo(then: () => void) {
    this.pauseHint.setVisible(false);
    this.demo = { t: -DEMO.wait, row: this.demoRow(0), skip: this.cornerHint('ESC', '跳過'), then };
  }

  /** 第 i 段的鍵帽：鏡頭縮小也一樣大 */
  private demoRow(i: number) {
    return keyHint(this, 0, 0, DEMO_ROWS[i].map((k) => k.cap), '').setScale(1 / this.zoom);
  }

  /** 示範的一個 tick：頭上的鍵帽跟著主角走，按著的亮起來 */
  private tickDemo(demo: NonNullable<Stage['demo']>) {
    if (demo.t === DEMO.turn) {
      demo.row.destroy();
      demo.row = this.demoRow(rowAt(demo.t));
    }
    this.tick(demoFrame(demo.t));
    lightCaps(demo.row, litCaps(demo.t));
    if (++demo.t < DEMO.end) return;
    demo.row.destroy();
    demo.skip.destroy();
    this.demo = null;
    demo.then();
  }

  /** 淡出，再用 entry 重開關卡場景、淡入；淡出中關卡停住 */
  private fadeTo(entry: Entry) {
    this.restarting = true;
    fadeOut(this, () => {
      this.events.once(Phaser.Scenes.Events.CREATE, () => this.cameras.main.fadeIn(FADE_MS));
      this.leave(entry);
    });
  }

  private takeFood(got: Food) {
    this.registry.set(FOOD_KEY, take(this.registry.get(FOOD_KEY) ?? [], got));
    this.sfx('pickup');
  }

  private showHud(on: boolean) {
    for (const o of [this.pauseHint, ...this.startHints]) o.setVisible(on);
    // 走近兩端才顯示，由邏輯 tick 打開
    for (const o of this.exitHints) o.setVisible(false);
    this.showBars(on && !this.map.town);
  }

  /** HP、MP 條與頭目的血條；城鎮不顯示 */
  private showBars(on: boolean) {
    for (const o of [this.hud, this.mpText, this.bossName]) o.setVisible(on);
  }

  /** 鏡頭照走了 n 步的量去追主角 */
  private follow(n: number) {
    this.cameras.main.setLerp(followRate(CAMERA.follow, n), this.map.cave ? followRate(CAVE_FOLLOW_Y, n) : 0);
  }

  update(_time: number, delta: number) {
    const time = Math.min(snapFrame(delta), this.maxDeltaMs);
    // 對話、關卡完成、淡出時遊戲不走步，鏡頭照經過的時間追
    this.follow(time / TICK_MS);
    if (this.talking) {
      // 待機的動畫照播：外框要跟著換到同一格
      for (const e of this.enemies) e.show();
      if (!this.talking.over) return;
      // 對話中按過的鍵、累積的時間都不算：結束對話的那一下不會變成跳躍
      const { then } = this.talking;
      this.talking = null;
      this.elapsed = 0;
      this.pressed = noButtons();
      return then();
    }
    // 關卡完成：關卡停住，按 Z 回大地圖；測試關不在大地圖上，從關卡開頭再玩一次
    if (this.complete) {
      if (!this.pressed.jump || this.restarting) return;
      if (!this.onRoute) this.leave(levelStart(this.entry.stage));
      else this.toMap();
      return;
    }
    // 每幀只在這裡讀一次鍵盤；剛按下的鍵存到被 tick 讀到為止
    const held = noButtons();
    for (const b of Object.keys(KEYS) as Button[]) held[b] = this.keys[b].isDown;

    this.elapsed += time;
    let steps = 0;
    while (this.elapsed >= TICK_MS && !this.restarting && !this.complete && !this.talking) {
      this.elapsed -= TICK_MS;
      steps++;
      if (this.ko) {
        this.tickKo(this.ko);
        continue;
      }
      if (this.returning) {
        this.pressed = noButtons();
        this.tickReturn(this.returning);
        continue;
      }
      if (this.hitstop > 0) {
        this.hitstop--;
        continue;
      }
      if (this.tour) {
        this.pressed = noButtons();
        this.tickTour(this.tour);
        continue;
      }
      if (this.entrance) {
        this.pressed = noButtons();
        this.tick({ held: noButtons(), pressed: noButtons() });
        continue;
      }
      if (this.demo) {
        this.pressed = noButtons();
        this.tickDemo(this.demo);
        continue;
      }
      const frame: InputFrame = { held: { ...held }, pressed: this.pressed };
      // 剛按就放開的鍵，這個 tick 也算按著
      for (const b of Object.keys(KEYS) as Button[]) frame.held[b] ||= this.pressed[b];
      this.pressed = noButtons();
      this.tick(frame);
    }
    if (!this.restarting) this.follow(steps);
    this.hero.show();
    this.afterimage.show();
    if (this.demo) this.demo.row.setPosition(this.hero.x - this.demo.row.getBounds().width / 2, this.hero.y - 380);
    for (const e of this.enemies) e.show();
    // 靜止中敵方彈丸的動畫也停住
    for (const b of this.bullets) {
      if (this.frozen && !b.p.attack) b.sprite.anims.pause();
      else b.sprite.anims.resume();
    }
    this.rails.forEach(({ ledge }, i) => this.railViews[i].setPosition(ledge.x, ledge.top));
    this.showVents(this.caveT);
    const beast = this.fight?.boss.logic;
    if (beast?.abyss) {
      this.showRings!(roarOf(beast.abyss)?.t ?? null, roarMouth(beast));
      this.showSilk!(aiming(beast.abyss), beast.x, beast.abyss.ground);
    }
    this.drawHud();
    this.updateCutin();
    const open = this.isDoorOpen();
    if (open !== this.doorShown) {
      if (open && this.doorShown === false) this.sfx('door');
      this.drawDoor(open);
    }
  }

  /** 一個邏輯 tick：決策 → 物理一步 → 發射物 → 命中 */
  private tick(frame: InputFrame) {
    const out = this.hero.step(frame, {
      // 平地上能站的只有地面與單向平台：腳底比地面高就是踩在平台上
      onPlatform: this.hero.body.blocked.down && (this.map.cave ? this.heroLedge !== null : this.hero.body.bottom < GROUND_Y - 1),
      dashReach: (dir, gone) => this.dashReach(dir, gone),
      touching: () => this.dashFoes().some((e) => !abyssProne(e.logic) && e.hurtboxes().some((b) => overlaps(this.heroHurtbox(), b))),
      enemyInView: this.enemiesInView().length > 0,
      swordHome: this.sword === null,
      swordReturning: this.sword?.s.returning === true,
      xSpace: () => this.xSpace(),
    });
    // 跟隨點是主角減掉偏移：往右看得遠，偏移要是負的
    const offset = this.cameras.main.followOffset;
    const { lead } = this.map.camera ?? CAMERA;
    const step = lead / ticks(CAMERA.leadMs);
    offset.x += Phaser.Math.Clamp(-runDirection(this.hero.logic) * lead - offset.x, -step, step);
    if (out.dropThrough) this.drop = this.heroLedge ?? { top: this.hero.body.bottom };
    if (out.superFlash) {
      this.cameras.main.flash(SUPER.flashMs, 255, 255, 255, true);
      this.sfx('super');
    }
    if (this.hero.logic.attack?.move === 'c_dash' && this.hero.logic.attack.t === 0) this.sfx('dash');
    if (swingSoundDue(this.hero.logic)) this.playEvent('swing');
    // 必殺技施放中：敵人的邏輯、動畫與敵方發射物都停住（打倒頭目的演出中不停，頭目才倒得下去）
    this.frozen = !this.ko && casting(this.hero.logic);
    this.tickFight();
    const heroBox = this.heroHurtbox();
    const spawns: [Enemy, number][] = [];
    const { cave } = this.map;
    if (cave) for (const e of this.enemies) if (isSpider(e.logic)) lookAround(e.logic, e, { y: this.hero.y, caught: this.hero.logic.web.on }, { solids: this.solids, platforms: this.map.platforms, crystals: this.crystals, safe: cave.safe });
    for (const e of this.enemies) if (e.logic.abyss) watchArena(e.logic.abyss, { width: this.mapWidth, heroY: this.hero.y, alone: this.alone(e), asleep: this.waitingBoss(e) && !entering(e.logic) });
    this.tickDrops();
    this.tickDust();
    const shooters = this.enemies.filter((e) => {
      const reach = e.attackBox();
      // 還沒開戰的頭目站在原地
      const out = this.waitingBoss(e)
        ? e.step(e.x, false, this.frozen)
        : e.step(this.hero.x, this.enemyAttacks && (isPillar(e.logic) ? this.pillarActive(e) : reach === null || overlaps(reach, heroBox)), this.frozen);
      if (out.spawn !== undefined) spawns.push([e, out.spawn]);
      if (out.drop) this.addDrop();
      if (out.dust) this.dust.push({ ...out.dust, t: 0, ...drawDust(this, out.dust, this.map.theme.ground, this.hero) });
      if (out.sfx) this.sfx(out.sfx);
      if (out.wall) this.cameras.main.shake(WALL_SHAKE.ms, WALL_SHAKE.intensity, true);
      // 咆哮時一直震，跟著吼聲慢慢減弱
      const roar = e.logic.abyss && roarOf(e.logic.abyss);
      if (roar && roar.level > 0) this.cameras.main.shake(WALL_SHAKE.ms / 4, WALL_SHAKE.intensity * roar.level, true);
      return out.shoot && this.enemyAttacks;
    });
    for (const [pillar, n] of spawns) this.spawnMimic(pillar, n);
    this.moveCave();
    this.physics.world.singleStep();
    // 腳底掉過平台的下緣，那個平台的上緣已經離得夠遠，物理不會再把主角推回上面；
    // 還沒掉過就二段跳回到上面，也不算往下穿了，落下時才踩得住
    if (this.drop && dropped(this.drop, this.hero.body.bottom, this.hero.body.velocity.y)) this.drop = null;
    // 打倒頭目的演出中：做到一半的招式只剩動作，不再打人、不再生成劍氣
    if (!this.ko) {
      if (out.spawnWave) this.spawnWave();
      if (out.spawnStorm) this.spawnStorm();
      if (out.spawnBeam) this.spawnBeam();
      if (out.throwSword) this.throwSword();
    }
    for (const e of shooters) this.spawnBullet(e);
    this.moveWaves();
    if (!this.ko) this.resolveHits();
    this.tickStorms();
    this.tickWind();
    this.tickBeams();
    this.tickSword();
    this.moveBullets();
    this.contactDamage();
    this.ventHits();
    this.swingHits();
    this.pickItems();
    this.playHitSounds();
    this.tickMelts();
    for (const e of this.enemies) {
      if (e.logic.state !== EnemyState.Gone) continue;
      if (melts(e.logic)) this.melt(e);
      e.destroy();
    }
    this.enemies = this.enemies.filter((e) => e.logic.state !== EnemyState.Gone);
    // SPACE：和走近的居民說話、摘野莓。站在開著的門前按 ↑：進下一張的入口；最後一張的門是關卡完成。
    // 打盹中按只會驚醒
    const hero = this.hero;
    const awake = ![HeroState.Dead, HeroState.Doze, HeroState.Wake].includes(hero.logic.state);
    const ready = awake && hero.body.blocked.down;
    const talk = frame.pressed.talk && ready;
    for (const n of this.npcs) n.step(hero.logic.tick, hero.x);
    const npc = talk && this.npcs.find((n) => n.near(hero.x));
    if (npc) this.talkTo(npc);
    const { goal } = this.map;
    const atGoal = !!goal && hero.body.blocked.down && Math.abs(hero.body.bottom - goal.y) < 1 && Math.abs(hero.x - goal.x) <= TALK_RANGE;
    this.goalHint?.setVisible(atGoal);
    if (talk && atGoal) this.pickBerries();
    if (this.map.cave && frame.pressed.up && ready && this.atDoor() && !this.isDoorOpen()) this.countLeft();
    if (frame.pressed.up && ready && this.atDoor() && this.isDoorOpen()) {
      const next = nextEntry('door', this.entry, hero.logic);
      if (next) this.leave(next);
      else this.finish();
    }
    // 站在回起點的路牌前按 ↑：平地的地圖沒有別的安全位置，送回去就是入口
    const sign = hero.body.blocked.down && hero.body.bottom >= GROUND_Y - 1 ? (this.map.signs ?? []).findIndex((x) => Math.abs(hero.x - x) <= SIGN.near) : -1;
    this.signHints.forEach((o, i) => o.setVisible(i === sign));
    if (sign >= 0 && frame.pressed.up && ready) this.sendBack();
    if (this.map.town && !this.talking) {
      this.exitHints[0].setVisible(hero.x < EXIT.near);
      this.exitHints[1].setVisible(hero.x > this.mapWidth - EXIT.near);
      // 走到底還按著往外的方向就離開
      const { blocked } = hero.body;
      const dir = awake ? direction(frame) : 0;
      if ((dir < 0 && blocked.left) || (dir > 0 && blocked.right)) this.toMap();
    }
    if (this.map.fullMp) hero.logic.mp = HERO.mpMax;
    this.touchCrystals();
    if (hero.logic.wantsRestart) this.gameOver();
    if (!this.ko && this.bossBeaten()) this.startKo();
  }

  /** 礦山的機關走一個 tick：移動平台先走，踩著的主角跟著移動，之後才跑物理。必殺技的靜止中一起停住 */
  private moveCave() {
    if (!this.map.cave || this.frozen) return;
    const { hero } = this;
    const { dx, dy } = moveRails(this.rails, ++this.caveT, { body: this.heroBody(), on: this.heroLedge, falling: hero.body.velocity.y >= 0 }, this.solids);
    hero.setPosition(hero.x + dx, hero.y + dy);
  }

  /** 毒煙：噴的時候碰到就受傷，往噴口外面推。敵人沒事 */
  private ventHits() {
    if (!this.map.cave) return;
    const { hero } = this;
    this.map.cave.vents.forEach((v, i) => {
      if (ventPhase(this.caveT, i).phase !== 'blow' || !overlaps(ventBox(v), this.heroHurtbox())) return;
      this.hurt(VENT.damage, v.dir === 'up' ? Math.sign(hero.x - v.x) || -hero.logic.facing : v.dir === 'left' ? -1 : 1);
    });
  }

  /** 記住走過的安全位置；碰到晶刺就扣血、送回去 */
  private touchCrystals() {
    const { hero } = this;
    if (!this.map.cave) return;
    for (const e of this.enemies) if (e.logic.hp > 0 && !isPillar(e.logic) && !('boss' in ENEMIES[e.logic.kind]) && this.crystals.some((c) => overlaps(c, toWorld(hitboxes.enemies[e.logic.kind].body, e.x, e.y, 1)))) this.impale(e);
    if (hero.logic.state === HeroState.Dead) return;
    if (hero.body.blocked.down && safeAt(this.map.cave.safe, hero)) this.safe = { x: hero.x, y: hero.y };
    if (!this.crystals.some((c) => overlaps(c, this.heroHurtbox()))) return;
    this.playEvent('hero_hurt');
    if (spikeHero(hero.logic)) this.sendBack();
  }

  /** 雜兵碰到晶刺：當場倒下 */
  private impale(e: Enemy) {
    this.fell(e);
    e.flash();
    this.sfx('hit');
  }

  /** 不管還剩多少 HP，直接倒下 */
  private fell(e: Enemy) {
    Object.assign(e.logic, { hp: 0, dying: true });
    hurtEnemy(e.logic, 0);
  }

  /** 巨蛛敲了一下天花板：主角現在的位置先出現影子，過一下掉一隻蜘蛛下來。上面有平台就掉在平台上 */
  private addDrop() {
    const { rain } = ENEMIES.abyss_spider;
    const { body } = hitboxes.enemies.mine_spider;
    const x = Phaser.Math.Clamp(this.hero.x, WALL - body.x, this.mapWidth - WALL + body.x);
    const from = this.hero.y - rain.dropFrom;
    const at = toWorld(body, x, from, 1);
    const y = from + slide(at, 0, 9999, this.solids, this.map.platforms).dy;
    this.drops.push({ x, y, t: 0, view: dropShadow(this, x, y) });
  }

  /** 影子一個 tick 比一個 tick 深，時間到蜘蛛就掉下來；必殺技的靜止中一起停住 */
  private tickDrops() {
    if (this.frozen) return;
    const { rain } = ENEMIES.abyss_spider;
    const due = ticks(rain.warnMs);
    this.drops = this.drops.filter((d) => {
      showDrop(d.view, ++d.t / due);
      if (d.t < due) return true;
      d.view.destroy();
      const e = this.addEnemy('mine_spider', d.x, false, d.y - rain.dropFrom);
      Object.assign(e.logic, { falling: true, floor: Infinity });
      e.body.setVelocityY(rain.dropSpeed);
      return false;
    });
  }

  /** 揚塵只是畫面，沒有判定；必殺技的靜止中一起停住 */
  private tickDust() {
    if (this.frozen) return;
    this.dust = this.dust.filter((d) => {
      d.show(++d.t);
      if (d.t >= DUST_TICKS) d.view.destroy();
      return d.t < DUST_TICKS;
    });
  }

  private clearDrops() {
    for (const d of this.drops) d.view.destroy();
    this.drops = [];
  }

  /** 把主角送回最後走過的安全位置：變黑、搬人、變亮，期間關卡停住。任何要送人回去的機關都走這裡 */
  private sendBack() {
    const { width, height } = this.scale;
    const black = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0).setScrollFactor(0).setDepth(970);
    this.pin(black);
    this.returning = { t: 0, black };
  }

  private tickReturn(r: NonNullable<Stage['returning']>) {
    r.black.setFillStyle(0x000000, blackout(++r.t));
    if (r.t === RETURN_MOVE) {
      // 先讓還沒倒下的敵人回到原點、清掉還在飛的東西，再搬主角
      for (const e of this.enemies) e.goHome();
      const { waves, storms, beams, sword, slash } = this;
      for (const a of [...waves, ...storms, ...beams, sword, slash]) if (a) a.attack.ended = true;
      for (const o of [...waves, ...storms, ...this.bullets]) o.sprite.destroy();
      for (const b of beams) b.view.destroy();
      sword?.sprite.destroy();
      [this.waves, this.storms, this.beams, this.bullets, this.sword, this.slash] = [[], [], [], [], null, null];
      standAgain(this.hero.logic);
      this.hero.body.reset(this.safe.x, this.safe.y);
      this.drop = this.heroLedge = null;
      this.hitstop = 0;
      const camera = this.cameras.main;
      camera.centerOn(this.hero.x - camera.followOffset.x, this.hero.y);
    }
    if (r.t < RETURN_END) return;
    r.black.destroy();
    this.returning = null;
  }

  /** 主角站在門前 */
  private atDoor() {
    const door = doorOf(this.map);
    return Math.abs(this.hero.x - door.x) <= DOOR.w / 2 && Math.abs(this.hero.y - door.y) < 1;
  }

  /** 門還關著：在門上顯示還剩幾隻敵人，過一下就消失 */
  private countLeft() {
    const left = this.enemies.filter((e) => e.logic.hp > 0).length;
    this.doorHint.setText(`還剩 ${left} 隻`).setVisible(true);
    this.leftTimer?.remove();
    this.leftTimer = this.time.delayedCall(1500, () => this.doorHint.setVisible(this.doorShown === true));
  }

  /** 礦山：物理走完一步，把主角與敵人這一步的位移照岩石與單向平台截短。之後物理才把位置交給畫面 */
  private collideCave() {
    for (const o of [this.hero, ...this.enemies] as (Hero | Enemy)[]) {
      const { body } = o;
      const { prev, position, velocity } = body;
      const from: Box = { left: prev.x, right: prev.x + body.width, top: prev.y, bottom: prev.y + body.height };
      const isHero = o instanceof Hero;
      // 巨蛛不踩平台
      const ledges = isHero ? this.ledges.filter((p) => p !== this.drop) : o.logic.abyss ? [] : this.map.platforms;
      const m = slide(from, position.x - prev.x, position.y - prev.y, this.solids, ledges);
      position.set(prev.x + m.dx, prev.y + m.dy);
      body.updateCenter();
      if (m.left || m.right) velocity.x = 0;
      if (m.up || m.down) velocity.y = 0;
      for (const side of ['left', 'right', 'up', 'down'] as const) if (m[side]) [body.blocked[side], body.blocked.none] = [true, false];
      if (o instanceof Hero) this.heroLedge = m.ledge;
      // 怪物不在地上就是在空中，落地才知道站在哪個高度
      else o.logic.floor = m.down ? position.y + body.height : Infinity;
    }
  }

  /** 頭目戰中打倒了頭目，主角還站著：要播演出 */
  private bossBeaten() {
    return this.fight?.state === 'on' && this.fight.boss.logic.hp === 0 && this.hero.logic.hp > 0;
  }

  /**
   * 打倒頭目的那個 tick 結尾：音樂停、播擊破的音效、HUD 收起來。演出中主角不會受傷、不接受操作。
   * 打過頭目的攻擊全部在這裡結束（圖留著淡出），頭目不用等它們，下一個 tick 就倒下
   */
  private startKo() {
    const { waves, storms, beams, sword, slash } = this;
    for (const a of [...waves, ...storms, ...beams, sword, slash]) if (a) a.attack.ended = true;
    const camera = this.cameras.main;
    camera.stopFollow();
    camera.panEffect.reset();
    camera.shakeEffect.reset();
    const lines = this.add.graphics().setName(KO_LINES).setScrollFactor(0).setDepth(890);
    this.ko = { t: 0, wait: 0, from: { x: camera.midPoint.x, y: camera.midPoint.y }, lines, shots: [...waves.map((w) => w.sprite), ...storms.map((s) => s.sprite), ...beams.map((b) => b.view), ...(sword ? [sword.sprite] : [])] };
    this.waves = [];
    this.storms = [];
    this.beams = [];
    this.sword = null;
    this.slash = null;
    // 巨蛛召來的蜘蛛跟著倒下
    if (this.fight!.boss.logic.abyss) for (const e of this.enemies) if (isSpider(e.logic) && e.logic.hp > 0) this.fell(e);
    this.clearDrops();
    for (const key of STAGE_SOUNDS) this.sound.removeByKey(key);
    this.wind = null;
    this.fadingWinds = [];
    this.hitstop = 0;
    this.fight!.boss.settle();
    this.hero.logic.invulnTicks = 0;
    skipToRecovery(this.hero.logic);
    dropInputs(this.hero.logic);
    playMusic(this, undefined);
    this.playKey(koSfx(bossOf(this.fight!.boss.logic.kind).nature, this.finisher), KO.gain);
    if (this.fight!.boss.logic.abyss) this.playKey('spider_ko', KO.gain);
    this.showHud(false);
  }

  /**
   * 慢動作：動畫與補間放慢到 1/6；邏輯每 6 個 1/60 秒才跑一個 tick，物理則每 1/60 秒走 1/6 步，
   * 移動才會連續、不會停住再跳一格。動畫的速度是整個遊戲共用的，離開關卡時一定要還原
   */
  private setSlow(on: boolean) {
    this.physics.world.setFPS(on ? TICK_HZ * KO.slow : TICK_HZ);
    this.anims.globalTimeScale = this.tweens.timeScale = on ? 1 / KO.slow : 1;
  }

  /** 演出的 1/60 秒；頭目在空中就先照正常速度落地。演完才解除場地、換回關卡的音樂，把操作還給玩家（演出中按的鍵不算） */
  private tickKo(ko: NonNullable<Stage['ko']>) {
    const { over, shots, slow } = koAt(++ko.t);
    for (const s of ko.shots) shots > 0 ? s.setAlpha(shots) : s.destroy();
    if (shots === 0) ko.shots = [];
    const slowed = slow && !airborne(this.fight!.boss.logic);
    this.setSlow(slowed);
    if (slowed && ko.wait > 0) {
      ko.wait--;
      this.physics.world.singleStep();
    } else {
      ko.wait = slowed ? KO.slow - 1 : 0;
      this.tick({ held: noButtons(), pressed: noButtons() });
    }
    this.koCamera(ko);
    if (!over) return;
    ko.lines.destroy();
    this.ko = null;
    this.pressed = noButtons();
    this.showHud(true);
    this.endFight();
  }

  /** 演出的鏡頭與四周的集中線 */
  private koCamera({ t, from, lines }: NonNullable<Stage['ko']>) {
    const { width, height } = this.cameras.main;
    const { boss } = this.fight!;
    const box = boss.hurtbox();
    const { zoom, cx, cy, x, y } = koCenter(t, { from, hero: this.hero, boss: { x: boss.x, box }, view: { width, height }, map: { width: this.mapWidth, height: this.map.cave?.height ?? height } });
    this.cameras.main.setZoom(zoom).centerOn(x, y);

    // 集中線畫在畫面上、不跟著鏡頭震：鏡頭以畫面中心放大，所以放在中心、用縮小抵銷，再移到頭目在畫面上的位置
    lines.clear().setScale(1 / zoom).fillStyle(0xffffff, KO.lineAlpha * koAt(t).lines);
    lines.setPosition(width / 2 + (box.left + box.right) / 2 - cx, height / 2 + (box.top + box.bottom) / 2 - cy);
    for (const { tip, base } of koLines(Math.floor(t / ticks(KO.lineMs)))) lines.fillTriangle(...tip, ...base[0], ...base[1]);
  }

  /** 這根異空柱現在能不能生怪：自己生的沒滿；頭目戰時場地外的停下來 */
  private pillarActive(pillar: Enemy) {
    const outside = this.fight?.state === 'on' && pillar.x < this.bounds.left;
    return !outside && maySpawn(this.spawnKinds, this.enemies.filter((e) => e.owner === pillar && e.logic.hp > 0).length);
  }

  /** 異空柱生的第 n 隻：種類照順序輪流，從預告時鼓起的那一側冒出來，面向主角 */
  private spawnMimic(pillar: Enemy, n: number) {
    const { spawnX, emergeMs } = ENEMIES.void_pillar;
    const e = this.addEnemy(this.spawnKinds[n % this.spawnKinds.length], pillar.x + pillar.logic.facing * spawnX, true, pillar.y);
    e.owner = pillar;
    e.logic.descend = true;
    e.logic.emerge = ticks(emergeMs);
    e.logic.facing = e.home.facing = pillar.logic.facing;
  }

  /** 開場之後才加進來的敵人 */
  addEnemy(kind: EnemyKind, x: number, mimic = false, y = GROUND_Y) {
    const e = new Enemy(this, this.manifest, kind, x, `${kind}+${this.added++}`, mimic);
    if (this.map.cave) e.placeAt(x, y);
    this.enemies.push(e);
    return e;
  }

  private waitingBoss = (e: Enemy) => this.fight?.state === 'waiting' && this.fight.boss === e;

  /**
   * 頭目戰：主角走到 start 就開戰，鏡頭滑到場地鎖住、左邊封起來；打倒頭目、演出播完就全部解除。
   * 還在場地外的敵人留在外面，不會被邊界拉進來
   */
  private tickFight() {
    const { fight } = this;
    const { arena } = this.map;
    if (!fight || !arena || fight.state === 'over' || this.ko) return;
    const camera = this.cameras.main;
    if (fight.boss.logic.hp === 0) {
      if (!this.bossBeaten()) this.endFight();
    } else if (fight.state === 'waiting' && this.hero.x >= arena.start) {
      // 礦山的場地就是整張圖：鏡頭照樣跟著主角
      if (!this.map.cave) {
        camera.stopFollow();
        camera.pan(arena.left + camera.width / 2, camera.midPoint.y, ARENA_PAN_MS, 'Sine.easeInOut', true);
      }
      // 看著頭目說完話，下一個 tick 才開戰
      if (this.talk('boss')) return;
      if (fight.boss.logic.abyss && !this.enter(fight.boss)) return;
      fight.state = 'on';
      const { logic } = fight.boss;
      if (isForest(logic.kind)) logic.cool = openingCool(logic.kind);
      playMusic(this, arena.music);
      if (this.map.cave) return;
      this.bounds = { left: arena.left + WALL, right: this.mapWidth - WALL };
      const rect = (left: number, right: number) => new Phaser.Geom.Rectangle(left, 0, right - left, GROUND_Y);
      const inside = rect(this.bounds.left, this.bounds.right);
      const outside = rect(WALL, arena.left);
      for (const { body, x } of [this.hero, ...this.enemies]) body.setBoundsRectangle(x > this.bounds.left ? inside : outside);
    }
  }

  /**
   * 深淵巨蛛進場的一個 tick：音樂停下，等主角站定，牠才從畫面外一步一震地走進來，走到定位咆哮。吼完是 true。
   * 主角停在 start 附近，牠站的地方還在畫面外
   */
  private enter(boss: Enemy): boolean {
    const { hero } = this;
    const stop = hero.x + ENEMIES.abyss_spider.enter.to;
    if (!this.entrance) {
      playMusic(this, undefined);
      this.entrance = { skip: this.cornerHint('ESC', '跳過') };
      this.pauseHint.setVisible(false);
      return false;
    }
    if (entering(boss.logic)) return false;
    if (boss.x <= stop + 1) {
      this.endEntrance();
      return true;
    }
    if (hero.logic.state === HeroState.Idle && hero.body.blocked.down) walkIn(boss.logic, stop);
    return false;
  }

  private endEntrance() {
    this.entrance?.skip.destroy();
    this.entrance = null;
    this.pauseHint.setVisible(true);
  }

  /** 跳過進場與咆哮：牠直接站在定位，下一個 tick 開戰 */
  private skipEntrance() {
    for (const key of SPIDER_SFX) this.sound.removeByKey(key);
    const { boss } = this.fight!;
    boss.placeAt(this.hero.x + ENEMIES.abyss_spider.enter.to, boss.y);
    walkIn(boss.logic, boss.x);
  }

  /** 頭目戰結束：開過戰的話，解除場地、鏡頭跟回主角、換回關卡的音樂 */
  private endFight() {
    const fight = this.fight!;
    if (fight.state === 'on') {
      this.bounds = { left: WALL, right: this.mapWidth - WALL };
      for (const { body } of [this.hero, ...this.enemies]) body.setBoundsRectangle();
      this.cameras.main.startFollow(this.hero, false, CAMERA.follow, this.map.cave ? CAVE_FOLLOW_Y : 0);
      playMusic(this, this.stageMusic);
    }
    if (this.entrance) this.endEntrance();
    fight.state = 'over';
  }

  /** 主角的 body（世界座標） */
  private heroBody(): Box {
    return toWorld(hitboxes.body, this.hero.x, this.hero.y, 1);
  }

  /** 除了 self，場上還有沒有活著的敵人；正要掉下來的也算 */
  private alone = (self: Enemy) => this.drops.length === 0 && this.enemies.every((e) => e === self || e.logic.hp === 0);

  /** 在 box 這個高度，左右走得到哪：平地是場地的兩端，礦山是最近的岩石 */
  private walls(box: Box): Span {
    return this.map.cave ? wallsAt(this.solids, box) : this.bounds;
  }

  /** 往後退時不能退出去的那幾塊：平地是單向平台，礦山還有腳下的岩石 */
  private footing(): Platform[] {
    if (!this.map.cave) return this.map.platforms;
    const under = footingAt(this.heroBody(), this.solids, this.ledges);
    return under ? [under] : [];
  }

  /** 裂空刃不能停在牠身上的敵人：倒下的、融化成一灘的、異空柱都不算 */
  private dashFoes() {
    return this.enemies.filter((e) => e.logic.state !== EnemyState.Death && e.hittable && !isPillar(e.logic));
  }

  /** 裂空刃已經衝了 gone px，從目前的位置往 dir 還能突進多遠：不能穿牆、可以穿過敵人，衝完不碰到敵人 */
  private dashReach(dir: 1 | -1, gone: number) {
    const x = this.hero.x;
    // 礦山有上下好幾層：只看會碰到的那一層
    const { top, bottom } = this.heroHurtbox();
    const spans = this.dashFoes().flatMap((e) => {
      const boxes = e.hurtboxes().filter((b) => !this.map.cave || (b.top < bottom && top < b.bottom));
      return e.logic.abyss && boxes.length ? [abyssSpan(e.logic, boxes, DASH.ms)] : boxes;
    });
    const walls = { ...this.walls(this.heroBody()) };
    // 巨蛛還沒進場：衝到開戰的地方為止，不會衝到牠要走進來的那邊
    if (this.fight?.state === 'waiting' && this.fight.boss.logic.abyss) walls.right = Math.min(walls.right, this.map.arena!.start + 60);
    const end = resolveDash({ x, dir, distance: Math.max(0, DASH.distance - gone), body: hitboxes.body }, spans.map((s) => dashSpan(s, hitboxes.body, hitboxes.hurtbox)), walls, DASH.gap);
    return Math.abs(end - x);
  }

  /**
   * X 出招期間的周遭：主角的 hurtbox；會擋主角的敵人（待死亡的不會再造成碰撞傷害、融化成一灘的不擋路，都不算；硬直中的照算。
   * 異空柱碰到不受傷，但也算：不然往前的位移會穿過柱子，後面幾下全部揮空），速度是上一個 tick 交給物理的；
   * 往後最多能退多少（世界邊界，站著時再看腳下的平台）
   */
  private xSpace(): XSpace {
    const hero = this.hero;
    const footY = hero.body.blocked.down ? hero.body.bottom : null;
    return {
      hero: this.heroHurtbox(),
      enemies: this.enemies.filter((e) => !e.logic.dying && e.hittable).flatMap((e) => e.hurtboxes().map((box) => ({ id: e.id, box, vx: e.body.velocity.x }))),
      backRoom: backRoom({ x: hero.x, facing: hero.logic.facing, footY, body: hitboxes.body }, this.walls(this.heroBody()), this.footing()),
    };
  }

  /** 用 entry 的值重開關卡場景；這一幀剩下的 tick 不再跑 */
  private leave(entry: Entry) {
    this.restarting = true;
    this.scene.restart(entry);
  }

  /** 回大地圖；這一幀剩下的 tick 不再跑 */
  private toMap() {
    this.restarting = true;
    this.scene.start('WorldMap');
  }

  /** 死亡動畫播完：關卡停住，疊上遊戲結束的視窗；這一幀剩下的 tick 不再跑，也不能暫停 */
  private gameOver() {
    this.restarting = true;
    this.pauseHint.setVisible(false);
    this.scene.launch('GameOver');
    this.scene.pause();
  }

  /** 這張地圖的敵人全部 HP 歸零就開門；打倒頭目的演出播完才開 */
  isDoorOpen() {
    if (this.map.noDoor) return false;
    return !this.ko && !this.bossBeaten() && doorOpen(this.enemies.map((e) => e.logic.hp));
  }

  /** 門：關著是木門，開著是黑色的門洞，上面顯示「↑」 */
  private drawDoor(open: boolean) {
    this.doorShown = open;
    this.door.setFrame(open ? 'open' : 'closed');
    this.doorHint.setText('↑').setVisible(open);
  }

  /** 這一關在不在大地圖上 */
  private get onRoute() {
    return ROUTE.includes(this.entry.stage);
  }

  /** 走進最後一張的門：當下就存檔；第一次打完有話要說的，說完才顯示關卡完成 */
  private finish() {
    const talking = this.talk('clear', () => this.showComplete());
    this.save();
    if (!talking) this.showComplete();
  }

  /** 關卡停住，畫面中央顯示完成與接下來按什麼 */
  private showComplete() {
    this.complete = true;
    // 完成畫面不能暫停
    this.pauseHint.setVisible(false);
    // 之後不再跑 tick，風聲連同淡出中的一起清掉
    for (const key of STAGE_SOUNDS) this.sound.removeByKey(key);
    const { width, height } = this.scale;
    this.add.graphics().setScrollFactor(0).setDepth(950).fillStyle(0x000000, 0.55).fillRect(0, 0, width, height);
    const text = (y: number, s: string, size: number) =>
      this.add
        .text(width / 2, y, s, { fontFamily: 'sans-serif', fontSize: `${size}px`, color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 8 })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(951);
    text(height / 2 - 60, '關卡完成', 112);
    text(height / 2 + 70, this.onRoute ? '按 Z 回大地圖' : '按 Z 再玩一次', 44);
  }

  /** 主角的 hurtbox 碰到道具就吃掉：平台上的道具從底下跳起來，上半身碰到也算 */
  private pickItems() {
    const box = this.heroHurtbox();
    const alive = this.hero.logic.state !== HeroState.Dead;
    this.items = this.items.filter(({ kind, sprite }) => {
      if (!alive || !overlaps(box, toWorld(ITEM_BOX, sprite.x, sprite.y, 1))) return true;
      eatItem(this.hero.logic, kind);
      this.sfx('pickup');
      sprite.destroy();
      return false;
    });
  }

  /** 重甲兵揮擊的判定格碰到主角：一次揮擊只打中一次（主角無敵就不算打中） */
  private swingHits() {
    const box = this.heroHurtbox();
    for (const e of this.enemies) {
      if (!swingActive(e.logic) || e.logic.swingHit || !overlaps(e.attackBox()!, box)) continue;
      e.logic.swingHit = this.hurt(ENEMIES.heavy.swingDamage, e.logic.facing);
    }
  }

  /** 雜兵碰到主角的 hurtbox 就造成傷害：攻擊期間是那一招的傷害，其他時候是碰撞傷害；硬直中、待死亡的不算 */
  private contactDamage() {
    const hero = this.hero;
    const box = this.heroHurtbox();
    for (const e of this.enemies) {
      const c = contact(e.logic);
      const boxes = c?.boxes?.map((b) => toWorld(b, e.x, e.y, e.logic.facing)) ?? e.hurtboxes();
      if (!c || !boxes.some((b) => overlaps(box, b))) continue;
      if (this.hurt(c.damage, Math.sign(hero.x - e.x) || -hero.logic.facing)) {
        if (c.attack) e.logic.swingHit = true;
        else this.contactHits++;
        break;
      }
    }
  }

  /** 頭目戰時的頭目；沒在打是 null */
  get boss() {
    return this.fight?.state === 'on' ? this.fight.boss.logic : null;
  }

  /** 頭目戰時上方中央有頭目的名字與血條；左上角的 HP 條（不顯示數字）與 MP 條（數字＋每 100 一條刻度）；MP 不夠時按技能，MP 條閃白兩下 */
  private drawHud() {
    const { hp, mp, mpFlash } = this.hero.logic;
    const flash = mpFlash % 9 >= 5;
    const { boss } = this;
    const key = `${hp}/${mp}/${flash}/${boss?.hp}`;
    if (key === this.hudShown) return;
    this.hudShown = key;
    const g = this.hud.clear();
    const bar = (y: number, w: number, h: number, ratio: number, color: number, x = HUD.x) => {
      g.fillStyle(0x1b1b1b).fillRect(x - 4, y - 4, w + 8, h + 8);
      g.fillStyle(0x4a4a4a).fillRect(x, y, w, h);
      g.fillStyle(color).fillRect(x, y, w * ratio, h);
    };
    bar(HUD.hpY, HUD.hpWidth, 26, hp / HERO.hpMax, 0xe0464e);
    bar(HUD.mpY, HUD.mpWidth, 18, flash ? 1 : mp / HERO.mpMax, flash ? 0xffffff : 0x3e8ef0);
    g.lineStyle(3, 0x1b1b1b);
    for (let v = 100; v < HERO.mpMax; v += 100) {
      const x = HUD.x + (HUD.mpWidth * v) / HERO.mpMax;
      g.lineBetween(x, HUD.mpY, x, HUD.mpY + 18);
    }
    this.mpText.setText(`${mp} / ${HERO.mpMax}`);
    if (boss) bar(BOSS_BAR.y, BOSS_BAR.w, BOSS_BAR.h, boss.hp / ENEMIES[boss.kind].hp, 0xd9822b, (this.scale.width - BOSS_BAR.w) / 2);
    this.bossName.setText(boss ? bossOf(boss.kind).boss! : '');
  }

  /** A 的 cut-in：進度變了才整張重畫並上傳；不在 cut-in 期間藏起來。面向右時左進右出，面向左時右進左出。進度跟著邏輯 tick，暫停時不變、不重畫 */
  private updateCutin() {
    const c = this.cutin;
    const p = cutinProgress(this.hero.logic);
    c.image.setVisible(p !== null).setFlipX(this.hero.logic.facing < 0);
    if (p === null) {
      c.shown = null;
      return;
    }
    if (p === c.shown) return;
    const start = performance.now();
    drawCutin(c.texture.context, c.layers, p);
    c.texture.refresh();
    const ms = performance.now() - start;
    c.shown = p;
    c.draws++;
    c.totalMs += ms;
    c.maxMs = Math.max(c.maxMs, ms);
  }

  /** atlas 的一格還原成裁切透明邊之前的原尺寸，放回原本的位置、畫在一張自己的小畫布上（直接拉伸裁切後的圖會移動筆鋒） */
  private unpackFrame(name: string) {
    const frame = this.textures.getFrame('art', name);
    const canvas = document.createElement('canvas');
    canvas.width = frame.realWidth;
    canvas.height = frame.realHeight;
    canvas.getContext('2d')!.drawImage(frame.source.image!, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, frame.x, frame.y, frame.cutWidth, frame.cutHeight);
    return canvas;
  }

  /** 斬擊在判定格打雜兵；劍氣整段飛行都會打 */
  private resolveHits() {
    const hero = this.hero;
    const move = hero.logic.attack;
    if (this.slash && this.slash.move !== move) {
      this.slash.attack.ended = true;
      this.slash = null;
    }
    if (move && !this.slash) this.slash = { move, attack: newAttack(MOVE_HIT[move.move].spec), stopped: false };

    // 單段斬擊造成傷害時停頓；裂空刃路徑上的敵人各 1 段，同一次只在第一次造成傷害時停
    const area = this.heroAttackArea();
    const sound = this.slash && SLASH_HIT_MOVES.includes(this.slash.move.move) ? 'slash_hit' : undefined;
    if (this.slash && area && this.hitAll(this.slash.attack, area, hero.logic.facing, sound) && !(move?.move === 'c_dash' && this.slash.stopped)) {
      this.hitstop = ticks(MOVE_HIT[this.slash.move.move].hitstopMs);
      this.slash.stopped = true;
    }
    for (const w of this.waves) this.hitAll(w.attack, this.waveBox(w), w.dir, 'd_storm_hit');
  }

  /** 主角在判定格的攻擊範圍（世界座標，矩形或扇形）；不在判定期間是 null */
  heroAttackArea(): Area | null {
    const hero = this.hero;
    const active = activeFrame(hero.logic);
    const shape = active && attackShape(HITBOXES, active.move, active.air, active.file);
    const area = shape ? areaOf(shape, hero.x, hero.y, hero.logic.facing) : null;
    // 突刺一個 tick 走 36 px 以上：這一步掃過的地方也算，才不會跳過貼身的敵人
    if (area && active!.move === 'c_dash' && 'left' in area) {
      const dx = hero.body.velocity.x / TICK_HZ;
      return { ...area, left: Math.min(area.left, area.left - dx), right: Math.max(area.right, area.right - dx) };
    }
    return area;
  }

  heroHurtbox(): Box {
    return toWorld(hitboxes.hurtbox, this.hero.x, this.hero.y, this.hero.logic.facing);
  }

  waveBox(w: Wave): Box {
    return toWorld(hitboxes.projectiles.x3_wave, w.sprite.x, w.sprite.y, w.dir);
  }

  /** 長條劍氣這個 tick 的判定框（也用來消彈）；不在傷害期間是 null */
  beamBox(b: Beam): Box | null {
    return beamBoxAt(b.age, b.x, b.y, b.dir);
  }

  stormArea(s: Storm): Area {
    return areaOf(hitboxes.projectiles.d_storm as Circle, s.sprite.x, s.sprite.y, s.dir);
  }

  /** 畫面內（鏡頭看得到）不是待死亡的雜兵：御劍術的追擊名單 */
  private enemiesInView() {
    const v = this.cameras.main.worldView;
    const view = { left: v.x, right: v.x + v.width, top: v.y, bottom: v.y + v.height };
    return this.targets().filter((e) => !e.logic.dying && e.hurtboxes().some((b) => overlaps(view, b)));
  }

  /** 御劍術的手：throw＝飛劍出發的點，catch＝飛回的終點（接住格裡那把劍的位置）；空中施放用空中版的圖量的位置 */
  hand(which: 'throw' | 'catch') {
    const a = this.hero.logic.attack;
    return handPoint(this.hero.x, this.hero.y, this.hero.logic.facing, !!a?.air && !a.landed, which);
  }

  /** 擲劍進入出手格：飛劍從手上出發，追擊名單是現在畫面內的雜兵（施放中敵人靜止，和發動瞬間一樣） */
  private throwSword() {
    const hand = this.hand('throw');
    const list = this.enemiesInView().map(
      (e): SwordFoe => ({
        e,
        get x() {
          return e.aim.x;
        },
        get y() {
          return e.aim.y;
        },
        // 巨蛛爬出畫面就不追了
        get dying() {
          return e.logic.dying || (!!e.logic.abyss && !e.hittable);
        },
      }),
    );
    const dir = this.hero.logic.facing;
    const sprite = this.add.sprite(hand.x, hand.y, 'art', 'effects/s_sword/s_sword_00').setRotation(dir > 0 ? 0 : Math.PI);
    this.sword = { s: newSword(hand.x, hand.y, dir, list), sprite, attack: newAttack(MOVE_HIT.s_control.spec) };
  }

  /**
   * 飛劍一個 tick：直線飛向目前的目標，一律朝著飛行方向；刺中只打這個目標（每下停頓一下），穿過去一段後閃十字光、轉向下一個目標。
   * 刺滿次數或敵人都死了就以同樣的速度飛回手上，終點是接住格裡那把劍的位置；超過時間上限就中止，劍瞬間回到手上
   */
  private tickSword() {
    if (!this.sword) return;
    const { s, sprite, attack } = this.sword;
    const rule = { speed: SUPER_S.speed / TICK_HZ, overshoot: SUPER_S.overshoot, maxHits: SUPER_S.maxHits, maxTicks: ticks(SUPER_S.maxMs) };
    const event = stepSword(s, this.hand('catch'), rule);
    if (event === 'home' || event === 'abort') {
      sprite.destroy();
      attack.ended = true;
      this.sword = null;
      return;
    }
    sprite.setPosition(s.x, s.y).setRotation(Math.atan2(s.dy, s.dx));
    if (event === 'turn') this.crossFlash(s.x, s.y);
    if (event === 'hit' && this.strikeEnemy(attack, s.last!.e, Math.sign(s.dx) || this.hero.logic.facing, { every: 'stab' }) === 'damage') {
      this.hitstop = ticks(MOVE_HIT.s_control.hitstopMs);
    }
  }

  /** 飛劍轉向時的十字閃光：一邊放大一邊轉到正十字，放到最大後淡出 */
  private crossFlash(x: number, y: number) {
    const { growMs, fadeMs, fromScale, spinDeg } = SUPER_S.flash;
    // tween 從下一幀才開始套值：先設好起始的大小與角度，第一幀才不會是全尺寸的正十字
    const flash = this.add.image(x, y, 'art', FLASH_FRAME).setScale(fromScale).setAngle(-spinDeg).setDepth(this.sword!.sprite.depth + 1);
    this.tweens.chain({
      targets: flash,
      tweens: [
        { targets: flash, scale: 1, angle: 0, duration: growMs, ease: 'Cubic.easeOut' },
        { targets: flash, alpha: 0, duration: fadeMs },
      ],
      onComplete: () => flash.destroy(),
    });
  }

  /** 飛劍碰到敵方彈丸的範圍：照劍水平時的框，不跟著角度轉 */
  swordBox(sword: FlyingSword): Box {
    return toWorld(hitboxes.projectiles.s_sword, sword.s.x, sword.s.y, Math.cos(sword.sprite.rotation) < 0 ? -1 : 1);
  }

  /** 打得到的雜兵（死亡動畫中、已移除的、融化成一灘的、還沒開戰的頭目不算；待死亡的照樣打得到） */
  private targets() {
    return this.enemies.filter((e) => e.logic.state !== EnemyState.Death && e.logic.state !== EnemyState.Gone && e.hittable && !this.waitingBoss(e));
  }

  /** 播單獨一個檔的音效 */
  sfx(key: Sfx) {
    this.playKey(key, SFX_GAIN[key] ?? 1);
  }

  /** 播一個事件的音效：照順序輪流挑那一組的下一個檔 */
  private playEvent(event: SfxEvent, volume = SFX_EVENTS[event].gain) {
    this.playKey(nextKey(this.variants, event), volume);
  }

  /** 播 assets/sfx/ 的一個檔，volume 是 0～1（開發模式記下播了哪個檔、在哪個 tick）。打倒頭目的演出中只播擊破的音效與巨蛛的叫聲 */
  private playKey(key: string, volume: number) {
    if (this.ko && ![...KO_SFX, 'spider_ko'].includes(key)) return;
    this.sound.play(key, { volume });
    this.events.emit(SOUND_EVENT, key);
  }

  /** 主角受到攻擊：真的受傷（不是無敵中、施放中、打倒頭目的演出中）才播受傷音效。回傳有沒有受傷 */
  private hurt(damage: number, dir: number): boolean {
    if (this.ko) return false;
    const hurt = hurtHero(this.hero.logic, damage, dir);
    if (hurt) this.playEvent('hero_hurt');
    return hurt;
  }

  /** tick 結尾：一起播這個 tick 的命中音效（同一個 tick 疊在一起的照混音規則改音量） */
  private playHitSounds() {
    for (const s of mixTick(this.hitSounds)) this.playEvent(s.event, s.volume);
    this.hitSounds = [];
  }

  /**
   * 攻擊實例接觸一隻雜兵：段數上限與判定間隔內才造成傷害、回 MP；dir 是擊退方向。
   * 命中（含超過段數上限的接觸）播命中音效，同一個攻擊實例至少隔 80 ms：sound 是事件時播那一組，音量照第一聲、連打調整，
   * 留到 tick 結尾一起播；沒給就播 hit。sound 是 { every }（飛劍的刺擊）時每一下都播：
   * 飛劍來回刺同一隻時兩下只隔約 4 個 tick，套 80 ms 的間隔會每隔一下就沒聲音
   */
  private strikeEnemy(attack: AttackInstance, e: Enemy, dir: number, sound?: SfxEvent | { every: Sfx }): HitResult {
    const tick = this.hero.logic.tick;
    const alive = e.logic.hp > 0;
    const { result, mp } = strike(attack, e.logic, tick);
    if (result === 'none') return result;
    if (alive && e.logic.hp === 0 && e === this.fight?.boss) {
      this.finisher = attack === this.slash?.attack ? this.slash.move.move : attack === this.sword?.attack ? 's_control' : null;
    }
    const prev = attack.lastSound;
    if (typeof sound === 'object') this.sfx(sound.every);
    else if (hitSoundDue(attack, tick, ticks(SOUND.hitGapMs))) {
      if (sound) this.hitSounds.push({ event: sound, volume: hitVolume(sound, prev, tick), first: prev === undefined });
      else this.sfx('hit');
    }
    this.hero.logic.mp = addMp(this.hero.logic.mp, mp);
    hurtEnemy(e.logic, dir, result === 'damage', attack.spec.knockback);
    e.flash();
    this.events.emit(HIT_EVENT, e, result, result === 'damage' ? attack.spec.damage : 0, attack);
    return result;
  }

  /** 攻擊範圍碰到的每隻雜兵各接觸一次；dir 是擊退方向，sound 是命中時播哪一組音效（沒給照舊）。回傳這一次有沒有對誰造成傷害 */
  private hitAll(attack: AttackInstance, area: Area, dir: number, sound?: SfxEvent): boolean {
    let damaged = false;
    for (const e of this.targets()) if (e.hurtboxes().some((b) => touches(area, b)) && this.strikeEnemy(attack, e, dir, sound) === 'damage') damaged = true;
    return damaged;
  }

  /** 旋風刀的斬擊判定結束：在扇形的圓心生成暴風圈，往施放時的面向前進 */
  private spawnStorm() {
    const dir = this.hero.logic.facing;
    const c = hitboxes.attacks.d_slash;
    const y = this.hero.y + c.cy;
    let x = this.hero.x + dir * c.cx;
    // 貼著礦山的岩壁施放：不生在岩石裡
    if (this.map.cave) {
      const { left, right } = wallsAt(this.solids, { left: this.hero.x, right: this.hero.x, top: y - 1, bottom: y + 1 });
      x = Phaser.Math.Clamp(x, left, right);
    }
    const sprite = this.add.sprite(x, y, 'art').play('effects/d_storm');
    this.storms.push({ sprite, dir, age: 0, attack: newAttack(multiHit(storm)) });
  }

  /**
   * 爆破疾風斬：斬擊的判定開始之前，在發射點（施放時的腳底往前、往上）生成長條劍氣，之後主角怎麼動它都留在原地。
   * 圖照時間表每個 tick 換；整束放在一個容器裡放大，面向左時左右鏡射
   */
  private spawnBeam() {
    const { x, y } = this.hero;
    const dir = this.hero.logic.facing;
    const parts = Array.from({ length: 7 }, () => this.add.image(0, 0, beamTexture(0)).setOrigin(0, 0).setVisible(false));
    const view = this.add.container(x + dir * BEAM_EMITTER.x, y + BEAM_EMITTER.y, parts).setScale(dir * BEAM_SCALE, BEAM_SCALE);
    this.beams.push({ view, parts, x, y, dir, age: -1, attack: newAttack(multiHit(beam)) });
    // 風聲播一次就停（約 1.9 秒，含前面的預備與後面的餘風）；每道劍氣各播各的
    this.playEvent('a_beam_wind');
  }

  /**
   * 長條劍氣：每個 tick 照時間表換圖；傷害期間打前端以內碰到的雜兵（多段、不停頓），傷害結束時攻擊實例也結束。
   * 之後的收尾只是畫面，播完才移除
   */
  private tickBeams() {
    for (const b of this.beams) {
      const f = ++b.age;
      const box = this.beamBox(b);
      if (box) this.hitAll(b.attack, box, b.dir, 'a_beam_cut');
      if (f === BEAM_PRE + BEAM_LIFE) b.attack.ended = true;
      if (f < BEAM.clearAt) showBeam(b.parts, keyAt(f)!);
      else b.view.destroy();
    }
    this.beams = this.beams.filter((b) => b.age < BEAM.clearAt);
  }

  /** 暴風圈：每個 tick 打碰到的雜兵（多段、不停頓、不傷主角）再往前走，前緣碰到牆就停在牆邊；時間到就消失 */
  private tickStorms() {
    const { r } = hitboxes.projectiles.d_storm;
    for (const s of this.storms) {
      this.hitAll(s.attack, this.stormArea(s), s.dir, 'd_storm_hit');
      // 已經離開的敵人不算還在被它打：HP 歸零的不用等它消失就能倒下（再碰到會重新算進來）
      for (const e of this.targets()) if (!e.hurtboxes().some((b) => touches(this.stormArea(s), b))) e.logic.hitBy.delete(s.attack);
      const { x, y } = s.sprite;
      const { left, right } = this.walls({ left: x, right: x, top: y - 1, bottom: y + 1 });
      const room = s.dir > 0 ? right - r - x : x - left - r;
      s.sprite.x += s.dir * Math.max(0, Math.min(storm.speed / TICK_HZ, room));
      if (++s.age < ticks(storm.lifeMs)) continue;
      s.sprite.destroy();
      s.attack.ended = true;
    }
    this.storms = this.storms.filter((s) => !s.attack.ended);
  }

  /**
   * 風聲：場上有暴風圈就循環播放（同時有好幾個也只播一個）；最後一個消失時淡出，淡完就清掉，之後再放 D 就開新的。
   * 淡出跟著 tick 走、不用 tween：tween 照牆上的時間跑，機器忙的時候和遊戲時間差很多
   */
  private tickWind() {
    const fadeTicks = ticks(SOUND.windFadeMs);
    this.fadingWinds = this.fadingWinds.filter((f) => {
      if (--f.left > 0) {
        f.sound.volume = f.left / fadeTicks;
        return true;
      }
      f.sound.destroy();
      return false;
    });
    if (this.storms.length > 0 && !this.wind) {
      this.wind = this.sound.add('storm', { loop: true });
      this.wind.play();
      this.events.emit(SOUND_EVENT, 'storm');
    } else if (this.storms.length === 0 && this.wind) {
      this.fadingWinds.push({ sound: this.wind, left: fadeTicks });
      this.wind = null;
    }
  }

  private spawnWave() {
    const dir = this.hero.logic.facing;
    const sprite = this.add
      .sprite(this.hero.x + dir * WAVE.spawnX, this.hero.y + WAVE.spawnY, 'art')
      .setFlipX(dir < 0)
      .play('effects/x3_wave');
    this.waves.push({ sprite, fromX: sprite.x, dir, age: 0, attack: newAttack(multiHit(WAVE)) });
    this.wavesSpawned++;
  }

  /** 砲手的彈丸從腳底前方、上方出來，朝面向的方向水平飛；毒液史萊姆的酸液球走拋物線 */
  private spawnBullet(e: Enemy) {
    const { muzzleX, muzzleY, bulletSpeed, bulletDamage } = ENEMIES.gunner;
    const dir = e.logic.facing;
    const kind = e.logic.kind as Bullet['kind'];
    const p: Projectile = kind === 'poison_slime' ? spitBall(e.logic, this.hero.x)
      : kind === 'mine_spider' ? webBall(e.logic, this.hero)
      : { x: e.x + dir * muzzleX, y: e.y - muzzleY, vx: (dir * bulletSpeed) / TICK_HZ, damage: bulletDamage };
    this.bullets.push({ p, kind, sprite: this.add.sprite(p.x, p.y, 'foes').play(`enemies/${kind}/bullet`) });
    if (kind === 'gunner') this.sfx('gunner_shot');
  }

  /**
   * 彈丸往前飛，撞到地圖兩端的牆（酸液球還有地面）就消失。敵方的：旋風刀的斬擊（判定格）與暴風圈碰到就反射；主角其他的攻擊（斬擊判定格、劍氣）
   * 碰到就消除（不回 MP、不停頓，劍氣照樣往前飛）；打中主角照一般受擊、彈丸消失，主角無敵中就穿過去。
   * 被反射的：打中第一個敵人（1 段、不回 MP、不停頓）就消失，靜止中照樣飛
   */
  private moveBullets() {
    const heroBox = this.heroHurtbox();
    const slash = this.heroAttackArea();
    const dSlash = slash !== null && this.hero.logic.attack?.move === 'd_slash';
    const cuts: Area[] = [
      ...(slash && !dSlash ? [slash] : []),
      ...this.waves.map((w) => this.waveBox(w)),
      ...this.beams.flatMap((b) => this.beamBox(b) ?? []),
      ...(this.sword ? [this.swordBox(this.sword)] : []),
    ];
    const mirrors: Area[] = [...(slash && dSlash ? [slash] : []), ...this.storms.map((s) => this.stormArea(s))];
    const bounds = this.map.cave ? { left: -Infinity, right: Infinity, solids: this.solids } : { ...this.bounds, bottom: GROUND_Y };
    this.bullets = this.bullets.filter((b) => {
      const { p, sprite } = b;
      const result = stepProjectile(p, hitboxes.enemies[b.kind].bullet, bounds, heroBox, cuts, this.frozen, mirrors);
      if (result === 'reflect') {
        sprite.setFlipX(p.vx < 0);
        this.sfx('reflect');
      }
      const hit = p.attack ? this.targets().find((e) => e.hurtboxes().some((box) => overlaps(this.bulletBox(b), box))) : undefined;
      const web = b.kind === 'mine_spider';
      const caught = web && !!hit?.catchWeb();
      if (hit && !web) this.strikeEnemy(p.attack!, hit, Math.sign(p.vx), 'hero_hurt');
      const gone = hit || result === 'wall' || result === 'cut' || (result === 'hero' && (web ? !this.ko && webHero(this.hero.logic) : this.hurt(p.damage, Math.sign(p.vx))));
      if (!gone) {
        sprite.setPosition(p.x, p.y);
        return true;
      }
      if (p.attack) p.attack.ended = true;
      sprite.destroy();
      if (caught || (web && result === 'hero')) this.sfx('slime_land');
      else if (b.kind !== 'gunner' && (result === 'wall' || (web && hit))) this.splash(p, b.kind);
      return false;
    });
  }

  /** 酸液球在碰到的地方濺開：只是畫面，不造成傷害 */
  private splash({ x, y }: Projectile, kind: Bullet['kind']) {
    this.sfx('slime_land');
    const s = this.add.sprite(x, y, 'foes').play(`enemies/${kind}/splash`);
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
  }

  /** 異空擬體倒下：在原地播共用的融化動畫，大小照怪物的高度縮放。格由邏輯的 tick 指定，慢動作時才對得上 */
  private melt(e: Enemy) {
    this.sfx('void_melt');
    const { canvas, pivot } = this.manifest.groups[MELT.group];
    const s = this.add
      .sprite(e.x, e.y, 'void')
      .setOrigin(pivot![0] / canvas[0], pivot![1] / canvas[1])
      .setScale(hitboxes.enemies[e.logic.kind].hurtbox.h / MELT.height)
      .setFlipX(e.logic.facing < 0)
      .play(MELT.group);
    s.anims.pause();
    this.melting.push({ sprite: s, t: 0 });
  }

  private tickMelts() {
    this.melting = this.melting.filter((m) => {
      const frame = frameAt(this.manifest.groups[MELT.group], ++m.t);
      if (frame) m.sprite.setFrame(`${MELT.group}/${frame.file}`);
      else m.sprite.destroy();
      return frame;
    });
  }

  bulletBox({ p, kind }: Bullet): Box {
    return toWorld(hitboxes.enemies[kind].bullet, p.x, p.y, Math.sign(p.vx) || 1);
  }

  /** 劍氣等速往前飛，lifeMs 後消失 */
  private moveWaves() {
    const speed = WAVE.distance / ticks(WAVE.lifeMs);
    for (const w of this.waves) {
      w.sprite.x += w.dir * speed;
      // 礦山：中間的高度碰到岩石就散掉
      const { x, y } = w.sprite;
      const inRock = this.solids.some((s) => s.left < x && x < s.right && s.top < y && y < s.bottom);
      if (++w.age < ticks(WAVE.lifeMs) && !inRock) continue;
      w.sprite.destroy();
      w.attack.ended = true;
    }
    this.waves = this.waves.filter((w) => !w.attack.ended);
  }

  /** 這張地圖的鏡頭倍率 */
  private get zoom() {
    return this.map.camera?.zoom ?? 1;
  }

  /** 鏡頭看得到多寬、最上面的 y（最下面固定是畫面底部） */
  private get view() {
    const { width, height } = this.scale;
    return { width: width / this.zoom, top: height - height / this.zoom };
  }

  /**
   * 腳下有陰影的：主角、居民、敵人。地面記最後站過的高度，跳起來時陰影留在那裡變淡。
   * 史萊姆王與深淵巨蛛沒有：牠們地上的影子是落點的預告，混在一起會看錯
   */
  private standing(): Standing[] {
    const bodies = [this.hero, ...this.enemies.filter((e) => e.visible && e.hittable && e.logic.kind !== 'slime_king')];
    for (const o of bodies) if (o.body.blocked.down) this.stoodAt.set(o, o.y);
    return [
      ...this.npcs.map((n) => ({ x: n.x, ground: n.y, width: n.displayWidth + 50, height: 0, alpha: 1 })),
      ...bodies.flatMap((o) => {
        const ground = this.stoodAt.get(o);
        if (ground === undefined) return [];
        return [{ x: o.x, ground, width: o === this.hero ? 190 : o.body.width + 90, height: ground - o.y + (o instanceof Enemy ? o.lift : 0), alpha: o === this.hero ? 1 : o.alpha }];
      }),
    ];
  }

  /** 右上角的按鍵提示：離右邊和 HP 條離左邊一樣遠。字寬每台電腦不同，先畫再靠右 */
  private cornerHint(key: string, text: string) {
    const hint = keyHint(this, 0, HUD.hpY, [key], text).setScrollFactor(0).setDepth(900);
    hint.setX(this.scale.width - HUD.x - hint.getBounds().right);
    this.pin(hint);
    return hint;
  }

  /** 不跟鏡頭捲動的東西照畫面座標擺好之後呼叫：鏡頭以畫面中心縮小，這裡放大回來、從中心推開，畫面上的位置與大小不變 */
  private pin(o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) {
    const { width, height } = this.scale;
    o.setPosition(width / 2 + (o.x - width / 2) / this.zoom, height / 2 + (o.y - height / 2) / this.zoom).setScale(o.scaleX / this.zoom, o.scaleY / this.zoom);
  }

  /**
   * 背景與地形（左右重複的圖）：遠景半速、中景 3/4 速捲動；地面上面一排是地表、下面是土；
   * 單向平台用平台圖上半部的板子，縮到平台的厚度
   */
  private drawBackground(map: MapData) {
    if (map.cave) return drawCave(this, map, this.solids);
    const { height } = this.scale;
    const { width, top: sky } = this.view;
    const { far, farTint, mid, midTint, ground, painted, props = 'forest_props' } = map.theme;
    // 捲動係數 f 的圖層要涵蓋的寬度：畫面寬，加上鏡頭捲到底時這一層跟著移動的距離
    const span = (f: number) => width + (this.mapWidth - width) * f;
    // 鏡頭縮小時，捲到最左邊的 scrollX 不是 0：捲動慢的圖層要往左挪，左緣才對得齊
    const left = (f: number) => ((this.scale.width - width) / 2) * (1 - f);
    const imageHeight = (key: string) => this.textures.get(key).getSourceImage().height;
    const back = this.add.tileSprite(left(0.5), sky, span(0.5), GROUND_Y - sky, far).setOrigin(0).setScrollFactor(0.5, 1).setTileScale(painted ? (GROUND_Y - sky) / imageHeight(far) : BACKDROP.farScale);
    if (farTint !== undefined) back.setTint(farTint);
    drawFog(this, map, 'far');
    const midScale = painted ? (GROUND_Y - sky) / imageHeight(mid) : BACKDROP.midScale;
    const midHeight = imageHeight(mid) * midScale;
    this.add.tileSprite(left(0.75), GROUND_Y - midHeight, span(0.75), midHeight, mid).setOrigin(0).setScrollFactor(0.75, 1).setTileScale(midScale).setTint(midTint ?? 0xffffff);
    drawFog(this, map, 'mid');
    drawShafts(this, map, { left: left(0.75), top: sky, width: span(0.75) });

    if (painted) {
      const { groundScale, groundSurface, tuft, platformScale, platformSurface, propScale, propBase } = PAINTED;
      for (const [art, x] of map.decor ?? []) this.add.image(x, GROUND_Y, art).setOrigin(0.5, 1).setScale(PAINTED.decorScale);
      for (const p of map.props ?? []) this.add.image(p.x, GROUND_Y, props, p.kind).setOrigin(0.5, propBase / 512).setScale(propScale);
      const above = tuft * groundScale;
      this.add
        .tileSprite(0, GROUND_Y - above, this.mapWidth, height - GROUND_Y + above, `${ground}_ground`)
        .setOrigin(0)
        .setTileScale(groundScale)
        .setTilePosition(0, groundSurface - tuft);
      for (const p of map.platforms) this.add.image(p.x, p.top - platformSurface * platformScale, `${ground}_platform`, `${p.w}`).setOrigin(0).setScale(platformScale);
      return;
    }

    const top = imageHeight(`ground_top_${ground}`) * BACKDROP.groundScale;
    this.add.tileSprite(0, GROUND_Y, this.mapWidth, top, `ground_top_${ground}`).setOrigin(0).setTileScale(BACKDROP.groundScale);
    this.add.tileSprite(0, GROUND_Y + top, this.mapWidth, height - GROUND_Y - top, `ground_fill_${ground}`).setOrigin(0).setTileScale(BACKDROP.groundScale);
    for (const p of map.platforms) {
      this.add.tileSprite(p.x, p.top, p.w, PLATFORM_THICKNESS, `platform_${ground}`).setOrigin(0).setTileScale(PLATFORM_THICKNESS / BACKDROP.platformBoard);
    }
  }
}
