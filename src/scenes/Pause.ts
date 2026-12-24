import Phaser from 'phaser';
import licenses from '../../assets/LICENSES.csv?raw';
import { creditLines, parseCsv } from '../data/credits';
import { levelStart } from '../data/maps';
import { onKey, type Stage } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const OPTIONS = ['繼續', '從關卡開頭重來', '回大地圖', 'Credits'];
/** Credits：外部素材授權清單裡第三方素材的每一列（建置時就讀進來）。開著時也記在 registry，開發模式讀得到 */
const CREDITS = creditLines(parseCsv(licenses));
export const CREDITS_KEY = 'credits';

// 暫停選單：疊在關卡場景上面；關卡場景停住，邏輯、物理、動畫都不前進
export class Pause extends Phaser.Scene {
  private selected: number;
  private options: Phaser.GameObjects.Text[];
  /** 選單（標題與選項）與 Credits 畫面：同時只顯示一個 */
  private menu: Phaser.GameObjects.Text[];
  private credits: Phaser.GameObjects.Text;
  /** Credits 的字比較小：底下再加深一層，比較好讀 */
  private creditsShade: Phaser.GameObjects.Graphics;

  constructor() {
    super('Pause');
  }

  init() {
    this.selected = 0;
  }

  create() {
    const { width, height } = this.scale;
    const text = (y: number, s: string, size: number) =>
      this.add
        .text(width / 2, y, s, { fontFamily: 'sans-serif', fontSize: `${size}px`, color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 8 })
        .setOrigin(0.5);
    this.add.graphics().fillStyle(0x000000, 0.55).fillRect(0, 0, width, height);
    const title = text(height / 2 - 220, '暫停', 96);
    this.options = OPTIONS.map((s, i) => text(height / 2 - 60 + i * 90, s, 48));
    this.menu = [title, ...this.options];
    this.creditsShade = this.add.graphics().fillStyle(0x000000, 0.6).fillRect(0, 0, width, height);
    this.credits = this.add
      .text(width / 2, 90, ['Credits', '', ...CREDITS, '', 'Esc 或 Z 回到選單'].join('\n'), {
        fontFamily: 'sans-serif',
        fontSize: '22px',
        color: '#ffffff',
        align: 'center',
        lineSpacing: 6,
      })
      .setOrigin(0.5, 0);
    this.showCredits(false);
    this.highlight();

    // Credits 開著時：Esc、Z、Enter 都是回到選單，↑↓ 沒有作用
    onKey(this, KEY.UP, () => this.credits.visible || this.move(-1));
    onKey(this, KEY.DOWN, () => this.credits.visible || this.move(1));
    onKey(this, KEY.Z, () => (this.credits.visible ? this.showCredits(false) : this.choose()));
    onKey(this, KEY.ENTER, () => (this.credits.visible ? this.showCredits(false) : this.choose()));
    onKey(this, KEY.ESC, () => (this.credits.visible ? this.showCredits(false) : this.resumeStage()));
  }

  private showCredits(on: boolean) {
    this.credits.setVisible(on);
    this.creditsShade.setVisible(on);
    for (const t of this.menu) t.setVisible(!on);
    this.registry.set(CREDITS_KEY, on ? CREDITS : null);
  }

  private move(d: number) {
    this.selected = (this.selected + d + OPTIONS.length) % OPTIONS.length;
    this.highlight();
  }

  private highlight() {
    this.options.forEach((t, i) => t.setColor(i === this.selected ? '#ffe14d' : '#ffffff').setText(i === this.selected ? `▶ ${OPTIONS[i]}` : OPTIONS[i]));
  }

  private choose() {
    if (this.selected === 0) this.resumeStage();
    else if (this.selected === 3) this.showCredits(true);
    // 回大地圖：沒打完的不記進度
    else if (this.selected === 2) {
      this.scene.stop('Stage');
      this.scene.start('WorldMap');
    }
    // 從關卡開頭重來：關掉選單、重開關卡場景（目前這一關的第 1 張、HP 全滿、MP 0）
    else this.scene.start('Stage', levelStart((this.scene.get('Stage') as Stage).entry.stage));
  }

  private resumeStage() {
    this.scene.resume('Stage');
    this.scene.stop();
  }
}
