// 打倒頭目的演出：時間表與音效。不 import phaser；t＝打倒之後過了幾個 tick（1/60 秒），不受慢動作影響
import { KO, ticks, type KoSfx } from '../data/tuning';
import type { Move } from '../entities/heroLogic';

/** 演出第 t 個 tick 的樣子：over＝演完了；shots＝場上的招式剩多少不透明度；slow＝慢動作中 */
export interface KoView {
  over: boolean;
  shots: number;
  slow: boolean;
}

export const koAt = (t: number): KoView => ({
  over: t >= ticks(KO.ms),
  shots: Math.max(0, 1 - t / ticks(KO.fadeMs)),
  slow: t <= ticks(KO.slowMs),
});

/** 頭目的種類：生物體、異空系、結晶體（以異空柱或結晶體構成的） */
export type BossNature = 'creature' | 'void' | 'crystal';

/** 揮劍、突刺、飛劍：打倒生物體的頭目時播劍的音效。爆破疾風斬與旋風刀的斬擊不算 */
const BLADE: readonly Move[] = ['x1', 'x2', 'x3', 'c_dash', 's_throw', 's_control', 's_catch'];

/** 打倒頭目播哪個音效：先看頭目的種類，再看最後一擊是哪一招揮劍打的（劍氣、暴風圈這類是 null）。沒有指定種類的當成生物體 */
export function koSfx(nature: BossNature | undefined, move: Move | null): KoSfx {
  if (nature === 'crystal') return 'ko_crystal';
  if (nature === 'void') return 'ko_void';
  return move && BLADE.includes(move) ? 'ko_blade' : 'ko_creature';
}
