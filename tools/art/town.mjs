#!/usr/bin/env node
/**
 * 把城鎮的原圖切成遊戲用的圖：
 *   npm run art:town -- <原圖資料夾> [--assets assets] [--export art/export]
 *
 * 每一格切到剛好貼著圖的邊，所以圖的最下緣就是腳底、左右置中就是圖的中間，遊戲只要放在地面上。
 * 背景與地面照原檔複製；木樁會被打，走敵人的圖那條路，所以放進 art/export。
 * 換圖就是換掉原圖再跑一次。空的格子、碰到格邊的圖都報錯，什麼都不輸出。
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { measure } from './pipeline.mjs';

/** 原圖 → [欄, 列, 每一格輸出的檔名]；格子由左到右、由上到下，沒寫的格要是空的。dummy 是練習用的木樁 */
export const SHEETS = {
  salgia_npc_a: [2, 2, ['npc_innkeeper', 'npc_herbalist', 'npc_griller', 'npc_coach']],
  salgia_npc_b: [2, 2, ['npc_miner_girl', 'npc_berry_boy', 'npc_sleeper']],
  salgia_inn: [1, 1, ['inn']],
  salgia_herb: [1, 1, ['herb_shop']],
  salgia_grill: [1, 1, ['grill']],
  salgia_houses: [2, 1, ['house_yellow', 'house_blue']],
  salgia_props: [3, 2, ['dummy', 'well', 'bench', 'planter', 'lamp', 'berry_baskets']],
};
/** 不用切的整張圖 → assets/ 底下的位置 */
export const SCENE = {
  salgia_far: 'backgrounds/salgia_far.png',
  salgia_mid: 'backgrounds/salgia_mid.png',
  salgia_ground: 'terrain/salgia_ground.png',
};
/** 木樁的畫布、定位點（和佔位圖相同）與遊戲裡的縮放，圖檔是兩倍大 */
const DUMMY = { canvas: [640, 576], pivot: [320, 536], scale: 0.6 * 2 };

const asDummy = async (image) => {
  const { data, info } = await image.png().toBuffer({ resolveWithObject: true });
  const input = await sharp(data).resize(Math.round(info.width * DUMMY.scale)).png().toBuffer();
  const { width, height } = await sharp(input).metadata();
  const [w, h] = DUMMY.canvas;
  return sharp({ create: { width: w, height: h, channels: 4, background: '#0000' } }).composite([{ input, left: Math.round(DUMMY.pivot[0] - width / 2), top: DUMMY.pivot[1] - height }]).png({ compressionLevel: 9 }).toBuffer();
};

export async function cutTown(rawDir, { assets, exportDir }, sheets = SHEETS, scene = SCENE) {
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
      const image = sharp(data, { raw }).extract(rect);
      images.push(
        names[i] === 'dummy'
          ? { file: path.join(exportDir, 'enemies/dummy/idle/idle_00.png'), rect, buffer: await asDummy(image) }
          : { file: path.join(assets, `town/${names[i]}.webp`), rect, buffer: await image.webp({ quality: 92, alphaQuality: 100 }).toBuffer() },
      );
    }
  }
  const dirOf = (file) => (mkdirSync(path.dirname(file), { recursive: true }), file);
  for (const { file, buffer } of images) writeFileSync(dirOf(file), buffer);
  for (const [name, to] of Object.entries(scene)) copyFileSync(path.join(rawDir, `${name}.png`), dirOf(path.join(assets, to)));
  return [...images.map(({ file, rect }) => `${file} ${rect.width}×${rect.height}`), ...Object.values(scene)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { assets: { type: 'string', default: 'assets' }, export: { type: 'string', default: 'art/export' } } });
  if (positionals.length !== 1) {
    console.error('用法：npm run art:town -- <原圖資料夾> [--assets assets] [--export art/export]');
    process.exit(2);
  }
  try {
    console.log((await cutTown(positionals[0], { assets: values.assets, exportDir: values.export })).join('\n'));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
