import { expect, test } from 'vitest';
import { ticks, WEB } from '../data/tuning';
import { breakWeb, catchWeb, cutWeb, newWeb, tickWeb, webFrame } from './web';

const wait = (w: ReturnType<typeof newWeb>, n: number) => {
  for (let i = 0; i < n; i++) tickWeb(w);
};

test('砍三段才解除，可以隔很久再砍；平常、被砍、破掉的圖都不同', () => {
  const w = newWeb();
  expect(webFrame(w)).toBe(null);
  catchWeb(w);
  expect(webFrame(w)).toBe(0);
  for (const cuts of [1, 2]) {
    cutWeb(w);
    expect([w.on, w.cuts, webFrame(w)]).toEqual([true, cuts, 1]);
    wait(w, 600);
    expect([w.on, webFrame(w)]).toEqual([true, 0]);
  }
  cutWeb(w);
  expect([w.on, webFrame(w)]).toEqual([false, 2]);
  wait(w, ticks(WEB.tearMs));
  expect(webFrame(w)).toBe(null);
});

test('已經纏著再中一次沒有變化；解除後 1 秒內不會再被纏住', () => {
  const w = newWeb();
  catchWeb(w);
  cutWeb(w);
  catchWeb(w);
  expect(w.cuts).toBe(1);
  breakWeb(w);
  wait(w, ticks(1000) - 1);
  catchWeb(w);
  expect(w.on).toBe(false);
  wait(w, 1);
  catchWeb(w);
  expect([w.on, w.cuts]).toEqual([true, 0]);
});
