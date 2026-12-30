import Phaser from 'phaser';
import { Boot, loading } from './scenes/Boot';
import { Dialogue } from './scenes/Dialogue';
import { GameOver } from './scenes/GameOver';
import { Opening } from './scenes/Opening';
import { Pause } from './scenes/Pause';
import { Stage } from './scenes/Stage';
import { Title } from './scenes/Title';
import { WorldMap } from './scenes/WorldMap';
import { reloadIfStale } from './update';

class Game extends Phaser.Game {
  step(time: number, delta: number) {
    try {
      super.step(time, delta);
    } catch (e) {
      loading.textContent = '遊戲出錯了，請重新整理網頁';
      document.body.append(loading);
      throw e;
    }
  }
}

const start = () => new Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 1920,
  height: 1080,
  backgroundColor: '#cfe3ef',
  // 暫停畫面用 HTML 排版：疊在畫布上的一層，跟著畫布縮放
  dom: { createContainer: true },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // 一次只畫一張貼圖：一次畫幾張就要一支不同的著色器，第一次碰到才現場編，畫面會停住。
  // 固定一張就只有一種，載入時就編好
  render: { antialias: true, pixelArt: false, maxTextures: 1 },
  physics: { default: 'arcade' },
  // 後面的場景畫在上面：對話、暫停畫面與遊戲結束蓋在關卡上
  scene: [Boot, Title, Opening, WorldMap, Stage, Dialogue, Pause, GameOver],
});

// 要重新載入的話就不用開始了
void reloadIfStale().then((stale) => stale || start());
