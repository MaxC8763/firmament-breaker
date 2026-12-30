// 移動與出招共用的小算式。不 import 遊戲的狀態
import { TICK_HZ } from '../data/tuning';

/**
 * 起跳速度：物理每一步先加重力再移動（60 Hz），照 v²＝2gh 算出的速度會跳不到指定高度，
 * 所以照同樣的積分順序，用二分搜尋解出剛好跳到 height 的速度。
 */
export function launchSpeed(height: number, gravity: number, hz = TICK_HZ): number {
  const peak = (v0: number) => {
    let v = -v0;
    let y = 0;
    let top = 0;
    while (v < 0) {
      v += gravity / hz;
      y += v / hz;
      top = Math.min(top, y);
    }
    return -top;
  };
  let lo = 0;
  let hi = 10 * Math.sqrt(2 * gravity * height);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (peak(mid) < height) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** 滑向還差 rest px 的目的地：最後一個 tick 剛好停在上面 */
export const slideSpeed = (rest: number, speed: number) => Math.sign(rest) * Math.min(speed, Math.abs(rest) * TICK_HZ);

/** 面向 dx 的那一邊；0 就不轉 */
export function turnTo(o: { facing: 1 | -1 }, dx: number): void {
  if (dx) o.facing = dx > 0 ? 1 : -1;
}

export const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
/** 從 a 到 b 走了 u（0～1） */
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
/** 平滑地從 0 走到 1：頭尾都慢 */
export const smooth = (u: number) => u * u * (3 - 2 * u);
/** 拋物線：走到 u（0～1）時多高，中間最高是 height。先乘 height：順序換了，最後一位小數會不同 */
export const arc = (height: number, u: number) => height * 4 * u * (1 - u);
