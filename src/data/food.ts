// 從城鎮帶走的食物：不同的各帶一份，進戰鬥關卡時吃掉在大地圖上選的那一份。不進存檔，關掉網頁就沒了
import { STAGES, type Entry } from './maps';
import { HERO } from './tuning';

export type Food = 'skewer' | 'pie';
export const FOODS: Record<Food, { name: string; mp: number }> = {
  skewer: { name: '角兔燒烤', mp: 100 },
  pie: { name: '野莓派', mp: HERO.mpMax },
};
/** 帶著的食物（Food[]）記在 registry 的哪裡 */
export const FOOD_KEY = 'food';

/** 拿到一份之後帶著哪些：剛拿到的排最前面，同一種只帶一份 */
export const take = (now: Food[], got: Food): Food[] => [got, ...now.filter((f) => f !== got)];

/** 從大地圖進一關：戰鬥的關卡當場吃掉選的那一份、開場就有 MP；城鎮照舊帶著。picked 是 null＝先不吃 */
export const eat = (entry: Entry, foods: Food[], picked: Food | null): { entry: Entry; foods: Food[] } =>
  !picked || STAGES[entry.stage].maps[0].town ? { entry, foods } : { entry: { ...entry, mp: FOODS[picked].mp }, foods: foods.filter((f) => f !== picked) };

export const foodLine = (picked: Food | null) => `${picked ? `下一關吃${FOODS[picked].name}（開場 MP ${FOODS[picked].mp}）` : '下一關先不吃，食物留著'}　　↑↓ 更換`;
