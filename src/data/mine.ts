// 蠱毒礦山的地圖：整張是岩石，挖出一個個洞室往下走。座標是世界座標，往下是正的
import type { Zone } from '../combat/terrain';
import type { MapData, Platform } from './maps';

/** 礦山的地形：整張岩石挖掉 rooms、再放回 rocks。有這一份的地圖，鏡頭上下也跟著主角 */
export interface Cave {
  height: number;
  rooms: Zone[];
  rocks?: Zone[];
  /** 入口：主角的腳底 */
  start: { x: number; y: number };
  /** 門的中心與門檻的 y */
  door: { x: number; y: number };
}

const plat = (x: number, top: number, w: number): Platform => ({ x, top, w });
const THEME: MapData['theme'] = { far: 'mine_far', mid: 'mine_mid', ground: 'mine', painted: true };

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
      start: { x: 240, y: 1080 },
      door: { x: 4640, y: 2640 },
    },
    platforms: [plat(1920, 1360, 240), plat(2280, 1640, 240), plat(2760, 1360, 480), plat(3480, 2160, 240), plat(3840, 2400, 240)],
    enemies: [],
    items: [
      { kind: 'hp', x: 2880, y: 1360 },
      { kind: 'mp', x: 3960, y: 2400 },
    ],
    theme: THEME,
  },
];
