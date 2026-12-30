#!/usr/bin/env node
/**
 * 美術管線：npm run art [-- --export <資料夾>]
 *
 * art/export（手繪）與 art/placeholder（佔位圖）以單張為單位合併 → 用 lanczos3 縮成 1x 寫進 art/build/1x/
 * → 算每張圖的不透明範圍與貼地距離 → 寫 art/build/manifest.json → 打包 atlas。
 * export 的圖尺寸不是「meta 的畫布 × scale」時，印出錯誤並改用佔位圖，遊戲不會因此壞掉。
 * 遊戲用的檔案（主角等的 atlas.png／.json、怪物的 foes.png／.json、異空系的 void.png／.json、manifest.json、載入畫面的 loading.webp）寫在 art/build/game/，也就是 Vite 的 publicDir；
 * 1x 單張只給對齊工具用，不會進正式建置。
 * 沒變的圖沿用上次的結果：每組、每張圖集的指紋記在 art/build/record.json，刪掉 art/build/ 就全部重做。
 *
 * manifest.json：
 *   groups[資料夾]：那個資料夾的 meta.json（metaFrom＝它來自哪一層、atlas＝圖在哪一張貼圖）；enemies/void_<怪物> 由原版的圖轉成紅黑色；
 *     走路撫平上下起伏，每個 tick 一張（<file>_<第幾個 tick>，見 steady.mjs）
 *   images[key]：key＝去掉 .png 的相對路徑（動作的格是 <資料夾>/<file>，特效是 <資料夾>/fx/<fx>），也是 atlas 的格名；
 *     source、mtime、canvas（1x）、bounds（alpha ≥ 128 的範圍 [左, 上, 右, 下)）、trim（alpha > 0 的範圍）、
 *     edge（碰到畫布邊緣）、ground（最下緣和地平線的距離，1x，正＝低於地平線；沒有腳底 pivot 的圖是 null）
 *   errors：[{ image, message }]
 */
import { hash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { packAtlas } from './atlas.mjs';
import { candidates, groundOf, imagesOf, listGroups, pickMeta } from './sources.mjs';
import { STEADY, steadyFrames } from './steady.mjs';
import { ownBody, toVoid, voidGroups } from './void.mjs';

const ALPHA = 128; // 不透明的門檻，和佔位圖產生器一致

/** alpha 達到門檻的像素範圍 [左, 上, 右, 下)（不含右、下）；沒有就是 null */
function extent(data, width, height, min) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < min) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return bottom < 0 ? null : [left, top, right + 1, bottom + 1];
}

/** 1x 的 RGBA：不透明範圍、裁切範圍、是否碰到畫布邊緣、最下緣和地平線（groundY）的距離 */
export function measure(data, width, height, groundY) {
  const bounds = extent(data, width, height, ALPHA);
  const trim = extent(data, width, height, 1);
  if (!bounds) return { bounds, trim, edge: false, ground: null };
  const [left, top, right, bottom] = bounds;
  return {
    bounds,
    trim,
    edge: left === 0 || top === 0 || right === width || bottom === height,
    ground: groundY === undefined ? null : bottom - groundY,
  };
}

/** 這一組圖放在哪一張 atlas：主角、特效、道具、立繪一張；怪物一張；異空系另外一張（史萊姆王吞了異空柱，也放這裡）。都放在一起很快就超過貼圖的上限 */
const atlasOf = (group) => (!group.startsWith('enemies/') ? 'art' : /^enemies\/(void_|slime_king\/)/.test(group) ? 'void' : 'foes');

/** 載入畫面的小悠：這四格各裁出腳底附近的一塊，橫排成一張 loading.webp（index.html 照這個順序播） */
const LOADING = ['hero/doze/doze_00', 'hero/doze/doze_01', 'hero/wake/wake_00', 'hero/wake/wake_01'];
const LOADING_BOX = { left: 196, top: 238, width: 256, height: 256 };

const sizeOf = (file) =>
  sharp(file).metadata().then(({ width, height }) => `${width}×${height}`, () => '讀不到的檔案');

const digest = (parts) => hash('sha1', JSON.stringify(parts));
const HERE = path.dirname(fileURLToPath(import.meta.url));
// 管線的程式或 sharp 換了就全部重做。載入時就算好：一直開著的 art:watch，中途改了程式，跑的還是載入時的那份
const TOOL = digest([sharp.versions, ...readdirSync(HERE).filter((f) => !f.includes('.test.')).sort().map((f) => readFileSync(path.join(HERE, f), 'utf8'))]);

/** 一組圖的指紋：兩層資料夾裡的檔名與內容（不看修改時間，切換分支會改掉它）。空中版的 meta 來自地面版，一起算 */
function fingerprint(group, dirs) {
  const parts = [TOOL];
  for (const g of [group, groundOf(group) ?? []].flat()) {
    for (const layer of ['exportDir', 'placeholderDir']) {
      const dir = path.join(dirs[layer], g);
      const files = existsSync(dir) ? readdirSync(dir, { recursive: true }).sort() : [];
      for (const f of files) if (statSync(path.join(dir, f)).isFile()) parts.push(layer, g, f, hash('sha1', readFileSync(path.join(dir, f))));
    }
  }
  return digest(parts);
}

/** 同時做，全部結束才往下：有一個出錯也等其他的寫完，馬上重跑時才不會兩邊同時寫同一個檔 */
async function together(jobs) {
  const done = await Promise.allSettled(jobs);
  const failed = done.find((d) => d.status === 'rejected');
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

/** 做好一組圖：寫出 1x 單張，回傳這一組要放進 manifest 的部分 */
async function buildGroup(group, dirs, buildDir) {
  const part = { groups: {}, images: {}, errors: [] };
  const { from, meta } = pickMeta(group, dirs);
  const scale = meta.scale ?? 2;
  part.groups[group] = { metaFrom: from, ...meta, atlas: atlasOf(group) };
  const body = ownBody(group, meta);
  const derived = voidGroups(group, meta);
  for (const v of derived) part.groups[v.group] = { metaFrom: from, ...v.meta, atlas: atlasOf(v.group) };
  let missing = 0;
  const steady = STEADY[group];
  const pics = [];
  const put = async (to, name, data, { canvas: [w, h], pivot }, { from: source, file }) => {
    const out = path.join(buildDir, '1x', `${name}.png`);
    mkdirSync(path.dirname(out), { recursive: true });
    await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toFile(out);
    part.images[name] = { group: to, source, mtime: statSync(file).mtime.toISOString(), canvas: [w, h], ...measure(data, w, h, pivot?.[1]) };
  };

  for (const { key, canvas, pivot } of imagesOf(group, meta, dirs)) {
    const [w, h] = canvas;
    const want = `${w * scale}×${h * scale}`;
    const problems = [];
    let chosen;
    for (const c of candidates(`${key}.png`, dirs)) {
      const size = await sizeOf(c.file);
      if (size === want) {
        chosen = c;
        break;
      }
      problems.push(`${c.from} 的圖是 ${size}，應該是 ${want}`);
    }
    if (problems.length || !chosen) {
      const message = [...problems, chosen ? `改用 ${chosen.from}` : '沒有可用的圖'].join('；');
      part.errors.push({ image: key, message });
    }
    if (!chosen) {
      missing++;
      continue;
    }

    const at = { canvas, pivot };
    if (steady) {
      const name = key.slice(group.length + 1);
      pics.push({ name, chosen, file: chosen.file, hold: meta.frames.find((f) => f.file === name).hold });
      continue;
    }
    const { data: own } = await sharp(chosen.file)
      .resize(w, h, { kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    await put(group, key, body === null ? own : toVoid(own, body, { floor: 16 }), at, chosen);
    const file = key.slice(group.length + 1);
    for (const v of derived) if (v.meta.frames.some((f) => f.file === file)) await put(v.group, `${v.group}/${file}`, toVoid(own, v.body), at, chosen);
  }
  if (steady) {
    const { canvas, pivot, frames } = meta;
    const ticks = [];
    for (const [i, { from, data, width, height }] of (await steadyFrames(pics, steady)).entries()) {
      const name = `${pics[from].name}_${String(i).padStart(2, '0')}`;
      const small = await sharp(data, { raw: { width, height, channels: 4 } }).resize(...canvas, { kernel: 'lanczos3' }).raw().toBuffer();
      await put(group, `${group}/${name}`, small, { canvas, pivot }, pics[from].chosen);
      ticks.push({ ...frames.find((f) => f.file === pics[from].name), file: name, hold: 1 });
    }
    part.groups[group].frames = ticks;
  }
  // 空中版要和地面版一格對一格：缺任何一格就整組不用，遊戲照地面版顯示
  if (missing && groundOf(group)) {
    delete part.groups[group];
    const message = `空中版缺 ${missing} 格，整組不用`;
    part.errors.push({ image: group, message });
  }
  return part;
}

export async function buildArt({ placeholderDir, exportDir, buildDir, log = console }) {
  const dirs = { placeholderDir, exportDir };
  const manifest = { groups: {}, images: {}, errors: [] };
  // 1x 不先清空、直接覆寫：重跑時對齊工具可能還在讀；不再用到的舊檔留著無害（只認 manifest 列的圖）

  const sizes = (files) => Object.fromEntries(files.map((f) => [f, statSync(path.join(buildDir, f), { throwIfNoEntry: false })?.size]));
  // 指紋相同，上次寫出的檔也都還在、大小沒變，才沿用
  const same = (last, key) => last?.key === key && JSON.stringify(sizes(Object.keys(last.files))) === JSON.stringify(last.files);
  const recordFile = path.join(buildDir, 'record.json');
  // { groups: { 組: { key, files, part } }, atlases: { 圖集: { key, files } } }，files 是寫出的檔各多大
  let last = { groups: {}, atlases: {} };
  try {
    last = JSON.parse(readFileSync(recordFile, 'utf8'));
  } catch {
    // 還沒有紀錄，或紀錄只寫到一半：全部重做
  }
  const record = { groups: {}, atlases: {} };
  // 先丟掉紀錄，全部寫完才寫新的：做到一半被關掉，下一次就全部重做
  rmSync(recordFile, { force: true });

  const groups = listGroups(dirs);
  await together(groups.map(async (group) => {
    const key = fingerprint(group, dirs);
    if (same(last.groups[group], key)) return void (record.groups[group] = last.groups[group]);
    const part = await buildGroup(group, dirs, buildDir);
    record.groups[group] = { key, files: sizes(Object.keys(part.images).map((k) => `1x/${k}.png`)), part };
  }));
  // 照固定的順序合併，和誰先做完無關
  for (const { part } of groups.map((group) => record.groups[group])) {
    Object.assign(manifest.groups, part.groups);
    Object.assign(manifest.images, part.images);
    manifest.errors.push(...part.errors);
  }
  for (const { image, message } of manifest.errors) log.error(`✗ ${image}：${message}`);

  const gameDir = path.join(buildDir, 'game');
  const inAtlas = (atlas) => Object.keys(manifest.images).filter((k) => atlasOf(k) === atlas);
  await together([['art', 'atlas'], ['foes', 'foes'], ['void', 'void']].map(async ([atlas, file]) => {
    const inside = groups.filter((g) => Object.keys(record.groups[g].part.images).some((k) => atlasOf(k) === atlas));
    const key = digest([TOOL, ...inside.map((g) => record.groups[g].key)]);
    if (!same(last.atlases[atlas], key)) await packAtlas(manifest, path.join(buildDir, '1x'), gameDir, file, inAtlas(atlas));
    record.atlases[atlas] = { key, files: sizes([`game/${file}.png`, `game/${file}.json`]) };
  }));
  if (LOADING.every((k) => k in manifest.images)) {
    const tiles = await Promise.all(LOADING.map((k) => sharp(path.join(buildDir, '1x', `${k}.png`)).extract(LOADING_BOX).toBuffer()));
    await sharp({ create: { width: 1024, height: 256, channels: 4, background: '#0000' } })
      .composite(tiles.map((input, i) => ({ input, left: i * 256, top: 0 })))
      .webp({ quality: 90 })
      .toFile(path.join(gameDir, 'loading.webp'));
  }
  const text = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(path.join(gameDir, 'manifest.json'), text);
  writeFileSync(path.join(buildDir, 'manifest.json'), text);
  writeFileSync(recordFile, JSON.stringify(record));
  return manifest;
}

/** 命令列參數：--export <資料夾>（預設 art/export）、--build <資料夾>（預設 art/build） */
export function cliDirs(argv = process.argv.slice(2)) {
  const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  return { placeholderDir: 'art/placeholder', exportDir: opt('--export', 'art/export'), buildDir: opt('--build', 'art/build') };
}

export function summary(m, buildDir = 'art/build') {
  const all = Object.values(m.images);
  const own = all.filter((i) => i.source === 'export').length;
  return `美術管線：${all.length} 張圖 → ${buildDir}（手繪 ${own}、錯誤 ${m.errors.length}）`;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const dirs = cliDirs();
  const manifest = await buildArt(dirs);
  console.log(summary(manifest, dirs.buildDir));
  // 本機先用佔位圖頂著；CI 與部署要失敗，不然佔位圖會跑到正式站
  if (process.env.CI && manifest.errors.length) process.exitCode = 1;
}
