import { expect, test, type Page } from '@playwright/test';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { ENEMIES, X_SPACING } from '../src/data/tuning';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch, xxx } from './helpers';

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

/** 按 4 清光，拍倒下的樣子。只播一次、一格很短：先開始取樣再按，一幀只跑一個 tick */
async function shootKilled(page: Page, cond: string, name: string) {
  await game(page, 'oneTickPerFrame(true)');
  const shot = shootWhen(page, cond, name);
  await page.keyboard.press('4');
  await shot;
  await game(page, 'oneTickPerFrame(false)');
}

test('異空擬體：用紅黑色的圖、X1 一下就倒，融化之後消失；原版照播自己的死亡動作', async ({ page }) => {
  await arena(page);
  await game(page, 'enemyAttacks(false)');
  await game(page, "spawn('slime', 1380, true)");
  await until(page, "s.enemies[0]?.frame.startsWith('enemies/void_slime/')");
  await watch(page, `
    const e = s.enemies[0];
    if (e) (r.frames ??= {})[e.frame.split('/').slice(1, 3).join('/')] = true;
    if (s.melts.length) { r.melted = s.melts[0]; (r.steps ??= {})[s.melts[0].frame] = true; }
    if (r.melted && s.melts.length === 0) r.gone = true;
  `);
  await page.keyboard.press('x');
  await untilRec(page, 'r.gone');
  const r = await rec(page);
  expect(Object.keys(r.frames).every((f) => f.startsWith('void_slime/'))).toBe(true);
  expect(Object.keys(r.frames)).not.toContain('void_slime/death');
  expect(Object.keys(r.steps).length).toBeGreaterThanOrEqual(5);
  const s = await state(page);
  expect(s).toMatchObject({ mpFromHits: 5, enemies: [], doorOpen: true });
  expect(s.sounds.void_melt).toHaveLength(1);

  await game(page, "spawn('slime', 1380)");
  await watch(page, 'const e = s.enemies[0]; if (e) (r.frames ??= {})[e.frame] = true; if (s.melts.length) r.melted = true;');
  await until(page, 's.enemies.length === 1');
  await page.keyboard.press('x');
  await until(page, 's.enemies.length === 0');
  const own = await rec(page);
  expect(Object.keys(own.frames)).toContain('enemies/slime/death/death_01');
  expect(own.melted).toBeUndefined();
});

test('森林的三種擬體的樣子，與打倒後的融化', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  for (const [i, kind] of ['slime', 'poison_slime', 'horned_rabbit'].entries()) {
    await game(page, `spawn('${kind}', ${1450 + i * 220}, true)`);
    await game(page, `spawn('${kind}', ${1100 - i * 220})`);
  }
  await shootWhen(page, 's.enemies.length === 6', 'void-mimics');
  await shootKilled(page, "s.melts.length === 3 && s.melts[0].frame.endsWith('_01')", 'void-melt');
  await until(page, 's.melts.length === 0 && s.enemies.length === 0');
});

/** 從 x＝1200 往右放一次裂空刃，回傳結束時主角的 x */
async function dash(page: Page) {
  await game(page, 'placeHero(1200)');
  await until(page, "s.hero.x === 1200 && s.hero.state === 'Idle'");
  await pressOnce(page, '1', 's.hero.mp === 300');
  await page.keyboard.press('c');
  await until(page, "s.hero.x > 1210 && s.hero.move === null && s.hero.state === 'Idle'", 15_000);
  return (await state(page)).hero.x;
}

test('異空柱不擋路：裂空刃的落點有沒有柱子都一樣；碰到不受傷', async ({ page }) => {
  await arena(page);
  const without = await dash(page);
  // 站在裂空刃沒有障礙時的落點上
  await game(page, `spawn('void_pillar', ${Math.round(without)})`);
  expect(await dash(page)).toBeCloseTo(without, 0);
  const { tick } = await state(page);
  await until(page, `s.tick > ${tick + 30}`);
  expect(await state(page)).toMatchObject({ hero: { hp: 1000 }, contactHits: 0 });
});

test('異空柱：X 連段停在柱子前面，原地打到碎', async ({ page }) => {
  await arena(page);
  await game(page, "spawn('void_pillar', 1380)");
  // 主角 hurtbox 的前緣和柱子剩一段間距的位置
  const pillar = hitboxes.enemies.void_pillar.hurtbox;
  const stop = 1380 + pillar.x - X_SPACING.gap - (hitboxes.hurtbox.x + hitboxes.hurtbox.w);
  await watch(page, 'if (s.enemies[0]?.hp > 0) r.maxX = Math.max(r.maxX ?? 0, s.hero.x);');
  await xxx(page);
  await until(page, "s.hero.move === null && s.hero.state === 'Idle'");
  expect((await state(page)).hero.x).toBeCloseTo(stop, 0);
  await xxx(page);
  await until(page, 's.enemies.length === 0');
  expect((await rec(page)).maxX).toBeCloseTo(stop, 0);
});

test('異空柱：打一半換受損的圖、打碎前門不開；碎掉之後消失', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, "spawn('void_pillar', 1340)");
  await until(page, 's.enemies.length === 1 && !s.doorOpen');
  await shootWhen(page, "s.enemies[0].frame.includes('/idle/')", 'void-pillar');
  await watch(page, 'const e = s.enemies[0]; if (!e) return; (r.states ??= {})[e.state] = true; (r.xs ??= {})[e.x] = true; if (e.hp > 0 && s.doorOpen) r.early = true;');
  for (let i = 0; i < 12 && !(await state(page)).enemies[0].frame.includes('/hurt/'); i++) {
    const { hp } = (await state(page)).enemies[0];
    await page.keyboard.press('x');
    await until(page, `s.enemies[0].hp < ${hp}`);
    await until(page, "s.hero.move === null && s.hero.state === 'Idle'");
    await game(page, 'placeHero(1200)');
    await until(page, 's.hero.x === 1200');
  }
  const half = (await state(page)).enemies[0];
  expect(half.hp).toBeLessThanOrEqual(ENEMIES.void_pillar.hp / 2);
  const r = await rec(page);
  expect(Object.keys(r.states)).toEqual(['Idle']);
  expect(Object.keys(r.xs)).toHaveLength(1);
  expect(r.early).toBeUndefined();
  expect((await state(page)).mpFromHits).toBeGreaterThan(0);

  await shootWhen(page, "s.enemies[0].flash === null && s.enemies[0].frame.includes('/hurt/')", 'void-pillar-damaged');
  await shootKilled(page, "s.enemies[0]?.frame.endsWith('death_00')", 'void-pillar-break');
  await until(page, 's.enemies.length === 0 && s.doorOpen');
  expect((await state(page)).sounds.void_pillar_break).toHaveLength(1);
});

/** 邂逅之森第 2 張，清空敵人（可生的種類照地圖的清單），主角無敵、站到 x＝1200，前方放一根柱子 */
async function forestPillar(page: Page) {
  await ready(page, '?stage=forest-1&map=2');
  await pressOnce(page, '3', 's.hero.invincible');
  await page.keyboard.press('4');
  await until(page, 's.enemies.length === 0');
  await game(page, 'placeHero(1200)');
  await until(page, "s.hero.x === 1200 && s.hero.state === 'Idle'");
  await game(page, "spawn('void_pillar', 1700)");
}

test('異空柱生怪：預告之後從靠主角的那一側冒出，站 500 ms 才動，種類照順序輪流、最多 3 隻；打碎並清光擬體門才開', async ({ page }) => {
  await forestPillar(page);
  await watch(page, `
    const [pillar, ...mimics] = s.enemies;
    if (!pillar) return;
    if (pillar.frame.includes('/spawn/') && !r.warned) r.warned = s.tick;
    r.most = Math.max(r.most ?? 0, mimics.length);
    for (const m of mimics) {
      const at = ((r.born ??= {})[m.id] ??= { kind: m.kind, x: m.x, tick: s.tick, mimic: m.mimic, side: pillar.x - m.x });
      if (at.moved === undefined && Math.abs(m.x - at.x) > 1) at.moved = s.tick - at.tick;
    }
    if (Object.keys(r.born ?? {}).length === 3) r.full ??= s.tick;
    if (r.full && s.tick > r.full + 420) r.done = true;
  `);
  await untilRec(page, 'r.done', 90_000);
  const r = await rec(page);
  const born = Object.values(r.born) as { kind: string; x: number; tick: number; mimic: boolean; side: number; moved?: number }[];
  expect(born.map((b) => b.kind)).toEqual(['slime', 'poison_slime', 'horned_rabbit']);
  expect(r.most).toBe(3);
  for (const b of born) expect(b).toMatchObject({ mimic: true, side: 95 });
  expect(born[0].tick - r.warned).toBeGreaterThanOrEqual(25);
  for (const b of born) expect(b.moved ?? Infinity).toBeGreaterThanOrEqual(28);
  const s = await state(page);
  expect(s.sounds.void_emerge).toHaveLength(3);
  expect(s.doorOpen).toBe(false);
  await page.keyboard.press('4');
  await until(page, 's.enemies.length === 0 && s.doorOpen');
});

test('異空柱生怪的預告與冒出的樣子', async ({ page }) => {
  await forestPillar(page);
  await shootWhen(page, "s.enemies[0].frame.includes('/spawn/')", 'void-pillar-warning');
  await shootWhen(page, 's.enemies.length === 2', 'void-pillar-spawn');
});

test('異空角兔頭目的融化突襲：刨地 → 一灘滑到主角腳下 → 竄出扣 150、只扣一次 → 成形時碰到不受傷', async ({ page }) => {
  await arena(page);
  await watch(page, `
    const e = s.enemies[0];
    if (!e || r.done) return;
    const f = e.frame.split('/').pop();
    if (/^(charge|burst)_/.test(f) && (r.frames ??= []).at(-1) !== f) r.frames.push(f);
    if (/burst_0[0-2]/.test(f)) { r.outlined ||= e.outlined; r.puddleHp = s.hero.hp; }
    if (/burst_03/.test(f)) r.x ??= e.x;
    if (/burst_04/.test(f)) r.bottom = e.bodyBottom;
    if (/burst_05/.test(f) && !r.formed) { r.formed = s.hero.hp; r.min = s.hero.hp; window.__game.placeHero(e.x); }
    if (r.formed && e.state === 'Attack') r.min = Math.min(r.min, s.hero.hp);
    if (r.formed && e.state !== 'Attack') { r.done = true; r.sounds = s.sounds; }
  `);
  await game(page, "spawn('void_rabbit', 1750)");
  await untilRec(page, 'r.done');
  const r = await rec(page);
  expect(r.frames).toEqual(['charge_00', 'charge_01', 'burst_00', 'burst_01', 'burst_02', 'burst_03', 'burst_04', 'burst_05']);
  expect(r.x).toBeCloseTo(1200, 0);
  expect(r).toMatchObject({ outlined: false, puddleHp: 1000, formed: 850, min: 850 });
  // 竄出那張的畫布比較高，身體的判定框照樣踩在地面
  expect(r.bottom).toBeCloseTo((await state(page)).groundY, 0);
  expect(r.sounds.rabbit_chief_paw).toHaveLength(1);
  expect(r.sounds.large_monster_dash).toHaveLength(2);
});

test('異空角兔頭目的樣子：刨地、一灘、冒泡、竄到最高、成形，倒下時融化', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, "spawn('void_rabbit', 1850)");
  // 沒在出招就把主角擺到牠前方 550 px，引牠突襲
  const bait = "const c = s.enemies[0]; if (c.state !== 'Attack') window.__game.placeHero(c.x + (c.x < 1900 ? 550 : -550));";
  for (const [frame, name] of [['charge_01', 'paw'], ['burst_01', 'puddle'], ['burst_02', 'bubble'], ['burst_04', 'burst'], ['burst_05', 'form']])
    await shootWhen(page, `c.frame.endsWith('${frame}')`, `void-rabbit-${name}`, bait);
  // 靠近就換成頂角突刺
  await shootWhen(page, "/attack_0[34]$/.test(c.frame)", 'void-rabbit-stab', "const c = s.enemies[0]; if (c.state !== 'Attack') window.__game.placeHero(c.x + (c.x < 1900 ? 200 : -200));");
  await shootKilled(page, "s.melts[0]?.frame.endsWith('_01')", 'void-rabbit-melt');
});

test('邂逅之森第二關走完一輪：三張清光、進門 → 關卡完成；開戰換音樂、場外的柱子停止生怪，打倒後換回來', async ({ page }) => {
  const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;
  await ready(page, '?stage=forest-2');
  for (const map of [0, 1, 2]) {
    await until(page, `s.stage === 'forest-2' && s.map === ${map} && s.hero.state === 'Idle' && ${music('sunbeam_dash')}`);
    await shoot(page, { path: shotPath(`forest2-map${map + 1}`) });
    if (map === 2) {
      await pressOnce(page, '3', 's.hero.invincible');
      await game(page, 'placeHero(2250)');
      await until(page, `s.fight.state === 'on' && s.cameraX === 1920 && ${music('distorted_life')}`);
      const { tick, enemies, fight } = await state(page);
      expect(fight.name).toBe('異空角兔頭目');
      const made = (list: { owner?: string }[]) => list.filter((e) => e.owner).length;
      await shoot(page, { path: shotPath('forest2-boss') });
      // 比生一次的間隔還久
      await until(page, `s.tick >= ${tick + 420}`);
      expect(made((await state(page)).enemies)).toBeLessThanOrEqual(made(enemies));
      // 站滿 10 秒會打盹，打盹時進不了門：按一下叫醒、重新計時
      await page.keyboard.press('ArrowUp');
    }
    expect((await state(page)).doorOpen).toBe(false);
    await pressOnce(page, '4', 's.doorOpen');
    if (map === 2) await until(page, `s.fight.state === 'over' && ${music('sunbeam_dash')}`);
    await game(page, 'placeHero(3680)');
    await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
    await page.keyboard.press('ArrowUp');
  }
  await until(page, 's.complete');
});
