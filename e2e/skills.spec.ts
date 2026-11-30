import { expect, test, type Page } from '@playwright/test';
import { DASH, ENEMIES } from '../src/data/tuning';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { pressOnce, ready, rec, until, untilRec, watch } from './helpers';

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
