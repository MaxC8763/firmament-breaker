// 礦山的機關：晶刺與安全位置、毒煙噴口。不 import phaser，時間用 tick
import type { SafeSpot, Vent } from '../data/mine';
import { ticks, VENT } from '../data/tuning';
import type { Box } from './hitbox';

/** 送回安全位置：第幾個 tick 全黑（這時搬人）、第幾個 tick 完全變亮 */
export const RETURN_MOVE = ticks(200);
export const RETURN_END = ticks(400);

/** 送回的第 t 個 tick，畫面多黑（0～1） */
export const blackout = (t: number) => (t <= RETURN_MOVE ? t / RETURN_MOVE : (RETURN_END - t) / (RETURN_END - RETURN_MOVE));

/** 腳底在 (x, y) 站著，算不算走到安全位置 */
export const safeAt = (spots: SafeSpot[], { x, y }: { x: number; y: number }) => spots.some((s) => s.x1 <= x && x <= s.x2 && Math.abs(s.y - y) < 1);

/** 第 i 個噴口在第 t 個 tick：冒泡預告、噴、停，各走到幾成。同一張圖的互相錯開 */
export function ventPhase(t: number, i: number): { phase: 'warn' | 'blow' | 'rest'; progress: number } {
  const [warn, blow, rest] = [VENT.warnMs, VENT.blowMs, VENT.restMs].map(ticks);
  const lap = warn + blow + rest;
  const u = (((t - i * ticks(VENT.gapMs)) % lap) + lap) % lap;
  if (u < warn) return { phase: 'warn', progress: u / warn };
  if (u < warn + blow) return { phase: 'blow', progress: (u - warn) / blow };
  return { phase: 'rest', progress: (u - warn - blow) / rest };
}

/** 噴出來的範圍 */
export function ventBox({ x, y, dir }: Vent): Box {
  const half = VENT.width / 2;
  if (dir === 'up') return { left: x - half, right: x + half, top: y - VENT.length, bottom: y };
  const left = dir === 'left' ? x - VENT.length : x;
  return { left, right: left + VENT.length, top: y - half, bottom: y + half };
}
