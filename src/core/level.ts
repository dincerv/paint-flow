import { VOID, type LevelData } from './types';

export const AMMO_SIZES: readonly number[] = [10, 20, 30, 40];
export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 4;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Row-major target colors. Invalid chars become NaN (reported by validateLevel). */
export function parseGrid(level: Pick<LevelData, 'grid'>): number[] {
  const cells: number[] = [];
  for (const row of level.grid) {
    for (const ch of row) {
      if (ch === '.') cells.push(VOID);
      else if (ch >= '0' && ch <= '9') cells.push(ch.charCodeAt(0) - 48);
      else cells.push(Number.NaN);
    }
  }
  return cells;
}

export function cellCounts(cells: number[], colors: number): number[] {
  const counts = new Array<number>(colors).fill(0);
  for (const c of cells) if (c >= 0 && c < colors) counts[c]++;
  return counts;
}

/** Returns a list of problems; empty means the level is valid. */
export function validateLevel(level: LevelData): string[] {
  const errors: string[] = [];
  const { size, palette, grid, queue } = level;

  if (!Number.isInteger(size) || size < 2) errors.push(`size must be an integer >= 2 (got ${size})`);
  if (palette.length === 0) errors.push('palette is empty');
  palette.forEach((p, i) => {
    if (!HEX.test(p)) errors.push(`palette[${i}] is not #rrggbb: ${p}`);
  });
  if (grid.length !== size) errors.push(`grid has ${grid.length} rows, expected ${size}`);
  grid.forEach((row, r) => {
    if (row.length !== size) errors.push(`grid row ${r} has ${row.length} chars, expected ${size}`);
  });
  if (errors.length) return errors;

  const cells = parseGrid(level);
  cells.forEach((c, i) => {
    if (c !== VOID && !(c >= 0 && c < palette.length)) {
      const r = Math.floor(i / size);
      errors.push(`grid row ${r} col ${i % size}: invalid color '${grid[r][i % size]}'`);
    }
  });
  if (!cells.some((c) => c !== VOID)) errors.push('grid has no paintable cells');

  if (queue.length < MIN_COLUMNS || queue.length > MAX_COLUMNS) {
    errors.push(`queue must have ${MIN_COLUMNS}-${MAX_COLUMNS} columns (got ${queue.length})`);
  }
  const ammo = new Array<number>(palette.length).fill(0);
  queue.forEach((col, ci) =>
    col.forEach((b, bi) => {
      if (!AMMO_SIZES.includes(b.ammo)) errors.push(`queue[${ci}][${bi}]: ammo ${b.ammo} is not 10/20/30/40`);
      if (Number.isInteger(b.color) && b.color >= 0 && b.color < palette.length) ammo[b.color] += b.ammo;
      else errors.push(`queue[${ci}][${bi}]: invalid color ${b.color}`);
    }),
  );

  // Core invariant: for each color, total bucket ammo == number of cells of that color.
  cellCounts(cells, palette.length).forEach((n, c) => {
    if (n !== ammo[c]) errors.push(`color ${c}: ${n} cells but ${ammo[c]} ammo`);
  });

  if (!(Number.isInteger(level.beltCapacity) && level.beltCapacity >= 1)) errors.push('beltCapacity must be >= 1');
  if (!(Number.isInteger(level.traySlots) && level.traySlots >= 1)) errors.push('traySlots must be >= 1');
  return errors;
}

export function assertValidLevel(level: LevelData): void {
  const errors = validateLevel(level);
  if (errors.length) throw new Error(`Invalid level "${level.id}":\n - ${errors.join('\n - ')}`);
}
