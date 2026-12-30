import Phaser from 'phaser';
import { OPENING } from '../data/dialogue';
import { levelStart, ROUTE } from '../data/maps';
import { installSceneTools } from '../dev/devTools';
import { whenLoaded } from './Boot';
import type { Dialogue, DialogueData } from './Dialogue';
import { FADE_MS, fadeOut, onKey } from './shared';
import { glow } from './Title';

/** 流星雨的鏡頭從天空移到小鎮要多久 */
const PAN_MS = 10_000;
/** 光斬的劍身：發光的中心 */
const BLADE = { x: 952, y: 170, radius: 260 };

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
    // 圖比畫面高：放大到畫面寬。流星雨從最上面慢慢移到最下面，其他的上下各裁一點
    const back = this.add.image(width / 2, height / 2, image);
    back.setScale(width / back.width);
    if (image === 'opening_meteor') {
      back.setY(back.displayHeight / 2);
      this.tweens.add({ targets: back, y: height - back.displayHeight / 2, duration: PAN_MS, ease: 'Sine.easeInOut' });
    } else glow(this, BLADE, 0.07, 700);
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
      installSceneTools(this, () => ({ opening: { image, fading: this.cameras.main.fadeEffect.isRunning, top: back.getTopCenter().y, bottom: back.getBottomCenter().y }, dialogue: this.scene.isActive('Dialogue') ? dialogue.view() : null }));
  }

  private leave(next: number) {
    this.leaving = true;
    fadeOut(this, () => {
      if (next < OPENING.length) return this.scene.start('Opening', { at: next });
      const stage = this.scene.get('Stage');
      stage.events.once(Phaser.Scenes.Events.CREATE, () => stage.cameras.main.fadeIn(FADE_MS));
      whenLoaded(this, () => this.scene.start('Stage', levelStart(ROUTE[0])));
    });
  }
}
