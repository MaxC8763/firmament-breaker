import Phaser from 'phaser';

/** 鍵帽的大小與顏色：和暫停畫面的按鍵同一套淡藍色 */
const CAP = { size: 51, pad: 14, gap: 9, radius: 9, face: 0xdaefff, edge: 0x123561, shadow: 0x629bc9 };

/** 和暫停畫面的內文同一套字型：電腦裡已有的，不附字型檔 */
const FONT = '"Noto Sans CJK TC", "Microsoft JhengHei", sans-serif';

/** 亮起來的鍵帽 */
const LIT = 0xffd84a;

/** 換每個鍵帽的顏色：lit 照順序，按著的亮起來。每個鍵帽是陰影、底、字三個物件 */
export function lightCaps(row: Phaser.GameObjects.Container, lit: boolean[]) {
  lit.forEach((on, i) => (row.list[i * 3 + 1] as Phaser.GameObjects.Rectangle).setFillStyle(on ? LIT : CAP.face));
}

/** 一行按鍵提示：左邊鍵帽、右邊文字。(x, y) 是第一個鍵帽的左上角 */
export function keyHint(scene: Phaser.Scene, x: number, y: number, keys: string[], text: string): Phaser.GameObjects.Container {
  const row = scene.add.container(x, y);
  const middle = CAP.size / 2;
  let left = 0;
  for (const key of keys) {
    const arrow = '←→↑↓'.includes(key);
    const name = scene.add
      .text(0, middle, key, { fontFamily: arrow ? FONT : 'Arial, sans-serif', fontStyle: arrow ? '900' : 'bold', fontSize: arrow ? '33px' : '27px', color: '#123561' })
      .setOrigin(0.5);
    // 一個字的鍵帽是正方形，ENTER 這種長的照字寬
    const width = key.length === 1 ? CAP.size : name.width + CAP.pad * 2;
    name.setX(left + width / 2);
    const cap = (dy: number, color: number) => scene.add.rectangle(left, dy, width, CAP.size, color).setOrigin(0).setRounded(CAP.radius);
    row.add([cap(5, CAP.shadow), cap(0, CAP.face).setStrokeStyle(3, CAP.edge), name]);
    left += width + CAP.gap;
  }
  row.add(scene.add.text(left + 6, middle, text, { fontFamily: FONT, fontStyle: 'bold', fontSize: '30px', color: '#ffffff', stroke: '#1b1b1b', strokeThickness: 6 }).setOrigin(0, 0.5));
  return row;
}
