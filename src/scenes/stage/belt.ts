import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BELT_WIDTH, type Layout } from '../view/layout';
import { THEME } from '../view/theme';
import { UNIT, worldX, worldZ } from './coords';
import { slab } from './shapes';

const W = BELT_WIDTH / UNIT;
const R = 0.42;
/** Height buckets ride at. */
export const BELT_TOP = 0.17;
const ARROW_Y = BELT_TOP - 0.004;
const BRASS = new THREE.Color(THEME.gold);

/** The conveyor: a dark running surface between thick, rounded rails, with slim direction marks that travel around the loop. */
export class Belt {
  readonly group = new THREE.Group();
  private arrows: THREE.InstancedMesh;
  private offset = 0;
  private arrowPaint = new THREE.MeshLambertMaterial({ color: THEME.arrow });
  private readonly box: { x0: number; x1: number; z0: number; z1: number };
  private readonly length: number;
  private readonly o = new THREE.Object3D();

  constructor(layout: Layout) {
    const b = layout.belt;
    this.box = { x0: worldX(b.left), x1: worldX(b.right), z0: worldZ(b.top), z1: worldZ(b.bottom) };
    const w = this.box.x1 - this.box.x0;
    const d = this.box.z1 - this.box.z0;
    this.length = 2 * (w + d) - 8 * R + 2 * Math.PI * R;
    const cz = (this.box.z0 + this.box.z1) / 2;

    const ring = (half: number, h: number, thick: number, mat: THREE.Material, bevel: number) => {
      const o = half + thick;
      const mesh = new THREE.Mesh(
        slab(w + 2 * o, d + 2 * o, R + o, h, bevel, { w: w + 2 * half, d: d + 2 * half, r: Math.max(0.02, R + half) }),
        mat,
      );
      mesh.position.z = cz;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    const matte = (color: number) => new THREE.MeshLambertMaterial({ color });
    const satin = new THREE.MeshStandardMaterial({ color: THEME.rail, roughness: 0.45 }); // light catches on the rounded edges
    ring(-W / 2, BELT_TOP - 0.01, W, matte(THEME.belt), 0.01);
    ring(W / 2 - 0.03, 0.3, 0.16, satin, 0.078);
    ring(-W / 2 - 0.09, 0.27, 0.12, satin, 0.058);

    const g = chevron(0.15, 0.032);
    this.arrows = new THREE.InstancedMesh(g, this.arrowPaint, Math.round(this.length / 0.72));
    this.arrows.receiveShadow = true;
    this.arrows.frustumCulled = false;
    this.group.add(this.arrows);

    // Entry marker on the table, at the corner where buckets drop in.
    const entry = new THREE.Mesh(chevron(0.19, 0.042), new THREE.MeshBasicMaterial({ color: THEME.warn }));
    entry.position.set(this.box.x0, 0.012, this.box.z1 + 0.56);
    this.group.add(entry);
    this.update(0);
  }

  /** On the home stretch (0..1) the direction marks turn to brass. */
  warm(k: number): void {
    this.arrowPaint.color.set(THEME.arrow).lerp(BRASS, k);
  }

  /** `loops` = how much of a full loop to advance (0 freezes the belt). */
  update(loops: number): void {
    const n = this.arrows.count;
    const pitch = this.length / n;
    this.offset = (this.offset + loops * this.length) % pitch;
    for (let i = 0; i < n; i++) {
      this.place(i * pitch + this.offset);
      this.o.updateMatrix();
      this.arrows.setMatrixAt(i, this.o.matrix);
    }
    this.arrows.instanceMatrix.needsUpdate = true;
  }

  /** Arc-length position on the rounded loop, clockwise from the bottom of the left side. */
  private place(s: number): void {
    const { x0, x1, z0, z1 } = this.box;
    const h = z1 - z0 - 2 * R;
    const w = x1 - x0 - 2 * R;
    const q = (Math.PI / 2) * R;
    // Per side: start point, direction, corner center, heading (0 = away from the player).
    const sides = [
      { len: h, x: x0, z: z1 - R, dx: 0, dz: -1, cx: x0 + R, cz: z0 + R, a: 0 },
      { len: w, x: x0 + R, z: z0, dx: 1, dz: 0, cx: x1 - R, cz: z0 + R, a: -Math.PI / 2 },
      { len: h, x: x1, z: z0 + R, dx: 0, dz: 1, cx: x1 - R, cz: z1 - R, a: -Math.PI },
      { len: w, x: x1 - R, z: z1, dx: -1, dz: 0, cx: x0 + R, cz: z1 - R, a: -Math.PI * 1.5 },
    ];
    let d = s % this.length;
    for (const k of sides) {
      if (d < k.len) {
        this.o.position.set(k.x + k.dx * d, ARROW_Y, k.z + k.dz * d);
        this.o.rotation.y = k.a;
        return;
      }
      d -= k.len;
      if (d < q) {
        const t = d / R;
        const a = k.a - t;
        this.o.position.set(k.cx - Math.cos(a) * R, ARROW_Y, k.cz + Math.sin(a) * R);
        this.o.rotation.y = a;
        return;
      }
      d -= q;
    }
  }
}

/** Slim arrow head with round ends, pointing away from the player: two strokes that meet at the tip. */
function chevron(length: number, thick: number): THREE.BufferGeometry {
  const r = thick / 2;
  const stroke = new THREE.Shape();
  stroke.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  stroke.absarc(length, 0, r, -Math.PI / 2, Math.PI / 2, false);
  const side = (angle: number) => new THREE.ShapeGeometry(stroke, 8).rotateZ(angle).translate(0, 0.045, 0);
  const DROP = 0.62; // slope of the strokes, radians
  return mergeGeometries([side(-DROP), side(Math.PI + DROP)])!.rotateX(-Math.PI / 2);
}
