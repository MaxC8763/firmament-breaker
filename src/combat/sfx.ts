import { SFX_EVENTS, SFX_MIX, type SfxEvent } from '../data/tuning';

/** 每個事件下一次要播清單裡的第幾個；沒有記錄就是第一個 */
export type SfxVariants = Partial<Record<SfxEvent, number>>;

/** 照清單順序輪流挑這個事件要播的檔名（不用亂數：同一串動作每次聽起來都一樣） */
export function nextKey(v: SfxVariants, event: SfxEvent): string {
  const { keys } = SFX_EVENTS[event];
  const i = v[event] ?? 0;
  v[event] = (i + 1) % keys.length;
  return keys[i];
}

/** 命中音效的音量：攻擊實例的第一聲（prev 沒有記錄）、連打（距上一聲不到 rapidBelowTicks）各有自己的音量，沒有就用一般的 */
export function hitVolume(event: SfxEvent, prev: number | undefined, tick: number): number {
  const e = SFX_EVENTS[event];
  if (prev === undefined) return e.firstGain ?? e.gain;
  if (tick - prev < SFX_MIX.rapidBelowTicks) return e.rapidGain ?? e.gain;
  return e.gain;
}

/** 這個 tick 要播的一個命中音效；first＝這是那個攻擊實例的第一聲 */
export interface HitSound {
  event: SfxEvent;
  volume: number;
  first: boolean;
}

/** 同一個 tick 有斬擊命中，又有長條劍氣的第一聲（近身放爆破疾風斬）：兩者改用重疊時的音量，其他照舊 */
export function mixTick(sounds: HitSound[]): HitSound[] {
  const firstCut = (s: HitSound) => s.event === 'a_beam_cut' && s.first;
  if (!sounds.some((s) => s.event === 'slash_hit') || !sounds.some(firstCut)) return sounds;
  return sounds.map((s) =>
    s.event === 'slash_hit' ? { ...s, volume: SFX_MIX.overlap.slash } : firstCut(s) ? { ...s, volume: SFX_MIX.overlap.firstCut } : s,
  );
}
