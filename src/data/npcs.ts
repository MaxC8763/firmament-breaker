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
    { lines: ['「床鋪好了，隨時可以睡。」', yuu('「謝謝。」', 'talk'), yuu('看來今晚我又睡不著了。', 'normal')] },
    { lines: ['「礦工們的房間，我每天都還在打掃。」', yuu('「……會用到的。」', 'serious')] },
  ]),
  npc('藥草舖的奶奶', 'npc_herbalist', 1080, [
    { lines: ['「角兔的角磨成粉，退燒很有用。」', yuu('「肉也很有用。」', 'happy')] },
    { lines: ['「史萊姆黏液對皮膚很好喔。妳想試試嗎？」', yuu('「不用了，我剛剛已經擦過很多了。」', 'uncomfortable')] },
  ]),
  npc('打瞌睡的老爺爺', 'npc_sleeper', 1500, [
    { lines: ['「呼……呼……」', yuu('發生這種大事還睡得著。', 'normal'), yuu('……根本就是我的夢想。', 'normal')] },
    { lines: ['「嗯？我沒睡，我在想事情。」', yuu('「我也常常這樣想事情。」', 'talk')] },
    { lines: ['「東方的那座礦山，別名『蠱毒礦山』。」', '「那裡礦產豐富，不過有毒氣體和蟲子也很多。不少礦工都帶著一身病退休。」', yuu('「老爺爺總是看起來這麼累，難道也是……」', 'talk'), '「不不不，我是做木工的。」', yuu('只是單純愛打瞌睡嗎……', 'happy')] },
  ]),
  npc('烤肉攤大叔', 'npc_griller', 2050, [
    { lines: ['「角兔燒烤，外酥內嫩！」'], choices: ['給我來一份', '先不用'] },
    { lines: [yuu('「……手上的還沒吃完，等等再買吧。」', 'normal')] },
  ], 'food'),
  npc('礦工的女兒', 'npc_miner_girl', 2600, [
    { lines: ['「爸爸說要帶亮晶晶的石頭給我，但出門好幾天了還沒回來。」', yuu('「大概是找石頭多花了點時間吧。我去看看他找到了沒。」', 'happy')] },
    { lines: ['「姊姊的劍也亮晶晶的。」', yuu('「它晚上也這麼亮，很困擾。」', 'uncomfortable')] },
    { lines: ['「爸爸說裡面有很多蜘蛛，被蛛絲纏住很麻煩。」', '「不過姊姊帶著一把長劍，應該沒問題吧。」', yuu('「當然，被纏住的話我用劍揮一揮就好了。」', 'happy')] },
  ]),
  npc('退役的劍士教練', 'npc_coach', 2850, [
    { lines: ['「要練劍嗎？木樁隨妳打，打不壞的，也不用擔心沒力氣。」'], choices: ['去練習', '先不用'] },
    { lines: ['「妳會裂空刃嗎？在斬擊後馬上使用的話，可以更快回復姿態喔。」', yuu('「我知道，只是手會比較酸就是了。」', 'talk')], choices: ['去練習', '先不用'] },
    { lines: ['「在使用裂空刃的途中再使用一次裂空刃的話，就能馬上停下來喔。」', yuu('「這到底是什麼原理……」', 'uncomfortable'), '「不知道，可能是負負得正吧。」', yuu('「負負得正是這樣用的嗎？」', 'uncomfortable')], choices: ['去練習', '先不用'] },
  ], 'practice'),
  npc('採莓少年', 'npc_berry_boy', 3400, [
    {
      lines: [
        '「姊姊，妳跳得高不高？」',
        yuu('「看心情。」', 'normal'),
        '「森林裡有一種超好吃的野莓，只長在高處。」',
        '「奶奶說有那種野莓，就能烤野莓派。\n可是我根本爬不上那麼高又那麼遠的地方。」',
        yuu('「……野莓派。」', 'serious'),
      ],
      choices: ['走吧', '好累，算了'],
    },
    { lines: ['「姊姊，要去摘野莓嗎？」'], choices: ['走吧', '好累，算了'] },
  ], 'jump'),
];

/** 練習場：教練在這裡等，想回去就找他 */
export const PRACTICE_NPCS: Npc[] = [npc('退役的劍士教練', 'npc_coach', 420, [{ lines: ['「練夠了嗎？」'], choices: ['回鎮上', '再練一下'] }], 'back')];

/** 跳躍挑戰的入口：少年在這裡等，想回去就找他 */
export const JUMP_NPCS: Npc[] = [npc('採莓少年', 'npc_berry_boy', 360, [{ lines: ['「要回鎮上了嗎？」'], choices: ['回鎮上', '再試一下'] }], 'back')];
