import { describe, expect, test } from 'vitest';
import { HeroState, newHero, tickHero, type HeroMoves } from '../entities/heroLogic';
import { frameOf, type Button, type InputFrame } from '../input/input';
import { DEMO, DEMO_ROWS, demoFrame, litCaps, TOUR_END, tourAt } from './demo';
import hitboxes from './hitboxes.json';
import type { ArtGroup } from './manifest';
import { STAGES, widthOf } from './maps';
import { GRAVITY, GROUND_Y, HERO, TICK_HZ } from './tuning';

// 用遊戲真正的主角邏輯，一個 tick 一個 tick 跳跳看：改了主角的移動或招式，挑戰圖變得過不去或太簡單，這裡會紅
const metas = import.meta.glob<ArtGroup>('../../art/placeholder/hero/*/meta.json', { eager: true, import: 'default' });
const MOVES: HeroMoves = Object.fromEntries(Object.entries(metas).map(([file, meta]) => [`hero/${file.split('/').at(-2)}`, meta]));
const { maps } = STAGES['salgia-jump'];
const [COURSE] = maps;
const { platforms } = COURSE;
/** body 半寬：腳的這個範圍內踩得到平台 */
const HALF = -hitboxes.body.x;
const RUN = HERO.runSpeed / TICK_HZ;

class Sim {
  readonly logic = newHero(MOVES);
  x: number;
  y: number;
  private vy = 0;
  ground = true;
  top = 0;
  constructor(x: number, private readonly on = platforms) {
    this.logic.mp = HERO.mpMax;
    this.x = x;
    this.y = on.find((p) => p.x <= x && x <= p.x + p.w)?.top ?? GROUND_Y;
  }

  step(held: Button[], pressed: Button[] = []) {
    this.play(frameOf(held, pressed));
  }

  play(frame: InputFrame) {
    const out = tickHero(this.logic, {
      frame,
      onGround: this.ground,
      onPlatform: this.ground && this.y < GROUND_Y,
      vy: this.vy,
      blocked: { left: false, right: false },
      dashReach: () => 720,
      touching: () => false,
      enemyInView: false,
      swordHome: false,
      swordReturning: false,
      xSpace: () => ({ hero: { left: -34, right: 34, top: -222, bottom: 0 }, enemies: [], backRoom: Infinity }),
    });
    if (out.vy !== null) this.vy = out.vy;
    if (out.gravity) this.vy = Math.min(HERO.maxFallSpeed, this.vy + GRAVITY / TICK_HZ);
    const from = this.y;
    this.x += out.vx / TICK_HZ;
    this.y += this.vy / TICK_HZ;
    this.ground = false;
    if (this.vy >= 0) {
      const p = this.on.find((q) => q.x - HALF < this.x && this.x < q.x + q.w + HALF && from <= q.top + 0.01 && this.y >= q.top);
      const floor = p?.top ?? (this.y >= GROUND_Y ? GROUND_Y : null);
      if (floor !== null) {
        this.y = floor;
        this.vy = 0;
        this.ground = true;
      }
    }
    this.top = Math.max(this.top, GROUND_Y - this.y);
  }

  /** 按住 → 起跳之後的第 t 個 tick：在指定的 tick 按下二段跳、X、C；X 從那之後一直連按到三段 */
  air(t: number, at: Timing) {
    const { move, queued } = this.logic.attack ?? {};
    const pressed: Button[] = [];
    if (t === at.jump) pressed.push('jump');
    if (t === at.attack || (at.attack !== undefined && t > at.attack && (move === 'x1' || move === 'x2') && !queued)) pressed.push('attack');
    if (t === at.dash) pressed.push('dash');
    this.step(['right', 'jump'], pressed);
  }
}
interface Timing {
  jump?: number;
  attack?: number;
  dash?: number;
}

/** 從第 i 個平台往右跑、在邊緣起跳，落不落得到下一個。off＝離開邊緣後第幾個 tick 才起跳，負的是還在平台上 */
function reach(i: number, off: number, at: Timing) {
  const from = platforms[i];
  const to = platforms[i + 1];
  const edge = from.x + from.w + HALF;
  const s = new Sim(edge - HALF - 1 - RUN * 15);
  s.step([], ['right']);
  s.step([], ['right']);
  while (s.x + RUN <= edge + Math.min(off, 0) * RUN) s.step(['right']);
  for (let k = 0; k < off; k++) s.step(['right']);
  s.step(['right', 'jump'], ['jump']);
  for (let t = 1; t < 220; t++) {
    s.air(t, at);
    if (s.ground) return s.y === to.top && s.x > to.x - HALF - 1;
  }
  return false;
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);
const some = <T>(list: T[], ok: (v: T) => boolean) => list.some(ok);

describe('跳躍挑戰的平台', () => {
  test('7 個平台，最後一個接到地圖右端的牆，沒有敵人、門和道具，MP 一直是滿的', () => {
    expect(maps).toHaveLength(1);
    expect(platforms.map((p) => [p.x, GROUND_Y - p.top, p.w])).toEqual([
      [600, 400, 480],
      [2230, 560, 480],
      [3860, 640, 480],
      [5740, 560, 240],
      [7230, 700, 480],
      [9560, 620, 480],
      [11340, 700, 480],
    ]);
    // 右端的牆緊接著平台：跳過頭也不會掉下去
    expect(widthOf(COURSE)).toBe(platforms.at(-1)!.x + platforms.at(-1)!.w);
    expect(COURSE).toMatchObject({ enemies: [], items: [], noDoor: true, fullMp: true });
    // 野莓在最後一個平台上
    const { goal } = COURSE;
    const last = platforms.at(-1)!;
    expect(goal!.y).toBe(last.top);
    expect(goal!.x).toBeGreaterThan(last.x);
    expect(goal!.x).toBeLessThan(last.x + last.w);
  });

  test('第 1 個平台從地面二段跳上得去，一段跳不行', () => {
    const land = (at: Timing) => {
      const s = new Sim(platforms[0].x + 100);
      s.y = GROUND_Y;
      s.step(['jump'], ['jump']);
      for (let t = 1; t < 120 && !s.ground; t++) s.step(['jump'], t === at.jump ? ['jump'] : []);
      return s.y;
    };
    expect(range(4, 40, 2).some((jump) => land({ jump }) === platforms[0].top)).toBe(true);
    expect(land({})).toBe(GROUND_Y);
  });

  test('從地面用任何跳法都碰不到第 2 個以後的平台', () => {
    let top = 0;
    for (const jump of range(2, 60, 2))
      for (const attack of [undefined, ...range(2, 100, 6)])
        for (const dash of [undefined, ...range(2, 100, 8)]) {
          const s = new Sim(0, []);
          s.step(['right', 'jump'], ['jump']);
          for (let t = 1; t < 160 && !s.ground; t++) s.air(t, { jump, attack, dash });
          top = Math.max(top, s.top);
        }
    expect(top).toBeGreaterThan(400);
    for (const p of platforms.slice(1)) expect(GROUND_Y - p.top).toBeGreaterThan(top);
  });

  test.each([0, 1, 2, 3, 4, 5])('第 %i 個（0 起算）到下一個：只用二段跳過不去，走出邊緣才起跳也一樣', (i) => {
    expect(some(range(-4, 8, 1), (off) => some([undefined, ...range(2, 60, 1)], (jump) => reach(i, off, { jump })))).toBe(false);
  });

  test.each([0, 1, 2, 3, 5])('第 %i 個（0 起算）到下一個：二段跳＋三段斬，或二段跳＋裂空刃都過得去', (i) => {
    const jumps = range(10, 60, 4);
    const later = range(14, 100, 4);
    expect(some(jumps, (jump) => some(later, (attack) => reach(i, 0, { jump, attack })))).toBe(true);
    expect(some(jumps, (jump) => some(later, (dash) => reach(i, 0, { jump, dash })))).toBe(true);
  });

  test('最遠的一段：二段跳、三段斬、裂空刃全部用上才過得去', () => {
    const jumps = range(10, 80, 4);
    const later = range(14, 160, 4);
    for (const off of [-3, 0, 3, 6]) {
      expect(some(jumps, (jump) => some(later, (attack) => reach(4, off, { jump, attack })))).toBe(false);
      expect(some(jumps, (jump) => some(later, (dash) => reach(4, off, { jump, dash })))).toBe(false);
    }
    expect(some(range(30, 60, 6), (jump) => some(range(40, 100, 6), (attack) => some(range(80, 160, 6), (dash) => reach(4, 0, { jump, attack, dash }))))).toBe(true);
  });
});

describe('開場鏡頭', () => {
  test('2.5 秒從入口移到野莓、停 1 秒、1.5 秒移回來；頭尾慢、中間快，中途不停也不倒退', () => {
    expect(TOUR_END).toBe(300);
    expect([0, 150, 180, 210, 300].map(tourAt)).toEqual([0, 1, 1, 1, 0]);
    for (const [from, to, dir] of [[0, 150, 1], [210, 300, -1]] as const) {
      const steps = Array.from({ length: to - from }, (_, i) => (tourAt(from + i + 1) - tourAt(from + i)) * dir);
      expect(Math.min(...steps)).toBeGreaterThan(0);
      const middle = steps[steps.length / 2];
      expect(middle).toBeCloseTo(Math.max(...steps), 4);
      for (const end of [steps[0], steps.at(-1)!]) expect(end).toBeLessThan(middle / 10);
    }
  });
});

describe('示範', () => {
  test('照按鍵清單重播：二段跳、三段斬到第二個平台，二段跳、裂空刃回第一個；都站好了，離兩端還有距離', () => {
    const s = new Sim(DEMO.x);
    expect(s.y).toBe(platforms[0].top);
    for (const [from, to, expected, at] of [
      [-DEMO.wait, DEMO.turn, ['x1', 'x2', 'x3'], platforms[1]],
      [DEMO.turn, DEMO.end, ['c_dash'], platforms[0]],
    ] as const) {
      const moves: string[] = [];
      let doubleJumped = false;
      for (let t = from; t < to; t++) {
        s.play(demoFrame(t));
        const move = s.logic.attack?.move;
        if (move && moves.at(-1) !== move) moves.push(move);
        doubleJumped ||= s.logic.state === HeroState.Air && s.logic.doubleJumped;
      }
      expect([moves, doubleJumped]).toEqual([expected, true]);
      expect([s.y, s.ground, s.logic.state]).toEqual([at.top, true, HeroState.Idle]);
      expect(s.x).toBeGreaterThan(at.x + 60);
      expect(s.x).toBeLessThan(at.x + at.w - 60);
    }
  });

  test('鍵帽是 → → Z Z X X X，再來 ← ← Z Z C；照順序按下，按著哪個就亮哪個', () => {
    expect(DEMO_ROWS.map((row) => row.map((k) => k.cap).join(''))).toEqual(['→→ZZXXX', '←←ZZC']);
    const at = DEMO_ROWS.flat().map((k) => k.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const [i, k] of DEMO_ROWS.flatMap((row) => [...row.entries()])) {
      expect(litCaps(k.at)[i]).toBe(true);
      expect(litCaps(k.at - 1)[i]).toBe(false);
      expect(litCaps(k.until)[i]).toBe(false);
    }
  });
});
