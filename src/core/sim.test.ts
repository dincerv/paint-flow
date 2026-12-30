import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { autoplay } from './autoplay';
import { validateLevel } from './level';
import { createRng } from './rng';
import { solveLevel } from './solver';
import { createGame, firstUnpainted, paintedShare, rescue, RESCUE_SLOTS, step, tapQueue, tapTray } from './sim';
import { tiny } from './testLevels';
import { getTrack } from './track';
import type { GameEvent, GameState } from './types';

const fires = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'fire' ? [e.cell] : []));

/** Step until an event of the given type appears; returns all events and the number of steps. */
function runUntil(s: GameState, type: GameEvent['type'], max = 500) {
  const events: GameEvent[] = [];
  for (let n = 1; n <= max; n++) {
    events.push(...step(s));
    if (events.some((e) => e.type === type)) return { events, steps: n };
  }
  throw new Error(`no '${type}' event within ${max} steps`);
}

describe('createGame', () => {
  it('builds state from a level', () => {
    const s = createGame(tiny());
    expect(s.remaining).toBe(20);
    expect(s.loopLength).toBe(24);
    expect(s.tray).toEqual([null, null, null, null, null]);
    expect(s.queue.map((c) => c.map((b) => b.id))).toEqual([[0], [1]]);
    expect(s.painted.filter(Boolean)).toHaveLength(5); // void row counts as transparent
  });

  it('rejects invalid levels', () => {
    expect(() => createGame(tiny({ queue: [[{ color: 0, ammo: 20 }], [{ color: 1, ammo: 10 }]] }))).toThrow(/20 ammo/);
  });
});

describe('tapping', () => {
  it('launches only the front bucket of a column and enters the belt at once', () => {
    const s = createGame(tiny({ queue: [[{ color: 0, ammo: 10 }, { color: 1, ammo: 10 }], []] }));
    const res = tapQueue(s, 0);
    expect(res).toEqual({
      ok: true,
      events: [
        { type: 'launch', bucketId: 0, from: 'queue', index: 0 },
        { type: 'enter', bucketId: 0 },
      ],
    });
    expect(s.queue[0].map((b) => b.id)).toEqual([1]);
    expect(s.belt).toEqual([{ bucket: { id: 0, color: 0, ammo: 10 }, pos: 0 }]);
  });

  it('reports empty columns and tray slots', () => {
    const s = createGame(tiny());
    tapQueue(s, 0);
    expect(tapQueue(s, 0)).toEqual({ ok: false, reason: 'empty' });
    expect(tapTray(s, 2)).toEqual({ ok: false, reason: 'empty' });
  });

  it('enforces belt capacity', () => {
    const s = createGame(tiny({ beltCapacity: 1 }));
    expect(tapQueue(s, 0).ok).toBe(true);
    expect(tapQueue(s, 1)).toEqual({ ok: false, reason: 'belt-full' });
  });

  it('holds a second bucket at the entry until there is a gap', () => {
    const s = createGame(tiny());
    tapQueue(s, 0);
    const res = tapQueue(s, 1);
    expect(res.ok && res.events.map((e) => e.type)).toEqual(['launch']);
    expect(s.launching.map((b) => b.id)).toEqual([1]);

    step(s); // first bucket at pos 1: still too close (spacing 2)
    expect(s.launching).toHaveLength(1);
    const events = step(s); // first bucket at pos 2: gap is clear
    expect(events).toContainEqual({ type: 'enter', bucketId: 1 });
    expect(s.belt.map((b) => b.pos)).toEqual([2, 0]);
  });
});

describe('firing', () => {
  it('fires only when the first unpainted cell on the line matches', () => {
    const s = createGame(tiny());
    tapQueue(s, 1); // color 1 enters at the bottom-left, moving up the left side
    const events = [step(s), step(s), step(s), step(s)].flat();
    // row 4 is void (nothing), rows 3 & 2 are color 1 (fire), row 1 starts with color 0 (blocked)
    expect(fires(events)).toEqual([15, 10]);
    expect(s.belt[0].bucket.ammo).toBe(8);
    expect(events.find((e) => e.type === 'fire')).toEqual({
      type: 'fire', bucketId: 1, pos: 2, cell: 15, color: 1, ammoLeft: 9,
    });
  });

  it('treats painted and void cells as transparent', () => {
    const s = createGame(tiny());
    const topCol0 = getTrack(5)[5 + 2].ray; // [0, 5, 10, 15, 20]
    expect(firstUnpainted(s, topCol0)).toBe(0);
    s.painted[0] = s.painted[5] = true;
    expect(firstUnpainted(s, topCol0)).toBe(10);
    const leftRow4 = getTrack(5)[1].ray; // whole row is void
    expect(firstUnpainted(s, leftRow4)).toBe(-1);
  });

  it('sends a bucket with ammo left to the tray after exactly one loop', () => {
    const s = createGame(tiny());
    tapQueue(s, 0);
    const { events, steps } = runUntil(s, 'tray');
    expect(steps).toBe(24);
    expect(fires(events)).toEqual([5, 0, 1, 2, 3, 4, 9]);
    expect(events.at(-1)).toEqual({ type: 'tray', bucketId: 0, slot: 0 });
    expect(s.tray[0]).toEqual({ id: 0, color: 0, ammo: 3 });
    expect(s.belt).toEqual([]);
  });

  it('re-launches from the tray and pops at 0 ammo', () => {
    const s = createGame(tiny());
    tapQueue(s, 0);
    runUntil(s, 'tray');
    expect(tapTray(s, 0).ok).toBe(true);
    expect(s.tray[0]).toBeNull();
    const { events } = runUntil(s, 'pop');
    expect(fires(events)).toEqual([6, 7, 8]);
    expect(events.at(-1)).toEqual({ type: 'pop', bucketId: 0, pos: 10 });
    expect(s.belt).toEqual([]);
    expect(s.painted.slice(0, 10).every(Boolean)).toBe(true);
  });
});

describe('win and lose', () => {
  it('loses when a bucket must go to the tray but the tray is full', () => {
    const s = createGame(tiny({ traySlots: 1 }));
    tapQueue(s, 0);
    runUntil(s, 'tray'); // tray now full
    tapQueue(s, 1);
    const { events } = runUntil(s, 'lose');
    expect(events.at(-1)).toEqual({ type: 'lose', bucketId: 1 });
    expect(s.status).toBe('lost');
    expect(s.overflow).toEqual({ id: 1, color: 1, ammo: 2 });
    expect(step(s)).toEqual([]); // frozen
    expect(tapTray(s, 0)).toEqual({ ok: false, reason: 'not-playing' });
  });

  it('wins when every cell is painted', () => {
    const { state } = autoplay(tiny());
    expect(state.status).toBe('won');
    expect(state.remaining).toBe(0);
    expect(state.painted.every(Boolean)).toBe(true);
  });
});

describe('shipped levels', () => {
  it('there are levels to ship', () => {
    expect(LEVELS.length).toBeGreaterThan(0);
  });

  it.each(LEVELS.map((l) => [l.id, l] as const))('%s is valid and provably solvable', (_id, level) => {
    expect(validateLevel(level)).toEqual([]);
    expect(solveLevel(level, { rollouts: 0 }).solvable).toBe(true);
  });

  it('simulation is deterministic', () => {
    for (const level of LEVELS.slice(0, 5)) {
      const a = autoplay(level);
      const b = autoplay(level);
      expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
      expect(a.taps).toBe(b.taps);
    }
  });
});

describe('rescue', () => {
  /** One slot in the tray and two buckets that come back with ammo left. */
  const lose = () => {
    const s = createGame(tiny({ traySlots: 1 }));
    tapQueue(s, 0);
    runUntil(s, 'tray');
    tapQueue(s, 1);
    runUntil(s, 'lose');
    return s;
  };

  it('puts the bucket that did not fit into a longer tray and plays on', () => {
    const s = lose();
    const painted = paintedShare(s);
    expect(rescue(s)).toBe(true);
    expect(s).toMatchObject({ status: 'playing', overflow: null, rescued: true });
    expect(s.tray).toHaveLength(1 + RESCUE_SLOTS);
    expect(s.tray.map((b) => b?.id ?? null)).toEqual([0, 1, null]);
    expect(paintedShare(s)).toBe(painted);
    // No paint got lost: what is left in the buckets is exactly what is left to paint.
    const ammo = [...s.tray, ...s.belt.map((b) => b.bucket), ...s.queue.flat()].reduce((sum, b) => sum + (b?.ammo ?? 0), 0);
    expect(ammo).toBe(s.remaining);
    expect(tapTray(s, 1).ok).toBe(true);
  });

  it('works once per attempt and only after losing', () => {
    expect(rescue(createGame(tiny()))).toBe(false);
    const s = lose();
    rescue(s);
    s.status = 'lost';
    s.overflow = { id: 9, color: 0, ammo: 5 };
    expect(rescue(s)).toBe(false);
    expect(s.status).toBe('lost');
  });
});

describe('paint in waiting buckets', () => {
  /** Random but legal play on every level, so the tray fills up, empties and overflows in all sorts of ways. */
  it.each(LEVELS.map((level) => [level.id, level] as const))('%s: only buckets on the belt lose paint', (_id, level) => {
    let waited = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rng = createRng(seed * 7919);
      const s = createGame(level);
      for (let n = 0; n < 6000 && s.status === 'playing'; n++) {
        if (rng() < 0.12) {
          if (rng() < 0.5) tapTray(s, Math.floor(rng() * s.tray.length));
          else tapQueue(s, Math.floor(rng() * s.queue.length));
        }
        const waiting = [...s.tray, ...s.queue.flat(), ...s.launching].flatMap((b) => (b ? [{ b, ammo: b.ammo }] : []));
        const onBelt = new Map(s.belt.map(({ bucket }) => [bucket.id, bucket.ammo]));
        const fired = step(s).flatMap((e) => (e.type === 'fire' ? [e] : []));

        waited += s.tray.filter(Boolean).length;
        for (const { b, ammo } of waiting) if (b.ammo !== ammo) throw new Error(`bucket ${b.id} lost paint while waiting (seed ${seed}, step ${n})`);
        // Every droplet comes out of one bucket on the belt, and the number shown is what is left in it.
        for (const e of fired) expect(e.ammoLeft).toBe(onBelt.get(e.bucketId)! - 1);
        expect(new Set(fired.map((e) => e.bucketId)).size).toBe(fired.length);
      }
      // Nothing got lost or made up: the paint left is exactly what the picture still needs.
      const left = [...s.tray, ...s.queue.flat(), ...s.launching, ...s.belt.map((b) => b.bucket), s.overflow];
      expect(left.reduce((sum, b) => sum + (b?.ammo ?? 0), 0)).toBe(s.remaining);
    }
    expect(waited).toBeGreaterThan(0);
  });
});
