import { describe, expect, test } from 'vitest';
import { overlaps, toWorld } from '../combat/hitbox';
import { caveCourse, Sim } from '../data/courseSim';
import hitboxes from '../data/hitboxes.json';
import { PLATFORM_THICKNESS, STAGES } from '../data/maps';
import { ENEMIES, ENEMY, GRAVITY, HERO, TICK_HZ, ticks } from '../data/tuning';
import { FRONT, kneeAt, LEGS, standing } from './abyssLegs';
import { layout } from './abyssLayout';
import { abyssHarm, abyssHurt, abyssSpan, bodyPoint, headOf, placeAbyss, roarOf, walkIn, watchArena } from './abyssLogic';
import { hurtEnemy, newEnemy, tickEnemy } from './enemyLogic';
import { EnemyState } from './enemyState';

const ABYSS = ENEMIES.abyss_spider;
const [WIDTH, GROUND] = [2880, 1980];
/** 巨蛛的巢穴，與裡面最高的平台 */
const NEST = STAGES['mine-1'].maps.at(-1)!;
const TOP = Math.min(...NEST.platforms.map((p) => p.top));

/** 場地上的巨蛛與站在 hero 的主角：決策、重力都照遊戲的順序 */
class Fight {
  readonly logic;
  vy = 0;
  hits: { damage: number; attack: boolean }[] = [];
  phases: string[] = [];
  sounds: string[] = [];
  drops: number[] = [];
  shakes = 0;
  dust: string[] = [];
  alone = true;
  attacks = true;
  /** 主角被打中之後的無敵還剩幾個 tick */
  private safe = 0;
  constructor(public x: number, public hero = { x: 0, y: GROUND }, facing: 1 | -1 = 1) {
    this.logic = newEnemy('abyss_spider', x, ticks(ABYSS.deathMs));
    Object.assign(this.logic, { x, y: GROUND, floor: GROUND, facing });
    placeAbyss(this.logic.abyss!, x, GROUND, facing);
  }
  get a() {
    return this.logic.abyss!;
  }
  world = (boxes: ReturnType<typeof abyssHurt>) => boxes.map((b) => toWorld(b, this.logic.x, this.logic.y, this.logic.facing));
  get heroBox() {
    return toWorld(hitboxes.hurtbox, this.hero.x, this.hero.y, 1);
  }
  /** 主角在地上朝 dir 出招砍不砍得到 */
  slash = (x: number, dir: number) => this.world(abyssHurt(this.logic)).some((b) => overlaps(toWorld(hitboxes.attacks.x_slash, x, GROUND, dir), b));
  run(n: number, each?: () => void) {
    for (let i = 0; i < n; i++) {
      watchArena(this.a, { width: WIDTH, heroY: this.hero.y, alone: this.alone, asleep: false });
      const was = this.a.phase;
      const out = tickEnemy(this.logic, this.hero.x, this.attacks);
      if (this.a.phase !== was) this.phases.push(this.a.phase);
      if (out.drop) this.drops.push(this.hero.x);
      if (out.wall) this.shakes++;
      if (out.dust) this.dust.push(`${this.a.phase} ${this.a.t} ${out.dust.x} ${out.dust.y} ${out.dust.width}`);
      if (out.sfx) this.sounds.push(out.sfx);
      this.x = this.logic.x += out.vx / TICK_HZ;
      if (out.y !== undefined) [this.logic.y, this.vy] = [out.y, 0];
      else {
        this.vy += GRAVITY / TICK_HZ;
        this.logic.y = Math.min(GROUND, this.logic.y + this.vy / TICK_HZ);
        if (this.logic.y === GROUND) this.vy = 0;
      }
      const harm = abyssHarm(this.logic);
      if (this.safe > 0) this.safe--;
      else if (harm && this.world(harm.boxes).some((b) => overlaps(b, this.heroBox))) {
        this.hits.push({ damage: harm.damage, attack: harm.attack });
        if (harm.attack) this.logic.swingHit = true;
        this.safe = 60;
      }
      each?.();
    }
    return this;
  }
  /** 跑到進入這一段為止 */
  until(phase: string, max = 1200) {
    for (let i = 0; i < max && this.a.phase !== phase; i++) this.run(1);
    expect(this.a.phase).toBe(phase);
    return this;
  }
  /** 打破霸體 */
  shatter() {
    for (let i = 0; i < ABYSS.armorHits; i++) hurtEnemy(this.logic, 1);
    return this;
  }
}

describe('深淵巨蛛的腿', () => {
  test('膝蓋離髖部、腳尖剛好是兩節的長度，而且永遠在自己那一側、比髖部高', () => {
    LEGS.forEach((leg, i) => {
      const { hip, rest } = leg;
      const side = Math.sign(rest);
      for (let dx = -110; dx <= 110; dx += 10) {
        const foot = { x: rest + dx, y: 0 };
        const { knee, stretch } = kneeAt(hip, foot, side, leg);
        expect(stretch, `${i}`).toBe(1);
        expect(Math.hypot(knee.x - hip.x, knee.y - hip.y)).toBeCloseTo(leg.thigh);
        expect(Math.hypot(knee.x - foot.x, knee.y - foot.y)).toBeCloseTo(leg.shin);
        expect(knee.y, `${i} ${dx}`).toBeLessThan(hip.y);
        expect((knee.x - hip.x) * side, `${i} ${dx}`).toBeGreaterThan(0);
      }
    });
  });

  test('前腿是兩側各自的第一支：踩在最前面；每一側由前往後，髖部都在胸部、腳不交叉', () => {
    for (const side of [LEGS.slice(0, 4), LEGS.slice(4)]) {
      const [hips, feet] = [side.map((l) => l.hip.x), side.map((l) => l.rest)];
      expect(hips).toEqual([...hips].sort((a, b) => b - a));
      expect(feet).toEqual([...feet].sort((a, b) => b - a));
      for (const x of hips) expect(x > -40 && x < 200).toBe(true);
    }
    const rests = LEGS.map((l) => l.rest).sort((a, b) => b - a);
    expect(FRONT.map((i) => LEGS[i].rest).sort((a, b) => b - a)).toEqual(rests.slice(0, 2));
  });

  test('走路時踩著地的腳不滑，隨時都有四隻以上踩著，腳也不會落後太多', () => {
    const f = new Fight(600, { x: 2500, y: GROUND });
    f.attacks = false;
    let last = f.a.feet.map((p) => ({ x: p.x, down: true }));
    f.run(300, () => {
      const down = f.a.feet.filter((p) => !p.step);
      expect(down.length).toBeGreaterThanOrEqual(4);
      f.a.feet.forEach((p, i) => {
        if (!p.step && last[i].down) expect(p.x).toBe(last[i].x);
        if (!p.step) expect(p.y).toBeCloseTo(GROUND);
        expect(Math.abs(p.x - standing(f.x, GROUND, f.logic.facing)[i].x)).toBeLessThan(150);
      });
      last = f.a.feet.map((p) => ({ x: p.x, down: !p.step }));
    });
    expect(f.x).toBeGreaterThan(1500);
  });
});

describe('深淵巨蛛', () => {
  test('進場：五大步走到定位，每一步震一下、隔一秒以上，踩著的腳不滑，走進來的途中碰到不受傷', () => {
    const f = new Fight(2520, { x: 1700, y: GROUND - 300 }, -1);
    walkIn(f.logic, 1290);
    let n = 0;
    const beats: number[] = [];
    let last = f.a.feet.map(({ x }) => ({ x, down: true }));
    while (f.a.phase === 'enter' && n < 600) {
      const { shakes } = f;
      f.run(1);
      n++;
      if (f.shakes > shakes) beats.push(n);
      const now = f.a.feet.map(({ x, step }) => ({ x, down: !step }));
      now.forEach((p, i) => p.down && last[i].down && expect(p.x).toBe(last[i].x));
      expect(now.filter((p) => p.down).length).toBeGreaterThanOrEqual(4);
      last = now;
    }
    expect(f.x).toBeCloseTo(1290, 0);
    expect(n / 60).toBeLessThan(7);
    expect(beats).toHaveLength(5);
    for (let i = 1; i < beats.length; i++) expect(beats[i] - beats[i - 1]).toBeGreaterThanOrEqual(60);
    // 走完的時候，腳都在站得住的地方附近
    standing(f.x, GROUND, -1).forEach((p, i) => expect(Math.abs(p.x - f.a.feet[i].x)).toBeLessThan(150));
    expect(f.hits).toEqual([]);
  });

  /** 剛走到定位、開始咆哮的巨蛛；主角站在牠前面 */
  const arrived = () => {
    const f = new Fight(2520, { x: 640, y: GROUND }, -1);
    walkIn(f.logic, 1290);
    return f.until('roar');
  };

  test('進場走到定位後咆哮一聲：約 2.4 秒，聲音只播一次，不傷人；做完才站著', () => {
    const f = arrived();
    f.sounds = [];
    let n = 0;
    while (f.a.phase === 'roar' && n < 600) {
      f.run(1);
      n++;
    }
    expect(Math.abs(n - ticks(2400))).toBeLessThanOrEqual(3);
    expect(f.a.phase).toBe('stand');
    expect(f.sounds).toEqual(['spider_intro']);
    expect(f.hits).toEqual([]);
    expect(f.x).toBeCloseTo(1290, 0);
  });

  test('咆哮：先往後仰，再把頭壓低、張開大顎；震動慢慢減弱到停；臉不會被近的腿擋住', () => {
    const f = arrived();
    const levels: number[] = [];
    const heads: number[] = [];
    f.run(ticks(2400) - 1, () => {
      const { level, open } = roarOf(f.a)!;
      levels.push(level);
      heads.push(headOf(f.a.pose).y);
      if (level > 0) expect(open).toBe(true);
      if (level === 0 || f.a.t < ticks(600)) return;
      // 頭的中心到每一節近的腿，都比頭的半徑遠
      const { legs, head } = layout(f.logic, f.logic.facing, f.a.pose, f.a.feet);
      for (const { thigh, shin } of legs.slice(0, 4))
        for (const [part, length] of [[thigh, 280], [shin, 650]] as const)
          for (let k = 0; k <= 1; k += 0.05) {
            const down = length * part.scaleY * k;
            expect(Math.hypot(part.x - Math.sin(part.rotation) * down - head.x, part.y + Math.cos(part.rotation) * down - head.y)).toBeGreaterThan(75);
          }
    });
    expect(Math.min(...heads.slice(0, 18))).toBeLessThan(-440);
    expect(Math.max(...heads)).toBeGreaterThan(-340);
    const loud = levels.filter((l) => l > 0);
    expect(loud[0]).toBe(1);
    for (let i = 1; i < loud.length; i++) expect(loud[i]).toBeLessThanOrEqual(loud[i - 1]);
    expect(levels[0]).toBe(0);
    expect(levels.at(-1)).toBe(0);
  });

  test('咆哮到哪裡都可以跳過：下一個 tick 就站著，腳回到身體底下', () => {
    for (const t of [3, 10, 22, 60, 120, 140]) {
      const f = arrived().run(t);
      placeAbyss(f.a, f.x, GROUND, -1);
      walkIn(f.logic, f.logic.x);
      f.sounds = [];
      f.run(1);
      expect(f.a.phase).toBe('stand');
      expect(roarOf(f.a)).toBeNull();
      f.attacks = false;
      f.run(40);
      expect(f.sounds).toEqual([]);
      expect(Math.abs(f.a.pose.y)).toBeLessThan(2);
      standing(f.x, GROUND, -1).forEach((p, i) => expect(Math.abs(p.x - f.a.feet[i].x)).toBeLessThan(150));
    }
  });

  test('頭一直長在身體前端：不管出哪一招，離身體都一樣遠', () => {
    const f = new Fight(1000, { x: 1600, y: GROUND });
    const reach = () => {
      const [head, chest] = [headOf(f.a.pose), bodyPoint(f.a.pose, { x: 90, y: -442 })];
      return Math.hypot(head.x - chest.x, head.y - chest.y);
    };
    const usual = reach();
    f.run(900, () => {
      expect(reach()).toBeCloseTo(usual);
      f.hero.x = f.phases.length > 4 ? 1300 : 1600;
    });
    expect(f.phases).toEqual(expect.arrayContaining(['lunge', 'slam']));
    f.shatter().run(60, () => expect(reach()).toBeCloseTo(usual));
  });

  test('裂空刃的落點：衝到一半牠往任何一邊走、轉身，都不會走到落點上', () => {
    for (const x of [ABYSS.margin, 1440, WIDTH - ABYSS.margin])
      for (const facing of [1, -1] as const)
        for (const side of [1, -1]) {
          const f = new Fight(x, { x: x + side * 100, y: GROUND }, facing);
          f.attacks = false;
          f.run(1);
          const span = abyssSpan(f.logic, f.world(abyssHurt(f.logic)), 500);
          // 兩邊都留得下主角
          expect(span.left).toBeGreaterThan(100);
          expect(span.right).toBeLessThan(WIDTH - 100);
          f.run(30, () => {
            for (const b of f.world(abyssHurt(f.logic))) {
              expect(b.left).toBeGreaterThan(span.left - 0.01);
              expect(b.right).toBeLessThan(span.right + 0.01);
            }
          });
        }
  });

  test('沒有出招時從底下走過去不受傷，在地面砍不到', () => {
    const f = new Fight(1400);
    f.attacks = false;
    for (let x = 800; x <= 2000; x += 20) {
      f.hero.x = x;
      f.run(1);
      expect(f.slash(x, 1) || f.slash(x, -1), `${x}`).toBe(false);
    }
    expect(f.hits).toEqual([]);
  });

  test('跳起來碰到身體扣 50', () => {
    const f = new Fight(1400, { x: 1400, y: GROUND - 300 });
    f.attacks = false;
    f.run(1);
    expect(f.hits).toEqual([{ damage: ENEMY.contactDamage, attack: false }]);
  });

  test('主角在正下方：往後退到她在前方 250～500，不出招時就停在那裡', () => {
    for (const facing of [1, -1] as const) {
      const f = new Fight(1400, { x: 1400, y: GROUND }, facing);
      f.attacks = false;
      f.run(120);
      const ahead = f.logic.facing * (f.hero.x - f.x);
      expect(ahead).toBeGreaterThanOrEqual(250);
      expect(ahead).toBeLessThanOrEqual(500);
      expect(f.logic.state).toBe(EnemyState.Idle);
    }
  });

  test('轉身要 500 ms；在哪裡都走不出場地', () => {
    const f = new Fight(1400, { x: 900, y: GROUND });
    f.attacks = false;
    f.until('turn').run(ticks(ABYSS.turnMs));
    expect(f.a.phase).toBe('stand');
    expect(f.logic.facing).toBe(-1);
    for (const x of [60, 2820, 330, 2550]) {
      f.hero.x = x;
      f.run(900, () => {
        expect(f.x).toBeGreaterThanOrEqual(ABYSS.margin - 0.5);
        expect(f.x).toBeLessThanOrEqual(WIDTH - ABYSS.margin + 0.5);
      });
    }
  });

  test('主角站在正下方不動，不管在場地哪裡，5 秒內一定會被打到', () => {
    for (const x of [60, 200, 330, 900, 1440, 2100, 2550, 2820])
      for (const facing of [1, -1] as const) {
        const f = new Fight(Math.min(WIDTH - ABYSS.margin, Math.max(ABYSS.margin, x)), { x, y: GROUND }, facing);
        f.run(300);
        expect(f.hits.some((h) => h.attack), `${x} ${facing}`).toBe(true);
      }
  });

  test('斜咬：前方 250～650 才咬，後拉 600 ms、200 ms 咬下，打中扣 120、只算一次；頭停在低處時砍得到、碰到不受傷', () => {
    const f = new Fight(1000, { x: 1550, y: GROUND });
    f.run(1);
    expect(f.a.phase).toBe('back');
    f.run(ticks(500));
    // 身體往後拉
    expect(f.a.pose.x).toBeLessThan(-40);
    expect(f.hits).toEqual([]);
    f.until('low');
    expect(f.hits).toEqual([{ damage: 120, attack: true }]);
    expect(f.slash(1400, 1)).toBe(true);
    f.run(ticks(500));
    expect(f.hits).toHaveLength(1);
    f.until('stand');
    // 頭收回去就砍不到了
    f.attacks = false;
    f.run(60);
    expect(f.slash(1400, 1)).toBe(false);
  });

  test('斜咬追得到低的和中層的平台；站在最高的平台或跳得更高，不追上去，頭和身體都碰不到', () => {
    for (const y of [...new Set(NEST.platforms.map((p) => p.top)), GROUND - 1000]) {
      const f = new Fight(1000, { x: 1500, y });
      let highest = 0;
      f.run(300, () => {
        if (f.a.phase === 'low') highest = Math.min(highest, headOf(f.a.pose).y);
      });
      expect(highest, `${y}`).toBeCloseTo(Math.max(headOf({ x: 0, y: 0, tilt: 0 }).y, y - GROUND - 111));
      expect(f.hits, `${y}`).toEqual(y > TOP ? expect.arrayContaining([{ damage: 120, attack: true }]) : []);
    }
  });

  test('被逼到牆邊：站在最高的平台上，跑跳加二段跳越得過巨蛛，不會碰到牠', () => {
    const course = caveCourse(NEST);
    for (const side of [1, -1] as const) {
      // 從左邊往右跳；右邊左右對稱
      const mirror = (x: number) => (side > 0 ? x : WIDTH - x);
      const f = new Fight(mirror(ABYSS.margin), { x: mirror(100), y: TOP }, side > 0 ? -1 : 1);
      f.attacks = false;
      f.run(1);
      const boxes = f.world(abyssHurt(f.logic));
      for (const from of [60, 100, 140]) {
        const s = new Sim(course, mirror(from), TOP);
        const dir = side > 0 ? 'right' : 'left';
        s.step([], [dir]);
        s.step([], [dir]);
        s.step([dir, 'jump'], ['jump']);
        for (let t = 1; !s.ground || t < 3; t++) {
          s.step([dir, 'jump'], t === 27 ? ['jump'] : []);
          expect(boxes.some((b) => overlaps(b, toWorld(hitboxes.hurtbox, s.x, s.y, 1))), `從 ${from} 起跳的第 ${t} 個 tick`).toBe(false);
        }
        expect([s.y, mirror(s.x) > 760]).toEqual([GROUND, true]);
      }
    }
  });

  test('低的平台底下站得下主角，掉下來的蜘蛛落在上面碰不到她', () => {
    const low = Math.max(...NEST.platforms.map((p) => p.top));
    expect(low + PLATFORM_THICKNESS).toBeLessThan(GROUND + hitboxes.hurtbox.y);
    expect(low + PLATFORM_THICKNESS).toBeGreaterThan(GROUND + hitboxes.hurtbox.y - 40);
  });

  test('重踏：抬起 900 ms，踩下扣 250、畫面震動；之後前腳砍得到，碰到不受傷', () => {
    const f = new Fight(1000, { x: 1150, y: GROUND });
    f.run(1);
    expect(f.a.phase).toBe('raise');
    f.run(ticks(850));
    expect(f.hits).toEqual([]);
    f.until('planted');
    expect(f.hits).toEqual([{ damage: 250, attack: true }]);
    expect(f.shakes).toBe(1);
    f.run(20);
    expect(f.slash(1150, 1)).toBe(true);
    f.run(ticks(800));
    expect(f.hits).toHaveLength(1);
  });

  test('警告聲：重踏舉起前腳、落蛛蹲下的第一個 tick 各播一次；斜咬、走到正中央不播', () => {
    const f = new Fight(1500, { x: 1800, y: GROUND });
    f.logic.hp = ABYSS.hp / 2;
    const heard: string[] = [];
    f.run(3600, () => {
      if (f.sounds.includes('spider_warn')) heard.push(`${f.a.phase} ${f.a.t}`);
      f.sounds = [];
      // 遠近輪流站，三招都看得到
      f.hero.x = f.logic.x + f.logic.facing * (f.phases.length % 8 < 4 ? 300 : 600);
    });
    const times = (phase: string) => f.phases.filter((p) => p === phase).length;
    expect(times('raise')).toBeGreaterThan(1);
    expect(times('back')).toBeGreaterThan(1);
    expect(times('crouch')).toBeGreaterThan(1);
    expect(heard.filter((h) => h === 'raise 0')).toHaveLength(times('raise'));
    expect(heard.filter((h) => h === 'crouch 0')).toHaveLength(times('crouch'));
    expect(heard).toHaveLength(times('raise') + times('crouch'));
  });

  test('揚塵：重踏踩下、從天花板落下的那個 tick 各一次，在打到的地面正中間；跳上去、敲天花板沒有', () => {
    const f = new Fight(1000, { x: 1150, y: GROUND });
    f.until('planted').until('stand');
    expect(f.dust).toEqual([`planted 0 1405 ${GROUND} 300`]);
    const left = new Fight(1500, { x: 1350, y: GROUND }, -1);
    left.until('planted').until('stand');
    expect(left.dust).toEqual([`planted 0 1095 ${GROUND} 300`]);
    const rain = new Fight(700, { x: 500, y: GROUND });
    rain.logic.hp = 1000;
    rain.run(1);
    rain.until('stand');
    expect(rain.dust).toEqual([`landed 0 ${WIDTH / 2} ${GROUND} 900`]);
  });

  test('重踏的震動不傷人：站在落點外面沒事', () => {
    const f = new Fight(1000, { x: 1000 + 490, y: GROUND });
    f.logic.cool[0] = 1000;
    f.until('planted').run(20);
    expect(f.hits).toEqual([]);
  });

  test('從預備開始就用跑的離開：不受傷', () => {
    for (let ahead = 30; ahead <= 640; ahead += 10) {
      const f = new Fight(1200, { x: 1200 + ahead, y: GROUND });
      // 重踏先出；比 500 遠的才是斜咬。兩招都試
      if (ahead > 260) f.logic.cool[1] = ahead % 20 ? 1000 : 0;
      f.run(1);
      const phase = f.a.phase;
      f.run(ticks(1100), () => (f.hero.x += HERO.runSpeed / TICK_HZ));
      expect(f.hits, `${phase} ${ahead}`).toEqual([]);
    }
  });

  test('打滿 28 段破甲：趴在地上 5000 ms 不動、不出招、碰到不受傷，地面砍得到；接著站起來', () => {
    const f = new Fight(1400, { x: 1650, y: GROUND });
    for (let i = 1; i < ABYSS.armorHits; i++) hurtEnemy(f.logic, 1);
    f.run(1);
    expect(f.logic.state).not.toBe(EnemyState.Hurt);
    hurtEnemy(f.logic, 1);
    f.run(30);
    const { x } = f;
    f.hits = [];
    f.run(ticks(5000) - 32, () => {
      expect([f.a.phase, f.x]).toEqual(['down', x]);
      expect(f.slash(1650, -1)).toBe(true);
      // 趴著的時候再被打，也不會起來得比較晚
      hurtEnemy(f.logic, 1);
    });
    expect(f.hits).toEqual([]);
    f.run(3);
    expect(f.a.phase).toBe('rise');
    f.run(ticks(ABYSS.riseMs));
    expect(f.a.phase).toBe('stand');
    expect(f.a.pose.y).toBeCloseTo(0);
  });

  test('天花板落蛛：HP 剩一半以下、場上沒有別的敵人才用，兩次至少隔 20 秒', () => {
    const f = new Fight(1000, { x: 1300, y: GROUND });
    f.run(600);
    expect(f.phases).not.toContain('center');
    f.logic.hp = ABYSS.hp / 2;
    f.alone = false;
    f.run(600);
    expect(f.phases).not.toContain('center');
    f.alone = true;
    f.until('center').until('stand');
    f.phases = [];
    let t = 0;
    f.run(2400, () => void (f.phases.includes('center') || t++));
    expect(t).toBeGreaterThan(600);
    expect(f.phases).toContain('center');
  });

  test('天花板落蛛：走到正中央蹲下、跳上去，畫面外打不到；敲四下，每一下看主角在哪；影子之後落在正中央，砸到扣 250', () => {
    const f = new Fight(700, { x: 500, y: GROUND });
    f.logic.hp = 1000;
    f.run(1);
    expect(f.a.phase).toBe('center');
    f.until('crouch');
    expect(f.x).toBeCloseTo(WIDTH / 2);
    // 身體蹲低，八隻腳都踩在地上
    f.run(ticks(ABYSS.rain.crouchMs) - 1);
    expect([f.a.phase, f.logic.y]).toEqual(['crouch', GROUND]);
    expect(f.a.pose.y).toBeGreaterThan(150);
    expect(f.a.feet.every((p) => p.y === GROUND)).toBe(true);
    // 一離地就最快，越往上越慢
    f.until('leap');
    const ys = [f.logic.y];
    f.run(ticks(ABYSS.rain.leapMs) - 1, () => void ys.push(f.logic.y));
    const rise = ys.slice(1).map((y, i) => ys[i] - y);
    expect(rise[0]).toBeGreaterThan(60);
    for (let i = 1; i < rise.length; i++) expect(rise[i]).toBeLessThan(rise[i - 1]);
    f.until('drum');
    expect(abyssHurt(f.logic)).toEqual([]);
    expect(f.logic.y).toBe(GROUND - ABYSS.rain.lift);
    f.run(ticks(2700), () => (f.hero.x += 5));
    expect(f.drops).toHaveLength(4);
    expect(new Set(f.drops).size).toBe(4);
    f.until('aim');
    f.hero.x = WIDTH / 2 + 100;
    f.hits = [];
    f.until('landed');
    expect(f.logic.y).toBe(GROUND);
    expect(f.hits).toEqual([{ damage: 250, attack: true }]);
    expect(f.a.feet.every((p) => p.y === GROUND)).toBe(true);
    f.run(50);
    expect(f.hits).toHaveLength(1);
  });

  test('往上跳的途中破甲：摔下來趴倒，不會再往上', () => {
    const f = new Fight(1440, { x: 500, y: GROUND });
    f.logic.hp = 1000;
    f.until('leap').run(10);
    expect(f.logic.y).toBeLessThan(GROUND - 100);
    f.shatter().run(120);
    expect([f.a.phase, f.logic.y, f.logic.state]).toEqual(['down', GROUND, EnemyState.Hurt]);
  });

  test('HP 歸零：趴下倒下，不再傷人', () => {
    const f = new Fight(1400, { x: 1500, y: GROUND });
    f.logic.hp = 0;
    f.logic.dying = true;
    hurtEnemy(f.logic, 1);
    f.run(200);
    expect(f.logic.state).toBe(EnemyState.Gone);
    expect(f.hits).toEqual([]);
  });
});
