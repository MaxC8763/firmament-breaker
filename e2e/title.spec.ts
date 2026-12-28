import { expect, test, type Page } from '@playwright/test';
import { DIALOGUE, OPENING } from '../src/data/dialogue';
import { shotPath } from './env';
import { ready, rec, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

/** 只有這一首在播 */
const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;
/** 從標題開始；cleared＝打過的關 */
async function open(page: Page, cleared: string[] = []) {
  await page.addInitScript((v) => localStorage.setItem('firmament-breaker:cleared', v), JSON.stringify(cleared));
  // 記下播過幾次短音效：音樂都比 1 秒長
  await page.addInitScript(() => {
    const { start } = AudioBufferSourceNode.prototype;
    (window as any).__blips = 0;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && this.buffer.duration > 0.1 && this.buffer.duration < 1) (window as any).__blips++;
      return start.apply(this, args);
    };
  });
  await ready(page, '');
}
const blips = (page: Page) => page.evaluate(() => (window as any).__blips);

test('標題：播標題的音樂；瀏覽器與系統用的鍵沒有作用，其他任何鍵都能開始，到大地圖只剩大地圖的音樂', async ({ page }) => {
  await open(page, ['forest-1']);
  await until(page, `s.title && ${music('gemlight')}`);
  await shoot(page, { path: shotPath('title') });
  for (const key of ['Control', 'Alt', 'F2', 'Control+c']) await page.keyboard.press(key);
  // 音樂再往前播一段，確定這些鍵都處理過了
  const { seek } = (await state(page)).music.gemlight;
  await until(page, `s.music.gemlight?.seek > ${seek + 0.3}`);
  expect((await state(page)).title).toEqual({ leaving: false });
  expect(await blips(page)).toBe(0);
  await page.keyboard.press('q');
  await until(page, `s.worldMap?.selected === 1 && ${music('berry_trail')}`);
});

test('標題按鍵有音效；連按兩下只響一次，也不會跟著進關卡', async ({ page }) => {
  await open(page, ['forest-1']);
  for (let i = 0; i < 2; i++) await page.keyboard.press('z');
  await until(page, `s.worldMap && ${music('berry_trail')}`);
  const { seek } = (await state(page)).music.berry_trail;
  await until(page, `s.music.berry_trail?.seek > ${seek + 0.3}`);
  expect((await state(page)).worldMap.selected).toBe(1);
  expect(await blips(page)).toBe(1);
});

test('標題按 Esc 開始：開場照樣從第一句播，不會被跳過', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
  await until(page, `s.opening?.image === '${OPENING[0].image}' && s.dialogue && !s.opening.fading`);
  expect((await state(page)).dialogue).toMatchObject({ text: OPENING[0].lines[0].text, portrait: null });
});

/** 開場一句一句看：文字、配的圖照資料的順序。each＝每一句做的事 */
async function readOpening(page: Page, each = async (_image: string, _n: number) => {}) {
  for (const { image, lines } of OPENING)
    for (const [n, { text }] of lines.entries()) {
      await until(page, `s.opening?.image === '${image}' && s.dialogue?.text === '${text}'`);
      await each(image, n);
      await page.keyboard.press('z');
    }
}
/** 在第一關第 1 張，第一關的對話停在第一句 */
const forest = `s.stage === 'forest-1' && s.map === 0 && s.dialogue?.text === '${DIALOGUE.forest1[0].text}' && ${music('sunbeam_dash')}`;

test('全新開始：標題之後播開場，音樂不斷；看完直接進第一關，從第一句對話開始', async ({ page }) => {
  await open(page);
  // 連按兩下也不會跳掉開場的第一句
  for (let i = 0; i < 2; i++) await page.keyboard.press('z');
  await readOpening(page, async (image, n) => {
    expect(Object.keys((await state(page)).music)).toEqual(['gemlight']);
    if (n !== 1) return;
    await until(page, '!s.opening.fading');
    await shoot(page, { path: shotPath(image.replace('_', '-')) });
  });
  await until(page, forest);
  // 對話還在，關卡沒有開始跑
  const { tick } = await state(page);
  await until(page, 's.music.sunbeam_dash.seek > 1');
  expect(await state(page)).toMatchObject({ tick, paused: false, dialogue: { text: DIALOGUE.forest1[0].text } });
});

for (const [n, { image }] of OPENING.entries())
  test(`開場第 ${n + 1} 張圖按 Esc：直接進第一關，不會打開暫停選單`, async ({ page }) => {
    await open(page);
    await page.keyboard.press('z');
    await until(page, 's.opening && s.dialogue');
    if (n > 0) for (const { text } of OPENING[0].lines) {
      await until(page, `s.dialogue?.text === '${text}'`);
      await page.keyboard.press('z');
    }
    await until(page, `s.opening?.image === '${image}' && s.dialogue`);
    // 淡出中再按一次也沒有作用
    for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
    await until(page, forest);
    expect((await state(page)).paused).toBe(false);
  });

test('按住 Z 不放：開場停在第一句', async ({ page }) => {
  await open(page);
  await page.keyboard.down('z');
  await until(page, 's.opening && s.dialogue');
  // 按著的鍵會一直重複送出
  for (let i = 0; i < 5; i++) await page.keyboard.down('z');
  const { seek } = (await state(page)).music.gemlight;
  await until(page, `s.music.gemlight.seek > ${seek + 0.3}`);
  expect((await state(page)).dialogue.text).toBe(OPENING[0].lines[0].text);
});

test('流星雨的鏡頭從圖的最上面移到最下面，途中不露出圖的邊緣', async ({ page }) => {
  await open(page);
  await watch(page, `
    if (!s.opening) return;
    const { top, bottom } = s.opening;
    r.first ??= top;
    r.top = Math.max(r.top ?? -Infinity, top);
    r.bottom = Math.min(r.bottom ?? Infinity, bottom);
  `);
  await page.keyboard.press('z');
  await untilRec(page, 'r.bottom < 1080.5');
  const { first, top, bottom } = await rec(page);
  expect(first).toBeGreaterThan(-60);
  expect(top).toBeLessThanOrEqual(0.001);
  expect(bottom).toBeGreaterThanOrEqual(1079.999);
  await shoot(page, { path: shotPath('opening-town') });
  // 停住之後照樣一句一句說完
  await readOpening(page);
  await until(page, forest);
});
