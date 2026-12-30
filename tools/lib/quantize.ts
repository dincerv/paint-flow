/**
 * Pure image → grid steps of the level pipeline (no sharp, no I/O, unit-tested):
 *   quantize (k-means in Lab) → merge tiny regions → corner voids → balance counts to multiples of 10.
 */
import { VOID } from '../../src/core/types';
import { createRng } from '../../src/core/rng';

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, row-major. */
  data: Uint8Array;
}

export interface Grid {
  size: number;
  /** RGB ints, index = color id. */
  palette: number[];
  /** Palette index per cell, VOID for no cell. */
  cells: number[];
}

export type Lab = [number, number, number];

const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export function rgbToLab(rgb: number): Lab {
  const r = lin((rgb >> 16) & 255);
  const g = lin((rgb >> 8) & 255);
  const b = lin(rgb & 255);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const dist2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Weighted k-means with k-means++ seeding. Returns a cluster index per point. */
export function kmeans(points: Lab[], weights: number[], k: number, seed = 1, iters = 40): number[] {
  const rng = createRng(seed);
  const pick = (w: number[]) => {
    const total = w.reduce((a, b) => a + b, 0);
    let r = rng() * total;
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return i;
    return w.length - 1;
  };
  const centroids: Lab[] = [points[pick(weights)]];
  while (centroids.length < Math.min(k, points.length)) {
    const d = points.map((p, i) => Math.min(...centroids.map((c) => dist2(p, c))) * weights[i]);
    if (d.every((x) => x === 0)) break;
    centroids.push(points[pick(d)]);
  }

  let assign = new Array<number>(points.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = points.map((p) => {
      let best = 0;
      for (let c = 1; c < centroids.length; c++) if (dist2(p, centroids[c]) < dist2(p, centroids[best])) best = c;
      return best;
    });
    const stable = next.every((a, i) => a === assign[i]);
    assign = next;
    centroids.forEach((_, c) => {
      let w = 0;
      const sum: Lab = [0, 0, 0];
      points.forEach((p, i) => {
        if (assign[i] !== c) return;
        w += weights[i];
        for (let j = 0; j < 3; j++) sum[j] += p[j] * weights[i];
      });
      if (w > 0) centroids[c] = [sum[0] / w, sum[1] / w, sum[2] / w];
    });
    if (stable && it > 0) break;
  }
  return assign;
}

/**
 * Quantize a size×size image to at most `colors` colors. Transparent pixels become VOID.
 * Each cluster is represented by its most frequent exact source color, so flat-colored
 * art keeps its exact palette instead of a muddy average.
 */
export function quantize(px: Pixels, colors: number, seed = 1): Grid {
  if (px.width !== px.height) throw new Error(`image must be square, got ${px.width}×${px.height}`);
  const n = px.width * px.height;
  const rgbAt = (i: number) => (px.data[i * 4] << 16) | (px.data[i * 4 + 1] << 8) | px.data[i * 4 + 2];
  const opaque = (i: number) => px.data[i * 4 + 3] >= 128;

  const freq = new Map<number, number>();
  for (let i = 0; i < n; i++) if (opaque(i)) freq.set(rgbAt(i), (freq.get(rgbAt(i)) ?? 0) + 1);
  const uniques = [...freq.keys()].sort((a, b) => a - b);
  const assign = kmeans(uniques.map(rgbToLab), uniques.map((u) => freq.get(u)!), colors, seed);

  // Representative color per cluster, then merge clusters that look the same.
  const k = Math.max(...assign) + 1;
  const rep: number[] = [];
  for (let c = 0; c < k; c++) {
    let best = -1;
    uniques.forEach((u, i) => {
      if (assign[i] === c && (best < 0 || freq.get(u)! > freq.get(best)!)) best = u;
    });
    rep.push(best);
  }
  const alias = rep.map((_, c) => c);
  for (let c = 0; c < k; c++) {
    for (let d = 0; d < c; d++) {
      if (alias[d] === d && rep[d] >= 0 && rep[c] >= 0 && Math.sqrt(dist2(rgbToLab(rep[c]), rgbToLab(rep[d]))) < 10) {
        alias[c] = d;
        break;
      }
    }
  }

  const clusterOf = new Map(uniques.map((u, i) => [u, alias[assign[i]]]));
  const cells = Array.from({ length: n }, (_, i) => (opaque(i) ? clusterOf.get(rgbAt(i))! : VOID));
  return compact({ size: px.width, palette: rep, cells });
}

/** Drop unused colors and renumber by cell count (most common = 0). */
export function compact(grid: Grid): Grid {
  const counts = new Map<number, number>();
  for (const c of grid.cells) if (c !== VOID) counts.set(c, (counts.get(c) ?? 0) + 1);
  const order = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a - b);
  const remap = new Map(order.map((c, i) => [c, i]));
  return {
    size: grid.size,
    palette: order.map((c) => grid.palette[c]),
    cells: grid.cells.map((c) => (c === VOID ? VOID : remap.get(c)!)),
  };
}

export function neighbors(i: number, size: number, diagonal = false): number[] {
  const r = Math.floor(i / size);
  const c = i % size;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if ((dr === 0 && dc === 0) || (!diagonal && dr !== 0 && dc !== 0)) continue;
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) out.push(rr * size + cc);
    }
  }
  return out;
}

export const mergeSmallRegions = (grid: Grid, minRegion: number): Grid => compact({ ...grid, cells: mergeSpecks(grid.cells, grid.size, minRegion) });

/** Recolor connected regions smaller than `minRegion` cells to their most common neighbor color. */
export function mergeSpecks(source: number[], size: number, minRegion: number): number[] {
  const cells = source.slice();
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    const seen = new Uint8Array(cells.length);
    for (let start = 0; start < cells.length; start++) {
      if (seen[start] || cells[start] === VOID) continue;
      const color = cells[start];
      const comp = [start];
      seen[start] = 1;
      for (let q = 0; q < comp.length; q++) {
        for (const nb of neighbors(comp[q], size)) {
          if (!seen[nb] && cells[nb] === color) {
            seen[nb] = 1;
            comp.push(nb);
          }
        }
      }
      if (comp.length >= minRegion) continue;
      const around = new Map<number, number>();
      for (const i of comp) {
        for (const nb of neighbors(i, size)) {
          if (cells[nb] !== color && cells[nb] !== VOID) around.set(cells[nb], (around.get(cells[nb]) ?? 0) + 1);
        }
      }
      const target = [...around.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
      if (target === undefined) continue;
      for (const i of comp) cells[i] = target;
      changed = true;
    }
    if (!changed) break;
  }
  return cells;
}

export const addCornerVoids = (grid: Grid): Grid => compact({ ...grid, cells: voidCorners(grid.cells, grid.size) });

/** Void a few cells (corners first: rounded postcard corners) so the paintable total is a multiple of 10. */
export function voidCorners(source: number[], size: number): number[] {
  const cells = source.slice();
  let need = cells.filter((c) => c !== VOID).length % 10;
  const n = size - 1;
  const order = [
    [0, 0], [0, n], [n, 0], [n, n],
    [0, 1], [0, n - 1], [n, 1], [n, n - 1],
    [1, 0], [1, n], [n - 1, 0], [n - 1, n],
  ];
  for (const [r, c] of order) {
    if (need === 0) break;
    if (cells[r * size + c] !== VOID) {
      cells[r * size + c] = VOID;
      need--;
    }
  }
  if (need) throw new Error('could not place corner voids');
  return cells;
}

/** Nearest multiples of 10 for each color count (tiny colors → 0), adjusted so they still add up to the total. */
export function tensTargets(c: number[]): number[] {
  const total = c.reduce((a, b) => a + b, 0);
  if (total % 10) throw new Error(`paintable cells (${total}) must be a multiple of 10; add voids first`);

  const t = c.map((x) => (x < 5 ? 0 : Math.max(10, Math.round(x / 10) * 10)));
  let diff = t.reduce((a, b) => a + b, 0) - total;
  while (diff !== 0) {
    const dir = diff > 0 ? -10 : 10;
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < c.length; i++) {
      const nt = t[i] + dir;
      if (nt < 0 || (nt === 0 && c[i] >= 10)) continue;
      const cost = Math.abs(c[i] - nt) - Math.abs(c[i] - t[i]);
      if (cost < bestCost) {
        best = i;
        bestCost = cost;
      }
    }
    if (best < 0) throw new Error('cannot balance color counts');
    t[best] += dir;
    diff += dir;
  }
  return t;
}

/**
 * Make every color's cell count a multiple of 10 (buckets hold 10/20/30/40) by recoloring
 * boundary cells. Each color rounds to its nearest multiple of 10 (tiny colors vanish or grow
 * to 10), with the cheapest rounding flips so the totals agree. Surplus cells move to adjacent
 * colors that are short, preferring cells mostly surrounded by that color (least visible change);
 * when a surplus color touches no short color, cells hop one step closer to one.
 */
export function balanceToTens(grid: Grid): Grid {
  const { size } = grid;
  const cells = grid.cells.slice();
  const k = grid.palette.length;
  const c = new Array<number>(k).fill(0);
  for (const x of cells) if (x !== VOID) c[x]++;
  const total = c.reduce((a, b) => a + b, 0);
  const t = tensTargets(c);

  for (let guard = 0; c.some((x, i) => x > t[i]); guard++) {
    if (guard > total) throw new Error('balancing did not converge');
    // Distance (in the color adjacency graph) from each color to the nearest short color.
    const adj = Array.from({ length: k }, () => new Set<number>());
    cells.forEach((x, i) => {
      if (x === VOID) return;
      for (const nb of neighbors(i, size)) if (cells[nb] !== VOID && cells[nb] !== x) adj[x].add(cells[nb]);
    });
    const dist = new Array<number>(k).fill(Infinity);
    const queue = [...Array(k).keys()].filter((i) => c[i] < t[i]);
    queue.forEach((i) => (dist[i] = 0));
    for (let q = 0; q < queue.length; q++) {
      for (const nb of adj[queue[q]]) {
        if (dist[nb] === Infinity) {
          dist[nb] = dist[queue[q]] + 1;
          queue.push(nb);
        }
      }
    }

    let bestCell = -1;
    let bestTo = -1;
    let bestKey = Infinity;
    cells.forEach((g, i) => {
      if (g === VOID || c[g] <= t[g]) return;
      for (const nb of neighbors(i, size)) {
        const to = cells[nb];
        if (to === VOID || to === g || dist[to] >= dist[g]) continue;
        const score = neighbors(i, size, true).filter((j) => cells[j] === to).length;
        const key = dist[to] * 100 - score;
        if (key < bestKey) {
          bestKey = key;
          bestCell = i;
          bestTo = to;
        }
      }
    });
    if (bestCell < 0) throw new Error('surplus color cannot reach a short color');
    c[cells[bestCell]]--;
    c[bestTo]++;
    cells[bestCell] = bestTo;
  }
  return compact({ ...grid, cells });
}

export const toHex = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`;

export function toGridStrings(grid: Grid): string[] {
  const rows: string[] = [];
  for (let r = 0; r < grid.size; r++) {
    rows.push(grid.cells.slice(r * grid.size, (r + 1) * grid.size).map((c) => (c === VOID ? '.' : String(c))).join(''));
  }
  return rows;
}

/** Full pure pipeline after loading: quantize → merge specks → voids → balance. */
export function imageToGrid(px: Pixels, opts: { colors: number; minRegion?: number; seed?: number }): Grid {
  let grid = quantize(px, opts.colors, opts.seed ?? 1);
  grid = mergeSmallRegions(grid, opts.minRegion ?? 2);
  grid = addCornerVoids(grid);
  return balanceToTens(grid);
}
