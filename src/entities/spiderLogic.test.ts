import { describe, expect, test } from 'vitest';
import { newAttack, strike } from '../combat/attack';
import { MOVE_HIT } from '../combat/moves';
import { stepProjectile, type Projectile } from '../combat/projectile';
import { overlaps, toWorld, type Box } from '../combat/hitbox';
import { slide, zoneBox } from '../combat/terrain';
import { caveCourse } from '../data/courseSim';
import hitboxes from '../data/hitboxes.json';
import { STAGES, type MapData, type Platform } from '../data/maps';
import type { SafeSpot } from '../data/mine';
import { ENEMIES, GRAVITY, TICK_HZ, ticks } from '../data/tuning';
import { contact, hurtEnemy, newEnemy, resetEnemy, tickEnemy } from './enemyLogic';
import { EnemyState } from './enemyState';
import { lookAround, webBall } from './spiderLogic';

const SPIDER = ENEMIES.mine_spider;
const { body } = hitboxes.enemies.mine_spider;
interface Cave {
  solids: Box[];
  platforms: Platform[];
  crystals: Box[];
  safe: SafeSpot[];
}
const cave = (o: Partial<Cave>): Cave => ({ solids: [], platforms: [], crystals: [], safe: [], ...o });

/** 一隻站在 (x, y) 的蜘蛛：決策、重力、碰岩石都照遊戲的順序 */
class Foe {
  readonly logic;
  vy = 0;
  /** 上一次踩著的高度：剛好停在咬到半空時也比得出站在哪一層 */
  ground: number;
  /** 走過、跳過的最左與最右 */
  min: number;
  max: number;
  log: string[] = [];
  /** 准不准出招 */
  attacks = true;
  /** 吐出來的網 */
  webs: Projectile[] = [];
  constructor(public x: number, public y: number, private readonly at: Cave) {
    this.logic = newEnemy('mine_spider', x, 30);
    this.logic.floor = y;
    this.min = this.max = x;
    this.ground = y;
  }
  get body() {
    return toWorld(body, this.x, this.y, 1);
  }
  run(n: number, hero: { x: number; y: number; caught?: boolean }) {
    for (let i = 0; i < n; i++) {
      Object.assign(this.logic, { x: this.x, y: this.y });
      lookAround(this.logic, this, { y: hero.y, caught: !!hero.caught }, this.at);
      const was = this.logic.state;
      const out = tickEnemy(this.logic, hero.x, this.attacks);
      if (this.logic.state === EnemyState.Attack && was !== EnemyState.Attack) this.log.push(this.logic.move!.i ? '網' : '咬');
      if (out.shoot) this.webs.push(webBall(this.logic, hero));
      if (out.vy !== undefined) this.vy = out.vy;
      this.vy += GRAVITY / TICK_HZ;
      const m = slide(this.body, out.vx / TICK_HZ, this.vy / TICK_HZ, this.at.solids, this.at.platforms);
      this.x += m.dx;
      this.y += m.dy;
      if (m.down || m.up) this.vy = 0;
      this.logic.floor = m.down ? this.y : Infinity;
      if (m.down) this.ground = this.y;
      this.min = Math.min(this.min, this.x);
      this.max = Math.max(this.max, this.x);
    }
    return this;
  }
  touches = (boxes: Box[]) => boxes.some((b) => overlaps(b, this.body));
}

/** 一塊寬 2000 的岩地，y 1000 */
const GROUND = cave({ solids: [zoneBox([0, 1000, 2000, 1200])] });

describe('礦坑蜘蛛', () => {
  test('HP 120：三段普攻各中一次就倒', () => {
    const e = newEnemy('mine_spider', 1000, 30);
    strike(newAttack(MOVE_HIT.x1!.spec), e, 0);
    strike(newAttack(MOVE_HIT.x2!.spec), e, 20);
    expect(e.hp).toBeGreaterThan(0);
    strike(newAttack(MOVE_HIT.x3!.spec), e, 40);
    expect(e.hp).toBe(0);
  });

  test('水平 700、上下 400 以內才看得到主角，看到了每秒走 160 px 靠近', () => {
    const seen = (hero: { x: number; y: number }) => Object.assign(new Foe(1000, 1000, GROUND), { attacks: false }).run(60, hero).x;
    expect(seen({ x: 1701, y: 1000 })).toBe(1000);
    expect(seen({ x: 1500, y: 599 })).toBe(1000);
    expect(seen({ x: 1690, y: 1000 })).toBeCloseTo(1160, 0);
    expect(seen({ x: 310, y: 1000 })).toBeCloseTo(840, 0);
  });

  test('200 px：預備 400 ms，往前跳 260 px、高 80 咬人扣 70，收招 500 ms，每 2 秒一次', () => {
    const f = new Foe(1000, 1000, GROUND);
    const hero = { x: 1200, y: 1000 };
    f.run(1, hero);
    expect(f.log).toEqual(['咬']);
    f.run(ticks(SPIDER.bite.windupMs) - 1, hero);
    expect([f.x, f.y]).toEqual([1000, 1000]);
    let top = f.y;
    let hits = 0;
    while (f.logic.move?.phase !== 'recovery') {
      f.run(1, hero);
      top = Math.min(top, f.y);
      if (f.logic.move?.phase === 'active') expect([contact(f.logic)?.damage, ++hits > 0]).toEqual([70, true]);
    }
    expect(f.x).toBeCloseTo(1260, -1);
    expect(1000 - top).toBeGreaterThan(75);
    expect(1000 - top).toBeLessThan(85);
    // 收招中碰到只是一般的碰撞傷害
    expect(contact(f.logic)?.attack).toBe(false);
    f.run(ticks(SPIDER.bite.recoverMs) + 1, hero);
    expect(f.logic.state).not.toBe(EnemyState.Attack);
    expect(new Foe(1000, 1000, GROUND).run(ticks(4100), hero).log).toHaveLength(3);
  });

  test('500 px：預備 500 ms 吐一顆網，收招 400 ms，每 3 秒一次，走近到 300 px 內就改成咬', () => {
    const hero = { x: 1500, y: 1000 };
    const f = new Foe(1000, 1000, GROUND).run(ticks(SPIDER.spit.windupMs), hero);
    expect([f.log, f.webs.length]).toEqual([['網'], 0]);
    f.run(1, hero);
    expect([f.x, f.webs.length]).toEqual([1000, 1]);
    f.run(ticks(SPIDER.spit.recoverMs) + 1, hero);
    expect(f.logic.state).not.toBe(EnemyState.Attack);
    const g = new Foe(1000, 1000, GROUND);
    for (let i = 0; i < ticks(6100); i++) g.run(1, { x: g.x + 500, y: 1000 });
    expect(g.log).toEqual(['網', '網', '網']);
    expect(f.run(ticks(4000), hero).log.slice(1)).toEqual(['咬', '咬']);
  });

  test('網飛 900 ms，落在出手那一刻主角的腳底；主角站得高也丟得到', () => {
    for (const hero of [{ x: 1500, y: 1000 }, { x: 600, y: 1000 }, { x: 1550, y: 620 }, { x: 1550, y: 1390 }]) {
      const f = new Foe(1000, 1000, GROUND).run(ticks(SPIDER.spit.windupMs) + 1, hero);
      const [w] = f.webs;
      const { bullet } = hitboxes.enemies.mine_spider;
      let top = Infinity;
      for (let i = 0; i < ticks(900); i++) {
        stepProjectile(w, bullet, { left: -Infinity, right: Infinity }, toWorld(body, -5000, 0, 1), []);
        top = Math.min(top, w.y);
      }
      expect(w.x).toBeCloseTo(hero.x);
      expect(w.y + bullet.y + bullet.h).toBeCloseTo(hero.y);
      expect(top).toBeLessThan(hero.y - 60);
    }
  });

  test('主角被纏住：在 500 px 不噴網，用 260 px/s 趕過來咬', () => {
    const f = new Foe(1000, 1000, GROUND).run(30, { x: 1500, y: 1000, caught: true });
    expect(f.x - 1000).toBeCloseTo(SPIDER.rushSpeed / 2, 0);
    f.run(60, { x: 1500, y: 1000, caught: true });
    expect(f.log).toEqual(['咬']);
  });

  test('蜘蛛自己被纏住：不再噴網，走路與跳咬剩 40%，但還是會咬', () => {
    const f = new Foe(1000, 1000, GROUND);
    f.logic.webbed = true;
    f.run(60, { x: 1690, y: 1000 });
    expect(f.x - 1000).toBeCloseTo(SPIDER.speed * 0.4, 0);
    expect(f.log).toEqual([]);
    const g = new Foe(1000, 1000, GROUND);
    g.logic.webbed = true;
    let top = g.y;
    for (let i = 0; i < 80; i++) top = Math.min(top, g.run(1, { x: 1200, y: 1000 }).y);
    expect(g.log).toEqual(['咬']);
    // 跳得低，飛行的 tick 數取整的誤差比較大
    expect(Math.abs(g.max - 1000 - SPIDER.bite.px * 0.4)).toBeLessThan(10);
    expect(1000 - top).toBeCloseTo(SPIDER.bite.height * 0.4, -1);
    resetEnemy(g.logic, { x: 1000, facing: -1 });
    expect(g.logic.webbed).toBe(true);
  });

  test('主角被纏住才會自己跳下平台：只往下，不跳進晶刺，不下到比主角低的地方', () => {
    const platforms = [{ x: 800, top: 1000, w: 480 }];
    const floor = zoneBox([0, 1400, 3000, 1500]);
    const at = cave({ solids: [floor], platforms });
    const ends = (c: Cave, hero: { x: number; y: number; caught?: boolean }) => new Foe(1000, 1000, c).run(300, hero).ground;
    expect(ends(at, { x: 1500, y: 1400 })).toBe(1000);
    expect(ends(at, { x: 1500, y: 1400, caught: true })).toBe(1400);
    expect(ends(at, { x: 1500, y: 800, caught: true })).toBe(1000);
    expect(ends(at, { x: 1500, y: 1200, caught: true })).toBe(1000);
    // 主角那一側的底下是晶刺：改從另一側下去；兩側都是就不下去
    const right = zoneBox([1280, 1340, 1700, 1400]);
    const left = zoneBox([400, 1340, 800, 1400]);
    const f = new Foe(1000, 1000, { ...at, crystals: [right] });
    for (let i = 0; i < 300; i++) expect(f.run(1, { x: 1240, y: 1400, caught: true }).touches([right])).toBe(false);
    expect([f.ground, f.min < 800]).toEqual([1400, true]);
    expect(ends({ ...at, crystals: [left, right] }, { x: 1240, y: 1400, caught: true })).toBe(1000);
  });

  test('走到邊緣就停，咬也不會跳出去；被擊退會掉下去，之後在新的地面活動', () => {
    const at = cave({ solids: [zoneBox([0, 1400, 3000, 1500])], platforms: [{ x: 800, top: 1000, w: 480 }] });
    const f = new Foe(1000, 1000, at).run(ticks(5000), { x: 1500, y: 1000 });
    expect(f.ground).toBe(1000);
    expect(f.log.length).toBeGreaterThan(1);
    expect(f.max).toBeLessThanOrEqual(1280 - (body.x + body.w) + 0.01);
    for (let i = 0; i < 4 && f.ground === 1000; i++) {
      hurtEnemy(f.logic, 1);
      f.run(20, { x: 1500, y: 1000 });
    }
    f.run(60, { x: 1500, y: 1400 });
    expect(f.ground).toBe(1400);
    expect(f.run(120, { x: 2200, y: 1400 }).x).toBeGreaterThan(1500);
  });

  test('晶刺擋在路上：走路、咬都不會碰到', () => {
    const spikes = zoneBox([1300, 940, 1500, 1000]);
    const f = new Foe(1000, 1000, cave({ ...GROUND, crystals: [spikes] }));
    for (let i = 0; i < 600; i++) {
      f.run(1, { x: 1560, y: 1000 });
      expect(f.touches([spikes])).toBe(false);
    }
    expect(f.x).toBeGreaterThan(1200);
  });
});

describe('蠱毒礦山第二張', () => {
  const map = STAGES['mine-1'].maps[1] as MapData;
  const at: Cave = { ...caveCourse(map), safe: map.cave!.safe };

  test('主角被纏住：上面的兩隻都會跳過空隙追下來，追到安全位置上，不碰晶刺', () => {
    const chase = (f: Foe, hero: { x: number; y: number }) => {
      for (let i = 0; i < 480; i++) expect(f.run(1, { ...hero, caught: true }).touches(at.crystals)).toBe(false);
      expect(f.ground).toBe(hero.y);
    };
    const [first, second] = map.enemies.map((e) => new Foe(e.x, e.y!, at));
    const safe = { x: 1750, y: 2440 };
    chase(second, safe);
    // 第一隻離那裡太遠，看不到：主角在中間那層被纏住才會一路追下來
    chase(first, { x: 2060, y: 2120 });
    chase(first, safe);
    // 沒被纏住就待在原本的岩台上
    expect(new Foe(2400, 2120, at).run(480, safe).ground).toBe(2120);
  });
});

describe('蠱毒礦山第三張', () => {
  const map = STAGES['mine-1'].maps[2] as MapData;
  const at: Cave = { ...caveCourse(map), safe: map.cave!.safe };
  const corner = map.cave!.safe.find((s) => s.noFoes)!;
  const inCorner = (f: Foe) => f.body.left < corner.x2 - 0.01 && f.y === corner.y;

  test('追著站在左下角的主角 10 秒，身體都不進去；被打進去會自己走出來', () => {
    const f = new Foe(3900, 2040, at);
    for (let i = 0; i < 600; i++) expect(inCorner(f.run(1, { x: 3240, y: 2040 }))).toBe(false);
    expect(f.x).toBeLessThan(3500);
    const pushed = new Foe(3250, 2040, at);
    expect(inCorner(pushed)).toBe(true);
    expect(inCorner(pushed.run(180, { x: 3180, y: 2040 }))).toBe(false);
  });

  test('其他安全位置進得去', () => {
    const open = map.cave!.safe.at(-1)!;
    expect(new Foe(5450, open.y, at).run(300, { x: 5340, y: open.y }).x).toBeLessThan(5450);
  });

  test('在柱子的平台上冒出來的，會自己下到地面，不會掉進旁邊的晶刺坑', () => {
    for (const x of [4705, 4800, 4895]) {
      const f = new Foe(x, 1640, at);
      f.logic.descend = true;
      for (let i = 0; i < 600; i++) expect(f.run(1, { x: 5450, y: 2040 }).touches(at.crystals)).toBe(false);
      expect(f.y).toBe(2040);
      expect(f.logic.descend).toBe(false);
    }
  });

  test('原本就在平台上的不會自己下來', () => {
    expect(new Foe(4440, 1840, at).run(600, { x: 3900, y: 2040 }).ground).toBe(1840);
  });
});
