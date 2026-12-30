import type Phaser from 'phaser';
import { mixTick, nextKey, type HitSound, type SfxVariants } from '../combat/sfx';
import { KO_SFX, MUSIC, SFX_EVENTS, SFX_GAIN, SOUND, SPIDER_SFX, ticks, type FoeSfx, type KoSfx, type SfxEvent } from '../data/tuning';
import { SOUND_EVENT } from './shared';

/** 跟著關卡停住、換場時清掉的音效：暴風圈的循環風聲、長條劍氣的風聲、打倒頭目的音效、深淵巨蛛自己的音效（其他音效都很短，照常播完） */
const LONG = ['storm', ...SFX_EVENTS.a_beam_wind.keys, ...KO_SFX, ...SPIDER_SFX];

/** 單獨一個檔的音效（assets/sfx/ 的檔名）：裂空刃與旋風刀的斬擊命中、飛劍刺中、暴風圈的風聲、技能與事件。有一組檔輪流播的見 SFX_EVENTS */
export type Sfx = FoeSfx | KoSfx | 'slime_land' | 'hit' | 'stab' | 'storm' | 'dash' | 'super' | 'armor_break' | 'armor_recover' | 'gunner_shot' | 'reflect' | 'pickup' | 'door' | 'void_melt';
/** 音效管理器建立的音效（瀏覽器支援哪一種就是哪一種） */
type GameSound = Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound | Phaser.Sound.NoAudioSound;

/** 關卡的音效。inKo＝正在演打倒頭目的演出：只播擊破的音效與巨蛛的叫聲 */
export function stageSounds(scene: Phaser.Scene, inKo: () => boolean) {
  /** 有一組檔的音效，每個事件下一次播第幾個 */
  const variants: SfxVariants = {};
  /** 這個 tick 要播的命中音效：tick 結尾一起播，才知道同一個 tick 裡有哪些聲音疊在一起 */
  let hits: HitSound[] = [];
  /** 暴風圈的風聲：場上有暴風圈時循環播放的那一個 */
  let wind: GameSound | null = null;
  /** 淡出中的風聲：left＝還剩幾個 tick，到 0 就清掉 */
  let fading: { sound: GameSound; left: number }[] = [];
  // 播完、被清掉的音效會在清單裡多留一幀，對它呼叫 pause、resume 會出錯，所以跳過
  const live = (keys: readonly string[]) => keys.flatMap((key) => scene.sound.getAll(key)).filter((s) => !s.pendingRemove);

  /** 播 assets/sfx/ 的一個檔，volume 是 0～1（開發模式記下播了哪個檔、在哪個 tick） */
  const playKey = (key: string, volume: number) => {
    if (inKo() && ![...KO_SFX, 'spider_ko'].includes(key)) return;
    scene.sound.play(key, { volume });
    scene.events.emit(SOUND_EVENT, key);
  };
  /** 播一個事件的音效：照順序輪流挑那一組的下一個檔 */
  const event = (name: SfxEvent, volume = SFX_EVENTS[name].gain) => playKey(nextKey(variants, name), volume);
  /** 播單獨一個檔的音效 */
  const sfx = (key: Sfx) => playKey(key, SFX_GAIN[key] ?? 1);

  /**
   * 風聲：場上有暴風圈（on）就循環播放（同時有好幾個也只播一個）；最後一個消失時淡出，淡完就清掉，之後再放 D 就開新的。
   * 淡出跟著 tick 走、不用 tween：tween 照牆上的時間跑，機器忙的時候和遊戲時間差很多
   */
  const tickWind = (on: boolean) => {
    const fadeTicks = ticks(SOUND.windFadeMs);
    fading = fading.filter((f) => {
      if (--f.left > 0) {
        f.sound.volume = f.left / fadeTicks;
        return true;
      }
      f.sound.destroy();
      return false;
    });
    if (on && !wind) {
      wind = scene.sound.add('storm', { loop: true });
      wind.play();
      scene.events.emit(SOUND_EVENT, 'storm');
    } else if (!on && wind) {
      fading.push({ sound: wind, left: fadeTicks });
      wind = null;
    }
  };

  return {
    playKey,
    event,
    sfx,
    tickWind,
    /** 命中音效：留到 tick 結尾 */
    hit: (s: HitSound) => void hits.push(s),
    /** tick 結尾：一起播這個 tick 的命中音效（同一個 tick 疊在一起的照混音規則改音量） */
    playHits: () => {
      for (const s of mixTick(hits)) event(s.event, s.volume);
      hits = [];
    },
    /** 停住現在的風聲這類長音效，回傳讓它們接著播的函式 */
    hush: () => {
      const all = live(LONG);
      all.forEach((s) => s.pause());
      return () => all.forEach((s) => s.pendingRemove || s.resume());
    },
    /** 風聲與音樂跟著關卡停住、繼續。不用 pauseAll：從暫停畫面回到大地圖不會有 RESUME，其他音效會一直停著 */
    pause: () => live([...LONG, ...MUSIC]).forEach((s) => s.pause()),
    resume: () => live([...LONG, ...MUSIC]).forEach((s) => s.resume()),
    /** 長音效連同淡出中的風聲一起清掉 */
    clear: () => {
      for (const key of LONG) scene.sound.removeByKey(key);
      wind = null;
      fading = [];
    },
  };
}
