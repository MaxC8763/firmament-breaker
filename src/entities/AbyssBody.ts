import Phaser from 'phaser';
import type { Manifest } from '../data/manifest';
import { ARMOR_FX } from '../data/tuning';
import { kneeAt, LEGS, SHIN, THIGH, type Point } from './abyssLegs';
import { bodyPoint, headOf } from './abyssLogic';
import { EnemyState, type EnemyLogic } from './enemyLogic';

/** 離鏡頭遠的四條腿暗一點，前後才分得開 */
const FAR_TINT = 0x6d6f80;
/** 離鏡頭近的四隻腳踩得比較低：站在主角的這一側 */
const NEAR_DROP = 16;
/** 近的四條腿畫在主角前面，從底下跑過去才像穿過牠 */
const NEAR_DEPTH = 1;
/** 身體的圖的定位點（相對腳底中心） */
const TRUNK = { x: 0, y: -470 };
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
  /** 主角後面的（遠的腿、身體、頭）、前面的（近的腿） */
  private readonly views: Phaser.GameObjects.Container[];
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly legs: { thigh: Part; shin: Part }[];
  private readonly trunk: Part;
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
    this.head = part('idle');
    // 由後往前：遠的腿、身體、頭、近的腿。外框墊在同一層的後面
    const leg = (i: number) => [this.legs[i].shin, this.legs[i].thigh];
    const view = (layers: Part[][]) => scene.add.container(0, 0, layers.flatMap((parts) => [...parts.map((p) => p.edge), ...parts.map((p) => p.image)]));
    this.views = [view([[7, 6, 5, 4].flatMap(leg), [this.trunk], [this.head]]), view([[3, 2, 1, 0].flatMap(leg)]).setDepth(NEAR_DEPTH)];
  }

  destroy() {
    for (const v of this.views) v.destroy();
    this.shadow.destroy();
  }

  /** flash＝整隻正在閃的顏色；outlined＝霸體的外框要不要顯示 */
  show(e: EnemyLogic, x: number, y: number, flash: number | null, outlined: boolean) {
    const { pose, feet, phase, ground } = e.abyss!;
    const f = e.facing;
    this.outlined = outlined;
    const tilt = Phaser.Math.DegToRad(pose.tilt);
    /** 身體上的一點（面向右、相對腳底中心）現在在世界座標的哪裡 */
    const world = (p: Point): Point => ({ x: x + f * p.x, y: y + p.y });
    const at = (p: Point): Point => world(bodyPoint(pose, p));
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
    /** 一節腿：圖的上端接 from、下端接 to，中段往右彎；side＝−1 的後腿左右翻過來，都往外彎、往上拱 */
    const limb = (part: Part, from: Point, to: Point, length: number, side: number, tint: number | null) =>
      put(part, from, Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2, side, Math.hypot(to.x - from.x, to.y - from.y) / length, tint);

    LEGS.forEach((leg, i) => {
      const { hip, rest, far } = leg;
      const from = at(hip);
      const foot = { x: feet[i].x, y: feet[i].y + (far ? 0 : NEAR_DROP) };
      const side = f * Math.sign(rest);
      const { knee } = kneeAt(from, foot, side, leg);
      const tint = far ? FAR_TINT : null;
      limb(this.legs[i].thigh, from, knee, THIGH, side, tint);
      limb(this.legs[i].shin, knee, foot, SHIN, side, tint);
    });
    put(this.trunk, at(TRUNK), f * tilt, f, 1, null);
    const mouth = phase === 'down' ? 'dizzy' : phase === 'back' || phase === 'lunge' ? 'bite' : 'idle';
    for (const o of [this.head.image, this.head.edge]) o.setFrame(`enemies/abyss_spider/${mouth}/${mouth}_00`, false, false);
    put(this.head, world(headOf(pose)), f * tilt, f, 1, null);
    for (const v of this.views) v.setAlpha(e.state === EnemyState.Death ? Math.min(1, e.ticks / FADE_TICKS) : 1);
    this.shadow.setPosition(x, ground).setVisible(phase === 'aim' || phase === 'plunge');
  }
}
