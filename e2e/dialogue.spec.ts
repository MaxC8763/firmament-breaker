import { expect, test, type Page } from '@playwright/test';
import { DIALOGUE } from '../src/data/dialogue';
import { shotPath } from './env';
import { pressOnce, ready, shoot, shootFailure, state, until } from './helpers';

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
/** 一句一句看完：文字與表情照資料的順序。each＝每一句做的事 */
async function read(page: Page, id: keyof typeof DIALOGUE, each = async (_face: string) => {}, key = 'z') {
  for (const { text, face } of DIALOGUE[id]) {
    await until(page, `s.dialogue?.text === '${text}' && s.dialogue.face === '${face}'`);
    await each(face);
    await page.keyboard.press(key);
  }
  await until(page, 's.dialogue === null');
}

test('進第一關先對話：關卡停住、音樂照播；Z 一句一句看完，最後那一下不會變成跳躍', async ({ page }) => {
  await enter(page, 'forest-1');
  await until(page, "s.dialogue !== null && s.music.sunbeam_dash?.state === 'playing'");
  const { tick, music } = await state(page);
  await until(page, `s.music.sunbeam_dash.seek > ${music.sunbeam_dash.seek + 0.5}`);
  expect((await state(page)).tick).toBe(tick);
  await read(page, 'forest1');
  await until(page, `s.tick > ${tick + 20}`);
  expect(await state(page)).toMatchObject({ paused: false, hero: { state: 'Idle', y: 900 } });
});

test('對話中按 Enter 是下一句，按完最後一句不會打開暫停', async ({ page }) => {
  await enter(page, 'forest-1');
  await read(page, 'forest1', undefined, 'Enter');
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
  await game(page, 'setHp(1)');
  await game(page, 'placeHero(window.__game.getState().enemies[0].x)');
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

test('三關從頭走到尾：四段對話都播，史萊姆王在對話之後才開戰，打完先說完話才回大地圖；進度與音樂都對', async ({ page }) => {
  const shot = (name: string) => async (face: string) => void (await shoot(page, { path: shotPath(`dialogue-${name}-${face}`) }));
  /** 清光、走進門 */
  const door = async () => {
    await pressOnce(page, '4', 's.doorOpen');
    await game(page, 'placeHero(3680)');
    await until(page, "s.hero.x === 3680 && s.hero.state === 'Idle'");
    await page.keyboard.press('ArrowUp');
  };
  await ready(page, '?stage=map');
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-1'");
  await read(page, 'forest1', shot('forest1'));
  for (const [stage, next] of [['forest-1', 1], ['forest-2', 2]] as const) {
    if (stage === 'forest-2') await read(page, 'forest2');
    for (const map of [0, 1, 2]) {
      await until(page, `s.stage === '${stage}' && s.map === ${map} && s.hero.state === 'Idle' && s.dialogue === null && ${music('sunbeam_dash')}`);
      await door();
    }
    await until(page, 's.complete && s.dialogue === null');
    await page.keyboard.press('z');
    await until(page, `s.worldMap?.selected === ${next} && s.worldMap.nodes[${next}] === 'open' && ${music('berry_trail')}`);
    await page.keyboard.press('z');
  }
  await until(page, `s.stage === 'forest-3' && s.hero.state === 'Idle' && ${music('obsidian_pulse')}`);
  expect((await state(page)).dialogue).toBeNull();
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'placeHero(2250)');
  await until(page, 's.dialogue !== null');
  expect(await state(page)).toMatchObject({ fight: { state: 'waiting' }, enemies: [{ kind: 'slime_king', state: 'Idle', x: 3200 }] });
  // 鏡頭先移到場地，看得到史萊姆王
  await until(page, 's.cameraX === 1920');
  await read(page, 'king', shot('king'));
  await until(page, `s.fight.state === 'on' && ${music('distorted_life')}`);
  await door();
  await until(page, `s.dialogue !== null && s.fight.state === 'over' && ${music('obsidian_pulse')}`);
  // 說完才算完成，但過關的當下已經存檔
  expect((await state(page)).complete).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('firmament-breaker:cleared'))).toBe('["forest-1","forest-2","forest-3"]');
  await read(page, 'forestEnd', shot('end'));
  await until(page, 's.complete');
  await page.keyboard.press('z');
  await until(page, `s.worldMap?.nodes.join() === 'cleared,cleared,cleared' && ${music('berry_trail')}`);
  // 打過的關再打一次：不播
  await page.keyboard.press('z');
  await until(page, "s.stage === 'forest-3' && s.hero.state === 'Idle'");
  await game(page, 'placeHero(2250)');
  await until(page, "s.fight.state === 'on'");
  expect((await state(page)).dialogue).toBeNull();
});

test('史萊姆王開戰前的對話：死亡重來不重播', async ({ page }) => {
  await enter(page, 'forest-3', ['forest-1', 'forest-2']);
  await game(page, 'placeHero(2250)');
  await until(page, 's.dialogue !== null');
  await pressOnce(page, 'Escape', "s.dialogue === null && s.fight.state === 'on'");
  await game(page, 'setHp(1)');
  await game(page, 'placeHero(window.__game.getState().enemies[0].x)');
  await until(page, "s.fight.state === 'waiting' && s.hero.hp === 1000");
  await game(page, 'placeHero(2250)');
  await until(page, "s.fight.state === 'on'");
  expect((await state(page)).dialogue).toBeNull();
});
