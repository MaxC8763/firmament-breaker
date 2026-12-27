// 劇情對話：每段照順序播，小悠的話一句一個表情，別人的話寫名字；開場另外有旁白

import type { StageId } from './maps';

/** 立繪的表情：assets/portraits/ 的 yuu_<表情> */
export type Face = 'normal' | 'talk' | 'happy' | 'serious' | 'uncomfortable';
export interface Line {
  /** 用「」包起來的是有人說的，沒有的是旁白 */
  text: string;
  /** 小悠的表情。沒給的時候：別人說話就沿用上一次的，不然不放立繪 */
  face?: Face;
  /** 說話的人；沒給就是小悠 */
  who?: string;
}
/** 一段對話。最後一句可以帶兩個選項，「不要」的那一項放後面：按 Esc 跳過等於選它 */
export interface Talk {
  lines: Line[];
  choices?: [string, string];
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
  /** 進第二關 */
  forest2: [
    { text: '「這種紅黑色的柱子，以前沒有吧。」', face: 'normal' },
    { text: '「還會做假的史萊姆……學得真不像。」', face: 'talk' },
    { text: '「不打碎就會一直冒出來。好麻煩……」', face: 'uncomfortable' },
  ],
  /** 史萊姆王開戰前 */
  king: [
    { text: '「……好大。」', face: 'normal' },
    { text: '「牠把柱子吞下去了？」', face: 'talk' },
    { text: '「很難受吧。馬上就結束了。」', face: 'serious' },
  ],
  /** 第一次打完第三關 */
  forestEnd: [
    { text: '「森林安靜了。」', face: 'happy' },
    { text: '「……光斬，你怎麼還在鬧？」', face: 'uncomfortable' },
    { text: '「東邊？」', face: 'talk' },
    { text: '「好麻煩……早點弄完，早點睡。」', face: 'normal' },
  ],
  /** 第一次進薩爾吉亞 */
  salgia: [
    { text: '「有旅店。……有床。」', face: 'happy' },
    { text: '「哎呀，旅人？你看起來好幾天沒睡了。」', who: '旅店老闆娘' },
    { text: '「有把劍不讓我睡。」', face: 'uncomfortable' },
    { text: '「這幾天大家都睡不好。流星落在礦山以後，入山的礦工一個都沒回來。」', who: '旅店老闆娘' },
    { text: '「礦山……在東邊？」', face: 'normal' },
    { text: '「往東的路上就是。急著走嗎？先在鎮上歇歇吧。」', who: '旅店老闆娘' },
    { text: '「好麻煩……休息完就去看看。」', face: 'talk' },
  ],
  /** 第一次進跳躍挑戰：示範之前 */
  jumpAsk: [
    { text: '「就是這裡！下一個草台好遠喔……姊姊，你跳得過去嗎？」', who: '採莓少年' },
    { text: '「好麻煩……看好了。」', face: 'talk' },
  ],
  /** 示範之後 */
  jumpPraise: [
    { text: '「哇——！真是太厲害了！」', who: '採莓少年' },
    { text: '「在空中揮劍會往前飄，裂空刃也行。就這樣。」', face: 'normal' },
    { text: '「掉下來就從第一個草台再爬。想回去的話，跟我說一聲！」', who: '採莓少年' },
    { text: '「剛剛那次不算嗎……」', face: 'uncomfortable' },
  ],
  /** 之後再進來 */
  jumpAgain: [{ text: '「野莓又長出來了喔！」', who: '採莓少年' }],
  /** 跳躍挑戰的終點：摘到野莓 */
  berries: [{ text: '「摘到了。……回去等派。」', face: 'happy' }],
  /** 帶著野莓回到鎮上 */
  pie: [
    { text: '「好多野莓！奶奶已經在烤了，這塊給你！」', who: '採莓少年' },
    { text: '「……好吃。值得跳。」', face: 'happy' },
  ],
} satisfies Record<string, Line[]>;
/** 開場：一張圖（assets/backgrounds/ 的檔名）配一段話 */
export const OPENING: { image: string; lines: Line[] }[] = [
  {
    image: 'opening_meteor',
    lines: [
      { text: '那是個很適合睡覺的夜晚。' },
      { text: '數不清的紅色流星落向世界各地，看見的人都說很漂亮，紛紛許起願來。' },
      { text: '只有一把劍，感應到了這場異變。' },
    ],
  },
  {
    image: 'opening_wake',
    lines: [
      { text: '從那晚起，守護之劍「光斬」每天一大早就吵醒它的主人。' },
      { text: '「唔……太陽才剛出來……」' },
      { text: '「再五分鐘……」' },
      { text: '這天早上，森林裡傳來了騷動。' },
    ],
  },
];
export type DialogueId = keyof typeof DIALOGUE;
/** 每一關什麼時候播哪一段：進關卡、頭目開戰前、打完 */
export const STAGE_TALK: Partial<Record<StageId, Partial<Record<'enter' | 'boss' | 'clear', DialogueId>>>> = {
  'forest-1': { enter: 'forest1' },
  'forest-2': { enter: 'forest2' },
  'forest-3': { boss: 'king', clear: 'forestEnd' },
  salgia: { enter: 'salgia' },
};
