import { describe, expect, it } from 'vitest';
import { VOID } from '../../src/core/types';
import { balanceByVotes, contrast, dominantPalette, fitPalette, matchToGrid, MIN_CONTRAST, voteCells } from './match';
import type { Pixels } from './quantize';

const SKY = 0x8fd0f5;
const TOWER = 0x4a3b5c;
const GRASS = 0x6cbf6a;
const PALETTE = [SKY, TOWER, GRASS];

function paint(size: number, at: (x: number, y: number) => number | null): Pixels {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const c = at(x, y);
      if (c !== null) data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * size + x) * 4);
    }
  return { width: size, height: size, data };
}
const symmetric = (cells: number[], n: number) => cells.every((c, i) => c === cells[i - (i % n) + n - 1 - (i % n)]);

describe('voteCells', () => {
  it('maps shades to the nearest bullet color', () => {
    const shades = [0xc4e8fb, 0x5b4a6e, 0x3f8a40, 0xffffff];
    const v = voteCells(paint(2, (x, y) => shades[y * 2 + x]), 2, PALETTE);
    expect(v.cells).toEqual([0, 1, 2, 0]);
  });

  it('takes the majority, not the average, and reports the shares', () => {
    const v = voteCells(paint(4, (x) => (x < 3 ? TOWER : SKY)), 1, PALETTE);
    expect(v.cells).toEqual([1]);
    expect([...v.share]).toEqual([0.25, 0.75, 0]);
  });

  it('turns mostly transparent cells into voids', () => {
    expect(voteCells(paint(2, (x) => (x === 0 ? SKY : null)), 2, PALETTE).cells).toEqual([0, VOID, 0, VOID]);
  });
});

describe('dominantPalette', () => {
  const jitter = (c: number, i: number) => {
    const d = ((i * 7919) % 21) - 10; // deterministic ±10 noise
    return [16, 8, 0].reduce((out, sh) => out | (Math.max(0, Math.min(255, ((c >> sh) & 255) + d)) << sh), 0);
  };

  it('finds the real colors behind noise and ignores a tiny speck', () => {
    const px = paint(64, (x, y) => (x < 2 && y < 1 ? 0xff00ff : jitter(y < 40 ? SKY : x < 32 ? TOWER : GRASS, y * 64 + x)));
    const found = dominantPalette(px, 3);
    expect(found).toHaveLength(3);
    for (const c of PALETTE) expect(Math.min(...found.map((f) => contrast(f, c)))).toBeLessThan(6);
  });

  it('never returns look-alike tones, even when more colors are allowed', () => {
    const px = paint(64, (x) => (x < 32 ? 0x8fd0f5 : 0x86c8ef));
    expect(dominantPalette(px, 6)).toHaveLength(1);
    const gradient = dominantPalette(paint(64, (x, y) => (y << 18) | (x << 10) | 0x60), 6);
    gradient.forEach((a, i) => gradient.slice(i + 1).forEach((b) => expect(contrast(a, b)).toBeGreaterThanOrEqual(MIN_CONTRAST)));
  });
});

describe('balanceByVotes', () => {
  it('recolors the cells the picture is least sure about', () => {
    // 20 cells in a 5-wide strip layout: 11 sky, 9 tower; cell 7 is almost half tower.
    const cells = Array.from({ length: 25 }, (_, i) => (i < 11 ? 0 : i < 20 ? 1 : VOID));
    const share = new Float32Array(50);
    cells.forEach((c, i) => c !== VOID && (share[i * 2 + c] = 1));
    share[7 * 2] = 0.55;
    share[7 * 2 + 1] = 0.45;
    const out = balanceByVotes(cells, 5, 2, share);
    expect(out[7]).toBe(1);
    expect(out.filter((c) => c === 0)).toHaveLength(10);
  });
});

describe('matchToGrid', () => {
  it('keeps a symmetric picture symmetric, with every color a multiple of 10 and the palette order intact', () => {
    // A tapering tower on grass, 18×18 cells at 8 px per cell.
    const px = paint(144, (x, y) => {
      if (y >= 128) return GRASS;
      return Math.abs(x - 71.5) < 6 + (y / 128) ** 2 * 40 && y > 6 ? TOWER : SKY;
    });
    const { grid: g } = matchToGrid(px, 18, PALETTE);
    expect(g.palette).toEqual(PALETTE);
    expect(symmetric(g.cells, 18)).toBe(true);
    for (let c = 0; c < 3; c++) expect(g.cells.filter((x) => x === c).length % 10).toBe(0);
  });

  it('works for asymmetric pictures too', () => {
    const { grid: g } = matchToGrid(paint(96, (x, y) => (x + y * 0.3 < 47 ? TOWER : SKY)), 12, PALETTE);
    expect(g.palette).toEqual([SKY, TOWER]);
    for (let c = 0; c < 2; c++) expect(g.cells.filter((x) => x === c).length % 10).toBe(0);
  });
});

describe('fitPalette', () => {
  /** 2×2 cells of 4×4 px; each cell is one flat color. */
  const cellsOf = (colors: number[]) => {
    const data = new Uint8Array(8 * 8 * 4);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const c = colors[Math.floor(y / 4) * 2 + Math.floor(x / 4)];
        data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * 8 + x) * 4);
      }
    return { width: 8, height: 8, data };
  };

  it('moves a bucket to the color its tiles have', () => {
    const px = cellsOf([0x3a7fd0, 0x3a7fd0, 0xd04030, 0xd04030]);
    expect(fitPalette(px, 2, [0x0000ff, 0xff0000])).toEqual([0x3a7fd0, 0xd04030]);
  });
  it('keeps colors apart and leaves unused ones alone', () => {
    const near = cellsOf([0x808080, 0x808080, 0x8a8a8a, 0x8a8a8a]);
    const [a, b] = fitPalette(near, 2, [0x606060, 0xb0b0b0]);
    expect(contrast(a, b)).toBeGreaterThanOrEqual(27);
    expect(fitPalette(cellsOf([0xff0000, 0xff0000, 0xff0000, 0xff0000]), 2, [0xff0000, 0x00ff00])[1]).toBe(0x00ff00);
  });
});
