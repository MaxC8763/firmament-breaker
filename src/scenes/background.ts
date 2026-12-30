import type Phaser from 'phaser';
import type { Box } from '../combat/hitbox';
import { DOOR, doorOf, MINE_DOOR, PLATFORM_THICKNESS, widthOf, type MapData } from '../data/maps';
import { GROUND_Y } from '../data/tuning';
import { drawCave } from './caveView';
import { drawFog, drawShafts } from './mood';
import { textStyle } from './shared';

/**
 * 背景與地形的圖放多大：遠景放大到圖裡的地平線落在地面的高度；地面的圖塊放大一些；
 * platformBoard＝平台圖上半部那塊板子的高度（原圖 px），縮到平台的厚度
 */
const BACKDROP = { farScale: 1.45, midScale: 0.7, groundScale: 1.5, platformBoard: 40 };
/** 手繪那一套的大小：地面與平台的圖上方有突出的草，surface＝草皮上緣在圖上的 y；擺設的底部在每格由上往下 460 */
export const PAINTED = { groundScale: 0.7, groundSurface: 300, tuft: 11, platformScale: 0.4, platformSurface: 7, propScale: 0.45, propBase: 460, decorScale: 0.6 };

/**
 * 背景與地形（左右重複的圖）：遠景半速、中景 3/4 速捲動；地面上面一排是地表、下面是土；
 * 單向平台用平台圖上半部的板子，縮到平台的厚度。view＝鏡頭看得到多寬、最上面的 y
 */
export function drawBackground(scene: Phaser.Scene, map: MapData, solids: Box[], view: { width: number; top: number }) {
  if (map.cave) return drawCave(scene, map, solids);
  const mapWidth = widthOf(map);
  const { height } = scene.scale;
  const { width, top: sky } = view;
  const { far, farTint, mid, midTint, ground, painted, props = 'forest_props' } = map.theme;
  // 捲動係數 f 的圖層要涵蓋的寬度：畫面寬，加上鏡頭捲到底時這一層跟著移動的距離
  const span = (f: number) => width + (mapWidth - width) * f;
  // 鏡頭縮小時，捲到最左邊的 scrollX 不是 0：捲動慢的圖層要往左挪，左緣才對得齊
  const left = (f: number) => ((scene.scale.width - width) / 2) * (1 - f);
  const imageHeight = (key: string) => scene.textures.get(key).getSourceImage().height;
  const back = scene.add.tileSprite(left(0.5), sky, span(0.5), GROUND_Y - sky, far).setOrigin(0).setScrollFactor(0.5, 1).setTileScale(painted ? (GROUND_Y - sky) / imageHeight(far) : BACKDROP.farScale);
  if (farTint !== undefined) back.setTint(farTint);
  drawFog(scene, map, 'far');
  const midScale = painted ? (GROUND_Y - sky) / imageHeight(mid) : BACKDROP.midScale;
  const midHeight = imageHeight(mid) * midScale;
  scene.add.tileSprite(left(0.75), GROUND_Y - midHeight, span(0.75), midHeight, mid).setOrigin(0).setScrollFactor(0.75, 1).setTileScale(midScale).setTint(midTint ?? 0xffffff);
  drawFog(scene, map, 'mid');
  drawShafts(scene, map, { left: left(0.75), top: sky, width: span(0.75) });

  if (painted) {
    const { groundScale, groundSurface, tuft, platformScale, platformSurface, propScale, propBase } = PAINTED;
    for (const [art, x] of map.decor ?? []) scene.add.image(x, GROUND_Y, art).setOrigin(0.5, 1).setScale(PAINTED.decorScale);
    for (const p of map.props ?? []) scene.add.image(p.x, GROUND_Y, props, p.kind).setOrigin(0.5, propBase / 512).setScale(propScale);
    const above = tuft * groundScale;
    scene.add
      .tileSprite(0, GROUND_Y - above, mapWidth, height - GROUND_Y + above, `${ground}_ground`)
      .setOrigin(0)
      .setTileScale(groundScale)
      .setTilePosition(0, groundSurface - tuft);
    for (const p of map.platforms) scene.add.image(p.x, p.top - platformSurface * platformScale, `${ground}_platform`, `${p.w}`).setOrigin(0).setScale(platformScale);
    return;
  }

  const top = imageHeight(`ground_top_${ground}`) * BACKDROP.groundScale;
  scene.add.tileSprite(0, GROUND_Y, mapWidth, top, `ground_top_${ground}`).setOrigin(0).setTileScale(BACKDROP.groundScale);
  scene.add.tileSprite(0, GROUND_Y + top, mapWidth, height - GROUND_Y - top, `ground_fill_${ground}`).setOrigin(0).setTileScale(BACKDROP.groundScale);
  for (const p of map.platforms) {
    scene.add.tileSprite(p.x, p.top, p.w, PLATFORM_THICKNESS, `platform_${ground}`).setOrigin(0).setTileScale(PLATFORM_THICKNESS / BACKDROP.platformBoard);
  }
}

/** 門：關著是木門，開著是黑色的門洞，上面顯示「↑」。畫在角色後面，等 show 才知道開著還是關著 */
export function drawDoor(scene: Phaser.Scene, map: MapData) {
  const { x, y } = doorOf(map);
  const size = map.cave ? MINE_DOOR : DOOR;
  const image = scene.add.image(x, y, map.cave ? 'mine_door' : 'common_door', 'closed').setOrigin(0.5, 1).setDisplaySize(size.w, size.h).setVisible(!map.noDoor);
  const hint = scene.add.text(x, y - size.h - (map.cave ? 36 : 56), '↑', textStyle(72, 8)).setOrigin(0.5);
  let timer: Phaser.Time.TimerEvent | undefined;
  const door = {
    image,
    /** 門上面的字：開了是「↑」；礦坑的門關著時按 ↑，寫還剩幾隻敵人 */
    hint,
    /** 上次畫成開著還是關著 */
    open: null as boolean | null,
    show(open: boolean) {
      door.open = open;
      image.setFrame(open ? 'open' : 'closed');
      hint.setText('↑').setVisible(open);
    },
    /** 門還關著：在門上顯示還剩幾隻敵人，過一下就消失 */
    showLeft(left: number) {
      hint.setText(`還剩 ${left} 隻`).setVisible(true);
      timer?.remove();
      timer = scene.time.delayedCall(1500, () => hint.setVisible(door.open === true));
    },
  };
  return door;
}
