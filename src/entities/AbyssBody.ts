import Phaser from 'phaser';
import type { Manifest } from '../data/manifest';
import { ARMOR_FX } from '../data/tuning';
import { kneeAt, LEGS, SHIN, THIGH, type Point } from './abyssLegs';
import { EnemyState, type EnemyLogic } from './enemyLogic';

/** 離鏡頭遠的四條腿暗一點，前後才分得開 */
const FAR_TINT = 0x6d6f80;
/** 前傾時繞著身體的中心轉（相對腳底中心） */
const HEART = { x: -20, y: -470 };
/** 脖子接在身體的哪裡 */
const NECK = { x: 90, y: -450 };
/** 落下之前，正中央地上的影子 */
const SHADOW = { w: 720, h: 60, color: 0x14061f, alpha: 0.7 };
/** 倒下之後，在最後幾個 tick 淡出 */
const FADE_TICKS = 20;

/** 一個部件：圖，和墊在後面、放大一點的外框 */
interface Part {
  image: Phaser.GameObjects.Image;
  edge: Phaser.GameObjects.Image;
}

// 深淵巨蛛的樣子：頭、身體、八條腿分開畫，照邏輯給的姿勢拼起來。只管畫，不影響判定
export class AbyssBody {
  private readonly view: Phaser.GameObjects.Container;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly legs: { thigh: Part; shin: Part }[];
  private readonly trunk: Part;
  private readonly neck: Part;
  private readonly head: Part;
  outlined = false;

  constructor(scene: Phaser.Scene, manifest: Manifest) {
    this.shadow = scene.add.ellipse(0, 0, SHADOW.w, SHADOW.h, SHADOW.color, SHADOW.alpha);
    const image = (name: string) => {
      const { canvas, pivot, atlas, frames } = manifest.groups[`enemies/abyss_spider/${name}`];
      return scene.add.image(0, 0, atlas, `enemies/abyss_spider/${name}/${frames![0].file}`).setOrigin(pivot![0] / canvas[0], pivot![1] / canvas[1]);
    };
    const part = (name: string): Part => ({ image: image(name), edge: image(name).setTint(ARMOR_FX.color).setTintMode(Phaser.TintModes.FILL) });
    this.legs = LEGS.map((_, i) => ({ thigh: part('thigh'), shin: part(i % 4 === 0 ? 'claw' : 'shin') }));
    this.trunk = part('body');
    this.neck = part('neck');
    this.head = part('idle');
    // 由後往前：遠的腿、脖子、身體、近的腿、頭（臉不能被腿擋住）。外框墊在同一層的後面
    const leg = (i: number) => [this.legs[i].shin, this.legs[i].thigh];
    const layers = [[7, 6, 5, 4].flatMap(leg), [this.neck, this.trunk], [3, 2, 1, 0].flatMap(leg), [this.head]];
    this.view = scene.add.container(0, 0, layers.flatMap((parts) => [...parts.map((p) => p.edge), ...parts.map((p) => p.image)]));
  }

  destroy() {
    this.view.destroy();
    this.shadow.destroy();
  }

  /** flash＝整隻正在閃的顏色；outlined＝霸體的外框要不要顯示 */
  show(e: EnemyLogic, x: number, y: number, flash: number | null, outlined: boolean) {
    const { pose, feet, phase, ground } = e.abyss!;
    const f = e.facing;
    this.outlined = outlined;
    const tilt = Phaser.Math.DegToRad(pose.tilt);
    const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
    /** 身體上的一點（面向右、相對腳底中心）現在在世界座標的哪裡 */
    const at = (p: Point): Point => {
      const [dx, dy] = [p.x - HEART.x, p.y - HEART.y];
      return { x: x + f * (HEART.x + dx * cos - dy * sin + pose.x), y: y + HEART.y + dx * sin + dy * cos + pose.y };
    };
    const put = ({ image, edge }: Part, p: Point, rotation: number, scaleX: number, scaleY: number, tint: number | null) => {
      image.setPosition(p.x, p.y).setRotation(rotation).setScale(scaleX, scaleY);
      if (flash !== null) image.setTint(flash).setTintMode(Phaser.TintModes.FILL);
      else if (tint !== null) image.setTint(tint).setTintMode(Phaser.TintModes.MULTIPLY);
      else image.clearTint();
      edge.setVisible(outlined);
      if (!outlined) return;
      // 四周各多 outlinePx：從圖的中心放大，定位點不在中心的要補回來
      const { width, height } = image;
      const [gx, gy] = [(ARMOR_FX.outlinePx * 2) / Math.abs(width * scaleX), (ARMOR_FX.outlinePx * 2) / Math.abs(height * scaleY)];
      const [ox, oy] = [(image.originX - 0.5) * width * scaleX * gx, (image.originY - 0.5) * height * scaleY * gy];
      edge.setPosition(p.x + ox * Math.cos(rotation) - oy * Math.sin(rotation), p.y + ox * Math.sin(rotation) + oy * Math.cos(rotation));
      edge.setRotation(rotation).setScale(scaleX * (1 + gx), scaleY * (1 + gy));
    };
    /** 一節腿：圖是直的，上端接 from、下端接 to */
    const limb = (part: Part, from: Point, to: Point, length: number, tint: number | null) =>
      put(part, from, Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2, f, Math.hypot(to.x - from.x, to.y - from.y) / length, tint);

    LEGS.forEach(({ hip, rest, far }, i) => {
      const from = at(hip);
      const { knee } = kneeAt(from, feet[i], f * Math.sign(rest));
      const tint = far ? FAR_TINT : null;
      limb(this.legs[i].thigh, from, knee, THIGH, tint);
      limb(this.legs[i].shin, knee, feet[i], SHIN, tint);
    });
    put(this.trunk, at({ x: 0, y: HEART.y }), f * tilt, f, 1, null);
    const head = { x: x + f * pose.head.x, y: y + pose.head.y };
    limb(this.neck, at(NECK), head, 140, null);
    const mouth = phase === 'down' ? 'dizzy' : phase === 'back' || phase === 'lunge' ? 'bite' : 'idle';
    for (const o of [this.head.image, this.head.edge]) o.setFrame(`enemies/abyss_spider/${mouth}/${mouth}_00`, false, false);
    put(this.head, head, f * tilt, f, 1, null);
    this.view.setAlpha(e.state === EnemyState.Death ? Math.min(1, e.ticks / FADE_TICKS) : 1);
    this.shadow.setPosition(x, ground).setVisible(phase === 'aim' || phase === 'plunge');
  }
}
