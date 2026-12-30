import Phaser from 'phaser';
import { SPEAKER, type Line, type Talk } from '../data/dialogue';
import { onKey, SOUND_EVENT } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
/** 對話框的範圍；立繪左上角的位置，圖剛好畫到對話框裡面一點，下面不會露出來 */
const BOX = { x: 100, y: 800, w: 1720, h: 240, radius: 24 };
const PORTRAIT = { x: 58, y: 40 };
/** 別人說話時小悠的立繪乘上這個顏色：剩四分之一的亮度 */
const DIM = 0x3c3c4a;
/** 選項的小框：在對話框右上方；row＝一行的高 */
const CHOICE = { x: 1360, y: 620, w: 460, h: 160, row: 60 };
const FILL = 0x1c1633;

export interface DialogueData extends Talk {
  /** 最後一句按完、或整段跳過：pick＝選了第幾項，skipped＝按 Esc 跳過的 */
  done: (pick: number, skipped: boolean) => void;
}

// 對話：疊在關卡上面，立繪加對話框。關卡自己停住（不是暫停場景，音樂才會照播）。
// Esc 由關卡收到之後叫 skip；Enter 關卡和這裡都收，先收到的叫 next
export class Dialogue extends Phaser.Scene {
  line: Line;
  /** 游標在第幾個選項；還沒問到、沒有選項是 null */
  picked: number | null;
  private rest: Line[];
  /** 這一段小悠出現過了沒 */
  private met: boolean;
  private choices: Talk['choices'];
  private done: DialogueData['done'];
  private portrait: Phaser.GameObjects.Image;
  private speaker: Phaser.GameObjects.Text;
  private words: Phaser.GameObjects.Text;
  private hint: Phaser.GameObjects.Text;
  private options: Phaser.GameObjects.Text[];

  constructor() {
    super('Dialogue');
  }

  init({ lines, choices, done }: DialogueData) {
    [this.line, ...this.rest] = lines;
    this.choices = choices;
    this.picked = null;
    this.met = false;
    this.done = done;
  }

  create() {
    this.portrait = this.add.image(PORTRAIT.x, PORTRAIT.y, 'yuu_normal').setOrigin(0);
    this.panel(BOX);
    const text = (x: number, y: number, s: string, size: number, color: string) => this.add.text(x, y, s, { fontFamily: 'sans-serif', fontSize: `${size}px`, color });
    this.speaker = text(BOX.x + 60, BOX.y + 28, SPEAKER, 34, '#ffe14d');
    this.words = text(BOX.x + 60, BOX.y + 88, '', 42, '#ffffff').setLineSpacing(16);
    this.hint = text(BOX.x + BOX.w - 40, BOX.y + BOX.h - 24, 'SPACE 下一句　Esc 跳過', 26, '#b9b3cc').setOrigin(1);
    this.options = [];

    this.show(this.line);

    onKey(this, KEY.UP, () => this.choose(-1));
    onKey(this, KEY.DOWN, () => this.choose(1));
    onKey(this, KEY.SPACE, () => this.next());
    onKey(this, KEY.Z, () => this.next());
    onKey(this, KEY.ENTER, () => this.next());
  }

  next() {
    const line = this.rest.shift();
    if (line) return this.show(line);
    if (this.picked !== null) this.play('pause_select');
    this.close(this.picked ?? 0);
  }

  /** 旁白不顯示名字也不放立繪；別人說話時，小悠出現過才放立繪、調暗 */
  private show(line: Line) {
    this.line = line;
    this.speaker.setText(line.who ?? SPEAKER).setVisible(line.text.startsWith('「'));
    this.met ||= !!line.face;
    this.portrait.setVisible(!!line.face || (!!line.who && this.met)).setTint(line.who ? DIM : 0xffffff);
    if (line.face) this.portrait.setTexture(`yuu_${line.face}`);
    this.words.setText(line.text);
    if (this.choices && !this.rest.length) this.ask(this.choices);
  }

  /** 給瀏覽器測試看的：這一句、畫面上的名字、立繪用哪一張（沒放是 null）與暗不暗、選項與選到第幾項 */
  view() {
    const name = this.speaker.visible ? this.speaker.text : null;
    const portrait = this.portrait.visible ? this.portrait.texture.key : null;
    return { ...this.line, name, portrait, dim: portrait !== null && this.portrait.tintTopLeft === DIM, choices: this.picked === null ? null : this.choices!, picked: this.picked };
  }

  private panel({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
    this.add.graphics().fillStyle(FILL, 0.95).fillRoundedRect(x, y, w, h, BOX.radius).lineStyle(4, 0xffffff).strokeRoundedRect(x, y, w, h, BOX.radius);
  }

  /** 最後一句：右上方出現選項，游標在第一項 */
  private ask(choices: [string, string]) {
    this.panel(CHOICE);
    this.options = choices.map((s, i) => this.add.text(CHOICE.x + 40, CHOICE.y + CHOICE.h / 2 + (i - 0.5) * CHOICE.row, s, { fontFamily: 'sans-serif', fontSize: '36px' }).setOrigin(0, 0.5));
    this.hint.setText('↑↓ 選擇　SPACE 確認');
    this.picked = 0;
    this.mark();
  }

  private choose(d: number) {
    if (this.picked === null) return;
    this.picked = Phaser.Math.Wrap(this.picked + d, 0, this.options.length);
    this.play('pause_move');
    this.mark();
  }

  /** 選到的是黃色，前面有箭頭 */
  private mark() {
    this.options.forEach((o, i) => o.setText(`${i === this.picked ? '▶' : '　'} ${this.choices![i]}`).setColor(i === this.picked ? '#ffe14d' : '#ffffff'));
  }

  /** 開發模式和關卡的音效記在一起 */
  private play(sfx: 'pause_move' | 'pause_select') {
    this.sound.play(sfx);
    this.scene.get('Stage').events.emit(SOUND_EVENT, sfx);
  }

  /** 跳過整段；有選項的等於選最後一項 */
  skip() {
    this.close(this.choices ? this.choices.length - 1 : 0, true);
  }

  private close(pick: number, skipped = false) {
    this.scene.stop();
    this.done(pick, skipped);
  }
}
