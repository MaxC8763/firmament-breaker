import { describe, expect, test } from 'vitest';
import { overlaps, toWorld, type Box } from '../combat/hitbox';
import { lapOf, moverAt } from '../combat/mover';
import { footingAt, solidsOf } from '../combat/terrain';
import type { Button } from '../input/input';
import { caveCourse, HALF, Sim, type Course } from './courseSim';
import hitboxes from './hitboxes.json';
import { STAGES, type MapData, type Platform } from './maps';

// 用遊戲真正的主角邏輯走一遍礦山：改了地圖或主角的移動，變得過不去，這裡會紅
const maps = STAGES['mine-1'].maps as MapData[];
const key = (p: Platform | null) => (p ? `${p.x},${p.top},${p.w}` : '空中');
const bodyAt = (x: number, y: number) => toWorld(hitboxes.body, x, y, 1);

/** 每一塊站得住、不會碰到晶刺的面 */
function surfaces({ platforms, solids, crystals }: Course) {
  const found = new Map<string, Platform>();
  const tops = new Set([...solids, ...platforms].map((s) => s.top).filter((y) => y > 0));
  const right = Math.max(...solids.map((s) => s.right));
  for (const y of tops)
    for (let x = HALF; x < right; x += 30) {
      const body = bodyAt(x, y);
      const clear = (b: Box) => !overlaps(b, body);
      const on = footingAt(body, solids, platforms);
      if (on && solids.every(clear) && crystals.every(clear)) found.set(key(on), on);
    }
  return found;
}

test('擺設都放在岩石的地面上', () => {
  for (const { cave } of maps) {
    const solids = solidsOf({ width: 6000, ...cave! });
    for (const [kind, x, y] of cave!.props) expect(solids.some((s) => s.top === y && s.left + 60 <= x && x <= s.right - 60), `${kind} ${x},${y}`).toBe(true);
  }
});

/** 腳下是哪一塊：移動平台會動，用編號認 */
const under = (s: Sim) => {
  const p = s.footing();
  const i = s.rails.findIndex((r) => r.ledge === p);
  return i < 0 ? key(p) : `移動平台 ${i + 1}`;
};

/** 從 (x, y) 往 dir 跑幾步：t＝機關走到第幾個 tick；jump＝起跳，double＝起跳後第幾個 tick 二段跳，release＝第幾個 tick 放開方向鍵，down＝往下穿過平台。回傳落在哪一塊；碰到晶刺是 null */
function leap(course: Course, x: number, y: number, dir: Button, { t: start = 0, jump, down, double, release }: { t?: number; jump: boolean; down?: boolean; double?: number; release: number }) {
  const s = new Sim(course, x, y, start);
  s.step([], [dir]);
  s.step([], [dir]);
  if (down) s.step(['down'], ['jump']);
  else if (jump) s.step([dir, 'jump'], ['jump']);
  for (let t = 1; t < 200 && !s.hurt; t++) {
    if (s.ground && t > 1 && (jump || t >= release)) return under(s);
    s.step(t < release ? [dir, 'jump'] : ['jump'], t === double ? ['jump'] : []);
  }
  return null;
}

/** 每一塊面一步到得了哪些面 */
function links(course: Course) {
  const out = new Map<string, Set<string>>();
  for (const [id, p] of surfaces(course)) {
    const to = new Set<string>();
    for (let x = p.x - 20; x <= p.x + p.w + 20; x += 60) {
      const body = bodyAt(x, p.top);
      if ([...course.solids, ...course.crystals].some((b) => overlaps(b, body))) continue;
      for (const dir of ['left', 'right'] as const)
        for (const release of [1, 12, 24, 36, 200]) {
          for (const double of [undefined, 14, 24, 34]) to.add(leap(course, x, p.top, dir, { jump: true, double, release }) ?? '');
          to.add(leap(course, x, p.top, dir, { jump: false, release }) ?? '');
          if (course.platforms.includes(p)) to.add(leap(course, x, p.top, dir, { jump: true, down: true, release }) ?? '');
        }
    }
    // 移動平台：在各種時機從邊緣跳上去
    if (course.movers.length)
      for (const [x, dir] of [[p.x + 30, 'left'], [p.x + p.w - 30, 'right'], [p.x + p.w / 2, 'left'], [p.x + p.w / 2, 'right']] as const)
        for (let t = 0; t < 1000; t += 40) for (const double of [undefined, 24]) for (const release of [24, 200]) to.add(leap(course, x, p.top, dir, { t, jump: true, double, release }) ?? '');
    out.set(id, to);
  }
  course.movers.forEach((m, i) => {
    const to = new Set<string>();
    for (let t = 0; t < lapOf(m); t += 20)
      for (const dir of ['left', 'right'] as const) {
        const { x, top } = moverAt(m, t);
        for (const release of [1, 24, 200]) {
          for (const double of [undefined, 24]) to.add(leap(course, x + m.w / 2, top, dir, { t, jump: true, double, release }) ?? '');
          to.add(leap(course, x + m.w / 2, top, dir, { t, jump: false, release }) ?? '');
        }
      }
    out.set(`移動平台 ${i + 1}`, to);
  });
  return out;
}

function reached(from: string, next: (id: string) => Iterable<string>) {
  const seen = new Set([from]);
  for (const id of seen) for (const to of next(id)) seen.add(to);
  return seen;
}

describe.each(maps.map((map, i) => [i + 1, map] as const))('礦山第 %i 張', (_, map) => {
  const cave = map.cave!;
  const course = caveCourse(map);
  const on = ({ x, y }: { x: number; y: number }) => key(footingAt(bodyAt(x, y), course.solids, course.platforms));

  test('每一塊站得住的地方，都從入口到得了，也回得到入口；門、道具、敵人都在上面', () => {
    const next = links(course);
    const all = [...next.keys()];
    const there = reached(on(cave.start), (id) => next.get(id) ?? []);
    const back = reached(on(cave.start), (id) => all.filter((from) => next.get(from)!.has(id)));
    expect(all.filter((id) => !there.has(id))).toEqual([]);
    expect(all.filter((id) => !back.has(id))).toEqual([]);
    for (const p of [cave.start, cave.door, ...map.items, ...map.enemies.map(({ x, y }) => ({ x, y: y! }))]) expect(all).toContain(on(p));
  });

  test.each(course.movers.map((m, i) => [i + 1, m] as const))('站在移動平台 %i 上走完一輪：一直踩著，不會碰到晶刺或被擠進岩石', (i, m) => {
    const [x, y] = m.path[0];
    for (const at of [10, m.w / 2, m.w - 10]) {
      const s = new Sim(course, x + at, y);
      for (let t = 0; t < lapOf(m); t++) {
        s.step([]);
        expect([under(s), s.hurt]).toEqual([`移動平台 ${i}`, false]);
        expect(course.solids.some((r) => overlaps(r, s.body))).toBe(false);
      }
      expect(s.x).toBeCloseTo(x + at);
    }
  });

  test('安全位置在同一塊不會動的地面上，沒有噴口，同一層的敵人離它超過 300 px；入口就是一個', () => {
    for (const s of cave.safe) {
      const left = on({ x: s.x1, y: s.y });
      expect([...surfaces(course).keys()]).toContain(left);
      expect(on({ x: s.x2, y: s.y })).toBe(left);
      for (const c of course.crystals) for (const x of [s.x1, s.x2]) expect(overlaps(c, toWorld(hitboxes.hurtbox, x, s.y, 1))).toBe(false);
      for (const v of cave.vents) expect(Math.abs(v.y - s.y) >= 300 || v.x < s.x1 - 200 || v.x > s.x2 + 200).toBe(true);
      for (const m of course.movers) for (let t = 0; t < lapOf(m); t++) {
        const { x, top } = moverAt(m, t);
        expect(top === s.y && x < s.x2 && x + m.w > s.x1).toBe(false);
      }
      // 原點貼著晶刺的話，一進場就倒了
      for (const e of map.enemies) expect(course.crystals.some((c) => overlaps(c, toWorld(hitboxes.enemies[e.kind].body, e.x, e.y!, 1)))).toBe(false);
      for (const e of map.enemies) if (on({ x: e.x, y: e.y! }) === left) expect(Math.max(s.x1 - e.x, e.x - s.x2)).toBeGreaterThan(300);
    }
    expect(cave.safe.some((s) => s.y === cave.start.y && s.x1 <= cave.start.x && cave.start.x <= s.x2)).toBe(true);
  });
});
