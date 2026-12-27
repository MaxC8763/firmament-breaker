import { expect, test } from '@playwright/test';
import { shotPath } from './env';

test('遊戲開機先到標題，沒有 console error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await page.waitForFunction(() => document.body.dataset.game === 'ready');
  const state = await page.evaluate(() => (window as any).__game.getState());
  expect(state.title).toEqual({ leaving: false });
  expect(errors).toEqual([]);
});

test('直接進關卡到就緒、主角 idle 站在地平線上、沒有 console error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/?stage=forest-1');
  await page.waitForFunction(() => document.body.dataset.game === 'ready');
  const state = await page.evaluate(() => (window as any).__game.getState());

  expect(state.hero.anim).toBe('hero/idle');
  expect(Math.abs(state.hero.bottom - state.groundY)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: shotPath('boot') });
  expect(errors).toEqual([]);
});

test('載入的時候看得到進度，載完就收起來', async ({ page }) => {
  // 扣住一個檔案，畫面停在載入中
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/atlas.png', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  const loading = page.locator('#loading');
  await expect(loading).toHaveText(/^載入中… [1-9]\d?%$/, { timeout: 60_000 });
  await page.screenshot({ path: shotPath('loading') });
  release();
  await page.waitForFunction(() => document.body.dataset.game === 'ready');
  await expect(loading).toHaveCount(0);
});

test('有檔案載入失敗：寫出來請玩家重新整理，不會停在空白畫面', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/atlas.png', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#loading')).toHaveText('載入失敗，請重新整理網頁', { timeout: 60_000 });
  expect(await page.evaluate(() => document.body.dataset.game)).toBeUndefined();
  expect(errors).toEqual([]);
});
