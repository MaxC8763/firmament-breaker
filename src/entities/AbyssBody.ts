import Phaser from 'phaser';
import type { Manifest } from '../data/manifest';
import { ARMOR_FX } from '../data/tuning';
import { FAR_LEGS, FAR_TINT, layout, NEAR_LEGS, shinOf, type Placed } from './abyssLayout';
import { LEGS } from './abyssLegs';
import { roarOf } from './abyssLogic';
import { EnemyState, type EnemyLogic } from './enemyLogic';

/** 近的四條腿畫在主角前面，從底下跑過去才像穿過牠 */
const NEAR_DEPTH = 1;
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
    this.legs = LEGS.map((_, i) => ({ thigh: part('thigh'), shin: part(shinOf(i)) }));
    this.trunk = part('body');
    this.head = part('idle');
    // 由後往前：遠的腿、身體、頭、近的腿。外框墊在同一層的後面
    const leg = (i: number) => [this.legs[i].shin, this.legs[i].thigh];
    const view = (layers: Part[][]) => scene.add.container(0, 0, layers.flatMap((parts) => [...parts.map((p) => p.edge), ...parts.map((p) => p.image)]));
    this.views = [view([FAR_LEGS.flatMap(leg), [this.trunk], [this.head]]), view([NEAR_LEGS.flatMap(leg)]).setDepth(NEAR_DEPTH)];
  }

  destroy() {
    for (const v of this.views) v.destroy();
    this.shadow.destroy();
  }

  /** flash＝整隻正在閃的顏色；outlined＝霸體的外框要不要顯示 */
  show(e: EnemyLogic, x: number, y: number, flash: number | null, outlined: boolean) {
    const { pose, feet, phase, ground } = e.abyss!;
    this.outlined = outlined;
    const put = ({ image, edge }: Part, { rotation, scaleX, scaleY, ...p }: Placed, tint: number | null) => {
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
    const { legs, trunk, head } = layout({ x, y }, e.facing, pose, feet);
    legs.forEach(({ thigh, shin }, i) => {
      const tint = LEGS[i].far ? FAR_TINT : null;
      put(this.legs[i].thigh, thigh, tint);
      put(this.legs[i].shin, shin, tint);
    });
    put(this.trunk, trunk, null);
    const mouth = phase === 'down' ? 'dizzy' : phase === 'back' || phase === 'lunge' || roarOf(e.abyss!)?.open ? 'bite' : 'idle';
    for (const o of [this.head.image, this.head.edge]) o.setFrame(`enemies/abyss_spider/${mouth}/${mouth}_00`, false, false);
    put(this.head, head, null);
    for (const v of this.views) v.setAlpha(e.state === EnemyState.Death ? Math.min(1, e.ticks / FADE_TICKS) : 1);
    this.shadow.setPosition(x, ground).setVisible(phase === 'aim' || phase === 'plunge');
  }
}
