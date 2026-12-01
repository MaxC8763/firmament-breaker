import { describe, expect, test } from 'vitest';
import type { Platform } from '../data/maps';
import type { Span } from './dash';
import type { Box } from './hitbox';
import { backRoom, resolveXMove, type XFoe, type XMoveResult } from './resolveXMove';

// 主角的 hurtbox 寬 68、高 222，腳底在 (x, footY)；敵人的框預設半寬 40、高 200，腳底在 y＝1000
const heroBox = (x: number, footY = 1000): Box => ({ left: x - 34, right: x + 34, top: footY - 222, bottom: footY });
const foe = (ex: number, o: { id?: string; half?: number; vx?: number } = {}): XFoe => {
  const half = o.half ?? 40;
  return { id: o.id ?? `at${ex}`, box: { left: ex - half, right: ex + half, top: 800, bottom: 1000 }, vx: o.vx ?? 0 };
};
const RULE = { spacing: 24, lookaheadMs: 0, maxPushPerTick: 3 };

interface Run {
  /** 第 t 個 tick（0 起算）的敵人；x 是主角腳底現在的 x */
  enemies: (t: number, x: number) => XFoe[];
  facing?: 1 | -1;
  footY?: number;
  /** 前 lungeTicks 個 tick 每 tick 往前 per px（remaining 從 per × lungeTicks 開始），之後 step＝0 */
  per?: number;
  lungeTicks?: number;
  extraStep?: number;
  lookaheadMs?: number;
  backRoom?: (x: number) => number;
  /** 總共跑幾個 tick；預設是往前的 tick 數再多 4 個 */
  ticks?: number;
}

/** 主角腳底從 x＝0 出發，每個 tick 照 dx 移動；回傳每個 tick 移動後的 x 與結果 */
function run(o: Run) {
  const per = o.per ?? 0;
  const lungeTicks = o.lungeTicks ?? 0;
  let x = 0;
  let remaining = per * lungeTicks;
  const xs: number[] = [];
  const results: XMoveResult[] = [];
  for (let t = 0; t < (o.ticks ?? lungeTicks + 4); t++) {
    const r = resolveXMove({
      ...RULE,
      hero: heroBox(x, o.footY),
      facing: o.facing ?? 1,
      enemies: o.enemies(t, x),
      step: t < lungeTicks ? per : 0,
      extraStep: o.extraStep ?? 0,
      remaining,
      lookaheadMs: o.lookaheadMs ?? 0,
      backRoom: o.backRoom?.(x) ?? Infinity,
    });
    remaining = r.remaining;
    x += r.dx;
    xs.push(x);
    results.push(r);
  }
  return { x, xs, results, steps: results.map((r) => r.dx), modes: results.map((r) => r.mode) };
}

// 往前的輸入：短的每 tick 6 px × 5 tick（共 30），長的每 tick 6 px × 10 tick（共 60）
const SHORT = { per: 6, lungeTicks: 5 };
const LONG = { per: 6, lungeTicks: 10 };

describe('X 出招的位移：和前方的敵人保持間距', () => {
  test('空地：往前走滿', () => {
    expect(run({ ...SHORT, enemies: () => [] }).x).toBe(30);
    expect(run({ ...LONG, enemies: () => [] }).x).toBe(60);
  });

  test('前方的敵人夠遠：往前走滿', () => {
    // 敵人框左緣 160，主角 hurtbox 前緣 34：間距 126
    expect(run({ ...LONG, enemies: () => [foe(200)] }).x).toBe(60);
  });

  test('往前只走到間距為止；被截掉的部分作廢，之後不補走', () => {
    // 間距 46：走 22 就剩 24。第 10 個 tick 之後把敵人移走，也不再往前
    const r = run({ ...LONG, ticks: 14, enemies: (t) => (t < 10 ? [foe(120)] : []) });
    expect(r.x).toBe(22);
    expect(r.xs[9]).toBe(22);
    expect(80 - (r.xs[9] + 34)).toBe(24);
    expect(r.modes).toContain('clamp');
    expect(r.results[9].remaining).toBe(0);
  });

  test('前方有兩隻：以近的為準', () => {
    const r = run({ ...LONG, enemies: () => [foe(150, { id: 'far' }), foe(130, { id: 'near' })] });
    expect(r.x).toBe(32);
    expect(r.results.at(-1)!.targetId).toBe('near');
  });

  test('背後的敵人不影響往前', () => {
    expect(run({ ...LONG, enemies: () => [foe(-50)] }).x).toBe(60);
  });

  test('已經和前方的敵人重疊：往後退，每 tick 不超過推力上限', () => {
    const r = resolveXMove({ ...RULE, hero: heroBox(0), facing: 1, enemies: [foe(20)], step: 6, extraStep: 0, remaining: 60, backRoom: Infinity });
    expect(r.dx).toBe(-3);
    expect(r.mode).toBe('push');
  });

  test('面向左：一樣只走到間距為止', () => {
    expect(run({ ...LONG, facing: -1, enemies: () => [foe(-120)] }).x).toBe(-22);
  });

  test('高度不重疊的敵人不算：空中照樣往前走滿', () => {
    // 主角腳底 y＝700：hurtbox y 478–700，敵人 800–1000
    expect(run({ ...LONG, footY: 700, enemies: () => [foe(120)] }).x).toBe(60);
  });

  test('照敵人走近的速度提早停下；停下後敵人沒有真的走近，就不往後退', () => {
    // 半寬 60、間距 56，以 60 px/s 走近、預測 100 ms：預測的間距 50，走 26 就停（實際間距 30）。測試裡敵人不動
    const r = run({ ...LONG, lookaheadMs: 100, enemies: () => [foe(150, { half: 60, vx: -60 })] });
    expect(r.x).toBe(26);
    expect(90 - (r.x + 34)).toBe(30);
    expect(r.steps.slice(-4)).toEqual([0, 0, 0, 0]);
  });

  test('滑行和往前一起截短', () => {
    const r = run({ ...LONG, extraStep: 8, enemies: () => [foe(120)] });
    expect(r.steps.slice(0, 3)).toEqual([14, 8, 0]);
    expect(r.x).toBe(22);
  });

  test('往前結束後，滑行照走', () => {
    const r = resolveXMove({ ...RULE, hero: heroBox(0), facing: 1, enemies: [], step: 6, extraStep: 8, remaining: 0, backRoom: Infinity });
    expect(r.dx).toBe(8);
  });

  test('沒有要走的位移、前方空地：不動', () => {
    const r = resolveXMove({ ...RULE, hero: heroBox(0), facing: 1, enemies: [], step: 0, extraStep: 0, remaining: 0, backRoom: Infinity });
    expect(r.dx).toBe(0);
    expect(r.mode).toBe('free');
  });

  test('敵人一直走近：主角跟著後退，間距維持不變', () => {
    // 半寬 60、從間距 24 開始，每個 tick 主角先動、敵人再往主角走 1 px
    const r = run({ ticks: 60, enemies: (t) => [foe(118 - t, { half: 60, vx: -60 })] });
    r.xs.forEach((x, t) => expect(118 - t - 60 - (x + 34)).toBe(24));
    expect(r.x).toBe(-59);
  });

  test('往後退每 tick 不超過推力上限，退回間距就停', () => {
    const r = run({ ticks: 8, enemies: () => [foe(84)] });
    expect(r.steps).toEqual([-3, -3, -3, -3, -2, 0, 0, 0]);
    expect(r.x).toBe(-14);
    expect(44 - (r.x + 34)).toBe(24);
  });

  test('身後退不了就停住', () => {
    // 身後 5 px 是平台邊緣
    const r = run({ ticks: 6, enemies: () => [foe(84)], backRoom: (x) => x + 5 });
    expect(r.steps).toEqual([-3, -2, 0, 0, 0, 0]);
    expect(r.modes.slice(2)).toEqual(['stuck', 'stuck', 'stuck', 'stuck']);
  });

  test('背後重疊的敵人不會把主角往前推', () => {
    const r = resolveXMove({ ...RULE, hero: heroBox(0), facing: 1, enemies: [foe(-20)], step: 0, extraStep: 0, remaining: 0, backRoom: Infinity });
    expect(r.dx).toBe(0);
  });

  test('空中：高度不重疊的敵人不會把主角往後推', () => {
    const r = resolveXMove({ ...RULE, hero: heroBox(0, 700), facing: 1, enemies: [foe(84)], step: 0, extraStep: 0, remaining: 0, backRoom: Infinity });
    expect(r.dx).toBe(0);
  });
});

describe('往後最多能退多少', () => {
  // body 寬 60、置中；世界邊界（牆的內側）在 24 與 3816；低平台 3000–3240、上緣 700
  const BODY = { x: -30, w: 60 };
  const WALLS: Span = { left: 24, right: 3816 };
  const PLATFORMS: Platform[] = [{ x: 3000, top: 700, w: 240 }];
  const at = (x: number, facing: 1 | -1, footY: number | null) => backRoom({ x, facing, footY, body: BODY }, WALLS, PLATFORMS);

  test('地面：只看身後的世界邊界', () => {
    expect(at(1000, 1, 900)).toBe(946);
    expect(at(1000, -1, 900)).toBe(2786);
  });

  test('站在平台上：取平台後緣和世界邊界較近的', () => {
    expect(at(3020, 1, 700)).toBe(20);
    expect(at(3020, -1, 700)).toBe(220);
  });

  test('空中：不看平台', () => {
    expect(at(3020, 1, null)).toBe(2966);
  });

  test('腳底已經退到平台邊緣外、或 body 貼著牆：0', () => {
    expect(at(2990, 1, 700)).toBe(0);
    expect(at(54, 1, 900)).toBe(0);
  });
});
