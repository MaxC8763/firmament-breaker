#!/usr/bin/env node
/**
 * A 的長條劍氣：npm run art:beam
 *
 * 素材（art/a_beam/source/）：束身與風眼的圖集頁、白齒的印章、時間表、筆刷。參考座標是畫布 1584×568、
 * 發射點 (230, 284)、面向右、束徑 156，束身只畫到前端 1273。遊戲的光束高 240、長 2880，
 * 照比例換回參考座標要射到 1872，所以：
 * 1. 束身照素材的公式重畫。先用原本的射程重畫素材裡的每一張，和原圖逐張比對；誤差太大就停。
 * 2. 每一張束身在同一個時間點用 1872 的射程重畫，裁掉全透明的邊。風眼照原樣切出來。
 * 3. 白齒照素材的彎法先畫好：每種（印章、半徑、寬度比）一張。位置和前端用同一個換算延長。
 * 4. 打包成圖集頁 art/a_beam/a_beam_<n>.webp，寫遊戲用的時間表 art/a_beam/a_beam.json。
 * 5. 比對圖寫到 art/a_beam/_preview/（不進 git）：挑出來檢查的幾格，上面是素材原圖的合成，下面是延長版。
 * 輸出只能由這支腳本重產，不要手改。
 *
 * a_beam.json（座標都是參考 px，面向右）：
 *   diameter（束徑）、ticks（總長）、clearAt（從這一格起全透明）、pages[{ file, w, h }]
 *   frames[名稱]：page、rect [x, y, w, h]（在圖集頁上的位置）、at [x, y]（圖的左上角相對發射點；白齒相對波心）
 *   keys[]：start、hold（這一格從第幾 tick 起、停幾 tick）、tip（看得到的前端，從發射點量）、body、eye、eyeAlpha、
 *     crests[{ frame, x（波心離發射點多遠）, alpha, from, to（看得到的欄，已裁到發射點與前端之間）}]
 *   畫的順序：風眼在發射點右邊的部分 → 束身 → 白齒 → 風眼在發射點左邊的部分。
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { pack } from '../art/atlas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SOURCE = path.join(ROOT, 'art/a_beam/source');
const OUT = path.join(ROOT, 'art/a_beam');
const PREVIEW = path.join(OUT, '_preview');

/** 參考畫布的高、發射點、束徑、素材的最遠前端 */
export const CANVAS_H = 568;
export const EMITTER = [230, 284];
export const DIAMETER = 156;
export const SOURCE_REACH = 1273;
/** 遊戲要的最遠前端（參考 px）：長 2880 ÷（高 240 ÷ 束徑 156） */
export const REACH = 1872;
/** 重畫和原圖的比對門檻：預乘 RGBA 的平均絕對誤差（0～255）、不透明範圍的邊界差（px） */
export const MAX_MAE = 3;
export const MAX_EDGE = 2;
/** 圖集頁的邊長上限 */
const PAGE = 4096;
/** 比對圖要看的格 */
const CHECK_FRAMES = [0, 2, 6, 9, 12, 15, 17, 26, 30, 34, 37, 50, 60, 74, 75, 87, 93, 101, 109, 112, 114];

/** 素材裡的位置（從發射點量）換到延長版：前端與白齒用同一個換算 */
export const stretch = (x) => 48 + ((x - 48) * (REACH - 48)) / (SOURCE_REACH - 48);

// ---- 束身的公式（數字照素材的原始渲染，不要改）----

const PI = 3.14159265;
const TAU = 2 * PI;
const FPS = 60;
const [X0, Y0] = EMITTER;
// 半徑、螺距、轉速、射出、伸長、停止供應的時間
const RADIUS = 78, PITCH = 297, ROLL = 3.02, LAUNCH = 0.1, GROW = 0.17, RELEASE = 1.24;
const TAIL_LIMIT = 0.76;

const sat = (x) => Math.min(Math.max(x, 0), 1);
const mix = (a, b, u) => a + (b - a) * u;
const frac = (x) => x - Math.floor(x);
function smooth(lo, hi, x) {
  const t = sat((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

/** 第 t 秒的前端（從發射點量）；reach＝最遠前端 */
export function extent(t, reach) {
  if (t < LAUNCH) return -100;
  const u = sat((t - LAUNCH) / GROW);
  return 48 + (reach - 48) * (u + 0.105 * Math.sin(PI * u));
}

const behindOf = (L, d, reach) => sat((L - Math.max(0, d)) / reach);

function veilScale(L, d, t, reach) {
  const u = behindOf(L, d, reach);
  const opening = 0.22 + 0.78 * smooth(0.02, 0.41, t - LAUNCH - 0.29 * u);
  return 1 + 0.92 * Math.sin(PI * 0.5 * u) * opening;
}

/** 停止供應之後（dt 秒）距發射點 x 的那一段怎麼收 */
function endPose(dt, x, reach) {
  if (dt <= 0) return { radius: 1, beamAlpha: 1, shellLife: 1, shellLift: 1, shellAge: 0, thread: 0 };
  const u = sat(x / reach);
  const local = dt - 0.382 * u;
  const shellAge = sat((dt - 0.18 * u) / 0.247);
  return {
    radius: mix(1, 0.038, smooth(0.014, 0.205, local)) * (1 - smooth(0.217, 0.285, local)),
    beamAlpha: 1 - smooth(0.212, 0.291, local),
    thread: smooth(0.085, 0.18, local) * (1 - smooth(0.22, 0.29, local)),
    shellAge,
    shellLift: 1 + 0.22 * shellAge,
    shellLife: 1 - smooth(0.45, 1, shellAge),
  };
}

/** 紫罩破散的筆觸 */
function breakup(d, v, age, t) {
  if (age <= 0) return 1;
  if (age >= 0.999) return 0;
  const u = d * 0.008 - t * 4.5;
  const field = 0.48 + 0.23 * Math.sin(25 * v + 1.4 * Math.sin(u * 0.84)) + 0.14 * Math.sin(51 * v + u * 0.93) + 0.1 * Math.cos(u * 1.64 + 3 * v);
  return smooth(age * 1.23 - 0.23, age * 1.23 + 0.025, field);
}

/** 累積緩衝存預乘的顏色（0～255）與 alpha；照不透明度 a 疊上一層 */
function over(buf, i, r, g, b, a) {
  a = sat(a);
  const k = 1 - a;
  buf[i] = buf[i] * k + r * a;
  buf[i + 1] = buf[i + 1] * k + g * a;
  buf[i + 2] = buf[i + 2] * k + b * a;
  buf[i + 3] = buf[i + 3] * k + a;
}

/** 筆刷貼圖的雙線性取樣（不預乘）；超出範圍時 a＝0 */
const ink = { r: 0, g: 0, a: 0 };
function sample(tex, x, y) {
  ink.a = 0;
  if (x < 0 || y < 0 || x >= tex.w - 1 || y >= tex.h - 1) return ink;
  const i = Math.trunc(x), j = Math.trunc(y), fx = x - i, fy = y - j;
  const p = (j * tex.w + i) * 4, q = p + tex.w * 4, d = tex.data;
  const at = (c) => mix(mix(d[p + c], d[p + 4 + c], fx), mix(d[q + c], d[q + 4 + c], fx), fy);
  ink.r = at(0);
  ink.g = at(1);
  ink.a = at(3) / 255;
  return ink;
}

// 兩股風帶：0＝靛、1＝青
const LOW = [[42, 67, 189], [3, 166, 207]];
const HIGH = [[156, 175, 255], [152, 255, 247]];
const SPLIT = [[122, 149, 252], [109, 247, 250]];

function inkBand(buf, i, band, y, op, tex) {
  const q = (y - band.y) / band.w;
  if (Math.abs(q) > 1.63) return;
  const lo = LOW[band.color], hi = HIGH[band.color];
  for (const u of [band.stamp1, band.stamp2]) {
    if (u >= 1) continue;
    const c = sample(tex, u * 718, 117 + (q - 0.06 * Math.sin(5 * u + band.phase)) * 105);
    if (c.a < 0.018) continue;
    const m = sat(0.15 + 0.8 * sat((c.r * 0.38 + c.g * 0.62 - 13) / 142));
    const zfac = 0.81 + 0.19 * smooth(-0.52, 0.42, band.depth);
    over(buf, i, mix(lo[0], hi[0], m) * zfac, mix(lo[1], hi[1], m) * zfac, mix(lo[2], hi[2], m) * (0.15 + 0.85 * zfac), c.a * op);
  }
  // 筆刷邊緣的尖叉
  const z = frac(band.cell * 2 + 0.26 * band.color);
  const side = Math.floor(band.cell * 2) % 2 === 0 ? 1 : -1;
  const hinge = Math.max(0, 1 - Math.abs((z - 0.49) / 0.46));
  const blade = sat((0.17 * hinge - Math.abs(side * q - (0.79 + 0.53 * (1 - z)))) * band.w + 0.45) * hinge;
  if (blade > 0) over(buf, i, ...SPLIT[band.color], blade * op * 0.9);
}

/**
 * 畫第 frame 格（60 Hz）的束身：紫罩、風流、兩股風帶、砲芯、鈍頭、收尾細光（不含風眼與白齒）。
 * reach＝最遠前端；width＝畫布寬（預設剛好放得下）。回傳參考畫布座標的 8-bit RGBA（不預乘）
 */
export function renderBody(brush, frame, reach, width = Math.ceil(X0 + reach) + 8) {
  const W = width, H = CANVAS_H;
  const buf = new Float64Array(W * H * 4);
  const t = frame / FPS;
  const L = extent(t, reach);
  const dt = Math.max(0, t - RELEASE);
  if (t >= LAUNCH && dt < TAIL_LIMIT) {
    const motion = LAUNCH + 3 * (t - LAUNCH);
    const capWidth = 1.51 * RADIUS;
    const spin = TAU * ROLL * (motion - LAUNCH) + 0.45;
    const bands = [{}, {}];
    for (let x = X0 - 40; x <= Math.trunc(X0 + L) + 1 && x < W; x++) {
      const d = x + 0.5 - X0, dist = L - d;
      const capu = sat((capWidth - dist) / capWidth);
      if (dist < 0) continue;
      const cap = Math.sqrt(Math.max(0, 1 - capu * capu));
      const left = sat(-d / 39.8);
      const rear = Math.sqrt(Math.max(0, 1 - left * left));
      const pressure = RADIUS * (1 + 0.013 * Math.sin(d * 0.019 - 8 * t) * smooth(0, 90, d) * (1 - capu));
      const z = endPose(dt, d, reach);
      const fullRadius = pressure * cap * rear;
      const R = fullRadius * z.radius;
      if (fullRadius < 0.3 || (z.shellLife < 0.001 && z.beamAlpha < 0.001)) continue;
      const op = z.beamAlpha;
      const theta = (TAU * d) / PITCH - spin + 0.17 * Math.sin(d * 0.007 - 4 * motion);
      for (let j = 0; j < 2; j++) {
        const ph = theta + j * PI + 0.08 * j;
        const si = Math.sin(ph), co = Math.cos(ph);
        const angular = (Math.asin(Math.min(Math.max(si, -0.9999), 0.9999)) * 2) / PI;
        const cell = (d - PITCH * ROLL * (motion - LAUNCH)) / (PITCH * 0.52) + 0.28 * j;
        const u = frac(cell);
        Object.assign(bands[j], {
          y: mix(si, angular, 0.4) * 0.615 * RADIUS * z.radius * mix(1, 0.56, capu),
          depth: co,
          w: Math.max(0.001, RADIUS * z.radius * (0.25 + 0.3 * Math.abs(co))),
          stamp1: u / 1.38,
          stamp2: (u + 1) / 1.38,
          cell,
          phase: ph,
          color: j,
        });
      }
      const coreR = RADIUS * 0.27 * (1 + 0.86 * smooth(1.64 * RADIUS, 0.34 * RADIUS, dist));
      const cu = sat((d - (L - 5.5 - 1.18 * RADIUS)) / (1.18 * RADIUS));
      const core = z.radius * coreR * Math.sqrt(Math.max(0, 1 - cu * cu));
      const paintPhase = d * 0.0043 - 1.4 * t;
      const behind = behindOf(L, d, reach);
      const veilR = fullRadius * veilScale(L, d, t, reach) * z.shellLift;
      const translucency = mix(0.51, 0.108, Math.pow(behind, 0.76)) * smooth(-18, 110, d);
      const feather = 3.1 + 9 * behind;
      const bounds = Math.trunc(RADIUS * (dt > 0 ? 2.56 : 2.09)) + 4;
      for (let y = Y0 - bounds; y <= Y0 + bounds; y++) {
        const off = y + 0.5 - Y0, ab = Math.abs(off);
        const i = (y * W + x) * 4;
        const edge = R - ab;
        const shellDepth = veilR - ab;
        // 紫罩
        if (shellDepth > -1.1 && translucency > 0.0005 && z.shellLife > 0.001) {
          const shellV = off / veilR;
          const brush2 = 0.5 + 0.5 * Math.sin(11 * shellV + 0.57 * Math.sin(23 * shellV + paintPhase) + paintPhase);
          const glow = 0.5 + 0.5 * Math.cos(17 * shellV + 0.4 * Math.sin(19 * shellV - d * 0.005) + d * 0.0025);
          const pigment = sat(0.13 + 0.28 * Math.abs(shellV) + 0.17 * brush2 + 0.12 * glow);
          const outer = smooth(-0.9, feather, shellDepth);
          const shellOp = z.shellLife * breakup(d, shellV, z.shellAge, dt);
          over(buf, i, mix(119, 197, pigment), mix(104, 177, pigment), mix(219, 252, pigment), shellOp * translucency * outer * (0.84 + 0.21 * brush2));
          const rim = smooth(0, feather * 0.71, shellDepth) * smooth(feather * 2.3, feather * 0.7, shellDepth);
          over(buf, i, 183, 165, 248, shellOp * translucency * rim * (0.15 + 0.16 * glow));
        }
        const mask = sat(edge + 0.4);
        if (edge > -1.3 && R > 0.12 && op > 0.001) {
          // 風流
          const rv = off / Math.max(R, 0.01), rvAbs = Math.abs(rv);
          const root = 1 - smooth(-4, 163, d);
          const axial = 0.5 + 0.5 * Math.sin(16 * rv + 0.9 * Math.sin(7 * rv + theta * 0.42) + 0.55 * Math.sin(d * 0.026 - t * 12));
          const w = 0.28 + 0.42 * axial + 0.14 * smooth(-0.8, 0.8, -rv);
          const fill = op * mask * smooth(-0.5, 3, edge);
          over(buf, i, mix(43, 89, w), mix(89, 205, w), mix(199, 236, w), fill * (0.12 + 0.34 * root + 0.12 * axial * root));
          const rimFlow = smooth(0.65, 0.86, rvAbs) * smooth(1, 0.93, rvAbs) * (0.25 + 0.75 * axial);
          over(buf, i, 109, 221, 247, fill * root * rimFlow * 0.43);
          // 背面的風帶
          for (const band of bands) if (band.depth < 0) inkBand(buf, i, band, off, op * mask * 0.88, brush);
          // 砲芯
          if (core > 0.05) {
            const h = ab / core, m = mask * op;
            if (h < 1.72) {
              over(buf, i, 53, 175, 245, m * smooth(1.73, 1.04, h) * 0.87);
              over(buf, i, 103, 236, 253, m * smooth(1.21, 0.82, h));
              over(buf, i, 218, 254, 255, m * smooth(0.95, 0.63, h));
              over(buf, i, 255, 255, 255, m * smooth(0.74, 0.4, h));
            }
          }
          // 正面的風帶
          for (const band of bands) if (band.depth >= 0) inkBand(buf, i, band, off, op * mask * (1 - 0.68 * smooth(0.21, 0.97, capu)), brush);
          // 圓鈍頭
          if (capu > 0.015) {
            const h = off / Math.max(0.01, RADIUS * z.radius);
            const rr = Math.sqrt(capu * capu + h * h);
            let k = smooth(0.51, 0.84, rr);
            let c = [mix(236, 137, k), mix(250, 231, k), mix(255, 255, k)];
            k = smooth(0.77, 0.96, rr);
            c = [mix(c[0], 61, k), mix(c[1], 151, k), mix(c[2], 244, k)];
            k = smooth(0.946, 1, rr);
            c = [mix(c[0], 117, k), mix(c[1], 139, k), mix(c[2], 240, k)];
            over(buf, i, c[0], c[1], c[2], smooth(0.12, 0.91, capu) * mask * op * (0.58 + 0.34 * capu));
          }
          if (capu > 0.04) over(buf, i, 100, 150, 248, smooth(5.8, 1.2, edge) * smooth(0.05, 0.72, capu) * op * 0.85 * mask);
        }
        // 收尾細光
        if (z.thread > 0.001 && d >= 0 && dist > 2) {
          over(buf, i, 215, 252, 255, smooth(1.75, 0.18, ab) * (1 - smooth(0.92, 1, capu)) * z.thread * 0.91 * op);
        }
      }
    }
  }
  return { w: W, h: H, data: toRgba(buf) };
}

/** 累積緩衝 → 8-bit RGBA（除回 alpha、四捨五入；幾乎透明的當成全透明） */
function toRgba(buf) {
  const out = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3];
    if (a < 0.002) continue;
    for (let c = 0; c < 3; c++) out[i + c] = Math.min(Math.max(buf[i + c] / a + 0.5, 0), 255);
    out[i + 3] = sat(a) * 255 + 0.5;
  }
  return out;
}

// ---- 素材與比對 ----

async function rgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, data };
}

/** 從 img 切出一塊（RGBA，不縮放） */
export function crop(img, x, y, w, h) {
  const data = Buffer.alloc(w * h * 4);
  for (let r = 0; r < h; r++) img.data.copy(data, r * w * 4, ((y + r) * img.w + x) * 4, ((y + r) * img.w + x + w) * 4);
  return { w, h, data };
}

/** 讀素材：時間表、圖集頁、白齒的 8 枚印章（2 欄 × 4 列，每格 192×224）、筆刷 */
export async function loadSource(dir = SOURCE) {
  const timeline = JSON.parse(await readFile(path.join(dir, 'timeline.json'), 'utf8'));
  const pages = await Promise.all(timeline.pages.map((p) => rgba(path.join(dir, path.basename(p)))));
  const sheet = await rgba(path.join(dir, 'reverse_crests.webp'));
  const stamps = Array.from({ length: 8 }, (_, i) => crop(sheet, (i % 2) * 192, Math.floor(i / 2) * 224, 192, 224));
  return { timeline, pages, stamps, brush: await rgba(path.join(dir, 'brush_ink.webp')) };
}

/** alpha > 0 的範圍 [左, 上, 右, 下)；全透明是 null */
export function bounds(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      if (!img.data[(y * img.w + x) * 4 + 3]) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

/**
 * 用素材的射程重畫圖集裡的一張束身，和原圖比：預乘 RGBA 的平均絕對誤差（透明處的顏色沒有意義，WebP 也會改它），
 * 以及重畫的不透明範圍和原圖格位的邊界差。diff＝差異 ×8 的圖（原圖格的大小）
 */
export function compareBody(src, name) {
  const region = src.timeline.regions[name];
  const mine = renderBody(src.brush, region.sourceFrame, SOURCE_REACH);
  const page = src.pages[region.page];
  const [px, py, w, h] = region.rect;
  const [ox, oy] = region.offset;
  const diff = Buffer.alloc(w * h * 4);
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = ((py + y) * page.w + px + x) * 4;
      const b = ((oy + y) * mine.w + ox + x) * 4;
      const o = (y * w + x) * 4;
      const pa = page.data[a + 3] / 255, ma = mine.data[b + 3] / 255;
      for (let c = 0; c < 4; c++) {
        const e = c < 3 ? Math.abs(page.data[a + c] * pa - mine.data[b + c] * ma) : Math.abs(page.data[a + 3] - mine.data[b + 3]);
        sum += e;
        diff[o + c] = c < 3 ? Math.min(255, e * 8) : 255;
      }
    }
  }
  const box = bounds(mine);
  const edge = box ? Math.max(Math.abs(box[0] - ox), Math.abs(box[1] - oy), Math.abs(box[2] - ox - w), Math.abs(box[3] - oy - h)) : Infinity;
  return { name, frame: region.sourceFrame, mae: sum / (w * h * 4), edge, diff: { w, h, data: diff } };
}

// ---- 白齒 ----

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const round2 = (x) => Math.round(x * 100) / 100;
const FILL = [227, 241, 255]; // 濾波後落在齒外的像素補上的白

/**
 * 白齒 w（stamp、radius、widthScale）沿半徑彎曲後，在 (dx, dy) 的顏色，寫進 px；dx、dy＝像素中心相對波心。
 * RGB 取最近的印章像素，alpha 用雙線性取樣（0～255，還沒乘上 w.alpha）
 */
function crestPixel(stamp, w, dx, dy, px) {
  const r = w.radius;
  const r0 = 78 * 1.04 * (w.stamp % 2 ? 0.93 : 1);
  const v = dy / r;
  const curve = 0.42 - 0.4 * Math.sqrt(Math.max(0, 1 - v * v)) - 0.11 * v;
  const sx = 80 + (dx - r * curve) / w.widthScale + r0 * curve - 0.5;
  const sy = 112 + v * r0 - 0.5;
  const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
  let a = 0;
  for (let k = 0; k < 4; k++) {
    const x = ix + (k & 1), y = iy + (k >> 1);
    if (x >= 0 && x < 192 && y >= 0 && y < 224) a += (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy) * stamp.data[(y * 192 + x) * 4 + 3];
  }
  const n = (clamp(Math.round(sy), 0, 223) * 192 + clamp(Math.round(sx), 0, 191)) * 4;
  for (let c = 0; c < 3; c++) px[c] = stamp.data[n + 3] ? stamp.data[n + c] : FILL[c];
  px[3] = a;
}

/** 先彎好的白齒（裁掉全透明的邊）；at＝圖的左上角：x 相對波心、y 相對發射點 */
function crestImage(stamp, w) {
  const half = Math.ceil(w.radius * 1.02);
  const full = { w: Math.ceil(108 + 0.62 * w.radius), h: half * 2 };
  full.data = Buffer.alloc(full.w * full.h * 4);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < full.h; y++) {
    for (let x = 0; x < full.w; x++) {
      crestPixel(stamp, w, x + 0.5 - 57, y + 0.5 - half, px);
      const i = (y * full.w + x) * 4;
      full.data[i] = px[0];
      full.data[i + 1] = px[1];
      full.data[i + 2] = px[2];
      full.data[i + 3] = Math.round(px[3]);
    }
  }
  const b = bounds(full);
  return { img: crop(full, b[0], b[1], b[2] - b[0], b[3] - b[1]), at: [b[0] - 57, b[1] - half] };
}

// ---- 烘焙 ----

/**
 * 延長版：束身用 REACH 的射程在同一個時間點重畫，風眼照原樣，白齒先彎好；位置都換成相對發射點。
 * 回傳 frames（名稱 → { img, at }）與 keys（遊戲用的時間表，格式見檔頭）
 */
export function bake(src) {
  const [cx, cy] = EMITTER;
  const frames = {};
  for (const [name, r] of Object.entries(src.timeline.regions)) {
    if (name.startsWith('body_')) {
      const full = renderBody(src.brush, r.sourceFrame, REACH);
      const b = bounds(full);
      frames[name] = { img: crop(full, b[0], b[1], b[2] - b[0], b[3] - b[1]), at: [b[0] - cx, b[1] - cy] };
    } else {
      frames[name] = { img: crop(src.pages[r.page], ...r.rect), at: [r.offset[0] - cx, r.offset[1] - cy] };
    }
  }
  const crestNames = new Map();
  const keys = src.timeline.keys.map((k) => {
    const tip = k.visibleTip ? round2(stretch(k.visibleTip)) : 0;
    const crests = [];
    for (const w of k.waves) {
      const id = `${w.stamp}|${w.radius}|${w.widthScale}`;
      if (!crestNames.has(id)) {
        crestNames.set(id, `crest_${String(crestNames.size).padStart(2, '0')}`);
        frames[crestNames.get(id)] = crestImage(src.stamps[w.stamp], w);
      }
      const frame = crestNames.get(id), s = frames[frame];
      const x = round2(stretch(w.x));
      const left = x + s.at[0];
      const from = clamp(Math.ceil(-left), 0, s.img.w), to = clamp(Math.ceil(tip - left), 0, s.img.w);
      if (from < to) crests.push({ frame, x, alpha: w.alpha, from, to });
    }
    return { start: k.start, hold: k.hold, tip, body: k.body, eye: k.eye, eyeAlpha: k.eyeAlpha, crests };
  });
  return { frames, keys };
}

/** 把 frames 排進幾張 ≤ 4096×4096 的圖集頁：由高到矮依序放，放不下就開新的一頁；每頁用放得下的最小寬度 */
function paginate(frames) {
  const size = (names) => names.map((k) => ({ w: frames[k].img.w, h: frames[k].img.h }));
  const rest = Object.keys(frames).sort((a, b) => frames[b].img.h - frames[a].img.h);
  const pages = [];
  while (rest.length) {
    let n = rest.length;
    while (n > 1 && pack(size(rest.slice(0, n)), PAGE).height > PAGE) n--;
    const names = rest.splice(0, n);
    const sizes = size(names);
    const w = [1024, 2048, PAGE].find((w) => sizes.every((s) => s.w + 4 <= w) && pack(sizes, w).height <= PAGE);
    const { pos, height } = pack(sizes, w);
    pages.push({ w, h: height, names, pos });
  }
  return pages;
}

/** 寫圖集頁與 a_beam.json；回傳頁的清單 */
async function writeOutput(src, { frames, keys }) {
  const pages = [];
  for (const [p, page] of paginate(frames).entries()) {
    const buf = Buffer.alloc(page.w * page.h * 4);
    page.names.forEach((name, i) => {
      const { img } = frames[name], { x, y } = page.pos[i];
      for (let r = 0; r < img.h; r++) img.data.copy(buf, ((y + r) * page.w + x) * 4, r * img.w * 4, (r + 1) * img.w * 4);
      Object.assign(frames[name], { page: p, rect: [x, y, img.w, img.h] });
    });
    const file = `a_beam_${p}.webp`;
    await sharp(buf, { raw: { width: page.w, height: page.h, channels: 4 } })
      .webp({ quality: 90, alphaQuality: 100, smartSubsample: true, effort: 6 })
      .toFile(path.join(OUT, file));
    pages.push({ file, w: page.w, h: page.h });
  }
  // 從這一格起什麼都不畫
  let clearAt = src.timeline.durationTicks;
  for (const k of [...keys].reverse()) {
    if (k.body || k.eye || k.crests.length) break;
    clearAt = k.start;
  }
  const line = (v) => JSON.stringify(v);
  const text = [
    '{',
    `  "diameter": ${DIAMETER},`,
    `  "ticks": ${src.timeline.durationTicks},`,
    `  "clearAt": ${clearAt},`,
    `  "pages": ${line(pages)},`,
    '  "frames": {',
    Object.entries(frames).map(([k, f]) => `    ${line(k)}: ${line({ page: f.page, rect: f.rect, at: f.at })}`).join(',\n'),
    '  },',
    '  "keys": [',
    keys.map((k) => `    ${line(k)}`).join(',\n'),
    '  ]',
    '}',
  ].join('\n');
  JSON.parse(text);
  await writeFile(path.join(OUT, 'a_beam.json'), text + '\n');
  return pages;
}

/** 讀烘焙的輸出：時間表，frames 換成 { img, at }（從圖集頁切出來） */
export async function loadBaked(dir = OUT) {
  const json = JSON.parse(await readFile(path.join(dir, 'a_beam.json'), 'utf8'));
  const pages = await Promise.all(json.pages.map((p) => rgba(path.join(dir, p.file))));
  const frames = Object.fromEntries(Object.entries(json.frames).map(([k, f]) => [k, { img: crop(pages[f.page], ...f.rect), at: f.at }]));
  return { ...json, frames };
}

// ---- 合成（比對圖用）----

/** 第 f 個 tick 的停格 */
export const keyAt = (keys, f) => keys.find((k) => k.start <= f && f < k.start + k.hold);
const blank = (w, h) => ({ w, h, data: Buffer.alloc(w * h * 4) });

/** 一般的 alpha 合成（不預乘）：顏色 c[o..o+2] 以不透明度 a 疊到 canvas 的 (x, y) */
function blendPixel(canvas, x, y, c, o, a) {
  if (a <= 0) return;
  const d = canvas.data, i = (y * canvas.w + x) * 4;
  const da = d[i + 3] / 255, oa = a + da * (1 - a);
  for (let k = 0; k < 3; k++) d[i + k] = Math.round((c[o + k] * a + d[i + k] * da * (1 - a)) / oa);
  d[i + 3] = Math.round(oa * 255);
}

/** img 的第 x0～x1 欄以不透明度 alpha 疊到 canvas，左上角在 (dx, dy)（四捨五入到整數 px） */
function drawImage(canvas, img, dx, dy, alpha = 1, x0 = 0, x1 = img.w) {
  dx = Math.round(dx);
  dy = Math.round(dy);
  for (let y = Math.max(0, -dy); y < Math.min(img.h, canvas.h - dy); y++) {
    for (let x = Math.max(x0, -dx); x < Math.min(x1, canvas.w - dx); x++) {
      const i = (y * img.w + x) * 4;
      blendPixel(canvas, dx + x, dy + y, img.data, i, (img.data[i + 3] / 255) * alpha);
    }
  }
}

/** 素材原本的白齒畫法：直接畫到參考畫布上，裁到發射點與前端之間 */
function drawCrest(canvas, stamp, w, tip) {
  const [cx, cy] = EMITTER;
  const x = cx + w.x, r = w.radius;
  const left = Math.max(cx, Math.floor(x - 57));
  const right = Math.min(canvas.w, Math.ceil(x + 0.62 * r + 51), Math.ceil(cx + tip));
  const top = Math.max(0, Math.floor(cy - r * 1.02)), bottom = Math.min(canvas.h, Math.ceil(cy + r * 1.02));
  const px = [0, 0, 0, 0];
  for (let y = top; y < bottom; y++) {
    for (let xx = left; xx < right; xx++) {
      crestPixel(stamp, w, xx + 0.5 - x, y + 0.5 - cy, px);
      blendPixel(canvas, xx, y, px, 0, Math.round(px[3] * w.alpha) / 255);
    }
  }
}

/** 素材原圖的合成（參考畫布 1584×568） */
export function composeSource(src, key) {
  const canvas = blank(1584, CANVAS_H);
  const { regions } = src.timeline;
  const image = (name) => crop(src.pages[regions[name].page], ...regions[name].rect);
  const eye = key.eye && image(key.eye);
  const [ex, ey] = key.eye ? regions[key.eye].offset : [0, 0];
  const cut = eye ? clamp(EMITTER[0] - ex, 0, eye.w) : 0;
  if (eye) drawImage(canvas, eye, ex, ey, key.eyeAlpha, cut, eye.w);
  if (key.body) drawImage(canvas, image(key.body), ...regions[key.body].offset);
  for (const w of key.waves) drawCrest(canvas, src.stamps[w.stamp], w, key.visibleTip);
  if (eye) drawImage(canvas, eye, ex, ey, key.eyeAlpha, 0, cut);
  return canvas;
}

/** 延長版的合成（參考 px；畫布從參考畫布的左緣起，寬到放得下最遠的前端）：照遊戲的畫法，用烘焙的圖與時間表 */
export function composeBaked(baked, key) {
  const canvas = blank(EMITTER[0] + REACH + 64, CANVAS_H);
  const [cx, cy] = EMITTER;
  const eye = key.eye && baked.frames[key.eye];
  const cut = eye ? clamp(-eye.at[0], 0, eye.img.w) : 0;
  if (eye) drawImage(canvas, eye.img, cx + eye.at[0], cy + eye.at[1], key.eyeAlpha, cut, eye.img.w);
  if (key.body) {
    const b = baked.frames[key.body];
    drawImage(canvas, b.img, cx + b.at[0], cy + b.at[1]);
  }
  for (const c of key.crests) {
    const s = baked.frames[c.frame];
    drawImage(canvas, s.img, cx + c.x + s.at[0], cy + s.at[1], c.alpha, c.from, c.to);
  }
  if (eye) drawImage(canvas, eye.img, cx + eye.at[0], cy + eye.at[1], key.eyeAlpha, 0, cut);
  return canvas;
}

const pad3 = (f) => String(f).padStart(3, '0');
const raw = (img) => ({ input: img.data, raw: { width: img.w, height: img.h, channels: 4 } });

/** 比對圖：上面是素材原圖的合成，下面是延長版；紅線標出這一格的前端 */
async function writePreviews(src, baked) {
  await mkdir(PREVIEW, { recursive: true });
  for (const f of CHECK_FRAMES) {
    const a = composeSource(src, keyAt(src.timeline.keys, f));
    const kb = keyAt(baked.keys, f);
    const b = composeBaked(baked, kb);
    const W = b.w, H = CANVAS_H * 2 + 8, top = CANVAS_H + 8;
    const tipA = EMITTER[0] + (keyAt(src.timeline.keys, f).visibleTip || 0), tipB = EMITTER[0] + kb.tip;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><style>text{font:22px sans-serif;fill:#e8ecf4}</style>
      <text x="12" y="30">f${pad3(f)} source, reach ${SOURCE_REACH}</text><text x="12" y="${top + 30}">f${pad3(f)} baked, reach ${REACH}</text>
      <rect x="${tipA - 1}" y="${CANVAS_H - 40}" width="2" height="40" fill="#ff4d4d"/><rect x="${tipB - 1}" y="${H - 40}" width="2" height="40" fill="#ff4d4d"/></svg>`;
    await sharp({ create: { width: W, height: H, channels: 4, background: '#1d2230' } })
      .composite([{ ...raw(a), left: 0, top: 0 }, { ...raw(b), left: 0, top }, { input: Buffer.from(svg), left: 0, top: 0 }])
      .png()
      .toFile(path.join(PREVIEW, `f${pad3(f)}.png`));
  }
}

const png = (img, file) => sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toFile(file);

/** 每張束身用素材的射程重畫、和原圖比；差異圖寫到 _preview/check/ */
async function check(src) {
  const dir = path.join(PREVIEW, 'check');
  await mkdir(dir, { recursive: true });
  let worst = { mae: 0, edge: 0 };
  for (const name of Object.keys(src.timeline.regions).filter((n) => n.startsWith('body_'))) {
    const r = compareBody(src, name);
    await png(r.diff, path.join(dir, `${name}.png`));
    worst = { mae: Math.max(worst.mae, r.mae), edge: Math.max(worst.edge, r.edge) };
    console.log(`${name.padEnd(13)} f${pad3(r.frame)}  誤差 ${r.mae.toFixed(3)}  邊界差 ${r.edge}`);
  }
  return worst;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const src = await loadSource();
  const worst = await check(src);
  const compared = `和原圖比對的最大誤差 ${worst.mae.toFixed(3)}、邊界差 ${worst.edge}`;
  if (worst.mae > MAX_MAE || worst.edge > MAX_EDGE) {
    console.log(`束身重畫和原圖對不上（${compared}，門檻 ${MAX_MAE}、${MAX_EDGE}），沒有輸出；差異圖在 art/a_beam/_preview/check/`);
    process.exit(1);
  }
  const result = bake(src);
  const pages = await writeOutput(src, result);
  await writePreviews(src, await loadBaked());
  const count = (prefix) => Object.keys(result.frames).filter((k) => k.startsWith(prefix)).length;
  let bytes = 0;
  for (const p of pages) bytes += (await stat(path.join(OUT, p.file))).size;
  const sizes = pages.map((p) => `${p.w}×${p.h}`).join('、');
  console.log(
    `長條劍氣：束身 ${count('body_')}、風眼 ${count('eye_')}、白齒 ${count('crest_')} → ${pages.length} 頁（${sizes}），共 ${(bytes / 1048576).toFixed(2)} MB；${compared}`,
  );
}
