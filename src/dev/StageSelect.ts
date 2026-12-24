import Phaser from 'phaser';
import { onKey, PRACTICE_KEY, type Stage } from '../scenes/Stage';
import { stageList } from './stageList';

const KEY = Phaser.Input.Keyboard.KeyCodes;
/** 清單開著時記在 registry：瀏覽器測試讀得到有哪些項目、選到第幾項 */
export const STAGE_SELECT_KEY = 'stageSelect';

/** 開發模式的選關清單：疊在停住的關卡上面，↑↓ 選、Z 或 Enter 進入、Tab 或 Esc 關掉 */
class StageSelect extends Phaser.Scene {
  constructor() {
    super('StageSelect');
  }

  create() {
    const { width, height } = this.scale;
    const list = stageList();
    const options = list.map((o) => o.label);
    let selected = 0;
    this.add.graphics().fillStyle(0x000000, 0.7).fillRect(0, 0, width, height);
    const text = this.add.text(width / 2, height / 2, '', { fontFamily: 'sans-serif', fontSize: '36px', color: '#ffffff', align: 'center', lineSpacing: 12 }).setOrigin(0.5);
    const show = (to: number) => {
      selected = (to + list.length) % list.length;
      text.setText(['選關（開發模式）', '', ...options.map((o, i) => (i === selected ? `▶ ${o}` : o)), '', '↑↓ 選　Z 進入　Tab 關掉']);
      this.registry.set(STAGE_SELECT_KEY, { options, selected });
    };
    show(0);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.registry.set(STAGE_SELECT_KEY, null));

    const enter = () => {
      this.registry.set(PRACTICE_KEY, true);
      this.scene.start('Stage', list[selected].entry);
    };
    const close = () => {
      this.scene.resume('Stage');
      this.scene.stop();
    };
    onKey(this, KEY.UP, () => show(selected - 1));
    onKey(this, KEY.DOWN, () => show(selected + 1));
    onKey(this, KEY.Z, enter);
    onKey(this, KEY.ENTER, enter);
    onKey(this, KEY.TAB, close);
    onKey(this, KEY.ESC, close);
  }
}

/** 關卡裡按 Tab 打開清單 */
export function installStageSelect(stage: Stage) {
  if (!stage.scene.manager.keys['StageSelect']) stage.scene.add('StageSelect', StageSelect);
  onKey(stage, KEY.TAB, () => {
    stage.scene.launch('StageSelect');
    stage.scene.pause();
  });
}
