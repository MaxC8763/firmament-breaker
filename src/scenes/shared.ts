import Phaser from 'phaser';
import type { DialogueId } from '../data/dialogue';

// 各個場景共用的小工具。不匯入任何場景，誰都可以用

/** 命中時發給開發模式的事件：(雜兵, 結果, 這一段的傷害, 攻擊實例) */
export const HIT_EVENT = 'hit';
/** 播音效時發給開發模式的事件：(音效的鍵) */
export const SOUND_EVENT = 'sound';
/** 飛劍轉向時十字閃光的圖（atlas 的格名） */
export const FLASH_FRAME = 'effects/s_flash/s_flash_00';
/** 融化的動畫：哪一組圖、第一格畫成多高 */
export const MELT = { group: 'enemies/void_melt/melt', height: 300 };

/** 記在 registry：開發模式從網址或選關清單進的關卡，過關不記進度。從大地圖進關卡時關掉 */
export const PRACTICE_KEY = 'practice';
/** 記在 registry，只有開發模式開得了：打過的關、不記進度的關，初遇的台詞也照樣播 */
export const FIRST_TALK_KEY = 'firstTalk';
/** 這次開遊戲播過的對話：死亡重來、再進同一關都不重播 */
export const played = new Set<DialogueId>();
/** 這次開遊戲和每位居民說過幾次話：每次換下一段 */
export const talked = new Map<string, number>();
/** 忘掉播過的對話，下一次進關卡當成第一次來 */
export function forgetTalks() {
  played.clear();
  talked.clear();
}

/**
 * 按一下 code 就呼叫 fn，同一個按鍵事件只處理一次：Phaser 4.2.1 的鍵盤外掛在同一幀收到下一個按鍵時，
 * 會把這一幀已經處理過的按鍵事件從頭重播。開關暫停畫面的鍵、選單的鍵、作弊鍵共用這份記錄，一次按鍵不會被處理兩次。
 * 按鍵在場景關閉時連同監聽一起移除
 */
const handledKeys = new WeakSet<KeyboardEvent>();
export function onKey(scene: Phaser.Scene, code: number, fn: () => void) {
  scene.input.keyboard!.addKey(code).on(Phaser.Input.Keyboard.Events.DOWN, (_key: Phaser.Input.Keyboard.Key, event: KeyboardEvent) => {
    // 換場景時還按著的鍵會一直重複送出，在新場景裡不算按了一下
    if (event.repeat || handledKeys.has(event)) return;
    handledKeys.add(event);
    fn();
  });
}

/** 換場淡出、淡入各多久 */
export const FADE_MS = 400;
/** 畫面淡到全黑，再做 then */
export function fadeOut(scene: Phaser.Scene, then: () => void) {
  scene.cameras.main.fadeOut(FADE_MS).once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, then);
}

/** 畫面上的字：多大、黑邊多粗（0 是沒有） */
export const textStyle = (size: number, stroke = 0, color = '#ffffff') => ({ fontFamily: 'sans-serif', fontSize: `${size}px`, color, ...(stroke && { stroke: '#1b1b1b', strokeThickness: stroke }) });

/** 疊在關卡上面的視窗與對話播的音效；開發模式和關卡的音效記在一起 */
export function playUi(scene: Phaser.Scene, sfx: string) {
  scene.sound.play(sfx);
  scene.scene.get('Stage').events.emit(SOUND_EVENT, sfx);
}

/** 從疊在關卡上面的視窗回大地圖；沒打完的不記進度 */
export function quitToMap({ scene }: Phaser.Scene) {
  scene.stop('Stage');
  scene.start('WorldMap');
}
