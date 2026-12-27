import { expect, test, type Page } from '@playwright/test';
import { STAGES } from '../src/data/maps';
import { ITEM } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const JUMP = '?stage=salgia-jump';
const { platforms } = STAGES['salgia-jump'].maps[0];

/** 畫面座標的框：不跟鏡頭捲動的東西，縮小的鏡頭以畫面中心為準 */
const onScreen = (b: { left: number; right: number; top: number; bottom: number }, zoom: number) =>
  [b.left, b.right].map((x) => 960 + (x - 960) * zoom).concat([b.top, b.bottom].map((y) => 540 + (y - 540) * zoom)).map(Math.round);

test('跳躍挑戰：鏡頭縮小，多看到的在上面；右上角的提示在畫面上的位置與大小和其他關一樣', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  const normal = onScreen((await state(page)).hints.pause, 1);
  await ready(page, JUMP);
  await until(page, "Object.keys(s.music).join() === 'sunbeam_dash'");
  const s = await state(page);
  expect(s).toMatchObject({ hud: true, doorOpen: false, enemies: [], hero: { mp: 0 } });
  const { zoom, view } = s.camera;
  expect([zoom, view.left, view.right, view.top, view.bottom].map((n) => Math.round(n * 10) / 10)).toEqual([0.6, 0, 3200, -720, 1080]);
  expect(onScreen(s.hints.pause, zoom)).toEqual(normal);
  // A 的 cut-in 蓋滿畫面寬
  await page.keyboard.press('1');
  await until(page, 's.hero.mp === 300');
  await watch(page, 'if (!r.done && s.hero.move === "a_slash" && s.hero.cutin > 0.4) { r.done = true; window.__game.pause(); }');
  await page.keyboard.press('a');
  await untilRec(page, 'r.done');
  await shoot(page, { path: shotPath('jump-cutin') });
});

test('跳躍挑戰：跑到每個平台的邊緣，都看得到下一個平台的邊', async ({ page }) => {
  await ready(page, JUMP);
  // 鏡頭每幀追一次：一幀只跑一個 tick，才和 60 fps 時看到的一樣
  await game(page, 'oneTickPerFrame(true)');
  for (const [i, p] of platforms.slice(0, -1).entries()) {
    // 上一輪的煞車滑行停了才放：滑到平台中間才起跑，鏡頭來不及移到前面
    await until(page, "s.hero.state === 'Idle'");
    await game(page, `placeHero(${p.x + 10}, ${p.top})`);
    await until(page, `s.hero.y === ${p.top} && s.hero.x === ${p.x + 10} && s.hero.state === 'Idle'`);
    // 連按兩下在網頁裡隔幾個 tick 送：窄的平台只跑得了 0.4 秒，等不了 Playwright 一來一回
    await watch(page, `
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }));
      r.t ??= s.tick;
      r.step ??= 0;
      if (s.tick >= r.t + r.step * 3 && r.step < 3) key(['keydown', 'keyup', 'keydown'][r.step++]);
      if (!r.right && s.hero.state === 'Run' && s.hero.x > ${p.x + p.w}) { r.right = s.camera.view.right; r.x = s.hero.x; r.y = s.hero.y; window.__game.pause(); key('keyup'); }
    `);
    await untilRec(page, 'r.right', 20_000);
    await shoot(page, { path: shotPath(`jump-edge-${i}`) });
    const r = await rec(page);
    expect(r.y).toBe(p.top);
    expect(r.right, `第 ${i} 個，主角在 ${r.x}`).toBeGreaterThan(platforms[i + 1].x);
    await resumeGame(page);
  }
});

test('MP 藥水：吃掉就不見，5 秒後長回來；暫停的時候不計時', async ({ page }) => {
  await ready(page, JUMP);
  const all = (await state(page)).items.length;
  expect(all).toBe(14);
  await watch(page, `
    if (s.items.length < ${all}) r.gone ??= s.tick;
    else if (r.gone) r.back ??= s.tick;
  `);
  await game(page, 'placeHero(1500)');
  await untilRec(page, 'r.gone');
  expect((await state(page)).hero.mp).toBeGreaterThanOrEqual(ITEM.mp);
  await game(page, 'placeHero(1900)');
  await pressOnce(page, 'Enter', 's.pauseMenu');
  await page.waitForTimeout(1000);
  await pressOnce(page, 'Enter', '!s.pauseMenu');
  await untilRec(page, 'r.back', 20_000);
  const { gone, back } = await rec(page);
  expect(Math.abs(back - gone - 300)).toBeLessThan(12);
});
