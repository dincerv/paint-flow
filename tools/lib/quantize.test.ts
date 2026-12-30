import { describe, expect, it } from 'vitest';
import { VOID } from '../../src/core/types';
import { addCornerVoids, balanceToTens, imageToGrid, mergeSmallRegions, quantize, toGridStrings, type Grid, type Pixels } from './quantize';

/** Build an RGBA image from rows of chars, each char mapped to a color (or 'transparent'). */
function image(rows: string[], colors: Record<string, number | 'transparent'>): Pixels {
  const size = rows.length;
  const data = new Uint8Array(size * size * 4);
  rows.join('').split('').forEach((ch, i) => {
    const c = colors[ch];
    if (c === 'transparent') return;
    data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], i * 4);
  });
  return { width: size, height: size, data };
}

const counts = (g: Grid) => g.palette.map((_, i) => g.cells.filter((c) => c === i).length);

describe('quantize', () => {
  it('keeps exact flat colors and numbers them by frequency', () => {
    const g = quantize(image(['aab', 'aab', 'ccc'], { a: 0x112233, b: 0xff0000, c: 0x00ff00 }), 3);
    expect(g.palette).toEqual([0x112233, 0x00ff00, 0xff0000]);
    expect(toGridStrings(g)).toEqual(['002', '002', '111']);
  });

  it('reduces to the requested number of colors', () => {
    const g = quantize(image(['abcd', 'abcd', 'abcd', 'abcd'], { a: 0x000000, b: 0x0a0a0a, c: 0xffffff, d: 0xf0f0f0 }), 2);
    expect(g.palette).toHaveLength(2);
    expect(toGridStrings(g)[0]).toMatch(/^(0011|1100)$/);
  });

  it('turns transparent pixels into voids', () => {
    const g = quantize(image(['a.', 'aa'], { a: 0x123456, '.': 'transparent' }), 2);
    expect(g.cells).toEqual([0, VOID, 0, 0]);
  });
});

describe('mergeSmallRegions', () => {
  it('absorbs single-cell specks into the surrounding color', () => {
    const g = mergeSmallRegions({ size: 3, palette: [1, 2], cells: [0, 0, 0, 0, 1, 0, 0, 0, 0] }, 2);
    expect(g.cells.every((c) => c === 0)).toBe(true);
    expect(g.palette).toEqual([1]);
  });

  it('keeps regions at or above the threshold', () => {
    const cells = [0, 0, 0, 1, 1, 0, 0, 0, 0];
    expect(mergeSmallRegions({ size: 3, palette: [1, 2], cells }, 2).cells).toEqual(cells);
  });
});

describe('addCornerVoids + balanceToTens', () => {
  it('rounds the corners until the total is a multiple of 10', () => {
    const g = addCornerVoids({ size: 12, palette: [5], cells: new Array(144).fill(0) });
    expect(g.cells.filter((c) => c === VOID)).toHaveLength(4);
    expect([0, 11, 132, 143].every((i) => g.cells[i] === VOID)).toBe(true);
  });

  it('makes every color a multiple of 10 while keeping the total', () => {
    // 12×12: left 5 columns color A (60), a 3-wide band B (36), the rest C (48).
    const rows = Array.from({ length: 12 }, () => 'aaaaabbbcccc');
    let g = quantize(image(rows, { a: 0xff0000, b: 0x00ff00, c: 0x0000ff }), 3);
    g = balanceToTens(addCornerVoids(g));
    const n = counts(g);
    expect(n.every((x) => x % 10 === 0 && x >= 10)).toBe(true);
    expect(n.reduce((a, b) => a + b, 0)).toBe(140);
  });

  it('drops colors too small to fill a bucket', () => {
    const rows = Array.from({ length: 12 }, (_, r) => (r === 5 ? 'aaaaaxaaaaaa' : 'aaaaaaaaaaaa'));
    const g = imageToGrid(image(rows, { a: 0x334455, x: 0xffee00 }), { colors: 2, minRegion: 1 });
    expect(g.palette).toEqual([0x334455]);
    expect(counts(g)).toEqual([140]);
  });
});
