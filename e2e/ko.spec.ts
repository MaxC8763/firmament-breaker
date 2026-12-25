import { expect, test, type Page } from '@playwright/test';
import { pressOnce, ready, rec, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 三隻頭目：從頭目前面開始的網址、開戰的音樂、這一關的音樂 */
const BOSSES = {
  rabbit_chief: { query: '?stage=forest-1&map=3&boss=1', fight: 'horn_rush', stage: 'sunbeam_dash' },
  void_rabbit: { query: '?stage=forest-2&map=3&boss=1', fight: 'distorted_life', stage: 'sunbeam_dash' },
  slime_king: { query: '?stage=forest-3&map=1&boss=1', fight: 'distorted_life', stage: 'obsidian_pulse' },
} as const;

/** 開戰、鏡頭鎖好；頭目不出招 */
async function startFight(page: Page, boss: keyof typeof BOSSES) {
  await ready(page, BOSSES[boss].query);
  await game(page, 'enemyAttacks(false)');
  await game(page, 'placeHero(2250)');
  await until(page, `s.fight.state === 'on' && s.cameraX === 1920 && s.music.${BOSSES[boss].fight}?.state === 'playing'`);
}

for (const boss of ['rabbit_chief', 'void_rabbit', 'slime_king'] as const) {
  test(`打倒 ${boss}：音樂馬上停、HUD 收起來，3 秒後才解除場地、開門、換回關卡的音樂`, async ({ page }) => {
    await startFight(page, boss);
    await game(page, 'oneTickPerFrame(true)');
    await watch(page, `
      if (s.ko) {
        r.last = s.ko.t;
        r.music = (r.music ?? 0) + Object.keys(s.music).length;
        r.hud = r.hud || s.hud;
        r.open = r.open || s.doorOpen || s.fight.state !== 'on' || s.bounds.left !== 1944;
      } else if (r.last !== undefined) r.done ??= { door: s.doorOpen, hud: s.hud, fight: s.fight, left: s.bounds.left, music: Object.keys(s.music) };
    `);
    await game(page, 'setBossHp(0)');
    await untilRec(page, 'r.done');
    expect(await rec(page)).toEqual({
      last: 179,
      music: 0,
      hud: false,
      open: false,
      done: { door: true, hud: true, fight: { state: 'over', name: '' }, left: 24, music: [BOSSES[boss].stage] },
    });
  });
}

test('演出中碰到敵人不扣血；按住 Z、連按 X，結束的瞬間不會跳也不會出招', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  // 按住 Z：先跳一次，落地之後還按著
  await page.keyboard.down('z');
  await until(page, "s.hero.state === 'Air'");
  await until(page, "s.hero.state === 'Idle'");
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    if (s.ko) {
      if (!r.started) { r.started = true; window.__game.spawn('horned_rabbit', s.hero.x + 10); }
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 }));
      r.touched = r.touched || s.enemies.some((e) => e.kind === 'horned_rabbit' && Math.abs(e.x - s.hero.x) < 60);
      r.hp = s.hero.hp;
    } else if (r.started) {
      r.after = (r.after ?? 0) + 1;
      if (r.after <= 12) r.acted = r.acted || s.hero.move !== null || s.hero.state === 'Air';
    }
  `);
  await game(page, 'setBossHp(0)');
  await untilRec(page, 'r.after > 12');
  const r = await rec(page);
  expect(r).toMatchObject({ touched: true, hp: 1000, acted: false });
  await page.keyboard.up('z');
  // 之後照常操作
  await pressOnce(page, 'x', "s.hero.move === 'x1'");
});

test('主角已經倒下時打倒頭目：沒有演出，照樣從入口重來', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await game(page, 'enemyAttacks(true)');
  await watch(page, `
    r.ko = r.ko || s.ko !== null;
    if (s.hero.state === 'Dead' && !r.killed) { r.killed = true; window.__game.setBossHp(0); }
    if (r.killed && s.fight.state === 'waiting') r.again = true;
  `);
  await game(page, 'setHp(1)');
  await untilRec(page, 'r.again');
  expect((await rec(page)).ko).toBe(false);
  expect(await state(page)).toMatchObject({ hero: { hp: 1000 }, ko: null });
});

test('在門前打倒頭目的同一刻按 ↑：先播完演出，不會直接過關', async ({ page }) => {
  await startFight(page, 'slime_king');
  await game(page, 'placeHero(3680)');
  await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
  await watch(page, `
    if (r.at === undefined) {
      r.at = s.tick;
      window.__game.setBossHp(0);
      r.open = window.__game.getState().doorOpen;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 }));
    }
    if (s.ko) r.last = s.ko.t;
    if (s.complete) r.early = true;
    if (r.last > 60 && !s.ko) r.done = true;
  `);
  await untilRec(page, 'r.done || r.early');
  expect(await rec(page)).toMatchObject({ open: false, done: true });
  await pressOnce(page, 'ArrowUp', 's.complete');
});
