import type { LevelData } from '../core';
import type { KeyValueStore } from '../services/storage';

const KEY = 'progress';

interface ProgressData {
  version: 1;
  /** Ids of completed levels. Ids are stable across level rebuilds. */
  completed: string[];
  /** Level id → the day its postcard was collected (YYYY-MM-DD), for the postmark. Missing in older saves. */
  days?: Record<string, string>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What can be used of a save. Anything damaged is left out; with nothing left, the game starts fresh. */
function read(json: string | null): { completed: string[]; days: Map<string, string> } {
  let data: unknown;
  try {
    data = JSON.parse(json ?? 'null');
  } catch {
    /* not JSON at all */
  }
  if (!isObject(data) || data.version !== 1) return { completed: [], days: new Map() };
  const { completed, days } = data;
  return {
    completed: Array.isArray(completed) ? completed.filter((id) => typeof id === 'string') : [],
    days: new Map(Object.entries(isObject(days) ? days : {}).filter((d): d is [string, string] => typeof d[1] === 'string' && /^\d{4}-\d\d-\d\d$/.test(d[1]))),
  };
}

/** Today where the player is, as YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** Which postcards are done. Levels unlock one after another. */
export class Progress {
  private constructor(
    private store: KeyValueStore,
    private levels: readonly LevelData[],
    private completed: Set<string>,
    private days: Map<string, string>,
  ) {}

  static async load(store: KeyValueStore, levels: readonly LevelData[]): Promise<Progress> {
    const { completed, days } = read(await store.get(KEY));
    return new Progress(store, levels, new Set(completed), days);
  }

  isCompleted(index: number): boolean {
    const level = this.levels[index];
    return !!level && this.completed.has(level.id);
  }

  isUnlocked(index: number): boolean {
    return index === 0 || this.isCompleted(index) || this.isCompleted(index - 1);
  }

  /** First level not completed yet (the last level once everything is done). */
  current(): number {
    const i = this.levels.findIndex((_, idx) => !this.isCompleted(idx));
    return i < 0 ? this.levels.length - 1 : i;
  }

  get completedCount(): number {
    return this.levels.filter((l) => this.completed.has(l.id)).length;
  }

  /** The day the level's postcard was collected, if known. */
  day(index: number): string | undefined {
    return this.days.get(this.levels[index]?.id);
  }

  async complete(index: number): Promise<void> {
    const level = this.levels[index];
    if (!level || this.completed.has(level.id)) return;
    this.completed.add(level.id);
    this.days.set(level.id, today());
    const data: ProgressData = { version: 1, completed: [...this.completed], days: Object.fromEntries(this.days) };
    await this.store.set(KEY, JSON.stringify(data));
  }
}
