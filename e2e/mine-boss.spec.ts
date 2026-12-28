import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { pressOnce, ready, rec, retry, shoot, shootFailure, state, until, untilRec, watch, xxx } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const FLOOR = 1980;
const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const phase = (page: Page, name: string) => until(page, `s.enemies[0]?.abyss?.phase === '${name}'`);

/** 進巢穴、開戰，巨蛛在 boss、主角站在 hero。attacks＝牠會不會出招 */
async function fight(page: Page, { boss, hero, y = FLOOR, attacks = false }: { boss: number; hero: number; y?: number; attacks?: boolean }) {
  await ready(page, '?stage=mine-1&map=4&boss=1');
  await game(page, 'enemyAttacks(false)');
  await until(page, "s.fight.state === 'waiting' && s.hero.state === 'Idle'");
  await game(page, 'placeHero(700, 1980)');
  await until(page, "s.fight.state === 'on'");
  await game(page, `placeBoss(${boss})`);
  await game(page, `placeHero(${hero}, ${y})`);
  if (attacks) await game(page, 'enemyAttacks(true)');
}

test('深淵巨蛛：走進去才開戰，有名字、血條和自己的音樂；鏡頭不鎖定，跟著主角', async ({ page }) => {
  await ready(page, '?stage=mine-1&map=4');
  await until(page, "s.fight.state === 'waiting' && s.fight.name === '' && s.hero.x === 240 && s.hero.state === 'Idle'");
  await page.keyboard.press('3');
  await page.keyboard.down('ArrowRight');
  await until(page, "s.fight.state === 'on' && s.fight.name === '深淵巨蛛' && s.music.hundred_legs?.state === 'playing' && !s.music.silken_fumes");
  await until(page, 's.hero.x > 1500 && s.camera.view.left > 300');
  await page.keyboard.up('ArrowRight');
  // 上了平台，鏡頭跟著往上
  await game(page, 'enemyAttacks(false)');
  await game(page, 'placeHero(900, 1580)');
  await until(page, 's.camera.view.top < 1070');
  expect((await state(page)).bounds).toEqual({ left: 24, right: 2856 });
});

test('深淵巨蛛：沒有出招時從底下走得過去、在地上砍不到；牠會退開讓她站在前面，不踩上平台', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1500 });
  await watch(page, 'const e = s.enemies[0]; r.high = Math.min(r.high ?? 9999, e.y); r.x = [Math.min(r.x?.[0] ?? 9999, e.x), Math.max(r.x?.[1] ?? 0, e.x)]; r.slow = Math.max(r.slow ?? 0, ...e.abyss.feet.map((f) => f.y));');
  await xxx(page);
  // 她在正下方：往後退到前方 250 以上
  await until(page, "s.enemies[0].state === 'Idle' && Math.abs(s.hero.x - s.enemies[0].x) >= 249");
  expect((await state(page)).enemies[0].hp).toBe(2800);
  // 走到另一頭再走回來
  await page.keyboard.down('ArrowLeft');
  await until(page, 's.hero.x < 700');
  await page.keyboard.up('ArrowLeft');
  await until(page, 's.enemies[0].x < 1360');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.x > 2300');
  await page.keyboard.up('ArrowRight');
  await until(page, 's.enemies[0].x > 1700 && s.enemies[0].facing === 1');
  const r = await rec(page);
  expect(r.high).toBeCloseTo(FLOOR, 0);
  expect(r.slow).toBeLessThanOrEqual(FLOOR + 0.01);
  expect((await state(page)).hero.hp).toBe(1000);
});

test('深淵巨蛛的斜咬：站著不動扣 120，頭停在低處時從地上砍得到', async ({ page }) => {
  await fight(page, { boss: 1600, hero: 1040, attacks: true });
  await phase(page, 'back');
  await shoot(page, { path: shotPath('abyss-bite-windup') });
  await until(page, 's.hero.hp < 1000');
  expect((await state(page)).hero.hp).toBe(880);
  await shoot(page, { path: shotPath('abyss-bite') });
  // 下一次：站在頭會落下的旁邊，無敵著砍
  await page.keyboard.press('3');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.facing === 1');
  await page.keyboard.up('ArrowRight');
  for (let i = 0; i < 40 && (await state(page)).enemies[0].hp === 2800; i++) {
    await page.keyboard.press('x');
    await page.waitForTimeout(120);
  }
  expect((await state(page)).enemies[0].hp).toBeLessThan(2800);
});

test('深淵巨蛛的重踏：抬起前半身再踩下，站在底下扣 250、畫面震動，只扣一次', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1300, attacks: true });
  await phase(page, 'raise');
  await watch(page, "if (s.shaking) r.shake = true; if (s.enemies[0].abyss.phase === 'stand') r.done = true; r.hp = Math.min(r.hp ?? 9999, r.done ? 9999 : s.hero.hp); if (s.enemies[0].abyss.phase === 'planted') r.planted = true;");
  await until(page, 's.tick % 50 > 40');
  await shoot(page, { path: shotPath('abyss-stomp-windup') });
  await untilRec(page, 'r.planted && r.shake && r.hp === 750');
  await shoot(page, { path: shotPath('abyss-stomp') });
});

test('深淵巨蛛破甲：趴在地上不動，碰到不受傷，地面的三段斬每一段都打得中；時間到站起來', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1180 });
  await game(page, 'hitEnemies(28)');
  await phase(page, 'down');
  const { tick, enemies: [{ x }] } = await state(page);
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.facing === 1 && s.hero.x > 1200');
  await page.keyboard.up('ArrowRight');
  await watch(page, 'const n = r.cuts ??= {}, { hp } = s.enemies[0]; if (r.hp > hp && s.hero.move) n[s.hero.move] = true; r.hp = hp;');
  await xxx(page);
  await until(page, "s.hero.state === 'Idle'");
  expect(Object.keys((await rec(page)).cuts)).toEqual(['x1', 'x2', 'x3']);
  await shoot(page, { path: shotPath('abyss-down') });
  const s = await state(page);
  expect(s.enemies[0]).toMatchObject({ x, outlined: false });
  expect(s.hero.hp).toBe(1000);
  await phase(page, 'rise');
  const up = await state(page);
  expect(up.tick - tick).toBeGreaterThan(290);
  await until(page, "s.enemies[0].abyss.phase === 'stand' && s.enemies[0].outlined");
});

test('深淵巨蛛的天花板落蛛：爬到畫面外打不到，影子之後掉下五隻，平台上方的掉在平台上；落下砸到扣 250', async ({ page }) => {
  await fight(page, { boss: 1440, hero: 900, y: 1580, attacks: true });
  await game(page, 'setBossHp(1400)');
  await watch(page, `
    const b = s.enemies.find((e) => e.abyss);
    if (!b) return;
    (r.phases ??= []).at(-1) === b.abyss.phase || r.phases.push(b.abyss.phase);
    r.most = Math.max(r.most ?? 0, s.enemies.length - 1);
    if (s.drops.length) r.drop = s.drops[0].y;
    for (const e of s.enemies) if (!e.abyss && e.y === 1580) r.onLedge = true;
    if (b.abyss.phase === 'drum') r.high = b.y;
    if (b.abyss.phase === 'plunge' || b.abyss.phase === 'landed') r.hp = Math.min(r.hp ?? 9999, s.hero.hp);
  `);
  await page.keyboard.press('3');
  await untilRec(page, 'r.phases?.includes("climb")');
  await shoot(page, { path: shotPath('abyss-climb') });
  await untilRec(page, 'r.drop && r.onLedge');
  expect((await rec(page)).drop).toBe(1580);
  await game(page, 'placeHero(2300, 1980)');
  await phase(page, 'drum');
  await shoot(page, { path: shotPath('abyss-drops') });
  await phase(page, 'aim');
  // 站到影子上等牠落下
  await page.keyboard.press('3');
  await game(page, 'placeHero(1440, 1980)');
  await game(page, 'setHp(1000)');
  await shoot(page, { path: shotPath('abyss-aim') });
  await untilRec(page, 'r.phases.includes("landed")');
  await shoot(page, { path: shotPath('abyss-landed') });
  await untilRec(page, 'r.phases.at(-1) === "stand"');
  const r = await rec(page);
  expect(r.phases.join()).toMatch(/center,climb,drum,aim,plunge,landed,stand/);
  expect(r.most).toBe(5);
  expect(r.high).toBe(FLOOR - 1220);
  expect(r.hp).toBeLessThanOrEqual(750);
});

test('打倒深淵巨蛛：場上的蜘蛛一起倒下，鏡頭拉近牠；演完開門、換回音樂，進門就過關', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1200 });
  for (const x of [900, 2000]) await game(page, `spawn('mine_spider', ${x}, false, 1980)`);
  await until(page, 's.enemies.length === 3');
  await watch(page, 'if (s.ko) { r.t = s.ko.t; if (s.ko.t > 60 && s.ko.t < 120) { r.view = s.camera.view; r.boss = s.enemies.find((e) => e.abyss)?.x; } if (s.ko.t > 120) r.left = s.enemies.filter((e) => !e.abyss && e.hp > 0).length; }');
  await game(page, 'setBossHp(0)');
  await untilRec(page, 'r.view');
  await shoot(page, { path: shotPath('abyss-ko') });
  await until(page, "s.ko === null && s.doorOpen && s.enemies.length === 0 && s.music.silken_fumes?.state === 'playing'");
  const r = await rec(page);
  expect(r.left).toBe(0);
  expect(r.view.bottom).toBeLessThanOrEqual(2160.5);
  expect(r.view.left).toBeLessThan(r.boss - 300);
  expect(r.view.right).toBeGreaterThan(r.boss + 300);
  // 鏡頭回到主角身上，還是上下左右都跟
  await until(page, 's.camera.zoom === 1 && s.camera.view.bottom === 2160');
  await game(page, 'placeHero(2700, 1980)');
  await until(page, "s.hero.x === 2700 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
  await until(page, 's.complete');
});

test('被深淵巨蛛打倒：從巢穴重來，HP 全滿、MP 是進來時的值，巨蛛回到滿血、還沒開戰', async ({ page }) => {
  await ready(page, '?stage=mine-1&map=4');
  await game(page, 'enter(3, 500, 120)');
  await until(page, "s.map === 3 && s.hero.hp === 500 && s.hero.state === 'Idle'");
  await game(page, 'placeHero(700, 1980)');
  await until(page, "s.fight.state === 'on'");
  await game(page, 'setBossHp(1000)');
  await pressOnce(page, '1', 's.hero.mp === 300');
  // 站著不動，等牠咬
  await game(page, 'setHp(1)');
  await until(page, 's.gameOver !== null');
  await retry(page);
  await until(page, "s.map === 3 && s.gameOver === null && s.hero.hp === 1000 && s.fight.state === 'waiting'");
  const { hero, enemies } = await state(page);
  expect(hero.x).toBe(240);
  expect(hero.mp).toBeGreaterThanOrEqual(120);
  expect(hero.mp).toBeLessThan(130);
  expect(enemies.map((e: any) => [!!e.abyss, e.hp])).toEqual([[true, 2800]]);
});

test('彈回去的黏網打到深淵巨蛛：只是濺開，牠沒有被纏住', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1000 });
  await game(page, 'hitEnemies(28)');
  await phase(page, 'down');
  await game(page, "spawn('mine_spider', 1480, false, 1980)");
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.press('3');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.facing === 1');
  await page.keyboard.up('ArrowRight');
  await watch(page, `
    const web = s.bullets.find((b) => b.reflected);
    if (web) r.back = web.x;
    if (r.back && s.bullets.length === 0) r.gone ??= s.enemies.map((e) => [!!e.abyss, e.webbed]);
    if (!r.threw && s.bullets.length) r.threw = true;
  `);
  await game(page, 'enemyAttacks(true)');
  await untilRec(page, 'r.threw');
  await page.keyboard.press('d');
  await untilRec(page, 'r.gone');
  const { back, gone } = await rec(page);
  // 消失的地方在巨蛛的頭（中心在牠前方 290）附近
  expect(Math.abs(back - 1210)).toBeLessThan(160);
  expect(gone).toEqual([[true, false], [false, false]]);
});
