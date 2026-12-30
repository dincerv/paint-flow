import * as THREE from 'three';
import { luminance, mix, THEME } from '../view/theme';
import { TILE_H } from './board';
import { Z_STRETCH } from './coords';
import { slab } from './shapes';

const MAX_FLIGHTS = 48;
const UP = new THREE.Vector3(0, 1, 0);

const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Particle {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  spin: THREE.Vector3;
  size: number;
  life: number;
  max: number;
}

/** A fixed pool of physics-driven particles drawn as one instanced mesh. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private items: Particle[] = [];
  private colors: THREE.Color[] = [];
  private o = new THREE.Object3D();

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private max: number,
    private gravity: number,
    private drag: number,
    private floor: boolean,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, size: number, life: number, color: THREE.Color): void {
    if (this.items.length >= this.max) {
      this.items.shift();
      this.colors.shift();
    }
    this.items.push({
      p: p.clone(),
      v,
      r: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)),
      spin: new THREE.Vector3(rand(-7, 7), rand(-7, 7), rand(-7, 7)),
      size,
      life,
      max: life,
    });
    this.colors.push(color);
  }

  update(dt: number): void {
    const s = dt / 1000;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const q = this.items[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.items.splice(i, 1);
        this.colors.splice(i, 1);
        continue;
      }
      q.v.y -= this.gravity * s;
      q.v.multiplyScalar(Math.exp(-this.drag * s));
      q.p.addScaledVector(q.v, s);
      if (this.floor && q.p.y < 0.03) {
        q.p.y = 0.03;
        q.v.set(q.v.x * 0.2, 0, q.v.z * 0.2);
      }
      q.r.x += q.spin.x * s;
      q.r.y += q.spin.y * s;
      q.r.z += q.spin.z * s;
    }
    this.items.forEach((q, i) => {
      const flat = this.floor && q.p.y <= 0.031;
      this.o.position.copy(q.p);
      if (flat) this.o.rotation.set(0, 0, 0);
      else this.o.rotation.copy(q.r);
      const k = q.size * Math.min(1, (q.life / q.max) * 3);
      this.o.scale.set(flat ? k * 1.5 : k, flat ? k * 0.35 : k, flat ? k * 1.5 : k);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
      this.mesh.setColorAt(i, this.colors[i]);
    });
    this.mesh.count = this.items.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Part of a tile's flight in which it only comes loose. */
const LOOSEN = 0.2;
/** Length of its tail, as part of the way. */
const TAIL = 0.5;
/** Once the tile is in, the rest of the tail follows it into the bucket. That shows which bucket it was. */
const TAIL_OUT_MS = 60;

interface Flight {
  from: THREE.Vector3;
  /** Where the bucket's mouth is now; it keeps moving. */
  to: () => THREE.Vector3;
  /** Set once it is in: where that was. */
  end?: THREE.Vector3;
  arc: number;
  t: number;
  ms: number;
  color: THREE.Color;
  tail: THREE.Color;
  onArrive: () => void;
}

/** Blends colors as usual but leaves the alpha below untouched: it tells Post what is a tile. */
const KEEP_ALPHA = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** Like the tiles on the board: the exact clean color, only its sides a little deeper; alpha 0 tells Post so. */
function tilePaint(): THREE.Material {
  const m = new THREE.MeshBasicMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vShade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vShade = smoothstep(-.2, .75, dot(normalize(mat3(instanceMatrix) * normal), vec3(-.35, .8, .49)));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShade;')
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(diffuseColor.rgb * mix(vec3(.74, .7, .68), vec3(1.), vShade), 0.);');
  };
  return m;
}

/** Tiles on their way into a bucket, crumbs, sparks and confetti. */
export class Particles {
  readonly group = new THREE.Group();
  private drops: Pool;
  private sparks: Pool;
  private confettiPool: Pool;
  private flights: Flight[] = [];
  private tiles: THREE.InstancedMesh;
  private o = new THREE.Object3D();
  private tails: THREE.InstancedMesh;
  private axis = new THREE.Vector3();
  private back = new THREE.Vector3();

  /** `cell` = size of a tile on this level's board, in world units. */
  constructor(private cell: number) {
    const paint = () => new THREE.MeshStandardMaterial({ roughness: 0.55 });
    const ball = new THREE.IcosahedronGeometry(1, 1);
    this.drops = new Pool(ball, paint(), 260, 11, 0.6, true);
    this.sparks = new Pool(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), 220, 3, 1.4, false);
    this.confettiPool = new Pool(new THREE.PlaneGeometry(1, 0.62), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.45 }), 220, 4.2, 1.1, true);
    this.drops.mesh.castShadow = this.confettiPool.mesh.castShadow = true;
    const tile = slab(cell * 0.94, cell * 0.94 * Z_STRETCH, cell * 0.2, TILE_H * 0.8, cell * 0.08);
    this.tiles = new THREE.InstancedMesh(tile, tilePaint(), MAX_FLIGHTS);
    this.tiles.castShadow = true;
    this.tiles.frustumCulled = false;
    this.tiles.count = 0;

    // A plain tapering tail, wide end at the tile, so the eye can follow each tile to its bucket.
    const cone = new THREE.ConeGeometry(1, 1, 12, 1, true).translate(0, 0.5, 0);
    this.tails = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.68, depthWrite: false, ...KEEP_ALPHA }), MAX_FLIGHTS);
    this.tails.frustumCulled = false;
    this.tails.count = 0;

    this.group.add(this.drops.mesh, this.sparks.mesh, this.confettiPool.mesh, this.tiles, this.tails);
  }

  /** A tile comes loose and is sucked into the bucket in an arc, 140 to 180 ms in all. */
  peel(from: THREE.Vector3, to: () => THREE.Vector3, color: number, onArrive: () => void): void {
    const d = from.distanceTo(to());
    this.flights.push({
      from,
      to,
      arc: 0.39 + d * 0.13,
      t: 0,
      ms: THREE.MathUtils.clamp(136 + d * 9, 140, 180),
      // Lighter than the picture it flies over, which often has the same color. White tiles get a gray tail instead.
      color: new THREE.Color(mix(color, 0xffffff, 0.12)),
      tail: new THREE.Color(luminance(color) > 0.8 ? mix(color, THEME.stone, 0.7) : mix(color, 0xffffff, 0.5)),
      onArrive,
    });
  }

  /** Where a tile is `u` of the way: slow off the board, fast into the bucket. */
  private along(f: Flight, to: THREE.Vector3, u: number, v: THREE.Vector3): THREE.Vector3 {
    v.lerpVectors(f.from, to, u * u * (2 - u));
    v.y += 0.13 * (1 - u) + Math.sin(Math.PI * u) * f.arc;
    return v;
  }

  splash(at: THREE.Vector3, color: number, count: number, size: number, speed: number): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const s = speed * rand(0.35, 1);
      this.drops.emit(at, new THREE.Vector3(Math.cos(a) * s, speed * rand(0.9, 1.8), Math.sin(a) * s), size * rand(0.5, 1.15), rand(380, 720), c);
    }
  }

  sparkle(at: THREE.Vector3, color: number, count: number, speed: number): void {
    const c = new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.35);
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * rand(0.4, 1));
      v.y = Math.abs(v.y) + speed * 0.4;
      this.sparks.emit(at, v, rand(0.012, 0.03), rand(350, 900), c);
    }
  }

  confetti(colors: number[], count = 170): void {
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const from = new THREE.Vector3(side * 3.7, 0.6, rand(1.5, 4));
      const v = new THREE.Vector3(-side * rand(1, 6), rand(6, 13), -rand(1, 9));
      this.confettiPool.emit(from, v, rand(0.09, 0.17), rand(2400, 4200), new THREE.Color(colors[i % colors.length]));
    }
  }

  update(dt: number): void {
    this.drops.update(dt);
    this.sparks.update(dt);
    this.confettiPool.update(dt);

    const arrived: Flight[] = [];
    this.flights = this.flights.filter((f) => {
      f.t += dt / f.ms;
      if (f.t >= 1 && !f.end) {
        f.end = f.to().clone();
        arrived.push(f);
      }
      return f.t < 1 + TAIL_OUT_MS / f.ms;
    });
    const { o, axis, back } = this;
    const small = Math.min(0.75, 0.17 / this.cell); // fits through the mouth of a bucket
    let flying = 0;
    this.tails.count = Math.min(MAX_FLIGHTS, this.flights.length);
    this.flights.slice(0, MAX_FLIGHTS).forEach((f, i) => {
      const loose = Math.min(1, f.t / LOOSEN);
      const u = THREE.MathUtils.clamp((f.t - LOOSEN) / (1 - LOOSEN), 0, 1);
      const out = Math.max(0, ((f.t - 1) * f.ms) / TAIL_OUT_MS);
      const to = f.end ?? f.to();
      this.along(f, to, u, o.position);
      if (loose < 1) o.position.y = f.from.y + 0.13 * loose;
      // It tips over towards the bucket as it goes.
      axis.set(to.z - f.from.z, 0, f.from.x - to.x).normalize();
      o.quaternion.setFromAxisAngle(axis, 0.35 * loose + 1.1 * u);
      o.scale.setScalar((1 + 0.12 * loose) * THREE.MathUtils.lerp(1, small, THREE.MathUtils.smoothstep(u, 0.4, 1)));
      if (!f.end) {
        o.updateMatrix();
        this.tiles.setMatrixAt(flying, o.matrix);
        this.tiles.setColorAt(flying++, f.color);
      }
      // The tail starts at the tile and points back along its way.
      const width = this.cell * 0.4 * o.scale.x * (1 - 0.6 * out);
      this.along(f, to, Math.max(0, u - TAIL * (1 - out)), back).sub(o.position);
      const length = back.length();
      o.quaternion.setFromUnitVectors(UP, length > 1e-4 ? back.divideScalar(length) : UP);
      o.scale.set(width, length, width);
      o.updateMatrix();
      this.tails.setMatrixAt(i, o.matrix);
      this.tails.setColorAt(i, f.tail);
    });
    this.tiles.count = flying;
    for (const m of [this.tiles, this.tails]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (const f of arrived) f.onArrive();
  }
}
