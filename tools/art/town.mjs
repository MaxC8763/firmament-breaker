#!/usr/bin/env node
/**
 * 把城鎮的原圖切成遊戲用的圖：
 *   npm run art:town -- <原圖資料夾> [--out assets/town]
 *
 * 每一格切到剛好貼著圖的邊，所以圖的最下緣就是腳底、左右置中就是圖的中間，遊戲只要放在地面上。
 * 換圖就是換掉原圖再跑一次。空的格子、碰到格邊的圖都報錯，什麼都不輸出。
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { measure } from './pipeline.mjs';

/** 原圖 → [欄, 列, 每一格輸出的檔名]；格子由左到右、由上到下，沒寫的格要是空的 */
export const SHEETS = {
  salgia_npc_a: [2, 2, ['npc_innkeeper', 'npc_herbalist', 'npc_griller', 'npc_coach']],
  salgia_npc_b: [2, 2, ['npc_miner_girl', 'npc_berry_boy', 'npc_sleeper']],
};

export async function cutTown(rawDir, outDir, sheets = SHEETS) {
  const images = [];
  for (const [sheet, [cols, rows, names]] of Object.entries(sheets)) {
    const { data, info } = await sharp(path.join(rawDir, `${sheet}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const raw = { width: info.width, height: info.height, channels: 4 };
    const [w, h] = [info.width / cols, info.height / rows];
    for (let i = 0; i < cols * rows; i++) {
      const where = `${sheet} 第 ${i + 1} 格`;
      const cell = { left: (i % cols) * w, top: Math.floor(i / cols) * h, width: w, height: h };
      const { bounds, edge } = measure(await sharp(data, { raw }).extract(cell).raw().toBuffer(), w, h);
      if (!names[i]) {
        if (bounds) throw new Error(`${where}應該是空的`);
        continue;
      }
      if (!bounds) throw new Error(`${where}是空的`);
      if (edge) throw new Error(`${where}的圖碰到格邊，可能跨格了`);
      const [left, top, right, bottom] = bounds;
      const rect = { left: cell.left + left, top: cell.top + top, width: right - left, height: bottom - top };
      images.push({ name: `${names[i]}.webp`, size: [rect.width, rect.height], webp: await sharp(data, { raw }).extract(rect).webp({ quality: 92, alphaQuality: 100 }).toBuffer() });
    }
  }
  mkdirSync(outDir, { recursive: true });
  for (const { name, webp } of images) await sharp(webp).toFile(path.join(outDir, name));
  return images.map(({ name, size }) => `${name} ${size.join('×')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: 'assets/town' } } });
  if (positionals.length !== 1) {
    console.error('用法：npm run art:town -- <原圖資料夾> [--out assets/town]');
    process.exit(2);
  }
  try {
    console.log((await cutTown(positionals[0], values.out)).join('\n'));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
