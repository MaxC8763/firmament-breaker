// 異空柱的決策：站著不動、只扣血。受擊與死亡的流程和其他敵人共用 enemyLogic；不 import phaser，數值從 tuning 來
import { ENEMIES } from '../data/tuning';
import type { EnemyLogic } from './enemyLogic';

export const isPillar = (e: EnemyLogic) => e.kind === 'void_pillar';

/** 站著時播哪個動作：HP 剩一半以下是受損的樣子 */
export const pillarAction = (e: EnemyLogic) => (e.hp <= ENEMIES.void_pillar.hp / 2 ? 'hurt' : 'idle');
