import Phaser from 'phaser';
import type { Npc as NpcData } from '../data/npcs';
import { GROUND_Y, HERO, ticks } from '../data/tuning';

/** 圖在遊戲裡的縮放；主角離多近可以說話（px） */
const SCALE = 0.5;
export const TALK_RANGE = 80;
/** 「SPACE」的字：居民頭上和野莓上面 */
export const TALK_HINT = { fontFamily: 'sans-serif', fontStyle: 'bold', fontSize: '40px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 8 };
/** 「SPACE」離地多高：比主角高，矮的居民也不會被主角擋住 */
export const TALK_HINT_UP = 280;

// 居民：一張站姿圖，用程式呼吸。沒有物理 body，誰都打不到、撞不到
export class Npc extends Phaser.GameObjects.Image {
  /** 走近時頭上的「SPACE」 */
  readonly hint: Phaser.GameObjects.Text;

  constructor(
    scene: Phaser.Scene,
    readonly who: NpcData,
  ) {
    super(scene, who.x, GROUND_Y, who.art);
    // 圖切到剛好貼著腳底：從腳底伸縮，腳不會離地
    scene.add.existing(this).setOrigin(0.5, 1).setScale(SCALE);
    // 主角多半從左邊來；圖都是朝右畫的
    this.face(-1);
    this.hint = scene.add
      .text(who.x, GROUND_Y - TALK_HINT_UP, 'SPACE', TALK_HINT)
      .setOrigin(0.5)
      .setVisible(false);
  }

  face(dir: number) {
    this.setFlipX(dir < 0);
  }

  near(x: number) {
    return Math.abs(x - this.x) <= TALK_RANGE;
  }

  /** 每個邏輯 tick：呼吸；主角走近就顯示「SPACE」 */
  step(tick: number, heroX: number) {
    // 每個人的節奏錯開
    this.setScale(SCALE, SCALE * (1 + HERO.breathScale * Math.sin((tick * 2 * Math.PI) / ticks(HERO.breathMs) + this.x)));
    this.hint.setVisible(this.near(heroX));
  }
}
