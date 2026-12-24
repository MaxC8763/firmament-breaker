import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { pressOnce, ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch } from './helpers';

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

/** cond（s＝getState()）成立的那一幀定格截圖，拍完繼續。會換掉前一個 watch，先把要的紀錄讀完 */
async function shootWhen(page: Page, cond: string, name: string) {
  await watch(page, `if (!r.frozen && (${cond})) { r.frozen = true; window.__game.pause(); }`);
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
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

test('三種擬體的樣子，與打倒後的融化', async ({ page }) => {
  await arena(page);
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  for (const [i, kind] of ['slime', 'poison_slime', 'horned_rabbit'].entries()) {
    await game(page, `spawn('${kind}', ${1450 + i * 220}, true)`);
    await game(page, `spawn('${kind}', ${1100 - i * 220})`);
  }
  await shootWhen(page, 's.enemies.length === 6', 'void-mimics');
  await page.keyboard.press('4');
  await shootWhen(page, "s.melts.length === 3 && s.melts[0].frame.endsWith('_01')", 'void-melt');
  await until(page, 's.melts.length === 0 && s.enemies.length === 0');
});
