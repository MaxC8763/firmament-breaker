import { expect, test, type Page } from '@playwright/test';
import { DIALOGUE } from '../src/data/dialogue';
import { shotPath } from './env';
import { pressOnce, ready, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
/** 從大地圖進目前選到的那一關 */
async function enter(page: Page, stage: string, done: string[] = []) {
  await ready(page, '');
  if (done.length) {
    await page.evaluate((v) => localStorage.setItem('firmament-breaker:cleared', v), JSON.stringify(done));
    await ready(page, '');
  }
  await page.keyboard.press('z');
  await until(page, `s.stage === '${stage}'`);
}
/** 一句一句看完：文字與表情照資料的順序。each＝每一句做的事 */
async function read(page: Page, id: keyof typeof DIALOGUE, each = async (_face: string) => {}) {
  for (const { text, face } of DIALOGUE[id]) {
    await until(page, `s.dialogue?.text === '${text}' && s.dialogue.face === '${face}'`);
    await each(face);
    await page.keyboard.press('z');
  }
  await until(page, 's.dialogue === null');
}

test('進第一關先對話：關卡停住、音樂照播；Z 一句一句看完，最後那一下不會變成跳躍', async ({ page }) => {
  await enter(page, 'forest-1');
  await until(page, "s.dialogue !== null && s.music.sunbeam_dash?.state === 'playing'");
  const { tick, music } = await state(page);
  await until(page, `s.music.sunbeam_dash.seek > ${music.sunbeam_dash.seek + 0.5}`);
  expect((await state(page)).tick).toBe(tick);
  await read(page, 'forest1');
  await until(page, `s.tick > ${tick + 20}`);
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', y: 900 } });
});

test('Esc 跳過整段：不會打開暫停選單，之後能正常操作；同一次開遊戲不重播', async ({ page }) => {
  await enter(page, 'forest-1');
  await until(page, 's.dialogue !== null');
  // 對話中按的方向鍵與跳躍都不算
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await until(page, 's.dialogue === null && s.tick > 10');
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', move: null } });
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.x > 300');
  await page.keyboard.up('ArrowRight');
  // 死亡重來
  await game(page, 'setHp(1)');
  await game(page, 'placeHero(window.__game.getState().enemies[0].x)');
  await until(page, "s.hero.hp === 1000 && s.hero.x === 240 && s.tick > 5");
  expect((await state(page)).dialogue).toBeNull();
  // 從關卡開頭重來
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('z');
  await until(page, '!s.paused && s.tick > 5');
  expect((await state(page)).dialogue).toBeNull();
});

test('從網址進關卡、打過的關都不播', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await until(page, 's.tick > 10');
  expect((await state(page)).dialogue).toBeNull();
  await enter(page, 'forest-2', ['forest-1']);
  await page.keyboard.press('Escape');
  await ready(page, '');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 0');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.tick > 10");
  expect((await state(page)).dialogue).toBeNull();
});
