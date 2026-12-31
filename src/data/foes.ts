// 每種怪物和別種不一樣的地方，一種一筆。加新怪物時少一筆、少一欄，型別檢查都不會過。數值在 tuning，判定框在 hitboxes.json
import type { EnemyKind } from './tuning';

export interface Foe {
  /** 怎麼決定動作、出招顯示什麼：enemyLogic 的 BRAINS。森林怪物共用一種，差別都在數值 */
  brain: 'grunt' | 'gunner' | 'heavy' | 'dummy' | 'pillar' | 'forest' | 'spider' | 'abyss';
  /** 被打中：stagger＝硬直、後退；steady＝推不動也不硬直，破甲才倒下；brittle＝打碎之前沒有反應；sway＝打不壞，只會晃 */
  hit: 'stagger' | 'steady' | 'brittle' | 'sway';
  /** 碰到牠會受傷 */
  harmful: boolean;
  /** 雜兵：黏網纏得住，碰到晶刺當場倒下 */
  mob: boolean;
  /** 異空柱生得出牠的擬體；頭目和有霸體的不行 */
  spawnable: boolean;
  /** 倒下時融化，不播倒下的動作（擬體不管是哪一種都會融化） */
  melts: boolean;
  /** 腳下有陰影；地上的影子是落點預告的沒有，混在一起會看錯 */
  shadow: boolean;
}

export const FOES: Record<EnemyKind, Foe> = {
  // 測試關與練習場
  grunt:         { brain: 'grunt',  hit: 'stagger', harmful: true,  mob: true,  spawnable: false, melts: false, shadow: true },
  gunner:        { brain: 'gunner', hit: 'stagger', harmful: true,  mob: true,  spawnable: false, melts: false, shadow: true },
  heavy:         { brain: 'heavy',  hit: 'stagger', harmful: true,  mob: true,  spawnable: false, melts: false, shadow: true },
  dummy:         { brain: 'dummy',  hit: 'sway',    harmful: false, mob: false, spawnable: false, melts: false, shadow: true },
  // 邂逅之森
  slime:         { brain: 'forest', hit: 'stagger', harmful: true,  mob: true,  spawnable: true,  melts: false, shadow: true },
  poison_slime:  { brain: 'forest', hit: 'stagger', harmful: true,  mob: true,  spawnable: true,  melts: false, shadow: true },
  horned_rabbit: { brain: 'forest', hit: 'stagger', harmful: true,  mob: true,  spawnable: true,  melts: false, shadow: true },
  big_slime:     { brain: 'forest', hit: 'stagger', harmful: true,  mob: true,  spawnable: false, melts: false, shadow: true },
  rabbit_chief:  { brain: 'forest', hit: 'stagger', harmful: true,  mob: false, spawnable: false, melts: false, shadow: true },
  void_pillar:   { brain: 'pillar', hit: 'brittle', harmful: false, mob: false, spawnable: false, melts: false, shadow: true },
  void_rabbit:   { brain: 'forest', hit: 'stagger', harmful: true,  mob: false, spawnable: false, melts: true,  shadow: true },
  slime_king:    { brain: 'forest', hit: 'stagger', harmful: true,  mob: false, spawnable: false, melts: false, shadow: false },
  // 蠱毒礦山
  mine_spider:   { brain: 'spider', hit: 'stagger', harmful: true,  mob: true,  spawnable: true,  melts: false, shadow: true },
  abyss_spider:  { brain: 'abyss',  hit: 'steady',  harmful: true,  mob: false, spawnable: false, melts: false, shadow: false },
};
