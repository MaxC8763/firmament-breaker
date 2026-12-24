#!/usr/bin/env node
/**
 * 把一張動作表切成單張：
 *   npm run art:sheet -- <動作表.png> --to enemies/slime --actions idle,move --height 100 --out <資料夾>
 *   --height  第 1 格的圖在遊戲裡的高度（1x）；整張表用算出來的同一個縮放值
 *   --scale   直接指定縮放值：同一隻的其他動作表要用第一張印出來的值，大小才會一致
 *   --shift   整組往右移幾 px（1x，負的往左）：耳朵、尾巴很長時重心會偏，用它把身體移回中間
 *   --grid    2x2＝2 欄 × 2 列、每格 3:2，給體型很寬的怪物；沒給就是 3 欄 × 2 列、每格正方形
 *   --as-drawn 左右照格子裡畫的位置擺，不對齊重心：甩頭這種腳不動、只有上半身動的動作用，腳才不會滑
 *
 * 格子由左到右、由上到下。每個動作幾格、檔名、畫布與 pivot 都照 art/placeholder/ 的 meta.json。
 * 透明底直接用，不透明的把四角的純色當底色去掉。貼地的格：最下緣對齊 pivot 的高度、重心對齊 pivot 的左右；
 * 不貼地的（飛行的球）：格子的中心對齊 pivot。左右超出畫布但放得下的，往內推。有任何一格不對就報錯，什麼都不輸出。
 */
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { measure } from './pipeline.mjs';

/** 動作表的版面：[欄, 列, 每格的寬是高的幾倍] */
const GRIDS = { '3x2': [3, 2, 1], '2x2': [2, 2, 1.5] };
/** 和底色差這麼多以內就是底色 */
const KEY_NOISE = 40;
const dist = (d, i, k) => Math.hypot(d[i] - k[0], d[i + 1] - k[1], d[i + 2] - k[2]);

/** 去掉純色底：直接改 data 的 RGBA。底色旁邊的像素是描邊和底色混在一起，照混合的比例變半透明，並扣掉底色的部分 */
function removeBackground(data, width, height) {
  const corners = [0, width - 1, (height - 1) * width, height * width - 1].map((p) => p * 4);
  if (corners.every((i) => data[i + 3] === 0)) return;
  const key = [...data.subarray(0, 3)];
  if (corners.some((i) => data[i + 3] < 255 || dist(data, i, key) > KEY_NOISE)) throw new Error('四個角的顏色不一樣：背景要是透明或單一純色');
  const src = Buffer.from(data);
  const d = new Float32Array(width * height);
  for (let p = 0; p < d.length; p++) d[p] = dist(src, p * 4, key);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      if (d[p] < KEY_NOISE) {
        data.fill(0, i, i + 4);
        continue;
      }
      let near = false;
      let far = d[p];
      for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v++)
        for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u++) {
          const q = d[v * width + u];
          if (q < KEY_NOISE) near = true;
          if (q > far) far = q;
        }
      if (!near) continue;
      const a = d[p] / far;
      for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round((src[i + c] - (1 - a) * key[c]) / a)));
      data[i + 3] = Math.round(a * 255);
    }
}

/** 不透明部分的左右重心 */
function centerX(data, width, height) {
  let sum = 0;
  let n = 0;
  for (let p = 0; p < width * height; p++) {
    const a = data[p * 4 + 3];
    sum += a * ((p % width) + 0.5);
    n += a;
  }
  return sum / n;
}

export async function cutSheet({ file, to, actions, height, scale, shift = 0, asDrawn = false, grid = '3x2', outDir, placeholderDir }) {
  const out = path.resolve(outDir);
  if (/[\\/]art[\\/]export([\\/]|$)/i.test(out)) throw new Error(`拒絕輸出到 ${out}：art/export 是手繪圖的資料夾`);
  if (!Object.hasOwn(GRIDS, grid)) throw new Error(`沒有 ${grid} 這種版面，只有 ${Object.keys(GRIDS).join('、')}`);
  const [cols, rows, ratio] = GRIDS[grid];
  if (!scale === !height) throw new Error('--height 和 --scale 要給其中一個');

  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [cw, ch] = [info.width / cols, info.height / rows];
  if (cw !== ch * ratio || !Number.isInteger(cw)) throw new Error(`動作表是 ${info.width}×${info.height}，切不出 ${cols} 欄 ${rows} 列、${ratio}:1 的格子`);
  removeBackground(data, info.width, info.height);

  const frames = actions.flatMap((action) => {
    const meta = JSON.parse(readFileSync(path.join(placeholderDir, to, action, 'meta.json'), 'utf8'));
    return meta.frames.map((f) => ({ name: `${to}/${action}/${f.file}.png`, grounded: f.grounded, meta }));
  });
  if (frames.length > cols * rows) throw new Error(`${actions.join('、')} 共 ${frames.length} 格，一張表只有 ${cols * rows} 格`);

  const cells = [];
  for (let i = 0; i < cols * rows; i++) {
    const cell = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      const from = ((Math.floor(i / cols) * ch + y) * info.width + (i % cols) * cw) * 4;
      data.copy(cell, y * cw * 4, from, from + cw * 4);
    }
    const { bounds, edge } = measure(cell, cw, ch);
    if (i >= frames.length) {
      if (bounds) throw new Error(`第 ${i + 1} 格應該留空：${actions.join('、')} 只有 ${frames.length} 格`);
      continue;
    }
    if (!bounds) throw new Error(`第 ${i + 1} 格是空的`);
    if (edge) throw new Error(`第 ${i + 1} 格的圖碰到格邊，可能跨格了`);
    cells.push({ cell, bounds });
  }

  const s = scale ?? (height * frames[0].meta.scale) / (cells[0].bounds[3] - cells[0].bounds[1]);
  const size = [Math.round(cw * s), Math.round(ch * s)];
  const images = [];
  for (const [i, { cell, bounds }] of cells.entries()) {
    const { name, grounded, meta } = frames[i];
    const [w, h] = meta.canvas.map((v) => v * meta.scale);
    const [px, py] = meta.pivot.map((v) => v * meta.scale);
    const wanted = Math.round(px + shift * meta.scale - (grounded && !asDrawn ? centerX(cell, cw, ch) : cw / 2) * s);
    const [min, max] = [Math.ceil(-bounds[0] * s), Math.floor(w - bounds[2] * s)];
    const left = min > max ? wanted : Math.min(max, Math.max(min, wanted));
    const top = Math.round(py - (grounded ? bounds[3] : ch / 2) * s);
    const [l, t, r, b] = [left + bounds[0] * s, top + bounds[1] * s, left + bounds[2] * s, top + bounds[3] * s];
    if (l < 0 || t < 0 || r > w || b > h) throw new Error(`第 ${i + 1} 格縮放後超出畫布 ${w}×${h}`);
    // 格子的空白部分可能超出畫布：先放進夠大的底，再裁成畫布
    const pad = Math.max(...size);
    const big = await sharp({ create: { width: w + pad * 2, height: h + pad * 2, channels: 4, background: '#0000' } })
      .composite([{ input: await sharp(cell, { raw: { width: cw, height: ch, channels: 4 } }).resize(...size, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(), left: left + pad, top: top + pad }])
      .png()
      .toBuffer();
    images.push({ name, png: await sharp(big).extract({ left: pad, top: pad, width: w, height: h }).png().toBuffer() });
  }
  for (const { name, png } of images) {
    mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    await sharp(png).toFile(path.join(out, name));
  }
  return { scale: s, files: images.map((i) => i.name) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: { to: { type: 'string' }, actions: { type: 'string' }, height: { type: 'string' }, scale: { type: 'string' }, shift: { type: 'string' }, 'as-drawn': { type: 'boolean' }, grid: { type: 'string' }, out: { type: 'string' } },
  });
  if (positionals.length !== 1 || !v.to || !v.actions || !v.out) {
    console.error('用法：npm run art:sheet -- <動作表.png> --to enemies/slime --actions idle,move --height 100 --out <資料夾>');
    process.exit(2);
  }
  try {
    const { scale, files } = await cutSheet({
      file: positionals[0], to: v.to, actions: v.actions.split(','), outDir: v.out, placeholderDir: 'art/placeholder',
      height: v.height && Number(v.height), scale: v.scale && Number(v.scale), shift: Number(v.shift ?? 0), asDrawn: v['as-drawn'], grid: v.grid,
    });
    console.log(`切出 ${files.length} 張 → ${path.resolve(v.out)}；縮放值 ${scale}（同一隻的其他動作表用 --scale 帶同一個值）`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
