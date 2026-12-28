import { describe, expect, test } from 'vitest';
import { ticks } from '../data/tuning';
import { lapOf, moverAt, moveRails, railAt, type MoverData } from './mover';

const FLAT: MoverData = { w: 240, path: [[1000, 800], [1300, 800]] };
const TURN: MoverData = { w: 240, path: [[1000, 800], [1300, 800], [1300, 1100]] };
/** 腳底中心在 (x, y) 的身體 */
const body = (x: number, y: number) => ({ left: x - 30, right: x + 30, top: y - 200, bottom: y });

describe('移動平台', () => {
  test('兩端各停 500 ms，中間每秒 180 px，走完一輪回到原點', () => {
    const lap = lapOf(FLAT);
    expect(lap).toBe(2 * (30 + 100));
    expect([0, 30, 31, 80, 130, 160, 161, lap - 1, lap].map((t) => moverAt(FLAT, t).x)).toEqual([1000, 1000, 1003, 1150, 1300, 1300, 1297, 1003, 1000]);
    expect(moverAt(FLAT, ticks(500)).x).toBe(1000);
  });

  test('轉彎不停：每個 tick 沿著軌道走的距離都一樣', () => {
    for (let t = 30; t < 230; t++) {
      const [a, b] = [moverAt(TURN, t), moverAt(TURN, t + 1)];
      expect(Math.abs(b.x - a.x) + Math.abs(b.top - a.top)).toBeCloseTo(3);
    }
    expect(moverAt(TURN, 130)).toEqual({ x: 1300, top: 800 });
    expect(moverAt(TURN, 230)).toEqual({ x: 1300, top: 1100 });
  });

  test('踩著的人位移和平台一樣，轉彎時也是；沒踩著的不動', () => {
    const rail = railAt(TURN, 0);
    const hero = { x: 1120, y: 800 };
    for (let t = 1; t <= lapOf(TURN); t++) {
      const { dx, dy } = moveRails([rail], t, { body: body(hero.x, hero.y), on: rail.ledge, falling: false }, []);
      hero.x += dx;
      hero.y += dy;
      expect(hero.x - rail.ledge.x).toBeCloseTo(120);
      expect(hero.y).toBeCloseTo(rail.ledge.top);
    }
    expect(moveRails([rail], 60, { body: body(1120, 500), on: null, falling: true }, [])).toEqual({ dx: 0, dy: 0 });
  });

  test('被帶向岩石時停在岩石邊上', () => {
    const rail = railAt(FLAT, 100);
    const wall = { left: 1400, right: 1500, top: 0, bottom: 900 };
    const moved = moveRails([rail], 101, { body: body(1369, 800), on: rail.ledge, falling: false }, [wall]);
    expect(moved.dx).toBeCloseTo(1);
  });

  test('正在往下落時平台升上來，會接到平台上；往上跳的不會被接住', () => {
    const up: MoverData = { w: 240, path: [[1000, 1100], [1000, 800]] };
    const at = (falling: boolean) => moveRails([railAt(up, 60)], 61, { body: body(1100, 1009), on: null, falling }, []);
    expect(at(true).dy).toBeCloseTo(-2);
    expect(at(false).dy).toBe(0);
  });
});
