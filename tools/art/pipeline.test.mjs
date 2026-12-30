import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { pack, packAtlas } from './atlas.mjs';
import { buildArt, measure } from './pipeline.mjs';

// 測試用的小畫布：1x 16×32、腳底 y＝20；檔案一律 2x（32×64）
const META = {
  canvas: [16, 32], pivot: [8, 20], scale: 2, fps: 12, loop: true,
  frames: [{ file: 'a_00', hold: 2, grounded: true }, { file: 'a_01', hold: 1, grounded: true }],
};

let tmp, dirs, errors;
const quiet = { log() {}, error: (m) => errors.push(m) };
const build = () => buildArt({ ...dirs, log: quiet });

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'art-test-'));
  dirs = { placeholderDir: path.join(tmp, 'placeholder'), exportDir: path.join(tmp, 'export'), buildDir: path.join(tmp, 'build') };
  errors = [];
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

function json(rel, obj) {
  const file = path.join(tmp, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(obj));
}

/** 寫一張 2x PNG：不透明的方塊佔 [left, right) × [top, bottom)，預設下緣剛好貼在 2x 的地平線（y＝40） */
async function png(rel, { w = 32, h = 64, left = 8, right = 24, top = 10, bottom = 40 } = {}) {
  const file = path.join(tmp, rel);
  const data = Buffer.alloc(w * h * 4);
  for (let y = top; y < bottom; y++) data.fill(255, (y * w + left) * 4, (y * w + right) * 4);
  mkdirSync(path.dirname(file), { recursive: true });
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toFile(file);
}

async function placeholderAction() {
  json('placeholder/hero/act/meta.json', META);
  await png('placeholder/hero/act/a_00.png');
  await png('placeholder/hero/act/a_01.png');
}

describe('合併 export 與佔位圖', () => {
  test('只有佔位圖：每張的來源都是 placeholder，貼地距離是 0', async () => {
    await placeholderAction();
    const m = await build();
    expect(Object.keys(m.images)).toEqual(['hero/act/a_00', 'hero/act/a_01']);
    for (const img of Object.values(m.images)) expect(img).toMatchObject({ source: 'placeholder', ground: 0 });
    expect(m.errors).toEqual([]);
  });

  test('以單張為單位覆蓋：export 有同路徑同檔名的圖，只換那一張', async () => {
    await placeholderAction();
    await png('export/hero/act/a_01.png');
    const m = await build();
    expect(m.images['hero/act/a_00'].source).toBe('placeholder');
    expect(m.images['hero/act/a_01'].source).toBe('export');
    expect(m.groups['hero/act'].metaFrom).toBe('placeholder');
  });

  test('meta.json 整份覆蓋：export 有 meta.json 就整份用它的', async () => {
    await placeholderAction();
    json('export/hero/act/meta.json', { ...META, loop: false, frames: [{ file: 'a_00', hold: 5, grounded: true }] });
    const m = await build();
    expect(m.groups['hero/act']).toMatchObject({ metaFrom: 'export', loop: false, frames: [{ file: 'a_00', hold: 5 }] });
    expect(Object.keys(m.images)).toEqual(['hero/act/a_00']);
  });

  test('export 的 meta 多畫的檔名以 export 為準', async () => {
    await placeholderAction();
    json('export/hero/act/meta.json', { ...META, frames: [...META.frames, { file: 'a_02', hold: 1, grounded: true }] });
    await png('export/hero/act/a_02.png');
    const m = await build();
    expect(m.images['hero/act/a_02']).toMatchObject({ source: 'export', ground: 0 });
    expect(m.images['hero/act/a_00'].source).toBe('placeholder');
  });

  test('export 的圖尺寸不對：印出錯誤、那張退回佔位圖，其他照常', async () => {
    await placeholderAction();
    await png('export/hero/act/a_00.png', { w: 20, h: 20, right: 10, top: 0, bottom: 10 });
    const m = await build();
    expect(m.images['hero/act/a_00'].source).toBe('placeholder');
    expect(m.errors).toEqual([{ image: 'hero/act/a_00', message: expect.stringContaining('20×20') }]);
    expect(errors.join('\n')).toContain('hero/act/a_00');
  });

  test('_ 開頭的檔案與資料夾一律略過', async () => {
    await placeholderAction();
    json('placeholder/_preview/meta.json', META);
    json('placeholder/hero/_wip/meta.json', META);
    json('placeholder/icon/meta.json', { canvas: [16, 32], scale: 2 });
    await png('placeholder/icon/map_icon.png');
    await png('placeholder/icon/_draft.png');
    const m = await build();
    expect(Object.keys(m.groups)).toEqual(['hero/act', 'icon']);
    expect(Object.keys(m.images)).not.toContain('icon/_draft');
    expect(m.images['icon/map_icon'].source).toBe('placeholder');
  });

  test('往下移 20 px（2x）的手繪：顯示比地平線低 10 px（1x）', async () => {
    await placeholderAction();
    await png('export/hero/act/a_00.png', { top: 30, bottom: 60 });
    const m = await build();
    expect(m.images['hero/act/a_00']).toMatchObject({ source: 'export', ground: 10 });
  });

  test('縮成 1x 寫進 build/1x，並寫出 manifest.json', async () => {
    await placeholderAction();
    await build();
    const meta = await sharp(path.join(dirs.buildDir, '1x/hero/act/a_00.png')).metadata();
    expect([meta.width, meta.height]).toEqual([16, 32]);
    expect(existsSync(path.join(dirs.buildDir, 'manifest.json'))).toBe(true);
  });
});

describe('空中版：hero/<動作>_air 只放圖', () => {
  // 地面版：第 2 格是判定格、帶斬擊特效
  const GROUND = {
    canvas: [16, 32], pivot: [8, 20], scale: 2, fps: 12, loop: false,
    frames: [
      { file: 'x1_00', hold: 1, grounded: true, phase: 'startup' },
      { file: 'x1_01', hold: 2, grounded: true, phase: 'active', fx: 'x1_fx_01' },
    ],
  };

  async function groundAction() {
    json('placeholder/hero/x1/meta.json', GROUND);
    await png('placeholder/hero/x1/x1_00.png');
    await png('placeholder/hero/x1/x1_01.png');
    await png('placeholder/hero/x1/fx/x1_fx_01.png');
  }
  const airImages = async (files) => {
    for (const f of files) await png(`export/hero/x1_air/${f}.png`, { top: 0, bottom: 20 });
  };

  test('meta 照地面版產生：檔名加 _air、不貼地、不帶斬擊特效，其餘照抄', async () => {
    await groundAction();
    await airImages(['x1_air_00', 'x1_air_01']);
    const m = await build();
    expect(m.groups['hero/x1_air']).toEqual({
      ...GROUND,
      metaFrom: 'placeholder',
      atlas: 'art',
      frames: [
        { file: 'x1_air_00', hold: 1, grounded: false, phase: 'startup' },
        { file: 'x1_air_01', hold: 2, grounded: false, phase: 'active' },
      ],
    });
    expect(Object.keys(m.images).filter((k) => k.startsWith('hero/x1_air/'))).toEqual(['hero/x1_air/x1_air_00', 'hero/x1_air/x1_air_01']);
    expect(m.images['hero/x1_air/x1_air_01'].source).toBe('export');
    expect(m.errors).toEqual([]);
  });

  test('缺任何一格就整組不用，記一筆錯誤；地面版照常', async () => {
    await groundAction();
    await airImages(['x1_air_00']);
    const m = await build();
    expect(m.groups['hero/x1_air']).toBeUndefined();
    expect(m.groups['hero/x1'].frames).toHaveLength(2);
    expect(m.errors).toContainEqual({ image: 'hero/x1_air', message: expect.stringContaining('整組不用') });
  });

  test('空中版資料夾裡的 meta.json 不用，照地面版', async () => {
    await groundAction();
    await airImages(['x1_air_00', 'x1_air_01']);
    json('export/hero/x1_air/meta.json', { ...GROUND, frames: [{ file: 'x1_air_00', hold: 9, grounded: false }] });
    const m = await build();
    expect(m.groups['hero/x1_air']).toMatchObject({ metaFrom: 'placeholder', frames: [{ hold: 1 }, { hold: 2 }] });
  });

  test('沒有地面版的 _air 資料夾一律略過', async () => {
    await groundAction();
    await png('export/hero/foo_air/foo_air_00.png');
    json('export/hero/bar_air/meta.json', { ...GROUND, frames: [{ file: 'bar_air_00', hold: 1, grounded: false }] });
    await png('export/hero/bar_air/bar_air_00.png');
    const m = await build();
    expect(Object.keys(m.groups)).toEqual(['hero/x1']);
    expect(m.errors).toEqual([]);
  });
});

describe('貼地距離與不透明範圍', () => {
  /** 1x RGBA，指定的格子 alpha 設成給定值 */
  function raw(w, h, cells) {
    const data = new Uint8Array(w * h * 4);
    for (const [x, y, a] of cells) data[(y * w + x) * 4 + 3] = a;
    return data;
  }

  test('最下緣（alpha ≥ 128）和地平線的距離、不透明範圍；裁切範圍連半透明也算', () => {
    const data = raw(10, 10, [[3, 2, 255], [6, 5, 200], [4, 7, 127]]);
    expect(measure(data, 10, 10, 6)).toEqual({ bounds: [3, 2, 7, 6], trim: [3, 2, 7, 8], edge: false, ground: 0 });
    expect(measure(data, 10, 10, 4).ground).toBe(2);
    expect(measure(data, 10, 10, 8).ground).toBe(-2);
  });

  test('碰到畫布邊緣就標出來', () => {
    expect(measure(raw(10, 10, [[0, 5, 255]]), 10, 10, 6).edge).toBe(true);
    expect(measure(raw(10, 10, [[5, 9, 255]]), 10, 10, 6).edge).toBe(true);
    expect(measure(raw(10, 10, [[9, 0, 255]]), 10, 10, 6).edge).toBe(true);
  });

  test('全透明的圖沒有範圍', () => {
    expect(measure(raw(4, 4, []), 4, 4, 2)).toEqual({ bounds: null, trim: null, edge: false, ground: null });
  });
});

describe('atlas', () => {
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  test('一列一列排：格子不重疊、不超出寬度', () => {
    let seed = 7;
    const rnd = (n) => 1 + ((seed = (seed * 48271) % 2147483647) % n);
    const sizes = Array.from({ length: 60 }, () => ({ w: rnd(300), h: rnd(300) }));
    const { pos, height } = pack(sizes, 1024);
    const rects = sizes.map((s, i) => ({ ...pos[i], ...s }));
    for (const r of rects) expect(r.x + r.w <= 1024 && r.y + r.h <= height).toBe(true);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i], rects[j])).toBe(false);
  });

  test('格數和 manifest 相同、格子不重疊、原始尺寸等於畫布尺寸、像素和 1x 單張相同', async () => {
    json('placeholder/hero/act/meta.json', {
      ...META,
      frames: [...META.frames, { file: 'a_02', hold: 1, grounded: false, fx: 'a_fx_02' }],
    });
    await png('placeholder/hero/act/a_00.png');
    await png('placeholder/hero/act/a_01.png', { left: 0, right: 30 });
    await png('placeholder/hero/act/a_02.png', { top: 0, bottom: 20 });
    await png('placeholder/hero/act/fx/a_fx_02.png', { left: 2, right: 6, top: 2, bottom: 6 });
    json('placeholder/icon/meta.json', { canvas: [8, 8], scale: 2 });
    await png('placeholder/icon/map_icon.png', { w: 16, h: 16, left: 0, right: 16, top: 0, bottom: 16 });
    const m = await build();

    const game = (f) => path.join(dirs.buildDir, 'game', f);
    const atlas = JSON.parse(readFileSync(game('atlas.json'), 'utf8'));
    expect(Object.keys(atlas.frames).sort()).toEqual(Object.keys(m.images).sort());
    expect(JSON.parse(readFileSync(game('manifest.json'), 'utf8'))).toEqual(m);

    const frames = Object.entries(atlas.frames);
    for (const [key, f] of frames) {
      expect([f.sourceSize.w, f.sourceSize.h]).toEqual(m.images[key].canvas);
      expect(f.frame.x + f.frame.w <= atlas.meta.size.w && f.frame.y + f.frame.h <= atlas.meta.size.h).toBe(true);
    }
    for (let i = 0; i < frames.length; i++)
      for (let j = i + 1; j < frames.length; j++) expect(overlaps(frames[i][1].frame, frames[j][1].frame)).toBe(false);

    const { frame, spriteSourceSize: s } = atlas.frames['hero/act/a_01'];
    const region = (file, r) => sharp(file).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).raw().toBuffer();
    const fromAtlas = await region(game('atlas.png'), frame);
    const from1x = await region(path.join(dirs.buildDir, '1x/hero/act/a_01.png'), s);
    expect(fromAtlas.equals(from1x)).toBe(true);
  });

  test('怪物的格只在怪物那張，其他的格都在另一張，兩張都不超過 4096×4096', async () => {
    await placeholderAction();
    json('placeholder/enemies/foe/act/meta.json', META);
    await png('placeholder/enemies/foe/act/a_00.png');
    await png('placeholder/enemies/foe/act/a_01.png');
    await build();
    const read = (f) => JSON.parse(readFileSync(path.join(dirs.buildDir, 'game', f), 'utf8'));
    expect(Object.keys(read('atlas.json').frames)).toEqual(['hero/act/a_00', 'hero/act/a_01']);
    expect(Object.keys(read('foes.json').frames)).toEqual(['enemies/foe/act/a_00', 'enemies/foe/act/a_01']);
    for (const name of ['atlas', 'foes']) {
      const { width, height } = await sharp(path.join(dirs.buildDir, 'game', `${name}.png`)).metadata();
      expect(read(`${name}.json`).meta).toMatchObject({ image: `${name}.png`, size: { w: width, h: height } });
      expect(Math.max(width, height)).toBeLessThanOrEqual(4096);
    }
  });

  test('放不下時報錯，說明是哪一張', async () => {
    const images = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`enemies/big/${i}`, { canvas: [2100, 2100], trim: [0, 0, 2100, 2100] }]));
    await expect(packAtlas({ images }, tmp, tmp, 'foes', Object.keys(images))).rejects.toThrow(/foes.*4096/);
  });
});

describe('沒變的圖沿用上次的結果', () => {
  const OLD = new Date('2020-01-01');
  const out = (f) => path.join(dirs.buildDir, f);
  const HERO = ['1x/hero/act/a_00.png', '1x/hero/act/a_01.png', 'game/atlas.png', 'game/atlas.json'];
  const FOE = ['1x/enemies/slime/act/a_00.png', '1x/enemies/slime/act/a_01.png', 'game/foes.png', 'game/foes.json'];
  const VOID = ['1x/enemies/void_slime/act/a_00.png', '1x/enemies/void_slime/act/a_01.png', 'game/void.png', 'game/void.json'];

  /** 一個主角動作（有空中版）、一種怪物（管線另外轉出紅黑色的） */
  async function hero() {
    await placeholderAction();
    await png('export/hero/act_air/a_air_00.png', { top: 0, bottom: 20 });
    await png('export/hero/act_air/a_air_01.png', { top: 0, bottom: 24 });
  }
  async function setup() {
    await hero();
    json('placeholder/enemies/slime/act/meta.json', META);
    await png('placeholder/enemies/slime/act/a_00.png');
    await png('placeholder/enemies/slime/act/a_01.png', { left: 4 });
    await build();
  }
  /** 把檔案標成很久以前寫的，再跑一次：回傳哪些被重寫了 */
  async function rewritten(files) {
    for (const f of files) utimesSync(out(f), OLD, OLD);
    await build();
    return files.filter((f) => statSync(out(f)).mtimeMs !== OLD.getTime());
  }
  /** 沿用上次結果做出來的，和全新的資料夾從頭做的，每個檔都相同 */
  async function sameAsFresh() {
    const m = await build();
    const fresh = path.join(tmp, 'fresh');
    rmSync(fresh, { recursive: true, force: true });
    expect(await buildArt({ ...dirs, buildDir: fresh, log: quiet })).toEqual(m);
    const files = [...readdirSync(path.join(fresh, 'game')).map((f) => `game/${f}`), ...Object.keys(m.images).map((k) => `1x/${k}.png`)];
    for (const f of files) expect(readFileSync(out(f)).equals(readFileSync(path.join(fresh, f))), f).toBe(true);
    return m;
  }

  test('圖都沒變：單張與圖集都不重寫', async () => {
    await setup();
    expect(await rewritten([...HERO, ...FOE, ...VOID])).toEqual([]);
    await sameAsFresh();
  });

  test('換一張主角的圖：只重做那一組與主角的圖集', async () => {
    await setup();
    await png('export/hero/act/a_01.png', { left: 2 });
    expect(await rewritten([...HERO, ...FOE, ...VOID])).toEqual(HERO);
    expect((await sameAsFresh()).images['hero/act/a_01'].source).toBe('export');
  });

  test('換掉怪物的圖：紅黑色的那一份跟著換', async () => {
    await setup();
    await png('export/enemies/slime/act/a_00.png', { left: 2 });
    expect(await rewritten([...HERO, ...FOE, ...VOID])).toEqual([...FOE, ...VOID]);
    await sameAsFresh();
  });

  test('拿掉手繪就換回佔位圖', async () => {
    await setup();
    await png('export/hero/act/a_00.png', { left: 2 });
    expect((await build()).images['hero/act/a_00'].source).toBe('export');
    rmSync(path.join(tmp, 'export/hero/act/a_00.png'));
    expect((await sameAsFresh()).images['hero/act/a_00'].source).toBe('placeholder');
  });

  test('整組拿掉：圖集裡也沒有了', async () => {
    await setup();
    rmSync(path.join(tmp, 'placeholder/enemies'), { recursive: true });
    expect(Object.keys((await sameAsFresh()).groups)).toEqual(['hero/act', 'hero/act_air']);
    expect(JSON.parse(readFileSync(out('game/foes.json'), 'utf8')).frames).toEqual({});
  });

  test('改地面版的 meta：空中版的時間跟著改', async () => {
    await setup();
    json('placeholder/hero/act/meta.json', { ...META, frames: META.frames.map((f) => ({ ...f, hold: 7 })) });
    expect((await sameAsFresh()).groups['hero/act_air'].frames.map((f) => f.hold)).toEqual([7, 7]);
  });

  test('輸出檔只寫到一半或不見了：下一次補好', async () => {
    await setup();
    truncateSync(out('game/atlas.png'), 20);
    truncateSync(out('1x/hero/act/a_00.png'), 20);
    rmSync(out('game/foes.json'));
    rmSync(out('1x/enemies/void_slime/act/a_01.png'));
    await sameAsFresh();
  });

  test('紀錄只寫到一半：全部重做', async () => {
    await setup();
    truncateSync(out('record.json'), 20);
    expect(await rewritten([...HERO, ...FOE, ...VOID])).toEqual([...HERO, ...FOE, ...VOID]);
    await sameAsFresh();
  });

  test('做到一半停掉：就算圖換回原樣，下一次也全部重做', async () => {
    await setup();
    const file = path.join(tmp, 'placeholder/hero/act/a_00.png');
    const before = readFileSync(file);
    await png('placeholder/hero/act/a_00.png', { left: 2 });
    json('placeholder/enemies/slime/act/meta.json', { ...META, canvas: [10, 4200] });
    await png('placeholder/enemies/slime/act/a_00.png', { w: 20, h: 8400, left: 0, right: 20, top: 0, bottom: 8400 });
    await expect(build()).rejects.toThrow('4096');
    writeFileSync(file, before);
    json('placeholder/enemies/slime/act/meta.json', META);
    await png('placeholder/enemies/slime/act/a_00.png');
    await sameAsFresh();
  });

  test('尺寸不對的圖沒有改就再跑一次：錯誤照樣印出、照樣記下來', async () => {
    await hero();
    await png('export/hero/act/a_00.png', { w: 20, h: 20, right: 10, top: 0, bottom: 10 });
    const first = await build();
    const printed = errors;
    errors = [];
    expect((await build()).errors).toEqual(first.errors);
    expect(first.errors).toHaveLength(1);
    expect(errors).toEqual(printed);
  });
});

describe('用指令跑管線', () => {
  /** 在暫存資料夾裡跑 npm run art 的那支程式；ci＝環境變數 CI 有沒有設 */
  function run(ci) {
    const { CI, ...env } = process.env;
    const r = spawnSync(process.execPath, [path.resolve('tools/art/pipeline.mjs')], { cwd: path.join(tmp, 'game'), env: ci ? { ...env, CI: 'true' } : env, encoding: 'utf8' });
    return { status: r.status, text: r.stdout + r.stderr };
  }
  async function game() {
    json('game/art/placeholder/hero/act/meta.json', META);
    await png('game/art/placeholder/hero/act/a_00.png');
    await png('game/art/placeholder/hero/act/a_01.png');
  }

  test('手繪的尺寸不對：CI 失敗並寫出是哪一張、應該多大；本機照常完成', async () => {
    await game();
    await png('game/art/export/hero/act/a_00.png', { w: 20, h: 20, right: 10, top: 0, bottom: 10 });
    const ci = run(true);
    expect(ci.status).toBe(1);
    expect(ci.text).toContain('hero/act/a_00：export 的圖是 20×20，應該是 32×64');
    expect(run(false).status).toBe(0);
  });

  test('沒有錯誤：CI 也照常完成', async () => {
    await game();
    expect(run(true).status).toBe(0);
  });
});

describe('載入畫面的小悠', () => {
  test('打盹兩格、嚇醒、站好，照順序橫排成一張；換了手繪就跟著換', async () => {
    const meta = (...files) => ({ ...META, canvas: [768, 512], pivot: [384, 492], frames: files.map((file) => ({ file, hold: 1 })) });
    json('placeholder/hero/doze/meta.json', meta('doze_00', 'doze_01'));
    json('placeholder/hero/wake/meta.json', meta('wake_00', 'wake_01'));
    // 每一格的方塊從不同的 x 開始，認得出是哪一格；都踩在地平線上
    const frame = (rel, left) => png(rel, { w: 1536, h: 1024, left: left * 2, right: 800, top: 900, bottom: 984 });
    await frame('placeholder/hero/doze/doze_00.png', 210);
    await frame('placeholder/hero/doze/doze_01.png', 220);
    await frame('placeholder/hero/wake/wake_00.png', 230);
    await frame('placeholder/hero/wake/wake_01.png', 240);
    await frame('export/hero/wake/wake_00.png', 250);
    await build();
    const strip = readFileSync(path.join(tmp, 'build/game/loading.webp'));
    expect(await sharp(strip).metadata()).toMatchObject({ width: 1024, height: 256 });
    const boxes = [];
    for (const i of [0, 1, 2, 3]) {
      const tile = await sharp(strip).extract({ left: i * 256, top: 0, width: 256, height: 256 }).ensureAlpha().raw().toBuffer();
      boxes.push(measure(tile, 256, 256).bounds);
    }
    // 每格是畫布上從 (196, 238) 開始的 256×256：腳底離下緣 2 px
    expect(boxes).toEqual([210, 220, 250, 240].map((left) => [left - 196, 450 - 238, 400 - 196, 254]));
  });
});
