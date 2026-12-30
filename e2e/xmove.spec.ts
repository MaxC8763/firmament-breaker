import { expect, test, type Page } from '@playwright/test';
import { LOW, MAPS } from '../src/data/maps';
import { HERO, TICK_HZ, X_SPACING } from '../src/data/tuning';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { rec, ready, state, until, walkRightUntil, watch, xxx, shootFailure } from './helpers';

// X 連段出招時和前方的敵人保持間距。CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 180_000 });

test.beforeEach(({ page }) => ready(page));
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

const HURT = hitboxes.hurtbox;
const HEAVY = hitboxes.enemies.heavy.hurtbox;
/** 一幀可能跑好幾個 tick：每 tick 的後退量用相鄰兩幀的 x 差 ÷ tick 差，容許 0.5 px */
const MAX_BACK = X_SPACING.pushSpeed / TICK_HZ + 0.5;

/** 第 3 張：右端有一隻重甲兵（霸體）。關掉敵人的出招，免得重甲兵的揮擊、砲手的彈丸打斷出招 */
async function map3(page: Page) {
  await game(page, 'enter(2, 1000, 0)');
  await until(page, "s.map === 2 && s.enemies.some((e) => e.kind === 'heavy')");
  await game(page, 'enemyAttacks(false)');
}

/** 主角 hurtbox 前緣到重甲兵 hurtbox 近緣的距離（在網頁裡算的運算式） */
const heavyGap = (facing: 1 | -1) =>
  facing > 0
    ? `(s.enemies.find((e) => e.kind === 'heavy').x + ${HEAVY.x}) - (s.hero.x + ${HURT.x + HURT.w})`
    : `(s.hero.x + ${HURT.x}) - (s.enemies.find((e) => e.kind === 'heavy').x + ${HEAVY.x + HEAVY.w})`;

/**
 * 在網頁裡每幀記錄：出招中有沒有受擊、每 tick 的後退量（facing 的反方向）、腳底 x 的最大值，
 * 以及第一次吃碰撞傷害之前腳底的範圍與狀態
 */
const watchX = (page: Page, facing: 1 | -1) =>
  watch(page, `
    const inX = s.hero.move === 'x1' || s.hero.move === 'x2' || s.hero.move === 'x3';
    r.c0 ??= s.contactHits;
    if (inX) r.inX = true;
    if (r.inX && s.hero.state === 'Hurt') r.hurt ??= { tick: s.tick, contactHits: s.contactHits };
    r.maxXAll = Math.max(r.maxXAll ?? -Infinity, s.hero.x);
    if (s.contactHits === r.c0) {
      r.minX = Math.min(r.minX ?? Infinity, s.hero.x);
      r.maxX = Math.max(r.maxX ?? -Infinity, s.hero.x);
      r.maxY = Math.max(r.maxY ?? -Infinity, s.hero.y);
      r.states = [...new Set([...(r.states ?? []), s.hero.state])];
    }
    if (r.prev && r.prev.inX && inX && s.tick > r.prev.tick) {
      const back = (${-facing} * (s.hero.x - r.prev.x)) / (s.tick - r.prev.tick);
      r.maxBack = Math.max(r.maxBack ?? 0, back);
      if (back > 0.01) (r.backs ??= []).push(Math.round(back * 100) / 100);
    }
    r.prev = { x: s.hero.x, tick: s.tick, inX };
    r.last = { contactHits: s.contactHits };
  `);

/** 出一套 XXX（startWhen 成立那一幀才按第一下），等 X3 結束、三招都寫進 xMoveLog */
async function combo(page: Page, startWhen = 'true') {
  const n = (await state(page)).xMoveLog.length;
  await xxx(page, startWhen);
  await until(page, `s.xMoveLog.length >= ${n + 3} && s.hero.move === null`);
}

/** 這一局 X 各招出現過的 mode（已結束的，加上正在出的） */
const modesOf = (s: any): string[] => [...new Set([...s.xMoveLog.flatMap((m: any) => m.modes), ...(s.xMove?.modes ?? [])])];
const describe = (log: any[]) =>
  log.map((m) => `${m.action} 往前 ${m.moved.toFixed(1)}／${m.planned} 後退 ${m.pushed.toFixed(1)} ${m.modes.join('/')} 最小間距 ${Number.isFinite(m.minGap) ? m.minGap.toFixed(1) : '-'}`).join('；');

test('空地：XXX 的往前和以前一樣，X2 80、X3 160 px，沒有被往後推', async ({ page }) => {
  // 入口前方 600 px 內沒有敵人
  const s0 = await state(page);
  expect(Math.min(...s0.enemies.map((e: any) => e.x - s0.hero.x))).toBeGreaterThan(600);
  await combo(page);
  const log = (await state(page)).xMoveLog;
  console.log(describe(log));
  expect(log.map((m: any) => m.action)).toEqual(['x1', 'x2', 'x3']);
  expect(Math.abs(log[1].moved - HERO.lunge.x2)).toBeLessThanOrEqual(1);
  expect(Math.abs(log[2].moved - HERO.lunge.x3)).toBeLessThanOrEqual(1);
  for (const m of log) expect(m.pushed).toBe(0);
});

test('小兵走近時出 XXX：往前被截短，出招期間沒有吃到碰撞傷害', async ({ page }) => {
  // 第 1 張的第一隻小兵：走到它前方 500 px 內就停，等它走到 160 px 內才出第一下
  await walkRightUntil(page, 's.enemies[0].x - s.hero.x < 500');
  await watchX(page, 1);
  await combo(page, 's.enemies[0].x - s.hero.x < 160');
  const r = await rec(page);
  const log = (await state(page)).xMoveLog;
  console.log(describe(log));
  expect(log.some((m: any) => m.moved < m.planned - 1)).toBe(true);
  expect(modesOf({ xMoveLog: log })).toContain('clamp');
  expect(r.hurt).toBeUndefined();
  expect(r.last.contactHits).toBe(r.c0);
});

test('重甲兵（霸體）走近：連續兩套 XXX 被慢慢往後推，每 tick 不超過推力上限，出招不中斷', async ({ page }) => {
  await map3(page);
  const heavyX = (await state(page)).enemies.find((e: any) => e.kind === 'heavy').x;
  await game(page, `placeHero(${heavyX - 250})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.x - ${heavyX - 250}) < 1`);
  await watchX(page, 1);
  await combo(page, `${heavyGap(1)} < 60`);
  await combo(page);
  const r = await rec(page);
  const log = (await state(page)).xMoveLog;
  const pushed = log.reduce((n: number, m: any) => n + m.pushed, 0);
  const counts = Object.entries((r.backs ?? []).reduce((c: Record<string, number>, b: number) => ({ ...c, [b]: (c[b] ?? 0) + 1 }), {}));
  console.log(`${describe(log)}\n被往後推 ${pushed.toFixed(1)} px；每 tick 的後退量（px：幀數）${counts.map(([b, n]) => `${b}：${n}`).join('、')}`);
  expect(log.map((m: any) => m.action)).toEqual(['x1', 'x2', 'x3', 'x1', 'x2', 'x3']);
  expect(pushed).toBeGreaterThan(0);
  expect(r.maxBack).toBeLessThanOrEqual(MAX_BACK);
  expect(r.hurt).toBeUndefined();
  expect(r.last.contactHits).toBe(r.c0);
});

test('身後是地圖邊界：退到邊界就停住，重甲兵碰到主角時照樣吃碰撞傷害', async ({ page }) => {
  await map3(page);
  // 主角背貼右端的世界邊界（body 右緣 3816），按一下 ← 轉成面向左
  const edge = 3816 - (hitboxes.body.x + hitboxes.body.w);
  await game(page, `placeHero(${edge})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.x - ${edge}) < 1`);
  await page.keyboard.press('ArrowLeft');
  await until(page, "s.hero.facing === -1 && s.hero.state === 'Idle'");
  await watchX(page, -1);
  // 出招中被碰到會中斷，所以只等到第一次吃碰撞傷害
  await xxx(page, `${heavyGap(-1)} < 40`);
  await until(page, 's.contactHits > 0');
  const r = await rec(page);
  const s = await state(page);
  console.log(`${describe(s.xMoveLog)}\n腳底 x 最大 ${r.maxXAll.toFixed(1)}（邊界 ${edge}）；碰撞 ${s.contactHits} 次`);
  expect(r.maxXAll).toBeLessThanOrEqual(edge + 0.5);
  expect(modesOf(s)).toContain('stuck');
  expect(s.contactHits).toBeGreaterThan(r.c0);
});

test('身後是平台邊緣：退到邊緣就停住，不會被推下平台', async ({ page }) => {
  await map3(page);
  // 第 3 張最右邊的低平台（3000–3240）；主角站在平台上、離左緣 20 px，面向右，重甲兵從右邊走過來
  const p = MAPS[2].platforms.at(-1)!;
  expect(p).toEqual({ x: 3000, top: LOW, w: 240 });
  await game(page, `placeHero(${p.x + 20}, ${p.top})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.y - ${p.top}) < 1 && s.hero.facing === 1`);
  await watchX(page, 1);
  await xxx(page, `${heavyGap(1)} < 40`);
  await until(page, 's.contactHits > 0 || (s.xMoveLog.length >= 3 && s.hero.move === null)');
  const r = await rec(page);
  const s = await state(page);
  console.log(`${describe(s.xMoveLog)}\n第一次碰撞前，腳底 x ${r.minX.toFixed(1)}～${r.maxX.toFixed(1)}、y 最大 ${r.maxY.toFixed(1)}；狀態 ${r.states.join('/')}`);
  expect(r.minX).toBeGreaterThanOrEqual(p.x - 0.5);
  expect(r.maxX).toBeLessThanOrEqual(p.x + p.w);
  expect(r.maxY).toBeLessThanOrEqual(p.top + 1);
  expect(r.states).not.toContain('Air');
  expect(modesOf(s)).toContain('stuck');
});

for (const kind of ['heavy', 'rabbit_chief', 'slime_king'] as const) {
  test(`XXXC 接 X：${kind} 還有霸體，也停在牠面前接著砍，突刺碰不到牠、不會穿過去`, async ({ page }) => {
    // 角兔走得比 X 往後退的快，砍到一半會被牠碰到：開無敵，連段才不會斷
    await page.keyboard.press('3');
    await until(page, 's.hero.invincible');
    await game(page, 'enemyAttacks(false)');
    await game(page, 'clearEnemies()');
    await game(page, 'placeHero(700)');
    await until(page, "s.hero.x === 700 && s.hero.state === 'Idle'");
    const near = hitboxes.enemies[kind].hurtbox.x;
    await game(page, `spawn('${kind}', ${700 + HURT.x + HURT.w + 60 - near})`);
    await until(page, 's.enemies.length === 1');
    // 每幀看招式按鍵：X1、X2 按 X，X3 按 C，出 C 之後 13 個 tick 才按 X；接滿三次 C、牠被打倒，或小悠跑到牠身後就停
    const r = await page.evaluate(([near, front]) => new Promise<any>((done) => {
      const w = window as any;
      const tap = (key: string, code: string, keyCode: number) => ['keydown', 'keyup'].forEach((type) => window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode } as KeyboardEventInit)));
      const r = { again: 0, past: false, beaten: false, gap: Infinity };
      let last = '';
      let since = 0;
      const began = w.__game.getState().tick;
      const loop = () => {
        const { hero, enemies: [foe], tick } = w.__game.getState();
        r.beaten = !foe || foe.hp <= 0;
        r.past ||= !r.beaten && hero.x > foe.x;
        // 突刺的第一個 tick 起：敵人的近緣離小悠的前緣還有多遠
        if (!r.beaten && hero.move === 'c_dash' && tick >= since + 7) r.gap = Math.min(r.gap, foe.x + near - hero.x - front);
        if (r.past || r.beaten || r.again === 3 || tick - began > 900) return done(r);
        const now = hero.move ?? '';
        if (now !== last) {
          since = tick;
          if (last === 'c_dash' && now === 'x1') r.again++;
        }
        if (now === 'c_dash' ? tick >= since + 13 : now !== last || now === '') now === 'x3' ? tap('c', 'KeyC', 67) : tap('x', 'KeyX', 88);
        last = now;
        requestAnimationFrame(loop);
      };
      loop();
    }), [near, HURT.x + HURT.w] as const);
    expect(r).toMatchObject({ past: false });
    expect(r.gap).toBeGreaterThan(0);
    // 重甲兵血少，第二次 C 就會被打倒
    expect(r.again).toBeGreaterThanOrEqual(r.beaten ? 1 : 3);
  });
}
