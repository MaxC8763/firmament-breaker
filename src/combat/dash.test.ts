import { describe, expect, test } from 'vitest';
import { resolveDash, type DashHero, type Span } from './dash';

// 主角的 body 寬 60、置中；牆的內側在 24 與 3816
const BODY = { x: -30, w: 60 };
const WALLS: Span = { left: 24, right: 3816 };
const hero = (x: number, dir: 1 | -1 = 1): DashHero => ({ x, dir, distance: 240, body: BODY });
/** 腳底在 x、寬 120 的敵人 body */
const enemy = (x: number): Span => ({ left: x - 60, right: x + 60 });

describe('裂空刃的落點', () => {
  test('空地：走完全程', () => {
    expect(resolveDash(hero(1000), [], WALLS)).toBe(1240);
    expect(resolveDash(hero(1000, -1), [], WALLS)).toBe(760);
  });

  test('途中撞牆：停在牆前，不穿牆', () => {
    expect(resolveDash(hero(3700), [], WALLS)).toBe(3786);
    expect(resolveDash(hero(100, -1), [], WALLS)).toBe(54);
  });

  test('可以穿過路上的敵人；終點沒有壓到就照走', () => {
    expect(resolveDash(hero(1000), [enemy(1100)], WALLS)).toBe(1240);
  });

  test('終點和敵人重疊、後方有空間：移到它後方最近能站的位置，再留 8 px', () => {
    // 敵人 body 1140–1260，終點 1240 壓到；後方：body 左緣＝1260＋8
    expect(resolveDash(hero(1000), [enemy(1200)], WALLS)).toBe(1260 + 8 + 30);
    expect(resolveDash(hero(1000, -1), [enemy(800)], WALLS)).toBe(740 - 8 - 30);
  });

  test('敵人貼牆、後方沒有空間：停在它前方最近能站的位置，再留 8 px', () => {
    // 敵人 body 3696–3816 貼著右牆
    const e = enemy(3756);
    expect(resolveDash(hero(3500), [e], WALLS)).toBe(3696 - 8 - 30);
  });

  test('兩個敵人緊鄰、終點落在第二個身上：越過兩個，停在第二個後方', () => {
    // 第一個 body 1100–1220、第二個 1220–1340；終點 1240 壓到第二個
    expect(resolveDash(hero(1000), [enemy(1160), enemy(1280)], WALLS)).toBe(1340 + 8 + 30);
  });

  test('兩個敵人緊鄰而且第二個貼牆：退到第一個的前方', () => {
    // 第一個 body 3576–3696、第二個 3696–3816 貼牆；終點 3740 壓到第二個
    expect(resolveDash(hero(3500), [enemy(3636), enemy(3756)], WALLS)).toBe(3576 - 8 - 30);
  });

  test('出發點就貼著敵人、前方又沒有空間：停在原地，不往後退', () => {
    expect(resolveDash(hero(3700), [enemy(3756)], WALLS)).toBe(3700);
  });
});
