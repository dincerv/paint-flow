import { describe, expect, it } from 'vitest';
import { forecast, landings, nextFireIn } from './forecast';
import { createGame, step, tapQueue } from './sim';
import { tiny } from './testLevels';

/** Play on without tapping until the belt is empty; returns the cells that got painted. */
function runOut(s: ReturnType<typeof createGame>): number[] {
  const cells: number[] = [];
  while (s.status === 'playing' && s.belt.length + s.launching.length > 0) for (const e of step(s)) if (e.type === 'fire') cells.push(e.cell);
  return cells;
}

describe('forecast', () => {
  it('foretells exactly what then happens, without touching the game', () => {
    const s = createGame(tiny());
    const before = structuredClone(s);
    const f = forecast(s, { kind: 'queue', col: 0 })!;
    expect(s).toEqual(before);
    expect(f.cells.length + f.left).toBe(f.ammo);

    tapQueue(s, 0);
    expect(runOut(s)).toEqual(f.cells);
    if (f.end === 'tray') expect(s.tray[0]?.ammo).toBe(f.left);
  });

  it('says when a bucket would come back to a full tray', () => {
    const s = createGame(tiny({ traySlots: 1 }));
    expect(forecast(s, { kind: 'queue', col: 0 })!.end).toBe('tray');
    tapQueue(s, 0);
    runOut(s);
    const f = forecast(s, { kind: 'queue', col: 1 })!;
    expect(f).toMatchObject({ end: 'no-room' });
    tapQueue(s, 1);
    runOut(s);
    expect(s.status).toBe('lost');
  });

  it('explains a tray that looks empty: buckets on the belt come back to it first', () => {
    const s = createGame(tiny({ traySlots: 1 }));
    tapQueue(s, 0);
    const back = landings(s);
    expect(back).toEqual([{ bucketId: s.belt[0].bucket.id, slot: 0, color: 0 }]);
    expect(s.tray).toEqual([null]); // still free to look at

    const f = forecast(s, { kind: 'queue', col: 1 })!;
    expect(f.end).toBe('no-room');
    expect(f.landings).toEqual(back);
  });

  it('knows the slot of every bucket that comes back', () => {
    const s = createGame(tiny());
    tapQueue(s, 0);
    tapQueue(s, 1);
    const back = landings(s);
    expect(back.length).toBeGreaterThan(0);
    runOut(s);
    expect(s.tray.flatMap((b, slot) => (b ? [{ bucketId: b.id, slot, color: b.color }] : []))).toEqual(back);
  });

  it('has nothing to say about empty columns, empty slots and a full belt', () => {
    expect(forecast(createGame(tiny()), { kind: 'queue', col: 5 })).toBeNull();
    expect(forecast(createGame(tiny()), { kind: 'tray', slot: 0 })).toBeNull();
    const s = createGame(tiny({ beltCapacity: 1 }));
    tapQueue(s, 0);
    expect(forecast(s, { kind: 'queue', col: 1 })).toBeNull();
  });
});

describe('nextFireIn', () => {
  it('counts the stations to the next hit', () => {
    const s = createGame(tiny());
    expect(nextFireIn(s, 5)).toBe(6); // empty belt
    tapQueue(s, 0); // color 0 is in rows 0 and 1; going up the left side, row 1 is the 4th station
    const d = nextFireIn(s, 10);
    let ticks = 0;
    while (!step(s).some((e) => e.type === 'fire')) ticks++;
    expect(ticks + 1).toBe(d);
    expect(d).toBe(4);
  });
});
