// 主角各招的攻擊實例設定與命中停頓：不 import phaser，場景照這張表建攻擊實例、決定停多久
import { DASH, SLASH, SUPER_A, SUPER_D, SUPER_S } from '../data/tuning';
import type { Move } from '../entities/heroLogic';
import { multiHit, singleHit, type AttackSpec } from './attack';

/** 單段攻擊：每個敵人 1 段，造成傷害時停 hitstopMs */
const single = (n: { damage: number; mp: number; hitstopMs: number }) => ({ spec: singleHit(n), hitstopMs: n.hitstopMs });

/** 御劍術的飛劍：同一個敵人可以被刺好幾下（合計最多 maxHits 下由飛劍自己算），每刺中一下停一下 */
const sword = { spec: multiHit({ ...SUPER_S, intervalMs: 0 }), hitstopMs: SUPER_S.hitstopMs };

/** 各招的攻擊實例與造成傷害時的停頓；御劍術的三個動作共用飛劍的刺擊 */
export const MOVE_HIT: Record<Move, { spec: AttackSpec; hitstopMs: number }> = {
  x1: single(SLASH),
  x2: single(SLASH),
  x3: single(SLASH),
  c_dash: single(DASH),
  a_slash: single(SUPER_A),
  s_throw: sword,
  s_control: sword,
  s_catch: sword,
  d_slash: single(SUPER_D),
};
