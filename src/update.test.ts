import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { reloadIfStale, versioned } from './update';

const reload = vi.fn();
const server = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))));
beforeEach(() => {
  const stored = new Map<string, string>();
  reload.mockClear();
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
});
afterEach(() => void vi.unstubAllGlobals());

describe('開遊戲時檢查新版', () => {
  test('已經是最新：不重新載入，而且不看快取', async () => {
    server({ commit: 'a' });
    expect(await reloadIfStale('a')).toBe(false);
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/version\.json$/), expect.objectContaining({ cache: 'no-store' }));
    expect(reload).not.toHaveBeenCalled();
  });

  test('有新版：重新載入一次；載回來還是舊的就照常玩，不會一直重來；之後又有更新的再試', async () => {
    server({ commit: 'b' });
    expect(await reloadIfStale('a')).toBe(true);
    expect(await reloadIfStale('a')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    server({ commit: 'c' });
    expect(await reloadIfStale('a')).toBe(true);
  });

  test('連不上、內容不對、瀏覽器不給存：照常玩', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
    expect(await reloadIfStale('a')).toBe(false);
    server({});
    expect(await reloadIfStale('a')).toBe(false);
    server({ commit: 'b' });
    vi.stubGlobal('sessionStorage', undefined);
    expect(await reloadIfStale('a')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  test('開發時沒有版本：不檢查，網址也不變', async () => {
    server({ commit: 'b' });
    expect(await reloadIfStale('')).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect([versioned('atlas.png', ''), versioned('atlas.png', 'a')]).toEqual(['atlas.png', 'atlas.png?v=a']);
  });
});
