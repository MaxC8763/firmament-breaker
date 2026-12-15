import { describe, expect, test } from 'vitest';
import { SFX_EVENTS, SFX_MIX } from '../data/tuning';
import { hitVolume, mixTick, nextKey, type HitSound, type SfxVariants } from './sfx';

describe('音效的變體', () => {
  test('照清單順序輪流，播完最後一個再從第一個開始', () => {
    const v: SfxVariants = {};
    const keys = SFX_EVENTS.slash_hit.keys;
    expect(Array.from({ length: keys.length + 2 }, () => nextKey(v, 'slash_hit'))).toEqual([...keys, keys[0], keys[1]]);
  });

  test('每個事件各自輪流，新的計數從第一個開始', () => {
    const v: SfxVariants = {};
    nextKey(v, 'hero_hurt');
    expect(nextKey(v, 'swing')).toBe(SFX_EVENTS.swing.keys[0]);
    expect(nextKey(v, 'hero_hurt')).toBe(SFX_EVENTS.hero_hurt.keys[1]);
    expect(nextKey({}, 'hero_hurt')).toBe(SFX_EVENTS.hero_hurt.keys[0]);
  });

  test('只有一個檔的事件每次都播同一個', () => {
    const v: SfxVariants = {};
    expect([nextKey(v, 'a_beam_wind'), nextKey(v, 'a_beam_wind')]).toEqual(['a_beam_wind_b', 'a_beam_wind_b']);
  });
});

describe('命中音效的音量', () => {
  const cut = SFX_EVENTS.a_beam_cut;
  const rapid = SFX_MIX.rapidBelowTicks;

  test('攻擊實例的第一聲用第一聲的音量', () => {
    expect(hitVolume('a_beam_cut', undefined, 30)).toBe(cut.firstGain);
  });

  test('距上一聲不到連打的間隔用連打的音量，到了就用一般的音量', () => {
    expect(hitVolume('a_beam_cut', 30, 30 + rapid - 1)).toBe(cut.rapidGain);
    expect(hitVolume('a_beam_cut', 30, 30 + rapid)).toBe(cut.gain);
  });

  test('沒有第一聲與連打音量的事件一律用一般的音量', () => {
    const slash = SFX_EVENTS.slash_hit.gain;
    expect([hitVolume('slash_hit', undefined, 30), hitVolume('slash_hit', 30, 31), hitVolume('slash_hit', 30, 60)]).toEqual([slash, slash, slash]);
  });
});

describe('同一個 tick 的命中音效', () => {
  const slash: HitSound = { event: 'slash_hit', volume: SFX_EVENTS.slash_hit.gain, first: true };
  const firstCut: HitSound = { event: 'a_beam_cut', volume: SFX_EVENTS.a_beam_cut.firstGain!, first: true };
  const laterCut: HitSound = { event: 'a_beam_cut', volume: SFX_EVENTS.a_beam_cut.gain, first: false };
  const storm: HitSound = { event: 'd_storm_hit', volume: SFX_EVENTS.d_storm_hit.gain, first: false };

  test('斬擊命中和長條劍氣的第一聲同時：兩者改用重疊時的音量', () => {
    expect(mixTick([slash, firstCut, storm])).toEqual([
      { ...slash, volume: SFX_MIX.overlap.slash },
      { ...firstCut, volume: SFX_MIX.overlap.firstCut },
      storm,
    ]);
  });

  test('長條劍氣不是第一聲，或只有其中一個：音量照舊', () => {
    expect(mixTick([slash, laterCut])).toEqual([slash, laterCut]);
    expect(mixTick([firstCut, storm])).toEqual([firstCut, storm]);
    expect(mixTick([slash])).toEqual([slash]);
  });
});
