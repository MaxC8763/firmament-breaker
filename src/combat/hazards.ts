// 礦山的機關：晶刺與安全位置、毒煙噴口。不 import phaser，時間用 tick
import type { SafeSpot, Vent } from '../data/mine';
import { GRAVITY, TICK_HZ, ticks, VENT } from '../data/tuning';
import type { Platform } from '../data/maps';
import { overlaps, toWorld, type Box } from './hitbox';
import { slide } from './terrain';

/** 送回安全位置：第幾個 tick 全黑（這時搬人）、第幾個 tick 完全變亮 */
export const RETURN_MOVE = ticks(200);
export const RETURN_END = ticks(400);

/** 送回的第 t 個 tick，畫面多黑（0～1） */
export const blackout = (t: number) => (t <= RETURN_MOVE ? t / RETURN_MOVE : (RETURN_END - t) / (RETURN_END - RETURN_MOVE));

/** 腳底在 (x, y) 站著，算不算走到安全位置 */
export const safeAt = (spots: SafeSpot[], { x, y }: { x: number; y: number }) => spots.some((s) => s.x1 <= x && x <= s.x2 && Math.abs(s.y - y) < 1);

/** 一個身體的大小，相對腳底中心 */
type Shape = { x: number; y: number; w: number; h: number };
/** 走路時頭上要留多少空間：跳起來咬也不會碰到天花板的晶刺 */
const HEADROOM = 80;

/** 怪物在 on 這一塊上，腳底中心最左、最右走得到哪：整個身體不超出邊緣、不碰晶刺，也不進標了 noFoes 的地方 */
export function roamOn(on: Platform, x: number, body: Shape, crystals: Box[], safe: SafeSpot[]): { left: number; right: number } {
  let [left, right] = [on.x, on.x + on.w];
  const blocks = [
    ...crystals.filter((c) => c.top < on.top && c.bottom > on.top + body.y - HEADROOM).map((c) => [c.left, c.right]),
    ...safe.filter((s) => s.noFoes && s.y === on.top).map((s) => [s.x1, s.x2]),
  ];
  for (const [l, r] of blocks) {
    if (r <= left || l >= right) continue;
    // 人在裡面的話，往站得下的那一邊出去
    const goRight = x >= r || (x > l && right - r >= body.w);
    if (goRight) left = Math.max(left, r);
    else right = Math.min(right, l);
  }
  left -= body.x;
  right -= body.x + body.w;
  return left <= right ? { left, right } : { left: (left + right) / 2, right: (left + right) / 2 };
}

/** 從 (x, y) 以 vx、vy（px/s）跳出去，會落在哪個高度；途中會碰到晶刺、落點不能待、兩秒還沒落地都是 null */
export function leapSpot(x: number, y: number, vx: number, vy: number, body: Shape, cave: Parameters<typeof dropSpot>[3]): number | null {
  for (let t = 0; t < 2 * TICK_HZ; t++) {
    vy += GRAVITY / TICK_HZ;
    const m = slide(toWorld(body, x, y, 1), vx / TICK_HZ, vy / TICK_HZ, cave.solids, cave.platforms);
    x += m.dx;
    y += m.dy;
    if (m.up) vy = 0;
    const box = toWorld(body, x, y, 1);
    if (cave.crystals.some((c) => overlaps(c, box))) return null;
    if (m.down) return cave.safe.some((s) => s.noFoes && Math.abs(s.y - y) < 1 && s.x1 < box.right && box.left < s.x2) ? null : y;
  }
  return null;
}

/** 從 on 的左邊（-1）或右邊（1）走下去，會落在哪個高度；旁邊是牆、途中會碰到晶刺、落點不能待都是 null */
export function dropSpot(on: Platform, dir: 1 | -1, body: Shape, cave: { solids: Box[]; platforms: Platform[]; crystals: Box[]; safe: SafeSpot[] }): number | null {
  // 走出邊緣那一刻，身體離開平台多遠是看當時的速度：左右都多看一點
  const margin = 5;
  const x = dir > 0 ? on.x + on.w - body.x + margin : on.x - (body.x + body.w) - margin;
  const box = toWorld(body, x, on.top, 1);
  if (cave.solids.some((s) => overlaps(s, box))) return null;
  const { dy, down } = slide(box, 0, 1e5, cave.solids, cave.platforms);
  if (!down) return null;
  const path = { left: box.left - margin, right: box.right + margin, top: box.top, bottom: box.bottom + dy };
  const y = on.top + dy;
  if (cave.crystals.some((c) => overlaps(c, path)) || cave.safe.some((s) => s.noFoes && Math.abs(s.y - y) < 1 && s.x1 < path.right && path.left < s.x2)) return null;
  return y;
}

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
