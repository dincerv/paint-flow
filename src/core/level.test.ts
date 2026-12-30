import { describe, expect, it } from 'vitest';
import { cellCounts, parseGrid, validateLevel } from './level';
import { tiny } from './testLevels';
import { VOID } from './types';

describe('parseGrid', () => {
  it('maps digits to palette indices and dots to VOID', () => {
    expect(parseGrid({ grid: ['0.', '19'] })).toEqual([0, VOID, 1, 9]);
  });

  it('counts cells per color, ignoring voids', () => {
    expect(cellCounts(parseGrid(tiny()), 2)).toEqual([10, 10]);
  });
});

describe('validateLevel', () => {
  it('accepts a valid level', () => {
    expect(validateLevel(tiny())).toEqual([]);
  });

  it('enforces the ammo == cells invariant per color', () => {
    const errors = validateLevel(tiny({ queue: [[{ color: 0, ammo: 20 }], [{ color: 1, ammo: 10 }]] }));
    expect(errors).toEqual(['color 0: 10 cells but 20 ammo']);
  });

  it('only allows 10/20/30/40 ammo', () => {
    const errors = validateLevel(tiny({ queue: [[{ color: 0, ammo: 5 }, { color: 0, ammo: 5 }], [{ color: 1, ammo: 10 }]] }));
    expect(errors).toContain('queue[0][0]: ammo 5 is not 10/20/30/40');
  });

  it('rejects bad grid shapes and unknown colors', () => {
    expect(validateLevel(tiny({ grid: ['0000', '00000', '11111', '11111', '.....'] }))[0]).toMatch(/row 0 has 4 chars/);
    expect(validateLevel(tiny({ grid: ['00000', '00000', '11111', '1111x', '.....'] }))[0]).toMatch(/invalid color 'x'/);
    expect(validateLevel(tiny({ grid: ['00000', '00000', '11111', '11112', '.....'] }))[0]).toMatch(/invalid color '2'/);
  });

  it('requires 2-4 queue columns', () => {
    const errors = validateLevel(tiny({ queue: [[{ color: 0, ammo: 10 }, { color: 1, ammo: 10 }]] }));
    expect(errors).toEqual(['queue must have 2-4 columns (got 1)']);
  });
});
