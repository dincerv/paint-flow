/**
 * Queue generator: turns a grid into bucket columns.
 *   - Each color's cell count is split into buckets of 10/20/30/40.
 *   - Buckets are ordered by when their cells become reachable ("peel layers": paint every
 *     exposed cell, repeat), which gives a naturally playable order.
 *   - `disorder` (0..1) swaps buckets around to make the order worse = harder.
 *   - Buckets are dealt round-robin into columns, so column fronts follow the order.
 * Pure and seeded: same inputs, same queue. Also usable at runtime (daily challenge reshuffles).
 */
import { AMMO_SIZES } from './level';
import { createRng } from './rng';
import { getTrack } from './track';
import { VOID, type BucketSpec } from './types';

export interface QueueOptions {
  columns: number;
  /** 0 = ideal order, 1 = heavily scrambled. */
  disorder: number;
  seed: number;
  /** Typical bucket size; buckets vary ±10 around it. Default depends on board size. */
  typicalAmmo?: number;
}

/** Layer index per cell: 0 = exposed at the start, 1 = exposed once layer 0 is painted, … VOID cells: -1. */
export function peelLayers(target: number[], size: number): number[] {
  const painted = target.map((c) => c === VOID);
  const layer = target.map(() => -1);
  const track = getTrack(size);
  let remaining = painted.filter((p) => !p).length;
  for (let L = 0; remaining > 0; L++) {
    const exposed = new Set<number>();
    for (const st of track) {
      const cell = st.ray.find((i) => !painted[i]);
      if (cell !== undefined) exposed.add(cell);
    }
    for (const cell of exposed) {
      painted[cell] = true;
      layer[cell] = L;
      remaining--;
    }
  }
  return layer;
}

/** Split a multiple of 10 into bucket sizes around `typical`. */
export function splitAmmo(count: number, typical: number, rng: () => number): number[] {
  const out: number[] = [];
  let rest = count;
  while (rest > 0) {
    const want = typical + (Math.floor(rng() * 3) - 1) * 10;
    const size = Math.max(10, Math.min(want, 40, rest));
    out.push(AMMO_SIZES.includes(size) ? size : 10);
    rest -= out[out.length - 1];
  }
  return out;
}

export const defaultTypicalAmmo = (size: number) => (size <= 12 ? 20 : size <= 18 ? 20 : 30);

export function generateQueue(target: number[], size: number, opts: QueueOptions): BucketSpec[][] {
  const rng = createRng(opts.seed);
  const layer = peelLayers(target, size);
  const colors = Math.max(...target) + 1;
  const typical = opts.typicalAmmo ?? defaultTypicalAmmo(size);

  const buckets: { color: number; ammo: number; key: number }[] = [];
  for (let color = 0; color < colors; color++) {
    const cells = target.map((_, i) => i).filter((i) => target[i] === color).sort((a, b) => layer[a] - layer[b] || a - b);
    let at = 0;
    for (const ammo of splitAmmo(cells.length, typical, rng)) {
      const chunk = cells.slice(at, at + ammo);
      // When is this bucket's work available? Weighted towards its earliest cells.
      const key = chunk.reduce((sum, i) => sum + layer[i], 0) / chunk.length + layer[chunk[0]];
      buckets.push({ color, ammo, key });
      at += ammo;
    }
  }
  buckets.sort((a, b) => a.key - b.key || a.color - b.color);

  const swaps = Math.round(opts.disorder * buckets.length * 1.5);
  const reach = Math.max(1, Math.round(opts.disorder * buckets.length * 0.5));
  for (let n = 0; n < swaps; n++) {
    const i = Math.floor(rng() * buckets.length);
    const j = Math.min(buckets.length - 1, i + 1 + Math.floor(rng() * reach));
    [buckets[i], buckets[j]] = [buckets[j], buckets[i]];
  }

  const columns: BucketSpec[][] = Array.from({ length: opts.columns }, () => []);
  buckets.forEach((b, i) => columns[i % opts.columns].push({ color: b.color, ammo: b.ammo }));
  return columns;
}
