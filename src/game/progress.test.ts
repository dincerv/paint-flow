import { describe, expect, it, vi } from 'vitest';
import { tiny } from '../core/testLevels';
import { MemoryStore } from '../services/storage';
import { Progress } from './progress';

const levels = [tiny({ id: 'a' }), tiny({ id: 'b' }), tiny({ id: 'c' })];

describe('Progress', () => {
  it('starts with only the first level unlocked', async () => {
    const p = await Progress.load(new MemoryStore(), levels);
    expect([0, 1, 2].map((i) => p.isUnlocked(i))).toEqual([true, false, false]);
    expect(p.current()).toBe(0);
  });

  it('unlocks the next level on completion and persists it', async () => {
    const store = new MemoryStore();
    const p = await Progress.load(store, levels);
    await p.complete(0);
    expect(p.isUnlocked(1)).toBe(true);
    expect(p.current()).toBe(1);

    const reloaded = await Progress.load(store, levels);
    expect(reloaded.isCompleted(0)).toBe(true);
    expect(reloaded.completedCount).toBe(1);
  });

  it.each(['{not json', '', 'null', '[]', '7', '"x"', '{}', '{"version":9,"completed":["a"]}', '{"version":1}', '{"version":1,"completed":"abc"}', '{"version":1,"completed":[null,3,{}],"days":4}'])(
    'starts fresh from the broken save %s, and can save again',
    async (save) => {
      const store = new MemoryStore();
      await store.set('progress', save);
      const p = await Progress.load(store, levels);
      expect([p.completedCount, p.current()]).toEqual([0, 0]);
      await p.complete(0);
      expect((await Progress.load(store, levels)).isCompleted(0)).toBe(true);
    },
  );

  it('keeps what is good in a damaged save', async () => {
    const store = new MemoryStore();
    await store.set('progress', '{"version":1,"completed":["a",null,"gone"],"days":{"a":"yesterday"}}');
    const p = await Progress.load(store, levels);
    expect([p.completedCount, p.isUnlocked(1), p.day(0)]).toEqual([1, true, undefined]);
  });

  it('remembers the day a postcard was collected, and keeps it when the level is played again', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 23, 30) });
    const store = new MemoryStore();
    await (await Progress.load(store, levels)).complete(0);
    vi.setSystemTime(new Date(2027, 0, 3));
    const p = await Progress.load(store, levels);
    await p.complete(0);
    expect([p.day(0), p.day(1)]).toEqual(['2026-12-28', undefined]);
    vi.useRealTimers();
  });

  it('points at the last level once everything is done', async () => {
    const p = await Progress.load(new MemoryStore(), levels);
    for (const i of [0, 1, 2]) await p.complete(i);
    expect(p.current()).toBe(2);
  });
});
