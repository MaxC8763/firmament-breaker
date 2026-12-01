// 御劍術的飛劍：選目標、直線飛行、刺中後穿過去一段再轉向、飛回手上；不 import phaser，時間一律用 tick
import { SUPER_S } from '../data/tuning';

/** 御劍術的手換成世界座標（腳底在 x, y；面向左時左右鏡射）：throw＝飛劍出發的點，catch＝飛回的終點；空中施放用空中版的圖量的位置 */
export function handPoint(x: number, y: number, facing: number, air: boolean, which: 'throw' | 'catch') {
  const p = SUPER_S.hands[air ? 'air' : 'ground'][which];
  return { x: x + facing * p.x, y: y - p.y };
}

/** 飛劍追擊的對象：要刺的位置與是不是待死亡 */
export interface SwordTarget {
  x: number;
  y: number;
  dying: boolean;
}

/** 飛劍的行為：每 tick 飛多遠、刺中後再穿過多遠才轉向、最多刺幾下、最久飛幾個 tick */
export interface SwordRule {
  speed: number;
  overshoot: number;
  maxHits: number;
  maxTicks: number;
}

export interface Sword<T extends SwordTarget> {
  x: number;
  y: number;
  /** 追擊名單：發動瞬間畫面內的敵人 */
  list: T[];
  /** 正在飛向的目標 */
  target: T | null;
  /** 剛刺中的目標：挑下一個時跳過它（名單裡沒死的只剩它時例外，折返再刺） */
  last: T | null;
  /** 刺中之後還要往前穿過的距離；0＝不在穿過 */
  pass: number;
  /** 飛行方向（單位向量）：穿過時沿著它繼續飛 */
  dx: number;
  dy: number;
  /** 已經刺了幾下 */
  hits: number;
  /** 不再攻擊，飛回手上 */
  returning: boolean;
  /** 出手後經過的 tick */
  age: number;
}

/** fly＝還在飛；hit＝這個 tick 刺中目前的目標；turn＝穿過去之後轉向；home＝飛回手上；abort＝飛太久中止，劍瞬間回到手上 */
export type SwordEvent = 'fly' | 'hit' | 'turn' | 'home' | 'abort';

/** 從手上出發，先朝面向的方向 */
export const newSword = <T extends SwordTarget>(x: number, y: number, dir: 1 | -1, list: T[]): Sword<T> => ({
  x,
  y,
  list,
  target: null,
  last: null,
  pass: 0,
  dx: dir,
  dy: 0,
  hits: 0,
  returning: false,
  age: 0,
});

/** 下一個目標：名單裡不是待死亡的敵人中，離 (x, y) 最近的；跳過剛刺中的 last，除非沒死的只剩它。都死了是 null */
export function nextTarget<T extends SwordTarget>(x: number, y: number, list: T[], last: T | null): T | null {
  const alive = list.filter((t) => !t.dying);
  const pool = alive.length > 1 ? alive.filter((t) => t !== last) : alive;
  let best: T | null = null;
  let bestD = Infinity;
  for (const t of pool) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < bestD) [best, bestD] = [t, d];
  }
  return best;
}

/** 飛行方向轉向 (tx, ty)，回傳距離；已經在那個點上就不變 */
function aim<T extends SwordTarget>(s: Sword<T>, tx: number, ty: number): number {
  const d = Math.hypot(tx - s.x, ty - s.y);
  if (d > 0) [s.dx, s.dy] = [(tx - s.x) / d, (ty - s.y) / d];
  return d;
}

/** 朝 (tx, ty) 直線飛 step，順便記下方向；回傳到了沒 */
function flyTo<T extends SwordTarget>(s: Sword<T>, tx: number, ty: number, step: number): boolean {
  const d = aim(s, tx, ty);
  if (d > step) {
    s.x += s.dx * step;
    s.y += s.dy * step;
    return false;
  }
  [s.x, s.y] = [tx, ty];
  return true;
}

/**
 * 一個 tick：飛向目前的目標，到了就刺（hit），沿著原本的方向再穿過 overshoot 才轉向（turn）、挑下一個目標。
 * 刺滿 maxHits 下，或名單裡的敵人都死了，就以同樣的速度飛回手上（home）；飛了超過 maxTicks 就中止（abort）
 */
export function stepSword<T extends SwordTarget>(s: Sword<T>, hand: { x: number; y: number }, rule: SwordRule): SwordEvent {
  if (++s.age > rule.maxTicks) return 'abort';
  if (s.returning) return flyTo(s, hand.x, hand.y, rule.speed) ? 'home' : 'fly';
  if (s.pass > 0) {
    const step = Math.min(rule.speed, s.pass);
    s.x += s.dx * step;
    s.y += s.dy * step;
    s.pass -= step;
    if (s.pass > 0) return 'fly';
    s.target = s.hits < rule.maxHits ? nextTarget(s.x, s.y, s.list, s.last) : null;
    s.returning = s.target === null;
    // 轉向的這個 tick 不移動，方向先對準下一個目標；不再攻擊就對準手
    const next = s.target ?? hand;
    aim(s, next.x, next.y);
    return 'turn';
  }
  // 飛向的目標途中變成待死亡（例如被暴風圈打倒）：改挑下一個；一個都不剩就飛回手上
  if (s.target?.dying) s.target = null;
  s.target ??= nextTarget(s.x, s.y, s.list, s.last);
  if (!s.target) {
    s.returning = true;
    return flyTo(s, hand.x, hand.y, rule.speed) ? 'home' : 'fly';
  }
  if (!flyTo(s, s.target.x, s.target.y, rule.speed)) return 'fly';
  s.hits++;
  s.last = s.target;
  s.target = null;
  s.pass = rule.overshoot;
  return 'hit';
}
