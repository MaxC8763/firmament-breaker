// 發射物：由邏輯每個 tick 移動，碰撞用判定框自己算；不 import phaser
import { newAttack, type AttackInstance } from './attack';
import { overlaps, toWorld, touches, type Area, type Box, type Rect } from './hitbox';

/** 水平直線飛的彈丸：不受重力、穿過單向平台 */
export interface Projectile {
  /** 中心（pivot）的世界座標 */
  x: number;
  y: number;
  /** 每個 tick 移動幾 px；正＝往右 */
  vx: number;
  /** 打中時的傷害 */
  damage: number;
  /** 被主角反射後的攻擊實例：有值就是主角陣營，打中第一個敵人就消失 */
  attack?: AttackInstance;
}

/** fly＝繼續飛；wall＝撞到地圖兩端的牆；reflect＝被反射；cut＝被主角的攻擊消除；hero＝碰到主角的 hurtbox */
export type ProjectileResult = 'fly' | 'wall' | 'reflect' | 'cut' | 'hero';

/** 反射：速度反向、改成主角陣營，用新的攻擊實例打敵人（傷害照原本、不回 MP、每個敵人 1 段） */
export function reflect(p: Projectile): void {
  p.vx = -p.vx;
  p.attack = newAttack({ maxHits: 1, intervalTicks: Infinity, damage: p.damage, mp: 0 });
}

/**
 * 一個 tick：往前移動，再依序看撞牆、被反射（mirrors：旋風刀的斬擊與暴風圈）、被主角其他的攻擊碰到（cuts：只消除）、碰到主角。
 * 被消除不是打中敵人：不經過攻擊實例，不回 MP、不停頓。碰到主角時要不要消失由呼叫端決定（主角無敵就穿過去）。
 * frozen＝必殺技的靜止中：敵方的彈丸不動，主角的攻擊照樣碰得到。被反射的彈丸照樣飛、不再被反射或消除，打中敵人由呼叫端判斷
 */
export function stepProjectile(
  p: Projectile,
  shape: Omit<Rect, 'type'>,
  bounds: { left: number; right: number },
  hero: Box,
  cuts: Area[],
  frozen = false,
  mirrors: Area[] = [],
): ProjectileResult {
  if (!frozen || p.attack) p.x += p.vx;
  const box = toWorld(shape, p.x, p.y, Math.sign(p.vx) || 1);
  if (box.left <= bounds.left || box.right >= bounds.right) return 'wall';
  if (p.attack) return 'fly';
  if (mirrors.some((a) => touches(a, box))) {
    reflect(p);
    return 'reflect';
  }
  if (cuts.some((a) => touches(a, box))) return 'cut';
  return overlaps(hero, box) ? 'hero' : 'fly';
}
