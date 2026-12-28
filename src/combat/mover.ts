// 礦山的移動平台：沿著軌道往復的單向平台。不 import phaser，時間用 tick
import type { Platform } from '../data/maps';
import { MOVER, TICK_HZ, ticks } from '../data/tuning';
import type { Box } from './hitbox';
import { slide } from './terrain';

/** 寬、軌道的每個轉角（平台左緣的 x、上緣的 y） */
export interface MoverData {
  w: number;
  path: [x: number, y: number][];
}

/** 軌道與現在的平台；ledge 是同一個物件一直改位置，才認得出主角踩的是哪一塊 */
export interface Rail {
  data: MoverData;
  ledge: Platform;
}

const STEP = MOVER.speed / TICK_HZ;
const STOP = ticks(MOVER.stopMs);
const legs = ({ path }: MoverData) => path.slice(1).map((to, i) => ({ from: path[i], to, length: Math.hypot(to[0] - path[i][0], to[1] - path[i][1]) }));
const travel = (m: MoverData) => legs(m).reduce((sum, l) => sum + l.length, 0);

/** 來回一輪幾個 tick：兩端各停一下，轉角不停 */
export const lapOf = (m: MoverData) => 2 * (STOP + Math.ceil(travel(m) / STEP));

/** 第 t 個 tick 平台在哪：從起點停著開始 */
export function moverAt(m: MoverData, t: number): { x: number; top: number } {
  const half = lapOf(m) / 2;
  const u = t % (2 * half);
  const total = travel(m);
  const gone = Math.min(total, Math.max(0, (u % half) - STOP) * STEP);
  let left = u < half ? gone : total - gone;
  for (const { from, to, length } of legs(m)) {
    if (left <= length) return { x: from[0] + ((to[0] - from[0]) * left) / length, top: from[1] + ((to[1] - from[1]) * left) / length };
    left -= length;
  }
  const [x, top] = m.path.at(-1)!;
  return { x, top };
}

export const railAt = (data: MoverData, t: number): Rail => ({ data, ledge: { ...moverAt(data, t), w: data.w } });

/**
 * 平台走到第 t 個 tick，回傳主角跟著移動多少。踩著的跟著平台走，碰到岩石就停在邊上；
 * 正在往下落、平台從腳底下升上來的，接到平台上（不然一個 tick 就錯過了）
 */
export function moveRails(rails: Rail[], t: number, rider: { body: Box; on: Platform | null; falling: boolean }, solids: Box[]): { dx: number; dy: number } {
  const { body, on, falling } = rider;
  let moved = { dx: 0, dy: 0 };
  for (const { data, ledge } of rails) {
    const from = { ...ledge };
    Object.assign(ledge, moverAt(data, t));
    if (on === ledge) moved = slide(body, ledge.x - from.x, ledge.top - from.top, solids);
    else if (falling && body.bottom <= from.top && body.bottom > ledge.top && body.left < ledge.x + ledge.w && body.right > ledge.x) moved = slide(body, 0, ledge.top - body.bottom, solids);
  }
  return { dx: moved.dx, dy: moved.dy };
}
