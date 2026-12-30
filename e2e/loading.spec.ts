import { expect, test, type Page } from '@playwright/test';
import { OPENING } from '../src/data/dialogue';
import { FIRST_FILES } from '../src/data/tuning';
import { hold, loadingAnims, pressOnce, ready, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const PROGRESS = /^載入中… \d+%$/;
/** 先載的與載入畫面的圖以外，圖、音效與音樂全部扣住；allow＝另外放行的 */
const holdRest = (page: Page, ...allow: string[]) =>
  hold(page, ({ pathname, searchParams }) => {
    const key = /(\w+)\.(png|webp|mp3|ogg|wav|json)$/.exec(pathname)?.[1];
    // 開發伺服器把圖的網址也當成程式送一次（帶著 import），那些照常
    return !!key && !searchParams.has('import') && ![...FIRST_FILES, 'loading', ...allow].includes(key);
  });

test('載完的瞬間驚醒，演完、換好畫面才收起來；載完前要進關卡，又睡著等，載完再醒一次', async ({ page }) => {
  // 載入畫面的每一次變化：打盹、醒著時的字，收起來的那一刻是哪個畫面
  await page.addInitScript(() => {
    const log: [string, number][] = ((window as any).__loading = []);
    new MutationObserver(() => {
      const el = document.querySelector('#loading');
      const s = (window as any).__game?.getState();
      const now = el ? (el.className ? el.textContent! : '打盹') : s?.title ? '標題' : (s?.stage ?? '空的畫面');
      if ((el || log.length) && now !== log.at(-1)?.[0]) log.push([now, performance.now()]);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  const release = await hold(page, '**/atlas.png');
  await ready(page, '');
  await page.keyboard.press('z');
  await until(page, 's.opening && s.dialogue');
  await page.keyboard.press('Escape');
  await expect(page.locator('#loading')).toHaveText(PROGRESS, { timeout: 60_000 });
  expect(await loadingAnims(page)).toEqual(['doze', 'zzz']);
  release();
  await until(page, "s.stage === 'forest-1' && s.map === 0 && s.dialogue");
  const log: [string, number][] = await page.evaluate(() => (window as any).__loading);
  expect(log.map(([what]) => what)).toEqual(['打盹', '載入中… 100%', '標題', '打盹', '載入中… 100%', 'forest-1']);
  // 驚醒演 0.6 秒
  for (const i of [2, 5]) expect(log[i][1] - log[i - 1][1]).toBeGreaterThan(500);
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
  // 等的時候先備好那一關的音樂
  await until(page, "s.songs.includes('sunbeam_dash')");
  release();
  await until(page, "s.stage === 'forest-2' && !s.paused");
  await expect(loading).toHaveCount(0);
});

test('標題出來之後才有檔案載入失敗：照樣寫出來請玩家重新整理', async ({ page }) => {
  await page.route('**/void.png', (route) => route.abort());
  await ready(page, '');
  await expect(page.locator('#loading')).toHaveText('載入失敗，請重新整理網頁', { timeout: 60_000 });
});

test('載完之後建立場景時出錯：寫出來請玩家重新整理，console 照樣看得到錯誤', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/manifest.json', (route) => route.fulfill({ json: {} }));
  // 不用 ready：它關掉算繪，關著的時候出錯不會寫提示
  await page.goto('/');
  await expect(page.locator('#loading')).toHaveText('遊戲出錯了，請重新整理網頁', { timeout: 60_000 });
  expect(errors).toHaveLength(1);
});

test('背後還在載的時候遊戲出錯：提示不會被載入的進度蓋掉', async ({ page }) => {
  const release = await holdRest(page);
  await page.goto('/');
  await page.waitForFunction(() => document.body.dataset.game === 'ready', null, { timeout: 60_000 });
  await page.evaluate(() => {
    WebGLRenderingContext.prototype.drawElements = () => {
      throw new Error('畫不出來');
    };
  });
  const loading = page.locator('#loading');
  await expect(loading).toHaveText('遊戲出錯了，請重新整理網頁');
  const arrived = page.waitForEvent('requestfinished', (r) => /\.(png|webp)$/.test(r.url()));
  release();
  await arrived;
  // 等網頁處理完這個檔，進度才會更新
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  await expect(loading).toHaveText('遊戲出錯了，請重新整理網頁');
});

/** 記下網頁裡的錯誤：缺了音效會丟錯誤，缺了圖不會 */
const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const missing = async (page: Page) => (await state(page)).missing;

test('先載的檔夠標題與開場用：其餘的都還沒載好，每一句都沒有缺圖；說完等著載入', async ({ page }) => {
  const errors = errorsOf(page);
  await holdRest(page, 'gemlight');
  await ready(page, '');
  expect(await missing(page)).toBe(0);
  await page.keyboard.press('z');
  for (const { image, lines } of OPENING)
    for (const { text } of lines) {
      await until(page, `s.opening?.image === '${image}' && s.dialogue?.text === '${text}'`);
      expect(await missing(page), text).toBe(0);
      await page.keyboard.press('z');
    }
  await expect(page.locator('#loading')).toHaveText(PROGRESS, { timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('先載的檔夠大地圖與 Credits 用：其餘的都還沒載好，沒有缺圖', async ({ page }) => {
  const errors = errorsOf(page);
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1"]'));
  await holdRest(page, 'gemlight', 'berry_trail');
  await ready(page, '');
  await page.keyboard.press('z');
  await until(page, "s.worldMap && s.music.berry_trail?.state === 'playing'");
  expect(await missing(page)).toBe(0);
  await pressOnce(page, 'c', 's.credits');
  expect(await missing(page)).toBe(0);
  expect(errors).toEqual([]);
});
