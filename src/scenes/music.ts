import type Phaser from 'phaser';
import { MUSIC, MUSIC_GAIN, type Music } from '../data/tuning';

const URLS = import.meta.glob<string>('../../assets/music/*', { query: '?url', import: 'default', eager: true });
/** 解開的音樂一分鐘約 23 MB：記憶體裡只留最近用到的幾首 */
const KEEP = 3;
/** 用到的，最近的在後面 */
let kept: Music[] = [];
const pending = new Set<Music>();
/** 現在該播的那一首；還在下載時，載好了才播 */
let current: Music | undefined;

/** 先載好：之後要播就不用等。已經有的、正在載的不重載；載不到就沒有聲音，下次要播再試 */
export async function loadMusic(scene: Phaser.Scene, key: Music) {
  const { cache, sound } = scene;
  kept = [...kept.filter((k) => k !== key), key];
  while (kept.length > KEEP) cache.audio.remove(kept.shift()!);
  if (cache.audio.exists(key) || pending.has(key)) return;
  pending.add(key);
  // 不用場景的 loader：換了場景，它就不載了
  const song = await fetch(URLS[`../../assets/music/${key}.mp3`])
    .then((res) => res.arrayBuffer())
    .then((data) => (sound as Phaser.Sound.WebAudioSoundManager).context.decodeAudioData(data))
    .catch(() => undefined);
  pending.delete(key);
  if (!song || !kept.includes(key)) return;
  cache.audio.add(key, song);
  if (current !== key) return;
  void playMusic(scene, key);
  // 等的時候打開了暫停畫面：關掉才開始播
  if (scene.scene.isPaused('Stage')) sound.get(key).pause();
}

/** 換成這首音樂（同時只播一首），沒給就停掉。已經在播的接著播；停在暫停畫面裡、從那裡離開的，在這裡恢復 */
export async function playMusic(scene: Phaser.Scene, key: Music | undefined) {
  const { cache, sound } = scene;
  current = key;
  for (const other of MUSIC) if (other !== key) sound.removeByKey(other);
  if (!key) return;
  const arrived = loadMusic(scene, key);
  if (!cache.audio.exists(key)) return arrived;
  const now = sound.get(key);
  if (!now) sound.add(key, { loop: true, volume: MUSIC_GAIN[key] }).play();
  else if (now.isPaused) now.resume();
}
