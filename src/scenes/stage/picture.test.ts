import { describe, expect, it } from 'vitest';
import { findPieces } from './picture';

/** '#' = opaque, anything else = transparent. */
const layer = (rows: string[]) => {
  const rgba = new Uint8Array(rows.length * rows[0].length * 4);
  rows.join('').split('').forEach((c, i) => (rgba[i * 4 + 3] = c === '#' ? 255 : 0));
  return findPieces(rgba, rows[0].length, rows.length, 2);
};

describe('findPieces', () => {
  it('separates shapes and gives each its own box and pixels', () => {
    const [a, b, ...rest] = layer(['##....', '##..##', '....##']);
    expect(rest).toHaveLength(0);
    expect(a).toMatchObject({ x: 0, y: 0, w: 2, h: 2, pixels: [0, 1, 6, 7] });
    expect(b).toMatchObject({ x: 4, y: 1, w: 2, h: 2 });
  });
  it('keeps diagonally touching pixels together and shapes with overlapping boxes apart', () => {
    expect(layer(['#..', '.#.', '..#'])).toHaveLength(1);
    expect(layer(['####', '#...', '#.##']).map((p) => p.pixels.length)).toEqual([6, 2]);
  });
  it('ignores specks and empty layers', () => {
    expect(layer(['#...', '....'])).toHaveLength(0);
    expect(layer(['....'])).toHaveLength(0);
  });
});
