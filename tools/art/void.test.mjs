import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { buildArt } from './pipeline.mjs';
import { FOREST } from '../../src/data/tuning.ts';
import { spawnKinds } from '../../src/entities/pillarLogic.ts';
import { pixels, SCENE, voidScene } from './scene.mjs';
import { toVoid, VOID } from './void.mjs';

const px = (...list) => Buffer.from(list.flat());
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const at = (data, i) => [...data.subarray(i * 4, i * 4 + 4)];

describe('轉成紅黑色', () => {
  test('照原圖的明暗：黑 → 暗紅 → 亮紅；alpha 不變，原本的資料不動', () => {
    const src = px([0, 0, 0, 255], [110, 110, 110, 200], [200, 200, 200, 90], [255, 255, 255, 1], [90, 90, 90, 0]);
    const before = Buffer.from(src);
    const out = toVoid(src, 0.8);
    expect(src.equals(before)).toBe(true);
    for (let i = 0; i < 5; i++) expect(at(out, i)[3]).toBe(at(src, i)[3]);
    const shades = [0, 1, 2, 3].map((i) => at(out, i));
    for (let i = 1; i < 4; i++) expect(lum(shades[i])).toBeGreaterThan(lum(shades[i - 1]));
    for (const [r, g, b] of shades.slice(1)) expect(r).toBeGreaterThan(Math.max(g, b) * 1.4);
    expect(Math.max(...shades[0].slice(0, 3))).toBeLessThan(40);
  });

  test('紅眼睛改成淺色，在暗紅的身體上才看得到', () => {
    const [eye, body] = [0, 1].map((i) => at(toVoid(px([255, 0, 70, 255], [90, 220, 250, 255]), 0.8), i));
    expect(lum(eye)).toBeGreaterThan(200);
    expect(lum(body)).toBeLessThan(80);
  });
});

describe('管線產生紅黑色的怪物', () => {
  let tmp, dirs;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(os.tmpdir(), 'void-test-'));
    dirs = { placeholderDir: path.join(tmp, 'placeholder'), exportDir: path.join(tmp, 'export'), buildDir: path.join(tmp, 'build') };
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const build = () => buildArt({ ...dirs, log: { log() {}, error() {} } });
  const phases = ['startup', 'startup', 'active', 'recovery'];
  const metaOf = (action, extra) => ({
    canvas: [16, 32], pivot: [8, 20], scale: 2, fps: 12, loop: false, ...extra,
    frames: phases.map((phase, i) => ({ file: `${action}_0${i}`, hold: i + 1, grounded: true, phase })),
  });
  /** 一個動作 4 格；邊緣是半透明的，每格的顏色不同 */
  async function action(dir, extra) {
    const name = dir.split('/').at(-1);
    const root = path.join(dirs.placeholderDir, 'enemies', dir);
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'meta.json'), JSON.stringify(metaOf(name, extra)));
    for (let i = 0; i < 4; i++) await draw(path.join(root, `${name}_0${i}.png`), [60 + i * 40, 200, 90]);
  }
  async function draw(file, [r, g, b]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="64"><ellipse cx="16" cy="25" rx="11" ry="15" fill="rgb(${r},${g},${b})"/></svg>`;
    mkdirSync(path.dirname(file), { recursive: true });
    await sharp(Buffer.from(svg)).png().toFile(file);
  }
  const oneX = (key) => sharp(path.join(dirs.buildDir, '1x', `${key}.png`)).ensureAlpha().raw().toBuffer();
  const alphaOf = (data) => data.filter((_, i) => i % 4 === 3);
  const frames = (name) => Object.keys(JSON.parse(readFileSync(path.join(dirs.buildDir, 'game', `${name}.json`), 'utf8')).frames);

  test('每一格都有對應的紅黑圖，alpha 逐像素相同，meta 照抄；會飛的球不轉', async () => {
    for (const kind of ['slime', 'poison_slime', 'horned_rabbit']) await action(`${kind}/idle`);
    await action('poison_slime/bullet');
    await action('poison_slime/splash');
    const m = await build();
    for (const kind of ['slime', 'poison_slime', 'horned_rabbit']) {
      const [from, to] = [`enemies/${kind}/idle`, `enemies/void_${kind}/idle`];
      expect(m.groups[to]).toEqual({ ...m.groups[from], atlas: 'void' });
      for (const { file } of m.groups[from].frames) {
        const [a, b] = await Promise.all([oneX(`${from}/${file}`), oneX(`${to}/${file}`)]);
        expect(alphaOf(b).equals(alphaOf(a))).toBe(true);
        expect(b.equals(a)).toBe(false);
        expect(m.images[`${to}/${file}`]).toEqual({ ...m.images[`${from}/${file}`], group: to });
      }
    }
    expect(Object.keys(m.groups).filter((g) => /void.*(bullet|splash)/.test(g))).toEqual([]);
  });

  test('異空角兔頭目從角兔頭目的圖來：長衝刺只留刨地的格，不要撞暈；自己的圖標了 void 就轉色', async () => {
    for (const a of ['idle', 'charge', 'dizzy']) await action(`rabbit_chief/${a}`);
    await action('void_rabbit/burst', { void: true });
    await action('void_pillar/idle');
    const m = await build();
    expect(m.groups['enemies/void_rabbit/charge'].frames.map((f) => f.file)).toEqual(['charge_00', 'charge_01']);
    expect(m.images['enemies/void_rabbit/charge/charge_02']).toBeUndefined();
    expect(m.groups['enemies/void_rabbit/dizzy']).toBeUndefined();
    // 顏色已經是紅黑色的（沒有標 void）照原圖
    const [r, g] = await oneX('enemies/void_rabbit/burst/burst_00').then((d) => at(d, 12 * 16 + 8));
    expect(r).toBeGreaterThan(g * 2);
    const [pr, pg] = await oneX('enemies/void_pillar/idle/idle_00').then((d) => at(d, 12 * 16 + 8));
    expect(pg).toBeGreaterThan(pr);
  });

  test('史萊姆王和異空系放在一起，不轉色', async () => {
    await action('slime_king/idle');
    const m = await build();
    expect(m.groups['enemies/slime_king/idle'].atlas).toBe('void');
    expect(Object.keys(m.groups)).toEqual(['enemies/slime_king/idle']);
  });

  test('異空系自己一張 atlas，原本怪物那張的格不變；group 寫明在哪一張', async () => {
    await action('slime/idle');
    await action('void_pillar/idle');
    const m = await build();
    expect(frames('foes')).toEqual([0, 1, 2, 3].map((i) => `enemies/slime/idle/idle_0${i}`));
    expect(frames('void').sort()).toEqual(['void_pillar', 'void_slime'].flatMap((k) => [0, 1, 2, 3].map((i) => `enemies/${k}/idle/idle_0${i}`)));
    expect(m.groups['enemies/slime/idle'].atlas).toBe('foes');
    expect(m.groups['enemies/void_pillar/idle'].atlas).toBe('void');
  });

  test('重跑的輸出相同；換掉原圖，紅黑圖跟著變', async () => {
    await action('slime/idle');
    const key = 'enemies/void_slime/idle/idle_00';
    const read = () => ['void.png', 'void.json', 'manifest.json'].map((f) => readFileSync(path.join(dirs.buildDir, 'game', f)));
    await build();
    const first = read();
    const old = await oneX(key);
    await build();
    for (const [i, buf] of read().entries()) expect(buf.equals(first[i])).toBe(true);
    await draw(path.join(dirs.exportDir, 'enemies/slime/idle/idle_00.png'), [20, 30, 60]);
    const m = await build();
    expect(m.images[key].source).toBe('export');
    expect((await oneX(key)).equals(old)).toBe(false);
  });
});

test('自己有圖的那幾組：幾乎透明的雜點清掉，其他像素的 alpha 不變', () => {
  const px = (a) => [200, 100, 100, a];
  const out = toVoid(Buffer.from([px(0), px(7), px(15), px(16), px(255)].flat()), 1, { floor: 16 });
  expect([3, 7, 11, 15, 19].map((i) => out[i])).toEqual([0, 0, 0, 16, 255]);
});

test('半套紅黑的森林和目前的原圖對得上：尺寸與 alpha 相同，原圖換掉要重跑 art:scene', async () => {
  expect(SCENE).toHaveLength(5);
  for (const [from, to] of SCENE) {
    const [want, got, src] = await Promise.all([voidScene(from), pixels(to), pixels(from)]);
    expect([got.info.width, got.info.height]).toEqual([src.info.width, src.info.height]);
    expect(got.data.equals(want.data), to).toBe(true);
    expect(got.data.equals(src.data)).toBe(false);
  }
});

test('異空柱生得出來的每一種怪物都有紅黑色的圖', () => {
  const kinds = spawnKinds(Object.keys(FOREST).map((kind) => ({ kind })));
  expect(kinds).toContain('slime');
  for (const kind of kinds) expect(VOID[`void_${kind}`]?.from).toBe(kind);
});
