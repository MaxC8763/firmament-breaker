import Phaser from 'phaser';
import { DASH_FX, ticks } from '../data/tuning';
import type { Hero } from '../entities/Hero';
import { phaseOf } from '../entities/heroLogic';

const { ghost: GHOST, streak: STREAK } = DASH_FX;

/**
 * 裂空刃突刺的殘影與劍光，畫在主角後面。每幀在主角換好圖之後呼叫回傳的 show；照邏輯的 tick 走，關卡停住時跟著停。
 * 分身照距離留：起步很快，一個 tick 走很遠時（或幀率低、一幀過好幾個 tick），中間的一次補上
 */
export function drawAfterimage(scene: Phaser.Scene, hero: Hero) {
  let ghosts: { image: Phaser.GameObjects.Image; born: number }[] = [];
  /** 這次突刺的劍光：start＝突刺在哪個 tick 開始，end＝在哪個 tick 開始收，還沒收是 null */
  let streak: { from: number; to: number; y: number; dir: number; start: number; end: number | null } | null = null;
  const light = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
  scene.children.moveBelow(light as Phaser.GameObjects.GameObject, hero as Phaser.GameObjects.GameObject);
  /** 這次突刺上一個分身的位置；不在突刺是 null */
  let last: number | null = null;

  const show = () => {
    const { tick, facing, attack } = hero.logic;
    const dashing = attack?.move === 'c_dash' && phaseOf(hero.logic) === 'active';
    if (dashing) {
      const tip = hero.x + facing * STREAK.tip;
      if (last === null) streak = { from: hero.x, to: tip, y: hero.y - STREAK.up, dir: facing, start: tick, end: null };
      if (streak) {
        streak.to = tip;
        if (tick - streak.start >= ticks(STREAK.holdMs)) streak.end ??= tick;
      }
      for (let x: number = last === null ? hero.x : last + facing * GHOST.everyPx; last === null || (hero.x - x) * facing >= 0; x += facing * GHOST.everyPx) {
        last = x;
        const image = scene.add.image(x, hero.y, hero.texture.key, hero.frame.name).setOrigin(hero.originX, hero.originY).setFlipX(hero.flipX).setTint(GHOST.tint);
        // 疊在劍光下面，光才不會被一串分身蓋住
        scene.children.moveBelow(image as Phaser.GameObjects.GameObject, light as Phaser.GameObjects.GameObject);
        ghosts.push({ image, born: tick });
      }
    } else {
      last = null;
      if (streak) streak.end ??= tick;
    }

    ghosts = ghosts.filter(({ image, born }) => {
      const left = 1 - (tick - born) / ticks(GHOST.lifeMs);
      image.setAlpha(GHOST.alpha * left);
      if (left <= 0) image.destroy();
      return left > 0;
    });

    light.clear();
    if (!streak) return;
    const { from, to, y, dir, start, end } = streak;
    const left = end === null ? 1 : 1 - (tick - end) / ticks(STREAK.fadeMs);
    if (left <= 0) {
      streak = null;
      return;
    }
    // 兩頭尖的一條光，突刺結束後從尾端收起來、變細變淡
    const tail = to + (from - to) * left;
    const wide = to - dir * Math.min(STREAK.head, Math.abs(to - tail));
    const thick = 1 + STREAK.burst * Math.max(0, 1 - (tick - start) / ticks(STREAK.burstMs));
    for (const { half, color, alpha } of STREAK.layers) {
      const h = half * left * thick;
      light.fillStyle(color, alpha * left).fillTriangle(tail, y, wide, y - h, wide, y + h).fillTriangle(to, y, wide, y - h, wide, y + h);
    }
  };
  return { show, view: () => ({ ghosts: ghosts.length, streak: streak !== null }) };
}
