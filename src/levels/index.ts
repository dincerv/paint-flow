import type { LevelData } from '../core';

// Built by `npm run levels` from tools/levels.config.ts. File names sort in play order.
const files = import.meta.glob<LevelData>('./generated/*.json', { eager: true, import: 'default' });
export const LEVELS: LevelData[] = Object.keys(files)
  .sort()
  .map((k) => files[k]);

/** Place names as they are shown: the level files say "Istanbul, Türkiye". */
export const placeName = (location: string): string => location.replace('Istanbul', 'İstanbul');
export const cityOf = (location: string): string => placeName(location).split(',')[0];

export interface Chapter {
  name: string;
  /** Index of the chapter's first level in LEVELS. */
  start: number;
  count: number;
}

/** Consecutive levels sharing a chapter name form one album chapter. */
export const CHAPTERS: Chapter[] = LEVELS.reduce<Chapter[]>((out, level, i) => {
  const name = level.chapter ?? 'Postcards';
  const last = out[out.length - 1];
  if (last && last.name === name) last.count++;
  else out.push({ name, start: i, count: 1 });
  return out;
}, []);

export const chapterOf = (index: number): number => CHAPTERS.findIndex((c) => index >= c.start && index < c.start + c.count);
