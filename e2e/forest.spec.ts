import { expect, test, type Page } from '@playwright/test';
import { FOREST } from '../src/data/tuning';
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

/** cond（s＝getState()）成立的那一幀定格截圖，拍完繼續 */
async function shootWhen(page: Page, cond: string, name: string) {
  await watch(page, `if (!r.frozen && (${cond})) { r.frozen = true; window.__game.pause(); }`);
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
}

test('網址指定關卡與第幾張：直接進那一張；不存在的關卡進第一關的開頭', async ({ page }) => {
  await ready(page, '?stage=test&map=2');
  expect(await state(page)).toMatchObject({ stage: 'test', map: 1 });
  await ready(page, '?stage=xxx');
  expect(await state(page)).toMatchObject({ map: 0, hero: { hp: 1000, mp: 0 } });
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
