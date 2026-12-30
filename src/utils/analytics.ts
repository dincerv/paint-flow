import type { KeyValueStore } from '../services/storage';

const KEY = 'analytics';
/** The list keeps the latest events only; the totals keep counting. */
export const RECENT_MAX = 100;

const EVENTS = ['level_start', 'level_complete', 'level_fail', 'continue_used', 'album_open', 'replay_level'] as const;
export type GameEventName = (typeof EVENTS)[number];

export interface EventInfo {
  /** 1-based, as the player sees it. */
  level?: number;
  /** level_fail: how much of the postcard was uncovered, in %. */
  uncovered?: number;
}

interface Entry extends EventInfo {
  event: GameEventName;
  /** ISO time. The time between two entries is how long the player took. */
  at: string;
}

interface Summary {
  version: 1;
  totals: Partial<Record<GameEventName, number>>;
  recent: Entry[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEvent = (v: unknown): v is GameEventName => EVENTS.includes(v as GameEventName);

/** What can be used of a saved summary. Anything damaged is left out. */
function read(json: string | null): Summary {
  let data: unknown;
  try {
    data = JSON.parse(json ?? 'null');
  } catch {
    /* not JSON at all */
  }
  const { totals, recent } = isObject(data) && data.version === 1 ? data : ({} as Record<string, unknown>);
  return {
    version: 1,
    totals: Object.fromEntries(Object.entries(isObject(totals) ? totals : {}).filter(([k, n]) => isEvent(k) && Number.isFinite(n))),
    recent: Array.isArray(recent) ? recent.filter((e): e is Entry => isObject(e) && isEvent(e.event)) : [],
  };
}

/**
 * The one place that hears about what players do. For now it writes to the console and to a small summary on
 * the device (`paintflow:analytics`); nothing leaves it. An analytics SDK or an ad layer is called from `track`.
 */
export class Analytics {
  private constructor(
    private store: KeyValueStore,
    private summary: Summary,
  ) {}

  static async load(store: KeyValueStore): Promise<Analytics> {
    return new Analytics(store, read(await store.get(KEY)));
  }

  track(event: GameEventName, info: EventInfo = {}): void {
    const { totals, recent } = this.summary;
    totals[event] = (totals[event] ?? 0) + 1;
    recent.push({ event, ...info, at: new Date().toISOString() });
    recent.splice(0, recent.length - RECENT_MAX);
    console.info('[analytics]', event, info);
    void this.store.set(KEY, JSON.stringify(this.summary));
  }
}
