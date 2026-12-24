// 劇情對話：每段照順序播，一句一個表情。說話的都是小悠

/** 立繪的表情：assets/portraits/ 的 yuu_<表情> */
export type Face = 'normal' | 'talk' | 'happy' | 'serious' | 'uncomfortable';
export interface Line {
  text: string;
  face: Face;
}

export const SPEAKER = '小悠';
export const DIALOGUE = {
  /** 進第一關 */
  forest1: [
    { text: '「……光斬，拜託，讓我睡一下。」', face: 'uncomfortable' },
    { text: '「從流星那晚開始，你就一直這樣。」', face: 'normal' },
    { text: '「連史萊姆和角兔都這麼凶。好麻煩……」', face: 'uncomfortable' },
    { text: '「全部清乾淨，就能睡了吧。」', face: 'talk' },
  ],
} satisfies Record<string, Line[]>;
export type DialogueId = keyof typeof DIALOGUE;
