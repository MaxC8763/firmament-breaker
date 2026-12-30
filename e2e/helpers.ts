import type { Page, TestInfo } from '@playwright/test';
import { shotPath } from './env';

// 各支瀏覽器測試共用的函式。遊戲邏輯是固定 tick，幀率低只是一幀補跑幾個 tick：一律等狀態變了再做下一步，不用固定秒數等。
// 機器很忙時，Playwright 的每個指令都可能慢到錯過只持續幾百毫秒的狀態，所以短暫的事件交給網頁裡的 watch 每幀記錄。

/** 進 query 指定的關卡（沒給就是測試關），等遊戲起來，之後不算繪：軟體算繪太慢，會拖慢遊戲的時間。要看畫面時用 shoot */
export async function ready(page: Page, query = '?stage=test') {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => document.body.dataset.game === 'ready', null, { timeout: 60_000 });
  await page.evaluate(() => (window as any).__game.render(false));
}

/** 扣住網址符合的檔案，不讓它載好；呼叫回傳的函式才放行 */
export async function hold(page: Page, url: Parameters<Page['route']>[0]) {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** 載入畫面正在播的動畫：打盹是 doze 和 zzz，醒來是 wake */
export const loadingAnims = (page: Page) => page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName).sort());

/**
 * 截圖：打開算繪，等兩幀確定畫過了再拍，拍完關掉。CI 沒有顯示卡，蓋滿畫面的光影會讓每一幀慢三倍，
 * 所以平常拍照先藏起來；mood＝這支測試要看光影。留作紀錄的截圖一律有光影
 */
export async function shoot(page: Page, { mood = false, ...options }: Parameters<Page['screenshot']>[0] & { mood?: boolean } = {}) {
  await page.evaluate((mood) => new Promise<void>((done) => {
    const game = (window as any).__game;
    game.showMood?.(mood);
    game.render(true);
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
  }), mood || !!process.env.SAVE_SCREENSHOTS);
  const png = await page.screenshot(options);
  await page.evaluate(() => (window as any).__game.render(false));
  return png;
}

/** 測試失敗時拍下當時的畫面（內建的失敗截圖拍到的會是停止算繪前的舊畫面）。遊戲沒起來就拍不了，不要蓋掉原本的錯誤 */
export async function shootFailure({ page }: { page: Page }, info: TestInfo) {
  if (info.status !== info.expectedStatus) await shoot(page, { path: info.outputPath('failed.png') }).catch(() => {});
}

/** 呼叫開發模式的除錯函式，例如 game(page, 'enter(2)') */
export const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

export const state = (page: Page) => page.evaluate(() => (window as any).__game.getState());

/** 一組音效（檔名開頭是 prefix 的那幾個檔輪流播）播放的每個 tick，照先後排；sounds 是 getState().sounds */
export const soundTicks = (sounds: Record<string, number[]>, prefix: string) =>
  Object.entries(sounds)
    .filter(([key]) => key.startsWith(prefix))
    .flatMap(([, ticks]) => ticks)
    .sort((a, b) => a - b);
export const until = (page: Page, fn: string, timeout = 60_000) =>
  page.waitForFunction(`(() => { const s = window.__game.getState(); return ${fn}; })()`, null, { timeout });

/** 給 until 用的條件：正在播的音樂只有 key 這一首 */
export const music = (key: string) => `Object.keys(s.music).join() === '${key}' && s.music.${key}.state === 'playing'`;

/** 記下網頁裡丟出的錯誤：缺了音效會丟錯誤，缺了圖不會；console＝連 console 的錯誤也記 */
export function errorsOf(page: Page, { console = false } = {}) {
  const errors: string[] = [];
  if (console) page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** 在網頁裡每幀跑一次 body（s＝getState()、r＝紀錄），之後用 untilRec／rec 讀紀錄。開始新的 watch 時，舊的就停掉 */
export async function watch(page: Page, body: string) {
  await page.evaluate((body) => {
    const w = window as any;
    const rec = (w.__rec = {});
    const f = new Function('s', 'r', body);
    const loop = () => {
      if (w.__rec !== rec) return;
      f(w.__game.getState(), rec);
      requestAnimationFrame(loop);
    };
    loop();
  }, body);
}
export const rec = (page: Page) => page.evaluate(() => (window as any).__rec);
export const untilRec = (page: Page, fn: string, timeout = 60_000) =>
  page.waitForFunction(`(() => { const r = window.__rec; return ${fn}; })()`, null, { timeout });

/**
 * 在網頁裡按住 → 往右走，cond（s＝getState()）成立的那一幀就放開：每幀判斷，Playwright 一來一回的延遲
 * 不會讓主角多走一段（機器忙的時候，小兵可能在這段延遲裡追得太近）
 */
export async function walkRightUntil(page: Page, cond: string) {
  await page.evaluate(
    (cond) =>
      new Promise<void>((done) => {
        const w = window as any;
        const ready = new Function('s', `return ${cond};`);
        const key = (type: string) => window.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 } as KeyboardEventInit));
        key('keydown');
        const loop = () => {
          if (!ready(w.__game.getState())) return requestAnimationFrame(loop);
          key('keyup');
          done();
        };
        loop();
      }),
    cond,
  );
}

/** 按一下 key，等條件成立；作弊鍵這類切換鍵只能按一下，多按會切回去 */
export async function pressOnce(page: Page, key: string, fn: string) {
  await page.keyboard.press(key);
  await until(page, fn);
}

/** 清光這張地圖、站到 (x, y) 的門前進門；y 沒給就是地面 */
export async function enterDoor(page: Page, x: number, y?: number) {
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, y === undefined ? `placeHero(${x})` : `placeHero(${x}, ${y})`);
  await until(page, `s.hero.x === ${x} && s.hero.state === 'Idle'`);
  await page.keyboard.press('ArrowUp');
}

/** 主角剩 1 HP、站到第一隻敵人身上，等到遊戲結束的視窗出現 */
export async function die(page: Page) {
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.setHp(1);
    g.placeHero(g.getState().enemies[0].x);
  });
  await until(page, 's.gameOver !== null');
}

/** 主角倒下之後：等遊戲結束的視窗出現，選「從這關重新開始」 */
export async function retry(page: Page) {
  await until(page, 's.gameOver !== null');
  await page.keyboard.press('z');
}

/** 連按兩下並按住，直到跑起來：兩下之間等邏輯跑過一個 tick，免得同一幀裡的兩下被當成一下；太慢沒接上就放開重來 */
export async function doubleTap(page: Page, key: string) {
  for (let i = 0; i < 5; i++) {
    const { tick } = await state(page);
    await page.keyboard.press(key);
    await until(page, `s.tick > ${tick + 1}`);
    await page.keyboard.down(key);
    if (await until(page, "s.hero.state === 'Run'", 2_000).then(() => true, () => false)) return;
    await page.keyboard.up(key);
    await until(page, "s.hero.state === 'Idle'");
  }
  throw new Error(`連按兩下 ${key} 五次都沒有跑起來`);
}

/**
 * 出 XXX：接招的時機只有一招的長度（約 25 tick），機器很忙時 Playwright 一來一回就可能錯過，
 * 所以改在網頁裡每幀看招式，待機、X1、X2 各按一次 X（和真的鍵盤一樣送到 window），到 X3 為止。
 * startWhen（s＝getState()）成立的那一幀才按第一下：出招時和小兵的距離不受 Playwright 的延遲影響
 */
export async function xxx(page: Page, startWhen = 'true') {
  await page.evaluate((startWhen) => {
    const w = window as any;
    const ready = new Function('s', `return ${startWhen};`);
    const press = () => {
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 } as KeyboardEventInit));
    };
    const pressed = new Set<string>();
    w.__xxx = false;
    const loop = () => {
      const s = w.__game.getState();
      const move = s.hero.move ?? 'none';
      if (move === 'x3') return (w.__xxx = true);
      if (!pressed.has(move) && (move !== 'none' || ready(s))) {
        pressed.add(move);
        press();
      }
      requestAnimationFrame(loop);
    };
    loop();
  }, startWhen);
  await page.waitForFunction(() => (window as any).__xxx, null, { timeout: 60_000 });
}

/**
 * 小兵走到前方 250 px 內就出 XXX：X1 的斬擊搆得到（框伸到 210、小兵半寬 66），
 * X2、X3 往前合計 240 px 會一路追上被擊退的小兵；再近的話，主角會衝到小兵身上，劍氣生成在它前面、打不到它
 */
export const CLOSE_ENOUGH = 's.enemies.some((e) => e.x - s.hero.x < 250)';

/** 劍氣飛出去 60 px 的那一幀把關卡暫停（畫面照樣算繪），截圖一定拍得到劍氣；截完由 shootFrozen 繼續 */
export const freezeWhenWaveFlies = (page: Page) =>
  watch(page, `
    if (!r.frozen && s.waves.length > 0 && s.waves[0].x - s.waves[0].fromX > 60) {
      r.frozen = true;
      window.__game.pause();
    }
  `);

export async function shootFrozen(page: Page, name: string) {
  await untilRec(page, 'r.frozen');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
}

/**
 * 讓定格的關卡繼續：Phaser 4 的 resume 排到下一幀才生效，等關卡真的在跑再往下，不然緊接著按的鍵會在關卡還停著時被吃掉。
 * 在網頁裡每幀看：下一個定格可能只隔幾個 tick，Playwright 一來一回再看時已經又停住了
 */
export async function resumeGame(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => {
    const game = (window as any).__game;
    game.resume();
    const loop = () => (game.getState().paused ? requestAnimationFrame(loop) : done());
    loop();
  }));
}
