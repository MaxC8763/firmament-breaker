// 異空柱的決策：站著不動、只扣血，定時生出異空擬體。受擊與死亡的流程和其他敵人共用 enemyLogic；不 import phaser，數值從 tuning 來
import { turnTo } from '../combat/motion';
import { ENEMIES, isBoss, ticks, type EnemyKind } from '../data/tuning';
import type { EnemyLogic, EnemyOutput } from './enemyState';
import { isForest } from './forestLogic';

const { hp, everyMs, warnMs, range, max } = ENEMIES.void_pillar;

export const isPillar = (e: EnemyLogic) => e.kind === 'void_pillar';

/** 快要生怪了：換成底部鼓起一團的樣子預告 */
const warning = (e: EnemyLogic) => e.timer >= ticks(everyMs) - ticks(warnMs);

/** 站著時播哪個動作：預告生怪，或 HP 剩一半以下是受損的樣子 */
export const pillarAction = (e: EnemyLogic) => (warning(e) ? 'spawn' : e.hp <= hp / 2 ? 'hurt' : 'idle');

/** 這張地圖的異空柱生得出哪些怪：場上有的雜兵，不含頭目、有霸體的、測試用的；每種一次，照出現的順序 */
export function spawnKinds(enemies: readonly { kind: EnemyKind }[]): EnemyKind[] {
  const kinds = new Set(enemies.map((e) => e.kind));
  return [...kinds].filter((k) => (isForest(k) || k === 'mine_spider') && !isBoss(k) && ENEMIES[k].armorHits === 0);
}

/** 有得生，而且自己生的（alive＝還活著幾隻）沒有滿 */
export const maySpawn = (kinds: readonly EnemyKind[], alive: number) => kinds.length > 0 && alive < max;

/** 一個 tick：主角在範圍內、准生怪（may）才倒數，不然停在原地不歸零；數滿就從靠主角的那一側生一隻 */
export function tickPillar(e: EnemyLogic, dx: number, may: boolean): EnemyOutput {
  if (!may || Math.abs(dx) > range) return { vx: 0 };
  const warned = warning(e);
  e.timer++;
  if (warning(e) && !warned) turnTo(e, dx);
  if (e.timer < ticks(everyMs)) return { vx: 0 };
  e.timer = 0;
  return { vx: 0, spawn: e.spawned++, sfx: 'void_emerge' };
}
