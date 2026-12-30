import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VOID, parseGrid } from '../core';
import { contrast, hexToInt, luminance, paints, tileEdge } from '../scenes/view/theme';
import { CHAPTERS, LEVELS } from '.';

/** Width and height from the header of a PNG in public/. */
function pngSize(path: string): [number, number] {
  const file = fileURLToPath(new URL(`../../public/${path}`, import.meta.url));
  expect(existsSync(file), `${path} is missing`).toBe(true);
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** CIE Lab, in which equal distances look about equally different. */
function toLab(c: number): number[] {
  const [r, g, b] = [16, 8, 0].map((s) => ((c >> s) & 255) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

it('has 30 levels in 3 cities, every 5th of them hard', () => {
  expect(LEVELS).toHaveLength(30);
  expect(CHAPTERS.map((c) => c.count)).toEqual([10, 10, 10]);
  expect(LEVELS.flatMap((l, i) => (l.hard ? [i + 1] : []))).toEqual([5, 10, 15, 20, 25, 30]);
});

describe.each(LEVELS.map((level, i) => [`${i + 1} ${level.name}`, level] as const))('level %s', (_name, level) => {
  const cells = parseGrid(level);

  it('has exactly the paint its cells need, color by color', () => {
    const need = level.palette.map((_, c) => cells.filter((t) => t === c).length);
    const paint = level.palette.map((_, c) => level.queue.flat().reduce((sum, b) => sum + (b.color === c ? b.ammo : 0), 0));
    expect(paint).toEqual(need);
  });

  it('leaves out nothing but corner cells', () => {
    const n = level.size;
    const corners = [0, n - 1, n * (n - 1), n * n - 1];
    expect(cells.flatMap((c, i) => (c === VOID && !corners.includes(i) ? [i] : []))).toEqual([]);
  });

  it('has a square picture and a finishing touch that fits on it', () => {
    const [w, h] = pngSize(level.image!);
    expect(w).toBe(h);
    expect(pngSize(level.finish!.image)).toEqual([w, h]);
    expect(level.finish!.label).toBeTruthy();
  });

  it('shows clean paints that still match the picture', () => {
    const shown = paints(level.palette);
    level.palette.forEach((hex, i) => {
      const [from, to] = [toLab(hexToInt(hex)), toLab(shown[i])];
      expect(Math.hypot(...from.map((v, k) => v - to[k])), `${hex} as shown`).toBeLessThan(14);
      expect(to[0], `${hex} must not get darker`).toBeGreaterThan(from[0] - 1.5);
    });
  });

  it('sets every tile off by its edges and its contour', () => {
    for (const paint of paints(level.palette)) {
      const name = paint.toString(16);
      const { groove, contour } = tileEdge(paint);
      expect(contrast(contour, paint), `contour of ${name}`).toBeGreaterThan(1.75);
      if (luminance(paint) > 0.25) expect(contrast(groove, paint), `groove of ${name}`).toBeGreaterThan(1.4);
      // The shaded side of yellow is amber, never olive: clearly more red than green in it.
      const [r, g, b] = [16, 8, 0].map((k) => (paint >> k) & 255);
      if (r > 200 && g > 130 && b < 130) expect(((groove >> 16) & 255) / ((groove >> 8) & 255), `groove of ${name}`).toBeGreaterThan(1.5);
    }
  });

  it('has no neighboring tiles in colors that look alike', () => {
    const n = level.size;
    const lab = paints(level.palette).map(toLab);
    cells.forEach((c, i) => {
      for (const j of [i % n < n - 1 ? i + 1 : i, i + n < n * n ? i + n : i]) {
        const d = cells[j];
        if (c === d || c === VOID || d === VOID) continue;
        const distance = Math.hypot(...lab[c].map((v, k) => v - lab[d][k]));
        expect(distance, `${level.palette[c]} next to ${level.palette[d]}`).toBeGreaterThan(20);
      }
    });
  });
});
