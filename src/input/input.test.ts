import { describe, expect, test } from 'vitest';
import { INPUT, ticks } from '../data/tuning';
import { bufferPresses, followRate, frameOf, newRunTracker, takeBuffered, snapFrame, takePress, TICK_MS, trackRun, type Buffered } from './input';

describe('雙擊跑步', () => {
  test('250 ms 內連按兩下同一個方向，按著就是跑', () => {
    const r = newRunTracker();
    trackRun(r, frameOf([], ['right']), 0);
    trackRun(r, frameOf(), 5);
    trackRun(r, frameOf([], ['right']), 15);
    expect(r.runDir).toBe(1);
    trackRun(r, frameOf(['right']), 40);
    expect(r.runDir).toBe(1);
  });

  test('兩下間隔超過 250 ms 就是走', () => {
    const r = newRunTracker();
    trackRun(r, frameOf([], ['left']), 0);
    trackRun(r, frameOf([], ['left']), 16);
    expect(r.runDir).toBe(0);
  });

  test('兩下方向不同不算', () => {
    const r = newRunTracker();
    trackRun(r, frameOf([], ['left']), 0);
    trackRun(r, frameOf([], ['right']), 5);
    expect(r.runDir).toBe(0);
  });

  test('放開跑的方向就停止跑', () => {
    const r = newRunTracker();
    trackRun(r, frameOf([], ['right']), 0);
    trackRun(r, frameOf([], ['right']), 10);
    trackRun(r, frameOf(), 11);
    expect(r.runDir).toBe(0);
    trackRun(r, frameOf(['right']), 12);
    expect(r.runDir).toBe(0);
  });
});

describe('預先輸入', () => {
  const last = 100 + ticks(INPUT.bufferMs);

  test('保留的時間內取得到按下的鍵，取一次就沒了', () => {
    const buf: Buffered[] = [];
    bufferPresses(buf, frameOf([], ['attack']), 100);
    expect(takeBuffered(buf, 'attack', last)).toBe(true);
    expect(takeBuffered(buf, 'attack', last)).toBe(false);
  });

  test('超過保留的時間就丟掉', () => {
    const buf: Buffered[] = [];
    bufferPresses(buf, frameOf([], ['jump']), 100);
    bufferPresses(buf, frameOf(), last + 1);
    expect(buf).toEqual([]);
    expect(takeBuffered(buf, 'jump', last + 1)).toBe(false);
  });

  test('連按下時按著的方向一起記', () => {
    const buf: Buffered[] = [];
    bufferPresses(buf, frameOf(['left'], ['attack']), 100);
    bufferPresses(buf, frameOf([], ['dash']), 101);
    expect(takePress(buf, 'attack', 105)?.dir).toBe(-1);
    expect(takePress(buf, 'dash', 105)?.dir).toBe(0);
    expect(takePress(buf, 'dash', 105)).toBeNull();
  });
});

describe('每幀的時間換成 tick', () => {
  /** 螢幕每秒更新 hz 次，每幀的時間在 ±jitter 毫秒內亂跳：照 Phaser 取最近 10 幀的平均，回傳每幀跑了幾個 tick */
  function ticksPerFrame(hz: number, jitter: number, frames: number, snap: (ms: number) => number) {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const history = Array<number>(10).fill(1000 / hz);
    let elapsed = 0;
    return Array.from({ length: frames }, (_, i) => {
      history[i % 10] = 1000 / hz + (random() * 2 - 1) * jitter;
      elapsed += snap(history.reduce((a, b) => a + b) / 10);
      let n = 0;
      for (; elapsed >= TICK_MS; n++) elapsed -= TICK_MS;
      return n;
    });
  }

  test('60 Hz 的螢幕：每幀的時間亂跳 0.5 ms，每幀還是剛好 1 個 tick', () => {
    expect(ticksPerFrame(60, 0.5, 18_000, snapFrame).every((n) => n === 1)).toBe(true);
    // 不對齊的話，同樣的輸入會有沒動的幀和動兩步的幀
    expect(new Set(ticksPerFrame(60, 0.5, 18_000, (ms) => ms))).toEqual(new Set([0, 1, 2]));
  });

  test.each([75, 120, 144])('%i Hz 的螢幕：平均還是每秒 60 個 tick', (hz) => {
    const seconds = 300;
    const total = ticksPerFrame(hz, 0.5, hz * seconds, snapFrame).reduce((a, b) => a + b);
    expect(Math.abs(total / seconds / 60 - 1)).toBeLessThan(0.001);
  });
});

describe('每步追一點的鏡頭，一次追好幾步', () => {
  /** 從 0 追到 100，每次追剩下的 rate */
  const chase = (...rates: number[]) => rates.reduce((at, rate) => at + (100 - at) * rate, 0);

  test('走 1 步就是原本的比例；沒走步就不動', () => {
    expect(followRate(0.12, 1)).toBeCloseTo(0.12, 12);
    expect(followRate(0.12, 0)).toBe(0);
  });

  test('一次追 2 步和連追兩次一樣遠；追兩次各半步和追 1 步一樣遠', () => {
    expect(chase(followRate(0.12, 2))).toBeCloseTo(chase(0.12, 0.12), 9);
    expect(chase(followRate(0.12, 0.5), followRate(0.12, 0.5))).toBeCloseTo(chase(0.12), 9);
  });
});
