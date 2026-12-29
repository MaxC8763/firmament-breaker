// 暫停畫面的內容：有哪些分頁、每一頁寫什麼
import { STAGES, type Entry, type RegionId, type StageData } from './maps';
import { DASH, ENEMIES, SUPER_A, SUPER_D, SUPER_S, type EnemyKind } from './tuning';

/** 操作說明的一列。keys 用空白隔開，「或」「+」是連接的字，其他都是按鍵；cost＝消耗多少 MP */
export interface Control {
  keys: string;
  name: string;
  text: string;
  cost?: number;
}

/** 圖上寫著標題，下面一段一段的文字。image＝遠景圖（assets/backgrounds/ 的檔名）；有 foe 就把牠放在圖上 */
export interface Story {
  title: string;
  image: string;
  text: string[];
  foe?: EnemyKind;
}

export type PausePage = { tab: '操作說明'; controls: Control[] } | { tab: '地區簡介' | 'BOSS'; story: Story };

const CONTROLS: Control[] = [
  { keys: '← →', name: '移動', text: '按住方向鍵向左或向右走。' },
  { keys: '← ← 或 → →', name: '跑步', text: '快速連按同方向兩次，第二次按住不放。' },
  { keys: 'Z', name: '跳躍', text: '在地面按下跳躍鍵起跳，長按能跳更高。' },
  { keys: 'Z Z', name: '二段跳', text: '起跳後，在空中再按一次跳躍鍵。' },
  { keys: '↓ + Z', name: '穿越平台', text: '站在單向平台上，按住下鍵再跳躍即可落下。' },
  { keys: 'X', name: '普通攻擊', text: '連續按下可使出最多三段斬擊。' },
  { keys: 'C', name: '裂空刃', text: '突進斬擊。途中按 C 停下、X 揮劍。', cost: DASH.cost },
  { keys: 'A', name: '爆破疾風斬', text: '揮出劍氣，造成多段傷害。', cost: SUPER_A.cost },
  { keys: 'S', name: '御劍術', text: '放出飛劍，追擊畫面內的敵人。', cost: SUPER_S.cost },
  { keys: 'D', name: '旋風刀', text: '捲起暴風圈，反射敵方彈丸。', cost: SUPER_D.cost },
];

const REGIONS: Record<RegionId, Story> = {
  forest: {
    title: '邂逅之森',
    image: 'forest_far',
    text: [
      '薩爾吉亞鎮外，陽光穿過疏落的樹冠，照亮林間交錯的小徑。沿著淺溪往前走，可以看見一叢叢野莓。',
      '留意草叢裡的動靜，史萊姆和角兔常在這一帶出沒。',
    ],
  },
  salgia: {
    title: '薩爾吉亞',
    image: 'salgia_far',
    text: [
      '被明亮森林圍繞的樸實小鎮。木屋配上石砌的地基，外圍是一圈矮石牆，中心是圓形的市集廣場。',
      '藥草舖和旅店特別多，居民也很親切。走累了，就在這裡好好休息吧。',
    ],
  },
  mine: {
    title: '蠱毒礦山',
    image: 'mine_far',
    text: [
      '灰褐色的山脈，蘊含豐富的礦產，是附近居民主要的經濟來源。',
      '而山脈的饋贈帶來的是相應的危險性。礦坑內充滿晶刺、毒煙等危險，還是巨蟲們的家園，這就是它名稱的由來。',
      '來訪者務必小心腳步。',
    ],
  },
};

/** 小悠對頭目的感想 */
const BOSS_NOTES: Partial<Record<EnemyKind, string[]>> = {
  rabbit_chief: [
    '我最喜歡吃角兔燒烤了。',
    '牠們的肉好吃，角可以製藥，毛皮還能做成皮草，是非常有用的動物。',
    '這些生物平常性情溫順，不太主動攻擊人，像這樣對人瘋狂攻擊是很反常的狀況。',
    '……不過仔細想想，牠們好像確實很有理由對我們發火耶。',
  ],
  void_rabbit: [
    '這應該也是那些奇怪的柱子製造出來的吧。保留了角兔頭目的體型和速度，還能自行溶解後從死角攻擊。',
    '有這種東西存在，確實很難安心睡覺呢。',
    '得在這些東西學會複製更厲害的生物前全部處理掉。',
  ],
  abyss_spider: [
    '大型的敵人我打過不少，不過這種又大底盤又高的生物特別麻煩呢。沒辦法好好站在地面上砍牠。',
    '不過從下面鑽過去也很容易，下面的空間甚至都比我還高了，只要別挑在攻擊時這麼做就好。',
  ],
  slime_king: [
    '雖然在現在凶暴的史萊姆很罕見，但據說史萊姆原本就是很麻煩的東西。',
    '它們能鑽進各種角落，對人們和牲畜造成威脅。',
    '但自從有人發現稀釋黏液能去角質後，人們便開始研究並培育出各種新品種。',
    '最後這些攻擊性低但繁殖能力強的史萊姆跑到野外，反而讓原本的史萊姆滅絕了。',
  ],
};

/** 這張小地圖的暫停畫面有哪些分頁，照順序：沒有地區、沒有頭目的就少那一頁 */
export function pausePages({ stage, map }: Pick<Entry, 'stage' | 'map'>): PausePage[] {
  const { region, maps }: StageData = STAGES[stage];
  const pages: PausePage[] = [{ tab: '操作說明', controls: CONTROLS }];
  if (region) pages.push({ tab: '地區簡介', story: REGIONS[region] });
  for (const { kind } of maps[map].enemies) {
    const foe = ENEMIES[kind];
    if ('boss' in foe && foe.boss) pages.push({ tab: 'BOSS', story: { title: foe.boss, image: maps[map].theme.far, text: BOSS_NOTES[kind] ?? [], foe: kind } });
  }
  return pages;
}
