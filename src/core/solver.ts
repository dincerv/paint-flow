/**
 * Offline solver: proves a level is solvable and scores its difficulty.
 *   1. Greedy autoplay. A win proves solvability.
 *   2. Otherwise a bounded depth-first search over decision points (moments when a bucket
 *      can be launched), trying every distinct launch plus "wait".
 *   3. Difficulty: how often a "sensible but imperfect" random player wins, plus tray pressure.
 */
import { applyAction, chooseAction, type Action } from './autoplay';
import { createRng } from './rng';
import { canLaunch, createGame, exposedColorCounts, step } from './sim';
import type { GameState, LevelData } from './types';

const MAX_TICKS = 60_000;

export interface SolveResult {
  solvable: boolean;
  method: 'greedy' | 'search' | 'none';
  /** Search nodes used (0 when greedy solved it). */
  nodes: number;
  /** Ticks of the found solution (belt time; ~8 ticks per second in game). */
  ticks: number;
  /** Share of randomized "sensible" players that win. */
  randomWinRate: number;
  /** Most tray slots in use at once during the found solution. */
  trayPeak: number;
  /** 0–100, higher = harder. */
  difficulty: number;
}

const isDecision = (s: GameState) => s.status === 'playing' && canLaunch(s) && s.launching.length === 0;
const trayUsed = (s: GameState) => s.tray.filter((b) => b !== null).length;

/** Distinct launch options right now (tray buckets deduplicated by color and ammo). */
export function launchOptions(s: GameState): Action[] {
  const out: Action[] = [];
  s.queue.forEach((col, ci) => col.length && out.push({ kind: 'queue', col: ci }));
  const seen = new Set<string>();
  s.tray.forEach((b, slot) => {
    if (!b || seen.has(`${b.color}:${b.ammo}`)) return;
    seen.add(`${b.color}:${b.ammo}`);
    out.push({ kind: 'tray', slot });
  });
  return out;
}

/** Step until the next decision point or the end of the game. Returns false if the tick cap hit. */
function runToDecision(s: GameState, stats: { trayPeak: number }): boolean {
  while (s.status === 'playing' && !isDecision(s)) {
    if (s.tick > MAX_TICKS) return false;
    step(s);
    stats.trayPeak = Math.max(stats.trayPeak, trayUsed(s));
  }
  return true;
}

/** "Wait": step until a bucket leaves the belt (pops or reaches the tray) or the game ends. */
function waitForBelt(s: GameState, stats: { trayPeak: number }): void {
  const before = s.belt.length;
  while (s.status === 'playing' && s.belt.length >= before && s.tick <= MAX_TICKS) {
    step(s);
    stats.trayPeak = Math.max(stats.trayPeak, trayUsed(s));
  }
}

function greedy(level: LevelData) {
  const s = createGame(level);
  const stats = { trayPeak: 0 };
  while (s.status === 'playing' && s.tick < MAX_TICKS) {
    const a = chooseAction(s);
    if (a) applyAction(s, a);
    step(s);
    stats.trayPeak = Math.max(stats.trayPeak, trayUsed(s));
  }
  return { state: s, trayPeak: stats.trayPeak };
}

/** Identity of a quiet state (belt empty): painted cells, queue and tray. Used to cut cycles. */
function quietKey(s: GameState): string {
  let h = 2166136261;
  for (let i = 0; i < s.painted.length; i++) if (s.painted[i]) h = Math.imul(h ^ i, 16777619);
  const queue = s.queue.map((c) => c.length).join(',');
  const tray = s.tray.map((b) => (b ? `${b.color}:${b.ammo}` : '-')).sort().join(',');
  return `${h >>> 0}|${queue}|${tray}`;
}

function search(level: LevelData, budget: number) {
  let nodes = 0;
  const seen = new Set<string>();
  const dfs = (s: GameState, trayPeak: number): { state: GameState; trayPeak: number } | null => {
    const stats = { trayPeak };
    if (!runToDecision(s, stats)) return null;
    if (s.status === 'won') return { state: s, trayPeak: stats.trayPeak };
    if (s.status === 'lost' || ++nodes > budget) return null;
    if (s.belt.length === 0) {
      const key = quietKey(s);
      if (seen.has(key)) return null; // e.g. relaunching a tray bucket that paints nothing
      seen.add(key);
    }

    // Greedy's pick first, then the other launches, then waiting.
    const preferred = chooseAction(s);
    const opts = launchOptions(s).sort((a, b) => Number(sameAction(b, preferred)) - Number(sameAction(a, preferred)));
    for (const a of opts) {
      const next = structuredClone(s);
      applyAction(next, a);
      const found = dfs(next, stats.trayPeak);
      if (found) return found;
    }
    if (s.belt.length > 0) {
      const next = structuredClone(s);
      const st = { trayPeak: stats.trayPeak };
      waitForBelt(next, st);
      const found = dfs(next, st.trayPeak);
      if (found) return found;
    }
    return null;
  };
  const found = dfs(createGame(level), 0);
  return { found, nodes };
}

const sameAction = (a: Action, b: Action | null) =>
  !!b && a.kind === b.kind && (a.kind === 'queue' ? a.col === (b as typeof a).col : a.slot === (b as typeof a).slot);

/**
 * A plausible human: mostly launches a bucket whose color is exposed and not already covered,
 * sometimes hesitates, and digs into the queue when stuck. When not `attentive` it taps any bucket,
 * at a slower pace. Returns true on a win.
 */
function randomPlayer(level: LevelData, seed: number, attentive = true): boolean {
  const rng = createRng(seed);
  const s = createGame(level);
  while (s.status === 'playing' && s.tick < MAX_TICKS) {
    if (isDecision(s) && rng() < (attentive ? 0.9 : 0.25)) {
      const exposed = exposedColorCounts(s);
      const committed = new Map<number, number>();
      for (const { bucket } of s.belt) committed.set(bucket.color, (committed.get(bucket.color) ?? 0) + bucket.ammo);
      const colorOf = (a: Action) => (a.kind === 'queue' ? s.queue[a.col][0].color : s.tray[a.slot]!.color);
      const opts = launchOptions(s);
      const useful = opts.filter((a) => (exposed.get(colorOf(a)) ?? 0) > (committed.get(colorOf(a)) ?? 0));
      const pool = !attentive || (useful.length === 0 && s.belt.length === 0) ? opts : useful;
      if (pool.length) applyAction(s, pool[Math.floor(rng() * pool.length)]);
    }
    step(s);
  }
  return s.status === 'won';
}

/** Share of games won at the first try by someone who watches the colors, or who just taps. */
export function winRate(level: LevelData, games: number, attentive = true): number {
  let wins = 0;
  for (let i = 0; i < games; i++) if (randomPlayer(level, 1000 + i, attentive)) wins++;
  return games ? wins / games : 0;
}

export function solveLevel(level: LevelData, opts: { budget?: number; rollouts?: number } = {}): SolveResult {
  const rollouts = opts.rollouts ?? 24;
  const randomWinRate = winRate(level, rollouts);

  let method: SolveResult['method'] = 'greedy';
  let nodes = 0;
  let solution: { state: GameState; trayPeak: number } | null = greedy(level);
  if (solution.state.status !== 'won') {
    const res = search(level, opts.budget ?? 4000);
    nodes = res.nodes;
    solution = res.found;
    method = solution ? 'search' : 'none';
  }

  const colors = level.palette.length;
  const trayPeak = solution?.trayPeak ?? level.traySlots;
  const difficulty = Math.round(
    100 * (0.6 * (1 - randomWinRate) + 0.25 * (trayPeak / level.traySlots) + 0.15 * Math.min(1, (colors - 2) / 6)),
  );
  return {
    solvable: !!solution,
    method,
    nodes,
    ticks: solution?.state.tick ?? 0,
    randomWinRate,
    trayPeak,
    difficulty,
  };
}
