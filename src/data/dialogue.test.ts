import { describe, expect, test } from 'vitest';
import { DIALOGUE, SPEAKER } from './dialogue';

const lines = Object.values(DIALOGUE).flat();
const portraits = Object.keys(import.meta.glob('../../assets/portraits/*'));

describe('對話', () => {
  test('四段都有台詞，每一句都用引號包起來、放得進一行', () => {
    expect(Object.entries(DIALOGUE).map(([id, l]) => [id, l.length])).toEqual([
      ['forest1', 4],
      ['forest2', 3],
      ['king', 3],
      ['forestEnd', 4],
    ]);
    for (const { text } of lines) {
      expect(text).toMatch(/^「.+」$/);
      expect(text.length).toBeLessThanOrEqual(36);
    }
  });

  test('用到的表情都有立繪，五種表情都用得到', () => {
    const faces = [...new Set(lines.map((l) => l.face))];
    for (const face of faces) expect(portraits).toContain(`../../assets/portraits/yuu_${face}.webp`);
    expect(faces).toHaveLength(5);
  });

  test('只有小悠說話', () => {
    expect(SPEAKER).toBe('小悠');
    for (const l of lines) expect(Object.keys(l).sort()).toEqual(['face', 'text']);
  });
});
