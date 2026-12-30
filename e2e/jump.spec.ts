import { expect, test, type Page } from '@playwright/test';
import { DEMO, DEMO_ROWS } from '../src/data/demo';
import { DIALOGUE } from '../src/data/dialogue';
import { STAGES, type MapData } from '../src/data/maps';
import { JUMP_NPCS, SALGIA_NPCS } from '../src/data/npcs';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const JUMP = '?stage=salgia-jump';
const { platforms } = STAGES['salgia-jump'].maps[0];

/** 畫面座標的框：不跟鏡頭捲動的東西，縮小的鏡頭以畫面中心為準 */
const onScreen = (b: { left: number; right: number; top: number; bottom: number }, zoom: number) =>
  [b.left, b.right].map((x) => 960 + (x - 960) * zoom).concat([b.top, b.bottom].map((y) => 540 + (y - 540) * zoom)).map(Math.round);

test('跳躍挑戰：鏡頭縮小，多看到的在上面；右上角的提示在畫面上的位置與大小和其他關一樣', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  const normal = onScreen((await state(page)).hints.pause, 1);
  await ready(page, JUMP);
  await until(page, "Object.keys(s.music).join() === 'sunbeam_dash'");
  const s = await state(page);
  expect(s).toMatchObject({ hud: true, doorOpen: false, enemies: [], items: [], hero: { mp: 300 } });
  const { zoom, view } = s.camera;
  expect([zoom, view.left, view.right, view.top, view.bottom].map((n) => Math.round(n * 10) / 10)).toEqual([0.6, 0, 3200, -720, 1080]);
  expect(onScreen(s.hints.pause, zoom)).toEqual(normal);
  // A 的 cut-in 蓋滿畫面寬
  await watch(page, 'if (!r.done && s.hero.move === "a_slash" && s.hero.cutin > 0.4) { r.done = true; window.__game.pause(); }');
  await page.keyboard.press('a');
  await untilRec(page, 'r.done');
  await shoot(page, { path: shotPath('jump-cutin') });
});

test('跳躍挑戰：跑到每個平台的邊緣，都看得到下一個平台的邊', async ({ page }) => {
  await ready(page, JUMP);
  // 一幀只跑一個 tick：電腦慢的時候也按得準，剛跑出邊緣就停下來看，還沒往下掉
  await game(page, 'oneTickPerFrame(true)');
  for (const [i, p] of platforms.slice(0, -1).entries()) {
    // 上一輪的煞車滑行停了才放：滑到平台中間才起跑，鏡頭來不及移到前面
    await until(page, "s.hero.state === 'Idle'");
    await game(page, `placeHero(${p.x + 10}, ${p.top})`);
    await until(page, `s.hero.y === ${p.top} && s.hero.x === ${p.x + 10} && s.hero.state === 'Idle'`);
    // 連按兩下在網頁裡隔幾個 tick 送：窄的平台只跑得了 0.4 秒，等不了 Playwright 一來一回
    await watch(page, `
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }));
      r.t ??= s.tick;
      r.step ??= 0;
      if (s.tick >= r.t + r.step * 3 && r.step < 3) key(['keydown', 'keyup', 'keydown'][r.step++]);
      if (!r.right && s.hero.state === 'Run' && s.hero.x > ${p.x + p.w}) { r.right = s.camera.view.right; r.x = s.hero.x; r.y = s.hero.y; window.__game.pause(); key('keyup'); }
    `);
    await untilRec(page, 'r.right', 20_000);
    await shoot(page, { path: shotPath(`jump-edge-${i}`) });
    const r = await rec(page);
    expect(r.y).toBe(p.top);
    expect(r.right, `第 ${i} 個，主角在 ${r.x}`).toBeGreaterThan(platforms[i + 1].x);
    await resumeGame(page);
  }
});

test('跳躍挑戰：MP 一直是滿的，放完招馬上補滿', async ({ page }) => {
  await ready(page, JUMP);
  await watch(page, "if (s.hero.move === 'c_dash') r.dashed = true; r.min = Math.min(r.min ?? 300, s.hero.mp)");
  await page.keyboard.press('c');
  await untilRec(page, 'r.dashed');
  await until(page, "s.hero.state === 'Idle'");
  expect((await rec(page)).min).toBe(300);
});

test('跳躍挑戰：摔到地面上，走近往左的路牌看得到提示，按 ↑ 回到入口；走遠就收起來', async ({ page }) => {
  await ready(page, JUMP);
  const { signs } = STAGES['salgia-jump'].maps[0] as MapData;
  const x = signs![2];
  await game(page, `placeHero(${x - 400})`);
  await until(page, "s.hero.state === 'Idle' && s.camera.view.left > 1000");
  expect((await state(page)).signHints).not.toContain(true);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.signHints[2]');
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle'");
  expect((await state(page)).hero.x).toBeGreaterThan(x - 300);
  await shoot(page, { path: shotPath('jump-sign') });
  await page.keyboard.press('ArrowUp');
  await until(page, 's.returning === null && s.hero.x === 240 && !s.signHints.includes(true)');
  expect(await state(page)).toMatchObject({ hero: { hp: 1000, y: 900 }, camera: { view: { left: 0 } } });
});

const boy = SALGIA_NPCS[6];
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'));
const CAME = '["forest-1","forest-2","forest-3","salgia"]';
/** 從大地圖進城，走到採莓少年旁邊說話，停在選項；choose＝↓ 幾次再確認 */
async function askBoy(page: Page, first: string, down: number) {
  await game(page, `placeHero(${boy.x - 60})`);
  await until(page, `s.hero.x === ${boy.x - 60} && s.hero.state === 'Idle'`);
  await pressOnce(page, 'Space', `s.dialogue?.text === '${first}'`);
  await choose(page, down);
}
/** 按 SPACE 到最後一句的選項，選第 down 項 */
async function choose(page: Page, down: number) {
  while (!(await state(page)).dialogue.choices) await page.keyboard.press('Space');
  if (down) await pressOnce(page, 'ArrowDown', 's.dialogue.picked === 1');
  await page.keyboard.press('Space');
}
/** 進挑戰的開場鏡頭：按 Esc 跳過，等對話開始 */
async function skipTour(page: Page) {
  await until(page, 's.tour !== null');
  await pressOnce(page, 'Escape', 's.tour === null && s.dialogue !== null');
}
const inTown = "s.stage === 'salgia' && s.tick > 5";
const inJump = "s.stage === 'salgia-jump' && s.tick > 5";

test('進挑戰先看路線：鏡頭移到野莓再移回入口，才開始說話；途中按鍵沒有作用，HP、MP 條收起來', async ({ page }) => {
  await ready(page, '?stage=salgia');
  await watch(page, `
    // 拍照時的暫停不算
    if (s.tour === null || (r.held && s.paused)) return;
    window.__game.oneTickPerFrame(true);
    (r.log ??= []).push([s.tour, s.camera.view.left, s.camera.view.right]);
    r.bad ||= s.hud || !!s.hints.pause || s.dialogue !== null || s.paused || s.hero.state !== 'Idle' || s.hero.x !== ${DEMO.x};
    if (s.tour >= 170 && !r.held) { r.held = true; window.__game.pause(); }
  `);
  await askBoy(page, boy.talks[0].lines[0].text, 0);
  await until(page, 's.tour > 10');
  for (const key of ['ArrowRight', 'z', 'x', 'c', 'Enter', 'Space']) await page.keyboard.press(key);
  await untilRec(page, 'r.held');
  await shoot(page, { path: shotPath('jump-tour') });
  await resumeGame(page);
  await until(page, `s.dialogue?.text === '${DIALOGUE.jumpAsk[0].text}'`);
  const { log, bad } = await rec(page);
  expect(bad).toBe(false);
  expect(Math.max(...log.map((l: number[]) => l[2]))).toBeCloseTo(11940, 0);
  for (const [i, [t, left]] of log.entries()) if (i && t !== log[i - 1][0]) expect(Math.sign(left - log[i - 1][1]), `第 ${t} 個 tick`).not.toBe(t <= 210 ? -1 : 1);
  expect(await state(page)).toMatchObject({ tour: null, camera: { view: { left: 0 } }, hero: { x: DEMO.x } });
  // 跳過對話就開始：不再播一次，HP、MP 條回來、鏡頭跟著主角
  await page.keyboard.press('Escape');
  await until(page, `${inJump} && !s.fading && s.dialogue === null && s.hero.x === 240`);
  expect(await state(page)).toMatchObject({ tour: null, hud: true });
  await game(page, 'placeHero(2500, 340)');
  await until(page, 's.camera.view.left > 500');
});

test('完成過挑戰，再進去一樣先看路線；按 Esc 跳過鏡頭，對話停在第一句', async ({ page }) => {
  await page.addInitScript((came) => localStorage.setItem('firmament-breaker:cleared', came), CAME.replace(']', ',"salgia-jump"]'));
  await ready(page, '?stage=salgia');
  await askBoy(page, boy.talks[1].lines[0].text, 0);
  await until(page, 's.tour > 60');
  await skipTour(page);
  expect(await state(page)).toMatchObject({ dialogue: { text: DIALOGUE.jumpAgain[0].text, choices: ['開始', '再看一次示範'], portrait: null }, camera: { view: { left: 0 } } });
});

test('從鎮上進挑戰、摘野莓、回鎮上拿派：記進存檔，可以再去一次', async ({ page }) => {
  await page.addInitScript((came) => localStorage.getItem('firmament-breaker:cleared') ?? localStorage.setItem('firmament-breaker:cleared', came), CAME);
  await ready(page, '?stage=map');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 3');
  await page.keyboard.press('z');
  await until(page, inTown);
  // 下次再說：留在鎮上
  await askBoy(page, boy.talks[0].lines[0].text, 1);
  await until(page, 's.dialogue === null');
  expect((await state(page)).stage).toBe('salgia');
  await askBoy(page, boy.talks[1].lines[0].text, 0);
  // 第一次進來：少年先說話；Esc 跳過整段，直接在入口開始
  await skipTour(page);
  expect((await state(page)).dialogue.text).toBe(DIALOGUE.jumpAsk[0].text);
  await page.keyboard.press('Escape');
  await until(page, `${inJump} && !s.fading && s.dialogue === null && s.hero.x === 240`);
  const { goal } = STAGES['salgia-jump'].maps[0];
  await game(page, `placeHero(${goal!.x - 150}, ${goal!.y})`);
  await until(page, `s.hero.y === ${goal!.y} && s.hero.state === 'Idle'`);
  expect((await state(page)).goalHint).toBe(false);
  await game(page, `placeHero(${goal!.x - 60}, ${goal!.y})`);
  await until(page, `s.goalHint && !s.fading && s.hero.state === 'Idle' && s.camera.view.right > ${goal!.x + 70}`);
  await shoot(page, { path: shotPath('jump-goal') });
  // 右邊緊接著牆：一直往右走也不會掉下去
  const { tick } = await state(page);
  await page.keyboard.down('ArrowRight');
  await until(page, `s.tick > ${tick + 60}`);
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle'");
  expect((await state(page)).hero.y).toBe(goal!.y);
  expect((await state(page)).hero.x).toBeGreaterThan(goal!.x);
  await pressOnce(page, 'Space', `s.dialogue?.text === '${DIALOGUE.berries[0].text}'`);
  expect(await saved(page)).toBe(CAME.replace(']', ',"salgia-jump"]'));
  await page.keyboard.press('z');
  for (const { text } of DIALOGUE.pie) {
    await until(page, `s.stage === 'salgia' && !s.fading && s.dialogue?.text === '${text}'`);
    if (text === DIALOGUE.pie[1].text) await shoot(page, { path: shotPath('jump-pie') });
    await page.keyboard.press('z');
  }
  await until(page, "s.food.join() === 'pie' && s.dialogue === null && s.tick > 5");
  expect((await state(page)).hero.x).toBe(boy.x - 70);
  // 再去一次：只問要不要看示範，直接開始
  await askBoy(page, boy.talks[1].lines[0].text, 0);
  await skipTour(page);
  await until(page, `s.dialogue?.text === '${DIALOGUE.jumpAgain[0].text}'`);
  expect((await state(page)).dialogue.choices).toEqual(['開始', '再看一次示範']);
  await page.keyboard.press('z');
  await until(page, `${inJump} && s.dialogue === null`);
  // 找少年：再試一下就留著，回鎮上就回到他旁邊；帶著的派還在
  const [guide] = JUMP_NPCS;
  for (const down of [1, 0]) {
    await game(page, `placeHero(${guide.x - 60})`);
    await until(page, `s.hero.x === ${guide.x - 60} && s.hero.state === 'Idle'`);
    await pressOnce(page, 'Space', `s.dialogue?.text === '${guide.talks[0].lines[0].text}'`);
    await choose(page, down);
    await until(page, down ? `s.dialogue === null && ${inJump}` : inTown);
  }
  expect(await state(page)).toMatchObject({ food: ['pie'], hero: { x: boy.x - 70 }, dialogue: null });

  // 帶著派也領得到角兔燒烤，兩份都在；大地圖上按 ↑↓ 選下一關吃哪一份、或先不吃
  const griller = SALGIA_NPCS[3];
  await game(page, `placeHero(${griller.x - 60})`);
  await until(page, `s.hero.x === ${griller.x - 60} && s.hero.state === 'Idle'`);
  await pressOnce(page, 'Space', `s.dialogue?.text === '${griller.talks[0].lines[0].text}'`);
  await choose(page, 0);
  await until(page, "s.food.join() === 'skewer,pie' && s.dialogue === null");
  await game(page, 'placeHero(3700)');
  await page.keyboard.down('ArrowRight');
  await until(page, "s.worldMap?.label.includes('下一關吃角兔燒烤')");
  await page.keyboard.up('ArrowRight');
  await pressOnce(page, 'ArrowUp', "s.worldMap.label.includes('下一關先不吃')");
  await pressOnce(page, 'ArrowUp', "s.worldMap.label.includes('下一關吃野莓派')");
  await shoot(page, { path: shotPath('map-foods') });
  for (const at of [3, 2, 1, 0]) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.hero.mp === 300");
  expect((await state(page)).food).toEqual(['skewer']);
});

/** 進挑戰看示範：從 ?stage=salgia 找少年 */
async function meet(page: Page, first: string) {
  await ready(page, '?stage=salgia');
  await askBoy(page, first, 0);
  await skipTour(page);
  await until(page, "s.stage === 'salgia-jump' && s.dialogue !== null && !s.fading");
}

test('示範：小悠照頭上的按鍵跳到第 2 個平台、再跳回第 1 個，玩家的按鍵沒有作用；說完話回到入口；之後可以再看一次', async ({ page }) => {
  await meet(page, boy.talks[0].lines[0].text);
  await shoot(page, { path: shotPath('demo-ask') });
  const [first, second] = platforms;
  const [go, back] = DEMO_ROWS;
  expect((await state(page)).hero.x).toBe(DEMO.x);
  // 定格在二段跳、第一下 X、落地、往回的二段跳、C 五個時候拍；一幀只跑一個 tick，才停得在那一格
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    if (!s.demo) return;
    const on = s.demo.lit.map((l, i) => (l ? i : '')).join('');
    const seen = s.demo.t <= ${DEMO.turn} ? 'go' : 'back';
    if (on && !(r[seen] ??= []).includes(on)) r[seen].push(on);
    if (s.demo.t === ${DEMO.turn}) r.at = [s.hero.x, s.hero.y];
    r.stop ??= [${go[3].at + 6}, ${go[4].at + 8}, 160, ${back[3].at + 6}, ${back[4].at + 8}];
    if (s.demo.t >= r.stop[0]) { r.stop.shift(); r.held = (r.held ?? 0) + 1; window.__game.pause(); }
  `);
  await pressOnce(page, 'z', "s.dialogue?.name === '小悠'");
  await page.keyboard.press('z');
  await page.keyboard.down('ArrowLeft');
  for (const n of [1, 2, 3, 4, 5]) {
    await untilRec(page, `r.held === ${n}`);
    await shoot(page, { path: shotPath(`demo-${n}`) });
    await resumeGame(page);
  }
  await until(page, `s.dialogue?.text === '${DIALOGUE.jumpPraise[0].text}'`);
  await page.keyboard.up('ArrowLeft');
  const seen = await rec(page);
  expect(seen.go).toEqual(['0', '1', '12', '13', '14', '15', '16', '6']);
  expect(seen.back).toEqual(['0', '1', '12', '13', '14', '4']);
  expect(seen.at[1]).toBe(second.top);
  expect(seen.at[0]).toBeGreaterThan(second.x);
  const { hero } = await state(page);
  expect(hero.y).toBe(first.top);
  expect(hero.x).toBeGreaterThan(first.x);
  expect(hero.x).toBeLessThan(first.x + first.w);
  for (const { text } of DIALOGUE.jumpPraise) {
    await until(page, `s.dialogue?.text === '${text}'`);
    await page.keyboard.press('z');
  }
  const start = "s.stage === 'salgia-jump' && s.tour === null && s.dialogue === null && s.demo === null && !s.fading && s.tick > 5 && s.hero.x === 240";
  await until(page, start);
  const s = await state(page);
  expect(s.hero).toMatchObject({ hp: 1000, mp: 300, y: 900, state: 'Idle' });
  // 再進來一次，選「再看一次示範」；示範中按 Esc 直接開始
  await meet2(page);
  await until(page, 's.tour === null && s.demo && s.demo.t > 20');
  await page.keyboard.press('Escape');
  await until(page, start);
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.x > 260');
  await page.keyboard.up('ArrowRight');
});

/** 不重新整理，回鎮上再進來一次，選「再看一次示範」 */
async function meet2(page: Page) {
  const [guide] = JUMP_NPCS;
  await game(page, `placeHero(${guide.x - 60})`);
  await until(page, `s.hero.x === ${guide.x - 60} && s.hero.state === 'Idle'`);
  await pressOnce(page, 'Space', `s.dialogue?.text === '${guide.talks[0].lines[0].text}'`);
  await choose(page, 0);
  await until(page, inTown);
  await askBoy(page, boy.talks[1].lines[0].text, 0);
  await skipTour(page);
  await until(page, `s.dialogue?.text === '${DIALOGUE.jumpAgain[0].text}'`);
  await choose(page, 1);
}
