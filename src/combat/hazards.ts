// 礦山的機關：晶刺與安全位置。不 import phaser，時間用 tick
import type { SafeSpot } from '../data/mine';
import { ticks } from '../data/tuning';

/** 送回安全位置：第幾個 tick 全黑（這時搬人）、第幾個 tick 完全變亮 */
export const RETURN_MOVE = ticks(200);
export const RETURN_END = ticks(400);

/** 送回的第 t 個 tick，畫面多黑（0～1） */
export const blackout = (t: number) => (t <= RETURN_MOVE ? t / RETURN_MOVE : (RETURN_END - t) / (RETURN_END - RETURN_MOVE));

/** 腳底在 (x, y) 站著，算不算走到安全位置 */
export const safeAt = (spots: SafeSpot[], { x, y }: { x: number; y: number }) => spots.some((s) => s.x1 <= x && x <= s.x2 && Math.abs(s.y - y) < 1);
