/**
 * Render the pictures in art/app/ to the app icon and the launch screen of both phone projects, and to the
 * icon the Play Store asks for:
 *
 *   npm run icons
 *
 * stamp.png is made in 3D by stamp.html. To use your own: replace background.svg, stamp.png (transparent) and
 * mono.svg, all 1024×1024, and run it again.
 */
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const IOS = 'ios/App/App/Assets.xcassets';
const ANDROID = 'android/app/src/main/res';
/** The page's own colour (see index.html), so nothing jumps when the game takes over from the launch screen. */
const PAGE = '#f3e9d9';
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

const FILES = { background: 'background.svg', stamp: 'stamp.png', mono: 'mono.svg' };
type Art = keyof typeof FILES;
const art = (name: Art, size: number) => sharp(`art/app/${FILES[name]}`).resize(size, size).png().toBuffer();

/** `name` in the middle of an empty or colored square, `share` of its width. */
async function centered(name: Art, size: number, share: number, background: string | typeof CLEAR = CLEAR) {
  return sharp({ create: { width: size, height: size, channels: 4, background } }).composite([{ input: await art(name, Math.round(size * share)) }]);
}

const icon = async (size: number) => sharp(await art('background', size)).composite([{ input: await art('stamp', size) }]);

// Apple rounds the corners itself and refuses an icon with transparency.
await (await icon(1024)).removeAlpha().png().toFile(`${IOS}/AppIcon.appiconset/AppIcon-512@2x.png`);
await (await centered('stamp', 2732, 0.27, PAGE)).removeAlpha().png({ palette: true }).toFile(`${IOS}/Splash.imageset/splash.png`);
await (await icon(512)).png().toFile('art/app/play-store-512.png');

// An Android icon is two layers of 108 dp. Phones cut a shape out of the middle 72, at the least a circle: the stamp
// with its corners just fits into that.
const SAFE = 0.56;
for (const [density, scale] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const dir = `${ANDROID}/mipmap-${density}`;
  const size = 108 * scale;
  await mkdir(dir, { recursive: true });
  await sharp(await art('background', size)).removeAlpha().toFile(`${dir}/ic_launcher_background.png`);
  await (await centered('stamp', size, SAFE)).png().toFile(`${dir}/ic_launcher_foreground.png`);
  await (await centered('mono', size, SAFE)).png().toFile(`${dir}/ic_launcher_monochrome.png`);
}
await mkdir(`${ANDROID}/drawable-nodpi`, { recursive: true });
await (await centered('stamp', 1152, SAFE)).png().toFile(`${ANDROID}/drawable-nodpi/splash_icon.png`);
console.log('App icon and launch screen rendered for iOS and Android');
