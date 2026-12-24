// 選關（只有開發模式）：網址與清單對應到哪一關的哪一張小地圖
import { FIRST_STAGE, levelStart, STAGES, type Entry, type MapData, type StageId } from '../data/maps';

/** 網址的 ?stage=<代號>&map=<第幾張，從 1 開始>，有頭目的那張可以加 &boss=1 從頭目前面開始；沒給就是第一關、第 1 張，不存在的值進第一關的開頭 */
export function entryFromQuery(search: string): Entry {
  const q = new URLSearchParams(search);
  const stage = q.get('stage') ?? FIRST_STAGE;
  const map = Number(q.get('map') ?? 1) - 1;
  if (!Object.hasOwn(STAGES, stage) || !(map in STAGES[stage as StageId].maps)) return levelStart(FIRST_STAGE);
  return entryOf(stage as StageId, map, q.get('boss') === '1');
}

const entryOf = (stage: StageId, map: number, boss = false): Entry => ({
  ...levelStart(stage),
  map,
  ...(boss && mapsOf(stage)[map].arena ? { boss: true } : {}),
});
const mapsOf = (stage: StageId): MapData[] => STAGES[stage].maps;

/** 清單的每一項：每一關的每一張小地圖，有頭目的多一項直接打頭目 */
export const stageList = (): { label: string; entry: Entry }[] =>
  (Object.keys(STAGES) as StageId[]).flatMap((stage) =>
    mapsOf(stage).flatMap((m, map) => [
      { label: `${STAGES[stage].name} 第 ${map + 1} 張`, entry: entryOf(stage, map) },
      ...(m.arena ? [{ label: `${STAGES[stage].name} BOSS 戰`, entry: entryOf(stage, map, true) }] : []),
    ]),
  );
