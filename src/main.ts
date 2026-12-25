import Phaser from 'phaser';
import { Boot } from './scenes/Boot';
import { Dialogue } from './scenes/Dialogue';
import { Opening } from './scenes/Opening';
import { Pause } from './scenes/Pause';
import { Stage } from './scenes/Stage';
import { Title } from './scenes/Title';
import { WorldMap } from './scenes/WorldMap';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 1920,
  height: 1080,
  backgroundColor: '#cfe3ef',
  // 暫停畫面用 HTML 排版：疊在畫布上的一層，跟著畫布縮放
  dom: { createContainer: true },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true, pixelArt: false },
  physics: { default: 'arcade' },
  // 後面的場景畫在上面：對話與暫停畫面蓋在關卡上
  scene: [Boot, Title, Opening, WorldMap, Stage, Dialogue, Pause],
});
