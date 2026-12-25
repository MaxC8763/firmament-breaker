import Phaser from 'phaser';
import { SPEAKER, type Line } from '../data/dialogue';
import { onKey } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
/** 對話框的範圍；立繪左上角的位置，圖剛好畫到對話框裡面一點，下面不會露出來 */
const BOX = { x: 100, y: 800, w: 1720, h: 240, radius: 24 };
const PORTRAIT = { x: 58, y: 40 };

export interface DialogueData {
  lines: Line[];
  /** 最後一句按完、或整段跳過 */
  done: () => void;
}

// 對話：疊在關卡上面，立繪加對話框。關卡自己停住（不是暫停場景，音樂才會照播），Esc 與 Enter 由關卡收到之後叫 skip、next
export class Dialogue extends Phaser.Scene {
  line: Line;
  private rest: Line[];
  private done: () => void;
  private portrait: Phaser.GameObjects.Image;
  private speaker: Phaser.GameObjects.Text;
  private words: Phaser.GameObjects.Text;

  constructor() {
    super('Dialogue');
  }

  init({ lines, done }: DialogueData) {
    [this.line, ...this.rest] = lines;
    this.done = done;
  }

  create() {
    this.portrait = this.add.image(PORTRAIT.x, PORTRAIT.y, '__DEFAULT').setOrigin(0);
    this.add
      .graphics()
      .fillStyle(0x1c1633, 0.95)
      .fillRoundedRect(BOX.x, BOX.y, BOX.w, BOX.h, BOX.radius)
      .lineStyle(4, 0xffffff)
      .strokeRoundedRect(BOX.x, BOX.y, BOX.w, BOX.h, BOX.radius);
    const text = (x: number, y: number, s: string, size: number, color: string) => this.add.text(x, y, s, { fontFamily: 'sans-serif', fontSize: `${size}px`, color });
    this.speaker = text(BOX.x + 60, BOX.y + 28, SPEAKER, 34, '#ffe14d');
    this.words = text(BOX.x + 60, BOX.y + 88, '', 42, '#ffffff');
    text(BOX.x + BOX.w - 40, BOX.y + BOX.h - 24, 'Z 下一句　Esc 跳過', 26, '#b9b3cc').setOrigin(1);

    this.show(this.line);

    onKey(this, KEY.Z, () => this.next());
    onKey(this, KEY.ENTER, () => this.next());
  }

  next() {
    const line = this.rest.shift();
    if (!line) return this.skip();
    this.show(line);
  }

  /** 旁白不顯示名字，沒有表情的不放立繪 */
  private show(line: Line) {
    this.line = line;
    this.speaker.setVisible(line.text.startsWith('「'));
    this.portrait.setVisible(!!line.face);
    if (line.face) this.portrait.setTexture(`yuu_${line.face}`);
    this.words.setText(line.text);
  }

  skip() {
    this.scene.stop();
    this.done();
  }
}
