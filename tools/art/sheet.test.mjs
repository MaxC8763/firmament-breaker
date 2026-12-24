import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { cutSheet } from './sheet.mjs';

const CELL = 512;
const CANVAS = { canvas: [256, 256], pivot: [128, 236], scale: 2 };
const frames = (action, n, grounded = true) => Array.from({ length: n }, (_, i) => ({ file: `${action}_0${i}`, hold: 1, grounded }));

let tmp, placeholderDir, outDir;
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'sheet-test-'));
  placeholderDir = path.join(tmp, 'placeholder');
  outDir = path.join(tmp, 'out');
  meta('idle', 2);
  meta('move', 4);
  meta('hurt', 2);
  meta('death', 3);
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

function meta(action, n, grounded = true, pivot = CANVAS.pivot) {
  const dir = path.join(placeholderDir, 'enemies/slime', action);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ ...CANVAS, pivot, frames: frames(action, n, grounded) }));
}

/** 假動作表：每格一個深色描邊的圓角方塊，[x, y, w, h] 是格子裡的位置；bg 沒給就是透明底 */
async function sheet(boxes, bg, { width = CELL * 3, height = CELL * 2 } = {}) {
  const file = path.join(tmp, 'sheet.png');
  const rects = boxes.map((b, i) => b && `<rect x="${(i % 3) * CELL + b[0]}" y="${Math.floor(i / 3) * CELL + b[1]}" width="${b[2]}" height="${b[3]}" rx="40" fill="#7cc8f0" stroke="#28284f" stroke-width="10"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${rects.filter(Boolean).join('')}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}
const BOX = [106, 100, 300, 300];
const SIX = [BOX, [106, 160, 300, 240], [90, 60, 300, 300], BOX, BOX, BOX];

const cut = (file, opts = {}) => cutSheet({ file, to: 'enemies/slime', actions: ['idle', 'move'], height: 100, outDir, placeholderDir, ...opts });

async function pixels(rel) {
  const { data, info } = await sharp(path.join(outDir, 'enemies/slime', rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = { left: info.width, right: -1, top: info.height, bottom: -1 };
  const seen = [];
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const p = data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4);
      if (p[3] > 8) seen.push([...p]);
      if (p[3] < 128) continue;
      Object.assign(box, { left: Math.min(box.left, x), right: Math.max(box.right, x + 1), top: Math.min(box.top, y), bottom: Math.max(box.bottom, y + 1) });
    }
  return { size: [info.width, info.height], box, seen };
}

describe('切動作表', () => {
  test.each([['透明底', undefined], ['洋紅底', '#ff00ff'], ['青色底', '#00ffff']])('%s：格數、檔名、尺寸都對，腳底落在 pivot 的高度，邊緣沒有底色', async (_, bg) => {
    await cut(await sheet(SIX, bg));
    expect(readdirSync(path.join(outDir, 'enemies/slime/idle'))).toEqual(['idle_00.png', 'idle_01.png']);
    expect(readdirSync(path.join(outDir, 'enemies/slime/move'))).toEqual(['move_00.png', 'move_01.png', 'move_02.png', 'move_03.png']);
    for (const rel of ['idle/idle_00.png', 'idle/idle_01.png', 'move/move_00.png', 'move/move_03.png']) {
      const { size, box, seen } = await pixels(rel);
      expect(size).toEqual([512, 512]);
      expect(Math.abs(box.bottom - 236 * 2)).toBeLessThanOrEqual(2);
      expect(Math.abs((box.left + box.right) / 2 - 256)).toBeLessThanOrEqual(2);
      // 圖裡只有藍色與深藍色：帶著底色的像素，離這兩個顏色的連線很遠
      const [a, b] = [[0x7c, 0xc8, 0xf0], [0x28, 0x28, 0x4f]];
      const ab = b.map((v, i) => v - a[i]);
      const off = seen.filter((p) => p[3] > 40).map((p) => {
        const t = Math.max(0, Math.min(1, ab.reduce((n, v, i) => n + v * (p[i] - a[i]), 0) / ab.reduce((n, v) => n + v * v, 0)));
        return Math.hypot(...ab.map((v, i) => p[i] - a[i] - v * t));
      });
      expect(Math.max(...off)).toBeLessThan(40);
    }
  });

  test('一張表用同一個縮放值：第 1 格縮到指定的高度，其他格照原本的比例；也可以直接指定縮放值', async () => {
    const file = await sheet(SIX);
    const { scale } = await cut(file);
    const h = async (rel) => pixels(rel).then(({ box }) => box.bottom - box.top);
    expect(Math.abs((await h('idle/idle_00.png')) - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs((await h('idle/idle_01.png')) - 200 * (250 / 310))).toBeLessThanOrEqual(2);
    await cut(file, { height: undefined, scale: scale / 2 });
    expect(Math.abs((await h('idle/idle_00.png')) - 100)).toBeLessThanOrEqual(2);
  });

  test('可以不對齊重心、照格子裡的左右位置擺：每格的差距和原圖一樣', async () => {
    const file = await sheet(SIX);
    const left = async (rel) => pixels(rel).then(({ box }) => box.left);
    const { scale } = await cut(file, { asDrawn: true });
    expect(Math.abs((await left('idle/idle_00.png')) - (256 + (101 - CELL / 2) * scale))).toBeLessThanOrEqual(2);
    expect(Math.abs((await left('idle/idle_00.png')) - (await left('move/move_00.png')) - 16 * scale)).toBeLessThanOrEqual(2);
  });

  test('可以整組往左右移；移完超出畫布但放得下的，往內推到剛好不超出', async () => {
    const file = await sheet(SIX);
    await cut(file, { shift: -20 });
    const { box } = await pixels('idle/idle_00.png');
    expect(Math.abs((box.left + box.right) / 2 - (256 - 40))).toBeLessThanOrEqual(2);
    await cut(file, { shift: -100 });
    const pushed = await pixels('idle/idle_00.png');
    expect(pushed.box.left).toBeLessThanOrEqual(2);
    expect(Math.abs(pushed.box.right - pushed.box.left - (box.right - box.left))).toBeLessThanOrEqual(1);
  });

  test('不貼地的圖（飛行的球）用格子的中心對齊 pivot；同一張表裡貼地的照樣對齊地面', async () => {
    meta('bullet', 2, false, [128, 128]);
    meta('splash', 3, true, [128, 150]);
    await cut(await sheet([[156, 156, 200, 200], [156, 156, 200, 200], [156, 256, 200, 100], [156, 256, 200, 100], [156, 256, 200, 100], null]), { actions: ['bullet', 'splash'], height: 50 });
    const { box } = await pixels('bullet/bullet_00.png');
    expect(Math.abs((box.top + box.bottom) / 2 - 256)).toBeLessThanOrEqual(1);
    const splash = await pixels('splash/splash_00.png');
    expect(Math.abs(splash.box.bottom - 300)).toBeLessThanOrEqual(1);
  });

  test('用不到的格要留空；出錯時說明是哪一格，而且什麼都不輸出', async () => {
    const five = { actions: ['hurt', 'death'] };
    await cut(await sheet([...SIX.slice(0, 5), null]), five);
    rmSync(outDir, { recursive: true });
    await expect(sheet(SIX).then((f) => cut(f, five))).rejects.toThrow('第 6 格應該留空');
    await expect(sheet([BOX, BOX, null, BOX, BOX, BOX]).then((f) => cut(f))).rejects.toThrow('第 3 格是空的');
    await expect(sheet([BOX, [300, 100, 300, 300], null, BOX, BOX, BOX]).then((f) => cut(f))).rejects.toThrow('第 2 格的圖碰到格邊');
    await expect(sheet(SIX).then((f) => cut(f, { height: 240 }))).rejects.toThrow('第 1 格縮放後超出畫布');
    await expect(sheet(SIX, undefined, { width: 1000 }).then((f) => cut(f))).rejects.toThrow('1000×1024');
    expect(existsSync(outDir)).toBe(false);
  });

  describe('2 欄 2 列、3:2 的格子（體型很寬的怪物）', () => {
    const WIDE = [768, 512];
    async function wide(boxes, size = [1536, 1024]) {
      const file = path.join(tmp, 'wide.png');
      const rects = boxes.map((b, i) => b && `<rect x="${(i % 2) * WIDE[0] + b[0]}" y="${Math.floor(i / 2) * WIDE[1] + b[1]}" width="${b[2]}" height="${b[3]}" rx="40" fill="#7cc8f0"/>`);
      await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}">${rects.filter(Boolean).join('')}</svg>`)).png().toFile(file);
      return file;
    }
    const FOUR = [[134, 100, 500, 300], [84, 200, 600, 200], [234, 60, 300, 400], [84, 260, 600, 200]];
    const opts = { grid: '2x2', actions: ['move'], height: 100 };

    test('格數、檔名對，每一格的腳底都落在 pivot 的高度、左右置中，用同一個縮放值', async () => {
      const { files, scale } = await cut(await wide(FOUR), opts);
      expect(files).toEqual([0, 1, 2, 3].map((i) => `enemies/slime/move/move_0${i}.png`));
      expect(scale).toBeCloseTo(200 / 300);
      for (const [i, [, , w, h]] of FOUR.entries()) {
        const { box } = await pixels(`move/move_0${i}.png`);
        expect(Math.abs(box.bottom - 236 * 2)).toBeLessThanOrEqual(2);
        expect(Math.abs((box.left + box.right) / 2 - 256)).toBeLessThanOrEqual(2);
        expect(Math.abs(box.right - box.left - w * scale)).toBeLessThanOrEqual(2);
        expect(Math.abs(box.bottom - box.top - h * scale)).toBeLessThanOrEqual(2);
      }
    });

    test('跨格、少一格、尺寸不對、不認得的版面都報錯，什麼都不輸出', async () => {
      await expect(wide([[400, 100, 500, 300], ...FOUR.slice(1)]).then((f) => cut(f, opts))).rejects.toThrow('第 1 格的圖碰到格邊');
      await expect(wide([...FOUR.slice(0, 3), null]).then((f) => cut(f, opts))).rejects.toThrow('第 4 格是空的');
      await expect(wide(FOUR, [1500, 1024]).then((f) => cut(f, opts))).rejects.toThrow('1500×1024');
      await expect(wide(FOUR).then((f) => cut(f, { ...opts, grid: '4x1' }))).rejects.toThrow('4x1');
      expect(existsSync(outDir)).toBe(false);
    });
  });

  test('不寫進 art/export', async () => {
    const file = await sheet(SIX);
    for (const dir of ['art/export', 'art/export/enemies', 'ART/Export']) await expect(cut(file, { outDir: path.join(tmp, dir) })).rejects.toThrow('art/export');
    expect(existsSync(path.join(tmp, 'art'))).toBe(false);
  });
});
