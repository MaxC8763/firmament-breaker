import { describe, expect, test } from 'vitest';
import { STAGES } from './maps';
import { JUMP_NPCS, PRACTICE_NPCS, SALGIA_NPCS, talkOf } from './npcs';

const lines = SALGIA_NPCS.flatMap((n) => n.talks.flatMap((t) => t.lines));

describe('薩爾吉亞的居民', () => {
  test('七位，由左到右站在自己的位置', () => {
    expect(SALGIA_NPCS.map((n) => [n.name, n.x])).toEqual([
      ['旅店老闆娘', 620],
      ['藥草舖的奶奶', 1080],
      ['打瞌睡的老爺爺', 1500],
      ['烤肉攤大叔', 2050],
      ['礦工的女兒', 2600],
      ['退役的劍士教練', 2850],
      ['採莓少年', 3400],
    ]);
    expect(STAGES.salgia.maps[0].npcs).toBe(SALGIA_NPCS);
  });

  test('每一位都有圖、至少兩段話', () => {
    const images = Object.keys(import.meta.glob('../../assets/town/*'));
    for (const { art, talks } of SALGIA_NPCS) {
      expect(images).toContain(`../../assets/town/${art}.webp`);
      expect(talks.length).toBeGreaterThanOrEqual(2);
    }
  });

  test('閒聊的一段一段輪流；食物攤只看有沒有帶著角兔燒烤', () => {
    const [innkeeper, , , griller] = SALGIA_NPCS;
    expect([0, 1, 2].map((n) => talkOf(innkeeper, n, { food: true, jumped: true }))).toEqual([innkeeper.talks[0], innkeeper.talks[1], innkeeper.talks[0]]);
    expect([0, 1, 2].map((n) => talkOf(griller, n, { food: false, jumped: false }))).toEqual([griller.talks[0], griller.talks[0], griller.talks[0]]);
    expect([0, 1].map((n) => talkOf(griller, n, { food: true, jumped: false }))).toEqual([griller.talks[1], griller.talks[1]]);
    // 「不要」放後面：Esc 等於選它
    expect(griller.talks[0].choices).toEqual(['給我來一份', '先不用']);
  });

  test('採莓少年：第一次說來龍去脈，之後或完成過挑戰就只問要不要去；挑戰裡的他問要不要回鎮上', () => {
    const boy = SALGIA_NPCS[6];
    expect(boy.job).toBe('jump');
    expect([0, 1, 2].map((n) => talkOf(boy, n, { food: false, jumped: false }))).toEqual([boy.talks[0], boy.talks[1], boy.talks[1]]);
    expect(talkOf(boy, 0, { food: false, jumped: true })).toBe(boy.talks[1]);
    for (const t of boy.talks) expect(t.choices).toEqual(['走吧', '好累，算了']);
    const [guide] = JUMP_NPCS;
    expect(guide).toMatchObject({ name: boy.name, art: boy.art, x: 360, job: 'back', talks: [{ choices: ['回鎮上', '再試一下'] }] });
    expect(STAGES['salgia-jump'].maps[0].npcs).toBe(JUMP_NPCS);
  });

  test('教練：每一段都問要不要去練習；練習場裡的他問要不要回鎮上', () => {
    const coach = SALGIA_NPCS[5];
    expect(coach.job).toBe('practice');
    for (const t of coach.talks) expect(t.choices).toEqual(['去練習', '先不用']);
    expect(PRACTICE_NPCS).toMatchObject([{ name: coach.name, art: coach.art, job: 'back', talks: [{ choices: ['回鎮上', '再練一下'] }] }]);
    expect(STAGES['salgia-practice'].maps[0].npcs).toBe(PRACTICE_NPCS);
  });

  test('每一句最多兩行、每行都放得下；居民自己說的都用引號包起來，其他是小悠說的或心聲（有表情）', () => {
    for (const { name, talks } of SALGIA_NPCS)
      for (const { text, who, face } of talks.flatMap((t) => t.lines)) {
        if (!face) expect(text).toMatch(/^「.+」$/s);
        const rows = text.split('\n');
        expect(rows.length).toBeLessThanOrEqual(2);
        for (const row of rows) expect(row.length).toBeLessThanOrEqual(36);
        expect([who, !!face]).toEqual(face ? [undefined, true] : [name, false]);
      }
    expect(lines.length).toBeGreaterThan(20);
  });
});
