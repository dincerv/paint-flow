/**
 * Pictures → levels, all in one go:
 *
 *   npm run generate-levels               every picture in public/levels
 *   npm run generate-levels -- --check    only report, write nothing
 *
 * Drop a picture into public/levels named after its level (eiffel.png for level 6; see
 * tools/levels.config.ts for names, grid sizes and optional palettes) and run it again.
 * Levels without a picture are left exactly as they are.
 *
 * <name>.finish.png, a transparent layer of the same size, is the finishing touch: its shapes are left
 * off the picture and the player adds them by hand at the end (sesame, clouds, stars). Replacing a
 * picture with your own? Replace or delete its .finish.png too.
 *
 * Per picture: center-crop to a square → every pixel votes for its nearest bullet color, the cell takes
 * the majority → every bullet color becomes the average color of its tiles → specks are cleaned up → counts are rounded to multiples of 10 → buckets of
 * 10/20/30/40 are dealt → ammo is checked against cells → the solver proves the level can be won.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { cellCounts, parseGrid, type LevelData } from '../src/core';
import { LEVEL_PLAN } from '../tools/levels.config';
import { buildLevel, levelJson } from '../tools/lib/build';
import { OUT_DIR, pictures, PICTURE_DIR, planLevel, slugOf } from '../tools/lib/plan';
import type { Grid } from '../tools/lib/quantize';
import { renderSheet } from '../tools/lib/render';

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });

const found = await pictures();
const slugs = LEVEL_PLAN.map((_, i) => slugOf(i));
const grids: Grid[] = [];
let warned = 0;
let failed = 0;
const warn = (message: string) => {
  warned++;
  console.warn(`   ⚠ ${message}`);
};

/** One line per color: cells to paint against ammo in the queue, and how well bucket and tiles match. */
function checkColors(level: LevelData, mismatch: number[]): void {
  const cells = cellCounts(parseGrid(level), level.palette.length);
  level.palette.forEach((hex, c) => {
    const buckets = level.queue.flat().filter((b) => b.color === c);
    const ammo = buckets.reduce((sum, b) => sum + b.ammo, 0);
    console.log(`   ${hex}  cells ${String(cells[c]).padStart(3)}  ammo ${String(ammo).padStart(3)}  in ${buckets.length} buckets  tiles differ ΔE ${mismatch[c].toFixed(0)}`);
    if (ammo !== cells[c]) throw new Error(`${hex}: ${cells[c]} cells but ${ammo} ammo`);
  });
}

for (const [i, plan] of LEVEL_PLAN.entries()) {
  const { input, file } = await planLevel(i);
  if (!input.image) {
    const old = await readFile(`${OUT_DIR}/${file}`, 'utf8').then((s) => JSON.parse(s) as LevelData, () => null);
    if (old?.image) {
      console.log(`${input.id} ${plan.name}`);
      warn(`public/${old.image} is gone; the game falls back to flat colors`);
    }
    continue;
  }
  console.log(`${input.id} ${plan.name}  ${plan.size}×${plan.size}  ← public/${input.image}${input.finish ? ` + ${basename(input.finish.image)} ("${input.finish.label}")` : ''}`);
  try {
    const { width = 0, height = 0 } = await sharp(`public/${input.image}`).metadata();
    if (width !== height) warn(`${width}×${height} is not square: only the center is used`);
    if (Math.min(width, height) < 512) warn(`${width}×${height} is small and will look soft; 1024×1024 is ideal`);
    if (Math.max(width, height) > 2048) warn(`${width}×${height} is heavy for phones; 1024×1024 is ideal`);
    const { level, grid, solve, warnings, mismatch } = await buildLevel(input);
    checkColors(level, mismatch);
    warnings.forEach(warn);
    if (!values.check) await writeFile(`${OUT_DIR}/${file}`, levelJson(level));
    grids.push(grid);
    console.log(`   ✓ solvable, difficulty ${solve.difficulty}${values.check ? '' : ` → ${OUT_DIR}/${file}`}`);
  } catch (e) {
    failed++;
    console.error(`   ✗ not written, the old level stays: ${(e as Error).message}`);
  }
}

for (const [slug, file] of found) {
  if (slugs.includes(slug.replace(/\.finish$/, ''))) continue;
  console.log(`${PICTURE_DIR}/${file}`);
  warn(`no level is called "${slug}". Known names: ${slugs.join(', ')}`);
}

if (grids.length) {
  await mkdir('.preview', { recursive: true });
  await renderSheet(grids, '.preview/pictures.png');
}
console.log(
  `\n${grids.length} level(s) from pictures, ${LEVEL_PLAN.length - grids.length - failed} untouched, ` +
    `${warned} warning(s), ${failed} failed${grids.length ? '; preview .preview/pictures.png' : ''}`,
);
if (failed) process.exit(1);
