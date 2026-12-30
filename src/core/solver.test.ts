import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { launchOptions, solveLevel, winRate } from './solver';
import { createGame, tapQueue } from './sim';
import { tiny } from './testLevels';
import type { LevelData } from './types';

/**
 * Colors 1 and 2 are sealed inside a ring of color 0. With one belt slot and one tray
 * slot, the two buried buckets in front of the key bucket make the level unwinnable.
 */
const sealed = (queue: LevelData['queue'], beltCapacity = 1, traySlots = 1): LevelData => ({
  id: 'sealed',
  name: 'Sealed',
  location: 'Test',
  size: 7,
  palette: ['#ffffff', '#ff0000', '#0000ff'],
  grid: ['.00000.', '0111110', '0111110', '0222220', '0222220', '0000000', '.......'],
  queue,
  beltCapacity,
  traySlots,
});

describe('solveLevel', () => {
  it('solves an easy level greedily', () => {
    const r = solveLevel(tiny());
    expect(r).toMatchObject({ solvable: true, method: 'greedy', nodes: 0 });
    expect(r.difficulty).toBeGreaterThanOrEqual(0);
    expect(r.difficulty).toBeLessThanOrEqual(100);
  });

  it('proves nothing works when duds clog a tiny tray', () => {
    const level = sealed([[{ color: 1, ammo: 10 }, { color: 2, ammo: 10 }, { color: 0, ammo: 20 }], []]);
    const r = solveLevel(level, { budget: 500, rollouts: 4 });
    expect(r.solvable).toBe(false);
    expect(r.method).toBe('none');
    expect(r.randomWinRate).toBe(0);
  });

  it('finds the way when the key bucket comes first', () => {
    const level = sealed([[{ color: 0, ammo: 20 }, { color: 1, ammo: 10 }, { color: 2, ammo: 10 }], []]);
    expect(solveLevel(level).solvable).toBe(true);
  });

  it('scores a scrambled queue harder than an ordered one', () => {
    const ordered = sealed([[{ color: 0, ammo: 20 }, { color: 1, ammo: 10 }], [{ color: 2, ammo: 10 }]], 5, 5);
    // Both fronts are buried colors: one has to be parked in the tray first.
    const scrambled = sealed([[{ color: 1, ammo: 10 }, { color: 0, ammo: 20 }], [{ color: 2, ammo: 10 }]], 5, 2);
    expect(solveLevel(scrambled).difficulty).toBeGreaterThan(solveLevel(ordered).difficulty);
  });
});

describe('launchOptions', () => {
  it('lists queue fronts and deduplicates identical tray buckets', () => {
    const s = createGame(tiny());
    expect(launchOptions(s)).toEqual([{ kind: 'queue', col: 0 }, { kind: 'queue', col: 1 }]);
    s.tray[0] = { id: 90, color: 0, ammo: 10 };
    s.tray[2] = { id: 91, color: 0, ammo: 10 };
    tapQueue(s, 0);
    expect(launchOptions(s)).toEqual([{ kind: 'queue', col: 1 }, { kind: 'tray', slot: 0 }]);
  });
});

describe('winRate', () => {
  it('is 1 when nothing can go wrong and 0 when nothing works', () => {
    expect(winRate(tiny(), 20)).toBe(1);
    const clogged = sealed([[{ color: 1, ammo: 10 }, { color: 2, ammo: 10 }, { color: 0, ammo: 20 }], []]);
    expect(winRate(clogged, 20)).toBe(0);
    expect(winRate(clogged, 20, false)).toBe(0);
  });

  it('every shipped Hard level can be lost, and watching the colors pays', () => {
    const hard = LEVELS.filter((l) => l.hard);
    expect(hard).toHaveLength(6);
    for (const level of hard) {
      const attentive = winRate(level, 150);
      const tapping = winRate(level, 150, false);
      expect(tapping, level.name).toBeLessThan(0.85);
      expect(attentive, level.name).toBeGreaterThan(tapping);
    }
  });
});
