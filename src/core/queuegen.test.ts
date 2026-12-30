import { describe, expect, it } from 'vitest';
import { cellCounts, parseGrid, validateLevel } from './level';
import { generateQueue, peelLayers, splitAmmo } from './queuegen';
import { createRng } from './rng';
import { tiny } from './testLevels';

describe('peelLayers', () => {
  it('numbers cells by how deep they sit from the outside', () => {
    const layers = peelLayers(parseGrid({ grid: ['000', '010', '000'] }), 3);
    expect(layers).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0]);
  });
});

describe('splitAmmo', () => {
  it('splits a count into 10/20/30/40 buckets that sum to it', () => {
    const rng = createRng(7);
    for (const count of [10, 20, 70, 140, 330]) {
      const parts = splitAmmo(count, 30, rng);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(count);
      for (const p of parts) expect([10, 20, 30, 40]).toContain(p);
    }
  });
});

describe('generateQueue', () => {
  const level = tiny();
  const cells = parseGrid(level);

  it('keeps the ammo == cells invariant and deals into the requested columns', () => {
    for (const disorder of [0, 0.5, 1]) {
      const queue = generateQueue(cells, 5, { columns: 3, disorder, seed: 3, typicalAmmo: 10 });
      expect(queue).toHaveLength(3);
      expect(validateLevel({ ...level, queue })).toEqual([]);
      const ammo = [0, 0];
      for (const b of queue.flat()) ammo[b.color] += b.ammo;
      expect(ammo).toEqual(cellCounts(cells, 2));
    }
  });

  it('is deterministic for a seed', () => {
    const a = generateQueue(cells, 5, { columns: 2, disorder: 0.7, seed: 11 });
    const b = generateQueue(cells, 5, { columns: 2, disorder: 0.7, seed: 11 });
    expect(a).toEqual(b);
  });

  it('puts the outermost colors at the front when disorder is 0', () => {
    // Ring of color 0 around a core of color 1: color 0 must come first.
    const ring = parseGrid({ grid: ['.0000.', '011110', '011110', '000000', '......', '......'] });
    const queue = generateQueue(ring, 6, { columns: 2, disorder: 0, seed: 1, typicalAmmo: 10 });
    expect(queue[0][0].color).toBe(0);
  });
});
