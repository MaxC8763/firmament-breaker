import Phaser from 'phaser';
import { armored } from '../combat/armor';
import { toWorld } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import type { Manifest } from '../data/manifest';
import { ARMOR_FX, ENEMIES, ENEMY, GRAVITY, GROUND_Y, ticks, type EnemyKind } from '../data/tuning';
import type { Stage } from '../scenes/Stage';
import { attackFrame, EnemyState, holdTicks, newEnemy, tickEnemy, type EnemyLogic } from './enemyLogic';

/** 各狀態播哪個動作：動畫鍵是 enemies/<種類>/<動作> */
const ACTION: Record<EnemyState, string> = {
  [EnemyState.Idle]: 'idle',
  [EnemyState.Walk]: 'move',
  [EnemyState.Attack]: 'attack',
  [EnemyState.Hurt]: 'hurt',
  [EnemyState.Dying]: 'hurt',
  [EnemyState.Death]: 'death',
  [EnemyState.Gone]: 'death',
};

/** 外框用幾張圖：往四面八方各偏一點，排得夠密，邊緣才是連續的實線 */
const OUTLINE_COPIES = 12;

// 雜兵的薄殼：物理 body、動畫、翻面、閃白、霸體的外框；決策都在 enemyLogic
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  readonly logic: EnemyLogic;
  /** 閃白還剩幾個 tick */
  private flashTicks = 0;
  /** 上一幀有沒有霸體：變了就播破甲或回復的特效 */
  private wasArmored: boolean;
  /** 霸體的外框：和目前同一格的圖塗成一色，往四周偏移墊在身體後面；沒有霸體的雜兵是空的 */
  private readonly outline: Phaser.GameObjects.Image[];

  /** id：種類加上在這張地圖配置裡的序號（例：heavy3） */
  constructor(scene: Phaser.Scene, manifest: Manifest, kind: EnemyKind, x: number, readonly id: string) {
    const idle = manifest.groups[`enemies/${kind}/idle`];
    super(scene, x, GROUND_Y, 'art', `enemies/${kind}/idle/${idle.frames?.[0]?.file}`);
    // 比身體先加進場景，才會畫在後面
    const copies = ENEMIES[kind].armorHits > 0 ? OUTLINE_COPIES : 0;
    this.outline = Array.from({ length: copies }, () => scene.add.image(x, GROUND_Y, 'art').setTint(ARMOR_FX.color).setTintMode(Phaser.TintModes.FILL));
    scene.add.existing(this);
    scene.physics.add.existing(this);
    const death = manifest.groups[`enemies/${kind}/death`];
    this.logic = newEnemy(kind, x, holdTicks((death.frames ?? []).map((f) => f.hold), death.fps), manifest.groups[`enemies/${kind}/attack`]);

    const [cw, ch] = idle.canvas;
    const [px, py] = idle.pivot ?? [cw / 2, ch];
    this.setOrigin(px / cw, py / ch);
    const box = hitboxes.enemies[kind].body;
    this.body.setSize(box.w, box.h, false).setOffset(px + box.x, py + box.y);
    this.body.setCollideWorldBounds(true);
    this.body.setGravityY(GRAVITY);
    this.wasArmored = armored(this.logic.armor);
    this.drawOutline();
  }

  destroy(fromScene?: boolean) {
    for (const o of this.outline) o.destroy();
    super.destroy(fromScene);
  }

  /** 跑一個邏輯 tick，把速度交給物理；回傳邏輯的結果，讓場景生成彈丸。heroInReach＝主角在揮擊範圍內，frozen＝必殺技的靜止中 */
  step(heroX: number, heroInReach: boolean, frozen: boolean) {
    this.logic.x = this.x;
    const out = tickEnemy(this.logic, heroX, heroInReach, frozen);
    this.body.setVelocityX(out.vx);
    if (this.flashTicks > 0) this.flashTicks--;
    return out;
  }

  /** 被打的範圍（世界座標） */
  hurtbox() {
    return toWorld(hitboxes.enemies[this.logic.kind].hurtbox, this.x, this.y, this.logic.facing);
  }

  /** 重甲兵揮擊的範圍（世界座標）：身體前緣往前；其他雜兵是 null */
  attackBox() {
    return this.logic.kind === 'heavy' ? toWorld(hitboxes.enemies.heavy.attack, this.x, this.y, this.logic.facing) : null;
  }

  /** 霸體的外框有沒有顯示 */
  get outlined() {
    return this.outline[0]?.visible ?? false;
  }

  flash() {
    this.flashTicks = ticks(ENEMY.flashMs);
  }

  show() {
    // 霸體變了：破甲播碎片往外飛，回復播一圈光環（程式畫）
    const now = armored(this.logic.armor);
    if (now !== this.wasArmored) this.burst(now);
    this.wasArmored = now;
    this.setFlipX(this.logic.facing < 0);
    // 靜止中動畫停在目前這一格
    if (this.logic.frozen) this.anims.pause();
    else {
      this.anims.resume();
      // 出招的格由邏輯指定，其他動作照動畫播
      const key = `enemies/${this.logic.kind}/${ACTION[this.logic.state]}`;
      const frame = attackFrame(this.logic);
      if (frame) {
        this.anims.stop();
        this.setFrame(`${key}/${frame.file}`);
      } else if (this.anims.isPlaying || this.anims.currentAnim?.key !== key || this.anims.currentAnim.repeat !== 0) {
        // 只播一次的動作（受擊）播完就停在最後一張；play 不擋的話會從頭重播
        this.play(key, true);
      }
    }
    if (this.flashTicks > 0) this.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    else this.clearTint();
    this.drawOutline();
  }

  /** 有霸體、還沒被打倒才有外框；跟著身體的位置、翻面與目前這一格的輪廓 */
  private drawOutline() {
    const shown = armored(this.logic.armor) && !this.logic.dying;
    this.outline.forEach((o, i) => {
      o.setVisible(shown);
      if (!shown) return;
      const a = (i / this.outline.length) * Math.PI * 2;
      o.setFrame(this.frame.name).setOrigin(this.originX, this.originY).setFlipX(this.flipX);
      o.setPosition(this.x + Math.cos(a) * ARMOR_FX.outlinePx, this.y + Math.sin(a) * ARMOR_FX.outlinePx);
    });
  }

  /** 破甲（recover＝false）：灰色碎片往外飛散；回復（true）：金色光環擴散。各有音效 */
  private burst(recover: boolean) {
    (this.scene as Stage).sfx(recover ? 'armor_recover' : 'armor_break');
    const g = this.scene.add.graphics({ x: this.x, y: this.y - 110 }).setDepth(this.depth + 1);
    if (recover) g.lineStyle(10, 0xffd84d, 0.9).strokeCircle(0, 0, 90);
    else
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.fillStyle(0xcfd3db).lineStyle(3, 0x1b1b1b);
        const [x, y] = [Math.cos(a) * 70, Math.sin(a) * 70];
        g.fillTriangle(x, y - 14, x + 12, y + 10, x - 12, y + 10).strokeTriangle(x, y - 14, x + 12, y + 10, x - 12, y + 10);
      }
    this.scene.tweens.add({ targets: g, scale: recover ? 1.6 : 2.2, alpha: 0, duration: 450, onComplete: () => g.destroy() });
  }
}
