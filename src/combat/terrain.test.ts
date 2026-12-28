import { describe, expect, test } from 'vitest';
import type { Box } from './hitbox';
import { footingAt, slide, solidsOf, wallsAt } from './terrain';

const box = (left: number, top: number, w: number, h: number): Box => ({ left, right: left + w, top, bottom: top + h });
/** 腳底中心在 (x, y)、寬 60 高 200 的身體 */
const body = (x: number, y: number) => box(x - 30, y - 200, 60, 200);

describe('挖空的地方換算成岩石', () => {
  const inside = (solids: Box[], x: number, y: number) => solids.filter((s) => s.left < x && x < s.right && s.top < y && y < s.bottom).length;

  test('挖空的地方沒有岩石，其他地方剛好蓋一層；洞裡留下的岩台也是岩石', () => {
    const solids = solidsOf({ width: 1000, height: 800, rooms: [[0, 100, 600, 500], [400, 300, 1000, 700]], rocks: [[450, 400, 550, 450]] });
    for (let x = 5; x < 1000; x += 10)
      for (let y = 5; y < 800; y += 10) {
        const open = ((x < 600 && y > 100 && y < 500) || (x > 400 && y > 300 && y < 700)) && !(x > 450 && x < 550 && y > 400 && y < 450);
        expect([x, y, inside(solids, x, y)]).toEqual([x, y, open ? 0 : 1]);
      }
  });

  test('地圖外面都是岩石：挖到邊緣也走不出去', () => {
    const solids = solidsOf({ width: 1000, height: 800, rooms: [[0, 0, 1000, 800]] });
    for (const [x, y] of [[-5, 400], [1005, 400], [500, -5], [500, 805]]) expect(inside(solids, x, y)).toBe(1);
  });
});

describe('碰到岩石就停住', () => {
  const floor = box(0, 1000, 500, 100);
  const next = box(500, 1000, 500, 100);

  test('往下停在地面、往上停在天花板、左右停在牆邊，並記下是哪一側', () => {
    expect(slide(body(100, 990), 0, 30, [floor])).toMatchObject({ dx: 0, dy: 10, down: true, up: false });
    expect(slide(body(100, 300), 0, -30, [box(0, 0, 500, 90)])).toMatchObject({ dy: -10, up: true, down: false });
    expect(slide(body(100, 1000), 30, 0, [box(140, 500, 50, 600)])).toMatchObject({ dx: 10, right: true });
    expect(slide(body(100, 1000), -30, 0, [box(0, 500, 60, 600)])).toMatchObject({ dx: -10, left: true });
  });

  test('走過兩塊岩石的接縫不會卡住', () => {
    const m = slide(body(465, 1000), 10, 1, [floor, next]);
    expect(m).toMatchObject({ dx: 10, dy: 0, right: false, down: true });
  });

  test('貼著牆往下掉，不會踩在牆的接縫上', () => {
    const wall = [box(130, 0, 50, 500), box(130, 500, 50, 500)];
    const m = slide(body(100, 495), 9.6, 20, wall);
    expect(m).toMatchObject({ dx: 0, dy: 20, right: true, down: false });
  });

  test('一步比岩石的厚度還遠，也不會穿過去', () => {
    expect(slide(body(100, 500), 0, 900, [box(0, 600, 500, 20)])).toMatchObject({ dy: 100, down: true });
    expect(slide(body(100, 500), 900, 0, [box(300, 0, 20, 600)])).toMatchObject({ dx: 170, right: true });
  });

  test('單向平台只從上面擋：往下落會站住，往上跳和左右都穿過去', () => {
    const ledge = { x: 0, top: 1000, w: 500 };
    expect(slide(body(100, 990), 0, 30, [], [ledge])).toMatchObject({ dy: 10, down: true, ledge });
    expect(slide(body(100, 1050), 0, -80, [], [ledge])).toMatchObject({ dy: -80, up: false });
    expect(slide(body(100, 1010), 5, 30, [], [ledge])).toMatchObject({ dx: 5, dy: 30, down: false, ledge: null });
  });

  test('岩石和單向平台一樣高時，算站在岩石上', () => {
    expect(slide(body(490, 995), 0, 10, [floor], [{ x: 500, top: 1000, w: 240 }])).toMatchObject({ down: true, ledge: null });
  });
});

describe('左右走得到哪、腳下是哪一塊', () => {
  test('同樣高度的岩石才算牆', () => {
    const solids = [box(0, 0, 100, 1000), box(900, 0, 100, 800), box(700, 900, 300, 100)];
    expect(wallsAt(solids, body(400, 900))).toEqual({ left: 100, right: 900 });
    expect(wallsAt(solids, body(400, 890))).toEqual({ left: 100, right: 900 });
    expect(wallsAt(solids, body(400, 950))).toEqual({ left: 100, right: 700 });
  });

  test('相連、一樣高的岩石算同一塊；斷開的、被牆擋住的不算', () => {
    const solids = [box(0, 1000, 300, 100), box(300, 1000, 300, 300), box(700, 1000, 300, 100)];
    expect(footingAt(body(200, 1000), solids)).toEqual({ x: 0, top: 1000, w: 600 });
    // 半個身體在外面也算踩著
    expect(footingAt(body(620, 1000), solids)).toEqual({ x: 0, top: 1000, w: 600 });
    expect(footingAt(body(200, 1000), [...solids, box(400, 700, 100, 300)])).toEqual({ x: 0, top: 1000, w: 400 });
    expect(footingAt(body(200, 900), solids)).toBeNull();
  });

  test('站在單向平台上，腳下就是那一塊', () => {
    const ledge = { x: 100, top: 1000, w: 240 };
    expect(footingAt(body(200, 1000), [], [ledge])).toEqual(ledge);
  });
});
