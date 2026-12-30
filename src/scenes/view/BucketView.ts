import Phaser from 'phaser';
import type { Bucket } from '../../core';
import { paintLevel, type BucketPose } from '../stage/buckets';
import { TILT, worldX, worldZ } from '../stage/coords';
import type { Pt } from './layout';
import { DEPTH, FONT, luminance } from './theme';

export type BucketMode = 'queue' | 'waiting' | 'belt' | 'tray' | 'overflow';

const FOLLOW_MS = 70; // time constant of the exponential follow
/** In a lane, the next bucket lets the one in front get away before it moves up. */
const ADVANCE_MS = 70;
const HOP_MS = 330;
const HOP_HEIGHT: Record<BucketMode, number> = { queue: 0, waiting: 0.85, belt: 0.95, tray: 0.5, overflow: 0.95 };
const POP_MS = 260;
/** The number gives one short beat when it changes. */
const COUNT_MS = 110;
/** Swallowing a tile: the mouth widens, then the bucket pulls itself together. */
const GULP_MS = 190;
/** Buckets lean back a little so the player sees their colored side, not just the rim. */
const REST_TILT = -0.24;

/** What a bucket covers on screen (logical px), and how near it is to the camera. */
export interface Outline {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
}

type Project = (x: number, y: number, z: number) => Pt;

/**
 * Numbers and captions are drawn on a canvas above the 3D world, so nothing hides them by itself. This is how much
 * of a text (center and half size) is covered, 0..1, by a bucket nearer to the camera than `near`.
 */
function covered(at: Pt, halfW: number, halfH: number, near: number, outlines: readonly Outline[]): number {
  let most = 0;
  for (const o of outlines) {
    if (o.near <= near) continue;
    const w = Math.min(at.x + halfW, o.right) - Math.max(at.x - halfW, o.left);
    const h = Math.min(at.y + halfH, o.bottom) - Math.max(at.y - halfH, o.top);
    if (w > 0 && h > 0) most = Math.max(most, (w * h) / (4 * halfW * halfH));
  }
  return most;
}

/** A caption on the table fades while a bucket flies over it, instead of being drawn on top of the bucket. */
export function fadeUnder(caption: Phaser.GameObjects.Text, outlines: readonly Outline[]): void {
  const hidden = covered(caption.getCenter(), caption.width / 2, 9, -Infinity, outlines);
  caption.setAlpha(1 - Phaser.Math.Clamp((hidden - 0.2) / 0.4, 0, 1));
}

/** Nearness to the camera of a point in the world. */
const nearness = (y: number, z: number): number => y * Math.cos(TILT) + z * Math.sin(TILT);

/**
 * Motion of one bucket. Works in logical px like the simulation's layout; the 3D stage draws the
 * pose and the UI canvas draws the number, so it stays razor sharp.
 */
export class BucketView {
  mode: BucketMode | null = null;
  readonly pose: BucketPose;
  private label: Phaser.GameObjects.Text;
  /** Progress of the current hop, 1 = on the ground. */
  private hop = 1;
  private hopHeight = 0;
  private from = { x: 0, y: 0, air: 0, scale: 1 };
  /** Height above the ground it stands on or will land on. */
  private air = 0;
  /** Where it was told to go last, and what is still left of a change of plan in the air. */
  private goal: Pt;
  private goalScale: number;
  private slip: Pt = { x: 0, y: 0 };
  /** Its next place in the lane, and how long it still waits before it moves there. */
  private next: Pt;
  private wait = 0;
  private shown: boolean;
  private kickT = 0;
  private lean = { x: 0, y: 0 };
  private shakeT = 0;
  private landT = 0;
  private dying = -1;
  private countT = 0;
  private gulpT = 0;
  /** Tiles on their way to this bucket. */
  incoming = 0;
  private readonly full: number;
  private ammo: number;
  private lift = 0;
  private press = 0;
  /** Squash without the gulps, so the number does not tremble while tiles go in. */
  private steady = 1;
  /** A finger is on it: it sinks in a little. */
  pressed = false;

  constructor(
    scene: Phaser.Scene,
    bucket: Bucket,
    readonly color: number,
    public x: number,
    public y: number,
    visible: boolean,
    /** Control points of a hop. */
    private readonly route: (from: Pt, to: Pt) => [Pt, Pt],
  ) {
    this.goal = this.next = { x, y };
    this.goalScale = visible ? 1 : 0;
    this.shown = visible;
    this.full = this.ammo = bucket.ammo;
    this.pose = { x: 0, y: 0, z: 0, ground: 0, scale: visible ? 1 : 0, squash: 1, tiltX: REST_TILT, tiltZ: 0, fill: 0.55, color };
    // White on every paint, except where the paint itself is that light.
    const pale = luminance(color) > 0.74;
    this.label = scene.add
      .text(x, y, String(bucket.ammo), {
        fontFamily: FONT,
        fontSize: '35px',
        fontStyle: 'bold',
        color: pale ? '#2b2420' : '#ffffff',
        stroke: pale ? '#ffffff' : '#2b2420',
        strokeThickness: pale ? 6 : 8,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.bucket);
  }

  /** A tile went in. The number goes down by exactly one each time, in whatever order tiles arrive. */
  swallow(): void {
    this.incoming--;
    this.gulpT = 1;
    this.countT = 1;
    this.label.setText(String(--this.ammo));
  }

  /** Lean towards the tile that is coming (logical px direction). */
  reach(dx: number, dy: number): void {
    const l = Math.hypot(dx, dy) || 1;
    this.kickT = 1;
    this.lean = { x: dx / l, y: dy / l };
  }

  /** Horizontal wobble, e.g. when the belt is full. */
  nudge(): void {
    this.shakeT = 1;
  }

  /** Empty: jump up, spin and vanish. Returns false once it is gone. */
  pop(): void {
    this.dying = 0;
    this.label.setVisible(false);
  }

  /** Advances the pop, riding along `at` a place on the belt. Returns false when finished. */
  updateDying(dtMs: number, at: Pt): boolean {
    this.pose.x = worldX(at.x);
    this.pose.z = worldZ(at.y);
    this.dying += dtMs / POP_MS;
    const t = Math.min(1, this.dying);
    this.pose.y = this.lift + Math.sin(t * Math.PI * 0.6) * 0.45; // low, so it does not pass over the number of the next bucket
    this.pose.scale = (1 + 0.2 * Math.sin(t * Math.PI)) * (1 - t * t);
    this.pose.tiltX = t * 3.2;
    this.pose.squash = 1 + 0.25 * (1 - t);
    return t < 1;
  }

  /**
   * Move towards `target`, resting `height` world units above the table. Changing place (queue →
   * belt → tray) is a hop: an arc with stretch in the air and squash on landing.
   */
  follow(mode: BucketMode, target: Pt, dtMs: number, height: number, scale = 1): void {
    const changed = mode !== this.mode;
    if (changed && this.mode !== null && !(this.mode === 'waiting' && this.hop < 0.7)) {
      this.hop = 0;
      this.from = { x: this.x, y: this.y, air: this.air, scale: this.pose.scale };
      this.hopHeight = this.mode === 'waiting' ? 0.3 : HOP_HEIGHT[mode]; // from the line it is only a step
      this.slip = { x: 0, y: 0 };
    } else if (this.hop < 1 && (changed || mode !== 'belt')) {
      // Told to go elsewhere in the air: one hop all the same, that bends over to the new place.
      this.slip = { x: this.slip.x + this.goal.x - target.x, y: this.slip.y + this.goal.y - target.y };
    }
    this.mode = mode;

    if (mode === 'queue') {
      if (target.y !== this.next.y) this.wait = ADVANCE_MS;
      else if (scale > 0 && !this.shown) this.wait = 2 * ADVANCE_MS; // comes up where another one just left
      this.next = target;
      this.shown = scale > 0;
      this.wait -= dtMs;
      if (this.wait > 0) [target, scale] = [this.goal, this.goalScale];
    }
    this.goal = target;
    this.goalScale = scale;

    const p = this.pose;
    let stretch = 0;
    if (this.hop < 1) {
      const before = this.hop;
      this.hop = Math.min(1, this.hop + dtMs / HOP_MS);
      const fade = Math.min(Math.exp(-dtMs / FOLLOW_MS), (1 - this.hop) / (1 - before)); // gone by the time it lands
      this.slip = { x: this.slip.x * fade, y: this.slip.y * fade };
      const { from, hop } = this;
      const to = { x: target.x + this.slip.x, y: target.y + this.slip.y };
      const [a, b] = this.route(from, to);
      const t = hop * (1.6 - 0.6 * hop); // off at once, so it never stands in the way of the next one
      this.x = Phaser.Math.Interpolation.CubicBezier(t, from.x, a.x, b.x, to.x);
      this.y = Phaser.Math.Interpolation.CubicBezier(t, from.y, a.y, b.y, to.y);
      stretch = Math.sin(Math.PI * hop);
      this.air = from.air * (1 - hop) ** 2 + stretch * this.hopHeight;
      p.scale = from.scale + (scale - from.scale) * t;
      if (hop >= 1) this.landT = 1;
    } else {
      this.air = 0;
      const k = mode === 'belt' ? 1 : 1 - Math.exp(-dtMs / FOLLOW_MS);
      this.x += (target.x - this.x) * k;
      this.y += (target.y - this.y) * k;
      p.scale += (scale - p.scale) * (1 - Math.exp(-dtMs / 90));
    }

    this.kickT = Math.max(0, this.kickT - dtMs / 200);
    this.gulpT = Math.max(0, this.gulpT - dtMs / GULP_MS);
    this.shakeT = Math.max(0, this.shakeT - dtMs / 350);
    this.landT = Math.max(0, this.landT - dtMs / 300);
    this.countT = Math.max(0, this.countT - dtMs / COUNT_MS);
    this.press += ((this.pressed ? 1 : 0) - this.press) * (1 - Math.exp(-dtMs / 40));
    this.lift += (height - this.lift) * (1 - Math.exp(-dtMs / 60));
    const shake = this.shakeT > 0 ? Math.sin(this.shakeT * 40) * 7 * this.shakeT : 0;

    p.x = worldX(this.x + shake);
    p.z = worldZ(this.y);
    p.ground = this.lift;
    // Landing on the belt it bounces once, briefly.
    const bounce = mode === 'belt' ? 0.13 * this.landT * Math.abs(Math.sin(this.landT * Math.PI * 1.5)) : 0;
    p.y = this.lift + this.air + bounce - 0.05 * this.press;
    this.steady = 1 + 0.16 * stretch - 0.26 * Math.sin(this.landT * Math.PI) * this.landT - 0.2 * this.press;
    p.squash = this.steady - 0.17 * Math.sin((1 - this.gulpT) * Math.PI * 2) * this.gulpT;
    p.tiltZ = -this.lean.x * 0.17 * this.kickT + shake * 0.02;
    p.tiltX = REST_TILT + this.lean.y * 0.17 * this.kickT;
    // It starts well filled, so its color shows, and fills up with every tile.
    p.fill += (1 - 0.45 * (this.ammo / this.full) - p.fill) * (1 - Math.exp(-dtMs / 120));
  }

  /** The part of the screen its body covers. */
  outline(project: Project): Outline {
    const { x, y, z, scale, squash } = this.pose;
    const lip = project(x + 0.32 * scale, y + 0.48 * scale * squash, z);
    const center = project(x, y, z).x;
    return {
      left: 2 * center - lip.x,
      right: lip.x,
      top: project(x, y + 0.48 * scale * squash, z - 0.29 * scale).y,
      bottom: project(x, y, z + 0.2 * scale).y,
      near: nearness(y, z),
    };
  }

  /** Put the number on the paint surface, as seen by the 3D camera. A bucket passing in front hides it. */
  placeLabel(project: Project, outlines: readonly Outline[]): void {
    if (this.dying >= 0) return;
    const p = this.pose;
    const at = project(p.x, p.y + paintLevel(p.fill) * p.scale * this.steady, p.z);
    const near = nearness(p.y, p.z);
    const size = p.scale * (1 + 0.06 * this.countT);
    const grown = Phaser.Math.Clamp((p.scale - 0.4) / 0.3, 0, 1); // a bucket that just comes into view
    const hidden = covered(at, (this.label.width / 2 - 4) * size, 13 * size, near, outlines);
    const alpha = grown * (1 - Phaser.Math.Clamp((hidden - 0.1) / 0.1, 0, 1));
    this.label
      .setPosition(at.x, at.y)
      .setScale(size)
      .setDepth(DEPTH.bucket + 4 + near * 0.3) // what is closer to the player covers what is behind it
      .setVisible(alpha > 0)
      .setAlpha(alpha);
  }

  destroy(): void {
    this.label.destroy();
  }
}
