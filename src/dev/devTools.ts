import Phaser from 'phaser';
import type { AttackInstance, HitResult } from '../combat/attack';
import { koAt } from '../combat/ko';
import { beamReach } from '../combat/beam';
import { toWorld, type Area, type Box } from '../combat/hitbox';
import type { XMoveMode } from '../combat/resolveXMove';
import hitboxes from '../data/hitboxes.json';
import type { Talk } from '../data/dialogue';
import type { Manifest } from '../data/manifest';
import { litCaps } from '../data/demo';
import { FOOD_KEY, type Food } from '../data/food';
import { GROUND_Y, HERO, KO, KO_SFX, MUSIC, SPIDER_SFX, TICK_HZ, X_SPACING, ticks, type EnemyKind } from '../data/tuning';
import type { Enemy } from '../entities/Enemy';
import { abyssHarm } from '../entities/abyssLogic';
import { hurtEnemy, swingActive } from '../entities/enemyLogic';
import { EnemyState } from '../entities/enemyState';
import { shadowOf } from '../entities/slimeKing';
import { MOOD_NAME } from '../scenes/mood';
import { cutinProgress, heroView, HeroState, phaseOf, webHero, type Attack, type XMoveStats } from '../entities/heroLogic';
import type { Dialogue } from '../scenes/Dialogue';
import type { GameOver } from '../scenes/GameOver';
import type { Pause } from '../scenes/Pause';
import { CUTIN_TEXTURE } from '../scenes/cutinView';
import { KO_LINES } from '../scenes/koView';
import { FLASH_FRAME, HIT_EVENT, MELT, onKey, SOUND_EVENT, textStyle } from '../scenes/shared';
import type { Stage } from '../scenes/Stage';
import { installStageSelect, STAGE_SELECT_KEY } from './StageSelect';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const COLOR = { hurtbox: 0x2f7bff, attack: 0xff3040, wave: 0xff9a1f, enemyAttack: 0x9b30ff, cross: 0xe0218a };
/** X 出招時到間距線的那條線：綠＝照原本的走、黃＝往前被截短、藍＝往後退、紅＝該退卻退不了 */
const MODE_COLOR: Record<XMoveMode, number> = { free: 0x33cc55, clamp: 0xffd23f, push: 0x00b7ff, stuck: 0xff3040 };

/** 長條劍氣碰到敵人的一次：enemy＝敵人的 id，f＝光束生成後第幾個 tick，damage＝有沒有造成傷害 */
export interface BeamHit {
  enemy: number;
  f: number;
  damage: boolean;
}

/** 長條劍氣看得到的一張圖：格名，與裁切後看得到的部分在世界座標的範圍 */
export interface BeamPart extends Box {
  frame: string;
}

/** X 連段一招的位移紀錄；phase 是現在的段（預備／判定／收招），已結束的招沒有 */
export interface XMoveView extends XMoveStats {
  action: string;
  phase?: string;
}

// 只在開發模式（npm run dev）載入：正式建置裡 import.meta.env.DEV 是 false，這段會被整個拿掉

export interface GameState {
  groundY: number;
  hero: {
    x: number;
    y: number;
    /** 主角圖看得到的部分（alpha ≥ 128）在畫面上的下緣；全透明的格是 null */
    bottom: number | null;
    /** 邏輯目前的動作 */
    anim: string;
    frame: string;
    state: string;
    facing: number;
    vx: number;
    vy: number;
    /** 正在出的招（x1／x2／x3），沒有是 null */
    move: string | null;
    hp: number;
    mp: number;
    /** 作弊鍵 3 的無敵 */
    invincible: boolean;
    /** 被蛛網纏住；cuts＝已經砍了幾段 */
    web: { on: boolean; cuts: number };
    /** A 的 cut-in 進行到哪（0～1）；不在 cut-in 是 null */
    cutin: number | null;
  };
  /**
   * A 的 cut-in 的畫布：Image 的擺法（畫面座標）、上次畫的進度、這個場景重畫＋上傳了幾次與花的毫秒、
   * 5 層還原後的尺寸、貼圖管理器裡 cut-in 的貼圖有幾張、Phaser 畫布池裡有幾張畫布
   */
  cutinView: {
    visible: boolean;
    x: number;
    y: number;
    originX: number;
    originY: number;
    scaleX: number;
    scaleY: number;
    scrollFactorX: number;
    scrollFactorY: number;
    depth: number;
    flipX: boolean;
    shown: number | null;
    draws: number;
    avgMs: number;
    maxMs: number;
    layers: Record<string, [number, number]>;
    textures: number;
    canvasPool: number;
  };
  /** id＝這張地圖裡的編號，對得上長條劍氣的 hits；mimic＝異空擬體、owner＝生出它的異空柱的編號；outlined＝霸體的外框有沒有顯示、flash＝整隻正在閃什麼顏色、dazed＝頭上有星星在轉；
   * shadow＝泰山壓頂的影子（locked＝已經固定），沒有是 null；
   * abyss＝深淵巨蛛正在做什麼、做到第幾個 tick、八隻腳踩在哪；
   * frame＝顯示中的格名、lift＝小跳讓圖離地多高、bodyBottom＝身體判定框的下緣 */
  enemies: { id: number; kind: string; mimic: boolean; webbed: boolean; owner: number | null; x: number; y: number; state: string; frame: string; lift: number; bodyBottom: number; facing: number; hp: number; armor: { left: number; max: number; broken: number }; outlined: boolean; flash: number | null; angle: number; dazed: boolean; shadow: { x: number; locked: boolean } | null; abyss: { phase: string; t: number; feet: { x: number; y: number }[] } | null }[];
  /** 深淵巨蛛落下之前的蛛絲看得到幾條 */
  bossSilk: number;
  /** 正要掉下來的蜘蛛：影子在哪 */
  drops: { x: number; y: number }[];
  /** 這張地圖的光影：每一種圖看得到幾張、腳下有幾個陰影；behind＝全部畫在門與所有角色後面 */
  mood: { counts: Record<string, number>; shadows: number; behind: boolean };
  /** 裂空刃的殘影：分身看得到幾個、劍光的高度（沒有劍光是 null） */
  afterimage: { ghosts: number; streak: { y: number } | null };
  /** 重擊落地的揚塵；behindHero＝畫在主角後面 */
  dust: { x: number; width: number; t: number; behindHero: boolean }[];
  /** 地圖上還沒被吃掉的道具 */
  items: { kind: string; x: number; y: number }[];
  /** 居民：看著左邊還是右邊、頭上有沒有「SPACE」 */
  npcs: { name: string; x: number; facing: 1 | -1; hint: boolean }[];
  /** 走近城鎮的左端、右端，看得到「離開城鎮」 */
  exitHints: boolean[];
  /** 跳躍挑戰地面上的每個路牌，看不看得到「↑ 回到起點」 */
  signHints: boolean[];
  /** 站在終點的野莓前面，看得到「SPACE」 */
  goalHint: boolean;
  /** 進跳躍挑戰的開場鏡頭播到第幾個 tick；沒在播是 null */
  tour: number | null;
  /** 頭目正在進場 */
  entrance: boolean;
  /** 深淵巨蛛自己的音效有沒有在播 */
  spiderSound: 'playing' | 'paused' | null;
  /** 咆哮的霧圈看得到幾圈 */
  rings: number;
  /** 跳躍挑戰的示範演到第幾個 tick、這一段哪幾個鍵帽亮著；沒在示範是 null */
  demo: { t: number; lit: boolean[] } | null;
  /** 換圖的淡出、淡入還在進行 */
  fading: boolean;
  /** 帶著的食物，剛拿到的在最前面 */
  food: Food[];
  /** 這張地圖打中敵人回了多少 MP（不含自然回復與道具；超過上限捨去的也算） */
  mpFromHits: number;
  /** 飛行中的彈丸（中心）；reflected＝被主角反射、改成主角陣營 */
  bullets: { x: number; y: number; reflected: boolean }[];
  /** 正在播的酸液球濺開特效 */
  splashes: { x: number; y: number }[];
  /** 正在播的融化動畫 */
  melts: { x: number; y: number; frame: string; scale: number }[];
  /** 旋風刀的暴風圈（中心）；hits＝它對同一個敵人最多造成了幾段傷害 */
  storms: { x: number; y: number; hits: number }[];
  /**
   * 爆破疾風斬的長條劍氣：x、y＝施放時的腳底，dir＝面向，age＝生成後第幾個 tick，reach＝這個 tick 打得到多遠
   * （從發射點量的遊戲 px，不在傷害期間是 null），attack＝攻擊實例的編號，hits＝它每次碰到敵人，parts＝看得到的每張圖
   */
  beams: { x: number; y: number; dir: number; age: number; reach: number | null; attack: number; hits: BeamHit[]; parts: BeamPart[] }[];
  /**
   * 御劍術的飛劍；returning＝不再攻擊、正在飛回手上；hits＝刺中了幾下；
   * to＝現在飛向的點（目標敵人的刺擊點，飛回時是接住格裡那把劍的位置），穿過敵人的途中是 null；rotation＝圖的角度（弧度）
   */
  sword: { x: number; y: number; returning: boolean; hits: number; to: { x: number; y: number } | null; rotation: number } | null;
  /** 畫面上的十字閃光（飛劍轉向的位置），依出現的先後排；angle 是度 */
  flashes: { x: number; y: number; scale: number; angle: number; alpha: number }[];
  /** 飛行中的劍氣，x 是世界座標，fromX 是生成時的 x */
  waves: { x: number; y: number; fromX: number }[];
  /** 這一局生成過幾道劍氣 */
  wavesSpawned: number;
  /** 判定框、傷害數字這些開發用的顯示開著沒 */
  devShown: boolean;
  cameraX: number;
  /** 邏輯跑過的 tick 數 */
  tick: number;
  /** 哪一關（代號） */
  stage: string;
  /** 第幾張地圖（0 起算） */
  map: number;
  /** 進入這張地圖時的 HP／MP：死亡重來用 */
  entry: { hp: number; mp: number };
  doorOpen: boolean;
  /** 門上面的字；沒有顯示是 null */
  doorHint: string | null;
  /** 關卡完成畫面 */
  complete: boolean;
  /** 對話中正在顯示的那一句與選項；沒有是 null */
  dialogue: ReturnType<Dialogue['view']> | null;
  /** 關卡停住（暫停畫面、選關清單，或測試用的定格） */
  paused: boolean;
  /** 暫停畫面：有哪些分頁、目前這一頁與它的文字、選到哪個選項；沒開是 null */
  pauseMenu: ReturnType<Pause['view']> | null;
  /** 遊戲結束的視窗：有哪些選項、選到哪一個；沒開是 null */
  gameOver: ReturnType<GameOver['view']> | null;
  /** 選關清單開著時的項目與選到第幾項；沒開是 null */
  stageSelect: { options: string[]; selected: number; firstTalk: boolean } | null;
  /** 這一局播過的音效：鍵 → 每次播放時的 tick */
  sounds: Record<string, number[]>;
  /** 暴風圈的風聲，看音效管理器裡實際的音效：有在播是 'playing'，都暫停中是 'paused'，沒有是 null */
  wind: 'playing' | 'paused' | null;
  /** 長條劍氣的風聲，看法同上 */
  beamWind: 'playing' | 'paused' | null;
  /** 正在出的 X 招：往前、被往後推的累計，最後一個 tick 的 mode 與間距；不在 X 是 null */
  xMove: XMoveView | null;
  /** 已結束的 X 各招，舊的在前：網頁一幀可能跑好幾個 tick，每一招的最終值看這裡 */
  xMoveLog: XMoveView[];
  /** 主角吃到碰撞傷害的次數（這張地圖） */
  contactHits: number;
  /** 必殺技的靜止中 */
  frozen: boolean;
  /** 最後走過的安全位置（平地是入口）；returning＝正在送回去，經過幾個 tick */
  safe: { x: number; y: number };
  returning: number | null;
  /** 礦山的機關走到第幾個 tick */
  caveT: number;
  /** 移動平台現在的位置 */
  movers: { x: number; top: number; w: number }[];
  /** 頭目戰：狀態、血條上的名字（沒有血條是空字串）、目前左右能走到哪 */
  fight: { state: string; name: string } | null;
  /** 打倒頭目的演出：過了幾個 tick（1/60 秒）、還有幾個淡出中的招式；沒有在演是 null */
  ko: { t: number; shots: number } | null;
  /** 打倒頭目的音效，看法同暴風圈的風聲 */
  koSound: 'playing' | 'paused' | null;
  /** 動畫、補間的倍率，與物理一秒走幾步：慢動作時不是 1、1、60 */
  speed: { anims: number; tweens: number; physics: number };
  /** 打倒頭目時的集中線：第幾組、不透明度、放大幾倍；畫面上沒有是 null */
  koLines: { set: number; alpha: number; scale: number } | null;
  /** 鏡頭放大幾倍、看得到世界座標的哪個範圍 */
  camera: { zoom: number; view: Box };
  /** HUD 有沒有顯示 */
  hud: boolean;
  /** 按鍵提示佔的範圍；沒有或收起來是 null。start＝第一關起點的四行（世界座標），pause＝右上角的操作說明（畫面座標） */
  hints: { start: Box | null; pause: Box | null };
  bounds: { left: number; right: number };
  /** 開著的音樂：檔名 → 播放中或暫停、播到第幾秒 */
  music: Record<string, { state: 'playing' | 'paused' | null; seek: number }>;
  /** 記憶體裡有哪幾首音樂 */
  songs: string[];
  /** 畫面正在震動 */
  shaking: boolean;
  /** 不在大地圖 */
  worldMap: null;
}

/** 關卡以外的場景自己的狀態：大地圖每個點的狀態、游標在第幾個、下面那一行字；標題是不是正在淡出；開場是哪張圖、是不是正在淡入淡出、圖的上下緣在畫面的 y、說到哪一句 */
export interface SceneView {
  koSound?: GameState['koSound'];
  worldMap?: { nodes: string[]; selected: number; label: string };
  /** 大地圖的 Credits 開著時顯示的每一行；沒開是 null */
  credits?: string[] | null;
  title?: { leaving: boolean };
  opening?: { image: string; fading: boolean; top: number; bottom: number };
  dialogue?: GameState['dialogue'];
  /** 看得到、卻用到還沒載好的圖的東西有幾個 */
  missing?: number;
}

interface Tools {
  getState(): GameState | (SceneView & Pick<GameState, 'music' | 'songs'>);
  /** 暫停與繼續關卡場景（畫面照樣算繪）：瀏覽器測試用來定格截圖 */
  pause(): void;
  resume(): void;
  /** 設定主角的 HP：不用等被打很久 */
  setHp(hp: number): void;
  /** 設定頭目的 HP：用指定的招式收尾，或直接打倒（0） */
  setBossHp(hp: number): void;
  /** 把頭目放到 x（地面） */
  placeBoss(x: number): void;
  /** 直接進這一關第 map 張地圖（0 起算）的入口，HP／MP 沒給就照目前的 */
  enter(map: number, hp?: number, mp?: number): void;
  /** 礦山的機關直接跳到第 t 個 tick */
  setCaveT(t: number): void;
  /** 把主角放到 (x, y)（腳底；y 沒給就是地面） */
  placeHero(x: number, y?: number): void;
  /** 在 x 放一隻敵人：每種怪物不用等地圖排好就能單獨測；mimic＝異空擬體 */
  spawn(kind: EnemyKind, x: number, mimic?: boolean, y?: number): void;
  /** 拿掉場上所有的敵人 */
  clearEnemies(): void;
  /** 主角被黏網打中 */
  webHero(): void;
  /** 把第 i 隻敵人放到礦山的 (x, y)；原點不變 */
  placeEnemy(i: number, x: number, y: number): void;
  /** 播一段對話：畫面不用等走到那個人面前就能單獨看 */
  say(talk: Talk): void;
  /** 敵人出不出招：關掉時重甲兵不揮擊、砲手不射擊、森林怪物不出招，場景重來就恢復 */
  enemyAttacks(on: boolean): void;
  /** 森林怪物的每一招都馬上可以出：不用等開戰後的 20 秒 */
  readyAttacks(): void;
  /** 每隻敵人被打中 times 段（不扣血）：用來打破霸體 */
  hitEnemies(times: number): void;
  /** 每幀最多只跑一個 tick（on）或照常補跑（off），補間也一樣：逐 tick 取樣、定格在指定的 tick 用，場景重來就恢復 */
  oneTickPerFrame(on: boolean): void;
  /** 要不要畫面：關掉時邏輯照跑、不算繪，沒有 GPU 的瀏覽器測試才跑得到 60 fps */
  render(on: boolean): void;
  /** 顯示或藏起光影；換地圖之後又是顯示的 */
  showMood(on: boolean): void;
}

declare global {
  interface Window {
    /** 關卡以外的場景只有這兩個 */
    __game?: Tools | Pick<Tools, 'getState' | 'render'>;
  }
}

/** 開發模式的顯示要不要開；跨場景重來保留（` 切換） */
let shown = true;

/** 風聲的狀態：有一個在播就是 'playing'，都沒在播但有暫停中的是 'paused' */
const windState = (all: Phaser.Sound.BaseSound[]) => (all.some((s) => s.isPlaying) ? 'playing' : all.some((s) => s.isPaused) ? 'paused' : null);

/** 開著的音樂：檔名 → 狀態、播到第幾秒 */
const musicState = (scene: Phaser.Scene): GameState['music'] =>
  Object.fromEntries(MUSIC.flatMap((key) => scene.sound.getAll(key).filter((s) => !s.pendingRemove).map((s) => [key, { state: windState([s]), seek: (s as Phaser.Sound.WebAudioSound).seek }])));

const songs = ({ cache }: Phaser.Scene) => MUSIC.filter((key) => cache.audio.exists(key));

const missing = ({ scene }: Phaser.Scene) =>
  scene.manager.getScenes(true).flatMap((s) => s.children.getAll('visible', true) as Phaser.GameObjects.Image[]).filter((o) => o.texture?.key === '__MISSING').length;

const cameraView = ({ zoom, worldView: v }: Phaser.Cameras.Scene2D.Camera) => ({ zoom, view: { left: v.left, right: v.right, top: v.top, bottom: v.bottom } });

const moodParts = (scene: Stage) => scene.children.list.filter((o) => o.name === MOOD_NAME) as (Phaser.GameObjects.Image | Phaser.GameObjects.Container)[];
const moodView = (scene: Stage): GameState['mood'] => {
  const { list } = scene.children;
  const all = moodParts(scene);
  const counts: Record<string, number> = {};
  for (const o of all) if ('texture' in o && o.visible) counts[o.texture.key] = (counts[o.texture.key] ?? 0) + 1;
  // list 照畫的順序排（算繪前依 depth 穩定排序）
  const front = Math.min(...[scene.door.image, scene.hero, ...scene.enemies, ...scene.npcs].map((o) => list.indexOf(o)));
  return {
    counts,
    shadows: all.flatMap((o) => ('list' in o ? (o.list as Phaser.GameObjects.Image[]) : [])).filter((s) => s.visible).length,
    behind: all.every((o) => o.depth === 0 && list.indexOf(o) < front),
  };
};

const lineView = ({ children, ko }: Stage) => {
  const lines = children.getByName(KO_LINES) as Phaser.GameObjects.Graphics | null;
  return lines && { set: Math.floor(ko!.t / ticks(KO.lineMs)), alpha: KO.lineAlpha * koAt(ko!.t).lines, scale: lines.scaleX };
};

/** 幾個容器合起來佔的範圍；沒有或收起來是 null */
function shownBox(rows: Phaser.GameObjects.Container[]): Box | null {
  const all = rows.filter((r) => r.visible).map((r) => r.getBounds());
  if (all.length === 0) return null;
  return { left: Math.min(...all.map((b) => b.left)), right: Math.max(...all.map((b) => b.right)), top: Math.min(...all.map((b) => b.top)), bottom: Math.max(...all.map((b) => b.bottom)) };
}

/** 打倒頭目的音效的狀態 */
const koSound = (scene: Phaser.Scene) => windState(KO_SFX.flatMap((key) => scene.sound.getAll(key)));

/** 要不要畫面：不算繪時邏輯照跑 */
const renderSwitch = (game: Phaser.Game) => (on: boolean) => {
  // 鏡頭跟隨在算繪前的 preRender 才更新：不算繪時自己叫，不然鏡頭不會動
  const skip = (time: number, delta: number) => {
    game.headlessStep(time, delta);
    for (const s of game.scene.getScenes(true)) for (const c of s.cameras.cameras) (c as unknown as { preRender(): void }).preRender();
  };
  game.loop.callback = on ? game.step.bind(game) : skip;
};

/** 關卡以外的場景：view 是這個場景自己的狀態 */
export function installSceneTools(scene: Phaser.Scene, view: () => SceneView) {
  window.__game = {
    getState: () => ({ ...view(), music: musicState(scene), songs: songs(scene), missing: missing(scene), koSound: koSound(scene) }),
    render: renderSwitch(scene.game),
  };
}

/** 圖裁切後看得到的部分在世界座標的範圍：用物件自己的世界變換算，所在容器的放大與鏡射都算進去 */
function visibleBox(image: Phaser.GameObjects.Image): Box {
  // setCrop 的矩形（以圖格的 px 計）存在 _crop，型別定義沒有列出
  const crop = (image as unknown as { _crop: { x: number; y: number; width: number; height: number } })._crop;
  const [x, y, w, h] = image.isCropped ? [crop.x, crop.y, crop.width, crop.height] : [0, 0, image.width, image.height];
  const m = image.getWorldTransformMatrix();
  const a = m.transformPoint(x - image.displayOriginX, y - image.displayOriginY);
  const b = m.transformPoint(x + w - image.displayOriginX, y + h - image.displayOriginY);
  return { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
}

export function installDevTools(scene: Stage, manifest: Manifest) {
  installStageSelect(scene);
  const hero = scene.hero;
  // 敵人與攻擊實例的編號：測試用來分辨是哪一隻、哪一次
  const ids = new WeakMap<object, number>();
  let lastId = 0;
  const idOf = (o: object) => ids.get(o) ?? (ids.set(o, ++lastId), lastId);
  const beamHits = new WeakMap<AttackInstance, BeamHit[]>();
  const normalDelta = scene.maxDeltaMs;
  // 補間照真實時間走，不受 maxDeltaMs 限制：一幀太久時只當成過了一個 tick。關掉時是 Phaser 的預設值（500、33）
  const oneTickPerFrame = (on: boolean) => {
    scene.maxDeltaMs = on ? 1000 / TICK_HZ : normalDelta;
    scene.tweens.setLagSmooth(on ? 1000 / TICK_HZ : 500, on ? 1000 / TICK_HZ : 33);
  };
  oneTickPerFrame(false);
  // 判定框與腳底十字：每幀重畫。十字畫在定位點上，用來確認圖的腳底和程式的定位點重合
  const boxes = scene.add.graphics().setDepth(1000);
  const world = scene.physics.world;
  world.createDebugGraphic();
  const armorTexts = new Map<Enemy, Phaser.GameObjects.Text>();
  const draw = () => {
    boxes.clear().setVisible(shown);
    for (const t of armorTexts.values()) t.setVisible(shown);
    world.debugGraphic.setVisible(shown);
    world.drawDebug = shown;
    if (!shown) return;
    const rect = (b: Box, color: number, fill = false) => {
      boxes.lineStyle(2, color).strokeRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
      if (fill) boxes.fillStyle(color, 0.25).fillRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    };
    // 圓與扇形照判定用的多邊形畫：畫出來的就是實際打得到的範圍
    const area = (a: Area, color: number, fill = false) => {
      if ('left' in a) return rect(a, color, fill);
      const points = [[a.cx, a.cy], ...a.rim].map(([x, y]) => new Phaser.Math.Vector2(x, y));
      boxes.lineStyle(2, color).strokePoints(points, true);
      if (fill) boxes.fillStyle(color, 0.25).fillPoints(points, true);
    };
    rect(scene.heroHurtbox(), COLOR.hurtbox);
    for (const e of scene.enemies) if (e.hittable) for (const b of e.hurtboxes()) rect(b, COLOR.hurtbox);
    for (const e of scene.enemies) if (e.logic.abyss) for (const b of abyssHarm(e.logic)?.boxes ?? []) rect(toWorld(b, e.x, e.y, e.logic.facing), COLOR.enemyAttack, abyssHarm(e.logic)!.attack);
    const attack = scene.heroAttackArea();
    if (attack) area(attack, COLOR.attack, true);
    for (const w of scene.waves) rect(scene.waveBox(w), COLOR.wave, true);
    for (const s of scene.storms) area(scene.stormArea(s), COLOR.wave, true);
    for (const b of scene.beams) {
      const box = scene.beamBox(b);
      if (box) rect(box, COLOR.wave, true);
    }
    if (scene.sword) rect(scene.swordBox(scene.sword), COLOR.wave, true);
    for (const b of scene.bullets) rect(scene.bulletBox(b), b.p.attack ? COLOR.wave : COLOR.enemyAttack, true);
    for (const e of scene.enemies) if (swingActive(e.logic)) rect(e.attackBox()!, COLOR.enemyAttack, true);
    // 有霸體的雜兵頭上顯示「霸體 n／段數」，破甲時顯示剩幾秒
    for (const [e, t] of armorTexts) if (!scene.enemies.includes(e)) (t.destroy(), armorTexts.delete(e));
    for (const e of scene.enemies) {
      const a = e.logic.armor;
      if (a.max === 0) continue;
      let t = armorTexts.get(e);
      if (!t) armorTexts.set(e, (t = scene.add.text(0, 0, '', textStyle(26, 5)).setOrigin(0.5).setDepth(1001)));
      t.setPosition(e.x, e.y - 250).setText(a.broken > 0 ? `破甲 ${(a.broken / TICK_HZ).toFixed(1)} 秒` : `霸體 ${a.left}／${a.max}`);
    }
    boxes.lineStyle(2, COLOR.cross);
    boxes.lineBetween(hero.x - 14, hero.y, hero.x + 14, hero.y);
    boxes.lineBetween(hero.x, hero.y - 14, hero.x, hero.y + 14);
    // X 出招：從主角 hurtbox 前緣畫到間距線（目標 hurtbox 近緣往回 gap），顏色照 mode；另一條豎線是 x_slash 的前緣。
    // 畫在胸口的高度：腰的高度是物理除錯畫速度的綠線
    const xm = hero.logic.attack?.xm;
    if (xm) {
      const f = hero.logic.facing;
      const hb = scene.heroHurtbox();
      const target = scene.enemies.find((e) => e.id === xm.targetId);
      if (target) {
        const tb = target.hurtbox();
        const line = (f > 0 ? tb.left : tb.right) - f * X_SPACING.gap;
        const y = hero.y - 160;
        boxes.lineStyle(6, MODE_COLOR[xm.mode]).lineBetween(f > 0 ? hb.right : hb.left, y, line, y).lineBetween(line, y - 24, line, y + 24);
      }
      const slash = hitboxes.attacks.x_slash;
      const reach = hero.x + f * (slash.x + slash.w);
      boxes.lineStyle(2, COLOR.attack).lineBetween(reach, hero.y + slash.y, reach, hero.y + slash.y + slash.h);
    }
  };
  // X 連段每一招結束（含被取消、被打斷）：記進 xMoveLog、console 印一行。招式換了，hero.logic.attack 就是新的物件，舊的留著最終值
  const xMoveLog: XMoveView[] = [];
  let xAttack: Attack | null = null;
  const num = (v: number) => (Number.isFinite(v) ? Math.round(v) : '-');
  const trackX = () => {
    const a = hero.logic.attack;
    if (a === xAttack) return;
    if (xAttack?.xm) {
      const m: XMoveView = { action: xAttack.move, ...xAttack.xm, modes: [...xAttack.xm.modes] };
      xMoveLog.push(m);
      console.log(`[xmove] ${m.action} planned=${m.planned} moved=${num(m.moved)} pushed=${num(m.pushed)} mode=${m.modes.join('/')} target=${m.targetId ?? '-'} minGap=${num(m.minGap)}`);
    }
    xAttack = a?.xm ? a : null;
  };
  // 傷害數字與「已造成段數／上限」：飄起來再淡出。命中回復的 MP 不管顯示開著沒都要記
  let mpFromHits = 0;
  const onHit = (g: Enemy, result: HitResult, damage: number, attack: AttackInstance) => {
    if (result === 'damage') mpFromHits += attack.spec.mp;
    const beam = scene.beams.find((b) => b.attack === attack);
    if (beam) beamHits.set(attack, [...(beamHits.get(attack) ?? []), { enemy: idOf(g), f: beam.age, damage: result === 'damage' }]);
    if (!shown) return;
    const count = attack.contacts.get(g.logic)?.count ?? 0;
    const label = `${result === 'damage' ? damage : '—'}  ${count}/${attack.spec.maxHits}`;
    const text = scene.add
      .text(g.x, g.y - 170, label, textStyle(28, 5, result === 'damage' ? '#ffe14d' : '#cfcfcf'))
      .setOrigin(0.5)
      .setDepth(1001);
    scene.tweens.add({ targets: text, y: text.y - 60, alpha: 0, duration: 700, onComplete: () => text.destroy() });
  };
  const sounds: Record<string, number[]> = {};
  const onSound = (key: string) => (sounds[key] ??= []).push(hero.logic.tick);
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, draw);
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, trackX);
  scene.events.on(HIT_EVENT, onHit);
  scene.events.on(SOUND_EVENT, onSound);
  // 場景的事件監聽在重來時不會自動移除
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.POST_UPDATE, draw);
    scene.events.off(Phaser.Scenes.Events.POST_UPDATE, trackX);
    scene.events.off(HIT_EVENT, onHit);
    scene.events.off(SOUND_EVENT, onSound);
  });

  // 作弊鍵：1＝MP 全滿、2＝HP 全滿、3＝無敵切換、4＝這張地圖的敵人 HP 全部歸零（開門用）、`＝切換上面的顯示。
  // 切換類的鍵按一下只能切一次：onKey 用事件物件去重
  const cheat = (code: number, fn: () => void) => onKey(scene, code, fn);
  cheat(KEY.ONE, () => (hero.logic.mp = HERO.mpMax));
  cheat(KEY.TWO, () => (hero.logic.hp = HERO.hpMax));
  cheat(KEY.THREE, () => (hero.logic.invincible = !hero.logic.invincible));
  const beat = (e: Enemy) => {
    e.logic.hp = 0;
    e.logic.dying = true;
    hurtEnemy(e.logic, 0);
  };
  cheat(KEY.FOUR, () => scene.enemies.forEach(beat));
  cheat(KEY.BACKTICK, () => (shown = !shown));

  /** 正在播某個動畫的特效 */
  const playing = (key: string) => scene.children.list.filter((o): o is Phaser.GameObjects.Sprite => o instanceof Phaser.GameObjects.Sprite && o.anims.getName() === key);

  window.__game = {
    getState: () => {
      const f = hero.frame;
      const box = manifest.images[f.name]?.bounds;
      return {
        groundY: GROUND_Y,
        hero: {
          x: hero.x,
          y: hero.y,
          // atlas 的格裁掉了透明邊，但 origin 以裁切前的畫布計算：畫布的上緣在 y − displayOriginY
          bottom: box ? hero.y + (box[3] - hero.displayOriginY) * hero.scaleY : null,
          anim: heroView(hero.logic).anim,
          frame: f.name,
          state: HeroState[hero.logic.state],
          facing: hero.logic.facing,
          vx: hero.body.velocity.x,
          vy: hero.body.velocity.y,
          move: hero.logic.attack?.move ?? null,
          hp: hero.logic.hp,
          mp: hero.logic.mp,
          invincible: hero.logic.invincible,
          web: { on: hero.logic.web.on, cuts: hero.logic.web.cuts },
          cutin: cutinProgress(hero.logic),
        },
        cutinView: {
          visible: scene.cutin.image.visible,
          x: scene.cutin.image.x,
          y: scene.cutin.image.y,
          originX: scene.cutin.image.originX,
          originY: scene.cutin.image.originY,
          scaleX: scene.cutin.image.scaleX,
          scaleY: scene.cutin.image.scaleY,
          scrollFactorX: scene.cutin.image.scrollFactorX,
          scrollFactorY: scene.cutin.image.scrollFactorY,
          depth: scene.cutin.image.depth,
          flipX: scene.cutin.image.flipX,
          shown: scene.cutin.shown,
          draws: scene.cutin.draws,
          avgMs: scene.cutin.draws ? scene.cutin.totalMs / scene.cutin.draws : 0,
          maxMs: scene.cutin.maxMs,
          layers: Object.fromEntries(Object.entries(scene.cutin.layers).map(([part, l]) => [part, [l.width, l.height]])),
          textures: scene.textures.getTextureKeys().filter((k) => k.startsWith(CUTIN_TEXTURE)).length,
          canvasPool: Phaser.Display.Canvas.CanvasPool.total(),
        },
        enemies: scene.enemies.map((e) => ({
          id: idOf(e),
          kind: e.logic.kind,
          mimic: e.logic.mimic,
          webbed: e.logic.webbed,
          owner: e.owner ? idOf(e.owner) : null,
          x: e.x,
          y: e.y,
          state: EnemyState[e.logic.state],
          frame: e.frame.name,
          lift: e.lift,
          bodyBottom: e.body.bottom,
          facing: e.logic.facing,
          hp: e.logic.hp,
          armor: { ...e.logic.armor },
          outlined: e.outlined,
          dazed: e.dazed,
          shadow: shadowOf(e.logic),
          abyss: e.logic.abyss && { phase: e.logic.abyss.phase, t: e.logic.abyss.t, feet: e.logic.abyss.feet.map(({ x, y }) => ({ x, y })) },
          flash: e.flashColor,
          angle: e.angle,
        })),
        bossSilk: scene.children.list.flatMap((o) => (o instanceof Phaser.GameObjects.Container && o.visible && !scene.drops.some((d) => d.view === o) ? o.list : [])).filter((o) => o instanceof Phaser.GameObjects.Image && o.texture.key === 'floating_silk').length,
        drops: scene.drops.map(({ x, y }) => ({ x, y })),
        mood: moodView(scene),
        afterimage: scene.afterimage.view(),
        dust: scene.dust.map(({ x, width, t, view }) => ({ x, width, t, behindHero: scene.children.getIndex(view) < scene.children.getIndex(scene.hero) })),
        npcs: scene.npcs.map((n) => ({ name: n.who.name, x: n.x, facing: n.flipX ? -1 : 1, hint: n.hint.visible })),
        exitHints: scene.exitHints.map((o) => o.visible),
        signHints: scene.signHints.map((o) => o.visible),
        goalHint: !!scene.goalHint?.visible,
        tour: scene.tour && scene.tour.t,
        entrance: !!scene.entrance,
        spiderSound: windState(SPIDER_SFX.flatMap((key) => scene.sound.getAll(key))),
        rings: scene.children.list.filter((o) => o instanceof Phaser.GameObjects.Image && o.visible && o.texture.key.startsWith('mist_')).length,
        demo: scene.demo && { t: scene.demo.t, lit: litCaps(scene.demo.t - 1) },
        fading: scene.cameras.main.fadeEffect.isRunning,
        food: scene.registry.get(FOOD_KEY) ?? [],
        items: scene.items.map((i) => ({ kind: i.kind, x: i.sprite.x, y: i.sprite.y })),
        mpFromHits,
        splashes: playing('enemies/poison_slime/splash').map(({ x, y }) => ({ x, y })),
        melts: playing(MELT.group).map(({ x, y, frame, scale }) => ({ x, y, frame: frame.name, scale })),
        bullets: scene.bullets.map((b) => ({ x: b.p.x, y: b.p.y, reflected: b.p.attack !== undefined })),
        storms: scene.storms.map((s) => ({ x: s.sprite.x, y: s.sprite.y, hits: Math.max(0, ...[...s.attack.contacts.values()].map((c) => c.count)) })),
        beams: scene.beams.map((b) => ({
          x: b.x,
          y: b.y,
          dir: b.dir,
          age: b.age,
          reach: beamReach(b.age),
          attack: idOf(b.attack),
          hits: beamHits.get(b.attack) ?? [],
          parts: b.parts.filter((p) => p.visible).map((p) => ({ frame: p.frame.name, ...visibleBox(p) })),
        })),
        sword: scene.sword && {
          x: scene.sword.s.x,
          y: scene.sword.s.y,
          returning: scene.sword.s.returning,
          hits: scene.sword.s.hits,
          to: scene.sword.s.returning ? scene.hand('catch') : scene.sword.s.target && { x: scene.sword.s.target.x, y: scene.sword.s.target.y },
          rotation: scene.sword.sprite.rotation,
        },
        flashes: scene.children.list
          .filter((o): o is Phaser.GameObjects.Image => o instanceof Phaser.GameObjects.Image && o.frame.name === FLASH_FRAME)
          .map((f) => ({ x: f.x, y: f.y, scale: f.scale, angle: f.angle, alpha: f.alpha })),
        waves: scene.waves.map((w) => ({ x: w.sprite.x, y: w.sprite.y, fromX: w.fromX })),
        wavesSpawned: scene.wavesSpawned,
        devShown: shown,
        cameraX: scene.cameras.main.scrollX,
        tick: hero.logic.tick,
        stage: scene.entry.stage,
        map: scene.entry.map,
        entry: { hp: scene.entry.hp, mp: scene.entry.mp },
        doorOpen: scene.isDoorOpen(),
        doorHint: scene.door.hint.visible ? scene.door.hint.text : null,
        complete: scene.complete,
        paused: scene.scene.isPaused(),
        pauseMenu: scene.scene.isActive('Pause') ? (scene.scene.get('Pause') as Pause).view() : null,
        gameOver: scene.scene.isActive('GameOver') ? (scene.scene.get('GameOver') as GameOver).view() : null,
        stageSelect: scene.registry.get(STAGE_SELECT_KEY) ?? null,
        sounds,
        wind: windState(scene.sound.getAll('storm')),
        music: musicState(scene),
        songs: songs(scene),
        beamWind: windState(scene.sound.getAll('a_beam_wind_b')),
        xMove: hero.logic.attack?.xm ? { action: hero.logic.attack.move, phase: phaseOf(hero.logic), ...hero.logic.attack.xm, modes: [...hero.logic.attack.xm.modes] } : null,
        xMoveLog: [...xMoveLog],
        contactHits: scene.contactHits,
        frozen: scene.frozen,
        safe: scene.safe,
        caveT: scene.caveT,
        movers: scene.rails.map(({ ledge }) => ({ ...ledge })),
        returning: scene.returning?.t ?? null,
        fight: scene.fight && { state: scene.fight.state, name: scene.hud.bossName.text },
        ko: scene.ko && { t: scene.ko.t, shots: scene.ko.shots.length },
        koSound: koSound(scene),
        hud: scene.hud.bars.visible,
        hints: { start: shownBox(scene.startHints), pause: shownBox([scene.pauseHint]) },
        koLines: lineView(scene),
        camera: cameraView(scene.cameras.main),
        speed: { anims: scene.anims.globalTimeScale, tweens: scene.tweens.timeScale, physics: scene.physics.world.fps },
        bounds: scene.bounds,
        dialogue: scene.scene.isActive('Dialogue') ? (scene.scene.get('Dialogue') as Dialogue).view() : null,
        shaking: scene.cameras.main.shakeEffect.isRunning,
        worldMap: null,
      };
    },
    // 除錯函式都不回傳值：Playwright 會把 evaluate 的回傳值序列化傳回測試，ScenePlugin 這種大物件要花好幾秒，期間遊戲照跑
    pause: () => void scene.scene.pause(),
    resume: () => void scene.scene.resume(),
    setHp: (hp) => void (hero.logic.hp = hp),
    setBossHp: (hp) => {
      const { boss } = scene.fight!;
      if (hp === 0) beat(boss);
      else boss.logic.hp = hp;
    },
    placeBoss: (x) => {
      const { boss } = scene.fight!;
      if (boss.logic.abyss) boss.placeAt(x, boss.y);
      else boss.body.reset(x, GROUND_Y);
    },
    enter: (map, hp = hero.logic.hp, mp = hero.logic.mp) => void scene.scene.restart({ ...scene.entry, map, hp, mp }),
    setCaveT: (t) => void (scene.caveT = t),
    placeHero: (x, y = GROUND_Y) => hero.body.reset(x, y),
    spawn: (kind, x, mimic, y) => void scene.addEnemy(kind, x, mimic, y),
    clearEnemies: () => {
      for (const e of scene.enemies) e.destroy();
      scene.enemies = [];
    },
    webHero: () => void webHero(hero.logic),
    placeEnemy: (i, x, y) => {
      const e = scene.enemies[i];
      const { home } = e;
      e.home = { ...home };
      e.placeAt(x, y);
      e.home = home;
    },
    say: (talk) => scene.say(talk),
    enemyAttacks: (on) => void (scene.enemyAttacks = on),
    readyAttacks: () => scene.enemies.forEach(({ logic }) => logic.cool.fill(0)),
    hitEnemies: (times) => scene.enemies.forEach((e) => {
      for (let i = 0; i < times; i++) hurtEnemy(e.logic, 0);
      e.flash();
    }),
    render: renderSwitch(scene.game),
    showMood: (on) => moodParts(scene).forEach((o) => o.setVisible(on)),
    oneTickPerFrame,
  };
}
