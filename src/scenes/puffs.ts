import type Phaser from 'phaser';
import type { Theme } from '../data/maps';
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

/** 揚塵幾個 tick 散完 */
export const DUST_TICKS = 60;
/** 揚塵的一團塵或一顆碎石：在第 t 個 tick 的樣子，還沒出現或已經散掉是 null。位置相對打到的地面正中間 */
type Speck = (t: number) => { look: number | 'stone'; x: number; y: number; scale: number; alpha: number; rotation: number } | null;

/** 一次重擊的揚塵；width＝打到地面的寬度，越寬就越多、越大、噴得越遠 */
export function makeDust(width: number): Speck[] {
  const next = dice(7);
  const k = Math.sqrt(width / 440);
  const cloud = (x: number, y: number, dx: number, dy: number, from: number, to: number, at: number, life: number, spin: number, dense: number): Speck => {
    const look = Math.floor(next() * PUFF.looks);
    return (t) => {
      const u = (t - at) / life;
      if (u <= 0 || u >= 1) return null;
      // 剛噴出來最快，馬上慢下來
      const out = 1 - (1 - u) ** 3;
      return { look, x: x + dx * out, y: y + dy * out, scale: ((from + (to - from) * out) * 1.6) / PUFF.size, alpha: 0.78 * dense * Math.min(1, u * 8) * (1 - u) ** 1.2, rotation: spin * out };
    };
  };
  const specks: Speck[] = [];
  // 貼著地面往兩側滾的塵浪
  const side = Math.round(7 * k);
  for (const dir of [-1, 1])
    for (let i = 0; i < side; i++) {
      const u = i / (side - 1);
      specks.push(cloud(dir * width * (0.2 + 0.3 * u), -8 - next() * 14, dir * width * (0.1 + 0.32 * u) * (0.8 + next() * 0.4), -(12 + (1 - u) * 46 * next()) * k, (34 + next() * 20) * k, (92 + next() * 46) * k * (1 - 0.3 * u), next() * 3, 30 + next() * 20, dir * (0.3 + next() * 0.5), 1));
    }
  // 中間往上揚的塵：比較慢、比較淡
  for (let i = 0; i < Math.round(6 * k); i++)
    specks.push(cloud((next() - 0.5) * width * 0.8, -6, (next() - 0.5) * 60 * k, -(50 + next() * 80) * k, 30 * k, (80 + next() * 50) * k, 1 + next() * 5, 36 + next() * 18, next() - 0.5, 0.65));
  // 碎石：拋物線，落地就不見
  for (let i = 0; i < Math.round(9 * k); i++) {
    const dir = next() < 0.5 ? -1 : 1;
    const [x, vx, vy, r, turn] = [dir * next() * width * 0.45, dir * (1.5 + next() * 6) * k, -(5 + next() * 8) * k, (3 + next() * 5) * k, next() * 6];
    specks.push((t) => {
      const y = vy * t + 0.35 * t * t;
      return y > 0 || t >= DUST_TICKS ? null : { look: 'stone', x: x + vx * t, y: y - 4, scale: r / 16, alpha: 1, rotation: turn + t * 0.2 };
    });
  }
  return specks;
}
export const dustAt = (dust: Speck[], t: number) => dust.map((speck) => speck(t));

const canvas = (size: number) => {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  return { c, g: c.getContext('2d')! };
};
/** 固定的亂數：每次載入畫出來都一樣 */
const noise = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
/** 一串固定的亂數 */
const dice = (seed: number) => () => noise(seed++);
/** 白色的柔邊圓：中心與半徑一半處的不透明度，邊緣是 0 */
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

/** 塵團的圖：邊長、有幾種 */
const PUFF = { size: 256, looks: 3 };
/** 幾個柔邊圓疊成一朵雲 */
function puff(look: number) {
  const { c, g } = canvas(PUFF.size);
  const next = dice(look * 100);
  softDot(g, 128, 132, 84, [0.53, 0.27]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + next() * 0.5;
    const d = 44 + next() * 14;
    softDot(g, 128 + Math.cos(a) * d, 132 + Math.sin(a) * d * 0.8, 46 + next() * 24, [0.53, 0.27]);
  }
  return c;
}
/** 碎石的圖：半徑 16 的五角形 */
function stone() {
  const { c, g } = canvas(32);
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 5; i++) g.lineTo(16 + 16 * Math.cos(i * 1.257), 16 + 13 * Math.sin(i * 1.257));
  g.fill();
  return c;
}

/** 開遊戲時畫一次，整個遊戲共用 */
export function paintPuffs(textures: Phaser.Textures.TextureManager) {
  for (let i = 0; i < MIST.looks; i++) textures.addCanvas(`mist_${i}`, mist(i));
  for (let i = 0; i < PUFF.looks; i++) textures.addCanvas(`puff_${i}`, puff(i));
  textures.addCanvas('puff_stone', stone());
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

/** 塵與碎石的顏色照地面：礦山灰褐，其他是紅土 */
const DUST_COLORS = { mine: { puff: 0xb5a294, stone: 0x5a4c45 }, earth: { puff: 0xdcae94, stone: 0x6e3b31 } };
/** 在 (x, y) 揚起一次塵，畫在 behind 後面。回傳的 show 照第幾個 tick 擺 */
export function drawDust(scene: Phaser.Scene, { x, y, width }: { x: number; y: number; width: number }, ground: Theme['ground'], behind: Phaser.GameObjects.GameObject) {
  const colors = DUST_COLORS[ground === 'mine' ? 'mine' : 'earth'];
  const specks = makeDust(width);
  const images = specks.map(() => scene.add.image(0, 0, 'puff_0').setVisible(false));
  const view = scene.add.container(x, y, images);
  scene.children.moveBelow(view, behind);
  const show = (t: number) =>
    dustAt(specks, t).forEach((p, i) => {
      images[i].setVisible(p !== null);
      if (p) images[i].setTexture(`puff_${p.look}`).setTint(p.look === 'stone' ? colors.stone : colors.puff).setPosition(p.x, p.y).setScale(p.scale).setAlpha(p.alpha).setRotation(p.rotation);
    });
  return { view, show };
}
