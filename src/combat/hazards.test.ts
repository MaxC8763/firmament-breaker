import { describe, expect, test } from 'vitest';
import { HERO, ticks } from '../data/tuning';
import { HeroState, hurtHero, newHero, spikeHero, standAgain } from '../entities/heroLogic';
import { blackout, RETURN_END, RETURN_MOVE, safeAt } from './hazards';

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
