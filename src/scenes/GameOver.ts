import Phaser from 'phaser';
import { nextEntry } from '../data/maps';
import type { PAUSE_SFX } from '../data/tuning';
import { key, keys, SCALE } from './Pause';
import './pause.css';
import { onKey, SOUND_EVENT, type Stage } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
const OPTIONS = ['從這關重新開始', '回到大地圖'];

// 遊戲結束：死亡動畫播完後疊在關卡場景上面的視窗，樣子和暫停畫面同一套；一定要選一個，不能關掉
export class GameOver extends Phaser.Scene {
  private option: number;
  private box: HTMLElement;

  constructor() {
    super('GameOver');
  }

  create() {
    this.option = 0;
    this.box = document.createElement('div');
    this.box.className = 'pause over';
    this.box.innerHTML = `<article><h1>遊戲結束</h1>
      <div class="options">${OPTIONS.map((o) => `<div>${o}</div>`).join('')}</div>
      <footer><span>${keys('↑ ↓')} 選擇</span><span>${key('Z')} 確認</span></footer></article>`;
    // 場景關閉時連同裡面的 HTML 一起拿掉
    this.add.dom(0, 0, this.box).setOrigin(0).setScale(SCALE);
    this.choose(0);
    this.play('pause_open');

    const move = (d: number) => () => {
      this.play('pause_move');
      this.choose(d);
    };
    onKey(this, KEY.UP, move(-1));
    onKey(this, KEY.DOWN, move(1));
    onKey(this, KEY.Z, () => {
      this.play('pause_select');
      if (this.option === 0) this.retry();
      else this.toMap();
    });
  }

  /** 播一個音效；開發模式和關卡的音效記在一起 */
  private play(sfx: (typeof PAUSE_SFX)[number]) {
    this.sound.play(sfx);
    this.scene.get('Stage').events.emit(SOUND_EVENT, sfx);
  }

  private choose(d: number) {
    this.option = Phaser.Math.Wrap(this.option + d, 0, OPTIONS.length);
    this.box.querySelectorAll('.options div').forEach((e, i) => e.classList.toggle('on', i === this.option));
  }

  /** 從倒下的那張小地圖的入口重來 */
  private retry() {
    const { entry, hero } = this.scene.get('Stage') as Stage;
    this.scene.start('Stage', nextEntry('death', entry, hero.logic)!);
  }

  /** 沒打完的不記進度 */
  private toMap() {
    this.scene.stop('Stage');
    this.scene.start('WorldMap');
  }

  /** 給開發模式讀：有哪些選項、選到哪一個 */
  view() {
    return { options: OPTIONS, option: OPTIONS[this.option] };
  }
}
