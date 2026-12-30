import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../services/storage';
import { Analytics, RECENT_MAX } from './analytics';

const saved = async (store: MemoryStore) => JSON.parse((await store.get('analytics'))!);

describe('Analytics', () => {
  beforeEach(() => void vi.spyOn(console, 'info').mockImplementation(() => {}));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('writes every event to the console and to the local summary', async () => {
    const store = new MemoryStore();
    const a = await Analytics.load(store);
    a.track('level_start', { level: 3 });
    a.track('level_fail', { level: 3, uncovered: 64 });
    a.track('album_open');
    expect(console.info).toHaveBeenCalledTimes(3);
    const { totals, recent } = await saved(store);
    expect(totals).toEqual({ level_start: 1, level_fail: 1, album_open: 1 });
    expect(recent.map(({ at: _, ...e }: { at: string }) => e)).toEqual([
      { event: 'level_start', level: 3 },
      { event: 'level_fail', level: 3, uncovered: 64 },
      { event: 'album_open' },
    ]);
    expect(recent[0].at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  });

  it('goes on counting after a reload', async () => {
    const store = new MemoryStore();
    (await Analytics.load(store)).track('level_start', { level: 1 });
    (await Analytics.load(store)).track('level_start', { level: 1 });
    const { totals, recent } = await saved(store);
    expect(totals.level_start).toBe(2);
    expect(recent).toHaveLength(2);
  });

  it('keeps the list short and the totals complete', async () => {
    const store = new MemoryStore();
    const a = await Analytics.load(store);
    for (let i = 1; i <= RECENT_MAX + 5; i++) a.track('level_start', { level: i });
    const { totals, recent } = await saved(store);
    expect(totals.level_start).toBe(RECENT_MAX + 5);
    expect(recent).toHaveLength(RECENT_MAX);
    expect(recent.at(-1).level).toBe(RECENT_MAX + 5);
  });

  it.each(['', '{oops', '[]', 'null', '7', '{"version":9,"totals":{"level_start":5}}', '{"version":1}', '{"version":1,"totals":[],"recent":{}}', '{"version":1,"totals":{"level_start":"x","junk":4},"recent":[null,3,{"event":"junk"}]}'])(
    'starts from zero with a damaged summary: %s',
    async (json) => {
      const store = new MemoryStore();
      await store.set('analytics', json);
      (await Analytics.load(store)).track('level_start', { level: 1 });
      const { totals, recent } = await saved(store);
      expect(totals).toEqual({ level_start: 1 });
      expect(recent).toHaveLength(1);
    },
  );

  it('sends nothing anywhere', async () => {
    const out = vi.fn();
    vi.stubGlobal('fetch', out);
    vi.stubGlobal('XMLHttpRequest', out);
    vi.stubGlobal('navigator', { sendBeacon: out });
    (await Analytics.load(new MemoryStore())).track('level_complete', { level: 1 });
    expect(out).not.toHaveBeenCalled();
  });
});
