import * as THREE from 'three';

/** A rounded opening in a slab, centered on (x, z) relative to the slab's own center. */
export interface Opening {
  w: number;
  d: number;
  r: number;
  x?: number;
  z?: number;
}

function roundedRect(target: THREE.Path, w: number, d: number, r: number): void {
  const x = w / 2;
  const y = d / 2;
  target.moveTo(-x + r, -y);
  target.lineTo(x - r, -y);
  target.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  target.lineTo(x, y - r);
  target.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  target.lineTo(-x + r, y);
  target.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  target.lineTo(-x, -y + r);
  target.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
}

/**
 * Rounded slab lying on the table: w along x, d along z, bottom at y = 0. `holes` are cut right through.
 * Material groups: 0 = top and bottom, 1 = sides and rounded edges.
 */
export function slab(
  w: number,
  d: number,
  r: number,
  h: number,
  bevel = 0.02,
  holes: Opening | Opening[] = [],
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  roundedRect(shape, w - bevel * 2, d - bevel * 2, Math.max(0.001, r - bevel));
  for (const o of [holes].flat()) {
    const p = new THREE.Path();
    roundedRect(p, o.w + bevel * 2, o.d + bevel * 2, o.r + bevel);
    shape.holes.push(new THREE.Path(p.getPoints(10).map((v) => new THREE.Vector2(v.x + (o.x ?? 0), v.y - (o.z ?? 0)))));
  }
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: bevel > 0.05 ? 6 : 3,
    curveSegments: 10,
  })
    .translate(0, 0, bevel)
    .rotateX(-Math.PI / 2);
}

/** Flat dashed outline of a rounded rectangle, lying on the table around the origin. */
export function dashedOutline(w: number, d: number, r: number, thick: number, dashes: number): THREE.BufferGeometry {
  const path = new THREE.Path();
  roundedRect(path, w, d, r);
  const [STEPS, DRAWN] = [8, 4]; // points per dash and gap together, and how many of them the dash covers
  const at = path.getSpacedPoints(dashes * STEPS);
  const pos: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < dashes; k++) {
    for (let i = 0; i <= DRAWN; i++) {
      const j = k * STEPS + i;
      const along = at[j + 1].clone().sub(at[Math.max(0, j - 1)]).normalize();
      const n = pos.length / 3;
      for (const side of [-0.5, 0.5]) pos.push(at[j].x - along.y * thick * side, 0, -(at[j].y + along.x * thick * side));
      if (i < DRAWN) index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  }
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Frees geometries and materials under `root`. Shared materials survive: three.js re-uploads them. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
  root.removeFromParent();
}
