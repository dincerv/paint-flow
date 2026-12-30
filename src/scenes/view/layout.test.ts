import { describe, expect, it } from 'vitest';
import { RESCUE_SLOTS } from '../../core';
import { LEVELS } from '../../levels';
import { Layout, TRAY_Y, type Pt } from './layout';

/** Every table in the game: tray slots (also after a rescue) and lanes. */
const tables = [...new Set(LEVELS.flatMap((l) => [0, RESCUE_SLOTS].map((more) => `${l.size},${l.traySlots + more},${l.queue.length}`)))].map((t) => t.split(',').map(Number));

/** What a bucket at (x, y), `air` world units up, covers on screen: roughly, without perspective. */
const body = ({ x, y }: Pt, air: number) => ({ left: x - 30, right: x + 30, top: y - 45 - 45 * air, bottom: y + 18 - 45 * air });

describe.each(tables)('size %i, %i tray slots, %i lanes', (size, slots, lanes) => {
  const layout = new Layout(size);
  const caption = { left: layout.trayCaptionX(slots) - 56, right: layout.trayCaptionX(slots), top: TRAY_Y - 8, bottom: TRAY_Y + 8 };
  const touches = (b: ReturnType<typeof body>) => b.left < caption.right && b.right > caption.left && b.top < caption.bottom && b.bottom > caption.top;

  const hop = (from: Pt, to: Pt, height: number): boolean => {
    const [a, b] = layout.route(from, to, slots);
    for (let h = 0; h <= 1; h += 0.02) {
      const t = h * (1.6 - 0.6 * h);
      const at = (p: number, q: number, r: number, s: number) => (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q + 3 * (1 - t) * t * t * r + t ** 3 * s;
      if (touches(body({ x: at(from.x, a.x, b.x, to.x), y: at(from.y, a.y, b.y, to.y) }, height * Math.sin(Math.PI * h)))) return true;
    }
    return false;
  };
  const entry = layout.beltPoint(0);
  const places = (n: number, at: (i: number) => Pt) => Array.from({ length: n }, (_, i) => at(i));
  const lanesFront = places(lanes, (i) => layout.queuePos(i, 0, lanes));
  const tray = places(slots, (i) => layout.trayPos(i, slots));

  it('keeps every hop off the TRAY caption', () => {
    for (const p of tray) expect(hop(entry, p, 0.5), `to the tray at ${p.x}`).toBe(false);
    for (const p of tray) expect(hop(p, entry, 0.95), `from the tray at ${p.x}`).toBe(false);
    for (const p of lanesFront) expect(hop(p, entry, 0.95), `from the lane at ${p.x}`).toBe(false);
    for (const p of lanesFront) expect(hop(p, layout.waitPos(0), 0.85), `from the lane at ${p.x} into the line`).toBe(false);
  });

  it('keeps the waiting line off the TRAY caption and off each other', () => {
    const line = places(4, (i) => layout.waitPos(i));
    for (const [i, p] of line.entries()) {
      expect(touches(body(p, 0)), `place ${i}`).toBe(false);
      for (const q of line.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(52);
    }
  });
});
