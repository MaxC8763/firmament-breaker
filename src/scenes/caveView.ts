import Phaser from 'phaser';
import { ventPhase } from '../combat/hazards';
import type { Box } from '../combat/hitbox';
import type { Rail } from '../combat/mover';
import { PLATFORM_THICKNESS, type MapData } from '../data/maps';
import type { Vent } from '../data/mine';
import { VENT } from '../data/tuning';

/** 洞穴的配色：後面的岩壁、岩石、踩得到的岩面、天花板的邊、木板 */
const COLOR = { back: 0x5a534a, backDark: 0x4b453e, rock: 0x3a3430, floor: 0x8d8272, edge: 0x26211e, wood: 0xb07a42, woodDark: 0x6e4826, crystal: 0xb04be0, shine: 0xf0c8ff, crack: 0x14100e, rail: 0x9aa3ad, smoke: 0xa8d84a, smokeDark: 0x5f8a2a };

/** 晶刺長在哪一面：靠著岩石的那一邊；先看地板，再看天花板與牆 */
export function crystalSide({ left, top, right, bottom }: Box, solids: Box[]): 'floor' | 'ceiling' | 'left' | 'right' {
  const rock = (x: number, y: number) => solids.some((s) => s.left < x && x < s.right && s.top < y && y < s.bottom);
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  if (rock(cx, bottom + 5)) return 'floor';
  if (rock(cx, top - 5)) return 'ceiling';
  return rock(left - 5, cy) ? 'left' : 'right';
}

/** 一排尖刺，填滿整個範圍 */
function drawCrystals(g: Phaser.GameObjects.Graphics, box: Box, solids: Box[]) {
  const side = crystalSide(box, solids);
  const across = side === 'floor' || side === 'ceiling';
  const [from, to] = across ? [box.left, box.right] : [box.top, box.bottom];
  const n = Math.round((to - from) / 30);
  const w = (to - from) / n;
  const [base, tip] = { floor: [box.bottom, box.top], ceiling: [box.top, box.bottom], left: [box.left, box.right], right: [box.right, box.left] }[side];
  for (let i = 0; i < n; i++) {
    const a = from + i * w;
    // 高矮交錯
    const t = base + (tip - base) * (i % 2 ? 0.75 : 1);
    const spike = (l: number, m: number, r: number, color: number) => {
      g.fillStyle(color);
      if (across) g.fillTriangle(l, base, m, t, r, base);
      else g.fillTriangle(base, l, t, m, base, r);
    };
    spike(a, a + w / 2, a + w, COLOR.crystal);
    spike(a + w * 0.15, a + w / 2, a + w * 0.45, COLOR.shine);
  }
}

/** 移動平台與背後的導軌；回傳平台的圖，跟著軌道擺 */
export function drawRails(scene: Phaser.Scene, rails: Rail[]) {
  const g = scene.add.graphics();
  return rails.map(({ data: { w, path }, ledge }) => {
    const mid = path.map(([x, y]) => new Phaser.Math.Vector2(x + w / 2, y + PLATFORM_THICKNESS / 2));
    g.lineStyle(16, COLOR.crack).strokePoints(mid).lineStyle(6, COLOR.rail).strokePoints(mid);
    for (const p of mid) g.fillStyle(COLOR.crack).fillCircle(p.x, p.y, 16).fillStyle(COLOR.rail).fillCircle(p.x, p.y, 9);
    const view = scene.add.graphics({ x: ledge.x, y: ledge.top });
    view.fillStyle(COLOR.wood).fillRect(0, 0, w, PLATFORM_THICKNESS);
    view.fillStyle(COLOR.rail).fillRect(0, 0, w, 7).fillRect(0, 0, 14, PLATFORM_THICKNESS).fillRect(w - 14, 0, 14, PLATFORM_THICKNESS);
    view.fillStyle(COLOR.crack).fillCircle(w / 2, PLATFORM_THICKNESS / 2 + 3, 9);
    return view;
  });
}

/** 礦坑的門：坑木框嵌著木板門，(x, y)＝門的下緣中央。關著亮紅燈，開了是黑黑的坑道、亮綠燈 */
export function drawMineDoor(g: Phaser.GameObjects.Graphics, { x, y }: { x: number; y: number }, open: boolean) {
  const shape = (color: number, ...points: [number, number][]) => {
    const at = points.map(([dx, dy]) => new Phaser.Math.Vector2(x + dx, y + dy));
    g.fillStyle(color).fillPoints(at, true).lineStyle(5, COLOR.crack).strokePoints(at, true, true);
  };
  g.clear();
  shape(COLOR.crack, [-52, 0], [-40, -218], [40, -218], [52, 0]);
  if (!open) {
    for (let i = 0; i < 4; i++) shape(i % 2 ? COLOR.wood : 0x94643a, [-50 + i * 25, 0], [-40 + i * 20, -218], [-20 + i * 20, -218], [-25 + i * 25, 0]);
    for (const h of [40, 110, 178]) shape(COLOR.rail, [-49, -h], [-48, -h - 14], [48, -h - 14], [49, -h]);
  }
  for (const s of [-1, 1]) shape(COLOR.woodDark, [s * 86, 0], [s * 66, -222], [s * 40, -222], [s * 52, 0]);
  shape(COLOR.woodDark, [-96, -218], [-96, -252], [96, -252], [96, -218]);
  const light = open ? 0x5ce06a : 0xff4b3e;
  // 掛在橫樑上面：站在門前也擋不住
  g.fillStyle(light, 0.3).fillCircle(x, y - 275, 40).fillStyle(light).fillCircle(x, y - 275, 18).lineStyle(5, COLOR.crack).strokeCircle(x, y - 275, 18);
}

/** 毒煙一團一團往外飄：幾團 */
const PUFFS = 12;

/** 噴口與毒煙：t＝機關走到第幾個 tick，每次整個重畫 */
export function drawVents(g: Phaser.GameObjects.Graphics, vents: Vent[], t: number) {
  g.clear();
  vents.forEach(({ x, y, dir }, i) => {
    const { phase, progress } = ventPhase(t, i);
    // out＝離岩面多遠、side＝離中線多遠
    const at = (out: number, side: number): [number, number] => (dir === 'up' ? [x + side, y - out] : [x + (dir === 'left' ? -out : out), y + side]);
    const [cw, ch] = dir === 'up' ? [30, 18] : [18, 30];
    g.fillStyle(COLOR.crack);
    for (const s of [-44, -14, 16, 46]) g.fillEllipse(...at(-4, s), cw, ch);
    if (phase === 'warn')
      for (let k = 0; k < 5; k++) {
        const u = (progress * 3 + k / 5) % 1;
        g.fillStyle(COLOR.smoke, 0.9 * (1 - u)).fillCircle(...at(u * 50, (k - 2) * 26), 6 + 10 * u);
      }
    if (phase !== 'blow') return;
    // 頭尾淡入淡出；傷人的範圍從頭到尾一樣大
    const alpha = Math.min(1, progress * 12, (1 - progress) * 12);
    for (let k = 0; k < PUFFS; k++) {
      const u = (t / 40 + k / PUFFS) % 1;
      const r = 34 + 38 * u;
      const [cx, cy] = at(10 + u * (VENT.length - 60), Math.sin(k * 2.4 + t / 9) * (VENT.width / 2 - r));
      g.fillStyle(k % 2 ? COLOR.smoke : COLOR.smokeDark, alpha * (0.75 - 0.35 * u)).fillCircle(cx, cy, r);
    }
  });
}

/** 礦山的背景、岩石與單向平台：畫在所有角色後面 */
export function drawCave(scene: Phaser.Scene, map: MapData, solids: Box[]) {
  const { width, height } = scene.scale;
  const mapWidth = map.width!;
  const mapHeight = map.cave!.height;
  scene.add.rectangle(0, 0, width, height, COLOR.back).setOrigin(0).setScrollFactor(0);
  // 遠處的岩壁：捲動慢一半，看得出自己在移動
  const far = scene.add.graphics().setScrollFactor(0.5).fillStyle(COLOR.backDark);
  for (let y = 0; y < mapHeight / 2 + height; y += 320)
    for (let x = (y / 320) % 2 ? -180 : 0; x < mapWidth / 2 + width; x += 360) far.fillTriangle(x, y + 300, x + 150, y + 40, x + 300, y + 300);

  const g = scene.add.graphics();
  g.fillStyle(COLOR.rock);
  for (const s of solids) g.fillRect(s.left, s.top, s.right - s.left, s.bottom - s.top);
  // 露在外面的邊：上緣是踩得到的亮面，其他是暗邊。被別塊岩石蓋住的那一段不畫
  for (const s of solids) {
    const free = (from: number, to: number, covers: (o: Box) => boolean, span: (o: Box) => [number, number]) => {
      let parts: [number, number][] = [[from, to]];
      for (const o of solids) {
        if (!covers(o)) continue;
        const [a, b] = span(o);
        parts = parts.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q] as [number, number]] : ([[p, a], [b, q]] as [number, number][]).filter(([m, n]) => n > m)));
      }
      return parts;
    };
    const lr = (o: Box): [number, number] => [o.left, o.right];
    const tb = (o: Box): [number, number] => [o.top, o.bottom];
    g.fillStyle(COLOR.edge);
    for (const [a, b] of free(s.left, s.right, (o) => o.top === s.bottom, lr)) g.fillRect(a, s.bottom - 10, b - a, 10);
    for (const [a, b] of free(s.top, s.bottom, (o) => o.right === s.left, tb)) g.fillRect(s.left, a, 8, b - a);
    for (const [a, b] of free(s.top, s.bottom, (o) => o.left === s.right, tb)) g.fillRect(s.right - 8, a, 8, b - a);
    g.fillStyle(COLOR.floor);
    for (const [a, b] of free(s.left, s.right, (o) => o.bottom === s.top, lr)) g.fillRect(a, s.top, b - a, 14);
  }
  for (const [x1, y1, x2, y2] of map.cave!.crystals) drawCrystals(g, { left: x1, top: y1, right: x2, bottom: y2 }, solids);
  for (const p of map.platforms) {
    g.fillStyle(COLOR.woodDark).fillRect(p.x, p.top, p.w, PLATFORM_THICKNESS);
    g.fillStyle(COLOR.wood).fillRect(p.x, p.top, p.w, 14);
  }
}
