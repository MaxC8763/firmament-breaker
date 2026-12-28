import { describe, expect, test } from 'vitest';
import { HERO, ticks, VENT } from '../data/tuning';
import { HeroState, hurtHero, newHero, spikeHero, standAgain } from '../entities/heroLogic';
import { blackout, RETURN_END, RETURN_MOVE, safeAt, ventBox, ventPhase } from './hazards';

const SPOTS = [
  { x1: 100, x2: 900, y: 1080 },
  { x1: 1920, x2: 2160, y: 1360 },
];

describe('安全位置', () => {
  test('站在範圍裡才算走到；同一個 x、不同高度不算', () => {
    expect(safeAt(SPOTS, { x: 100, y: 1080 })).toBe(true);
    expect(safeAt(SPOTS, { x: 2160, y: 1360 })).toBe(true);
    expect(safeAt(SPOTS, { x: 1000, y: 1080 })).toBe(false);
    expect(safeAt(SPOTS, { x: 2000, y: 1080 })).toBe(false);
  });

  test('變黑 200 ms、全黑時搬人、變亮 200 ms', () => {
    expect([RETURN_MOVE, RETURN_END]).toEqual([ticks(200), ticks(400)]);
    expect([0, RETURN_MOVE / 2, RETURN_MOVE, RETURN_END].map(blackout)).toEqual([0, 0.5, 1, 0]);
  });
});

describe('碰到晶刺', () => {
  const hero = (hp: number) => Object.assign(newHero({}), { hp, mp: 150, tick: 500 });

  test('扣最大 HP 的 1/10；被打後的無敵、出招中的無敵都擋不住', () => {
    const h = hero(1000);
    expect(spikeHero(h)).toBe(true);
    expect(h.hp).toBe(900);
    h.invulnTicks = 30;
    h.attack = { move: 'c_dash' } as typeof h.attack;
    expect(spikeHero(h)).toBe(true);
    expect(h.hp).toBe(800);
  });

  test('HP 扣到 0 是一般的死亡', () => {
    const h = hero(100);
    h.attack = { move: 'x1' } as typeof h.attack;
    expect(spikeHero(h)).toBe(false);
    expect(h).toMatchObject({ hp: 0, state: HeroState.Dead, attack: null, stateTicks: 0 });
  });

  test('回到安全位置：站好、出招與速度清掉、無敵 1000 ms；HP、MP、面向不變', () => {
    const h = hero(1000);
    hurtHero(h, 60, 1);
    Object.assign(h, { facing: -1, slideV: 300, vy: 900, airDashUsed: true, buffer: [{ button: 'jump', tick: 499 }] });
    standAgain(h);
    expect(h).toMatchObject({ hp: 940, mp: 150, tick: 500, facing: -1, state: HeroState.Idle, attack: null, slideV: 0, vy: 0, airDashUsed: false, buffer: [], invulnTicks: ticks(HERO.invulnMs) });
  });
});

describe('毒煙噴口', () => {
  const at = (ms: number, i = 0) => ventPhase(ticks(ms), i);

  test('4 秒一輪：冒泡 600 ms、噴 1500 ms、停 1900 ms，一直重複', () => {
    for (const lap of [0, 4000, 40_000]) {
      expect([0, 583, 600, 2083, 2100, 3983].map((ms) => at(lap + ms).phase)).toEqual(['warn', 'warn', 'blow', 'blow', 'rest', 'rest']);
    }
    expect([at(300).progress, at(1350).progress, at(3050).progress]).toEqual([0.5, 0.5, 0.5]);
  });

  test('同一張圖的噴口互相錯開 1 秒', () => {
    expect([0, 1, 2, 3].map((i) => at(1000, i).phase)).toEqual(['blow', 'warn', 'rest', 'blow']);
  });

  test('從岩面往外長 300、寬 160', () => {
    expect(ventBox({ x: 1000, y: 800, dir: 'up' })).toEqual({ left: 920, right: 1080, top: 500, bottom: 800 });
    expect(ventBox({ x: 1000, y: 800, dir: 'right' })).toEqual({ left: 1000, right: 1300, top: 720, bottom: 880 });
    expect(ventBox({ x: 1000, y: 800, dir: 'left' })).toEqual({ left: 700, right: 1000, top: 720, bottom: 880 });
  });

  test('走過去扣 60；裂空刃穿過去不扣血', () => {
    const h = newHero({});
    expect(hurtHero(h, VENT.damage, 1)).toBe(true);
    expect(h.hp).toBe(940);
    const dash = newHero({ 'hero/c_dash': { canvas: [1, 1], fps: 60, loop: false, frames: [{ file: 'a', hold: 60, phase: 'active' }] } as never });
    dash.attack = { move: 'c_dash', t: 5 } as typeof dash.attack;
    expect(hurtHero(dash, VENT.damage, 1)).toBe(false);
    expect(dash.hp).toBe(1000);
  });
});
