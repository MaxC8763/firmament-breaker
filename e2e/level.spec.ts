import { expect, test, type Page } from '@playwright/test';
import { DOOR, HIGH, LOW, MAPS } from '../src/data/maps';
import { ARMOR_FX, DASH, ENEMIES, GROUND_Y, ITEM, ticks } from '../src/data/tuning';
import { shotPath } from './env';
import { game, pressOnce, ready, rec, resumeGame, retry, shoot, shootFailure, state, until, untilRec, walkRightUntil, watch } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });

test.beforeEach(({ page }) => ready(page));
test.afterEach(shootFailure);

/** 主角（無敵）放到地圖右半邊，鏡頭捲到右端時定格截圖：拍得到平台、敵人和門。判定框這些開發用的顯示關掉 */
async function shootMap(page: Page, name: string) {
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await game(page, 'placeHero(2900)');
  await until(page, 's.cameraX > 1915');
  await game(page, 'pause()');
  await shoot(page, { path: shotPath(name) });
  await resumeGame(page);
}

/**
 * 記下關卡場景重開後第一幀的狀態：MP 會自然回復，要在重開後馬上讀。關卡每次建立都會換一個新的 window.__game，
 * 用它判斷重開了沒（看 tick 變小不可靠：機器快的時候，重開前的 tick 可能只有個位數）
 */
const watchRestart = (page: Page) =>
  watch(page, `
    if (r.game && window.__game !== r.game && !r.first) r.first = { map: s.map, hp: s.hero.hp, mp: s.hero.mp, x: s.hero.x, facing: s.hero.facing };
    r.game = window.__game;
  `);

/** 等網頁畫 n 幀：關卡停住時 tick 不該前進 */
const frames = (page: Page, n: number) =>
  page.evaluate((n) => new Promise((done) => { const f = () => (--n > 0 ? requestAnimationFrame(f) : done(null)); requestAnimationFrame(f); }), n);

/** 站到門前；先按一下 ↓（單按沒有作用）：站著不動太久的主角在打盹，按了才會醒 */
async function atDoor(page: Page) {
  await game(page, `placeHero(${DOOR.x})`);
  await page.keyboard.press('ArrowDown');
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.x - ${DOOR.x}) < 1`);
}

test('跳上低平台站穩，按 ↓＋Z 往下穿回地面、不會起跳', async ({ page }) => {
  // 第 1 張最左邊的平台離地 200，一段跳就上得去
  const p = MAPS[0].platforms[0];
  expect(p.top).toBe(LOW);
  // 停在平台左半邊：離第一隻小兵夠遠，它不會追過來
  await walkRightUntil(page, `s.hero.x > ${p.x + 120}`);
  await page.keyboard.down('z');
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.y - ${p.top}) < 1`);
  await page.keyboard.up('z');

  await watch(page, `
    r.top = Math.min(r.top ?? Infinity, s.hero.y);
    if (s.hero.state === 'Idle' && Math.abs(s.hero.y - s.groundY) < 1) r.down = true;
  `);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.press('z');
  await untilRec(page, 'r.down');
  await page.keyboard.up('ArrowDown');
  // 往下穿的時候沒有往上跳過
  expect((await rec(page)).top).toBeGreaterThanOrEqual(p.top - 1);
});

test('往下穿之後馬上二段跳：落下時照樣踩得住同一個平台', async ({ page }) => {
  const p = MAPS[0].platforms[0];
  await game(page, 'enemyAttacks(false)');
  await game(page, `placeHero(${p.x + 120}, ${p.top})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.y - ${p.top}) < 1`);
  await game(page, 'oneTickPerFrame(true)');
  // 二段跳要在掉過平台的厚度之前按：在網頁裡每幀看狀態，按住到落地
  const landed = await page.evaluate(
    (top) =>
      new Promise<{ peak: number; y: number }>((done) => {
        const w = window as any;
        const send = (type: string, key: string, code: string, keyCode: number) =>
          window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode } as KeyboardEventInit));
        const z = (type: string) => send(type, 'z', 'KeyZ', 90);
        const down = (type: string) => send(type, 'ArrowDown', 'ArrowDown', 40);
        // 依序：按住 ↓ → 按 Z 往下穿 → 掉下去就全放開 → 按住 Z 二段跳 → 落地；一步至少隔一幀，太久沒落地就不等了
        const steps = [
          () => (down('keydown'), true),
          () => (z('keydown'), true),
          (y: number) => y > top && (z('keyup'), down('keyup'), true),
          () => (z('keydown'), true),
          (_y: number, state: string) => state === 'Idle' && (z('keyup'), true),
        ];
        let peak = Infinity;
        let frames = 0;
        const loop = () => {
          const { state, y } = w.__game.getState().hero;
          peak = Math.min(peak, y);
          if (steps[0](y, state)) steps.shift();
          if (!steps.length || ++frames > 600) return done({ peak, y });
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      }),
    p.top,
  );
  expect(landed.peak).toBeLessThan(p.top - 100);
  expect(Math.abs(landed.y - p.top)).toBeLessThan(1);
});

test('從平台衝出裂空刃：照原本的高度直飛，踩得住對面一樣高的平台', async ({ page }) => {
  const [, from, to] = MAPS[0].platforms;
  expect(from.top).toBe(to.top);
  await pressOnce(page, '4', 's.enemies.length === 0');
  await pressOnce(page, '1', 's.hero.mp >= 100');
  await game(page, `placeHero(${from.x + from.w - 60}, ${from.top})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.y - ${from.top}) < 1`);
  await watch(page, 'r.low = Math.max(r.low ?? 0, s.hero.y); if (s.hero.move) r.dashed = true;');
  await page.keyboard.press('c');
  await untilRec(page, 'r.dashed');
  await until(page, "s.hero.state === 'Idle'");
  const { hero } = await state(page);
  expect(hero.x).toBeGreaterThan(to.x);
  expect(Math.abs(hero.y - to.top)).toBeLessThan(0.1);
  // 途中沒有往下掉（離開地面的那個 tick 最多差不到 1 px）
  expect((await rec(page)).low).toBeLessThan(to.top + 1);
});

test('裂空刃：突刺時留下一串分身和一條劍光，做完就全部消失', async ({ page }) => {
  await pressOnce(page, '4', 's.enemies.length === 0');
  await pressOnce(page, '1', 's.hero.mp >= 100');
  await watch(page, 'r.ghosts = Math.max(r.ghosts ?? 0, s.afterimage.ghosts); if (s.afterimage.streak) r.streak = true;');
  await page.keyboard.press('c');
  await untilRec(page, 'r.ghosts >= 3 && r.streak');
  await until(page, "s.hero.state === 'Idle' && s.afterimage.ghosts === 0 && !s.afterimage.streak");
});

/** 突刺時劍光離腳底多高，照顯示中的圖分開記；shot 是截圖的檔名 */
async function streakHeights(page: Page, x: number, y: number, shot: string) {
  await pressOnce(page, '4', 's.enemies.length === 0');
  await pressOnce(page, '1', 's.hero.mp >= 100');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await page.evaluate(() => void (window as any).__game.oneTickPerFrame(true));
  // 突刺到 350 px 左右停住，拍得到整條劍光
  await watch(page, `
    if (s.afterimage.streak && s.hero.frame.includes('c_dash') && s.hero.vx) {
      (r.up ??= {})[s.hero.frame] = Math.round(s.hero.y - s.afterimage.streak.y);
      if (!r.shot && s.hero.x > ${x} + 350) { r.shot = true; window.__game.pause(); }
    }`);
  await game(page, `placeHero(${x}, ${y})`);
  await page.keyboard.press('c');
  await untilRec(page, 'r.shot');
  await shoot(page, { path: shotPath(shot) });
  await resumeGame(page);
  await until(page, "s.hero.state === 'Idle'");
  return (await rec(page)).up;
}

// 空中的圖劍比較高，劍光也要跟著高；從平台衝出去的途中會換成空中的圖
const EDGE = MAPS[0].platforms[1];
const GROUND_STREAK = { 'hero/c_dash/c_dash_01': 92 };
const AIR_STREAK = { 'hero/c_dash_air/c_dash_air_01': 120 };
for (const [where, x, y, shot, up] of [
  ['地面', 600, GROUND_Y, 'dash-ground', GROUND_STREAK],
  ['空中', 600, GROUND_Y - 400, 'dash-air', AIR_STREAK],
  ['從平台衝出去', EDGE.x + EDGE.w - 160, EDGE.top, 'dash-edge', { ...GROUND_STREAK, ...AIR_STREAK }],
] as const)
  test(`裂空刃的劍光對著劍身：${where}`, async ({ page }) => {
    expect(await streakHeights(page, x, y, shot)).toEqual(up);
  });

test('裂空刃：和敵人疊在一起時出招也打得中，不會跳過', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp >= 100');
  await game(page, 'enemyAttacks(false)');
  await page.evaluate(() => void (window as any).__game.oneTickPerFrame(true));
  // 敵人的中心就在主角腳下：第一步之後，劍已經整把在牠前面
  const { hp } = (await state(page)).enemies[0];
  await game(page, `placeEnemy(0, ${(await state(page)).hero.x}, ${(await state(page)).hero.y})`);
  await page.keyboard.press('c');
  await until(page, "s.hero.move === 'c_dash'");
  await until(page, "s.hero.state === 'Idle'");
  expect((await state(page)).enemies[0].hp).toBe(hp - DASH.damage);
});

test('清光第 1 張（作弊鍵 4）→ 門打開 → 站到門前按 ↑ → 進第 2 張，HP／MP 和離開時一樣', async ({ page }) => {
  await shootMap(page, 'level-map1');
  expect((await state(page)).doorOpen).toBe(false);
  await pressOnce(page, '4', 's.doorOpen');
  await game(page, 'setHp(640)');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await atDoor(page);
  await watchRestart(page);
  await page.keyboard.press('ArrowUp');
  await untilRec(page, 'r.first');
  // 新地圖的入口在左端、面向右
  const { first } = await rec(page);
  expect(first).toMatchObject({ map: 1, hp: 640, mp: 300, facing: 1 });
  expect(first.x).toBeLessThan(300);
  expect((await state(page)).entry).toEqual({ hp: 640, mp: 300 });
});

test('在第 2 張死亡 → 從第 2 張的入口重來，HP 補滿、MP 是進入第 2 張時的值', async ({ page }) => {
  await game(page, 'enter(1, 640, 100)');
  await until(page, 's.map === 1');
  await shootMap(page, 'level-map2');
  // 離開進入時的值：HP 1、MP 全滿，再關掉無敵，站著等追過來的小兵撞上（截圖時小兵就在 300 px 內追著主角）
  await pressOnce(page, '3', '!s.hero.invincible');
  await game(page, 'setHp(1)');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watchRestart(page);
  await until(page, "s.hero.state === 'Dead'");
  await retry(page);
  await untilRec(page, 'r.first');
  const { first } = await rec(page);
  expect(first).toMatchObject({ map: 1, hp: 1000, mp: 100 });
  expect(first.x).toBeLessThan(300);
});

test('第 3 張的門 → 關卡完成畫面（關卡停住）→ 按 Z 回到第 1 張、HP 1000、MP 0', async ({ page }) => {
  await game(page, 'enter(2, 500, 200)');
  await until(page, 's.map === 2');
  await shootMap(page, 'level-map3');
  await pressOnce(page, '4', 's.doorOpen');
  await atDoor(page);
  await page.keyboard.press('ArrowUp');
  await until(page, 's.complete');
  await shoot(page, { path: shotPath('level-complete') });
  // 關卡停住：過 10 幀 tick 也沒有前進
  const { tick } = await state(page);
  await frames(page, 10);
  expect((await state(page)).tick).toBe(tick);
  await watchRestart(page);
  await page.keyboard.press('z');
  await untilRec(page, 'r.first');
  expect((await rec(page)).first).toMatchObject({ map: 0, hp: 1000, mp: 0 });
  expect((await state(page)).complete).toBe(false);
});

test('平台上的道具：站在底下碰不到，從底下跳起來、上半身碰到就吃到', async ({ page }) => {
  // 第 2 張離地 400 的平台上有 HP 藥瓶：一段跳站不上去，只能從底下碰到
  const item = MAPS[1].items.find((i) => i.kind === 'hp')!;
  expect(item.y).toBe(HIGH);
  await game(page, 'enter(1, 500, 0)');
  await until(page, 's.map === 1');
  // 砲手和小兵就在附近：開無敵，HP 只會因為藥瓶變多
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, `placeHero(${item.x})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.x - ${item.x}) < 1`);
  expect((await state(page)).items.some((i: any) => i.kind === 'hp')).toBe(true);
  await page.keyboard.down('z');
  await until(page, "!s.items.some((i) => i.kind === 'hp')");
  await page.keyboard.up('z');
  expect((await state(page)).hero.hp).toBe(500 + ITEM.hp);
});

test('不動 10 秒進入打盹（頭上冒 Zzz），按 → 驚醒後往右走', async ({ page }) => {
  await until(page, "s.hero.anim === 'hero/doze'", 90_000);
  await shoot(page, { path: shotPath('level-doze') });
  const { x } = (await state(page)).hero;
  await watch(page, `
    if (s.hero.state === 'Wake') r.woke = true;
    if (r.woke && s.hero.state === 'Walk') r.walked = true;
  `);
  await page.keyboard.down('ArrowRight');
  await untilRec(page, 'r.walked');
  await until(page, `s.hero.x > ${x + 30}`);
  await page.keyboard.up('ArrowRight');
});

test('砲手的彈丸打中主角 HP −60；用 X 砍掉彈丸，命中回復的 MP 沒有增加', async ({ page }) => {
  // 第 2 張入口前方有一隻砲手：主角站在入口不動，2 秒多後彈丸飛過來
  await game(page, 'enter(1, 1000, 0)');
  await until(page, 's.map === 1');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await watch(page, `
    if (!r.shot && s.bullets.length > 0 && s.bullets[0].x - s.hero.x < 400) { r.shot = true; window.__game.pause(); }
  `);
  await untilRec(page, 'r.shot');
  await shoot(page, { path: shotPath('level-gunner') });
  await resumeGame(page);
  await until(page, 's.hero.hp < 1000');
  expect((await state(page)).hero.hp).toBe(1000 - ENEMIES.gunner.bulletDamage);

  // 下一發：彈丸飛到主角前方 260 px 內就出 X（在網頁裡每幀看，Playwright 一來一回趕不上）
  await until(page, "s.hero.state === 'Idle' && s.bullets.length === 0");
  const before = await state(page);
  await watch(page, `
    if (!r.pressed && s.bullets.some((b) => b.x > s.hero.x && b.x - s.hero.x < 260)) {
      r.pressed = true;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 }));
    }
    if (r.pressed && s.bullets.length === 0 && !r.after) r.after = { hp: s.hero.hp, mpFromHits: s.mpFromHits };
  `);
  await untilRec(page, 'r.after');
  const { after } = await rec(page);
  expect(after.hp).toBe(before.hero.hp);
  expect(after.mpFromHits).toBe(before.mpFromHits);
});

test('重甲兵吃 7 段不硬直、第 8 段破甲並硬直', async ({ page }) => {
  // 第 3 張右端有一隻重甲兵：開無敵，在網頁裡每幀驅動——主角待機時站回它左邊 200 px、出 XXX，破甲後碎片飛到一半時定格
  await game(page, 'enter(2, 1000, 0)');
  await until(page, 's.map === 2');
  await pressOnce(page, '3', 's.hero.invincible');
  await watch(page, `
    const h = s.enemies.find((e) => e.kind === 'heavy');
    if (!h || r.frozen) return;
    r.max = h.armor.max;
    if (h.armor.broken === 0 && h.state === 'Hurt') r.staggeredWhileArmored = true;
    if (h.armor.broken > 0) {
      r.broke ??= { state: h.state, hp: h.hp };
      if (h.armor.broken <= ${ticks(ENEMIES.heavy.breakMs) - 18}) {
        r.frozen = true;
        window.__game.pause();
      }
      return;
    }
    const move = s.hero.move ?? 'none';
    if (move === 'none' && s.hero.state === 'Idle' && r.last !== 'placed') {
      window.__game.placeHero(h.x - 200);
      r.last = 'placed';
    } else if (move !== r.last && move !== 'x3') {
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 }));
      r.last = move;
    }
  `);
  await untilRec(page, 'r.frozen');
  // 黃色碎片飛散、外框已經消失，頭上顯示破甲剩幾秒
  await until(page, 's.paused');
  await shoot(page, { path: shotPath('level-heavy-break') });
  await resumeGame(page);
  const r = await rec(page);
  expect(r.max).toBe(8);
  expect(r.staggeredWhileArmored).toBeUndefined();
  expect(r.broke.state).toBe('Hurt');
});

test('霸體的外框：有霸體的敵人才有，破甲後消失、回復時回來，被打倒就拿掉', async ({ page }) => {
  await game(page, 'enter(2, 1000, 0)');
  await until(page, 's.map === 2');
  const outlined = (await state(page)).enemies.map((e: any) => [e.kind, e.outlined]);
  expect(outlined.length).toBeGreaterThan(1);
  for (const [kind, shown] of outlined) expect(shown, kind).toBe(kind === 'heavy');

  // 只出 X1：每一刀都是 40，8 刀破甲後剩 40；等霸體回復再補一刀，就是還有霸體時被打倒
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  await watch(page, `
    const h = s.enemies.find((e) => e.kind === 'heavy');
    if (!h) return (r.done = true);
    const phase = h.hp === 0 ? 'dead' : h.armor.broken > 0 ? 'broken' : 'armored';
    r.log ??= [];
    const last = r.log.at(-1);
    if (last?.phase !== phase) r.log.push({ phase, hp: h.hp, outlined: [h.outlined] });
    else last.outlined.push(h.outlined);
    if (phase === 'armored' && s.hero.state === 'Idle' && !s.hero.move) {
      window.__game.placeHero(h.x - 180);
      if (Math.abs(s.hero.x - h.x + 180) < 10) for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'x', code: 'KeyX', keyCode: 88 }));
    }
  `);
  await untilRec(page, 'r.done');
  const { log } = await rec(page);
  console.log(log.map((l: any) => `${l.phase}（HP ${l.hp}，${l.outlined.length} 幀）`).join(' → '));
  expect(log.map((l: any) => l.phase)).toEqual(['armored', 'broken', 'armored', 'dead']);
  const [first, broken, recovered, dead] = log.map((l: any) => l.outlined);
  expect(first.every(Boolean)).toBe(true);
  expect(broken.at(-1)).toBe(false);
  expect(recovered.every(Boolean)).toBe(true);
  expect(dead.some(Boolean)).toBe(false);
});

/** 從這種敵人破甲的那個 tick 起，逐 tick 記下看得到的樣子與破甲音效；act 是破甲之前每幀要做的事 */
async function breakLog(page: Page, act: string, kind = 'heavy') {
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  await game(page, 'oneTickPerFrame(true)');
  await watch(page, `
    const press = (key, code, keyCode) => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode })); };
    const h = s.enemies.find((e) => e.kind === '${kind}');
    if (!h || r.done) return;
    if (h.armor.broken === 0 && !r.log) { ${act}; return; }
    r.log ??= [];
    if (r.log.at(-1)?.tick !== s.tick) r.log.push({ tick: s.tick, outlined: h.outlined, flash: h.flash, state: h.state, casting: s.hero.move });
    r.sounds = s.sounds.armor_break ?? [];
    r.done = r.log.length > 13;
  `);
  await untilRec(page, 'r.done');
  const { log, sounds } = await rec(page);
  const at = (n: number) => log.find((l: any) => l.tick === log[0].tick + n);
  console.log(log.map((l: any) => `${l.tick - log[0].tick}${l.outlined ? '框' : ''}${l.flash === null ? '' : l.flash === ARMOR_FX.color ? '黃' : '白'}`).join(' '), '音效', sounds.map((t: number) => t - log[0].tick));
  return { log, at, sounds: sounds.map((t: number) => t - log[0].tick) };
}

const FLASH = ticks(ARMOR_FX.flashMs);

test('打破霸體：整隻閃黃時外框還在，閃完的那一刻外框消失、播一次破甲音效', async ({ page }) => {
  await game(page, 'enter(2, 1000, 0)');
  await until(page, 's.map === 2');
  const { log, at, sounds } = await breakLog(page, `
    if (s.hero.state === 'Idle' && !s.hero.move) {
      window.__game.placeHero(h.x - 180);
      if (Math.abs(s.hero.x - h.x + 180) < 10) press('x', 'KeyX', 88);
    }
  `);
  expect(log[0]).toMatchObject({ outlined: true, flash: ARMOR_FX.color, state: 'Hurt' });
  expect(at(FLASH - 1)).toMatchObject({ outlined: true, flash: ARMOR_FX.color });
  expect(at(FLASH)).toMatchObject({ outlined: false, flash: null });
  expect(sounds).toEqual([FLASH]);
});

test('必殺技的靜止中打破霸體：閃黃不會被之後的命中蓋成白色，外框消失與音效照播，姿勢不變', async ({ page }) => {
  // 這張圖沒有別的霸體怪：破甲音效只會有一聲
  await game(page, 'enter(1, 1000, 300)');
  await until(page, 's.map === 1');
  // 用 HP 夠多的角兔頭目，破甲之後還要撐得住劍氣；先用 X 削到剩 8 段，施放中破甲後才留得下足夠的 tick
  await game(page, "spawn('rabbit_chief', 2800)");
  // 長條劍氣每 60 ms 打一下：閃黃的 9 個 tick 裡一定會再被打中
  const { log, at, sounds } = await breakLog(page, `
    if (!r.cast && s.hero.state === 'Idle' && !s.hero.move) {
      const chip = h.armor.left > 8;
      const gap = chip ? 240 : 400;
      window.__game.placeHero(h.x - gap);
      if (Math.abs(s.hero.x - h.x + gap) < 10) {
        if (chip) press('x', 'KeyX', 88);
        else { r.cast = true; press('a', 'KeyA', 65); }
      }
    }
  `, 'rabbit_chief');
  for (let n = 0; n < FLASH; n++) expect(at(n), `第 ${n} tick`).toMatchObject({ outlined: true, flash: ARMOR_FX.color });
  expect(at(FLASH).outlined).toBe(false);
  expect(sounds).toEqual([FLASH]);
  for (const l of log) {
    expect(l.casting).not.toBeNull();
    expect(l.state).not.toBe('Hurt');
  }
});
