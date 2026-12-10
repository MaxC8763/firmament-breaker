// 爆破疾風斬的長條劍氣：預先烘焙的圖與時間表（art/a_beam/a_beam.json，npm run art:beam 產生）。
// 生成後第 f 個 tick 叫 f；畫面照時間表換格，判定從發射點到這一格的前端，只在傷害期間存在
import data from '../../art/a_beam/a_beam.json';
import hitboxes from '../data/hitboxes.json';
import { SUPER_A, ticks } from '../data/tuning';
import { toWorld, type Box } from './hitbox';

/** 一道白齒：x＝波心離發射點多遠；只畫圖的第 from～to 欄（已裁到發射點與前端之間） */
export interface BeamCrest {
  frame: string;
  x: number;
  alpha: number;
  from: number;
  to: number;
}

/** 時間表的一格：從第 start 個 tick 起停 hold 個 tick；tip＝看得到的前端（從發射點量） */
export interface BeamKey {
  start: number;
  hold: number;
  tip: number;
  body: string | null;
  eye: string | null;
  eyeAlpha: number;
  crests: BeamCrest[];
}

/** 一張圖：在第 page 頁的 rect [x, y, w, h]；at＝左上角相對發射點（白齒是相對波心） */
export interface BeamFrame {
  page: number;
  rect: [number, number, number, number];
  at: [number, number];
}

/**
 * 座標都是圖的 px、面向右。畫的順序：風眼在發射點右邊的部分 → 束身 → 白齒 → 風眼在發射點左邊的部分。
 * clearAt 起什麼都不畫
 */
export interface BeamData {
  diameter: number;
  ticks: number;
  clearAt: number;
  pages: { file: string; w: number; h: number }[];
  frames: Record<string, BeamFrame>;
  keys: BeamKey[];
}

export const BEAM = data as unknown as BeamData;
const BOX = hitboxes.attacks.a_beam;
/** 圖的 px 換成遊戲 px 的倍數：束徑換算後就是判定框的高 */
export const BEAM_SCALE = BOX.h / BEAM.diameter;
/** 發射點相對腳底（面向右）：判定框左緣的中點 */
export const BEAM_EMITTER = { x: BOX.x, y: BOX.y + BOX.h / 2 };
/** 生成後第幾個 tick 開始造成傷害（之前只有風眼）；傷害持續幾個 tick，結束時施放也結束 */
export const BEAM_PRE = ticks(SUPER_A.beam.preRollMs);
export const BEAM_LIFE = ticks(SUPER_A.beam.lifeMs);

/** 第 page 頁圖集的貼圖鍵 */
export const beamTexture = (page: number) => `a_beam_${page}`;

/** 第 f 個 tick 的那一格；播完是 undefined */
export const keyAt = (f: number) => BEAM.keys.find((k) => k.start <= f && f < k.start + k.hold);

/** 第 f 個 tick 打得到多遠（從發射點量的遊戲 px）；不在傷害期間、前端還沒射出是 null */
export function beamReach(f: number): number | null {
  if (f < BEAM_PRE || f >= BEAM_PRE + BEAM_LIFE) return null;
  const tip = keyAt(f)?.tip ?? 0;
  return tip > 0 ? tip * BEAM_SCALE : null;
}

/** 第 f 個 tick 的判定框（世界座標）：施放時腳底在 (x, y)、面向 dir；打不到是 null。也用來消掉敵方彈丸 */
export function beamBox(f: number, x: number, y: number, dir: number): Box | null {
  const reach = beamReach(f);
  return reach === null ? null : toWorld({ ...BOX, w: reach }, x, y, dir);
}
