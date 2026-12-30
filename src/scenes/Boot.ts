import Phaser from 'phaser';
import { BEAM, beamTexture } from '../combat/beam';
import type { Manifest } from '../data/manifest';
import { PROPS } from '../data/maps';
import { MINE_PROPS } from '../data/mine';
import { entryFromQuery } from '../dev/stageList';
import { versioned } from '../update';
import { paintMood } from './mood';
import { paintPuffs } from './puffs';
import { FIRST_TALK_KEY, PRACTICE_KEY } from './Stage';

// 背景與地形的圖不進 atlas：用 Vite 的 ?url 拿到建置後的網址（已經含正式站的子路徑），鍵是檔名（不含副檔名）
const IMAGES = import.meta.glob<string>(['../../assets/backgrounds/*', '../../assets/terrain/*.png', '../../assets/props/*.png', '../../assets/portraits/*', '../../assets/town/*'], { query: '?url', import: 'default', eager: true });
const SOUNDS = import.meta.glob<string>(['../../assets/sfx/*', '../../assets/music/*'], { query: '?url', import: 'default', eager: true });
// 長條劍氣的圖集頁（npm run art:beam 產生；source/ 底下的原檔不載入）
const BEAM_PAGES = import.meta.glob<string>('../../art/a_beam/*.webp', { query: '?url', import: 'default', eager: true });
/** index.html 裡蓋在畫面上的「載入中」 */
export const loading = document.querySelector('#loading')!;
const fileKey = (path: string) => path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.'));

// 載入美術管線產出的 atlas（主角等一張、怪物一張、異空系一張）與 manifest，替每個有格的資料夾建好動畫
export class Boot extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    this.load.on(Phaser.Loader.Events.PROGRESS, (done: number) => void (loading.textContent = `載入中… ${Math.floor(done * 100)}%`));
    // 正式站在子路徑底下，路徑要從 BASE_URL 開始
    this.load.setPath(import.meta.env.BASE_URL);
    this.load.atlas('art', versioned('atlas.png'), versioned('atlas.json'));
    this.load.atlas('foes', versioned('foes.png'), versioned('foes.json'));
    this.load.atlas('void', versioned('void.png'), versioned('void.json'));
    this.load.json('manifest', versioned('manifest.json'));
    // ?url 的網址已經是完整路徑，不再加前綴
    this.load.setPath('');
    for (const [path, url] of Object.entries(IMAGES)) this.load.image(fileKey(path), url);
    for (const [path, url] of Object.entries(SOUNDS)) this.load.audio(fileKey(path), url);
    BEAM.pages.forEach((p, i) => this.load.image(beamTexture(i), BEAM_PAGES[`../../art/a_beam/${p.file}`]));
  }

  create() {
    // 少了任何一個檔案，後面都會出錯
    if (this.load.totalFailed) return void (loading.textContent = '載入失敗，請重新整理網頁');
    loading.remove();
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
    paintPuffs(this.textures);
    paintMood(this.textures);
    // 開發模式可以用網址直接到大地圖（?stage=map），或直接進某一關的某一張、不記進度；其他一律先到標題。加 talk=1 就播初遇的台詞
    const stage = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('stage') : null;
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('talk')) this.registry.set(FIRST_TALK_KEY, true);
    if (stage !== null && stage !== 'map') {
      this.registry.set(PRACTICE_KEY, true);
      this.scene.start('Stage', entryFromQuery(window.location.search));
    } else this.scene.start(stage === 'map' ? 'WorldMap' : 'Title');
  }
}
