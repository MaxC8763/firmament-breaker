import { expect, test, type Page } from '@playwright/test';
import { DASH, SUPER_A, SUPER_D, SUPER_S } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const menu = async (page: Page) => (await state(page)).pauseMenu;
/** 網頁裡有幾個暫停視窗 */
const boxes = (page: Page) => page.locator('.pause').count();
const START = { tab: '操作說明', option: '繼續遊戲' };

test('Enter、Esc 打開暫停畫面，Enter、X、Esc 解除；關卡與音樂停住，之後接著播；每次打開都從頭', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await until(page, "s.tick > 5 && s.music.sunbeam_dash?.state === 'playing'");
  expect(await menu(page)).toBeNull();
  for (const [open, close] of [['Enter', 'Enter'], ['Enter', 'x'], ['Escape', 'Escape']]) {
    await pressOnce(page, open, "s.paused && s.music.sunbeam_dash.state === 'paused'");
    const { tick, pauseMenu } = await state(page);
    expect(pauseMenu).toMatchObject(START);
    await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
    expect((await state(page)).tick).toBe(tick);
    await pressOnce(page, close, `!s.paused && s.tick > ${tick} && s.music.sunbeam_dash.state === 'playing'`);
    expect(await menu(page)).toBeNull();
    expect(await boxes(page)).toBe(0);
  }
});

test('操作說明：列出每個操作，MP 消耗和遊戲裡的一樣', async ({ page }) => {
  await ready(page);
  await pressOnce(page, 'Enter', 's.paused');
  const { text } = await menu(page);
  for (const name of ['移動', '跑步', '跳躍', '二段跳', '穿越平台', '普通攻擊']) expect(text).toContain(name);
  for (const [name, { cost }] of [['裂空刃', DASH], ['爆破疾風斬', SUPER_A], ['御劍術', SUPER_S], ['旋風刀', SUPER_D]] as const)
    expect(text.split(name)[1]).toMatch(new RegExp(`^[^M]*消耗 ${cost} MP`));
  await shoot(page, { path: shotPath('pause-controls') });
});

for (const key of ['x', 'z', 'Enter'])
  test(`按 ${key} 解除暫停：那一下不會變成出招、跳躍，也不會又暫停`, async ({ page }) => {
    await ready(page);
    await pressOnce(page, 'Enter', 's.paused');
    const { tick } = await state(page);
    await watch(page, `if (s.tick > ${tick}) (r.seen ??= []).push([s.hero.state, s.hero.move, s.paused].join()); r.tick = s.tick;`);
    // 按著不放，重複送出的也不算
    for (let i = 0; i < 5; i++) await page.keyboard.down(key);
    await untilRec(page, `r.tick > ${tick + 30}`);
    await page.keyboard.up(key);
    expect([...new Set((await rec(page)).seen)]).toEqual(['Idle,,false']);
  });

test('回到大地圖：再進同一關是第 1 張、HP 全滿、MP 0', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await game(page, 'enter(1, 400, 250)');
  await until(page, 's.map === 1');
  await pressOnce(page, 'Enter', 's.paused');
  // 選項上下都會繞回
  await pressOnce(page, 'ArrowUp', "s.pauseMenu.option === '回到大地圖'");
  await pressOnce(page, 'ArrowUp', "s.pauseMenu.option === '繼續遊戲'");
  await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
  await pressOnce(page, 'z', 's.worldMap?.selected === 0');
  expect(await boxes(page)).toBe(0);
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && s.hero.mp === 0");
});
