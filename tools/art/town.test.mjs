import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import meta from '../../art/placeholder/enemies/dummy/idle/meta.json';
import { cutTown, SCENE, SHEETS } from './town.mjs';

// Windows 上 sharp 的快取會握著檔案不放，暫存資料夾刪不掉
sharp.cache(false);

let tmp, raw, assets, exportDir;
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'town-test-'));
  [raw, assets, exportDir] = ['raw', 'assets', 'export'].map((d) => path.join(tmp, d));
  mkdirSync(raw);
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

/** 一張透明的原圖，rects＝[左, 上, 寬, 高] 的不透明方塊 */
const sheet = (name, rects) =>
  sharp({ create: { width: 200, height: 200, channels: 4, background: '#0000' } })
    .composite(rects.map(([left, top, width, height]) => ({ left, top, input: { create: { width, height, channels: 4, background: '#c06030' } } })))
    .png()
    .toFile(path.join(raw, `${name}.png`));
const cut = (sheets, scene = {}) => cutTown(raw, { assets, exportDir }, sheets, scene);

describe('切城鎮的圖', () => {
  test('每一格切到剛好貼著圖的邊；背景與地面照原檔複製', async () => {
    await sheet('props', [[10, 20, 30, 60], [120, 110, 50, 70]]);
    await cut({ props: [2, 2, ['a', null, null, 'b']] }, { props: 'backgrounds/town_far.png' });
    expect(readdirSync(path.join(assets, 'town')).sort()).toEqual(['a.webp', 'b.webp']);
    const size = async (f) => sharp(path.join(assets, f)).metadata().then((m) => [m.width, m.height]);
    expect(await size('town/a.webp')).toEqual([30, 60]);
    expect(await size('town/b.webp')).toEqual([50, 70]);
    expect(await size('backgrounds/town_far.png')).toEqual([200, 200]);
  });

  test('木樁放進敵人的圖：畫布和佔位圖一樣，腳底在定位點上、左右置中', async () => {
    await sheet('props', [[60, 40, 100, 150]]);
    await cut({ props: [1, 1, ['dummy']] });
    const { data, info } = await sharp(path.join(exportDir, 'enemies/dummy/idle/idle_00.png')).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual(meta.canvas.map((n) => n * meta.scale));
    const solid = (x, y) => data[(y * info.width + x) * 4 + 3] > 128;
    const [px, py] = meta.pivot.map((n) => n * meta.scale);
    expect([solid(px, py - 2), solid(px, py + 2)]).toEqual([true, false]);
    // 原圖 100 寬，遊戲裡 0.6 倍、圖檔是兩倍大：左右各 60
    expect([solid(px - 58, py - 20), solid(px + 57, py - 20), solid(px - 63, py - 20), solid(px + 62, py - 20)]).toEqual([true, true, false, false]);
    expect(existsSync(path.join(assets, 'town/dummy.webp'))).toBe(false);
  });

  test.each([
    ['該有圖的格是空的', [], ['a'], /第 1 格是空的/],
    ['該空的格有圖', [[10, 10, 20, 20]], [null], /第 1 格應該是空的/],
    ['圖碰到格邊', [[0, 10, 20, 20]], ['a'], /第 1 格的圖碰到格邊/],
  ])('%s：報錯，什麼都不輸出', async (_, rects, names, message) => {
    await sheet('props', rects);
    await expect(cut({ props: [1, 1, names] })).rejects.toThrow(message);
    expect([existsSync(assets), existsSync(exportDir)]).toEqual([false, false]);
  });

  test('該有的圖都在遊戲裡，沒有多的', () => {
    const names = Object.values(SHEETS).flatMap(([, , n]) => n).filter((n) => n && n !== 'dummy');
    const root = path.resolve(import.meta.dirname, '../../assets');
    expect(readdirSync(path.join(root, 'town')).sort()).toEqual(names.map((n) => `${n}.webp`).sort());
    for (const file of Object.values(SCENE)) expect(existsSync(path.join(root, file)), file).toBe(true);
  });
});
