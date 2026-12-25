import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { ready, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

/** 只有這一首在播 */
const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;
/** 從標題開始；cleared＝打過的關 */
async function open(page: Page, cleared: string[] = []) {
  await page.addInitScript((v) => localStorage.setItem('firmament-breaker:cleared', v), JSON.stringify(cleared));
  await ready(page, '');
}

test('標題：播標題的音樂，其他鍵沒有作用；按 Enter 到大地圖，只剩大地圖的音樂', async ({ page }) => {
  await open(page, ['forest-1']);
  await until(page, `s.title && ${music('gemlight')}`);
  await shoot(page, { path: shotPath('title') });
  for (const key of ['x', 'Escape', 'Space', 'ArrowRight']) await page.keyboard.press(key);
  // 音樂再往前播一段，確定這些鍵都處理過了
  const { seek } = (await state(page)).music.gemlight;
  await until(page, `s.music.gemlight?.seek > ${seek + 0.3}`);
  expect((await state(page)).title).toEqual({ leaving: false });
  await page.keyboard.press('Enter');
  await until(page, `s.worldMap?.selected === 1 && ${music('berry_trail')}`);
});

test('標題按 Z 到大地圖；連按兩下不會跟著進關卡', async ({ page }) => {
  await open(page, ['forest-1']);
  for (let i = 0; i < 2; i++) await page.keyboard.press('z');
  await until(page, `s.worldMap && ${music('berry_trail')}`);
  const { seek } = (await state(page)).music.berry_trail;
  await until(page, `s.music.berry_trail?.seek > ${seek + 0.3}`);
  expect((await state(page)).worldMap.selected).toBe(1);
});
