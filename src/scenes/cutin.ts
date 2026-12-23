// A 的 cut-in：畫面左下的粗墨斜框、框裡兩條流動的速度線亮帶、立繪飛入與退場。
// 整張畫在 1280×728 的透明畫布上（呼叫端再等比放大）；進度由戰鬥 tick 給，同一個進度畫出來的東西都一樣。

import { SUPER_A } from '../data/tuning';

/** 畫布大小（設計座標） */
export const CUTIN_SIZE = { width: 1280, height: 728 } as const;
/** 用到的 5 層：立繪、上框、下框、斜筆、收成的線 */
export const CUTIN_PARTS = ['portrait', 'top', 'bottom', 'side', 'line'] as const;
type Part = (typeof CUTIN_PARTS)[number];
type Bitmap = HTMLCanvasElement | HTMLImageElement | OffscreenCanvas;
/** 5 層的圖，都是裁切透明邊之前的原尺寸 */
export type CutinLayers = Record<Part, Bitmap>;
type Point = [number, number];
type Line = [Point, Point];
type Context = CanvasRenderingContext2D;

/** 演出照 51 格設計、在 600 ms 內播完；cut-in 比 600 ms 長時，多出來的格數停在第 HOLD_AT 格（框全開、立繪還沒開始退場） */
const FRAMES = 51;
const HOLD_AT = 17;
const HOLD = (FRAMES * SUPER_A.cutinMs) / 600 - FRAMES;

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
/** 平滑地從 0 走到 1（smoothstep） */
function ease(n: number) {
  const t = clamp(n);
  return t * t * (3 - 2 * t);
}
/** 第 a 格到第 b 格之間，平滑地從 0 走到 1 */
const phase = (f: number, a: number, b: number) => ease((f - a) / (b - a));
const point = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const vector = (a: Point, b: Point): Point => [b[0] - a[0], b[1] - a[1]];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
/** 原稿（2048×1159）的座標換成畫布座標 */
const fromPlate = (x: number, y: number): Point => [x * 1280 / 2048, y * 728 / 1159];

// 墨框全開時的上筆、下筆與斜筆的走向；剛出現時的那一筆（entry）；最後收成的線（finalLine）
const upper: Line = [fromPlate(-3, 496), fromPlate(706, 380)];
const lower: Line = [fromPlate(-3, 1078), fromPlate(965, 951)];
const rail: Line = [fromPlate(515, 304), fromPlate(890, 1116)];
const entry: Line = [[0, 418], [496, 344]];
const finalLine: Line = [fromPlate(-14, 822), fromPlate(1006, 608)];

/** 第一條線和第二條線相交在第一條線的哪裡（0＝起點、1＝終點） */
function intersection(first: Line, second: Line) {
  const d = vector(...first);
  const e = vector(...second);
  return cross(vector(first[0], second[0]), e) / cross(d, e);
}
// 斜筆延伸到上下兩筆之外，交叉處保留原本的筆鋒
const topCross = intersection(upper, rail);
const bottomCross = intersection(lower, rail);
const railTop = intersection(rail, upper);
const railBottom = intersection(rail, lower);

/** 第 f 格的墨框：上筆、下筆、斜筆、框內的多邊形，以及框開了多少（0～1） */
function getFrame(f: number) {
  const height = phase(f, 0.5, 8) * (1 - phase(f, 26, 39));
  const drift = phase(f, 8, 26);
  const start = point(entry[0], finalLine[0], drift);
  const end = point(entry[1], finalLine[1], drift);
  const top: Line = [point(start, upper[0], height), point(end, upper[1], height)];
  const bottom: Line = [point(start, lower[0], height), point(end, lower[1], height)];
  const hi = point(...top, topCross);
  const lo = point(...bottom, bottomCross);
  const r = railBottom - railTop;
  const side: Line = [point(hi, lo, -railTop / r), point(hi, lo, (1 - railTop) / r)];
  return { top, bottom, side, polygon: [top[0], hi, lo, bottom[0]], height };
}
type InkFrame = ReturnType<typeof getFrame>;

function clipPolygon(ctx: Context, vertices: Point[]) {
  ctx.beginPath();
  ctx.moveTo(...vertices[0]);
  for (let i = 1; i < vertices.length; i++) ctx.lineTo(...vertices[i]);
  ctx.closePath();
  ctx.clip();
}

/** 兩條亮帶的中心（框高的比例） */
const centers = [0.147, 0.853];
/** 每條亮帶 24 條速度線；亂數用固定的種子，每次都一樣 */
function makeRows() {
  let seed = 217821;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return centers
    .flatMap((center, side) =>
      Array.from({ length: 24 }, (_, i) => {
        const u = (i + 0.5 + (random() - 0.5) * 0.34) / 12 - 1;
        const offset = Math.sign(u) * (0.45 * Math.abs(u) + 0.55 * Math.abs(u) ** 1.62);
        const weight = 1 - Math.abs(offset);
        const length = 225 + random() * 75 + weight * 61;
        const pitch = length + mix(115, 49, weight) + random() * 43;
        const shade = random();
        const shift = random() * pitch;
        const speed = 31 + random() * 8;
        const width = 1.4 + 1.35 * random() + 2.45 * weight ** 1.8;
        return {
          pos: center + 0.098 * offset,
          length,
          pitch,
          shade,
          shift,
          speed,
          width,
          weight,
          highlight: (i + side) % 4 === 1,
          order: weight + 0.28 * random(),
        };
      }),
    )
    .sort((a, b) => a.order - b.order);
}
const rows = makeRows();
/** 亮帶的光暈：上下淡、中間亮 */
const glowStops: [number, string][] = [
  [0, '#56c3e800'],
  [0.18, '#57c3e910'],
  [0.34, '#62cfe936'],
  [0.5, '#90e5f964'],
  [0.66, '#62cfe936'],
  [0.82, '#57c3e910'],
  [1, '#56c3e800'],
];

/** 一條兩端尖的速度線：尖頭在 (x, y)，往左長 len，沿著 slope 斜切 */
function spindle(ctx: Context, x: number, y: number, slope: number, len: number, width: number, fill: CanvasGradient | string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, slope, 0, 1, 0, 0);
  const h = width / 2;
  ctx.beginPath();
  ctx.moveTo(-len, 0);
  ctx.bezierCurveTo(-len * 0.84, -h * 0.24, -len * 0.63, -h, -len * 0.49, -h);
  ctx.bezierCurveTo(-len * 0.36, -h, -len * 0.15, -h * 0.32, 0, 0);
  ctx.bezierCurveTo(-len * 0.15, h * 0.31, -len * 0.36, h, -len * 0.49, h);
  ctx.bezierCurveTo(-len * 0.63, h, -len * 0.84, h * 0.24, -len, 0);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}
const slopeOf = ([a, b]: Line) => (b[1] - a[1]) / (b[0] - a[0]);

/** 框裡：深藍底、兩條光暈、往前流的速度線（flow＝流了幾格，停留時照樣前進）；框開得越大越清楚 */
function drawInterior(ctx: Context, g: InkFrame, flow: number) {
  ctx.save();
  clipPolygon(ctx, g.polygon);
  const back = ctx.createLinearGradient(5, 344, 534, 634);
  back.addColorStop(0, '#111e3a');
  back.addColorStop(0.57, '#172d56');
  back.addColorStop(1, '#0e3858');
  ctx.fillStyle = back;
  ctx.fillRect(-4, 0, 680, 728);
  const mt = slopeOf(g.top);
  const mb = slopeOf(g.bottom);
  const yt = g.top[0][1] - mt * g.top[0][0];
  const yb = g.bottom[0][1] - mb * g.bottom[0][0];
  const h = yb - yt;
  if (h > 4) {
    ctx.globalAlpha *= ease((h - 5) / 76);
    for (const pos of centers) {
      const r = h * 0.11;
      ctx.save();
      ctx.translate(0, mix(yt, yb, pos));
      ctx.transform(1, mix(mt, mb, pos), 0, 1, 0, 0);
      const glow = ctx.createLinearGradient(0, -r, 0, r);
      for (const [t, color] of glowStops) glow.addColorStop(t, color);
      ctx.fillStyle = glow;
      ctx.fillRect(-12, -r, 680, 2 * r);
      ctx.restore();
    }
    for (const row of rows) {
      const slope = mix(mt, mb, row.pos);
      const y0 = mix(yt, yb, row.pos);
      const head = (row.shift + flow * row.speed) % row.pitch;
      const w = row.width * clamp(h / 248, 0.1, 1);
      for (let x = head - row.pitch; x < 670 + row.length; x += row.pitch) {
        if (x <= -5 || x - row.length >= 640) continue;
        const y = y0 + x * slope;
        const grad = ctx.createLinearGradient(-row.length, 0, 0, 0);
        const middle = row.shade > 0.72 ? '#f1fcff' : row.shade > 0.33 ? '#ccf3ff' : '#8fdef4';
        grad.addColorStop(0, '#77c8e59c');
        grad.addColorStop(0.23, '#a1e1f4de');
        grad.addColorStop(0.52, middle);
        grad.addColorStop(0.8, '#b4eaf9f0');
        grad.addColorStop(1, '#87d6edba');
        ctx.save();
        ctx.globalAlpha *= 0.64 + 0.33 * row.weight;
        spindle(ctx, x, y, slope, row.length, w, grad);
        if (row.highlight && row.weight > 0.45) {
          const d = row.length * 0.12;
          spindle(ctx, x - d, y - slope * d, slope, row.length * 0.73, w * 0.33, '#f2ffffff');
        }
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

/** 沿著一條線鋪一張筆刷圖：長度跟著線，粗細是原圖高度的 thickness 倍 */
function brush(ctx: Context, texture: Bitmap, line: Line, thickness: number, alpha: number) {
  if (alpha <= 0) return;
  const [dx, dy] = vector(...line);
  const h = texture.height * 1280 / 2048 * thickness;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  ctx.translate(...line[0]);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.drawImage(texture, 0, -h / 2, Math.hypot(dx, dy), h);
  ctx.restore();
}

/** 立繪：前 7 格從左邊飛入，第 26 格起往右加速飛出；脫框之前裁在框裡 */
function drawPortrait(ctx: Context, image: Bitmap, f: number) {
  if (f >= 39) return;
  const arrive = 1 - (1 - clamp(f / 7)) ** 3;
  const exit = clamp((f - 26) / 13);
  const x = -42 - 607 * (1 - arrive) + 1339 * (0.24 * exit + 0.76 * exit ** 1.7);
  const release = phase(f, 25, 31);
  ctx.save();
  if (release < 1) {
    const [a, b, d, e] = getFrame(Math.min(f, 26)).polygon;
    const pad = 310 * release;
    const dx = f > 26 ? x + 42 : 0;
    clipPolygon(ctx, [
      [a[0] - pad + dx, a[1] - pad],
      [b[0] + pad + dx, b[1] - pad],
      [d[0] + pad + dx, d[1] + pad],
      [e[0] - pad + dx, e[1] + pad],
    ]);
  }
  // 寬 562，高照原稿的比例（2047×1637）
  ctx.drawImage(image, x, 267, 562, 562 * 1637 / 2047);
  ctx.restore();
}

/** 把 A 的 cut-in 整張重畫在 ctx 上（1280×728 的設計座標）；進度是 null、0 或 1 以上時整張透明 */
export function drawCutin(ctx: Context, layers: CutinLayers, progress: number | null) {
  ctx.clearRect(0, 0, CUTIN_SIZE.width, CUTIN_SIZE.height);
  if (progress === null || !Number.isFinite(progress) || progress <= 0 || progress >= 1) return;
  const flow = progress * (FRAMES + HOLD);
  const f = Math.max(Math.min(flow, HOLD_AT), flow - HOLD);
  const g = getFrame(f);
  if (g.height > 0.002) drawInterior(ctx, g, flow);
  // 第 25～31 格，立繪從墨框下面換到墨框上面
  const front = phase(f, 25, 31);
  if (front < 1) drawPortrait(ctx, layers.portrait, f);
  // 框開著時畫上筆、下筆、斜筆；合攏時換成一條線，最後淡出
  const together = 1 - phase(g.height, 0, 0.11);
  const sep = 1 - together;
  ctx.save();
  ctx.globalAlpha *= phase(f, 0, 3);
  brush(ctx, layers.top, g.top, 1, sep);
  brush(ctx, layers.bottom, g.bottom, 1, sep);
  brush(ctx, layers.side, g.side, 0.45 + 0.55 * g.height, sep * ease(g.height / 0.2));
  const closing = f >= 26;
  brush(ctx, closing ? layers.line : layers.bottom, closing ? finalLine : entry, 0.94, together * (1 - phase(f, 45, 51)));
  ctx.restore();
  if (front > 0) {
    ctx.save();
    ctx.globalAlpha *= front;
    drawPortrait(ctx, layers.portrait, f);
    ctx.restore();
  }
}
