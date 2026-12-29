import type Phaser from 'phaser';
import { ENEMIES, ticks } from '../data/tuning';

// 霧與塵這類柔邊的東西：圖在載入時用程式畫好，遊戲中只移動、放大、調透明度，不重畫

const { ring: RING, pressMs, holdMs } = ENEMIES.abyss_spider.roar;
/** 吼聲持續幾個 tick：這段時間裡一圈接一圈放出來，留一點時間給最後一圈散掉 */
const ROAR_TICKS = ticks(pressMs + holdMs) - 17;
/** 晚幾個 tick 才放第一圈：頭壓下來的途中 */
const DELAY = 6;
/** 同時最多看得到幾圈 */
const SLOTS = Math.ceil(RING.life / RING.every);

/** 看得到的一圈：第 slot 張圖，半徑、不透明度、轉幾弧度 */
export interface Ring {
  slot: number;
  radius: number;
  alpha: number;
  rotation: number;
}

/** 張口後第 t 個 tick 看得到的霧圈，先放的在前面 */
export function ringsAt(t: number): Ring[] {
  const rings: Ring[] = [];
  for (let i = 0; i * RING.every < ROAR_TICKS; i++) {
    const u = (t - DELAY - i * RING.every) / RING.life;
    if (u <= 0 || u >= 1) continue;
    rings.push({
      slot: i % SLOTS,
      radius: RING.from + RING.reach * (1 - (1 - u) ** 1.5),
      alpha: RING.alpha * Math.min(1, u * 7) * (1 - u) ** 1.35 * (1 - (0.4 * i * RING.every) / ROAR_TICKS),
      rotation: i * 2.4 + u * 0.25 * (i % 2 ? 1 : -1),
    });
  }
  return rings;
}

const canvas = (size: number) => {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  return { c, g: c.getContext('2d')! };
};
/** 固定的亂數：每次載入畫出來都一樣 */
const noise = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
/** 白色的柔邊圓：中心、半徑一半、邊緣的不透明度 */
function softDot(g: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, number]) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgba(255, 255, 255, ${stops[0]})`);
  grad.addColorStop(0.5, `rgba(255, 255, 255, ${stops[1]})`);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** 霧圈的圖：邊長、圈的半徑、有幾種 */
const MIST = { size: 640, r: 230, looks: 3 };
/** 沿著圓周撒很多柔邊的小霧團，粗細、濃淡不均勻 */
function mist(look: number) {
  const { c, g } = canvas(MIST.size);
  const mid = MIST.size / 2;
  for (let j = 0; j < 260; j++) {
    const seed = look * 1000 + j * 3;
    const a = (j / 260) * Math.PI * 2;
    const thick = 0.65 + 0.35 * Math.sin(a * (2 + look) + look * 2);
    const r = MIST.r + (noise(seed) - 0.5) * 26;
    g.globalAlpha = 0.45 + 0.55 * thick;
    softDot(g, mid + Math.cos(a) * r, mid + Math.sin(a) * r, (15 + 25 * noise(seed + 1)) * (0.7 + 0.5 * thick), [0.28, 0.11]);
  }
  return c;
}

/** 開遊戲時畫一次，整個遊戲共用 */
export function paintPuffs(textures: Phaser.Textures.TextureManager) {
  for (let i = 0; i < MIST.looks; i++) textures.addCanvas(`mist_${i}`, mist(i));
}

/** 咆哮的霧圈，從嘴邊往外擴散，畫在所有角色前面。回傳的函式照張口後第幾個 tick 擺，null＝沒在咆哮 */
export function drawRings(scene: Phaser.Scene): (t: number | null, mouth: { x: number; y: number }) => void {
  const views = Array.from({ length: SLOTS }, (_, i) => scene.add.image(0, 0, `mist_${i % MIST.looks}`).setTint(RING.color).setDepth(6).setVisible(false));
  return (t, mouth) => {
    for (const v of views) v.setVisible(false);
    if (t === null) return;
    for (const { slot, radius, alpha, rotation } of ringsAt(t))
      views[slot].setVisible(true).setPosition(mouth.x, mouth.y).setScale(radius / MIST.r).setAlpha(alpha).setRotation(rotation);
  };
}
