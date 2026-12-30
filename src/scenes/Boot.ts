import Phaser from 'phaser';
import { BEAM, beamTexture } from '../combat/beam';
import type { Manifest } from '../data/manifest';
import { PROPS } from '../data/maps';
import { MINE_PROPS } from '../data/mine';
import { FIRST_FILES } from '../data/tuning';
import { entryFromQuery } from '../dev/stageList';
import { versioned } from '../update';
import { paintMood } from './mood';
import { downloadMusic } from './music';
import { paintPuffs } from './puffs';
import { FIRST_TALK_KEY, PRACTICE_KEY } from './shared';

// 背景與地形的圖不進 atlas：用 Vite 的 ?url 拿到建置後的網址（已經含正式站的子路徑），鍵是檔名（不含副檔名）
const IMAGES = import.meta.glob<string>(['../../assets/backgrounds/*', '../../assets/terrain/*.png', '../../assets/props/*.png', '../../assets/portraits/*', '../../assets/town/*'], { query: '?url', import: 'default', eager: true });
const SOUNDS = import.meta.glob<string>('../../assets/sfx/*', { query: '?url', import: 'default', eager: true });
// 長條劍氣的圖集頁（npm run art:beam 產生；source/ 底下的原檔不載入）
const BEAM_PAGES = import.meta.glob<string>('../../art/a_beam/*.webp', { query: '?url', import: 'default', eager: true });
/** index.html 裡蓋在畫面上的「載入中」 */
const loading = document.querySelector('#loading')!;
/** 驚醒演多久：和 index.html 的 wake 一樣長 */
const WAKE_MS = 600;

let loaded = false;
/** 等著全部載完才做的事 */
let waiting: (() => void) | undefined;
/** 全部載完才做 then。還沒載完就先蓋上「載入中」，這個場景停在原地，按鍵沒有作用 */
export function whenLoaded(scene: Phaser.Scene, then: () => void) {
  if (loaded) return then();
  waiting = then;
  scene.scene.pause();
  document.body.append(loading);
}
/** 蓋上載入畫面，小悠醒著，字換成 text：之後進度不再更新 */
export function wake(text: string) {
  loading.textContent = text;
  loading.className = 'awake';
  document.body.append(loading);
}
/** 少了任何一個檔案，後面都會出錯：不管玩到哪裡都蓋上提示 */
const fail = () => wake('載入失敗，請重新整理網頁');
const fileKey = (path: string) => path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.'));

// 先載標題、開場、大地圖用得到的檔就開始，自己留在背後載其餘的：美術管線產出的 atlas（主角等一張、怪物一張、異空系一張）
// 與 manifest、背景、音效。全部載完，替每個有格的資料夾建好動畫
export class Boot extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    this.load.on(Phaser.Loader.Events.PROGRESS, (done: number) => {
      // 遊戲在背後還在載的時候出錯停住：路上的檔案照樣會到，不要蓋掉寫好的提示
      if (!loading.className) loading.textContent = `載入中… ${Math.floor(done * 100)}%`;
    });
    this.queue(true);
    // 下載的同時先畫好霧、塵、光的小圖：第一次來的瀏覽器要畫 0.3 秒，等看得到標題才畫，標題會停住
    this.events.once(Phaser.Scenes.Events.UPDATE, () => {
      paintPuffs(this.textures);
      paintMood(this.textures);
    });
  }

  /** 排進單張的圖與音效：first＝先載的那幾個，不然就是其餘的 */
  private queue(first: boolean) {
    const pick = (urls: Record<string, string>) => Object.entries(urls).map(([path, url]) => [fileKey(path), url]).filter(([key]) => FIRST_FILES.includes(key) === first);
    for (const [key, url] of pick(IMAGES)) this.load.image(key, url);
    for (const [key, url] of pick(SOUNDS)) this.load.audio(key, url);
  }

  create() {
    if (this.load.totalFailed) return fail();
    // 少幾個一起載：這時候才要的音樂不用跟幾十個檔搶頻寬
    this.load.maxParallelDownloads = 6;
    this.queue(false);
    // 正式站在子路徑底下，路徑要從 BASE_URL 開始
    this.load.setPath(import.meta.env.BASE_URL);
    this.load.atlas('art', versioned('atlas.png'), versioned('atlas.json'));
    this.load.atlas('foes', versioned('foes.png'), versioned('foes.json'));
    this.load.atlas('void', versioned('void.png'), versioned('void.json'));
    this.load.json('manifest', versioned('manifest.json'));
    // ?url 的網址已經是完整路徑，不再加前綴
    this.load.setPath('');
    BEAM.pages.forEach((p, i) => this.load.image(beamTexture(i), BEAM_PAGES[`../../art/a_beam/${p.file}`]));
    this.load.start();
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('talk')) this.registry.set(FIRST_TALK_KEY, true);
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('stage')) return;
    this.startle(() => this.scene.launch('Title'));
  }

  update() {
    // 背後的也載完了；驚醒還在演就先等。在遊戲的一步裡做：出錯才會寫出提示
    if (this.load.isReady() && !loading.className) this.ready();
  }

  /** 載完的瞬間小悠驚醒，演完才做 then（換場景） */
  private startle(then: () => void) {
    wake('載入中… 100%');
    // 照真的時間：遊戲的時鐘會把載完前卡住的那一下補進來，驚醒就變短
    setTimeout(() => {
      then();
      // 新的場景在下一步建好、畫出來：到那時才收，中間不會閃過空的畫面
      this.game.events.once(Phaser.Core.Events.PRE_STEP, () => {
        loading.remove();
        loading.className = '';
      });
    }, WAKE_MS);
  }

  private ready() {
    if (this.load.totalFailed) return fail();
    const manifest: Manifest = this.cache.json.get('manifest');
    for (const [group, meta] of Object.entries(manifest.groups)) {
      if (!meta.frames) continue;
      this.anims.create({
        key: group,
        // 每格停 hold 格；v4 的每格 duration 是取代 frameRate 算出的時間，不是加上去
        frames: meta.frames
          .map((f) => ({ key: meta.atlas, frame: `${group}/${f.file}`, duration: (f.hold * 1000) / meta.fps }))
          .filter((f) => f.frame in manifest.images),
        frameRate: meta.fps,
        repeat: meta.loop ? -1 : 0,
      });
    }
    // 長條劍氣的每張圖：照時間表的矩形切在圖集頁上
    for (const [name, f] of Object.entries(BEAM.frames)) this.textures.get(beamTexture(f.page)).add(name, 0, ...f.rect);
    // 一張圖裡有好幾塊的：切成有名字的格
    const cut = (key: string, frames: Record<string, [number, number, number, number]>) => {
      for (const [name, rect] of Object.entries(frames)) this.textures.get(key).add(name, 0, ...rect);
    };
    cut('common_door', { closed: [145, 201, 479, 719], open: [913, 201, 479, 719] });
    cut('mine_door', { closed: [144, 201, 480, 719], open: [912, 201, 480, 719] });
    cut('mine_rock_edge', { floor: [0, 160, 1536, 200], ceiling: [0, 620, 1536, 236] });
    cut('mine_mover', { board: [468, 197, 600, 120], rail: [0, 744, 512, 48], corner: [512, 512, 512, 512], end: [1024, 512, 512, 512] });
    cut('mine_smoke', Object.fromEntries([0, 1, 2, 3].map((i) => [`smoke_${i}`, [i * 384, 0, 384, 1024]])));
    // 左右兩端各裁掉一點：原圖的邊緣有模糊的髒點
    cut('mine_nest_silk', { web: [40, 0, 1456, 1024] });
    cut('floating_silk', { 0: [0, 0, 96, 180], 1: [96, 0, 96, 180], 2: [192, 0, 96, 180] });
    for (const key of ['common_grass_platform', 'forest_void_platform', 'mine_platform']) cut(key, { 480: [168, 197, 1200, 120], 240: [468, 709, 600, 120] });
    // 六格的擺設
    const six = (key: string, names: readonly string[]) => cut(key, Object.fromEntries(names.map((n, i) => [n, [(i % 3) * 512, Math.floor(i / 3) * 512, 512, 512]])));
    for (const key of ['forest_props', 'forest_void_props']) six(key, PROPS);
    six('mine_props', MINE_PROPS);
    six('mine_hazards', ['crystal_0', 'crystal_1', 'crystal_2', 'vent_rest', 'vent_warn', 'vent_blow']);
    loaded = true;
    // smoke 與 e2e 靠這個旗標知道背後的也載完了
    document.body.dataset.files = 'ready';
    void downloadMusic();
    if (waiting) return this.startle(() => {
      waiting!();
      this.scene.stop();
    });
    this.scene.stop();
    // 開發模式可以用網址直接到大地圖（?stage=map），或直接進某一關的某一張、不記進度；其他一律先到標題。加 talk=1 就播初遇的台詞
    const stage = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('stage') : null;
    if (stage === null) return;
    loading.remove();
    if (stage !== 'map') {
      this.registry.set(PRACTICE_KEY, true);
      this.scene.start('Stage', entryFromQuery(window.location.search));
    } else this.scene.start('WorldMap');
  }
}
