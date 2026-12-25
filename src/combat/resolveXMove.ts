// X 連段出招期間的水平位移：不 import phaser。和前方最近的敵人保持間距，往前只走到間距為止，敵人太近就往後退
import type { Platform } from '../data/maps';
import type { Span } from './dash';
import type { Box } from './hitbox';

/** 會擋主角的敵人：碰撞傷害用的框（世界座標）與目前的水平速度（px/s） */
export interface XFoe {
  id: string;
  box: Box;
  vx: number;
}

export interface XMoveQuery {
  /** 主角的 hurtbox（世界座標） */
  hero: Box;
  facing: 1 | -1;
  enemies: XFoe[];
  /** 這個 tick 往前要走的 px；往前結束後是 0 */
  step: number;
  /** 往前以外、原本就會往前走的 px：滑行、空中保持的水平速度；轉身出招後往後滑是負的 */
  extraStep: number;
  /** 這次往前還剩多少 px */
  remaining: number;
  /** 這個 tick 往後最多能退多少 px */
  backRoom: number;
  /** 主角 hurtbox 前緣和敵人的框之間保持的距離 */
  spacing: number;
  /** 照敵人走近的速度，預測這段時間後的間距 */
  lookaheadMs: number;
  /** 每個 tick 最多往後退多少 px */
  maxPushPerTick: number;
}

/** free＝照原本的走；clamp＝往前被截短；push＝往後退；stuck＝該退卻退不了 */
export type XMoveMode = 'free' | 'clamp' | 'push' | 'stuck';

export interface XMoveResult {
  /** 這個 tick 的水平位移（+＝往右） */
  dx: number;
  remaining: number;
  mode: XMoveMode;
  /** 前方預測間距最小的敵人；沒有是 null */
  targetId: string | null;
  /** 目標的預測間距；沒有目標是 Infinity */
  gap: number;
  /** 目標現在的間距（重疊時為負）；沒有目標是 Infinity */
  rawGap: number;
}

/**
 * 前方的敵人＝框的中心在主角 hurtbox 中心的面向那一側，而且高度上和主角重疊。目標是預測間距最小的那隻。
 * 往前最多走「往前＋原本的位移」，只走到和目標剩 spacing 為止；目標比 spacing 近就往後退，每個 tick 不超過推力上限與 backRoom。
 * 往前被截掉的部分作廢，remaining 照樣扣掉
 */
export function resolveXMove(q: XMoveQuery): XMoveResult {
  const { hero, facing } = q;
  const heroMid = (hero.left + hero.right) / 2;
  let targetId: string | null = null;
  let gap = Infinity;
  let rawGap = Infinity;
  for (const e of q.enemies) {
    const ahead = facing * ((e.box.left + e.box.right) / 2 - heroMid) > 0;
    const level = hero.top < e.box.bottom && e.box.top < hero.bottom;
    if (!ahead || !level) continue;
    const raw = facing > 0 ? e.box.left - hero.right : hero.left - e.box.right;
    const predicted = raw - (Math.max(0, -facing * e.vx) * q.lookaheadMs) / 1000;
    if (predicted < gap) [targetId, gap, rawGap] = [e.id, predicted, raw];
  }
  const lungeStep = Math.min(q.step, q.remaining);
  const desired = lungeStep + q.extraStep;
  const room = gap - q.spacing;
  let move = desired;
  let mode: XMoveMode = 'free';
  if (room < desired && room >= 0) [move, mode] = [room, 'clamp'];
  else if (room < 0) {
    const back = Math.min(-room, q.maxPushPerTick, q.backRoom);
    [move, mode] = back > 0 ? [-back, 'push'] : [0, 'stuck'];
  }
  return { dx: facing * move, remaining: q.remaining - lungeStep, mode, targetId, gap, rawGap };
}

/** 主角腳下的狀況：腳底的 x、面向、站著時腳底的 y（空中是 null）、body 相對腳底的左緣與寬（不跟著面向翻轉） */
export interface Footing {
  x: number;
  facing: 1 | -1;
  footY: number | null;
  body: { x: number; w: number };
}

/**
 * 往後最多能退多少 px：body 後緣不越過身後的世界邊界（walls 是 body 能在的範圍）；站在平台上時，腳底不退出平台的後緣。
 * 腳下的平台＝上緣和腳底差 1 px 內、水平和 body 重疊的那一塊；空中不看平台
 */
export function backRoom(h: Footing, walls: Span, platforms: Platform[]): number {
  const left = h.x + h.body.x;
  const right = left + h.body.w;
  let room = h.facing > 0 ? left - walls.left : walls.right - right;
  const under = h.footY === null ? undefined : platforms.find((p) => Math.abs(p.top - h.footY!) <= 1 && p.x < right && left < p.x + p.w);
  if (under) room = Math.min(room, h.facing > 0 ? h.x - under.x : under.x + under.w - h.x);
  return Math.max(0, room);
}
