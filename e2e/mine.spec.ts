import { expect, test, type Page } from '@playwright/test';
import { shotPath } from './env';
import { MINE_1 } from '../src/data/mine';
import { ready, rec, resumeGame, shoot, shootFailure, state, until, untilRec, watch, xxx } from './helpers';
import { HERO, WEB } from '../src/data/tuning';

// CI 的瀏覽器用軟體算繪，幀率低，整支測試給寬一點的時間
test.describe.configure({ timeout: 120_000 });
test.afterEach(shootFailure);

const game = (page: Page, call: string) => page.evaluate(`window.__game.${call}`);
/** 把主角放到 (x, y)，站好。等物理跑過幾步，才知道腳下踩的是什麼 */
async function stand(page: Page, x: number, y: number) {
  await game(page, `placeHero(${x}, ${y})`);
  const { tick } = await state(page);
  await until(page, `s.tick > ${tick + 2} && s.hero.x === ${x} && Math.abs(s.hero.y - ${y}) < 0.1 && s.hero.state === 'Idle'`);
}
const MAP_1 = '?stage=mine-1';
/** 進礦山的第 n 張，場上沒有敵人：只看地形與機關 */
async function empty(page: Page, n = 1) {
  await ready(page, `${MAP_1}&map=${n}`);
  await game(page, 'clearEnemies()');
}

test('礦山：從入口開始，牆、地面、天花板都擋得住，鏡頭上下也跟著走', async ({ page }) => {
  await empty(page);
  await until(page, "s.hero.state === 'Idle' && s.hero.x === 240 && Math.abs(s.hero.y - 1080) < 0.1");
  // 左端的牆
  await page.keyboard.down('ArrowLeft');
  await until(page, 's.hero.x < 31 && s.hero.vx === 0');
  await page.keyboard.up('ArrowLeft');
  await stand(page, 700, 1080);
  await shoot(page, { path: shotPath('mine-1-top') });
  const top = (await state(page)).camera.view;
  expect(top.top).toBeGreaterThanOrEqual(0);
  // 走出台階，掉到下一個洞室
  await stand(page, 1600, 1080);
  await page.keyboard.down('ArrowRight');
  await until(page, "s.hero.y > 1900 && s.hero.state === 'Walk'");
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle'");
  expect((await state(page)).hero.y).toBeCloseTo(1920, 1);
  await until(page, 's.camera.view.top > 1300');
  await shoot(page, { path: shotPath('mine-1-middle') });
  // 坑邊看得到坑底
  await stand(page, 2600, 1920);
  await until(page, 's.camera.view.bottom >= 2160');
  // 最下面：鏡頭不會照到地圖外
  await stand(page, 4600, 2640);
  await until(page, 's.camera.view.bottom === 2820 && s.camera.view.right === 4800');
  await shoot(page, { path: shotPath('mine-1-bottom') });
});

test('144 Hz 的螢幕，在礦山邊跑邊跳：鏡頭只在遊戲有走步的那幾幀動，主角在畫面上不會來回抖', async ({ page }) => {
  // 換掉網頁的時鐘，每幀剛好過 1/144 秒：測試的電腦快慢都一樣
  await page.addInitScript((step) => {
    const raf = window.requestAnimationFrame.bind(window);
    let now = performance.now();
    let last = -1;
    const day = Date.now() - now;
    window.requestAnimationFrame = (cb) => raf((t) => {
      if (t !== last) [last, now] = [t, now + step];
      cb(now);
    });
    performance.now = () => now;
    Date.now = () => Math.round(day + now);
  }, 1000 / 144);
  await empty(page, 2);
  await until(page, "s.hero.state === 'Idle'");
  // 連按兩下 → 跑起來，0.6 秒時跳
  await watch(page, `
    const key = (type, key, code, keyCode) => window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode }));
    r.n = (r.n ?? -1) + 1;
    if (r.n === 7 || r.n === 22) key('keydown', 'ArrowRight', 'ArrowRight', 39);
    if (r.n === 14) key('keyup', 'ArrowRight', 'ArrowRight', 39);
    if (r.n === 86) key('keydown', 'z', 'KeyZ', 90);
    const { left, top } = s.camera.view;
    if (r.n) {
      const x = Math.abs(left - r.left), y = Math.abs(top - r.top);
      if (s.tick === r.tick) { r.idle = (r.idle ?? 0) + 1; r.still = Math.max(r.still ?? 0, x, y); }
      else { r.x = (r.x ?? 0) + x; r.y = (r.y ?? 0) + y; }
    }
    Object.assign(r, { tick: s.tick, left, top });
  `);
  await untilRec(page, 'r.n > 259');
  const { idle, still, x, y } = await rec(page);
  console.log(`沒走步的 ${idle} 幀裡鏡頭最多動 ${still.toFixed(2)} px；有走步的左右共動 ${Math.round(x)}、上下 ${Math.round(y)} px`);
  expect(idle).toBeGreaterThan(100);
  expect(still).toBeLessThan(0.01);
  expect(x).toBeGreaterThan(300);
  expect(y).toBeGreaterThan(50);
});

test('礦山：↓＋Z 只穿得過單向平台，穿不過岩石', async ({ page }) => {
  await empty(page);
  await stand(page, 2400, 1640);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.press('z');
  await until(page, "s.hero.state === 'Idle' && Math.abs(s.hero.y - 1920) < 0.1");
  // 踩著岩石按：照一般的跳，落回原地
  await page.keyboard.press('z');
  await until(page, 's.hero.y < 1850');
  await page.keyboard.up('ArrowDown');
  await until(page, "s.hero.state === 'Idle'");
  expect((await state(page)).hero.y).toBeCloseTo(1920, 1);
});

test('礦山：貼著岩壁出招，主角、劍氣、暴風圈都不會進到岩石裡', async ({ page }) => {
  await empty(page);
  // 第二個洞室的左邊是岩壁（x 1680）
  await stand(page, 1900, 1920);
  await page.keyboard.press('1');
  await page.keyboard.down('ArrowLeft');
  await until(page, 's.hero.facing === -1');
  await page.keyboard.up('ArrowLeft');
  await watch(page, `
    r.left = Math.min(r.left ?? 9999, s.hero.x);
    for (const w of s.waves) r.wave = Math.min(r.wave ?? 9999, w.x);
    for (const t of s.storms) r.storm = Math.min(r.storm ?? 9999, t.x);
    if (s.hero.move) (r.moves ??= {})[s.hero.move] = true;
  `);
  await page.keyboard.press('c');
  await untilRec(page, 'r.moves?.c_dash');
  await until(page, "s.hero.state === 'Idle'");
  expect((await rec(page)).left).toBeCloseTo(1710, 0);
  await xxx(page);
  await until(page, "s.hero.state === 'Idle' && s.waves.length === 0");
  await page.keyboard.press('1');
  await page.keyboard.press('d');
  await untilRec(page, 'r.storm');
  await until(page, 's.storms.length === 0');
  const r = await rec(page);
  expect(r.left).toBeGreaterThan(1709);
  expect(r.storm).toBeGreaterThanOrEqual(1680);
  expect(r.wave ?? 1680).toBeGreaterThanOrEqual(1640);
});

test('礦山：掉到晶刺上扣 100、回到最後走過的安全位置；HP 用完就是一般的死亡', async ({ page }) => {
  await empty(page);
  await stand(page, 850, 1080);
  // 自己走進坑裡
  await watch(page, 'if (s.returning !== null) { r.t = Math.max(r.t ?? 0, s.returning); if (s.returning === 6) r.deep = s.hero.y; }');
  await page.keyboard.down('ArrowRight');
  await until(page, 's.returning > 6');
  await page.keyboard.up('ArrowRight');
  await shoot(page, { path: shotPath('mine-crystal-dark') });
  await until(page, 's.hero.hp === 900 && s.returning === null');
  const back = await state(page);
  expect(back.hero).toMatchObject({ y: 1080, state: 'Idle' });
  expect(back.hero.x).toBeGreaterThan(849);
  expect(back.hero.x).toBeLessThan(901);
  await shoot(page, { path: shotPath('mine-crystal-back') });
  // 走過第二個安全位置之後，回到第二個
  await stand(page, 2040, 1360);
  await game(page, 'placeHero(2820, 2100)');
  await until(page, 's.hero.hp === 800 && s.returning === null');
  expect((await state(page)).hero).toMatchObject({ x: 2040, y: 1360 });
  await game(page, 'setHp(100)');
  await game(page, 'placeHero(2820, 2100)');
  await until(page, 's.gameOver !== null');
  expect((await state(page)).hero.hp).toBe(0);
});

test('礦山：毒煙預告時不傷人，噴的時候碰到扣 60；必殺技的靜止中停在原本的進度', async ({ page }) => {
  await empty(page);
  await game(page, 'setCaveT(130)');
  await stand(page, 4020, 2640);
  await shoot(page, { path: shotPath('mine-vent-rest') });
  await game(page, 'setCaveT(0)');
  // 第一次扣血的那一刻：機器慢的時候，等到了再讀狀態已經過頭
  await watch(page, 'if (s.hero.hp < 1000 && r.hp === undefined) { r.hp = s.hero.hp; r.t = s.caveT; }');
  await until(page, 's.caveT > 20');
  await shoot(page, { path: shotPath('mine-vent-warn') });
  await untilRec(page, 'r.hp');
  const hit = await rec(page);
  expect(hit.hp).toBe(940);
  expect(hit.t).toBeGreaterThanOrEqual(36);
  await until(page, 's.caveT > 60');
  await shoot(page, { path: shotPath('mine-vent-blow') });
  await until(page, "s.hero.state === 'Idle'");
  // A 施放中：敵人與機關一起停住
  await page.keyboard.press('1');
  await page.keyboard.press('a');
  await watch(page, 'if (s.frozen) { r.from ??= s.caveT; r.to = s.caveT; r.n = (r.n ?? 0) + 1; } else if (r.n) r.after = s.caveT;');
  await untilRec(page, 'r.after > r.to + 5');
  const r = await rec(page);
  expect(r.n).toBeGreaterThan(5);
  expect(r.to).toBe(r.from);
});

test('礦山：搭兩座移動平台過第 3 張，轉彎與往下走的時候都踩得住，也跳得起來', async ({ page }) => {
  await empty(page, 3);
  await until(page, "s.map === 2 && s.hero.state === 'Idle'");
  await game(page, 'setCaveT(0)');
  await game(page, 'placeHero(1200, 1080)');
  await watch(page, "if (s.hero.state === 'Air') r.air = (r.air ?? 0) + 1; r.hp = s.hero.hp;");
  await until(page, 's.movers[0].x === 1920 && s.hero.x === 2040');
  // 平台停在對面：走上岩台
  await page.keyboard.down('ArrowRight');
  await until(page, 's.hero.x > 2400');
  await page.keyboard.up('ArrowRight');
  await until(page, "s.hero.state === 'Idle' && Math.abs(s.hero.y - 1200) < 0.1");
  // 第二座：先往右、再往下
  await game(page, 'setCaveT(0)');
  await game(page, 'placeHero(2880, 1200)');
  await until(page, 's.movers[1].x === 3360 && s.movers[1].top > 1230');
  await shoot(page, { path: shotPath('mine-mover-turn') });
  await watch(page, "if (s.hero.state === 'Air') r.air = (r.air ?? 0) + 1; r.gap = Math.max(r.gap ?? 0, Math.abs(s.hero.y - s.movers[1].top));");
  await until(page, 's.movers[1].top > 1500');
  const riding = await rec(page);
  expect(riding.air).toBeUndefined();
  expect(riding.gap).toBeLessThan(0.1);
  // 往下走的途中起跳，落回平台上
  await page.keyboard.press('z');
  await until(page, 's.hero.y < s.movers[1].top - 100');
  await until(page, "s.hero.state === 'Idle' && Math.abs(s.hero.y - s.movers[1].top) < 0.1");
  // 揮劍也不會掉下去
  await page.keyboard.press('x');
  await until(page, "s.hero.state === 'Attack'");
  await until(page, "s.hero.state === 'Idle'");
  const s = await state(page);
  expect(s.hero.y).toBeCloseTo(s.movers[1].top, 1);
  // ↓＋Z 穿得過正在動的平台
  await page.keyboard.down('ArrowDown');
  await page.keyboard.press('z');
  await until(page, "s.hero.state === 'Idle' && Math.abs(s.hero.y - 2040) < 0.1");
  await page.keyboard.up('ArrowDown');
  await shoot(page, { path: shotPath('mine-3-corner') });
});

test('礦山：蜘蛛會走過來跳咬，打倒會倒下；被推到晶刺上就倒', async ({ page }) => {
  await ready(page, MAP_1);
  await game(page, 'setCaveT(0)');
  await stand(page, 1000 - 60, 1080);
  // 走路 → 預備 → 跳咬，各定格拍一張。不定格的話，電腦慢時拍一張就過了兩三秒，牠咬兩下就把主角撞下平台，之後不再跳
  await game(page, 'placeEnemy(0, 1640, 1080)');
  await watch(page, `
    if (s.hero.hp < 1000) r.hp ??= s.hero.hp;
    const e = s.enemies.find((x) => x.id === 1);
    const at = e?.frame.includes('death_01') ? 'death' : e?.frame.includes('attack_01') ? 'windup' : e?.state === 'Attack' && e.y < 1040 ? 'bite' : e?.state === 'Walk' ? 'walk' : null;
    if (at && !(r.stops ??= []).includes(at)) { r.stops.push(at); window.__game.pause(); }
  `);
  for (const at of ['walk', 'windup', 'bite']) {
    await untilRec(page, `r.stops?.at(-1) === '${at}'`);
    await shoot(page, { path: shotPath(`mine-spider-${at}`) });
    await resumeGame(page);
    if (at !== 'walk') continue;
    await game(page, 'placeEnemy(0, 1300, 1080)');
    await stand(page, 1500, 1080);
  }
  await untilRec(page, 'r.hp');
  expect((await rec(page)).hp).toBe(930);
  await until(page, "s.hero.state === 'Idle'");
  // 倒下：一格很短，一幀只跑一個 tick 才一定看得到
  await game(page, 'oneTickPerFrame(true)');
  await game(page, 'hitEnemies(1)');
  await stand(page, 700, 1080);
  await game(page, 'placeEnemy(0, 1080, 1100)');
  await untilRec(page, "r.stops.at(-1) === 'death'");
  await shoot(page, { path: shotPath('mine-spider-death') });
  await resumeGame(page);
  await until(page, "!s.enemies.some((e) => e.id === 1)");
});

test('礦山：異空柱在平台上生出紅黑色的蜘蛛，牠會自己下到地面，不會掉進晶刺坑', async ({ page }) => {
  await ready(page, `${MAP_1}&map=3`);
  await game(page, 'enemyAttacks(true)');
  await stand(page, 5420, 2040);
  await page.keyboard.press('3');
  await until(page, 's.enemies.some((e) => e.mimic)', 20_000);
  await until(page, "s.enemies.some((e) => e.mimic && e.state === 'Walk')");
  await game(page, 'placeHero(4800, 1840)');
  await shoot(page, { path: shotPath('mine-spider-void') });
  await stand(page, 5420, 2040);
  await until(page, 's.enemies.some((e) => e.mimic && Math.abs(e.y - 2040) < 0.1)', 20_000);
  // 主角掉進晶刺：牠回到冒出來的那個平台上
  await game(page, 'placeHero(5100, 2160)');
  await until(page, 's.returning !== null');
  await until(page, 's.enemies.some((e) => e.mimic && Math.abs(e.y - 1640) < 0.1)');
});

test('礦山：隔一段距離的蜘蛛會吐黏網，打中就纏住變慢，揮三段解除', async ({ page }) => {
  await ready(page, MAP_1);
  // 預備 → 網飛過來 → 纏住，各定格拍一張。不定格的話，電腦慢時拍完網早就打中了，蜘蛛改成追過來咬、不再吐
  await watch(page, `
    const at = s.hero.web.on ? 'on' : s.bullets[0]?.x < 1250 ? 'fly' : s.enemies[0].frame.includes('spit_01') ? 'windup' : null;
    if (!at || (r.stops ??= []).includes(at)) return;
    r.stops.push(at);
    if (at === 'on') window.__game.enemyAttacks(false);
    window.__game.pause();
  `);
  await stand(page, 940, 1080);
  for (const at of ['windup', 'fly', 'on']) {
    await untilRec(page, `r.stops?.at(-1) === '${at}'`);
    const { hero } = await state(page);
    expect([hero.hp, hero.state]).toEqual([1000, 'Idle']);
    await shoot(page, { path: shotPath(`mine-web-${at}`) });
    await resumeGame(page);
  }
  await page.keyboard.down('ArrowLeft');
  await until(page, `Math.abs(s.hero.vx + ${HERO.walkSpeed * WEB.slow}) < 0.1`);
  await page.keyboard.up('ArrowLeft');
  await stand(page, 700, 1080);
  for (const cuts of [1, 2]) {
    await page.keyboard.press('x');
    await until(page, `s.hero.web.cuts === ${cuts}`);
    if (cuts === 2) await shoot(page, { path: shotPath('mine-web-cut') });
    await until(page, "s.hero.state === 'Idle'");
  }
  await page.keyboard.press('x');
  await until(page, '!s.hero.web.on');
  await shoot(page, { path: shotPath('mine-web-torn') });
});

test('礦山：旋風刀把黏網彈回去，蜘蛛被纏住、不扣血，送回安全位置之後網還在', async ({ page }) => {
  await ready(page, MAP_1);
  await stand(page, 860, 1080);
  await page.keyboard.press('1');
  // 網快飛到面前時放旋風刀
  await until(page, 's.bullets.length === 1 && s.bullets[0].x < 1080');
  await page.keyboard.press('d');
  await until(page, 's.bullets[0].reflected');
  await until(page, 's.enemies[0].webbed');
  expect((await state(page)).enemies[0].hp).toBe(120);
  // 送回安全位置之後，牠身上的網還在
  await game(page, 'placeHero(1100, 1240)');
  await until(page, 's.returning !== null');
  await until(page, 's.returning === null');
  const back = (await state(page)).enemies[0];
  expect(back.webbed).toBe(true);
  expect(back.x).toBeGreaterThan(1450);
  await shoot(page, { path: shotPath('mine-web-back') });
});

test('礦山：主角在下一層被纏住，上面的蜘蛛會跳過空隙追下來', async ({ page }) => {
  await ready(page, `${MAP_1}&map=2`);
  await stand(page, 1700, 2440);
  await game(page, 'webHero()');
  await until(page, 's.enemies[1].y > 2140 && s.enemies[1].x < 2000');
  await shoot(page, { path: shotPath('mine-web-chase') });
  await until(page, 'Math.abs(s.enemies[1].y - 2440) < 0.1');
});

test('礦坑門：還有敵人是紅燈，按 ↑ 顯示還剩幾隻；清光變綠燈，按 ↑ 換到下一張，HP、MP 帶過去', async ({ page }) => {
  await ready(page, MAP_1);
  const { door } = MINE_1[0].cave!;
  await stand(page, door.x, door.y);
  await until(page, 's.doorHint === null');
  await page.keyboard.press('ArrowUp');
  await until(page, "s.doorHint === '還剩 4 隻'");
  await shoot(page, { path: shotPath('mine-door-closed') });
  await until(page, 's.doorHint === null');
  expect((await state(page)).map).toBe(0);
  await page.keyboard.press('1');
  await page.keyboard.press('4');
  await until(page, "s.doorOpen && s.doorHint === '↑' && s.enemies.length === 0");
  await shoot(page, { path: shotPath('mine-door-open') });
  const { hp, mp } = (await state(page)).hero;
  await page.keyboard.press('ArrowUp');
  await until(page, 's.map === 1');
  expect((await state(page)).hero).toMatchObject({ hp, mp });
});
