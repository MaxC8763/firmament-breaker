// 從城鎮帶走的食物：同時只帶一份，進下一個戰鬥關卡時吃掉。不進存檔，關掉網頁就沒了
import { STAGES, type Entry } from './maps';
import { HERO } from './tuning';

export type Food = 'skewer' | 'pie';
export const FOODS: Record<Food, { name: string; mp: number }> = {
  skewer: { name: '角兔燒烤', mp: 100 },
  pie: { name: '野莓派', mp: HERO.mpMax },
};
/** 帶著的食物記在 registry 的哪裡 */
export const FOOD_KEY = 'food';

/** 拿到一份之後帶著哪一份：野莓派不會被換掉 */
export const take = (now: Food | null, got: Food): Food => (now === 'pie' ? now : got);

/** 從大地圖進一關：戰鬥的關卡當場吃掉、開場就有 MP；城鎮照舊帶著 */
export const eat = (entry: Entry, food: Food | null): { entry: Entry; food: Food | null } =>
  !food || STAGES[entry.stage].maps[0].town ? { entry, food } : { entry: { ...entry, mp: FOODS[food].mp }, food: null };

export const foodLine = (food: Food) => `帶著${FOODS[food].name}：下一關開場 MP ${FOODS[food].mp}`;
