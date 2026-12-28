// 身上的蛛網：被黏網打中就纏住，揮幾段普攻或放技能才解除；不 import phaser
import { ticks, WEB } from '../data/tuning';

export interface Web {
  on: boolean;
  /** 已經砍了幾段 */
  cuts: number;
  /** 剛被砍、剛破掉的圖還要顯示幾個 tick */
  cutT: number;
  tearT: number;
  /** 還有幾個 tick 不會再被纏住 */
  immune: number;
}

export const newWeb = (): Web => ({ on: false, cuts: 0, cutT: 0, tearT: 0, immune: 0 });

/** 被打中：已經纏著、剛解除不久都沒有變化 */
export function catchWeb(w: Web): void {
  if (!w.on && w.immune === 0) Object.assign(w, newWeb(), { on: true });
}

/** 揮了一段普攻 */
export function cutWeb(w: Web): void {
  if (!w.on) return;
  w.cutT = ticks(WEB.cutMs);
  if (++w.cuts >= WEB.cuts) breakWeb(w);
}

/** 解除 */
export function breakWeb(w: Web): void {
  if (w.on) Object.assign(w, newWeb(), { tearT: ticks(WEB.tearMs), immune: ticks(WEB.immuneMs) });
}

export function tickWeb(w: Web): void {
  for (const k of ['cutT', 'tearT', 'immune'] as const) if (w[k] > 0) w[k]--;
}

/** 顯示哪一張：0＝平常、1＝被揮砍、2＝破掉；沒有蛛網是 null */
export const webFrame = (w: Web): 0 | 1 | 2 | null => (w.on ? (w.cutT > 0 ? 1 : 0) : w.tearT > 0 ? 2 : null);
