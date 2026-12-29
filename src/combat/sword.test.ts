import { describe, expect, test } from 'vitest';
import { ENEMIES, SUPER_S, TICK_HZ, ticks } from '../data/tuning';
import { handPoint, newSword, nextTarget, stepSword, type Sword, type SwordEvent, type SwordRule, type SwordTarget } from './sword';

const HAND = { x: 0, y: 0 };
const RULE: SwordRule = { speed: 30, overshoot: 120, maxHits: 10, maxTicks: 180 };
const target = (x: number, y = 0, dying = false): SwordTarget => ({ x, y, dying });

/** 一直飛到不是 fly 為止，回傳事件與花了幾個 tick */
function until<T extends SwordTarget>(s: Sword<T>, rule = RULE) {
  for (let n = 1; ; n++) {
    const e = stepSword(s, HAND, rule);
    if (e !== 'fly') return { e, n };
  }
}

/** 飛到 home 或 abort 為止，記下每一下刺中的是誰、從哪個方向刺進去 */
function run<T extends SwordTarget>(s: Sword<T>, rule = RULE) {
  const hits: { t: T; dir: number }[] = [];
  let e: SwordEvent;
  do {
    e = stepSword(s, HAND, rule);
    if (e === 'hit') hits.push({ t: s.last!, dir: Math.sign(s.dx) });
  } while (e !== 'home' && e !== 'abort');
  return { hits, end: e };
}

describe('御劍術的飛劍', () => {
  test('下一個目標：從飛劍目前的位置挑最近、不是待死亡的；跳過剛刺中的，除非沒死的只剩它', () => {
    const a = target(300);
    const b = target(-200);
    const dead = target(100, 0, true);
    expect(nextTarget(0, 0, [a, b, dead], null)).toBe(b);
    expect(nextTarget(0, 0, [a, b, dead], b)).toBe(a);
    expect(nextTarget(0, 0, [a, dead], a)).toBe(a);
    expect(nextTarget(0, 0, [dead], null)).toBeNull();
  });

  test('直線等速飛到目標刺中，沿著原本的方向再穿過一段才轉向', () => {
    const s = newSword(0, 0, 1, [target(300, 400)]);
    // 距離 500、每 tick 30 px：第 17 個 tick 刺中
    expect(until(s)).toEqual({ e: 'hit', n: 17 });
    expect([s.x, s.y]).toEqual([300, 400]);
    // 再穿過 120 px（4 tick）才轉向
    expect(until(s)).toEqual({ e: 'turn', n: 4 });
    expect(s.x).toBeCloseTo(300 + 120 * 0.6);
    expect(s.y).toBeCloseTo(400 + 120 * 0.8);
  });

  test('只有一個敵人：穿過去再折返，來回刺同一個；刺滿 10 下就以同樣的速度飛回手上', () => {
    const t = target(300);
    const { hits, end } = run(newSword(0, 0, 1, [t]));
    expect(end).toBe('home');
    expect(hits).toHaveLength(RULE.maxHits);
    expect(hits.every((h) => h.t === t)).toBe(true);
    // 一次從左邊、一次從右邊
    expect(hits.map((h) => h.dir)).toEqual([1, -1, 1, -1, 1, -1, 1, -1, 1, -1]);
  });

  test('兩個以上的敵人：不連刺同一個，在最近的兩個之間來回', () => {
    const a = target(300);
    const b = target(600);
    const c = target(-900);
    const { hits } = run(newSword(0, 0, 1, [a, b, c]));
    expect(hits.slice(0, 4).map((h) => h.t)).toEqual([a, b, a, b]);
    expect(hits.slice(1).every((h, i) => h.t !== hits[i].t)).toBe(true);
  });

  test('五隻一般雜兵（HP 120）散在兩側：一次御劍術就全部打倒', () => {
    const foes = [300, 600, 850, -400, -700].map((x) => ({ ...target(x), hp: ENEMIES.mine_spider.hp }));
    const s = newSword(0, 0, 1, foes);
    const rule = { speed: SUPER_S.speed / TICK_HZ, overshoot: SUPER_S.overshoot, maxHits: SUPER_S.maxHits, maxTicks: ticks(SUPER_S.maxMs) };
    let e: SwordEvent;
    do {
      e = stepSword(s, HAND, rule);
      if (e !== 'hit') continue;
      s.last!.hp -= SUPER_S.damage;
      s.last!.dying = s.last!.hp <= 0;
    } while (e !== 'home' && e !== 'abort');
    expect(e).toBe('home');
    expect(foes.map((f) => f.dying)).toEqual(Array(5).fill(true));
  });

  test('名單裡的敵人都死了：不再攻擊，穿過去之後飛回手上', () => {
    const t = target(300);
    const s = newSword(0, 0, 1, [t]);
    expect(until(s).e).toBe('hit');
    t.dying = true;
    expect(until(s).e).toBe('turn');
    expect(s.returning).toBe(true);
    expect(until(s).e).toBe('home');
    expect(s.hits).toBe(1);
  });

  test('飛向的目標途中變成待死亡：改挑下一個', () => {
    const a = target(600);
    const b = target(-600);
    const s = newSword(0, 0, 1, [a, b]);
    expect(stepSword(s, HAND, RULE)).toBe('fly');
    const first = s.target!;
    first.dying = true;
    stepSword(s, HAND, RULE);
    expect(s.target).not.toBe(first);
    expect(until(s).e).toBe('hit');
  });

  test('轉向的那個 tick 不移動，飛行方向就對準下一個目標；不再攻擊時對準手', () => {
    const a = target(300);
    const b = target(300, -400);
    const s = newSword(0, 0, 1, [a, b]);
    expect(until(s).e).toBe('hit');
    expect(until(s).e).toBe('turn');
    expect(Math.atan2(s.dy, s.dx)).toBeCloseTo(Math.atan2(b.y - s.y, b.x - s.x));

    const t = target(300);
    const r = newSword(0, 0, 1, [t]);
    expect(until(r).e).toBe('hit');
    t.dying = true;
    expect(until(r).e).toBe('turn');
    expect(Math.atan2(r.dy, r.dx)).toBeCloseTo(Math.atan2(HAND.y - r.y, HAND.x - r.x));
  });

  test('總時間超過 3 秒（180 tick）就中止', () => {
    const s = newSword(0, 0, 1, [target(100_000)]);
    expect(until(s)).toEqual({ e: 'abort', n: RULE.maxTicks + 1 });
  });
});

describe('御劍術的手', () => {
  const { ground, air } = SUPER_S.hands;

  test('出手點與飛回的終點相對腳底：往面向的前方、往上', () => {
    expect(handPoint(100, 1000, 1, false, 'throw')).toEqual({ x: 100 + ground.throw.x, y: 1000 - ground.throw.y });
    expect(handPoint(100, 1000, 1, false, 'catch')).toEqual({ x: 100 + ground.catch.x, y: 1000 - ground.catch.y });
  });

  test('面向左時左右鏡射', () => {
    expect(handPoint(100, 1000, -1, false, 'catch')).toEqual({ x: 100 - ground.catch.x, y: 1000 - ground.catch.y });
  });

  test('空中施放用空中版的圖量的位置', () => {
    expect(handPoint(100, 1000, 1, true, 'throw')).toEqual({ x: 100 + air.throw.x, y: 1000 - air.throw.y });
    expect(handPoint(100, 1000, -1, true, 'catch')).toEqual({ x: 100 - air.catch.x, y: 1000 - air.catch.y });
  });
});
