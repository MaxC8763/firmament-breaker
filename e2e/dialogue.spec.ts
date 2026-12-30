import { expect, test, type Page } from '@playwright/test';
import { DIALOGUE } from '../src/data/dialogue';
import { shotPath } from './env';
import { die, pressOnce, ready, retry, shoot, shootFailure, state, until } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
/** 從大地圖進目前選到的那一關 */
async function enter(page: Page, stage: string, done: string[] = []) {
  await ready(page, '?stage=map');
  if (done.length) {
    await page.evaluate((v) => localStorage.setItem('firmament-breaker:cleared', v), JSON.stringify(done));
    await ready(page, '?stage=map');
  }
  await page.keyboard.press('z');
  await until(page, `s.stage === '${stage}'`);
}
/** 一句一句看完：文字與表情照資料的順序。只給全部都是小悠說的那幾段用。each＝每一句做的事 */
async function read(page: Page, id: 'forest1' | 'forest2' | 'king' | 'forestEnd', each = async (_face: string) => {}, key = 'z') {
  for (const { text, face } of DIALOGUE[id]) {
    await until(page, `s.dialogue?.text === '${text}' && s.dialogue.face === '${face}' && s.dialogue.portrait === 'yuu_${face}' && !s.dialogue.dim`);
    await each(face);
    await page.keyboard.press(key);
  }
  await until(page, 's.dialogue === null');
}
/** 逐句截圖，檔名帶表情 */
const shot = (page: Page, name: string) => async (face: string) => void (await shoot(page, { path: shotPath(`dialogue-${name}-${face}`) }));
/** 清光、走進門 */
async function door(page: Page) {
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, 'placeHero(3680)');
  await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
  await page.keyboard.press('ArrowUp');
}

test('進第一關先對話：關卡停住、音樂照播；Z 一句一句看完，最後那一下不會變成跳躍', async ({ page }) => {
  await enter(page, 'forest-1');
  await until(page, "s.dialogue !== null && s.music.sunbeam_dash?.state === 'playing'");
  const { tick, music } = await state(page);
  await until(page, `s.music.sunbeam_dash.seek > ${music.sunbeam_dash.seek + 0.5}`);
  expect((await state(page)).tick).toBe(tick);
  expect((await state(page)).hints).toEqual({ start: null, pause: null });
  await read(page, 'forest1', shot(page, 'forest1'));
  await until(page, `s.tick > ${tick + 20}`);
  expect((await state(page)).hints).toEqual({ start: expect.anything(), pause: expect.anything() });
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', y: 900 } });
});

for (const key of ['Enter', 'Space']) test(`對話中按 ${key} 是下一句，按完最後一句不會打開暫停`, async ({ page }) => {
  await enter(page, 'forest-1');
  await read(page, 'forest1', undefined, key);
  await until(page, 's.tick > 20');
  expect(await state(page)).toMatchObject({ paused: false, pauseMenu: null });
  await pressOnce(page, 'Enter', 's.pauseMenu !== null');
});

test('Esc 跳過整段：不會打開暫停，之後能正常操作；同一次開遊戲不重播', async ({ page }) => {
  await enter(page, 'forest-1');
  await until(page, 's.dialogue !== null');
  // 對話中按的方向鍵與跳躍都不算
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await until(page, 's.dialogue === null && s.tick > 10');
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', move: null } });
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.x > 300');
  await page.keyboard.up('ArrowRight');
  // 死亡重來
  await die(page);
  await retry(page);
  await until(page, "s.hero.hp === 1000 && s.hero.x === 240 && s.tick > 5");
  expect((await state(page)).dialogue).toBeNull();
  // 回到大地圖再進來
  await pressOnce(page, 'Escape', 's.paused');
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', 's.worldMap');
  await pressOnce(page, 'z', "s.stage === 'forest-1' && s.tick > 5");
  expect((await state(page)).dialogue).toBeNull();
});

test('從網址進關卡、打過的關都不播', async ({ page }) => {
  await ready(page, '?stage=forest-1');
  await until(page, 's.tick > 10');
  expect((await state(page)).dialogue).toBeNull();
  await enter(page, 'forest-2', ['forest-1']);
  await page.keyboard.press('Escape');
  await ready(page, '?stage=map');
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 0');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1' && s.tick > 10");
  expect((await state(page)).dialogue).toBeNull();
});

const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;

test('打完第二關：開場的對話一句一句看完；過關回大地圖，第三關解鎖、游標停在那裡', async ({ page }) => {
  await enter(page, 'forest-2', ['forest-1']);
  await read(page, 'forest2');
  await until(page, `s.hero.state === 'Idle' && ${music('sunbeam_dash')}`);
  await game(page, 'enter(2)');
  await until(page, "s.stage === 'forest-2' && s.map === 2 && s.hero.state === 'Idle' && s.dialogue === null");
  await door(page);
  await until(page, 's.complete && s.dialogue === null');
  await page.keyboard.press('z');
  await until(page, `s.worldMap?.selected === 2 && s.worldMap.nodes.join() === 'cleared,cleared,open,locked,locked' && ${music('berry_trail')}`);
});

test('第三關：史萊姆王在對話之後才開戰，打完先說完話才算完成；進度與音樂都對，再打一次不播', async ({ page }) => {
  await enter(page, 'forest-3', ['forest-1', 'forest-2']);
  await until(page, `s.hero.state === 'Idle' && ${music('obsidian_pulse')}`);
  expect((await state(page)).dialogue).toBeNull();
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(2250)');
  await until(page, 's.dialogue !== null');
  expect(await state(page)).toMatchObject({ fight: { state: 'waiting' }, enemies: [{ kind: 'slime_king', state: 'Idle', x: 3200 }] });
  // 鏡頭先移到場地，看得到史萊姆王
  await until(page, 's.cameraX === 1920');
  await read(page, 'king', shot(page, 'king'));
  await until(page, `s.fight.state === 'on' && ${music('distorted_life')}`);
  await door(page);
  await until(page, `s.dialogue !== null && s.fight.state === 'over' && ${music('obsidian_pulse')}`);
  // 說完才算完成，但過關的當下已經存檔
  expect((await state(page)).complete).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'))).toBe('["forest-1","forest-2","forest-3"]');
  await read(page, 'forestEnd', shot(page, 'end'));
  await until(page, 's.complete');
  await page.keyboard.press('z');
  await until(page, `s.worldMap?.nodes.join() === 'cleared,cleared,cleared,open,locked' && ${music('berry_trail')}`);
  // 打過的關再打一次：不播
  await pressOnce(page, 'ArrowLeft', 's.worldMap.selected === 2');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-3' && s.hero.state === 'Idle'");
  await game(page, 'placeHero(2250)');
  await until(page, "s.fight.state === 'on'");
  expect((await state(page)).dialogue).toBeNull();
});

test('選關清單打開「初遇的台詞」：打過的關也播，每次從清單進去都再播一次，不記進度', async ({ page }) => {
  const done = '["forest-1","salgia-jump"]';
  await page.addInitScript((v) => localStorage.setItem('firmament-breaker:cleared', v), done);
  await ready(page, '?stage=forest-1');
  expect((await state(page)).dialogue).toBeNull();
  /** 用清單進第 i 項 */
  const pick = async (i: number, name: string) => {
    for (let n = 1; n <= i; n++) await pressOnce(page, 'ArrowDown', `s.stageSelect.selected === ${n}`);
    expect((await state(page)).stageSelect.options[i]).toBe(name);
    await page.keyboard.press('z');
  };
  await pressOnce(page, 'Tab', 's.stageSelect?.firstTalk === false');
  await pressOnce(page, 't', 's.stageSelect.firstTalk');
  await shoot(page, { path: shotPath('dialogue-switch') });
  await pick(0, '邂逅之森 第一關 第 1 張');
  await read(page, 'forest1');
  await pressOnce(page, 'Tab', 's.stageSelect?.firstTalk');
  await pick(0, '邂逅之森 第一關 第 1 張');
  await until(page, 's.dialogue !== null');
  await pressOnce(page, 'Escape', 's.dialogue === null');

  // 跳躍挑戰：直接從清單進去也有開場鏡頭與第一次的對話
  await pressOnce(page, 'Tab', 's.stageSelect !== null');
  const { options } = (await state(page)).stageSelect;
  await pick(options.indexOf('薩爾吉亞 跳躍挑戰 第 1 張'), '薩爾吉亞 跳躍挑戰 第 1 張');
  await until(page, "s.stage === 'salgia-jump' && s.stageSelect === null");
  await pressOnce(page, 'Escape', `s.dialogue?.text === '${DIALOGUE.jumpAsk[0].text}'`);
  await pressOnce(page, 'Escape', 's.dialogue === null');
  expect(await page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'))).toBe(done);
});

test('網址加 talk=1：第一次進薩爾吉亞的對話照播，不記成來過；過關與開場也播', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('firmament-breaker:cleared') ?? localStorage.setItem('firmament-breaker:cleared', '["forest-1"]'));
  await ready(page, '?stage=salgia&talk=1');
  await until(page, `s.dialogue?.text === '${DIALOGUE.salgia[0].text}'`);
  await pressOnce(page, 'Escape', 's.dialogue === null');

  await ready(page, '?stage=forest-3&boss=1&talk=1');
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(2250)');
  await until(page, `s.dialogue?.text === '${DIALOGUE.king[0].text}'`);
  await pressOnce(page, 'Escape', "s.dialogue === null && s.fight.state === 'on'");
  await door(page);
  await until(page, `s.dialogue?.text === '${DIALOGUE.forestEnd[0].text}'`);
  await pressOnce(page, 'Escape', 's.complete');
  expect(await page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'))).toBe('["forest-1"]');

  // 打過關的平常從標題直接到大地圖
  await ready(page, '?talk=1');
  await page.keyboard.press('z');
  await until(page, 's.opening && s.dialogue');
});

test('史萊姆王開戰前的對話：死亡重來不重播', async ({ page }) => {
  await enter(page, 'forest-3', ['forest-1', 'forest-2']);
  await game(page, 'placeHero(2250)');
  await until(page, 's.dialogue !== null');
  await pressOnce(page, 'Escape', "s.dialogue === null && s.fight.state === 'on'");
  await die(page);
  await retry(page);
  await until(page, "s.fight.state === 'waiting' && s.hero.hp === 1000");
  await game(page, 'placeHero(2250)');
  await until(page, "s.fight.state === 'on'");
  expect((await state(page)).dialogue).toBeNull();
});

const TALK = {
  lines: [
    { text: '「姊姊，妳跳得高不高？」', who: '採莓少年' },
    { text: '「看心情。」', face: 'serious' },
    { text: '「那個草台好高喔！」', who: '採莓少年' },
  ],
  choices: ['去看看', '下次再說'],
};
const say = (page: Page) => game(page, `say(${JSON.stringify(TALK)})`);

test('別人開頭：小悠說話才出現立繪；之後別人說話，立繪留著、沿用上一次的表情並調暗；下一段重新算', async ({ page }) => {
  await ready(page, '?stage=salgia');
  await say(page);
  await until(page, "s.dialogue?.name === '採莓少年' && s.dialogue.portrait === null");
  await shoot(page, { path: shotPath('dialogue-first') });
  await pressOnce(page, 'z', "s.dialogue.name === '小悠' && s.dialogue.portrait === 'yuu_serious' && !s.dialogue.dim && s.dialogue.choices === null");
  await shoot(page, { path: shotPath('dialogue-yuu') });
  await pressOnce(page, 'z', "s.dialogue.name === '採莓少年' && s.dialogue.portrait === 'yuu_serious' && s.dialogue.dim");
  await shoot(page, { path: shotPath('dialogue-other') });
  await pressOnce(page, 'Escape', 's.dialogue === null');
  await say(page);
  await until(page, "s.dialogue?.name === '採莓少年' && s.dialogue.portrait === null");
});

test('最後一句出現選項：↑↓ 移動、Z 確認，按鍵不會漏進關卡；還沒問到時 ↑↓ 沒有作用', async ({ page }) => {
  await ready(page, '?stage=salgia');
  await say(page);
  await until(page, 's.dialogue !== null');
  await page.keyboard.press('ArrowDown');
  await pressOnce(page, 'z', "s.dialogue.face === 'serious'");
  await pressOnce(page, 'z', 's.dialogue.picked === 0');
  expect((await state(page)).dialogue).toMatchObject({ choices: ['去看看', '下次再說'], picked: 0 });
  await shoot(page, { path: shotPath('dialogue-choices') });
  for (const [key, picked] of [['ArrowDown', 1], ['ArrowDown', 0], ['ArrowUp', 1], ['ArrowUp', 0]] as const) await pressOnce(page, key, `s.dialogue.picked === ${picked}`);
  const { tick } = await state(page);
  await page.keyboard.press('z');
  await until(page, `s.dialogue === null && s.tick > ${tick + 15}`);
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', y: 900 } });
});
