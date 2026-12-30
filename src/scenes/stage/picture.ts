/** Side of the pictures the game works with. */
export const PICTURE_PX = 1024;

/** Load an image under public/ as a square canvas, center-cropped so it is never stretched. */
export async function loadSquare(path: string, px = PICTURE_PX): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = import.meta.env.BASE_URL + path;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const side = Math.min(img.width, img.height);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, px, px);
  return canvas;
}

/** One separate shape of a transparent layer: its box and the pixels that belong to it. */
export interface Piece {
  x: number;
  y: number;
  w: number;
  h: number;
  pixels: number[];
}

/** Splits a transparent layer (RGBA) into its separate shapes: single clouds, seeds, stars. */
export function findPieces(rgba: ArrayLike<number>, width: number, height: number, minPixels = 12): Piece[] {
  const solid = (i: number) => rgba[i * 4 + 3] > 16;
  const seen = new Uint8Array(width * height);
  const pieces: Piece[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !solid(start)) continue;
    const pixels = [start];
    seen[start] = 1;
    let [x0, y0, x1, y1] = [width, height, 0, 0];
    for (let k = 0; k < pixels.length; k++) {
      const x = pixels[k] % width;
      const y = Math.floor(pixels[k] / width);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const i = ny * width + nx;
          if (seen[i] || !solid(i)) continue;
          seen[i] = 1;
          pixels.push(i);
        }
    }
    if (pixels.length >= minPixels) pieces.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels });
  }
  return pieces;
}
