import { expect, test } from '@playwright/test';
import { MUSIC } from '../src/data/tuning';
import { hold, pressOnce, ready, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

/** 只有這一首在播 */
const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;

test('音樂在背後全部下載好：走過四個地區都不用再下載，記憶體裡最多 3 首', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    const song = /\/music\/(\w+)\.mp3$/.exec(r.url());
    if (song) asked.push(song[1]);
  });
  // 每一關都打過：進關卡沒有對話
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2","forest-3","salgia","mine-1"]'));
  const release = await hold(page, '**/atlas.png');
  await ready(page, '');
  // 圖還沒載完：只先備好接下來會用到的
  await until(page, `s.title && ${music('gemlight')} && s.songs.includes('berry_trail')`);
  expect(asked).toEqual(['gemlight', 'berry_trail']);
  release();
  await expect.poll(() => asked.length, { timeout: 60_000 }).toBe(MUSIC.length);
  await page.keyboard.press('z');
  await until(page, `s.worldMap?.selected === 4 && ${music('berry_trail')}`);

  // 大地圖的第幾個、關卡的音樂、頭目的音樂（城鎮沒有頭目）
  const visits: [number, ...string[]][] = [[4, 'silken_fumes', 'hundred_legs'], [3, 'rabbit_revel'], [2, 'obsidian_pulse', 'distorted_life'], [0, 'sunbeam_dash', 'horn_rush']];
  for (const [node, ...songs] of visits) {
    for (let at = 3; at >= node; at--) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
    await page.keyboard.press('z');
    await until(page, `s.stage && ${music(songs[0])} && s.songs.includes('${songs.at(-1)}')`);
    expect((await state(page)).songs.length).toBeLessThanOrEqual(3);
    await pressOnce(page, 'Escape', 's.paused');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('z');
    await until(page, `s.worldMap?.selected === 4 && ${music('berry_trail')}`);
  }
  expect([...asked].sort()).toEqual([...MUSIC].sort());
});

test('音樂在暫停中才載好：解除暫停才開始播', async ({ page }) => {
  const release = await hold(page, '**/sunbeam_dash.mp3');
  await ready(page, '?stage=forest-1');
  await pressOnce(page, 'Escape', 's.paused');
  expect((await state(page)).music).toEqual({});
  release();
  await until(page, "s.songs.includes('sunbeam_dash')");
  expect((await state(page)).music.sunbeam_dash.state).toBe('paused');
  await pressOnce(page, 'Escape', `!s.paused && ${music('sunbeam_dash')}`);
});

test('關卡的音樂比頭目戰晚載好：不會蓋掉頭目的音樂', async ({ page }) => {
  const stage = await hold(page, '**/sunbeam_dash.mp3');
  const boss = await hold(page, '**/horn_rush.mp3');
  await ready(page, '?stage=forest-1&map=3');
  await page.evaluate(() => (window as any).__game.placeHero(2500));
  await until(page, "s.fight.state === 'on'");
  stage();
  await until(page, "s.songs.includes('sunbeam_dash')");
  expect((await state(page)).music).toEqual({});
  boss();
  await until(page, music('horn_rush'));
});

test('音樂載不到：照樣能玩，換地圖時再試一次', async ({ page }) => {
  let online = false;
  await page.route('**/sunbeam_dash.mp3', (route) => (online ? route.continue() : route.abort()));
  await ready(page, '?stage=forest-1');
  await until(page, 's.tick > 60');
  expect((await state(page)).music).toEqual({});
  await expect(page.locator('#loading')).toHaveCount(0);
  online = true;
  await page.evaluate(() => (window as any).__game.enter(1));
  await until(page, `s.map === 1 && ${music('sunbeam_dash')}`);
});
