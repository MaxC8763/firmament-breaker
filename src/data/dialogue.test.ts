import { describe, expect, test } from 'vitest';
import { DIALOGUE, OPENING, SPEAKER, type Line } from './dialogue';
import { JUMP_NPCS, PRACTICE_NPCS, SALGIA_NPCS } from './npcs';

const lines: Line[] = Object.values(DIALOGUE).flat();
const portraits = Object.keys(import.meta.glob('../../assets/portraits/*'));

describe('對話', () => {
  test('每一段都有台詞；別人說的都用引號包起來，沒有引號的是小悠的心聲；每一行都放得下，最多兩行', () => {
    expect(Object.entries(DIALOGUE).map(([id, l]) => [id, l.length])).toEqual([
      ['forest1', 4],
      ['forest2', 3],
      ['king', 3],
      ['forestEnd', 4],
      ['salgia', 16],
      ['jumpAsk', 2],
      ['jumpPraise', 4],
      ['jumpAgain', 1],
      ['berries', 1],
      ['pie', 2],
      ['mine1', 2],
      ['mine1End', 3],
    ]);
    for (const { text, face } of lines) {
      if (!face) expect(text).toMatch(/^「.+」$/s);
      const rows = text.split('\n');
      expect(rows.length).toBeLessThanOrEqual(2);
      for (const row of rows) expect(row.length).toBeLessThanOrEqual(36);
    }
  });

  test('用到的表情都有立繪，五種表情都用得到', () => {
    const faces = [...new Set(lines.flatMap((l) => l.face ?? []))];
    for (const face of faces) expect(portraits).toContain(`../../assets/portraits/yuu_${face}.webp`);
    expect(faces).toHaveLength(5);
  });

  test('森林裡只有小悠說話', () => {
    expect(SPEAKER).toBe('小悠');
    const { forest1, forest2, king, forestEnd } = DIALOGUE;
    for (const l of [forest1, forest2, king, forestEnd].flat()) expect(Object.keys(l).sort()).toEqual(['face', 'text']);
  });

  test('一句話不是小悠說的（有表情），就是別人說的（有名字）', () => {
    for (const l of lines) expect(Object.keys(l).sort()).toEqual([l.who ? 'text' : 'face', l.who ? 'who' : 'text']);
  });

  test('第一次進薩爾吉亞：和旅店老闆娘輪流說', () => {
    expect(DIALOGUE.salgia.map((l: Line) => l.who ?? l.face)).toEqual([
      'normal', 'happy', '旅店老闆娘', 'uncomfortable', '旅店老闆娘', 'uncomfortable', '旅店老闆娘', 'uncomfortable',
      '旅店老闆娘', 'happy', '旅店老闆娘', '旅店老闆娘', 'talk', '旅店老闆娘', '旅店老闆娘', 'talk',
    ]);
  });

  test('別人對小悠說話用「妳」「姊姊」', () => {
    for (const { text, who } of [...lines, ...[SALGIA_NPCS, PRACTICE_NPCS, JUMP_NPCS].flat().flatMap((n) => n.talks.flatMap((t) => t.lines))]) if (who) expect(text).not.toMatch(/[你姐]/);
  });
});

describe('開場', () => {
  test('兩張圖配七句話，順序照定稿；小悠說的用引號包起來，其他是旁白', () => {
    expect(OPENING.map(({ image, lines }) => [image, lines.map((l) => l.text)])).toEqual([
      ['opening_meteor', ['那是個很適合睡覺的夜晚。', '數不清的紅色流星落向世界各地，看見的人都說很漂亮，紛紛許起願來。', '只有一把劍，感應到了這場異變。']],
      ['opening_wake', ['從那晚起，守護之劍「光斬」每天一大早就吵醒它的主人。', '「唔……太陽才剛出來……」', '「再五分鐘……」', '這天早上，森林裡傳來了騷動。']],
    ]);
  });

  test('圖都有檔案，每一句放得進一行，不放立繪', () => {
    const images = Object.keys(import.meta.glob('../../assets/backgrounds/*'));
    for (const { image, lines } of OPENING) {
      expect(images).toContain(`../../assets/backgrounds/${image}.webp`);
      for (const l of lines) {
        expect(l.text.length).toBeLessThanOrEqual(36);
        expect(l.face).toBeUndefined();
      }
    }
  });
});
