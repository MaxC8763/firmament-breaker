import { expect, test } from '@playwright/test';
import { hold, pressOnce, ready, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const PROGRESS = /^載入中… \d+%$/;

test('還沒載完就跳過開場：蓋上「載入中」，載完自動進第一關', async ({ page }) => {
  const release = await hold(page, '**/atlas.png');
  await ready(page, '');
  await page.keyboard.press('z');
  await until(page, 's.opening && s.dialogue');
  await page.keyboard.press('Escape');
  const loading = page.locator('#loading');
  await expect(loading).toHaveText(PROGRESS, { timeout: 60_000 });
  release();
  await until(page, "s.stage === 'forest-1' && s.map === 0 && s.dialogue");
  await expect(loading).toHaveCount(0);
});

test('還沒載完就在大地圖選關：蓋上「載入中」，亂按沒有反應，載完進選的那一關', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2"]'));
  const release = await hold(page, '**/foes.png');
  await ready(page, '');
  await page.keyboard.press('z');
  await until(page, 's.worldMap?.selected === 2');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 1');
  await page.keyboard.press('z');
  const loading = page.locator('#loading');
  await expect(loading).toHaveText(PROGRESS, { timeout: 60_000 });
  const before = await state(page);
  for (const key of ['ArrowRight', 'z', 'c', 'Enter', 'Escape', 'ArrowRight']) await page.keyboard.press(key);
  const { worldMap, credits } = await state(page);
  expect({ worldMap, credits }).toEqual({ worldMap: before.worldMap, credits: null });
  release();
  await until(page, "s.stage === 'forest-2' && !s.paused");
  await expect(loading).toHaveCount(0);
});

test('標題出來之後才有檔案載入失敗：照樣寫出來請玩家重新整理', async ({ page }) => {
  await page.route('**/void.png', (route) => route.abort());
  await ready(page, '');
  await expect(page.locator('#loading')).toHaveText('載入失敗，請重新整理網頁', { timeout: 60_000 });
});
