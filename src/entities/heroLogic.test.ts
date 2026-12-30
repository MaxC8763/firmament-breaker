import { describe, expect, test } from 'vitest';
import { overlaps, toWorld, type Box } from '../combat/hitbox';
import { launchSpeed } from '../combat/motion';
import type { XFoe } from '../combat/resolveXMove';
import slashMeta from '../../art/placeholder/hero/a_slash/meta.json';
import runMeta from '../../art/placeholder/hero/run/meta.json';
import x1Meta from '../../art/placeholder/hero/x1/meta.json';
import x2Meta from '../../art/placeholder/hero/x2/meta.json';
import x3Meta from '../../art/placeholder/hero/x3/meta.json';
import hitboxes from '../data/hitboxes.json';
import type { ArtGroup } from '../data/manifest';
import { DASH, ENEMIES, GRAVITY, HERO, SFX_MIX, SUPER, SUPER_A, SUPER_D, SUPER_S, TICK_HZ, X_SPACING, ticks } from '../data/tuning';
import { frameOf, type Button } from '../input/input';
import { activeFrame, casting, cutinProgress, dropInputs, eatItem, HeroState, heroView, hurtHero, newHero, phaseOf, runDirection, skipToRecovery, slideLean, standFor, swingSoundDue, tickHero, webHero, type HeroLogic, type HeroMoves } from './heroLogic';

// 和佔位圖同樣的格數；測試只依賴這份，不讀美術檔
const group = (frames: ArtGroup['frames']): ArtGroup => ({ canvas: [768, 512], fps: 12, loop: false, frames });
const MOVES: HeroMoves = {
  'hero/jump': group([
    { file: 'jump_00', hold: 1, role: 'takeoff' },
    { file: 'jump_01', hold: 1, role: 'rise' },
    { file: 'jump_02', hold: 1, role: 'apex' },
    { file: 'jump_03', hold: 1, role: 'fall' },
    { file: 'jump_04', hold: 1, role: 'land' },
  ]),
  'hero/double_jump': group([
    { file: 'double_jump_00', hold: 1 },
    { file: 'double_jump_01', hold: 1 },
    { file: 'double_jump_02', hold: 1 },
  ]),
  // 1 格＝1 tick：預備 5、判定 10、收招 10
  'hero/x1': {
    ...group([
      { file: 'x1_00', hold: 5, phase: 'startup' },
      { file: 'x1_01', hold: 3, phase: 'active' },
      { file: 'x1_02', hold: 7, phase: 'active' },
      { file: 'x1_03', hold: 10, phase: 'recovery' },
    ]),
    fps: 60,
  },
  'hero/x2': {
    ...group([
      { file: 'x2_00', hold: 5, phase: 'startup' },
      { file: 'x2_01', hold: 3, phase: 'active' },
      { file: 'x2_02', hold: 7, phase: 'active' },
      { file: 'x2_03', hold: 10, phase: 'recovery' },
    ]),
    fps: 60,
  },
  // 1 格＝1 tick：預備 10、判定 10、收招 20
  'hero/x3': {
    ...group([
      { file: 'x3_00', hold: 5, phase: 'startup' },
      { file: 'x3_01', hold: 5, phase: 'startup' },
      { file: 'x3_02', hold: 10, phase: 'active' },
      { file: 'x3_03', hold: 10, phase: 'recovery' },
      { file: 'x3_04', hold: 10, phase: 'recovery' },
    ]),
    fps: 60,
  },
  // 預備 1 格、判定 4 格、收招 2 格：5／20／10 tick
  'hero/c_dash': group([
    { file: 'c_dash_00', hold: 1, phase: 'startup' },
    { file: 'c_dash_01', hold: 4, phase: 'active' },
    { file: 'c_dash_02', hold: 2, phase: 'recovery' },
  ]),
  // 預備 2 格、判定 2 格、收招 2 格：10／10／10 tick
  'hero/a_slash': group([
    { file: 'a_slash_00', hold: 1, phase: 'startup' },
    { file: 'a_slash_01', hold: 1, phase: 'startup' },
    { file: 'a_slash_02', hold: 1, phase: 'active' },
    { file: 'a_slash_03', hold: 1, phase: 'active' },
    { file: 'a_slash_04', hold: 2, phase: 'recovery' },
  ]),
  // 御劍術：擲劍 25 tick（出手格從第 10 tick 開始）、操控姿勢循環、接劍：舉手後等劍，接住格 10 tick
  'hero/s_throw': group([
    { file: 's_throw_00', hold: 2 },
    { file: 's_throw_01', hold: 1, role: 'release' },
    { file: 's_throw_02', hold: 2 },
  ]),
  'hero/s_control': { ...group([{ file: 's_control_00', hold: 2 }, { file: 's_control_01', hold: 2 }, { file: 's_control_02', hold: 2 }]), loop: true },
  'hero/s_catch': group([
    { file: 's_catch_00', hold: 1 },
    { file: 's_catch_01', hold: 1 },
    { file: 's_catch_02', hold: 2, role: 'catch' },
  ]),
  // 預備 1 格、判定 2 格、收招 2 格：5／10／10 tick
  'hero/d_slash': group([
    { file: 'd_slash_00', hold: 1, phase: 'startup' },
    { file: 'd_slash_01', hold: 1, phase: 'active' },
    { file: 'd_slash_02', hold: 1, phase: 'active' },
    { file: 'd_slash_03', hold: 2, phase: 'recovery' },
  ]),
  'hero/hurt': group([
    { file: 'hurt_00', hold: 2 },
    { file: 'hurt_01', hold: 2 },
  ]),
  // 2＋2＋2＋6 格＝60 tick
  'hero/death': group([
    { file: 'death_00', hold: 2 },
    { file: 'death_01', hold: 2 },
    { file: 'death_02', hold: 2 },
    { file: 'death_03', hold: 6 },
  ]),
  // 打盹轉場 3＋3＋4 格＝50 tick；驚醒 1＋1 格＝10 tick（約 170 ms）
  'hero/doze_in': group([
    { file: 'doze_in_00', hold: 3 },
    { file: 'doze_in_01', hold: 3 },
    { file: 'doze_in_02', hold: 4 },
  ]),
  'hero/doze': { ...group([{ file: 'doze_00', hold: 8 }, { file: 'doze_01', hold: 8 }]), loop: true },
  'hero/wake': group([
    { file: 'wake_00', hold: 1 },
    { file: 'wake_01', hold: 1 },
  ]),
};
const WAKE = 10;
const X1 = { startup: 5, active: 10, recovery: 10 };
const X3 = { startup: 10, active: 10, recovery: 20 };
/** X2 往前踏的第一個 tick 的速度：揮砍 15 tick，等減速到 0 */
const X2_START = ((HERO.lunge.x2 * 29) / 15 ** 2) * TICK_HZ;
const C = { startup: 5, active: 20, recovery: 10 };
/** 空地上突刺 n 個 tick 後往前了多少：等速 */
const dashedPx = (n: number) => (DASH.distance * n) / C.active;
const D = { startup: 5, active: 10, recovery: 10 };
const A = { startup: 10, active: 10, recovery: 10 };
const S = { release: 10, throw: 25, catch: 10 };

/** 照 Arcade 的順序模擬物理：邏輯先決定速度，再「先加重力、再移動」一步；地面在 y＝0，往上是負的 */
class World {
  h: HeroLogic;
  constructor(moves: HeroMoves = MOVES) {
    this.h = newHero(moves);
  }
  x = 0;
  y = 0;
  vy = 0;
  onGround = true;
  /** 這次離地以來最高到哪（負的） */
  top = 0;
  /** 牆的位置（主角腳底的 x 最遠能到哪）；沒有牆是 ±Infinity */
  wallLeft = -Infinity;
  wallRight = Infinity;
  blocked = { left: false, right: false };
  /** 腳下能站的高度：0＝地面，負的＝單向平台；改回 0 就是平台到了盡頭 */
  floorY = 0;
  /** 畫面內有敵人（御劍術才能發動） */
  enemyInView = true;
  /** 御劍術的飛劍不在場上 */
  swordHome = false;
  /** 御劍術的飛劍不再攻擊、正在飛回手上 */
  swordReturning = false;
  /** 裂空刃不能停在牠身上的範圍（世界座標的 hurtbox）；預設是空地 */
  foe: Box | null = null;
  /** 會擋主角的敵人（X 出招時保持間距用）；預設是空地 */
  enemies: XFoe[] = [];

  step(held: Button[] = [], pressed: Button[] = []) {
    const onPlatform = this.onGround && this.floorY < 0;
    // 裂空刃只會被牆擋住（測試裡沒有敵人）
    const dashReach = (dir: number) => Math.max(0, Math.min(DASH.distance, dir > 0 ? this.wallRight - this.x : this.x - this.wallLeft));
    // 往後能退到牆為止
    const xSpace = () => ({
      hero: toWorld(hitboxes.hurtbox, this.x, this.y, this.h.facing),
      enemies: this.enemies,
      backRoom: this.h.facing > 0 ? this.x - this.wallLeft : this.wallRight - this.x,
    });
    const out = tickHero(this.h, {
      frame: frameOf(held, pressed),
      onGround: this.onGround,
      onPlatform,
      vy: this.vy,
      blocked: this.blocked,
      dashReach,
      touching: () => this.foe !== null && overlaps(toWorld(hitboxes.hurtbox, this.x, this.y, this.h.facing), this.foe),
      enemyInView: this.enemyInView,
      swordHome: this.swordHome,
      swordReturning: this.swordReturning,
      xSpace,
    });
    if (out.dropThrough) this.floorY = 0;
    if (out.vy !== null) this.vy = out.vy;
    if (out.gravity) this.vy += HERO.gravity / TICK_HZ;
    this.vy = Math.max(-HERO.maxFallSpeed, Math.min(HERO.maxFallSpeed, this.vy));
    this.x += out.vx / TICK_HZ;
    // 和 Arcade 的世界邊界一樣：越過牆就擋回來，並記下被擋住的方向
    this.blocked = { left: this.x < this.wallLeft, right: this.x > this.wallRight };
    this.x = Math.min(this.wallRight, Math.max(this.wallLeft, this.x));
    this.y += this.vy / TICK_HZ;
    if (this.y >= this.floorY) {
      this.y = this.floorY;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
      this.top = Math.min(this.top, this.y);
    }
    return out;
  }

  /** 按著 held 一直跑到落地 */
  untilLanded(held: Button[] = []) {
    for (let i = 0; i < 600 && !(this.onGround && this.h.state !== HeroState.Air); i++) this.step(held);
  }
}

const idle = (w: World, n: number) => {
  for (let i = 0; i < n; i++) w.step();
};

describe('走與跑', () => {
  test('按著方向就走，放開就停', () => {
    const w = new World();
    expect(w.step([], ['right']).vx).toBe(HERO.walkSpeed);
    expect(w.h.state).toBe(HeroState.Walk);
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
    expect(w.step().vx).toBe(0);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('250 ms 內連按兩下後按著是跑，放開就不跑了（滑行一小段）', () => {
    const w = new World();
    w.step([], ['left']);
    idle(w, 5);
    expect(w.step([], ['left']).vx).toBe(-HERO.runSpeed);
    expect(w.h.state).toBe(HeroState.Run);
    expect(w.step(['left']).vx).toBe(-HERO.runSpeed);
    w.step();
    expect(w.h.state).toBe(HeroState.Slide);
    idle(w, 60);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.step([], ['left']).vx).toBe(-HERO.walkSpeed);
  });

  test('兩下間隔超過 250 ms 是走', () => {
    const w = new World();
    w.step([], ['right']);
    idle(w, 20);
    expect(w.step([], ['right']).vx).toBe(HERO.walkSpeed);
  });

  test('面向跟著方向', () => {
    const w = new World();
    w.step([], ['left']);
    expect(w.h.facing).toBe(-1);
    w.step();
    expect(w.h.facing).toBe(-1);
    w.step([], ['right']);
    expect(w.h.facing).toBe(1);
  });
});

describe('跳躍', () => {
  test('按住 Z 跳高 300 px（±1）', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    w.untilLanded(['jump']);
    expect(Math.abs(-w.top - HERO.jumpHeight)).toBeLessThanOrEqual(1);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('二段跳從起跳點再高 220 px（±1）', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    while (w.vy < 0) w.step(['jump']);
    const from = w.y;
    w.top = 0;
    w.step(['jump'], ['jump']);
    expect(w.h.doubleJumped).toBe(true);
    while (w.vy < 0) w.step(['jump']);
    expect(Math.abs(from - w.top - HERO.doubleJumpHeight)).toBeLessThanOrEqual(1);
  });

  test('二段跳每次離地只有 1 次，落地後重置', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    idle(w, 3);
    w.step(['jump'], ['jump']);
    idle(w, 3);
    const vy = w.vy;
    expect(w.step(['jump'], ['jump']).vy).toBeNull();
    expect(w.vy).toBeGreaterThan(vy);
    w.untilLanded();
    w.step(['jump'], ['jump']);
    idle(w, 3);
    expect(w.step(['jump'], ['jump']).vy).toBeLessThan(0);
  });

  test('上升中放開 Z，上升速度減半，只減一次', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    w.step(['jump']);
    const rising = w.vy;
    expect(w.step().vy).toBe(rising / 2);
    expect(w.step().vy).toBeNull();
  });

  test('跑跳保持跑速，空中轉向後降為走路的速度，放開方向就不動', () => {
    const w = new World();
    w.step([], ['right']);
    w.step([], ['right']);
    expect(w.step(['right'], ['jump']).vx).toBe(HERO.runSpeed);
    expect(w.step(['right', 'jump']).vx).toBe(HERO.runSpeed);
    expect(w.step(['jump']).vx).toBe(0);
    expect(w.step(['left', 'jump']).vx).toBe(-HERO.airTurnSpeed);
    expect(w.step(['right', 'jump']).vx).toBe(HERO.airTurnSpeed);
  });

  test('照垂直速度選格：起跳、上升、頂點、下落、落地', () => {
    const w = new World();
    const seen: string[] = [];
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 600 && w.h.state === HeroState.Air; i++) {
      const f = heroView(w.h).frame!;
      if (seen.at(-1) !== f) seen.push(f);
      w.step(['jump']);
    }
    seen.push(heroView(w.h).frame!);
    expect(seen).toEqual(['jump_00', 'jump_01', 'jump_02', 'jump_03', 'jump_04']);
  });
});

const move = (w: World) => w.h.attack?.move;

/** 每 tick 記下招式，直到不在出招；pressAt[i] 是第 i 個 tick 剛按下的鍵 */
function trace(w: World, held: Button[] = [], pressAt: Record<number, Button[]> = {}) {
  const moves: (string | undefined)[] = [];
  for (let i = 0; i < 300; i++) {
    w.step(held, pressAt[i] ?? []);
    moves.push(move(w));
    if (w.h.state !== HeroState.Attack) break;
  }
  return moves;
}

/** 從待機按 X 一路接到 X3 的開頭 */
function toX3(w: World) {
  w.step([], ['attack']);
  w.step([], ['attack']);
  while (move(w) !== 'x2') w.step();
  w.step([], ['attack']);
  while (move(w) !== 'x3') w.step();
}

describe('X 連段', () => {
  test('X1 預備中按 X，最早在 X1 判定結束時接 X2', () => {
    const w = new World();
    w.step([], ['attack']);
    w.step([], ['attack']);
    const moves = trace(w);
    // 前面已經跑了 2 tick；X1 一共預備＋判定 15 tick，第 16 tick 換成 X2
    expect(moves.indexOf('x2') + 2).toBe(X1.startup + X1.active);
  });

  test('X1 收招中按 X，馬上接 X2', () => {
    const w = new World();
    w.step([], ['attack']);
    const at = X1.startup + X1.active + 3;
    const moves = trace(w, [], { [at]: ['attack'] });
    expect(moves.indexOf('x2')).toBe(at);
  });

  test('XXX 依序出完三招；X3 判定開始時生成劍氣，只生成一次', () => {
    const w = new World();
    let waves = 0;
    w.step([], ['attack']);
    for (let i = 0; i < 300 && w.h.state === HeroState.Attack; i++) {
      const out = w.step([], i % 4 === 0 ? ['attack'] : []);
      if (out.spawnWave) {
        waves++;
        expect(activeFrame(w.h)).toMatchObject({ move: 'x3', file: 'x3_02' });
      }
      if (move(w) === 'x3') break;
    }
    expect(move(w)).toBe('x3');
    while (w.h.state === HeroState.Attack) if (w.step().spawnWave) waves++;
    expect(waves).toBe(1);
  });

  test('收招結束前沒按 X，回到待機，下一次從 X1 開始', () => {
    const w = new World();
    w.step([], ['attack']);
    trace(w);
    expect(w.h.state).toBe(HeroState.Idle);
    w.step([], ['attack']);
    expect(move(w)).toBe('x1');
  });

  test('收招中按 Z：當下就起跳', () => {
    const w = new World();
    w.step([], ['attack']);
    const at = X1.startup + X1.active + 4;
    const moves = trace(w, [], { [at]: ['jump'] });
    expect(moves.length).toBe(at + 1);
    expect(w.h.state).toBe(HeroState.Air);
  });

  test('判定中按 Z：記下來，進入收招就起跳', () => {
    const w = new World();
    w.step([], ['attack']);
    const moves = trace(w, [], { [X1.startup]: ['jump'] });
    expect(moves.length).toBe(X1.startup + X1.active);
    expect(w.h.state).toBe(HeroState.Air);
  });

  test('預先輸入超過保留的時間就丟掉：X3 預備中按 X，收招結束後不會接 X1', () => {
    const w = new World();
    toX3(w);
    w.step([], ['attack']);
    trace(w);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('X3 收招的最後一段（預先輸入保留的時間內）按 X，收招結束就接 X1', () => {
    const w = new World();
    toX3(w);
    const left = X3.startup + X3.active + X3.recovery - 1;
    const moves = trace(w, [], { [left - 5]: ['attack'] });
    expect(moves[left - 1]).toBe('x3');
    expect(moves[left]).toBe('x1');
  });

  test('出招期間面向鎖定、不能移動', () => {
    const w = new World();
    w.step([], ['attack']);
    const out = w.step(['left']);
    expect(w.h.facing).toBe(1);
    expect(out.vx).toBe(0);
  });

  test('跑＋X：X1 立刻開始，按著方向也照停止奔跑的滑行往前滑、一路減速', () => {
    const w = new World();
    w.step([], ['right']);
    w.step([], ['right']);
    const first = w.step(['right'], ['attack']);
    expect(move(w)).toBe('x1');
    expect(first.vx).toBe(HERO.runSpeed);
    const speeds: number[] = [];
    for (;;) {
      const out = w.step(['right']);
      if (move(w) !== 'x1') {
        // 招式結束時還按著跑的方向，就接著跑
        expect(out.vx).toBe(HERO.runSpeed);
        expect(w.h.state).toBe(HeroState.Run);
        break;
      }
      speeds.push(out.vx);
    }
    // 滑行比 X1 長：整招都還在滑，速度一路變小
    expect(speeds.every((v) => v > 0)).toBe(true);
    expect(speeds.every((v, i) => i === 0 || v < speeds[i - 1])).toBe(true);
  });
});

describe('空中 X', () => {
  /** 跳到上升中再出空中 X1 */
  function airX1() {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    return w;
  }

  test('空中出招：跳躍帶來的垂直速度剩三成，揮砍期間重力也只剩三成；收招照一般重力', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    const rising = w.vy;
    let out = w.step(['jump'], ['attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    expect(out).toMatchObject({ vx: 0, gravity: false });
    expect(out.vy).toBeCloseTo(rising * HERO.airSlashDamp);
    for (let i = 1; i < X1.startup + X1.active; i++) {
      const before = out.vy!;
      out = w.step(['jump']);
      expect(out.gravity).toBe(false);
      expect(out.vy! - before).toBeCloseTo((GRAVITY * HERO.airSlashGravity) / TICK_HZ);
    }
    out = w.step(['jump']);
    expect(out).toMatchObject({ vy: null, gravity: true });
  });

  test('空中出招保持出招當下的水平速度，放開方向也一樣，收招期間也是', () => {
    const w = new World();
    w.step([], ['right']);
    w.step([], ['right']);
    w.step(['right'], ['jump']);
    for (let i = 0; i < 5; i++) w.step(['right', 'jump']);
    expect(w.step(['jump'], ['attack']).vx).toBe(HERO.runSpeed);
    let ticksChecked = 0;
    for (;;) {
      const out = w.step(['jump']);
      // 招式結束後回到一般的空中操作：沒按方向就不水平移動
      if (w.h.state !== HeroState.Attack || w.h.attack?.landed) break;
      expect(out.vx).toBe(HERO.runSpeed);
      ticksChecked++;
    }
    expect(ticksChecked).toBeGreaterThan(X1.startup + X1.active);
  });

  test('空中 X2、X3：水平再加上往前的速度，垂直微幅往上帶', () => {
    const w = airX1();
    w.step(['jump'], ['attack']);
    let out = w.step(['jump']);
    while (w.h.attack?.move !== 'x2') out = w.step(['jump']);
    // X2 的揮砍（預備＋判定）是 15 tick；沒按方向，出招當下的水平速度是 0
    expect(out.vx).toBeCloseTo(X2_START);
    expect(out.vy).toBeCloseTo(w.h.airVy - (HERO.lift.x2 / 15) * TICK_HZ);
    expect(out.gravity).toBe(false);
  });

  test('揮砍中落地：剩下的招式在地面做完', () => {
    // 跳起來落下、快到地面時出招：揮砍中就落地
    const w = new World();
    w.step(['jump'], ['jump']);
    while (!(w.vy > 0 && w.y > -40)) w.step(['jump']);
    w.step([], ['attack']);
    let landedWhileSwinging = false;
    while (w.h.state === HeroState.Attack) {
      const out = w.step();
      if (w.h.attack?.landed && activeFrame(w.h)) {
        landedWhileSwinging = true;
        expect(out).toMatchObject({ vy: null, gravity: true });
      }
    }
    expect(landedWhileSwinging).toBe(true);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.onGround).toBe(true);
  });

  test('每次離地只有 1 輪，二段跳不重置，用完後到落地前按 X 沒反應；落地後重置', () => {
    const w = airX1();
    trace(w, ['jump']);
    expect(w.h.state).toBe(HeroState.Air);
    w.step(['jump'], ['jump']);
    expect(w.h.doubleJumped).toBe(true);
    w.step(['jump'], ['attack']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.h.attack).toBeNull();
    w.untilLanded();
    w.step([], ['jump']);
    idle(w, 3);
    w.step([], ['attack']);
    expect(w.h.attack).toMatchObject({ air: true });
  });

  test('收招中落地：剩下的收招在地面繼續，顯示落地格', () => {
    // 跳起來落下、離地約 150 px 時出招：揮砍期間飄得慢，收招照一般重力落下，收招中落地
    const w = new World();
    w.step(['jump'], ['jump']);
    while (!(w.vy > 0 && w.y > -170)) w.step(['jump']);
    w.step([], ['attack']);
    let landedView = '';
    for (let i = 0; i < 100 && w.h.state === HeroState.Attack; i++) {
      w.step();
      if (w.h.attack?.landed) landedView = heroView(w.h).frame!;
    }
    expect(landedView).toBe('jump_04');
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.onGround).toBe(true);
  });
});

describe('主角受擊與死亡', () => {
  test('受擊硬直 300 ms、擊退 120 px，期間不能行動', () => {
    const w = new World();
    expect(hurtHero(w.h, 50, -1)).toBe(true);
    expect(w.h.hp).toBe(HERO.hpMax - 50);
    let n = 0;
    while (w.h.state === HeroState.Hurt) {
      w.step(['right'], ['attack']);
      n++;
    }
    expect(n).toBe(ticks(HERO.hurtMs));
    expect(w.x).toBeCloseTo(-HERO.knockback, 0);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('在平台上被打、擊退掉出邊緣：照一般的樣子往下掉，不沿用上一次跑跳與二段跳的速度和圖', () => {
    const w = new World();
    // 先跑跳、二段跳一次，跳回平台上站好
    w.y = w.floorY = -400;
    w.step([], ['right']);
    w.step();
    w.step(['right'], ['right']);
    expect(w.h.state).toBe(HeroState.Run);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 10; i++) w.step(['right', 'jump']);
    w.step(['right']);
    w.step(['right', 'jump'], ['jump']);
    w.untilLanded();
    idle(w, 60);
    expect(w.h.state).toBe(HeroState.Idle);

    hurtHero(w.h, 50, 1);
    w.floorY = 0;
    while (w.h.state === HeroState.Hurt) w.step(['right']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
    expect(heroView(w.h).anim).toBe('hero/jump');
  });

  test('在平台上跑著被打、掉出邊緣：空中也是走路的速度', () => {
    const w = new World();
    w.y = w.floorY = -400;
    w.step([], ['right']);
    w.step();
    w.step(['right'], ['right']);
    expect(w.h.state).toBe(HeroState.Run);
    hurtHero(w.h, 50, 1);
    w.floorY = 0;
    while (w.h.state === HeroState.Hurt) w.step(['right']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
  });

  test('在空中被打：這次跳躍的二段跳用過就是用過，速度照舊', () => {
    const w = new World();
    w.step([], ['right']);
    w.step();
    w.step(['right'], ['right']);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 10; i++) w.step(['right', 'jump']);
    w.step(['right']);
    w.step(['right', 'jump'], ['jump']);
    hurtHero(w.h, 50, 1);
    while (w.h.state === HeroState.Hurt) w.step(['right']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.step(['right']).vx).toBe(HERO.runSpeed);
    const { vy } = w;
    w.step(['right', 'jump'], ['jump']);
    expect(w.vy).toBeGreaterThan(vy);
  });

  test('被打會打斷出招', () => {
    const w = new World();
    w.step([], ['attack']);
    hurtHero(w.h, 50, -1);
    expect(w.h.attack).toBeNull();
    expect(w.h.state).toBe(HeroState.Hurt);
  });

  test('被打後無敵 1000 ms：期間不再受傷，之後才會', () => {
    const w = new World();
    hurtHero(w.h, 50, 1);
    for (let i = 1; i < ticks(HERO.invulnMs); i++) {
      w.step();
      expect(hurtHero(w.h, 50, 1)).toBe(false);
    }
    w.step();
    expect(hurtHero(w.h, 50, 1)).toBe(true);
    expect(w.h.hp).toBe(HERO.hpMax - 100);
  });

  test('無敵作弊開著時不受傷', () => {
    const w = new World();
    w.h.invincible = true;
    expect(hurtHero(w.h, 50, 1)).toBe(false);
    expect(w.h.hp).toBe(HERO.hpMax);
  });

  test('HP 歸零進入死亡，播完死亡動畫才要求重來', () => {
    const w = new World();
    w.h.hp = 50;
    hurtHero(w.h, 50, 1);
    expect(w.h.state).toBe(HeroState.Dead);
    for (let i = 1; i < 60; i++) {
      w.step([], ['jump']);
      expect(w.h.wantsRestart).toBe(false);
    }
    expect(heroView(w.h).frame).toBe('death_03');
    w.step();
    expect(w.h.wantsRestart).toBe(true);
    expect(w.h.state).toBe(HeroState.Dead);
  });
});

/** 連按兩下跑起來，再按著跑 n 個 tick（預設超過雙擊的 250 ms，之後再按右不會又算成連按兩下） */
function runRight(w: World, n = 20) {
  w.step([], ['right']);
  w.step([], ['right']);
  for (let i = 0; i < n; i++) w.step(['right']);
  expect(w.h.state).toBe(HeroState.Run);
}

describe('停止奔跑的滑行', () => {
  test('煞車時身體往面向的反方向仰，跟著速度慢慢站直；停下、起跳、出招就不仰', () => {
    for (const [side, facing] of [['right', 1], ['left', -1]] as const) {
      const run = () => {
        const w = new World();
        w.step([], [side]);
        w.step([], [side]);
        for (let i = 0; i < 20; i++) w.step([side]);
        expect(slideLean(w.h)).toBe(0);
        w.step();
        expect(w.h.state).toBe(HeroState.Slide);
        return w;
      };
      const w = run();
      // 順時針為正：面向右時往後仰是負的
      expect(Math.sign(slideLean(w.h))).toBe(-facing);
      expect(Math.abs(Math.abs(slideLean(w.h)) - HERO.brakeLean)).toBeLessThanOrEqual(0.5);
      let last = Math.abs(slideLean(w.h));
      while ((w.step(), w.h.state === HeroState.Slide)) {
        expect(Math.abs(slideLean(w.h))).toBeLessThan(last);
        last = Math.abs(slideLean(w.h));
      }
      expect(last).toBeLessThan(0.5);
      expect(slideLean(w.h)).toBe(0);
      for (const key of ['jump', 'attack'] as const) {
        const v = run();
        v.step([key], [key]);
        expect(v.h.state).not.toBe(HeroState.Slide);
        expect(slideLean(v.h)).toBe(0);
      }
    }
  });

  test('放開跑的方向就滑行，等減速滑大約一個地板方格（brakeDistance）才停', () => {
    const w = new World();
    runRight(w);
    const from = w.x;
    let last = Infinity;
    for (let i = 0; i < 120; i++) {
      const out = w.step();
      if (w.h.state !== HeroState.Slide) break;
      expect(out.vx).toBeGreaterThan(0);
      expect(out.vx).toBeLessThan(last);
      last = out.vx;
    }
    expect(w.h.state).toBe(HeroState.Idle);
    expect(Math.abs(w.x - from - HERO.brakeDistance)).toBeLessThan(10);
    expect(heroView(w.h).anim).toBe('hero/idle');
  });

  test('滑行中按著反方向，停得比較快，停下來才轉身往回走', () => {
    const plain = new World();
    runRight(plain);
    let n = 0;
    while (plain.step().vx > 0) n++;

    const w = new World();
    runRight(w);
    let m = 0;
    while (w.step(['left']).vx > 0) {
      expect(w.h.facing).toBe(1);
      m++;
    }
    expect(m).toBeLessThan(n);
    expect(w.step(['left']).vx).toBe(-HERO.walkSpeed);
  });

  test('跑步中按反方向：9 個 tick 內轉身，轉身前還往前滑一小段', () => {
    const w = new World();
    runRight(w);
    const from = w.x;
    let n = 1;
    let slid = 0;
    while (w.step(['left']).vx > 0) {
      n++;
      slid = w.x - from;
    }
    expect(w.h.facing).toBe(-1);
    expect(n).toBeLessThanOrEqual(9);
    expect(slid).toBeGreaterThanOrEqual(30);
  });

  test('滑行中往同方向按，就不滑了、照一般的走', () => {
    const w = new World();
    runRight(w);
    w.step();
    expect(w.h.state).toBe(HeroState.Slide);
    expect(w.step(['right'], ['right']).vx).toBe(HERO.walkSpeed);
    expect(w.h.state).toBe(HeroState.Walk);
  });

  test('滑行中出 X：出招照樣往前滑；招式出完還在滑就回到滑行，滑完才停，總距離不變', () => {
    const w = new World();
    runRight(w);
    const from = w.x;
    w.step();
    const out = w.step([], ['attack']);
    expect(w.h.attack?.move).toBe('x1');
    expect(out.vx).toBeGreaterThan(0);
    while (w.h.state === HeroState.Attack) expect(w.step().vx).toBeGreaterThan(0);
    expect(w.h.state).toBe(HeroState.Slide);
    while (w.h.state === HeroState.Slide) w.step();
    expect(w.h.state).toBe(HeroState.Idle);
    expect(Math.abs(w.x - from - HERO.brakeDistance)).toBeLessThan(10);
  });

  test('跑跳保持跑速；空中放開方向就停', () => {
    const w = new World();
    runRight(w);
    expect(w.step(['right'], ['jump']).vx).toBe(HERO.runSpeed);
    expect(w.step(['right', 'jump']).vx).toBe(HERO.runSpeed);
    expect(w.step(['jump']).vx).toBe(0);
    w.untilLanded();
    expect(w.h.state).toBe(HeroState.Idle);
  });
});

describe('滑行中起跳帶著滑行的速度', () => {
  /** 往右跑、放開方向滑了 n 個 tick */
  const sliding = (n: number) => {
    const w = new World();
    runRight(w);
    for (let i = 0; i < n; i++) w.step();
    return w;
  };
  /** 滑行中起跳，在空中過了幾個 tick */
  const drifting = (ticks = 5) => {
    const w = sliding(5);
    w.step(['jump'], ['jump']);
    for (let i = 0; i < ticks; i++) w.step(['jump']);
    expect(w.h.lastVx).toBeGreaterThan(HERO.walkSpeed);
    return w;
  };

  test('放開方向後按 Z（同一個 tick 也算）：空中一直保持那時的速度，落地接著滑到停', () => {
    for (const n of [0, 1, 10, 30]) {
      const w = sliding(n);
      const before = n ? w.h.slideV : HERO.runSpeed;
      const { vx } = w.step(['jump'], ['jump']);
      expect(w.h.state).toBe(HeroState.Air);
      expect(vx).toBeLessThanOrEqual(before);
      expect(vx).toBeGreaterThanOrEqual(before - w.h.slideDecel - 0.01);
      let last = vx;
      while (w.h.state === HeroState.Air) {
        expect(last).toBeCloseTo(vx);
        last = w.step(['jump']).vx;
      }
      expect(w.h.state).toBe(HeroState.Slide);
      const landed = w.x;
      while (w.h.state === HeroState.Slide) w.step();
      expect(w.h.state).toBe(HeroState.Idle);
      expect(w.x).toBeGreaterThan(landed);
    }
  });

  test('往左滑也一樣', () => {
    const w = new World();
    w.step([], ['left']);
    w.step([], ['left']);
    for (let i = 0; i < 20; i++) w.step(['left']);
    for (let i = 0; i < 5; i++) w.step();
    expect(w.step(['jump'], ['jump']).vx).toBeLessThan(-HERO.walkSpeed);
  });

  test('按著同方向起跳：不會比放開還慢，也不會低於走路的速度', () => {
    const fast = sliding(10);
    const v = fast.h.slideV;
    expect(fast.step(['right', 'jump'], ['right', 'jump']).vx).toBeGreaterThanOrEqual(v - fast.h.slideDecel - 0.01);
    const slow = sliding(45);
    expect(slow.h.slideV).toBeLessThan(HERO.walkSpeed);
    expect(slow.step(['right', 'jump'], ['right', 'jump']).vx).toBe(HERO.walkSpeed);
  });

  test('按著反方向起跳：立刻往回跳，不留動能', () => {
    const w = sliding(10);
    expect(w.step(['left', 'jump'], ['left', 'jump']).vx).toBe(-HERO.walkSpeed);
    expect(w.h).toMatchObject({ facing: -1, slideV: 0 });
    expect(w.step(['jump']).vx).toBeCloseTo(0);
  });

  test('空中按同方向再放開就停；按反方向以轉向的速度往回，放開也停', () => {
    const w = drifting();
    const v = w.h.lastVx;
    expect(w.step(['right', 'jump']).vx).toBeCloseTo(v);
    expect(w.step(['jump']).vx).toBeCloseTo(0);
    const back = drifting();
    expect(back.step(['left', 'jump']).vx).toBe(-HERO.airTurnSpeed);
    expect(back.step(['jump']).vx).toBeCloseTo(0);
  });

  test('二段跳帶著動能', () => {
    const w = drifting(10);
    const v = w.h.lastVx;
    expect(w.step(['jump'], ['jump']).vx).toBeCloseTo(v);
    expect(w.h.doubleJumped).toBe(true);
  });

  test('空中 X 帶著動能揮完接著飄；被敵人的間距擋住就結束，揮完不會撞進去', () => {
    const free = drifting(2);
    const v = free.h.lastVx;
    expect(free.step([], ['attack']).vx).toBeCloseTo(v);
    while (free.h.attack && !free.onGround) free.step();
    expect(free.h.slideV).toBeCloseTo(v);

    const w = drifting(2);
    const near = w.x + hitboxes.hurtbox.x + hitboxes.hurtbox.w + 60;
    w.enemies = [{ id: 'a', box: { left: near, right: near + 120, top: -2000, bottom: 0 }, vx: 0 }];
    w.step([], ['attack']);
    for (let i = 0; i < 80; i++) w.step();
    expect(w.h.slideV).toBe(0);
    expect(w.x + hitboxes.hurtbox.x + hitboxes.hurtbox.w).toBeLessThanOrEqual(near - X_SPACING.gap + 0.01);
  });

  test('空中反方向出 X：轉身，動能不留', () => {
    const w = drifting(2);
    expect(w.step(['left'], ['attack']).vx).toBe(-HERO.airTurnSpeed);
    expect(w.h.slideV).toBe(0);
  });

  test('空中放技能、受擊、撞牆後沒有動能', () => {
    for (const key of ['dash', 'superA', 'superS', 'superD'] as Button[]) {
      const w = drifting();
      w.h.mp = 300;
      w.step([], [key]);
      expect(w.h.attack).not.toBeNull();
      expect(w.h.slideV).toBe(0);
    }
    const hurt = drifting();
    hurtHero(hurt.h, 50, -1);
    expect(hurt.h.slideV).toBe(0);
    const wall = drifting();
    wall.wallRight = wall.x + 5;
    for (let i = 0; i < 3; i++) wall.step(['jump']);
    expect(wall.h.slideV).toBe(0);
    expect(wall.step(['jump']).vx).toBeCloseTo(0);
  });

  /** 在平台上滑行，下一個 tick 腳下就沒有地面 */
  const slidingOff = () => {
    const w = sliding(5);
    w.y = -400;
    return w;
  };

  test('滑出平台邊緣：帶著速度往下掉，落地接著滑；馬上按 Z 還是一般跳，也帶著速度', () => {
    const w = slidingOff();
    const v = w.h.slideV;
    w.step();
    const { vx } = w.step();
    expect(w.h.state).toBe(HeroState.Air);
    expect(vx).toBeGreaterThan(v - 3 * w.h.slideDecel);
    expect(w.step().vx).toBeCloseTo(vx);
    expect(w.step([], ['jump']).vx).toBeCloseTo(vx);
    expect(w.h.doubleJumped).toBe(false);
    w.untilLanded();
    expect(w.h.state).toBe(HeroState.Slide);
  });

  test('按著反方向滑出平台邊緣：不帶速度', () => {
    const w = slidingOff();
    w.step(['left']);
    w.step(['left']);
    expect(w.h).toMatchObject({ state: HeroState.Air, slideV: 0 });
    expect(w.h.lastVx).toBe(-HERO.walkSpeed);
  });

  test('走、跑出平台邊緣再放開方向：照舊直直往下掉', () => {
    for (const press of [(w: World) => void w.step(['right'], ['right']), runRight]) {
      const w = new World();
      press(w);
      w.y = -400;
      w.step(['right']);
      w.step(['right']);
      expect(w.h.state).toBe(HeroState.Air);
      expect(w.step().vx).toBeCloseTo(0);
    }
  });

  test('跑＋X 之後在收招按 Z：還在滑就帶著剩下的速度', () => {
    const w = new World();
    runRight(w);
    w.step([], ['attack']);
    while (phaseOf(w.h) !== 'recovery') w.step();
    const v = w.h.slideV;
    const out = w.step([], ['jump']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(out.vx).toBeGreaterThan(v - w.h.slideDecel - 0.01);
  });
});

describe('X2、X3 往前踏', () => {
  /** 按著 held 一路接到 X3 出完，記下每一招期間的水平位移 */
  function comboMoves(w: World, held: Button[] = []) {
    const moved: Record<string, number> = { x1: 0, x2: 0, x3: 0 };
    const x = { from: w.x };
    for (let i = 0; i < 200; i++) {
      const before = w.x;
      w.step(held, i % 4 === 0 && w.h.attack?.move !== 'x3' ? ['attack'] : []);
      const move = w.h.attack?.move;
      if (!move) break;
      moved[move] += w.x - before;
    }
    return { moved, total: w.x - x.from };
  }

  test('X2、X3 在揮砍期間往前，X3 比 X2 遠、合計一個地板方格；X1 不動', () => {
    const w = new World();
    w.step([], ['attack']);
    const { moved } = comboMoves(w);
    expect(moved.x1).toBeCloseTo(0);
    expect(moved.x2).toBeCloseTo(HERO.lunge.x2);
    expect(moved.x3).toBeCloseTo(HERO.lunge.x3);
    expect(HERO.lunge.x3).toBeGreaterThan(HERO.lunge.x2);
    expect(HERO.lunge.x2 + HERO.lunge.x3).toBe(240);
  });

  test('往前踏先快後慢：判定開始前 5 tick 才起步，之後只減不增，判定結束時剛好停下；地面與空中都一樣', () => {
    for (const air of [false, true]) {
      const w = new World();
      if (air) {
        w.step(['jump'], ['jump']);
        for (let i = 0; i < 8; i++) w.step(['jump']);
      }
      const vx: Record<string, number[]> = { x1: [], x2: [], x3: [] };
      w.step(['jump'], ['attack']);
      for (let i = 0; i < 200 && w.h.attack && phaseOf(w.h); i++) {
        const out = w.step(['jump'], i % 4 === 0 && w.h.attack.move !== 'x3' ? ['attack'] : []);
        const phase = phaseOf(w.h);
        if (w.h.attack && phase !== 'recovery') vx[w.h.attack.move].push(out.vx);
      }
      expect(vx.x3.slice(0, 5)).toEqual(Array(5).fill(0));
      for (const [move, v] of [['x2', vx.x2], ['x3', vx.x3.slice(5)]] as const) {
        expect(v).toHaveLength(15);
        expect(v.reduce((a, b) => a + b, 0) / TICK_HZ).toBeCloseTo(HERO.lunge[move]);
        for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThan(v[i - 1]);
        // 停下的那個 tick 不會瞬間煞住
        expect(v.at(-1)).toBeGreaterThan(0);
        expect(v.at(-1)).toBeLessThanOrEqual(100);
      }
    }
  });

  test('面向左時往左踏', () => {
    const w = new World();
    w.step([], ['left']);
    w.step([], ['attack']);
    const { moved } = comboMoves(w);
    expect(moved.x2).toBeCloseTo(-HERO.lunge.x2);
    expect(moved.x3).toBeCloseTo(-HERO.lunge.x3);
  });

  test('空中的 X2、X3 也往前，揮砍期間不受一般重力', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    let checked = 0;
    const moved: Record<string, number> = { x1: 0, x2: 0, x3: 0 };
    for (let i = 0; i < 200 && w.h.attack; i++) {
      const before = w.x;
      const out = w.step(['jump'], i % 4 === 0 && w.h.attack.move !== 'x3' ? ['attack'] : []);
      const a = w.h.attack;
      if (!a) break;
      moved[a.move] += w.x - before;
      if (activeFrame(w.h) === null && heroView(w.h).frame?.endsWith('_00') && !a.landed) {
        // 預備格：垂直速度由邏輯算，不受一般重力
        expect(out.gravity).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(moved.x1).toBeCloseTo(0);
    expect(moved.x2).toBeCloseTo(HERO.lunge.x2);
    expect(moved.x3).toBeCloseTo(HERO.lunge.x3);
  });

  test('跑＋X 按著方向接 X2：滑行和往前的速度相加', () => {
    const w = new World();
    runRight(w);
    w.step(['right'], ['attack']);
    w.step(['right'], ['attack']);
    let out = w.step(['right']);
    while (w.h.attack?.move !== 'x2') out = w.step(['right']);
    expect(w.h.slideV).toBeGreaterThan(0);
    expect(out.vx).toBeCloseTo(w.h.slideV + X2_START);
  });
});

describe('X 出招時和前方的敵人保持間距', () => {
  /** 腳底在 x、hurtbox 半寬 half（小兵 66、重甲兵 88）、高 140 的敵人；vx 是它的水平速度 */
  const foe = (x: number, half = 66, vx = 0): XFoe => ({ id: `at${x}`, box: { left: x - half, right: x + half, top: -140, bottom: 0 }, vx });
  /** 主角 hurtbox 前緣（面向右）到敵人近緣的距離 */
  const gapTo = (w: World, e: XFoe) => e.box.left - toWorld(hitboxes.hurtbox, w.x, w.y, 1).right;
  const GRUNT_SPEED = ENEMIES.grunt.speed;

  test('往前只走到和前方的敵人剩一段間距為止', () => {
    const w = new World();
    // 小兵近緣在 134：主角 hurtbox 前緣是 34，間距 100，比 X2＋X3 的往前（240）短
    const e = foe(200);
    w.enemies = [e];
    w.step([], ['attack']);
    for (let i = 0; i < 200 && w.h.state === HeroState.Attack; i++) w.step([], i % 4 === 0 && w.h.attack?.move !== 'x3' ? ['attack'] : []);
    expect(gapTo(w, e)).toBeCloseTo(X_SPACING.gap);
  });

  test('前方的敵人走近時往後退，每 tick 不超過推力上限，間距不小於設定', () => {
    const w = new World();
    // 小兵以 120 px/s 走近，從間距 30 開始；主角只出 X1（不往前）
    let e = foe(34 + 30 + 66, 66, -GRUNT_SPEED);
    w.enemies = [e];
    w.step([], ['attack']);
    const steps: number[] = [];
    let minGap = Infinity;
    while (w.h.state === HeroState.Attack) {
      const before = w.x;
      w.step();
      steps.push(w.x - before);
      e = foe(e.box.left + 66 - GRUNT_SPEED / TICK_HZ, 66, -GRUNT_SPEED);
      w.enemies = [e];
      minGap = Math.min(minGap, gapTo(w, e));
    }
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-X_SPACING.pushSpeed / TICK_HZ - 1e-9);
    expect(steps.some((s) => s < 0)).toBe(true);
    expect(minGap).toBeGreaterThanOrEqual(X_SPACING.gap);
  });

  test('跑＋X 被前方的敵人擋住時滑行結束：招式結束後不再往前滑', () => {
    const w = new World();
    runRight(w);
    // 小兵近緣在主角 hurtbox 前緣前方 60 px：滑行幾個 tick 就到間距
    const e = foe(w.x + 34 + 60 + 66);
    w.enemies = [e];
    w.step([], ['attack']);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.h.slideV).toBe(0);
    expect(w.h.state).toBe(HeroState.Idle);
    const stopped = w.x;
    for (let i = 0; i < 10; i++) w.step();
    expect(w.x).toBe(stopped);
    expect(gapTo(w, e)).toBeCloseTo(X_SPACING.gap);
  });

  test('出招結束後不再保持間距：自己走得進敵人', () => {
    const w = new World();
    w.enemies = [foe(34 + X_SPACING.gap + 66)];
    w.step([], ['attack']);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
  });
});

describe('撞牆終止滑行', () => {
  test('停止奔跑的滑行往前撞到牆就停下，回到待機', () => {
    const w = new World();
    runRight(w);
    // 牆在前方 5 px：滑行的第一步（約 9.6 px）就撞到
    w.wallRight = w.x + 5;
    w.step();
    expect(w.h.state).toBe(HeroState.Slide);
    let n = 0;
    while (w.h.state === HeroState.Slide && n < 100) {
      w.step();
      n++;
    }
    // 第一步就撞到牆，下一個 tick 滑行結束
    expect(n).toBeLessThanOrEqual(2);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.slideV).toBe(0);
    expect(w.x).toBe(w.wallRight);
  });

  test('往左滑撞到左邊的牆也一樣', () => {
    const w = new World();
    w.step([], ['left']);
    w.step([], ['left']);
    for (let i = 0; i < 20; i++) w.step(['left']);
    w.wallLeft = w.x - 5;
    w.step();
    w.step();
    w.step();
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.x).toBe(w.wallLeft);
  });

  test('出招帶著的滑行撞到牆就停下，招式照常做完', () => {
    const w = new World();
    runRight(w);
    w.wallRight = w.x + 5;
    w.step(['right'], ['attack']);
    w.step(['right']);
    w.step(['right']);
    expect(w.h.attack?.move).toBe('x1');
    expect(w.h.slideV).toBe(0);
    expect(w.step(['right']).vx).toBe(0);
  });

  test('背後有牆不影響往前滑', () => {
    const w = new World();
    runRight(w);
    w.wallLeft = w.x;
    w.step();
    const out = w.step();
    expect(w.h.state).toBe(HeroState.Slide);
    expect(out.vx).toBeGreaterThan(0);
  });
});

describe('單向平台與 coyote time', () => {
  /** 站在離地 height 的平台上 */
  const standOn = (height = 200) => {
    const w = new World();
    w.y = w.floorY = -height;
    idle(w, 2);
    return w;
  };
  /** 在平台上往右走，走到平台盡頭：物理已經掉出邊緣，邏輯還沒看到 */
  const leaveEdge = () => {
    const w = standOn();
    w.step(['right']);
    w.floorY = 0;
    w.step(['right']);
    return w;
  };
  const JUMP = launchSpeed(HERO.jumpHeight, HERO.gravity);

  test('站在單向平台上 ↓＋Z：往下穿過、不起跳', () => {
    const w = standOn();
    expect(w.step(['down'], ['jump']).dropThrough).toBe(true);
    expect(w.h.state).toBe(HeroState.Air);
    w.untilLanded(['down']);
    expect(w.y).toBe(0);
    expect(w.top).toBeGreaterThanOrEqual(-200);
  });

  test('在地面 ↓＋Z 照常起跳', () => {
    const w = new World();
    const out = w.step(['down', 'jump'], ['jump']);
    expect(out.dropThrough).toBeUndefined();
    expect(out.vy).toBe(-JUMP);
    w.untilLanded(['jump']);
    expect(Math.abs(-w.top - HERO.jumpHeight)).toBeLessThanOrEqual(1);
  });

  test('走出平台邊緣就進入空中往下掉', () => {
    const w = leaveEdge();
    w.step(['right']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.vy).toBeGreaterThan(0);
    w.untilLanded(['right']);
    expect(w.y).toBe(0);
    expect(w.h.state).toBe(HeroState.Walk);
  });

  test('走出平台邊緣後 coyoteMs 內按 Z 是一般跳，之後是二段跳', () => {
    /** 掉出邊緣後的第 k 個 tick 按 Z */
    const jumpAt = (k: number) => {
      const w = leaveEdge();
      idle(w, k - 1);
      const out = w.step([], ['jump']);
      return { vy: out.vy, doubleJumped: w.h.doubleJumped };
    };
    const n = ticks(HERO.coyoteMs);
    expect(jumpAt(1)).toEqual({ vy: -JUMP, doubleJumped: false });
    expect(jumpAt(n)).toEqual({ vy: -JUMP, doubleJumped: false });
    expect(jumpAt(n + 1)).toEqual({ vy: -launchSpeed(HERO.doubleJumpHeight, HERO.gravity), doubleJumped: true });
  });

  test('coyote time 的一般跳之後，還能再二段跳一次', () => {
    const w = leaveEdge();
    w.step([], ['jump']);
    while (w.vy < 0) w.step(['jump']);
    w.step(['jump'], ['jump']);
    expect(w.h.doubleJumped).toBe(true);
  });

  test('地面招式被帶出平台邊緣：照一般重力往下掉、招式做完，做完時在空中就回到空中狀態', () => {
    const w = standOn(800);
    w.step([], ['attack']);
    w.floorY = 0;
    for (let i = 1; i < X1.startup + X1.active + X1.recovery; i++) w.step();
    expect(w.h.attack?.move).toBe('x1');
    expect(w.y).toBeGreaterThan(-800);
    w.step();
    expect(w.h.state).toBe(HeroState.Air);
    w.untilLanded();
    expect(w.y).toBe(0);
  });
});

describe('MP 自然回復與道具', () => {
  test('MP 每秒回 2 點，到上限就停', () => {
    const w = new World();
    idle(w, TICK_HZ);
    expect(w.h.mp).toBe(HERO.mpPerSecond);
    expect(HERO.mpPerSecond).toBe(2);
    w.h.mp = HERO.mpMax - 1;
    idle(w, TICK_HZ);
    expect(w.h.mp).toBe(HERO.mpMax);
  });

  test('出招中照樣回 MP', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['attack']);
    for (let i = 1; i < TICK_HZ; i++) w.step(i % 10 ? [] : ['attack'], i % 10 ? [] : ['attack']);
    expect(w.h.mp).toBe(102);
  });

  test('死亡時不回 MP', () => {
    const w = new World();
    w.h.mp = 100;
    hurtHero(w.h, HERO.hpMax, 1);
    expect(w.h.state).toBe(HeroState.Dead);
    idle(w, TICK_HZ);
    expect(w.h.mp).toBe(100);
  });

  test('道具：HP +300、MP +100，超過上限的部分捨去，滿了也照吃', () => {
    const h = newHero(MOVES);
    h.hp = 500;
    expect(eatItem(h, 'hp')).toBe(true);
    expect(h.hp).toBe(800);
    expect(eatItem(h, 'hp')).toBe(true);
    expect(h.hp).toBe(HERO.hpMax);
    expect(eatItem(h, 'hp')).toBe(true);
    h.mp = 250;
    expect(eatItem(h, 'mp')).toBe(true);
    expect(h.mp).toBe(HERO.mpMax);
  });

  test('死亡時碰到道具不吃', () => {
    const h = newHero(MOVES);
    hurtHero(h, HERO.hpMax, 1);
    expect(eatItem(h, 'hp')).toBe(false);
    expect(h.hp).toBe(0);
  });
});

describe('待機與打盹', () => {
  const DOZE = ticks(HERO.dozeMs);
  /** 在地面站著不動到打盹 */
  const dozing = () => {
    const w = new World();
    idle(w, DOZE);
    return w;
  };

  test('在地面待機、不動 10 秒就打盹；按了鍵就重算', () => {
    const w = new World();
    idle(w, DOZE - 1);
    expect(w.h.state).toBe(HeroState.Idle);
    w.step(['left'], ['left']);
    idle(w, DOZE - 1);
    expect(w.h.state).toBe(HeroState.Idle);
    w.step();
    expect(w.h.state).toBe(HeroState.Doze);
    // 先播打盹轉場，播完才是打盹循環
    expect(heroView(w.h).anim).toBe('hero/doze_in');
    idle(w, 50);
    expect(heroView(w.h)).toEqual({ anim: 'hero/doze' });
  });

  test('打盹中按 → 先驚醒（約 170 ms，期間不動），驚醒後照按著的方向走', () => {
    const w = dozing();
    w.step(['right'], ['right']);
    expect(w.h.state).toBe(HeroState.Wake);
    for (let i = 1; i < WAKE; i++) expect(w.step(['right']).vx).toBe(0);
    w.step(['right']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
    expect(w.h.state).toBe(HeroState.Walk);
  });

  test('打盹中按 Z：驚醒後才起跳（按鍵留到驚醒後執行）', () => {
    const w = dozing();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < WAKE; i++) w.step();
    expect(w.y).toBe(0);
    w.step();
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.vy).toBeLessThan(0);
  });

  test('打盹中被打直接受擊', () => {
    const w = dozing();
    expect(hurtHero(w.h, 50, -1)).toBe(true);
    expect(w.h.state).toBe(HeroState.Hurt);
  });
});

describe('C 裂空刃', () => {
  test('MP 不夠時按 C：不發動、不扣 MP，MP 條閃一下', () => {
    const w = new World();
    w.h.mp = DASH.cost - 1;
    w.step([], ['dash']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.mp).toBe(DASH.cost - 1);
    expect(w.h.mpFlash).toBeGreaterThan(0);
  });

  test('消耗 10 MP；預備不動，判定期間往前 720 px，等速 2160 px/s，收招不動，做完回到待機', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['dash']);
    expect(move(w)).toBe('c_dash');
    expect(w.h.mp).toBe(100 - DASH.cost);
    const xs = [w.x];
    while (w.h.state === HeroState.Attack) xs.push((w.step(), w.x));
    expect(xs.slice(0, C.startup)).toEqual(Array(C.startup).fill(0));
    for (let n = 1; n <= C.active; n++) expect(xs[C.startup + n - 1]).toBeCloseTo(dashedPx(n));
    expect(dashedPx(1) * TICK_HZ).toBe(2160);
    expect(xs[C.startup + C.active - 1]).toBeCloseTo(DASH.distance);
    expect(w.x).toBeCloseTo(DASH.distance);
    expect(xs.length).toBe(C.startup + C.active + C.recovery + 1);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('面向左時往左突進；按著方向按 C 就轉向那邊', () => {
    const w = new World();
    w.h.mp = 100;
    w.step(['left'], ['dash']);
    expect(w.h.facing).toBe(-1);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.x).toBeCloseTo(-DASH.distance);
  });

  test('突刺（判定期間）無敵；預備與收招照常會被打', () => {
    const startup = new World();
    startup.h.mp = 100;
    startup.step([], ['dash']);
    expect(hurtHero(startup.h, 50, -1)).toBe(true);

    const w = new World();
    w.h.mp = 100;
    w.step([], ['dash']);
    while (!activeFrame(w.h)) w.step();
    for (let i = 0; i < C.active; i++, w.step()) expect(hurtHero(w.h, 50, -1)).toBe(false);
    expect(activeFrame(w.h)).toBeNull();
    expect(hurtHero(w.h, 50, -1)).toBe(true);
  });

  test('途中撞牆：只突進到牆前', () => {
    const w = new World();
    w.wallRight = 100;
    w.h.mp = 100;
    w.step([], ['dash']);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.x).toBeCloseTo(100);
  });

  test('空中 C：預備與突刺期間不受重力、高度不變，收招期間下落；每次離地 1 次，落地後重置', () => {
    const w = new World();
    w.h.mp = 100;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['dash']);
    expect(w.h.attack).toMatchObject({ move: 'c_dash', air: true });
    const y = w.y;
    for (let i = 1; i < C.startup + C.active; i++) {
      w.step(['jump']);
      expect(w.y).toBe(y);
    }
    w.step();
    w.step();
    expect(w.y).toBeGreaterThan(y);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.h.state).toBe(HeroState.Air);
    // 同一次離地再按 C：沒反應、不扣 MP
    const mp = w.h.mp;
    w.step([], ['dash']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.h.mp).toBe(mp);
    w.untilLanded();
    w.step([], ['dash']);
    expect(move(w)).toBe('c_dash');
  });

  test('地面 C 衝出平台邊緣：高度不變、衝完全程，收招才往下掉；那次離地還有二段跳和空中 C', () => {
    const w = new World();
    w.y = w.floorY = -400;
    dashed(5, w);
    w.floorY = 0;
    // 離開地面的那個 tick 才知道腳下空了，下一個 tick 就回到原本的高度
    w.step();
    while (phaseOf(w.h) === 'active') {
      w.step();
      if (phaseOf(w.h) === 'active') expect(w.y).toBeCloseTo(-400);
    }
    expect(w.x).toBeCloseTo(DASH.distance);
    w.step();
    expect(w.y).toBeGreaterThan(-400);
    while (w.h.state === HeroState.Attack) w.step();
    expect(w.x).toBeCloseTo(DASH.distance);
    expect(w.h).toMatchObject({ state: HeroState.Air, doubleJumped: false, airDashUsed: false, airSpeed: HERO.walkSpeed });
  });

  test('X 的收招可被 C 取消：收招中按 C 馬上發動', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['attack']);
    const at = X1.startup + X1.active + 2;
    const moves = trace(w, [], { [at]: ['dash'] });
    expect(moves[at - 1]).toBe('x1');
    expect(moves[at]).toBe('c_dash');
  });

  test('X 的預備或判定中按 C：記下來，進入收招才取消', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['attack']);
    const moves = trace(w, [], { 1: ['dash'] });
    // trace 的第 i 步是 X1 的第 i＋1 tick；收招從第 X1.startup＋X1.active tick 開始
    expect(moves.indexOf('c_dash')).toBe(X1.startup + X1.active - 1);
  });

  test('XXX 的小硬直（X3 的收招）也能被 C 取消', () => {
    const w = new World();
    w.h.mp = 100;
    toX3(w);
    const at = X3.startup + X3.active + 3;
    const moves = trace(w, [], { [at]: ['dash'] });
    expect(moves[at - 1]).toBe('x3');
    expect(moves[at]).toBe('c_dash');
  });

  test('MP 不夠時 X 預備中按的 C 不發動，X 照常做完', () => {
    const w = new World();
    w.h.mp = DASH.cost - 1;
    w.step([], ['attack']);
    const moves = trace(w, [], { 1: ['dash'] });
    expect(moves.includes('c_dash')).toBe(false);
    expect(moves.length).toBe(X1.startup + X1.active + X1.recovery);
    expect(w.h.mp).toBe(DASH.cost - 1);
  });

  test('C 的收招不能取消：收招中按 C 或 X，要等收招結束才生效', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['dash']);
    const at = C.startup + C.active + 2;
    const ts: number[] = [];
    for (let i = 0; i < C.startup + C.active + C.recovery - 1; i++) {
      w.step([], i === at ? ['dash'] : []);
      ts.push(w.h.attack!.t);
    }
    // 出招經過的 tick 沒有重來：沒有被新的 C 取消
    expect(ts).toEqual(ts.map((_, i) => i + 1));

    const x = new World();
    x.h.mp = 100;
    x.step([], ['dash']);
    const moves = trace(x, [], { [at]: ['attack'] });
    // 收招結束時預先輸入還沒過期才接 X1
    expect(moves.indexOf('x1')).toBe(C.startup + C.active + C.recovery - 1);
  });
});

/** 突刺每個 tick 往前多少 px */
/** 出 C，做到突刺已經往前 n 個 tick */
const dashed = (n: number, w = new World()) => {
  w.h.mp = 100;
  w.step([], ['dash']);
  while (w.h.attack!.t < C.startup + n - 1) w.step();
  return w;
};

describe('突刺中按 X 接斬擊', () => {
  test('突刺的每個 tick 按 X：當下停住出 X1，不做 C 的收招，接得上 X2', () => {
    for (let n = 1; n < C.active; n++) {
      const w = dashed(n);
      const from = w.x;
      expect(w.step([], ['attack']).vx).toBe(0);
      expect(w.h).toMatchObject({ state: HeroState.Attack, facing: 1, attack: { move: 'x1', air: false, t: 0 } });
      w.step([], ['attack']);
      while (move(w) === 'x1') w.step();
      expect(move(w)).toBe('x2');
      // X1 自己沒有往前的位移
      expect(w.x - from).toBeLessThan(24);
    }
  });

  test('按著反方向、或和 X 一起點一下反方向：往反方向揮；按著前方就往前揮', () => {
    for (const [held, facing] of [[['left'], -1], [['right'], 1]] as [Button[], number][]) {
      const w = dashed(5);
      w.step(held, ['attack']);
      expect(w.h).toMatchObject({ facing, attack: { move: 'x1' } });
    }
  });

  /** 突刺 n 個 tick 後按 on＋X，穿過去的途中按著 hold；回傳出 X1 的那一刻，和 X1 有沒有打中 */
  const cross = (kind: 'grunt' | 'heavy' | 'horned_rabbit' | 'big_slime' | 'rabbit_chief' | 'void_rabbit' | 'slime_king', n: number, on: Button[], hold: Button[]) => {
    const w = new World();
    const { hurtbox } = hitboxes.enemies[kind];
    w.foe = toWorld(hurtbox, 100 - hurtbox.x, 0, 1);
    w.enemies = [{ id: 'foe', box: w.foe, vx: 0 }];
    dashed(n, w);
    w.step(on, ['attack']);
    let passed = false;
    while (move(w) === 'c_dash') {
      passed = true;
      w.step(hold);
    }
    expect(move(w)).toBe('x1');
    const clear = !overlaps(toWorld(hitboxes.hurtbox, w.x, w.y, w.h.facing), w.foe);
    const facing = w.h.facing;
    while (!activeFrame(w.h)) w.step();
    return { passed, clear, facing, hits: overlaps(toWorld(hitboxes.attacks.x_slash, w.x, w.y, w.h.facing), w.foe) };
  };
  const KINDS = ['grunt', 'heavy', 'horned_rabbit', 'big_slime', 'rabbit_chief', 'void_rabbit', 'slime_king'] as const;

  test.each(KINDS)('碰著 %s 時按反方向＋X（按住、點一下、途中才按）：穿過去才停，回頭打中牠；沒按就維持原方向', (kind) => {
    let passed = 0;
    for (let n = 1; n < C.active; n++) {
      for (const [on, hold] of [[['left'], ['left']], [['left'], []], [[], ['left']]] as [Button[], Button[]][]) {
        const r = cross(kind, n, on, hold);
        expect(r.clear).toBe(true);
        if (!r.passed) continue;
        passed++;
        expect(r).toMatchObject({ facing: -1, hits: true });
      }
      expect(cross(kind, n, [], [])).toMatchObject({ clear: true, facing: 1 });
    }
    expect(passed).toBeGreaterThan(0);
  });

  /** 和連段時一樣，隔著 X 的間距面向一隻敵人出 C，第 at 個 tick 按 on＋X（0＝不按），做到離開 C 為止；敵人每秒走近 speed px */
  const facing = (kind: (typeof KINDS)[number], at: number, { on = [], speed = 0, air = false }: { on?: Button[]; speed?: number; air?: boolean } = {}) => {
    const w = new World();
    w.h.mp = 100;
    if (air) {
      w.step(['jump'], ['jump']);
      for (let i = 0; i < 6; i++) w.step(['jump']);
    }
    const { hurtbox } = hitboxes.enemies[kind];
    const from = w.x;
    let x = from + hitboxes.hurtbox.x + hitboxes.hurtbox.w + X_SPACING.gap - hurtbox.x;
    const place = () => {
      w.foe = toWorld(hurtbox, x, 0, 1);
      w.enemies = [{ id: 'foe', box: w.foe, vx: -speed }];
    };
    place();
    w.step([], ['dash']);
    for (let t = 1; move(w) === 'c_dash'; t++) {
      x -= speed / TICK_HZ;
      place();
      w.step(t === at ? on : [], t === at ? ['attack'] : []);
    }
    return { w, moved: w.x - from, clear: !overlaps(toWorld(hitboxes.hurtbox, w.x, w.y, w.h.facing), w.foe!), hits: overlaps(toWorld(hitboxes.attacks.x_slash, w.x, w.y, w.h.facing), w.foe!) };
  };
  /** 打中是突刺的第一個 tick；命中停頓中按的 X 由下一個 tick 處理 */
  const LAST = C.startup + 1;

  test.each(KINDS)('連段中面對 %s 出 C，到命中停頓結束前任何時候按 X：停在原地接 X1，打得到、不碰到牠', (kind) => {
    for (let at = 1; at <= LAST; at++) {
      for (const air of [false, true]) {
        const r = facing(kind, at, { air });
        // 太矮的敵人在腳下：擋不到、也砍不到
        if (air && r.w.y < hitboxes.enemies[kind].hurtbox.y) continue;
        expect(move(r.w), `${at}`).toBe('x1');
        expect(r.moved, `${at}`).toBeCloseTo(0);
        expect(r, `${at}`).toMatchObject({ clear: true, hits: true });
      }
      // 敵人走過來：跟著退，一樣不會穿過去
      const r = facing(kind, at, { speed: 300 });
      expect(r.moved, `${at}`).toBeLessThanOrEqual(0.01);
      expect(r, `${at}`).toMatchObject({ clear: true, hits: true });
    }
  });

  test.each(KINDS)('面對 %s 出 C 不按 X：打中後衝過去，距離、時間都不變；按反方向＋X 是穿過去回頭砍', (kind) => {
    const { w, moved } = facing(kind, 0);
    expect(moved).toBeCloseTo(DASH.distance);
    expect(w.h.tick).toBe(facing('grunt', 0).w.h.tick);
    for (let at = 1; at <= LAST; at++) {
      const r = facing(kind, at, { on: ['left'] });
      expect(r.moved, `${at}`).toBeGreaterThan(100);
      expect(r.w.h.facing).toBe(-1);
      expect(r, `${at}`).toMatchObject({ clear: true, hits: true });
    }
  });

  test.each(KINDS)('離遠一點對 %s 出 C：打中的那一刻還沒碰到牠，下一個 tick 按 X 就在原地接 X1、打得到；按反方向＋X 是穿過去回頭砍', (kind) => {
    const { hurtbox } = hitboxes.enemies[kind];
    for (let gap = X_SPACING.gap; gap < 500; gap += 7) {
      for (const on of [[], ['left']] as Button[][]) {
        const w = new World();
        w.h.mp = 100;
        w.foe = toWorld(hurtbox, hitboxes.hurtbox.x + hitboxes.hurtbox.w + gap - hurtbox.x, 0, 1);
        // 這裡的落點固定是 720 px，不會避開敵人：只看衝得過去的距離
        if (on.length && w.foe.right > DASH.distance - 100) continue;
        w.enemies = [{ id: 'foe', box: w.foe, vx: 0 }];
        w.step([], ['dash']);
        while (!activeFrame(w.h) || !overlaps(toWorld(hitboxes.attacks.c_dash, w.x, w.y, 1), w.foe)) w.step();
        const at = w.x;
        w.step(on, ['attack']);
        while (move(w) === 'c_dash') w.step();
        const facing = on.length ? -1 : 1;
        expect(w.h, `${gap}`).toMatchObject({ facing, attack: { move: 'x1' } });
        if (facing > 0) expect(w.x, `${gap}`).toBe(at);
        else expect(w.x, `${gap}`).toBeGreaterThan(w.foe.right);
        expect(overlaps(toWorld(hitboxes.hurtbox, w.x, w.y, facing), w.foe), `${gap}`).toBe(false);
        expect(overlaps(toWorld(hitboxes.attacks.x_slash, w.x, w.y, facing), w.foe), `${gap}`).toBe(true);
      }
    }
  });

  /** X3 的第 c 個 tick 按 C、第 x 個 tick 按 X（0＝和 X3 同一個 tick），做到離開 X3 與 C 為止；回傳突刺了幾個 tick */
  const early = (c: number, x: number, setup: (w: World) => void = () => {}) => {
    const w = new World();
    w.h.mp = 100;
    setup(w);
    w.step([], ['attack']);
    while (move(w) !== 'x3') w.step([], ['attack']);
    w.h.buffer.length = 0;
    let active = 0;
    for (let t = 1; move(w) === 'x3' || move(w) === 'c_dash'; t++) {
      w.step([], [...(t === c ? ['dash' as const] : []), ...(t === x ? ['attack' as const] : [])]);
      if (move(w) === 'c_dash' && phaseOf(w.h) === 'active') active++;
    }
    return { w, active };
  };

  test('X3 揮砍中就先按好 C、再按 X：不管多早按，突刺 1 個 tick 就接 X1', () => {
    for (let c = 1; c <= 20; c++) {
      for (let x = c; x <= 20; x++) {
        const { w, active } = early(c, x);
        expect(move(w), `${c} ${x}`).toBe('x1');
        expect(active, `${c} ${x}`).toBe(1);
      }
    }
  });

  test('比 C 早按、已經過期的 X 不算：照樣衝完全程', () => {
    const { active } = early(15, 1);
    expect(active).toBe(C.active);
  });

  test('先按好 C、X 但 MP 不夠：不出 C，X3 照常做完', () => {
    const { w, active } = early(5, 6, (v) => { v.h.mp = 0; });
    expect(active).toBe(0);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('預備中先按 X：突刺 1 個 tick 後出 X1', () => {
    for (let at = 1; at <= C.startup; at++) {
      const w = new World();
      w.h.mp = 100;
      const moves = trace((w.step([], ['dash']), w), [], { [at - 1]: ['attack'] });
      expect(moves.indexOf('x1')).toBe(C.startup);
    }
    const w = dashed(1);
    expect(w.x).toBeCloseTo(dashedPx(1));
  });

  test('C 和 X 一起按：只出 X1，之後不會再出 C', () => {
    const w = dashed(5);
    w.step([], ['dash', 'attack']);
    expect(move(w)).toBe('x1');
    while (w.h.attack) {
      w.step();
      expect(move(w)).not.toBe('c_dash');
    }
  });

  /** 起跳後在空中出 C，做到突刺 5 個 tick */
  const airDashed = (used = false) => {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 12; i++) w.step(['jump']);
    w.h.airAttackUsed = used;
    return dashed(5, w);
  };

  test('空中：出空中 X1，水平不沿用突刺的速度', () => {
    const w = airDashed();
    const { x } = w;
    w.step([], ['attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    while (move(w) === 'x1') w.step();
    expect(w.x).toBeCloseTo(x);
    expect(w.h.airAttackUsed).toBe(true);
  });

  test('空中 X 用過了：按 X 不會停下突刺', () => {
    const w = airDashed(true);
    const { x } = w;
    w.step([], ['attack']);
    while (move(w) === 'c_dash') w.step();
    expect(w.x - x).toBeCloseTo(DASH.distance - dashedPx(5));
    expect(w.h.state).toBe(HeroState.Air);
  });

  test('地面出的 C 衝出平台邊緣後按 X：出空中 X1', () => {
    const w = new World();
    w.y = w.floorY = -400;
    dashed(5, w);
    w.floorY = 0;
    for (let i = 0; i < 3; i++) w.step();
    const { x } = w;
    w.step([], ['attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    while (move(w) === 'x1') w.step();
    expect(w.x).toBeCloseTo(x);
  });
});

describe('突刺中按 C 停下', () => {
  test('突刺的每個 tick 按 C：當下停住，收招照做，不會再出一次 C', () => {
    for (let n = 1; n < C.active; n++) {
      const w = dashed(n);
      const from = w.x;
      expect(from).toBeCloseTo(dashedPx(n));
      expect(w.step([], ['dash']).vx).toBe(0);
      expect(phaseOf(w.h)).toBe('recovery');
      for (let i = 1; i < C.recovery; i++) {
        w.step();
        expect(move(w)).toBe('c_dash');
      }
      w.step();
      expect(w.h.state).toBe(HeroState.Idle);
      idle(w, 15);
      expect(w.h.attack).toBeNull();
      expect(w.x).toBeCloseTo(from);
      expect(w.h.mp).toBeLessThanOrEqual(100 - DASH.cost + 2);
    }
  });

  test('預備中按 C 不算：照樣衝完全程', () => {
    for (let at = 1; at <= C.startup; at++) {
      const w = new World();
      w.h.mp = 100;
      w.step([], ['dash']);
      for (let t = 1; w.h.attack; t++) w.step([], t === at ? ['dash'] : []);
      expect(w.x).toBeCloseTo(DASH.distance);
    }
  });

  test('按跳、必殺技、反方向都停不下突刺', () => {
    for (const keys of [['jump'], ['superA'], ['superS'], ['superD'], ['left']] as Button[][]) {
      const w = dashed(5);
      w.step([], keys);
      while (move(w) === 'c_dash') w.step();
      expect(w.x).toBeCloseTo(DASH.distance);
    }
  });

  test('碰著敵人時按 C：照樣衝、保持無敵穿過去，不碰到了才停', () => {
    for (const { hurtbox } of [hitboxes.enemies.grunt, hitboxes.enemies.rabbit_chief, hitboxes.enemies.slime_king]) {
      let early = 0;
      for (let n = 1; n < C.active; n++) {
        const w = new World();
        w.foe = toWorld(hurtbox, 100 - hurtbox.x, 0, 1);
        dashed(n, w);
        w.step([], ['dash']);
        for (let t = n + 1; phaseOf(w.h) === 'active'; t++) {
          expect(hurtHero(w.h, 50, -1)).toBe(false);
          expect(w.h.lastVx).toBeCloseTo((dashedPx(t) - dashedPx(t - 1)) * TICK_HZ);
          w.step();
        }
        // 走得完全程時落點由場景保證不碰到敵人；這裡只看提早停下的
        if (w.x > DASH.distance - 1) continue;
        early++;
        expect(overlaps(toWorld(hitboxes.hurtbox, w.x, w.y, w.h.facing), w.foe)).toBe(false);
      }
      expect(early).toBeGreaterThan(C.active / 2);
    }
  });

  test('空中按 C 停下：收招期間往下掉、不往前，同一次離地不能再出 C', () => {
    const w = new World();
    w.h.mp = 100;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 12; i++) w.step(['jump']);
    dashed(5, w);
    const { x, y } = w;
    w.step([], ['dash']);
    for (let i = 0; i < 5; i++) w.step();
    expect(w.x).toBeCloseTo(x);
    expect(w.y).toBeGreaterThan(y);
    while (w.h.attack) w.step();
    expect(w.h.state).toBe(HeroState.Air);
    w.step([], ['dash']);
    expect(w.h.attack).toBeNull();
  });

  test('還沒停下就清掉按鍵（打倒頭目時）：照樣衝完', () => {
    const w = new World();
    w.foe = toWorld(hitboxes.enemies.slime_king.hurtbox, 200, 0, 1);
    dashed(2, w);
    w.step([], ['dash']);
    dropInputs(w.h);
    w.foe = null;
    while (w.h.attack) w.step();
    expect(w.x).toBeCloseTo(DASH.distance);
  });
});

describe('必殺技共通與 D 旋風刀', () => {
  test('MP 不夠時按 D：不發動、不扣 MP，MP 條閃一下', () => {
    const w = new World();
    w.h.mp = SUPER_D.cost - 1;
    w.step([], ['superD']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.mp).toBe(SUPER_D.cost - 1);
    expect(w.h.mpFlash).toBeGreaterThan(0);
  });

  test('D 消耗 100 MP，發動的那個 tick 要求全畫面白閃，施放中', () => {
    const w = new World();
    w.h.mp = 300;
    const out = w.step([], ['superD']);
    expect(move(w)).toBe('d_slash');
    expect(out.superFlash).toBe(true);
    expect(w.h.mp).toBe(300 - SUPER_D.cost);
    expect(casting(w.h)).toBe(true);
    expect(w.step().superFlash).toBeUndefined();
  });

  test('施放期間（到收招結束）無敵、原地不動', () => {
    const w = new World();
    w.h.mp = 300;
    w.step(['right'], ['superD']);
    let n = 1;
    while (casting(w.h)) {
      expect(hurtHero(w.h, 50, -1)).toBe(false);
      expect(w.x).toBe(0);
      w.step(['right']);
      n++;
    }
    expect(n).toBe(D.startup + D.active + D.recovery + 1);
    expect(w.h.hp).toBe(HERO.hpMax);
    expect(hurtHero(w.h, 50, -1)).toBe(true);
  });

  test('空中 D：施放期間滯空、高度不變，施放完才下落', () => {
    const w = new World();
    w.h.mp = 300;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['superD']);
    expect(w.h.attack).toMatchObject({ move: 'd_slash', air: true });
    const y = w.y;
    while (casting(w.h)) {
      expect(w.y).toBe(y);
      w.step(['jump']);
    }
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.y).toBeGreaterThan(y);
  });

  test('X 的收招可被 D 取消；X 的預備中按 D，進入收招才取消', () => {
    const w = new World();
    w.h.mp = 300;
    w.step([], ['attack']);
    const at = X1.startup + X1.active + 2;
    const moves = trace(w, [], { [at]: ['superD'] });
    expect(moves[at - 1]).toBe('x1');
    expect(moves[at]).toBe('d_slash');

    const q = new World();
    q.h.mp = 300;
    q.step([], ['attack']);
    expect(trace(q, [], { 1: ['superD'] }).indexOf('d_slash')).toBe(X1.startup + X1.active - 1);
  });

  test('D 的收招可被 C 取消；D 的預備中按 C，進入收招才取消', () => {
    const w = new World();
    w.h.mp = 300;
    w.step([], ['superD']);
    const at = D.startup + D.active + 2;
    const moves = trace(w, [], { [at]: ['dash'] });
    expect(moves[at - 1]).toBe('d_slash');
    expect(moves[at]).toBe('c_dash');

    const q = new World();
    q.h.mp = 300;
    q.step([], ['superD']);
    expect(trace(q, [], { 1: ['dash'] }).indexOf('c_dash')).toBe(D.startup + D.active - 1);
  });

  test('D 的收招不能被 X、D 取消：要等收招結束', () => {
    const at = D.startup + D.active + 2;
    const x = new World();
    x.h.mp = 300;
    x.step([], ['superD']);
    expect(trace(x, [], { [at]: ['attack'] }).indexOf('x1')).toBe(D.startup + D.active + D.recovery - 1);

    const d = new World();
    d.h.mp = 300;
    d.step([], ['superD']);
    const ts: number[] = [];
    for (let i = 0; i < D.startup + D.active + D.recovery - 1; i++) {
      d.step([], i === at ? ['superD'] : []);
      ts.push(d.h.attack!.t);
    }
    expect(ts).toEqual(ts.map((_, i) => i + 1));
  });
});

describe('D 的暴風圈', () => {
  test('斬擊判定結束的那個 tick 要求生成暴風圈，只有一次', () => {
    const w = new World();
    w.h.mp = 300;
    const at: number[] = [];
    for (let i = 0; i < 40; i++) if (w.step([], i === 0 ? ['superD'] : []).spawnStorm) at.push(i);
    expect(at).toEqual([D.startup + D.active]);
  });

  test('收招一開始就被 C 取消，暴風圈照樣生成', () => {
    const w = new World();
    w.h.mp = 300;
    w.step([], ['superD']);
    w.step([], ['dash']);
    const at: [number, string | undefined][] = [];
    for (let i = 2; i < 40; i++) if (w.step().spawnStorm) at.push([i, move(w)]);
    expect(at).toEqual([[D.startup + D.active, 'c_dash']]);
  });
});

describe('A 爆破疾風斬', () => {
  /** 閃光＋cut-in 的 tick 數：這段期間停在斬擊的第一格 */
  const PRE = ticks(SUPER.flashMs) + ticks(SUPER_A.cutinMs);

  test('MP 不夠時按 A：不發動、不扣 MP，MP 條閃一下', () => {
    const w = new World();
    w.h.mp = SUPER_A.cost - 1;
    w.step([], ['superA']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.mp).toBe(SUPER_A.cost - 1);
    expect(w.h.mpFlash).toBeGreaterThan(0);
  });

  test('各段長度：閃光與 cut-in 停在第一格 → 斬擊照 meta → 判定開始前 0.1 秒生成長條劍氣 → 收招格停到劍氣不再造成傷害（約 2.1 秒）', () => {
    const w = new World();
    w.h.mp = 300;
    const log: { frame?: string; active: boolean; beam?: boolean; cutin: number | null; flash?: boolean }[] = [];
    let out = w.step([], ['superA']);
    expect(w.h.mp).toBe(300 - SUPER_A.cost);
    while (casting(w.h)) {
      log.push({ frame: heroView(w.h).frame, active: activeFrame(w.h) !== null, beam: out.spawnBeam, cutin: cutinProgress(w.h), flash: out.superFlash });
      out = w.step();
    }
    const beamTicks = ticks(SUPER_A.beam.lifeMs);
    expect(log.length).toBe(PRE + A.startup + beamTicks);
    expect((log.length / TICK_HZ).toFixed(2)).toBe('2.07');
    expect(log[0].flash).toBe(true);
    expect(log.slice(0, PRE).every((l) => l.frame === 'a_slash_00' && !l.active)).toBe(true);
    // cut-in 在閃光之後開始、閃光與 cut-in 結束時收掉
    const cutin = log.map((l) => l.cutin);
    expect(cutin.slice(0, ticks(SUPER.flashMs)).every((c) => c === null)).toBe(true);
    expect(cutin[ticks(SUPER.flashMs)]).toBe(0);
    expect(cutin[PRE - 1]).toBeGreaterThan(0.9);
    expect(cutin.slice(PRE).every((c) => c === null)).toBe(true);
    // 斬擊的判定開始之前 preRollMs 生成長條劍氣（先出現風眼），只有一次；劍氣從斬擊的判定開始打到施放結束
    expect(log.findIndex((l) => l.active)).toBe(PRE + A.startup);
    expect(log.flatMap((l, i) => (l.beam ? [i] : []))).toEqual([PRE + A.startup - ticks(SUPER_A.beam.preRollMs)]);
    expect(log.filter((l) => l.active).length).toBe(A.active);
    // 收招格一直停到劍氣不再造成傷害
    expect(log.slice(PRE + A.startup + A.active).every((l) => l.frame === 'a_slash_04')).toBe(true);
  });

  test('長條劍氣提前出現的時間不超過斬擊的預備，否則會在 cut-in 期間生成', () => {
    const g = slashMeta as unknown as ArtGroup;
    const startup = (g.frames ?? []).filter((f) => f.phase === 'startup').reduce((n, f) => n + f.hold, 0) * (TICK_HZ / g.fps);
    expect(startup).toBe(A.startup);
    expect(ticks(SUPER_A.beam.preRollMs)).toBeGreaterThan(0);
    expect(ticks(SUPER_A.beam.preRollMs)).toBeLessThanOrEqual(startup);
  });

  test('施放期間無敵、不能被取消；空中 A 滯空到施放結束才下落', () => {
    const w = new World();
    w.h.mp = 300;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['superA']);
    expect(w.h.attack).toMatchObject({ move: 'a_slash', air: true });
    const y = w.y;
    let t = 0;
    while (casting(w.h)) {
      expect(w.y).toBe(y);
      expect(hurtHero(w.h, 50, -1)).toBe(false);
      expect(w.h.attack!.t).toBe(t++);
      // 施放中按 C、X、D 都不會取消
      w.step([], t === 70 ? ['dash', 'attack', 'superD'] : []);
    }
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.y).toBeGreaterThan(y);
  });

  test('X 的收招、D 的收招都可被 A 取消', () => {
    const x = new World();
    x.h.mp = 300;
    x.step([], ['attack']);
    const at = X1.startup + X1.active + 2;
    const moves = trace(x, [], { [at]: ['superA'] });
    expect(moves[at - 1]).toBe('x1');
    expect(moves[at]).toBe('a_slash');

    const d = new World();
    d.h.mp = 300;
    d.step([], ['superD']);
    d.h.mp = 300;
    const dAt = D.startup + D.active + 2;
    const dMoves = trace(d, [], { [dAt]: ['superA'] });
    expect(dMoves[dAt - 1]).toBe('d_slash');
    expect(dMoves[dAt]).toBe('a_slash');
  });
});

describe('S 御劍術', () => {
  test('畫面內沒有敵人時按 S：不發動、不扣 MP', () => {
    const w = new World();
    w.h.mp = 300;
    w.enemyInView = false;
    w.step([], ['superS']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.mp).toBe(300);
    expect(w.h.mpFlash).toBe(0);
  });

  test('MP 不夠時按 S：不發動、不扣 MP，MP 條閃一下', () => {
    const w = new World();
    w.h.mp = SUPER_S.cost - 1;
    w.step([], ['superS']);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(w.h.mp).toBe(SUPER_S.cost - 1);
    expect(w.h.mpFlash).toBeGreaterThan(0);
  });

  test('擲劍在出手格放出飛劍；操控姿勢一直到飛劍回到手上才接劍，接劍做完才結束；整段無敵', () => {
    const w = new World();
    w.h.mp = 300;
    const first = w.step([], ['superS']);
    expect(first.superFlash).toBe(true);
    expect(w.h.mp).toBe(300 - SUPER_S.cost);
    const throws: number[] = [];
    for (let i = 1; i <= S.throw + 100; i++) {
      expect(hurtHero(w.h, 50, -1)).toBe(false);
      if (w.step().throwSword) throws.push(i);
    }
    expect(throws).toEqual([S.release]);
    // 飛劍還在飛：一直是操控姿勢（循環播放）
    expect(move(w)).toBe('s_control');
    expect(heroView(w.h).anim).toBe('hero/s_control');
    w.swordHome = true;
    w.step();
    expect(move(w)).toBe('s_catch');
    let n = 1;
    while (casting(w.h)) n += (w.step(), 1);
    expect(n).toBe(S.catch + 1);
    expect(w.h.state).toBe(HeroState.Idle);
    expect(hurtHero(w.h, 50, -1)).toBe(true);
  });

  /** 發動 S，跑到第 n tick */
  function castS(n: number, moves: HeroMoves = MOVES) {
    const w = new World(moves);
    w.h.mp = 300;
    w.step([], ['superS']);
    const throws: number[] = [];
    for (let i = 1; i <= n; i++) if (w.step().throwSword) throws.push(i);
    return { w, throws };
  }

  test('擲劍：出手格開始的那個 tick 放出飛劍，只放一次；擲劍照樣做完才換成操控', () => {
    const { w, throws } = castS(S.throw - 1);
    expect(throws).toEqual([S.release]);
    expect(move(w)).toBe('s_throw');
    w.step();
    expect(move(w)).toBe('s_control');
  });

  test('擲劍沒有標出手格時，在最後一格開始時放出飛劍', () => {
    const noRole = { ...MOVES, 'hero/s_throw': group([{ file: 's_throw_00', hold: 2 }, { file: 's_throw_01', hold: 1 }, { file: 's_throw_02', hold: 2 }]) };
    expect(castS(S.throw, noRole).throws).toEqual([15]);
  });

  test('操控中飛劍開始飛回就換成接劍：舉手後停在接住格的前一格，回到手上才顯示接住格，停滿就結束', () => {
    const { w } = castS(S.throw + 20);
    expect(move(w)).toBe('s_control');
    w.swordReturning = true;
    w.step();
    expect(move(w)).toBe('s_catch');
    const frames = [heroView(w.h).frame];
    for (let i = 0; i < 40; i++) frames.push((w.step(), heroView(w.h).frame));
    expect(frames.slice(0, 5)).toEqual(Array(5).fill('s_catch_00'));
    expect(frames.slice(5)).toEqual(Array(36).fill('s_catch_01'));
    w.swordReturning = false;
    w.swordHome = true;
    const caught: (string | undefined)[] = [];
    let n = 0;
    while (casting(w.h)) {
      w.step();
      n++;
      if (casting(w.h)) caught.push(heroView(w.h).frame);
    }
    expect(caught).toEqual(Array(S.catch).fill('s_catch_02'));
    expect(n).toBe(S.catch + 1);
    expect(w.h.state).toBe(HeroState.Idle);
  });

  test('飛劍回到手上時還沒舉好手，就直接顯示接住格', () => {
    const { w } = castS(S.throw + 5);
    w.swordReturning = true;
    w.step();
    w.step();
    expect(heroView(w.h).frame).toBe('s_catch_00');
    w.swordHome = true;
    w.step();
    expect(heroView(w.h).frame).toBe('s_catch_02');
  });

  test('擲劍做完時飛劍已經在飛回就舉手等劍，已經回到手上就直接顯示接住格', () => {
    const back = castS(S.release + 2);
    back.w.swordReturning = true;
    while (move(back.w) === 's_throw') back.w.step();
    expect(heroView(back.w.h)).toEqual({ anim: 'hero/s_catch', frame: 's_catch_00' });

    const home = castS(S.release + 2);
    home.w.swordHome = true;
    while (move(home.w) === 's_throw') home.w.step();
    expect(heroView(home.w.h)).toEqual({ anim: 'hero/s_catch', frame: 's_catch_02' });
  });

  test('空中 S：施放期間滯空', () => {
    const w = new World();
    w.h.mp = 300;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['superS']);
    const y = w.y;
    for (let i = 0; i < S.throw + 30; i++) {
      w.step();
      expect(w.y).toBe(y);
    }
    w.swordHome = true;
    while (casting(w.h)) w.step();
    expect(w.h.state).toBe(HeroState.Air);
    expect(w.y).toBeGreaterThan(y);
  });

  test('X 的收招、D 的收招都可被 S 取消', () => {
    const x = new World();
    x.h.mp = 300;
    x.step([], ['attack']);
    const at = X1.startup + X1.active + 2;
    const moves = trace(x, [], { [at]: ['superS'] });
    expect(moves[at - 1]).toBe('x1');
    expect(moves[at]).toBe('s_throw');

    const d = new World();
    d.h.mp = 300;
    d.step([], ['superD']);
    const dAt = D.startup + D.active + 2;
    const dMoves = trace(d, [], { [dAt]: ['superS'] });
    expect(dMoves[dAt - 1]).toBe('d_slash');
    expect(dMoves[dAt]).toBe('s_throw');
  });
});

/** 空中版：照地面版的格，檔名加 _air（和美術管線產生的一樣） */
const airOf = (g: ArtGroup): ArtGroup => ({ ...g, frames: g.frames?.map((f) => ({ ...f, file: f.file.replace(/_(\d+)$/, '_air_$1') })) });
const WITH_AIR: HeroMoves = {
  ...MOVES,
  ...Object.fromEntries(
    ['x1', 'x2', 'x3', 'c_dash', 'a_slash', 'd_slash', 's_throw', 's_control', 's_catch'].map((m) => [`hero/${m}_air`, airOf(MOVES[`hero/${m}`])]),
  ),
};

/** 滑步版的 X1：照 x1 的格，檔名前面加 run_ */
const WITH_RUN: HeroMoves = {
  ...WITH_AIR,
  'hero/run_x1': { ...MOVES['hero/x1'], frames: MOVES['hero/x1'].frames?.map((f) => ({ ...f, file: `run_${f.file}` })) },
};

/** 往右跑起來 */
function running(moves: HeroMoves) {
  const w = new World(moves);
  w.step(['right'], ['right']);
  w.step();
  w.step(['right'], ['right']);
  for (let i = 0; i < 20; i++) w.step(['right']);
  expect(w.h.state).toBe(HeroState.Run);
  return w;
}

/** 照著做到招式結束，回傳顯示過的圖 */
function shownFrames(w: World, held: Button[] = []) {
  const seen = new Set<string>();
  for (; w.h.state === HeroState.Attack; w.step(held)) {
    const v = heroView(w.h);
    seen.add(`${v.anim}/${v.frame}`);
  }
  return [...seen];
}

describe('滑行中的 X1 用滑步的圖', () => {
  const RUN_X1 = [0, 1, 2, 3].map((i) => `hero/run_x1/run_x1_0${i}`);
  const STAND_X1 = [0, 1, 2, 3].map((i) => `hero/x1/x1_0${i}`);

  test('跑步中直接按、放開後滑行中按、按反方向轉身砍，都用滑步的圖', () => {
    for (const [slid, held] of [[0, ['right']], [0, []], [10, []], [0, ['left']], [10, ['left']]] as [number, Button[]][]) {
      const w = running(WITH_RUN);
      for (let i = 0; i < slid; i++) w.step();
      w.step(held, ['attack']);
      expect(shownFrames(w, held)).toEqual(RUN_X1);
    }
  });

  test('滑到一半被敵人擋住停下，這一招還是用同一組圖', () => {
    const w = running(WITH_RUN);
    const left = w.x + 150;
    w.enemies = [{ id: 'e', box: { left, right: left + 100, top: -100, bottom: 0 }, vx: 0 }];
    w.step(['right'], ['attack']);
    expect(shownFrames(w)).toEqual(RUN_X1);
    expect(w.h.slideV).toBe(0);
  });

  test('站著、走路出的 X1 用站姿的圖；沒有滑步的圖也用站姿的', () => {
    const stand = new World(WITH_RUN);
    stand.step([], ['attack']);
    expect(shownFrames(stand)).toEqual(STAND_X1);
    const walk = new World(WITH_RUN);
    for (let i = 0; i < 20; i++) walk.step(['right'], i ? [] : ['right']);
    walk.step(['right'], ['attack']);
    expect(shownFrames(walk)).toEqual(STAND_X1);
    const noArt = running(WITH_AIR);
    noArt.step([], ['attack']);
    expect(shownFrames(noArt)).toEqual(STAND_X1);
  });

  test('跑跳後在空中出的 X1 用空中的圖', () => {
    const w = running(WITH_RUN);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 5; i++) w.step(['right', 'jump']);
    w.step(['right', 'jump'], ['attack']);
    expect(heroView(w.h)).toEqual({ anim: 'hero/x1_air', frame: 'x1_air_00' });
  });

  test('有沒有滑步的圖，每個 tick 的動作、判定格、速度與位置都一樣', () => {
    const run = (moves: HeroMoves, held: Button[]) => {
      const w = running(moves);
      const log: unknown[] = [];
      for (let i = 0; i < 90; i++) {
        w.step(held, i === 0 || i === 12 ? ['attack'] : []);
        log.push([w.h.state, w.h.attack?.move, activeFrame(w.h), w.h.slideV, w.x, w.y]);
      }
      return log;
    };
    for (const held of [['right'], [], ['left']] as Button[][]) expect(run(WITH_RUN, held)).toEqual(run(WITH_AIR, held));
  });
});

/** 跳起來、上升中出 X1 */
function jumpAndSlash(moves: HeroMoves) {
  const w = new World(moves);
  w.step(['jump'], ['jump']);
  for (let i = 0; i < 5; i++) w.step(['jump']);
  w.step(['jump'], ['attack']);
  return w;
}

describe('空中版的動作', () => {
  test('空中出招時顯示空中版的同一格', () => {
    const w = jumpAndSlash(WITH_AIR);
    const seen = new Set<string>();
    while (w.h.state === HeroState.Attack) {
      const v = heroView(w.h);
      expect(v.anim).toBe('hero/x1_air');
      seen.add(v.frame!);
      w.step(['jump']);
    }
    expect([...seen]).toEqual(['x1_air_00', 'x1_air_01', 'x1_air_02', 'x1_air_03']);
  });

  test('揮砍中落地就換回地面版的同一格', () => {
    // 跳起來落下、快到地面時出招：揮砍中就落地
    const w = new World(WITH_AIR);
    w.step(['jump'], ['jump']);
    while (!(w.vy > 0 && w.y > -40)) w.step(['jump']);
    w.step([], ['attack']);
    expect(heroView(w.h).anim).toBe('hero/x1_air');
    let checked = false;
    while (w.h.state === HeroState.Attack) {
      w.step();
      if (w.h.attack?.landed && activeFrame(w.h)) {
        expect(heroView(w.h)).toEqual({ anim: 'hero/x1', frame: activeFrame(w.h)!.file });
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  test('沒有空中版的招式，空中照舊顯示地面版', () => {
    const w = jumpAndSlash(MOVES);
    expect(heroView(w.h)).toEqual({ anim: 'hero/x1', frame: 'x1_00' });
  });

  test('有沒有空中版，空中出招每個 tick 的動作、判定格、速度與位置都一樣', () => {
    const run = (moves: HeroMoves) => {
      const w = jumpAndSlash(moves);
      const log: unknown[] = [];
      for (let i = 1; i < 90; i++) {
        const out = w.step(['jump'], i % 6 === 0 ? ['attack'] : []);
        log.push([move(w), activeFrame(w.h)?.file, out.vx, out.vy, out.gravity, w.x, w.y]);
      }
      return log;
    };
    const withAir = run(WITH_AIR);
    expect(withAir.map((l) => (l as unknown[])[0])).toContain('x3');
    expect(withAir).toEqual(run(MOVES));
  });

  test('空中施放 S：擲劍、操控、接劍都顯示空中版', () => {
    const w = new World(WITH_AIR);
    w.h.mp = 300;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], ['superS']);
    expect(heroView(w.h).anim).toBe('hero/s_throw_air');
    while (move(w) === 's_throw') w.step();
    expect(heroView(w.h).anim).toBe('hero/s_control_air');
    w.swordHome = true;
    w.step();
    expect(heroView(w.h).anim).toBe('hero/s_catch_air');
  });
});

describe('動作的圖與時間', () => {
  /** 用真正的圖的時間連按 X 到這一招，記下它每個 tick 的段落與顯示的圖 */
  function shown(move: string, meta: unknown, air: boolean) {
    const w = new World({ ...MOVES, [`hero/${move}`]: meta as ArtGroup });
    if (air) {
      w.step(['jump'], ['jump']);
      for (let i = 0; i < 8; i++) w.step(['jump']);
    }
    const log: { phase: string | undefined; frame: string | undefined }[] = [];
    w.step(['jump'], ['attack']);
    let last = '';
    for (let i = 0; i < 200 && w.h.attack && !(air && w.onGround); i++) {
      const now: string = w.h.attack.move;
      if (now === move) log.push({ phase: phaseOf(w.h), frame: heroView(w.h).frame });
      // 每一招只按一次 X，接到這一招就停
      w.step(['jump'], now !== last && now !== move ? ['attack'] : []);
      last = now;
    }
    return log;
  }

  test('X1、X2 的劍光從判定的第 4 個 tick 起顯示，地面與空中都一樣；預備 5、判定 10、收招 10 tick', () => {
    for (const [move, meta] of [['x1', x1Meta], ['x2', x2Meta]] as const) {
      for (const air of [false, true]) {
        const log = shown(move, meta, air);
        expect(log.filter((l) => l.phase === 'startup')).toHaveLength(5);
        expect(log.filter((l) => l.phase === 'active').map((l) => l.frame)).toEqual([...Array(3).fill(`${move}_01`), ...Array(7).fill(`${move}_02`)]);
      }
      expect(shown(move, meta, false).filter((l) => l.phase === 'recovery')).toHaveLength(10);
    }
  });

  test('X3 判定的每個 tick 都顯示揮下去的劍，地面與空中都一樣；預備 10、判定 10、收招 20 tick', () => {
    for (const air of [false, true]) {
      const log = shown('x3', x3Meta, air);
      expect(log.filter((l) => l.phase === 'startup')).toHaveLength(10);
      expect(log.filter((l) => l.phase === 'active').map((l) => l.frame)).toEqual(Array(10).fill('x3_02'));
    }
    expect(shown('x3', x3Meta, false).filter((l) => l.phase === 'recovery')).toHaveLength(20);
  });

  test('跑步換圖時，踩著地的腳幾乎不在地上滑', () => {
    // 兩隻腳各踩 4 張：腳掌離身體中心的距離，從圖上量的（px，往前為正）
    const foot = [59, -5, -25, -82];
    const step = (hold: number) => (HERO.runSpeed * hold) / runMeta.fps;
    expect(runMeta.frames).toHaveLength(8);
    for (const side of [0, 4])
      for (const i of [0, 1, 2]) {
        const slip = step(runMeta.frames[side + i].hold) + foot[i + 1] - foot[i];
        expect(Math.abs(slip)).toBeLessThanOrEqual(5);
      }
  });
});

describe('揮劍音效的時機', () => {
  /** 跑到招式結束，記下揮劍音效要播的每個 tick：[招式, 出招後第幾個 tick] */
  function swings(w: World, pressAt: number[] = [], held: Button[] = []) {
    const due: [string, number][] = [];
    for (let i = 0; i < 200 && (i === 0 || w.h.state === HeroState.Attack); i++) {
      w.step(held, pressAt.includes(i) ? ['attack'] : []);
      if (swingSoundDue(w.h)) due.push([w.h.attack!.move, w.h.attack!.t]);
    }
    return due;
  }
  const lead = SFX_MIX.swingLeadTicks;

  test('X1～X3 各播一次，在第一個判定格的前幾個 tick', () => {
    // X1、X2 的預備 5 tick、X3 的預備 10 tick；連按 X 接成 XXX
    expect(swings(new World(), [0, 3, 18])).toEqual([
      ['x1', X1.startup - lead],
      ['x2', X1.startup - lead],
      ['x3', X3.startup - lead],
    ]);
  });

  test('空中出招和地面在同一個 tick 播', () => {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    expect(swings(w, [0], ['jump'])).toEqual([['x1', X1.startup - lead]]);
  });

  test('預備比提前的 tick 數短：招式開始的那一 tick 就播', () => {
    // fps 150：預備只有 2 tick
    const w = new World({ ...MOVES, 'hero/x1': { ...MOVES['hero/x1'], fps: 150 } });
    expect(swings(w, [0])).toEqual([['x1', 0]]);
  });

  test('X 以外的招式不播', () => {
    const w = new World();
    w.h.mp = 300;
    w.step([], ['dash']);
    for (let i = 0; i < 60; i++) {
      expect(swingSoundDue(w.h)).toBe(false);
      w.step();
    }
  });
});

describe('施放中的必殺技直接進收招', () => {
  /** 發動必殺技、跑 n 個 tick 之後跳到收招：回傳跳過去那一刻的格，和之後放出去的攻擊、還要幾個 tick 才做完 */
  function skipAt(key: 'superA' | 'superS' | 'superD', n: number, air = false) {
    const w = new World();
    w.h.mp = 300;
    if (air) {
      w.step(['jump'], ['jump']);
      for (let i = 0; i < 10; i++) w.step(['jump']);
    }
    w.step([], [key]);
    for (let i = 0; i < n; i++) w.step();
    expect(casting(w.h)).toBe(true);
    skipToRecovery(w.h);
    w.swordHome = true;
    const { frame } = heroView(w.h);
    const cutin = cutinProgress(w.h);
    let left = 0;
    let spawned = false;
    for (; casting(w.h) && left < 200; left++) {
      const out = w.step();
      spawned ||= !!(out.spawnBeam || out.throwSword || out.spawnStorm || out.spawnWave);
    }
    return { w, frame, cutin, left, spawned };
  }

  test('爆破疾風斬：cut-in 收掉，不論做到哪都剩收招的長度，不再放長條劍氣', () => {
    for (const n of [2, 30, 65, 75, 100]) {
      expect(skipAt('superA', n), `${n}`).toMatchObject({ frame: 'a_slash_04', cutin: null, left: A.recovery, spawned: false });
    }
  });

  test('御劍術：擲劍前、操控中都直接顯示接住格，不再丟飛劍', () => {
    for (const n of [2, S.throw + 20]) expect(skipAt('superS', n), `${n}`).toMatchObject({ frame: 's_catch_02', left: S.catch, spawned: false });
  });

  test('旋風刀：預備、判定中都不再生成暴風圈', () => {
    for (const n of [2, 8]) expect(skipAt('superD', n), `${n}`).toMatchObject({ frame: 'd_slash_03', left: D.recovery, spawned: false });
  });

  test('空中施放：收招做完就下落、落地後能再出招', () => {
    const { w } = skipAt('superA', 30, true);
    expect(w.h.state).toBe(HeroState.Air);
    for (let i = 0; i < 60; i++) w.step();
    expect(w.h.state).toBe(HeroState.Idle);
    w.step([], ['attack']);
    expect(w.h.attack?.move).toBe('x1');
  });

  test('已經在收招就照原本的做完；X、C 不受影響', () => {
    const w = new World();
    w.h.mp = 300;
    w.step([], ['superD']);
    for (let i = 0; i < D.startup + D.active + 4; i++) w.step();
    const before = w.h.attack!.t;
    skipToRecovery(w.h);
    expect(w.h.attack!.t).toBe(before);

    for (const key of ['attack', 'dash'] as const) {
      const x = new World();
      x.h.mp = 300;
      x.step([], [key]);
      x.step();
      const { move, t } = x.h.attack!;
      skipToRecovery(x.h);
      expect(x.h.attack).toMatchObject({ move, t });
    }
  });
});

describe('出招與起跳先看按著的方向', () => {
  test('同一個 tick 按 ←＋X：往左出招', () => {
    const w = new World();
    w.step([], ['left', 'attack']);
    expect(move(w)).toBe('x1');
    expect(w.h.facing).toBe(-1);
  });

  test('C 收招中按著 ← 並按 X：收招結束後往左出招', () => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['dash']);
    while (w.h.attack!.t < C.startup + C.active + C.recovery - 3) w.step();
    w.step(['left'], ['attack']);
    while (move(w) !== 'x1') w.step(['left']);
    expect(w.h.facing).toBe(-1);
  });

  test('空中同一個 tick 按 ←＋X：先轉身再出招，跑跳的速度改成往左 400', () => {
    const w = new World();
    runRight(w);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 5; i++) w.step(['right', 'jump']);
    const out = w.step(['jump'], ['left', 'attack']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    expect(w.h.facing).toBe(-1);
    expect(out.vx).toBe(-HERO.airTurnSpeed);
    expect(w.step(['jump']).vx).toBe(-HERO.airTurnSpeed);
  });

  /** 往右跑跳並用掉二段跳 */
  const falling = () => {
    const w = new World();
    runRight(w);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 10; i++) w.step(['right', 'jump']);
    w.step(['right', 'jump'], ['jump']);
    return w;
  };
  test.each([0, 1, 2, 3, 4, 5, 6])('二段跳用掉後，落地前 %i tick 先按 Z：下一跳還是跑速', (early) => {
    const probe = falling();
    let n = 0;
    while (probe.h.state === HeroState.Air) {
      probe.step(['right']);
      n++;
    }
    const w = falling();
    let out = w.step(['right']);
    for (let i = 2; i <= n; i++) out = w.step(['right'], i === n - early ? ['jump'] : []);
    expect(out.vy).toBeLessThan(0);
    expect(out.vx).toBe(HERO.runSpeed);
  });

  test('跑＋X 收招中先按 Z，一直按著方向：跳出去還是跑速', () => {
    const w = new World();
    runRight(w);
    w.step(['right'], ['attack']);
    while (w.h.attack!.t < X1.startup + X1.active + X1.recovery - 4) w.step(['right']);
    let out = w.step(['right'], ['jump']);
    while (w.h.state === HeroState.Attack) out = w.step(['right']);
    expect(w.h.state).toBe(HeroState.Air);
    expect(out.vx).toBe(HERO.runSpeed);
  });
});

describe('這次離地已經用過的空中招式，按鍵留到落地', () => {
  /** 原地起跳、出完一次空中招式，再用二段跳把落地時間拉長；開始下落之前交出去 */
  const used = (button: Button) => {
    const w = new World();
    w.h.mp = 100;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['jump']);
    w.step(['jump'], [button]);
    while (w.h.state === HeroState.Attack) w.step(['jump']);
    w.step(['jump'], ['jump']);
    expect(w.h.state).toBe(HeroState.Air);
    return w;
  };
  /** 落地前 early 個 tick 按 button：回傳落地那個 tick 之前出過的招與當下的招 */
  const pressBeforeLanding = (first: Button, button: Button, early: number) => {
    const probe = used(first);
    let n = 0;
    while (probe.h.state === HeroState.Air) {
      probe.step();
      n++;
    }
    const w = used(first);
    const before: (string | undefined)[] = [];
    for (let i = 1; i <= n; i++) {
      if (i > 1) before.push(move(w));
      w.step([], i === n - early ? [button] : []);
    }
    return { w, before };
  };

  test.each([1, 2, 3, 4, 5, 6])('空中 X 用完後，落地前 %i tick 按 X：空中不出招，落地那個 tick 出地面的 X1', (early) => {
    const { w, before } = pressBeforeLanding('attack', 'attack', early);
    expect(before.every((m) => m === undefined)).toBe(true);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: false });
  });

  test.each([1, 6])('空中 C 用過後，落地前 %i tick 按 C：落地才發動', (early) => {
    const { w, before } = pressBeforeLanding('dash', 'dash', early);
    expect(before.every((m) => m === undefined)).toBe(true);
    expect(w.h.attack).toMatchObject({ move: 'c_dash', air: false });
  });

  test('空中 C 用過後，留著的 C 不擋必殺技', () => {
    const w = used('dash');
    w.h.mp = SUPER_D.cost;
    w.step([], ['dash', 'superD']);
    expect(move(w)).toBe('d_slash');
  });
});

describe('預先輸入連方向一起記', () => {
  const SKILL_KEYS: [Button, string][] = [['dash', 'c_dash'], ['superA', 'a_slash'], ['superS', 's_throw'], ['superD', 'd_slash']];

  test.each(SKILL_KEYS)('X1 途中快按 ←＋%s 後放開 ←：進入收招時往左發動 %s', (button, name) => {
    const w = new World();
    w.h.mp = HERO.mpMax;
    w.step([], ['attack']);
    w.step(['left'], [button]);
    while (move(w) === 'x1') w.step();
    expect(move(w)).toBe(name);
    expect(w.h.facing).toBe(-1);
  });

  test.each(SKILL_KEYS)('發動 %s 時按著另一個方向，就照那個方向', (button, name) => {
    const w = new World();
    w.h.mp = HERO.mpMax;
    w.step([], ['attack']);
    w.step(['left'], [button]);
    while (move(w) === 'x1') w.step(['right']);
    expect(move(w)).toBe(name);
    expect(w.h.facing).toBe(1);
  });

  /** C 收招中快按 ←＋X 後，按著 held 到出招 */
  const attackAfterDash = (held: Button[]) => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['dash']);
    while (w.h.attack!.t < C.startup + C.active + 3) w.step();
    w.step(['left'], ['attack']);
    while (move(w) === 'c_dash') w.step(held);
    expect(move(w)).toBe('x1');
    return w.h.facing;
  };
  test('C 收招中快按 ←＋X 後放開：往左出 X1；按著另一個方向就照那個方向', () => {
    expect(attackAfterDash([])).toBe(-1);
    expect(attackAfterDash(['right'])).toBe(1);
  });

  test('空中 C 收招中快按 ←＋X 後放開：往左出空中 X1', () => {
    const w = new World();
    w.h.mp = 100;
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 12; i++) w.step(['jump']);
    w.step(['jump'], ['dash']);
    while (w.h.attack!.t < C.startup + C.active + 3) w.step(['jump']);
    w.step(['jump', 'left'], ['attack']);
    while (move(w) === 'c_dash') w.step(['jump']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    expect(w.h.facing).toBe(-1);
  });
});

describe('C、D 收招中先按的 Z、X', () => {
  const CASES = (['dash', 'superD'] as Button[]).flatMap((skill) => (['jump', 'attack'] as Button[]).map((next) => [skill, next] as const));

  test.each(CASES)('%s 收招的任何一個 tick 按 %s：收招結束就執行', (skill, next) => {
    const { startup, active, recovery } = skill === 'dash' ? C : D;
    for (let at = startup + active; at < startup + active + recovery; at++) {
      const w = new World();
      w.h.mp = 100;
      w.step([], [skill]);
      const m = move(w);
      for (let t = 1; t <= startup + active + recovery; t++) {
        expect(move(w)).toBe(m);
        w.step([], t === at ? [next] : []);
      }
      if (next === 'jump') expect(w.h.state).toBe(HeroState.Air);
      else expect(move(w)).toBe('x1');
    }
  });
});

describe('用 Z 取消 X 的收招', () => {
  /** 做到招式 m 的第 t 個 tick 為止，沿路按著 held；連段由 X 一路接上來 */
  const at = (w: World, m: string, t: number, held: Button[] = []) => {
    w.step(held, ['attack']);
    while (!(move(w) === m && w.h.attack!.t === t)) w.step(held, move(w) !== m && !w.h.attack!.queued ? ['attack'] : []);
  };
  /** 之後不再按鍵，回傳每個 tick 的招式，直到不在出招 */
  const after = (w: World, held: Button[] = []) => trace(w, held);
  const LENGTHS = { x1: X1, x2: X1, x3: X3 };

  test.each(Object.entries(LENGTHS))('%s：收招的每個 tick 按 Z 都當下起跳；預備、判定中按的，收招的第 1 個 tick 起跳', (m, { startup, active, recovery }) => {
    const swing = startup + active;
    for (let t = 0; t < swing + recovery - 1; t++) {
      const w = new World();
      at(w, m, t);
      let out = w.step([], ['jump']);
      let n = t + 1;
      while (w.h.state === HeroState.Attack) {
        out = w.step();
        n++;
      }
      expect(n).toBe(Math.max(t + 1, swing));
      expect(w.h.state).toBe(HeroState.Air);
      expect(out.vy).toBe(-launchSpeed(HERO.jumpHeight, HERO.gravity));
    }
  });

  test('X、X、Z：第二刀砍完才起跳', () => {
    const w = new World();
    w.step([], ['attack']);
    w.step([], ['attack']);
    w.step([], ['jump']);
    const moves = after(w);
    expect([...new Set(moves)]).toEqual(['x1', 'x2', undefined]);
    expect(moves.filter((m) => m === 'x2').length).toBe(X1.startup + X1.active);
    expect(w.h.state).toBe(HeroState.Air);
  });

  test('X、Z、X：第一刀砍完就起跳，在空中出 X1', () => {
    const w = new World();
    w.step([], ['attack']);
    for (let i = 0; i < 6; i++) w.step();
    w.step([], ['jump']);
    w.step([], ['attack']);
    after(w);
    expect(w.h.state).toBe(HeroState.Air);
    w.step();
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
  });

  test('同一個 tick 按 X 和 Z：先出 X，這一招砍完再跳', () => {
    const w = new World();
    w.step([], ['attack', 'jump']);
    expect(move(w)).toBe('x1');
    expect(after(w).length).toBe(X1.startup + X1.active);
    expect(w.h.state).toBe(HeroState.Air);
    const v = new World();
    v.step([], ['attack']);
    v.step([], ['attack', 'jump']);
    expect([...new Set(after(v))]).toEqual(['x1', 'x2', undefined]);
    expect(v.h.state).toBe(HeroState.Air);
  });

  /** 起跳後隔幾個 tick 出空中 X1，做到第 t 個 tick */
  const airAt = (t: number, doubleJumped = false) => {
    const w = new World();
    w.step(['jump'], ['jump']);
    for (let i = 0; i < 12; i++) w.step(['jump'], doubleJumped && i === 4 ? ['jump'] : []);
    w.step(['jump'], ['attack']);
    while (w.h.attack!.t < t) w.step(['jump']);
    return w;
  };

  test('空中 X 的收招按 Z 是二段跳；取消後在空中按 X 不會有第二輪', () => {
    const w = airAt(X1.startup + X1.active);
    expect(w.step(['jump'], ['jump']).vy).toBe(-launchSpeed(HERO.doubleJumpHeight, HERO.gravity));
    expect(w.h).toMatchObject({ state: HeroState.Air, doubleJumped: true });
    w.step(['jump'], ['attack']);
    expect(w.h.attack).toBeNull();
  });

  test('二段跳用過就不取消，按鍵留在預先輸入裡', () => {
    const w = airAt(X1.startup + X1.active, true);
    w.step(['jump'], ['jump']);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: true });
    expect(w.h.buffer.map((b) => b.button)).toContain('jump');
  });

  test('跑＋X 後在收招按 Z，還按著跑的方向：起跳就是跑速', () => {
    const w = new World();
    runRight(w);
    at(w, 'x1', X1.startup + X1.active, ['right']);
    expect(w.step(['right'], ['jump']).vx).toBe(HERO.runSpeed);
  });

  test('站在單向平台上 ↓＋Z 取消收招：往下穿過、不起跳', () => {
    const w = new World();
    w.y = w.floorY = -200;
    idle(w, 2);
    at(w, 'x1', X1.startup + X1.active);
    expect(w.step(['down'], ['jump']).dropThrough).toBe(true);
    expect(w.h.state).toBe(HeroState.Air);
  });

  test('X3 取消收招時，劍氣在判定開始就生成了', () => {
    const w = new World();
    at(w, 'x3', 0);
    let waves = 0;
    w.step([], ['jump']);
    while (w.h.state === HeroState.Attack) if (w.step().spawnWave) waves++;
    expect(waves).toBe(1);
    expect(w.h.state).toBe(HeroState.Air);
  });

  test.each([['dash', 'c_dash'], ['superA', 'a_slash'], ['superS', 's_catch'], ['superD', 'd_slash']] as [Button, string][])('%s 的收招中按 Z 不取消', (button, last) => {
    const w = new World();
    w.h.mp = HERO.mpMax;
    w.swordReturning = true;
    w.step([], [button]);
    while (!(move(w) === last && (last === 's_catch' || phaseOf(w.h) === 'recovery'))) w.step();
    if (last === 's_catch') w.swordHome = true;
    w.step();
    w.step([], ['jump']);
    w.step();
    expect(move(w)).toBe(last);
  });
});

describe('X 連段中轉向', () => {
  /** 出 X1 並先按好 X2，從第 from 個 tick 起按著 ←，直到接出 X2 */
  const turnInto = (w: World, from: number, jump: Button[] = []) => {
    w.step(jump, ['attack']);
    w.step(jump, ['attack']);
    let out = w.step(jump);
    while (move(w) === 'x1') {
      const holding = w.h.attack!.t + 1 >= from;
      out = w.step(holding ? [...jump, 'left'] : jump);
      if (move(w) === 'x1') expect(w.h.facing).toBe(1);
    }
    expect(move(w)).toBe('x2');
    return out;
  };

  test('接 X2 的那一刻按著反方向：轉過去出招、往新的方向踏；X1 的途中不轉', () => {
    const w = new World();
    turnInto(w, 3);
    expect(w.h.facing).toBe(-1);
    const from = w.x;
    while (w.h.attack && w.h.attack.t < X1.startup + X1.active) w.step();
    expect(w.x).toBeLessThan(from - 60);
  });

  test('接 X3 也一樣', () => {
    const w = new World();
    turnInto(w, 99);
    w.step([], ['attack']);
    while (move(w) === 'x2') w.step(['left']);
    expect(move(w)).toBe('x3');
    expect(w.h.facing).toBe(-1);
  });

  test('還在滑行時不轉', () => {
    const w = new World();
    runRight(w);
    turnInto(w, 14);
    expect(w.h.slideV).toBeGreaterThan(0);
    expect(w.h.facing).toBe(1);
  });

  test('空中接 X2 時轉向：帶著的速度改成往新方向 400', () => {
    const w = new World();
    runRight(w);
    w.step(['right', 'jump'], ['jump']);
    for (let i = 0; i < 8; i++) w.step(['right', 'jump']);
    const out = turnInto(w, 14, ['jump']);
    expect(w.h.attack).toMatchObject({ move: 'x2', air: true });
    expect(w.h.facing).toBe(-1);
    expect(out.vx).toBeCloseTo(-HERO.airTurnSpeed - X2_START);
  });
});

describe('用反方向取消 X 的收招', () => {
  const SWING = X1.startup + X1.active;
  const LENGTH = SWING + X1.recovery;
  /** 出 X1，做到第 t 個 tick */
  const x1At = (t: number) => {
    const w = new World();
    w.h.mp = 100;
    w.step([], ['attack']);
    while (w.h.attack!.t < t) w.step();
    return w;
  };
  /** 出 X1，途中連按兩下 ← 並按住；extra 是更早按的鍵 */
  const doubleTapped = (extra: Button[] = []) => {
    const w = x1At(1);
    w.step([], extra);
    w.step([], ['left']);
    w.step();
    w.step([], ['left']);
    return w;
  };
  /** 按著 held 做到不在 X1，回傳最後那個 tick 的輸出 */
  const leaveX1 = (w: World, held: Button[]) => {
    let out = w.step(held);
    while (move(w) === 'x1') out = w.step(held);
    return out;
  };

  test('收招的任何一個 tick 按反方向：當下轉身往回走；連按兩下就是往回跑', () => {
    for (let t = SWING - 1; t < LENGTH - 1; t++) {
      const w = x1At(t);
      expect(w.step([], ['left']).vx).toBe(-HERO.walkSpeed);
      expect(w.h).toMatchObject({ state: HeroState.Walk, facing: -1, attack: null });
    }
    for (let t = SWING; t < LENGTH - 1; t++) {
      const w = x1At(t - 2);
      w.step([], ['left']);
      w.step();
      expect(w.step([], ['left']).vx).toBe(-HERO.runSpeed);
      expect(w.h).toMatchObject({ state: HeroState.Run, facing: -1 });
    }
  });

  test('預備、判定中按著反方向：收招的第 1 個 tick 才取消', () => {
    const w = x1At(1);
    let n = 1;
    while (move(w) === 'x1') {
      expect(w.h.facing).toBe(1);
      w.step(['left']);
      n++;
    }
    expect(n).toBe(SWING);
    expect(w.h.state).toBe(HeroState.Walk);
  });

  test('X3 的收招也能取消；空中不取消', () => {
    const w = new World();
    toX3(w);
    while (w.h.attack!.t < X3.startup + X3.active) w.step();
    expect(w.step(['left']).vx).toBe(-HERO.walkSpeed);

    const v = new World();
    v.step(['jump'], ['jump']);
    for (let i = 0; i < 12; i++) v.step(['jump']);
    v.step(['jump'], ['attack']);
    while (v.h.attack!.t < SWING) v.step(['jump']);
    v.step(['jump', 'left']);
    expect(v.h.attack).toMatchObject({ move: 'x1', air: true });
    expect(v.h.facing).toBe(1);
  });

  // 收招開始時同時有好幾件事可做：由上到下
  test('優先順序 1：記下的技能先發動', () => {
    const w = doubleTapped(['dash']);
    leaveX1(w, ['left']);
    expect(move(w)).toBe('c_dash');
  });

  test('優先順序 2：連按兩下反方向，就算先按了 X 也往回跑、不出 X2', () => {
    const w = doubleTapped(['attack']);
    expect(leaveX1(w, ['left']).vx).toBe(-HERO.runSpeed);
    expect(w.h.state).toBe(HeroState.Run);
    for (let i = 0; i < 30; i++) {
      w.step(['left']);
      expect(w.h.attack).toBeNull();
    }
  });

  test('優先順序 2：連按兩下反方向，先按的 Z 不會不見：用跑速往回跳', () => {
    const w = doubleTapped(['jump']);
    expect(leaveX1(w, ['left']).vx).toBe(-HERO.runSpeed);
    expect(w.h).toMatchObject({ state: HeroState.Air, facing: -1 });
  });

  test('優先順序 3：先按了 X、只按住反方向，就轉身出 X2（之後才輪到 Z）', () => {
    const w = x1At(1);
    w.step([], ['attack']);
    w.step([], ['jump']);
    leaveX1(w, ['left']);
    expect(move(w)).toBe('x2');
    expect(w.h.facing).toBe(-1);
  });

  test('優先順序 4：先按了 Z、按住反方向，就往反方向起跳', () => {
    const w = x1At(1);
    w.step([], ['jump']);
    expect(leaveX1(w, ['left']).vx).toBe(-HERO.walkSpeed);
    expect(w.h).toMatchObject({ state: HeroState.Air, facing: -1 });
  });

  test('優先順序 5：只按住反方向，就轉身往回走', () => {
    const w = x1At(1);
    expect(leaveX1(w, ['left']).vx).toBe(-HERO.walkSpeed);
    expect(w.h.state).toBe(HeroState.Walk);
  });

  test('取消後連按 X：下一次 X1 不早於原本收招結束的那個 tick；Z、C 照常', () => {
    const cancelled = () => {
      const w = x1At(SWING - 1);
      w.step(['left']);
      return w;
    };
    const w = cancelled();
    let n = SWING;
    while (!w.h.attack) {
      w.step([], ['attack']);
      n++;
    }
    expect(n).toBe(LENGTH);
    expect(w.h.attack).toMatchObject({ move: 'x1', air: false });
    // 這段時間按一次的 X 留在預先輸入裡
    const once = cancelled();
    once.step([], ['attack']);
    for (let i = SWING + 1; i < LENGTH; i++) once.step();
    expect(move(once)).toBe('x1');

    const z = cancelled();
    z.step([], ['jump']);
    expect(z.h.state).toBe(HeroState.Air);
    const c = cancelled();
    c.step([], ['dash']);
    expect(move(c)).toBe('c_dash');
  });

  test('被打之後不用再等', () => {
    const w = x1At(SWING - 1);
    w.step(['left']);
    hurtHero(w.h, 1, 1);
    expect(w.h.xReadyAt).toBe(0);
  });

  test('還在滑行時取消：回到滑行、照反方向煞車，停下來才轉身', () => {
    const w = new World();
    runRight(w);
    w.step(['right'], ['attack']);
    while (w.h.attack!.t < SWING - 1) w.step();
    const before = w.h.slideV;
    const out = w.step(['left']);
    expect(w.h).toMatchObject({ state: HeroState.Slide, facing: 1, attack: null });
    expect(out.vx).toBeCloseTo(before - w.h.slideDecel * HERO.brakeTurnFactor);
    while (w.h.state === HeroState.Slide) {
      expect(w.h.facing).toBe(1);
      w.step(['left']);
    }
    expect(w.h).toMatchObject({ state: HeroState.Walk, facing: -1 });
  });

  test('20 秒內，XXX 後用反方向取消、再轉回來連打，斬擊不比站著連打 XXX 多', () => {
    /** 每個 tick 都按 X；tap(w) 為真時點一下反方向，之後點回原來的方向 */
    const slashes = (cancel: boolean) => {
      const w = new World();
      let count = 0;
      for (let i = 0; i < 20 * TICK_HZ; i++) {
        const a = w.h.attack;
        const back = cancel && a?.move === 'x3' && phaseOf(w.h) !== 'startup' && a.t >= X3.startup + X3.active - 1;
        const turnBack = cancel && !a && w.h.facing < 0;
        w.step([], back ? ['left'] : turnBack ? ['right', 'attack'] : ['attack']);
        if (w.h.attack && w.h.attack.t === 0) count++;
      }
      return count;
    };
    expect(slashes(true)).toBeGreaterThan(20);
    expect(slashes(true)).toBeLessThanOrEqual(slashes(false));
  });
});

describe('滑行中反方向出 X：立刻轉身，動能留著', () => {
  /** 往右跑，放開後滑 slid 個 tick（0＝跑步中直接按），按 ←＋X */
  const turnSlash = (slid = 0, w = new World()) => {
    runRight(w);
    for (let i = 0; i < slid; i++) w.step();
    const from = w.x;
    const out = w.step([], ['left', 'attack']);
    return { w, from, out };
  };

  test.each([0, 1])('放開後 %i tick 按 ←＋X：那個 tick 就面向左出 X1，6 tick 內到判定格；往右滑 50～70 px 停住，放不放開 ← 都一樣', (slid) => {
    for (const held of [['left'], []] as Button[][]) {
      const { w, from, out } = turnSlash(slid);
      expect(move(w)).toBe('x1');
      expect(w.h.facing).toBe(-1);
      expect(out.vx).toBeGreaterThan(400);
      let firstActive = 0;
      for (let n = 1; w.h.slideV !== 0; n++) {
        // 收招可以用反方向取消，所以只看到停住為止
        w.step(held);
        if (!firstActive && activeFrame(w.h)) firstActive = n;
      }
      expect(firstActive).toBeLessThanOrEqual(6);
      expect(move(w)).toBe('x1');
      expect(w.x - from).toBeGreaterThanOrEqual(50);
      expect(w.x - from).toBeLessThanOrEqual(70);
      const stopped = w.x;
      w.step(held);
      expect(w.x).toBe(stopped);
    }
  });

  test('放開久了才出招，就滑得更短', () => {
    const { w, from } = turnSlash(25);
    while (w.h.slideV !== 0) w.step();
    expect(w.x - from).toBeGreaterThan(0);
    expect(w.x - from).toBeLessThan(40);
  });

  test('滑的方向有敵人：停在剩一段間距的地方，不會再靠近', () => {
    const w = new World();
    runRight(w);
    // 主角 hurtbox 半寬 34、敵人半寬 66：近緣在前方 60 px
    const e: XFoe = { id: 'behind', box: { left: w.x + 34 + 60, right: w.x + 34 + 60 + 132, top: -140, bottom: 0 }, vx: 0 };
    w.enemies = [e];
    w.step([], ['left', 'attack']);
    while (w.h.state === HeroState.Attack) w.step();
    expect(e.box.left - toWorld(hitboxes.hurtbox, w.x, w.y, -1).right).toBeCloseTo(X_SPACING.gap);
    expect(w.h.slideV).toBe(0);
  });

  test('滑的方向有牆：停在牆前', () => {
    const w = new World();
    runRight(w);
    w.wallRight = w.x + 20;
    w.step([], ['left', 'attack']);
    for (let i = 0; i < 5; i++) w.step();
    expect(w.x).toBe(w.wallRight);
    expect(w.h.slideV).toBe(0);
    expect(w.step().vx).toBeCloseTo(0);
  });

  test('轉過去那一側的敵人太近：照保持間距慢慢退，動能結束', () => {
    const w = new World();
    runRight(w);
    w.enemies = [{ id: 'near', box: { left: w.x - 34 - 10 - 132, right: w.x - 34 - 10, top: -140, bottom: 0 }, vx: 0 }];
    const out = w.step([], ['left', 'attack']);
    expect(out.vx).toBeCloseTo(X_SPACING.pushSpeed);
    expect(w.h.slideV).toBe(0);
  });

  test('接 X2 時動能還沒滑完：往前踏和剩下的動能相加', () => {
    const { w } = turnSlash();
    w.step([], ['attack']);
    let out = w.step();
    while (move(w) !== 'x2') {
      // 平常在 X1 揮完時剛好滑完，這裡讓它多滑一點
      w.h.slideV = Math.min(w.h.slideV, -200);
      out = w.step();
    }
    expect(w.h.facing).toBe(-1);
    expect(w.h.slideV).toBeLessThan(0);
    expect(out.vx).toBeCloseTo(-X2_START - w.h.slideV);
  });

  test('動能還沒滑完時按著滑的方向取消收招：不滑了，轉回去走', () => {
    const { w } = turnSlash();
    while (w.h.attack!.t < X1.startup + X1.active - 1) w.step();
    expect(w.step(['right']).vx).toBe(HERO.walkSpeed);
    expect(w.h).toMatchObject({ state: HeroState.Walk, facing: 1, slideV: 0 });
  });

  test('滑出平台邊緣就照一般重力掉下去', () => {
    const w = new World();
    w.y = w.floorY = -200;
    runRight(w);
    w.step([], ['left', 'attack']);
    w.floorY = 0;
    for (let i = 0; i < 4; i++) w.step();
    expect(move(w)).toBe('x1');
    expect(w.y).toBeGreaterThan(-200);
  });
});

test('鏡頭往前移只看跑步與跑跳：走路、滑行、出招、受擊都不算', () => {
  const w = new World();
  w.step([], ['right']);
  expect(runDirection(w.h)).toBe(0);
  runRight(w);
  expect(runDirection(w.h)).toBe(1);
  w.step(['right', 'jump'], ['jump']);
  w.step(['right', 'jump']);
  expect(runDirection(w.h)).toBe(1);
  w.step(['left', 'jump']);
  expect(runDirection(w.h)).toBe(0);

  const v = new World();
  runRight(v);
  v.step();
  expect(v.h.state).toBe(HeroState.Slide);
  expect(runDirection(v.h)).toBe(0);
  runRight(v);
  v.step(['right'], ['attack']);
  expect(runDirection(v.h)).toBe(0);
  hurtHero(v.h, 1, -1);
  v.step();
  expect(runDirection(v.h)).toBe(0);
});

describe('停下來說話', () => {
  test.each([HeroState.Idle, HeroState.Walk, HeroState.Run, HeroState.Slide])('站在地上（狀態 %s）：回到待機、面向對方、不再往前滑', (state) => {
    const h = Object.assign(newHero(MOVES), { state, slideV: 300, idleTicks: 99 });
    expect(standFor(h, -30)).toBe(true);
    expect(h).toMatchObject({ state: HeroState.Idle, facing: -1, slideV: 0, idleTicks: 0 });
    // 剛好站在同一點：維持原本的面向
    standFor(h, 0);
    expect(h.facing).toBe(-1);
  });

  test.each([HeroState.Air, HeroState.Attack, HeroState.Hurt, HeroState.Dead, HeroState.Doze, HeroState.Wake])('空中、出招、受擊、打盹中（狀態 %s）：不行，什麼都不變', (state) => {
    const h = Object.assign(newHero(MOVES), { state });
    expect(standFor(h, -30)).toBe(false);
    expect(h).toMatchObject({ state, facing: 1 });
  });
});

describe('被黏網纏住', () => {
  const caught = () => {
    const w = new World();
    expect(webHero(w.h)).toBe(true);
    return w;
  };
  const swing = (w: World, n: number) => {
    for (let i = 0; i < n; i++) {
      w.step([], ['attack']);
      idle(w, 60);
    }
  };

  test('不扣血、不硬直；走、跑剩 40%', () => {
    const w = caught();
    expect([w.h.web.on, w.h.hp, w.h.state, w.h.invulnTicks]).toEqual([true, HERO.hpMax, HeroState.Idle, 0]);
    expect(w.step([], ['right']).vx).toBeCloseTo(HERO.walkSpeed * 0.4);
    w.step();
    expect(w.step([], ['right']).vx).toBeCloseTo(HERO.runSpeed * 0.4);
    expect(runDirection(w.h)).toBe(1);
  });

  test('一段跳、二段跳的高度也剩 40%，空中移動一樣變慢', () => {
    const w = caught();
    w.step(['jump'], ['jump']);
    w.untilLanded(['jump']);
    expect(-w.top).toBeCloseTo(HERO.jumpHeight * 0.4, 0);
    w.top = 0;
    w.step(['jump'], ['jump']);
    while (w.vy < 0) w.step(['jump']);
    const from = w.y;
    w.step(['jump', 'right'], ['jump']);
    expect(w.step(['jump', 'right']).vx).toBeCloseTo(HERO.walkSpeed * 0.4);
    w.untilLanded(['jump']);
    expect(from - w.top).toBeCloseTo(HERO.doubleJumpHeight * 0.4, -1);
  });

  test('揮空也算，分三次揮，第三段解除；解除後速度恢復', () => {
    const w = caught();
    swing(w, 2);
    expect([w.h.web.on, w.h.web.cuts]).toEqual([true, 2]);
    swing(w, 1);
    expect(w.h.web.on).toBe(false);
    expect(w.step([], ['right']).vx).toBe(HERO.walkSpeed);
  });

  test('連段 X1、X2 不解除，X3 揮出去的那一刻解除', () => {
    const w = caught();
    const seen: string[] = [];
    w.step([], ['attack']);
    for (let i = 0; i < 120 && w.h.attack; i++) {
      if (w.h.web.on) seen.push(w.h.attack.move);
      w.step([], ['attack']);
      if (!w.h.web.on) break;
    }
    expect([...new Set(seen)]).toEqual(['x1', 'x2', 'x3']);
    expect(activeFrame(w.h)?.move).toBe('x3');
  });

  test('空中揮也算', () => {
    const w = caught();
    w.step(['jump'], ['jump']);
    idle(w, 5);
    w.step([], ['attack']);
    w.untilLanded();
    expect(w.h.web.cuts).toBe(1);
  });

  test('按 C 立刻解除；MP 不夠、畫面內沒有敵人放不出來就不算', () => {
    const w = caught();
    w.h.mp = DASH.cost - 1;
    w.step([], ['dash']);
    w.step([], ['superA']);
    expect(w.h.web.on).toBe(true);
    w.h.mp = 300;
    w.enemyInView = false;
    w.step([], ['superS']);
    expect(w.h.web.on).toBe(true);
    idle(w, 30);
    w.step([], ['dash']);
    expect(move(w)).toBe('c_dash');
    expect(w.h.web.on).toBe(false);
  });

  test('無敵中網會穿過去；一般受傷不會解除，倒下會', () => {
    const w = new World();
    hurtHero(w.h, 10, 1);
    expect(webHero(w.h)).toBe(false);
    expect(w.h.web.on).toBe(false);
    const c = caught();
    hurtHero(c.h, 10, 1);
    expect(c.h.web.on).toBe(true);
    c.h.invulnTicks = 0;
    hurtHero(c.h, HERO.hpMax, 1);
    expect(c.h.web.on).toBe(false);
  });
});
