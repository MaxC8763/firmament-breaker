import Phaser from 'phaser';
import { ventPhase } from '../combat/hazards';
import type { Box } from '../combat/hitbox';
import type { Rail } from '../combat/mover';
import { PLATFORM_THICKNESS, type MapData } from '../data/maps';
import type { Vent } from '../data/mine';

/** 圖在遊戲裡的縮放：晶刺縮到和傷人的範圍差不多高，毒煙縮到傷人的長度 */
const SCALE = { rock: 0.5, wall: 0.35, fill: 0.7, platform: 0.4, crystal: 0.27, vent: 0.5, smoke: 0.34, prop: 0.45 };
/** 岩石的邊（mine_rock_edge 的格）：表面在圖裡的高度。天花板下緣有尖角，取高低的中間 */
const EDGE = { floor: { height: 200 }, ceiling: { height: 236, surface: 180 } };
/** 擺設、晶刺、噴口（每格 512×512）的底部，與毒煙（每格 384×1024）的底部 */
const [BASE, SMOKE_BASE] = [460 / 512, 980 / 1024];

/** 晶刺長在哪一面：橫的看地板與天花板，直的看左右的牆 */
export function crystalSide({ left, top, right, bottom }: Box, solids: Box[]): 'floor' | 'ceiling' | 'left' | 'right' {
  const rock = (x: number, y: number) => solids.some((s) => s.left < x && x < s.right && s.top < y && y < s.bottom);
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  if (right - left >= bottom - top) return rock(cx, bottom + 5) ? 'floor' : 'ceiling';
  return rock(left - 5, cy) ? 'left' : 'right';
}

/** 一排晶刺，填滿整個範圍；底座往岩石裡埋一點，接得上高低不平的岩面 */
function drawCrystals(scene: Phaser.Scene, box: Box, solids: Box[]) {
  const side = crystalSide(box, solids);
  const across = side === 'floor' || side === 'ceiling';
  const [from, to] = across ? [box.left, box.right] : [box.top, box.bottom];
  // 每叢疊一點：中間不留空，看起來才不像能站
  const n = Math.round((to - from) / (400 * SCALE.crystal * 0.75));
  const bury = side === 'floor' ? 0 : 10;
  const [base, angle] = { floor: [box.bottom, 0], ceiling: [box.top - bury, 180], left: [box.left - bury, 90], right: [box.right + bury, -90] }[side];
  for (let i = 0; i < n; i++) {
    const at = from + ((i + 0.5) * (to - from)) / n;
    scene.add.image(across ? at : base, across ? base : at, 'mine_hazards', `crystal_${i % 3}`).setOrigin(0.5, BASE).setScale(SCALE.crystal).setAngle(angle);
  }
}

/** 移動平台與背後的導軌；回傳平台的圖，跟著軌道擺 */
export function drawRails(scene: Phaser.Scene, rails: Rail[]) {
  const scale = SCALE.platform;
  return rails.map(({ data: { w, path }, ledge }) => {
    const mid = path.map(([x, y]) => new Phaser.Math.Vector2(x + w / 2, y + PLATFORM_THICKNESS / 2));
    // 轉角與端點的圖從格子邊接進來，直的那一段讓出半格
    const half = 256 * scale;
    for (let i = 1; i < mid.length; i++) {
      const [a, b] = [mid[i - 1], mid[i]];
      const length = a.distance(b) - half * 2;
      scene.add.tileSprite((a.x + b.x) / 2, (a.y + b.y) / 2, length, 48 * scale, 'mine_mover', 'rail').setTileScale(scale).setRotation(Phaser.Math.Angle.BetweenPoints(a, b));
    }
    mid.forEach((p, i) => {
      const sides = [mid[i - 1], mid[i + 1]].filter((q) => q).map((q) => q.clone().subtract(p).normalize());
      const toward = sides.reduce((s, q) => s.add(q), new Phaser.Math.Vector2()).angle();
      // 端點的圖從左邊接進來；轉角的圖接左邊與下面，也就是朝左下
      const [frame, facing] = sides.length === 1 ? ['end', Math.PI] : ['corner', (Math.PI * 3) / 4];
      scene.add.image(p.x, p.y, 'mine_mover', frame).setScale(scale).setRotation(toward - facing);
    });
    return scene.add.image(ledge.x, ledge.top, 'mine_mover', 'board').setOrigin(0).setScale(scale);
  });
}

/** 噴口與毒煙，畫在角色前面：人在煙裡看得出來。回傳的函式照機關走到第幾個 tick 換圖 */
export function drawVents(scene: Phaser.Scene, vents: Vent[]): (t: number) => void {
  const views = vents.map(({ x, y, dir }) => {
    // 三股並排，蓋滿傷人的寬度
    const smoke = [-1, 1, 0].map((s) => scene.add.image(s * 28, 0, 'mine_smoke', 'smoke_0').setOrigin(0.5, SMOKE_BASE).setScale(SCALE.smoke).setFlipX(s < 0));
    const crack = scene.add.image(0, 0, 'mine_hazards', 'vent_rest').setOrigin(0.5, BASE).setScale(SCALE.vent);
    scene.add.container(x, y, [...smoke, crack]).setAngle({ up: 0, right: 90, left: -90 }[dir]).setDepth(5);
    return { smoke, crack };
  });
  return (t) =>
    views.forEach(({ smoke, crack }, i) => {
      const { phase, progress } = ventPhase(t, i);
      crack.setFrame(`vent_${phase}`);
      smoke.forEach((s, k) => {
        s.setVisible(phase === 'blow');
        if (phase === 'blow') s.setFrame(`smoke_${progress < 0.05 ? 0 : progress > 0.93 ? 3 : 1 + ((Math.floor(t / 8) + k) % 2)}`);
      });
    });
}

/** 巢穴的天花板垂下來的蛛絲：一條一條長短不一，最長的到離地 up 的高度，相鄰的之間再牽一條弧線 */
function drawSilk(scene: Phaser.Scene, width: number, up: number, solids: Box[]) {
  const [top, floor] = [Math.max(...solids.filter((s) => s.top < 0).map((s) => s.bottom)), Math.min(...solids.filter((s) => s.top > up).map((s) => s.top))];
  const g = scene.add.graphics();
  const at = (i: number) => ({ x: 40 + i * 72 + 26 * Math.sin(i * 5.3), y: top + (floor - up - top) * (0.35 + 0.65 * Math.abs(Math.sin(i * 2.7))) });
  for (let i = 0; at(i).x < width - 30; i++) {
    const [a, b] = [at(i), at(i + 1)];
    g.lineStyle(i % 3 === 0 ? 5 : 2.5, 0xcfd6e2, i % 3 === 0 ? 0.55 : 0.35).lineBetween(a.x, top, a.x + 10, a.y);
    const y = top + (Math.min(a.y, b.y) - top) * 0.6;
    new Phaser.Curves.QuadraticBezier(new Phaser.Math.Vector2(a.x + 5, y), new Phaser.Math.Vector2((a.x + b.x) / 2, y + 70), new Phaser.Math.Vector2(b.x + 5, y)).draw(g, 12);
  }
}

/** 蜘蛛要掉下來的地方：地上的影子，與上面飄下來的絲 */
export function dropShadow(scene: Phaser.Scene, x: number, y: number) {
  const silk = [-34, 8, 40].map((dx, i) => scene.add.rectangle(dx, -260 - i * 70, 4, 46, 0xe8ecf4));
  return scene.add.container(x, y, [scene.add.ellipse(0, 0, 210, 30, 0x14061f), ...silk]).setAlpha(0);
}
/** u＝離掉下來還有多近（0～1） */
export function showDrop(view: Phaser.GameObjects.Container, u: number) {
  view.setAlpha(0.3 + 0.55 * u);
  const [shadow, ...silk] = view.list as Phaser.GameObjects.Shape[];
  shadow.setScale(0.5 + 0.5 * u);
  silk.forEach((s, i) => s.setY((-260 - i * 70) * (1 - u)).setAlpha(1 - u * 0.6));
}

/** from～to 裡沒有被 covers 蓋住的幾段 */
const uncovered = (from: number, to: number, covers: [number, number][]) =>
  covers.reduce(
    (parts, [a, b]) => parts.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q] as [number, number]] : ([[p, a], [b, q]] as [number, number][]).filter(([m, n]) => n > m))),
    [[from, to]] as [number, number][],
  );

/** 從 r 挖掉 hole，剩下的幾塊 */
function without(r: Box, hole: Box): Box[] {
  const [left, right, top, bottom] = [Math.max(r.left, hole.left), Math.min(r.right, hole.right), Math.max(r.top, hole.top), Math.min(r.bottom, hole.bottom)];
  if (left >= right || top >= bottom) return [r];
  return [
    { ...r, bottom: top },
    { ...r, top: bottom },
    { left: r.left, right: left, top, bottom },
    { left: right, right: r.right, top, bottom },
  ].filter((b) => b.right > b.left && b.bottom > b.top);
}

/** 岩石：裡面鋪暗色的岩塊，露在外面的邊貼上岩面。下緣與牆的岩面高低不平，那一條不鋪裡面的圖，才看得到後面 */
function drawRock(scene: Phaser.Scene, solids: Box[]) {
  const { ceiling, floor } = EDGE;
  const strips: { frame: 'floor' | 'ceiling'; x: number; y: number; length: number; at: number; scale: number; angle: number }[] = [];
  let fills = solids;
  for (const s of solids) {
    const beside = (touch: (o: Box) => boolean, span: (o: Box) => [number, number]) => solids.filter(touch).map(span);
    const lr = (o: Box): [number, number] => [o.left, o.right];
    const tb = (o: Box): [number, number] => [o.top, o.bottom];
    const [down, side] = [ceiling.surface * SCALE.rock, ceiling.surface * SCALE.wall];
    for (const [a, b] of uncovered(s.left, s.right, beside((o) => o.top === s.bottom, lr))) {
      strips.push({ frame: 'ceiling', x: a, y: s.bottom - down, length: b - a, at: a, scale: SCALE.rock, angle: 0 });
      fills = fills.flatMap((r) => without(r, { left: a, right: b, top: Math.max(s.top, s.bottom - down), bottom: s.bottom }));
    }
    for (const [a, b] of uncovered(s.top, s.bottom, beside((o) => o.right === s.left, tb))) {
      strips.push({ frame: 'ceiling', x: s.left + side, y: a, length: b - a, at: a, scale: SCALE.wall, angle: 90 });
      fills = fills.flatMap((r) => without(r, { left: s.left, right: Math.min(s.right, s.left + side), top: a, bottom: b }));
    }
    for (const [a, b] of uncovered(s.top, s.bottom, beside((o) => o.left === s.right, tb))) {
      strips.push({ frame: 'ceiling', x: s.right - side, y: b, length: b - a, at: -b, scale: SCALE.wall, angle: -90 });
      fills = fills.flatMap((r) => without(r, { left: Math.max(s.left, s.right - side), right: s.right, top: a, bottom: b }));
    }
  }
  for (const r of fills)
    scene.add.tileSprite(r.left, r.top, r.right - r.left, r.bottom - r.top, 'mine_rock_fill').setOrigin(0).setTileScale(SCALE.fill).setTilePosition(r.left / SCALE.fill, r.top / SCALE.fill);
  for (const { frame, x, y, length, at, scale, angle } of strips)
    scene.add.tileSprite(x, y, length, ceiling.height * scale, 'mine_rock_edge', frame).setOrigin(0).setTileScale(scale).setTilePosition(at / scale, 0).setAngle(angle);
  // 踩得到的表面最後畫：薄的岩台只留上半部，下半部是天花板的岩面
  for (const s of solids) {
    const height = Math.min(floor.height * SCALE.rock, (s.bottom - s.top) / 2);
    for (const [a, b] of uncovered(s.left, s.right, solids.filter((o) => o.bottom === s.top).map((o) => [o.left, o.right])))
      scene.add.tileSprite(a, s.top, b - a, height, 'mine_rock_edge', 'floor').setOrigin(0).setTileScale(SCALE.rock).setTilePosition(a / SCALE.rock, 0);
  }
}

/** 礦山的背景、岩石、單向平台與擺設：畫在所有角色後面 */
export function drawCave(scene: Phaser.Scene, map: MapData, solids: Box[]) {
  const { width, height } = scene.scale;
  const cave = map.cave!;
  // 遠處的岩壁：捲動慢一半，看得出自己在移動
  scene.add.tileSprite(0, 0, map.width! / 2 + width, cave.height / 2 + height, map.theme.far).setOrigin(0).setScrollFactor(0.5);
  // 坑木架從天花板撐到地板；調暗一點，才不會搶過前面的角色
  for (const [x, top, bottom] of cave.beams) scene.add.image(x, bottom, map.theme.mid).setOrigin(0.5, 1).setScale((bottom - top) / 1024).setTint(0x9a9a9a);
  if (cave.silk) drawSilk(scene, map.width!, cave.silk, solids);
  drawRock(scene, solids);
  for (const p of map.platforms) scene.add.image(p.x, p.top, 'mine_platform', `${p.w}`).setOrigin(0).setScale(SCALE.platform);
  for (const [kind, x, y] of cave.props) scene.add.image(x, y, 'mine_props', kind).setOrigin(0.5, BASE).setScale(SCALE.prop);
  for (const [left, top, right, bottom] of cave.crystals) drawCrystals(scene, { left, top, right, bottom }, solids);
}
