import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { die, game, music, pressOnce, ready, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

/** 網頁裡有幾個視窗 */
const boxes = (page: Page) => page.locator('.pause').count();
const START = { options: ['從這關重新開始', '回到大地圖'], option: '從這關重新開始' };

/** 第一關第 2 張，進入時 HP 640、MP 100；倒下之前 MP 是 300。音樂先播起來：視窗打開之後才載好的話，那時還沒有音樂可以停 */
async function fall(page: Page) {
  await ready(page, '?stage=forest-1');
  await until(page, music('sunbeam_dash'));
  await game(page, 'enter(1, 640, 100)');
  await until(page, 's.map === 1 && s.enemies.length === 5');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await die(page);
}

test('遊戲結束的視窗：關卡與音樂停住，X、Enter、Esc 關不掉；從這關重新開始是同一張的入口、HP 補滿、MP 是進來時的值', async ({ page }) => {
  await fall(page);
  const before = await state(page);
  expect(before).toMatchObject({ paused: true, pauseMenu: null, gameOver: START, hints: { pause: null }, music: { sunbeam_dash: { state: 'paused' } } });
  expect(await boxes(page)).toBe(1);
  await shoot(page, { path: shotPath('game-over') });
  // 標題只有一行：文字的高度不超過標題列，左右也不超出視窗
  expect(await page.evaluate(() => {
    const h1 = document.querySelector('.pause h1')!;
    const range = document.createRange();
    range.selectNodeContents(h1);
    return [range.getClientRects().length, h1.scrollWidth <= h1.clientWidth];
  })).toEqual([1, true]);
  // 選項上下都會繞回；中間按的 X、Enter、Esc 都沒有作用
  for (const [key, option] of [['ArrowDown', 1], ['ArrowDown', 0], ['ArrowUp', 1], ['ArrowUp', 0]] as const) {
    for (const other of ['x', 'Enter', 'Escape']) await page.keyboard.press(other);
    await pressOnce(page, key, `s.gameOver.option === '${START.options[option]}'`);
  }
  const after = await state(page);
  expect(after).toMatchObject({ tick: before.tick, paused: true, pauseMenu: null });
  expect(['open', 'move', 'select', 'close'].map((k) => after.sounds[`pause_${k}`]?.length ?? 0)).toEqual([1, 4, 0, 0]);

  await pressOnce(page, 'z', "s.gameOver === null && !s.paused && s.hero.state === 'Idle' && s.music.sunbeam_dash?.state === 'playing'");
  const again = await state(page);
  expect(again).toMatchObject({ stage: 'forest-1', map: 1, hero: { x: 240, hp: 1000 }, entry: { hp: 1000, mp: 100 } });
  expect(again.enemies).toHaveLength(5);
  expect(again.items).toHaveLength(2);
  expect(await boxes(page)).toBe(0);
  // 照樣可以暫停
  await pressOnce(page, 'Enter', 's.pauseMenu !== null');
});

test('遊戲結束後回到大地圖：進度不變，再進關卡是第 1 張、HP 全滿、MP 0', async ({ page }) => {
  await fall(page);
  await pressOnce(page, 'ArrowDown', "s.gameOver.option === '回到大地圖'");
  await pressOnce(page, 'z', "s.worldMap?.selected === 0 && s.music.berry_trail?.state === 'playing'");
  expect((await state(page)).worldMap.nodes).toEqual(['open', 'locked', 'locked', 'locked', 'locked']);
  expect(await boxes(page)).toBe(0);
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && s.hero.mp === 0 && s.music.sunbeam_dash?.state === 'playing'");
});

test('遊戲結束的視窗在每種視窗大小都置中、整個在遊戲畫面裡', async ({ page }) => {
  await fall(page);
  for (const [width, height] of [[1280, 720], [1920, 1080], [1000, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => Math.abs(document.querySelector('canvas')!.getBoundingClientRect().width - w) < 2, Math.min(width, (height * 16) / 9));
    await shoot(page);
    const [box, stage] = await Promise.all(['.pause article', 'canvas'].map(async (s) => (await page.locator(s).boundingBox())!));
    const gap = { left: box.x - stage.x, right: stage.x + stage.width - box.x - box.width, top: box.y - stage.y, bottom: stage.y + stage.height - box.y - box.height };
    expect(gap.left).toBeGreaterThan(0);
    expect(gap.top).toBeGreaterThan(0);
    expect(Math.abs(gap.left - gap.right)).toBeLessThan(2);
    expect(Math.abs(gap.top - gap.bottom)).toBeLessThan(2);
  }
});
