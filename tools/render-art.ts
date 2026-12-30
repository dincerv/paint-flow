/**
 * Render the drawings in art/ to what the game shows, 1024×1024:
 *   public/levels/<name>.png          the picture on the tiles
 *   public/levels/<name>.finish.png   the finishing touch the player adds by hand: the drawing's
 *                                     last group, <g id="finish">, if it has one
 *
 *   npm run art              only the ones that do not exist yet
 *   npm run art -- --force   all of them, replacing pictures of your own with the same name
 *
 * Follow with `npm run generate-levels`.
 */
import { mkdir, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { PICTURE_DIR, pictures, slugOf } from './lib/plan';
import { LEVEL_PLAN } from './levels.config';

const { values } = parseArgs({ options: { force: { type: 'boolean', default: false } } });
await mkdir(PICTURE_DIR, { recursive: true });
const existing = await pictures();
const render = (svg: string, name: string) =>
  sharp(Buffer.from(svg)).resize(1024, 1024).png({ compressionLevel: 9 }).toFile(`${PICTURE_DIR}/${name}.png`);

let made = 0;
for (const [i, plan] of LEVEL_PLAN.entries()) {
  const slug = slugOf(i);
  if (existing.has(slug) && !values.force) continue;
  const svg = await readFile(plan.art, 'utf8');
  const cut = svg.lastIndexOf('<g id="finish">');
  await render(cut < 0 ? svg : `${svg.slice(0, cut)}</svg>`, slug);
  if (cut >= 0) await render(svg.slice(0, svg.indexOf('</defs>') + 7) + svg.slice(cut), `${slug}.finish`);
  made++;
}
console.log(`${made} picture(s) rendered to ${PICTURE_DIR}, ${LEVEL_PLAN.length - made} kept`);
