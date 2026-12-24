// 選關（只有開發模式）：網址與清單對應到哪一關的哪一張小地圖
import { FIRST_STAGE, levelStart, STAGES, type Entry, type StageId } from '../data/maps';

/** 網址的 ?stage=<代號>&map=<第幾張，從 1 開始>；沒給就是第一關、第 1 張，不存在的值進第一關的開頭 */
export function entryFromQuery(search: string): Entry {
  const q = new URLSearchParams(search);
  const stage = q.get('stage') ?? FIRST_STAGE;
  const map = Number(q.get('map') ?? 1) - 1;
  if (!Object.hasOwn(STAGES, stage) || !(map in STAGES[stage as StageId].maps)) return levelStart(FIRST_STAGE);
  return { ...levelStart(stage as StageId), map };
}

/** 清單的每一項：每一關的每一張小地圖 */
export const stageList = (): { label: string; entry: Entry }[] =>
  (Object.keys(STAGES) as StageId[]).flatMap((stage) =>
    STAGES[stage].maps.map((_, map) => ({ label: `${STAGES[stage].name} 第 ${map + 1} 張`, entry: { ...levelStart(stage), map } })),
  );
