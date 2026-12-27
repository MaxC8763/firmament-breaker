// 跳躍挑戰的示範：重播一份按鍵清單，走的是和玩家一樣的輸入，所以照著按就跳得過去。頭上的鍵帽看同一份清單亮
import { frameOf, type Button, type InputFrame } from '../input/input';

/** 第 at 個 tick 按下、第 until 個 tick 放開；cap＝鍵帽上的字 */
export const DEMO_KEYS: { button: Button; cap: string; at: number; until: number }[] = [
  { button: 'right', cap: '→', at: 0, until: 3 },
  { button: 'right', cap: '→', at: 8, until: 138 },
  { button: 'jump', cap: 'Z', at: 46, until: 70 },
  { button: 'jump', cap: 'Z', at: 76, until: 86 },
  { button: 'attack', cap: 'X', at: 88, until: 102 },
  { button: 'attack', cap: 'X', at: 110, until: 124 },
  { button: 'attack', cap: 'X', at: 132, until: 146 },
];
/** x＝站在第一個平台的哪裡開始；wait＝開始前先站著幾個 tick；end＝落地、站好，示範結束 */
export const DEMO = { x: 700, wait: 40, end: 200 };

/** 示範的第 t 個 tick 按著、剛按下哪些鍵 */
export const demoFrame = (t: number): InputFrame =>
  frameOf(
    DEMO_KEYS.filter((k) => k.at <= t && t < k.until).map((k) => k.button),
    DEMO_KEYS.filter((k) => k.at === t).map((k) => k.button),
  );
/** 每個鍵帽亮不亮：按著的時候亮 */
export const litCaps = (t: number) => DEMO_KEYS.map((k) => k.at <= t && t < k.until);
