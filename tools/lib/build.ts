import { generateQueue, solveLevel, validateLevel, winRate, type LevelData, type SolveResult } from '../../src/core';
import { loadPicture, loadPixels, type Resample } from './image';
import { contrast, dominantPalette, fitPalette, matchToGrid, MIN_CONTRAST } from './match';
import { imageToGrid, toGridStrings, toHex, type Grid } from './quantize';

export interface BuildInput {
  id: string;
  art: string;
  name: string;
  location: string;
  chapter?: string;
  size: number;
  /** Number of colors to find in the art (default 4). Ignored when `palette` is given. */
  colors?: number;
  /**
   * Bullet colors ('#rrggbb') to start from: every cell goes to the nearest one, then each color is
   * moved to what its tiles really look like (fitPalette).
   */
  palette?: string[];
  /** Picture under public/ that the painted tiles show, e.g. "levels/eiffel.png". It replaces `art`. */
  image?: string;
  /** Finishing touch, see LevelData. */
  finish?: LevelData['finish'];
  hard?: boolean;
  minRegion?: number;
  resample?: Resample;
  columns: number;
  /** 0..1, see generateQueue. */
  disorder: number;
  seed: number;
  beltCapacity?: number;
  traySlots?: number;
  /**
   * How often an attentive player should win at the first try (0..1). When given, many queues are
   * tried and the one closest to it is kept, instead of the first (or, if hard, the hardest) one.
   * Queues on which tapping at random does about as well are avoided: watching the colors must pay.
   */
  winRate?: number;
  /** Column (1-based) whose first two buckets trade places. */
  swapFront?: number;
}

export interface BuildResult {
  level: LevelData;
  grid: Grid;
  solve: SolveResult;
  attempts: number;
  /** Things a person should look at. The level is valid and solvable regardless. */
  warnings: string[];
  /** Per color: distance (ΔE) between the bucket and the average of its tiles. Empty without a picture. */
  mismatch: number[];
}

/** Pixels per cell that vote on the cell's color. */
const VOTES = 16;

/** Games per queue when aiming for a win rate, and how far ahead the attentive player should be. */
const GAMES = 150;
const LEAD = 0.15;

const toInt = (hex: string) => Number.parseInt(hex.replace('#', ''), 16);

async function toGrid(input: BuildInput): Promise<{ grid: Grid; warnings: string[]; mismatch: number[] }> {
  const minRegion = input.minRegion ?? 2;
  if (!input.palette && !input.image) {
    const px = await loadPixels(input.art, input.size, input.resample ?? 'auto');
    return { grid: imageToGrid(px, { colors: input.colors ?? 4, minRegion, seed: input.seed }), warnings: [], mismatch: [] };
  }

  const px = await loadPicture(input.image ? `public/${input.image}` : input.art, input.size * VOTES);
  const start = input.palette?.map(toInt) ?? dominantPalette(px, Math.min(6, Math.max(3, input.colors ?? 4)), input.seed);
  const palette = fitPalette(px, input.size, start);
  const { grid, won, recolored, mismatch } = matchToGrid(px, input.size, palette, minRegion);
  const warnings: string[] = [];
  palette.forEach((c, i) => {
    if (!input.palette && won[i] === 0) return; // an in-between tone that no cell really has
    if (!grid.palette.includes(c)) warnings.push(`${toHex(c)} covers only ${won[i]} cells, too few for a bucket of 10: dropped`);
    else if (won[i] < 10) warnings.push(`${toHex(c)} covers only ${won[i]} cells: grown to 10 to fill one bucket`);
  });
  grid.palette.forEach((a, i) =>
    grid.palette.slice(i + 1).forEach((b) => {
      if (contrast(a, b) < MIN_CONTRAST) warnings.push(`${toHex(a)} and ${toHex(b)} look alike; players may confuse the dots`);
    }),
  );
  if (grid.palette.length < 3) warnings.push(`only ${grid.palette.length} clearly different color(s) in the picture`);
  const share = recolored / grid.cells.length;
  if (share > 0.06) warnings.push(`${recolored} cells (${Math.round(share * 100)}%) were recolored to reach multiples of 10`);
  return { grid, warnings, mismatch };
}

/** Difficulty curve for level index i (0-based). */
export function curve(i: number, hard: boolean): { columns: number; disorder: number; traySlots: number } {
  const columns = i < 5 ? 2 : i < 15 ? 3 : 4;
  // Hard levels deal a near-random queue; the builder then keeps the hardest solvable one.
  const disorder = hard ? 0.9 : Math.min(0.4, 0.02 * i);
  // The tray is what makes a level losable: few slots on small boards, one more on the big ones.
  // The first ten pictures are so simple that no queue fills 3 slots, so their Hard levels get 2.
  const traySlots = hard && i < 10 ? 2 : i < 15 ? 3 : 4;
  return { columns, disorder, traySlots };
}

/**
 * Image → grid → queue → solve. Retries queue seeds until the level is provably solvable;
 * Hard levels keep the hardest of several solvable candidates, levels with a `winRate` the one
 * closest to it. Throws if nothing is solvable.
 */
export async function buildLevel(input: BuildInput): Promise<BuildResult> {
  const { grid, warnings, mismatch } = await toGrid(input);
  const base: Omit<LevelData, 'queue'> = {
    id: input.id,
    name: input.name,
    location: input.location,
    ...(input.chapter ? { chapter: input.chapter } : {}),
    size: input.size,
    palette: grid.palette.map(toHex),
    grid: toGridStrings(grid),
    beltCapacity: input.beltCapacity ?? 5,
    traySlots: input.traySlots ?? 5,
    hard: !!input.hard,
    art: input.art,
    ...(input.image ? { image: input.image } : {}),
    ...(input.finish ? { finish: input.finish } : {}),
  };

  const goal = input.winRate;
  const maxAttempts = goal !== undefined ? 24 : input.hard ? 20 : 8;
  const wanted = goal !== undefined ? 24 : input.hard ? 8 : 1;
  const found: { level: LevelData; solve: SolveResult }[] = [];
  let attempts = 0;
  for (let a = 0; a < maxAttempts && found.length < wanted; a++) {
    attempts++;
    // Normal levels ease off a little after each failed attempt.
    const disorder = Math.max(0, input.disorder - (input.hard || goal !== undefined ? 0 : a * 0.05));
    const queue = generateQueue(grid.cells, input.size, { columns: input.columns, disorder, seed: input.seed * 100 + a });
    const swap = input.swapFront && queue[input.swapFront - 1];
    if (swap) swap.unshift(...swap.splice(1, 1));
    const level: LevelData = { ...base, queue };
    const errors = validateLevel(level);
    if (errors.length) throw new Error(`${input.id}: ${errors.join('; ')}`);
    const solve = solveLevel(level, goal !== undefined ? { rollouts: GAMES } : {});
    if (solve.solvable) found.push({ level, solve });
  }
  if (found.length === 0) throw new Error(`${input.id} (${input.name}): no solvable queue after ${attempts} attempts`);
  const score = ({ level, solve }: (typeof found)[number]) =>
    goal === undefined
      ? solve.difficulty
      : -Math.abs(solve.randomWinRate - goal) - Math.max(0, winRate(level, GAMES, false) + LEAD - solve.randomWinRate);
  const best = found.map((f) => ({ ...f, score: score(f) })).reduce((a, b) => (b.score > a.score ? b : a));
  best.level.difficulty = best.solve.difficulty;
  return { level: best.level, grid, solve: best.solve, attempts, warnings, mismatch };
}

/** Pretty JSON with one bucket per line. */
export function levelJson(level: LevelData): string {
  return (
    JSON.stringify(level, null, 2).replace(
      /\{\s*"color": (\d+),\s*"ammo": (\d+)\s*\}/g,
      '{ "color": $1, "ammo": $2 }',
    ) + '\n'
  );
}
