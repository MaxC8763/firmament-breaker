// 紅黑色的怪物：由原圖的明暗轉出來，不用另外畫。原圖換掉，重跑管線就跟著更新

/**
 * 從哪一種怪物轉來。body＝原圖身體主色的明暗（0～1）：轉完是暗紅，比它亮的才往亮紅走，毛色很淺的怪物才不會整隻亮紅。
 * skip＝不要的動作
 */
export const VOID = {
  void_slime: { from: 'slime', body: 0.76 },
  void_poison_slime: { from: 'poison_slime', body: 0.42 },
  void_horned_rabbit: { from: 'horned_rabbit', body: 1 },
  void_mine_spider: { from: 'mine_spider', body: 0.56 },
  void_rabbit: { from: 'rabbit_chief', body: 1, skip: ['dizzy'] },
};
/** 吐出來的東西維持原色，才看得清楚 */
const KEEP = ['bullet', 'splash', 'web'];

/** 明暗對應的顏色：[和身體主色的比值, [r, g, b]]，2＝全白 */
const RAMP = [
  [0, [16, 4, 18]],
  [0.35, [40, 3, 16]],
  [0.7, [74, 5, 24]],
  [1, [128, 14, 40]],
  [1.4, [214, 44, 62]],
  [2, [255, 160, 160]],
];
/** 泛紅光的眼睛轉成這個顏色 */
const EYE = [255, 232, 214];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function ramp(u) {
  const i = Math.max(1, RAMP.findIndex(([at]) => at >= u));
  const [[a, from], [b, to]] = [RAMP[i - 1], RAMP[i]];
  return mix(from, to, (u - a) / (b - a));
}

/**
 * RGBA 轉成紅黑色，alpha 不變；回傳新的 Buffer。amount＝混入多少（1＝整個換掉），eyes＝紅色的地方當成眼睛，
 * floor＝alpha 比這個小的當成雜點清掉（霸體的外框會疊很多層，看不見的雜點會變得看得見）
 */
export function toVoid(data, body, { amount = 1, eyes = true, floor = 0 } = {}) {
  const out = Buffer.from(data);
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const l = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    const u = l <= body ? l / body : 1 + (l - body) / (1 - body);
    // 紅得越純越像眼睛：眼睛邊緣的像素照比例混才平順；棕色的毛不算
    const red = eyes ? Math.min(1, Math.max(0, (rgb[0] - Math.max(rgb[1] * 1.5, rgb[2]) - 40) / 80)) : 0;
    const to = mix(rgb, mix(ramp(Math.min(2, u)), EYE, red), amount);
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(to[c]);
    if (data[i + 3] < floor) out[i + 3] = 0;
  }
  return out;
}

const split = (group) => group.match(/^enemies\/([^/]+)\/(.+)$/)?.slice(1) ?? [];

/** 這一組圖要另外轉出哪些紅黑色的組：[{ group, meta, body }]，meta 照抄原版 */
export function voidGroups(group, meta) {
  const [kind, action] = split(group);
  if (KEEP.includes(action)) return [];
  return Object.entries(VOID)
    .filter(([, v]) => v.from === kind && !v.skip?.includes(action))
    .map(([id, { body }]) => ({
      group: `enemies/${id}/${action}`,
      // 異空角兔頭目刨地之後是融化，不會真的衝出去
      meta: action === 'charge' ? { ...meta, frames: meta.frames.filter((f) => f.phase === 'startup') } : meta,
      body,
    }));
}

/** 自己有圖、標了 void 的組：照這種怪物的明暗轉 */
export const ownBody = (group, meta) => (meta.void ? (VOID[split(group)[0]]?.body ?? 1) : null);
