import { expect, test } from 'vitest';
import { newItem, RESPAWN_MS, tickItem } from './items';
import { STAGES, type MapData } from './maps';
import { GROUND_Y, ticks } from './tuning';

const N = ticks(RESPAWN_MS);

test('會再生的道具：吃掉後 5 秒不在，之後長回來；不在的時候碰到不算吃', () => {
  expect(RESPAWN_MS).toBe(5000);
  const item = newItem();
  expect(tickItem(item, false, true)).toBeNull();
  expect(tickItem(item, true, true)).toBe('eat');
  for (let t = 1; t < N; t++) expect(tickItem(item, true, true)).toBeNull();
  expect(tickItem(item, false, true)).toBe('back');
  expect(tickItem(item, true, true)).toBe('eat');
});

test('不呼叫就不計時：暫停與對話中關卡的 tick 停住，時間也停住', () => {
  const item = newItem();
  tickItem(item, true, true);
  const left = item.gone;
  tickItem(item, false, true);
  expect(item.gone).toBe(left - 1);
});

test('其他關卡的道具吃掉就沒了', () => {
  const item = newItem();
  expect(tickItem(item, true, false)).toBe('eat');
  for (let t = 0; t < N * 3; t++) expect(tickItem(item, true, false)).toBeNull();
});

test('只有跳躍挑戰會再生：每個平台一瓶 MP 藥水，地面每 1500 px 一瓶，沒有 HP 藥水', () => {
  for (const [id, { maps }] of Object.entries(STAGES))
    for (const map of maps as MapData[]) expect(!!map.respawn).toBe(id === 'salgia-jump');
  const { items, platforms } = STAGES['salgia-jump'].maps[0];
  expect(items.every((i) => i.kind === 'mp')).toBe(true);
  for (const p of platforms) expect(items.filter((i) => i.y === p.top && p.x < i.x && i.x < p.x + p.w)).toHaveLength(1);
  expect(items.filter((i) => i.y === GROUND_Y).map((i) => i.x)).toEqual([1500, 3000, 4500, 6000, 7500, 9000, 10500]);
});
