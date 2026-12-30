/**
 * Pure image → grid steps for a FIXED set of bullet colors (no sharp, no I/O, unit-tested).
 * The picture itself is shown on the tiles, so a cell only needs to know which bullet paints it:
 *   every pixel votes for its nearest bullet color → majority wins → counts become multiples of 10.
 */
import { VOID } from '../../src/core/types';
import { dist2, kmeans, mergeSpecks, neighbors, rgbToLab, tensTargets, voidCorners, type Grid, type Pixels } from './quantize';

/** Colors closer than this (Lab ΔE) are hard to tell apart as bullets and dots. */
export const MIN_CONTRAST = 28;

export const contrast = (a: number, b: number): number => Math.sqrt(dist2(rgbToLab(a), rgbToLab(b)));

/**
 * At most `max` dominant colors of a picture, each clearly different from the others. Over-clusters
 * first, then merges look-alikes and the least important clusters, so gradients, noise and
 * anti-aliased edges end up in the color they belong to instead of becoming in-between tones.
 */
export function dominantPalette(px: Pixels, max: number, seed = 1): number[] {
  // Histogram with 4 bits per channel: photos have as many colors as pixels.
  const bins = new Map<number, [number, number, number, number]>();
  for (let o = 0; o < px.data.length; o += 4) {
    if (px.data[o + 3] < 128) continue;
    const key = ((px.data[o] >> 4) << 8) | ((px.data[o + 1] >> 4) << 4) | (px.data[o + 2] >> 4);
    const b = bins.get(key) ?? [0, 0, 0, 0];
    for (let j = 0; j < 3; j++) b[j] += px.data[o + j];
    b[3]++;
    bins.set(key, b);
  }
  if (bins.size === 0) throw new Error('picture is fully transparent');
  const rgb = (b: number[]) => (Math.round(b[0] / b[3]) << 16) | (Math.round(b[1] / b[3]) << 8) | Math.round(b[2] / b[3]);
  const points = [...bins.values()];
  const assign = kmeans(points.map((b) => rgbToLab(rgb(b))), points.map((b) => b[3]), max + 5, seed);
  const clusters: number[][] = [];
  points.forEach((b, i) => {
    const c = (clusters[assign[i]] ??= [0, 0, 0, 0]);
    for (let j = 0; j < 4; j++) c[j] += b[j];
  });
  let list = clusters.filter(Boolean);
  for (;;) {
    let pair: [number, number] | null = null;
    let best = Infinity;
    let close = false;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const d = contrast(rgb(list[i]), rgb(list[j]));
        const tooClose = d < MIN_CONTRAST;
        if (close && !tooClose) continue;
        // Look-alikes first; after that Ward's criterion: small clusters give way before big ones.
        const cost = tooClose ? d : (d * d * list[i][3] * list[j][3]) / (list[i][3] + list[j][3]);
        if (cost < best || (tooClose && !close)) {
          best = cost;
          pair = [i, j];
          close = tooClose;
        }
      }
    if (!pair || (!close && list.length <= max)) break;
    const [a, b] = pair as [number, number];
    const merged = list[a].map((x, j) => x + list[b][j]);
    list = [...list.filter((_, i) => i !== a && i !== b), merged];
  }
  return list.sort((a, b) => b[3] - a[3]).map(rgb);
}

export interface Votes {
  cells: number[];
  /** Share (0..1) of the cell's pixels nearest to each color: share[cell * colors + color]. */
  share: Float32Array;
}

/** Per pixel, the index of the nearest palette color; 255 where the picture is transparent. */
function nearestColors(px: Pixels, palette: number[]): Uint8Array {
  const labs = palette.map(rgbToLab);
  return Uint8Array.from({ length: px.width * px.height }, (_, i) => {
    const o = i * 4;
    if (px.data[o + 3] < 128) return 255;
    const lab = rgbToLab((px.data[o] << 16) | (px.data[o + 1] << 8) | px.data[o + 2]);
    let best = 0;
    for (let c = 1; c < labs.length; c++) if (dist2(lab, labs[c]) < dist2(lab, labs[best])) best = c;
    return best;
  });
}

/** Average color of some pixels (offsets into px), mixed like light: that is how the eye blends them. */
function averageColor(px: Pixels, pixels: Iterable<number>): number | null {
  const sum = [0, 0, 0];
  let n = 0;
  for (const i of pixels) {
    for (let j = 0; j < 3; j++) sum[j] += (px.data[i * 4 + j] / 255) ** 2.2;
    n++;
  }
  if (!n) return null;
  const [r, g, b] = sum.map((s) => Math.round((s / n) ** (1 / 2.2) * 255));
  return (r << 16) | (g << 8) | b;
}

const cellOfPixel = (i: number, width: number, size: number): number => {
  const s = width / size;
  return Math.floor(Math.floor(i / width) / s) * size + Math.floor((i % width) / s);
};

/**
 * Move every bullet color to the color its tiles really have, so the paint in the bucket and the
 * picture it uncovers match. Never brings two colors closer together than players can tell apart.
 */
export function fitPalette(px: Pixels, size: number, palette: number[], rounds = 4): number[] {
  const closest = (p: number[]) => Math.min(Infinity, ...p.flatMap((a, i) => p.slice(i + 1).map((b) => contrast(a, b))));
  let now = palette;
  for (let round = 0; round < rounds; round++) {
    const nearest = nearestColors(px, now);
    const { cells } = voteCells(px, size, now);
    const groups = now.map(() => [] as number[]);
    nearest.forEach((c, i) => {
      if (c !== 255 && cells[cellOfPixel(i, px.width, size)] === c) groups[c].push(i);
    });
    const goal = now.map((c, k) => averageColor(px, groups[k]) ?? c);
    const floor = Math.min(MIN_CONTRAST, closest(now));
    let next = now;
    for (let t = 1; t > 0; t -= 0.25) {
      const tried = now.map((c, k) => mixRgb(c, goal[k], t));
      if (closest(tried) >= floor) {
        next = tried;
        break;
      }
    }
    if (next.every((c, k) => c === now[k])) break;
    now = next;
  }
  return now;
}

const mixRgb = (a: number, b: number, t: number): number =>
  [16, 8, 0].reduce((out, shift) => {
    const x = (a >> shift) & 255;
    return out | (Math.round(x + (((b >> shift) & 255) - x) * t) << shift);
  }, 0);

/**
 * `px` is the picture at size·s × size·s pixels. Voting instead of averaging matters where a cell
 * is part tower, part sky: the average is a color that is in neither.
 */
export function voteCells(px: Pixels, size: number, palette: number[]): Votes {
  const s = px.width / size;
  if (px.width !== px.height || !Number.isInteger(s)) throw new Error(`picture must be square and a multiple of ${size} px`);
  const nearest = nearestColors(px, palette);
  const k = palette.length;
  const share = new Float32Array(size * size * k);
  const cells = Array.from({ length: size * size }, (_, cell) => {
    const x0 = (cell % size) * s;
    const y0 = Math.floor(cell / size) * s;
    let opaque = 0;
    for (let y = y0; y < y0 + s; y++) {
      for (let x = x0; x < x0 + s; x++) {
        const color = nearest[y * px.width + x];
        if (color === 255) continue;
        opaque++;
        share[cell * k + color]++;
      }
    }
    if (opaque < (s * s) / 2) return VOID;
    let win = 0;
    for (let c = 0; c < k; c++) {
      share[cell * k + c] /= opaque;
      if (share[cell * k + c] > share[cell * k + win]) win = c;
    }
    return win;
  });
  return { cells, share };
}

/**
 * Make every color's count a multiple of 10 by recoloring the most ambiguous cells: those where the
 * picture supports the new color almost as much as the old one. A left-right symmetric grid stays
 * symmetric, because its cells then move in mirrored pairs.
 */
export function balanceByVotes(source: number[], size: number, k: number, share: Float32Array): number[] {
  const cells = source.slice();
  const count = new Array<number>(k).fill(0);
  for (const c of cells) if (c !== VOID) count[c]++;
  const want = tensTargets(count);
  const mirror = (i: number) => i - (i % size) + (size - 1 - (i % size));
  let symmetric = cells.every((c, i) => c === cells[mirror(i)]);

  while (count.some((n, c) => n !== want[c])) {
    let best: { unit: number[]; to: number } | null = null;
    let bestCost = Infinity;
    cells.forEach((from, i) => {
      if (from === VOID) return;
      const unit = symmetric && mirror(i) !== i ? [i, mirror(i)] : [i];
      if (count[from] - want[from] < unit.length) return;
      for (let to = 0; to < k; to++) {
        if (want[to] - count[to] < unit.length) continue;
        // Growing an existing area costs nothing extra; a lone speck is the last resort.
        const touches = neighbors(i, size).some((n) => cells[n] === to);
        const cost = share[i * k + from] - share[i * k + to] + (touches ? 0 : 1);
        if (cost < bestCost) {
          bestCost = cost;
          best = { unit, to };
        }
      }
    });
    if (!best) {
      if (!symmetric) throw new Error('balancing did not converge');
      symmetric = false; // an odd remainder cannot be split over mirrored pairs
      continue;
    }
    const { unit, to } = best as { unit: number[]; to: number };
    for (const i of unit) {
      count[cells[i]]--;
      count[to]++;
      cells[i] = to;
    }
  }
  return cells;
}

export interface Match {
  grid: Grid;
  /** Cells each palette color won in the picture, before counts were rounded to multiples of 10. */
  won: number[];
  /** Cells recolored by that rounding. */
  recolored: number;
  /** Per grid color: how far (Lab ΔE) its tiles' average color is from the bucket. Below ~10 reads as the same paint. */
  mismatch: number[];
}

/** Full pure pipeline: vote → merge specks → corner voids → balance. Keeps the palette's order. */
export function matchToGrid(px: Pixels, size: number, palette: number[], minRegion = 2): Match {
  const { cells: voted, share } = voteCells(px, size, palette);
  const clean = voidCorners(mergeSpecks(voted, size, minRegion), size);
  const cells = balanceByVotes(clean, size, palette.length, share);
  const used = palette.map((_, c) => c).filter((c) => cells.includes(c));
  const pixelsOf = used.map(() => [] as number[]);
  for (let i = 0; i < px.width * px.height; i++) {
    const c = cells[cellOfPixel(i, px.width, size)];
    if (c !== VOID && px.data[i * 4 + 3] >= 128) pixelsOf[used.indexOf(c)].push(i);
  }
  return {
    grid: { size, palette: used.map((c) => palette[c]), cells: cells.map((c) => (c === VOID ? VOID : used.indexOf(c))) },
    won: palette.map((_, c) => clean.filter((x) => x === c).length),
    recolored: cells.filter((c, i) => c !== clean[i]).length,
    mismatch: used.map((c, k) => contrast(palette[c], averageColor(px, pixelsOf[k]) ?? palette[c])),
  };
}
