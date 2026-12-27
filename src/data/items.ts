// 道具吃掉之後的事：平常吃掉就沒了，會再生的地圖過一陣子長回來。跟著邏輯 tick 走，所以暫停與對話中不計時
import { ticks } from './tuning';

/** 吃掉的道具過多久長回來 */
export const RESPAWN_MS = 5000;

/** gone＝還要幾個 tick 才長回來，0 是在場上 */
export interface ItemState {
  gone: number;
}
export const newItem = (): ItemState => ({ gone: 0 });

/** 一個 tick：touched＝主角碰到。eat＝這個 tick 吃掉了，back＝這個 tick 長回來了 */
export function tickItem(item: ItemState, touched: boolean, respawns: boolean): 'eat' | 'back' | null {
  if (item.gone > 0) return --item.gone === 0 ? 'back' : null;
  if (!touched) return null;
  item.gone = respawns ? ticks(RESPAWN_MS) : Infinity;
  return 'eat';
}
