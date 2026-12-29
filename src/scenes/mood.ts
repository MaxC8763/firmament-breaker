import type Phaser from 'phaser';
import type { MapData } from '../data/maps';
import { GROUND_Y, MOODS, PROP_GLOWS, type Mood } from '../data/tuning';

// 每一區的光、霧與腳下的陰影：柔邊的圖在載入時用程式畫好，疊在背景的圖層之間，遊戲中只移動、調透明度。
// 全部比門、道具、敵人、主角先加進場景，所以都畫在它們後面，不會蓋住敵人的預備動作

/** 相加、相乘的混合模式（Phaser.BlendModes 的值；這裡只引用型別，才能在 Vitest 裡跑） */
const [ADD, MULTIPLY] = [1, 2];
/** 這裡加的東西都叫這個名字，測試靠它找 */
export const MOOD_NAME = 'mood';
export const moodOf = (map: MapData): Mood => (map.theme.mood ? MOODS[map.theme.mood] : {});

/** 同時有幾顆光點；超出畫面多遠才從另一邊補進來（光點的半徑之內，看不到它換位置） */
export const MOTES = 48;
const MARGIN = 40;
/** 固定的亂數：第 i 顆的第 k 個數，0～1 */
const pick = (i: number, k: number) => {
  const v = Math.sin((i + 1) * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** 把 p 繞進 [from − MARGIN, from + size + MARGIN) */
const wrap = (p: number, from: number, size: number) => {
  const all = size + MARGIN * 2;
  const u = (p - from + MARGIN) % all;
  return from - MARGIN + (u < 0 ? u + all : u);
};
/** 第 i 顆光點在第 t 格（1/60 秒）的位置與濃淡：在世界裡慢慢往上飄，不跟著鏡頭走 */
export function moteAt(i: number, t: number, view: { left: number; top: number; width: number; height: number }) {
  const drift = (k: number) => pick(i, k) - 0.5;
  return {
    x: wrap(pick(i, 0) * 9973 + drift(1) * 0.6 * t + 12 * Math.sin(t / 90 + i), view.left, view.width),
    y: wrap(pick(i, 2) * 9973 - (0.1 + pick(i, 3) * 0.35) * t, view.top, view.height),
    alpha: 0.5 + 0.5 * Math.sin(t / (40 + pick(i, 4) * 50) + i * 2.4),
    size: 8 + pick(i, 5) * 20,
  };
}

/** 離地多高就看不到陰影 */
const SHADOW_REACH = 200;
/** 離地 height px 時陰影多濃、多大（站著是 1）；負的是已經掉到剛才站的地方底下 */
export function shadowAt(height: number) {
  const u = Math.min(1, Math.abs(height) / SHADOW_REACH);
  return { alpha: 1 - u, scale: 1 - 0.35 * u };
}

function paint(textures: Phaser.Textures.TextureManager, key: string, width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = Object.assign(document.createElement('canvas'), { width, height });
  draw(c.getContext('2d')!);
  textures.addCanvas(key, c);
}
/** 白色漸層：u 從 0 到 1 時的不透明度照 curve */
function fade(grad: CanvasGradient, curve: (u: number) => number) {
  for (let i = 0; i <= 10; i++) grad.addColorStop(i / 10, `rgba(255, 255, 255, ${curve(i / 10)})`);
  return grad;
}
/** 開遊戲時畫一次，整個遊戲共用 */
export function paintMood(textures: Phaser.Textures.TextureManager) {
  // 柔邊的圓：光暈、光點都用它
  paint(textures, 'mood_glow', 256, 256, (g) => {
    g.fillStyle = fade(g.createRadialGradient(128, 128, 0, 128, 128, 128), (u) => (1 - u) ** 2);
    g.fillRect(0, 0, 256, 256);
  });
  // 腳下的陰影：中間實、邊緣柔
  paint(textures, 'mood_shadow', 128, 128, (g) => {
    g.fillStyle = fade(g.createRadialGradient(64, 64, 0, 64, 64, 64), (u) => 1 - u ** 2);
    g.fillRect(0, 0, 128, 128);
  });
  // 往下越來越濃的霧
  paint(textures, 'mood_fog', 8, 256, (g) => {
    g.fillStyle = fade(g.createLinearGradient(0, 0, 0, 256), (u) => u ** 1.6);
    g.fillRect(0, 0, 8, 256);
  });
  // 暗角：中間透明、四周變濃
  paint(textures, 'mood_edge', 480, 270, (g) => {
    g.scale(240, 135);
    g.fillStyle = fade(g.createRadialGradient(1, 1, 0.55, 1, 1, 1.45), (u) => u);
    g.fillRect(0, 0, 2, 2);
  });
  // 上窄下寬的光束，兩側柔邊：一條一條疊出來，不用 canvas 的 filter（Safari 沒有）
  paint(textures, 'mood_shaft', 256, 512, (g) => {
    for (let i = 0; i < 24; i++) {
      const w = (i + 1) / 24;
      g.fillStyle = fade(g.createLinearGradient(0, 0, 0, 512), (u) => 0.055 * (1 - u));
      g.beginPath();
      g.moveTo(128 - 50 * w, 0);
      g.lineTo(128 + 50 * w, 0);
      g.lineTo(128 + 124 * w, 512);
      g.lineTo(128 - 124 * w, 512);
      g.fill();
    }
  });
  paint(textures, 'mood_flat', 4, 4, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 4, 4);
  });
}

const add = (scene: Phaser.Scene, key: string, x = 0, y = 0) => scene.add.image(x, y, key).setName(MOOD_NAME);
/** 蓋滿畫面、不跟鏡頭捲動；比畫面大一圈，震動時不會露出邊 */
function cover(scene: Phaser.Scene, map: MapData, key: string) {
  const { width, height } = scene.scale;
  const zoom = map.camera?.zoom ?? 1;
  return add(scene, key, width / 2, height / 2)
    .setScrollFactor(0)
    .setDisplaySize(width / zoom + 60, height / zoom + 60);
}

/** 一層霧，蓋住已經畫好的圖層：畫完遠景叫一次、畫完中景再叫一次，越遠的疊越多層 */
export function drawFog(scene: Phaser.Scene, map: MapData, after: 'far' | 'mid') {
  const { fog } = moodOf(map);
  if (fog) cover(scene, map, 'mood_fog').setTint(fog.color).setAlpha(fog[after]);
}

/** 光束：[離這一組左緣多遠, 寬, 濃淡]，每 SHAFT_EVERY px 重複一組 */
const SHAFTS = [[350, 420, 1], [900, 300, 0.8], [1500, 520, 0.9]];
const SHAFT_EVERY = 1900;
/** 從樹梢斜射下來的光束，跟著中景捲動；top＝看得到的最上緣 */
export function drawShafts(scene: Phaser.Scene, map: MapData, { left, top, width }: { left: number; top: number; width: number }) {
  const { shafts } = moodOf(map);
  if (!shafts) return;
  const from = top - 80;
  for (let group = left; group < left + width; group += SHAFT_EVERY)
    for (const [x, w, k] of SHAFTS)
      add(scene, 'mood_shaft', group + x, from)
        .setOrigin(0.5, 0)
        .setScrollFactor(0.75, 1)
        .setDisplaySize(w, (GROUND_Y - from) * 1.17)
        .setAngle(14)
        .setTint(shafts.color)
        .setAlpha(shafts.alpha * k)
        .setBlendMode(ADD);
}

/** 站在地上的東西：腳底的位置、陰影多寬、離地多高、多濃（倒下淡出時跟著淡） */
export interface Standing {
  x: number;
  ground: number;
  width: number;
  height: number;
  alpha: number;
}

/**
 * 背景畫完、門與角色加進場景之前呼叫：調色、暗角、燈的光暈、主角背後的柔光、光點、腳下的陰影。
 * 回傳的函式每幀叫一次：delta＝過了幾毫秒，hero＝主角的腳底，standing＝有哪些東西站著
 */
export function drawMood(scene: Phaser.Scene, map: MapData): (delta: number, hero: { x: number; y: number }, standing: () => Standing[]) => void {
  const mood = moodOf(map);
  if (mood.grade !== undefined) cover(scene, map, 'mood_flat').setTint(mood.grade).setBlendMode(MULTIPLY);
  if (mood.edge) cover(scene, map, 'mood_edge').setTint(mood.edge.color).setAlpha(mood.edge.alpha);
  for (const [kind, x, y] of map.cave?.props ?? []) {
    const glow = PROP_GLOWS[kind];
    if (glow) add(scene, 'mood_glow', x + glow.x, y - glow.up).setDisplaySize(glow.r * 2, glow.r * 2).setTint(glow.color).setAlpha(glow.alpha).setBlendMode(ADD);
  }
  const { halo, motes, shadow } = mood;
  const light = halo && add(scene, 'mood_glow').setDisplaySize(halo.r * 2, halo.r * 2).setTint(halo.color).setAlpha(halo.alpha).setBlendMode(ADD);
  const specks = motes ? Array.from({ length: MOTES }, (_, i) => add(scene, 'mood_glow').setTint(motes.colors[i % motes.colors.length]).setBlendMode(ADD)) : [];
  const shadows = scene.add.container(0, 0).setName(MOOD_NAME);
  let t = 0;
  return (delta, hero, standing) => {
    // 分頁切回來時的一大段時間不補
    t += Math.min(delta, 100) * 0.06;
    light?.setPosition(hero.x, hero.y - halo!.up);
    if (motes) {
      const { x: left, y: top, width, height } = scene.cameras.main.worldView;
      specks.forEach((s, i) => {
        const m = moteAt(i, t, { left, top, width, height });
        s.setPosition(m.x, m.y).setDisplaySize(m.size, m.size).setAlpha(m.alpha * motes.alpha);
      });
    }
    if (shadow === undefined) return;
    const now = standing();
    while (shadows.length < now.length) shadows.add(scene.add.image(0, 0, 'mood_shadow').setTint(0x0a0a20));
    (shadows.list as Phaser.GameObjects.Image[]).forEach((image, i) => {
      const s = now[i];
      const seen = s && shadowAt(s.height);
      image.setVisible(!!seen && seen.alpha > 0);
      if (seen) image.setPosition(s.x, s.ground).setDisplaySize(s.width * seen.scale, 30 * seen.scale).setAlpha(shadow * seen.alpha * s.alpha);
    });
  };
}
