import { expect, test } from 'vitest';
import { layout } from './abyssLayout';
import { LEGS, SHIN, standing, THIGH } from './abyssLegs';

const REST = { x: 0, y: 0, tilt: 0 };

test('深淵巨蛛的拼法：大腿的下端接著小腿，小腿的下端踩在腳上，近的腳踩得比較低', () => {
  for (const facing of [1, -1]) {
    const feet = standing(500, 1980, facing);
    const { legs } = layout({ x: 500, y: 1980 }, facing, { x: 70, y: 95, tilt: 15 }, feet);
    legs.forEach(({ thigh, shin }, i) => {
      // 圖的上端是定位點，往下長 length × scaleY
      const end = (p: typeof thigh, length: number) => [p.x - Math.sin(p.rotation) * length * p.scaleY, p.y + Math.cos(p.rotation) * length * p.scaleY];
      const [kx, ky] = end(thigh, THIGH);
      expect(kx).toBeCloseTo(shin.x);
      expect(ky).toBeCloseTo(shin.y);
      const [fx, fy] = end(shin, SHIN);
      expect(fx).toBeCloseTo(feet[i].x);
      expect(fy).toBeCloseTo(1980 + (LEGS[i].far ? 0 : 16));
    });
  }
});

test('深淵巨蛛的拼法：轉身就是整隻左右鏡射', () => {
  const [right, left] = [1, -1].map((f) => layout({ x: 0, y: 0 }, f, REST, standing(0, 0, f)));
  expect(left.head.x).toBeCloseTo(-right.head.x);
  expect(left.head.scaleX).toBe(-right.head.scaleX);
  left.legs.forEach(({ thigh }, i) => expect(thigh.x).toBeCloseTo(-right.legs[i].thigh.x));
});
