import { expect, test, type Page } from '@playwright/test';
import { DASH, ENEMIES, SUPER_S } from '../src/data/tuning';
import { shotPath } from './env';
import hitboxes from '../src/data/hitboxes.json' with { type: 'json' };
import { CLOSE_ENOUGH, pressOnce, ready, rec, resumeGame, state, until, untilRec, walkRightUntil, watch, xxx } from './helpers';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 60_000 });

test.beforeEach(({ page }) => ready(page));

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

test('MP 不足時按 A：不發動，MP 沒有變少', async ({ page }) => {
  const before = await state(page);
  expect(before.hero.mp).toBeLessThan(300);
  await watch(page, `if (s.hero.move === 'a_slash') r.cast = true;`);
  await page.keyboard.press('a');
  await until(page, `s.tick > ${before.tick + 30}`);
  expect((await rec(page)).cast).toBeUndefined();
  expect((await state(page)).hero.mp).toBeGreaterThanOrEqual(before.hero.mp);
});

test('作弊鍵 1 補滿後按 A：cut-in 之後長條劍氣打中畫面上的多隻敵人', async ({ page }) => {
  // 第 1 張：主角（無敵）站在 1500，鏡頭跟過去後畫面裡有 1600、2400 兩隻小兵
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await game(page, 'placeHero(1500)');
  await until(page, 's.cameraX > 500');
  await pressOnce(page, '1', 's.hero.mp === 300');
  // cut-in 過半、長條劍氣出來 10 tick 各定格截一張；記下劍氣打中過幾隻
  await watch(page, `
    const press = ${PRESS};
    if (!r.pressed) {
      r.pressed = true;
      r.inView = s.enemies.filter((e) => e.x > s.cameraX && e.x < s.cameraX + 1920).length;
      return press('a', 'KeyA', 65);
    }
    if (!r.cutin && s.hero.cutin !== null && s.hero.cutin > 0.5) {
      r.cutin = true;
      return window.__game.pause();
    }
    if (s.beams.length) {
      r.beamEnemies = Math.max(r.beamEnemies ?? 0, s.beams[0].enemies);
      r.beamTick ??= s.tick;
      if (!r.beam && s.tick - r.beamTick >= 10) {
        r.beam = true;
        return window.__game.pause();
      }
    }
    if (r.beam && s.hero.move === null) r.done = true;
  `);
  await untilRec(page, 'r.cutin');
  await until(page, 's.paused');
  await page.screenshot({ path: shotPath('skills-a-cutin') });
  await resumeGame(page);
  await untilRec(page, 'r.beam');
  await until(page, 's.paused');
  await page.screenshot({ path: shotPath('skills-a-beam') });
  await resumeGame(page);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  console.log(`發動時畫面裡有 ${r.inView} 隻，長條劍氣打中 ${r.beamEnemies} 隻`);
  expect(r.inView).toBeGreaterThanOrEqual(2);
  expect(r.beamEnemies).toBeGreaterThanOrEqual(2);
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
  // 第 1 張：主角（無敵）站在 2250，鏡頭跟過去後畫面裡有 1600、2400 兩隻小兵，3300 那隻在畫面外。
  // 2400 那隻會追過來；1600 那隻在追擊範圍外不動，飛劍最後一下刺它，飛回超過 7 個 tick：一幀最多跑 6 個 tick，逐幀取樣一定看得到飛回
  const CATCH = SUPER_S.hands.ground.catch;
  await pressOnce(page, '3', 's.hero.invincible');
  await pressOnce(page, 'Backquote', '!s.devShown');
  await game(page, 'placeHero(2250)');
  await until(page, 's.cameraX > 1000');
  await pressOnce(page, '1', 's.hero.mp === 300');
  await watch(page, `
    const press = ${PRESS};
    if (!r.pressed) {
      r.pressed = true;
      r.inView = s.enemies.filter((e) => e.x > s.cameraX && e.x < s.cameraX + 1920).length;
      r.total = s.enemies.length;
      r.multiBefore = (s.sounds.multi_hit ?? []).length;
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
      r.done = { alive: s.enemies.filter((e) => e.hp > 0).length, stab: (s.sounds.stab ?? []).length, multi: (s.sounds.multi_hit ?? []).length };
    }
  `);
  await untilRec(page, 'r.shot');
  await until(page, 's.paused');
  await page.screenshot({ path: shotPath('skills-sword') });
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
  // 刺中播刺擊音效，不播多段命中的
  expect(r.done.stab).toBeGreaterThan(0);
  expect(r.done.multi).toBe(r.multiBefore);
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
  // 第 1 張的入口：畫面裡只有 1600 那隻小兵，HP 120、每刺一下 40，要刺 3 下。第 1 下穿過去、轉向閃十字光的那一幀定格截圖。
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
  await page.screenshot({ path: shotPath('skills-sword-turn') });
  await resumeGame(page);
  await untilRec(page, 'r.done');
  const r = await rec(page);
  console.log(`畫面裡 ${r.inView} 隻，飛劍來回刺了 ${r.hits} 下，刺擊音效播了 ${r.stabs} 次`);
  expect(r.inView).toBe(1);
  expect(r.hits).toBe(3);
  // 同一隻來回刺，兩下之間只隔幾個 tick，還是每一下都要聽得到
  expect(r.stabs).toBe(r.hits);
  expect(r.right).toBe(true);
  expect(r.left).toBe(true);
});

test('飛劍轉向時的十字閃光：一邊放大一邊轉，放到最大時是正十字，之後淡出消失', async ({ page }) => {
  // 第 1 張的入口：畫面裡只有 1600 那隻小兵，飛劍會轉向好幾次。每幀記錄第一道閃光，放到最大時定格截圖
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
  await page.screenshot({ path: shotPath('skills-sword-flash') });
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

test('XXX 打小兵：斬擊命中音效有播；劍氣的多段命中音效，相鄰兩次至少隔 5 tick', async ({ page }) => {
  await pressOnce(page, '3', 's.hero.invincible');
  await walkRightUntil(page, 's.enemies.some((e) => e.x - s.hero.x < 400)');
  await xxx(page, CLOSE_ENOUGH);
  await until(page, 's.wavesSpawned > 0 && s.waves.length === 0');
  const hits = (await state(page)).sounds.hit ?? [];
  expect(hits.length).toBeGreaterThanOrEqual(1);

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
  const multi: number[] = (await state(page)).sounds.multi_hit ?? [];
  console.log(`斬擊命中 ${hits.length} 次；劍氣穿過重甲兵時多段命中音效在 tick ${multi.join('、')}`);
  expect(multi.length).toBeGreaterThanOrEqual(2);
  expect(multi.slice(1).every((t, i) => t - multi[i] >= 5)).toBe(true);
});
