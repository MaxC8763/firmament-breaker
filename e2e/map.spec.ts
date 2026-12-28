import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { creditLines, parseCsv } from '../src/data/credits';
import { DIALOGUE } from '../src/data/dialogue';
import { shotPath } from './env';
import { pressOnce, ready, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'));
const nodes = (list: string) => `s.worldMap?.nodes.join() === '${list}'`;
/** 只有這一首在播 */
const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;

test('大地圖：全新開始只有第一關能進，鎖著的按 Z 沒有作用；按 Z 進第一關', async ({ page }) => {
  await ready(page, '?stage=map');
  expect((await state(page)).worldMap).toEqual({ nodes: ['open', 'locked', 'locked', 'locked', 'locked'], selected: 0, label: '邂逅之森 第一關　　Z 進入' });
  await until(page, music('berry_trail'));
  await shoot(page, { path: shotPath('map-new') });
  // 已經在最左邊
  await page.keyboard.press('ArrowLeft');
  for (const at of [1, 2, 3, 4, 4]) {
    await pressOnce(page, 'ArrowRight', `s.worldMap.selected === ${at}`);
    expect((await state(page)).worldMap.label).toBe('還沒解鎖');
    await page.keyboard.press('z');
  }
  for (const at of [3, 2, 1, 0]) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
  await page.keyboard.press('z');
  await until(page, `s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && ${music('sunbeam_dash')}`);
});

test('大地圖：打過的有標記，游標停在最新解鎖的關；重新整理後還在', async ({ page }) => {
  await ready(page, '?stage=map');
  await page.evaluate(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1", "moon-1"]'));
  for (let i = 0; i < 2; i++) {
    await ready(page, '?stage=map');
    expect((await state(page)).worldMap).toEqual({ nodes: ['cleared', 'open', 'locked', 'locked', 'locked'], selected: 1, label: '邂逅之森 第二關　　Z 進入' });
  }
  await shoot(page, { path: shotPath('map-cleared') });
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-2' && s.map === 0");
});

test('大地圖：打過前兩關，第三關進得去', async ({ page }) => {
  await ready(page, '?stage=map');
  await page.evaluate(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2"]'));
  await ready(page, '?stage=map');
  expect((await state(page)).worldMap).toEqual({ nodes: ['cleared', 'cleared', 'open', 'locked', 'locked'], selected: 2, label: '邂逅之森 第三關　　Z 進入' });
  await page.keyboard.press('z');
  await until(page, `s.stage === 'forest-3' && s.map === 0 && ${music('obsidian_pulse')}`);
});

test('大地圖：打完三關的存檔，薩爾吉亞進得去', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2","forest-3"]'));
  await ready(page, '?stage=map');
  expect((await state(page)).worldMap).toEqual({ nodes: ['cleared', 'cleared', 'cleared', 'open', 'locked'], selected: 3, label: '薩爾吉亞　　Z 進入' });
  await shoot(page, { path: shotPath('map-town') });
  await page.keyboard.press('z');
  await until(page, `s.stage === 'salgia' && ${music('rabbit_revel')}`);
});

test('大地圖：到過薩爾吉亞的舊存檔，蠱毒礦山進得去；走完最後一張就過關、存檔', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', localStorage.getItem('firmament-breaker:cleared') ?? '["forest-1","forest-2","forest-3","salgia"]'));
  await ready(page, '?stage=map');
  expect((await state(page)).worldMap).toEqual({ nodes: ['cleared', 'cleared', 'cleared', 'cleared', 'open'], selected: 4, label: '蠱毒礦山 第一關　　Z 進入' });
  await shoot(page, { path: shotPath('map-mine') });
  await page.keyboard.press('z');
  // 第一次進來：小悠先說話
  for (const { text } of DIALOGUE.mine1) {
    await until(page, `s.dialogue?.text === ${JSON.stringify(text)} && ${music('silken_fumes')}`);
    await shoot(page, { path: shotPath('mine-talk') });
    await page.keyboard.press('z');
  }
  await until(page, "s.dialogue === null && s.stage === 'mine-1' && s.map === 0 && s.hero.state === 'Idle'");
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowRight');
  await shoot(page, { path: shotPath('mine-pause') });
  await pressOnce(page, 'Escape', '!s.paused');
  await game(page, 'enter(2)');
  await until(page, "s.map === 2 && s.hero.state === 'Idle'");
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, 'placeHero(5600, 2040)');
  await until(page, "s.hero.x === 5600 && s.hero.state === 'Idle'");
  // 門通到巨蛛的巢穴
  await page.keyboard.press('ArrowUp');
  await until(page, "s.map === 3 && s.fight.state === 'waiting' && s.hero.state === 'Idle'");
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, 'placeHero(2700, 1980)');
  await until(page, "s.hero.x === 2700 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
  for (const { text } of DIALOGUE.mine1End) {
    await until(page, `s.dialogue?.text === ${JSON.stringify(text)}`);
    await shoot(page, { path: shotPath('mine-end-talk') });
    await page.keyboard.press('z');
  }
  await until(page, 's.complete');
  expect(await saved(page)).toBe('["forest-1","forest-2","forest-3","salgia","mine-1"]');
});

/** 從大地圖進第一關，跳過開頭的對話 */
async function enterForest(page: Page) {
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.dialogue !== null");
  await pressOnce(page, 'Escape', "s.dialogue === null && s.hero.state === 'Idle' && s.tick > 0");
}

/** 直接到這一關的最後一張，清光、進門 */
async function finish(page: Page, stage: string) {
  await game(page, 'enter(2)');
  await until(page, `s.stage === '${stage}' && s.map === 2 && s.hero.state === 'Idle'`);
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, 'placeHero(3680)');
  await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
  await until(page, 's.complete');
}

test('打完第一關：過關的當下存檔，按 Z 回大地圖，第二關亮起來、游標停在那裡；重新整理後還在', async ({ page }) => {
  await ready(page, '?stage=map');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1'");
  await finish(page, 'forest-1');
  expect(await saved(page)).toBe('["forest-1"]');
  await shoot(page, { path: shotPath('stage-complete') });
  // 關卡完成畫面不能暫停
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('z');
  await until(page, `${nodes('cleared,open,locked,locked,locked')} && s.worldMap.selected === 1 && ${music('berry_trail')}`);
  await ready(page, '?stage=map');
  await until(page, `${nodes('cleared,open,locked,locked,locked')} && s.worldMap.selected === 1`);
});

test('暫停畫面的「回到大地圖」：不記進度，只剩大地圖的音樂；再進關卡，音樂與風聲正常', async ({ page }) => {
  await ready(page, '?stage=map');
  await enterForest(page);
  // 風聲還在吹的時候離開
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.press('d');
  await until(page, "s.wind === 'playing'");
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('z');
  await until(page, `${nodes('open,locked,locked,locked,locked')} && ${music('berry_trail')}`);
  expect(await saved(page)).toBeNull();
  await page.keyboard.press('z');
  await until(page, `s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && s.hero.mp === 0 && s.wind === null && ${music('sunbeam_dash')}`);
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.press('d');
  await until(page, "s.wind === 'playing'");
});

test('從網址或選關清單打完一關：不記進度', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await finish(page, 'forest-1');
  expect(await saved(page)).toBeNull();
  await page.keyboard.press('z');
  await until(page, nodes('open,locked,locked,locked,locked'));

  // 從大地圖進關卡，再用清單換到同一關的第 1 張
  await enterForest(page);
  await pressOnce(page, 'Tab', 's.stageSelect !== null');
  await page.keyboard.press('z');
  await until(page, "s.stageSelect === null && s.stage === 'forest-1' && !s.paused");
  await finish(page, 'forest-1');
  expect(await saved(page)).toBeNull();
});

test('大地圖按 C 看 Credits：列出外部素材授權清單裡第三方素材的每一列；開著時方向鍵與 Z 沒有作用，關掉後照常', async ({ page }) => {
  const rows = parseCsv(readFileSync('assets/LICENSES.csv', 'utf8'));
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1"]'));
  await ready(page, '?stage=map');
  expect((await state(page)).credits).toBeNull();
  await pressOnce(page, 'c', 's.credits !== null');
  expect((await state(page)).credits).toEqual(creditLines(rows));
  await shoot(page, { path: shotPath('map-credits') });
  await page.keyboard.press('ArrowLeft');
  await pressOnce(page, 'c', 's.credits === null');
  expect((await state(page)).worldMap.selected).toBe(1);
  for (const key of ['x', 'z', 'Enter', 'Escape']) {
    await pressOnce(page, 'c', 's.credits !== null');
    await pressOnce(page, key, 's.credits === null');
  }
  // 關掉 Credits 的 Z、Enter 沒有順便進關卡
  await pressOnce(page, 'ArrowLeft', 's.worldMap?.selected === 0');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1'");
});
