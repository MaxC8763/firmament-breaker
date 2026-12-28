import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { StageId } from './data/maps';

const KEY = 'firmament-breaker:cleared';
let stored: Map<string, string>;
const storage = (over: object = {}) => ({ getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), ...over });
/** 重新整理網頁：模組重新載入，只剩瀏覽器裡存的 */
const reload = async () => {
  vi.resetModules();
  return import('./save');
};

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('localStorage', storage());
});
afterEach(() => void vi.unstubAllGlobals());

describe('讀存檔', () => {
  test.each([
    ['沒有內容', null],
    ['不是 JSON', '{oops'],
    ['空字串', ''],
    ['null', 'null'],
    ['數字', '3'],
    ['物件', '{"forest-1":true}'],
    ['字串', '"forest-1"'],
    ['不認得的關卡', '["moon-1", 7, null, "toString"]'],
    ['測試關', '["test"]'],
  ])('%s：當成沒打過', async (_name, text) => {
    if (text !== null) stored.set(KEY, text);
    expect((await reload()).cleared()).toEqual([]);
  });

  test('認得的留下、重複的只算一次', async () => {
    stored.set(KEY, '["forest-1", "moon-1", "forest-1"]');
    expect((await reload()).cleared()).toEqual(['forest-1']);
  });

  test('瀏覽器不給讀也不給存：不丟錯，關掉網頁之前還記得打過哪些', async () => {
    const no = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', storage({ getItem: no, setItem: no }));
    const save = await reload();
    expect(save.cleared()).toEqual([]);
    save.saveClear('forest-1');
    expect(save.cleared()).toEqual(['forest-1']);
  });

  test('連 localStorage 都拿不到：一樣能玩', async () => {
    vi.stubGlobal('localStorage', undefined);
    const save = await reload();
    save.saveClear('forest-1');
    expect(save.cleared()).toEqual(['forest-1']);
  });
});

describe('寫存檔', () => {
  test('過關就寫入，重新整理後還在；同一關打兩次只記一次', async () => {
    const save = await reload();
    save.saveClear('forest-1');
    save.saveClear('forest-1');
    expect(JSON.parse(stored.get(KEY)!)).toEqual(['forest-1']);
    expect((await reload()).cleared()).toEqual(['forest-1']);
  });

  test('礦山過關存得進去，重新整理後還在', async () => {
    (await reload()).saveClear('mine-1');
    expect((await reload()).cleared()).toEqual(['mine-1']);
  });

  test('跳躍挑戰存得進去，重新整理後還在', async () => {
    stored.set(KEY, '["forest-1"]');
    (await reload()).saveClear('salgia-jump');
    expect((await reload()).cleared()).toEqual(['forest-1', 'salgia-jump']);
  });

  test('測試關不進存檔', async () => {
    (await reload()).saveClear('test');
    expect(stored.size).toBe(0);
  });
});

describe('解鎖', () => {
  test.each<[string, StageId[], StageId[], StageId]>([
    ['全新開始：只有第一關', [], ['forest-1'], 'forest-1'],
    ['打過第一關：開放第二關，游標停在第二關', ['forest-1'], ['forest-1', 'forest-2'], 'forest-2'],
    ['打過前兩關：第三關也開放', ['forest-1', 'forest-2'], ['forest-1', 'forest-2', 'forest-3'], 'forest-3'],
    ['打過第三關：薩爾吉亞也開放，舊的存檔也一樣', ['forest-1', 'forest-2', 'forest-3'], ['forest-1', 'forest-2', 'forest-3', 'salgia'], 'salgia'],
    ['到過薩爾吉亞：礦山也開放，舊的存檔也一樣', ['forest-1', 'forest-2', 'forest-3', 'salgia'], ['forest-1', 'forest-2', 'forest-3', 'salgia', 'mine-1'], 'mine-1'],
    ['全部打過：游標停在最後一個點', ['forest-1', 'forest-2', 'forest-3', 'salgia', 'mine-1'], ['forest-1', 'forest-2', 'forest-3', 'salgia', 'mine-1'], 'mine-1'],
    ['跳躍挑戰不是大地圖上的點', ['forest-1', 'salgia-jump'], ['forest-1', 'forest-2'], 'forest-2'],
  ])('%s', async (_name, done, open, at) => {
    const save = await reload();
    expect(save.unlocked(done)).toEqual(open);
    expect(save.latest(done)).toBe(at);
  });

  test('打過的隨時可以重玩，就算前一關沒有紀錄', async () => {
    expect((await reload()).unlocked(['forest-2'])).toEqual(expect.arrayContaining(['forest-1', 'forest-2']));
  });
});
