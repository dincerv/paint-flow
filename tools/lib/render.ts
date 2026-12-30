import sharp from 'sharp';
import { VOID } from '../../src/core/types';
import { palePalette } from '../../src/scenes/view/theme';
import type { Grid } from './quantize';

const BG = [0xf3, 0xea, 0xdf];

/**
 * Draw a grid as RGB pixels. 'color' = finished postcard; 'gray' = how it looks in game
 * before painting (grayscale cells with hairline gaps).
 */
function drawGrid(grid: Grid, mode: 'color' | 'gray', px: number, out: Buffer, outW: number, ox: number, oy: number) {
  const grays = palePalette(grid.palette);
  const set = (x: number, y: number, rgb: number) => {
    const o = ((oy + y) * outW + ox + x) * 3;
    out[o] = (rgb >> 16) & 255;
    out[o + 1] = (rgb >> 8) & 255;
    out[o + 2] = rgb & 255;
  };
  for (let i = 0; i < grid.cells.length; i++) {
    const c = grid.cells[i];
    const r = Math.floor(i / grid.size);
    const col = i % grid.size;
    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        let rgb = 0xffffff;
        if (c !== VOID) {
          const gap = mode === 'gray' && px >= 6 && (x === 0 || y === 0);
          rgb = gap ? 0xd9d2c8 : mode === 'color' ? grid.palette[c] : grays[c];
        }
        set(col * px + x, r * px + y, rgb);
      }
    }
  }
}

/** Contact sheet: one tile per grid, color and grayscale side by side. Writes a PNG. */
export async function renderSheet(grids: Grid[], file: string, tile = 300, perRow = 2): Promise<void> {
  const pad = 16;
  const cellW = tile * 2 + pad * 3;
  const cellH = tile + pad * 2;
  const cols = Math.min(perRow, grids.length);
  const rows = Math.ceil(grids.length / cols);
  const W = cols * cellW;
  const H = rows * cellH;
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) out.set(BG, i * 3);
  grids.forEach((g, i) => {
    const px = Math.floor(tile / g.size);
    const x0 = (i % cols) * cellW + pad;
    const y0 = Math.floor(i / cols) * cellH + pad;
    drawGrid(g, 'color', px, out, W, x0, y0);
    drawGrid(g, 'gray', px, out, W, x0 + tile + pad, y0);
  });
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toFile(file);
}
