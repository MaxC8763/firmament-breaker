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

/** 站在頭目前面，斬擊與突進都打得到；MP 全滿、無敵 */
async function faceBoss(page: Page, boss: keyof typeof BOSSES) {
  await startFight(page, boss);
  await pressOnce(page, '1', 's.hero.mp === 300');
  await pressOnce(page, '3', 's.hero.invincible');
  await page.evaluate(([boss, gap]) => {
    const g = (window as any).__game;
    g.placeHero(g.getState().enemies.find((e: any) => e.kind === boss).x - gap);
  }, [boss, boss === 'slime_king' ? 330 : 200] as const);
  await until(page, "s.hero.state === 'Idle'");
}

/**
 * 一直按 key，出到 move 的那一刻把頭目的 HP 改成 hp，之後打到歸零就是這一招（或它的劍氣）收尾的。
 * 演到第 30 個 tick 時讀播過哪些擊破的音效：檔名 → 次數
 */
async function finishWith(page: Page, key: string, move: string, hp: number) {
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    if (s.hero.move === '${move}' && !r.set) { r.set = true; window.__game.setBossHp(${hp}); }
    const init = { key: '${key}', code: 'Key${key.toUpperCase()}', keyCode: ${key.toUpperCase().charCodeAt(0)} };
    if (!r.set) for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, init));
    if (s.ko?.t >= 30) r.sounds ??= Object.fromEntries(Object.entries(s.sounds).filter(([k]) => /^ko_|void_melt/.test(k)).map(([k, v]) => [k, v.length]));
  `);
  await untilRec(page, 'r.sounds');
  return (await rec(page)).sounds;
}

/** 收尾的招式：名稱、頭目、按哪個鍵、哪一招、那時頭目剩多少 HP（斬擊 40、劍氣一段 10）、音效 */
const FINISHERS = [
  ['X1', 'rabbit_chief', 'x', 'x1', 1, 'ko_blade'],
  ['X2', 'rabbit_chief', 'x', 'x2', 1, 'ko_blade'],
  ['X3 的劍擊', 'rabbit_chief', 'x', 'x3', 1, 'ko_blade'],
  ['X3 的劍氣', 'rabbit_chief', 'x', 'x3', 45, 'ko_creature'],
  ['裂空刃', 'rabbit_chief', 'c', 'c_dash', 1, 'ko_blade'],
  ['X1', 'void_rabbit', 'x', 'x1', 1, 'ko_void'],
  ['X1', 'slime_king', 'x', 'x1', 1, 'ko_void'],
] as const;
for (const [name, boss, key, move, hp, sound] of FINISHERS) {
  test(`用 ${name} 打倒 ${boss}：播一次 ${sound}`, async ({ page }) => {
    await faceBoss(page, boss);
    expect(await finishWith(page, key, move, hp)).toEqual({ [sound]: 1 });
  });
}

test('演出中按 Esc：擊破的音效一起停、接著播；從暫停選單重來、回大地圖都不殘留', async ({ page }) => {
  const beat = async () => {
    await startFight(page, 'rabbit_chief');
    await game(page, 'setBossHp(0)');
    await until(page, "s.ko?.t > 10 && s.koSound === 'playing'");
    await pressOnce(page, 'Escape', "s.paused && s.koSound === 'paused'");
  };
  await beat();
  const { t } = (await state(page)).ko;
  await pressOnce(page, 'Escape', "!s.paused && s.koSound === 'playing'");
  expect((await state(page)).ko.t).toBeLessThan(t + 60);
  await pressOnce(page, 'Escape', "s.paused && s.koSound === 'paused'");
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('z');
  await until(page, 's.map === 0 && !s.paused && s.ko === null && s.koSound === null && s.hud');

  await beat();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('z');
  await until(page, 's.worldMap !== null && s.koSound === null');
});
