/**
 * The conveyor is a clockwise loop of 4N+4 stations around an N×N board:
 *
 *   pos 0              bottom-left corner (entry / exit)
 *   pos 1..N           left side, rows N-1 → 0, looking right
 *   pos N+1            top-left corner
 *   pos N+2..2N+1      top side, cols 0 → N-1, looking down
 *   pos 2N+2           top-right corner
 *   pos 2N+3..3N+2     right side, rows 0 → N-1, looking left
 *   pos 3N+3           bottom-right corner
 *   pos 3N+4..4N+3     bottom side, cols N-1 → 0, looking up
 *   pos 4N+4           = loop complete (back at the entry)
 *
 * Each side station has a precomputed inward "ray": cell indices in look order.
 * Corners have an empty ray and never fire.
 */
export type Side = 'left' | 'top' | 'right' | 'bottom' | 'corner';

export interface Station {
  side: Side;
  /** Row (left/right) or column (top/bottom); -1 for corners. */
  line: number;
  ray: readonly number[];
}

export const loopLength = (size: number): number => 4 * size + 4;

const cache = new Map<number, readonly Station[]>();

export function getTrack(size: number): readonly Station[] {
  const cached = cache.get(size);
  if (cached) return cached;

  const N = size;
  const idx = (r: number, c: number) => r * N + c;
  const steps = [...Array(N).keys()];
  const corner = (): Station => ({ side: 'corner', line: -1, ray: [] });
  const track: Station[] = [corner()];

  for (const k of steps) {
    const r = N - 1 - k;
    track.push({ side: 'left', line: r, ray: steps.map((c) => idx(r, c)) });
  }
  track.push(corner());
  for (const c of steps) track.push({ side: 'top', line: c, ray: steps.map((r) => idx(r, c)) });
  track.push(corner());
  for (const r of steps) track.push({ side: 'right', line: r, ray: steps.map((k) => idx(r, N - 1 - k)) });
  track.push(corner());
  for (const k of steps) {
    const c = N - 1 - k;
    track.push({ side: 'bottom', line: c, ray: steps.map((j) => idx(N - 1 - j, c)) });
  }

  cache.set(size, track);
  return track;
}
