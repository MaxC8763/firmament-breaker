// 打倒頭目的演出：時間表與音效。不 import phaser；t＝打倒之後過了幾個 tick（1/60 秒），不受慢動作影響
import { KO, ticks, type KoSfx } from '../data/tuning';
import type { Move } from '../entities/heroLogic';
import type { Box } from './hitbox';

/**
 * 演出第 t 個 tick 的樣子：over＝演完了；shots＝場上的招式剩多少不透明度；slow＝慢動作中；
 * focus＝鏡頭對著哪裡（0＝平常的位置，1＝頭目）；zoom＝放大幾倍；shake＝震動的幅度（畫面上的 px）；lines＝集中線的濃淡（0～1）
 */
export interface KoView {
  over: boolean;
  shots: number;
  slow: boolean;
  focus: number;
  zoom: number;
  shake: number;
  lines: number;
}

/** 從 from 到 to（ms）走了多少：0～1 */
const progress = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - ticks(from)) / ticks(to - from)));

export function koAt(t: number): KoView {
  const back = progress(t, KO.slowMs, KO.ms);
  // 拉近時先快後慢，拉回來時頭尾都慢
  const focus = 1 - (1 - progress(t, 0, KO.zoomInMs)) ** 3 - back * back * (3 - 2 * back);
  return {
    over: t >= ticks(KO.ms),
    shots: 1 - progress(t, 0, KO.fadeMs),
    slow: t <= ticks(KO.slowMs),
    focus,
    zoom: 1 + (KO.zoom - 1) * focus,
    shake: KO.shake * (1 - progress(t, 0, KO.shakeMs)),
    lines: 1 - back,
  };
}

/** 震動這個 tick 把畫面推開多少（畫面上的 px）：兩個方向的快慢不同，看起來才不會只沿著一條線晃 */
export function koShake(t: number): { x: number; y: number } {
  const { shake } = koAt(t);
  return shake ? { x: shake * Math.cos(t * 2.1), y: shake * Math.sin(t * 1.7) } : { x: 0, y: 0 };
}

/**
 * 演出的鏡頭對著哪裡：拉近頭目再拉回主角。中心先夾在地圖內、上下留出這時的震幅，再加上震動；頭目貼著牆時，震動不會把牠切到畫面外。
 * from＝開始時的中心，boss＝頭目的 x 與範圍，view＝沒有放大時看得到的大小；cx、cy＝還沒加上震動的中心
 */
export function koCenter(t: number, { from, hero, boss, view, map }: { from: { x: number; y: number }; hero: { x: number; y: number }; boss: { x: number; box: Box }; view: { width: number; height: number }; map: { width: number; height: number } }) {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const { focus, zoom, shake } = koAt(t);
  const push = koShake(t);
  const { box } = boss;
  const half = view.width / 2 / zoom;
  // 慢動作結束後要拉回去的地方：鏡頭跟著主角時的中心
  const back = t > ticks(KO.slowMs);
  const home = (axis: 'x' | 'y', size: 'width' | 'height') => (back ? clamp(hero[axis], view[size] / 2, map[size] - view[size] / 2) : from[axis]);
  const cx = clamp(home('x', 'width') + (boss.x - home('x', 'width')) * focus, half, map.width - half);
  const room = Math.min(view.height / 2, (view.height / 2 + shake) / zoom);
  const cy = clamp(home('y', 'height') + ((box.top + box.bottom) / 2 - home('y', 'height')) * focus, room, map.height - room);
  const x = focus === 1 ? clamp(cx + push.x / zoom, box.right - half, box.left + half) : cx + push.x / zoom;
  return { zoom, cx, cy, x, y: cy + push.y / zoom };
}

/** 頭目的種類：生物體、異空系、結晶體（以異空柱或結晶體構成的） */
export type BossNature = 'creature' | 'void' | 'crystal';

/** 揮劍、突刺、飛劍：打倒生物體的頭目時播劍的音效。爆破疾風斬與旋風刀的斬擊不算 */
const BLADE: readonly Move[] = ['x1', 'x2', 'x3', 'c_dash', 's_throw', 's_control', 's_catch'];

/** 打倒頭目播哪個音效：先看頭目的種類，再看最後一擊是哪一招揮劍打的（劍氣、暴風圈這類是 null）。沒有指定種類的當成生物體 */
export function koSfx(nature: BossNature | undefined, move: Move | null): KoSfx {
  if (nature === 'crystal') return 'ko_crystal';
  if (nature === 'void') return 'ko_void';
  return move && BLADE.includes(move) ? 'ko_blade' : 'ko_creature';
}
