// 礦山的地形：實心的岩石與單向平台怎麼擋住身體。不 import phaser，遊戲與測試的跳躍模擬用同一份
import { PLATFORM_THICKNESS, type Platform } from '../data/maps';
import type { Span } from './dash';
import type { Box } from './hitbox';

/** 一塊矩形的範圍：左、上、右、下 */
export type Zone = [x1: number, y1: number, x2: number, y2: number];

/** 地圖外面的岩石多厚：比一個 tick 能走的還厚 */
const RIM = 240;
/** 浮點誤差：剛好貼著的邊不算碰到 */
const EPS = 0.01;

export const zoneBox = ([left, top, right, bottom]: Zone): Box => ({ left, right, top, bottom });

/** 整張都是岩石，挖掉 rooms、再放回 rocks；換算成不重疊的矩形，同樣寬的上下相連就併成一塊 */
export function solidsOf({ width, height, rooms, rocks = [] }: { width: number; height: number; rooms: Zone[]; rocks?: Zone[] }): Box[] {
  const zones = [...rooms, ...rocks];
  const edges = (min: number, max: number, at: number[]) => [...new Set([min - RIM, min, ...at.filter((v) => v > min && v < max), max, max + RIM])].sort((a, b) => a - b);
  const xs = edges(0, width, zones.flatMap((z) => [z[0], z[2]]));
  const ys = edges(0, height, zones.flatMap((z) => [z[1], z[3]]));
  const within = (z: Zone, x: number, y: number) => z[0] < x && x < z[2] && z[1] < y && y < z[3];
  const solid = (x: number, y: number) =>
    x < 0 || x > width || y < 0 || y > height || !rooms.some((z) => within(z, x, y)) || rocks.some((z) => within(z, x, y));
  const out: Box[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const [top, bottom] = [ys[j], ys[j + 1]];
    let run: Box | null = null;
    const close = () => {
      if (!run) return;
      const above = out.find((s) => s.bottom === top && s.left === run!.left && s.right === run!.right);
      if (above) above.bottom = bottom;
      else out.push(run);
      run = null;
    };
    for (let i = 0; i + 1 < xs.length; i++) {
      if (!solid((xs[i] + xs[i + 1]) / 2, (top + bottom) / 2)) close();
      else if (run) (run as Box).right = xs[i + 1];
      else run = { left: xs[i], right: xs[i + 1], top, bottom };
    }
    close();
  }
  return out;
}

const besideX = (a: Box, b: Span) => a.left < b.right - EPS && b.left < a.right - EPS;
const besideY = (a: Box, b: Box) => a.top < b.bottom - EPS && b.top < a.bottom - EPS;

export interface Slide {
  /** 實際走了多少 */
  dx: number;
  dy: number;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  /** 這一步落在哪一個單向平台上；落在岩石上或還在空中是 null */
  ledge: Platform | null;
}

/** 身體走一步：先左右、再上下，碰到岩石就停在邊上。看的是整段路，走再快也不會穿過去 */
export function slide(body: Box, dx: number, dy: number, solids: Box[], ledges: Platform[] = []): Slide {
  const out: Slide = { dx, dy, left: false, right: false, up: false, down: false, ledge: null };
  for (const s of solids) {
    if (!besideY(body, s)) continue;
    if (dx > 0 && s.left >= body.right - EPS && s.left - body.right < out.dx) [out.dx, out.right] = [Math.max(0, s.left - body.right), true];
    if (dx < 0 && s.right <= body.left + EPS && s.right - body.left > out.dx) [out.dx, out.left] = [Math.min(0, s.right - body.left), true];
  }
  const moved = { ...body, left: body.left + out.dx, right: body.right + out.dx };
  for (const s of solids) {
    if (!besideX(moved, s)) continue;
    if (dy > 0 && s.top >= body.bottom - EPS && s.top - body.bottom < out.dy) [out.dy, out.down] = [Math.max(0, s.top - body.bottom), true];
    if (dy < 0 && s.bottom <= body.top + EPS && s.bottom - body.top > out.dy) [out.dy, out.up] = [Math.min(0, s.bottom - body.top), true];
  }
  for (const p of ledges) {
    if (dy <= 0 || !besideX(moved, { left: p.x, right: p.x + p.w }) || p.top < body.bottom - EPS || p.top - body.bottom >= out.dy) continue;
    [out.dy, out.down, out.ledge] = [Math.max(0, p.top - body.bottom), true, p];
  }
  return out;
}

/** 往下穿過 ledge 之後，腳底到 y、垂直速度 vy：離得夠遠，或又跳回上面，就可以再踩了 */
export const dropped = (ledge: { top: number }, y: number, vy: number) => y > ledge.top + PLATFORM_THICKNESS || (vy < 0 && y < ledge.top);

/** 這個高度往左、往右最近的岩石：身體能待在這之間 */
export function wallsAt(solids: Box[], body: Box): Span {
  const mid = (body.left + body.right) / 2;
  const side = solids.filter((s) => besideY(body, s));
  return {
    left: Math.max(-Infinity, ...side.filter((s) => s.right <= mid).map((s) => s.right)),
    right: Math.min(Infinity, ...side.filter((s) => s.left >= mid).map((s) => s.left)),
  };
}

/** 腳下的那一塊：一樣高、連在一起的岩石算同一塊，到牆為止；單向平台就是它自己。空中是 null */
export function footingAt(body: Box, solids: Box[], ledges: Platform[] = []): Platform | null {
  const top = body.bottom;
  const level = solids.filter((s) => Math.abs(s.top - top) < 1);
  const under = level.find((s) => besideX(body, s));
  if (!under) return ledges.find((p) => Math.abs(p.top - top) < 1 && besideX(body, { left: p.x, right: p.x + p.w })) ?? null;
  let { left, right } = under;
  for (let grown = true; grown; ) {
    grown = false;
    for (const s of level) {
      if (s.right === left) [left, grown] = [s.left, true];
      if (s.left === right) [right, grown] = [s.right, true];
    }
  }
  const walls = wallsAt(solids, body);
  left = Math.max(left, walls.left);
  right = Math.min(right, walls.right);
  return { x: left, top, w: right - left };
}
