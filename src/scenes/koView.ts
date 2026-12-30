import type Phaser from 'phaser';
import type { Box } from '../combat/hitbox';
import { koAt, koCenter } from '../combat/ko';
import { KO, TICK_HZ, ticks } from '../data/tuning';
import { koLines } from './koLines';

/** 集中線的物件名稱：開發模式用來找它 */
export const KO_LINES = 'ko_lines';

/** 打倒頭目的演出的鏡頭與四周的集中線：從現在的鏡頭開始。演出的每 1/60 秒呼叫 show，演完 destroy */
export function drawKo(scene: Phaser.Scene, map: { width: number; height: number }) {
  const camera = scene.cameras.main;
  camera.stopFollow();
  camera.panEffect.reset();
  camera.shakeEffect.reset();
  const lines = scene.add.graphics().setName(KO_LINES).setScrollFactor(0).setDepth(890);
  const from = { x: camera.midPoint.x, y: camera.midPoint.y };
  const show = (t: number, hero: { x: number; y: number }, boss: { x: number; box: Box }) => {
    const { width, height } = camera;
    const { box } = boss;
    const { zoom, cx, cy, x, y } = koCenter(t, { from, hero, boss, view: { width, height }, map });
    camera.setZoom(zoom).centerOn(x, y);

    // 集中線畫在畫面上、不跟著鏡頭震：鏡頭以畫面中心放大，所以放在中心、用縮小抵銷，再移到頭目在畫面上的位置
    lines.clear().setScale(1 / zoom).fillStyle(0xffffff, KO.lineAlpha * koAt(t).lines);
    lines.setPosition(width / 2 + (box.left + box.right) / 2 - cx, height / 2 + (box.top + box.bottom) / 2 - cy);
    for (const { tip, base } of koLines(Math.floor(t / ticks(KO.lineMs)))) lines.fillTriangle(...tip, ...base[0], ...base[1]);
  };
  return { show, destroy: () => lines.destroy() };
}

/**
 * 慢動作：動畫與補間放慢到 1/6；邏輯每 6 個 1/60 秒才跑一個 tick，物理則每 1/60 秒走 1/6 步，
 * 移動才會連續、不會停住再跳一格。動畫的速度是整個遊戲共用的，離開關卡時一定要還原
 */
export function setSlow({ physics, anims, tweens }: Phaser.Scene, on: boolean) {
  physics.world.setFPS(on ? TICK_HZ * KO.slow : TICK_HZ);
  anims.globalTimeScale = tweens.timeScale = on ? 1 / KO.slow : 1;
}
