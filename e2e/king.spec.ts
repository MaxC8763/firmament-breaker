import { expect, test, type Page } from '@playwright/test';
import { FOREST } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const { armorHits, hp } = FOREST.slime_king;
const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 清空測試關第 1 張的敵人，主角站到 x＝heroX，史萊姆王放在 kingX；slam＝馬上可以用三連泰山壓頂 */
async function arena(page: Page, heroX: number, kingX: number, slam: boolean) {
  await ready(page);
  await page.keyboard.press('4');
  await until(page, 's.enemies.length === 0');
  await game(page, `placeHero(${heroX})`);
  await until(page, `s.hero.x === ${heroX} && s.hero.state === 'Idle'`);
  await page.evaluate(([x, slam]) => {
    const g = (window as any).__game;
    g.spawn('slime_king', x);
    if (slam) g.readyAttacks();
  }, [kingX, slam] as const);
}

/** cond（s＝getState()、c＝史萊姆王）成立的那一幀定格截圖，拍完繼續。會換掉前一個 watch，先把要的紀錄讀完 */
async function shootWhen(page: Page, cond: string, name: string) {
  await watch(page, `const c = s.enemies[0]; if (!r.frozen && c && (${cond})) { r.frozen = true; window.__game.pause(); }`);
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
}

test('史萊姆王的飛撲：壓到起跳那一刻主角的位置、扣 150、只扣一次；落地後暈住，碰到不受傷', async ({ page }) => {
  await arena(page, 1200, 1750, false);
  await watch(page, `
    const e = s.enemies[0];
    if (!e || r.done) return;
    const f = e.frame.split('/').slice(2).join('/');
    if (/^(attack|dizzy)/.test(f) && (r.frames ??= []).at(-1) !== f) r.frames.push(f);
    if (f.startsWith('dizzy')) { r.x ??= e.x; r.landed ??= s.hero.hp; window.__game.placeHero(e.x); r.min = Math.min(r.min ?? 1000, s.hero.hp); r.outlined = e.outlined; }
    else if (r.landed) { r.done = true; r.sounds = s.sounds; }
  `);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.frames).toEqual(['attack/attack_00', 'attack/attack_01', 'attack/attack_02', 'attack/attack_03', 'dizzy/dizzy_00']);
  expect(r.x).toBeCloseTo(1200, -1);
  expect(r).toMatchObject({ landed: 850, min: 850, outlined: true });
  expect(r.sounds.slime_king_jump).toHaveLength(1);
  expect(r.sounds.giant_slime_body_slam).toHaveLength(1);
});

/** 網頁裡用的：press、release 直接送按鍵事件；run(方向鍵) 連按兩下並按住 */
const KEYS = `
  const send = (type, key, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key, code: key === 'z' ? 'KeyZ' : key, keyCode }));
  const right = (type) => send(type, 'ArrowRight', 39);
`;
/** 往右跑：連按兩下並按住，每一下隔一幀 */
const RUN = `
  if (r.run !== undefined && r.run < 3) right(r.run++ === 1 ? 'keyup' : 'keydown');
`;

test('史萊姆王飛撲時從牠底下跑過去：沒有受傷，跑到牠的另一邊', async ({ page }) => {
  await arena(page, 1200, 1750, false);
  await watch(page, `${KEYS}
    const e = s.enemies[0];
    if (!e || r.done) return;
    ${RUN}
    if (e.state === 'Attack' && e.y < s.groundY) { r.run ??= 0; r.top = Math.min(r.top ?? 1e9, e.y); }
    if (e.frame.endsWith('attack_03')) { r.done = true; r.hp = s.hero.hp; r.past = s.hero.x - e.x; r.height = s.groundY - r.top; right('keyup'); }
  `);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.hp).toBe(1000);
  expect(r.past).toBeGreaterThan(200);
  expect(Math.abs(r.height - 480)).toBeLessThanOrEqual(8);
});

test('三連泰山壓頂：影子固定的位置就是落點；在畫面外沒有外框、技能打不到，飛劍不把牠當目標，門不開', async ({ page }) => {
  await arena(page, 1200, 1750, true);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    const e = s.enemies[0];
    if (!e || r.done) return;
    r.locks ??= []; r.lands ??= [];
    const n = r.locks.length;
    if (e.shadow?.locked && !r.was) r.locks.push(e.shadow.x);
    r.was = !!e.shadow?.locked;
    if (e.y < 0 && e.shadow) {
      r.outlined ||= e.outlined;
      r.hp = Math.min(r.hp ?? 1e9, e.hp);
      r.door ||= s.doorOpen;
      r.cast ||= s.hero.move === 's_throw';
      if (s.beams.length) { r.beam = true; r.beamHits = (r.beamHits ?? 0) + s.beams[0].hits.length; }
    }
    if (e.frame.endsWith('slam_03') && r.lands.length < n) r.lands.push(e.x);
    if (s.dust.length && s.dust.at(-1).t <= 1 && !(s.tick - r.dustT <= 1)) { (r.dust ??= []).push([s.dust.at(-1).x, s.dust.at(-1).width]); r.dustT = s.tick; }
    if (e.frame.endsWith('dizzy_00')) { r.done = true; r.sounds = s.sounds; r.bottom = e.bodyBottom; }
  `);
  await page.keyboard.press('1');
  await until(page, 's.enemies[0].y < 0');
  await page.keyboard.press('a');
  await until(page, "s.beams.length === 0 && s.hero.state === 'Idle' && s.enemies[0].shadow && !s.enemies[0].shadow.locked");
  await pressOnce(page, '1', 's.hero.mp === 300');
  // 畫面內沒有目標，御劍術不發動
  await page.keyboard.press('s');
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.locks).toHaveLength(3);
  expect(r.lands).toHaveLength(3);
  r.lands.forEach((x: number, i: number) => expect(Math.abs(x - r.locks[i])).toBeLessThanOrEqual(2));
  expect(r).toMatchObject({ outlined: false, hp, door: false, beam: true, beamHits: 0, cast: false });
  expect(r.bottom).toBeCloseTo((await state(page)).groundY, 0);
  expect(r.sounds.slime_king_jump).toHaveLength(3);
  expect(r.sounds.large_monster_impact).toHaveLength(3);
  expect(r.dust).toEqual(r.lands.map((x: number) => [x, 620]));
});

test('半空中被打破霸體：掉回地面硬直，不再跳', async ({ page }) => {
  await arena(page, 1200, 1750, true);
  await until(page, 's.enemies[0].y < 700 && s.enemies[0].y > 0');
  await game(page, `hitEnemies(${armorHits})`);
  await until(page, "s.enemies[0].state === 'Hurt'");
  await until(page, 's.enemies[0].y === s.groundY');
  const { tick } = await state(page);
  await watch(page, 'r.jumped ||= s.enemies[0].y < s.groundY; r.shadow ||= !!s.enemies[0].shadow; r.tick = s.tick;');
  await untilRec(page, `r.tick > ${tick + 180}`);
  expect(await rec(page)).toMatchObject({ jumped: false, shadow: false });
});

test('史萊姆王的樣子：飛撲的四個階段、三連泰山壓頂的深蹲與影子與砸地、倒下', async ({ page }) => {
  await arena(page, 1200, 1750, false);
  await pressOnce(page, '3', 's.hero.invincible');
  await shootWhen(page, "c.frame.endsWith('attack_00')", 'king-leap-crouch');
  await shootWhen(page, "c.frame.endsWith('attack_01') && c.y < 620", 'king-leap-top');
  await shootWhen(page, "c.frame.endsWith('attack_03')", 'king-leap-land');
  await shootWhen(page, "c.frame.endsWith('dizzy_00')", 'king-dizzy');
  await game(page, 'readyAttacks()');
  await shootWhen(page, "c.frame.endsWith('slam_00')", 'king-slam-crouch');
  await shootWhen(page, "c.frame.endsWith('slam_01') && c.y < 700", 'king-slam-rise');
  await game(page, 'placeHero(1700)');
  await shootWhen(page, 'c.shadow && !c.shadow.locked && Math.abs(c.shadow.x - s.hero.x) < 400', 'king-slam-track');
  await shootWhen(page, 'c.shadow?.locked && c.y < 0', 'king-slam-lock');
  await game(page, 'placeHero(1200)');
  await shootWhen(page, "c.frame.endsWith('slam_02') && c.y > 500", 'king-slam-fall');
  await shootWhen(page, "c.frame.endsWith('slam_03') && s.dust[0]?.t >= 8", 'king-slam-land');
  // 倒下只播一次：先開始取樣再按，一幀只跑一個 tick
  await game(page, 'oneTickPerFrame(true)');
  const death = shootWhen(page, "c.frame.endsWith('death_01')", 'king-death');
  await page.keyboard.press('4');
  await death;
});

test('場地的平台：從地面跳一次就上得去；史萊姆王過來時從上面二段跳，越過牠不受傷', async ({ page }) => {
  await ready(page, '?stage=forest-3');
  await until(page, "s.stage === 'forest-3' && s.hero.state === 'Idle'");
  await game(page, 'enemyAttacks(false)');
  await game(page, 'placeHero(2230)');
  await until(page, "s.fight.state === 'on' && s.hero.state === 'Idle'");
  await page.keyboard.down('z');
  await until(page, "s.hero.state === 'Idle' && Math.round(s.hero.y) === 620");
  await page.keyboard.up('z');
  await shoot(page, { path: shotPath('forest3-platform') });
  await game(page, 'placeBoss(2660)');
  // 往牠那邊跑，碰到之前起跳，跳到最高、開始往下時再跳一次；跳躍鍵都按住，跳得最高
  await watch(page, `${KEYS}
    const e = s.enemies[0];
    if (r.done) return;
    const y = Math.round(s.hero.y);
    const jump = () => { send('keyup', 'z', 90); setTimeout(() => send('keydown', 'z', 90), 20); };
    r.run ??= 0;
    ${RUN}
    if (!r.jumped && s.hero.x > 2290) { r.jumped = true; r.king = e.x; jump(); }
    if (r.jumped && y < 600) r.air = true;
    if (r.air && !r.twice && y > r.last) { r.twice = true; jump(); }
    r.last = y;
    if (r.twice && [620, s.groundY].includes(y)) { r.done = true; r.x = s.hero.x; r.hp = s.hero.hp; right('keyup'); send('keyup', 'z', 90); }
  `);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.hp).toBe(1000);
  expect(r.x).toBeGreaterThan(r.king + 300);
});

test('史萊姆王穿過平台：在平台底下飛撲、泰山壓頂都照樣落到地面的落點', async ({ page }) => {
  await ready(page, '?stage=forest-3');
  await until(page, "s.stage === 'forest-3' && s.hero.state === 'Idle'");
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(2400)');
  await until(page, "s.fight.state === 'on' && s.hero.state === 'Idle'");
  await game(page, 'placeBoss(2900)');
  await watch(page, `
    const e = s.enemies[0];
    if (r.done) return;
    if (e.state === 'Attack') r.top = Math.min(r.top ?? 1e9, e.y);
    if (e.frame.endsWith('attack_03')) { r.done = true; r.x = e.x; r.y = e.bodyBottom; }
  `);
  await untilRec(page, 'r.done');
  const leap = await rec(page);
  expect(leap.x).toBeCloseTo(2400, -1);
  expect(leap.y).toBe(900);
  expect(Math.abs(900 - leap.top - 480)).toBeLessThanOrEqual(8);

  await watch(page, `
    const e = s.enemies[0];
    if (r.done) return;
    r.locks ??= []; r.lands ??= []; r.ys ??= [];
    if (e.shadow?.locked && !r.was) r.locks.push(e.shadow.x);
    r.was = !!e.shadow?.locked;
    if (e.frame.endsWith('slam_03') && r.lands.length < r.locks.length) { r.lands.push(e.x); r.ys.push(e.bodyBottom); }
    if (r.lands.length === 3) r.done = true;
  `);
  await game(page, 'readyAttacks()');
  await untilRec(page, 'r.done');
  const slam = await rec(page);
  expect(slam.ys).toEqual([900, 900, 900]);
  slam.lands.forEach((x: number, i: number) => expect(x).toBeCloseTo(slam.locks[i], 0));
  expect(slam.lands.some((x: number) => x > 2160 && x < 2640)).toBe(true);
});

test('邂逅之森第三關走完：開戰、打倒、進門 → 關卡完成 → 回大地圖；音樂照順序換', async ({ page }) => {
  const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;
  await ready(page, '?stage=forest-3');
  await until(page, `s.stage === 'forest-3' && s.hero.state === 'Idle' && ${music('obsidian_pulse')}`);
  await shoot(page, { path: shotPath('forest3-map') });
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(2250)');
  await until(page, `s.fight.state === 'on' && s.cameraX === 1920 && ${music('distorted_life')}`);
  expect((await state(page)).fight.name).toBe('史萊姆王');
  await shoot(page, { path: shotPath('forest3-boss') });
  // 開戰不久，還不會用三連泰山壓頂
  await game(page, 'placeHero(2400)');
  await until(page, "/attack_0/.test(s.enemies[0].frame)");
  expect((await state(page)).doorOpen).toBe(false);
  // 站滿 10 秒會打盹，打盹時進不了門：按一下叫醒、重新計時
  await page.keyboard.press('ArrowUp');
  await pressOnce(page, '4', 's.doorOpen');
  await until(page, `s.fight.state === 'over' && ${music('obsidian_pulse')}`);
  await game(page, 'placeHero(3680)');
  await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
  await until(page, 's.complete');
  await page.keyboard.press('z');
  await until(page, `s.worldMap !== null && ${music('berry_trail')}`);
});
