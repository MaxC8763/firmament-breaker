import Phaser from 'phaser';
import licenses from '../../assets/LICENSES.csv?raw';
import { creditLines, parseCsv } from '../data/credits';
import { eat, FOOD_KEY, foodLine, type Food } from '../data/food';
import { levelStart, musicOf, numberOf, ROUTE, SPOTS, STAGES } from '../data/maps';
import { installSceneTools } from '../dev/devTools';
import { cleared, latest, unlocked } from '../save';
import { whenLoaded } from './Boot';
import { loadMusic, playMusic } from './music';
import { FIRST_TALK_KEY, forgetTalks, onKey, PRACTICE_KEY } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const INK = 0x201a33;
/** 點的顏色：打過的、進得去的、鎖著的 */
const COLOR = { cleared: 0xffd23f, open: 0xe5394a, locked: 0x8d8d95 };
const RADIUS = 32;
/** Credits：外部素材授權清單裡第三方素材的每一列（建置時就讀進來） */
const CREDITS = creditLines(parseCsv(licenses));

// 大地圖：←→ 選關卡、Z 進入、C 看 Credits，帶著食物時 ↑↓ 選下一關吃哪一份；打過一關，下一關才進得去
export class WorldMap extends Phaser.Scene {
  selected: number;
  /** 每個點的狀態 */
  nodes: (keyof typeof COLOR)[];
  private cursor: Phaser.GameObjects.Triangle;
  label: Phaser.GameObjects.Text;
  /** 從城鎮帶著的食物；picked＝下一關吃第幾份，等於份數是先不吃 */
  private foods: Food[];
  private picked: number;

  constructor() {
    super('WorldMap');
  }

  create() {
    const { width, height } = this.scale;
    const done = cleared();
    const open = unlocked(done);
    this.nodes = SPOTS.map((_, i) => (done.includes(ROUTE[i]) ? 'cleared' : open.includes(ROUTE[i]) ? 'open' : 'locked'));
    this.selected = ROUTE.indexOf(latest(done));

    // 圖比畫面高：放大到畫面寬，上下各裁一點
    const back = this.add.image(width / 2, height / 2, 'world_map');
    back.setScale(width / back.width);
    const g = this.add.graphics();
    g.fillStyle(INK);
    SPOTS.slice(1).forEach(([x, y], i) => {
      const [fromX, fromY] = SPOTS[i];
      const dots = Math.round(Math.hypot(x - fromX, y - fromY) / 22);
      for (let d = 2; d < dots - 1; d++) g.fillCircle(fromX + ((x - fromX) * d) / dots, fromY + ((y - fromY) * d) / dots, 5);
    });
    const text = (x: number, y: number, s: string, size: number, color: string) =>
      this.add.text(x, y, s, { fontFamily: 'sans-serif', fontSize: `${size}px`, color }).setOrigin(0.5);
    SPOTS.forEach(([x, y], i) => {
      const node = this.nodes[i];
      g.fillStyle(COLOR[node]).fillCircle(x, y, RADIUS).lineStyle(6, INK).strokeCircle(x, y, RADIUS);
      if (node === 'cleared') g.beginPath().moveTo(x - 12, y).lineTo(x - 3, y + 10).lineTo(x + 13, y - 11).strokePath();
      // 數字是那個地區的第幾關，城鎮不標
      else if (!STAGES[ROUTE[i]].maps[0].town) text(x, y, `${numberOf(ROUTE[i])}`, 36, node === 'open' ? '#ffffff' : '#201a33');
    });
    this.cursor = this.add.triangle(0, 0, 0, 0, 40, 0, 20, 32, 0xffffff).setStrokeStyle(5, INK);
    // 帶著食物：標籤多一行，框往上長高
    this.foods = this.registry.get(FOOD_KEY) ?? [];
    this.picked = 0;
    const extra = this.foods.length ? 50 : 0;
    this.add.graphics().fillStyle(INK, 0.95).fillRoundedRect(width / 2 - 400, 960 - extra, 800, 84 + extra, 20);
    this.label = text(width / 2, 1002 - extra / 2, '', 36, '#ffffff').setAlign('center').setLineSpacing(8);
    this.move(0);

    this.add.graphics().fillStyle(INK, 0.95).fillRoundedRect(width - 250, 976, 210, 60, 16);
    text(width - 145, 1006, 'C　Credits', 28, '#ffffff');
    const lines = this.add
      .text(width / 2, 40, ['Credits', '', ...CREDITS, '', 'C 回到大地圖'].join('\n'), { fontFamily: 'sans-serif', fontSize: '22px', color: '#ffffff', align: 'center', lineSpacing: 6 })
      .setOrigin(0.5, 0);
    const credits = this.add.container(0, 0, [this.add.graphics().fillStyle(0x000000, 0.85).fillRect(0, 0, width, height), lines]).setVisible(false);

    // Credits 開著時，方向鍵沒有作用，其他鍵都是關掉
    onKey(this, KEY.LEFT, () => credits.visible || this.move(-1));
    onKey(this, KEY.RIGHT, () => credits.visible || this.move(1));
    onKey(this, KEY.UP, () => credits.visible || this.pick(-1));
    onKey(this, KEY.DOWN, () => credits.visible || this.pick(1));
    onKey(this, KEY.Z, () => (credits.visible ? credits.setVisible(false) : this.enter()));
    onKey(this, KEY.ENTER, () => (credits.visible ? credits.setVisible(false) : this.enter()));
    onKey(this, KEY.C, () => credits.setVisible(!credits.visible));
    onKey(this, KEY.X, () => credits.setVisible(false));
    onKey(this, KEY.ESC, () => credits.setVisible(false));
    playMusic(this, 'berry_trail');

    if (import.meta.env.DEV) installSceneTools(this, () => ({ worldMap: { nodes: [...this.nodes], selected: this.selected, label: this.label.text }, credits: credits.visible ? CREDITS : null }));
    // smoke 與 e2e 靠這個旗標判斷遊戲已經起來
    document.body.dataset.game = 'ready';
  }

  private move(d: number) {
    this.selected = Phaser.Math.Clamp(this.selected + d, 0, SPOTS.length - 1);
    const [x, y] = SPOTS[this.selected];
    this.cursor.setPosition(x, y - RADIUS - 28);
    const name = this.nodes[this.selected] === 'locked' ? '還沒解鎖' : `${STAGES[ROUTE[this.selected]].name}　　Z 進入`;
    this.label.setText(this.foods.length ? [name, foodLine(this.food)] : name);
  }

  /** 下一關要吃的；先不吃、沒帶著是 null */
  private get food(): Food | null {
    return this.foods[this.picked] ?? null;
  }

  /** 換下一關吃哪一份，最後一個是先不吃 */
  private pick(d: number) {
    this.picked = Phaser.Math.Wrap(this.picked + d, 0, this.foods.length + 1);
    this.move(0);
  }

  private enter() {
    if (this.nodes[this.selected] === 'locked') return;
    this.registry.set(PRACTICE_KEY, false);
    if (this.registry.get(FIRST_TALK_KEY)) forgetTalks();
    const { entry, foods } = eat(levelStart(ROUTE[this.selected]), this.foods, this.food);
    this.registry.set(FOOD_KEY, foods);
    void loadMusic(this, musicOf(ROUTE[this.selected]));
    whenLoaded(this, () => this.scene.start('Stage', entry));
  }
}
