// 深淵巨蛛的八條腿：關節怎麼彎、什麼時候跨一步。只算位置，不 import 任何東西（佔位圖的產生器也用這一份）

export interface Point {
  x: number;
  y: number;
}

/** 腿的上節（髖部到膝蓋）與下節（膝蓋到腳尖）多長 */
export const THIGH = 300;
export const SHIN = 560;

/** 八條腿：前四條離鏡頭近、後四條在身體後面，各自由前往後。hip＝髖部、rest＝站著時腳尖在前方多遠（相對腳底中心，x 往面向的前方） */
export const LEGS: readonly { hip: Point; rest: number; far: boolean }[] = [
  ...[[150, 440], [95, 230], [35, -230], [-20, -440]].map(([x, rest]) => ({ hip: { x, y: -430 }, rest, far: false })),
  ...[[140, 370], [85, 170], [25, -290], [-30, -390]].map(([x, rest]) => ({ hip: { x, y: -445 }, rest, far: true })),
];
/** 兩條前腿：重踏用的 */
export const FRONT = [0, 4];

/** 一隻腳：現在的位置（世界座標），正在跨步時從哪裡、跨到第幾個 tick */
export interface Foot extends Point {
  step: { from: Point; t: number } | null;
}

/** 跨一步幾個 tick、抬多高；離該站的地方多遠才跨 */
const STEP = { ticks: 10, lift: 60, far: 90 };

/**
 * 膝蓋的位置：髖部在 hip、腳尖在 foot。side＝1 是前腿、−1 是後腿，膝蓋永遠彎向自己那一側的上方，不會翻到另一邊。
 * stretch＝腳尖太遠、兩節拉直還不夠長時要拉長幾倍
 */
export function kneeAt(hip: Point, foot: Point, side: number): { knee: Point; stretch: number } {
  const [dx, dy] = [foot.x - hip.x, foot.y - hip.y];
  const reach = Math.max(Math.hypot(dx, dy), SHIN - THIGH + 1);
  const stretch = Math.max(1, reach / (THIGH + SHIN));
  const [a, b] = [THIGH * stretch, SHIN * stretch];
  const bend = Math.acos(Math.min(1, Math.max(-1, (a * a + reach * reach - b * b) / (2 * a * reach))));
  const angle = Math.atan2(dy, dx) - side * bend;
  return { knee: { x: hip.x + a * Math.cos(angle), y: hip.y + a * Math.sin(angle) }, stretch };
}

/** 站在 (x, y) 時每隻腳該踩的地方 */
export const standing = (x: number, y: number, facing: number): Point[] => LEGS.map(({ rest }) => ({ x: x + facing * rest, y }));

/** 轉身：原本的後腿變成前腿，腳不用動 */
export const turned = (feet: Foot[]): Foot[] => [3, 2, 1, 0, 7, 6, 5, 4].map((i) => feet[i]);

/**
 * 踩在地上的一個 tick：goal 是每隻腳該站的地方。腳踩著就不動，離太遠才跨一步；
 * 相鄰的腿分成兩組，一組跨完另一組才能跨，隨時都有四隻腳踩著。回傳這個 tick 有沒有腳踩到地
 */
export function walkFeet(feet: Foot[], goal: Point[]): boolean {
  let landed = false;
  const group = (i: number) => (i + (i > 3 ? 1 : 0)) % 2;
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
    if (f.step.t < STEP.ticks) return;
    f.step = null;
    landed = true;
  });
  return landed;
}

/** 直接往 goal 靠過去 k 成：在空中、趴著、抬起前腳時用 */
export function pullFoot(f: Foot, goal: Point, k: number): void {
  f.step = null;
  f.x += (goal.x - f.x) * k;
  f.y += (goal.y - f.y) * k;
}
