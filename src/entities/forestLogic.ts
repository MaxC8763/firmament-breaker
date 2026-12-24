// 森林怪物的決策：一彈一彈地前進。受擊、霸體、死亡和其他雜兵共用 enemyLogic；不 import phaser，數值從 tuning 來
import { FOREST, TICK_HZ, type ForestKind } from '../data/tuning';
import { EnemyState, type EnemyLogic, type EnemyOutput } from './enemyLogic';

export const isForest = (kind: string): kind is ForestKind => Object.hasOwn(FOREST, kind);
const specOf = (e: EnemyLogic) => FOREST[e.kind as ForestKind];

/** 一下小跳分三段：壓扁、離地、落地緩衝，各占多少；只有離地那段往前 */
const HOP = { squat: 0.2, air: 0.6 };

/** 一下小跳幾個 tick */
const hopTicks = ({ px, speed }: { px: number; speed: number }) => Math.round((px / speed) * TICK_HZ);

/** 小跳進行到哪：離地那段的進度（0～1），不在離地那段是 null */
function hopAir(t: number, n: number): number | null {
  const u = (t / n - HOP.squat) / HOP.air;
  return u >= 0 && u < 1 ? u : null;
}

/**
 * 小跳的畫面：圖往上移 lift px（身體的判定框留在地面）、顯示移動動作的第幾格（壓扁、彈起、騰空、落地）；沒在跳是 null
 */
export function hopView(e: EnemyLogic): { lift: number; frame: number } | null {
  if (!isForest(e.kind) || e.state !== EnemyState.Walk) return null;
  const { hop } = specOf(e);
  const u = hopAir(e.hopT - 1, hopTicks(hop));
  if (u === null) return { lift: 0, frame: e.hopT - 1 < hopTicks(hop) * HOP.squat ? 0 : 3 };
  return { lift: hop.height * 4 * u * (1 - u), frame: u < 0.5 ? 1 : 2 };
}

/** 能自由行動的一個 tick：這一下跳完才重新看主角在哪 */
export function tickForest(e: EnemyLogic, dx: number): EnemyOutput {
  const { chaseRange, hop } = specOf(e);
  const n = hopTicks(hop);
  if (e.state !== EnemyState.Walk || e.hopT >= n) {
    e.hopT = 0;
    if (dx) e.facing = dx > 0 ? 1 : -1;
    e.state = dx !== 0 && Math.abs(dx) <= chaseRange ? EnemyState.Walk : EnemyState.Idle;
    if (e.state === EnemyState.Idle) return { vx: 0 };
  }
  const air = hopAir(e.hopT++, n);
  // 往前的 tick 數是整數：用實際的格數分攤，一下剛好前進 px
  return { vx: air === null ? 0 : (e.facing * hop.px * TICK_HZ) / airTicks(n) };
}

const airTicks = (n: number) => Array.from({ length: n }, (_, t) => hopAir(t, n)).filter((u) => u !== null).length;
