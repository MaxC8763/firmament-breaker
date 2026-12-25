// 暫停畫面的內容：有哪些分頁、每一頁寫什麼
import type { Entry } from './maps';
import { DASH, SUPER_A, SUPER_D, SUPER_S } from './tuning';

/** 操作說明的一列。keys 用空白隔開，「或」「+」是連接的字，其他都是按鍵；cost＝消耗多少 MP */
export interface Control {
  keys: string;
  name: string;
  text: string;
  cost?: number;
}

export type PausePage = { tab: '操作說明'; controls: Control[] };

const CONTROLS: Control[] = [
  { keys: '← →', name: '移動', text: '按住方向鍵向左或向右走。' },
  { keys: '← ← 或 → →', name: '跑步', text: '快速連按同方向兩次，第二次按住不放。' },
  { keys: 'Z', name: '跳躍', text: '在地面按下跳躍鍵起跳。' },
  { keys: 'Z Z', name: '二段跳', text: '起跳後，在空中再按一次跳躍鍵。' },
  { keys: '↓ + Z', name: '穿越平台', text: '站在單向平台上，按住下鍵再跳躍即可落下。' },
  { keys: 'X', name: '普通攻擊', text: '連續按下可使出最多三段斬擊。' },
  { keys: 'C', name: '裂空刃', text: '向前突進，斬擊沿途的敵人。', cost: DASH.cost },
  { keys: 'A', name: '爆破疾風斬', text: '揮出劍氣，造成多段傷害。', cost: SUPER_A.cost },
  { keys: 'S', name: '御劍術', text: '放出飛劍，追擊畫面內的敵人。', cost: SUPER_S.cost },
  { keys: 'D', name: '旋風刀', text: '捲起暴風圈，反射敵方彈丸。', cost: SUPER_D.cost },
];

/** 這張小地圖的暫停畫面有哪些分頁，照順序 */
export function pausePages(_at: Pick<Entry, 'stage' | 'map'>): PausePage[] {
  return [{ tab: '操作說明', controls: CONTROLS }];
}
