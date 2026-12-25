// 合成暫停畫面的四個音效，寫進 assets/sfx/：node tools/sfx/pause.mjs
// 要換聲音就改下面的音符：hz 音高、at 幾秒後響、decay 幾秒後聲音剩下 1/e、gain 大小
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const RATE = 44100;
const A4 = 440;
const C5 = 523.25;
const E5 = 659.26;
const G5 = 783.99;

const SOUNDS = {
  // 打開：往上兩聲
  pause_open: { sec: 0.65, notes: [{ hz: A4, at: 0, decay: 0.12, gain: 0.15 }, { hz: E5, at: 0.09, decay: 0.15, gain: 0.15 }] },
  // 方向鍵：很短的一下
  pause_move: { sec: 0.2, notes: [{ hz: E5, at: 0, decay: 0.035, gain: 0.19 }] },
  // 按 Z：三個音疊成的和音
  pause_select: { sec: 0.8, notes: [{ hz: C5, at: 0, decay: 0.16, gain: 0.1 }, { hz: E5, at: 0.05, decay: 0.16, gain: 0.09 }, { hz: G5, at: 0.1, decay: 0.18, gain: 0.09 }] },
  // 離開：往下兩聲
  pause_close: { sec: 0.6, notes: [{ hz: E5, at: 0, decay: 0.1, gain: 0.14 }, { hz: A4, at: 0.09, decay: 0.13, gain: 0.15 }] },
};
/** 鈴聲的泛音：頻率的倍數、大小、衰減快幾倍 */
const PARTIALS = [[1, 1, 1], [2, 0.12, 2]];
/** 幾秒內從 0 升到最大：越久越柔和 */
const ATTACK = 0.012;
const FADE = 0.03;

const sample = ({ sec, notes }, t) => {
  let v = 0;
  for (const { hz, at, decay, gain } of notes) {
    const s = t - at;
    if (s < 0) continue;
    for (const [mul, size, faster] of PARTIALS) v += gain * size * Math.sin((Math.PI / 2) * Math.min(1, s / ATTACK)) ** 2 * Math.exp((-s * faster) / decay) * Math.sin(2 * Math.PI * hz * mul * s);
  }
  // 結尾淡到 0，不會有爆音
  return v * Math.min(1, (sec - t) / FADE);
};

/** 單聲道 16 位元的 WAV */
function wav(sound) {
  const n = Math.round(sound.sec * RATE);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(sound, i / RATE))) * 32767), 44 + i * 2);
  return b;
}

for (const [name, sound] of Object.entries(SOUNDS)) writeFileSync(path.join(import.meta.dirname, '../../assets/sfx', `${name}.wav`), wav(sound));
