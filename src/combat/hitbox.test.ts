import { describe, expect, test } from 'vitest';
import { areaOf, attackShape, overlaps, toWorld, touches, type Circle, type HitboxData, type Rect } from './hitbox';

const rect = (x: number, y: number, w: number, h: number): Rect => ({ type: 'rect', x, y, w, h });
const SHARED = rect(20, -250, 190, 250);
const OWN_FRAME = rect(24, -240, 180, 240);
const AIR = rect(0, -200, 100, 200);

const data = (extra: Partial<HitboxData> = {}): HitboxData => ({
  attacks: { x_slash: SHARED, air_slash: AIR },
  byAction: { x1: 'x_slash', x2: 'x_slash' },
  perFrame: { x1: { x1_01: OWN_FRAME } },
  ...extra,
});

describe('攻擊框查表', () => {
  test('有逐格的框就用逐格的，其他格用共用框', () => {
    expect(attackShape(data(), 'x1', false, 'x1_01')).toBe(OWN_FRAME);
    expect(attackShape(data(), 'x1', false, 'x1_02')).toBe(SHARED);
  });

  test('空中招式沒有自己的鍵就照地面招式查，逐格框也一樣', () => {
    expect(attackShape(data(), 'x1', true, 'x1_01')).toBe(OWN_FRAME);
    expect(attackShape(data(), 'x2', true, 'x2_01')).toBe(SHARED);
  });

  test('空中招式有自己的鍵（<招式>_air）就整個照自己的查', () => {
    const d = data({ byAction: { x1: 'x_slash', x1_air: 'air_slash' } });
    expect(attackShape(d, 'x1', true, 'x1_01')).toBe(AIR);
    expect(attackShape(d, 'x1', false, 'x1_01')).toBe(OWN_FRAME);
    d.perFrame.x1_air = { x1_02: SHARED };
    expect(attackShape(d, 'x1', true, 'x1_02')).toBe(SHARED);
  });
});

describe('世界座標與重疊', () => {
  test('面向右時框照原樣放在腳底的前方', () => {
    expect(toWorld(rect(20, -250, 190, 250), 1000, 900, 1)).toEqual({ left: 1020, right: 1210, top: 650, bottom: 900 });
  });

  test('面向左時左右鏡射', () => {
    expect(toWorld(rect(20, -250, 190, 250), 1000, 900, -1)).toEqual({ left: 790, right: 980, top: 650, bottom: 900 });
  });

  test('邊碰邊不算重疊，有交集才算', () => {
    const a = { left: 0, right: 100, top: 0, bottom: 100 };
    expect(overlaps(a, { left: 100, right: 200, top: 0, bottom: 100 })).toBe(false);
    expect(overlaps(a, { left: 99, right: 200, top: 50, bottom: 60 })).toBe(true);
  });
});

describe('圓與扇形', () => {
  const circle = (r: number, arc?: [number, number]): Circle => ({ type: 'circle', cx: 0, cy: 0, r, ...(arc && { arc }) });
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

  test('圓和矩形：剛好碰到邊不算，再進去 1 px 才算', () => {
    const c = areaOf(circle(100), 1000, 500, 1);
    // 右、上、左、下四個方向剛好碰到圓周
    expect(touches(c, box(1100, 490, 1200, 510))).toBe(false);
    expect(touches(c, box(1099, 490, 1200, 510))).toBe(true);
    expect(touches(c, box(990, 300, 1010, 400))).toBe(false);
    expect(touches(c, box(990, 300, 1010, 401))).toBe(true);
    expect(touches(c, box(800, 490, 900, 510))).toBe(false);
    expect(touches(c, box(800, 490, 901, 510))).toBe(true);
    expect(touches(c, box(990, 600, 1010, 700))).toBe(false);
    expect(touches(c, box(990, 599, 1010, 700))).toBe(true);
  });

  test('矩形整個包住圓、或圓整個包住矩形，都算碰到', () => {
    const c = areaOf(circle(100), 1000, 500, 1);
    expect(touches(c, box(0, 0, 2000, 1000))).toBe(true);
    expect(touches(c, box(990, 490, 1010, 510))).toBe(true);
  });

  test('判定框的圓心相對腳底，面向左時左右鏡射', () => {
    const s: Circle = { type: 'circle', cx: 50, cy: -100, r: 30 };
    expect(touches(areaOf(s, 1000, 900, 1), box(1040, 790, 1060, 810))).toBe(true);
    expect(touches(areaOf(s, 1000, 900, -1), box(1040, 790, 1060, 810))).toBe(false);
    expect(touches(areaOf(s, 1000, 900, -1), box(940, 790, 960, 810))).toBe(true);
  });

  // 旋風刀的斬擊：正面到上方的 3/4 圓，面朝右時缺身後下方的 1/4
  const D = circle(210, [-90, 180]);

  test('扇形缺口裡的矩形打不到，扇形裡的打得到', () => {
    const d = areaOf(D, 0, 0, 1);
    // 身後下方（缺口）
    expect(touches(d, box(-150, 20, -50, 100))).toBe(false);
    // 正前方下方、正上方、正後方上方
    expect(touches(d, box(50, 20, 150, 100))).toBe(true);
    expect(touches(d, box(-20, -150, 20, -100))).toBe(true);
    expect(touches(d, box(-150, -100, -50, -20))).toBe(true);
  });

  test('剛好碰到扇形的直邊不算', () => {
    const d = areaOf(D, 0, 0, 1);
    // 缺口的一邊是圓心往正下方的半徑（x＝0）：缺口裡的矩形右緣剛好在 x＝0
    expect(touches(d, box(-100, 50, 0, 150))).toBe(false);
    expect(touches(d, box(-100, 50, 1, 150))).toBe(true);
  });

  test('面向左時扇形左右鏡射：缺口換到右下方', () => {
    const d = areaOf(D, 0, 0, -1);
    expect(touches(d, box(50, 20, 150, 100))).toBe(false);
    expect(touches(d, box(-150, 20, -50, 100))).toBe(true);
    expect(touches(d, box(-20, -150, 20, -100))).toBe(true);
  });
});
