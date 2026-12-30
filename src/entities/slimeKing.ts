// 史萊姆王的連續泰山壓頂：深蹲之後，跳出畫面 → 影子跟著主角 → 影子固定 → 落下 → 停頓，重複幾次。不 import phaser，數值從 tuning 來
import { slideSpeed } from '../combat/motion';
import { FOREST, GROUND_Y, ticks, type ForestAttack } from '../data/tuning';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyState';
import type { ForestMove } from './forestLogic';

type Slam = Extract<ForestAttack, { type: 'slam' }>;
const NEXT = { rise: 'track', track: 'lock', lock: 'fall', fall: 'land' } as const;

const slamOf = (e: EnemyLogic): Slam | null => {
  const a = e.kind === 'slime_king' && e.state === EnemyState.Attack && e.move ? FOREST.slime_king.attacks[e.move.i] : null;
  return a?.type === 'slam' ? a : null;
};
const last = (m: ForestMove, a: Slam) => m.n === a.trackMs.length - 1;

/** 目前這一段幾個 tick */
const length = (m: ForestMove, a: Slam) =>
  ticks({ rise: a.riseMs, track: a.trackMs[m.n!], lock: a.lockMs, fall: a.fallMs, land: last(m, a) ? a.recoverMs : a.landMs }[m.phase as keyof typeof NEXT | 'land']);

/** 開始第 n 跳（0 起算） */
export function slamJump(e: EnemyLogic, a: Slam, n: number): EnemyOutput {
  e.move = { ...e.move!, phase: 'rise', t: 0, n };
  return { ...place(e, a, 0), sfx: a.sfx };
}

/** 跳起來之後的一個 tick；最後一跳停頓完是 null */
export function tickSlam(e: EnemyLogic, a: Slam, dx: number): EnemyOutput | null {
  const m = e.move!;
  if (m.t >= length(m, a)) {
    if (m.phase === 'land') return last(m, a) ? null : slamJump(e, a, m.n! + 1);
    m.phase = NEXT[m.phase as keyof typeof NEXT];
    m.t = 0;
    if (m.phase === 'fall') e.swingHit = false;
    if (m.phase === 'land') return { vx: 0, wall: true, sfx: a.landSfx, dust: { x: e.x, y: GROUND_Y, width: a.dustWidth } };
  }
  return place(e, a, dx);
}

/** 這個 tick 結束時離地多高、往哪邊移 */
function place(e: EnemyLogic, a: Slam, dx: number): EnemyOutput {
  const m = e.move!;
  if (m.phase === 'land') return { vx: 0 };
  const u = (m.t + 1) / length(m, a);
  const lift = m.phase === 'rise' ? a.top * u * (2 - u) : m.phase === 'fall' ? a.top * (1 - u * u) : a.top;
  return { vx: m.phase === 'track' ? slideSpeed(dx, a.speed) : 0, y: GROUND_Y - lift };
}

/** 地上的影子：落點，locked＝已經固定。人在上面的時候才有 */
export function shadowOf(e: EnemyLogic): { x: number; locked: boolean } | null {
  const phase = slamOf(e) && e.move!.phase;
  return phase === 'track' || phase === 'lock' || phase === 'fall' ? { x: e.x, locked: phase !== 'track' } : null;
}

/** 整隻都在畫面上方外面 */
export const offscreen = (e: EnemyLogic) => slamOf(e) !== null && e.y < 0;

/** 最後一跳落地之後暈住 */
export const slamDazed = (e: EnemyLogic) => {
  const a = slamOf(e);
  return a !== null && e.move!.phase === 'land' && last(e.move!, a);
};
