import type Phaser from 'phaser';
import type { Manifest } from '../data/manifest';
import { FAR_LEGS, layout, NEAR_LEGS, shinOf, type Placed } from '../entities/abyssLayout';
import { standing } from '../entities/abyssLegs';

/** 畫布的大小，與腳底中心在畫布的哪裡：剛好裝得下站著的整隻 */
const SIZE = { width: 1110, height: 760, x: 530, y: 740 };

/** 深淵巨蛛站著的全身圖（data URL）：牠在圖集裡是分開的部件，照遊戲裡的拼法畫到一張畫布上 */
export function abyssPortrait(textures: Phaser.Textures.TextureManager, { groups }: Manifest): string {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE.width, height: SIZE.height });
  const g = canvas.getContext('2d')!;
  const put = (name: string, { x, y, rotation, scaleX, scaleY }: Placed) => {
    const { atlas, frames, pivot } = groups[`enemies/abyss_spider/${name}`];
    const f = textures.getFrame(atlas, `enemies/abyss_spider/${name}/${frames![0].file}`)!;
    g.setTransform(1, 0, 0, 1, x, y);
    g.rotate(rotation);
    g.scale(scaleX, scaleY);
    g.drawImage(f.source.image as CanvasImageSource, f.cutX, f.cutY, f.cutWidth, f.cutHeight, f.x - pivot![0], f.y - pivot![1], f.cutWidth, f.cutHeight);
  };
  const { legs, trunk, head } = layout(SIZE, 1, { x: 0, y: 0, tilt: 0 }, standing(SIZE.x, SIZE.y, 1));
  const leg = (i: number) => {
    put(shinOf(i), legs[i].shin);
    put('thigh', legs[i].thigh);
  };
  FAR_LEGS.forEach(leg);
  // 這時畫布上只有遠的腿：疊一層深色，前後才分得開
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(8, 8, 22, 0.5)';
  g.fillRect(0, 0, SIZE.width, SIZE.height);
  g.globalCompositeOperation = 'source-over';
  put('body', trunk);
  put('idle', head);
  NEAR_LEGS.forEach(leg);
  return canvas.toDataURL();
}
