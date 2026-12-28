import { moveRails, railAt, type MoverData, type Rail } from '../combat/mover';
import { overlaps, toWorld, type Box } from '../combat/hitbox';
import { dropped, footingAt, slide, solidsOf, zoneBox } from '../combat/terrain';
import { newHero, tickHero, type HeroMoves } from '../entities/heroLogic';
import { frameOf, type Button, type InputFrame } from '../input/input';
import hitboxes from './hitboxes.json';
import type { ArtGroup } from './manifest';
import type { MapData, Platform } from './maps';
import { GRAVITY, GROUND_Y, HERO, TICK_HZ } from './tuning';

// 用遊戲真正的主角邏輯與地形碰撞，一個 tick 一個 tick 跳跳看。只給測試用
const metas = import.meta.glob<ArtGroup>('../../art/placeholder/hero/*/meta.json', { eager: true, import: 'default' });
const MOVES: HeroMoves = Object.fromEntries(Object.entries(metas).map(([file, meta]) => [`hero/${file.split('/').at(-2)}`, meta]));
/** body 半寬：腳的這個範圍內踩得到平台 */
export const HALF = -hitboxes.body.x;

export interface Course {
  platforms: Platform[];
  solids: Box[];
  crystals: Box[];
  movers: MoverData[];
}
const FLAT: Box = { left: -1e6, right: 1e6, top: GROUND_Y, bottom: GROUND_Y + 240 };
/** 一條平地加幾個單向平台 */
export const flatCourse = (platforms: Platform[]): Course => ({ platforms, solids: [FLAT], crystals: [], movers: [] });
export const caveCourse = (map: MapData): Course => ({
  platforms: map.platforms,
  solids: solidsOf({ width: map.width!, ...map.cave! }),
  crystals: map.cave!.crystals.map(zoneBox),
  movers: map.cave!.movers ?? [],
});

export class Sim {
  readonly logic = newHero(MOVES);
  x: number;
  y: number;
  private vy = 0;
  private side = { left: false, right: false };
  private ledge: Platform | null = null;
  private drop: Platform | null = null;
  readonly rails: Rail[];
  private readonly ledges: Platform[];
  ground = true;
  /** 離平地的地面最高多少 */
  top = 0;
  /** 碰到晶刺了 */
  hurt = false;

  /** t＝機關走到第幾個 tick */
  constructor(private readonly on: Course, x: number, y?: number, public t = 0) {
    this.logic.mp = HERO.mpMax;
    this.x = x;
    this.y = y ?? on.platforms.find((p) => p.x <= x && x <= p.x + p.w)?.top ?? GROUND_Y;
    this.rails = on.movers.map((m) => railAt(m, t));
    this.ledges = [...on.platforms, ...this.rails.map((r) => r.ledge)];
    this.ledge = this.ledges.find((p) => p.top === this.y && p.x - HALF < x && x < p.x + p.w + HALF) ?? null;
  }

  get body(): Box {
    return toWorld(hitboxes.body, this.x, this.y, 1);
  }

  /** 腳下的那一塊；空中是 null */
  footing() {
    return this.ground ? footingAt(this.body, this.on.solids, this.ledges) : null;
  }

  step(held: Button[], pressed: Button[] = []) {
    this.play(frameOf(held, pressed));
  }

  play(frame: InputFrame) {
    const out = tickHero(this.logic, {
      frame,
      onGround: this.ground,
      onPlatform: this.ground && this.ledge !== null,
      vy: this.vy,
      blocked: this.side,
      dashReach: () => 720,
      touching: () => false,
      enemyInView: false,
      swordHome: false,
      swordReturning: false,
      xSpace: () => ({ hero: { left: -34, right: 34, top: -222, bottom: 0 }, enemies: [], backRoom: Infinity }),
    });
    if (out.dropThrough) this.drop = this.ledge;
    if (out.vy !== null) this.vy = out.vy;
    if (out.gravity) this.vy = Math.min(HERO.maxFallSpeed, this.vy + GRAVITY / TICK_HZ);
    const carried = moveRails(this.rails, ++this.t, { body: this.body, on: this.ledge, falling: this.vy >= 0 }, this.on.solids);
    this.x += carried.dx;
    this.y += carried.dy;
    const ledges = this.ledges.filter((p) => p !== this.drop);
    const m = slide(this.body, out.vx / TICK_HZ, this.vy / TICK_HZ, this.on.solids, ledges);
    this.x += m.dx;
    this.y += m.dy;
    this.side = { left: m.left, right: m.right };
    if (m.up || m.down) this.vy = 0;
    this.ground = m.down;
    this.ledge = m.ledge;
    if (this.drop && dropped(this.drop, this.y, this.vy)) this.drop = null;
    this.top = Math.max(this.top, GROUND_Y - this.y);
    const hurtbox = toWorld(hitboxes.hurtbox, this.x, this.y, 1);
    this.hurt ||= this.on.crystals.some((c) => overlaps(c, hurtbox));
  }
}
