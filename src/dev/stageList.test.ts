import { describe, expect, test } from 'vitest';
import { FIRST_STAGE, levelStart } from '../data/maps';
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

describe('從頭目前面開始', () => {
  const boss = { ...levelStart('forest-1'), map: 2, boss: true };

  test('網址加 &boss=1；沒有頭目的地圖不理它', () => {
    expect(entryFromQuery('?stage=forest-1&map=3&boss=1')).toEqual(boss);
    expect(entryFromQuery('?stage=forest-1&map=3')).toEqual({ ...levelStart('forest-1'), map: 2 });
    expect(entryFromQuery('?stage=test&map=2&boss=1')).toEqual({ ...levelStart('test'), map: 1 });
  });

  test('清單裡有頭目的那一張多一項', () => {
    const forest = stageList().filter((o) => o.entry.stage === 'forest-1');
    expect(forest.map((o) => o.label)).toEqual(['邂逅之森 第一關 第 1 張', '邂逅之森 第一關 第 2 張', '邂逅之森 第一關 第 3 張', '邂逅之森 第一關 BOSS 戰']);
    expect(forest[3].entry).toEqual(boss);
    expect(stageList().filter((o) => o.entry.stage === 'forest-2').map((o) => o.label)).toEqual(['邂逅之森 第二關 第 1 張', '邂逅之森 第二關 第 2 張', '邂逅之森 第二關 第 3 張', '邂逅之森 第二關 BOSS 戰']);
    expect(stageList().filter((o) => o.entry.stage === 'forest-3').map((o) => o.label)).toEqual(['邂逅之森 第三關 第 1 張', '邂逅之森 第三關 BOSS 戰']);
  });
});

describe('選關清單', () => {
  test('測試關的每一張小地圖各一項，照關卡資料的順序，HP 全滿、MP 0', () => {
    expect(stageList().filter((o) => o.entry.stage === 'test')).toEqual(
      [0, 1, 2].map((map) => ({ label: `測試關 第 ${map + 1} 張`, entry: { ...levelStart('test'), map } })),
    );
  });
});
