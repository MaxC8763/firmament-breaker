import { describe, expect, test } from 'vitest';
import { overlaps } from '../combat/hitbox';
import { footingAt, solidsOf } from '../combat/terrain';
import { DOOR, doorOf, doorOpen, FIRST_STAGE, levelStart, MAPS, nextEntry, numberOf, PLATFORM_THICKNESS, ROUTE, SPOTS, STAGES, widthOf, type MapData } from './maps';
import { ENEMIES, GROUND_Y, HERO, WORLD_WIDTH } from './tuning';

describe('關卡流程', () => {
  test('敵人全部 HP 歸零才開門', () => {
    expect(doorOpen([120, 0, 0])).toBe(false);
    expect(doorOpen([0, 0, 0])).toBe(true);
    // 死亡動畫播完、從場上移除的敵人不算
    expect(doorOpen([])).toBe(true);
  });

  test('走進門到下一張的入口，HP／MP 照離開時的值', () => {
    expect(nextEntry('door', { stage: 'test', map: 0, hp: 1000, mp: 0 }, { hp: 640, mp: 120 })).toEqual({ stage: 'test', map: 1, hp: 640, mp: 120 });
  });

  test('最後一張的門是關卡完成', () => {
    expect(nextEntry('door', { stage: 'test', map: STAGES.test.maps.length - 1, hp: 500, mp: 50 }, { hp: 500, mp: 50 })).toBeNull();
  });

  test('死亡重來：從這張的入口開始，HP 補滿，MP 是進入這張地圖時的值', () => {
    expect(nextEntry('death', { stage: 'test', map: 1, hp: 640, mp: 120 }, { hp: 0, mp: 300 })).toEqual({ stage: 'test', map: 1, hp: HERO.hpMax, mp: 120 });
  });

  test('從頭目前面開始的，死亡後回到頭目前面', () => {
    const entry = { stage: 'forest-1', map: 2, hp: 1000, mp: 0, boss: true } as const;
    expect(nextEntry('death', entry, { hp: 0, mp: 50 })).toEqual(entry);
  });

  test('從關卡開頭重來：同一關的第 1 張、HP 1000、MP 0', () => {
    expect(levelStart('test')).toEqual({ stage: 'test', map: 0, hp: HERO.hpMax, mp: 0 });
    expect(HERO.hpMax).toBe(1000);
  });
});

describe('地圖資料', () => {
  test('測試關就是那 3 張地圖', () => {
    expect(STAGES.test.maps).toBe(MAPS);
  });

  test('第 1 張就有一隻重甲兵；第 3 張照樣有', () => {
    const kinds = MAPS.map((m) => m.enemies.map((e) => e.kind));
    expect(kinds[0]).toEqual(['grunt', 'heavy', 'grunt']);
    expect(kinds[1]).toEqual(['gunner', 'grunt', 'grunt', 'gunner']);
    expect(kinds[2]).toEqual(['grunt', 'grunt', 'gunner', 'heavy']);
  });

  test('邂逅之森：平台、敵人、道具照關卡設計', () => {
    const layout = STAGES['forest-1'].maps.map((m) => ({
      platforms: m.platforms.map((p) => [p.x, GROUND_Y - p.top, p.w]),
      enemies: m.enemies.map((e) => `${e.kind} ${e.x}${e.y === undefined ? '' : ` 離地 ${GROUND_Y - e.y}`}`),
      items: m.items.map((i) => [i.kind, i.x, GROUND_Y - i.y]),
    }));
    expect(layout).toEqual([
      {
        platforms: [[1080, 200, 240], [1920, 200, 480], [2880, 200, 240]],
        enemies: ['slime 1100', 'slime 1500', 'horned_rabbit 2200', 'slime 2700', 'slime 2900', 'horned_rabbit 3300'],
        items: [['mp', 2160, 200], ['hp', 3000, 200]],
      },
      {
        platforms: [[720, 200, 480], [1200, 400, 240], [2040, 200, 240], [2280, 400, 480], [3000, 200, 480]],
        enemies: ['slime 1300', 'poison_slime 1600', 'horned_rabbit 2000', 'poison_slime 2600 離地 400', 'big_slime 3200'],
        items: [['hp', 1320, 400], ['mp', 2520, 400]],
      },
      {
        platforms: [[600, 200, 240], [1080, 400, 480]],
        enemies: ['slime 900', 'horned_rabbit 1300', 'poison_slime 1600', 'rabbit_chief 3300'],
        items: [['hp', 1320, 400], ['mp', 700, 200]],
      },
    ]);
  });

  test('邂逅之森第二關：平台、敵人（含異空柱與擬體）、道具照關卡設計；背景與音樂和第一關相同', () => {
    const { maps, music } = STAGES['forest-2'];
    const layout = maps.map((m) => ({
      platforms: m.platforms.map((p) => [p.x, GROUND_Y - p.top, p.w]),
      enemies: m.enemies.map((e) => `${e.kind} ${e.x}${e.mimic ? ' 擬體' : ''}`),
      items: m.items.map((i) => [i.kind, i.x, GROUND_Y - i.y]),
    }));
    expect(layout).toEqual([
      {
        platforms: [[840, 200, 480], [1680, 400, 240], [2400, 200, 480]],
        enemies: ['slime 1000', 'void_pillar 1700', 'horned_rabbit 2200', 'slime 2600 擬體', 'void_pillar 3100'],
        items: [['mp', 1080, 200], ['hp', 2640, 200]],
      },
      {
        platforms: [[1200, 200, 480], [1680, 400, 480], [2640, 200, 240], [2880, 400, 240]],
        enemies: ['poison_slime 2300', 'void_pillar 1900', 'horned_rabbit 1400 擬體', 'big_slime 2800', 'void_pillar 3200'],
        items: [['hp', 1800, 400], ['mp', 3000, 400]],
      },
      {
        platforms: [[480, 200, 480], [1200, 400, 240]],
        enemies: ['void_pillar 1100', 'slime 1400 擬體', 'poison_slime 1700 擬體', 'void_rabbit 3300'],
        items: [['mp', 720, 200], ['hp', 1320, 400]],
      },
    ]);
    for (const m of maps) expect(m.theme).toEqual(STAGES['forest-1'].maps[0].theme);
    expect(music).toBe(STAGES['forest-1'].music);
    expect(maps[2].arena).toEqual({ left: 1920, start: 2200, music: 'distorted_life' });
  });

  test('邂逅之森第三關：一張，左半邊沒有敵人，右半邊是史萊姆王的場地；整套紅黑的場景', () => {
    const { maps, music } = STAGES['forest-3'];
    expect(maps).toHaveLength(1);
    const [{ platforms, enemies, items, arena, theme }] = maps;
    // 場地左右各一個，以場地中央對稱
    expect(platforms).toEqual([
      { x: 720, top: GROUND_Y - 200, w: 480 },
      { x: 2160, top: GROUND_Y - 280, w: 480 },
      { x: 3120, top: GROUND_Y - 280, w: 480 },
    ]);
    expect(enemies).toEqual([{ kind: 'slime_king', x: 3200 }]);
    expect(items).toEqual([{ kind: 'hp', x: 960, y: GROUND_Y - 200 }, { kind: 'mp', x: 1320, y: GROUND_Y }]);
    expect(arena).toEqual({ left: 1920, start: 2200, music: 'distorted_life' });
    expect(music).toBe('obsidian_pulse');
    expect(theme).toMatchObject({ far: 'forest_void_far', mid: 'forest_void_mid', ground: 'forest_void', props: 'forest_void_props', painted: true });
  });

  test.each(['forest-1', 'forest-2', 'forest-3'] as const)('%s：頭目在場地裡，入口在場地外；森林裡只有史萊姆王的場地有平台', (stage) => {
    const { arena, enemies, platforms } = STAGES[stage].maps.at(-1)!;
    const boss = enemies.find((e) => 'boss' in ENEMIES[e.kind])!;
    expect(boss.x).toBeGreaterThan(arena!.start);
    expect(arena!.start).toBeGreaterThan(arena!.left);
    if (stage !== 'forest-3') for (const p of platforms) expect(p.x + p.w).toBeLessThanOrEqual(arena!.left);
  });

  test('大地圖：每一關剛好一個點，點上的數字每個地區從 1 開始', () => {
    expect(SPOTS).toHaveLength(ROUTE.length);
    expect(ROUTE.map(numberOf)).toEqual([1, 2, 3, 1, 1]);
  });

  test('平台上的敵人真的站在某個平台的上緣；有頭目場地的地圖沒有', () => {
    const maps: MapData[] = Object.values(STAGES).flatMap((s) => s.maps);
    // 礦山的敵人也會站在岩石上，在 mineCourse.test.ts 檢查
    for (const { enemies, platforms, arena } of maps.filter((m) => !m.cave))
      for (const { x, y } of enemies) {
        if (y === undefined) continue;
        expect(platforms.some((p) => p.top === y && p.x < x && x < p.x + p.w)).toBe(true);
        expect(arena).toBeUndefined();
      }
  });

  test('手繪的平台只有 480 和 240 兩種寬度', () => {
    for (const { theme, platforms } of Object.values(STAGES).flatMap((s) => s.maps)) {
      if (!theme.painted) continue;
      for (const p of platforms) expect([240, 480]).toContain(p.w);
    }
  });

  test('擺設不擋住出口的門', () => {
    for (const { props = [] } of Object.values(STAGES).flatMap((s) => s.maps)) {
      for (const p of props) expect(p.x).toBeLessThan(DOOR.x - DOOR.w);
    }
  });

  test('薩爾吉亞：一張 3840 寬的平地，沒有敵人也沒有門，有自己的音樂', () => {
    const { name, region, music, maps } = STAGES.salgia;
    expect({ name, region, music }).toEqual({ name: '薩爾吉亞', region: 'salgia', music: 'rabbit_revel' });
    expect(maps).toHaveLength(1);
    expect(maps[0]).toMatchObject({ town: true, noDoor: true, platforms: [], enemies: [], items: [] });
    expect(widthOf(maps[0])).toBe(3840);
  });

  test('練習場：一個畫面寬，只有木樁，MP 一直是滿的，音樂接著鎮上的播；不在大地圖上', () => {
    const { region, music, maps } = STAGES['salgia-practice'];
    expect({ region, music }).toEqual({ region: 'salgia', music: STAGES.salgia.music });
    expect(maps).toHaveLength(1);
    expect(maps[0]).toMatchObject({ width: 1920, noDoor: true, fullMp: true, platforms: [], enemies: [{ kind: 'dummy' }], items: [] });
    expect(ROUTE).not.toContain('salgia-practice');
  });

  test('房屋與擺設都有圖', () => {
    const images = Object.keys(import.meta.glob('../../assets/town/*'));
    for (const id of ['salgia', 'salgia-practice'] as const) for (const [art] of STAGES[id].maps[0].decor!) expect(images).toContain(`../../assets/town/${art}.webp`);
  });

  test('森林的關卡和測試關都是 3840 寬，也不是城鎮', () => {
    for (const stage of ['forest-1', 'forest-2', 'forest-3', 'test'] as const)
      for (const map of STAGES[stage].maps as MapData[]) {
        expect(widthOf(map)).toBe(WORLD_WIDTH);
        expect(map.town).toBeUndefined();
      }
  });

  test('正式站從邂逅之森開始', () => {
    expect(FIRST_STAGE).toBe('forest-1');
  });

  test('跳躍挑戰：摔到地面的哪裡，回起點的路牌都在 800 以內（鏡頭看得到 3200）', () => {
    const { width, signs, npcs } = STAGES['salgia-jump'].maps[0] as MapData;
    const stops = [HERO.startX, ...signs!, width! - 24];
    for (const [i, x] of stops.entries()) if (i) expect(x - stops[i - 1]).toBeLessThanOrEqual(1600);
    // 不和找少年說話的地方重疊
    expect(signs![0] - npcs![0].x).toBeGreaterThan(400);
  });

  test('每一張的道具都站在地面或平台的上緣，平台不蓋到門', () => {
    for (const { maps } of Object.values(STAGES))
      for (const map of maps as MapData[]) {
        // 礦山不是平地，在下面另外檢查
        if (map.cave) continue;
        if (!('noDoor' in map)) for (const p of map.platforms) expect(p.x + p.w).toBeLessThanOrEqual(DOOR.x - DOOR.w / 2);
        for (const i of map.items) expect(i.y === GROUND_Y || map.platforms.some((p) => p.top === i.y && p.x < i.x && i.x < p.x + p.w)).toBe(true);
      }
  });

  test('礦山：入口、門、道具都踩在岩石或單向平台上，平台和道具不會蓋到門', () => {
    for (const map of STAGES['mine-1'].maps as MapData[]) {
      const solids = solidsOf({ width: widthOf(map), ...map.cave! });
      const at = ({ x, y }: { x: number; y: number }) => footingAt({ left: x - 30, right: x + 30, top: y - 200, bottom: y }, solids, map.platforms);
      const door = doorOf(map);
      for (const p of [map.cave!.start, door, ...map.items]) expect(at(p)).not.toBeNull();
      const frame = { left: door.x - DOOR.w / 2, right: door.x + DOOR.w / 2, top: door.y - DOOR.h, bottom: door.y };
      for (const p of map.platforms) expect(overlaps(frame, { left: p.x, right: p.x + p.w, top: p.top, bottom: p.top + PLATFORM_THICKNESS })).toBe(false);
      // 門後面是空的，不會嵌在岩石裡
      expect(solids.some((s) => overlaps(frame, s))).toBe(false);
    }
  });

  test('3 張地圖，每張 3–5 個平台：離地 200 或 400、寬是 240 的倍數、不蓋到門', () => {
    expect(MAPS).toHaveLength(3);
    for (const map of MAPS) {
      expect(map.platforms.length).toBeGreaterThanOrEqual(3);
      expect(map.platforms.length).toBeLessThanOrEqual(5);
      for (const p of map.platforms) {
        expect([200, 400]).toContain(GROUND_Y - p.top);
        expect(p.w % 240).toBe(0);
        expect(p.x + p.w).toBeLessThanOrEqual(DOOR.x - DOOR.w / 2);
      }
    }
  });
});
