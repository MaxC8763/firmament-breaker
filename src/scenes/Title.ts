import Phaser from 'phaser';
import { musicOf, ROUTE } from '../data/maps';
import { installSceneTools } from '../dev/devTools';
import { cleared } from '../save';
import { loadMusic, playMusic } from './music';
import { FIRST_TALK_KEY } from './Stage';

/** 換場淡出、淡入各多久 */
export const FADE_MS = 400;
/** 標題字的中心與寬度；提示在它下面，左右置中對齊 */
const LOGO = { x: 570, y: 480, w: 1000 };
const HINT_Y = 880;
/** 光斬的寶石：發光的中心 */
const GEM = { x: 1455, y: 436, radius: 230 };

/** 畫面淡到全黑，再做 then */
export function fadeOut(scene: Phaser.Scene, then: () => void) {
  scene.cameras.main.fadeOut(FADE_MS).once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, then);
}

/** 疊一團水藍色的光，亮度在 0 與 high 之間慢慢來回，單趟 ms。0.15 中心就全白了 */
export function glow(scene: Phaser.Scene, { x, y, radius }: typeof GEM, high: number, ms: number) {
  const light = scene.add.pointlight(x, y, 0x7fe8ff, radius, 0);
  scene.tweens.add({ targets: light, intensity: high, duration: ms, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
}

// 標題：開機先到這裡。按任意鍵開始：還沒打過任何一關先看開場，不然到大地圖
export class Title extends Phaser.Scene {
  /** 已經按了開始，正在淡出 */
  private leaving: boolean;

  constructor() {
    super('Title');
  }

  init() {
    this.leaving = false;
  }

  create() {
    const { width, height } = this.scale;
    // 圖比畫面高：放大到畫面寬，上下各裁一點
    const back = this.add.image(width / 2, height / 2, 'title_sword');
    back.setScale(width / back.width);
    glow(this, GEM, 0.06, 1800);
    const logo = this.add.image(LOGO.x, LOGO.y, 'title_logo');
    logo.setScale(LOGO.w / logo.width);
    const hint = this.add.text(LOGO.x, HINT_Y, '按任意鍵開始', { fontFamily: 'sans-serif', fontSize: '44px', color: '#ffffff' }).setOrigin(0.5);
    this.tweens.add({ targets: hint, alpha: 0.45, duration: 1100, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });

    // 瀏覽器與系統用的不算：Ctrl、Alt、Win 和它們的組合鍵、F1～F12；按住不放的重複也不算
    this.input.keyboard!.on(Phaser.Input.Keyboard.Events.ANY_KEY_DOWN, (e: KeyboardEvent) => {
      if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d/.test(e.key)) this.leave();
    });
    // 接著要播的先備好：大地圖的，或第一關的
    void playMusic(this, 'gemlight').then(() => loadMusic(this, this.next === 'WorldMap' ? 'berry_trail' : musicOf(ROUTE[0])));

    if (import.meta.env.DEV) installSceneTools(this, () => ({ title: { leaving: this.leaving } }));
    // smoke 與 e2e 靠這個旗標判斷遊戲已經起來
    document.body.dataset.game = 'ready';
  }

  /** 還沒打過任何一關先看開場，不然到大地圖 */
  private get next() {
    return cleared().length && !this.registry.get(FIRST_TALK_KEY) ? 'WorldMap' : 'Opening';
  }

  private leave() {
    if (this.leaving) return;
    this.leaving = true;
    this.sound.play('pickup');
    fadeOut(this, () => this.scene.start(this.next));
  }
}
