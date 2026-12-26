import { describe, expect, test } from 'vitest';
import { FOREST, KO, ticks } from '../data/tuning';
import type { Move } from '../entities/heroLogic';
import { koAt, koSfx, koShake } from './ko';

describe('打倒頭目的演出', () => {
  test('演出長 3 秒：第 179 個 tick 還在演，第 180 個結束', () => {
    expect(ticks(KO.ms)).toBe(180);
    expect(koAt(0).over).toBe(false);
    expect(koAt(179).over).toBe(false);
    expect(koAt(180).over).toBe(true);
  });

  test('場上的招式 0.3 秒淡出', () => {
    expect(ticks(KO.fadeMs)).toBe(18);
    expect(koAt(0).shots).toBe(1);
    expect(koAt(9).shots).toBeCloseTo(0.5);
    expect(koAt(17).shots).toBeGreaterThan(0);
    expect(koAt(18).shots).toBe(0);
    expect(koAt(100).shots).toBe(0);
  });

  test('慢動作到 2.6 秒，剛好是整數個慢動作的 tick', () => {
    expect(ticks(KO.slowMs)).toBe(156);
    expect(ticks(KO.slowMs) % KO.slow).toBe(0);
    expect(koAt(1).slow).toBe(true);
    expect(koAt(156).slow).toBe(true);
    expect(koAt(157).slow).toBe(false);
  });

  test('鏡頭 0.2 秒拉近到 1.6 倍、對準頭目，2.6 秒起拉回，結束時剛好回到 1', () => {
    expect(koAt(0)).toMatchObject({ zoom: 1, focus: 0 });
    for (const t of [12, 60, 156]) expect(koAt(t), `${t}`).toMatchObject({ zoom: 1.6, focus: 1 });
    expect(koAt(180)).toMatchObject({ zoom: 1, focus: 0 });
    for (let t = 1; t <= 12; t++) expect(koAt(t).zoom).toBeGreaterThan(koAt(t - 1).zoom);
    for (let t = 157; t <= 180; t++) expect(koAt(t).zoom).toBeLessThan(koAt(t - 1).zoom);
  });

  test('只震一次：一開始最強，之後只減不增，2 秒時停下來', () => {
    expect(koAt(0).shake).toBe(KO.shake);
    for (let t = 1; t <= 120; t++) expect(koAt(t).shake).toBeLessThan(koAt(t - 1).shake);
    for (const t of [120, 150, 180]) expect(koAt(t).shake).toBe(0);
    // 真的在晃：前 1 秒左右都超過一半的幅度
    const xs = Array.from({ length: 60 }, (_, t) => koShake(t).x);
    expect(Math.max(...xs)).toBeGreaterThan(KO.shake / 2);
    expect(Math.min(...xs)).toBeLessThan(-KO.shake / 2);
    expect(koShake(120)).toEqual({ x: 0, y: 0 });
  });

  test('集中線從一開始就有，2.6 秒起淡出，結束時沒了', () => {
    for (const t of [0, 60, 156]) expect(koAt(t).lines).toBe(1);
    expect(koAt(168).lines).toBeCloseTo(0.5);
    expect(koAt(180).lines).toBe(0);
  });

  const SLASHES: Move[] = ['x1', 'x2', 'x3', 'c_dash', 's_throw', 's_control', 's_catch'];
  const AURAS: Move[] = ['a_slash', 'd_slash'];

  test('生物體的頭目：X 的劍擊、C、S 收尾是劍的音效；A、D 的斬擊是生物體的音效', () => {
    for (const move of SLASHES) expect(koSfx('creature', move), move).toBe('ko_blade');
    for (const move of AURAS) expect(koSfx('creature', move), move).toBe('ko_creature');
  });

  test('劍氣、暴風圈、反射的彈丸這類不是揮劍的收尾，是生物體的音效', () => {
    expect(koSfx('creature', null)).toBe('ko_creature');
  });

  test('異空系與結晶體的頭目：不論用哪一招收尾，都是自己的音效', () => {
    for (const move of [...SLASHES, ...AURAS, null]) {
      expect(koSfx('void', move)).toBe('ko_void');
      expect(koSfx('crystal', move)).toBe('ko_crystal');
    }
  });

  test('沒有指定種類的頭目當成生物體', () => {
    expect(koSfx(undefined, 'x1')).toBe('ko_blade');
    expect(koSfx(undefined, null)).toBe('ko_creature');
  });

  test('目前的頭目：角兔頭目是生物體，異空角兔頭目與史萊姆王是異空系', () => {
    expect(FOREST.rabbit_chief.nature).toBe('creature');
    expect(FOREST.void_rabbit.nature).toBe('void');
    expect(FOREST.slime_king.nature).toBe('void');
  });
});
