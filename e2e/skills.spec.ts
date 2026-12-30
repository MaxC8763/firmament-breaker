import { expect, test, type Page } from '@playwright/test';
import beamData from '../art/a_beam/a_beam.json' with { type: 'json' };
import { overlaps, toWorld, type Box } from '../src/combat/hitbox';
import sharp from 'sharp';
import { DASH, ENEMIES, SLASH, SUPER, SUPER_A, SUPER_D, SUPER_S, TICK_HZ, ticks, WORLD_WIDTH } from '../src/data/tuning';
import { CUTIN_SIZE } from '../src/scenes/cutin';
import type { GameState } from '../src/dev/devTools';
import { shotPath } from './env';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { CLOSE_ENOUGH, pressOnce, ready, rec, resumeGame, shoot, soundTicks, state, until, untilRec, walkRightUntil, watch, xxx, shootFailure } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });

test.beforeEach(({ page }) => ready(page));
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);

/** 在網頁裡送一次按鍵（和真的鍵盤一樣送到 window）：watch 裡每幀判斷時機時用 */
const PRESS = `(key, code, keyCode) => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode })); }`;

test('C 穿過重甲兵，停在它後方；路上打中它 1 段', async ({ page }) => {
  // 第 3 張右端有一隻重甲兵。開無敵，主角站到它左邊（突進距離－20）px：終點會壓在它身上，要移到它後方
  await game(page, `enter(2, 1000, ${ENEMIES.heavy.hp})`);
  await until(page, 's.map === 2');
  await pressOnce(page, '3', 's.hero.invincible');
  await watch(page, `
    const press = ${PRESS};
    const h = s.enemies.find((e) => e.kind === 'heavy');
    if (!r.placed) return void (window.__game.placeHero(h.x - ${DASH.distance - 20}), (r.placed = true));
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

test('C 衝進重甲兵途中按反方向＋X：穿過去停在牠背後，回頭砍中牠，沒有受傷', async ({ page }) => {
  await game(page, `enter(2, 1000, ${ENEMIES.heavy.hp})`);
  await until(page, 's.map === 2');
  await page.evaluate(() => void (window as any).__game.oneTickPerFrame(true));
  // 主角站在重甲兵前方 300 px 出 C，hurtbox 碰到牠的那一幀按 ←＋X
  await watch(page, `
    const press = ${PRESS};
    const h = s.enemies.find((e) => e.kind === 'heavy');
    if (!r.placed) return void (window.__game.placeHero(h.x - 300), (r.placed = true));
    if (!r.pressed && s.hero.state === 'Idle') {
      r.pressed = true;
      r.before = { heroHp: s.hero.hp, hp: h.hp };
      return press('c', 'KeyC', 67);
    }
    if (s.hero.move === 'c_dash' && !r.turned && s.hero.x > h.x - 100) {
      r.turned = true;
      press('ArrowLeft', 'ArrowLeft', 37);
      return press('x', 'KeyX', 88);
    }
    if (s.hero.move === 'x1') r.slash ??= { heroX: s.hero.x, heavyX: h.x, facing: s.hero.facing };
    if (r.slash && !r.after && s.hero.move === null) r.after = { heroHp: s.hero.hp, hp: h.hp };
  `);
  await untilRec(page, 'r.after');
  const { before, slash, after } = await rec(page);
  console.log(`主角停在 ${Math.round(slash.heroX)}，重甲兵在 ${Math.round(slash.heavyX)}`);
  expect(slash.heroX).toBeGreaterThan(slash.heavyX);
  expect(slash.facing).toBe(-1);
  expect(before.hp - after.hp).toBe(DASH.damage + SLASH.damage);
  expect(after.heroHp).toBe(before.heroHp);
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

test('D 把砲手的彈丸反射回去打中砲手；命中回復的 MP 不增加；打中時播主角受傷的那一組音效', async ({ page }) => {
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
  const { sounds } = await state(page);
  expect(soundTicks(sounds, 'hero_hurt_').length).toBeGreaterThanOrEqual(1);
  expect(sounds.hit).toBeUndefined();
});

test('暴風圈對同一隻小兵造成多段傷害，每一段播暴風圈命中的那一組音效', async ({ page }) => {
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
  const { sounds } = await state(page);
  expect(soundTicks(sounds, 'd_storm_hit_').length).toBeGreaterThanOrEqual(2);
  await shoot(page, { path: shotPath('skills-storm') });
  await resumeGame(page);
});

/** 暴風圈每個 tick 前進多少 px、總共活幾個 tick */
const STORM_STEP = SUPER_D.storm.speed / TICK_HZ;
const STORM_LIFE = ticks(SUPER_D.storm.lifeMs);
const STORM_R = hitboxes.projectiles.d_storm.r;

type StormTick = Pick<GameState, 'tick' | 'hero' | 'enemies' | 'bullets'> & { storm: GameState['storms'][number] };

/**
 * 把主角放到 x（可以用 s 算，例如敵人旁邊），when 成立就放 D，之後一幀只跑一個 tick，記下暴風圈在場的每個 tick。
 * body 每幀跟著跑（s、r、press、key）；回傳紀錄，和暴風圈從第一次看到到消失隔幾個 tick
 */
async function stormLog(page: Page, x: string, { when = 'true', body = '' } = {}): Promise<{ log: StormTick[]; life: number }> {
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watch(page, `
    const press = ${PRESS};
    const key = (type, k, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, keyCode }));
    if (r.done) return;
    if (!r.placed) {
      r.placed = true;
      r.log = [];
      window.__game.placeHero(${x});
    }
    if (!r.pressed && s.hero.state === 'Idle' && (${when})) {
      r.pressed = true;
      window.__game.oneTickPerFrame(true);
      return press('d', 'KeyD', 68);
    }
    const storm = s.storms[0];
    if (storm && r.log.at(-1)?.tick !== s.tick) r.log.push({ tick: s.tick, hero: s.hero, enemies: s.enemies, bullets: s.bullets, storm });
    ${body}
    if (!storm && r.log.length > 0) {
      r.life = s.tick - r.log[0].tick;
      r.done = true;
      window.__game.oneTickPerFrame(false);
    }
  `);
  await untilRec(page, 'r.done');
  const { log, life } = await rec(page);
  return { log, life };
}

test('暴風圈往施放時的面向等速前進，左右對稱，主角轉身也不影響；前緣碰到牆就停在牆邊，存活的時間一樣', async ({ page }) => {
  // 作弊鍵 4 清掉敵人；鍵盤轉向之後才放 D，放出去之後往反方向走
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '4', 's.enemies.length === 0');
  const wall = 24;
  for (const { name, from, dir, stop } of [
    { name: '空地往右', from: 1000, dir: 1, stop: Infinity },
    { name: '空地往左', from: 2000, dir: -1, stop: -Infinity },
    { name: '左牆', from: 260, dir: -1, stop: wall + STORM_R },
    { name: '右牆', from: WORLD_WIDTH - 260, dir: 1, stop: WORLD_WIDTH - wall - STORM_R },
  ]) {
    const [ahead, back] = dir > 0 ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight'];
    await pressOnce(page, ahead, `s.hero.facing === ${dir} && s.hero.state === 'Idle'`);
    const { log, life } = await stormLog(page, String(from), {
      body: `
        if (r.log.length === 5) key('keydown', '${back}', ${back === 'ArrowLeft' ? 37 : 39});
        if (r.log.length === 60 || !storm) key('keyup', '${back}', ${back === 'ArrowLeft' ? 37 : 39});
      `,
    });
    const first = log[0];
    const limit = (x: number) => (dir > 0 ? Math.min(x, stop) : Math.max(x, stop));
    console.log(`${name}：${first.storm.x} → ${log.at(-1)!.storm.x}，${life} tick`);
    expect(log.length, name).toBeGreaterThan(100);
    for (const s of log) {
      expect(s.storm.x, `${name} 第 ${s.tick - first.tick} tick`).toBeCloseTo(limit(first.storm.x + dir * STORM_STEP * (s.tick - first.tick)), 3);
      expect(s.storm.y).toBe(first.storm.y);
    }
    // 第一次看到時已經過了 1 個 tick
    expect(life, name).toBe(STORM_LIFE - 1);
    expect(log.some((s) => s.hero.facing === -dir), name).toBe(true);
  }
});

test('貼近重甲兵只放 D：暴風圈穿過牠，一路打、消失前就破甲', async ({ page }) => {
  // 不讓牠揮擊：牠會一直往主角走，和暴風圈反方向，是碰得最短的情況
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  const { log } = await stormLog(page, "s.enemies.find((e) => e.kind === 'heavy').x - 150");
  const heavy = (s: StormTick) => s.enemies.find((e) => e.kind === 'heavy')!;
  const broke = log.find((s) => heavy(s).armor.broken > 0);
  console.log(`暴風圈打中 ${log.at(-1)!.storm.hits} 段，${broke ? `第 ${broke.tick - log[0].tick} tick 破甲` : `霸體還剩 ${heavy(log.at(-1)!).armor.left}`}`);
  expect(log[0].storm.x).toBeLessThan(heavy(log[0]).x);
  expect(log.at(-1)!.storm.x).toBeGreaterThan(heavy(log.at(-1)!).x);
  expect(log.at(-1)!.storm.hits).toBeGreaterThanOrEqual(7);
  expect(broke).toBeDefined();
});

test('對重甲兵放 D 之後馬上出 XXX：三下斬擊都打中', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  // 待機、X1、X2 時各按一次 X，和手動連按一樣
  const { log } = await stormLog(page, "s.enemies.find((e) => e.kind === 'heavy').x - 150", {
    body: `
      const move = s.hero.move ?? 'none';
      if (storm && ['none', 'x1', 'x2'].includes(move) && !(r.moves ??= []).includes(move)) {
        r.moves.push(move);
        press('x', 'KeyX', 88);
      }
      if (storm) r.slashes = Object.entries(s.sounds).filter(([k]) => k.startsWith('slash_hit_')).flatMap(([, t]) => t).length;
    `,
  });
  const { slashes } = await rec(page);
  const end = log.at(-1)!;
  const heavy = end.enemies.find((e) => e.kind === 'heavy');
  console.log(`斬擊打中 ${slashes} 下；暴風圈消失時主角在 ${Math.round(end.hero.x)}、重甲兵在 ${heavy && Math.round(heavy.x)}（HP ${heavy?.hp}）`);
  expect(slashes).toBe(3);
});

test('往前走的暴風圈也會反射彈丸', async ({ page }) => {
  // 第 2 張的入口：砲手在 660 px 外，彈丸剛射出來就放 D，斬擊碰不到，暴風圈走出去才遇到
  await game(page, 'enter(1, 1000, 0)');
  await until(page, 's.map === 1');
  await pressOnce(page, '3', 's.hero.invincible');
  const { log } = await stormLog(page, '240', { when: 's.bullets.some((b) => !b.reflected && b.x - s.hero.x > 450)' });
  const at = log.find((s) => s.bullets.some((b) => b.reflected));
  console.log(`暴風圈走了 ${at && at.storm.x - log[0].storm.x} px 時反射彈丸`);
  expect(at).toBeDefined();
  expect(at!.storm.x - log[0].storm.x).toBeGreaterThan(100);
});

test('被 D 打倒的小兵：暴風圈還碰得到時維持受擊，離開之後就倒下，不用等暴風圈消失', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  const { log } = await stormLog(page, 's.enemies[0].x - 130');
  const id = log[0].enemies[0].id;
  const seen = log.flatMap((s) => s.enemies.filter((e) => e.id === id).map((e) => ({ t: s.tick - log[0].tick, state: e.state, ahead: s.storm.x - e.x })));
  const dying = seen.filter((e) => e.state === 'Dying');
  const death = seen.find((e) => e.state === 'Death');
  console.log(`第 ${dying[0]?.t} tick 被打倒，${death ? `第 ${death.t} tick 倒下，暴風圈在牠前方 ${Math.round(death.ahead)} px` : '暴風圈消失前都沒倒下'}`);
  expect(dying.length).toBeGreaterThan(0);
  expect(death).toBeDefined();
  // 圓碰到 hurtbox 的最遠距離：半徑加上小兵的半寬
  const reach = STORM_R + hitboxes.enemies.grunt.hurtbox.w / 2;
  for (const e of dying) expect(e.ahead).toBeLessThan(reach + STORM_STEP * 3);
  expect(death!.ahead).toBeGreaterThan(reach - STORM_STEP * 10);
});

test('暴風圈的風聲：有暴風圈就循環播放，暫停選單打開時停住、關掉接著播；暴風圈消失後停止，換地圖時也停止', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await pressOnce(page, 'd', "s.storms.length > 0 && s.wind === 'playing'");
  await pressOnce(page, 'Escape', "s.paused && s.wind === 'paused'");
  await pressOnce(page, 'Escape', "!s.paused && s.wind === 'playing'");
  // 暴風圈消失到風聲停止，用遊戲的 tick 算：機器忙時一幀會跑好幾個 tick，牆上的時間不準
  await watch(page, `
    if (r.goneTick === undefined && s.storms.length === 0) r.goneTick = s.tick;
    if (r.goneTick !== undefined && r.silentTick === undefined && s.wind === null) r.silentTick = s.tick;
  `);
  await untilRec(page, 'r.silentTick !== undefined');
  const r = await rec(page);
  console.log(`暴風圈消失後 ${r.silentTick - r.goneTick} tick 風聲停止`);
  // 300 ms 內（18 tick）：淡出 150 ms（9 tick），加上逐幀取樣最多晚看到幾個 tick
  expect(r.silentTick - r.goneTick).toBeLessThanOrEqual(18);

  // 再放一次 D，暴風圈還在的時候換地圖：風聲跟著停
  await pressOnce(page, 'd', "s.storms.length > 0 && s.wind === 'playing'");
  await game(page, 'enter(1)');
  await until(page, 's.map === 1');
  expect((await state(page)).wind).toBeNull();
});

test('MP 不足時按 A：不發動、沒有 cut-in，MP 沒有變少', async ({ page }) => {
  const before = await state(page);
  expect(before.hero.mp).toBeLessThan(300);
  await watch(page, `
    if (s.hero.move === 'a_slash') r.cast = true;
    if (s.hero.cutin !== null || s.cutinView.visible) r.cutin = true;
  `);
  await page.keyboard.press('a');
  await until(page, `s.tick > ${before.tick + 30}`);
  const r = await rec(page);
  expect(r.cast).toBeUndefined();
  expect(r.cutin).toBeUndefined();
  const after = await state(page);
  expect(after.hero.mp).toBeGreaterThanOrEqual(before.hero.mp);
  expect(after.cutinView.draws).toBe(0);
});

// 長條劍氣：預期值由測試自己照時間表（art/a_beam/a_beam.json）與判定框算
const BEAM_BOX = hitboxes.attacks.a_beam;
const BEAM_SCALE = BEAM_BOX.h / beamData.diameter;
/** 生成後第幾個 tick 起打得到、第幾個 tick 起打不到（施放結束）；生成的那個 tick 是 0 */
const BEAM_FROM = ticks(SUPER_A.beam.preRollMs);
const BEAM_END = BEAM_FROM + ticks(SUPER_A.beam.lifeMs);
/** 第幾個 tick 起圖都收掉 */
const BEAM_GONE = beamData.clearAt;
const BEAM_KEYS = beamData.keys as { start: number; hold: number; tip: number; body: string | null; eye: string | null; crests: { frame: string }[] }[];
const BEAM_FRAMES = beamData.frames as Record<string, { rect: number[]; at: number[] }>;
const beamKey = (f: number) => BEAM_KEYS.find((k) => k.start <= f && f < k.start + k.hold)!;
type Beam = GameState['beams'][number];
type Foe = GameState['enemies'][number];

/** 第 f 個 tick 打得到的範圍；打不到是 null */
function beamArea(b: Beam, f: number): Box | null {
  const tip = f >= BEAM_FROM && f < BEAM_END ? beamKey(f).tip : 0;
  return tip > 0 ? toWorld({ ...BEAM_BOX, w: tip * BEAM_SCALE }, b.x, b.y, b.dir) : null;
}
/** 前端第一次碰到 box 的 tick；整段都碰不到是 null */
function firstReach(b: Beam, box: Box) {
  for (let f = BEAM_FROM; f < BEAM_END; f++) {
    const area = beamArea(b, f);
    if (area && overlaps(area, box)) return f;
  }
  return null;
}
/** 劍氣第一次打中這隻的 tick；沒打中是 null */
function firstHit(b: Beam, foe: Foe) {
  const at = b.hits.filter((h) => h.enemy === foe.id).map((h) => h.f);
  return at.length > 0 ? Math.min(...at) : null;
}
const hurtbox = (e: Foe) => toWorld(hitboxes.enemies[e.kind as keyof typeof hitboxes.enemies].hurtbox, e.x, e.y, e.facing);
/** 第 f 個 tick 該看到的圖，照畫的先後：風眼的右半、束身、白齒、風眼的左半 */
function framesAt(f: number) {
  const k = beamKey(f);
  const eye = k.eye ? [k.eye] : [];
  return [...eye, ...(k.body ? [k.body] : []), ...k.crests.map((c) => c.frame), ...eye];
}
/** 束身在世界座標的範圍：照時間表的位置，從施放時的發射點量 */
function bodyBox(b: Beam) {
  const name = beamKey(b.age).body;
  if (!name) return null;
  const { at, rect } = BEAM_FRAMES[name];
  const ex = b.x + b.dir * BEAM_BOX.x;
  const ey = b.y + BEAM_BOX.y + BEAM_BOX.h / 2;
  const [x1, x2] = [ex + b.dir * at[0] * BEAM_SCALE, ex + b.dir * (at[0] + rect[2]) * BEAM_SCALE];
  return { frame: name, left: Math.min(x1, x2), right: Math.max(x1, x2), top: ey + at[1] * BEAM_SCALE, bottom: ey + (at[1] + rect[3]) * BEAM_SCALE };
}

/**
 * 放長條劍氣用的 watch：每個新的 tick 記一筆 getState() 到 r.log，劍氣出現過、又都收掉了就 r.done。
 * body 接在記錄後面跑（s、r、press、key、game＝window.__game）：在指定的 tick 按鍵、定格、切換逐 tick
 */
const beamWatch = (page: Page, body: string) =>
  watch(page, `
    const press = ${PRESS};
    const key = (type, k, code, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key: k, code, keyCode }));
    const game = window.__game;
    r.log ??= [];
    if (s.tick !== r.last) {
      r.last = s.tick;
      r.log.push(s);
    }
    if (s.beams.length > 0) r.seen = true;
    else if (r.seen) r.done = true;
    ${body}
  `);
/** 等劍氣都收掉，讀回每個 tick 的紀錄 */
async function beamLog(page: Page): Promise<GameState[]> {
  await untilRec(page, 'r.done', 180_000);
  return (await rec(page)).log;
}
/** 紀錄裡的每一道劍氣，依生成的先後：seen＝記到的每個 tick 的樣子，spawn＝生成的 tick */
function beamsIn(log: GameState[]) {
  const all = new Map<number, Beam[]>();
  const spawn = new Map<number, number>();
  for (const s of log)
    for (const b of s.beams) {
      all.set(b.attack, [...(all.get(b.attack) ?? []), b]);
      spawn.set(b.attack, s.tick - b.age);
    }
  return [...all].map(([attack, seen]) => ({ seen, spawn: spawn.get(attack)! }));
}
/** 每個 tick 都記到了：記到的 tick 從生成到收掉前一個 tick，一個都不少 */
const everyTick = [...Array(BEAM_GONE).keys()];

/** 第 3 張（MP 全滿）：主角無敵、敵人不出招，站在 x 面向 dir。右邊 1400、2200、2700、3300 是小兵、小兵、砲手、重甲兵 */
async function standOnMap3(page: Page, x: number, dir: 1 | -1) {
  await game(page, 'enter(2, 1000, 300)');
  // 重來要到下一幀才生效，舊的場景可能也在第 3 張：它的主角開著無敵，等到沒開無敵的才是新的場景
  await until(page, 's.map === 2 && !s.hero.invincible');
  await pressOnce(page, '3', 's.hero.invincible');
  await game(page, 'enemyAttacks(false)');
  await game(page, `placeHero(${x})`);
  if (dir < 0) await pressOnce(page, 'ArrowLeft', 's.hero.facing === -1');
  await until(page, `s.hero.state === 'Idle' && s.hero.facing === ${dir}`);
}

// A 的 cut-in：白閃之後 CUTIN 個 tick。畫布等比放大到畫面寬（1920），貼著畫面底部（1080），
// 不跟鏡頭捲動、蓋在 HUD 上面；面向右時左進右出，面向左時整張左右鏡射
const CUTIN = ticks(SUPER_A.cutinMs);
/** 退場中、收成一條線的取樣點：從結尾往回算，停留多長都一樣 */
const EXIT = CUTIN - 12;
const LINE = CUTIN - 6;
const FLASH = ticks(SUPER.flashMs);
const CUTIN_SCALE = 1920 / CUTIN_SIZE.width;
const CUTIN_PLACE = { x: 0, y: 1080, originX: 0, originY: 1, scaleX: CUTIN_SCALE, scaleY: CUTIN_SCALE, scrollFactorX: 0, scrollFactorY: 0, depth: 960, flipX: false };
type CutinView = GameState['cutinView'];
const placeOf = (v: CutinView) => Object.fromEntries(Object.keys(CUTIN_PLACE).map((k) => [k, v[k as keyof CutinView]]));
/** cut-in 的第幾個 tick；不在 cut-in 是 null */
const kOf = (s: GameState) => (s.hero.cutin === null ? null : Math.round(s.hero.cutin * CUTIN));
/** 兩張一樣大的截圖：RGB 有一個通道差超過 48 的像素佔幾成 */
async function changedShare(a: Buffer, b: Buffer) {
  const [x, y] = await Promise.all([a, b].map((png) => sharp(png).removeAlpha().raw().toBuffer()));
  let n = 0;
  for (let i = 0; i < x.length; i += 3) if ([0, 1, 2].some((c) => Math.abs(x[i + c] - y[i + c]) > 48)) n++;
  return n / (x.length / 3);
}

test.describe('A 的 cut-in', () => {
  // 逐 tick 取樣的時候一幀只跑一個 tick，比平常慢
  test.describe.configure({ timeout: 240_000 });

  test('地面、面向右：白閃後的每個 tick 都蓋在畫面左下、各重畫一次，前後都看不到；截飛入、停留、退場、收成一條線與之後劍氣的 f17', async ({ page }) => {
    // 站在 1200：鏡頭已經往右捲動過。截圖不要判定框
    await standOnMap3(page, 1200, 1);
    if ((await state(page)).devShown) await pressOnce(page, 'Backquote', '!s.devShown');
    // 鏡頭跟上主角再按 A：走了一步，鏡頭也沒動。k0（畫布還是空的）、k3、k13、退場、收成一條線與劍氣的 f17 各定格一次
    await beamWatch(page, `
      if (!r.pressed && s.tick !== r.tick && Math.abs(s.cameraX - r.cam) < 0.01) { r.pressed = true; game.oneTickPerFrame(true); press('a', 'KeyA', 65); }
      Object.assign(r, { cam: s.cameraX, tick: s.tick });
      const at = s.hero.cutin !== null ? 'k' + Math.round(s.hero.cutin * ${CUTIN}) : s.beams[0]?.age === 17 ? 'f17' : null;
      r.stops ??= [];
      if (['k0', 'k3', 'k13', 'k${EXIT}', 'k${LINE}', 'f17'].includes(at) && !r.stops.includes(at)) {
        r.stops.push(at);
        game.pause();
      }
    `);
    const shots: Record<string, Buffer> = {};
    for (const [at, name] of [['k0', ''], ['k3', 'in'], ['k13', 'hold'], [`k${EXIT}`, 'exit'], [`k${LINE}`, 'line'], ['f17', 'beam']]) {
      await untilRec(page, `r.stops.includes('${at}')`);
      await until(page, 's.paused');
      const s = await state(page);
      if (at === 'f17') expect(s.beams[0].age).toBe(17);
      else {
        expect(kOf(s)).toBe(Number(at.slice(1)));
        expect(s.cutinView.shown).toBe(s.hero.cutin);
      }
      shots[at] = await shoot(page, name ? { path: shotPath(`skills-a-cutin-${name}`) } : {});
      await resumeGame(page);
    }
    // k0 什麼都還沒畫；k13 的墨框與立繪真的出現在畫面上（畫布有上傳）
    const share = await changedShare(shots.k0, shots.k13);
    console.log(`k13 和 k0 相比 ${(share * 100).toFixed(1)}% 的像素不同`);
    expect(share).toBeGreaterThan(0.05);

    const log = await beamLog(page);
    const cast = log.find((s) => s.hero.move === 'a_slash')!;
    const shown = log.filter((s) => s.hero.cutin !== null);
    // 白閃之後連續 CUTIN 個 tick，進度從 0 起每個 tick 加 1/CUTIN
    expect(shown[0].tick - cast.tick).toBe(FLASH);
    expect(shown.map((s) => s.tick)).toEqual(shown.map((_, k) => shown[0].tick + k));
    expect(shown.map(kOf)).toEqual([...Array(CUTIN).keys()]);
    shown.forEach((s, k) => expect(s.hero.cutin).toBeCloseTo(k / CUTIN, 9));
    // 只有這些 tick 看得到，擺法固定；鏡頭捲動過也一樣貼著畫面左下
    for (const s of log) expect(s.cutinView.visible, `tick ${s.tick}`).toBe(s.hero.cutin !== null);
    for (const s of shown) expect(placeOf(s.cutinView)).toEqual(CUTIN_PLACE);
    expect(shown[0].cameraX).toBeGreaterThan(0);
    // 每個 tick 重畫一次，之後到劍氣收掉都不再重畫
    const first = log.indexOf(shown[0]);
    expect(log.slice(0, first).every((s) => s.cutinView.draws === 0)).toBe(true);
    expect(shown.map((s) => s.cutinView.draws)).toEqual(shown.map((_, k) => k + 1));
    expect(new Set(log.slice(first + CUTIN).map((s) => s.cutinView.draws))).toEqual(new Set([CUTIN]));
    // 主角停在同一格；發動音效只播一次
    expect(new Set(shown.map((s) => s.hero.frame)).size).toBe(1);
    expect(log.at(-1)!.sounds.super).toHaveLength(1);
    const { avgMs, maxMs } = log.at(-1)!.cutinView;
    console.log(`重畫＋上傳平均 ${avgMs.toFixed(2)} ms、最長 ${maxMs.toFixed(2)} ms`);
  });

  test('跳到最高點、面向左施放：整張左右鏡射，墨框在畫面右下；施放中停在空中；每幀畫的都是當下的進度', async ({ page }) => {
    await standOnMap3(page, 3000, -1);
    if ((await state(page)).devShown) await pressOnce(page, 'Backquote', '!s.devShown');
    // 按住 Z 起跳，開始往下掉的那一幀放開 Z、按 A；cut-in 期間每幀記一筆，k13 以後的第一幀定格截圖
    await watch(page, `
      const press = ${PRESS};
      const key = (type, k, code, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key: k, code, keyCode }));
      if (!r.jumped) { r.jumped = true; key('keydown', 'z', 'KeyZ', 90); }
      if (s.hero.vy < 0) r.rising = true;
      if (!r.pressed && r.rising && s.hero.vy >= 0) {
        r.pressed = true;
        key('keyup', 'z', 'KeyZ', 90);
        press('a', 'KeyA', 65);
      }
      if (s.hero.cutin !== null && !s.paused) (r.frames ??= []).push(s);
      if (s.hero.cutin === null && r.frames) r.after = s.cutinView;
      if (!r.shot && s.hero.cutin >= 13 / ${CUTIN}) {
        r.shot = true;
        window.__game.pause();
      }
    `);
    await untilRec(page, 'r.shot');
    await until(page, 's.paused');
    const at = await state(page);
    await shoot(page, { path: shotPath('skills-a-cutin-air-left') });
    await resumeGame(page);
    await untilRec(page, 'r.after');
    const { frames, after } = (await rec(page)) as { frames: GameState[]; after: CutinView };
    console.log(`cut-in 期間取樣 ${frames.length} 幀，重畫 ${after.draws} 次；第 ${kOf(at)} tick 截圖`);
    expect(kOf(at)).toBeGreaterThanOrEqual(13);
    expect(frames.length).toBeGreaterThan(5);
    // 每幀：畫面上的就是當下的進度，擺法和地面面向右一樣，只差左右鏡射
    for (const s of frames) {
      expect(s.cutinView.shown).toBe(s.hero.cutin);
      expect(s.cutinView.visible).toBe(true);
      expect(placeOf(s.cutinView)).toEqual({ ...CUTIN_PLACE, flipX: true });
    }
    // 進度跟著 tick 走：每幀的 tick 減掉 k 都一樣
    expect(new Set(frames.map((s) => s.tick - kOf(s)!)).size).toBe(1);
    // 面向左，停在空中
    expect(frames.every((s) => s.hero.facing === -1 && s.hero.vy === 0)).toBe(true);
    expect(new Set(frames.map((s) => s.hero.y)).size).toBe(1);
    expect(frames[0].groundY - frames[0].hero.y).toBeGreaterThan(200);
    // 播完藏起來；一般速度下一幀可能跑好幾個 tick，重畫次數最多 CUTIN
    expect(after.visible).toBe(false);
    expect(after.draws).toBeLessThanOrEqual(CUTIN);
  });

  test('停留中、退場中各按一次 Esc：暫停選單開著時進度與重畫次數都不變，關掉後接著播；逐 tick 的進度不缺不重', async ({ page }) => {
    await standOnMap3(page, 1200, 1);
    // 逐 tick 記進度；停留中（k10）與退場中在網頁裡按 Esc，暫停選單開著的每一幀記進度、重畫次數、畫的進度、看不看得到
    await watch(page, `
      const press = ${PRESS};
      if (!r.pressed) { r.pressed = true; window.__game.oneTickPerFrame(true); press('a', 'KeyA', 65); }
      if (s.tick !== r.last) {
        r.last = s.tick;
        if (s.hero.cutin === null && r.ks?.at(-1) != null) r.ended = true;
        (r.ks ??= []).push(s.hero.cutin);
      }
      const k = s.hero.cutin === null ? null : Math.round(s.hero.cutin * ${CUTIN});
      if ((k === 10 || k === ${EXIT}) && !r['esc' + k]) {
        r['esc' + k] = [];
        r.open = 'esc' + k;
        press('Escape', 'Escape', 27);
      }
      if (s.paused && r.open) r[r.open].push([s.hero.cutin, s.cutinView.draws, s.cutinView.shown, s.cutinView.visible]);
    `);
    for (const at of [10, EXIT]) {
      await untilRec(page, `r.esc${at}?.length >= 20`);
      // 不等「沒有暫停」：關掉後半秒內就會打開下一次，晚一步看就等不到。有沒有接著播看後面的紀錄
      await page.keyboard.press('Escape');
    }
    await untilRec(page, 'r.ended');
    const r = await rec(page);
    for (const [at, phase, before] of [[10, '停留', EXIT - 5], [EXIT, '退場', EXIT + 4]] as const) {
      const paused: [number, number, number, boolean][] = r[`esc${at}`];
      const k = Math.round(paused[0][0] * CUTIN);
      console.log(`${phase}中第 ${k} tick 打開暫停選單，開著的 ${paused.length} 幀進度與重畫次數都不變`);
      expect(k).toBeGreaterThanOrEqual(at);
      expect(k).toBeLessThan(before);
      expect(new Set(paused.map((p) => JSON.stringify(p))).size).toBe(1);
      expect(paused[0]).toEqual([paused[0][0], k + 1, paused[0][0], true]);
    }
    const ks = (r.ks as (number | null)[]).filter((c) => c !== null);
    expect(ks.map((c) => Math.round(c * CUTIN))).toEqual([...Array(CUTIN).keys()]);
  });

  test('S、D 都沒有 cut-in，也不重畫', async ({ page }) => {
    // 站在 480：前方的小兵在畫面內，S 發動得了。S 放完補滿 MP 再放 D，整段每幀看 cut-in
    await standOnMap3(page, 480, 1);
    await watch(page, `
      const press = ${PRESS};
      if (s.hero.cutin !== null || s.cutinView.visible) r.cutin = true;
      r.draws = s.cutinView.draws;
      const move = s.hero.move ?? '';
      if (!r.step) { r.step = 's'; return press('s', 'KeyS', 83); }
      if (r.step === 's' && move.startsWith('s_')) r.step = 's casting';
      if (r.step === 's casting' && !move) { r.step = 'refill'; return press('1', 'Digit1', 49); }
      if (r.step === 'refill' && s.hero.mp === 300) { r.step = 'd'; return press('d', 'KeyD', 68); }
      if (r.step === 'd' && move === 'd_slash') r.step = 'd casting';
      if (r.step === 'd casting' && !move) r.step = 'done';
    `);
    await untilRec(page, "r.step === 'done'", 120_000);
    const r = await rec(page);
    expect(r.cutin).toBeUndefined();
    expect(r.draws).toBe(0);
  });

  test('退場中換到同一張地圖：新的場景看不到 cut-in，貼圖與畫布都沒有多出來，也沒有錯誤；連放兩次，每次都完整播完再藏起來', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await standOnMap3(page, 1200, 1);
    // k24 換到同一張地圖：換之前的場景主角開著無敵，新的場景沒開
    await watch(page, `
      const press = ${PRESS};
      if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }
      if (!r.before && s.hero.cutin >= 24 / ${CUTIN}) {
        r.before = s.cutinView;
        window.__game.enter(2);
      }
      if (r.before && !s.hero.invincible) (r.after ??= []).push(s.cutinView);
    `);
    await untilRec(page, 'r.after?.length >= 30');
    const { before, after } = (await rec(page)) as { before: CutinView; after: CutinView[] };
    console.log(`換地圖前畫布池 ${before.canvasPool} 張，換之後 ${after.at(-1)!.canvasPool} 張`);
    expect([before.visible, before.textures]).toEqual([true, 1]);
    for (const v of after) expect([v.visible, v.draws, v.textures]).toEqual([false, 0, 1]);
    expect(after.at(-1)!.canvasPool).toBe(before.canvasPool);
    expect(errors).toEqual([]);

    // 連放兩次：第一次施放中補滿 MP，施放一結束就再按 A；逐 tick 記。
    // standOnMap3 靠「舊的場景主角開著無敵」認出新的場景，換地圖後的主角沒開，先開起來
    await pressOnce(page, '3', 's.hero.invincible');
    await standOnMap3(page, 480, 1);
    await watch(page, `
      const press = ${PRESS};
      if (!r.pressed) { r.pressed = true; window.__game.oneTickPerFrame(true); press('a', 'KeyA', 65); }
      if (s.tick === r.last) return;
      r.last = s.tick;
      (r.ticks ??= []).push([s.hero.cutin, s.cutinView.visible, s.cutinView.draws]);
      const casting = s.hero.move === 'a_slash';
      if (casting && !r.was) r.casts = (r.casts ?? 0) + 1;
      if (casting && r.casts === 1 && s.hero.mp < 300 && !r.refilled) { r.refilled = true; press('1', 'Digit1', 49); }
      if (!casting && r.was && r.casts === 1) press('a', 'KeyA', 65);
      if (!casting && r.was && r.casts === 2) r.done = true;
      r.was = casting;
    `);
    await untilRec(page, 'r.done', 120_000);
    const log: [number | null, boolean, number][] = (await rec(page)).ticks;
    const runs: number[][] = [];
    log.forEach(([cutin], i) => {
      if (cutin === null) return;
      if (i === 0 || log[i - 1][0] === null) runs.push([]);
      runs.at(-1)!.push(Math.round(cutin * CUTIN));
    });
    const all = [...Array(CUTIN).keys()];
    expect(runs).toEqual([all, all]);
    for (const [cutin, visible] of log) expect(visible).toBe(cutin !== null);
    expect(log.at(-1)![2]).toBe(2 * CUTIN);
    expect(errors).toEqual([]);
  });
});

test.describe('長條劍氣', () => {
  // 逐 tick 取樣的時候一幀只跑一個 tick，比平常慢
  test.describe.configure({ timeout: 240_000 });

  test('前端射到敵人的那個 tick 才打中，之前都打不到；命中播長條劍氣的那一組音效，同一個 tick 打中好幾隻也只播一聲', async ({ page }) => {
    // 主角在 480 面向右：四隻敵人都在劍氣最遠的範圍裡，但前端分幾步才射到，越遠的越晚打中
    await standOnMap3(page, 480, 1);
    await beamWatch(page, `if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }`);
    const log = await beamLog(page);
    const [{ seen, spawn }] = beamsIn(log);
    const beam = seen.at(-1)!;
    // 施放中敵人靜止：位置照劍氣生成時的算
    const spawned = log.find((s) => s.beams.length > 0)!;
    const foes = spawned.enemies;
    const where = (s: GameState) => s.enemies.map((e) => [e.id, e.x, e.y]);
    for (const s of log.filter((s) => s.beams.some((b) => b.age < BEAM_END))) expect(where(s)).toEqual(where(spawned));
    const expected = foes.map((e) => firstReach(beam, hurtbox(e)));
    console.log(`前端射到各隻的 tick：${foes.map((e, i) => `${e.kind} ${expected[i]}`).join('、')}`);
    expect(expected.every((f) => f !== null)).toBe(true);
    expect(new Set(expected).size).toBeGreaterThanOrEqual(3);
    expect(foes.map((e) => firstHit(beam, e))).toEqual(expected);
    expect(beam.hits.every((h) => h.f >= BEAM_FROM && h.f < BEAM_END)).toBe(true);

    const { sounds } = log.at(-1)!;
    const cuts = soundTicks(sounds, 'a_beam_cut_');
    const crowded = [...new Set(beam.hits.map((h) => h.f))].filter((f) => beam.hits.filter((h) => h.f === f).length >= 2);
    console.log(`長條劍氣的命中音效在 tick ${cuts.map((t) => t - spawn).join('、')}（從生成算起）；同一個 tick 打中兩隻以上：${crowded.join('、')}`);
    expect(cuts.length).toBeGreaterThanOrEqual(1);
    expect(new Set(cuts).size).toBe(cuts.length);
    expect(crowded.length).toBeGreaterThanOrEqual(1);
    for (const f of crowded) expect(cuts.filter((t) => t === spawn + f).length).toBeLessThanOrEqual(1);
  });

  test('施放結束起的收尾餘光不造成傷害，圖留到收尾結束的那個 tick 才收掉', async ({ page }) => {
    // 劍氣的範圍裡另外放一隻角兔頭目：HP 夠多，施放中打不死；離主角超過牠靠近的距離，會留在原地
    await standOnMap3(page, 480, 1);
    await game(page, "spawn('rabbit_chief', 2800)");
    await beamWatch(page, `if (!r.pressed) { r.pressed = true; game.oneTickPerFrame(true); press('a', 'KeyA', 65); }`);
    const log = await beamLog(page);
    const [{ seen, spawn }] = beamsIn(log);
    const at = (f: number) => log.find((s) => s.tick === spawn + f)!;
    // 每個 tick 的圖照時間表，最後一個 tick 之後就收掉
    expect(seen.map((b) => b.age)).toEqual(everyTick);
    for (const b of seen) expect(b.parts.map((p) => p.frame), `第 ${b.age} tick`).toEqual(framesAt(b.age));
    expect(at(BEAM_GONE).beams).toEqual([]);
    // 主角的施放在傷害結束的那個 tick 結束
    expect(at(BEAM_END - 1).hero.move).toBe('a_slash');
    expect(at(BEAM_END).hero.move).toBeNull();
    // 收尾期間頭目一滴血都沒少，劍氣也沒有再碰到任何敵人
    const chief = at(BEAM_END).enemies.find((e) => e.kind === 'rabbit_chief')!;
    console.log(`施放結束時角兔頭目 HP ${chief.hp}`);
    expect(chief.hp).toBeGreaterThan(0);
    expect(chief.hp).toBeLessThan(ENEMIES.rabbit_chief.hp);
    expect(firstReach(seen[0], hurtbox(chief))).not.toBeNull();
    for (let f = BEAM_END; f <= BEAM_GONE; f++) expect(at(f).enemies.find((e) => e.id === chief.id)!.hp, `第 ${f} tick`).toBe(chief.hp);
    const hits = seen.at(-1)!.hits;
    expect(hits.length).toBeGreaterThan(0);
    expect(Math.max(...hits.map((h) => h.f))).toBeLessThan(BEAM_END);
  });

  test('面向左和面向右左右對稱：每個 tick 的圖都對著發射點翻過來，判定只往左；兩個方向各截 f17、f87', async ({ page }) => {
    // 面向右站 480；面向左站 3000：左邊是小兵、小兵、砲手，身後 300 px 是重甲兵
    const logs: GameState[][] = [];
    for (const [side, x, dir] of [['right', 480, 1], ['left', 3000, -1]] as const) {
      await standOnMap3(page, x, dir);
      // 截圖不要判定框：開發顯示的開關跨地圖保留，關著就不再按
      if ((await state(page)).devShown) await pressOnce(page, 'Backquote', '!s.devShown');
      await beamWatch(page, `
        if (!r.pressed) { r.pressed = true; game.oneTickPerFrame(true); press('a', 'KeyA', 65); }
        const age = s.beams[0]?.age;
        r.shots ??= [];
        if ((age === 17 || age === 87) && !r.shots.includes(age)) {
          r.shots.push(age);
          game.pause();
        }
      `);
      for (const f of [17, 87]) {
        await untilRec(page, `r.shots?.includes(${f})`);
        await until(page, 's.paused');
        expect((await state(page)).beams[0].age).toBe(f);
        await shoot(page, { path: shotPath(`skills-a-beam-${side}-f${f}`) });
        await resumeGame(page);
      }
      logs.push(await beamLog(page));
    }
    const [right, left] = logs.map((log) => beamsIn(log)[0].seen);
    expect(right.map((b) => b.age)).toEqual(everyTick);
    expect(left.map((b) => b.age)).toEqual(everyTick);
    expect([right[0].dir, left[0].dir]).toEqual([1, -1]);
    // 同一個 tick 的每張圖：面向左的＝面向右的對著發射點左右翻過來（差 2 px 以內）
    const emitter = (b: Beam) => b.x + b.dir * BEAM_BOX.x;
    const off: string[] = [];
    right.forEach((r, f) => {
      const l = left[f];
      expect(l.parts.map((p) => p.frame), `第 ${f} tick`).toEqual(r.parts.map((p) => p.frame));
      r.parts.forEach((rp, i) => {
        const want = { left: emitter(l) - (rp.right - emitter(r)), right: emitter(l) - (rp.left - emitter(r)), top: rp.top - r.y + l.y, bottom: rp.bottom - r.y + l.y };
        for (const k of ['left', 'right', 'top', 'bottom'] as const)
          if (Math.abs(l.parts[i][k] - want[k]) > 2) off.push(`第 ${f} tick ${rp.frame} 的 ${k}：${l.parts[i][k].toFixed(1)}，應為 ${want[k].toFixed(1)}`);
      });
    });
    expect(off).toEqual([]);
    // 面向左時判定只往左：左邊的敵人照樣是前端射到的那個 tick 才打中，身後的重甲兵打不到
    const foes = logs[1].find((s) => s.beams.length > 0)!.enemies;
    const expected = foes.map((e) => firstReach(left[0], hurtbox(e)));
    console.log(`面向左，前端射到各隻的 tick：${foes.map((e, i) => `${e.kind} ${expected[i]}`).join('、')}`);
    expect(foes.filter((_, i) => expected[i] !== null).map((e) => e.kind).sort()).toEqual(['grunt', 'grunt', 'gunner']);
    expect(foes.map((e) => firstHit(left.at(-1)!, e))).toEqual(expected);
  });

  test('跳到最高點施放：施放中停在空中；劍氣留在放出的位置，主角落地、鏡頭移開之後也不動', async ({ page }) => {
    await standOnMap3(page, 480, 1);
    // 按住 Z 起跳，開始往下掉的那一幀放開 Z、按 A；施放結束、落地後把主角移到 1700，鏡頭跟過去
    await beamWatch(page, `
      if (!r.jumped) { r.jumped = true; key('keydown', 'z', 'KeyZ', 90); }
      if (s.hero.vy < 0) r.rising = true;
      if (!r.pressed && r.rising && s.hero.vy >= 0) {
        r.pressed = true;
        key('keyup', 'z', 'KeyZ', 90);
        press('a', 'KeyA', 65);
      }
      if (s.beams[0]?.age >= ${BEAM_END} && s.hero.state !== 'Air' && !r.moved) {
        r.moved = true;
        game.placeHero(1700);
      }
    `);
    const log = await beamLog(page);
    const [{ seen }] = beamsIn(log);
    // 施放中（招式是 a_slash）停在空中：vy 0、高度不變
    const casting = log.filter((s) => s.hero.move === 'a_slash');
    expect(casting.length).toBeGreaterThan(5);
    expect(casting.every((s) => s.hero.vy === 0)).toBe(true);
    expect(new Set(casting.map((s) => s.hero.y)).size).toBe(1);
    const { y, x } = casting[0].hero;
    console.log(`在離地 ${Math.round(casting[0].groundY - y)} px 的地方施放`);
    expect(casting[0].groundY - y).toBeGreaterThan(200);
    // 劍氣一直在施放時的位置，束身接在那裡的發射點上
    expect(seen.every((b) => b.x === x && b.y === y)).toBe(true);
    for (const b of seen) {
      const want = bodyBox(b);
      const got = b.parts.find((p) => p.frame === want?.frame);
      if (want) for (const k of ['left', 'right', 'top', 'bottom'] as const) expect(Math.abs(got![k] - want[k]), `第 ${b.age} tick 的 ${k}`).toBeLessThanOrEqual(1);
    }
    // 上面的檢查涵蓋了落地、鏡頭移開之後的 tick
    const after = log.filter((s) => s.beams.length > 0 && s.hero.state !== 'Air' && Math.abs(s.cameraX - casting[0].cameraX) > 200);
    expect(after.length).toBeGreaterThan(0);
  });

  test('前端射到砲手彈丸的那個 tick 才把彈丸消掉，之前彈丸都還在', async ({ page }) => {
    // 第 2 張入口：前方 900 的砲手朝主角（無敵）射。彈丸離主角 300 px 以上（斬擊搆不到）就按 A，施放中彈丸停在原處
    await game(page, 'enter(1, 1000, 300)');
    await until(page, 's.map === 1');
    await pressOnce(page, '3', 's.hero.invincible');
    await beamWatch(page, `
      if (!r.pressed && s.hero.state === 'Idle' && s.hero.facing === 1 && s.bullets.length === 1 && s.bullets[0].x - s.hero.x > 300) {
        r.pressed = true;
        game.oneTickPerFrame(true);
        press('a', 'KeyA', 65);
      }
      if (s.beams[0]?.age > 20) game.oneTickPerFrame(false);
    `);
    const log = await beamLog(page);
    const [{ seen, spawn }] = beamsIn(log);
    const at = (f: number) => log.find((s) => s.tick === spawn + f)!;
    const [bullet] = at(0).bullets;
    const cut = firstReach(seen[0], toWorld(hitboxes.enemies.gunner.bullet, bullet.x, bullet.y, 1))!;
    console.log(`彈丸在發射點前方 ${Math.round(bullet.x - seen[0].x - BEAM_BOX.x)} px，第 ${cut} tick 被前端射到`);
    expect(cut).toBeGreaterThan(BEAM_FROM);
    for (let f = 0; f < cut; f++) expect(at(f).bullets, `第 ${f} tick`).toEqual([bullet]);
    expect(at(cut).bullets).toEqual([]);
  });

  test('暫停選單打開時停住、關掉後接著放完（風聲也是）；收尾中換地圖，新地圖沒有劍氣；風聲播放中換地圖，風聲也停了；都沒有錯誤', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await standOnMap3(page, 480, 1);
    // 劍氣一生成、風聲開始播就按 Esc；暫停選單開著的每一幀記下劍氣的 tick
    await beamWatch(page, `
      if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }
      const b = s.beams[0];
      // 風聲照牆上的時間播（約 1.9 秒），headless 的遊戲時間比較慢：等到傷害期間才按，風聲可能已經播完
      if (b && s.beamWind === 'playing' && r.esc === undefined) { r.esc = b.age; r.windBefore = s.beamWind; press('Escape', 'Escape', 27); }
      if (s.paused && b) { (r.pausedAt ??= []).push(b.age); (r.windPaused ??= []).push(s.beamWind); }
      if (r.pausedAt && !s.paused) (r.windAfter ??= []).push(s.beamWind);
    `);
    await untilRec(page, 'r.pausedAt?.length >= 30');
    await pressOnce(page, 'Escape', '!s.paused');
    const [{ seen }] = beamsIn(await beamLog(page));
    const { pausedAt, windBefore, windPaused, windAfter } = await rec(page);
    console.log(`第 ${pausedAt[0]} tick 打開暫停選單，開著的 ${pausedAt.length} 幀劍氣都停在這個 tick`);
    expect(pausedAt[0]).toBeLessThan(BEAM_END);
    expect(new Set(pausedAt).size).toBe(1);
    expect(seen.at(-1)!.age).toBeGreaterThan(BEAM_END);
    // 暫停與恢復排到下一幀才生效，剛切換的那一幀風聲可能還沒跟上：看暫停中的最後一幀、恢復後有沒有接著播
    console.log(`風聲：按 Esc 前 ${windBefore}、暫停中 ${[...new Set(windPaused)]}、關掉後的前幾幀 ${windAfter?.slice(0, 5)}`);
    expect([windBefore, windPaused.at(-1), windAfter?.includes('playing')]).toEqual(['playing', 'paused', true]);
    expect(soundTicks((await state(page)).sounds, 'a_beam_wind_')).toHaveLength(1);

    // 再放一次，收尾中換到第 1 張：新地圖一直沒有劍氣
    await pressOnce(page, '1', 's.hero.mp === 300');
    await beamWatch(page, `
      if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }
      if (!r.left && s.map === 2 && s.beams[0]?.age >= ${BEAM_END + 20}) { r.left = s.beams[0].age; game.enter(0); }
      if (r.left && s.map === 0) (r.after ??= []).push(s.beams.length);
    `);
    await untilRec(page, 'r.after?.length >= 30');
    const r = await rec(page);
    console.log(`第 ${r.left} tick 換地圖`);
    expect(r.after.every((n: number) => n === 0)).toBe(true);

    // 風聲還在播的時候換地圖：新地圖聽不到上一張的風聲。headless 的遊戲時間比牆上的時間慢，收尾時風聲多半已經播完，所以另放一次
    await pressOnce(page, '1', 's.hero.mp === 300');
    await beamWatch(page, `
      if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }
      if (!r.left && s.map === 0 && s.beamWind === 'playing') { r.left = true; game.enter(1); }
      if (r.left && s.map === 1) (r.winds ??= []).push(s.beamWind);
    `);
    await untilRec(page, 'r.winds?.length >= 30');
    expect((await rec(page)).winds.every((w: string | null) => w === null)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('連放兩次、方向相反：兩道是各自的攻擊，各照自己的時間表播到收掉', async ({ page }) => {
    await standOnMap3(page, 480, 1);
    // 第一道施放中補滿 MP；快結束時按住 ←、先按 A（預先輸入）：施放一結束就轉向左放第二道，等第二道也收掉才算完。
    // 第一道收掉的前後逐 tick 記
    await beamWatch(page, `
      if (!r.pressed) { r.pressed = true; press('a', 'KeyA', 65); }
      const first = s.beams.find((b) => b.dir === 1);
      if (first?.age >= 20 && !r.refilled) { r.refilled = true; press('1', 'Digit1', 49); }
      if (first?.age >= 52 && !r.again) {
        r.again = true;
        key('keydown', 'ArrowLeft', 'ArrowLeft', 37);
        press('a', 'KeyA', 65);
      }
      if (r.again && !r.turned && s.hero.move === 'a_slash' && s.hero.facing === -1) {
        r.turned = true;
        key('keyup', 'ArrowLeft', 'ArrowLeft', 37);
      }
      if (s.beams.some((b) => b.dir === -1)) r.second = true;
      if (!r.second) r.done = false;
      game.oneTickPerFrame(first?.age >= 96);
    `);
    const log = await beamLog(page);
    const [first, second] = beamsIn(log);
    expect(second).toBeDefined();
    console.log(`第二道在第一道的第 ${second.spawn - first.spawn} tick 生成`);
    expect([first.seen[0].dir, second.seen[0].dir]).toEqual([1, -1]);
    expect(first.seen[0].attack).not.toBe(second.seen[0].attack);
    // 先放的在自己的第 114 tick 收掉；後放的每個 tick 的圖都照自己的時間表
    expect(first.seen.at(-1)!.age).toBe(BEAM_GONE - 1);
    for (const b of second.seen) expect(b.parts.map((p) => p.frame), `f${b.age}`).toEqual(framesAt(b.age));
    // 後放的也放到收掉
    expect(second.seen.at(-1)!.age).toBeGreaterThan(BEAM_END);
  });
});

test('畫面內沒有敵人時按 S：不發動、不扣 MP', async ({ page }) => {
  // 作弊鍵 4 讓這張的敵人 HP 全部歸零：待死亡的不算畫面內的敵人
  await pressOnce(page, '1', 's.hero.mp === 300');
  await pressOnce(page, '4', 's.doorOpen');
  await watch(page, `if (s.hero.move === 's_throw') r.cast = true;`);
  const { tick } = await state(page);
  await page.keyboard.press('s');
  await until(page, `s.tick > ${tick + 30}`);
  expect((await rec(page)).cast).toBeUndefined();
  expect((await state(page)).hero.mp).toBe(300);
});

test('畫面內有敵人時按 S：出手格放出飛劍，在畫面內的敵人之間來回刺到都倒下（刺中播刺擊音效），再朝著飛行方向飛回高舉的手上', async ({ page }) => {
  // 第 2 張：主角（無敵）站在 2150，鏡頭跟過去後畫面裡有 1500、2600 兩隻小兵，兩隻砲手在畫面外。
  // 2600 那隻會追過來；1500 那隻在追擊範圍外不動，飛劍最後一下刺它，飛回超過 7 個 tick：一幀最多跑 6 個 tick，逐幀取樣一定看得到飛回
  const CATCH = SUPER_S.hands.ground.catch;
  await game(page, 'enter(1, 1000, 0)');
  await until(page, 's.map === 1');
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await game(page, 'placeHero(2150)');
  await until(page, 's.cameraX > 1000');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watch(page, `
    const press = ${PRESS};
    if (!r.pressed) {
      r.pressed = true;
      r.inView = s.enemies.filter((e) => e.x > s.cameraX && e.x < s.cameraX + 1920).length;
      r.total = s.enemies.length;
      return press('s', 'KeyS', 83);
    }
    if (s.sword) {
      r.thrown = true;
      r.firstMove ??= s.hero.move;
      r.hits = Math.max(r.hits ?? 0, s.sword.hits);
      if (s.hero.frame.endsWith('/s_catch_02')) r.caughtEarly = true;
      if (s.sword.returning) {
        r.returning = true;
        r.retFrames = (r.retFrames ?? 0) + 1;
        const to = s.sword.to;
        r.toErr = Math.max(r.toErr ?? 0, Math.abs(to.x - (s.hero.x + s.hero.facing * ${CATCH.x})), Math.abs(to.y - (s.hero.y - ${CATCH.y})));
        const d = s.sword.rotation - Math.atan2(to.y - s.sword.y, to.x - s.sword.x);
        r.rotErr = Math.max(r.rotErr ?? 0, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
        // 主角晚一個 tick 才知道劍在飛回：看飛回的最後一幀
        r.lastMove = s.hero.move;
      }
      // 飛劍離主角 200 px 以上的第一幀定格截圖。不限第一下刺中前：每個 tick 飛 90 px，刺中前只有一兩個 tick，畫面忙時一幀跑兩個 tick 會取樣不到
      if (!r.shot && Math.abs(s.sword.x - s.hero.x) > 200) {
        r.shot = true;
        return window.__game.pause();
      }
    }
    if (r.thrown && !s.sword && s.hero.frame.endsWith('/s_catch_02')) r.caught = true;
    if (r.thrown && !s.sword && s.hero.move === null && !r.done) {
      r.done = { alive: s.enemies.filter((e) => e.hp > 0).length, stab: (s.sounds.stab ?? []).length };
    }
  `);
  await untilRec(page, 'r.shot');
  await until(page, 's.paused');
  await shoot(page, { path: shotPath('skills-sword') });
  await resumeGame(page);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  console.log(
    `畫面裡 ${r.inView} 隻，飛劍刺了 ${r.hits} 下、刺擊音效 ${r.done.stab} 次；飛回 ${r.retFrames} 幀，終點誤差 ${r.toErr} px、角度誤差 ${((r.rotErr * 180) / Math.PI).toFixed(2)}°`,
  );
  expect(r.inView).toBeGreaterThanOrEqual(2);
  expect(r.hits).toBeGreaterThanOrEqual(r.inView);
  expect(r.returning).toBe(true);
  expect(r.done.alive).toBe(r.total - r.inView);
  // 刺中播刺擊音效
  expect(r.done.stab).toBeGreaterThan(0);
  // 出手格就放出飛劍：第一次看到飛劍時還在擲劍
  expect(r.firstMove).toBe('s_throw');
  // 飛回：往接劍點飛、劍的角度和飛行方向相同，主角舉手等劍
  expect(r.toErr).toBeLessThanOrEqual(1);
  expect(r.rotErr).toBeLessThan(Math.PI / 90);
  expect(r.lastMove).toBe('s_catch');
  // 劍回到手上才顯示接住格
  expect(r.caught).toBe(true);
  expect(r.caughtEarly).toBeUndefined();
});

test('畫面內只有一隻敵人：飛劍刺中後穿過去、折返再刺，來回刺同一隻，每一下都有刺擊音效', async ({ page }) => {
  // 第 1 張的入口：畫面裡只有 1600 那隻小兵，HP 120、每刺一下 60，要刺 2 下。第 1 下穿過去、轉向閃十字光的那一幀定格截圖。
  // 飛劍只在轉向那個 tick 停在轉向點，畫面忙的時候一幀會跑兩個 tick，會取樣不到；十字閃光出在轉向點、會留在畫面上一陣子，所以看閃光
  await pressOnce(page, 'Backquote', '!s.devShown');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watch(page, `
    const press = ${PRESS};
    const inView = s.enemies.filter((e) => e.x > s.cameraX && e.x < s.cameraX + 1920);
    if (!r.pressed) {
      r.pressed = true;
      r.inView = inView.length;
      r.gx = inView[0].x;
      r.stabBefore = (s.sounds.stab ?? []).length;
      return press('s', 'KeyS', 83);
    }
    if (s.sword) {
      r.thrown = true;
      r.hits = Math.max(r.hits ?? 0, s.sword.hits);
    }
    // 第 1 下從左邊刺進去、穿到右邊轉向；折返的第 2 下穿到左邊轉向
    if (s.flashes.some((f) => f.x > r.gx + 100)) r.right = true;
    if (r.right && s.flashes.some((f) => f.x < r.gx - 100)) r.left = true;
    if (!r.shot && s.flashes.length) {
      r.shot = true;
      return window.__game.pause();
    }
    if (r.thrown && !s.sword && s.hero.move === null) {
      r.stabs = (s.sounds.stab ?? []).length - r.stabBefore;
      r.done = true;
    }
  `);
  await untilRec(page, 'r.shot');
  await until(page, 's.paused');
  await shoot(page, { path: shotPath('skills-sword-turn') });
  await resumeGame(page);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  console.log(`畫面裡 ${r.inView} 隻，飛劍來回刺了 ${r.hits} 下，刺擊音效播了 ${r.stabs} 次`);
  expect(r.inView).toBe(1);
  expect(r.hits).toBe(Math.ceil(ENEMIES.grunt.hp / SUPER_S.damage));
  // 同一隻來回刺，兩下之間只隔幾個 tick，還是每一下都要聽得到
  expect(r.stabs).toBe(r.hits);
  expect(r.right).toBe(true);
  expect(r.left).toBe(true);
});

test('飛劍轉向時的十字閃光：一邊放大一邊轉，放到最大時是正十字，之後淡出消失', async ({ page }) => {
  // 第 1 張的入口：畫面裡只有 1600 那隻小兵，飛劍會轉向好幾次。每幀記錄第一道閃光，放到最大時定格截圖。
  // 淡出只有 150 ms，機器忙時一幀就過了：每幀只往前走一個 tick，才一定取樣得到
  await game(page, 'oneTickPerFrame(true)');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watch(page, `
    const press = ${PRESS};
    if (!r.pressed) {
      r.pressed = true;
      r.frames = [];
      return press('s', 'KeyS', 83);
    }
    const f = s.flashes[0];
    if (r.gone || (!f && !r.frames.length)) return;
    // 第一道消失後，[0] 換成較晚出現的（還在放大，或比較不透明）：進度倒退就是第一道已經消失
    const p = f && (f.scale < 0.999 ? f.scale : 2 - f.alpha);
    if (!f || p < r.p) return void (r.gone = true);
    r.p = p;
    r.frames.push({ scale: f.scale, angle: f.angle, alpha: f.alpha });
    if (!r.shot && f.scale >= 0.999) {
      r.shot = true;
      return window.__game.pause();
    }
  `);
  await untilRec(page, 'r.shot');
  await until(page, 's.paused');
  await shoot(page, { path: shotPath('skills-sword-flash') });
  await resumeGame(page);
  await untilRec(page, 'r.gone');
  const { frames } = await rec(page);
  const grow = frames.filter((f: any) => f.scale < 0.999);
  const full = frames.filter((f: any) => f.scale >= 0.999);
  console.log(`第一道閃光 ${frames.length} 幀：放大 ${grow.length} 幀（角度 ${grow.map((f: any) => Math.round(f.angle)).join('、')}），放到最大之後 ${full.length} 幀`);
  // 剛出現時還很小，不會先閃一幀全尺寸
  expect(frames[0].scale).toBeLessThan(0.5);
  // 放大時角度小於 0，一路往 0 轉
  expect(grow.length).toBeGreaterThanOrEqual(1);
  for (const [i, f] of grow.entries()) {
    expect(f.angle).toBeLessThan(0);
    if (i > 0) expect(f.angle).toBeGreaterThanOrEqual(grow[i - 1].angle);
  }
  // 放到最大時是正十字，之後不再轉，只淡出
  expect(full.length).toBeGreaterThanOrEqual(2);
  for (const [i, f] of full.entries()) {
    expect(Math.abs(f.angle)).toBeLessThanOrEqual(0.5);
    if (i > 0) expect(f.alpha).toBeLessThanOrEqual(full[i - 1].alpha);
  }
  expect(full.at(-1).alpha).toBeLessThan(1);
});

test('XXX 打小兵：每招一聲揮劍音效；斬擊命中播斬擊的那一組音效、不播 hit；劍氣命中播暴風圈命中的那一組，相鄰兩次至少隔 5 tick', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await walkRightUntil(page, 's.enemies.some((e) => e.x - s.hero.x < 400)');
  await xxx(page, CLOSE_ENOUGH);
  await until(page, 's.wavesSpawned > 0 && s.waves.length === 0');
  const first = (await state(page)).sounds;
  const hits = soundTicks(first, 'slash_hit_');
  expect(hits.length).toBeGreaterThanOrEqual(1);
  expect(first.hit).toBeUndefined();
  expect(soundTicks(first, 'swing_')).toHaveLength(3);

  // 劍氣每 50 ms 接觸一次，比音效的間隔短：讓它穿過不會被擊退的重甲兵，接觸好幾次。
  // 主角站在重甲兵左邊 400 px 出 XXX，X2、X3 往前之後，劍氣生成在重甲兵身上
  await game(page, `enter(2, 1000, 0)`);
  await until(page, 's.map === 2');
  await pressOnce(page, '3', 's.hero.invincible');
  const heavyX = (await state(page)).enemies.find((e: any) => e.kind === 'heavy').x;
  await game(page, `placeHero(${heavyX - 400})`);
  await until(page, `s.hero.state === 'Idle' && Math.abs(s.hero.x - ${heavyX - 400}) < 1`);
  await xxx(page);
  await until(page, 's.wavesSpawned > 0 && s.waves.length === 0');
  const wave = soundTicks((await state(page)).sounds, 'd_storm_hit_');
  console.log(`斬擊命中 ${hits.length} 次；劍氣穿過重甲兵時命中音效在 tick ${wave.join('、')}`);
  expect(wave.length).toBeGreaterThanOrEqual(2);
  expect(wave.slice(1).every((t, i) => t - wave[i] >= 5)).toBe(true);
});
