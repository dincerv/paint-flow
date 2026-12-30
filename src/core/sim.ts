import { assertValidLevel, parseGrid } from './level';
import { getTrack, loopLength } from './track';
import { VOID, type Bucket, type GameEvent, type GameState, type LevelData, type TapResult } from './types';

export interface SimOptions {
  /** Minimum distance (in stations) between buckets at the entry. */
  entrySpacing?: number;
}

/** Bigger boards have smaller cells, so buckets need more stations between them. */
export const defaultEntrySpacing = (size: number): number => Math.max(2, Math.ceil(size / 8));

export function createGame(level: LevelData, opts: SimOptions = {}): GameState {
  assertValidLevel(level);
  const target = parseGrid(level);
  let nextId = 0;
  return {
    size: level.size,
    loopLength: loopLength(level.size),
    entrySpacing: opts.entrySpacing ?? defaultEntrySpacing(level.size),
    beltCapacity: level.beltCapacity,
    target,
    painted: target.map((c) => c === VOID),
    remaining: target.filter((c) => c !== VOID).length,
    queue: level.queue.map((col) => col.map((b) => ({ id: nextId++, color: b.color, ammo: b.ammo }))),
    belt: [],
    launching: [],
    tray: new Array<Bucket | null>(level.traySlots).fill(null),
    status: 'playing',
    overflow: null,
    rescued: false,
    tick: 0,
  };
}

/** True if a tapped bucket would be accepted (belt + waiting buckets below capacity). */
export function canLaunch(s: GameState): boolean {
  return s.status === 'playing' && s.belt.length + s.launching.length < s.beltCapacity;
}

/** Tap the front bucket of a queue column. */
export function tapQueue(s: GameState, col: number): TapResult {
  const column = s.queue[col];
  if (s.status !== 'playing') return { ok: false, reason: 'not-playing' };
  if (!column || column.length === 0) return { ok: false, reason: 'empty' };
  if (!canLaunch(s)) return { ok: false, reason: 'belt-full' };
  const bucket = column.shift()!;
  return { ok: true, events: launch(s, bucket, 'queue', col) };
}

/** Tap a bucket in the holding tray to send it back onto the belt. */
export function tapTray(s: GameState, slot: number): TapResult {
  const bucket = s.tray[slot];
  if (s.status !== 'playing') return { ok: false, reason: 'not-playing' };
  if (!bucket) return { ok: false, reason: 'empty' };
  if (!canLaunch(s)) return { ok: false, reason: 'belt-full' };
  s.tray[slot] = null;
  return { ok: true, events: launch(s, bucket, 'tray', slot) };
}

/** Tray slots a rescue adds: one for the bucket that did not fit, the rest is room to breathe. */
export const RESCUE_SLOTS = 2;

/** Once per attempt, a lost game can go on where it stopped, with a longer tray. */
export function rescue(s: GameState, slots = RESCUE_SLOTS): boolean {
  if (s.status !== 'lost' || !s.overflow || s.rescued) return false;
  s.tray.push(s.overflow, ...new Array<null>(slots - 1).fill(null));
  s.overflow = null;
  s.rescued = true;
  s.status = 'playing';
  return true;
}

/** 0..1 share of the cells that are painted. */
export function paintedShare(s: GameState): number {
  return 1 - s.remaining / s.target.filter((c) => c !== VOID).length;
}

function launch(s: GameState, bucket: Bucket, from: 'queue' | 'tray', index: number): GameEvent[] {
  const events: GameEvent[] = [{ type: 'launch', bucketId: bucket.id, from, index }];
  s.launching.push(bucket);
  admit(s, events);
  return events;
}

function entryClear(s: GameState): boolean {
  const gap = s.entrySpacing;
  return s.belt.every((b) => b.pos >= gap && b.pos <= s.loopLength - gap);
}

function admit(s: GameState, events: GameEvent[]): void {
  if (s.launching.length === 0 || !entryClear(s)) return;
  const bucket = s.launching.shift()!;
  s.belt.push({ bucket, pos: 0 });
  events.push({ type: 'enter', bucketId: bucket.id });
}

/** First unpainted cell along a ray (painted and void cells are transparent), or -1. */
export function firstUnpainted(s: GameState, ray: readonly number[]): number {
  for (const cell of ray) if (!s.painted[cell]) return cell;
  return -1;
}

/** Advance the belt by one station and resolve firing, pops, tray, win and lose. */
export function step(s: GameState): GameEvent[] {
  const events: GameEvent[] = [];
  if (s.status !== 'playing') return events;
  s.tick++;

  const track = getTrack(s.size);
  const kept: GameState['belt'] = [];
  for (let i = 0; i < s.belt.length; i++) {
    const slot = s.belt[i];
    const { bucket } = slot;
    slot.pos++;

    if (slot.pos >= s.loopLength) {
      // Full loop with ammo left (empty buckets pop the moment they hit 0).
      const free = s.tray.indexOf(null);
      if (free < 0) {
        s.status = 'lost';
        s.overflow = bucket;
        s.belt = kept.concat(s.belt.slice(i + 1));
        events.push({ type: 'lose', bucketId: bucket.id });
        return events;
      }
      s.tray[free] = bucket;
      events.push({ type: 'tray', bucketId: bucket.id, slot: free });
      continue;
    }

    const cell = firstUnpainted(s, track[slot.pos].ray);
    if (cell >= 0 && s.target[cell] === bucket.color) {
      s.painted[cell] = true;
      s.remaining--;
      bucket.ammo--;
      events.push({ type: 'fire', bucketId: bucket.id, pos: slot.pos, cell, color: bucket.color, ammoLeft: bucket.ammo });
      if (bucket.ammo === 0) {
        events.push({ type: 'pop', bucketId: bucket.id, pos: slot.pos });
        continue;
      }
    }
    kept.push(slot);
  }
  s.belt = kept;

  if (s.remaining === 0) {
    s.status = 'won';
    events.push({ type: 'win' });
    return events;
  }
  admit(s, events);
  return events;
}

/** Cells a bucket could hit right now: the first unpainted cell of every row/column, from every side. */
export function exposedCells(s: GameState): Set<number> {
  const seen = new Set<number>();
  for (const station of getTrack(s.size)) {
    const cell = firstUnpainted(s, station.ray);
    if (cell >= 0) seen.add(cell);
  }
  return seen;
}

/** Exposed cells counted per color. */
export function exposedColorCounts(s: GameState): Map<number, number> {
  const counts = new Map<number, number>();
  for (const cell of exposedCells(s)) counts.set(s.target[cell], (counts.get(s.target[cell]) ?? 0) + 1);
  return counts;
}
