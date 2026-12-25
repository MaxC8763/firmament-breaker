// 打倒頭目時四周的集中線：只算形狀，不 import phaser。座標是畫面上的 px，原點在頭目的中心

type Point = [number, number];
/** 一條尖線：尖端朝著頭目，底邊在畫面外 */
export interface KoLine {
  tip: Point;
  base: [Point, Point];
}

const COUNT = 48;
/** 尖端落在這個橢圓的外面：放大後最大的頭目剛好在裡面 */
const CLEAR = { x: 640, y: 400 };
/** 底邊離中心多遠：頭目在畫面邊緣時，對角也還在畫面外 */
const FAR = 2300;

/** 第 n 組線；亂數用固定的種子，同一組每次都一樣 */
export function koLines(n: number): KoLine[] {
  let seed = (n + 1) * 7919;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length: COUNT }, (_, i) => {
    const angle = ((i + random()) / COUNT) * Math.PI * 2;
    const reach = 1 + random() * 0.3;
    const half = 0.02 + random() * 0.045;
    const at = (a: number, x: number, y = x): Point => [Math.cos(a) * x, Math.sin(a) * y];
    return { tip: at(angle, CLEAR.x * reach, CLEAR.y * reach), base: [at(angle - half, FAR), at(angle + half, FAR)] };
  });
}
