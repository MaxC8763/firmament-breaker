// 輸入的純邏輯：場景每幀讀一次鍵盤，換成每個 tick 的「按著」與「剛按下」；時間一律用 tick
import { INPUT, TICK_HZ, ticks } from '../data/tuning';

/** 一個 tick 是幾毫秒 */
export const TICK_MS = 1000 / TICK_HZ;
/** 這一幀的毫秒和一個 tick 差不到 1 ms，就當成剛好一個 tick：60 Hz 的螢幕上每幀都動一步，不會有時沒動、有時動兩步 */
export const snapFrame = (ms: number) => (Math.abs(ms - TICK_MS) < 1 ? TICK_MS : ms);

/** 每步追 rate 的東西，n 步總共追多少：畫面更新得比遊戲快或慢，追的速度都一樣 */
export const followRate = (rate: number, n: number) => 1 - (1 - rate) ** n;

export type Button = 'left' | 'right' | 'up' | 'down' | 'jump' | 'attack' | 'dash' | 'superA' | 'superS' | 'superD' | 'talk';

export interface InputFrame {
  /** 這個 tick 按著的鍵 */
  held: Record<Button, boolean>;
  /** 這個 tick 剛按下的鍵 */
  pressed: Record<Button, boolean>;
}

export const noButtons = (): Record<Button, boolean> => ({
  left: false,
  right: false,
  up: false,
  down: false,
  jump: false,
  attack: false,
  dash: false,
  superA: false,
  superS: false,
  superD: false,
  talk: false,
});

/** 測試與場景共用：給按著、剛按下的鍵名，組成一個 tick 的輸入 */
export function frameOf(held: Button[] = [], pressed: Button[] = []): InputFrame {
  const f = { held: noButtons(), pressed: noButtons() };
  for (const b of held) f.held[b] = true;
  for (const b of pressed) f.pressed[b] = f.held[b] = true;
  return f;
}

/** 這個 tick 有沒有按著任何遊戲鍵（剛按下的也算按著） */
export const anyButton = (f: InputFrame) => (Object.keys(f.held) as Button[]).some((b) => f.held[b] || f.pressed[b]);

/** 水平方向：只按右 1、只按左 −1，都沒按或兩個都按 0 */
export const direction = (f: InputFrame) => (f.held.right ? 1 : 0) - (f.held.left ? 1 : 0);

/** 雙擊跑步：同一個方向在 doubleTapMs 內按兩下，之後按著就是跑；放開那個方向就停 */
export interface RunTracker {
  lastDir: number;
  lastTick: number;
  /** 正在跑的方向，0＝沒有在跑 */
  runDir: number;
}

export const newRunTracker = (): RunTracker => ({ lastDir: 0, lastTick: -Infinity, runDir: 0 });

export function trackRun(r: RunTracker, f: InputFrame, tick: number): void {
  for (const [button, dir] of [['left', -1], ['right', 1]] as const) {
    if (!f.pressed[button]) continue;
    r.runDir = r.lastDir === dir && tick - r.lastTick <= ticks(INPUT.doubleTapMs) ? dir : 0;
    r.lastDir = dir;
    r.lastTick = tick;
  }
  if (r.runDir === 1 && !f.held.right) r.runDir = 0;
  if (r.runDir === -1 && !f.held.left) r.runDir = 0;
}

/** 預先輸入：還不能行動時按下的鍵存成 { 動作, tick, 方向 }，超過 bufferMs 就丟掉 */
export interface Buffered {
  button: Button;
  tick: number;
  /** 按下的當下按著的水平方向：執行時已經放開方向，就照這個 */
  dir: number;
}

export function bufferPresses(buf: Buffered[], f: InputFrame, tick: number): void {
  for (const b of Object.keys(f.pressed) as Button[]) if (f.pressed[b]) buf.push({ button: b, tick, dir: direction(f) });
  const limit = ticks(INPUT.bufferMs);
  while (buf.length && tick - buf[0].tick > limit) buf.shift();
}

/** 取出一個還沒過期的按鍵；有就從清單移除並回傳 */
export function takePress(buf: Buffered[], button: Button, tick: number): Buffered | null {
  const i = buf.findIndex((b) => b.button === button && tick - b.tick <= ticks(INPUT.bufferMs));
  return i < 0 ? null : buf.splice(i, 1)[0];
}
/** 只在乎有沒有按、不看方向的 takePress */
export const takeBuffered = (buf: Buffered[], button: Button, tick: number) => takePress(buf, button, tick) !== null;
