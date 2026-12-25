import Phaser from 'phaser';
import { OPENING } from '../data/dialogue';
import { levelStart, ROUTE } from '../data/maps';
import { installSceneTools } from '../dev/devTools';
import type { Dialogue, DialogueData } from './Dialogue';
import { onKey } from './Stage';
import { FADE_MS, fadeOut } from './Title';

// 開場：一次一張圖，對話疊在上面；說完換下一張，都說完或按 Esc 就進第一關。音樂接著標題的播
export class Opening extends Phaser.Scene {
  /** 第幾張圖 */
  private at: number;
  /** 這張圖說完了、或整段跳過，正在淡出 */
  private leaving: boolean;

  constructor() {
    super('Opening');
  }

  init({ at = 0 }: { at?: number }) {
    this.at = at;
    this.leaving = false;
  }

  create() {
    const { width, height } = this.scale;
    const { image, lines } = OPENING[this.at];
    // 圖比畫面高：放大到畫面寬，上下各裁一點
    const back = this.add.image(width / 2, height / 2, image);
    back.setScale(width / back.width);
    this.cameras.main.fadeIn(FADE_MS);

    const dialogue = this.scene.get('Dialogue') as Dialogue;
    let next = this.at + 1;
    this.scene.launch('Dialogue', { lines, done: () => this.leave(next) } satisfies DialogueData);
    onKey(this, Phaser.Input.Keyboard.KeyCodes.ESC, () => {
      if (this.leaving || !this.scene.isActive('Dialogue')) return;
      next = OPENING.length;
      dialogue.skip();
    });

    if (import.meta.env.DEV)
      installSceneTools(this, () => ({ opening: { image, fading: this.cameras.main.fadeEffect.isRunning }, dialogue: this.scene.isActive('Dialogue') ? { ...dialogue.line } : null }));
  }

  private leave(next: number) {
    this.leaving = true;
    fadeOut(this, () => {
      if (next < OPENING.length) return this.scene.start('Opening', { at: next });
      const stage = this.scene.get('Stage');
      stage.events.once(Phaser.Scenes.Events.CREATE, () => stage.cameras.main.fadeIn(FADE_MS));
      this.scene.start('Stage', levelStart(ROUTE[0]));
    });
  }
}
