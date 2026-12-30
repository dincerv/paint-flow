/**
 * Preview how source art turns into a level grid.
 *
 *   npx tsx tools/preview.ts art/paris/eiffel.svg [more files…] --size 18 --colors 3 --out /tmp/preview.png
 *
 * Writes a PNG with, per image, the finished postcard (left) and the in-game
 * grayscale look (right), and prints each color's hex and cell count.
 */
import { parseArgs } from 'node:util';
import { loadPixels, type Resample } from './lib/image';
import { imageToGrid, toHex, type Grid } from './lib/quantize';
import { renderSheet } from './lib/render';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    size: { type: 'string', default: '18' },
    colors: { type: 'string', default: '4' },
    'min-region': { type: 'string', default: '2' },
    resample: { type: 'string', default: 'auto' },
    out: { type: 'string', default: 'preview.png' },
  },
});
if (positionals.length === 0) {
  console.error('usage: tsx tools/preview.ts <image…> --size 18 --colors 4 --out preview.png');
  process.exit(1);
}

const grids: Grid[] = [];
for (const file of positionals) {
  const px = await loadPixels(file, Number(values.size), values.resample as Resample);
  const grid = imageToGrid(px, { colors: Number(values.colors), minRegion: Number(values['min-region']) });
  const counts = grid.palette.map((_, i) => grid.cells.filter((c) => c === i).length);
  console.log(`${file}: ${grid.palette.map((p, i) => `${toHex(p)}×${counts[i]}`).join('  ')}`);
  grids.push(grid);
}
await renderSheet(grids, values.out!);
console.log(`wrote ${values.out}`);
