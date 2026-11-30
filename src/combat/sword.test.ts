import { describe, expect, test } from 'vitest';
import { newSword, pickTarget, stepSword, type Sword, type SwordTarget } from './sword';

const HAND = { x: 0, y: 0 };
const SPEED = 30;
const MAX = 180;
const target = (x: number, y = 0, dying = false): SwordTarget => ({ x, y, dying });

/** 一直飛到不是 fly 為止，回傳事件與花了幾個 tick */
function until<T extends SwordTarget>(s: Sword<T>, hand = HAND) {
  for (let n = 1; ; n++) {
    const e = stepSword(s, hand, SPEED, MAX);
    if (e !== 'fly') return { e, n };
  }
}

describe('御劍術的飛劍', () => {
  test('從飛劍目前的位置挑最近、還沒刺過、不是待死亡的敵人', () => {
    const a = target(300);
    const b = target(-200);
    const c = target(100, 0, true);
    expect(pickTarget(0, 0, [a, b, c], new Set())).toBe(b);
    expect(pickTarget(0, 0, [a, b, c], new Set([b]))).toBe(a);
    expect(pickTarget(0, 0, [a, b, c], new Set([a, b]))).toBeNull();
  });

  test('依序刺完名單：每刺完一個，從刺中的位置重新挑最近的', () => {
    const near = target(150);
    const far = target(900);
    const back = target(-300);
    const s = newSword(0, 0, [far, near, back]);
    const order: SwordTarget[] = [];
    for (let i = 0; i < 3; i++) {
      expect(until(s).e).toBe('stab');
      order.push([...s.stabbed].at(-1)!);
    }
    // 先刺 150；從 150 看，−300 距離 450、900 距離 750，所以接著刺 −300，最後才是 900
    expect(order).toEqual([near, back, far]);
  });

  test('直線等速飛行：距離除以速度就是要花的 tick 數', () => {
    const s = newSword(0, 0, [target(300, 400)]);
    // 距離 500、每 tick 30 px：第 17 個 tick 到
    expect(until(s)).toEqual({ e: 'stab', n: 17 });
  });

  test('全部刺完就以同樣的速度飛回手上', () => {
    const s = newSword(0, 0, [target(600)]);
    until(s);
    expect(until(s)).toEqual({ e: 'home', n: 20 });
    expect([s.x, s.y]).toEqual([HAND.x, HAND.y]);
  });

  test('還沒刺的都是待死亡：找不到下一個有效目標就中止', () => {
    const a = target(300);
    const b = target(600);
    const s = newSword(0, 0, [a, b]);
    expect(until(s).e).toBe('stab');
    b.dying = true;
    expect(stepSword(s, HAND, SPEED, MAX)).toBe('abort');
  });

  test('飛向的目標途中變成待死亡：改挑下一個', () => {
    const a = target(600);
    const b = target(-600);
    const s = newSword(0, 0, [a, b]);
    expect(stepSword(s, HAND, SPEED, MAX)).toBe('fly');
    const first = s.target!;
    first.dying = true;
    stepSword(s, HAND, SPEED, MAX);
    expect(s.target).not.toBe(first);
    expect(until(s).e).toBe('stab');
  });

  test('總時間超過 3 秒（180 tick）就中止', () => {
    const s = newSword(0, 0, [target(100_000)]);
    expect(until(s)).toEqual({ e: 'abort', n: MAX + 1 });
  });
});
