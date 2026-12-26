import { expect, test, type Page } from '@playwright/test';
import { FOREST } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, retry, shoot, shootFailure, state, until, untilRec, walkRightUntil, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 清空測試關第 1 張的敵人，主角站到 x＝1200；要測的怪物再用 spawn 放 */
async function arena(page: Page) {
  await ready(page);
  await page.keyboard.press('4');
  await until(page, 's.enemies.length === 0');
  await game(page, 'placeHero(1200)');
  await until(page, "s.hero.x === 1200 && s.hero.state === 'Idle'");
}

/** cond（s＝getState()）成立的那一幀定格截圖，拍完繼續。會換掉前一個 watch，先把要的紀錄讀完。each＝每一幀先跑的程式 */
async function shootWhen(page: Page, cond: string, name: string, each = '') {
  await watch(page, `${each}
    if (!r.frozen && (${cond})) { r.frozen = true; window.__game.pause(); }`);
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
}

test('網址指定關卡與第幾張：直接進那一張；不存在的關卡進第一關的開頭', async ({ page }) => {
  await ready(page, '?stage=test&map=2');
  expect(await state(page)).toMatchObject({ stage: 'test', map: 1 });
  await ready(page, '?stage=xxx');
  expect(await state(page)).toMatchObject({ stage: 'forest-1', map: 0, hero: { hp: 1000, mp: 0 } });
});

test('第一關第 1 張的起點有三行操作提示，往前走一個畫面就看不到，其他地圖沒有；右上角的操作說明每張都有、位置不變', async ({ page }) => {
  for (const query of ['forest-1&map=2', 'forest-1&map=3', 'forest-2', 'forest-3', 'test']) {
    await ready(page, `?stage=${query}`);
    const { hints } = await state(page);
    expect(hints.start, query).toBeNull();
    expect(hints.pause, query).not.toBeNull();
  }
  await ready(page, '?stage=forest-1');
  const { hints, camera } = await state(page);
  // 在路牌上方：看得到、不碰到右邊第一個平台
  expect(hints.start.left).toBeGreaterThan(camera.view.left);
  expect(hints.start.top).toBeGreaterThan(camera.view.top);
  expect(hints.start.right).toBeLessThan(1080);
  expect(hints.start.bottom).toBeLessThan(740);
  await pressOnce(page, '4', 's.enemies.length === 0');
  await walkRightUntil(page, `s.hero.x > ${240 + 1920}`);
  await until(page, 's.hints.start.right < s.camera.view.left');
  // 右上角：整個在 1920×1080 的畫面裡，走了一個畫面也不動
  expect(hints.pause.left).toBeGreaterThan(960);
  expect(hints.pause.right).toBeLessThan(1920);
  expect(hints.pause.top).toBeGreaterThan(0);
  expect((await state(page)).hints.pause).toEqual(hints.pause);
});

test('按 Tab 開選關清單：關卡停住，選一張就從那裡開始；再按一次 Tab 關掉', async ({ page }) => {
  await ready(page);
  await page.evaluate('window.__game.setHp(300)');
  await pressOnce(page, 'Tab', 's.stageSelect !== null && s.paused');
  await pressOnce(page, 'Tab', 's.stageSelect === null && !s.paused');

  await pressOnce(page, 'Tab', 's.stageSelect !== null');
  const { options } = (await state(page)).stageSelect;
  const target = options.indexOf('測試關 第 3 張');
  for (let i = 1; i <= target; i++) await pressOnce(page, 'ArrowDown', `s.stageSelect.selected === ${i}`);
  await page.keyboard.press('z');
  await until(page, "s.stageSelect === null && s.stage === 'test' && s.map === 2");
  expect(await state(page)).toMatchObject({ paused: false, hero: { hp: 1000, mp: 0 } });
});

test('史萊姆：一彈一彈地靠近，圖離地時判定框留在地面；X1 一下就倒', async ({ page }) => {
  await arena(page);
  await game(page, 'enemyAttacks(false)');
  await watch(page, `
    const e = s.enemies[0];
    if (!e) return;
    r.lift = Math.max(r.lift ?? 0, e.lift);
    r.low = Math.max(r.low ?? 0, Math.abs(e.bodyBottom - s.groundY));
    r.frames = { ...r.frames, [e.frame]: true };
    r.x = e.x;
  `);
  await game(page, "spawn('slime', 1700)");
  await untilRec(page, 'r.x < 1450');
  const r = await rec(page);
  expect(r.lift).toBeGreaterThan(FOREST.slime.hop.height * 0.8);
  expect(r.low).toBeLessThanOrEqual(1);
  for (const i of [0, 1, 2, 3]) expect(Object.keys(r.frames)).toContain(`enemies/slime/move/move_0${i}`);

  await shootWhen(page, 's.enemies[0].lift > 15', 'forest-slime-hop');
  await until(page, 's.enemies[0].x - s.hero.x < 200');
  await page.keyboard.press('x');
  await until(page, 's.enemies.length === 0');
  expect((await state(page)).mpFromHits).toBe(5);
});

test('史萊姆飛撲：壓扁預備 → 撲出去撞到主角扣 50、只扣一次 → 落地', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const e = s.enemies[0];
    if (!e) return;
    if (r.from === undefined && e.y < s.groundY - 1) r.from = e.x;
    if (r.from !== undefined) r.top = Math.min(r.top ?? Infinity, e.y);
    if (r.top < s.groundY - 100 && e.y === s.groundY && !r.landed) r.landed = { hp: s.hero.hp, contact: s.contactHits, frame: e.frame };
  `);
  await game(page, "spawn('slime', 1400)");
  await untilRec(page, 'r.landed');
  const { landed, top } = await rec(page);
  expect(landed).toMatchObject({ hp: 950, contact: 0 });
  expect(900 - top).toBeGreaterThan(110);
  // 主角不受傷之後，拍下預備、最高點、落地
  await pressOnce(page, '3', 's.hero.invincible');
  await shootWhen(page, "s.enemies[0].frame.endsWith('attack_01')", 'forest-slime-windup');
  await shootWhen(page, 's.enemies[0].y < s.groundY - 110', 'forest-slime-pounce');
  await shootWhen(page, "s.enemies[0].frame.endsWith('attack_04')", 'forest-slime-land');
});

test('飛撲到最高點時放必殺技：靜止期間停在半空，解除後照樣落在 240 px 外', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  // 背對史萊姆，長條劍氣才不會打到它
  await page.keyboard.press('ArrowLeft');
  await until(page, "s.hero.facing === -1 && s.hero.state === 'Idle'");
  await watch(page, `
    const e = s.enemies[0];
    if (!e) return;
    if (r.start === undefined) { if (e.state === 'Attack' && e.y === s.groundY) r.start = e.x; return; }
    if (!r.cast && e.y < s.groundY - 115) {
      r.cast = true;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'a', code: 'KeyA', keyCode: 65 }));
    }
    if (s.hero.move === 'a_slash' && s.frozen) (r.ys ??= []).push(e.y);
    if (r.ys && e.y === s.groundY && r.end === undefined) r.end = e.x;
  `);
  await game(page, "spawn('slime', 1400)");
  await untilRec(page, 'r.end !== undefined');
  const { start, end, ys } = await rec(page);
  expect(ys.length).toBeGreaterThan(5);
  expect(new Set(ys).size).toBe(1);
  expect(ys[0]).toBeLessThan(900 - 50);
  expect(Math.abs(start - end - 240)).toBeLessThanOrEqual(2);
});

test('撲向地圖邊界：停在牆邊，不會出界', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(3780)');
  await until(page, 's.hero.x > 3700');
  await watch(page, `
    const e = s.enemies[0];
    if (!e) return;
    r.max = Math.max(r.max ?? 0, e.x);
    if (e.y < s.groundY - 100) r.up = true;
    if (r.up && e.y === s.groundY) r.landed = true;
  `);
  await game(page, "spawn('slime', 3640)");
  await untilRec(page, 'r.landed');
  // 世界右端的牆在 3816，身體半寬 52
  expect((await rec(page)).max).toBeCloseTo(3764, 0);
});

test('大史萊姆重壓：霸體中被打照樣撲出，落在起跳那一刻主角的位置，扣 120', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const e = s.enemies[0];
    if (!e) return;
    if (r.from === undefined && e.y < s.groundY - 1) { r.from = e.x; r.hero = s.hero.x; }
    if (r.from !== undefined) r.top = Math.min(r.top ?? Infinity, e.y);
    if (r.top < s.groundY - 200 && e.y === s.groundY && !r.landed) r.landed = { x: e.x, hp: s.hero.hp, outlined: e.outlined, tick: s.tick };
    if (r.landed) r.slams = s.sounds.giant_slime_body_slam ?? r.slams;
  `);
  await game(page, "spawn('big_slime', 1500)");
  await until(page, "s.enemies[0].state === 'Attack'");
  // 預備中揮一刀：霸體少一段，照樣撲出
  await page.keyboard.press('x');
  await untilRec(page, 'r.slams');
  const { hero, landed, slams } = await rec(page);
  expect(Math.abs(landed.x - hero)).toBeLessThanOrEqual(3);
  expect(landed).toMatchObject({ hp: 880, outlined: true });
  // 撞地聲跟著落地的那一刻，只播一次
  expect(slams).toHaveLength(1);
  expect(Math.abs(slams[0] - landed.tick)).toBeLessThanOrEqual(6);
  const [e] = (await state(page)).enemies;
  expect(e.armor.left).toBeLessThan(e.armor.max);
  await game(page, 'placeHero(950)');
  await shootWhen(page, 's.enemies[0].y < s.groundY - 200', 'forest-big-slime-slam');
});

test('角兔突刺：壓低預備 → 貼地衝過主角扣 80、只扣一次', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const e = s.enemies[0];
    if (!e || r.done) return;
    const i = Number(e.frame.match(/attack_0(\\d)$/)?.[1] ?? -1);
    if (i === 1) r.from = e.x;
    if (i === 2 || i === 3) r.low = Math.max(r.low ?? 0, Math.abs(e.y - s.groundY) + e.lift);
    if (i === 4) { r.done = true; r.to = e.x; r.hp = s.hero.hp; r.contact = s.contactHits; }
  `);
  await game(page, "spawn('horned_rabbit', 1420)");
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.low).toBe(0);
  expect(Math.abs(r.from - r.to - 240)).toBeLessThanOrEqual(2);
  expect(r).toMatchObject({ hp: 920, contact: 0 });

  await pressOnce(page, '3', 's.hero.invincible');
  await shootWhen(page, 's.enemies[0].lift > 35', 'forest-rabbit-hop');
  await shootWhen(page, "s.enemies[0].frame.endsWith('attack_01')", 'forest-rabbit-windup');
  await shootWhen(page, "s.enemies[0].frame.endsWith('attack_02')", 'forest-rabbit-stab');
});

test('毒液史萊姆：鼓起臉頰 → 酸液球拋物線落在主角站的地方，扣 60', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const b = s.bullets[0];
    if (b) { r.top = Math.min(r.top ?? Infinity, b.y); r.first ??= b.y; }
    if (s.hero.hp < 1000 && r.hp === undefined) { r.hp = s.hero.hp; r.contact = s.contactHits; r.left = s.bullets.length; }
  `);
  await game(page, "spawn('poison_slime', 1700)");
  await untilRec(page, 'r.hp !== undefined');
  const r = await rec(page);
  expect(r).toMatchObject({ hp: 940, contact: 0, left: 0 });
  expect(r.first - r.top).toBeGreaterThan(200);
  await pressOnce(page, '3', 's.hero.invincible');
  await shootWhen(page, "s.enemies[0].frame.endsWith('attack_01')", 'forest-poison-windup');
  await shootWhen(page, 's.bullets[0]?.y < s.groundY - 315', 'forest-poison-ball');
});

test('酸液球碰到地面就在那裡濺開消失，濺開不造成傷害', async ({ page }) => {
  await arena(page);
  await watch(page, `
    r.low = Math.max(r.low ?? 0, ...s.bullets.map((b) => b.y));
    if (s.bullets.length && !r.moved) { r.moved = true; window.__game.placeHero(700); }
    if (s.splashes.length && !r.splash) { r.splash = s.splashes[0]; r.frozen = true; window.__game.pause(); }
  `);
  await game(page, "spawn('poison_slime', 1700)");
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath('forest-poison-splash') });
  const r = await rec(page);
  expect(Math.abs(r.splash.x - 1200)).toBeLessThanOrEqual(2);
  expect(r.low + 22).toBeLessThanOrEqual(900.01);
  // 主角站到濺開的地方也沒事
  await game(page, 'placeHero(1200)');
  await resumeGame(page);
  await until(page, 's.splashes.length === 0');
  const { hero, sounds } = await state(page);
  expect(hero.hp).toBe(1000);
  // 吐球與濺開各有自己的聲音，不借用砲手的
  expect(sounds.slime_spit).toHaveLength(1);
  expect(sounds.slime_land).toHaveLength(1);
  expect(sounds.gunner_shot).toBeUndefined();
});

test('D 把酸液球反射回去：沿原路飛回，打倒毒液史萊姆，不回 MP', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await page.keyboard.press('ArrowRight');
  await watch(page, `
    const b = s.bullets[0];
    if (r.hit || !s.enemies[0]) return;
    if (!r.pressed && b && b.y > 600 && Math.abs(b.x - s.hero.x) < 260) {
      r.pressed = true;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'd', code: 'KeyD', keyCode: 68 }));
    }
    if (b?.reflected) {
      r.reflected ??= s.mpFromHits;
      r.top = Math.min(r.top ?? Infinity, b.y);
      if (b.y < 640 && !r.frozen) { r.frozen = true; window.__game.pause(); }
    }
    if (r.reflected !== undefined && s.enemies[0].hp <= 0) r.hit = { hp: s.enemies[0].hp, mp: s.mpFromHits };
  `);
  await pressOnce(page, '1', 's.hero.mp === 300');
  await game(page, "spawn('poison_slime', 1700)");
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath('forest-poison-reflect') });
  await resumeGame(page);
  await untilRec(page, 'r.hit');
  const r = await rec(page);
  expect(r.top).toBeLessThan(620);
  expect(r.hit).toEqual({ hp: 0, mp: r.reflected });
});

test('邂逅之森走完一輪：三張地圖清光敵人、進門 → 關卡完成 → 按 Z 回到大地圖', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  for (const map of [0, 1, 2]) {
    await until(page, `s.stage === 'forest-1' && s.map === ${map} && s.hero.state === 'Idle'`);
    await shoot(page, { path: shotPath(`forest-map${map + 1}`) });
    expect((await state(page)).doorOpen).toBe(false);
    await pressOnce(page, '4', 's.doorOpen');
    await game(page, 'placeHero(3680)');
    await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
    await page.keyboard.press('ArrowUp');
  }
  await until(page, 's.complete');
  // 這時按 Enter 沒有作用
  expect((await state(page)).hints.pause).toBeNull();
  await page.keyboard.press('z');
  await until(page, 's.worldMap !== null');
});

test('平台上的毒液史萊姆：留在平台上，從高處吐球打中地面的主角；在平台上被打倒，全部清光門會開', async ({ page }) => {
  await ready(page, '?stage=forest-1&map=2');
  const p = { left: 2280, right: 2760, top: 500 };
  const find = `s.enemies.find((e) => e.kind === 'poison_slime' && e.y < ${p.top + 60})`;
  // 主角站在平台左半邊底下的地面：離大史萊姆夠遠，球落地時角兔也還沒衝到；被別的怪打到就補滿再等，直到剛好被球扣 60
  await watch(page, `
    const e = ${find};
    if (!e || r.done) return;
    (r.feet ??= new Set()).add(Math.round(e.bodyBottom));
    r.stands = [...r.feet];
    r.min = Math.min(r.min ?? Infinity, e.x); r.max = Math.max(r.max ?? 0, e.x);
    for (const b of s.bullets) r.top = Math.min(r.top ?? Infinity, b.y);
    if (r.hp - s.hero.hp === 60) { r.done = true; return; }
    if (s.hero.hp < 1000) window.__game.setHp(1000);
    r.hp = 1000;
    if (s.hero.state === 'Idle' && Math.abs(s.hero.x - 2430) > 1) window.__game.placeHero(2430);
  `);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.stands).toEqual([p.top]);
  expect(r.min).toBeGreaterThanOrEqual(p.left);
  expect(r.max).toBeLessThanOrEqual(p.right);
  // 出手點在平台上方 80，再往上飛 260
  expect(r.top).toBeLessThan(p.top - 80 - 200);
  await pressOnce(page, '3', 's.hero.invincible');
  await shootWhen(page, `s.bullets.some((b) => b.y > 400) && s.cameraX > 1300`, 'forest-perch');

  // 引到平台右端：再一步就出去了，所以停在那裡等
  await game(page, 'placeHero(3400)');
  await until(page, `${find}.x > 2660`);
  const wait = (await state(page)).tick;
  await until(page, `s.tick > ${wait} + 90`);
  const edge = (await state(page)).enemies.find((e: { kind: string; y: number }) => e.kind === 'poison_slime' && e.y < p.top + 60);
  expect(edge.x).toBeLessThan(p.right);

  // 跳上去從左邊砍倒：往平台外面退，還是在平台上倒下，不會掉到地面
  await watch(page, `
    const e = ${find};
    if (e) { r.seen = true; r.feet = Math.max(r.feet ?? 0, e.bodyBottom); r.x = Math.max(r.x ?? 0, e.x); }
    else if (r.seen) r.gone = true;
    if (e && e.hp > 0 && s.hero.state === 'Idle' && !s.hero.move) {
      const x = e.x > 2520 ? e.x - 130 : e.x + 130;
      if (Math.abs(s.hero.x - x) > 10 || s.hero.y !== ${p.top}) return window.__game.placeHero(x, ${p.top});
      const key = (e.x - s.hero.x) * s.hero.facing > 0 ? ['x', 'KeyX', 88] : e.x > s.hero.x ? ['ArrowRight', 'ArrowRight', 39] : ['ArrowLeft', 'ArrowLeft', 37];
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: key[0], code: key[1], keyCode: key[2] }));
    }
  `);
  await untilRec(page, 'r.gone');
  const fall = await rec(page);
  expect(fall.feet).toBe(p.top);
  // 真的有往外退，但沒有離開平台
  expect(fall.x).toBeGreaterThan(edge.x);
  expect(fall.x).toBeLessThan(p.right);
  await pressOnce(page, '4', 's.enemies.length === 0 && s.doorOpen');
});

test('角兔頭目長衝刺：刨地 → 壓低身體衝到牆 → 暈住，這段時間碰到不受傷', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const e = s.enemies[0];
    if (!e || r.done) return;
    if (/charge_0[23]$/.test(e.frame)) { r.min = Math.min(r.min ?? Infinity, e.x); r.dash = true; if (s.hero.hp < 1000) r.hp ??= s.hero.hp; }
    if (s.shaking) r.shake ??= e.frame;
    r.sounds = Object.fromEntries(Object.entries(s.sounds).filter(([k]) => /^large_|_paw$/.test(k)).map(([k, t]) => [k, t.length]));
    if (e.dazed) (r.stars ??= new Set()).add(e.frame);
    if (r.stars) r.starFrames = [...r.stars];
    if (/dizzy_0[0-5]$/.test(e.frame)) r.back = e.x;
    if (r.dash && /charge_0[45]$/.test(e.frame) && r.dizzyAt === undefined) { r.dizzyAt = s.tick; r.x = e.x; window.__game.placeHero(e.x + 60); }
    if (r.dizzyAt !== undefined && e.state !== 'Attack') { r.done = true; r.dizzy = s.tick - r.dizzyAt; }
    else if (r.dizzyAt !== undefined) r.after = s.hero.hp;
  `);
  // 同一次呼叫就清掉開場的等待：晚一步牠先跳近，就不在長衝刺的距離了
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.spawn('rabbit_chief', 1700);
    g.readyAttacks();
  });
  await untilRec(page, 'r.done');
  const r = await rec(page);
  // 世界左端的牆在 24，身體半寬 90
  expect(r.x).toBeCloseTo(114, 0);
  expect(r).toMatchObject({ hp: 850, after: 850 });
  expect(Math.abs(r.dizzy - 90)).toBeLessThanOrEqual(6);
  // 撞牆時畫面震動；坐倒時往回彈 90；趴倒時頭上有星星，甩頭起身時就沒有
  expect(r.shake).toMatch(/charge_04$/);
  expect(r.back).toBeCloseTo(114 + 90, 0);
  // 預備時刨地一聲，衝出去是風聲，撞牆是撞擊聲
  expect(r.sounds).toEqual({ rabbit_chief_paw: 1, large_monster_dash: 1, large_monster_impact: 1 });
  expect(r.starFrames).toEqual(['enemies/rabbit_chief/dizzy/dizzy_01', 'enemies/rabbit_chief/dizzy/dizzy_02']);

  await pressOnce(page, '3', 's.hero.invincible');
  // 頭目沒在出招就把主角擺到牠前方 650 px，引牠長衝刺：錯過一次就等下一次
  const bait = "const c = s.enemies[0]; if (c.state !== 'Attack') window.__game.placeHero(c.x + (c.x < 1900 ? 650 : -650));";
  await shootWhen(page, "s.enemies[0].frame.endsWith('charge_01')", 'forest-chief-windup', bait);
  await shootWhen(page, "s.enemies[0].frame.endsWith('charge_02') && Math.abs(s.enemies[0].x - s.hero.x) < 400", 'forest-chief-charge', bait);
  await shootWhen(page, "s.enemies[0].dazed", 'forest-chief-dizzy',
    // 衝出來之後，主角移到牠要撞的那面牆附近，鏡頭才拍得到
    `${bait} if (/charge_0[23]$/.test(c.frame)) window.__game.placeHero(c.facing > 0 ? 3100 : 740);`);
});

const BOSS = '?stage=forest-1&map=3&boss=1';
/** 從頭目前面走進場地，等鏡頭鎖好 */
async function startFight(page: Page) {
  await ready(page, BOSS);
  await page.keyboard.down('ArrowRight');
  await until(page, "s.fight.state === 'on'");
  await page.keyboard.up('ArrowRight');
  await until(page, 's.cameraX === 1920');
}

test('開戰前：從入口放 A 打不到頭目，頭目站著不動', async ({ page }) => {
  await ready(page, '?stage=forest-1&map=3');
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.press('a');
  await until(page, 's.beams.length > 0');
  await until(page, 's.beams.length === 0');
  const { enemies, fight } = await state(page);
  expect(fight).toEqual({ state: 'waiting', name: '' });
  expect(enemies.find((e: any) => e.kind === 'rabbit_chief')).toMatchObject({ x: 3300, hp: 1800, state: 'Idle' });
});

test('頭目戰：鏡頭鎖在場地、出現血條；走路、裂空刃、X、暴風圈都過不了左邊的牆，頭目往左衝也撞在同一道牆', async ({ page }) => {
  await startFight(page);
  expect(await state(page)).toMatchObject({ fight: { name: '角兔頭目' }, bounds: { left: 1944 }, enemies: [{ kind: 'rabbit_chief' }] });
  // 頭目的血條置中、寬 800，外框 4：右上角的提示不碰到它
  expect((await state(page)).hints.pause.left).toBeGreaterThan(1364);
  await shoot(page, { path: shotPath('forest-boss') });
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  // 一路靠左：走到底，再往左放裂空刃、揮劍、放暴風圈
  await watch(page, `
    const chief = s.enemies[0];
    r.hero = Math.min(r.hero ?? Infinity, s.hero.x);
    r.storm = Math.min(r.storm ?? Infinity, ...s.storms.map((o) => o.x));
    if (s.storms.length) r.stormed = true;
    if (s.hero.move) r[s.hero.move] = true;
    if (/charge_0[45]$/.test(chief.frame)) r.chief = Math.min(r.chief ?? Infinity, chief.x);
    // 主角的部分做完了還沒看到牠撞左邊的牆：在場地兩端引牠長衝刺，錯過一次就等下一次
    const left = r.chief < 2400;
    if (r.stormed && !left && !s.storms.length && s.hero.move === null && chief.state !== 'Attack') window.__game.placeHero(chief.x > 2900 ? 2000 : 3700);
    r.done = r.stormed && left;
    r.camera = Math.min(r.camera ?? Infinity, s.cameraX);
  `);
  await page.keyboard.down('ArrowLeft');
  await until(page, 's.hero.x <= 1975');
  // 每一招都等真的出了、再等它做完才按下一招：剛按完招式還沒開始，只等「沒在出招」會馬上成立，後面的鍵就在出招途中過期
  await page.keyboard.press('c');
  await untilRec(page, 'r.c_dash');
  await until(page, 's.hero.move === null');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.press('x');
  await untilRec(page, 'r.x1');
  await until(page, 's.hero.move === null');
  await page.keyboard.press('d');
  await untilRec(page, 'r.done');
  await until(page, 's.storms.length === 0');
  const r = await rec(page);
  // 牆在 1944；主角半寬 30、頭目半寬 90
  expect(r.hero).toBeGreaterThanOrEqual(1974 - 0.1);
  expect(r.chief).toBeCloseTo(2034, 0);
  expect(r.storm).toBeGreaterThan(1944);
  expect(r.camera).toBe(1920);
});

test('打滿 12 段破甲；打倒後血條消失、鏡頭恢復跟隨、走得回左邊；只剩頭目時門不開', async ({ page }) => {
  await startFight(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  expect((await state(page)).doorOpen).toBe(false);
  await watch(page, `
    const chief = s.enemies[0];
    if (chief && chief.armor.left === 0 && chief.state === 'Hurt' && !r.broken) r.broken = { hp: chief.hp, outlined: chief.outlined };
  `);
  // 面向頭目放 A：斬擊加劍氣最多 15 段
  await page.keyboard.press('a');
  await untilRec(page, 'r.broken');
  expect((await rec(page)).broken.hp).toBeLessThan(1800);
  await pressOnce(page, '4', "s.fight.state === 'over'");
  await until(page, "s.fight.name === '' && s.bounds.left === 24 && s.doorOpen");
  await game(page, 'placeHero(1000)');
  await until(page, 's.cameraX < 100 && s.hero.x === 1000');
});

test('頭目戰死亡：從第 3 張開始的回到入口，從頭目前面開始的回到頭目前面；頭目與場地都重置', async ({ page }) => {
  await startFight(page);
  await game(page, 'setHp(1)');
  await retry(page);
  await until(page, "s.fight.state === 'waiting' && s.hero.x === 2100");
  expect(await state(page)).toMatchObject({ bounds: { left: 24 }, enemies: [{ kind: 'rabbit_chief', x: 3300, hp: 1800 }], hero: { hp: 1000 } });

  await ready(page, '?stage=forest-1&map=3');
  await game(page, 'placeHero(2250)');
  await until(page, "s.fight.state === 'on'");
  // 沒打的三隻小怪留在場地外面
  await until(page, 's.cameraX === 1920');
  const { enemies } = await state(page);
  expect(enemies).toHaveLength(4);
  for (const e of enemies.slice(0, 3)) expect(e.x).toBeLessThan(1920);
  await game(page, 'setHp(1)');
  await retry(page);
  await until(page, "s.fight.state === 'waiting' && s.hero.x === 240 && s.enemies.length === 4");
});

test('音樂：換地圖接著播、暫停時停住、重來時恢復；開戰換成頭目的音樂，打倒或死亡後換回來；測試關沒有音樂', async ({ page }) => {
  const forest = "s.music.sunbeam_dash?.state === 'playing' && !s.music.horn_rush";
  const chief = "s.music.horn_rush?.state === 'playing' && !s.music.sunbeam_dash";
  await ready(page, '?stage=forest-1');
  await until(page, `${forest} && s.music.sunbeam_dash.seek > 1`);
  await game(page, 'enter(1)');
  await until(page, 's.map === 1');
  const { music } = await state(page);
  expect(music.sunbeam_dash.seek).toBeGreaterThan(1);

  await page.keyboard.press('Escape');
  await until(page, "s.paused && s.music.sunbeam_dash.state === 'paused'");
  // 回到大地圖再進來
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', 's.worldMap');
  await pressOnce(page, 'z', `s.stage === 'forest-1' && s.map === 0 && ${forest}`);

  await startFight(page);
  await until(page, chief);
  await game(page, 'setHp(1)');
  await retry(page);
  await until(page, `s.fight.state === 'waiting' && ${forest}`);
  await game(page, 'placeHero(2250)');
  await until(page, chief);
  await pressOnce(page, '4', "s.fight.state === 'over'");
  await until(page, forest);

  await ready(page);
  expect((await state(page)).music).toEqual({});
});
