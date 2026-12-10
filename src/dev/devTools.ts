import Phaser from 'phaser';
import type { AttackInstance, HitResult } from '../combat/attack';
import type { Area, Box } from '../combat/hitbox';
import type { XMoveMode } from '../combat/resolveXMove';
import hitboxes from '../data/hitboxes.json';
import type { Manifest } from '../data/manifest';
import { GROUND_Y, HERO, TICK_HZ, X_SPACING } from '../data/tuning';
import type { Enemy } from '../entities/Enemy';
import { EnemyState, hurtEnemy, swingActive } from '../entities/enemyLogic';
import { cutinProgress, heroView, HeroState, phaseOf, type Attack, type XMoveStats } from '../entities/heroLogic';
import { CREDITS_KEY } from '../scenes/Pause';
import { FLASH_FRAME, HIT_EVENT, onKey, SOUND_EVENT, type Stage } from '../scenes/Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const COLOR = { hurtbox: 0x2f7bff, attack: 0xff3040, wave: 0xff9a1f, enemyAttack: 0x9b30ff, cross: 0xe0218a };
/** X 出招時到間距線的那條線：綠＝照原本的走、黃＝往前被截短、藍＝往後退、紅＝該退卻退不了 */
const MODE_COLOR: Record<XMoveMode, number> = { free: 0x33cc55, clamp: 0xffd23f, push: 0x00b7ff, stuck: 0xff3040 };

/** X 連段一招的位移紀錄；phase 是現在的段（預備／判定／收招），已結束的招沒有 */
export interface XMoveView extends XMoveStats {
  action: string;
  phase?: string;
}

// 只在開發模式（npm run dev）載入：正式建置裡 import.meta.env.DEV 是 false，這段會被整個拿掉

export interface GameState {
  groundY: number;
  hero: {
    x: number;
    y: number;
    /** 主角圖看得到的部分（alpha ≥ 128）在畫面上的下緣；全透明的格是 null */
    bottom: number | null;
    /** 邏輯目前的動作 */
    anim: string;
    frame: string;
    state: string;
    facing: number;
    vx: number;
    vy: number;
    /** 正在出的招（x1／x2／x3），沒有是 null */
    move: string | null;
    hp: number;
    mp: number;
    /** 作弊鍵 3 的無敵 */
    invincible: boolean;
    /** A 的 cut-in 進行到哪（0～1）；不在 cut-in 是 null */
    cutin: number | null;
  };
  enemies: { kind: string; x: number; y: number; state: string; facing: number; hp: number; armor: { left: number; max: number; broken: number } }[];
  /** 地圖上還沒被吃掉的道具 */
  items: { kind: string; x: number; y: number }[];
  /** 這張地圖打中敵人回了多少 MP（不含自然回復與道具；超過上限捨去的也算） */
  mpFromHits: number;
  /** 飛行中的彈丸（中心）；reflected＝被主角反射、改成主角陣營 */
  bullets: { x: number; y: number; reflected: boolean }[];
  /** 旋風刀的暴風圈（中心）；hits＝它對同一個敵人最多造成了幾段傷害 */
  storms: { x: number; y: number; hits: number }[];
  /** 爆破疾風斬的長條劍氣（發動時的腳底 x）；age＝生成後第幾個 tick；enemies＝它打中過幾隻敵人 */
  beams: { x: number; age: number; enemies: number }[];
  /**
   * 御劍術的飛劍；returning＝不再攻擊、正在飛回手上；hits＝刺中了幾下；
   * to＝現在飛向的點（目標敵人的刺擊點，飛回時是接住格裡那把劍的位置），穿過敵人的途中是 null；rotation＝圖的角度（弧度）
   */
  sword: { x: number; y: number; returning: boolean; hits: number; to: { x: number; y: number } | null; rotation: number } | null;
  /** 畫面上的十字閃光（飛劍轉向的位置），依出現的先後排；angle 是度 */
  flashes: { x: number; y: number; scale: number; angle: number; alpha: number }[];
  /** 飛行中的劍氣，x 是世界座標，fromX 是生成時的 x */
  waves: { x: number; y: number; fromX: number }[];
  /** 這一局生成過幾道劍氣 */
  wavesSpawned: number;
  /** 判定框、傷害數字這些開發用的顯示開著沒 */
  devShown: boolean;
  cameraX: number;
  /** 邏輯跑過的 tick 數 */
  tick: number;
  /** 第幾張地圖（0 起算） */
  map: number;
  /** 進入這張地圖時的 HP／MP：死亡重來用 */
  entry: { hp: number; mp: number };
  doorOpen: boolean;
  /** 關卡完成畫面 */
  complete: boolean;
  /** 暫停選單開著，關卡停住 */
  paused: boolean;
  /** 暫停選單的 Credits 開著時顯示的每一行；沒開是 null */
  credits: string[] | null;
  /** 這一局播過的音效：鍵 → 每次播放時的 tick */
  sounds: Record<string, number[]>;
  /** 暴風圈的風聲，看音效管理器裡實際的音效：有在播是 'playing'，都暫停中是 'paused'，沒有是 null */
  wind: 'playing' | 'paused' | null;
  /** 正在出的 X 招：往前、被往後推的累計，最後一個 tick 的 mode 與間距；不在 X 是 null */
  xMove: XMoveView | null;
  /** 已結束的 X 各招，舊的在前：網頁一幀可能跑好幾個 tick，每一招的最終值看這裡 */
  xMoveLog: XMoveView[];
  /** 主角吃到碰撞傷害的次數（這張地圖） */
  contactHits: number;
}

declare global {
  interface Window {
    __game?: {
      getState(): GameState;
      /** 暫停與繼續關卡場景（畫面照樣算繪）：瀏覽器測試用來定格截圖 */
      pause(): void;
      resume(): void;
      /** 設定主角的 HP：不用等被打很久 */
      setHp(hp: number): void;
      /** 直接進第 map 張地圖（0 起算）的入口，HP／MP 沒給就照目前的 */
      enter(map: number, hp?: number, mp?: number): void;
      /** 把主角放到 (x, y)（腳底；y 沒給就是地面） */
      placeHero(x: number, y?: number): void;
      /** 敵人出不出招：關掉時重甲兵不揮擊、砲手不射擊，場景重來就恢復 */
      enemyAttacks(on: boolean): void;
    };
  }
}

/** 開發模式的顯示要不要開；跨場景重來保留（` 切換） */
let shown = true;

/** 風聲的狀態：有一個在播就是 'playing'，都沒在播但有暫停中的是 'paused' */
const windState = (all: Phaser.Sound.BaseSound[]) => (all.some((s) => s.isPlaying) ? 'playing' : all.some((s) => s.isPaused) ? 'paused' : null);

export function installDevTools(scene: Stage, manifest: Manifest) {
  const hero = scene.hero;
  // 判定框與腳底十字：每幀重畫。十字畫在定位點上，用來確認圖的腳底和程式的定位點重合
  const boxes = scene.add.graphics().setDepth(1000);
  const world = scene.physics.world;
  world.createDebugGraphic();
  const armorTexts = new Map<Enemy, Phaser.GameObjects.Text>();
  const draw = () => {
    boxes.clear().setVisible(shown);
    for (const t of armorTexts.values()) t.setVisible(shown);
    world.debugGraphic.setVisible(shown);
    world.drawDebug = shown;
    if (!shown) return;
    const rect = (b: Box, color: number, fill = false) => {
      boxes.lineStyle(2, color).strokeRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
      if (fill) boxes.fillStyle(color, 0.25).fillRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    };
    // 圓與扇形照判定用的多邊形畫：畫出來的就是實際打得到的範圍
    const area = (a: Area, color: number, fill = false) => {
      if ('left' in a) return rect(a, color, fill);
      const points = [[a.cx, a.cy], ...a.rim].map(([x, y]) => new Phaser.Math.Vector2(x, y));
      boxes.lineStyle(2, color).strokePoints(points, true);
      if (fill) boxes.fillStyle(color, 0.25).fillPoints(points, true);
    };
    rect(scene.heroHurtbox(), COLOR.hurtbox);
    for (const e of scene.enemies) rect(e.hurtbox(), COLOR.hurtbox);
    const attack = scene.heroAttackArea();
    if (attack) area(attack, COLOR.attack, true);
    for (const w of scene.waves) rect(scene.waveBox(w), COLOR.wave, true);
    for (const s of scene.storms) area(scene.stormArea(s), COLOR.wave, true);
    for (const b of scene.beams) {
      const box = scene.beamBox(b);
      if (box) rect(box, COLOR.wave, true);
    }
    if (scene.sword) rect(scene.swordBox(scene.sword), COLOR.wave, true);
    for (const b of scene.bullets) rect(scene.bulletBox(b.p), b.p.attack ? COLOR.wave : COLOR.enemyAttack, true);
    for (const e of scene.enemies) if (swingActive(e.logic)) rect(e.attackBox()!, COLOR.enemyAttack, true);
    // 有霸體的雜兵頭上顯示「霸體 n／段數」，破甲時顯示剩幾秒
    for (const [e, t] of armorTexts) if (!scene.enemies.includes(e)) (t.destroy(), armorTexts.delete(e));
    for (const e of scene.enemies) {
      const a = e.logic.armor;
      if (a.max === 0) continue;
      let t = armorTexts.get(e);
      if (!t) armorTexts.set(e, (t = scene.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '26px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 5 }).setOrigin(0.5).setDepth(1001)));
      t.setPosition(e.x, e.y - 250).setText(a.broken > 0 ? `破甲 ${(a.broken / TICK_HZ).toFixed(1)} 秒` : `霸體 ${a.left}／${a.max}`);
    }
    boxes.lineStyle(2, COLOR.cross);
    boxes.lineBetween(hero.x - 14, hero.y, hero.x + 14, hero.y);
    boxes.lineBetween(hero.x, hero.y - 14, hero.x, hero.y + 14);
    // X 出招：從主角 hurtbox 前緣畫到間距線（目標 hurtbox 近緣往回 gap），顏色照 mode；另一條豎線是 x_slash 的前緣。
    // 畫在胸口的高度：腰的高度是物理除錯畫速度的綠線
    const xm = hero.logic.attack?.xm;
    if (xm) {
      const f = hero.logic.facing;
      const hb = scene.heroHurtbox();
      const target = scene.enemies.find((e) => e.id === xm.targetId);
      if (target) {
        const tb = target.hurtbox();
        const line = (f > 0 ? tb.left : tb.right) - f * X_SPACING.gap;
        const y = hero.y - 160;
        boxes.lineStyle(6, MODE_COLOR[xm.mode]).lineBetween(f > 0 ? hb.right : hb.left, y, line, y).lineBetween(line, y - 24, line, y + 24);
      }
      const slash = hitboxes.attacks.x_slash;
      const reach = hero.x + f * (slash.x + slash.w);
      boxes.lineStyle(2, COLOR.attack).lineBetween(reach, hero.y + slash.y, reach, hero.y + slash.y + slash.h);
    }
  };
  // X 連段每一招結束（含被取消、被打斷）：記進 xMoveLog、console 印一行。招式換了，hero.logic.attack 就是新的物件，舊的留著最終值
  const xMoveLog: XMoveView[] = [];
  let xAttack: Attack | null = null;
  const num = (v: number) => (Number.isFinite(v) ? Math.round(v) : '-');
  const trackX = () => {
    const a = hero.logic.attack;
    if (a === xAttack) return;
    if (xAttack?.xm) {
      const m: XMoveView = { action: xAttack.move, ...xAttack.xm, modes: [...xAttack.xm.modes] };
      xMoveLog.push(m);
      console.log(`[xmove] ${m.action} planned=${m.planned} moved=${num(m.moved)} pushed=${num(m.pushed)} mode=${m.modes.join('/')} target=${m.targetId ?? '-'} minGap=${num(m.minGap)}`);
    }
    xAttack = a?.xm ? a : null;
  };
  // 傷害數字與「已造成段數／上限」：飄起來再淡出。命中回復的 MP 不管顯示開著沒都要記
  let mpFromHits = 0;
  const onHit = (g: Enemy, result: HitResult, damage: number, attack: AttackInstance) => {
    if (result === 'damage') mpFromHits += attack.spec.mp;
    if (!shown) return;
    const count = attack.contacts.get(g.logic)?.count ?? 0;
    const label = `${result === 'damage' ? damage : '—'}  ${count}/${attack.spec.maxHits}`;
    const text = scene.add
      .text(g.x, g.y - 170, label, { fontFamily: 'sans-serif', fontSize: '28px', color: result === 'damage' ? '#ffe14d' : '#cfcfcf', stroke: '#1b1b1b', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(1001);
    scene.tweens.add({ targets: text, y: text.y - 60, alpha: 0, duration: 700, onComplete: () => text.destroy() });
  };
  const sounds: Record<string, number[]> = {};
  const onSound = (key: string) => (sounds[key] ??= []).push(hero.logic.tick);
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, draw);
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, trackX);
  scene.events.on(HIT_EVENT, onHit);
  scene.events.on(SOUND_EVENT, onSound);
  // 場景的事件監聽在重來時不會自動移除
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.POST_UPDATE, draw);
    scene.events.off(Phaser.Scenes.Events.POST_UPDATE, trackX);
    scene.events.off(HIT_EVENT, onHit);
    scene.events.off(SOUND_EVENT, onSound);
  });

  // 作弊鍵：1＝MP 全滿、2＝HP 全滿、3＝無敵切換、4＝這張地圖的敵人 HP 全部歸零（開門用）、`＝切換上面的顯示。
  // 切換類的鍵按一下只能切一次：onKey 用事件物件去重
  const cheat = (code: number, fn: () => void) => onKey(scene, code, fn);
  cheat(KEY.ONE, () => (hero.logic.mp = HERO.mpMax));
  cheat(KEY.TWO, () => (hero.logic.hp = HERO.hpMax));
  cheat(KEY.THREE, () => (hero.logic.invincible = !hero.logic.invincible));
  cheat(KEY.FOUR, () => {
    for (const e of scene.enemies) {
      e.logic.hp = 0;
      e.logic.dying = true;
      hurtEnemy(e.logic, 0);
    }
  });
  cheat(KEY.BACKTICK, () => (shown = !shown));

  window.__game = {
    getState: () => {
      const f = hero.frame;
      const box = manifest.images[f.name]?.bounds;
      return {
        groundY: GROUND_Y,
        hero: {
          x: hero.x,
          y: hero.y,
          // atlas 的格裁掉了透明邊，但 origin 以裁切前的畫布計算：畫布的上緣在 y − displayOriginY
          bottom: box ? hero.y + (box[3] - hero.displayOriginY) * hero.scaleY : null,
          anim: heroView(hero.logic).anim,
          frame: f.name,
          state: HeroState[hero.logic.state],
          facing: hero.logic.facing,
          vx: hero.body.velocity.x,
          vy: hero.body.velocity.y,
          move: hero.logic.attack?.move ?? null,
          hp: hero.logic.hp,
          mp: hero.logic.mp,
          invincible: hero.logic.invincible,
          cutin: cutinProgress(hero.logic),
        },
        enemies: scene.enemies.map((e) => ({
          kind: e.logic.kind,
          x: e.x,
          y: e.y,
          state: EnemyState[e.logic.state],
          facing: e.logic.facing,
          hp: e.logic.hp,
          armor: { ...e.logic.armor },
        })),
        items: scene.items.map((i) => ({ kind: i.kind, x: i.sprite.x, y: i.sprite.y })),
        mpFromHits,
        bullets: scene.bullets.map((b) => ({ x: b.p.x, y: b.p.y, reflected: b.p.attack !== undefined })),
        storms: scene.storms.map((s) => ({ x: s.sprite.x, y: s.sprite.y, hits: Math.max(0, ...[...s.attack.contacts.values()].map((c) => c.count)) })),
        beams: scene.beams.map((b) => ({ x: b.x, age: b.age, enemies: [...b.attack.contacts.values()].filter((c) => c.count > 0).length })),
        sword: scene.sword && {
          x: scene.sword.s.x,
          y: scene.sword.s.y,
          returning: scene.sword.s.returning,
          hits: scene.sword.s.hits,
          to: scene.sword.s.returning ? scene.hand('catch') : scene.sword.s.target && { x: scene.sword.s.target.x, y: scene.sword.s.target.y },
          rotation: scene.sword.sprite.rotation,
        },
        flashes: scene.children.list
          .filter((o): o is Phaser.GameObjects.Image => o instanceof Phaser.GameObjects.Image && o.frame.name === FLASH_FRAME)
          .map((f) => ({ x: f.x, y: f.y, scale: f.scale, angle: f.angle, alpha: f.alpha })),
        waves: scene.waves.map((w) => ({ x: w.sprite.x, y: w.sprite.y, fromX: w.fromX })),
        wavesSpawned: scene.wavesSpawned,
        devShown: shown,
        cameraX: scene.cameras.main.scrollX,
        tick: hero.logic.tick,
        map: scene.entry.map,
        entry: { hp: scene.entry.hp, mp: scene.entry.mp },
        doorOpen: scene.isDoorOpen(),
        complete: scene.complete,
        paused: scene.scene.isPaused(),
        credits: scene.registry.get(CREDITS_KEY) ?? null,
        sounds,
        wind: windState(scene.sound.getAll('storm')),
        xMove: hero.logic.attack?.xm ? { action: hero.logic.attack.move, phase: phaseOf(hero.logic), ...hero.logic.attack.xm, modes: [...hero.logic.attack.xm.modes] } : null,
        xMoveLog: [...xMoveLog],
        contactHits: scene.contactHits,
      };
    },
    // 除錯函式都不回傳值：Playwright 會把 evaluate 的回傳值序列化傳回測試，ScenePlugin 這種大物件要花好幾秒，期間遊戲照跑
    pause: () => void scene.scene.pause(),
    resume: () => void scene.scene.resume(),
    setHp: (hp) => void (hero.logic.hp = hp),
    enter: (map, hp = hero.logic.hp, mp = hero.logic.mp) => void scene.scene.restart({ map, hp, mp }),
    placeHero: (x, y = GROUND_Y) => hero.body.reset(x, y),
    enemyAttacks: (on) => void (scene.enemyAttacks = on),
  };
}
