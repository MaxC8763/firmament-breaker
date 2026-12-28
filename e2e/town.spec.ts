import { expect, test, type Page } from '@playwright/test';
import { DIALOGUE } from '../src/data/dialogue';
import { PRACTICE_NPCS, SALGIA_NPCS } from '../src/data/npcs';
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

test('薩爾吉亞：走、跑、跳、出招都照常，沒有 HP、MP 條，也沒有門；有自己的音樂', async ({ page }) => {
  await ready(page, TOWN);
  await until(page, "Object.keys(s.music).join() === 'rabbit_revel' && s.music.rabbit_revel.state === 'playing'");
  const s = await state(page);
  expect(s).toMatchObject({ stage: 'salgia', hud: false, doorOpen: false, enemies: [], items: [], bounds: { left: 24, right: 3816 } });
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

for (const [side, key, far, near, i] of [
  ['左', 'ArrowLeft', 440, 360, 0],
  ['右', 'ArrowRight', 3400, 3480, 1],
] as const)
  test(`走近城鎮的${side}端會提示「離開城鎮」，走到底就回大地圖，不出現關卡完成`, async ({ page }) => {
    await ready(page, TOWN);
    await stand(page, far);
    await until(page, '!s.exitHints.some(Boolean)');
    await stand(page, near);
    await until(page, `s.exitHints[${i}] && !s.exitHints[${1 - i}] && ${i ? 's.camera.view.right > 3839' : 's.camera.view.left < 1'}`);
    await shoot(page, { path: shotPath(`town-exit-${i}`) });
    // 只是站在提示旁邊不會離開
    const { tick } = await state(page);
    await until(page, `s.tick > ${tick + 60}`);
    await watch(page, 'if (s.complete) r.complete = true');
    await page.keyboard.down(key);
    await until(page, 's.worldMap');
    await page.keyboard.up(key);
    expect(await rec(page)).toEqual({});
    await until(page, "s.music.berry_trail?.state === 'playing'");
  });

test('薩爾吉亞的暫停畫面有地區簡介', async ({ page }) => {
  await ready(page, TOWN);
  await pressOnce(page, 'Enter', "s.pauseMenu?.tabs.join() === '操作說明,地區簡介'");
  await pressOnce(page, 'ArrowRight', "s.pauseMenu.text.includes('市集廣場')");
  await shoot(page, { path: shotPath('town-pause') });
});

const lineIs = (text: string) => `s.dialogue?.text === '${text}'`;
/** 站在 x、按 SPACE 說話，等第一句出現 */
async function talk(page: Page, x: number, first: string) {
  await stand(page, x);
  await pressOnce(page, 'Space', lineIs(first));
}

test('七位居民：走近才出現「SPACE」，按 SPACE 對話，兩個人面對面；每次換下一段，輪完從頭', async ({ page }) => {
  await ready(page, TOWN);
  for (const [i, { name, x, talks }] of SALGIA_NPCS.entries()) {
    await stand(page, x - 85);
    await until(page, `!s.npcs[${i}].hint`);
    await stand(page, x - 75);
    await until(page, `s.npcs[${i}].hint`);
    await shoot(page, { path: shotPath(`town-npc-${i}`) });
    await pressOnce(page, 'Space', lineIs(talks[0].lines[0].text));
    const s = await state(page);
    expect(s.dialogue).toMatchObject({ name, portrait: null });
    expect([s.hero.facing, s.npcs[i].facing, s.npcs[i].hint]).toEqual([1, -1, false]);
    await pressOnce(page, 'Escape', 's.dialogue === null');
    // 從另一邊說話：都轉過來。食物攤沒拿就還是同一段
    await talk(page, x + 60, talks[name === '烤肉攤大叔' ? 0 : 1].lines[0].text);
    expect([(await state(page)).hero.facing, (await state(page)).npcs[i].facing]).toEqual([-1, 1]);
    await pressOnce(page, 'Escape', 's.dialogue === null');
  }
  await talk(page, 620, SALGIA_NPCS[0].talks[0].lines[0].text);
});

test('走過去說話：人停下來，說完不會繼續滑、也不會跳；按 SPACE 看完，最後那一下不會又開始說話，↑ 只用來進門', async ({ page }) => {
  await ready(page, TOWN);
  await stand(page, 400);
  await doubleTap(page, 'ArrowRight');
  await until(page, 's.npcs[0].hint');
  // 居民旁邊按 ↑ 沒有作用
  await page.keyboard.press('ArrowUp');
  await until(page, `s.npcs[0].hint && s.tick > ${(await state(page)).tick + 1}`);
  expect((await state(page)).dialogue).toBeNull();
  await pressOnce(page, 'Space', 's.dialogue !== null');
  const { tick, hero: { x } } = await state(page);
  expect((await state(page)).hero.state).toBe('Idle');
  await page.keyboard.up('ArrowRight');
  await pressOnce(page, 'Space', "s.dialogue?.name === '小悠'");
  // 最後一句是心聲：不顯示名字，立繪照常
  await pressOnce(page, 'Space', "s.dialogue?.name === null && s.dialogue.portrait === 'yuu_normal' && !s.dialogue.dim");
  await shoot(page, { path: shotPath('town-thought') });
  await page.keyboard.press('Space');
  await until(page, `s.dialogue === null && s.tick > ${tick + 15}`);
  expect(await state(page)).toMatchObject({ hero: { x, y: 900, state: 'Idle' } });
});

const saved = (page: Page) => page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'));

test('第一次從大地圖進城：旅店老闆娘先說話，播完就記成來過；重新整理後再進不重播', async ({ page }) => {
  await ready(page, '?stage=map');
  await page.evaluate(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2","forest-3"]'));
  await ready(page, '?stage=map');
  await page.keyboard.press('z');
  for (const { text } of DIALOGUE.salgia) {
    await until(page, `s.dialogue?.text === ${JSON.stringify(text)}`);
    expect(await saved(page)).toBe('["forest-1","forest-2","forest-3"]');
    if (text.includes('\n')) await shoot(page, { path: shotPath('town-enter') });
    await page.keyboard.press('z');
  }
  await until(page, 's.dialogue === null && s.tick > 5');
  expect(await saved(page)).toBe('["forest-1","forest-2","forest-3","salgia"]');
  await ready(page, '?stage=map');
  expect((await state(page)).worldMap).toMatchObject({ nodes: ['cleared', 'cleared', 'cleared', 'cleared', 'open'], selected: 4 });
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 3');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'salgia' && s.tick > 5");
  expect((await state(page)).dialogue).toBeNull();
});

test('從網址進城：不自動對話、不存檔', async ({ page }) => {
  await ready(page, TOWN);
  await until(page, 's.tick > 10');
  expect((await state(page)).dialogue).toBeNull();
  expect(await saved(page)).toBeNull();
});

/** 打完三關的存檔、已經來過城鎮，從大地圖進城 */
async function visit(page: Page) {
  await page.addInitScript(() => localStorage.setItem('firmament-breaker:cleared', '["forest-1","forest-2","forest-3","salgia"]'));
  await ready(page, '?stage=map');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 3');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'salgia' && s.hero.state === 'Idle' && s.tick > 5");
}
/** 走出右端回大地圖；游標移回薩爾吉亞 */
async function goOut(page: Page) {
  await stand(page, 3700);
  await page.keyboard.down('ArrowRight');
  await until(page, 's.worldMap');
  await page.keyboard.up('ArrowRight');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 3');
}
const [GIVE, FULL] = SALGIA_NPCS[3].talks;

test('食物攤：領一份角兔燒烤，大地圖寫得出來；進戰鬥的關卡開場 MP 100，只有一次', async ({ page }) => {
  await visit(page);
  // 先不用：沒有拿
  await talk(page, 2050, GIVE.lines[0].text);
  expect((await state(page)).dialogue.picked).toBe(0);
  await shoot(page, { path: shotPath('town-food') });
  await pressOnce(page, 'ArrowDown', 's.dialogue.picked === 1');
  await pressOnce(page, 'z', 's.dialogue === null');
  // 拿一份，之後大叔不再給
  await talk(page, 2050, GIVE.lines[0].text);
  expect((await state(page)).dialogue.picked).toBe(0);
  await pressOnce(page, 'z', 's.dialogue === null');
  await talk(page, 2050, FULL.lines[0].text);
  await pressOnce(page, 'Escape', 's.dialogue === null');
  await goOut(page);
  expect((await state(page)).worldMap.label).toBe('薩爾吉亞　　Z 進入\n下一關吃角兔燒烤（開場 MP 100）　　↑↓ 更換');
  await shoot(page, { path: shotPath('map-food') });
  // 進城不會吃掉
  await page.keyboard.press('z');
  await until(page, "s.stage === 'salgia' && s.tick > 5");
  await goOut(page);
  for (const at of [2, 1, 0]) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.hero.mp === 100");
  // 回大地圖再進來：已經吃掉了
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', "s.worldMap && !s.worldMap.label.includes('下一關')");
  for (const at of [3, 2, 1, 0]) await pressOnce(page, 'ArrowLeft', `s.worldMap.selected === ${at}`);
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.tick > 5");
  expect((await state(page)).hero.mp).toBeLessThan(100);
});

/** 站到木樁左邊、面向它 */
async function face(page: Page, x: number) {
  await stand(page, x);
  if ((await state(page)).hero.facing < 0) await pressOnce(page, 'ArrowRight', 's.hero.facing === 1');
  await until(page, "s.hero.state === 'Idle'");
}

const coach = SALGIA_NPCS[5];
test('練習場：找教練進去，HP、MP 都看得到、MP 是滿的；找他回鎮上，站回他旁邊', async ({ page }) => {
  await ready(page, TOWN);
  await talk(page, coach.x - 60, coach.talks[0].lines[0].text);
  await pressOnce(page, 'Space', "s.stage === 'salgia-practice' && !s.fading && s.tick > 5");
  expect(await state(page)).toMatchObject({ hud: true, doorOpen: false, exitHints: [], hero: { x: 240, mp: 300 }, enemies: [{ kind: 'dummy' }] });
  await until(page, "Object.keys(s.music).join() === 'rabbit_revel' && s.music.rabbit_revel.state === 'playing'");
  await shoot(page, { path: shotPath('practice') });
  const [guide] = PRACTICE_NPCS;
  await talk(page, guide.x - 60, guide.talks[0].lines[0].text);
  await pressOnce(page, 'Space', `s.stage === 'salgia' && !s.fading && s.hero.x === ${coach.x - 70}`);
  expect((await state(page)).hud).toBe(false);
});

/** 木樁的 x */
const DUMMY = 1100;
for (const [name, keys, from] of [
  ['X 三段', ['x', 'x', 'x'], DUMMY - 120],
  ['C', ['c'], DUMMY - 190],
  ['A', ['a'], DUMMY - 200],
  ['S', ['s'], DUMMY - 200],
  ['D', ['d'], DUMMY - 200],
] as const)
  test(`木樁：${name}打得中、會晃、有音效；不會倒、不後退、碰到不受傷`, async ({ page }) => {
    await ready(page, '?stage=salgia-practice');
    await face(page, from);
    await watch(page, 'const d = s.enemies[0]; if (d.flash !== null) r.flash = true; r.sway = Math.max(r.sway ?? 0, Math.abs(d.angle)); r.x = d.x; r.hp = s.hero.hp');
    for (const key of keys) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
    }
    await untilRec(page, 'r.flash && r.sway > 2', 15_000);
    await shoot(page, { path: shotPath(`dummy-${keys[0]}`) });
    await until(page, "s.hero.state === 'Idle' && !s.frozen && s.hero.move === null");
    const s = await state(page);
    expect(Object.keys(s.sounds).some((k) => /hit|cut|stab/.test(k))).toBe(true);
    expect(s.enemies).toMatchObject([{ kind: 'dummy', x: DUMMY, state: 'Idle', hp: 9999 }]);
    expect(await rec(page)).toMatchObject({ x: DUMMY, hp: 1000 });
  });
