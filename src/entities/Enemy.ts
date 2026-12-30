import Phaser from 'phaser';
import { armored } from '../combat/armor';
import { toWorld, type Box } from '../combat/hitbox';
import hitboxes from '../data/hitboxes.json';
import type { ArtGroup, Manifest } from '../data/manifest';
import type { Platform } from '../data/maps';
import { ARMOR_FX, ENEMIES, ENEMY, GROUND_Y, ticks, type EnemyKind } from '../data/tuning';
import type { Stage } from '../scenes/Stage';
import { AbyssBody } from './AbyssBody';
import { abyssHurt, placeAbyss } from './abyssLogic';
import { airborne, attackAction, bounceLift, gravityOf, hopView, hurtRect, starTicks } from './forestLogic';
import { frameAt } from './heroLogic';
import { isPillar, pillarAction } from './pillarLogic';
import { attackFrame, dummySway, holdTicks, newEnemy, resetEnemy, skinOf, tickEnemy } from './enemyLogic';
import { EnemyState, type EnemyLogic } from './enemyState';
import { shadowOf } from './slimeKing';
import { isSpider, spiderAction } from './spiderLogic';

/** 各狀態播哪個動作：動畫鍵是 enemies/<哪一組圖>/<動作> */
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
/** 趴倒時在頭上打轉的星星：幾顆、繞的橢圓（相對腳底，x 往面向的前方）、幾個 tick 繞一圈 */
const STARS = { count: 3, x: 52, y: -205, rx: 96, ry: 24, turn: 54 };
/** 泰山壓頂的影子：寬高，跟著主角時與固定之後的濃淡 */
const SHADOW = { w: 520, h: 56, color: 0x14061f, alpha: 0.35, locked: 0.75 };
/** 異空柱打碎之後，殘根在最後這段時間淡出 */
const STUMP_FADE_MS = 300;
/** 打破霸體時飛出幾片碎片 */
const SHARDS = 24;

// 雜兵的薄殼：物理 body、動畫、翻面、閃白、霸體的外框；決策都在 enemyLogic
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  readonly logic: EnemyLogic;
  /** 閃白還剩幾個 tick */
  private flashTicks = 0;
  /** 打破霸體的閃光還剩幾個 tick；閃完的那一刻碎掉 */
  private breakTicks = 0;
  /** 上一次看的時候有沒有霸體：變了就播破甲或回復的特效 */
  private wasArmored: boolean;
  /** 霸體的外框：和目前同一格的圖塗成一色，往四周偏移墊在身體後面；沒有霸體的雜兵是空的 */
  private readonly outline: Phaser.GameObjects.Image[];
  /** 趴倒時頭上的星星；不會暈的是空的 */
  private readonly stars: Phaser.GameObjects.Star[];
  /** 泰山壓頂的落點；不會這招的沒有 */
  private readonly shadow?: Phaser.GameObjects.Ellipse;
  /** 移動動作每一格的檔名：森林怪物的小跳由邏輯指定顯示哪一格 */
  private readonly moveFiles: string[];
  /** 每個動作的畫布（融化突襲的比較高） */
  private readonly group: (action: string) => ArtGroup;
  /** 現在的定位點是照哪一個動作的畫布擺的 */
  private placed: ArtGroup;
  /** 小跳讓圖離地多高；判定框留在地面 */
  lift = 0;
  /** 原點：放在地圖上的位置，或從異空柱冒出來的位置；送主角回安全位置之前，沒被打倒的都回到這裡 */
  home: { x: number; y: number; facing: 1 | -1 };
  /** 身上的蛛網；沒被纏住的沒有 */
  private web?: Phaser.GameObjects.Image;
  /** 從哪一根異空柱生出來的 */
  owner?: Enemy;
  /** 深淵巨蛛用好幾個部件拼起來，自己的圖藏著 */
  private readonly parts?: AbyssBody;

  /** id：種類加上在這張地圖配置裡的序號（例：heavy3）；mimic＝異空擬體 */
  constructor(scene: Phaser.Scene, manifest: Manifest, kind: EnemyKind, x: number, readonly id: string, mimic = false) {
    const skin = mimic ? `void_${kind}` : kind;
    const group = (action: string) => manifest.groups[`enemies/${skin}/${action}`];
    const idle = group('idle');
    super(scene, x, GROUND_Y, idle.atlas, `enemies/${skin}/idle/${idle.frames?.[0]?.file}`);
    // 比身體先加進場景，才會畫在後面
    if (kind === 'abyss_spider') this.parts = new AbyssBody(scene, manifest);
    const copies = ENEMIES[kind].armorHits > 0 && !this.parts ? OUTLINE_COPIES : 0;
    this.outline = Array.from({ length: copies }, () => scene.add.image(x, GROUND_Y, idle.atlas).setTint(ARMOR_FX.color).setTintMode(Phaser.TintModes.FILL));
    if (kind === 'slime_king') this.shadow = scene.add.ellipse(x, GROUND_Y, SHADOW.w, SHADOW.h, SHADOW.color).setVisible(false);
    scene.add.existing(this);
    this.setVisible(!this.parts);
    scene.physics.add.existing(this);
    // 木樁打不倒，沒有倒下的圖
    const death = group('death') ?? idle;
    const deathTicks = this.parts ? ticks(ENEMIES.abyss_spider.deathMs) : holdTicks((death.frames ?? []).map((f) => f.hold), death.fps);
    this.logic = newEnemy(kind, x, deathTicks, group('attack'), group('charge'), group('dizzy'));
    this.logic.mimic = mimic;
    this.home = { x, y: GROUND_Y, facing: this.logic.facing };
    this.logic.burst = group('burst');
    this.logic.slam = group('slam');
    this.logic.spit = group('spit');

    this.stars = Array.from({ length: this.logic.stun && !this.parts ? STARS.count : 0 }, () =>
      scene.add.star(x, GROUND_Y, 5, 13, 28, 0xffe14d).setStrokeStyle(4, 0x2a1a4a).setVisible(false),
    );

    const [cw, ch] = idle.canvas;
    const [px, py] = idle.pivot ?? [cw / 2, ch];
    this.setOrigin(px / cw, py / ch);
    const box = hitboxes.enemies[kind].body;
    this.body.setSize(box.w, box.h, false).setOffset(px + box.x, py + box.y);
    this.group = group;
    this.placed = idle;
    this.moveFiles = (group('move')?.frames ?? []).map((f) => f.file);
    this.body.setCollideWorldBounds(true);
    this.wasArmored = armored(this.logic.armor);
    this.drawOutline();
  }

  /** 改站到單向平台上：用自己的邊界把身體留在平台的範圍裡，走不出去、被擊退也不會掉下來 */
  standOn({ x, top, w }: Platform) {
    const { body } = hitboxes.enemies[this.logic.kind];
    this.logic.floor = top;
    this.logic.roam = { left: x - body.x, right: x + w - (body.x + body.w) };
    this.body.setBoundsRectangle(new Phaser.Geom.Rectangle(x, 0, w, top));
    this.body.reset(this.x, top);
    this.home.y = top;
  }

  /** 放在礦山的 (x, y)：沒有邊界，靠岩石與平台擋住 */
  placeAt(x: number, y: number) {
    this.body.setCollideWorldBounds(false).reset(x, y);
    // 邏輯的位置要一起搬：不等下一個 tick 就會用到
    Object.assign(this.logic, { x, y, floor: y });
    Object.assign(this.home, { x, y });
    if (this.logic.abyss) placeAbyss(this.logic.abyss, x, y, this.logic.facing);
  }

  /** 回到原點、解除警覺；被打倒的與異空柱不動 */
  goHome() {
    if (this.logic.hp === 0 || isPillar(this.logic)) return;
    this.logic.floor = this.home.y;
    resetEnemy(this.logic, this.home);
    // 從柱子冒出來的，一樣要再下到地面
    this.logic.descend = !!this.owner;
    this.wasArmored = armored(this.logic.armor);
    this.breakTicks = 0;
    this.body.reset(this.home.x, this.home.y);
  }

  /** 被彈回來的黏網打中：雜兵纏住，頭目、柱子、木樁沒有變化。回傳有沒有纏住 */
  catchWeb(): boolean {
    const { kind } = this.logic;
    if ('boss' in ENEMIES[kind] || isPillar(this.logic) || kind === 'dummy') return false;
    this.logic.webbed = true;
    const { w, h } = hitboxes.enemies[kind].hurtbox;
    this.web ??= this.scene.add.image(this.x, this.y, 'foes', 'enemies/mine_spider/web/web_00').setDisplaySize(w * 2.2, h * 1.3);
    return true;
  }

  destroy(fromScene?: boolean) {
    for (const o of [...this.outline, ...this.stars]) o.destroy();
    this.shadow?.destroy();
    this.parts?.destroy();
    this.web?.destroy();
    super.destroy(fromScene);
  }

  /** 跑一個邏輯 tick，把速度交給物理；回傳邏輯的結果，讓場景生成彈丸。heroInReach＝主角在揮擊範圍內（森林怪物是准不准出招），frozen＝必殺技的靜止中 */
  step(heroX: number, heroInReach: boolean, frozen: boolean) {
    this.logic.x = this.x;
    this.logic.y = this.y;
    const out = tickEnemy(this.logic, heroX, heroInReach, frozen);
    // 在空中靜止：整個停在原地，速度留著，解除後接著飛
    this.body.moves = !(frozen && airborne(this.logic));
    if (this.body.moves) this.body.setVelocityX(out.vx);
    if (out.vy !== undefined) this.body.setVelocityY(out.vy);
    this.body.setAllowGravity(out.y === undefined).setGravityY(gravityOf(this.logic));
    if (out.y !== undefined) {
      this.setY(out.y);
      this.body.setVelocityY(0);
    }
    if (this.flashTicks > 0) this.flashTicks--;
    if (this.breakTicks > 0 && --this.breakTicks === 0) this.shatter();
    if (!this.wasArmored && armored(this.logic.armor) && !this.logic.dying) {
      this.wasArmored = true;
      this.recover();
    }
    return out;
  }

  /** 現在打不打得到：融化成一灘時打不到 */
  get hittable() {
    return this.logic.abyss ? abyssHurt(this.logic).length > 0 : hurtRect(this.logic) !== null;
  }

  /** 被打的範圍（世界座標）：深淵巨蛛有好幾塊，其他的只有一塊 */
  hurtboxes(): Box[] {
    const { logic } = this;
    const rects = logic.abyss ? abyssHurt(logic) : [hurtRect(logic) ?? hitboxes.enemies[logic.kind].hurtbox];
    return rects.map((r) => toWorld(r, this.x, this.y, logic.facing));
  }

  /** 把被打的範圍整個包起來 */
  hurtbox(): Box {
    const all = this.hurtboxes();
    if (all.length < 2) return all[0] ?? toWorld(hitboxes.enemies[this.logic.kind].hurtbox, this.x, this.y, this.logic.facing);
    return { left: Math.min(...all.map((b) => b.left)), right: Math.max(...all.map((b) => b.right)), top: Math.min(...all.map((b) => b.top)), bottom: Math.max(...all.map((b) => b.bottom)) };
  }

  /** 飛劍瞄準的點 */
  get aim() {
    const { y, h } = hitboxes.enemies[this.logic.kind].hurtbox;
    if (!this.logic.abyss) return { x: this.x, y: this.y + y + h / 2 };
    const [b] = this.hurtboxes();
    return b ? { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 } : { x: this.x, y: this.y + y + h / 2 };
  }

  /** 重甲兵揮擊的範圍（世界座標）：身體前緣往前；其他雜兵是 null */
  attackBox() {
    return this.logic.kind === 'heavy' ? toWorld(hitboxes.enemies.heavy.attack, this.x, this.y, this.logic.facing) : null;
  }

  /** 霸體的外框有沒有顯示 */
  get outlined() {
    return this.parts?.outlined ?? this.outline[0]?.visible ?? false;
  }

  /** 頭上的星星有沒有在轉 */
  get dazed() {
    return this.stars[0]?.visible ?? false;
  }

  /** 整隻正在閃的顏色；沒有在閃是 null */
  get flashColor(): number | null {
    if (this.breakTicks > 0) return ARMOR_FX.color;
    return this.flashTicks > 0 ? 0xffffff : null;
  }

  /** 被打中時閃一下；這一擊打破霸體就改閃黃光 */
  flash() {
    this.flashTicks = ticks(ENEMY.flashMs);
    if (this.wasArmored && !armored(this.logic.armor)) {
      this.wasArmored = false;
      this.breakTicks = ticks(ARMOR_FX.flashMs);
    }
  }

  /** 打倒頭目的演出：慢動作中閃白會拖很久，只留一個 tick，也不播破甲 */
  settle() {
    this.flashTicks = Math.min(1, this.flashTicks);
    this.breakTicks = 0;
  }

  /** 照動作的畫布擺定位點，圖往上移 lift px：定位點往下移多少，body 就跟著補多少，判定框才會留在原地 */
  private place(lift: number, g: ArtGroup) {
    if (lift === this.lift && g.canvas[1] === this.placed.canvas[1]) return;
    this.lift = lift;
    this.placed = g;
    const [cw, ch] = g.canvas;
    const [px, py] = g.pivot!;
    const { body } = hitboxes.enemies[this.logic.kind];
    this.setOrigin(px / cw, (py + lift) / ch);
    this.body.setOffset(px + body.x, py + body.y + lift);
  }

  show() {
    if (this.parts) return this.parts.show(this.logic, this.x, this.y, this.flashColor, this.hasOutline());
    this.setFlipX(this.logic.facing < 0);
    const hop = hopView(this.logic);
    const lift = hop?.lift ?? bounceLift(this.logic);
    // 靜止中動畫停在目前這一格
    if (this.logic.frozen) {
      this.anims.pause();
      this.place(lift, this.placed);
    } else {
      this.anims.resume();
      // 出招、小跳、倒下的格由邏輯指定，其他動作照動畫播
      const idlePillar = isPillar(this.logic) && this.logic.state === EnemyState.Idle;
      const action = idlePillar ? pillarAction(this.logic) : this.logic.state === EnemyState.Attack ? (isSpider(this.logic) ? spiderAction(this.logic) : attackAction(this.logic)) : ACTION[this.logic.state];
      const key = `enemies/${skinOf(this.logic)}/${action}`;
      const fall = this.logic.state === EnemyState.Death ? frameAt(this.group('death'), this.logic.deathTicks - this.logic.ticks) : undefined;
      const file = hop ? this.moveFiles[hop.frame] : (attackFrame(this.logic) ?? fall)?.file;
      if (file) {
        this.anims.stop();
        this.setFrame(`${key}/${file}`);
      } else if (this.anims.isPlaying || this.anims.currentAnim?.key !== key || this.anims.currentAnim.repeat !== 0) {
        // 只播一次的動作（受擊）播完就停在最後一張；play 不擋的話會從頭重播
        this.play(key, true);
      }
      this.place(lift, this.group(action));
    }
    if (isPillar(this.logic) && this.logic.state === EnemyState.Death) this.setAlpha(Math.min(1, this.logic.ticks / ticks(STUMP_FADE_MS)));
    if (this.logic.kind === 'dummy') this.setAngle(dummySway(this.logic));
    const flash = this.flashColor;
    if (flash !== null) this.setTint(flash).setTintMode(Phaser.TintModes.FILL);
    else this.clearTint();
    this.drawOutline();
    this.drawStars();
    const box = this.hurtbox();
    this.web?.setPosition((box.left + box.right) / 2, (box.top + box.bottom) / 2 - this.lift).setVisible(this.logic.hp > 0);
    const shadow = shadowOf(this.logic);
    this.shadow?.setVisible(shadow !== null).setX(this.x).setAlpha(shadow?.locked ? SHADOW.locked : SHADOW.alpha);
  }

  /** 趴倒時星星繞著頭頂轉：在後面的那一側比較小。跟著邏輯的 tick 走，靜止時一起停 */
  private drawStars() {
    const t = starTicks(this.logic);
    this.stars.forEach((s, i) => {
      s.setVisible(t !== null);
      if (t === null) return;
      const a = (t / STARS.turn + i / STARS.count) * Math.PI * 2;
      s.setPosition(this.x + this.logic.facing * STARS.x + Math.cos(a) * STARS.rx, this.y + STARS.y + Math.sin(a) * STARS.ry);
      s.setScale(0.85 + 0.25 * Math.sin(a)).setRotation(a);
    });
  }

  /** 有霸體（含打破時的閃光）、還沒被打倒、打得到的時候才有外框 */
  private hasOutline() {
    return (armored(this.logic.armor) || this.breakTicks > 0) && !this.logic.dying && this.hittable;
  }

  /** 外框跟著身體的位置、翻面與目前這一格的輪廓 */
  private drawOutline() {
    const shown = this.hasOutline();
    this.outline.forEach((o, i) => {
      o.setVisible(shown);
      if (!shown) return;
      const a = (i / this.outline.length) * Math.PI * 2;
      o.setFrame(this.frame.name).setOrigin(this.originX, this.originY).setFlipX(this.flipX);
      o.setPosition(this.x + Math.cos(a) * ARMOR_FX.outlinePx, this.y + Math.sin(a) * ARMOR_FX.outlinePx);
    });
  }

  /** 黃光碎掉：大小不一的碎片從身體的範圍往外飛散、淡出 */
  private shatter() {
    const { scene } = this;
    (scene as Stage).sfx('armor_break');
    const box = this.hurtbox();
    const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    const { FloatBetween } = Phaser.Math;
    for (let i = 0; i < SHARDS; i++) {
      const a = ((i + FloatBetween(-0.4, 0.4)) / SHARDS) * Math.PI * 2;
      const from = FloatBetween(0.3, 0.9);
      const fly = FloatBetween(90, 190);
      const size = FloatBetween(18, 44);
      const x = cx + (Math.cos(a) * from * (box.right - box.left)) / 2;
      const y = cy + (Math.sin(a) * from * (box.bottom - box.top)) / 2;
      const shard = scene.add
        .triangle(x, y, 0, size, size * 0.5, 0, size, size * 0.8, ARMOR_FX.color)
        .setAngle(FloatBetween(0, 360))
        .setDepth(this.depth + 1);
      scene.tweens.add({
        targets: shard,
        x: x + Math.cos(a) * fly,
        y: y + Math.sin(a) * fly,
        angle: shard.angle + FloatBetween(-240, 240),
        alpha: { value: 0, ease: 'Quad.easeIn' },
        duration: 500,
        ease: 'Quad.easeOut',
        onComplete: () => shard.destroy(),
      });
    }
  }

  /** 霸體回復：一圈金色光環擴散 */
  private recover() {
    (this.scene as Stage).sfx('armor_recover');
    const ring = this.scene.add.graphics({ x: this.x, y: this.y - 110 }).setDepth(this.depth + 1);
    ring.lineStyle(10, ARMOR_FX.color, 0.9).strokeCircle(0, 0, 90);
    this.scene.tweens.add({ targets: ring, scale: 1.6, alpha: 0, duration: 450, onComplete: () => ring.destroy() });
  }
}
