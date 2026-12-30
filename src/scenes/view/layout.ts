import { getTrack, loopLength } from '../../core';

/** Logical portrait canvas (9:16). Everything is laid out in these units. */
export const GAME_W = 720;
export const GAME_H = 1280;
/** The real canvas is this much larger and the camera zooms in, so graphics stay crisp on phones. */
export const RENDER_SCALE = 1.5;

export const BOARD_PX = 520;
export const BOARD_X = (GAME_W - BOARD_PX) / 2;
export const BOARD_Y = 200;
/** Distance from the board edge to the belt centerline. */
export const BELT_INSET = 42;
export const BELT_WIDTH = 58;

/** Strip between the conveyor and the BELT row that is kept free for the info line (screen px, center and height). */
export const INFO_Y = 820;
export const INFO_H = 40;
export const STATUS_Y = 856;
export const TRAY_Y = 913;
export const TRAY_GAP = 84;
export const QUEUE_Y = 1020;
export const QUEUE_ROW = 66;
export const QUEUE_VISIBLE = 3;

export interface Pt {
  x: number;
  y: number;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export class Layout {
  readonly cell: number;
  readonly loop: number;
  /** One point per station, plus a final copy of the entry so pos === loop is valid. */
  readonly stations: Pt[];
  readonly belt = {
    left: BOARD_X - BELT_INSET,
    right: BOARD_X + BOARD_PX + BELT_INSET,
    top: BOARD_Y - BELT_INSET,
    bottom: BOARD_Y + BOARD_PX + BELT_INSET,
  };

  constructor(readonly size: number) {
    this.cell = BOARD_PX / size;
    this.loop = loopLength(size);
    const { left, right, top, bottom } = this.belt;
    const mid = (i: number) => i * this.cell + this.cell / 2;
    const corners = [
      { x: left, y: bottom },
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
    ];
    let corner = 0;
    this.stations = getTrack(size).map((st) => {
      switch (st.side) {
        case 'corner':
          return corners[corner++];
        case 'left':
          return { x: left, y: BOARD_Y + mid(st.line) };
        case 'right':
          return { x: right, y: BOARD_Y + mid(st.line) };
        case 'top':
          return { x: BOARD_X + mid(st.line), y: top };
        case 'bottom':
          return { x: BOARD_X + mid(st.line), y: bottom };
      }
    });
    this.stations.push(this.stations[0]);
  }

  /** Point on the belt for a fractional station position. */
  beltPoint(pos: number): Pt {
    const p = Math.max(0, Math.min(pos, this.loop));
    const i = Math.min(Math.floor(p), this.loop - 1);
    return lerp(this.stations[i], this.stations[i + 1], p - i);
  }

  /** Pixel-aligned rect of a cell, so neighbours share edges exactly (no seams). */
  cellRect(index: number): { x: number; y: number; w: number; h: number } {
    const r = Math.floor(index / this.size);
    const c = index % this.size;
    const x0 = Math.round(BOARD_X + c * this.cell);
    const y0 = Math.round(BOARD_Y + r * this.cell);
    const x1 = Math.round(BOARD_X + (c + 1) * this.cell);
    const y1 = Math.round(BOARD_Y + (r + 1) * this.cell);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  cellCenter(index: number): Pt {
    const { x, y, w, h } = this.cellRect(index);
    return { x: x + w / 2, y: y + h / 2 };
  }

  trayPos(slot: number, slots: number): Pt {
    return { x: GAME_W / 2 + (slot - (slots - 1) / 2) * TRAY_GAP, y: TRAY_Y };
  }

  queueColumnX(col: number, cols: number): number {
    const gap = Math.min(150, 560 / cols);
    return GAME_W / 2 + (col - (cols - 1) / 2) * gap;
  }

  /** Buckets below the visible ones come up in the last visible place, clear of the caption under the lane. */
  queuePos(col: number, row: number, cols: number): Pt {
    return { x: this.queueColumnX(col, cols), y: QUEUE_Y + Math.min(row, QUEUE_VISIBLE - 1) * QUEUE_ROW };
  }

  /**
   * Where tapped buckets wait for a gap at the entry, each in its own place: two below the bottom-left corner,
   * any more to the right of them, above the TRAY caption.
   */
  waitPos(i: number): Pt {
    if (i > 1) return { x: this.belt.left + 52 + (i - 2) * 58, y: this.belt.bottom + 68 };
    return { x: this.belt.left - 6, y: this.belt.bottom + 46 + i * 54 };
  }

  /** Right end of the TRAY caption, just left of the first slot. */
  trayCaptionX(slots: number): number {
    return this.trayPos(0, slots).x - 60;
  }

  /**
   * Control points of a bucket's hop. It never crosses the TRAY caption: from the belt it comes down below the
   * corner, passes above the caption and drops into its slot; on its way up it goes around on the left if its
   * lane is right below the caption, and otherwise up first.
   */
  route(from: Pt, to: Pt, slots: number): [Pt, Pt] {
    if (to.y > from.y + 60) return [{ x: from.x, y: 862 }, { x: to.x, y: 822 }];
    if (from.y < TRAY_Y - 20) return [lerp(from, to, 1 / 3), lerp(from, to, 2 / 3)];
    if (from.y > TRAY_Y + 40 && from.x < this.trayCaptionX(slots) + 34) return [{ x: 50, y: 1015 }, { x: 46, y: 900 }];
    return [{ x: from.x + 38, y: 810 }, { x: 110, y: to.y > this.belt.bottom + 20 ? 838 : 805 }]; // to the line below the entry: from below
  }

  /** Point on the belt centerline rectangle, s = distance clockwise from the entry corner. */
  pathPoint(s: number): Pt & { vertical: boolean } {
    const { left, right, top, bottom } = this.belt;
    const w = right - left;
    const h = bottom - top;
    let d = ((s % this.perimeter) + this.perimeter) % this.perimeter;
    if (d < h) return { x: left, y: bottom - d, vertical: true };
    d -= h;
    if (d < w) return { x: left + d, y: top, vertical: false };
    d -= w;
    if (d < h) return { x: right, y: top + d, vertical: true };
    d -= h;
    return { x: right - d, y: bottom, vertical: false };
  }

  get perimeter(): number {
    return 2 * (this.belt.right - this.belt.left + (this.belt.bottom - this.belt.top));
  }
}
