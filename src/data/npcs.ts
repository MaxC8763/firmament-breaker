// 城鎮的居民：站在哪裡、說什麼。說話的只有居民自己和小悠
import type { Face, Line, Talk } from './dialogue';

export interface Npc {
  name: string;
  /** 圖：assets/town/ 的檔名 */
  art: string;
  x: number;
  /** 每次對話播一段，輪流；有工作的居民照 talkOf 選 */
  talks: Talk[];
  /** food＝食物攤：給一份食物；jump＝帶路去跳躍挑戰；practice＝帶路去練習場；back＝回鎮上。都是選第一項才做 */
  job?: 'food' | 'jump' | 'practice' | 'back';
}

/** 現在說哪一段：times＝開遊戲後和他說過幾次，food＝帶著烤肉攤的食物，jumped＝完成過跳躍挑戰 */
export function talkOf({ talks, job }: Npc, times: number, { food, jumped }: { food: boolean; jumped: boolean }): Talk {
  if (job === 'food') return talks[Number(food)];
  // 帶路的只有第一次說來龍去脈，之後只問要不要去
  if (job === 'jump') return talks[Number(times > 0 || jumped)];
  return talks[times % talks.length];
}

const yuu = (text: string, face: Face): Line => ({ text, face });
/** 居民：字串是他自己說的 */
const npc = (name: string, art: string, x: number, talks: { lines: (string | Line)[]; choices?: Talk['choices'] }[], job?: Npc['job']): Npc => ({
  name,
  art,
  x,
  job,
  talks: talks.map((t) => ({ ...t, lines: t.lines.map((l) => (typeof l === 'string' ? { text: l, who: name } : l)) })),
});

export const SALGIA_NPCS: Npc[] = [
  npc('旅店老闆娘', 'npc_innkeeper', 620, [
    { lines: ['「床鋪好了，隨時可以睡。」', yuu('「現在就想睡。」', 'happy')] },
    { lines: ['「礦工們的房間，我每天都還在打掃。」', yuu('「……會用到的。」', 'serious')] },
  ]),
  npc('藥草舖的奶奶', 'npc_herbalist', 1080, [
    { lines: ['「角兔的角磨成粉，退燒很有用。」', yuu('「肉也很有用。」', 'happy')] },
    { lines: ['「史萊姆黏液要稀釋才能擦臉。你想試試嗎？」', yuu('「不用了，剛打完一堆。」', 'uncomfortable')] },
  ]),
  npc('打瞌睡的老爺爺', 'npc_sleeper', 1500, [
    { lines: ['「呼……呼……」', yuu('「……好羨慕。」', 'normal')] },
    { lines: ['「嗯？我沒睡，我在想事情。」', yuu('「我也常常這樣想事情。」', 'talk')] },
  ]),
  npc('烤肉攤大叔', 'npc_griller', 2050, [
    { lines: ['「角兔燒烤，外酥內嫩！要出遠門的人免費！」', yuu('「十串。」', 'happy')], choices: ['拿一份', '先不用'] },
    { lines: ['「那是路上吃的，別現在就吃光！」', yuu('「……還剩一串。」', 'normal')] },
  ], 'food'),
  npc('礦工的女兒', 'npc_miner_girl', 2600, [
    { lines: ['「爸爸說要帶亮晶晶的石頭給我。」', yuu('「……我順路去催他。」', 'serious')] },
    { lines: ['「姊姊的劍也亮晶晶的。」', yuu('「它晚上也這麼亮，很困擾。」', 'uncomfortable')] },
  ]),
  npc('退役的劍士教練', 'npc_coach', 2850, [
    { lines: ['「要練劍嗎？木樁隨你打，打不壞的，也不用擔心沒力氣。」'], choices: ['去練習', '先不用'] },
    { lines: ['「收招的時候按 C，可以直接衝出去。」', yuu('「可以少走幾步，不錯。」', 'happy'), '「要去試試嗎？」'], choices: ['去練習', '先不用'] },
  ], 'practice'),
  npc('採莓少年', 'npc_berry_boy', 3400, [
    {
      lines: [
        '「姊姊，你跳得高不高？」',
        yuu('「看心情。」', 'normal'),
        '「森林裡有一排很高的草台，最裡面長著最甜的野莓！」',
        '「奶奶說有那種野莓，就能烤野莓派。可是我連第一個都爬不上去。」',
        yuu('「……派。」', 'happy'),
        yuu('「帶路。」', 'serious'),
      ],
      choices: ['去看看', '下次再說'],
    },
    { lines: ['「姊姊，要去摘野莓嗎？」'], choices: ['去看看', '下次再說'] },
  ], 'jump'),
];

/** 練習場：教練在這裡等，想回去就找他 */
export const PRACTICE_NPCS: Npc[] = [npc('退役的劍士教練', 'npc_coach', 420, [{ lines: ['「練夠了嗎？」'], choices: ['回鎮上', '再練一下'] }], 'back')];

/** 跳躍挑戰的入口：少年在這裡等，想回去就找他 */
export const JUMP_NPCS: Npc[] = [npc('採莓少年', 'npc_berry_boy', 360, [{ lines: ['「要回鎮上了嗎？」'], choices: ['回鎮上', '再試一下'] }], 'back')];
