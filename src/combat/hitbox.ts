// 判定框（src/data/hitboxes.json）的查表與重疊判斷；座標相對腳底 pivot，+x＝面向的前方、+y＝向下

export interface Rect {
  type: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  type: 'circle';
  cx: number;
  cy: number;
  r: number;
  arc?: [number, number];
}

export type Shape = Rect | Circle;

export interface HitboxData {
  attacks: Record<string, Shape>;
  /** 招式 → attacks 的鍵 */
  byAction: Record<string, string>;
  /** 招式 → 格名 → 只給這一格用的框 */
  perFrame: Record<string, Record<string, Shape>>;
}

/** 世界座標的矩形 */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * 判定格的攻擊框：空中招式在 byAction 有自己的鍵（<招式>_air，和空中版的動作同名）就整個照自己的查，否則照地面招式；
 * 先查這一格的逐格框，沒有才用共用框。
 */
export function attackShape(data: HitboxData, move: string, air: boolean, frame: string): Shape | undefined {
  const key = air && data.byAction[`${move}_air`] ? `${move}_air` : move;
  return data.perFrame[key]?.[frame] ?? data.attacks[data.byAction[key]];
}

/** 放到腳底在 (x, y) 的世界座標；面向左時左右鏡射 */
export function toWorld(r: Omit<Rect, 'type'>, x: number, y: number, facing: number): Box {
  const left = facing > 0 ? x + r.x : x - r.x - r.w;
  return { left, right: left + r.w, top: y + r.y, bottom: y + r.y + r.h };
}

/** 有交集才算重疊，邊碰邊不算 */
export const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** 世界座標的圓或扇形：以圓心為頂點切成小三角形，rim 是弧上依序的點 */
export interface Fan {
  cx: number;
  cy: number;
  rim: [number, number][];
}

/** 世界座標的攻擊範圍：矩形，或圓與扇形 */
export type Area = Box | Fan;

/** 每片三角形最多幾度：半徑 210 時弦和圓弧最多差 0.8 px */
const SLICE_DEG = 10;

/** 判定框放到腳底在 (x, y) 的世界座標；面向左時左右鏡射，扇形的角度也跟著鏡射 */
export function areaOf(s: Shape, x: number, y: number, facing: number): Area {
  if (s.type === 'rect') return toWorld(s, x, y, facing);
  const [from, to] = s.arc ?? [0, 360];
  const n = Math.max(1, Math.ceil((to - from) / SLICE_DEG));
  const cx = x + facing * s.cx;
  const cy = y + s.cy;
  const rim = Array.from({ length: n + 1 }, (_, i): [number, number] => {
    // 0＝正前方、90＝正上方；畫面的 y 往下
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [cx + facing * s.r * Math.cos(a), cy - s.r * Math.sin(a)];
  });
  return { cx, cy, rim };
}

/** 攻擊範圍碰到矩形（有交集才算，邊碰邊不算） */
export function touches(a: Area, b: Box): boolean {
  if ('left' in a) return overlaps(a, b);
  for (let i = 0; i + 1 < a.rim.length; i++) if (triangleOverlaps([[a.cx, a.cy], a.rim[i], a.rim[i + 1]], b)) return true;
  return false;
}

/** 分離軸：矩形的兩個軸、三角形三邊的法線，任一軸上的投影分得開（只碰到也算分開）就沒有交集 */
function triangleOverlaps(t: [number, number][], b: Box): boolean {
  const corners: [number, number][] = [
    [b.left, b.top],
    [b.right, b.top],
    [b.right, b.bottom],
    [b.left, b.bottom],
  ];
  const axes: [number, number][] = [[1, 0], [0, 1]];
  for (let i = 0; i < 3; i++) {
    const [x1, y1] = t[i];
    const [x2, y2] = t[(i + 1) % 3];
    axes.push([y2 - y1, x1 - x2]);
  }
  return axes.every(([ax, ay]) => {
    const tp = t.map(([x, y]) => x * ax + y * ay);
    const bp = corners.map(([x, y]) => x * ax + y * ay);
    return Math.max(...tp) > Math.min(...bp) && Math.max(...bp) > Math.min(...tp);
  });
}
