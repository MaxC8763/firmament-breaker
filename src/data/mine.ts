// 蠱毒礦山的地圖：整張是岩石，挖出一個個洞室往下走。座標是世界座標，往下是正的
import type { MoverData } from '../combat/mover';
import type { Zone } from '../combat/terrain';
import type { MapData, Platform } from './maps';

export interface Vent {
  x: number;
  y: number;
  dir: 'up' | 'left' | 'right';
}

export interface SafeSpot {
  x1: number;
  x2: number;
  y: number;
  noFoes?: true;
}

/** mine_props.png 的擺設，由左到右、由上到下（每格 512×512） */
export const MINE_PROPS = ['cart', 'lamp', 'beams', 'tools', 'barrel', 'mushrooms'] as const;

/** 礦山的地形：整張岩石挖掉 rooms、再放回 rocks。有這一份的地圖，鏡頭上下也跟著主角 */
export interface Cave {
  height: number;
  rooms: Zone[];
  rocks?: Zone[];
  /** 晶刺：碰到就受傷，並送回安全位置 */
  crystals: Zone[];
  /** 移動平台的軌道 */
  movers?: MoverData[];
  /** 毒煙的噴口：岩面上的中心點與噴的方向 */
  vents: Vent[];
  /** 安全位置：站在這幾段地面上就會記住。noFoes＝怪物不會走進來 */
  safe: SafeSpot[];
  /** 擺設：只是畫面，在角色後面。[哪一種, 中心的 x, 底部的 y] */
  props: [kind: (typeof MINE_PROPS)[number], x: number, y: number][];
  /** 背景的坑木架：[中心的 x, 天花板, 地板]，腳不要懸在坑上 */
  beams: [x: number, top: number, bottom: number][];
  /** 天花板垂下來的蛛絲，最低到離地多高；沒有就不畫 */
  silk?: number;
  /** 入口：主角的腳底 */
  start: { x: number; y: number };
  /** 門的中心與門檻的 y */
  door: { x: number; y: number };
}

const vent = (x: number, y: number, dir: Vent['dir']): Vent => ({ x, y, dir });
const safe = (x1: number, x2: number, y: number): SafeSpot => ({ x1, x2, y });
const spider = (x: number, y: number) => ({ kind: 'mine_spider' as const, x, y });
const plat = (x: number, top: number, w: number): Platform => ({ x, top, w });
const THEME: MapData['theme'] = { far: 'mine_far', mid: 'mine_mid', ground: 'mine', painted: true, mood: 'mine' };

/** 蠱毒礦山第一關 */
export const MINE_1: MapData[] = [
  // 第 1 張：三個洞室像樓梯一樣往右下排
  {
    width: 4800,
    cave: {
      height: 2820,
      rooms: [
        [0, 240, 1680, 1080],
        [960, 1080, 1200, 1320],
        [1680, 240, 3360, 1920],
        [2640, 1920, 3000, 2160],
        [3360, 1440, 4800, 2640],
      ],
      rocks: [[2640, 240, 3120, 900]],
      crystals: [
        [960, 1260, 1200, 1320],
        [2640, 2100, 3000, 2160],
        [2640, 900, 3120, 960],
      ],
      vents: [vent(4080, 2640, 'up')],
      safe: [safe(100, 900, 1080), safe(1920, 2160, 1360), safe(3040, 3340, 1920)],
      beams: [[840, 240, 1080], [4080, 1440, 2640]],
      props: [['lamp', 420, 1080], ['cart', 1400, 1080], ['beams', 1840, 1920], ['barrel', 2480, 1920], ['mushrooms', 3180, 1920], ['tools', 3560, 2640], ['lamp', 4420, 2640]],
      start: { x: 240, y: 1080 },
      door: { x: 4640, y: 2640 },
    },
    platforms: [plat(1920, 1360, 240), plat(2280, 1640, 240), plat(2760, 1360, 480), plat(3480, 2160, 240), plat(3840, 2400, 240)],
    enemies: [spider(1500, 1080), spider(2200, 1920), spider(3080, 1360), spider(4320, 2640)],
    items: [
      { kind: 'hp', x: 2880, y: 1360 },
      { kind: 'mp', x: 3960, y: 2400 },
    ],
    theme: THEME,
  },
  // 第 2 張：直井裡左右來回往下
  {
    width: 3840,
    cave: {
      height: 3020,
      rooms: [
        [0, 240, 1200, 1080],
        [1200, 240, 2640, 2840],
        [2640, 2200, 3840, 2840],
        [2880, 2840, 3240, 3020],
      ],
      rocks: [
        [2040, 1480, 2640, 1600],
        [1200, 1800, 1800, 1920],
        [2040, 2120, 2640, 2240],
        [1200, 2440, 1800, 2560],
      ],
      crystals: [
        [2580, 1600, 2640, 2060],
        [1200, 1920, 1260, 2400],
        [2880, 2960, 3240, 3020],
        [2880, 2200, 3240, 2260],
      ],
      vents: [vent(2280, 1480, 'up'), vent(1200, 1700, 'right'), vent(2280, 2120, 'up'), vent(2040, 2840, 'up')],
      safe: [safe(100, 1140, 1080), safe(1440, 1680, 1280), safe(1320, 1780, 2440), safe(3280, 3560, 2840)],
      beams: [[580, 240, 1080]],
      props: [['barrel', 420, 1080], ['lamp', 900, 1080], ['tools', 1660, 1800], ['beams', 2520, 2120], ['cart', 1480, 2840], ['lamp', 2640, 2840], ['mushrooms', 3420, 2840]],
      start: { x: 240, y: 1080 },
      door: { x: 3680, y: 2840 },
    },
    platforms: [plat(1440, 1280, 240)],
    enemies: [spider(1600, 1800), spider(2400, 2120), spider(1560, 2840), spider(2400, 2840)],
    items: [
      { kind: 'hp', x: 1360, y: 2440 },
      { kind: 'mp', x: 2540, y: 1480 },
    ],
    theme: THEME,
  },
  // 第 3 張：搭移動平台過晶刺、往下轉進最深的洞室
  {
    width: 5760,
    cave: {
      height: 2220,
      rooms: [
        [0, 240, 960, 1080],
        [960, 240, 3120, 1500],
        [3120, 480, 5760, 2040],
        [4920, 2040, 5280, 2220],
      ],
      rocks: [[2280, 1200, 2640, 1500]],
      crystals: [
        [960, 1440, 2280, 1500],
        [2640, 1440, 3120, 1500],
        [4920, 2160, 5280, 2220],
      ],
      movers: [
        { w: 240, path: [[1080, 1080], [1920, 1080]] },
        { w: 240, path: [[2760, 1200], [3360, 1200], [3360, 1840]] },
      ],
      vents: [vent(3980, 2040, 'up')],
      safe: [safe(100, 900, 1080), safe(2300, 2620, 1200), { ...safe(3120, 3360, 2040), noFoes: true }, safe(5320, 5520, 2040)],
      beams: [[340, 240, 1080], [1900, 240, 1500]],
      props: [['tools', 460, 1080], ['lamp', 780, 1080], ['mushrooms', 2580, 1200], ['cart', 3720, 2040], ['beams', 4560, 2040], ['lamp', 5400, 2040]],
      start: { x: 240, y: 1080 },
      door: { x: 5600, y: 2040 },
    },
    platforms: [plat(2040, 820, 240), plat(4080, 1840, 480), plat(4680, 1640, 240)],
    enemies: [spider(2160, 820), spider(4300, 2040), spider(4440, 1840), { kind: 'void_pillar', x: 4800, y: 1640 }],
    items: [
      { kind: 'mp', x: 2460, y: 1200 },
      { kind: 'hp', x: 4800, y: 2040 },
    ],
    theme: THEME,
  },
  // 第 4 張：巨蛛的巢穴。兩個畫面高，上半部只有岩壁與蛛絲：站到巨蛛頭上，牠就打不到了
  {
    width: 2880,
    cave: {
      height: 2160,
      rooms: [[0, 60, 2880, 1980]],
      crystals: [],
      vents: [],
      safe: [safe(100, 560, 1980)],
      props: [],
      beams: [],
      silk: 700,
      start: { x: 240, y: 1980 },
      // 右邊兩塊低平台的中間
      door: { x: 2520, y: 1980 },
    },
    arena: { left: 0, start: 620, music: 'hundred_legs' },
    // 兩側各四塊，左右對稱。低的（離地 280）剛好高過主角的頭，掉下來的蜘蛛會落在上面；
    // 最高的（離地 660）跑跳加二段跳，越得過把主角逼到牆邊的巨蛛
    platforms: [
      ...[plat(0, 1320, 240), plat(0, 1510, 480), plat(0, 1700, 240), plat(480, 1700, 240)],
      ...[plat(2640, 1320, 240), plat(2400, 1510, 480), plat(2640, 1700, 240), plat(2160, 1700, 240)],
    ],
    enemies: [{ kind: 'abyss_spider', x: 2520, y: 1980 }],
    items: [],
    theme: { ...THEME, far: 'mine_nest_far' },
  },
];
