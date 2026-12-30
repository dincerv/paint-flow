import sharp, { type Sharp } from 'sharp';
import type { Pixels } from './quantize';

/**
 * Load a picture as size×size RGBA for color voting. Non-square pictures are center-cropped,
 * exactly like the game crops them when it puts them on the tiles.
 */
export async function loadPicture(file: string, size: number): Promise<Pixels> {
  const { data } = await sharp(file)
    .resize(size, size, { fit: 'cover' })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: size, height: size, data: new Uint8Array(data) };
}

export type Resample = 'auto' | 'nearest' | 'area';

/**
 * Load any image sharp can read (PNG, JPG, WebP, SVG) as size×size RGBA.
 * 'nearest' suits pixel-art PNGs; 'area' (anti-aliased render) suits vector art.
 * 'auto' = area for SVG, nearest otherwise.
 */
export async function loadPixels(file: string, size: number, resample: Resample = 'auto'): Promise<Pixels> {
  const isSvg = file.toLowerCase().endsWith('.svg');
  const mode = resample === 'auto' ? (isSvg ? 'area' : 'nearest') : resample;
  let img: Sharp;
  if (isSvg) {
    // Rasterize straight at the target size: librsvg's anti-aliasing is exact area coverage.
    const meta = await sharp(file).metadata();
    const density = (72 * size) / Math.max(1, meta.width ?? size);
    img = sharp(file, { density: Math.min(Math.max(density, 1), 100_000) });
  } else {
    img = sharp(file);
  }
  const { data, info } = await img
    .resize(size, size, { fit: 'fill', kernel: mode === 'nearest' ? 'nearest' : 'linear' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== size || info.height !== size) throw new Error(`resize failed for ${file}`);
  return { width: size, height: size, data: new Uint8Array(data) };
}
