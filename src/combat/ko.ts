// 打倒頭目的演出：時間表。不 import phaser；t＝打倒之後過了幾個 tick（1/60 秒），不受慢動作影響
import { KO, ticks } from '../data/tuning';

/** 演出第 t 個 tick 的樣子；over＝演完了 */
export interface KoView {
  over: boolean;
}

export const koAt = (t: number): KoView => ({ over: t >= ticks(KO.ms) });
