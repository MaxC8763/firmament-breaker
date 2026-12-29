// 深淵巨蛛的拼法：頭、身體、八條腿各擺在哪裡、轉幾度、拉多長。關卡與暫停畫面共用；不 import phaser
import { kneeAt, LEGS, SHIN, THIGH, type Point } from './abyssLegs';
import { bodyPoint, headOf, type AbyssPose } from './abyssLogic';

/** 離鏡頭近的四隻腳踩得比較低：站在主角的這一側 */
const NEAR_DROP = 16;
/** 身體的圖的定位點（相對腳底中心） */
const TRUNK = { x: 0, y: -470 };
/** 由後往前畫：遠的腿 → 身體 → 頭 → 近的腿 */
export const [FAR_LEGS, NEAR_LEGS] = [[7, 6, 5, 4], [3, 2, 1, 0]];
/** 遠的四條腿暗一點，前後才分得開 */
export const FAR_TINT = 0x6d6f80;
/** 小腿的圖：最前面的兩條是鐮刀 */
export const shinOf = (leg: number) => (leg % 4 === 0 ? 'claw' : 'shin');

/** 一張圖：定位點放在 (x, y)，轉 rotation 弧度，縮放 scaleX、scaleY（負的是左右翻面） */
export interface Placed {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

/** 腳底中心在 at、面向 facing，身體的姿勢是 pose、八隻腳踩在 feet 時，每張圖擺在哪裡 */
export function layout(at: Point, facing: number, pose: AbyssPose, feet: Point[]): { legs: { thigh: Placed; shin: Placed }[]; trunk: Placed; head: Placed } {
  const f = facing;
  /** 相對腳底中心、面向右的一點，現在在哪裡 */
  const world = (p: Point): Point => ({ x: at.x + f * p.x, y: at.y + p.y });
  /** 一節腿：圖的上端接 from、下端接 to，中段往右彎；side＝−1 的後腿左右翻過來，都往外彎、往上拱 */
  const limb = (from: Point, to: Point, length: number, side: number): Placed => ({
    ...from,
    rotation: Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2,
    scaleX: side,
    scaleY: Math.hypot(to.x - from.x, to.y - from.y) / length,
  });
  const body = { rotation: (f * pose.tilt * Math.PI) / 180, scaleX: f, scaleY: 1 };
  return {
    legs: LEGS.map((leg, i) => {
      const from = world(bodyPoint(pose, leg.hip));
      const foot = { x: feet[i].x, y: feet[i].y + (leg.far ? 0 : NEAR_DROP) };
      const side = f * Math.sign(leg.rest);
      const { knee } = kneeAt(from, foot, side, leg);
      return { thigh: limb(from, knee, THIGH, side), shin: limb(knee, foot, SHIN, side) };
    }),
    trunk: { ...world(bodyPoint(pose, TRUNK)), ...body },
    head: { ...world(headOf(pose)), ...body },
  };
}
