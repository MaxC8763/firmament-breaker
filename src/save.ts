// 存檔：只記打過哪些關，放在瀏覽器的 localStorage
import { ROUTE, type StageId } from './data/maps';

/** 進存檔的關：大地圖上的，加上薩爾吉亞的跳躍挑戰（不在大地圖上，也不解鎖別的關） */
export type SaveId = StageId | 'salgia-jump';
const SAVED: readonly SaveId[] = [...ROUTE, 'salgia-jump'];

const KEY = 'firmament-breaker:cleared';
/** 這次開著網頁時打過的關：瀏覽器不給存的時候，至少關掉之前還記得 */
const session = new Set<SaveId>();

/** 存檔裡的內容；讀不到、壞掉、不是陣列都當成沒有 */
function stored(): unknown[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** 打過的關，照冒險的順序；不認得的關卡不算 */
export function cleared(): SaveId[] {
  const list = stored();
  return SAVED.filter((id) => session.has(id) || list.includes(id));
}

/** 過關：記下來。測試關不記 */
export function saveClear(id: SaveId) {
  if (!SAVED.includes(id)) return;
  session.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify(cleared()));
  } catch {
    // 瀏覽器不給存：照常玩，只是關掉網頁就忘了
  }
}

/** 進得去的關：第一關、打過的、前一關打過的 */
export const unlocked = (done: readonly SaveId[]) => ROUTE.filter((id, i) => i === 0 || done.includes(id) || done.includes(ROUTE[i - 1]));

/** 游標一開始停在哪：最新解鎖的那一關 */
export const latest = (done: readonly SaveId[]) => unlocked(done).at(-1)!;
