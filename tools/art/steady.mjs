// 走路的上下起伏：原圖一步 3 張、全身一格就彈高 7 px，走得快時看起來在震。
// 照原圖把上半身移到平順的曲線上（腳不動、腿跟著伸縮），每個 tick 一張。原圖換掉，重跑管線就跟著重算
import sharp from 'sharp';

/** 要撫平的組。bob＝起伏的一半（原圖 px，2x）；low＝一步裡最低的時間點（0～1）。一圈是左右各一步 */
export const STEADY = { 'hero/walk': { bob: 3.5, low: 0.53 } };

// 以下的座標都是原圖 px（1536×1024）
/** 量位移用的範圍 [左, 上, 右, 下)：臉、軀幹 */
const HEAD = [640, 620, 860, 760];
const BODY = [640, 780, 800, 860];
/** 由頭過渡到軀幹、由軀幹過渡到不動的腳：[上, 下] */
const NECK = [730, 790];
const LEGS = [850, 950];
/** 這條線左邊是劍：整把跟著身體動，不會彎。[左, 右] */
const SWORD = [590, 650];

const smooth = ([a, b], v) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** img 的 box 這一塊比 base 移動了多少 [x, y]：找灰階差最小的位置 */
function shiftOf(base, img, width, [left, top, right, bottom]) {
  let best = Infinity, at = [0, 0];
  for (let dy = -24; dy <= 24; dy++) {
    for (let dx = -20; dx <= 20; dx++) {
      let sum = 0;
      for (let y = top; y < bottom; y += 4) for (let x = left; x < right; x += 4) sum += (base[y * width + x] - img[(y + dy) * width + x + dx]) ** 2;
      // 一樣像時選移動少的
      sum += Math.abs(dx) + Math.abs(dy);
      if (sum < best) [best, at] = [sum, [dx, dy]];
    }
  }
  return at;
}

/** 把上半身移動：頭移 head、軀幹移 body（[x, y]）；src 是預乘過 alpha 的 RGBA */
function warp(src, width, height, head, body) {
  const out = Buffer.alloc(width * height * 4);
  const c = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    const m = smooth(NECK, y), up = 1 - smooth(LEGS, y);
    for (let x = 0; x < width; x++) {
      const w = Math.max(up, 1 - smooth(SWORD, x));
      const sx = x - (head[0] * (1 - m) + body[0] * m) * w, sy = y - (head[1] * (1 - m) + body[1] * m) * w;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) continue;
      const j = (y0 * width + x0) * 4, k = j + width * 4;
      for (let n = 0; n < 4; n++) c[n] = (src[j + n] * (1 - fx) + src[j + 4 + n] * fx) * (1 - fy) + (src[k + n] * (1 - fx) + src[k + 4 + n] * fx) * fy;
      if (c[3] <= 0) continue;
      const i = (y * width + x) * 4;
      for (let n = 0; n < 3; n++) out[i + n] = Math.min(255, (c[n] * 255) / c[3]);
      out[i + 3] = c[3];
    }
  }
  return out;
}

/** 一圈的圖 [{ file, hold }] → 每個 tick 一張的 RGBA：[{ from（第幾張原圖）, data, width, height }] */
export async function steadyFrames(pics, { bob, low }) {
  const imgs = await Promise.all(pics.map(async ({ file }) => {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const gray = await sharp(file).flatten({ background: '#808080' }).greyscale().raw().toBuffer();
    const pre = new Float32Array(data.length);
    for (let i = 0; i < data.length; i++) pre[i] = i % 4 === 3 ? data[i] : (data[i] * data[i | 3]) / 255;
    return { gray, pre, width: info.width, height: info.height };
  }));
  const { width, height } = imgs[0];
  const heads = imgs.map((img) => shiftOf(imgs[0].gray, img.gray, width, HEAD));
  const bodies = imgs.map((img) => shiftOf(imgs[0].gray, img.gray, width, BODY));
  const mean = heads.reduce((sum, [, y]) => sum + y, 0) / heads.length;
  const step = pics.reduce((sum, p) => sum + p.hold, 0) / 2;
  let t = 0;
  return pics.flatMap(({ hold }, from) => Array.from({ length: hold }, () => {
    const want = mean + bob * Math.cos(2 * Math.PI * ((t++ + 0.5) / step - low));
    const to = ([x, y]) => [-x, want - y];
    return { from, data: warp(imgs[from].pre, width, height, to(heads[from]), to(bodies[from])), width, height };
  }));
}
