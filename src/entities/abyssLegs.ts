// 深淵巨蛛的八條腿：關節怎麼彎、什麼時候跨一步。只算位置，不 import 任何東西（佔位圖的產生器也用這一份）

export interface Point {
  x: number;
  y: number;
}

/** 腿的上節（髖部到膝蓋）與下節（膝蓋到腳尖）的圖多長 */
export const THIGH = 280;
export const SHIN = 650;

/** 一條腿：hip＝髖部、rest＝站著時腳尖在前方多遠（相對腳底中心，x 往面向的前方）；thigh、shin＝看起來多長，往鏡頭伸的腿看起來比較短 */
export interface Leg {
  hip: Point;
  rest: number;
  thigh: number;
  shin: number;
  far: boolean;
}

/**
 * 八條腿：前四條離鏡頭近、後四條在身體後面，各自由前往後。照真的蜘蛛：都從胸部長出來，第一、二對往前、第三對往旁邊、第四對往後。
 * 稍微轉向鏡頭，所以遠的那一側整排都再往前一點、高一點
 */
export const LEGS: readonly Leg[] = [
  ...[[75, 470, 280, 660], [40, 190, 234, 620], [5, -130, 214, 600], [-30, -440, 286, 636]].map(([x, rest, thigh, shin]) => ({ hip: { x, y: -400 }, rest, thigh, shin, far: false })),
  ...[[130, 530, 280, 660], [95, 290, 234, 620], [55, -50, 214, 600], [15, -350, 286, 636]].map(([x, rest, thigh, shin]) => ({ hip: { x, y: -435 }, rest, thigh, shin, far: true })),
];
/** 兩條前腿：重踏用的 */
export const FRONT = [0, 4];

/** 一隻腳：現在的位置（世界座標），正在跨步時從哪裡、跨到第幾個 tick */
export interface Foot extends Point {
  step: { from: Point; t: number } | null;
}

/** 跨一步幾個 tick、抬多高；離該站的地方多遠才跨 */
const STEP = { ticks: 10, lift: 60, far: 90 };
const STRIDE_LIFT = 170;

/**
 * 膝蓋的位置：髖部在 hip、腳尖在 foot。side＝1 是前腿、−1 是後腿，膝蓋永遠彎向自己那一側的上方，不會翻到另一邊。
 * stretch＝腳尖太遠、兩節拉直還不夠長時要拉長幾倍
 */
export function kneeAt(hip: Point, foot: Point, side: number, { thigh, shin }: Pick<Leg, 'thigh' | 'shin'>): { knee: Point; stretch: number } {
  const [dx, dy] = [foot.x - hip.x, foot.y - hip.y];
  const reach = Math.max(Math.hypot(dx, dy), shin - thigh + 1);
  const stretch = Math.max(1, reach / (thigh + shin));
  const [a, b] = [thigh * stretch, shin * stretch];
  const bend = Math.acos(Math.min(1, Math.max(-1, (a * a + reach * reach - b * b) / (2 * a * reach))));
  const angle = Math.atan2(dy, dx) - side * bend;
  return { knee: { x: hip.x + a * Math.cos(angle), y: hip.y + a * Math.sin(angle) }, stretch };
}

/** 站在 (x, y) 時每隻腳該踩的地方 */
export const standing = (x: number, y: number, facing: number): Point[] => LEGS.map(({ rest }) => ({ x: x + facing * rest, y }));

/** 轉身：原本的後腿變成前腿，腳不用動 */
export const turned = (feet: Foot[]): Foot[] => [3, 2, 1, 0, 7, 6, 5, 4].map((i) => feet[i]);

/** 左邊的一、三腿和右邊的二、四腿同一組 */
const group = (i: number) => (i + (i > 3 ? 1 : 0)) % 2;

/** 進場的大步：第 which 組的四隻腳高高抬起、跨到 goal，u＝跨到幾成；其他腳踩著不動 */
export function strideFeet(feet: Foot[], which: number, goal: Point[], u: number): void {
  feet.forEach((f, i) => {
    if (group(i) !== which || (!f.step && u >= 1)) return;
    f.step ??= { from: { x: f.x, y: f.y }, t: 0 };
    const { from } = f.step;
    // 慢慢抬起來，最後重重踩下去
    const across = u * u * (3 - 2 * u);
    f.x = from.x + (goal[i].x - from.x) * across;
    f.y = goal[i].y - STRIDE_LIFT * Math.sin(Math.PI * u ** 1.6);
    if (u >= 1) f.step = null;
  });
}

/**
 * 踩在地上的一個 tick：goal 是每隻腳該站的地方。腳踩著就不動，離太遠才跨一步；
 * 相鄰的腿分成兩組，一組跨完另一組才能跨，隨時都有四隻腳踩著
 */
export function walkFeet(feet: Foot[], goal: Point[]): void {
  const moving = feet.findIndex((f) => f.step);
  let turn = moving < 0 ? null : group(moving);
  if (turn === null) {
    const off = feet.map((f, i) => Math.hypot(f.x - goal[i].x, f.y - goal[i].y));
    const worst = off.indexOf(Math.max(...off));
    if (off[worst] > STEP.far) turn = group(worst);
    feet.forEach((f, i) => {
      if (group(i) === turn && off[i] > STEP.far / 3) f.step = { from: { x: f.x, y: f.y }, t: 0 };
    });
  }
  feet.forEach((f, i) => {
    if (!f.step) return;
    const { from } = f.step;
    const u = ++f.step.t / STEP.ticks;
    f.x = from.x + (goal[i].x - from.x) * u;
    f.y = from.y + (goal[i].y - from.y) * u - STEP.lift * 4 * u * (1 - u);
    if (f.step.t >= STEP.ticks) f.step = null;
  });
}

/** 直接往 goal 靠過去 k 成：在空中、趴著、抬起前腳時用 */
export function pullFoot(f: Foot, goal: Point, k: number): void {
  f.step = null;
  f.x += (goal.x - f.x) * k;
  f.y += (goal.y - f.y) * k;
}
