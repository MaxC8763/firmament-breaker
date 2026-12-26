// 裂空刃的落點：不 import phaser。只看水平方向，主角與敵人都當成 x 的區間

/** 水平的區間（世界座標） */
export interface Span {
  left: number;
  right: number;
}

export interface DashHero {
  /** 腳底的 x */
  x: number;
  dir: 1 | -1;
  /** 沒有擋住時突進多遠 */
  distance: number;
  /** body 相對腳底的左緣與寬（物理的 body 不跟著面向翻轉） */
  body: { x: number; w: number };
}

/**
 * 敵人擋住落點的範圍：牠的 hurtbox，兩側再加主角的 hurtbox 比 body 多出來的寬。
 * 落點用主角的 body 算，body 不壓到這個範圍，兩邊的 hurtbox 就不會碰到
 */
export function dashSpan(foe: Span, body: { x: number; w: number }, hurtbox: { x: number; w: number }): Span {
  const extra = Math.max(body.x - hurtbox.x, hurtbox.x + hurtbox.w - body.x - body.w);
  return { left: foe.left - extra, right: foe.right + extra };
}

const crosses = (a: Span, b: Span) => a.left < b.right && b.left < a.right;

/**
 * 突進的終點（腳底的 x）：不能穿牆、可以穿過敵人。終點壓到敵人的範圍，就移到它後方最近能站的位置、再留 gap；
 * 後方沒有空間（例如敵人貼牆）就停在它前方最近能站的位置、再留 gap，但不會比出發點更往後。
 * walls 是兩端牆的內側：body 只能在這之間
 */
export function resolveDash(hero: DashHero, enemies: Span[], walls: Span, gap = 8): number {
  const { x, dir, body } = hero;
  const span = (at: number): Span => ({ left: at + body.x, right: at + body.x + body.w });
  const lo = walls.left - body.x;
  const hi = walls.right - body.x - body.w;
  const blocking = (at: number) => enemies.filter((e) => crosses(span(at), e));
  const end = Math.min(hi, Math.max(lo, x + dir * hero.distance));

  // 往前越過壓到的敵人；越過之後又壓到下一隻就再往前
  let at = end;
  for (let hit = blocking(at); hit.length; hit = blocking(at)) {
    at = dir > 0 ? Math.max(...hit.map((e) => e.right)) + gap - body.x : Math.min(...hit.map((e) => e.left)) - gap - body.x - body.w;
  }
  if (at >= lo && at <= hi) return at;

  // 後方沒有空間：退回壓到的敵人前方
  at = end;
  for (let hit = blocking(at); hit.length; hit = blocking(at)) {
    at = dir > 0 ? Math.min(...hit.map((e) => e.left)) - gap - body.x - body.w : Math.max(...hit.map((e) => e.right)) + gap - body.x;
  }
  return dir > 0 ? Math.max(x, at) : Math.min(x, at);
}
