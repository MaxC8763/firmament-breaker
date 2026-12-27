// 正式站更新之後，瀏覽器可能還拿快取裡的舊網頁（GitHub Pages 讓它留 10 分鐘）。開遊戲時問一次伺服器，不是最新就重新載入。
// 進度在 localStorage，重新載入不會動到
declare const __COMMIT__: string;

/** 這一版的 commit，建置時寫進來；開發與測試時是空的 */
export const COMMIT = __COMMIT__;
/** 檔名固定的檔案加上版本：快取裡的舊圖不會配到新程式 */
export const versioned = (file: string, commit = COMMIT) => (commit ? `${file}?v=${commit}` : file);

const KEY = 'firmament-breaker:reloaded';

/** 伺服器上是別的版本就重新載入，回傳 true。同一版只試一次，不會一直重來；問不到、連不上就照常開始 */
export async function reloadIfStale(mine = COMMIT): Promise<boolean> {
  if (!mine) return false;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    const { commit } = await res.json();
    if (!commit || commit === mine || sessionStorage.getItem(KEY) === commit) return false;
    sessionStorage.setItem(KEY, commit);
    location.reload();
    return true;
  } catch {
    return false;
  }
}
