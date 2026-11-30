// 主角各招的攻擊實例設定與命中停頓：不 import phaser，場景照這張表建攻擊實例、決定停多久
import { DASH, SLASH, SUPER_A, SUPER_D, SUPER_S } from '../data/tuning';
import type { Move } from '../entities/heroLogic';
import { singleHit, type AttackSpec } from './attack';

/** 單段攻擊：每個敵人 1 段，造成傷害時停 hitstopMs */
const single = (n: { damage: number; mp: number; hitstopMs: number }) => ({ spec: singleHit(n), hitstopMs: n.hitstopMs });

/** 各招的攻擊實例與造成傷害時的停頓；御劍術的三個動作共用飛劍的刺擊 */
export const MOVE_HIT: Record<Move, { spec: AttackSpec; hitstopMs: number }> = {
  x1: single(SLASH),
  x2: single(SLASH),
  x3: single(SLASH),
  c_dash: single(DASH),
  a_slash: single(SUPER_A),
  s_throw: single(SUPER_S),
  s_control: single(SUPER_S),
  s_catch: single(SUPER_S),
  d_slash: single(SUPER_D),
};
