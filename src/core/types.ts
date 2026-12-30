/** Grid value for "no cell here" (e.g. rounded postcard corners). Never painted, never blocks. */
export const VOID = -1;

export interface BucketSpec {
  color: number;
  ammo: number;
}

/** Level file format (also the output format of the M2 pipeline). */
export interface LevelData {
  id: string;
  name: string;
  location: string;
  size: number;
  /** '#rrggbb' per color index. */
  palette: string[];
  /** `size` rows of `size` chars: '0'-'9' = palette index, '.' = void. */
  grid: string[];
  /** Columns of buckets; index 0 of each column is the front (tappable) bucket. */
  queue: BucketSpec[][];
  beltCapacity: number;
  traySlots: number;
  hard?: boolean;
  /** Album chapter, e.g. "Paris, France". */
  chapter?: string;
  /** 0–100 from the solver (higher = harder). Informational. */
  difficulty?: number;
  /** Source art the level was generated from. */
  art?: string;
  /** Picture shown on the painted tiles, relative to public/. Without it tiles get their flat bullet color. */
  image?: string;
  /** What the player adds by hand once every cell is painted. Without it the level ends right away. */
  finish?: {
    /** Transparent layer over `image`, relative to public/. Every separate shape in it is one piece. */
    image: string;
    /** What to do, e.g. "Sprinkle the sesame". */
    label: string;
  };
}

export interface Bucket {
  id: number;
  color: number;
  ammo: number;
}

export interface BeltSlot {
  bucket: Bucket;
  /** Station index along the loop: 0 = entry, loopLength = back at entry (loop complete). */
  pos: number;
}

export type Status = 'playing' | 'won' | 'lost';

/** Plain data only, so it can be cloned (structuredClone) for search/solving. */
export interface GameState {
  size: number;
  loopLength: number;
  entrySpacing: number;
  beltCapacity: number;
  /** Target color per cell (row-major), VOID for no cell. */
  target: number[];
  /** Void cells start out painted (they are transparent to rays). */
  painted: boolean[];
  /** Unpainted non-void cells. */
  remaining: number;
  queue: Bucket[][];
  /** Oldest first. */
  belt: BeltSlot[];
  /** Tapped buckets waiting for a gap at the entry. They count towards beltCapacity. */
  launching: Bucket[];
  tray: (Bucket | null)[];
  status: Status;
  /** The bucket that found the tray full (set when status becomes 'lost'). */
  overflow: Bucket | null;
  /** The one rescue of this attempt has been used. */
  rescued: boolean;
  tick: number;
}

export type GameEvent =
  | { type: 'launch'; bucketId: number; from: 'queue' | 'tray'; index: number }
  | { type: 'enter'; bucketId: number }
  | { type: 'fire'; bucketId: number; pos: number; cell: number; color: number; ammoLeft: number }
  | { type: 'pop'; bucketId: number; pos: number }
  | { type: 'tray'; bucketId: number; slot: number }
  | { type: 'win' }
  | { type: 'lose'; bucketId: number };

export type TapFailure = 'not-playing' | 'empty' | 'belt-full';

export type TapResult = { ok: true; events: GameEvent[] } | { ok: false; reason: TapFailure };
