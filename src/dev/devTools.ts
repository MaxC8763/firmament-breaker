import Phaser from 'phaser';
import type { AttackInstance, HitResult } from '../combat/attack';
import type { Area, Box } from '../combat/hitbox';
import type { Manifest } from '../data/manifest';
import { GROUND_Y, HERO, TICK_HZ } from '../data/tuning';
import type { Enemy } from '../entities/Enemy';
import { EnemyState, hurtEnemy, swingActive } from '../entities/enemyLogic';
import { cutinProgress, heroView, HeroState } from '../entities/heroLogic';
import { CREDITS_KEY } from '../scenes/Pause';
import { HIT_EVENT, onKey, SOUND_EVENT, type Stage } from '../scenes/Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const COLOR = { hurtbox: 0x2f7bff, attack: 0xff3040, wave: 0xff9a1f, enemyAttack: 0x9b30ff, cross: 0xe0218a };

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
  /** 爆破疾風斬的長條劍氣（發動時的腳底 x）；enemies＝它打中過幾隻敵人 */
  beams: { x: number; enemies: number }[];
  /** 御劍術的飛劍；returning＝刺完了、正在飛回手上；stabbed＝刺中了幾隻 */
  sword: { x: number; y: number; returning: boolean; stabbed: number } | null;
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
      /** 把主角放到 x（腳底，地面上） */
      placeHero(x: number): void;
    };
  }
}

/** 開發模式的顯示要不要開；跨場景重來保留（` 切換） */
let shown = true;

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
    for (const b of scene.beams) rect(scene.beamBox(b), COLOR.wave, true);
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
  scene.events.on(HIT_EVENT, onHit);
  scene.events.on(SOUND_EVENT, onSound);
  // 場景的事件監聽在重來時不會自動移除
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.POST_UPDATE, draw);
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
        beams: scene.beams.map((b) => ({ x: b.x, enemies: [...b.attack.contacts.values()].filter((c) => c.count > 0).length })),
        sword: scene.sword && { x: scene.sword.s.x, y: scene.sword.s.y, returning: scene.sword.s.returning, stabbed: scene.sword.s.stabbed.size },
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
      };
    },
    // 除錯函式都不回傳值：Playwright 會把 evaluate 的回傳值序列化傳回測試，ScenePlugin 這種大物件要花好幾秒，期間遊戲照跑
    pause: () => void scene.scene.pause(),
    resume: () => void scene.scene.resume(),
    setHp: (hp) => void (hero.logic.hp = hp),
    enter: (map, hp = hero.logic.hp, mp = hero.logic.mp) => void scene.scene.restart({ map, hp, mp }),
    placeHero: (x) => hero.body.reset(x, GROUND_Y),
  };
}
