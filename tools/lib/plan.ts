import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { LEVEL_PLAN } from '../levels.config';
import { curve, type BuildInput } from './build';

export const OUT_DIR = 'src/levels/generated';
export const PICTURE_DIR = 'public/levels';

/** A level's name on disk: 'eiffel' for level 6. Its picture is public/levels/eiffel.png (or .jpg, .webp). */
export const slugOf = (index: number): string => basename(LEVEL_PLAN[index].art).replace(/\.\w+$/, '');

/** slug → file name, for every picture in public/levels. A finishing touch is listed as '<slug>.finish'. */
export async function pictures(): Promise<Map<string, string>> {
  const files = await readdir(PICTURE_DIR).catch(() => [] as string[]);
  return new Map(files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).map((f) => [f.replace(/\.\w+$/, ''), f]));
}

/** Everything needed to build level `index` (0-based). A picture, if there is one, wins over the art. */
export async function planLevel(index: number): Promise<{ input: BuildInput; file: string }> {
  const plan = LEVEL_PLAN[index];
  const number = String(index + 1).padStart(3, '0');
  const slug = slugOf(index);
  const found = await pictures();
  const picture = found.get(slug);
  const touch = picture && found.get(`${slug}.finish`);
  return {
    input: {
      ...plan,
      id: `L${number}`,
      seed: index + 1,
      ...curve(index, !!plan.hard),
      image: picture && `levels/${picture}`,
      finish: touch ? { image: `levels/${touch}`, label: plan.finish ?? 'Add the finishing touch' } : undefined,
    },
    file: `${number}-${slug}.json`,
  };
}
