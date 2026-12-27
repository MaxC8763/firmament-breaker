import { expect, test, type Page } from '@playwright/test';
import { DOOR } from '../src/data/maps';
import { shotPath } from './env';
import { doubleTap, pressOnce, ready, rec, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const TOWN = '?stage=salgia';
/** 把主角放到 x，站好 */
async function stand(page: Page, x: number) {
  await game(page, `placeHero(${x})`);
  await until(page, `s.hero.x === ${x} && s.hero.state === 'Idle'`);
}

test('薩爾吉亞：走、跑、跳、出招都照常，沒有 HP、MP 條；有自己的音樂', async ({ page }) => {
  await ready(page, TOWN);
  await until(page, "Object.keys(s.music).join() === 'rabbit_revel' && s.music.rabbit_revel.state === 'playing'");
  const s = await state(page);
  expect(s).toMatchObject({ stage: 'salgia', hud: false, enemies: [], items: [], bounds: { left: 24, right: 3816 } });
  expect(s.hints.pause).not.toBeNull();
  await page.keyboard.down('ArrowRight');
  await until(page, "s.hero.state === 'Walk' && s.hero.x > 260");
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle'");
  await doubleTap(page, 'ArrowRight');
  await watch(page, 'r.top = Math.min(r.top ?? 900, s.hero.y)');
  await page.keyboard.press('z');
  await untilRec(page, 'r.top < 860');
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle'");
  await watch(page, 'if (s.hero.move) r.move = s.hero.move');
  await page.keyboard.press('x');
  await untilRec(page, 'r.move');
  expect((await rec(page)).move).toBe('x1');
});

test('薩爾吉亞的門一直開著，按 ↑ 直接回大地圖，不出現關卡完成', async ({ page }) => {
  await ready(page, TOWN);
  await stand(page, DOOR.x);
  expect((await state(page)).doorOpen).toBe(true);
  await watch(page, 'if (s.complete) r.complete = true');
  await pressOnce(page, 'ArrowUp', 's.worldMap');
  expect(await rec(page)).toEqual({});
  await until(page, "s.music.berry_trail?.state === 'playing'");
});

test('薩爾吉亞的暫停畫面有地區簡介', async ({ page }) => {
  await ready(page, TOWN);
  await pressOnce(page, 'Enter', "s.pauseMenu?.tabs.join() === '操作說明,地區簡介'");
  await pressOnce(page, 'ArrowRight', "s.pauseMenu.text.includes('市集廣場')");
  await shoot(page, { path: shotPath('town-pause') });
});
