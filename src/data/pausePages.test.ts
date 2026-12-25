import { describe, expect, test } from 'vitest';
import { ROUTE, STAGES, type StageId } from './maps';
import { pausePages } from './pausePages';

const tabs = (stage: StageId, map: number) => pausePages({ stage, map }).map((p) => p.tab);
const all = (Object.keys(STAGES) as StageId[]).flatMap((stage) => STAGES[stage].maps.map((_, map) => ({ stage, map })));

describe('暫停畫面的分頁', () => {
  test('有頭目的小地圖才有 BOSS，測試關只有操作說明', () => {
    const two = ['操作說明', '地區簡介'];
    const three = [...two, 'BOSS'];
    for (const stage of ['forest-1', 'forest-2'] as const) expect([0, 1, 2].map((map) => tabs(stage, map))).toEqual([two, two, three]);
    expect(tabs('forest-3', 0)).toEqual(three);
    expect([0, 1, 2].map((map) => tabs('test', map))).toEqual([['操作說明'], ['操作說明'], ['操作說明']]);
  });

  test('冒險的每一關都有地區簡介', () => {
    for (const stage of ROUTE) expect(tabs(stage, 0)).toContain('地區簡介');
  });

  test('有場地的地圖剛好一頁 BOSS；每一頁都有文字', () => {
    for (const at of all) {
      const pages = pausePages(at);
      expect(pages.filter((p) => p.tab === 'BOSS')).toHaveLength(STAGES[at.stage].maps[at.map].arena ? 1 : 0);
      for (const p of pages) if ('story' in p) expect(p.story.text.length).toBeGreaterThan(0);
    }
  });
});
