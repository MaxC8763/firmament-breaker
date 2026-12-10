import { expect, test } from 'vitest';
import { compareBody, loadSource, MAX_EDGE, MAX_MAE } from './bake.mjs';

test('束身用素材的射程重畫，和素材的原圖一致；時間差一格就對不上', async () => {
  const src = await loadSource();
  const same = compareBody(src, 'body_phase_0');
  expect(same.mae).toBeLessThanOrEqual(MAX_MAE);
  expect(same.edge).toBeLessThanOrEqual(MAX_EDGE);

  const region = src.timeline.regions.body_phase_0;
  const late = { ...src, timeline: { regions: { body_phase_0: { ...region, sourceFrame: region.sourceFrame + 1 } } } };
  expect(compareBody(late, 'body_phase_0').mae).toBeGreaterThan(MAX_MAE * 3);
}, 30_000);
