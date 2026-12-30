import { expect, test, type Page } from '@playwright/test';
import { ENEMIES } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, retry, shoot, shootFailure, shootFrozen, state, until, untilRec, watch, xxx } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const FLOOR = 1980;
const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
const phase = (page: Page, name: string) => until(page, `s.enemies[0]?.abyss?.phase === '${name}'`);

/** 走過開戰的地方之後，跳過巨蛛進場 */
async function skipEntrance(page: Page) {
  await until(page, 's.entrance');
  await pressOnce(page, 'Escape', "s.fight.state === 'on' && !s.entrance");
}

/** 進巢穴、開戰，巨蛛在 boss、主角站在 hero。attacks＝牠會不會出招 */
async function fight(page: Page, { boss, hero, y = FLOOR, attacks = false }: { boss: number; hero: number; y?: number; attacks?: boolean }) {
  await ready(page, '?stage=mine-1&map=4&boss=1');
  await game(page, 'enemyAttacks(false)');
  await until(page, "s.fight.state === 'waiting' && s.hero.state === 'Idle'");
  await game(page, 'placeHero(700, 1980)');
  await skipEntrance(page);
  await game(page, `placeBoss(${boss})`);
  await game(page, `placeHero(${hero}, ${y})`);
  if (attacks) await game(page, 'enemyAttacks(true)');
}

test('深淵巨蛛進場到一半按 Esc：馬上站在定位開戰，腳跟著身體一起過去', async ({ page }) => {
  await ready(page, '?stage=mine-1&map=4');
  await game(page, 'enemyAttacks(false)');
  await page.keyboard.down('ArrowRight');
  await until(page, "s.entrance && s.enemies[0].abyss.phase === 'enter' && s.enemies[0].x < 2400");
  await page.keyboard.up('ArrowRight');
  // 從頭走完要將近 280 個 tick。按下到開戰在網頁裡算：不受來回的延遲影響
  await watch(page, `
    if (r.at === undefined) {
      r.at = s.tick;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27 }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27 }));
    }
    if (s.fight.state === 'on') r.on ??= s.tick;
  `);
  await untilRec(page, 'r.on');
  const { at, on } = await rec(page);
  console.log(`按下 Esc 後 ${on - at} 個 tick 開戰`);
  expect(on - at).toBeLessThan(30);
  const s = await state(page);
  const { x, abyss } = s.enemies[0];
  expect(x - s.hero.x).toBeLessThan(ENEMIES.abyss_spider.enter.to + 1);
  for (const f of abyss!.feet) expect(Math.abs(f.x - x)).toBeLessThan(650);
  await shoot(page, { path: shotPath('abyss-skip') });
});

for (const [name, from] of [['後仰蓄力', 5], ['咆哮到一半', 60], ['站回去', 120]] as const)
  test(`深淵巨蛛${name}時按 Esc：半秒內開戰，吼聲停止，腳站在身體底下`, async ({ page }) => {
    await ready(page, '?stage=mine-1&map=4&boss=1');
    await game(page, 'enemyAttacks(false)');
    await until(page, "s.fight.state === 'waiting' && s.hero.state === 'Idle'");
    // 在網頁裡看到那一刻就按：不受來回的延遲影響
    await watch(page, `
      const { phase, t } = s.enemies[0].abyss;
      if (phase === 'roar' && t >= ${from} && r.at === undefined) {
        r.at = s.tick;
        r.phase = [phase, t];
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27 }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27 }));
      }
      if (r.at !== undefined && s.fight.state === 'on') r.on ??= s.tick;
      if (r.on && s.tick > r.on + 40 && !r.end) r.end = { rings: s.rings, sound: s.spiderSound, abyss: s.enemies[0].abyss, x: s.enemies[0].x, paused: s.paused, played: s.sounds.spider_intro?.length ?? 0 };
    `);
    await game(page, 'placeHero(700, 1980)');
    await untilRec(page, 'r.end');
    const r = await rec(page);
    expect(r.on - r.at).toBeLessThan(30);
    expect(r.end).toMatchObject({ rings: 0, sound: null, paused: false, abyss: { phase: 'stand' } });
    expect(r.end.played).toBeLessThanOrEqual(1);
    for (const f of r.end.abyss.feet) expect(Math.abs(f.x - r.end.x)).toBeLessThan(650);
  });

test('深淵巨蛛進場：走到一個地方就停住，牠從畫面外一步一震地走進來，走到定位咆哮，吼完才有音樂、名字與血條；之後鏡頭跟著主角', async ({ page }) => {
  await ready(page, '?stage=mine-1&map=4');
  await until(page, "s.fight.state === 'waiting' && s.fight.name === '' && s.hero.x === 240 && s.hero.state === 'Idle'");
  // 牠的腳最前面到腳底中心 550 px：開戰前整隻都在畫面外
  await watch(page, `
    const b = s.enemies[0], on = s.fight.state === 'on';
    if (!s.entrance && !on) r.peek = Math.min(r.peek ?? 9999, b.x - 550 - s.camera.view.right);
    if (s.entrance) {
      r.from ??= s.tick;
      if (b.abyss.phase === 'enter' || b.abyss.phase === 'roar') {
        r.stood ??= s.hero.x;
        r.moved = Math.max(r.moved ?? 0, Math.abs(s.hero.x - r.stood));
        r.hp = Math.min(r.hp ?? 9999, s.hero.hp);
        r.hud ||= s.fight.name !== '' || !!s.music.hundred_legs;
        r.quiet = Object.keys(s.music).length === 0;
      }
      if (b.abyss.phase === 'roar') {
        r.roar ??= s.tick - b.abyss.t;
        r.shook ||= s.shaking;
        r.rings = Math.max(r.rings ?? 0, s.rings);
        if (b.abyss.t > 45 && !r.frozen) { r.frozen = true; window.__game.pause(); }
      }
      if (b.abyss.phase === 'enter') {
        r.gap ??= b.x - 550 - s.camera.view.right;
        if (s.shaking && !r.was) r.shakes = (r.shakes ?? 0) + 1;
        r.was = s.shaking;
        r.steps = s.sounds.large_monster_impact?.length;
      }
    }
    if (on) { r.to ??= s.tick; r.left ??= s.rings; r.intro ??= s.sounds.spider_intro?.length; }
  `);
  await page.keyboard.press('3');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.entrance && s.enemies[0].x < 1700');
  await shoot(page, { path: shotPath('abyss-enter') });
  await shootFrozen(page, 'abyss-roar');
  // 關卡停住會放開按著的鍵：重新按住
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await untilRec(page, 'r.to');
  const seen = await rec(page);
  expect(seen.peek).toBeGreaterThan(0);
  expect(seen.gap).toBeGreaterThan(0);
  expect(seen.moved).toBe(0);
  expect(seen.stood).toBeLessThan(900);
  expect(seen.hud).toBe(false);
  expect(seen.quiet).toBe(true);
  expect([seen.shakes, seen.steps]).toEqual([5, 5]);
  expect(seen).toMatchObject({ hp: 1000, shook: true, intro: 1, rings: 4, left: 0 });
  // 吼約 2.4 秒；開戰的那一刻是每幀看一次，多留幾個 tick
  expect(Math.abs(seen.to - seen.roar - 144)).toBeLessThan(12);
  expect((seen.to - seen.from) / 60).toBeGreaterThan(4);
  await until(page, "s.fight.state === 'on' && s.fight.name === '深淵巨蛛' && s.music.hundred_legs?.state === 'playing' && !s.music.silken_fumes");
  await until(page, 's.hero.x > 1500 && s.camera.view.left > 300');
  await page.keyboard.up('ArrowRight');
  // 上了平台，鏡頭跟著往上
  await game(page, 'enemyAttacks(false)');
  await game(page, 'placeHero(360, 1510)');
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
  await watch(page, 'if (s.hero.hp < 1000) r.hp ??= s.hero.hp;');
  await shoot(page, { path: shotPath('abyss-bite-windup') });
  await untilRec(page, 'r.hp');
  expect((await rec(page)).hp).toBe(880);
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
  await watch(page, "if (s.shaking) r.shake = true; r.clear = r.frozen && !s.dust.length; if (!r.frozen && s.dust[0]?.t >= 8) { r.frozen = true; window.__game.pause(); } if (s.enemies[0].abyss.phase === 'stand') r.done = true; r.hp = Math.min(r.hp ?? 9999, r.done ? 9999 : s.hero.hp); if (s.enemies[0].abyss.phase === 'planted') r.planted = true;");
  await until(page, 's.tick % 50 > 40');
  await shoot(page, { path: shotPath('abyss-stomp-windup') });
  // 塵一出來就定格，機器慢的時候才不會看之前就散完了
  await untilRec(page, 'r.planted && r.shake && r.hp === 750 && r.frozen');
  await shoot(page, { path: shotPath('abyss-stomp') });
  // 塵在前腳踩下的地方，不擋住主角；關卡停住時跟著停，之後散完就沒有了
  const { dust, enemies: [{ x, facing }] } = await state(page);
  expect(dust).toHaveLength(1);
  expect(dust[0]).toMatchObject({ width: 300, behindHero: true });
  expect(dust[0].x).toBeCloseTo(x + facing * 405, 0);
  await page.waitForTimeout(100);
  expect((await state(page)).dust).toEqual(dust);
  await resumeGame(page);
  await untilRec(page, 'r.clear');
});

test('深淵巨蛛破甲：趴在地上不動，碰到不受傷，地面的三段斬每一段都打得中；時間到站起來', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1180 });
  // 每個階段從第幾個 tick 開始，在網頁裡記：電腦慢的時候，等到牠趴下才回頭問時間，已經過了好幾步
  await watch(page, 'const n = r.cuts ??= {}, { hp, abyss } = s.enemies[0]; r[abyss.phase] ??= s.tick; if (r.hp > hp && s.hero.move) n[s.hero.move] = true; r.hp = hp;');
  await game(page, 'hitEnemies(28)');
  await phase(page, 'down');
  const { enemies: [{ x }] } = await state(page);
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.facing === 1 && s.hero.x > 1200');
  await page.keyboard.up('ArrowRight');
  await xxx(page);
  await until(page, "s.hero.state === 'Idle'");
  expect(Object.keys((await rec(page)).cuts)).toEqual(['x1', 'x2', 'x3']);
  await shoot(page, { path: shotPath('abyss-down') });
  const s = await state(page);
  expect(s.enemies[0]).toMatchObject({ x, outlined: false });
  expect(s.hero.hp).toBe(1000);
  await phase(page, 'rise');
  const { down, rise } = await rec(page);
  expect(rise - down).toBeGreaterThan(290);
  await until(page, "s.enemies[0].abyss.phase === 'stand' && s.enemies[0].outlined");
});

test('深淵巨蛛的天花板落蛛：蹲下、跳到畫面外打不到，影子之後掉下四隻，平台上方的掉在平台上；落下砸到扣 250', async ({ page }) => {
  await fight(page, { boss: 1440, hero: 360, y: 1510, attacks: true });
  await game(page, 'setBossHp(1400)');
  await watch(page, `
    const b = s.enemies.find((e) => e.abyss);
    if (!b) return;
    (r.phases ??= []).at(-1) === b.abyss.phase || r.phases.push(b.abyss.phase);
    // 影子和塵都只出現一下子：一出現就定格，機器慢的時候才不會錯過
    const hold = (name, now) => { if (now && !r[name]) { r[name] = true; window.__game.pause(); } };
    hold('dropping', s.hero.x === 2300 && s.drops.length);
    hold('dusty', s.dust.some((d) => d.width === 900 && d.t >= 8));
    r.most = Math.max(r.most ?? 0, s.enemies.length - 1);
    if (s.drops.length) r.drop = s.drops[0].y;
    for (const e of s.enemies) if (!e.abyss && e.y === 1510) r.onLedge = true;
    if (b.abyss.phase === 'drum') r.high = b.y;
    (r.silk ??= {})[b.abyss.phase] = s.bossSilk;
    for (const d of s.dust) (r.dust ??= {})[d.width] ??= b.abyss.phase;
    if (b.abyss.phase === 'plunge' || b.abyss.phase === 'landed') r.hp = Math.min(r.hp ?? 9999, s.hero.hp);
  `);
  await page.keyboard.press('3');
  await untilRec(page, 'r.phases?.includes("crouch")');
  await shoot(page, { path: shotPath('abyss-crouch') });
  await untilRec(page, 'r.drop && r.onLedge');
  expect((await rec(page)).drop).toBe(1510);
  await game(page, 'placeHero(2300, 1980)');
  await untilRec(page, 'r.dropping');
  await shoot(page, { path: shotPath('abyss-drops') });
  await resumeGame(page);
  await phase(page, 'aim');
  // 站到影子上等牠落下
  await page.keyboard.press('3');
  await game(page, 'placeHero(1440, 1980)');
  await game(page, 'setHp(1000)');
  await shoot(page, { path: shotPath('abyss-aim') });
  await untilRec(page, 'r.dusty');
  await shoot(page, { path: shotPath('abyss-landed') });
  await resumeGame(page);
  await untilRec(page, 'r.phases.at(-1) === "stand"');
  const r = await rec(page);
  expect(r.phases.join()).toMatch(/center,crouch,leap,drum,aim,plunge,landed,stand/);
  expect(r.most).toBe(4);
  // 只有落下之前才有蛛絲，落地就清掉
  expect(r.silk).toMatchObject({ crouch: 0, drum: 0, aim: 7, plunge: 0, landed: 0, stand: 0 });
  expect(r.dust[900]).toBe('landed');
  expect(r.high).toBe(FLOOR - 1220);
  expect(r.hp).toBeLessThanOrEqual(750);
});

test('打倒深淵巨蛛：場上的蜘蛛一起倒下，鏡頭拉近牠；演完開門、換回音樂，進門就過關', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1200 });
  for (const x of [900, 2000]) await game(page, `spawn('mine_spider', ${x}, false, 1980)`);
  await until(page, 's.enemies.length === 3');
  await watch(page, 'if (s.ko && s.spiderSound === "playing" && !r.pressed) { r.pressed = true; for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13 })); } if (s.ko) { r.sounds ??= [s.sounds.ko_creature?.length, s.sounds.spider_ko?.length]; r.t = s.ko.t; if (s.ko.t > 60 && s.ko.t < 120) { r.view = s.camera.view; r.boss = s.enemies.find((e) => e.abyss)?.x; } if (s.ko.t > 120) r.left = s.enemies.filter((e) => !e.abyss && e.hp > 0).length; }');
  await game(page, 'setBossHp(0)');
  // 演出中暫停，叫聲跟著停。牠只叫 2 秒，所以一開始就在網頁裡按
  await until(page, "s.paused && s.spiderSound === 'paused'");
  await pressOnce(page, 'Escape', '!s.paused');
  await untilRec(page, 'r.view');
  await shoot(page, { path: shotPath('abyss-ko') });
  await until(page, "s.ko === null && s.doorOpen && s.enemies.length === 0 && s.music.silken_fumes?.state === 'playing'");
  const r = await rec(page);
  expect(r.sounds).toEqual([1, 1]);
  expect(r.left).toBe(0);
  expect(r.view.bottom).toBeLessThanOrEqual(2160.5);
  expect(r.view.left).toBeLessThan(r.boss - 300);
  expect(r.view.right).toBeGreaterThan(r.boss + 300);
  // 鏡頭回到主角身上，還是上下左右都跟
  await until(page, 's.camera.zoom === 1 && s.camera.view.bottom === 2160');
  await game(page, 'placeHero(2520, 1980)');
  await until(page, "s.hero.x === 2520 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
  await until(page, 's.complete');
});

test('打倒深淵巨蛛的那一刻，已經飛到面前的黏網：演出中穿過去，演完也沒有被纏住', async ({ page }) => {
  await fight(page, { boss: 2600, hero: 900 });
  await game(page, "spawn('mine_spider', 1400, false, 1980)");
  // 球快碰到主角的那一刻才打倒牠；等到球落地，才算真的穿過去了
  await watch(page, `
    const near = s.bullets.some((b) => Math.hypot(b.x - s.hero.x, b.y - s.hero.y + 100) < 170);
    if (near && !r.hit) { r.hit = true; r.before = s.hero.web.on; window.__game.setBossHp(0); }
    if (s.ko) { r.webbed ||= s.hero.web.on; r.gone ||= s.bullets.length === 0; r.played = true; }
    else if (r.played) r.after ??= s.hero.web.on;
  `);
  await game(page, 'enemyAttacks(true)');
  await game(page, 'readyAttacks()');
  await untilRec(page, 'r.after !== undefined');
  const { before, webbed, gone, after } = await rec(page);
  expect({ before, webbed, gone, after }).toEqual({ before: false, webbed: false, gone: true, after: false });
});

// 從牠前面、後面、靠牆的地方；牠會走動，也會轉身
for (const [boss, hero, key] of [[1500, 1000, 'ArrowRight'], [1500, 1150, 'ArrowRight'], [1500, 1850, 'ArrowLeft'], [500, 900, 'ArrowLeft'], [2380, 2000, 'ArrowRight']] as const)
  test(`空中的裂空刃穿得過深淵巨蛛：牠在 ${boss}、從 ${hero} 往${key === 'ArrowRight' ? '右' : '左'}衝，停在另一邊，不會撞到牠`, async ({ page }) => {
    await fight(page, { boss, hero: 1440 });
    await pressOnce(page, '1', 's.hero.mp === 300');
    // 主角先站遠一點，等牠轉過來
    await game(page, `placeHero(${boss + Math.sign(hero - boss) * 900}, 1980)`);
    await until(page, `s.enemies[0].facing === ${Math.sign(hero - boss)} && s.enemies[0].abyss.phase === 'stand'`);
    await game(page, `placeBoss(${boss})`);
    // 懸在牠身體的高度出招
    await page.keyboard.down(key);
    await game(page, `placeHero(${hero}, 1560)`);
    await watch(page, "const h = s.hero, b = s.enemies[0]; if (h.move === 'c_dash') r.dashed = true; else if (r.dashed) r.end ??= { x: h.x, boss: b.x }; if (r.end) r.n = (r.n ?? 0) + 1;");
    await page.keyboard.press('c');
    await untilRec(page, 'r.dashed');
    await page.keyboard.up(key);
    await untilRec(page, 'r.end');
    const { end } = await rec(page);
    const dir = key === 'ArrowRight' ? 1 : -1;
    expect(dir * (end.x - end.boss)).toBeGreaterThan(280);
    await until(page, "s.hero.state === 'Idle'");
    expect((await state(page)).hero.hp).toBe(1000);
  });

test('深淵巨蛛趴著時：連續技接裂空刃、再按 X，停在原地接著砍，不會穿到牠身後', async ({ page }) => {
  await fight(page, { boss: 1500, hero: 1130 });
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.facing === 1');
  await page.keyboard.up('ArrowRight');
  await game(page, 'hitEnemies(28)');
  await phase(page, 'down');
  await watch(page, 'if (s.enemies[0].abyss.phase === "down") { r.x = s.hero.x; r.far = Math.max(r.far ?? 0, s.hero.x); r.dashes = s.hero.move === "c_dash" ? (r.dashes ?? 0) + (r.was ? 0 : 1) : (r.dashes ?? 0); r.was = s.hero.move === "c_dash"; } r.hp = s.hero.hp;');
  // 在網頁裡每幀看招式按鍵：X1、X2 按 X，X3 按 C，突刺打中、命中停頓中才按 X
  await page.evaluate(() => new Promise<void>((done) => {
    const w = window as any;
    const tap = (key: string, code: string, keyCode: number) => ['keydown', 'keyup'].forEach((type) => window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode } as KeyboardEventInit)));
    let last = '';
    const loop = () => {
      const { hero, enemies } = w.__game.getState();
      if (enemies[0].abyss.phase !== 'down') return done();
      const now = hero.move ?? '';
      if (now === 'c_dash' ? hero.frame.endsWith('c_dash_01') : now !== last || now === '') now === 'x3' ? tap('c', 'KeyC', 67) : tap('x', 'KeyX', 88);
      last = now;
      requestAnimationFrame(loop);
    };
    loop();
  }));
  const { far, dashes, hp } = await rec(page);
  expect(dashes).toBeGreaterThanOrEqual(3);
  // 牠的中心在 1500 附近：一直待在前半身這一側
  expect(far).toBeLessThan((await state(page)).enemies[0].x);
  expect(hp).toBe(1000);
});

test('被深淵巨蛛打倒：從巢穴重來，HP 全滿、MP 是進來時的值，巨蛛回到滿血、還沒開戰', async ({ page }) => {
  await ready(page, '?stage=mine-1&map=4');
  await game(page, 'enter(3, 500, 120)');
  await until(page, "s.map === 3 && s.hero.hp === 500 && s.hero.state === 'Idle'");
  await game(page, 'placeHero(700, 1980)');
  await skipEntrance(page);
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
