import type Phaser from 'phaser';
import { BEAM, BEAM_EMITTER, BEAM_SCALE, beamTexture, type BeamKey } from '../combat/beam';
import { clamp } from '../combat/motion';

/**
 * 長條劍氣的圖：放在發射點（施放時腳底 x、y 的前上方），整束放在一個容器裡放大，面向左時左右鏡射。
 * parts 依序畫：風眼在發射點右邊的部分、束身、白齒 ×4、風眼在發射點左邊的部分。每個 tick 用 showBeam 換圖
 */
export function drawBeam(scene: Phaser.Scene, x: number, y: number, dir: 1 | -1) {
  const parts = Array.from({ length: 7 }, () => scene.add.image(0, 0, beamTexture(0)).setOrigin(0, 0).setVisible(false));
  const view = scene.add.container(x + dir * BEAM_EMITTER.x, y + BEAM_EMITTER.y, parts).setScale(dir * BEAM_SCALE, BEAM_SCALE);
  return { view, parts };
}

/**
 * 照時間表的一格擺好長條劍氣的每張圖：位置是相對發射點、面向右的圖 px（容器負責放大與鏡射）。
 * 風眼切成發射點左右兩半，白齒只畫發射點與前端之間的欄
 */
export function showBeam(parts: Phaser.GameObjects.Image[], k: BeamKey) {
  const [eyeRight, body, ...rest] = parts;
  const eyeLeft = rest.pop()!;
  const place = (image: Phaser.GameObjects.Image, name: string | null, dx = 0, alpha = 1) => {
    image.setVisible(name !== null);
    if (name === null) return null;
    const f = BEAM.frames[name];
    image.setTexture(beamTexture(f.page), name).setPosition(dx + f.at[0], f.at[1]).setAlpha(alpha);
    return f;
  };
  place(body, k.body);
  const eye = place(eyeRight, k.eye, 0, k.eyeAlpha);
  place(eyeLeft, k.eye, 0, k.eyeAlpha);
  if (eye) {
    const [, , w, h] = eye.rect;
    const cut = clamp(-eye.at[0], 0, w);
    eyeRight.setCrop(cut, 0, w - cut, h);
    eyeLeft.setCrop(0, 0, cut, h);
  }
  rest.forEach((image, i) => {
    const c = k.crests[i];
    const f = place(image, c?.frame ?? null, c?.x, c?.alpha);
    if (f) image.setCrop(c.from, 0, c.to - c.from, f.rect[3]);
  });
}
