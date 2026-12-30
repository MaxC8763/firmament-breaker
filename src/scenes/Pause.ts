import Phaser from 'phaser';
import type { Manifest } from '../data/manifest';
import { pausePages, type PausePage } from '../data/pausePages';
import type { PAUSE_SFX } from '../data/tuning';
import { abyssPortrait } from './abyssPortrait';
import './pause.css';
import { onKey, SOUND_EVENT, type Stage } from './Stage';

const KEY = Phaser.Input.Keyboard.KeyCodes;
/** 分頁上的遠景圖 */
const IMAGES = import.meta.glob<string>('../../assets/backgrounds/*_far.png', { query: '?url', import: 'default', eager: true });
const OPTIONS = ['繼續遊戲', '回到大地圖'];
/** 樣式用 1280×720 的座標，放大到遊戲的 1920×1080 */
export const SCALE = 1.5;

export const key = (k: string) => `<kbd${'←→↑↓'.includes(k) ? ' class="arrow"' : ''}>${k}</kbd>`;
/** 空白隔開的一串按鍵；「或」「+」照字顯示 */
export const keys = (list: string) => list.split(' ').map((k) => (k === '或' || k === '+' ? `<em>${k}</em>` : key(k))).join('');
const divs = (list: readonly string[], tag = 'div') => list.map((s) => `<${tag}>${s}</${tag}>`).join('');

// 暫停畫面：疊在關卡場景上面的視窗，用 HTML 排版；關卡場景停住，邏輯、物理、動畫都不前進
export class Pause extends Phaser.Scene {
  private pages: PausePage[];
  private page: number;
  private option: number;
  private leaving: boolean;
  private box: HTMLElement;

  constructor() {
    super('Pause');
  }

  init() {
    this.pages = pausePages((this.scene.get('Stage') as Stage).entry);
    this.page = this.option = 0;
    this.leaving = false;
  }

  create() {
    this.box = document.createElement('div');
    this.box.className = 'pause';
    this.box.innerHTML = `<article><h1>遊戲暫停</h1>
      <nav>${key('←')}${divs(this.pages.map((p) => p.tab), 'span')}${key('→')}</nav>
      <div class="content"></div>
      <footer><span>${keys('← →')} 換頁</span><span>${keys('↑ ↓')} 選擇</span><span>${key('Z')} 或 ${key('ENTER')} 確認</span><span>${key('X')} 或 ${key('ESC')} 解除暫停</span></footer>
      <div class="options">${divs(OPTIONS)}</div></article>`;
    // 場景關閉時連同裡面的 HTML 一起拿掉
    this.add.dom(0, 0, this.box).setOrigin(0).setScale(SCALE);
    this.turn(0);
    this.choose(0);
    this.play('pause_open');

    const on = (code: number, sfx: (typeof PAUSE_SFX)[number], fn: () => void) =>
      onKey(this, code, () => {
        if (this.leaving) return;
        this.play(sfx);
        fn();
      });
    // 只有一頁時 ←→ 沒有作用，也不出聲
    if (this.pages.length > 1) {
      on(KEY.LEFT, 'pause_move', () => this.turn(-1));
      on(KEY.RIGHT, 'pause_move', () => this.turn(1));
    }
    on(KEY.UP, 'pause_move', () => this.choose(-1));
    on(KEY.DOWN, 'pause_move', () => this.choose(1));
    for (const code of [KEY.Z, KEY.ENTER]) on(code, 'pause_select', () => (this.option === 0 ? this.resumeStage() : this.toMap()));
    for (const code of [KEY.X, KEY.ESC]) on(code, 'pause_close', () => this.resumeStage());
  }

  /** 播一個音效；開發模式和關卡的音效記在一起 */
  private play(sfx: (typeof PAUSE_SFX)[number]) {
    this.sound.play(sfx);
    this.scene.get('Stage').events.emit(SOUND_EVENT, sfx);
  }

  /** 往前或往後翻 d 頁，到底繞回另一頭 */
  private turn(d: number) {
    this.page = Phaser.Math.Wrap(this.page + d, 0, this.pages.length);
    this.mark('nav span', this.page);
    this.box.querySelector('.content')!.innerHTML = this.content(this.pages[this.page]);
  }

  private content(page: PausePage) {
    if ('controls' in page)
      return page.controls
        .map((c) => `<div class="row"><div>${keys(c.keys)}</div><b>${c.name}</b><span>${c.text}</span>${c.cost ? `<small>消耗 <bdi>${c.cost} MP</bdi></small>` : ''}</div>`)
        .join('');
    const { title, image, text, foe } = page.story;
    // 頭目的圖從遊戲的圖集裡取出待機的第一張；深淵巨蛛是分開的部件，要先拼起來
    const idle = `enemies/${foe}/idle`;
    const manifest: Manifest = this.cache.json.get('manifest');
    const image64 = () => (foe === 'abyss_spider' ? abyssPortrait(this.textures, manifest) : this.textures.getBase64(manifest.groups[idle].atlas, `${idle}/idle_00`));
    const portrait = foe ? `<img src="${image64()}" alt="">` : '';
    return `<div class="${foe ? 'banner foe' : 'banner'}" style="background-image: url(${IMAGES[`../../assets/backgrounds/${image}.png`]})">${portrait}<h2>${title}</h2></div>${divs(text, 'p')}`;
  }

  private choose(d: number) {
    this.option = Phaser.Math.Wrap(this.option + d, 0, OPTIONS.length);
    this.mark('.options div', this.option);
  }

  /** 這一組裡只有第 at 個是選到的樣子 */
  private mark(selector: string, at: number) {
    this.box.querySelectorAll(selector).forEach((e, i) => e.classList.toggle('on', i === at));
  }

  /** 沒打完的不記進度 */
  private toMap() {
    this.leaving = true;
    this.scene.stop('Stage');
    this.scene.start('WorldMap');
  }

  private resumeStage() {
    this.leaving = true;
    this.scene.resume('Stage');
    this.scene.stop();
  }

  /** 給開發模式讀：有哪些分頁、目前這一頁的文字、選到哪個選項 */
  view() {
    return { tabs: this.pages.map((p) => p.tab), tab: this.pages[this.page].tab, text: this.box.querySelector('.content')!.textContent!, option: OPTIONS[this.option] };
  }
}
