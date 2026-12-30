import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { pressOnce, ready, rec, retry, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 森林的三隻頭目：從頭目前面開始的網址、開戰的音樂、這一關的音樂。深淵巨蛛的在 mine-boss.spec.ts */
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
        r.hud = r.hud || s.hud || s.hints.pause !== null;
        r.open = r.open || s.doorOpen || s.fight.state !== 'on' || s.bounds.left !== 1944;
      } else if (r.last !== undefined) r.done ??= { door: s.doorOpen, hud: s.hud && s.hints.pause !== null, fight: s.fight, left: s.bounds.left, music: Object.keys(s.music) };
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

test('主角已經倒下時打倒頭目：沒有演出，照樣是遊戲結束，可以從入口重來', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await game(page, 'enemyAttacks(true)');
  await watch(page, `
    r.ko = r.ko || s.ko !== null;
    if (s.hero.state === 'Dead' && !r.killed) { r.killed = true; window.__game.setBossHp(0); }
    if (r.killed && s.fight.state === 'waiting') r.again = true;
  `);
  await game(page, 'setHp(1)');
  await retry(page);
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

/** 一直按 key，出到 move 的那一刻把頭目的 HP 改成 hp：之後打到歸零，就是這一招（或它的劍氣）收尾的 */
const until1st = (key: string, move: string, hp: number) => `if (s.hero.move === '${move}') hit(${hp}); else tap('${key}');`;

/**
 * 每幀跑 play（tap＝按一下鍵、hit＝改頭目的 HP）到改了頭目的 HP 為止，再等演出播完。回傳：
 * sounds＝播過的擊破音效與次數、fell＝第幾個 tick 開始倒下、left＝第 18 個 tick 之後畫面上還有幾個招式、cutin＝演出中有沒有 cut-in
 */
async function finishWith(page: Page, play: string) {
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    const tap = (key) => {
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key, code: 'Key' + key.toUpperCase(), keyCode: key.toUpperCase().charCodeAt(0) }));
    };
    const hit = (hp) => { r.set = true; window.__game.setBossHp(hp); };
    if (!r.set) { ${play} }
    if (s.ko) {
      const boss = s.enemies.find((e) => ['rabbit_chief', 'void_rabbit', 'slime_king'].includes(e.kind));
      if (!boss || boss.frame.includes('/death')) r.fell ??= s.ko.t;
      if (s.ko.t > 18) r.left = Math.max(r.left ?? 0, s.ko.shots + s.waves.length + s.storms.length + s.beams.length + (s.sword ? 1 : 0));
      r.cutin = r.cutin || s.cutinView.visible;
      r.sounds = Object.fromEntries(Object.entries(s.sounds).filter(([k]) => /^ko_|^spider_|void_melt/.test(k)).map(([k, v]) => [k, v.length]));
    } else if (r.sounds) r.done = true;
  `);
  // 要逐個 tick 看的都看完了，剩下的照一般速度跑，機器慢的時候才不會等很久
  await untilRec(page, 'r.left !== undefined');
  await game(page, 'oneTickPerFrame(false)');
  await untilRec(page, 'r.done');
  const { sounds, fell, left, cutin } = await rec(page);
  return { sounds, fell, left, cutin };
}

/** 演出之後照常操作：走、出招、跳 */
async function canPlay(page: Page) {
  await until(page, "s.hero.state === 'Idle' && s.hero.move === null");
  await page.keyboard.down('ArrowLeft');
  await until(page, "s.hero.state === 'Walk'");
  await page.keyboard.up('ArrowLeft');
  await pressOnce(page, 'x', "s.hero.move === 'x1'");
  await until(page, 's.hero.move === null');
  await pressOnce(page, 'z', "s.hero.state === 'Air'");
}

/** 收尾的招式：名稱、頭目、怎麼打、音效 */
const FINISHERS = [
  ['X1', 'rabbit_chief', until1st('x', 'x1', 1), 'ko_blade'],
  ['X2', 'rabbit_chief', until1st('x', 'x2', 1), 'ko_blade'],
  ['X3 的劍擊', 'rabbit_chief', until1st('x', 'x3', 1), 'ko_blade'],
  ['X3 的劍氣', 'rabbit_chief', until1st('x', 'x3', 45), 'ko_creature'],
  ['裂空刃', 'rabbit_chief', until1st('c', 'c_dash', 1), 'ko_blade'],
  ['爆破疾風斬的斬擊', 'rabbit_chief', until1st('a', 'a_slash', 1), 'ko_creature'],
  ['爆破疾風斬的劍氣', 'rabbit_chief', until1st('a', 'a_slash', 100), 'ko_creature'],
  ['旋風刀的斬擊', 'rabbit_chief', until1st('d', 'd_slash', 1), 'ko_creature'],
  ['暴風圈', 'rabbit_chief', until1st('d', 'd_slash', 45), 'ko_creature'],
  ['御劍術', 'rabbit_chief', until1st('s', 's_throw', 1), 'ko_blade'],
  ['空中的爆破疾風斬', 'rabbit_chief', "if (s.hero.move === 'a_slash') hit(1); else tap(s.hero.state === 'Air' && s.hero.y < s.groundY - 60 ? 'a' : 'z');", 'ko_creature'],
  ['爆破疾風斬 cut-in 途中的暴風圈', 'rabbit_chief', "if (s.cutinView.visible) hit(1); else tap(!s.storms.length ? 'd' : s.hero.mp < 300 ? '1' : 'a');", 'ko_creature'],
  ['X1', 'void_rabbit', until1st('x', 'x1', 1), 'ko_void'],
  ['X1', 'slime_king', until1st('x', 'x1', 1), 'ko_void'],
] as const;
for (const [name, boss, play, sound] of FINISHERS) {
  test(`用${name}打倒 ${boss}：播一次 ${sound}，馬上倒下、招式收掉，之後照常操作`, async ({ page }) => {
    await faceBoss(page, boss);
    const r = await finishWith(page, play);
    expect(r).toMatchObject({ sounds: { [sound]: 1 }, left: 0, cutin: false });
    expect(Object.keys(r.sounds)).toEqual([sound]);
    expect(r.fell).toBeLessThanOrEqual(6);
    await canPlay(page);
  });
}

test('御劍術的劍還沒丟出去、暴風圈還在打時頭目倒下：劍不會再丟，之後照常操作', async ({ page }) => {
  await faceBoss(page, 'rabbit_chief');
  const r = await finishWith(page, "if (s.hero.move === 's_throw' && !s.sword) hit(0); else tap(s.storms.length ? 's' : 'd');");
  expect(r).toMatchObject({ sounds: { ko_creature: 1 }, left: 0 });
  expect(r.fell).toBeLessThanOrEqual(6);
  await canPlay(page);
});

test('演出中按 Esc：擊破的音效一起停、接著播；回到大地圖、再進關卡都不殘留', async ({ page }) => {
  const beat = async () => {
    await startFight(page, 'rabbit_chief');
    await game(page, 'setBossHp(0)');
    await until(page, "s.ko?.t > 10 && s.koSound === 'playing'");
    await pressOnce(page, 'Escape', "s.paused && s.koSound === 'paused'");
  };
  await beat();
  const { t } = (await state(page)).ko;
  // 演出中關卡的其他音效都不播，暫停畫面的照播
  expect((await state(page)).sounds.pause_open).toHaveLength(1);
  await pressOnce(page, 'Escape', "!s.paused && s.koSound === 'playing'");
  expect((await state(page)).ko.t).toBeLessThan(t + 60);
  await pressOnce(page, 'Escape', "s.paused && s.koSound === 'paused'");
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', 's.worldMap && s.koSound === null');
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.dialogue");
  await pressOnce(page, 'Escape', 's.map === 0 && !s.paused && s.ko === null && s.koSound === null && s.hud');
});

/** 倒下的最後一張（融化是第 5 張）：擊破音效的第二次重擊對著它 */
const FALLEN = { rabbit_chief: '/death_02', void_rabbit: '_04', slime_king: '/death_02' } as const;
/** 在演出中每幀記：fell＝開始倒下、fallen＝換到最後一張、landed＝腳底回到地面，各是第幾個 tick */
const falling = (boss: keyof typeof BOSSES) => `
  if (s.ko) {
    const b = s.enemies.find((e) => e.kind === '${boss}');
    const frame = b?.frame ?? s.melts[0]?.frame ?? '';
    if (!b || b.y >= s.groundY - 0.5) r.landed ??= s.ko.t;
    if (!b || frame.includes('/death')) r.fell ??= s.ko.t;
    if (frame.endsWith('${FALLEN[boss]}')) r.fallen ??= s.ko.t;
  } else if ('landed' in r) r.done = true;
`;

for (const boss of ['rabbit_chief', 'void_rabbit', 'slime_king'] as const) {
  test(`${boss} 慢慢倒下：最後一張在第 2 秒前後換上`, async ({ page }) => {
    await startFight(page, boss);
    await game(page, 'oneTickPerFrame(true)');
    await watch(page, falling(boss));
    await game(page, 'setBossHp(0)');
    await untilRec(page, 'r.done');
    const r = await rec(page);
    expect(r.fell).toBeLessThanOrEqual(6);
    expect(r.fallen).toBeGreaterThanOrEqual(114);
    expect(r.fallen).toBeLessThanOrEqual(126);
  });
}

/** 頭目出招出到 cond（b＝頭目）的那一刻打倒牠，回傳倒下的紀錄；fps＝落地之前物理一秒走幾步 */
async function beatWhen(page: Page, boss: keyof typeof BOSSES, cond: string) {
  await startFight(page, boss);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    const b = s.enemies.find((e) => e.kind === '${boss}');
    if (!r.beaten && b && ${cond}) { r.beaten = true; window.__game.setBossHp(0); }
    if (s.ko && !('landed' in r)) r.fps = s.speed.physics;
    { ${falling(boss)} }
  `);
  await game(page, 'enemyAttacks(true)');
  await game(page, 'readyAttacks()');
  await untilRec(page, 'r.done');
  return rec(page);
}

test('史萊姆王飛撲到空中被打倒：照正常速度落地，落地後才慢慢倒下', async ({ page }) => {
  const r = await beatWhen(page, 'slime_king', "b.frame.endsWith('attack_02') && b.y < s.groundY - 100");
  expect(r.landed).toBeGreaterThan(3);
  expect(r.landed).toBeLessThanOrEqual(60);
  expect(r.fps).toBe(60);
  expect(r.fell).toBeGreaterThanOrEqual(r.landed);
  expect(r.fell).toBeLessThanOrEqual(r.landed + 6);
});

test('異空角兔頭目竄出來的途中被打倒：馬上在地面融化', async ({ page }) => {
  const r = await beatWhen(page, 'void_rabbit', "b.frame.endsWith('burst_04')");
  expect(r.fell).toBeLessThanOrEqual(6);
  expect(r.fallen).toBeGreaterThanOrEqual(114);
  expect(r.fallen).toBeLessThanOrEqual(126);
});

test('慢動作中主角在空中：每一幀都往下一點，不會停住再跳一格；結束後跳得和平常一樣高', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await page.keyboard.down('z');
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    if (!r.beaten && r.y < s.hero.y && s.hero.y < s.groundY - 150) { r.beaten = true; window.__game.setBossHp(0); }
    if (s.ko && s.hero.state === 'Air' && s.hero.y < s.groundY - 1) (r.steps ??= []).push(s.hero.y - r.y);
    r.y = s.hero.y;
    if (r.beaten && !s.ko && s.hero.state === 'Idle') r.done = true;
  `);
  await untilRec(page, 'r.done');
  const { steps } = await rec(page);
  expect(steps.length).toBeGreaterThan(30);
  expect(Math.min(...steps.slice(2))).toBeGreaterThan(0);
  expect(Math.max(...steps.slice(2))).toBeLessThan(8);
  await page.keyboard.up('z');

  await watch(page, 'r.top = Math.min(r.top ?? 1e9, s.hero.y); r.up ||= s.hero.y < s.groundY - 100; if (r.up && s.hero.state === "Idle") r.done = true;');
  await page.keyboard.down('z');
  await untilRec(page, 'r.done');
  await page.keyboard.up('z');
  const { groundY, speed } = await state(page);
  expect(groundY - (await rec(page)).top).toBeCloseTo(300, 0);
  expect(speed).toEqual({ anims: 1, tweens: 1, physics: 60 });
});

test('慢動作的途中回到大地圖：再進關卡是正常速度', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await game(page, 'setBossHp(0)');
  await until(page, 's.ko?.t > 30');
  expect((await state(page)).speed).toEqual({ anims: 1 / 6, tweens: 1 / 6, physics: 360 });
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', 's.worldMap');
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.map === 0 && !s.paused && s.ko === null");
  expect(await state(page)).toMatchObject({ speed: { anims: 1, tweens: 1, physics: 60 }, camera: { zoom: 1 }, koLines: null });
});

/** 頭目的半寬與高（被打的範圍，相對腳底中間；兔子前後不對稱，取背後那一側：貼著牆的是背） */
const SIZE = { rabbit_chief: [112, 238], void_rabbit: [112, 238], slime_king: [250, 340] } as const;

for (const [boss, where, x] of [
  ['rabbit_chief', '中間', 2900],
  ['void_rabbit', '左端', 2040],
  ['rabbit_chief', '右端', 3720],
  ['slime_king', '左端', 2180],
  ['slime_king', '右端', 3580],
] as const) {
  test(`鏡頭拉近 ${boss}（在場地${where}）：整隻都在畫面內、不超出地圖；拉回來時接得上，主角站著沒有跳一下`, async ({ page }) => {
    await startFight(page, boss);
    await game(page, 'placeHero(2700)');
    await until(page, "s.hero.x === 2700 && s.hero.state === 'Idle'");
    await game(page, 'oneTickPerFrame(true)');
    const [w, h] = SIZE[boss];
    // 頭目會自己走動：放到定點的同一刻打倒
    await watch(page, `
      if (!r.set) { r.set = true; window.__game.placeBoss(${x}); window.__game.setBossHp(0); return; }
      const { zoom, view } = s.camera;
      if (s.ko) {
        r.out ||= view.left < -0.01 || view.right > 3840.01 || view.top < -0.01 || view.bottom > 1080.01;
        if (s.ko.t >= 12 && s.ko.t <= 156) {
          r.cut ||= view.left > ${x - w} || view.right < ${x + w} || view.top > s.groundY - ${h} || view.bottom < s.groundY;
          r.zoom = [...new Set([...(r.zoom ?? []), zoom])];
        }
        if (s.ko.t >= 121 && s.ko.t <= 156) r.still = Math.max(r.still ?? 0, r.still === undefined ? 0 : Math.abs(view.left - r.left));
        if (s.ko.t < 60 && r.left !== undefined) r.moved = Math.max(r.moved ?? 0, Math.abs(view.top - r.top));
      }
      if (r.beaten) r.jump = s.ko ? 0 : Math.max(r.jump, Math.abs(view.left - r.left));
      if (r.beaten && !s.ko) { r.after = (r.after ?? 0) + 1; r.end = { zoom, left: view.left }; }
      if (s.ko) { r.beaten = true; r.step = Math.abs(view.left - r.left); }
      r.left = view.left; r.top = view.top;
    `);
    await untilRec(page, 'r.after > 30');
    const r = await rec(page);
    expect(r.out).toBe(false);
    expect(r.cut).toBe(false);
    expect(r.zoom).toEqual([1.6]);
    expect(r.moved).toBeGreaterThan(5);
    expect(r.still).toBeLessThan(1);
    // 一路減速到停：回到主角身上的那一步不比前一步大
    expect(r.jump).toBeLessThan(r.step);
    expect(r.end).toEqual({ zoom: 1, left: 1740 });
  });
}

test('演出中暫停：鏡頭定住、不震', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await game(page, 'setBossHp(0)');
  await until(page, 's.ko?.t > 20 && s.ko.t < 100');
  await pressOnce(page, 'Escape', 's.paused');
  await watch(page, 'r.views = [...new Set([...(r.views ?? []), JSON.stringify([s.camera, s.koLines])])]; r.n = (r.n ?? 0) + 1;');
  await untilRec(page, 'r.n > 20');
  expect((await rec(page)).views).toHaveLength(1);
});

test('集中線：演出一開始就有，放大倍率變了，在畫面上的大小也不變；結束後消失', async ({ page }) => {
  await startFight(page, 'rabbit_chief');
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    if (!s.ko) { if (r.sets) r.end ??= [s.koLines]; return; }
    const { set, alpha, scale } = s.koLines;
    r.sets = [...new Set([...(r.sets ?? []), set])];
    if (s.ko.t >= 1) r.off = Math.max(r.off ?? 0, Math.abs(scale * s.camera.zoom - 1));
    if (s.ko.t === 100) r.alpha = alpha;
  `);
  await game(page, 'setBossHp(0)');
  await untilRec(page, 'r.end');
  const r = await rec(page);
  expect(r.sets.length).toBeGreaterThanOrEqual(36);
  expect(r.off).toBeLessThan(1e-9);
  expect(r.alpha).toBeCloseTo(0.5);
  expect(r.end).toEqual([null]);
});

test('森林的三隻頭目擊破演出的樣子，加上頭目貼著右牆、主角面向左', async ({ page }) => {
  for (const [name, boss, x, heroX] of [
    ['rabbit-chief', 'rabbit_chief', 2900, 2570],
    ['void-rabbit-left', 'void_rabbit', 2900, 3230],
    ['king', 'slime_king', 2900, 2570],
    ['king-wall', 'slime_king', 3580, 3250],
  ] as const) {
    await startFight(page, boss);
    await page.keyboard.press('`');
    await pressOnce(page, '3', 's.hero.invincible');
    await game(page, `placeHero(${heroX})`);
    if (heroX > x) await pressOnce(page, 'ArrowLeft', 's.hero.facing === -1');
    await until(page, "s.hero.state === 'Idle'");
    await watch(page, `
      if (!r.set) { r.set = true; window.__game.placeBoss(${x}); window.__game.setBossHp(0); }
      if (!r.frozen && s.ko?.t >= 40) { r.frozen = true; window.__game.pause(); }
    `);
    await untilRec(page, 'r.frozen');
    await shoot(page, { path: shotPath(`ko-${name}`) });
  }
});
