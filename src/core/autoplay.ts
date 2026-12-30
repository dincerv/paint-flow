import { canLaunch, createGame, exposedColorCounts, step, tapQueue, tapTray } from './sim';
import type { GameState, LevelData, TapResult } from './types';

export type Action = { kind: 'queue'; col: number } | { kind: 'tray'; slot: number };

export function applyAction(s: GameState, a: Action): TapResult {
  return a.kind === 'queue' ? tapQueue(s, a.col) : tapTray(s, a.slot);
}

/**
 * Greedy policy: launch the bucket whose color has the most exposed cells not
 * already covered by ammo on the belt (tray buckets win ties, freeing a slot).
 * If nothing is useful and the belt is idle, dig into the queue while the tray
 * has room, otherwise recycle a tray bucket. Used by tests, dev autoplay and
 * as the baseline for the M2 solver.
 */
export function chooseAction(s: GameState): Action | null {
  if (!canLaunch(s) || s.launching.length > 0) return null;

  const exposed = exposedColorCounts(s);
  const committed = new Map<number, number>();
  for (const { bucket } of s.belt) committed.set(bucket.color, (committed.get(bucket.color) ?? 0) + bucket.ammo);
  const useful = (color: number) => (exposed.get(color) ?? 0) - (committed.get(color) ?? 0);

  let best: Action | null = null;
  let bestScore = 0;
  for (let slot = 0; slot < s.tray.length; slot++) {
    const b = s.tray[slot];
    const u = b ? useful(b.color) : 0;
    if (u > 0 && u * 2 + 1 > bestScore) {
      best = { kind: 'tray', slot };
      bestScore = u * 2 + 1;
    }
  }
  for (let col = 0; col < s.queue.length; col++) {
    const b = s.queue[col][0];
    const u = b ? useful(b.color) : 0;
    if (u > 0 && u * 2 > bestScore) {
      best = { kind: 'queue', col };
      bestScore = u * 2;
    }
  }
  if (best) return best;
  if (s.belt.length > 0) return null; // wait: the belt may expose new cells

  const freeSlots = s.tray.filter((b) => b === null).length;
  if (freeSlots > 0) {
    // Dig: prefer the column whose *next* bucket would be useful.
    let digCol = -1;
    let digScore = -Infinity;
    for (let col = 0; col < s.queue.length; col++) {
      const column = s.queue[col];
      if (column.length === 0) continue;
      const score = column[1] ? useful(column[1].color) : -1;
      if (score > digScore) {
        digCol = col;
        digScore = score;
      }
    }
    if (digCol >= 0) return { kind: 'queue', col: digCol };
  }
  const slot = s.tray.findIndex((b) => b !== null);
  return slot >= 0 ? { kind: 'tray', slot } : null;
}

export function autoplay(level: LevelData, maxTicks = 50_000): { state: GameState; taps: number } {
  const s = createGame(level);
  let taps = 0;
  while (s.status === 'playing' && s.tick < maxTicks) {
    const a = chooseAction(s);
    if (a && applyAction(s, a).ok) taps++;
    step(s);
  }
  return { state: s, taps };
}
