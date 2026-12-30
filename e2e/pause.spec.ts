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

test('Enter、Esc 打開暫停畫面，X、Esc 解除；關卡與音樂停住，之後接著播；每次打開都從頭', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await until(page, "s.tick > 5 && s.music.sunbeam_dash?.state === 'playing'");
  expect(await menu(page)).toBeNull();
  for (const [open, close] of [['Enter', 'x'], ['Escape', 'Escape']]) {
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

test('打開、換頁換選項、按 Z、離開各有自己的音效，每一下只播一次', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  const played = async () => {
    const { sounds } = await state(page);
    return ['open', 'move', 'select', 'close'].map((k) => sounds[`pause_${k}`]?.length ?? 0);
  };
  await pressOnce(page, 'Enter', 's.paused');
  expect(await played()).toEqual([1, 0, 0, 0]);
  await pressOnce(page, 'ArrowRight', "s.pauseMenu.tab === '地區簡介'");
  await pressOnce(page, 'ArrowLeft', "s.pauseMenu.tab === '操作說明'");
  await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
  await pressOnce(page, 'ArrowUp', "s.pauseMenu.option === '繼續遊戲'");
  expect(await played()).toEqual([1, 4, 0, 0]);
  // 選「繼續遊戲」只有選取的聲音，不疊離開的；Enter 和 Z 一樣是選取
  await pressOnce(page, 'z', '!s.paused');
  expect(await played()).toEqual([1, 4, 1, 0]);
  await pressOnce(page, 'Enter', 's.paused');
  await pressOnce(page, 'Enter', '!s.paused');
  expect(await played()).toEqual([2, 4, 2, 0]);
  await pressOnce(page, 'Enter', 's.paused');
  await pressOnce(page, 'x', '!s.paused');
  expect(await played()).toEqual([3, 4, 2, 1]);
  await pressOnce(page, 'Escape', 's.paused');
  await pressOnce(page, 'Escape', '!s.paused');
  expect(await played()).toEqual([4, 4, 2, 2]);
  // 測試關只有一頁，←→ 沒有作用也不出聲
  await ready(page);
  await pressOnce(page, 'Enter', 's.paused');
  await page.keyboard.press('ArrowRight');
  await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
  expect(await played()).toEqual([1, 1, 0, 0]);
});

for (const keys of [['z', 'x'], ['z', 'Escape'], ['x', 'z']]) test(`選「回到大地圖」時同時按 ${keys.join(' 和 ')}：只有先按到的那一個算數`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page, '?stage=forest-1');
  await until(page, 's.tick > 5');
  await pressOnce(page, 'Enter', 's.paused');
  await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
  const { tick } = await state(page);
  // 在網頁裡同一刻按下：兩個鍵之間，遊戲來不及換場景
  await page.evaluate((keys) => {
    const code: Record<string, number> = { z: 90, x: 88, Escape: 27 };
    for (const type of ['keydown', 'keyup']) for (const key of keys) window.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode: code[key] }));
  }, keys);
  if (keys[0] === 'z') {
    await until(page, 's.worldMap?.selected === 0');
    expect(errors).toEqual([]);
    // 遊戲停住的時候，大地圖的游標照樣會動；要進得了關卡才算真的還在跑
    await pressOnce(page, 'z', "s.stage === 'forest-1' && s.hero?.hp > 0");
  } else {
    await until(page, `!s.paused && s.tick > ${tick}`);
    const { sounds } = await state(page);
    expect([sounds.pause_close?.length, sounds.pause_select]).toEqual([1, undefined]);
  }
  expect(errors).toEqual([]);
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

for (const key of ['z', 'Enter']) test(`按 ${key} 選「回到大地圖」：再進同一關是第 1 張、HP 全滿、MP 0`, async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await game(page, 'enter(1, 400, 250)');
  await until(page, 's.map === 1');
  await pressOnce(page, 'Enter', 's.paused');
  // 選項上下都會繞回
  await pressOnce(page, 'ArrowUp', "s.pauseMenu.option === '回到大地圖'");
  await pressOnce(page, 'ArrowUp', "s.pauseMenu.option === '繼續遊戲'");
  await pressOnce(page, 'ArrowDown', "s.pauseMenu.option === '回到大地圖'");
  await pressOnce(page, key, 's.worldMap?.selected === 0');
  expect(await boxes(page)).toBe(0);
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.map === 0 && s.hero.hp === 1000 && s.hero.mp === 0");
});

/** 頭目的地圖：分頁上的名字、文字的第一句與最後一句 */
const BOSSES = [
  ['forest-1', 3, '角兔頭目', '我最喜歡吃角兔燒烤了。', '……不過仔細想想，牠們好像確實很有理由對我們發火耶。'],
  ['forest-2', 3, '異空角兔頭目', '這應該也是那些奇怪的柱子製造出來的吧。保留了角兔頭目的體型和速度，還能自行溶解後從死角攻擊。', '得在這些東西學會複製更厲害的生物前全部處理掉。'],
  ['mine-1', 4, '深淵巨蛛', '大型的敵人我打過不少，', '只要別挑在攻擊時這麼做就好。'],
  ['forest-3', 1, '史萊姆王', '雖然在現在凶暴的史萊姆很罕見，但據說史萊姆原本就是很麻煩的東西。', '最後這些攻擊性低但繁殖能力強的史萊姆跑到野外，反而讓原本的史萊姆滅絕了。'],
] as const;

/** 視窗在遊戲畫面裡、左右上下置中；box、stage 是在網頁裡的範圍 */
async function centered(page: Page) {
  await shoot(page);
  const [box, stage] = await Promise.all(['.pause article', 'canvas'].map(async (s) => (await page.locator(s).boundingBox())!));
  const gap = { left: box.x - stage.x, right: stage.x + stage.width - box.x - box.width, top: box.y - stage.y, bottom: stage.y + stage.height - box.y - box.height };
  expect(gap.left).toBeGreaterThan(0);
  expect(gap.top).toBeGreaterThan(0);
  expect(Math.abs(gap.left - gap.right)).toBeLessThan(2);
  expect(Math.abs(gap.top - gap.bottom)).toBeLessThan(2);
  expect(box.width / stage.width).toBeCloseTo(840 / 1280, 2);
}

for (const [stage, map, name, first, last] of BOSSES)
  test(`${name}的地圖：三個分頁，←→ 都會繞回，換頁不動到選項；BOSS 分頁有名字、圖與文字`, async ({ page }) => {
    await ready(page, `?stage=${stage}&map=${map}`);
    await pressOnce(page, 'Enter', 's.paused');
    expect((await menu(page)).tabs).toEqual(['操作說明', '地區簡介', 'BOSS']);
    for (const [key, tab] of [['ArrowRight', '地區簡介'], ['ArrowRight', 'BOSS'], ['ArrowRight', '操作說明'], ['ArrowLeft', 'BOSS']]) {
      const { option } = await menu(page);
      await pressOnce(page, key, `s.pauseMenu.tab === '${tab}' && s.pauseMenu.option === '${option}'`);
      await page.keyboard.press('ArrowDown');
      await until(page, `s.pauseMenu.option !== '${option}'`);
      if (tab === '地區簡介') {
        expect((await menu(page)).text).toMatch(stage === 'mine-1' ? /^蠱毒礦山/ : /^邂逅之森薩爾吉亞鎮外，/);
        await shoot(page, { path: shotPath(`pause-region-${stage}`) });
      }
    }
    const { text } = await menu(page);
    expect(text.startsWith(name + first)).toBe(true);
    expect(text.endsWith(last)).toBe(true);
    // 圖真的載入了
    await page.waitForFunction(() => (document.querySelector('.pause .foe img') as HTMLImageElement).naturalWidth > 200);
    // 整隻都在橫幅裡
    const [img, banner] = await Promise.all(['.pause .foe img', '.pause .foe'].map(async (s) => (await page.locator(s).boundingBox())!));
    expect(img.x).toBeGreaterThan(banner.x);
    expect(img.x + img.width).toBeLessThan(banner.x + banner.width);
    expect(img.y).toBeGreaterThanOrEqual(banner.y);
    await shoot(page, { path: shotPath(`pause-boss-${stage}`) });
  });

test('暫停視窗在每種視窗大小都置中、整個在遊戲畫面裡', async ({ page }) => {
  await ready(page, '?stage=forest-1&map=3');
  await pressOnce(page, 'Enter', 's.paused');
  for (const [width, height] of [[1280, 720], [1920, 1080], [1000, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => Math.abs(document.querySelector('canvas')!.getBoundingClientRect().width - w) < 2, Math.min(width, (height * 16) / 9));
    await centered(page);
  }
});
