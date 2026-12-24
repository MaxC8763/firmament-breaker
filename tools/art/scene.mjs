#!/usr/bin/env node
/**
 * 把森林的背景、地面、平台、擺設各混入一部分紅黑色，存成 assets/ 的 forest_void_*：
 *   npm run art:scene
 * 換掉森林的原圖之後重跑一次。一個像素一個像素換顏色，左右可重複的圖換完還是接得起來。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { toVoid } from './void.mjs';

const ASSETS = fileURLToPath(new URL('../../assets/', import.meta.url));
/** [原圖, 產生的圖] */
export const SCENE = [
  ['backgrounds/forest_far.png', 'backgrounds/forest_void_far.png'],
  ['backgrounds/forest_mid.png', 'backgrounds/forest_void_mid.png'],
  ['terrain/common_grass_ground.png', 'terrain/forest_void_ground.png'],
  ['terrain/common_grass_platform.png', 'terrain/forest_void_platform.png'],
  ['props/forest_props.png', 'props/forest_void_props.png'],
].map((pair) => pair.map((f) => path.join(ASSETS, f)));
/** 混入多少紅黑色：一半左右，還看得出原本的森林 */
const MIX = { amount: 0.55, eyes: false };
const BODY = 0.9;

export const pixels = (file) => sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
export async function voidScene(file) {
  const { data, info } = await pixels(file);
  return { data: toVoid(data, BODY, MIX), info };
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  for (const [from, to] of SCENE) {
    const { data, info } = await voidScene(from);
    await sharp(data, { raw: info }).png({ compressionLevel: 9 }).toFile(to);
    console.log(path.relative(ASSETS, to));
  }
}
