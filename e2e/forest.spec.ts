import { expect, test } from '@playwright/test';
import { pressOnce, ready, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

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
