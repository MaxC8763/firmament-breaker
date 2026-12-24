import { describe, expect, test } from 'vitest';
import { FIRST_STAGE, levelStart, STAGES } from '../data/maps';
import { entryFromQuery, stageList } from './stageList';

describe('網址直接進關卡', () => {
  test('指定關卡與第幾張（從 1 開始）', () => {
    expect(entryFromQuery('?stage=test&map=2')).toEqual({ ...levelStart('test'), map: 1 });
  });

  test('沒指定第幾張就是第 1 張，什麼都沒給就是第一關的開頭', () => {
    expect(entryFromQuery('?stage=test')).toEqual(levelStart('test'));
    expect(entryFromQuery('')).toEqual(levelStart(FIRST_STAGE));
  });

  test.each(['?stage=xxx', '?stage=toString', '?stage=test&map=0', '?stage=test&map=4', '?stage=test&map=1.5', '?stage=test&map=abc'])(
    '不存在的值 %s：進第一關的開頭',
    (search) => expect(entryFromQuery(search)).toEqual(levelStart(FIRST_STAGE)),
  );
});

describe('選關清單', () => {
  test('每一關的每一張小地圖各一項，照關卡資料的順序，HP 全滿、MP 0', () => {
    const maps = Object.values(STAGES).flatMap((s) => s.maps);
    expect(stageList()).toHaveLength(maps.length);
    expect(stageList().filter((o) => o.entry.stage === 'test')).toEqual(
      [0, 1, 2].map((map) => ({ label: `測試關 第 ${map + 1} 張`, entry: { ...levelStart('test'), map } })),
    );
  });
});
