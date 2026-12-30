// 每一關的小地圖與關卡流程：座標是世界座標，地面 y＝GROUND_Y，地圖兩端是牆，入口在左端、門在右端
import { MINE_1, type Cave } from './mine';
import { JUMP_NPCS, PRACTICE_NPCS, SALGIA_NPCS, type Npc } from './npcs';
import { GROUND_Y, HERO, WORLD_WIDTH, type EnemyKind, type MOODS, type Music } from './tuning';

/** 單向平台：只有上緣擋得住，從下面跳得上去。x 是左緣、top 是上緣的 y，寬是一個地板方格（240）的倍數 */
export interface Platform {
  x: number;
  top: number;
  w: number;
}

/**
 * 背景與地形的圖（assets/ 底下的檔名，不含副檔名）：遠景、中景（淡藍色的剪影，上色調）、地面與平台用哪一組。
 * farTint：遠景也要上色調時才給
 */
export interface Theme {
  far: string;
  farTint?: number;
  mid: string;
  midTint?: number;
  ground: 'grass' | 'sand' | 'stone' | 'common_grass' | 'forest_void' | 'salgia' | 'mine';
  /** 手繪的整套圖：遠景與中景剛好一個畫面高，地面是一整條，平台是整塊（只有 480 和 240 寬） */
  painted?: true;
  /** 擺設用哪一張圖；沒給就是 forest_props */
  props?: string;
  /** 光、霧與陰影用哪一套；沒給就沒有 */
  mood?: keyof typeof MOODS;
}

/** forest_props.png 的擺設，由左到右、由上到下（每格 512×512） */
export const PROPS = ['bush', 'bush_small', 'sign', 'log', 'rocks', 'fern'] as const;

export interface MapData {
  /** 地圖寬；沒給就是 WORLD_WIDTH */
  width?: number;
  /** 礦山的地形；沒給就是一條平地 */
  cave?: Cave;
  /** 城鎮：不顯示 HP、MP，走到左右兩端就回大地圖 */
  town?: true;
  /** 鏡頭：zoom＝縮放幾倍，lead＝跑步時往前移幾 px；沒給就是原大小與 CAMERA.lead */
  camera?: { zoom: number; lead: number };
  /** 沒有出口的門：打光敵人也不會過關 */
  noDoor?: true;
  /** MP 一直是滿的 */
  fullMp?: true;
  /** 城鎮的房屋與擺設：assets/town/ 的檔名、中心的 x；照順序畫，後面的蓋住前面的 */
  decor?: [art: string, x: number][];
  /** 站在地面上、可以對話的人 */
  npcs?: Npc[];
  platforms: Platform[];
  /**
   * 敵人的腳底 x；平常只走地面，給了 y（平台的上緣）就站在那個平台上、不離開。mimic＝換成異空擬體。
   * 有頭目場地的地圖不能放平台上的敵人：開戰與打完都會重設每隻敵人的邊界
   */
  enemies: { kind: EnemyKind; x: number; y?: number; mimic?: true }[];
  /** 道具的腳底：放在地面（GROUND_Y）或平台的上緣 */
  items: { kind: 'hp' | 'mp'; x: number; y: number }[];
  /** 終點的野莓：站在這裡按 SPACE 摘下，回到鎮上 */
  goal?: { x: number; y: number };
  theme: Theme;
  /** 頭目的場地：從 left 到地圖右端，剛好一個畫面寬。主角走到 start 就開戰：左邊封住、鏡頭鎖定、換成 music，打倒頭目才解除 */
  arena?: { left: number; start: number; music: Music };
  /** 地面上往左指的路牌：站在前面按 ↑ 就回到入口 */
  signs?: number[];
  /** 地面上的擺設：只是畫面，在角色後面 */
  props?: { kind: (typeof PROPS)[number]; x: number }[];
}

export const widthOf = (map: MapData) => map.width ?? WORLD_WIDTH;

/** 出口的門在哪：中心的 x 與門檻的 y */
export const doorOf = (map: MapData) => map.cave?.door ?? { x: DOOR.x, y: GROUND_Y };
/** 入口：主角的腳底 */
export const startOf = (map: MapData) => map.cave?.start ?? { x: HERO.startX, y: GROUND_Y };

/** 平台的厚度：畫出來的樣子，也是 ↓＋Z 往下穿時要掉過的距離 */
export const PLATFORM_THICKNESS = 24;

/** 離地 200：一段跳就上得去 */
export const LOW = GROUND_Y - 200;
/** 離地 400：要二段跳，或從低的平台再跳 */
export const HIGH = GROUND_Y - 400;

/** 離地 280：也是一段跳就上得去；史萊姆王高 340，從底下走過會碰到上面的人 */
const KING_PLATFORM = GROUND_Y - 280;

/** 出口的門：每張都在右端，x 是門的中心；主角腳底在門的寬度內按 ↑ 就進門 */
export const DOOR = { x: WORLD_WIDTH - 160, w: 160, h: 240 };
/** 礦坑的門比較大：橫樑上的燈才不會被站在門前的主角擋住 */
export const MINE_DOOR = { w: 240, h: 360 };

/** 測試關：三種測試雜兵，招式與規則的瀏覽器測試都在這裡跑 */
export const MAPS: MapData[] = [
  // 第 1 張：平台少而低
  {
    platforms: [
      { x: 720, top: LOW, w: 480 },
      { x: 1920, top: LOW, w: 240 },
      { x: 2640, top: LOW, w: 480 },
    ],
    enemies: [
      { kind: 'grunt', x: 1600 },
      { kind: 'heavy', x: 2400 },
      { kind: 'grunt', x: 3300 },
    ],
    items: [
      { kind: 'mp', x: 960, y: LOW },
      { kind: 'hp', x: 2880, y: LOW },
    ],
    theme: { far: 'far_grass', mid: 'mid_hills', midTint: 0x8fcf8a, ground: 'grass' },
  },
  // 第 2 張：開始有高的平台
  {
    platforms: [
      { x: 600, top: LOW, w: 480 },
      { x: 1200, top: HIGH, w: 480 },
      { x: 2160, top: LOW, w: 480 },
      { x: 2880, top: HIGH, w: 240 },
    ],
    enemies: [
      { kind: 'gunner', x: 900 },
      { kind: 'grunt', x: 1500 },
      { kind: 'grunt', x: 2600 },
      { kind: 'gunner', x: 3200 },
    ],
    items: [
      { kind: 'hp', x: 1440, y: HIGH },
      { kind: 'mp', x: 2400, y: LOW },
    ],
    theme: { far: 'far_desert', mid: 'mid_hills_large', midTint: 0xffb46e, ground: 'sand' },
  },
  // 第 3 張：高低交錯
  {
    platforms: [
      { x: 480, top: LOW, w: 240 },
      { x: 960, top: HIGH, w: 480 },
      { x: 1680, top: LOW, w: 480 },
      { x: 2400, top: HIGH, w: 480 },
      { x: 3000, top: LOW, w: 240 },
    ],
    enemies: [
      { kind: 'grunt', x: 1400 },
      { kind: 'grunt', x: 2200 },
      { kind: 'gunner', x: 2700 },
      { kind: 'heavy', x: 3300 },
    ],
    items: [
      { kind: 'hp', x: 1200, y: HIGH },
      { kind: 'mp', x: 2640, y: HIGH },
    ],
    theme: { far: 'far_castles', farTint: 0xc7b6ef, mid: 'mid_mountains', midTint: 0x7d68b3, ground: 'stone' },
  },
];

const FOREST_THEME: Theme = { far: 'forest_far', mid: 'forest_mid', ground: 'common_grass', painted: true, mood: 'forest' };

/** 被異空影響的森林：同一套圖混入紅黑色 */
const FOREST_VOID_THEME: Theme = { far: 'forest_void_far', mid: 'forest_void_mid', ground: 'forest_void', props: 'forest_void_props', painted: true, mood: 'forest_void' };

/** 邂逅之森第一關 */
const FOREST_1: MapData[] = [
  // 第 1 張：先遇到一刀就倒的史萊姆，再遇到角兔
  {
    platforms: [
      { x: 1080, top: LOW, w: 240 },
      { x: 1920, top: LOW, w: 480 },
      { x: 2880, top: LOW, w: 240 },
    ],
    enemies: [
      { kind: 'slime', x: 1100 },
      { kind: 'slime', x: 1500 },
      { kind: 'horned_rabbit', x: 2200 },
      { kind: 'slime', x: 2700 },
      { kind: 'slime', x: 2900 },
      { kind: 'horned_rabbit', x: 3300 },
    ],
    items: [
      { kind: 'mp', x: 2160, y: LOW },
      { kind: 'hp', x: 3000, y: LOW },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'sign', x: 480 },
      { kind: 'bush', x: 860 },
      { kind: 'fern', x: 1500 },
      { kind: 'log', x: 1780 },
      { kind: 'bush_small', x: 2560 },
      { kind: 'rocks', x: 3240 },
    ],
  },
  // 第 2 張：毒液史萊姆一隻躲在史萊姆後面、一隻從高的平台上往下吐，要靠近、反射或走位；最後是有霸體的大史萊姆
  {
    platforms: [
      { x: 720, top: LOW, w: 480 },
      { x: 1200, top: HIGH, w: 240 },
      { x: 2040, top: LOW, w: 240 },
      { x: 2280, top: HIGH, w: 480 },
      { x: 3000, top: LOW, w: 480 },
    ],
    enemies: [
      { kind: 'slime', x: 1300 },
      { kind: 'poison_slime', x: 1600 },
      { kind: 'horned_rabbit', x: 2000 },
      { kind: 'poison_slime', x: 2600, y: HIGH },
      { kind: 'big_slime', x: 3200 },
    ],
    items: [
      { kind: 'hp', x: 1320, y: HIGH },
      { kind: 'mp', x: 2520, y: HIGH },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'fern', x: 420 },
      { kind: 'bush_small', x: 980 },
      { kind: 'rocks', x: 1700 },
      { kind: 'bush', x: 2160 },
      { kind: 'log', x: 2860 },
      { kind: 'fern', x: 3360 },
    ],
  },
  // 第 3 張：左半邊短暫熱身，右半邊是頭目的場地
  {
    platforms: [
      { x: 600, top: LOW, w: 240 },
      { x: 1080, top: HIGH, w: 480 },
    ],
    enemies: [
      { kind: 'slime', x: 900 },
      { kind: 'horned_rabbit', x: 1300 },
      { kind: 'poison_slime', x: 1600 },
      { kind: 'rabbit_chief', x: 3300 },
    ],
    items: [
      { kind: 'hp', x: 1320, y: HIGH },
      { kind: 'mp', x: 700, y: LOW },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'sign', x: 400 },
      { kind: 'bush', x: 880 },
      { kind: 'rocks', x: 1380 },
      { kind: 'fern', x: 1720 },
      { kind: 'bush_small', x: 2080 },
      { kind: 'bush', x: 3480 },
    ],
    arena: { left: 1920, start: 2200, music: 'horn_rush' },
  },
];

/** 邂逅之森第二關：紅黑色的柱子會一直生出擬體 */
const FOREST_2: MapData[] = [
  // 第 1 張：認識異空柱，先打怪還是先打柱子
  {
    platforms: [
      { x: 840, top: LOW, w: 480 },
      { x: 1680, top: HIGH, w: 240 },
      { x: 2400, top: LOW, w: 480 },
    ],
    enemies: [
      { kind: 'slime', x: 1000 },
      { kind: 'void_pillar', x: 1700 },
      { kind: 'horned_rabbit', x: 2200 },
      { kind: 'slime', x: 2600, mimic: true },
      { kind: 'void_pillar', x: 3100 },
    ],
    items: [
      { kind: 'mp', x: 1080, y: LOW },
      { kind: 'hp', x: 2640, y: LOW },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'fern', x: 460 },
      { kind: 'rocks', x: 740 },
      { kind: 'bush', x: 1420 },
      { kind: 'bush_small', x: 2060 },
      { kind: 'log', x: 2700 },
      { kind: 'fern', x: 3380 },
    ],
  },
  // 第 2 張：柱子前面有遠程和霸體擋著
  {
    platforms: [
      { x: 1200, top: LOW, w: 480 },
      { x: 1680, top: HIGH, w: 480 },
      { x: 2640, top: LOW, w: 240 },
      { x: 2880, top: HIGH, w: 240 },
    ],
    enemies: [
      // 柱子生怪的種類照這裡的先後：先毒液史萊姆、再角兔
      { kind: 'poison_slime', x: 2300 },
      { kind: 'void_pillar', x: 1900 },
      { kind: 'horned_rabbit', x: 1400, mimic: true },
      { kind: 'big_slime', x: 2800 },
      { kind: 'void_pillar', x: 3200 },
    ],
    items: [
      { kind: 'hp', x: 1800, y: HIGH },
      { kind: 'mp', x: 3000, y: HIGH },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'bush_small', x: 440 },
      { kind: 'log', x: 1000 },
      { kind: 'fern', x: 1600 },
      { kind: 'rocks', x: 2180 },
      { kind: 'bush', x: 2520 },
      { kind: 'bush_small', x: 3460 },
    ],
  },
  // 第 3 張：左半邊短暫熱身，右半邊是頭目的場地
  {
    platforms: [
      { x: 480, top: LOW, w: 480 },
      { x: 1200, top: HIGH, w: 240 },
    ],
    enemies: [
      { kind: 'void_pillar', x: 1100 },
      { kind: 'slime', x: 1400, mimic: true },
      { kind: 'poison_slime', x: 1700, mimic: true },
      { kind: 'void_rabbit', x: 3300 },
    ],
    items: [
      { kind: 'mp', x: 720, y: LOW },
      { kind: 'hp', x: 1320, y: HIGH },
    ],
    theme: FOREST_THEME,
    props: [
      { kind: 'bush', x: 420 },
      { kind: 'fern', x: 860 },
      { kind: 'log', x: 1520 },
      { kind: 'rocks', x: 1840 },
      { kind: 'fern', x: 2140 },
      { kind: 'bush_small', x: 3500 },
    ],
    arena: { left: 1920, start: 2200, music: 'distorted_life' },
  },
];

/** 邂逅之森第三關：左半邊沒有敵人，補給完就去打史萊姆王 */
const FOREST_3: MapData[] = [
  {
    // 場地左右的平台：從上面二段跳就越得過史萊姆王；牠不踩，直接穿過去
    platforms: [
      { x: 720, top: LOW, w: 480 },
      { x: 2160, top: KING_PLATFORM, w: 480 },
      { x: 3120, top: KING_PLATFORM, w: 480 },
    ],
    enemies: [{ kind: 'slime_king', x: 3200 }],
    items: [
      { kind: 'hp', x: 960, y: LOW },
      { kind: 'mp', x: 1320, y: GROUND_Y },
    ],
    theme: FOREST_VOID_THEME,
    props: [
      { kind: 'bush', x: 420 },
      { kind: 'fern', x: 1060 },
      { kind: 'log', x: 1560 },
      { kind: 'rocks', x: 1800 },
      { kind: 'fern', x: 2140 },
      { kind: 'bush_small', x: 3460 },
    ],
    arena: { left: 1920, start: 2200, music: 'distorted_life' },
  },
];

/** 薩爾吉亞：城鎮 */
const SALGIA: MapData[] = [
  {
    town: true,
    noDoor: true,
    npcs: SALGIA_NPCS,
    platforms: [],
    enemies: [],
    items: [],
    theme: { far: 'salgia_far', mid: 'salgia_mid', ground: 'salgia', painted: true, mood: 'salgia' },
    // 旅店 → 藥草舖 → 廣場的井、烤肉攤、長椅 → 民房
    decor: [
      ['inn', 480],
      ['planter', 870],
      ['herb_shop', 1150],
      ['well', 1660],
      ['grill', 2020],
      ['house_blue', 2700],
      ['bench', 2500],
      ['lamp', 2400],
      ['house_yellow', 3390],
      ['berry_baskets', 3520],
    ],
  },
];

/** 薩爾吉亞的練習場：一個畫面寬，找教練進出 */
const SALGIA_PRACTICE: MapData[] = [
  {
    width: 1920,
    noDoor: true,
    fullMp: true,
    npcs: PRACTICE_NPCS,
    platforms: [],
    enemies: [{ kind: 'dummy', x: 1100 }],
    items: [],
    theme: { far: 'salgia_far', mid: 'salgia_mid', ground: 'salgia', painted: true, mood: 'salgia' },
    decor: [
      ['house_blue', 330],
      ['lamp', 640],
      ['bench', 1560],
      ['planter', 1760],
    ],
  },
];

/** 薩爾吉亞的跳躍挑戰：平台越來越遠，第 1 個以後的都要在空中出招才到得了（jumpCourse.test.ts 用主角邏輯驗證） */
const JUMP_PLATFORMS: Platform[] = [
  { x: 600, top: HIGH, w: 480 },
  { x: 2230, top: GROUND_Y - 560, w: 480 },
  { x: 3860, top: GROUND_Y - 640, w: 480 },
  { x: 5740, top: GROUND_Y - 560, w: 240 },
  { x: 7230, top: GROUND_Y - 700, w: 480 },
  { x: 9680, top: GROUND_Y - 620, w: 480 },
  { x: 11460, top: GROUND_Y - 700, w: 480 },
];
const SALGIA_JUMP: MapData[] = [
  {
    // 右端緊接著最後一個平台：跳過頭會被牆擋住，不會掉下去
    width: 11940,
    camera: { zoom: 0.6, lead: 520 },
    noDoor: true,
    fullMp: true,
    platforms: JUMP_PLATFORMS,
    npcs: JUMP_NPCS,
    goal: { x: 11860, y: GROUND_Y - 700 },
    // 每隔半個畫面（鏡頭看得到 3200）一個：摔到哪裡，走不到四分之一個畫面就有
    signs: [1840, 3440, 5040, 6640, 8240, 9840, 11440],
    enemies: [],
    items: [],
    theme: FOREST_THEME,
  },
];

/** 有關卡的地區 */
export type RegionId = 'forest' | 'salgia' | 'mine';

/** 一關：顯示的名稱、音樂（沒有就是安靜的）與照順序走的小地圖 */
export interface StageData {
  name: string;
  /** 屬於哪個地區：暫停畫面用它放簡介。測試關沒有 */
  region?: RegionId;
  music?: Music;
  maps: MapData[];
}

/** 所有關卡，鍵是代號 */
export const STAGES = {
  'forest-1': { name: '邂逅之森 第一關', region: 'forest', music: 'sunbeam_dash', maps: FOREST_1 },
  'forest-2': { name: '邂逅之森 第二關', region: 'forest', music: 'sunbeam_dash', maps: FOREST_2 },
  'forest-3': { name: '邂逅之森 第三關', region: 'forest', music: 'obsidian_pulse', maps: FOREST_3 },
  salgia: { name: '薩爾吉亞', region: 'salgia', music: 'rabbit_revel', maps: SALGIA },
  'salgia-practice': { name: '薩爾吉亞 練習場', region: 'salgia', music: 'rabbit_revel', maps: SALGIA_PRACTICE },
  'salgia-jump': { name: '薩爾吉亞 跳躍挑戰', region: 'salgia', music: 'sunbeam_dash', maps: SALGIA_JUMP },
  'mine-1': { name: '蠱毒礦山 第一關', region: 'mine', music: 'silken_fumes', maps: MINE_1 },
  test: { name: '測試關', maps: MAPS },
} satisfies Record<string, StageData>;
export type StageId = keyof typeof STAGES;
/** 這一關平常的音樂 */
export const musicOf = (stage: StageId) => (STAGES[stage] as StageData).music;

/** 冒險的順序，也是大地圖上的點：打過一關就解鎖下一關。測試關不在裡面，也不進存檔 */
export const ROUTE: readonly StageId[] = ['forest-1', 'forest-2', 'forest-3', 'salgia', 'mine-1'];

/** 大地圖上每一點的位置（畫面座標），順序同 ROUTE：森林裡的三塊空地、小鎮的廣場、山腰的坑口 */
export const SPOTS: readonly [x: number, y: number][] = [
  [237, 712],
  [384, 547],
  [562, 722],
  [685, 600],
  [798, 332],
];

/** 是那個地區的第幾關（從 1 開始） */
export const numberOf = (id: StageId) => {
  const { region }: StageData = STAGES[id];
  return ROUTE.filter((other) => (STAGES[other] as StageData).region === region).indexOf(id) + 1;
};

/** 開發模式的網址寫了不存在的關卡時進哪一關 */
export const FIRST_STAGE: StageId = 'forest-1';

/** 進入一張地圖時帶進來的值：換地圖、死亡重來、從頭玩一關都用它重開關卡場景 */
export interface Entry {
  stage: StageId;
  map: number;
  hp: number;
  mp: number;
  /** 從頭目的場地前開始，只有頭目（開發模式的選關用） */
  boss?: true;
  /** 從哪裡開始；沒給就是入口 */
  x?: number;
  /** 摘了野莓回來：少年把派給小悠 */
  pie?: true;
  /** 進跳躍挑戰：talk＝從鎮上來，先看路線、少年說話（第一次接著示範），demo＝直接示範 */
  intro?: 'talk' | 'demo';
}

/** 關卡開頭：那一關的第 1 張、HP 全滿、MP 0 */
export const levelStart = (stage: StageId): Entry => ({ stage, map: 0, hp: HERO.hpMax, mp: 0 });

/** 這張地圖的敵人全部 HP 歸零才開門（不等死亡動畫） */
export const doorOpen = (enemyHp: number[]) => enemyHp.every((hp) => hp === 0);

/**
 * 關卡場景接下來用哪些值重開：走進門到下一張的入口，HP／MP 照舊；死亡從這張的入口重來，HP 補滿、MP 是進入這張時的值。
 * 最後一張的門回傳 null＝關卡完成。
 */
export function nextEntry(event: 'door' | 'death', entry: Entry, hero: { hp: number; mp: number }): Entry | null {
  if (event === 'death') return { ...entry, hp: HERO.hpMax };
  return entry.map + 1 < STAGES[entry.stage].maps.length ? { ...entry, map: entry.map + 1, hp: hero.hp, mp: hero.mp } : null;
}
