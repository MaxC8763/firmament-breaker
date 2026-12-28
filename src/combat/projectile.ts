// 發射物：由邏輯每個 tick 移動，碰撞用判定框自己算；不 import phaser
import { newAttack, type AttackInstance } from './attack';
import { slide } from './terrain';
import { overlaps, toWorld, touches, type Area, type Box, type Rect } from './hitbox';

/** 彈丸：穿過單向平台。沒有 vy、g 的水平直線飛，有的走拋物線 */
export interface Projectile {
  /** 中心（pivot）的世界座標 */
  x: number;
  y: number;
  /** 每個 tick 移動幾 px；正＝往右 */
  vx: number;
  /** 每個 tick 往下移動幾 px、每個 tick 增加多少 */
  vy?: number;
  g?: number;
  /** 打中時的傷害 */
  damage: number;
  /** 被主角反射後的攻擊實例：有值就是主角陣營，打中第一個敵人就消失 */
  attack?: AttackInstance;
}

/** fly＝繼續飛；wall＝撞到地圖兩端的牆，或拋物線落到地面；reflect＝被反射；cut＝被主角的攻擊消除；hero＝碰到主角的 hurtbox */
export type ProjectileResult = 'fly' | 'wall' | 'reflect' | 'cut' | 'hero';

/**
 * 拋物線的初速與重力：n 個 tick 後落在 dx 遠、比出手點低 drop 的地方，最高點在出手點上方 peak。
 * 位移每個 tick 是 vy + g/2，和連續的拋物線在每個 tick 上完全重合
 */
export function lob(dx: number, drop: number, peak: number, n: number): { vx: number; vy: number; g: number } {
  const g = (2 * (Math.sqrt(peak) + Math.sqrt(peak + drop)) ** 2) / n ** 2;
  return { vx: dx / n, vy: -Math.sqrt(2 * g * peak), g };
}

/** 反射：速度反向（拋物線會沿原路飛回出手的位置）、改成主角陣營，用新的攻擊實例打敵人（傷害照原本、不回 MP、每個敵人 1 段） */
export function reflect(p: Projectile): void {
  p.vx = -p.vx;
  if (p.vy) p.vy = -p.vy;
  p.attack = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: p.damage, mp: 0 });
}

/**
 * 一個 tick：往前移動，再依序看撞牆、被反射（mirrors：旋風刀的斬擊與暴風圈）、被主角其他的攻擊碰到（cuts：只消除）、碰到主角。
 * 被消除不是打中敵人：不經過攻擊實例，不回 MP、不停頓。碰到主角時要不要消失由呼叫端決定（主角無敵就穿過去）。
 * bounds.solids＝礦山的岩石：碰到哪一面都算撞牆，停在邊上。
 * frozen＝必殺技的靜止中：敵方的彈丸不動，主角的攻擊照樣碰得到。被反射的彈丸照樣飛、不再被反射或消除，打中敵人由呼叫端判斷
 */
export function stepProjectile(
  p: Projectile,
  shape: Omit<Rect, 'type'>,
  bounds: { left: number; right: number; bottom?: number; solids?: Box[] },
  hero: Box,
  cuts: Area[],
  frozen = false,
  mirrors: Area[] = [],
): ProjectileResult {
  if (!frozen || p.attack) {
    const { vy = 0, g = 0 } = p;
    const from = toWorld(shape, p.x, p.y, Math.sign(p.vx) || 1);
    const step = slide(from, p.vx, vy + g / 2, bounds.solids ?? []);
    p.x += step.dx;
    p.y += step.dy;
    p.vy = vy + g;
    if (step.left || step.right || step.up || step.down) return 'wall';
  }
  const box = toWorld(shape, p.x, p.y, Math.sign(p.vx) || 1);
  if (box.left <= bounds.left || box.right >= bounds.right) return 'wall';
  // 落地：一個 tick 可能走二十幾 px，貼回地面上才不會陷進去；0.01 是浮點誤差
  const sunk = box.bottom - (bounds.bottom ?? Infinity);
  if (sunk >= -0.01) {
    p.y -= sunk;
    return 'wall';
  }
  if (p.attack) return 'fly';
  if (mirrors.some((a) => touches(a, box))) {
    reflect(p);
    return 'reflect';
  }
  if (cuts.some((a) => touches(a, box))) return 'cut';
  return overlaps(hero, box) ? 'hero' : 'fly';
}
