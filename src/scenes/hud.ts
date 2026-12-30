import type Phaser from 'phaser';
import { bossOf, ENEMIES, HERO } from '../data/tuning';
import type { EnemyLogic } from '../entities/enemyState';
import type { HeroLogic } from '../entities/heroLogic';
import { keyHint } from './keyHint';
import { textStyle } from './shared';

/** 頭目的血條：畫面上方中央 */
const BOSS_BAR = { y: 40, w: 800, h: 26 };
/** 位置與大小（畫面座標） */
const HUD = { x: 48, hpY: 40, hpWidth: 480, mpY: 84, mpWidth: 360 };

/** 不跟鏡頭捲動的東西照畫面座標擺好之後呼叫：鏡頭以畫面中心縮小，這裡放大回來、從中心推開，畫面上的位置與大小不變 */
export function pin(o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform, zoom: number) {
  const { width, height } = o.scene.scale;
  o.setPosition(width / 2 + (o.x - width / 2) / zoom, height / 2 + (o.y - height / 2) / zoom).setScale(o.scaleX / zoom, o.scaleY / zoom);
}

/** 右上角的按鍵提示：離右邊和 HP 條離左邊一樣遠。字寬每台電腦不同，先畫再靠右 */
export function cornerHint(scene: Phaser.Scene, zoom: number, key: string, text: string) {
  const hint = keyHint(scene, 0, HUD.hpY, [key], text).setScrollFactor(0).setDepth(900);
  hint.setX(scene.scale.width - HUD.x - hint.getBounds().right);
  pin(hint, zoom);
  return hint;
}

/**
 * 頭目戰時上方中央有頭目的名字與血條；左上角的 HP 條（不顯示數字）與 MP 條（數字＋每 100 一條刻度）；MP 不夠時按技能，MP 條閃白兩下。
 * 畫在關卡場景裡、不跟鏡頭捲動；死亡重來時跟著場景重畫。每幀呼叫回傳的 update，值沒變就不重畫
 */
export function drawHud(scene: Phaser.Scene, zoom: number) {
  const bars = scene.add.graphics().setScrollFactor(0).setDepth(900);
  const mpText = scene.add.text(HUD.x + HUD.mpWidth + 16, HUD.mpY - 6, '', textStyle(26, 5)).setScrollFactor(0).setDepth(900);
  const bossName = scene.add.text(scene.scale.width / 2, BOSS_BAR.y + 34, '', textStyle(30, 6)).setOrigin(0.5, 0).setScrollFactor(0).setDepth(900);
  const all = [bars, mpText, bossName];
  for (const o of all) pin(o, zoom);
  let shown = '';

  const update = ({ hp, mp, mpFlash }: HeroLogic, boss: EnemyLogic | null) => {
    const flash = mpFlash % 9 >= 5;
    const key = `${hp}/${mp}/${flash}/${boss?.hp}`;
    if (key === shown) return;
    shown = key;
    const g = bars.clear();
    const bar = (y: number, w: number, h: number, ratio: number, color: number, x = HUD.x) => {
      g.fillStyle(0x1b1b1b).fillRect(x - 4, y - 4, w + 8, h + 8);
      g.fillStyle(0x4a4a4a).fillRect(x, y, w, h);
      g.fillStyle(color).fillRect(x, y, w * ratio, h);
    };
    bar(HUD.hpY, HUD.hpWidth, 26, hp / HERO.hpMax, 0xe0464e);
    bar(HUD.mpY, HUD.mpWidth, 18, flash ? 1 : mp / HERO.mpMax, flash ? 0xffffff : 0x3e8ef0);
    g.lineStyle(3, 0x1b1b1b);
    for (let v = 100; v < HERO.mpMax; v += 100) {
      const x = HUD.x + (HUD.mpWidth * v) / HERO.mpMax;
      g.lineBetween(x, HUD.mpY, x, HUD.mpY + 18);
    }
    mpText.setText(`${mp} / ${HERO.mpMax}`);
    if (boss) bar(BOSS_BAR.y, BOSS_BAR.w, BOSS_BAR.h, boss.hp / ENEMIES[boss.kind].hp, 0xd9822b, (scene.scale.width - BOSS_BAR.w) / 2);
    bossName.setText(boss ? bossOf(boss.kind).boss! : '');
  };
  return { bars, bossName, update, setVisible: (on: boolean) => all.forEach((o) => o.setVisible(on)) };
}

/** 關卡停住時蓋在畫面中央的「關卡完成」；next＝接下來按什麼 */
export function drawComplete(scene: Phaser.Scene, next: string) {
  const { width, height } = scene.scale;
  scene.add.graphics().setScrollFactor(0).setDepth(950).fillStyle(0x000000, 0.55).fillRect(0, 0, width, height);
  const text = (y: number, s: string, size: number) => scene.add.text(width / 2, y, s, textStyle(size, 8)).setOrigin(0.5).setScrollFactor(0).setDepth(951);
  text(height / 2 - 60, '關卡完成', 112);
  text(height / 2 + 70, next, 44);
}
