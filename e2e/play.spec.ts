import { expect, test } from '@playwright/test';
import { HERO } from '../src/data/tuning';
import { shotPath } from './env';
import { state, until, watch, rec, untilRec, pressOnce, doubleTap, xxx, CLOSE_ENOUGH, freezeWhenWaveFlies, shoot, shootFrozen, ready, soundTicks, walkRightUntil, shootFailure } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });

test.beforeEach(({ page }) => ready(page));
test.afterEach(shootFailure);

test('連按兩下 → 跑，鏡頭跟著主角捲動；放開後滑行一小段才停', async ({ page }) => {
  // 先開無敵：會跑過第一隻小兵，被撞到就不跑了
  await pressOnce(page, '3', 's.hero.invincible');
  await doubleTap(page, 'ArrowRight');
  expect((await state(page)).hero.vx).toBe(HERO.runSpeed);
  // 跑過 x＝1600 的那一幀就在網頁裡放開，再記下滑行：等 Playwright 一來一回的話，機器忙時主角會先跑到右牆，撞牆就不滑了
  await watch(page, `
    if (!r.released && s.hero.x > 1600) {
      r.released = { cameraX: s.cameraX, screenX: s.hero.x - s.cameraX };
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }));
    }
    if (r.released && s.hero.state === 'Slide' && r.from === undefined) r.from = s.hero.x;
    if (r.from !== undefined && s.hero.state === 'Idle') r.to = s.hero.x;
  `);
  await untilRec(page, 'r.to !== undefined');
  await page.keyboard.up('ArrowRight');
  const { released, from, to } = await rec(page);
  expect(released.cameraX).toBeGreaterThan(0);
  // 主角留在畫面裡
  expect(released.screenX).toBeGreaterThan(0);
  expect(released.screenX).toBeLessThan(1920);
  await shoot(page, { path: shotPath('play-run') });
  console.log(`放開後滑了 ${Math.round(to - from)} px`);
  expect(to).toBeGreaterThan(from);
});

test('往右跑時鏡頭往前移，看得到比較遠的前方；停下來就移回去，走路不移', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await page.evaluate(() => void (window as any).__game.placeHero(1000));
  await page.evaluate(() => void (window as any).__game.oneTickPerFrame(true));
  /** 主角離畫面中心多遠（正的＝在中心右邊） */
  const ahead = 's.hero.x - s.cameraX - 960';
  await doubleTap(page, 'ArrowRight');
  await until(page, 's.hero.x > 2200');
  const running = await page.evaluate(`(() => { const s = window.__game.getState(); return ${ahead}; })()`);
  await page.keyboard.up('ArrowRight');
  await until(page, `s.hero.state === 'Idle' && Math.abs(${ahead}) < 2`);
  // 走路照舊：鏡頭落在後面一點
  await watch(page, `if (s.hero.state === 'Walk') { r.n = (r.n ?? 0) + 1; r.ahead = ${ahead}; }`);
  await page.keyboard.down('ArrowLeft');
  await untilRec(page, 'r.n > 60');
  await page.keyboard.up('ArrowLeft');
  const walking = (await rec(page)).ahead;
  console.log(`跑步時主角在畫面中心後方 ${-Math.round(running as number)} px；往左走時在中心前方 ${-Math.round(walking)} px`);
  expect(running).toBeLessThanOrEqual(-90);
  expect(running).toBeGreaterThanOrEqual(-120);
  expect(walking).toBeLessThan(-20);
  expect(walking).toBeGreaterThan(-36);
});

test('跑步中按 ←＋X：當下轉身出招，往原來的方向滑一小段才停', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await doubleTap(page, 'ArrowRight');
  // 換方向和出招在網頁裡同一幀按下；每幀只跑一個 tick，轉身後第 6 個 tick 定格拍照
  await watch(page, `
    const key = (type, key, code, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode }));
    if (!r.from && s.hero.x > 500) {
      window.__game.oneTickPerFrame(true);
      key('keyup', 'ArrowRight', 'ArrowRight', 39);
      key('keydown', 'ArrowLeft', 'ArrowLeft', 37);
      key('keydown', 'x', 'KeyX', 88);
      key('keyup', 'ArrowLeft', 'ArrowLeft', 37);
      key('keyup', 'x', 'KeyX', 88);
      r.from = { x: s.hero.x, tick: s.tick };
    }
    if (r.from && s.hero.move === 'x1') {
      r.facing ??= s.hero.facing;
      r.to = s.hero.x;
      if (!r.frozen && s.tick >= r.from.tick + 7) { r.frozen = true; window.__game.pause(); }
    }
    if (r.to && s.hero.move === null) r.done = true;
  `);
  await shootFrozen(page, 'play-turn-slash');
  await untilRec(page, 'r.done');
  await page.keyboard.up('ArrowRight');
  const { from, to, facing } = await rec(page);
  console.log(`轉身出招後往右滑了 ${Math.round(to - from.x)} px`);
  expect(facing).toBe(-1);
  expect(to - from.x).toBeGreaterThan(40);
  expect(to - from.x).toBeLessThan(100);
});

test('跑步放開後按 Z：帶著滑行的速度往前跳，落地接著滑到停', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await doubleTap(page, 'ArrowRight');
  // 放開後看到滑行的那一幀按 Z，會落在前方的平台上；每幀只跑一個 tick，落地後的滑行才不會漏看
  await watch(page, `
    const key = (type, key, code, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode }));
    if (!r.released && s.hero.x > 500) {
      window.__game.oneTickPerFrame(true);
      key('keyup', 'ArrowRight', 'ArrowRight', 39);
      r.released = true;
    }
    if (r.released && !r.from && s.hero.state === 'Slide') {
      key('keydown', 'z', 'KeyZ', 90);
      r.from = s.hero.x;
    }
    if (r.from && s.hero.state === 'Air') r.air = true;
    if (r.air && !r.landed && s.hero.state !== 'Air') r.landed = { x: s.hero.x, state: s.hero.state };
    if (r.landed && s.hero.state === 'Idle') r.to = s.hero.x;
  `);
  await untilRec(page, 'r.to');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'z', code: 'KeyZ', keyCode: 90 } as KeyboardEventInit)));
  await page.keyboard.up('ArrowRight');
  const { from, landed, to } = await rec(page);
  console.log(`空中往前 ${Math.round(landed.x - from)} px，落地後再滑 ${Math.round(to - landed.x)} px`);
  expect(landed.x - from).toBeGreaterThan(400);
  expect(landed.state).toBe('Slide');
  expect(to - landed.x).toBeGreaterThan(100);
});

test('按住 Z 起跳，腳底最高離地 300 px（±10）', async ({ page }) => {
  await watch(page, `
    r.top = Math.min(r.top ?? Infinity, s.hero.y);
    if (s.hero.state === 'Air') r.air = true;
    if (r.air && s.hero.state === 'Idle') r.landed = true;
  `);
  await page.keyboard.down('z');
  await untilRec(page, 'r.landed');
  await page.keyboard.up('z');
  const { groundY } = await state(page);
  const rise = groundY - (await rec(page)).top;
  console.log(`跳躍高度 ${rise.toFixed(1)} px`);
  expect(Math.abs(rise - 300)).toBeLessThanOrEqual(10);
});

test('空中按 X 顯示空中版的動作，地面按 X 照舊顯示地面版；揮空也有揮劍音效', async ({ page }) => {
  // 每幀記下 X1 顯示的格：腳底離地超過 40 px 的算空中。空中那一下在網頁裡按：Playwright 一來一回，主角可能已經落地
  await watch(page, `
    if (!r.airX && s.hero.y < s.groundY - 150) {
      r.airX = true;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 }));
    }
    if (s.hero.move === 'x1') (r[s.hero.y < s.groundY - 40 ? 'air' : 'ground'] ??= []).push(s.hero.frame);
  `);
  await page.keyboard.press('x');
  await untilRec(page, 'r.ground?.length > 0');
  await until(page, "s.hero.state === 'Idle'");
  await page.keyboard.down('z');
  await untilRec(page, 'r.air?.length > 0');
  await page.keyboard.up('z');
  await until(page, "s.hero.state === 'Idle'");
  const { ground, air } = await rec(page);
  console.log(`地面 ${ground.length} 幀、空中 ${air.length} 幀，空中的第一格是 ${air[0]}`);
  expect(ground.every((f: string) => f.startsWith('hero/x1/'))).toBe(true);
  expect(air.every((f: string) => f.startsWith('hero/x1_air/'))).toBe(true);
  const { sounds } = await state(page);
  expect(soundTicks(sounds, 'swing_')).toHaveLength(2);
  expect(soundTicks(sounds, 'slash_hit_')).toEqual([]);
});

test('跑步中按 X：第一劍整招顯示滑步版的動作', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await page.evaluate(() => (window as any).__game.oneTickPerFrame(true));
  await watch(page, `
    if (s.hero.move === 'x1') (r.frames ??= {})[s.hero.frame] = true;
    else if (r.frames) r.done = true;
  `);
  await doubleTap(page, 'ArrowRight');
  await page.keyboard.press('x');
  await untilRec(page, 'r.done');
  await page.keyboard.up('ArrowRight');
  expect(Object.keys((await rec(page)).frames)).toEqual([0, 1, 2, 3].map((i) => `hero/run_x1/run_x1_0${i}`));
});

test('XXX：三招依序出完，X3 生成劍氣往前飛 480 px 後消失', async ({ page }) => {
  await watch(page, `
    for (const w of s.waves) r.travel = Math.max(r.travel ?? 0, w.x - w.fromX);
    if (s.wavesSpawned > 0 && s.waves.length === 0) r.gone = true;
  `);
  await xxx(page);
  await untilRec(page, 'r.gone');
  const { travel } = await rec(page);
  console.log(`劍氣飛了 ${travel} px`);
  // 每幀取樣一次，幀率低時一幀最多補跑 6 個 tick（120 px），最後量到的位置可能還差一段
  expect(travel).toBeGreaterThan(340);
  expect(travel).toBeLessThanOrEqual(480);
  expect((await state(page)).wavesSpawned).toBe(1);
  await until(page, "s.hero.state === 'Idle'");
});

test('開機有 3 隻敵人在待機；主角靠近到 600 px 內，小兵朝主角走過來', async ({ page }) => {
  const s = await state(page);
  expect(s.enemies).toHaveLength(3);
  expect(s.enemies.every((e: any) => e.state === 'Idle' && e.y === s.groundY)).toBe(true);
  const first = Math.min(...s.enemies.map((e: any) => e.x));
  await page.keyboard.down('ArrowRight');
  await until(page, "s.enemies.some((e) => e.state === 'Walk')");
  await page.keyboard.up('ArrowRight');
  const t = await state(page);
  const chaser = t.enemies.find((e: any) => e.state === 'Walk');
  expect(chaser.facing).toBe(-1);
  expect(Math.abs(chaser.x - t.hero.x)).toBeLessThanOrEqual(600);
  await until(page, `s.enemies.some((e) => e.x < ${first - 20})`);
  await shoot(page, { path: shotPath('play-grunt') });
});

test('XXX 打倒 1 隻小兵，MP 增加 16–20（斬擊 3 段各 5，加上劍氣 1–5 段各 1）', async ({ page }) => {
  // 先開無敵（作弊鍵 3），免得連段被小兵撞斷；關掉判定框這些開發用的顯示，截乾淨的戰鬥畫面
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, 'Backquote', '!s.devShown');
  const before = await state(page);
  // 劍氣在飛的時候截一張戰鬥畫面（主角、小兵、劍氣、HUD）
  await freezeWhenWaveFlies(page);
  // 走到最近的小兵 400 px 內就停，等它追過來進到斬擊範圍
  await walkRightUntil(page, 's.enemies.some((e) => e.x - s.hero.x < 400)');
  await xxx(page, CLOSE_ENOUGH);
  await shootFrozen(page, 'play-combat');
  await until(page, `s.enemies.length === ${before.enemies.length - 1}`);
  // MP 會自然回復：只看打中敵人回的 MP
  const gained = (await state(page)).mpFromHits - before.mpFromHits;
  console.log(`打倒 1 隻小兵，MP +${gained}`);
  expect(gained).toBeGreaterThanOrEqual(16);
  expect(gained).toBeLessThanOrEqual(20);
});

test('被小兵撞到：HP −50、播一次受傷音效、往後退、硬直結束後恢復行動', async ({ page }) => {
  // 走近小兵後每幀只跑一個 tick，受擊的第一個 tick 才量得到；受擊當下就在網頁裡放開 →，硬直結束時不會又往前走
  await watch(page, `
    if (!r.slow && s.enemies.some((e) => e.hp > 0 && Math.abs(e.x - s.hero.x) < 300)) { r.slow = true; window.__game.oneTickPerFrame(true); }
    if (s.hero.state === 'Hurt' && !r.hurt) {
      r.hurt = { hp: s.hero.hp, x: s.hero.x };
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }));
    }
    if (r.hurt && !r.after && s.hero.state !== 'Hurt') {
      const hurtSounds = Object.entries(s.sounds).filter(([key]) => key.startsWith('hero_hurt_')).flatMap(([, ticks]) => ticks);
      r.after = { x: s.hero.x, state: s.hero.state, hurtSounds };
      window.__game.oneTickPerFrame(false);
    }
  `);
  await page.keyboard.down('ArrowRight');
  await untilRec(page, 'r.hurt');
  await page.keyboard.up('ArrowRight');
  await untilRec(page, 'r.after');
  const { hurt, after } = await rec(page);
  expect(hurt.hp).toBe(950);
  expect(hurt.x - after.x).toBeGreaterThan(80);
  expect(after.state).not.toBe('Dead');
  expect(after.hurtSounds).toHaveLength(1);
  await shoot(page, { path: shotPath('play-hurt') });
});

test('開發模式：作弊鍵 1 MP 全滿、2 HP 全滿、3 無敵（碰到小兵不受傷、不播受傷音效）、` 切換判定框與傷害數字', async ({ page }) => {
  expect((await state(page)).devShown).toBe(true);
  await pressOnce(page, '1', 's.hero.mp === 300');
  await pressOnce(page, '3', 's.hero.invincible');
  // 走到小兵旁邊出 XXX：判定框、傷害數字與段數都畫出來
  await freezeWhenWaveFlies(page);
  await walkRightUntil(page, 's.enemies.some((e) => e.x - s.hero.x < 400)');
  await xxx(page, CLOSE_ENOUGH);
  await shootFrozen(page, 'play-dev');
  // 無敵中往右走過下一隻小兵：一定碰得到，但不受傷、不播受傷音效
  await page.keyboard.down('ArrowRight');
  await until(page, 's.enemies.some((e) => e.hp > 0 && e.x < s.hero.x - 100)');
  await page.keyboard.up('ArrowRight');
  const s = await state(page);
  expect(s.hero.hp).toBe(1000);
  expect(soundTicks(s.sounds, 'hero_hurt_')).toEqual([]);
  // 關掉無敵，往右走到被撞到，再用 2 補滿。受傷的那一幀就在網頁裡記下音效：重甲兵會跟在旁邊，等 Playwright 來讀可能已經又被撞一次
  await watch(page, `if (!r.sounds && s.hero.hp < 1000) r.sounds = s.sounds;`);
  await pressOnce(page, '3', '!s.hero.invincible');
  await page.keyboard.down('ArrowRight');
  await untilRec(page, 'r.sounds');
  await page.keyboard.up('ArrowRight');
  expect(soundTicks((await rec(page)).sounds, 'hero_hurt_')).toHaveLength(1);
  await pressOnce(page, '2', 's.hero.hp === 1000');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await pressOnce(page, 'Backquote', 's.devShown');
});

test('往左跑到地圖左端的牆再放開：撞牆就不滑，幾個 tick 內回到待機', async ({ page }) => {
  await doubleTap(page, 'ArrowLeft');
  // 主角的物理框半寬 30，左牆 24：腳底停在 x＝54
  await until(page, 's.hero.x <= 60');
  // 滑行只會有 1 tick，幀率低時取樣不一定看得到：改記最後一次看到在跑的 tick，和之後第一次看到待機的 tick
  await watch(page, `
    if (s.hero.state === 'Run') r.lastRun = s.tick;
    if (r.lastRun !== undefined && s.hero.state === 'Idle' && r.idle === undefined) r.idle = { tick: s.tick, x: s.hero.x };
  `);
  await page.keyboard.up('ArrowLeft');
  await untilRec(page, 'r.idle !== undefined');
  const { lastRun, idle } = await rec(page);
  console.log(`放開後 ${idle.tick - lastRun} tick 就回到待機`);
  // 沒撞牆的話要滑約 50 tick；一幀最多補跑 6 tick，留兩幀的餘裕
  expect(idle.tick - lastRun).toBeLessThanOrEqual(15);
  expect(idle.x).toBeLessThanOrEqual(60);
});
