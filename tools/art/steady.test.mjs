import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { STEADY, steadyFrames } from './steady.mjs';

// 假的走路圖：頭與軀幹（有花紋）照 [0, 6, -8] 上下跳，腳不動；避開左邊跟著身體動的劍
const W = 1536, H = 1024, BOB = [0, 6, -8, 0, 6, -8], HOLD = [5, 5, 3, 5, 5, 3];
let tmp, pics;
beforeAll(async () => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'steady-test-'));
  pics = await Promise.all(BOB.map(async (dy, i) => {
    const file = path.join(tmp, `${i}.png`);
    const data = Buffer.alloc(W * H * 4);
    const box = (y0, y1, move) => {
      for (let y = y0; y < y1; y++) for (let x = 660; x < 900; x++) data.set([(x * 7) % 256, (y * 5) % 256, (x * y) % 256, 255], ((y + move) * W + x) * 4);
    };
    box(500, 860, dy);
    box(955, 984, 0);
    await sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toFile(file);
    return { file, hold: HOLD[i] };
  }));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

test('每個 tick 一張；頭的起伏變小、一格最多動 1 px（遊戲的大小），腳完全不動', async () => {
  const frames = await steadyFrames(pics, STEADY['hero/walk']);
  expect(frames.map((f) => f.from)).toEqual(HOLD.flatMap((n, i) => Array(n).fill(i)));
  const tops = frames.map(({ data }) => {
    let y = 0;
    while (data[(y * W + 750) * 4 + 3] < 128) y++;
    return y / 2;
  });
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(4);
  tops.forEach((y, i) => expect(Math.abs(y - tops[(i + 1) % tops.length])).toBeLessThanOrEqual(1));
  const feet = ({ data }) => data.subarray(955 * W * 4, 984 * W * 4);
  for (const f of frames) expect(feet(f).equals(feet(frames[0]))).toBe(true);
});
