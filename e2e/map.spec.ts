import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { pressOnce, ready, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const saved = (page: Page) => page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'));
const nodes = (list: string) => `s.worldMap?.nodes.join() === '${list}'`;
/** 只有這一首在播 */
const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;

test('大地圖：全新開始只有第一關能進，鎖著的按 Z 沒有作用；按 Z 進第一關', async ({ page }) => {
  await ready(page, '');
  expect((await state(page)).worldMap).toEqual({ nodes: ['open', 'locked', 'locked'], selected: 0, label: '邂逅之森 第一關　　Z 進入' });
  await until(page, music('berry_trail'));
  await shoot(page, { path: shotPath('map-new') });
  // 已經在最左邊
  await page.keyboard.press('ArrowLeft');
  for (const at of [1, 2, 2]) {
    await pressOnce(page, 'ArrowRight', `s.worldMap.selected === ${at}`);
    expect((await state(page)).worldMap.label).toBe('還沒解鎖');
    await page.keyboard.press('z');
  }
  for (const at of [1, 0]) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
  await page.keyboard.press('z');
  await until(page, `s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && ${music('sunbeam_dash')}`);
});

test('大地圖：打過的有標記，游標停在最新解鎖的關；重新整理後還在', async ({ page }) => {
  await ready(page, '');
  await page.evaluate(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1", "moon-1"]'));
  for (let i = 0; i < 2; i++) {
    await ready(page, '');
    expect((await state(page)).worldMap).toEqual({ nodes: ['cleared', 'open', 'locked'], selected: 1, label: '邂逅之森 第二關　　Z 進入' });
  }
  await shoot(page, { path: shotPath('map-cleared') });
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-2' && s.map === 0");
});
