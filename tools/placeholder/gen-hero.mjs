#!/usr/bin/env node
/**
 * 佔位圖產生器（主角與雜兵）
 *
 * 用程式畫出 Q 版人類劍士的動作、特效、立繪、cut-in 與地圖圖示，以及雜兵的動作，手繪圖還沒畫好之前，遊戲照樣能開發與測試。
 * 手繪圖以「同路徑、同檔名」的 2x PNG 放進 art/export/，美術管線就會逐張改用手繪。
 *
 * 用法：
 *   npm run art:placeholder [-- --sheet]
 *   node tools/placeholder/gen-hero.mjs [輸出資料夾，預設 art/placeholder] [--sheet]
 *     --sheet  另外輸出 _preview/sheet_hero.png（每個動作一列，含 hurtbox／判定框）與 _preview/overview.png
 *
 * 規則：
 * - 主角動作畫布 1x 768×512、腳底 pivot (384, 492)；輸出 2x（1536×1024）。只畫面向右。
 * - 雜兵 A 小兵（enemies/grunt/）畫布 1x 256×256、腳底 pivot (128, 236)，同樣黑描邊平塗、只畫面向右。
 * - grounded 的格自動貼地：最下緣不透明像素（alpha ≥ 128）剛好碰到地平線。
 * - 每個資料夾一份 meta.json；hold＝這張停幾格（12 fps），phase＝startup／active／recovery。
 * - 輸出是產生物，不要手改；要改姿勢就改下面的 ACTIONS 再重跑。
 * - 只會清空帶有 .generated 標記的資料夾；路徑含 export 一律拒絕（那是手繪圖的資料夾）。
 * - 底線開頭的檔案或資料夾（例如 _preview/）是預覽用，管線應略過。
 */
import sharp from 'sharp';
import { mkdir, writeFile, rm, access, readFile } from 'node:fs/promises';
import path from 'node:path';

const argv = process.argv.slice(2);
const OUT = path.resolve(argv.find((a) => !a.startsWith('--')) ?? 'art/placeholder');
const WANT_SHEET = argv.includes('--sheet');
if (OUT.split(path.sep).includes('export')) {
  console.error(`拒絕輸出到 ${OUT}：art/export/ 是手繪圖的資料夾`);
  process.exit(1);
}

// ---------------- 規格常數（1x 座標，輸出時 ×SCALE） ----------------
const SCALE = 2;
const FPS = 12;
const HERO = { w: 768, h: 512, px: 384, py: 492 };
const OUTLINE = 3;
const ALPHA = 128;
const COL = {
  line: '#1b1b1b', body: '#ffffff', eye: '#86e3d6', dark: '#4a2626',
  blade: '#d7dce1', ridge: '#9aa4ad', guard: '#8b6b4e', guardDark: '#5b4331',
  gem: '#d12e2e', gemHi: '#ff9e9e', grip: '#6b4f3a',
  fx: '#f2feff', fxLine: '#6fd3e6', glow: '#bff1fa',
};

// ---------------- 幾何 ----------------
const rad = (d) => (d * Math.PI) / 180;
/** 角度慣例：0＝朝下、90＝朝前（面向方向）、180＝朝上、-90＝朝後 */
const dir = (a) => [Math.sin(rad(a)), Math.cos(rad(a))];
const add = (p, v, k = 1) => [p[0] + v[0] * k, p[1] + v[1] * k];
const perp = (v) => [-v[1], v[0]];
/** 繞 c 旋轉 a 度；正值＝畫面上順時針（上半身往前傾） */
const rot = (p, c, a) => {
  const s = Math.sin(rad(a)), k = Math.cos(rad(a));
  const x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * k - y * s, c[1] + x * s + y * k];
};
const n = (v) => Math.round(v * 100) / 100;
const P = (p) => `${n(p[0])},${n(p[1])}`;
const poly = (pts, close = false) => 'M ' + pts.map(P).join(' L ') + (close ? ' Z' : '');

// ---------------- 形狀：同一組先畫黑色外擴、再填白，合成一個沒有內部接縫的剪影 ----------------
const circle = (c, r) => ({ t: 'circle', c, r });
const shape = (d) => ({ t: 'path', d });
const ellipse = (c, rx, ry, deg = 0) => ({ t: 'ellipse', c, rx, ry, deg });
const cap = (a, b, r) => ({ t: 'cap', a, b, r });

function shapeSVG(s, grow, color) {
  if (s.t === 'path')
    return grow
      ? `<path d="${s.d}" fill="${color}" stroke="${color}" stroke-width="${n(2 * grow)}" stroke-linejoin="round"/>`
      : `<path d="${s.d}" fill="${color}"/>`;
  if (s.t === 'circle') return `<circle cx="${n(s.c[0])}" cy="${n(s.c[1])}" r="${n(s.r + grow)}" fill="${color}"/>`;
  if (s.t === 'ellipse')
    return `<ellipse cx="${n(s.c[0])}" cy="${n(s.c[1])}" rx="${n(s.rx + grow)}" ry="${n(s.ry + grow)}" transform="rotate(${n(s.deg)} ${P(s.c)})" fill="${color}"/>`;
  return `<line x1="${n(s.a[0])}" y1="${n(s.a[1])}" x2="${n(s.b[0])}" y2="${n(s.b[1])}" stroke="${color}" stroke-width="${n(2 * (s.r + grow))}" stroke-linecap="round"/>`;
}
const group = (shapes, ow = OUTLINE, fill = COL.body) =>
  shapes.map((s) => shapeSVG(s, ow, COL.line)).join('') + shapes.map((s) => shapeSVG(s, 0, fill)).join('');

// ---------------- 劍：hand＝握把中心，angle＝劍尖方向，k＝縮放 ----------------
function swordSVG(hand, angle, k = 1) {
  const u = dir(angle), v = perp(u);
  const Q = (a, b = 0) => add(add(hand, u, a * k), v, b * k);
  const w = (x) => n(x * k);
  const seg = (a, b, width, color, lc = 'round') =>
    `<line x1="${n(Q(a)[0])}" y1="${n(Q(a)[1])}" x2="${n(Q(b)[0])}" y2="${n(Q(b)[1])}" stroke="${color}" stroke-width="${w(width)}" stroke-linecap="${lc}"/>`;
  const dot = (a, b, r, fill, stroke = 'none', sw = 0) =>
    `<circle cx="${n(Q(a, b)[0])}" cy="${n(Q(a, b)[1])}" r="${w(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${w(sw)}"/>`;
  return (
    seg(-12, 15, 10, COL.line) + seg(-12, 15, 5.5, COL.grip) +
    dot(-16, 0, 5, COL.guard, COL.line, 2) +
    `<path d="${poly([Q(25, 6.5), Q(123, 6.5), Q(140, 0), Q(123, -6.5), Q(25, -6.5)], true)}" fill="${COL.blade}" stroke="${COL.line}" stroke-width="${w(2.4)}" stroke-linejoin="round"/>` +
    seg(29, 120, 1.8, COL.ridge, 'butt') +
    `<path d="${poly([Q(17, -22), Q(25, -22), Q(23.5, -15), Q(23.5, 15), Q(25, 22), Q(17, 22), Q(18.5, 15), Q(18.5, -15)], true)}" fill="${COL.guard}" stroke="${COL.line}" stroke-width="${w(2)}" stroke-linejoin="round"/>` +
    dot(21, 0, 6, COL.guardDark, COL.line, 1.5) + dot(21, 0, 3.8, COL.gem) + dot(22.2, -1.3, 1.2, COL.gemHi)
  );
}

// ---------------- 斬擊軌跡（fx 圖層）：從 from 掃到 to，尾端細、前端粗 ----------------
function smearSVG(center, from, to, r1 = 176, width = 44) {
  const N = 32, outer = [], inner = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = from + (to - from) * t;
    const wd = Math.max(0.6, width * Math.pow(Math.sin((Math.PI / 2) * t), 1.6));
    outer.push(add(center, dir(a), r1));
    inner.push(add(center, dir(a), r1 - wd));
  }
  const d = poly(outer) + ' L ' + inner.reverse().map(P).join(' L ') + ' Z';
  return `<path d="${d}" fill="${COL.fx}" fill-opacity="0.92" stroke="${COL.fxLine}" stroke-width="2.5" stroke-linejoin="round"/>`;
}

// ---------------- 臉 ----------------
/** slant：生氣眼皮往哪邊下斜（+1＝往 +x）；flip：hurt 的 > < 方向 */
function eyeSVG(kind, c, w, h, k = 1, slant = 1, flip = 1) {
  const [x, y] = c;
  const sw = (v) => n(v * k);
  const stroke = (d, width = 2.4) =>
    `<path d="${d}" fill="none" stroke="${COL.line}" stroke-width="${sw(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const box = (top, bottom) =>
    `<rect x="${n(x - w / 2)}" y="${n(top)}" width="${n(w)}" height="${n(bottom - top)}" rx="${n(Math.min(w / 2.2, 4 * k))}" fill="${COL.eye}" stroke="${COL.line}" stroke-width="${sw(1.6)}"/>`;
  const o = 2 * k;
  switch (kind) {
    case 'open':
      return box(y - h / 2, y + h / 2) + stroke(poly([[x - w / 2 - o, y - h / 2], [x + w / 2 + o, y - h / 2]]), 2.6);
    case 'half':
      return box(y - h / 6, y + h / 2) + stroke(poly([[x - w / 2 - o, y - h / 6], [x + w / 2 + o, y - h / 6]]), 2.6);
    case 'angry': {
      const d = 6 * k * slant;
      return box(y - h / 2 + Math.abs(d) * 0.7, y + h / 2) +
        stroke(poly([[x - w / 2 - o, y - h / 2 - d / 2], [x + w / 2 + o, y - h / 2 + d / 2]]), 2.8);
    }
    case 'wide':
      return `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(w / 2 + k)}" ry="${n(h / 2 + 2 * k)}" fill="${COL.eye}" stroke="${COL.line}" stroke-width="${sw(1.6)}"/>` +
        `<circle cx="${n(x - w / 6)}" cy="${n(y - h / 5)}" r="${n(w / 6)}" fill="#ffffff"/>`;
    case 'closed':
      return stroke(`M ${P([x - w / 2 - k, y])} Q ${P([x, y + 5 * k])} ${P([x + w / 2 + k, y])}`);
    case 'happy':
      return stroke(`M ${P([x - w / 2 - k, y + 3 * k])} Q ${P([x, y - 7 * k])} ${P([x + w / 2 + k, y + 3 * k])}`);
    case 'hurt':
      return stroke(poly([[x - (w / 2) * flip, y - 5 * k], [x + (w / 2) * flip, y], [x - (w / 2) * flip, y + 5 * k]]));
    case 'ko':
      return stroke(poly([[x - 4 * k, y - 4 * k], [x + 4 * k, y + 4 * k]])) + stroke(poly([[x - 4 * k, y + 4 * k], [x + 4 * k, y - 4 * k]]));
  }
  return '';
}

function mouthSVG(kind, c, k = 1) {
  const [x, y] = c;
  const s = (v) => n(v * k);
  const line = (d) => `<path d="${d}" fill="none" stroke="${COL.line}" stroke-width="${s(2.2)}" stroke-linecap="round"/>`;
  switch (kind) {
    case 'smile': return line(`M ${P([x - 5 * k, y])} Q ${P([x, y + 4 * k])} ${P([x + 5 * k, y])}`);
    case 'frown': return line(`M ${P([x - 5 * k, y + 3 * k])} Q ${P([x, y - 2 * k])} ${P([x + 5 * k, y + 3 * k])}`);
    case 'flat': return line(`M ${P([x - 4 * k, y + k])} L ${P([x + 4 * k, y + k])}`);
    case 'open':
      return `<path d="M ${P([x - 5 * k, y])} L ${P([x + 5 * k, y])} Q ${P([x + 5 * k, y + 7 * k])} ${P([x, y + 7 * k])} Q ${P([x - 5 * k, y + 7 * k])} ${P([x - 5 * k, y])} Z" fill="${COL.dark}" stroke="${COL.line}" stroke-width="${s(1.6)}" stroke-linejoin="round"/>`;
    case 'o':
      return `<ellipse cx="${n(x)}" cy="${n(y + 2 * k)}" rx="${s(3.2)}" ry="${s(4)}" fill="${COL.dark}" stroke="${COL.line}" stroke-width="${s(1.6)}"/>`;
  }
  return '';
}

function ahogeSVG(top, k = 1) {
  const b = [top[0] - 2 * k, top[1] + 4 * k];
  return `<path d="M ${P(b)} C ${P([b[0] - 4 * k, b[1] - 20 * k])} ${P([b[0] + 18 * k, b[1] - 28 * k])} ${P([b[0] + 15 * k, b[1] - 13 * k])}" fill="none" stroke="${COL.line}" stroke-width="${n(2.6 * k)}" stroke-linecap="round"/>`;
}

// ---------------- 主角（側面、面向右；座標原點＝腳底 pivot，+x 前方、+y 向下） ----------------
const DEF = {
  hip: [0, -50],
  torso: { c: [0, -92], rx: 34, ry: 52 },
  head: { c: [6, -176], r: 46 },
  shF: [3, -128], shB: [-6, -126],
  arm: { len: 42, r: 13 },
  hipF: [7, -50], hipB: [-5, -50],
  leg: { len: 31, r: 16 },
  spin: [0, -110],
};
const BASE = {
  lean: 0, squash: 1, spin: 0, fall: 0, ox: 0, oy: 0, headTilt: 0, headY: 0,
  armF: 20, armB: -12, legF: 4, legB: -4,
  sword: 62, swordOn: true, swordBehind: false, armBack: false,
  eyes: 'open', mouth: 'smile', smear: null, grounded: true,
};

function heroParts(pose) {
  const p = { ...BASE, ...pose };
  const up = (q) => rot(q, DEF.hip, p.lean);
  const headC = up(add(DEF.head.c, [0, p.headY]));
  const torsoC = up(DEF.torso.c);
  const shF = up(DEF.shF), shB = up(DEF.shB);
  const handF = add(shF, dir(p.armF), DEF.arm.len);
  const handB = add(shB, dir(p.armB), DEF.arm.len);
  const footF = add(DEF.hipF, dir(p.legF), DEF.leg.len);
  const footB = add(DEF.hipB, dir(p.legB), DEF.leg.len);
  const [hx, hy] = headC;

  const face =
    `<g transform="rotate(${n(p.headTilt)} ${P(headC)})">` +
    ahogeSVG([hx, hy - DEF.head.r]) +
    eyeSVG(p.eyes, [hx + 8, hy - 4], 7, 18, 1, 1, 1) +
    eyeSVG(p.eyes, [hx + 26, hy - 4], 10, 18, 1, 1, -1) +
    mouthSVG(p.mouth, [hx + 27, hy + 19]) +
    '</g>';
  const sword = p.swordOn ? swordSVG(handF, p.sword) : '';
  const backLimbs = group([cap(shB, handB, DEF.arm.r)]) + group([cap(DEF.hipB, footB, DEF.leg.r)]);
  const core = group([
    ellipse(torsoC, DEF.torso.rx, DEF.torso.ry, p.lean),
    circle(headC, DEF.head.r),
    cap(DEF.hipF, footF, DEF.leg.r),
  ]);
  const frontArm = group([cap(shF, handF, DEF.arm.r)]);
  // armBack：手舉過頭時把前手（和劍）畫在頭與身體後面，避免擋住臉
  const body = p.armBack
    ? backLimbs + sword + frontArm + core + face
    : (p.swordBehind ? sword : '') + backLimbs + core + face + (p.swordBehind ? '' : sword) + frontArm;
  const bodyNoSword = p.armBack ? backLimbs + frontArm + core + face : backLimbs + core + face + frontArm;
  return {
    p, body, bodyNoSword,
    fx: p.smear ? smearSVG(shF, ...p.smear) : null,
  };
}

function heroTransform(p, oy) {
  const sy = p.squash, sx = 1 + (1 - p.squash) * 0.6;
  return `translate(${n(HERO.px + p.ox)} ${n(HERO.py + oy)}) rotate(${n(p.fall)}) rotate(${n(p.spin)} ${P(DEF.spin)}) scale(${n(sx)} ${n(sy)})`;
}
const svgDoc = (w, h, inner, scale = SCALE) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;
const heroDoc = (inner, p, oy) => svgDoc(HERO.w, HERO.h, `<g transform="${heroTransform(p, oy)}">${inner}</g>`);
const toPng = (svg) => sharp(Buffer.from(svg)).png().toBuffer();

async function lowestOpaqueRow(svg) {
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width * channels;
    for (let x = 0; x < width; x++) if (data[row + x * channels + 3] >= ALPHA) return y;
  }
  return -1;
}
const GROUND_ROW = HERO.py * SCALE - 1; // 2x 時地平線正上方那一列

async function renderHeroFrame(pose, label) {
  const { p, body, bodyNoSword, fx } = heroParts(pose);
  let oy = p.oy;
  if (p.grounded) {
    for (let i = 0; i < 5; i++) {
      const low = await lowestOpaqueRow(heroDoc(bodyNoSword, p, oy));
      if (low < 0 || low === GROUND_ROW) break;
      oy += (GROUND_ROW - low) / SCALE;
    }
  }
  const doc = heroDoc(body, p, oy);
  if (p.grounded) {
    const low = await lowestOpaqueRow(doc);
    if (low !== GROUND_ROW) console.warn(`⚠ ${label}：最下緣在第 ${low} 列（應為 ${GROUND_ROW}）`);
  }
  return { p, oy, png: await toPng(doc), fxPng: fx ? await toPng(heroDoc(fx, p, oy)) : null };
}

// ---------------- 動作資料：改姿勢就改這裡 ----------------
const A = (frames, opts = {}) => ({ loop: false, ...opts, frames });
const F = (hold, pose = {}, extra = {}) => ({ hold, pose, ...extra });
const ATK = { eyes: 'angry', mouth: 'flat' };
const S = 'startup', ACT = 'active', REC = 'recovery';

const ACTIONS = {
  idle: A([
    F(4, {}),
    F(4, { squash: 0.985, armF: 22, armB: -10, sword: 63, headY: 1 }),
    F(4, { squash: 0.975, armF: 24, armB: -8, sword: 64, headY: 2 }),
    F(4, { squash: 0.985, armF: 22, armB: -10, sword: 63, headY: 1 }),
  ], { loop: true }),
  doze_in: A([
    F(3, { eyes: 'half', headTilt: 8, squash: 0.985, armF: 14, sword: 58 }),
    F(3, { eyes: 'closed', headTilt: 16, squash: 0.97, armF: 8, sword: 56, lean: 4 }),
    F(4, { eyes: 'closed', mouth: 'o', headTilt: 22, squash: 0.96, armF: 4, sword: 55, lean: 6 }),
  ]),
  doze: A([
    F(8, { eyes: 'closed', mouth: 'o', headTilt: 22, squash: 0.96, armF: 4, sword: 55, lean: 6 }),
    F(8, { eyes: 'closed', mouth: 'o', headTilt: 25, squash: 0.95, armF: 3, sword: 56, lean: 7, headY: 2 }),
  ], { loop: true }),
  wake: A([
    F(1, { eyes: 'wide', mouth: 'o', squash: 1.06, armF: 45, armB: -35, sword: 85, headTilt: -6 }),
    F(1, {}),
  ]),
  walk: A(
    [25, 12, -10, -25, -12, 10].map((lf, i) =>
      F([5, 5, 3][i % 3], { lean: 4, legF: lf, legB: -lf, armB: lf * 0.8 - 4, armF: 20 + (i % 3) * 2, sword: 62 + (i % 3) })),
    // 和跑步一樣 1 格＝1 tick，一圈 26 tick：腳往後掃的距離約 150 px、會走 173 px，稍微打滑，換來腳步不那麼急
    { loop: true, fps: 60 },
  ),
  run: A(
    [40, 18, 2, -22, -42, -18, -2, 22].map((lf, i) =>
      F([6, 2, 5, 4][i % 4], { lean: 14, legF: lf, legB: -lf, armB: lf, armF: -25, sword: -58, headY: i % 4 === 0 ? 1 : 0 })),
    // 1 格＝1 tick：每張停多久照踩著地的腳往後掃的距離算，掃的速度才和跑速一樣
    { loop: true, fps: 60 },
  ),
  jump: A([
    F(1, { squash: 0.86, lean: 6, legF: 12, legB: -12, armF: 10, armB: -35, sword: 57 }, { role: 'takeoff' }),
    F(1, { squash: 1.08, legF: -10, legB: -28, armF: 70, armB: 130, sword: 105, grounded: false }, { role: 'rise' }),
    F(1, { legF: 35, legB: -15, armF: 80, armB: 150, sword: 115, grounded: false }, { role: 'apex' }),
    F(1, { armBack: true, squash: 1.04, legF: 8, legB: -2, armF: 125, armB: 160, sword: 140, mouth: 'o', grounded: false }, { role: 'fall' }),
    F(1, { squash: 0.86, lean: 8, legF: 16, legB: -16, armF: 22, armB: -22, sword: 60 }, { role: 'land' }),
  ], { select: 'by-velocity' }),
  double_jump: A(
    [0, 120, 240].map((s) =>
      F(1, { spin: s, oy: -90, legF: 60, legB: 40, armF: 95, armB: 120, sword: 100, squash: 0.95, grounded: false })),
  ),
  // 1 格＝1 tick：判定的第一張短、劍光那張長，劍光早一點出來
  x1: A([
    F(5, { armBack: true, ...ATK, armF: 135, armB: -30, sword: 165, lean: -4 }, { phase: S }),
    F(3, { ...ATK, armF: 100, armB: -40, sword: 100, lean: 6, smear: [170, 100] }, { phase: ACT }),
    F(7, { ...ATK, armF: 60, armB: -40, sword: 48, lean: 10, smear: [135, 48] }, { phase: ACT }),
    F(10, { ...ATK, armF: 40, armB: -25, sword: 52, lean: 6 }, { phase: REC }),
  ], { fps: 60 }),
  x2: A([
    F(5, { ...ATK, squash: 0.95, armF: 20, armB: -30, sword: 57, lean: 4 }, { phase: S }),
    F(3, { ...ATK, armF: 100, armB: -40, sword: 110, smear: [57, 110] }, { phase: ACT }),
    F(7, { armBack: true, ...ATK, armF: 150, armB: -30, sword: 168, lean: -4, smear: [80, 168] }, { phase: ACT }),
    F(10, { armBack: true, ...ATK, armF: 130, armB: -20, sword: 145, lean: -2 }, { phase: REC }),
  ], { fps: 60 }),
  // 1 格＝1 tick：舉劍還是預備，判定從劍揮下去那張開始
  x3: A([
    F(5, { armBack: true, ...ATK, armF: 175, armB: -50, sword: 205, lean: -8, squash: 0.96, swordBehind: true }, { phase: S }),
    F(5, { ...ATK, armF: 120, armB: -60, sword: 120, lean: 14, smear: [215, 120, 182, 54] }, { phase: S }),
    F(10, { ...ATK, armF: 90, armB: -60, sword: 85, lean: 18, legF: 22, legB: -22, smear: [160, 85, 182, 54] }, { phase: ACT }),
    F(10, { ...ATK, armF: 80, armB: -50, sword: 75, lean: 16, legF: 22, legB: -22 }, { phase: REC }),
    F(10, { ...ATK, armF: 50, armB: -30, sword: 60, lean: 8, legF: 12, legB: -12 }, { phase: REC }),
  ], { fps: 60 }),
  c_dash: A([
    F(1, { ...ATK, squash: 0.92, lean: -10, armF: -40, armB: 40, sword: -80, swordBehind: true, legF: 20, legB: -20 }, { phase: S }),
    F(4, { ...ATK, lean: 28, armF: 90, armB: -70, sword: 90, legF: -25, legB: -55, grounded: false }, { phase: ACT }),
    F(2, { ...ATK, lean: 10, armF: 60, armB: -30, sword: 70, legF: 20, legB: -20, squash: 0.95 }, { phase: REC }),
  ]),
  a_slash: A([
    F(1, { armBack: true, ...ATK, armF: 170, armB: -20, sword: 180, squash: 1.04 }, { phase: S }),
    F(1, { armBack: true, ...ATK, armF: 200, armB: -10, sword: 222, lean: -10, squash: 0.96, swordBehind: true }, { phase: S }),
    F(1, { ...ATK, armF: 120, armB: -60, sword: 110, lean: 12, legF: 18, legB: -18, smear: [228, 110, 186, 62] }, { phase: ACT }),
    F(1, { ...ATK, armF: 75, armB: -60, sword: 62, lean: 20, legF: 24, legB: -24, smear: [170, 62, 186, 62] }, { phase: ACT }),
    F(2, { ...ATK, armF: 65, armB: -50, sword: 58, lean: 18, legF: 24, legB: -24, squash: 0.96 }, { phase: REC }),
  ]),
  // 擲劍：出手那一格（release）劍已經離手，遊戲在這一格開始時放出飛劍
  s_throw: A([
    F(2, { armBack: true, ...ATK, armF: 200, armB: -20, sword: 225, lean: -8, swordBehind: true }),
    F(1, { ...ATK, armF: 100, armB: -60, swordOn: false, lean: 12 }, { role: 'release' }),
    F(2, { ...ATK, armF: 30, armB: -20, swordOn: false, lean: 4 }),
  ]),
  s_control: A([
    F(2, { ...ATK, mouth: 'smile', armF: 100, armB: 112, swordOn: false, lean: 4 }),
    F(2, { ...ATK, mouth: 'smile', armF: 106, armB: 118, swordOn: false, lean: 4, headY: 1 }),
    F(2, { ...ATK, mouth: 'smile', armF: 103, armB: 115, swordOn: false, lean: 4, headY: 2 }),
  ], { loop: true }),
  // 接劍：舉手後停在第 2 格等劍，飛劍回到手上才換成高舉的手握著劍的那一格（catch）
  s_catch: A([
    F(1, { eyes: 'closed', mouth: 'smile', armF: 20, armB: -12, swordOn: false }),
    F(1, { armBack: true, eyes: 'closed', mouth: 'smile', armF: 165, armB: -12, swordOn: false }),
    F(2, { armBack: true, eyes: 'closed', mouth: 'smile', armF: 165, armB: -12, sword: 108 }, { role: 'catch' }),
  ]),
  d_slash: A([
    F(1, { ...ATK, squash: 0.9, armF: 12, armB: -30, sword: 62, lean: 6 }, { phase: S }),
    F(1, { ...ATK, armF: 95, armB: -40, sword: 105, smear: [62, 105, 196, 58] }, { phase: ACT }),
    F(1, { armBack: true, ...ATK, squash: 1.04, armF: 182, armB: -20, sword: 205, lean: -4, smear: [75, 205, 196, 58] }, { phase: ACT }),
    F(2, { armBack: true, ...ATK, squash: 1.02, armF: 165, armB: -15, sword: 180, lean: -2 }, { phase: REC }),
  ]),
  hurt: A([
    F(2, { armBack: true, eyes: 'hurt', mouth: 'open', lean: -16, armF: 150, armB: 170, sword: 160, squash: 1.02, ox: -6 }),
    F(2, { eyes: 'hurt', mouth: 'open', lean: -8, armF: 105, armB: 140, sword: 118, squash: 0.98, ox: -3 }),
  ]),
  death: A([
    F(2, { armBack: true, eyes: 'hurt', mouth: 'open', lean: -18, armF: 150, armB: 165, sword: 165, ox: -6 }),
    F(2, { eyes: 'closed', mouth: 'o', squash: 0.85, lean: 16, headTilt: 15, armF: 10, armB: -10, sword: 62 }),
    F(2, { eyes: 'ko', mouth: 'o', fall: -50, armF: 120, armB: 150, sword: 140, legF: 20, legB: 10 }),
    F(6, { eyes: 'ko', mouth: 'o', fall: -90, armF: 150, armB: 170, sword: 160, legF: 10, legB: 0 }),
  ]),
};
// 滑行中出的 X1：時間照 x1，只有腿跨開
ACTIONS.run_x1 = { ...ACTIONS.x1, frames: ACTIONS.x1.frames.map((f) => ({ ...f, pose: { ...f.pose, legF: 28, legB: -28, smear: null } })) };

// ---------------- 雜兵 A 小兵（側面、面向右；座標原點＝腳底 pivot，+x 前方、+y 向下） ----------------
const GRUNT = { w: 256, h: 256, px: 128, py: 236 };
const GRUNT_COL = { body: '#e9915f', belly: '#f7c9a4', horn: '#fff1d6' };

/** lean＝身體前後傾（度，負＝往後仰）；squash＝上下壓扁；feet＝兩腳前後位移；eyes＝open／hurt／dead */
function gruntSVG({ lean = 0, squash = 1, feet = [0, 0], eyes = 'open' }) {
  const h = 58 * squash, by = -12 - h;
  const body = [
    ellipse([-24 + feet[0], -10], 20, 10),
    ellipse([24 + feet[1], -10], 20, 10),
    ellipse([0, by], 66, h),
  ];
  const horn = [shape(poly([[-16, by - h + 8], [-2, by - h - 26], [12, by - h + 6]], true))];
  const ex = 30, ey = by - h * 0.25, k = squash;
  const mouth = strokeSVG(poly([[ex + 2, by + h * 0.25], [ex + 22, by + h * 0.25]]));
  const belly = `<ellipse cx="14" cy="${n(by + h * 0.35)}" rx="34" ry="${n(h * 0.45)}" fill="${GRUNT_COL.belly}"/>`;
  return {
    lean,
    inner: group(horn, OUTLINE, GRUNT_COL.horn) + group(body, OUTLINE, GRUNT_COL.body) + belly + enemyFace(eyes, ex, ey, k) + mouth,
  };
}

const strokeSVG = (d) => `<path d="${d}" fill="none" stroke="${COL.line}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;

/** 雜兵的一對眼睛：ex、ey＝後面那隻眼睛的中心，前面那隻在 ex＋24；eyes＝open／hurt／dead；k＝上下壓扁 */
function enemyFace(eyes, ex, ey, k = 1) {
  if (eyes === 'open')
    return [ex, ex + 24].map((x) =>
      `<ellipse cx="${x}" cy="${n(ey)}" rx="8" ry="${n(11 * k)}" fill="#ffffff" stroke="${COL.line}" stroke-width="3"/>` +
      `<circle cx="${x + 3}" cy="${n(ey + 2 * k)}" r="4.5" fill="${COL.line}"/>`).join('') +
      strokeSVG(poly([[ex - 9, ey - 16 * k], [ex + 8, ey - 11 * k]])) + strokeSVG(poly([[ex + 16, ey - 11 * k], [ex + 33, ey - 16 * k]]));
  if (eyes === 'hurt')
    return strokeSVG(poly([[ex - 7, ey - 8], [ex + 5, ey], [ex - 7, ey + 8]])) + strokeSVG(poly([[ex + 31, ey - 8], [ex + 19, ey], [ex + 31, ey + 8]]));
  return [ex, ex + 24].map((x) => strokeSVG(`M ${x - 6},${n(ey - 6 * k)} L ${x + 6},${n(ey + 6 * k)} M ${x + 6},${n(ey - 6 * k)} L ${x - 6},${n(ey + 6 * k)}`)).join('');
}

/** 腳底 pivot 在 (C.px, C.py) 的畫布；lean 以腳底上方 10 px 為軸 */
const pivotDoc = (C, { lean = 0, inner }, oy) =>
  svgDoc(C.w, C.h, `<g transform="translate(${C.px} ${n(C.py + oy)}) rotate(${n(lean)} 0 -10)">${inner}</g>`);

/** 雜兵與道具貼地：和主角一樣，最下緣不透明像素剛好碰到地平線 */
async function renderGrounded(C, g, label) {
  const groundRow = C.py * SCALE - 1;
  let oy = 0;
  for (let i = 0; i < 5; i++) {
    const low = await lowestOpaqueRow(pivotDoc(C, g, oy));
    if (low < 0 || low === groundRow) break;
    oy += (groundRow - low) / SCALE;
  }
  const doc = pivotDoc(C, g, oy);
  const low = await lowestOpaqueRow(doc);
  if (low !== groundRow) console.warn(`⚠ ${label}：最下緣在第 ${low} 列（應為 ${groundRow}）`);
  return toPng(doc);
}

const GRUNT_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.95 })], { loop: true }),
  move: A([F(2, { feet: [8, -8], lean: 4 }), F(2, { squash: 0.96 }), F(2, { feet: [-8, 8], lean: 4 }), F(2, { squash: 0.96 })], { loop: true }),
  hurt: A([F(2, { lean: -14, eyes: 'hurt' }), F(2, { lean: -7, eyes: 'hurt' })]),
  death: A([F(2, { lean: -14, eyes: 'hurt' }), F(2, { squash: 0.7, eyes: 'dead' }), F(4, { squash: 0.4, eyes: 'dead' })]),
};

// ---------------- 雜兵 B 砲手：不動，身體前方一支砲管；砲口在腳底前方約 90、上方 110 ----------------
const GUNNER = { w: 256, h: 256, px: 128, py: 236 };
const GUNNER_COL = { body: '#8fb3d9', belly: '#dce8f5', barrel: '#5d6570', flash: '#ffd84d' };

/** recoil＝砲管往後縮；flash＝砲口火光；charge＝砲口發亮（預備） */
function gunnerSVG({ lean = 0, squash = 1, recoil = 0, flash = false, charge = false, eyes = 'open' }) {
  const h = 52 * squash, by = -14 - h;
  const body = [ellipse([-26, -10], 22, 11), ellipse([26, -10], 22, 11), ellipse([-8, by], 62, h)];
  const muzzle = [92 - recoil, -110];
  const barrel = [cap([16 - recoil, -110], muzzle, 16), ellipse(muzzle, 8, 20)];
  const glow = charge ? `<circle cx="${n(muzzle[0])}" cy="${muzzle[1]}" r="10" fill="${GUNNER_COL.flash}"/>` : '';
  const fire = flash
    ? `<path d="${poly([[100, -126], [110, -114], [122, -110], [110, -106], [100, -94], [104, -110]], true)}" fill="${GUNNER_COL.flash}" stroke="${COL.line}" stroke-width="3" stroke-linejoin="round"/>`
    : '';
  const belly = `<ellipse cx="2" cy="${n(by + h * 0.35)}" rx="32" ry="${n(h * 0.42)}" fill="${GUNNER_COL.belly}"/>`;
  return {
    lean,
    inner: group(body, OUTLINE, GUNNER_COL.body) + belly + enemyFace(eyes, -6, by - h * 0.15, squash) + group(barrel, OUTLINE, GUNNER_COL.barrel) + glow + fire,
  };
}

// 射擊：預備（砲口發亮）→ 發射格（火光，這一格生成彈丸）→ 收招（後座力）
const GUNNER_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.96 })], { loop: true }),
  attack: A([
    F(2, { charge: true, lean: -3 }, { phase: S }), F(2, { charge: true, lean: -5 }, { phase: S }),
    F(1, { flash: true, recoil: 4 }, { phase: ACT }),
    F(2, { recoil: 12, lean: -6 }, { phase: REC }), F(2, { recoil: 4 }, { phase: REC }),
  ]),
  hurt: A([F(2, { lean: -14, eyes: 'hurt' }), F(2, { lean: -7, eyes: 'hurt' })]),
  death: A([F(2, { lean: -14, eyes: 'hurt' }), F(2, { squash: 0.7, eyes: 'dead' }), F(4, { squash: 0.4, eyes: 'dead' })]),
};

/** 彈丸：深色的球，亮點轉一圈；pivot 在中心 */
function bulletSVG(k) {
  const a = rad(k * 90);
  return `<circle cx="32" cy="32" r="18" fill="${GUNNER_COL.barrel}" stroke="${COL.line}" stroke-width="3"/>` +
    `<circle cx="${n(32 + 8 * Math.cos(a))}" cy="${n(32 + 8 * Math.sin(a))}" r="5" fill="#ffffff"/>`;
}

// ---------------- 雜兵 C 重甲兵：大塊頭、頭盔與肩甲，手上一根狼牙棒 ----------------
const HEAVY = { w: 320, h: 320, px: 160, py: 300 };
const HEAVY_COL = { body: '#8a8f99', armor: '#cfd3db', club: '#7a5636', belly: '#b9bec7' };

/** club＝狼牙棒的方向（0＝朝下、90＝朝前、180＝朝上，超過 180 是舉到背後） */
function heavySVG({ lean = 0, squash = 1, club = 40, feet = [0, 0], eyes = 'open' }) {
  const h = 88 * squash, by = -18 - h;
  const body = [ellipse([-36 + feet[0], -14], 30, 14), ellipse([36 + feet[1], -14], 30, 14), ellipse([0, by], 90, h)];
  const helmet = [ellipse([4, by - h + 14], 62, 30), ellipse([-52, by - h * 0.35], 30, 22), ellipse([54, by - h * 0.35], 30, 22)];
  const hand = [40, by + 8];
  const tip = add(hand, dir(club), 70);
  const stick = [cap(hand, tip, 8)];
  const head = [circle(tip, 20)];
  const spikes = [0, 60, 120, 180, 240, 300].map((d) => {
    const u = dir(club + d);
    return `<circle cx="${n(tip[0] + 22 * u[0])}" cy="${n(tip[1] + 22 * u[1])}" r="4" fill="${COL.line}"/>`;
  }).join('');
  const belly = `<ellipse cx="10" cy="${n(by + h * 0.3)}" rx="54" ry="${n(h * 0.48)}" fill="${HEAVY_COL.belly}"/>`;
  return {
    lean,
    inner: group(body, OUTLINE, HEAVY_COL.body) + belly + group(helmet, OUTLINE, HEAVY_COL.armor) +
      enemyFace(eyes, 16, by - h * 0.25, squash) + group(stick, OUTLINE, HEAVY_COL.club) + spikes + group(head, OUTLINE, HEAVY_COL.club),
  };
}

// 揮擊：預備 7 格（約 600 ms）把狼牙棒舉到背後、身體後仰蓄力 → 判定 2 格往前砸 → 收招 4 格
const HEAVY_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.97 })], { loop: true }),
  move: A([F(3, { feet: [10, -10], lean: 3 }), F(3, { squash: 0.97 }), F(3, { feet: [-10, 10], lean: 3 }), F(3, { squash: 0.97 })], { loop: true }),
  attack: A([
    F(2, { club: 120, lean: -4 }, { phase: S }), F(2, { club: 180, lean: -8 }, { phase: S }), F(3, { club: 215, lean: -12, squash: 0.96 }, { phase: S }),
    F(1, { club: 110, lean: 8 }, { phase: ACT }), F(1, { club: 70, lean: 12 }, { phase: ACT }),
    F(2, { club: 50, lean: 8 }, { phase: REC }), F(2, { club: 40 }, { phase: REC }),
  ]),
  hurt: A([F(2, { lean: -10, eyes: 'hurt' }), F(2, { lean: -5, eyes: 'hurt' })]),
  death: A([F(2, { lean: -10, eyes: 'hurt' }), F(2, { squash: 0.75, eyes: 'dead' }), F(4, { squash: 0.45, eyes: 'dead' })]),
};

// ---------------- 森林怪物：眼睛泛紅光。移動 4 格＝壓扁、彈起、騰空、落地；攻擊 6 格＝預備 2、攻擊 2、收招 2，時間由遊戲決定 ----------------
/** 泛紅光的一對眼睛，中心在 at、放大 k 倍；受擊與死亡沿用雜兵的表情 */
function wildEyes(eyes, at, k = 1) {
  const inner = eyes === 'open'
    ? [-13, 13].map((x) =>
      `<ellipse cx="${x}" cy="0" rx="11" ry="14" fill="#ff4b3e" fill-opacity="0.35"/><ellipse cx="${x}" cy="0" rx="7.5" ry="10.5" fill="#ff6a55" stroke="${COL.line}" stroke-width="3"/>` +
      `<circle cx="${x + 2}" cy="1" r="3.5" fill="${COL.line}"/>`).join('') + strokeSVG('M -23,-17 L -5,-11') + strokeSVG('M 5,-11 L 23,-17')
    : enemyFace(eyes, -12, 0);
  return `<g transform="translate(${n(at[0])} ${n(at[1])}) scale(${n(k)})">${inner}</g>`;
}

/** 圓丘形的果凍：w＝半寬、h＝高、eye＝眼睛的大小、top＝頭頂的東西（原點在頭頂）、mouth＝嘴巴（原點在嘴的位置，收到姿勢）；squash 壓扁時往兩側攤開 */
function jellySVG({ w, h, color, shade, eye = h / 100, top = '', mouth }, pose) {
  const { squash = 1, lean = 0, eyes = 'open' } = pose;
  const H = h * squash, W = w * (1 + (1 - squash) * 0.3);
  const dome = `M ${n(-W)},${n(-H * 0.16)} C ${n(-W)},${n(-H * 0.8)} ${n(-W * 0.6)},${n(-H)} 0,${n(-H)} C ${n(W * 0.6)},${n(-H)} ${n(W)},${n(-H * 0.8)} ${n(W)},${n(-H * 0.16)} ` +
    `Q ${n(W)},0 ${n(W * 0.8)},0 L ${n(-W * 0.8)},0 Q ${n(-W)},0 ${n(-W)},${n(-H * 0.16)} Z`;
  return {
    lean,
    inner: group([shape(dome)], OUTLINE, color) +
      `<ellipse cx="0" cy="${n(-H * 0.12)}" rx="${n(W * 0.78)}" ry="${n(H * 0.08)}" fill="${shade}"/>` +
      `<ellipse cx="${n(-W * 0.35)}" cy="${n(-H * 0.8)}" rx="${n(W * 0.2)}" ry="${n(H * 0.08)}" fill="#ffffff" fill-opacity="0.8"/>` +
      `<g transform="translate(0 ${n(-H)})">${top}</g>` + wildEyes(eyes, [W * 0.32, -H * 0.5], eye * Math.max(0.6, squash)) +
      (mouth ? `<g transform="translate(${n(W * 0.4)} ${n(-H * 0.24)}) scale(1 ${n(squash)})">${mouth(pose)}</g>` : ''),
  };
}

const JELLY_BASE = {
  idle: A([F(6), F(6, { squash: 0.94 })], { loop: true }),
  move: A([F(2, { squash: 0.8 }), F(2, { squash: 1.1, lean: 6 }), F(2, { squash: 1.02 }), F(2, { squash: 0.86 })], { loop: true }),
  hurt: A([F(2, { lean: -14, eyes: 'hurt' }), F(2, { lean: -7, eyes: 'hurt', squash: 0.95 })]),
  death: A([F(2, { squash: 0.8, eyes: 'dead' }), F(2, { squash: 0.45, eyes: 'dead' }), F(4, { squash: 0.2, eyes: 'dead' })]),
};
/** 飛撲：壓扁兩格 → 撲出、最高點往下 → 落地攤平、彈回 */
const POUNCE = A([
  F(3, { squash: 0.6 }, { phase: S }), F(3, { squash: 0.42, lean: -4 }, { phase: S }),
  F(3, { squash: 1.2, lean: 24 }, { phase: ACT }), F(3, { squash: 1.05, lean: -14 }, { phase: ACT }),
  F(3, { squash: 0.45 }, { phase: REC }), F(3, { squash: 1.08 }, { phase: REC }),
]);
const SLIME = { w: 256, h: 256, px: 128, py: 236 };
const SLIME_BODY = { w: 62, h: 97, color: '#7cc8f0', shade: '#4fa3d6' };

/** 頭頂的青苔與小蘑菇 */
const MOSS = group([shape('M -62,26 Q -48,-8 0,-8 Q 48,-8 62,26 Q 44,16 34,30 Q 20,18 6,32 Q -10,18 -26,30 Q -42,16 -62,26 Z')], OUTLINE, '#7fae4a') +
  group([cap([-18, -10], [-18, -20], 5)], OUTLINE, '#f4ead2') + group([shape('M -36,-20 Q -34,-40 -18,-40 Q -2,-40 0,-20 Z')], OUTLINE, '#d9574a');
const BIG_SLIME = { w: 320, h: 320, px: 160, py: 300 };
const BIG_SLIME_BODY = { w: 116, h: 176, color: '#5468b8', shade: '#37468a', eye: 1.05, top: MOSS };

const RABBIT_COL = { fur: '#f6eedc', brown: '#a9744f', skin: '#f3c9ae', horn: '#f7e7bd' };

/** 角兔：四腳著地，頭可以低下去讓角朝前。head＝頭的位移、nod＝低頭的角度、stretch＝身體拉長、feet＝後腳與前腳的 [x, y] 位移 */
function rabbitSVG({ lean = 0, squash = 1, stretch = 1, head = [0, 0], nod = 0, feet = [[0, 0], [0, 0]], eyes = 'open' }) {
  const by = -46 * squash;
  const paw = ([x, y], at) => ellipse([at + x, -8 + y], 19, 8);
  const ear = (dx) => group([ellipse([-22 + dx, -56], 11, 34, -24)], OUTLINE, RABBIT_COL.fur) +
    `<ellipse cx="${n(-20 + dx)}" cy="-52" rx="5" ry="22" transform="rotate(-24 ${n(-20 + dx)} -52)" fill="${RABBIT_COL.skin}"/>` +
    `<path d="${poly([[-46 + dx, -75], [-29 + dx, -87], [-40 + dx, -91]], true)}" fill="${RABBIT_COL.brown}"/>`;
  const skull = ear(-10) + ear(12) +
    `<path d="${poly([[10, -34], [58, -72], [32, -26]], true)}" fill="${RABBIT_COL.horn}" stroke="${COL.line}" stroke-width="5" stroke-linejoin="round"/>` +
    group([circle([0, 0], 39)], OUTLINE, RABBIT_COL.fur) + `<ellipse cx="38" cy="8" rx="5" ry="4" fill="${COL.line}"/>` + wildEyes(eyes, [14, -4], 0.95);
  return {
    lean,
    inner: group([circle([-54 * stretch, by - 12], 14), paw(feet[0], -30), paw(feet[1], 30)], OUTLINE, RABBIT_COL.brown) +
      group([ellipse([-6, by], 52 * stretch, 36 * squash)], OUTLINE, RABBIT_COL.fur) +
      `<g transform="translate(${n(26 + head[0])} ${n(-80 * squash + head[1])}) rotate(${n(nod)})">${skull}</g>`,
  };
}
const CHARGE = { stretch: 1.12, squash: 0.85, head: [4, 22], nod: 42 };
const RABBIT_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.95 })], { loop: true }),
  move: A([
    F(2, { squash: 0.78 }), F(2, { lean: -14, stretch: 1.1, feet: [[-14, 2], [12, -6]] }),
    F(2, { stretch: 1.12, feet: [[-20, -8], [20, -8]] }), F(2, { lean: 8, squash: 0.88 }),
  ], { loop: true }),
  attack: A([
    F(3, { squash: 0.8, head: [6, 10], nod: 20 }, { phase: S }), F(3, { squash: 0.68, head: [-6, 16], nod: 38 }, { phase: S }),
    F(3, { ...CHARGE, feet: [[-26, 0], [24, -10]] }, { phase: ACT }), F(3, { ...CHARGE, feet: [[8, -8], [-8, 0]] }, { phase: ACT }),
    F(3, { squash: 0.85, head: [8, 8], nod: 18, feet: [[10, 0], [10, 0]] }, { phase: REC }), F(3, { squash: 0.95 }, { phase: REC }),
  ]),
  hurt: A([F(2, { lean: -14, eyes: 'hurt', nod: -12 }), F(2, { lean: -7, eyes: 'hurt' })]),
  // 手繪的最後一張耳朵垂到地平線下面，不照最下緣檢查貼地
  death: A([F(2, { lean: -14, eyes: 'hurt', nod: -12 }), F(2, { squash: 0.6, head: [6, 8], eyes: 'dead' }), F(4, { squash: 0.45, head: [14, 2], nod: 14, eyes: 'dead' }, { grounded: false })]),
};

const VENOM_COL = { acid: '#b9dc3a', acidDark: '#8cae22' };
const bubble = (x, y, r) => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${VENOM_COL.acid}" stroke="${COL.line}" stroke-width="3"/><circle cx="${n(x - r * 0.3)}" cy="${n(y - r * 0.35)}" r="${n(r * 0.25)}" fill="#ffffff"/>`;
/** puff＝鼓起的臉頰；spit＝嘴巴張開、裡面是酸液 */
const venomMouth = ({ puff, spit }) =>
  (puff ? `<ellipse cx="2" cy="0" rx="26" ry="17" fill="#a878d8" stroke="${COL.line}" stroke-width="3"/>` : '') +
  (spit ? `<ellipse cx="10" cy="0" rx="13" ry="12" fill="${VENOM_COL.acidDark}" stroke="${COL.line}" stroke-width="3.5"/>`
    : strokeSVG('M -14,-2 Q 2,9 18,-4') + `<path d="M 13,0 q -6,11 0,13 q 6,-2 0,-13 Z" fill="${VENOM_COL.acid}" stroke="${COL.line}" stroke-width="2"/>`);
const VENOM_BODY = {
  w: 62, h: 92, color: '#9260c8', shade: '#6d42a0', eye: 0.9, mouth: venomMouth,
  top: bubble(-26, 8, 10) + bubble(20, 5, 8) + bubble(-4, -4, 13),
};
/** 吐球：鼓起臉頰兩格 → 吐出、吐完 → 收招；球另外生成，所以沒有攻擊格 */
const SPIT = A([
  F(3, { squash: 1.05, puff: true }, { phase: S }), F(3, { squash: 1.15, lean: -8, puff: true }, { phase: S }),
  F(3, { squash: 0.85, lean: 12, spit: true }, { phase: REC }), F(3, { squash: 0.8, lean: 6, spit: true }, { phase: REC }),
  F(3, { squash: 0.9 }, { phase: REC }), F(3, {}, { phase: REC }),
]);
/** 酸液球：畫布 128×128、pivot 在中心；飛行兩格的泡泡換位置 */
const acidSVG = (k) =>
  `<ellipse cx="64" cy="64" rx="${k ? 25 : 23}" ry="${k ? 22 : 24}" fill="${VENOM_COL.acid}" stroke="${COL.line}" stroke-width="3.5"/>` +
  `<ellipse cx="55" cy="54" rx="7" ry="5" fill="#ffffff"/><circle cx="${k ? 72 : 69}" cy="${k ? 66 : 73}" r="5" fill="${VENOM_COL.acidDark}"/><circle cx="${k ? 58 : 77}" cy="${k ? 75 : 62}" r="3" fill="${VENOM_COL.acidDark}"/>`;
/** 濺開 3 格：皇冠狀水花、往兩側散開、剩幾滴；地面在 pivot 下方 22（球的半高） */
const drops = (list) => group(list.map(([x, y, rx, ry = rx]) => ellipse([64 + x, 86 - ry + y], rx, ry)), OUTLINE, VENOM_COL.acid);
const SPLASH = [
  group([shape('M 26,86 Q 22,66 16,58 Q 34,62 40,70 Q 42,52 38,40 Q 54,52 58,66 Q 62,46 68,34 Q 72,52 74,66 Q 84,54 94,44 Q 88,62 88,72 Q 98,64 112,60 Q 102,70 102,86 Z')], OUTLINE, VENOM_COL.acid),
  drops([[-46, -14, 7], [-26, -26, 6], [24, -28, 7], [46, -12, 8], [0, 0, 34, 5]]),
  drops([[-44, 0, 8, 4], [-14, 0, 6, 3], [16, 0, 9, 4], [46, 0, 6, 3]]),
];
/** 角兔頭目：同一隻角兔放大；多一個長衝刺：刨地 2 → 衝刺 2 → 撞牆 → 坐倒 */
const CHIEF = { w: 480, h: 480, px: 240, py: 450 };
const chiefSVG = (pose) => {
  const { lean, inner } = rabbitSVG(pose);
  return { lean, inner: `<g transform="scale(1.75)">${inner}</g>` };
};
const LONG_CHARGE = A([
  F(3, { squash: 0.85, head: [4, 14], nod: 24, feet: [[0, 0], [14, -14]] }, { phase: S }), F(3, { squash: 0.8, head: [2, 18], nod: 38, feet: [[0, 0], [-20, 0]] }, { phase: S }),
  F(3, { ...CHARGE, feet: [[-26, 0], [24, -10]] }, { phase: ACT }), F(3, { ...CHARGE, feet: [[8, -8], [-8, 0]] }, { phase: ACT }),
  F(2, { squash: 1.08, stretch: 0.8, head: [-2, 4], nod: 30, eyes: 'hurt' }, { phase: REC }), F(3, { lean: -16, head: [-6, 4], nod: -14, eyes: 'dead' }, { phase: REC }),
]);
/** 撞牆坐倒之後：倒下 → 趴倒兩格 → 甩頭兩格（遊戲裡來回播） → 起身 */
const DOWN = { squash: 0.5, stretch: 1.2, head: [22, 14], nod: 8, feet: [[-24, 0], [30, 0]], eyes: 'dead' };
const DIZZY = A([
  F(1, { lean: 8, squash: 0.75, head: [12, 10], nod: 6, eyes: 'dead' }, { phase: REC }),
  F(3, DOWN, { phase: REC }), F(3, { ...DOWN, squash: 0.44 }, { phase: REC }),
  F(1, { lean: -6, squash: 0.9, head: [-14, -4], nod: -26, eyes: 'hurt' }, { phase: REC }), F(1, { lean: -6, squash: 0.9, head: [12, 12], nod: 24, eyes: 'hurt' }, { phase: REC }),
  F(2, { squash: 0.95, head: [4, 10], nod: 14 }, { phase: REC }),
]);

// ---------------- 異空系：紅黑色的柱子、怪物被打倒後的融化、異空角兔頭目的融化突襲 ----------------
const VOID_COL = { body: '#3a0a18', face: '#6a1428', dark: '#1c0610', glow: '#ff3a4a' };
const VOID_BIG = { w: 480, h: 480, px: 240, py: 450 };
/** 柱子：glow＝中間那道紋路的粗細（0＝熄滅）、bud＝底部鼓起一團、crack＝裂縫、cut＝斷在多高、top＝飛開的上半截 */
function pillarSVG({ glow = 6, bud = false, crack = false, cut = 380, top = false }) {
  const whole = cut === 380;
  const edge = whole ? [[-75, -300], [-50, -340], [75, -380]] : [[-75, -cut], [-35, -cut * 0.8], [5, -cut * 0.95], [40, -cut * 0.75], [75, -cut * 0.9]];
  const body = shape(`${poly([[-75, 0], ...edge, [75, 0]])} Z`);
  const face = `<path d="${poly([[-75, 0], [-75, whole ? -300 : -cut * 0.95], [-50, whole ? -335 : -cut * 0.85], [-50, 0]], true)}" fill="${VOID_COL.face}"/>`;
  const vein = glow ? `<path d="${poly([[0, -8], [-8, -cut * 0.25], [8, -cut * 0.45], [-6, -cut * 0.75]])}" fill="none" stroke="${VOID_COL.glow}" stroke-width="${glow}" stroke-linejoin="round"/>` : '';
  const cracks = crack ? strokeSVG('M -75,-170 L -30,-185 L 0,-165 L 40,-215 L 75,-230') + strokeSVG('M 20,-80 L 75,-125') : '';
  const flying = top ? `<g transform="translate(20 -250) rotate(18)">${group([shape(`${poly([[-65, 0], [-65, -70], [-40, -100], [70, -125], [70, 0]])} Z`)], OUTLINE, VOID_COL.body)}</g>` : '';
  return {
    inner: group([body], OUTLINE, VOID_COL.body) + face + vein + cracks + flying +
      group([shape('M -125,0 L -112,-24 L -92,0 Z'), shape('M 92,0 L 108,-30 L 124,0 Z')], OUTLINE, VOID_COL.face) +
      (bud ? group([shape('M 20,0 Q 40,-70 100,-72 Q 160,-66 178,0 Z')], OUTLINE, VOID_COL.face) : ''),
  };
}
const PILLAR_ACTIONS = {
  idle: A([F(6), F(6, { glow: 11 })], { loop: true }),
  spawn: A([F(6, { glow: 18, bud: true })]),
  hurt: A([F(6, { crack: true })]),
  death: A([F(2, { cut: 150, top: true }), F(4, { cut: 110, glow: 0 })]),
};
/** 地上的一灘：w＝半寬、h＝高 */
const puddle = (w, h) => shape(`M ${n(-w)},0 Q ${n(-w * 0.95)},${n(-h * 0.5)} ${n(-w * 0.5)},${n(-h * 0.8)} Q 0,${n(-h * 1.2)} ${n(w * 0.5)},${n(-h * 0.8)} Q ${n(w * 0.95)},${n(-h * 0.5)} ${n(w)},0 Z`);
/** 融化：一灘和旁邊的小滴 beads [x, 半徑] */
const meltSVG = ({ w = 0, h = 0, beads = [] }) => ({
  inner: group([...(w ? [puddle(w, h)] : []), ...beads.map(([x, r]) => circle([x, -r], r))], OUTLINE, VOID_COL.body) +
    (w ? `<ellipse cx="${n(-w * 0.3)}" cy="${n(-h * 0.7)}" rx="${n(w * 0.16)}" ry="${n(h * 0.09)}" fill="${VOID_COL.glow}"/>` : ''),
});
const MELT = A([
  F(1, { w: 120, h: 300 }), F(1, { w: 150, h: 180 }), F(1, { w: 180, h: 90 }), F(1, { w: 190, h: 60 }),
  F(1, { w: 90, h: 36, beads: [[-150, 9], [-120, 7], [130, 9], [160, 6]] }), F(2, { beads: [[-60, 12], [-10, 7], [40, 9], [90, 6]] }),
]);
/** 融化突襲：塌下 → 一灘 → 冒泡 → 竄出途中 → 竄到最高 → 重新成形；照角兔原本的顏色畫，管線會轉成紅黑色 */
const BURST = { w: 480, h: 560, px: 240, py: 530 };
function burstSVG({ rabbit, bubbles = false, horn = 0 }) {
  if (rabbit) return chiefSVG(rabbit);
  const up = horn ? [shape(`M -85,0 Q -50,${n(-horn * 0.4)} -62,${n(-horn * 0.75)} Q 0,${n(-horn)} 62,${n(-horn * 0.75)} Q 50,${n(-horn * 0.4)} 85,0 Z`)] : [];
  const spike = horn ? `<path d="${poly([[-18, -horn * 0.84], [0, -horn], [18, -horn * 0.84]], true)}" fill="${RABBIT_COL.horn}" stroke="${COL.line}" stroke-width="5" stroke-linejoin="round"/>` : '';
  return {
    inner: group([puddle(190, 100), ...up], OUTLINE, RABBIT_COL.fur) + spike + wildEyes('open', [20, horn ? -horn * 0.68 : -50], 1.6) +
      (bubbles ? group([circle([-60, -140], 16), circle([0, -170], 24), circle([60, -145], 16)], OUTLINE, RABBIT_COL.fur) : ''),
  };
}
const BURST_ATTACK = A([
  F(3, { rabbit: { squash: 0.5, stretch: 1.25, head: [10, 24], nod: 10 } }, { phase: S }), F(3, {}, { phase: S }), F(3, { bubbles: true }, { phase: S }),
  F(3, { horn: 300 }, { phase: ACT }), F(3, { horn: 500 }, { phase: ACT }), F(3, { rabbit: { squash: 0.9 } }, { phase: REC }),
]);

/** 史萊姆王：吞下異空柱的大果凍，頭頂像皇冠；飛撲與泰山壓頂各 4 格 */
const KING = { w: 800, h: 540, px: 400, py: 510 };
const CROWN = group([-90, 0, 90].map((x) => shape(`M ${x - 32},${x ? 40 : 12} Q ${x},${x ? -30 : -70} ${x + 32},${x ? 40 : 12} Z`)), OUTLINE, '#2f4bdc') +
  `<g transform="translate(-60 150) rotate(35)">${group([shape('M -28,70 L -28,-60 L 0,-85 L 28,-60 L 28,70 Z')], OUTLINE, VOID_COL.body)}</g>`;
const KING_BODY = { w: 240, h: 330, color: '#2f4bdc', shade: '#2028a0', eye: 2, top: CROWN };
const KING_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.94 })], { loop: true }),
  move: A([F(2, { squash: 0.8 }), F(2, { squash: 1.1, lean: 4 }), F(2, { squash: 1.02 }), F(2, { squash: 0.8 })], { loop: true }),
  hurt: A([F(2, { lean: -8, eyes: 'hurt' }), F(2, { lean: -4, eyes: 'hurt', squash: 0.95 })]),
  attack: A([F(3, { squash: 0.5 }, { phase: S }), F(3, { squash: 1.1, lean: 12 }, { phase: ACT }), F(3, { squash: 1.05, lean: -10 }, { phase: ACT }), F(3, { squash: 0.5 }, { phase: REC })]),
  slam: A([F(3, { squash: 0.42 }, { phase: S }), F(3, { squash: 1.2 }, { phase: ACT }), F(3, { squash: 1.15 }, { phase: ACT }), F(3, { squash: 0.42 }, { phase: REC })]),
  dizzy: A([F(3, { eyes: 'dead' }, { phase: REC })]),
  death: A([F(2, { squash: 0.8, eyes: 'dead' }), F(2, { squash: 0.45, eyes: 'dead' }), F(4, { squash: 0.4, eyes: 'dead' })]),
};

// ---------------- 礦坑蜘蛛：低矮寬大，八條細長的腿，膝蓋比身體高 ----------------
const SPIDER = { w: 384, h: 256, px: 192, py: 236 };
const SPIDER_COL = { body: '#a08f7c', leg: '#75675a', far: '#4d443c', mark: '#3f6b52', fang: '#f2e8d2', eye: '#e0b93c' };

/** step＝腿往前後跨多少（單雙數的腿相反）、back＝身體往後縮、rear＝前腿舉高、jaw＝毒牙張開幾度、curl＝腿縮進來幾成、silk＝嘴邊的白絲 */
function spiderSVG({ squash = 1, lean = 0, step = 0, back = 0, rear = false, jaw = 0, curl = 0, flip = false, silk = 0, eyes = 'open' }) {
  const y = (v) => v * squash;
  const hip = (i) => [-22 + i * 14 - back, y(-50)];
  const leg = (i, dx, r) => {
    const s = (i % 2 ? -1 : 1) * step;
    const foot = rear && i === 3 ? [104, -96] : [([-112, -72, 78, 116][i] + dx + s) * (1 - curl * 0.75), -r - 1];
    const knee = rear && i === 3 ? [58, y(-128)] : [([-92, -56, 60, 90][i] + dx * 0.8 + s * 0.6 - back) * (1 - curl * 0.5), y([-104, -126, -124, -100][i] + curl * 50)];
    return [cap(hip(i), knee, r + 1), cap(knee, foot, r)];
  };
  const far = [0, 1, 2, 3].flatMap((i) => leg(i, 16, 4));
  const near = [0, 1, 2, 3].flatMap((i) => leg(i, -4, 5));
  const tail = [-48 - back, y(-72)], head = [36 - back * 0.6, y(-58)];
  const marks = [[-78, -84], [-54, -98], [-30, -92]].map(([x, h]) => `<path d="M ${n(x - 10 - back)},${n(y(h) + 14)} L ${n(x - back)},${n(y(h))} L ${n(x + 10 - back)},${n(y(h) + 14)} Z" fill="${SPIDER_COL.mark}"/>`).join('');
  const fang = (x, a) => {
    const from = [head[0] + x, head[1] + 14];
    return cap(from, [from[0] + 5 + jaw * 0.4 * a, from[1] + 24 - jaw * 0.15], 5);
  };
  const lit = eyes === 'open' ? SPIDER_COL.eye : '#6d6250';
  const eyeDots = [[14, -8, 7], [27, -4, 6], [4, -14, 3.5], [16, -20, 3.5], [27, -15, 3]].map(([x, h, r]) =>
    `<circle cx="${n(head[0] + x)}" cy="${n(head[1] + h * squash)}" r="${r}" fill="${lit}" stroke="${COL.line}" stroke-width="2"/>`).join('');
  const thread = silk ? `<circle cx="${n(head[0] + 34)}" cy="${n(head[1] + 22)}" r="${silk}" fill="#ffffff" stroke="#8a97a8" stroke-width="3"/>` : '';
  const inner = group(far, OUTLINE, SPIDER_COL.far) + group(near, OUTLINE, SPIDER_COL.leg) + group([ellipse(tail, 56, 40 * squash)], OUTLINE, SPIDER_COL.body) + marks +
    group([fang(14, 1), fang(24, 1.4)], OUTLINE, SPIDER_COL.fang) + group([ellipse(head, 34, 27 * squash)], OUTLINE, SPIDER_COL.body) + eyeDots + thread;
  return { lean, inner: flip ? `<g transform="translate(0 -118) scale(1 -1)">${inner}</g>` : inner };
}

const SPIDER_ACTIONS = {
  idle: A([F(6), F(6, { squash: 0.93 })], { loop: true }),
  move: A([F(1, { step: 16 }), F(1, { squash: 1.05 }), F(1, { step: -16 }), F(1, { squash: 1.05 })], { loop: true }),
  attack: A([
    F(3, { back: 14, squash: 0.82 }, { phase: S }), F(3, { back: 20, squash: 0.72, rear: true, jaw: 30 }, { phase: S }),
    F(3, { back: -14, lean: 6, jaw: 40, step: 12 }, { phase: ACT }), F(3, { back: -10, lean: 10, jaw: 6 }, { phase: ACT }), F(3, { squash: 0.86 }, { phase: REC }),
  ]),
  spit: A([F(3, { jaw: 24, lean: -5 }, { phase: S }), F(3, { back: 14, jaw: 34, lean: -10, silk: 12 }, { phase: S }), F(3, { back: -12, lean: 6, jaw: 44 }, { phase: REC })]),
  hurt: A([F(2, { lean: -12, back: 12, eyes: 'hurt' })]),
  death: A([F(2, { squash: 0.7, curl: 0.3, eyes: 'dead' }), F(2, { curl: 0.5, flip: true, eyes: 'dead' }), F(4, { curl: 0.9, flip: true, eyes: 'dead' })]),
};

/** 黏網：飛行的球 2 格、濺開 1 格、身上的蛛網 3 格（平常、被揮砍、破掉） */
const WEB_COL = { silk: '#f4f6fa', line: '#8a97a8' };
const silk = (d, w = 5) => `<path d="${d}" fill="none" stroke="${WEB_COL.line}" stroke-width="${w + 5}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${WEB_COL.silk}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const webBallSVG = (k) =>
  `<ellipse cx="64" cy="64" rx="${k ? 26 : 24}" ry="${k ? 23 : 25}" fill="${WEB_COL.silk}" stroke="${WEB_COL.line}" stroke-width="3.5"/>` +
  ['M 42,58 Q 64,74 86,56', 'M 52,44 Q 48,66 60,86', 'M 74,44 Q 84,62 72,84'].map((d) => `<path d="${d}" fill="none" stroke="${WEB_COL.line}" stroke-width="3" stroke-linecap="round"/>`).join('');
const webSplatSVG = () => silk('M 14,83 Q 64,72 114,83') + silk('M 22,66 Q 48,78 64,81 Q 84,76 106,62') + silk('M 44,46 L 64,80 L 86,44');
const webOnSVG = (k) => {
  // 破掉：一塊一塊往外飛
  if (k === 2) return [[18, 50, -30], [118, 40, 25], [10, 140, 15], [122, 150, -20], [66, 14, 5]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})">${silk('M 0,0 L 40,8 L 34,44 M 6,26 L 52,30')}</g>`).join('');
  const ring = silk('M 96,24 C 148,30 160,90 156,140 C 152,200 128,236 96,238 C 62,236 38,200 36,140 C 32,90 44,30 96,24 Z');
  const lines = k === 0
    ? ['M 96,24 L 96,238', 'M 58,42 Q 72,140 62,222', 'M 134,42 Q 120,140 130,222', 'M 42,82 Q 96,104 150,82', 'M 36,136 Q 96,160 156,136', 'M 44,190 Q 96,210 148,190']
    : ['M 96,24 L 104,100', 'M 58,42 Q 72,140 62,222', 'M 134,42 Q 128,90 142,112', 'M 42,82 Q 72,96 92,94', 'M 36,136 Q 96,160 156,136', 'M 120,204 L 148,190', 'M 110,170 L 96,238'];
  const net = ring + lines.map((d) => silk(d, 4)).join('');
  return k ? `<g transform="translate(10 0) skewX(-4)">${net}</g>` : net;
};

// ---------------- 深淵巨蛛：頭、身體、脖子、腿的上節與下節分開畫，遊戲裡拼起來。定位點是關節 ----------------
const ABYSS_COL = { body: '#4a4660', shade: '#35324a', leg: '#5b5672', joint: '#7d7697', mark: '#7fb5a4', fang: '#e9dfc9', eye: '#f0b43c' };
/** 頭：定位點在中心，朝右；mouth＝毒牙張開幾度 */
function abyssHead(mouth, eyes) {
  const fang = (x, a) => `<g transform="translate(${x} 42) rotate(${n(-mouth * a)})">${group([shape('M -16,-10 Q -20,34 6,62 Q 18,30 16,-10 Z')], OUTLINE, ABYSS_COL.fang)}</g>`;
  const eye = ([x, y, r]) => (eyes ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${ABYSS_COL.eye}" stroke="${COL.line}" stroke-width="4"/>` : strokeSVG(`M ${x - r},${y - r} L ${x + r},${y + r} M ${x + r},${y - r} L ${x - r},${y + r}`));
  return fang(20, 0.4) + fang(66, 1) + group([shape('M -96,6 Q -92,-84 0,-88 Q 88,-84 98,-4 Q 96,58 20,64 Q -80,66 -96,6 Z')], OUTLINE, ABYSS_COL.body) +
    [[56, -18, 19], [16, -30, 16], [80, -46, 10], [44, -58, 9], [12, -66, 7], [-14, -46, 8]].map(eye).join('');
}
/** 腿的一節：從關節 (0,0) 往下長 length，中段往右彎出 bow，兩端在同一條直線上；上寬下窄，tip＝末端是尖的腳爪 */
function abyssLimb(length, top, bottom, bow, tip) {
  const side = (dir) => Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const half = tip && t > 0.7 ? bottom * (1 - ((t - 0.7) / 0.3) ** 1.6) : top + (bottom - top) * Math.min(1, t / (tip ? 0.7 : 1));
    return [bow * 4 * t * (1 - t) + dir * half, length * t];
  });
  const d = poly([...side(-1), ...side(1).reverse()], true);
  return group([shape(d)], OUTLINE, ABYSS_COL.leg) + group([circle([0, 0], top + 4)], OUTLINE, ABYSS_COL.joint) + (tip ? '' : group([circle([0, length], bottom + 5)], OUTLINE, ABYSS_COL.joint));
}
const abyssBody = () =>
  group([ellipse([-120, -12], 168, 140), ellipse([90, 28], 125, 92)], OUTLINE, ABYSS_COL.body) +
  `<ellipse cx="-120" cy="62" rx="128" ry="52" fill="${ABYSS_COL.shade}"/>` +
  [[-210, -30], [-135, -62], [-60, -40]].map(([x, y]) => `<path d="M ${x - 26},${y + 34} L ${x},${y - 34} L ${x + 26},${y + 34} L ${x},${y + 10} Z" fill="${ABYSS_COL.mark}"/>`).join('');
/** [名字, 畫布, 定位點, 圖] */
const ABYSS_PARTS = [
  ['idle', [272, 256], [136, 120], abyssHead(6, true)],
  ['bite', [272, 256], [136, 120], abyssHead(38, true)],
  ['dizzy', [272, 256], [136, 120], abyssHead(18, false)],
  ['body', [608, 320], [304, 160], abyssBody()],
  ['thigh', [128, 368], [64, 34], abyssLimb(280, 24, 19, 14)],
  ['shin', [128, 704], [64, 34], abyssLimb(650, 18, 13, 30, true)],
  ['claw', [160, 704], [80, 34], abyssLimb(650, 24, 30, 36, true)],
];

/** 練習用的木樁：粗木柱加一根橫木，身體綁著繩子 */
const DUMMY = { w: 320, h: 288, px: 160, py: 268 };
const dummySVG = () => ({
  inner: group([cap([-78, -140], [78, -140], 13), shape('M -34,0 L -30,-205 Q 0,-232 30,-205 L 34,0 Z')], OUTLINE, '#b98a55') +
    [-70, -88, -172].map((y) => strokeSVG(`M -33,${y} Q 0,${y + 10} 33,${y}`)).join(''),
});

const ENEMIES = {
  dummy: { C: DUMMY, svg: dummySVG, actions: { idle: A([F(6)], { loop: true }) } },
  slime_king: { C: KING, svg: (pose) => jellySVG(KING_BODY, pose), actions: KING_ACTIONS },
  void_pillar: { C: VOID_BIG, svg: pillarSVG, actions: PILLAR_ACTIONS },
  void_melt: { C: VOID_BIG, svg: meltSVG, actions: { melt: MELT } },
  // 其他動作由角兔頭目的圖轉出來
  void_rabbit: { C: BURST, svg: burstSVG, actions: { burst: BURST_ATTACK }, recolor: true },
  rabbit_chief: { C: CHIEF, svg: chiefSVG, actions: { ...RABBIT_ACTIONS, charge: LONG_CHARGE, dizzy: DIZZY } },
  poison_slime: { C: SLIME, svg: (pose) => jellySVG(VENOM_BODY, pose), actions: { ...JELLY_BASE, attack: SPIT } },
  horned_rabbit: { C: SLIME, svg: rabbitSVG, actions: RABBIT_ACTIONS },
  big_slime: { C: BIG_SLIME, svg: (pose) => jellySVG(BIG_SLIME_BODY, pose), actions: { ...JELLY_BASE, attack: POUNCE } },
  slime: { C: SLIME, svg: (pose) => jellySVG(SLIME_BODY, pose), actions: { ...JELLY_BASE, attack: POUNCE } },
  mine_spider: { C: SPIDER, svg: spiderSVG, actions: SPIDER_ACTIONS },
  grunt: { C: GRUNT, svg: gruntSVG, actions: GRUNT_ACTIONS },
  gunner: { C: GUNNER, svg: gunnerSVG, actions: GUNNER_ACTIONS },
  heavy: { C: HEAVY, svg: heavySVG, actions: HEAVY_ACTIONS },
};

// ---------------- 道具：地上的藥瓶，HP 紅色加號、MP 藍色菱形 ----------------
const ITEM = { w: 96, h: 96, px: 48, py: 92 };
function itemSVG(kind) {
  const color = kind === 'hp' ? '#e0464e' : '#3e8ef0';
  const flask = [circle([0, -32], 28), cap([0, -58], [0, -74], 9)];
  const cork = [cap([-7, -80], [7, -80], 5)];
  const mark = kind === 'hp'
    ? `<path d="M -5,-20 h 10 v -7 h 7 v -10 h -7 v -7 h -10 v 7 h -7 v 10 h 7 Z" fill="#ffffff"/>`
    : `<path d="${poly([[0, -48], [12, -32], [0, -16], [-12, -32]], true)}" fill="#ffffff"/>`;
  return { inner: group(flask, OUTLINE, color) + group(cork, OUTLINE, COL.guard) + mark };
}

// ---------------- 特效（各自的畫布與 pivot） ----------------
function waveSVG(k) {
  const W = 256, cy = 128, ox = 112 + k * 4, or = 100 + k * 3, ix = 84 - k * 3, ir = 98;
  const lines = [90, 128, 166].map((y, i) => {
    const x0 = 14 + k * 10 + (i === 1 ? 0 : 12);
    return `<line x1="${x0}" y1="${y}" x2="${x0 + 46}" y2="${y}" stroke="${COL.fxLine}" stroke-width="3" stroke-linecap="round" stroke-opacity="0.7"/>`;
  }).join('');
  return (
    `<defs><mask id="cut"><rect width="${W}" height="${W}" fill="#fff"/><circle cx="${ix}" cy="${cy}" r="${ir}" fill="#000"/></mask>` +
    `<clipPath id="outer"><circle cx="${ox}" cy="${cy}" r="${or}"/></clipPath></defs>` +
    lines +
    `<circle cx="${ox}" cy="${cy}" r="${or}" fill="${COL.fx}" stroke="${COL.fxLine}" stroke-width="3" mask="url(#cut)"/>` +
    `<circle cx="${ix}" cy="${cy}" r="${ir}" fill="none" stroke="${COL.fxLine}" stroke-width="3" clip-path="url(#outer)"/>`
  );
}

function stormSVG(angle) {
  const c = 160;
  let s = `<circle cx="${c}" cy="${c}" r="150" fill="${COL.glow}" fill-opacity="0.35" stroke="${COL.fxLine}" stroke-width="3"/>`;
  for (let i = 0; i < 3; i++) {
    const pts = [];
    for (let j = 0; j <= 24; j++) {
      const t = j / 24, r = 26 + 112 * t, a = rad(angle + i * 120 + 210 * t);
      pts.push([c + r * Math.cos(a), c + r * Math.sin(a)]);
    }
    const d = poly(pts);
    s += `<path d="${d}" fill="none" stroke="${COL.fxLine}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  for (let i = 0; i < 6; i++) {
    const a = rad(angle * 1.5 + i * 60 + 20);
    s += `<circle cx="${n(c + 128 * Math.cos(a))}" cy="${n(c + 128 * Math.sin(a))}" r="4" fill="${COL.fxLine}"/>`;
  }
  return s;
}

/** S 飛劍轉向的十字閃光：白色亮點加淡藍光暈、細長的十字光芒、外圈一道淡藍光圈（圈內很淡的藍）；256×256，pivot＝中心 */
function flashSVG() {
  const c = 128, ray = 120, ring = 52, deep = '#4cc3e6';
  const blur = (id, sd) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><feGaussianBlur stdDeviation="${sd}"/></filter>`;
  const fade = (id, vertical) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">` +
    [[0, COL.glow, 0], [0.3, '#e8fbff', 0.75], [0.5, '#ffffff', 1], [0.7, '#e8fbff', 0.75], [1, COL.glow, 0]]
      .map(([o, col, a]) => `<stop offset="${o}" stop-color="${col}" stop-opacity="${a}"/>`).join('') +
    `</linearGradient>`;
  // 細長的菱形：從中心往兩端變細
  const rays = (half) => [
    poly([[c - ray, c], [c, c - half], [c + ray, c], [c, c + half]], true),
    poly([[c, c - ray], [c + half, c], [c, c + ray], [c - half, c]], true),
  ];
  const [glowH, glowV] = rays(9);
  const [lineH, lineV] = rays(3.5);
  return (
    `<defs>${blur('soft', 3)}${fade('fadeH', false)}${fade('fadeV', true)}` +
    `<radialGradient id="core"><stop offset="0" stop-color="#ffffff"/><stop offset="0.2" stop-color="#ffffff" stop-opacity="0.9"/>` +
    `<stop offset="0.5" stop-color="${COL.glow}" stop-opacity="0.4"/><stop offset="1" stop-color="${COL.fxLine}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="${c}" cy="${c}" r="${ring}" fill="${COL.fxLine}" fill-opacity="0.12"/>` +
    `<circle cx="${c}" cy="${c}" r="${ring}" fill="none" stroke="${deep}" stroke-width="6" stroke-opacity="0.85" filter="url(#soft)"/>` +
    `<circle cx="${c}" cy="${c}" r="${ring}" fill="none" stroke="#e8fbff" stroke-width="2"/>` +
    `<path d="${glowH}" fill="${deep}" fill-opacity="0.6" filter="url(#soft)"/><path d="${glowV}" fill="${deep}" fill-opacity="0.6" filter="url(#soft)"/>` +
    `<path d="${lineH}" fill="url(#fadeH)"/><path d="${lineV}" fill="url(#fadeV)"/>` +
    `<circle cx="${c}" cy="${c}" r="44" fill="url(#core)"/>`
  );
}

// ---------------- 立繪（正面，分層：body／eyes／mouth，同一張畫布） ----------------
const PORTRAIT = { w: 640, h: 960 };
const PT = { head: [318, 214], eyeL: [300, 240], eyeR: [392, 240], mouth: [344, 306], hand: [90, 596] };
function portraitBodySVG() {
  return (
    group([
      shape('M 250,300 C 214,380 196,520 198,650 C 200,760 250,802 322,802 C 394,802 446,760 446,650 C 448,520 430,380 394,300 Z'),
      circle(PT.head, 118),
      cap([230, 385], PT.hand, 46),
      cap([414, 385], [554, 596], 46),
      cap([268, 760], [256, 872], 60),
      cap([378, 760], [390, 872], 60),
    ], 5) +
    `<path d="M 300 98 C 290 52 350 28 374 52 C 384 62 386 76 380 86" fill="none" stroke="${COL.line}" stroke-width="5.5" stroke-linecap="round"/>` +
    swordSVG(PT.hand, 59.2, 3.0) +
    group([circle(PT.hand, 40)], 5)
  );
}
const PORTRAIT_EYES = ['open', 'happy', 'angry', 'wide'];
const PORTRAIT_MOUTHS = ['smile', 'open', 'frown', 'o'];
const portraitEyes = (k) => eyeSVG(k, PT.eyeL, 34, 58, 3.2, 1) + eyeSVG(k, PT.eyeR, 34, 58, 3.2, -1);
const portraitMouth = (k) => mouthSVG(k, PT.mouth, 2.2);
const EXPRESSIONS = {
  normal: { eyes: 'eyes_open', mouth: 'mouth_smile' },
  happy: { eyes: 'eyes_happy', mouth: 'mouth_open' },
  angry: { eyes: 'eyes_angry', mouth: 'mouth_frown' },
  surprised: { eyes: 'eyes_wide', mouth: 'mouth_o' },
};

// ---------------- A 的 cut-in（5 層、各自的畫布、1x：遊戲照原尺寸畫在 cut-in 自己的畫布上） ----------------
const CUTIN = { portrait: [703, 562], top: [719, 112], bottom: [977, 112], side: [895, 112], line: [1043, 112] };
/** cut-in 的立繪：借 AVG 立繪的佔位圖，生氣的表情，只看得到上半身 */
const cutinPortraitSVG = () =>
  `<g transform="translate(-50 -40) scale(1.25)">${portraitBodySVG()}${portraitEyes('angry')}${portraitMouth('open')}</g>`;
/** cut-in 的墨筆：左粗右尖的黑色筆劃，佔滿畫布的長度 */
function cutinStrokeSVG(w, h) {
  const m = h / 2;
  return `<path d="M 0 ${m - 38} C ${n(w * 0.45)} ${m - 30} ${n(w * 0.8)} ${m - 12} ${w} ${m} C ${n(w * 0.8)} ${m + 12} ${n(w * 0.45)} ${m + 30} 0 ${m + 38} Z" fill="#141414"/>`;
}

function iconSVG() {
  const c = [32, 37], r = 20;
  return group([circle(c, r)], 2.5) + ahogeSVG([c[0], c[1] - r], 0.5) +
    eyeSVG('open', [c[0] - 4, c[1] + 1], 5, 9, 0.5, 1) + eyeSVG('open', [c[0] + 7, c[1] + 1], 5, 9, 0.5, -1) +
    mouthSVG('smile', [c[0] + 3, c[1] + 10], 0.55);
}

// ---------------- 輸出 ----------------
const MARKER = '.generated';
const exists = (p) => access(p).then(() => true, () => false);
async function prepareOut() {
  if (await exists(OUT)) {
    if (!(await exists(path.join(OUT, MARKER)))) {
      console.error(`${OUT} 已存在但不是產生器建立的（沒有 ${MARKER}），為了安全不清空；請換資料夾或手動處理`);
      process.exit(1);
    }
    await rm(OUT, { recursive: true, force: true });
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, MARKER), '由 tools/placeholder/gen-hero.mjs 產生；重跑時整個資料夾會被清空重建，不要把手繪放在這裡\n');
}
let count = 0;
async function put(rel, buf) {
  const file = path.join(OUT, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, buf);
  if (rel.endsWith('.png') && !rel.startsWith('_')) count++;
}
const putJson = (rel, obj) => put(rel, JSON.stringify(obj, null, 2) + '\n');
const id2 = (i) => String(i).padStart(2, '0');

async function main() {
  await prepareOut();

  const rendered = {};
  for (const [name, act] of Object.entries(ACTIONS)) {
    const frames = [];
    rendered[name] = [];
    for (const [i, fr] of act.frames.entries()) {
      const file = `${name}_${id2(i)}`;
      const r = await renderHeroFrame(fr.pose, file);
      await put(`hero/${name}/${file}.png`, r.png);
      const meta = { file, hold: fr.hold, grounded: r.p.grounded };
      if (fr.phase) meta.phase = fr.phase;
      if (fr.role) meta.role = fr.role;
      if (r.fxPng) {
        meta.fx = `${name}_fx_${id2(i)}`;
        await put(`hero/${name}/fx/${meta.fx}.png`, r.fxPng);
      }
      frames.push(meta);
      rendered[name].push({ ...r, meta });
    }
    await putJson(`hero/${name}/meta.json`, {
      canvas: [HERO.w, HERO.h], pivot: [HERO.px, HERO.py], scale: SCALE, fps: act.fps ?? FPS, loop: !!act.loop,
      ...(act.select ? { select: act.select } : {}), frames,
    });
  }

  for (const [id, e] of Object.entries(ENEMIES)) {
    for (const [name, act] of Object.entries(e.actions)) {
      const frames = [];
      for (const [i, fr] of act.frames.entries()) {
        const file = `${name}_${id2(i)}`;
        await put(`enemies/${id}/${name}/${file}.png`, await renderGrounded(e.C, e.svg(fr.pose), `${id}/${file}`));
        frames.push({ file, hold: fr.hold, grounded: fr.grounded ?? true, ...(fr.phase ? { phase: fr.phase } : {}) });
      }
      await putJson(`enemies/${id}/${name}/meta.json`, {
        canvas: [e.C.w, e.C.h], pivot: [e.C.px, e.C.py], scale: SCALE, fps: FPS, loop: !!act.loop, ...(e.recolor ? { void: true } : {}), frames,
      });
    }
  }
  for (const k of [0, 1]) await put(`enemies/gunner/bullet/bullet_${id2(k)}.png`, await toPng(svgDoc(64, 64, bulletSVG(k))));
  await putJson('enemies/gunner/bullet/meta.json', {
    canvas: [64, 64], pivot: [32, 32], scale: SCALE, fps: FPS, loop: true,
    frames: [0, 1].map((k) => ({ file: `bullet_${id2(k)}`, hold: 2, grounded: false })),
  });
  for (const k of [0, 1]) await put(`enemies/poison_slime/bullet/bullet_${id2(k)}.png`, await toPng(svgDoc(128, 128, acidSVG(k))));
  await putJson('enemies/poison_slime/bullet/meta.json', {
    canvas: [128, 128], pivot: [64, 64], scale: SCALE, fps: FPS, loop: true,
    frames: [0, 1].map((k) => ({ file: `bullet_${id2(k)}`, hold: 2, grounded: false })),
  });
  // 貼地：地面在畫布中心（球心）下方 22。往上移 3 是描邊的粗細，最低點才剛好在地面
  for (const [k, svg] of SPLASH.entries()) await put(`enemies/poison_slime/splash/splash_${id2(k)}.png`, await toPng(svgDoc(128, 128, `<g transform="translate(0 -3)">${svg}</g>`)));
  await putJson('enemies/poison_slime/splash/meta.json', {
    canvas: [128, 128], pivot: [64, 86], scale: SCALE, fps: FPS, loop: false,
    frames: SPLASH.map((_, k) => ({ file: `splash_${id2(k)}`, hold: 1, grounded: true })),
  });
  // 黏網：身上的蛛網定位點是主角的腳底
  for (const [name, size, pivot, svgs, hold] of [
    ['bullet', [128, 128], [64, 64], [webBallSVG(0), webBallSVG(1)], 2],
    ['splash', [128, 128], [64, 86], [`<g transform="translate(0 -2)">${webSplatSVG()}</g>`], 3],
    ['web', [288, 256], [144, 244], [1, 1, 48].map((y, k) => `<g transform="translate(48 ${y})">${webOnSVG(k)}</g>`), 1],
  ]) {
    for (const [k, svg] of svgs.entries()) await put(`enemies/mine_spider/${name}/${name}_${id2(k)}.png`, await toPng(svgDoc(...size, svg)));
    await putJson(`enemies/mine_spider/${name}/meta.json`, {
      canvas: size, pivot, scale: SCALE, fps: FPS, loop: name === 'bullet',
      frames: svgs.map((_, k) => ({ file: `${name}_${id2(k)}`, hold, grounded: name !== 'bullet' })),
    });
  }
  for (const [name, size, pivot, svg] of ABYSS_PARTS) {
    await put(`enemies/abyss_spider/${name}/${name}_00.png`, await toPng(svgDoc(...size, `<g transform="translate(${pivot.join(' ')})">${svg}</g>`)));
    await putJson(`enemies/abyss_spider/${name}/meta.json`, { canvas: size, pivot, scale: SCALE, fps: FPS, loop: false, frames: [{ file: `${name}_00`, hold: 1, grounded: false }] });
  }
  for (const kind of ['hp', 'mp']) {
    await put(`items/${kind}/${kind}_00.png`, await renderGrounded(ITEM, itemSVG(kind), `items/${kind}`));
    await putJson(`items/${kind}/meta.json`, {
      canvas: [ITEM.w, ITEM.h], pivot: [ITEM.px, ITEM.py], scale: SCALE, fps: FPS, loop: false,
      frames: [{ file: `${kind}_00`, hold: 1, grounded: true }],
    });
  }

  const effects = {
    x3_wave: { canvas: [256, 256], pivot: [128, 128], loop: true, frames: [waveSVG(0), waveSVG(1)] },
    d_storm: { canvas: [320, 320], pivot: [160, 160], loop: true, frames: [0, 40, 80].map(stormSVG) },
    s_sword: { canvas: [192, 48], pivot: [96, 24], loop: false, frames: [swordSVG([40, 24], 90)] },
    s_flash: { canvas: [256, 256], pivot: [128, 128], loop: false, frames: [flashSVG()] },
  };
  const fxPngs = {};
  for (const [name, e] of Object.entries(effects)) {
    fxPngs[name] = [];
    for (const [i, svg] of e.frames.entries()) {
      const buf = await toPng(svgDoc(e.canvas[0], e.canvas[1], svg));
      await put(`effects/${name}/${name}_${id2(i)}.png`, buf);
      fxPngs[name].push(buf);
    }
    await putJson(`effects/${name}/meta.json`, {
      canvas: e.canvas, pivot: e.pivot, scale: SCALE, fps: FPS, loop: e.loop,
      frames: e.frames.map((_, i) => ({ file: `${name}_${id2(i)}`, hold: 1 })),
    });
  }
  const portrait = { body: await toPng(svgDoc(PORTRAIT.w, PORTRAIT.h, portraitBodySVG())) };
  await put('portrait/body.png', portrait.body);
  for (const k of PORTRAIT_EYES) {
    portrait[`eyes_${k}`] = await toPng(svgDoc(PORTRAIT.w, PORTRAIT.h, portraitEyes(k)));
    await put(`portrait/eyes_${k}.png`, portrait[`eyes_${k}`]);
  }
  for (const k of PORTRAIT_MOUTHS) {
    portrait[`mouth_${k}`] = await toPng(svgDoc(PORTRAIT.w, PORTRAIT.h, portraitMouth(k)));
    await put(`portrait/mouth_${k}.png`, portrait[`mouth_${k}`]);
  }
  await putJson('portrait/meta.json', {
    canvas: [PORTRAIT.w, PORTRAIT.h], anchor: [320, 960], scale: SCALE,
    note: '所有圖層同一張畫布，直接疊：body → eyes → mouth', expressions: EXPRESSIONS,
  });

  const cutin = {};
  for (const [part, [w, h]] of Object.entries(CUTIN)) {
    cutin[part] = await toPng(svgDoc(w, h, part === 'portrait' ? cutinPortraitSVG() : cutinStrokeSVG(w, h), 1));
    await put(`cutin/cutin_${part}.png`, cutin[part]);
  }
  await putJson('cutin/meta.json', {
    scale: 1,
    parts: Object.fromEntries(Object.entries(CUTIN).map(([part, canvas]) => [part, { file: `cutin_${part}`, canvas }])),
  });

  const icon = await toPng(svgDoc(64, 64, iconSVG()));
  await put('icon/map_icon.png', icon);
  await putJson('icon/meta.json', { canvas: [64, 64], pivot: [32, 32], scale: SCALE });

  if (WANT_SHEET) await sheets(rendered, fxPngs, portrait, cutin.portrait);
  console.log(`完成：${count} 張 PNG → ${OUT}`);
}

// ---------------- 預覽總表（--sheet）；判定框直接讀遊戲用的 src/data/hitboxes.json ----------------
const HB = JSON.parse(await readFile(new URL('../../src/data/hitboxes.json', import.meta.url), 'utf8'));
function boxSVG(b, stroke, fill, sw) {
  const paint = `fill="${fill}" fill-opacity="0.15" stroke="${stroke}" stroke-width="${sw}"`;
  if (b.type === 'rect') return `<rect x="${HERO.px + b.x}" y="${HERO.py + b.y}" width="${b.w}" height="${b.h}" ${paint}/>`;
  const cx = HERO.px + b.cx, cy = HERO.py + b.cy;
  if (!b.arc) return `<circle cx="${cx}" cy="${cy}" r="${b.r}" ${paint}/>`;
  // arc＝[起, 迄] 度：0＝正前方、90＝正上方；SVG 的 y 朝下
  const pt = (d) => `${cx + b.r * Math.cos((d * Math.PI) / 180)} ${cy - b.r * Math.sin((d * Math.PI) / 180)}`;
  const large = b.arc[1] - b.arc[0] > 180 ? 1 : 0;
  return `<path d="M ${cx} ${cy} L ${pt(b.arc[0])} A ${b.r} ${b.r} 0 ${large} 0 ${pt(b.arc[1])} Z" ${paint}/>`;
}
function overlayDoc(action, meta) {
  const attack = meta.phase === 'active' && HB.attacks[HB.byAction[action]];
  let s = `<line x1="0" y1="${HERO.py}" x2="${HERO.w}" y2="${HERO.py}" stroke="#8a97a6" stroke-width="1.2"/>` +
    `<path d="M ${HERO.px - 9} ${HERO.py} H ${HERO.px + 9} M ${HERO.px} ${HERO.py - 9} V ${HERO.py + 9}" stroke="#e0218a" stroke-width="2"/>` +
    boxSVG(HB.hurtbox, '#2f6fde', 'none', 1.4);
  if (attack) s += boxSVG(attack, '#e5383b', '#e5383b', 2);
  return svgDoc(HERO.w, HERO.h, s);
}
const CROP = { x: 124, y: 162, w: 520, h: 350 };
async function heroCell(fr, action, outW, overlay = true) {
  const layers = [{ input: fr.png }];
  if (fr.fxPng) layers.push({ input: fr.fxPng });
  if (overlay) layers.push({ input: Buffer.from(overlayDoc(action, fr.meta)) });
  const full = await sharp({ create: { width: HERO.w * SCALE, height: HERO.h * SCALE, channels: 4, background: '#eef1f4' } })
    .composite(layers).png().toBuffer();
  return sharp(full)
    .extract({ left: CROP.x * SCALE, top: CROP.y * SCALE, width: CROP.w * SCALE, height: CROP.h * SCALE })
    .resize({ width: outW }).png().toBuffer();
}
const text = (x, y, s, size = 14, color = '#333', weight = 'normal') =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}">${s}</text>`;
const textLayer = (w, h, body) => ({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`), left: 0, top: 0 });
const onBg = (buf, bg = '#eef1f4') => sharp(buf).flatten({ background: bg }).png().toBuffer();

async function sheets(rendered, fxPngs, portrait, cutinPortrait) {
  // 全部動作總表
  {
    const cw = 260, ch = Math.round((cw * CROP.h) / CROP.w), gap = 8, labelW = 140;
    const names = Object.keys(rendered);
    const cols = Math.max(...names.map((k) => rendered[k].length));
    const W = labelW + gap + cols * (cw + gap), H = gap + names.length * (ch + gap);
    const comps = [];
    let t = '';
    for (const [row, name] of names.entries()) {
      const y = gap + row * (ch + gap);
      t += text(10, y + ch / 2 + 6, name, 17, '#222', 'bold');
      for (const [i, fr] of rendered[name].entries()) {
        const x = labelW + gap + i * (cw + gap);
        comps.push({ input: await heroCell(fr, name, cw), left: x, top: y });
        t += text(x + 6, y + 16, `${fr.meta.file}${fr.meta.phase ? ' ' + fr.meta.phase : ''} x${fr.meta.hold}`, 12, '#555');
      }
    }
    comps.push(textLayer(W, H, t));
    await mkdir(path.join(OUT, '_preview'), { recursive: true });
    await sharp({ create: { width: W, height: H, channels: 4, background: '#ffffff' } })
      .composite(comps).png().toFile(path.join(OUT, '_preview', 'sheet_hero.png'));
  }
  // 精選一覽
  {
    const pick = [
      ['idle', 0], ['walk', 0], ['run', 2], ['jump', 1], ['double_jump', 1], ['doze', 0],
      ['x1', 0], ['x1', 1], ['x2', 2], ['x3', 2], ['c_dash', 1], ['hurt', 0],
      ['a_slash', 1], ['a_slash', 2], ['s_throw', 0], ['s_control', 0], ['d_slash', 2], ['death', 3],
    ];
    const cw = 280, ch = Math.round((cw * CROP.h) / CROP.w), gap = 10, lab = 20, cols = 6;
    const W = gap + cols * (cw + gap);
    const ph = 330, pw = Math.round((ph * PORTRAIT.w) / PORTRAIT.h);
    const rowsY = (r) => gap + r * (ch + lab + gap);
    const H = rowsY(3) + ph + lab + gap;
    const comps = [];
    let t = '';
    for (const [i, [name, f]] of pick.entries()) {
      const x = gap + (i % cols) * (cw + gap), y = rowsY(Math.floor(i / cols));
      const fr = rendered[name][f];
      comps.push({ input: await heroCell(fr, name, cw), left: x, top: y });
      t += text(x + 4, y + ch + 15, `${fr.meta.file}${fr.meta.phase === 'active' ? '（判定幀）' : ''}`, 13, '#333');
    }
    const y4 = rowsY(3);
    for (const [i, [label, e]] of Object.entries(EXPRESSIONS).entries()) {
      const full = await sharp({ create: { width: PORTRAIT.w * SCALE, height: PORTRAIT.h * SCALE, channels: 4, background: '#eef1f4' } })
        .composite([{ input: portrait.body }, { input: portrait[e.eyes] }, { input: portrait[e.mouth] }]).png().toBuffer();
      const x = gap + i * (pw + gap);
      comps.push({ input: await sharp(full).resize({ height: ph }).png().toBuffer(), left: x, top: y4 });
      t += text(x + 4, y4 + ph + 15, `portrait ${label}`, 13, '#333');
    }
    let ex = gap + 4 * (pw + gap) + 10;
    comps.push({ input: await sharp(await onBg(cutinPortrait)).resize({ height: 210 }).png().toBuffer(), left: ex, top: y4 });
    t += text(ex + 4, y4 + 210 + 15, 'cutin', 13, '#333');
    const ex2 = ex + 430;
    comps.push({ input: await sharp(await onBg(fxPngs.x3_wave[0])).resize({ width: 140 }).png().toBuffer(), left: ex2, top: y4 });
    comps.push({ input: await sharp(await onBg(fxPngs.d_storm[0])).resize({ width: 140 }).png().toBuffer(), left: ex2 + 150, top: y4 });
    t += text(ex2 + 4, y4 + 155, 'x3_wave', 13, '#333') + text(ex2 + 154, y4 + 155, 'd_storm', 13, '#333');
    comps.push({ input: await sharp(await onBg(fxPngs.s_sword[0])).resize({ width: 190 }).png().toBuffer(), left: ex, top: y4 + 240 });
    t += text(ex + 4, y4 + 300, 's_sword', 13, '#333');
    comps.push(textLayer(W, H, t));
    await sharp({ create: { width: W, height: H, channels: 4, background: '#ffffff' } })
      .composite(comps).png().toFile(path.join(OUT, '_preview', 'overview.png'));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
