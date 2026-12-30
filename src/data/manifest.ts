// 美術管線寫出的 manifest.json 裡，遊戲會用到的部分，與照它算的格、長度、原點
import { TICK_HZ } from './tuning';

export interface ArtFrame {
  file: string;
  /** 這張停幾格（以 fps 計） */
  hold: number;
  /** 出招的哪一段；只有 active 的格有攻擊判定 */
  phase?: 'startup' | 'active' | 'recovery';
  /** 這格的用途：跳躍依垂直速度選格；御劍術的擲劍在出手格（release）放出飛劍、接劍在接住格（catch）顯示劍回到手上 */
  role?: 'takeoff' | 'rise' | 'apex' | 'fall' | 'land' | 'release' | 'catch';
}

export interface ArtGroup {
  /** 1x 畫布 [寬, 高] */
  canvas: [number, number];
  /** 1x 腳底 [x, y] */
  pivot?: [number, number];
  fps: number;
  loop: boolean;
  frames?: ArtFrame[];
}

/** [左, 上, 右, 下)，1x 原始畫布上的像素；全透明的圖是 null */
type Box = [number, number, number, number] | null;

export interface ArtImage {
  /** alpha ≥ 128 的範圍，也就是看得到的部分 */
  bounds: Box;
}

export interface Manifest {
  /** 資料夾（例如 hero/idle）→ 它的 meta.json；atlas＝圖在哪一張貼圖：主角、特效、道具、立繪／怪物／異空系 */
  groups: Record<string, ArtGroup & { atlas: 'art' | 'foes' | 'void' }>;
  /** 有成功產出的圖；key 是 atlas 的格名（<資料夾>/<file>） */
  images: Record<string, ArtImage>;
}

/** 一個 hold 是幾個 tick（12 fps 的 1 格＝60 Hz 的 5 tick） */
export const ticksPerHold = (g: ArtGroup) => TICK_HZ / g.fps;
/** 一組圖從頭播到尾是幾個 tick */
export const lengthOf = (g: ArtGroup) => (g.frames ?? []).reduce((n, f) => n + f.hold, 0) * ticksPerHold(g);

/** 從動作開始經過 t 個 tick 時的那一格；播完是 undefined */
export function frameAt(g: ArtGroup, t: number): ArtFrame | undefined {
  let left = Math.floor(t / ticksPerHold(g));
  for (const f of g.frames ?? []) {
    if (left < f.hold) return f;
    left -= f.hold;
  }
  return undefined;
}

/** 定位點（腳底）在畫布的哪裡；沒有標的是底邊的中間 */
export const pivotOf = ({ canvas: [w, h], pivot }: ArtGroup): [number, number] => pivot ?? [w / 2, h];
/** 圖的原點（setOrigin 用）：定位點 ÷ 畫布 */
export function originOf(g: ArtGroup): [number, number] {
  const [x, y] = pivotOf(g);
  return [x / g.canvas[0], y / g.canvas[1]];
}
