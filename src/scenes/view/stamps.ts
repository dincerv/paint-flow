import type Phaser from 'phaser';
import { cityOf, placeName } from '../../levels';
import { FONT, THEME } from './theme';

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const INK = css(0x8c2f3f);
const GOLD = '#d9a441';
const GOLD_DARK = '#a8752a';
const CREAM = '#fff6e0';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** All stamps are drawn on a square of this size and scaled to where they are used. */
const S = 200;

const upper = (s: string) => (s === 'Türkiye' ? 'TÜRKİYE' : s.toUpperCase());

/** "2026-12-28" → "28 DEC". */
export function shortDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1] ?? ''}`.trim();
}

/** Letters along a circle around the middle, reading left to right above or below it. */
function arc(g: CanvasRenderingContext2D, str: string, r: number, size: number, above: boolean, spacing = 1.5): void {
  g.font = `bold ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const widths = [...str].map((ch) => g.measureText(ch).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0);
  const squeeze = Math.min(1, (2.5 * r) / total); // long names keep to their side of the circle
  let at = (-total / 2) * squeeze;
  [...str].forEach((ch, i) => {
    const a = (at + (widths[i] * squeeze) / 2) / r;
    at += widths[i] * squeeze;
    g.save();
    g.rotate(above ? a : -a);
    g.translate(0, above ? -r : r);
    g.scale(squeeze, 1);
    g.fillText(ch, 0, 0);
    g.restore();
  });
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const q = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
  g.fill();
}

const disc = (g: CanvasRenderingContext2D, r: number, fill: string) => {
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
};

const ring = (g: CanvasRenderingContext2D, r: number, width: number, stroke: string) => {
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.lineWidth = width;
  g.strokeStyle = stroke;
  g.stroke();
};

/** Two lines in the middle, or a star if there is nothing to say (postcards from before days were saved). */
function middle(g: CanvasRenderingContext2D, lines: string[], color: string, size: number): void {
  g.fillStyle = color;
  if (!lines.length) return star(g, 0, 0, size);
  const font = (px: number) => (g.font = `bold ${px}px ${FONT}`);
  font(size);
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  size *= Math.min(1, 62 / widest); // clear of the inner ring
  font(size);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.12 + 1));
}

/** A square of paper with perforated edges. */
function perforated(g: CanvasRenderingContext2D, half: number, holes: number, hole: number, fill: string): void {
  g.fillStyle = fill;
  g.fillRect(-half, -half, half * 2, half * 2);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i <= holes; i++) {
    const p = -half + (i * 2 * half) / holes;
    for (const [x, y] of [[p, -half], [p, half], [-half, p], [half, p]]) {
      g.beginPath();
      g.arc(x, y, hole, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';
}

/** A postage stamp, and the round postmark in dark red ink on it. */
function drawPostage(g: CanvasRenderingContext2D, city: string, country: string, day: string[]): void {
  const half = 84;
  perforated(g, half, 11, 4.6, css(THEME.postcard));
  g.fillStyle = '#f6e3cf';
  g.fillRect(-half + 11, -half + 11, half * 2 - 22, half * 2 - 22);
  ring(g, 67, 4, INK);
  ring(g, 41, 2.4, INK);
  g.fillStyle = INK;
  arc(g, city, 54, 17.5, true);
  arc(g, country, 54, 17.5, false);
  middle(g, day, INK, 21);
}

/** A round seal with a scalloped golden rim. */
function drawSeal(g: CanvasRenderingContext2D, fill: string, above: string, below: string, lines: string[]): void {
  const scallop = (r: number, bump: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i <= 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      const q = r + bump * Math.abs(Math.sin(a * 10));
      g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    g.fill();
  };
  scallop(84, 9, GOLD_DARK);
  scallop(81, 9, GOLD);
  disc(g, 74, fill);
  ring(g, 70, 2, GOLD);
  ring(g, 42, 2.4, GOLD);
  g.fillStyle = CREAM;
  arc(g, above, 56, 18, true);
  arc(g, below, 56, 18, false);
  g.fillStyle = GOLD;
  for (const side of [-1, 1]) star(g, side * 56, 0, 7);
  middle(g, lines, CREAM, 21);
}

/** Draws once per kind, text and size, then reuses the texture. */
function image(scene: Phaser.Scene, x: number, y: number, px: number, key: string, draw: (g: CanvasRenderingContext2D) => void): Phaser.GameObjects.Image {
  const id = `stamp:${key}:${px}`;
  if (!scene.textures.exists(id)) {
    const side = Math.ceil(px * 2);
    const paper = document.createElement('canvas');
    const out = document.createElement('canvas');
    for (const c of [paper, out]) c.width = c.height = side;
    const g = paper.getContext('2d')!;
    g.scale(side / S, side / S);
    g.translate(S / 2, S / 2);
    draw(g);
    const o = out.getContext('2d')!;
    o.shadowColor = 'rgba(40, 22, 14, .38)';
    o.shadowBlur = side * 0.025;
    o.shadowOffsetY = side * 0.014;
    o.drawImage(paper, 0, 0);
    scene.textures.addCanvas(id, out);
  }
  return scene.add.image(x, y, id).setDisplaySize(px, px);
}

export interface StampInfo {
  /** As in the level data: "Paris, France". */
  location: string;
  hard?: boolean;
  /** YYYY-MM-DD, if known. */
  day?: string;
}

/** What a finished postcard gets: a postage stamp with the postmark, or on Hard levels a red and gold seal. */
export function stamp(scene: Phaser.Scene, x: number, y: number, px: number, info: StampInfo): Phaser.GameObjects.Image {
  const [city, country = ''] = placeName(info.location).split(', ').map(upper);
  const day = info.day ? [shortDay(info.day), info.day.slice(0, 4)] : [];
  return image(scene, x, y, px, `${info.hard ? 'hard' : 'post'}:${city}:${info.day ?? ''}`, (g) =>
    info.hard ? drawSeal(g, css(THEME.hard), city, 'HARD', day) : drawPostage(g, city, country, day),
  );
}

/** The seal of a city whose postcards are all there. */
export function citySeal(scene: Phaser.Scene, x: number, y: number, px: number, location: string, count: number): Phaser.GameObjects.Image {
  const city = upper(cityOf(location));
  return image(scene, x, y, px, `city:${city}`, (g) => drawSeal(g, css(THEME.good), city, 'COMPLETE', [`${count}/${count}`]));
}

/** The place where a stamp will go: dashed, in the outline of the stamp that belongs there. */
export function emptyStamp(scene: Phaser.Scene, x: number, y: number, px: number, round: boolean, color: number = THEME.lock): Phaser.GameObjects.Image {
  return image(scene, x, y, px, `empty:${round}:${color}`, (g) => {
    g.strokeStyle = css(color);
    g.lineWidth = 10;
    g.setLineDash([21, 15]);
    g.beginPath();
    if (round) g.arc(0, 0, 80, 0, Math.PI * 2);
    else g.roundRect(-76, -76, 152, 152, 18);
    g.stroke();
  });
}

/** A stamp as small as a fingertip, for rows: only its shape and its colors. */
export function miniStamp(scene: Phaser.Scene, x: number, y: number, px: number, hard: boolean): Phaser.GameObjects.Image {
  return image(scene, x, y, px, `mini:${hard}`, (g) => {
    if (hard) {
      drawSeal(g, css(THEME.hard), '', '', []);
      disc(g, 64, css(THEME.hard));
      g.fillStyle = CREAM;
      return star(g, 0, 2, 46);
    }
    perforated(g, 90, 5, 9, INK);
    ring(g, 48, 13, CREAM);
    disc(g, 19, CREAM);
  });
}
