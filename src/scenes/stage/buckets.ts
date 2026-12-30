import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THEME } from '../view/theme';

export const BUCKET_H = 0.52;
const MAX = 96;
/** Segments around a bucket: enough for a smooth outline at any size it is shown. */
const ROUND = 72;

/** What the renderer needs to know about one bucket, in world units. */
export interface BucketPose {
  x: number;
  y: number;
  z: number;
  /** Height of what it stands on (or will land on): its contact shadow stays there while it hops. */
  ground: number;
  scale: number;
  /** Vertical squash: 1 = none. */
  squash: number;
  /** Lean, radians around x and z. */
  tiltX: number;
  tiltZ: number;
  /** 0..1 how full of paint. */
  fill: number;
  color: number;
}

/** Height of the paint surface inside the bucket (before scaling). */
export const paintLevel = (fill: number): number => 0.17 + 0.27 * fill;

/**
 * Shading shared by the plastic and the paint: white paint gets cool gray shade instead of brown, so white
 * buckets keep their volume.
 */
const SHADE = /* glsl */ `
  vec3 inShade(vec3 c, float amount){
    float white = smoothstep(.45, .8, min(vColor.r, min(vColor.g, vColor.b)));
    return c * mix(vec3(1.), mix(vec3(.6), vec3(.62, .68, .78), white), amount);
  }`;

/**
 * Matte material whose reflections are painted on in `light`, which runs just before the pixel is written. That
 * is cheaper than real reflections and leaves the paint color alone everywhere else.
 */
function glazed(attributes: string, varyings: string, vertex: string, light: string): THREE.Material {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${attributes}\n${varyings}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}`)
      .replace('void main() {', `${SHADE}\nvoid main() {`)
      .replace('#include <opaque_fragment>', `${light}\n#include <opaque_fragment>`);
  };
  return mat;
}

/** All buckets in four draw calls: contact shadow, body with its thick lip, handle, paint. */
export class Buckets {
  readonly group = new THREE.Group();
  private shadow: THREE.InstancedMesh;
  private body: THREE.InstancedMesh;
  private handle: THREE.InstancedMesh;
  private paint: THREE.InstancedMesh;
  private o = new THREE.Object3D();
  private p = new THREE.Object3D();
  private c = new THREE.Color();

  constructor() {
    const V = (x: number, y: number) => new THREE.Vector2(x, y);
    const wall = new THREE.LatheGeometry(
      [V(0.001, 0), V(0.18, 0), V(0.203, 0.006), V(0.218, 0.02), V(0.226, 0.045), V(0.278, 0.45), V(0.262, 0.45), V(0.225, 0.06), V(0.001, 0.06)],
      ROUND,
    );
    const lip = new THREE.TorusGeometry(0.276, 0.043, 16, ROUND).rotateX(Math.PI / 2).translate(0, 0.476, 0);
    const mark = (g: THREE.BufferGeometry, isLip: number) =>
      g.setAttribute('aLip', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(isLip), 1));
    const bodyGeo = mergeGeometries([mark(wall, 0), mark(lip, 1)])!;
    const handleGeo = mergeGeometries([
      // Resting back so it never covers the number.
      new THREE.TorusGeometry(0.312, 0.018, 10, 48, Math.PI).scale(1, 1.2, 1).rotateX(-1.05).translate(0, 0.45, 0),
      new THREE.SphereGeometry(0.045, 16, 12).translate(0.312, 0.45, 0),
      new THREE.SphereGeometry(0.045, 16, 12).translate(-0.312, 0.45, 0),
    ])!;
    const paintGeo = new THREE.CircleGeometry(1, ROUND).rotateX(-Math.PI / 2);

    // Soft plastic: a broad reflection down the left of the wall, a crisp one along the lip, shade at the outline.
    const plastic = glazed(
      'attribute float aLip;',
      'varying float vLip;',
      'vLip = aLip;',
      /* glsl */ `
        outgoingLight = inShade(outgoingLight, (1. - smoothstep(.0, .6, normal.z)) * mix(.6, .45, vLip));
        outgoingLight *= 1. + .2 * vLip;
        outgoingLight += .16 * (1. - vLip) * smoothstep(.8, .98, dot(normal, normalize(vec3(-.62, -.12, .78))));
        float shine = dot(normal, normalize(vec3(-.42, .5, .76)));
        outgoingLight += vLip * (.12 * smoothstep(.72, .95, shine) + .5 * smoothstep(.93, .99, shine));`,
    );
    // Wet paint: shaded where the lip hangs over it, with a crisp glint on the side of the light.
    const wet = glazed(
      '',
      'varying vec2 vSpot;',
      'vSpot = position.xz;',
      /* glsl */ `
        float r = length(vSpot), side = dot(vSpot / max(r, 1e-3), vec2(-.55, -.835));
        outgoingLight = inShade(outgoingLight, .8 * smoothstep(.66, 1., r + .1 * side));
        outgoingLight += .55 * smoothstep(.67, .73, r) * smoothstep(.85, .79, r) * smoothstep(.8, .9, side);`,
    );

    this.shadow = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        // Leaves the alpha below untouched: it tells Post what is a tile.
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        vertexShader: 'varying vec2 vP; varying float vA; void main(){ vP = position.xz; vA = instanceColor.r; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
        fragmentShader: 'varying vec2 vP; varying float vA; void main(){ float r = length(vP); gl_FragColor = vec4(.004, .003, .002, vA * (.5 * smoothstep(1., .5, r) + .5 * smoothstep(.76, .56, r))); }',
      }),
      MAX,
    );
    this.shadow.setColorAt(0, this.c.set(0)); // makes the shader declare instanceColor
    this.body = new THREE.InstancedMesh(bodyGeo, plastic, MAX);
    this.handle = new THREE.InstancedMesh(handleGeo, new THREE.MeshLambertMaterial({ color: THEME.cream }), MAX);
    this.paint = new THREE.InstancedMesh(paintGeo, wet, MAX);
    this.body.castShadow = this.body.receiveShadow = true;
    this.handle.castShadow = true;
    for (const m of [this.shadow, this.body, this.handle, this.paint]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
  }

  draw(poses: Iterable<BucketPose>): void {
    let i = 0;
    for (const b of poses) {
      if (b.scale < 0.02 || i >= MAX) continue;
      const side = b.scale * (2 - b.squash);
      this.o.position.set(b.x, b.y, b.z);
      this.o.rotation.set(b.tiltX, 0, b.tiltZ);
      this.o.scale.set(side, b.scale * b.squash, side);
      this.o.updateMatrix();
      this.body.setMatrixAt(i, this.o.matrix);
      this.handle.setMatrixAt(i, this.o.matrix);
      const y = paintLevel(b.fill);
      const r = 0.224 + (y - 0.06) * 0.095;
      this.p.position.set(0, y, 0);
      this.p.rotation.set(0, 0, 0);
      this.p.scale.set(r, 1, r);
      this.p.updateMatrix();
      this.p.matrix.premultiply(this.o.matrix);
      this.paint.setMatrixAt(i, this.p.matrix);
      this.c.set(b.color);
      this.body.setColorAt(i, this.c);
      this.paint.setColorAt(i, this.c);

      // Just off the ground this shadow is gone and only the one cast by the light remains: one shadow per bucket.
      const air = Math.max(0, b.y - b.ground);
      const wide = 0.4 * b.scale * (1 + 0.5 * air);
      this.p.position.set(b.x + 0.045 + air * 0.3, b.ground + 0.012, b.z + 0.05 + air * 0.16);
      this.p.scale.set(wide, 1, wide);
      this.p.updateMatrix();
      this.shadow.setMatrixAt(i, this.p.matrix);
      this.shadow.setColorAt(i, this.c.setRGB(0.95 * Math.max(0, 1 - air / 0.3), 0, 0));
      i++;
    }
    for (const m of [this.shadow, this.body, this.handle, this.paint]) {
      m.count = i;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
