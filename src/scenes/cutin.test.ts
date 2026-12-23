import { describe, expect, it } from 'vitest';
import { SUPER_A, ticks } from '../data/tuning';
import { CUTIN_SIZE, drawCutin, type CutinLayers } from './cutin';

/** 一次呼叫的紀錄：方法、參數、當時的透明度、是不是在裁切範圍裡 */
type Call = { op: string; args: unknown[]; alpha: number; clipped: boolean };

/** 只記錄呼叫的假畫布；透明度與裁切跟著 save／restore 走，和真的畫布一樣 */
function recorder() {
  const calls: Call[] = [];
  let state = { alpha: 1, clipped: false };
  const stack: (typeof state)[] = [];
  const ctx = new Proxy({}, {
    get(_, op: string) {
      if (op === 'globalAlpha') return state.alpha;
      return (...args: unknown[]) => {
        if (op === 'save') stack.push({ ...state });
        if (op === 'restore') state = stack.pop() ?? state;
        if (op === 'clip') state.clipped = true;
        calls.push({ op, args, alpha: state.alpha, clipped: state.clipped });
        return { addColorStop() {} };
      };
    },
    set(_, prop, value) {
      if (prop === 'globalAlpha') state.alpha = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const layer = (name: string, width: number, height: number) => ({ name, width, height }) as unknown as HTMLCanvasElement;
const layers: CutinLayers = {
  portrait: layer('portrait', 703, 562),
  top: layer('top', 719, 112),
  bottom: layer('bottom', 977, 112),
  side: layer('side', 895, 112),
  line: layer('line', 1043, 112),
};

/** 白閃之後的 cut-in 共幾個 tick */
const TICKS = ticks(SUPER_A.cutinMs);
/** 飛入與退場照 36 個 tick 設計；多出來的都是停留，退場往後移這麼多 */
const EXTRA = TICKS - 36;

function draw(progress: number | null) {
  const { ctx, calls } = recorder();
  drawCutin(ctx, layers, progress);
  return calls;
}
/** 白閃之後第 k 個 tick 的畫面 */
const at = (k: number) => draw(k / TICKS);
/** 停留加長之前的第 k 個 tick 是退場的一部分：現在往後移 EXTRA 個 tick */
const exitAt = (k: number) => at(k + EXTRA);
/** 照順序畫了哪幾層、畫在哪、當時的透明度與裁切 */
const images = (calls: Call[]) =>
  calls.flatMap((c, i) =>
    c.op === 'drawImage' ? [{ name: (c.args[0] as { name: string }).name, x: c.args[1] as number, alpha: c.alpha, clipped: c.clipped, i }] : [],
  );
/** 速度線的 x：每條先移到尖頭的位置、斜切，再開始畫兩端尖的路徑 */
const streaks = (calls: Call[]) => calls.flatMap((c, i) => (c.op === 'translate' && calls[i + 2]?.op === 'beginPath' ? [c.args[0] as number] : []));
/** 四筆墨框畫在哪：每一筆的起點、角度與長寬 */
const strokes = (calls: Call[]) =>
  calls.flatMap((c, i) => (c.op === 'rotate' ? [[calls[i - 1].args, c.args, calls[i + 1].args.slice(1)]] : []));
const portraitX = (k: number) => images(at(k)).filter((d) => d.name === 'portrait').at(-1)?.x;

describe('A 的 cut-in 畫法', () => {
  it('進度是 null、0、1 以上或不是數字時，只清掉畫布', () => {
    for (const p of [null, 0, 1, 1.2, NaN]) {
      expect(draw(p)).toEqual([{ op: 'clearRect', args: [0, 0, CUTIN_SIZE.width, CUTIN_SIZE.height], alpha: 1, clipped: false }]);
    }
  });

  it('飛入時畫立繪與上下兩筆，還沒有收成的線', () => {
    const names = images(at(3)).map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(['portrait', 'top', 'bottom']));
    expect(names).not.toContain('line');
  });

  it('停留時立繪裁在框裡，框裡的速度線一直在流', () => {
    const hold = at(13);
    const drawn = images(hold);
    expect(drawn.map((d) => d.name)).toEqual(expect.arrayContaining(['portrait', 'top', 'bottom', 'side']));
    expect(drawn.find((d) => d.name === 'portrait')?.clipped).toBe(true);
    expect(streaks(hold).length).toBeGreaterThan(0);
    expect(streaks(at(14))).not.toEqual(streaks(hold));
  });

  it('停留夠久看得清立繪（至少 0.5 秒）：立繪與墨框都不動，速度線每個 tick 都在流', () => {
    const hold = Array.from({ length: 13 + EXTRA }, (_, i) => at(6 + i));
    expect(hold.length).toBeGreaterThanOrEqual(30);
    for (const [i, calls] of hold.entries()) {
      expect(images(calls)[0]).toMatchObject({ name: 'portrait', x: -42, clipped: true });
      expect(strokes(calls)).toEqual(strokes(hold[0]));
      if (i > 0) expect(streaks(calls)).not.toEqual(streaks(hold[i - 1]));
    }
  });

  it('停留加長不影響飛入與退場的速度', () => {
    const enter = [-350.02, -170.01, -78.8, -46.19, -42];
    enter.forEach((x, i) => expect(portraitX(i + 1)).toBeCloseTo(x, 1));
    const exit = [70.56, 297.73, 601.56, 972.22];
    exit.forEach((x, i) => expect(portraitX(20 + 2 * i + EXTRA)).toBeCloseTo(x, 1));
  });

  it('退場時立繪脫框、蓋在墨框上面，越飛越快往右', () => {
    const drawn = images(exitAt(24));
    const portrait = drawn.filter((d) => d.name === 'portrait').at(-1);
    const lastBrush = Math.max(...drawn.filter((d) => d.name === 'top' || d.name === 'bottom').map((d) => d.i));
    expect(portrait?.clipped).toBe(false);
    expect(portrait!.i).toBeGreaterThan(lastBrush);
    const xs = [19, 21, 23, 25, 27].map((k) => portraitX(k + EXTRA)!);
    const steps = xs.slice(1).map((x, i) => x - xs[i]);
    expect(steps.every((s, i) => s > 0 && (i === 0 || s > steps[i - 1]))).toBe(true);
  });

  it('收成一條線之後只剩那條線，接著淡出', () => {
    const line = exitAt(30);
    expect(images(line).map((d) => d.name)).toEqual(['line']);
    expect(streaks(line)).toEqual([]);
    expect(line.some((c) => c.op === 'fillRect')).toBe(false);
    const fading = images(exitAt(34));
    expect(fading.map((d) => d.name)).toEqual(['line']);
    expect(fading[0].alpha).toBeLessThan(images(line)[0].alpha);
  });
});
