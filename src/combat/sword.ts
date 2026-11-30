// 御劍術的飛劍：選目標、直線飛行、刺擊與飛回；不 import phaser，時間一律用 tick

/** 飛劍追擊的對象：要刺的位置與是不是待死亡 */
export interface SwordTarget {
  x: number;
  y: number;
  dying: boolean;
}

export interface Sword<T extends SwordTarget> {
  x: number;
  y: number;
  /** 追擊名單：發動瞬間畫面內的敵人 */
  list: T[];
  stabbed: Set<T>;
  /** 正在飛向的目標；刺完一個就重新挑 */
  target: T | null;
  /** 名單全部刺完，飛回手上 */
  returning: boolean;
  /** 出手後經過的 tick */
  age: number;
}

/** fly＝還在飛；stab＝這個 tick 刺中目前的目標；home＝飛回手上；abort＝中止，劍瞬間回到手上 */
export type SwordEvent = 'fly' | 'stab' | 'home' | 'abort';

export const newSword = <T extends SwordTarget>(x: number, y: number, list: T[]): Sword<T> => ({
  x,
  y,
  list,
  stabbed: new Set(),
  target: null,
  returning: false,
  age: 0,
});

/** 從 (x, y) 挑名單裡最近、還沒刺過、不是待死亡的敵人；沒有就是 null */
export function pickTarget<T extends SwordTarget>(x: number, y: number, list: T[], stabbed: Set<T>): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const t of list) {
    if (stabbed.has(t) || t.dying) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < bestD) [best, bestD] = [t, d];
  }
  return best;
}

/**
 * 一個 tick：朝目前的目標直線飛 speed（px/tick），到了就刺（回傳 stab，記成刺過）。名單全部刺完就以同樣的速度飛回 hand，
 * 到了回傳 home。還有沒刺的、但找不到有效的目標（都是待死亡），或飛了超過 maxTicks，回傳 abort
 */
export function stepSword<T extends SwordTarget>(s: Sword<T>, hand: { x: number; y: number }, speed: number, maxTicks: number): SwordEvent {
  if (++s.age > maxTicks) return 'abort';
  if (s.target?.dying) s.target = null;
  if (!s.returning && !s.target) {
    if (s.list.every((t) => s.stabbed.has(t))) s.returning = true;
    else if (!(s.target = pickTarget(s.x, s.y, s.list, s.stabbed))) return 'abort';
  }
  const to = s.returning ? hand : s.target!;
  const dx = to.x - s.x;
  const dy = to.y - s.y;
  const d = Math.hypot(dx, dy);
  if (d > speed) {
    s.x += (dx / d) * speed;
    s.y += (dy / d) * speed;
    return 'fly';
  }
  s.x = to.x;
  s.y = to.y;
  if (s.returning) return 'home';
  s.stabbed.add(s.target!);
  s.target = null;
  return 'stab';
}
