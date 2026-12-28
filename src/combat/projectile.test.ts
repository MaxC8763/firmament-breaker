import { describe, expect, test } from 'vitest';
import { newTarget, strike } from './attack';
import type { Box } from './hitbox';
import { lob, stepProjectile, type Projectile } from './projectile';

const SHAPE = { x: -16, y: -16, w: 32, h: 32 };
const BOUNDS = { left: 24, right: 3816 };
const FAR: Box = { left: 0, right: 1, top: 0, bottom: 1 };
const box = (left: number, right: number): Box => ({ left, right, top: 700, bottom: 900 });
const bullet = (x: number, vx: number): Projectile => ({ x, y: 800, vx, damage: 60 });

describe('敵方彈丸', () => {
  test('每個 tick 水平等速移動，不受重力', () => {
    const p = bullet(1000, -500 / 60);
    for (let i = 0; i < 60; i++) expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [])).toBe('fly');
    expect(p.x).toBeCloseTo(500);
    expect(p.y).toBe(800);
  });

  test('撞到地圖兩端的牆就消失', () => {
    const left = bullet(50, -10);
    expect(stepProjectile(left, SHAPE, BOUNDS, FAR, [])).toBe('wall');
    const right = bullet(3790, 10);
    expect(stepProjectile(right, SHAPE, BOUNDS, FAR, [])).toBe('wall');
  });

  test('碰到主角的 hurtbox 是打中', () => {
    const p = bullet(1000, -10);
    expect(stepProjectile(p, SHAPE, BOUNDS, box(950, 1000), [])).toBe('hero');
  });

  test('只打到發射物：主角的攻擊碰到彈丸就消除，消除不經過攻擊實例，所以不回 MP', () => {
    const p = bullet(1000, -10);
    // 攻擊框和主角的 hurtbox 同時碰到：先算被消除
    expect(stepProjectile(p, SHAPE, BOUNDS, box(950, 1000), [box(960, 1100)])).toBe('cut');
  });
});

describe('必殺技的靜止', () => {
  test('靜止中的彈丸不動；主角的攻擊照樣消除得掉；解除後接著飛', () => {
    const p = bullet(1000, -10);
    for (let i = 0; i < 60; i++) expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [], true)).toBe('fly');
    expect(p.x).toBe(1000);
    expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [box(990, 1100)], true)).toBe('cut');
    const q = bullet(1000, -10);
    stepProjectile(q, SHAPE, BOUNDS, FAR, [], true);
    expect(stepProjectile(q, SHAPE, BOUNDS, FAR, [])).toBe('fly');
    expect(q.x).toBe(990);
  });
});

describe('反射', () => {
  test('旋風刀的斬擊或暴風圈碰到敵方彈丸：速度反向、改成主角陣營、用新的攻擊實例，傷害照原本、不回 MP', () => {
    const p = bullet(1000, -10);
    expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [], false, [box(900, 1000)])).toBe('reflect');
    expect(p.vx).toBe(10);
    expect(p.attack).toBeDefined();
    const enemy = newTarget(120);
    expect(strike(p.attack!, enemy, 0)).toEqual({ result: 'damage', mp: 0 });
    expect(enemy.hp).toBe(60);
    // 每一顆被反射的彈丸各自是新的攻擊實例
    const q = bullet(1000, -10);
    stepProjectile(q, SHAPE, BOUNDS, FAR, [], false, [box(900, 1000)]);
    expect(q.attack).not.toBe(p.attack);
  });

  test('同時碰到反射與消除的攻擊：反射', () => {
    const p = bullet(1000, -10);
    expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [box(900, 1000)], false, [box(900, 1000)])).toBe('reflect');
  });

  test('被反射的彈丸：不再被反射或消除、碰不到主角；靜止中照樣飛；撞牆就消失', () => {
    const p = bullet(1000, -10);
    stepProjectile(p, SHAPE, BOUNDS, FAR, [], false, [box(900, 1000)]);
    const everything = [box(0, 4000)];
    expect(stepProjectile(p, SHAPE, BOUNDS, box(0, 4000), everything, true, everything)).toBe('fly');
    expect(p.x).toBe(1000);
    expect(p.vx).toBe(10);
    p.x = 3790;
    expect(stepProjectile(p, SHAPE, BOUNDS, FAR, [])).toBe('wall');
  });
});

describe('拋物線的球', () => {
  const GROUND = { ...BOUNDS, bottom: 900 };
  const FLY = 54;
  const PEAK = 240;
  /** 從離地 84 px 的地方丟到 dx 遠；球的半高 16，中心在 884 就碰到地面 */
  const ball = (dx: number): Projectile => ({ x: 1000, y: 816, damage: 60, ...lob(dx, 68, PEAK, FLY) });

  test('在指定的 tick 數剛好落在目標的水平位置，最高點照數值，不穿過地面', () => {
    for (const dx of [-500, 120, 700]) {
      const p = ball(dx);
      let top = p.y;
      let n = 0;
      let result;
      do {
        result = stepProjectile(p, SHAPE, GROUND, FAR, []);
        top = Math.min(top, p.y);
        expect(p.y + 16).toBeLessThanOrEqual(900.01);
        n++;
      } while (result === 'fly');
      expect({ n, result }).toEqual({ n: FLY, result: 'wall' });
      expect(p.x).toBeCloseTo(1000 + dx, 5);
      expect(Math.abs(816 - top - PEAK)).toBeLessThanOrEqual(1);
    }
  });

  test('飛了 N 個 tick 後被反射，再過 N 個 tick 回到出手點；沒打中就繼續飛到落地', () => {
    for (const n of [10, 30, 50]) {
      const p = ball(-500);
      for (let i = 1; i < n; i++) stepProjectile(p, SHAPE, GROUND, FAR, []);
      expect(stepProjectile(p, SHAPE, GROUND, FAR, [], false, [{ left: 0, right: 4000, top: -4000, bottom: 4000 }])).toBe('reflect');
      for (let i = 0; i < n; i++) expect(stepProjectile(p, SHAPE, GROUND, FAR, [])).toBe('fly');
      expect(Math.hypot(p.x - 1000, p.y - 816)).toBeLessThanOrEqual(1);
      while (stepProjectile(p, SHAPE, GROUND, FAR, []) === 'fly');
      expect(p.x).toBeGreaterThan(1000);
      expect(p.y).toBeCloseTo(884);
    }
  });

  test('靜止中停在半空，解除後落點不變；被反射的照樣飛', () => {
    const p = ball(500);
    for (let i = 0; i < 27; i++) stepProjectile(p, SHAPE, GROUND, FAR, []);
    const { x, y } = p;
    for (let i = 0; i < 90; i++) expect(stepProjectile(p, SHAPE, GROUND, FAR, [], true)).toBe('fly');
    expect(p).toMatchObject({ x, y });
    while (stepProjectile(p, SHAPE, GROUND, FAR, []) === 'fly');
    expect(Math.abs(p.x - 1500)).toBeLessThanOrEqual(2);

    const q = ball(500);
    stepProjectile(q, SHAPE, GROUND, FAR, [], true, [{ left: 0, right: 4000, top: 0, bottom: 900 }]);
    const from = q.x;
    stepProjectile(q, SHAPE, GROUND, FAR, [], true);
    expect(q.x).toBeLessThan(from);
  });

  test('撞到兩端的牆就停在牆邊', () => {
    const p: Projectile = { x: 200, y: 816, damage: 60, ...lob(-600, 68, PEAK, FLY) };
    let result;
    do result = stepProjectile(p, SHAPE, GROUND, FAR, []);
    while (result === 'fly');
    expect(result).toBe('wall');
    expect(p.y).toBeLessThan(884);
  });
});

describe('礦山的岩石', () => {
  const CAVE = (solids: Box[]) => ({ left: -Infinity, right: Infinity, solids });
  const p = (x: number, y: number, vx: number, vy = 0): Projectile => ({ x, y, vx, vy, g: 0, damage: 60 });

  test('碰到地面、天花板、岩台的側面都會停在邊上結束', () => {
    const ball = p(100, 380, 2, 20);
    expect(stepProjectile(ball, SHAPE, CAVE([{ left: 0, right: 500, top: 400, bottom: 500 }]), FAR, [])).toBe('wall');
    expect(ball.y).toBeCloseTo(384);
    const up = p(100, 130, 2, -20);
    expect(stepProjectile(up, SHAPE, CAVE([{ left: 0, right: 500, top: 0, bottom: 100 }]), FAR, [])).toBe('wall');
    expect(up.y).toBeCloseTo(116);
    const side = p(100, 200, 40);
    expect(stepProjectile(side, SHAPE, CAVE([{ left: 130, right: 300, top: 0, bottom: 400 }]), FAR, [])).toBe('wall');
    expect(side.x).toBeCloseTo(114);
  });

  test('沒有碰到就繼續飛，位移不變', () => {
    const ball = p(100, 200, 40, 10);
    expect(stepProjectile(ball, SHAPE, CAVE([{ left: 400, right: 500, top: 0, bottom: 400 }]), FAR, [])).toBe('fly');
    expect(ball).toMatchObject({ x: 140, y: 210 });
  });
});
