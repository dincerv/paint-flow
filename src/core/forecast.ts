import { applyAction, type Action } from './autoplay';
import { firstUnpainted, step } from './sim';
import { getTrack } from './track';
import type { GameEvent, GameState } from './types';

/** A bucket that comes back with paint left, and the tray slot it will take. */
export interface Landing {
  bucketId: number;
  color: number;
  slot: number;
}

export interface Forecast {
  /** Cells the bucket paints on its next round, in order. */
  cells: number[];
  /** Paint it starts with, and what is left when the round is over. */
  ammo: number;
  left: number;
  /** Used up, back to a tray slot, or back with the tray full (which loses the game). */
  end: 'empty' | 'tray' | 'no-room';
  /** Every bucket that comes back to the tray, in order: this one and those already on the belt. */
  landings: Landing[];
}

/** Runs the game without further taps until the belt is empty (or the game is over). */
function playOut(s: GameState, onEvent?: (e: GameEvent) => void): Landing[] {
  const landings: Landing[] = [];
  while (s.status === 'playing' && s.belt.length + s.launching.length > 0) {
    for (const e of step(s)) {
      if (e.type === 'tray') landings.push({ bucketId: e.bucketId, slot: e.slot, color: s.tray[e.slot]!.color });
      onEvent?.(e);
    }
  }
  return landings;
}

/** Tray slots that are as good as taken: where the buckets on the belt will land if nothing else is tapped. */
export const landings = (state: GameState): Landing[] => playOut(structuredClone(state));

/**
 * What this bucket will do if it is sent now and nothing else is tapped until its round is over.
 * Runs the real rules on a copy, so buckets already on the belt are taken into account.
 * Null when it cannot be sent (belt full, nothing there).
 */
export function forecast(state: GameState, action: Action): Forecast | null {
  const bucket = action.kind === 'queue' ? state.queue[action.col]?.[0] : state.tray[action.slot];
  if (!bucket) return null;
  const s = structuredClone(state);
  if (!applyAction(s, action).ok) return null;
  const out: Forecast = { cells: [], ammo: bucket.ammo, left: bucket.ammo, end: 'no-room', landings: [] };
  out.landings = playOut(s, (e) => {
    if (e.type === 'fire' && e.bucketId === bucket.id) {
      out.cells.push(e.cell);
      out.left = e.ammoLeft;
      if (out.left === 0) out.end = 'empty';
    }
    if (e.type === 'tray' && e.bucketId === bucket.id) out.end = 'tray';
  });
  return out;
}

/** Stations until some bucket on the belt paints again, looking at most `max` ahead (`max + 1` = none). */
export function nextFireIn(s: GameState, max: number): number {
  const track = getTrack(s.size);
  for (let d = 1; d <= max; d++) {
    for (const { bucket, pos } of s.belt) {
      if (pos + d >= s.loopLength) continue;
      const cell = firstUnpainted(s, track[pos + d].ray);
      if (cell >= 0 && s.target[cell] === bucket.color) return d;
    }
  }
  return max + 1;
}
