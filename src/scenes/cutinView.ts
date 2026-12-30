import type Phaser from 'phaser';
import { cutinProgress, type HeroLogic } from '../entities/heroLogic';
import { CUTIN_PARTS, CUTIN_SIZE, drawCutin, type CutinLayers } from './cutin';
import { pin } from './hud';

/** A 的 cut-in 畫在這張場景自己的畫布貼圖上；場景結束時拿掉，下一個場景重建一張 */
export const CUTIN_TEXTURE = 'cutin_canvas';

/**
 * A 的 cut-in：貼著畫面底部、等比放大到畫面寬，蓋在 HUD 上面；平常藏起來。每幀呼叫回傳的 update。
 * layers＝還原成原尺寸的 5 層，shown＝上次畫的進度；draws、totalMs、maxMs＝這個場景重畫＋上傳了幾次、花了多少毫秒（開發模式看）
 */
export function createCutin(scene: Phaser.Scene, zoom: number) {
  const layers = Object.fromEntries(CUTIN_PARTS.map((part) => [part, unpackFrame(scene.textures, `cutin/cutin_${part}`)])) as CutinLayers;
  const texture = scene.textures.createCanvas(CUTIN_TEXTURE, CUTIN_SIZE.width, CUTIN_SIZE.height)!;
  const image = scene.add
    .image(0, scene.scale.height, CUTIN_TEXTURE)
    .setOrigin(0, 1)
    .setScale(scene.scale.width / CUTIN_SIZE.width)
    .setScrollFactor(0)
    .setDepth(960)
    .setVisible(false);
  pin(image, zoom);
  const c = { image, layers, shown: null as number | null, draws: 0, totalMs: 0, maxMs: 0, update };

  /** 進度變了才整張重畫並上傳。面向右時左進右出，面向左時整張左右鏡射。進度跟著邏輯 tick，暫停時不變、不重畫 */
  function update(hero: HeroLogic) {
    const p = cutinProgress(hero);
    image.setVisible(p !== null).setFlipX(hero.facing < 0);
    if (p === null) {
      c.shown = null;
      return;
    }
    if (p === c.shown) return;
    const start = performance.now();
    drawCutin(texture.context, layers, p);
    texture.refresh();
    const ms = performance.now() - start;
    c.shown = p;
    c.draws++;
    c.totalMs += ms;
    c.maxMs = Math.max(c.maxMs, ms);
  }
  return c;
}

/** atlas 的一格還原成裁切透明邊之前的原尺寸，放回原本的位置、畫在一張自己的小畫布上（直接拉伸裁切後的圖會移動筆鋒） */
function unpackFrame(textures: Phaser.Textures.TextureManager, name: string) {
  const frame = textures.getFrame('art', name);
  const canvas = document.createElement('canvas');
  canvas.width = frame.realWidth;
  canvas.height = frame.realHeight;
  canvas.getContext('2d')!.drawImage(frame.source.image!, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, frame.x, frame.y, frame.cutWidth, frame.cutHeight);
  return canvas;
}
