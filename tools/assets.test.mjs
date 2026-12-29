// 外部素材與授權清單的檢查：assets/ 的素材檔和 assets/LICENSES.csv 要一一對上
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { creditLine, creditLines, OWN, parseCsv } from '../src/data/credits.ts';
import { STAGES } from '../src/data/maps.ts';
import { FOREST, KO_SFX, MUSIC, PAUSE_SFX, SFX_EVENTS, SPIDER_SFX } from '../src/data/tuning.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const COLUMNS = ['file', 'source_url', 'author', 'license', 'license_url', 'attribution_text', 'downloaded_at', 'snapshot_path', 'modified', 'notes'];

/** assets/ 底下的素材檔（授權快照與清單本身不算）：相對 repo 根目錄、用 / 分隔 */
const assetFiles = () =>
  readdirSync(ASSETS, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.relative(ROOT, path.join(d.parentPath, d.name)).split(path.sep).join('/'))
    .filter((f) => f !== 'assets/LICENSES.csv' && !f.startsWith('assets/licenses/'));

const rows = parseCsv(readFileSync(path.join(ASSETS, 'LICENSES.csv'), 'utf8'));

describe('外部素材與授權清單', () => {
  test('欄位照授權清單的格式', () => {
    expect(readFileSync(path.join(ASSETS, 'LICENSES.csv'), 'utf8').split('\n')[0].trim()).toBe(COLUMNS.join(','));
  });

  test('assets/ 的每個素材檔都有一列，清單列的檔案都存在、沒有重複', () => {
    expect(rows.map((r) => r.file).sort()).toEqual(assetFiles().sort());
  });

  test('授權只有 CC0、CC BY，或作者自己做的（保留所有權利）；CC BY 一定要有標示文字', () => {
    for (const r of rows) {
      if (r.license === OWN.license) expect(r.author, r.file).toBe(OWN.author);
      else expect(r.license, r.file).toMatch(/^(CC0 1\.0|CC BY \d\.\d)$/);
      if (r.license.startsWith('CC BY')) expect(r.attribution_text, r.file).not.toBe('');
    }
  });

  test('每一列的授權快照都存在', () => {
    for (const r of rows) expect(existsSync(path.join(ROOT, r.snapshot_path)), r.snapshot_path).toBe(true);
  });

  test('素材的檔名一律小寫（正式站分大小寫）', () => {
    for (const f of assetFiles()) expect(f).toBe(f.toLowerCase());
  });

  test('音效事件用到的每個檔名在 assets/sfx/ 都有檔案', () => {
    for (const key of Object.values(SFX_EVENTS).flatMap((e) => e.keys)) expect(existsSync(path.join(ASSETS, 'sfx', `${key}.ogg`)), key).toBe(true);
  });
});

describe('怪物的音效與音樂', () => {
  test('森林怪物每一招的音效在 assets/sfx/ 都有檔案', () => {
    const keys = Object.values(FOREST).flatMap((f) => f.attacks.flatMap((a) => [a.sfx, ...(a.type === 'charge' ? [a.pawSfx, a.wallSfx] : []), ...(a.type === 'burst' ? [a.pawSfx, a.riseSfx] : []), ...(a.landSfx ? [a.landSfx] : [])]));
    expect(keys).not.toContain(undefined);
    for (const key of keys) expect(existsSync(path.join(ASSETS, 'sfx', `${key}.wav`)), key).toBe(true);
  });

  test('打倒頭目的四種音效在 assets/sfx/ 都有檔案', () => {
    for (const key of KO_SFX) expect(existsSync(path.join(ASSETS, 'sfx', `${key}.wav`)), key).toBe(true);
  });

  test('深淵巨蛛自己的音效在 assets/sfx/ 都有檔案', () => {
    for (const key of SPIDER_SFX) expect(existsSync(path.join(ASSETS, 'sfx', `${key}.mp3`)), key).toBe(true);
  });

  test('暫停畫面的四個音效都有檔案，內容互不相同', () => {
    const files = PAUSE_SFX.map((key) => readFileSync(path.join(ASSETS, 'sfx', `${key}.wav`)).toString('base64'));
    expect(new Set(files).size).toBe(4);
  });

  test('關卡與頭目戰的音樂在 assets/music/ 都有檔案；有頭目的關卡兩首都有', () => {
    for (const { music, maps } of Object.values(STAGES))
      for (const { arena } of maps)
        if (arena) {
          expect(music).toBeTruthy();
          expect(music).not.toBe(arena.music);
        }
    for (const key of MUSIC) expect(existsSync(path.join(ASSETS, 'music', `${key}.mp3`)), key).toBe(true);
  });
});

describe('授權清單的解析', () => {
  test('雙引號裡的逗號、換行與兩個雙引號', () => {
    expect(parseCsv('a,b,c\n1,"x, y","say ""hi""\nbye"\r\n\n')).toEqual([{ a: '1', b: 'x, y', c: 'say "hi"\nbye' }]);
  });

  test('Credits 的一行：素材、作者、授權、標示文字', () => {
    expect(creditLine({ file: 'assets/sfx/hit.ogg', author: 'A', license: 'CC BY 4.0', attribution_text: '"Hit" by A' })).toBe('sfx/hit.ogg　A　CC BY 4.0　"Hit" by A');
    expect(creditLine({ file: 'assets/sfx/hit.ogg', author: 'A', license: 'CC0 1.0', attribution_text: '' })).toBe('sfx/hit.ogg　A　CC0 1.0');
  });

  test('Credits 只列第三方素材，作者自己做的不列', () => {
    const third = { file: 'assets/sfx/hit.ogg', author: 'A', license: 'CC0 1.0', attribution_text: '' };
    const own = { file: 'assets/sfx/swing.ogg', author: OWN.author, license: OWN.license, attribution_text: '' };
    expect(creditLines([own, third, own])).toEqual(['sfx/hit.ogg　A　CC0 1.0']);
  });

  test('Credits：同一位作者的同一個素材包合成一行', () => {
    const row = (file, source_url, author) => ({ file: `assets/sfx/${file}`, source_url, author, license: 'CC0 1.0', attribution_text: '' });
    const rows = [row('a.ogg', 'p1', 'A'), row('b.ogg', 'p2', 'A'), row('c.ogg', 'p1', 'A'), row('d.ogg', 'p1', 'B')];
    expect(creditLines(rows)).toEqual(['sfx/a.ogg 等 2 個　A　CC0 1.0', 'sfx/b.ogg　A　CC0 1.0', 'sfx/d.ogg　B　CC0 1.0']);
  });
});
