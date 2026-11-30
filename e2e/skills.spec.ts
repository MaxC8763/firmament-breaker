import { expect, test, type Page } from '@playwright/test';
import { DASH, ENEMIES } from '../src/data/tuning';
import { shotPath } from './env';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { pressOnce, ready, rec, resumeGame, until, untilRec, walkRightUntil, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 60_000 });

test.beforeEach(({ page }) => ready(page));

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 在網頁裡送一次按鍵（和真的鍵盤一樣送到 window）：watch 裡每幀判斷時機時用 */
const PRESS = `(key, code, keyCode) => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode })); }`;

test('C 穿過重甲兵，停在它後方；路上打中它 1 段', async ({ page }) => {
  // 第 3 張右端有一隻重甲兵。開無敵，主角站到它左邊 150 px：突進 240 px 的終點會壓在它身上，要移到它後方
  await game(page, `enter(2, 1000, ${ENEMIES.heavy.hp})`);
  await until(page, 's.map === 2');
  await pressOnce(page, '3', 's.hero.invincible');
  await watch(page, `
    const press = ${PRESS};
    const h = s.enemies.find((e) => e.kind === 'heavy');
    if (!r.placed) return void (window.__game.placeHero(h.x - 150), (r.placed = true));
    if (!r.pressed && s.hero.state === 'Idle') {
      r.pressed = true;
      r.before = { heroX: s.hero.x, heavyX: h.x, hp: h.hp, mp: s.hero.mp };
      return press('c', 'KeyC', 67);
    }
    if (r.pressed && s.hero.move === 'c_dash') r.dashing = true;
    if (r.dashing && !r.after && s.hero.move !== 'c_dash') r.after = { heroX: s.hero.x, heavyX: h.x, hp: h.hp };
  `);
  await untilRec(page, 'r.after');
  const { before, after } = await rec(page);
  console.log(`主角 ${Math.round(before.heroX)} → ${Math.round(after.heroX)}，重甲兵在 ${Math.round(after.heavyX)}`);
  // 主角的 body 左緣在重甲兵 body 右緣的後方
  const heavyRight = after.heavyX + hitboxes.enemies.heavy.body.x + hitboxes.enemies.heavy.body.w;
  expect(after.heroX + hitboxes.body.x).toBeGreaterThanOrEqual(heavyRight);
  expect(before.hp - after.hp).toBe(DASH.damage);
});

test('D 施放中敵人與飛行中的彈丸都停住，施放完才繼續動', async ({ page }) => {
  // 第 2 張：主角（無敵）站在 1700，左邊的砲手在射程內朝主角射、旁邊的小兵追過來。彈丸飛到離主角 450 px 以外時按 D：
  // 斬擊搆不到彈丸，施放中（招式是 d_slash）每幀比對所有敵人與彈丸的位置
  await game(page, 'enter(1, 1000, 300)');
  await until(page, 's.map === 1');
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(1700)');
  await watch(page, `
    const press = ${PRESS};
    const pos = JSON.stringify([s.enemies.map((e) => e.x), s.bullets.map((b) => b.x)]);
    if (!r.pressed && s.hero.state === 'Idle' && s.bullets.some((b) => s.hero.x - b.x > 450)) {
      r.pressed = true;
      return press('d', 'KeyD', 68);
    }
    if (s.hero.move === 'd_slash') {
      if (!r.cast) r.cast = { pos, frames: 0, bullets: s.bullets.length };
      r.cast.frames++;
      if (pos !== r.cast.pos) r.moved = pos;
    } else if (r.cast && pos !== r.cast.pos) r.resumed = true;
  `);
  await untilRec(page, 'r.resumed');
  const r = await rec(page);
  console.log(`施放中取樣 ${r.cast.frames} 幀，場上 ${r.cast.bullets} 發彈丸`);
  expect(r.cast.bullets).toBeGreaterThan(0);
  expect(r.cast.frames).toBeGreaterThan(1);
  expect(r.moved).toBeUndefined();
});

test('D 把砲手的彈丸反射回去打中砲手；命中回復的 MP 不增加', async ({ page }) => {
  // 第 2 張入口前方的砲手朝主角射：主角（無敵）站在入口，彈丸飛到前方 260 px 內就按 D
  await game(page, 'enter(1, 1000, 300)');
  await until(page, 's.map === 1');
  await pressOnce(page, '3', 's.hero.invincible');
  await watch(page, `
    const press = ${PRESS};
    const gunner = s.enemies.find((e) => e.kind === 'gunner' && e.x < 1000);
    if (!r.pressed && s.bullets.some((b) => !b.reflected && b.x - s.hero.x < 260)) {
      r.pressed = { mpFromHits: s.mpFromHits };
      return press('d', 'KeyD', 68);
    }
    if (s.bullets.some((b) => b.reflected)) r.reflected = true;
    if (r.reflected && !r.hit && gunner.hp < ${ENEMIES.gunner.hp}) r.hit = { hp: gunner.hp, mpFromHits: s.mpFromHits };
  `);
  await untilRec(page, 'r.hit');
  const r = await rec(page);
  expect(r.hit.hp).toBe(ENEMIES.gunner.hp - ENEMIES.gunner.bulletDamage);
  expect(r.hit.mpFromHits).toBe(r.pressed.mpFromHits);
});

test('暴風圈對同一隻小兵造成多段傷害', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await pressOnce(page, 'Backquote', '!s.devShown');
  // 走到第一隻小兵 400 px 內停下，等它追到 150 px 內就按 D；暴風圈打中它 2 段的那一幀定格截圖
  await walkRightUntil(page, 's.enemies.some((e) => e.x - s.hero.x < 400)');
  await watch(page, `
    const press = ${PRESS};
    if (!r.pressed && s.enemies.some((e) => Math.abs(e.x - s.hero.x) < 150)) {
      r.pressed = true;
      return press('d', 'KeyD', 68);
    }
    if (!r.shot && s.storms.some((st) => st.hits >= 2)) {
      r.shot = true;
      window.__game.pause();
    }
  `);
  await untilRec(page, 'r.shot');
  await until(page, 's.paused');
  await page.screenshot({ path: shotPath('skills-storm') });
  await resumeGame(page);
});
