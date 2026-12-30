import { VOID } from '../../core';

/** One warm palette: a dark walnut table that makes the postcard, the paint and the UI cards stand out. */
export const THEME = {
  ink: 0x3b322c,
  inkCss: '#3b322c',
  muted: 0x7d6f62,
  mutedCss: '#7d6f62',
  accent: 0xd4553e,
  accentCss: '#c84a34',
  good: 0x2f8f66,
  hard: 0xb83a55,
  /** Tray warnings on the dark table: one slot left, no slot left. */
  warn: 0xffb14a,
  warnCss: '#ffb14a',
  full: 0xff6f7d,
  fullCss: '#ff8a94',
  postcard: 0xfffdf8,
  ivory: 0xfbf4e8,
  /** Captions and lamps on the dark table. */
  cream: 0xf5ead8,
  creamCss: '#f5ead8',
  /** The table, from its middle to its edges, and its cut sides. */
  walnut: 0x4b372e,
  walnutEdge: 0x372720,
  walnutSide: 0x3a2a22,
  /** Slots and lanes cut into the table, and the thin line around them. */
  well: 0x2b1f1a,
  brass: 0x927758,
  /** Faint print of a bucket on the floor of an empty lane. */
  print: 0x231813,
  printRim: 0x3a2b23,
  /** Brighter brass: the line around the landscape card, the round buttons and the info line. */
  gold: 0xc9a87c,
  /** The info line above the BELT row, and the same when it warns. */
  badge: 0x1d1512,
  badgeAlert: 0x6b1f2f,
  /** The conveyor: running surface, rounded rails, quiet direction marks. */
  belt: 0x2a2524,
  rail: 0x332d2b,
  arrow: 0x62564c,
  /** Edges of white tiles: the gap, and the contour. */
  stone: 0x9a938a,
  slate: 0x4a525c,
  /** The frame around the board. */
  frame: 0xece2d0,
  lane: 0xe9ddca,
  lock: 0xb3a48f,
};

export const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';

export const DEPTH = { board: 0, belt: 5, bucket: 10, projectile: 20, fx: 25, hud: 30, overlay: 40 };

export const hexToInt = (hex: string): number => Number.parseInt(hex.slice(1), 16);

const channels = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

export function mix(a: number, b: number, t: number): number {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t);
  return (m(ar, br) << 16) | (m(ag, bg) << 8) | m(ab, bb);
}

/** Darken (amt < 0, towards black) or lighten (amt > 0, towards white). */
export const shade = (c: number, amt: number): number => (amt < 0 ? mix(c, 0x000000, -amt) : mix(c, 0xffffff, amt));

export function luminance(c: number): number {
  const [r, g, b] = channels(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Contrast ratio of two colors as in WCAG: 1 = the same, 21 = black on white. */
export function contrast(a: number, b: number): number {
  const light = (c: number) => {
    const [r, g, bl] = channels(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05;
  };
  const [x, y] = [light(a), light(b)];
  return Math.max(x, y) / Math.min(x, y);
}

/** Hue 0..360, saturation and lightness 0..1. */
function toHsl(c: number): [number, number, number] {
  const [r, g, b] = channels(c).map((v) => v / 255);
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [l, d] = [(hi + lo) / 2, hi - lo];
  if (d === 0) return [0, 0, l];
  const h = hi === r ? (g - b) / d : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

function fromHsl(h: number, s: number, l: number): number {
  const a = Math.min(1, s) * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

const isWhite = (c: number) => Math.max(...channels(c)) - Math.min(...channels(c)) < 26 && luminance(c) > 0.85;
const isGolden = (h: number) => h >= 30 && h <= 62;

/**
 * The paints of a level as they are shown, on buckets and tiles alike. The level data holds averages of the
 * picture, shade included; here white becomes a clean warm white, yellow a sunny one, the rest a little fresher.
 */
export function paints(palette: readonly string[]): number[] {
  return palette.map((hex) => {
    const c = hexToInt(hex);
    if (isWhite(c)) return mix(c, 0xfffaf0, 0.75);
    const [h, s, l] = toHsl(c);
    if (isGolden(h) && l > 0.45 && l < 0.8 && s > 0.5) return fromHsl(h, s * 1.18, l + 0.035);
    return fromHsl(h, l > 0.8 ? s : s * 1.08, l);
  });
}

/** A deeper tone of the same paint. Yellow turns to amber on its way down: plain dark yellow is olive. */
function deepen(c: number, amount: number): number {
  const [h, s, l] = toHsl(c);
  return fromHsl(isGolden(h) ? h - 13 * Math.min(1, amount * 2) : h, s * (l > 0.8 ? 0.8 : 1.05), l * (1 - amount));
}

/**
 * How a tile is set off, worked out from its paint so it holds for any palette. `groove` = the gap around it, and
 * the tone its shaded side leans to: soft gray for white, else a deeper tone of its own. `contour` = the thin
 * line on tiles that can be peeled now: a bright tint where that stands out, else a deeper tone.
 */
export function tileEdge(paint: number): { groove: number; contour: number } {
  const l = luminance(paint);
  const tint = mix(paint, 0xffffff, 0.72);
  if (isWhite(paint)) return { groove: mix(paint, THEME.stone, 0.55), contour: mix(paint, THEME.slate, 0.5) };
  return {
    groove: deepen(paint, l > 0.74 ? 0.32 : l < 0.35 ? 0.7 : 0.4),
    contour: contrast(tint, paint) > 1.75 ? tint : deepen(paint, 0.42),
  };
}

/**
 * Pale version of a palette for cards of levels that are not finished yet: the picture is there as a
 * hint, in light warm tones only. Colors are ranked by luminance, so different cells stay different.
 */
export function palePalette(palette: number[]): number[] {
  const ranked = palette.map((c, i) => ({ i, l: luminance(c) })).sort((a, b) => a.l - b.l);
  const out = new Array<number>(palette.length);
  ranked.forEach(({ i }, rank) => {
    out[i] = mix(0xc3b6a3, 0xf4eee3, palette.length === 1 ? 0.5 : rank / (palette.length - 1));
  });
  return out;
}

/** Gives cells without a color (the corners) that of their nearest neighbor, so a drawn board is a full square. */
export function fillVoids(cells: readonly number[], size: number): number[] {
  return cells.map((c, i) => {
    if (c !== VOID) return c;
    let [best, color] = [Infinity, 0];
    cells.forEach((o, j) => {
      const d = Math.hypot((i % size) - (j % size), Math.floor(i / size) - Math.floor(j / size));
      if (o !== VOID && d < best) [best, color] = [d, o];
    });
    return color;
  });
}
