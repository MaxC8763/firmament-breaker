import Phaser from 'phaser';
import { installSceneTools } from '../dev/devTools';
import { cleared } from '../save';
import { onKey, playMusic } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
/** 換場淡出、淡入各多久 */
export const FADE_MS = 400;
/** 標題字的中心與寬度；提示在它下面，左右置中對齊 */
const LOGO = { x: 570, y: 480, w: 1000 };
const HINT_Y = 880;

/** 畫面淡到全黑，再做 then */
export function fadeOut(scene: Phaser.Scene, then: () => void) {
  scene.cameras.main.fadeOut(FADE_MS).once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, then);
}

// 標題：開機先到這裡。按 Z 開始：還沒打過任何一關先看開場，不然到大地圖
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
    const logo = this.add.image(LOGO.x, LOGO.y, 'title_logo');
    logo.setScale(LOGO.w / logo.width);
    this.add.text(LOGO.x, HINT_Y, '按 Z 開始', { fontFamily: 'sans-serif', fontSize: '44px', color: '#ffffff' }).setOrigin(0.5);

    onKey(this, KEY.Z, () => this.leave());
    onKey(this, KEY.ENTER, () => this.leave());
    playMusic(this, 'gemlight');

    if (import.meta.env.DEV) installSceneTools(this, () => ({ title: { leaving: this.leaving } }));
    // smoke 與 e2e 靠這個旗標判斷遊戲已經起來
    document.body.dataset.game = 'ready';
  }

  private leave() {
    if (this.leaving) return;
    this.leaving = true;
    fadeOut(this, () => this.scene.start(cleared().length ? 'WorldMap' : 'Opening'));
  }
}
