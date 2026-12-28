// 進跳躍挑戰的開場鏡頭與示範。示範是重播一份按鍵清單，走的是和玩家一樣的輸入，所以照著按就跳得過去。頭上的鍵帽看同一份清單亮
import { frameOf, type Button, type InputFrame } from '../input/input';
import { ticks, TOUR } from './tuning';

/** 第 at 個 tick 按下、第 until 個 tick 放開；cap＝鍵帽上的字 */
interface DemoKey {
  button: Button;
  cap: string;
  at: number;
  until: number;
}
/** 兩段示範，頭上一次顯示一段：用三段斬跳到第二個平台，再用裂空刃跳回第一個 */
export const DEMO_ROWS: DemoKey[][] = [
  [
    { button: 'right', cap: '→', at: 0, until: 3 },
    { button: 'right', cap: '→', at: 8, until: 138 },
    { button: 'jump', cap: 'Z', at: 46, until: 70 },
    { button: 'jump', cap: 'Z', at: 76, until: 86 },
    { button: 'attack', cap: 'X', at: 88, until: 102 },
    { button: 'attack', cap: 'X', at: 110, until: 124 },
    { button: 'attack', cap: 'X', at: 132, until: 146 },
  ],
  [
    { button: 'left', cap: '←', at: 230, until: 233 },
    { button: 'left', cap: '←', at: 238, until: 320 },
    { button: 'jump', cap: 'Z', at: 250, until: 274 },
    { button: 'jump', cap: 'Z', at: 280, until: 290 },
    { button: 'dash', cap: 'C', at: 314, until: 326 },
  ],
];
/** x＝站在第一個平台的哪裡開始；wait＝開始前先站著幾個 tick；turn＝落在第二個平台站好，換第二段；end＝回到第一個平台站好，示範結束 */
export const DEMO = { x: 700, wait: 40, turn: 200, end: 420 };

/** 第 t 個 tick 演到第幾段 */
export const rowAt = (t: number) => (t < DEMO.turn ? 0 : 1);
/** 示範的第 t 個 tick 按著、剛按下哪些鍵 */
export function demoFrame(t: number): InputFrame {
  const keys = DEMO_ROWS[rowAt(t)];
  return frameOf(
    keys.filter((k) => k.at <= t && t < k.until).map((k) => k.button),
    keys.filter((k) => k.at === t).map((k) => k.button),
  );
}
/** 這一段的每個鍵帽亮不亮：按著的時候亮 */
export const litCaps = (t: number) => DEMO_ROWS[rowAt(t)].map((k) => k.at <= t && t < k.until);

const GO = ticks(TOUR.goMs);
const BACK_AT = GO + ticks(TOUR.holdMs);
/** 開場鏡頭總共幾個 tick */
export const TOUR_END = BACK_AT + ticks(TOUR.backMs);
/** 開場鏡頭的第 t 個 tick 移到路線的多遠：0＝入口，1＝終點。起步與停下都慢 */
export function tourAt(t: number): number {
  const k = t < GO ? t / GO : t < BACK_AT ? 1 : (TOUR_END - t) / (TOUR_END - BACK_AT);
  return (1 - Math.cos(Math.PI * k)) / 2;
}
