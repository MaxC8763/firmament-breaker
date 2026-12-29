import { expect, test } from '@playwright/test';
import { shotPath } from './env';
import { ready, shoot, shootFailure, state, until } from './helpers';

test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

/** 每一區看得到哪幾種：霧、光束、調色、暗角、光暈（燈、主角、光點共用一張圖）、陰影 */
const REGIONS = [
  { name: 'mine', query: '?stage=mine-1&map=1', kinds: ['mood_edge', 'mood_flat', 'mood_fog', 'mood_glow'], shadow: true },
  { name: 'forest-void', query: '?stage=forest-3&map=1', kinds: ['mood_edge', 'mood_flat', 'mood_fog', 'mood_glow', 'mood_shaft'], shadow: true },
  { name: 'forest', query: '?stage=forest-1&map=2', kinds: ['mood_fog', 'mood_shaft'], shadow: false },
  { name: 'jump', query: '?stage=salgia-jump&map=1', kinds: ['mood_fog', 'mood_shaft'], shadow: false },
  { name: 'salgia', query: '?stage=salgia&map=1', kinds: [], shadow: true },
  { name: 'practice', query: '?stage=salgia-practice&map=1', kinds: [], shadow: true },
  { name: 'test', query: '?stage=test', kinds: [], shadow: false },
];
for (const { name, query, kinds, shadow } of REGIONS)
  test(`光影：${name} 只有自己那一套，全部畫在門與角色後面`, async ({ page }) => {
    await ready(page, query);
    await until(page, 's.tick > 5');
    const { mood } = await state(page);
    expect(Object.keys(mood.counts).sort()).toEqual(kinds);
    expect(mood.behind).toBe(true);
    expect(mood.shadows > 0).toBe(shadow);
    if (name !== 'test') await shoot(page, { path: shotPath(`mood-${name}`), mood: true });
  });

test('光影：史萊姆王與深淵巨蛛腳下沒有陰影，只有主角的；地上的影子只會是落點的預告', async ({ page }) => {
  for (const query of ['?stage=forest-3&map=1&boss=1', '?stage=mine-1&map=4&boss=1']) {
    await ready(page, query);
    await until(page, 's.tick > 30 && s.enemies.length === 1');
    expect((await state(page)).mood.shadows, query).toBe(1);
  }
});

test('光影：跳起來時陰影留在地上變淡，跳到高處就看不到', async ({ page }) => {
  await ready(page, '?stage=forest-3&map=1');
  await until(page, 's.tick > 5 && s.mood.shadows === 1');
  await page.keyboard.down('z');
  await until(page, 's.mood.shadows === 0');
  await page.keyboard.up('z');
  await until(page, 's.mood.shadows === 1');
});
