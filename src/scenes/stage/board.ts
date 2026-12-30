import * as THREE from 'three';
import { VOID } from '../../core';
import { BOARD_PX, BOARD_X, BOARD_Y, type Layout } from '../view/layout';
import { fillVoids, THEME, tileEdge } from '../view/theme';
import { heldUp, TILT, UNIT, worldX, worldZ, Z_STRETCH } from './coords';
import { loadSquare } from './picture';
import { slab } from './shapes';

const FRAME_H = 0.12;
/** A tile lies on top of the picture; where it has been peeled off, the picture is almost flush with the frame. */
export const TILE_H = 0.12;
const OPEN_H = 0.03;
const W = BOARD_PX / UNIT;
const D = W * Z_STRETCH;
/** Height of the finished picture. */
export const BOARD_TOP = FRAME_H + OPEN_H;

/** A tile, in fractions of a cell: corner radius, half the gap, width of the soft edge, visible front side. */
const TILE = { radius: 0.2, gap: 0.03, bevel: 0.17, front: 0.1 };

/** The picture under a peeled tile comes up (ms). */
const REVEAL_MS = 300;

/** From the last tile to the finished postcard, held up to the player (ms). */
export const JOIN_MS = 820;
/** ... of which light runs over the picture first, then the card comes up. */
const [LIGHT_MS, RISE_FROM] = [560, 180];
const SHINE_MS = 760;
/** The finished postcard on screen: width of its picture, its white border, middle (logical px), and how near it is. */
const CARD = { px: 556, border: 22, y: 484, lift: 1.1 };
/** Margin of the frame around the board, in world units. */
const FRAME = 0.13;
const WHITE = new THREE.Color(THEME.postcard).multiplyScalar(1.22); // it leans away from the light

/** What the player can do with a tile now: nothing, peel it, or peel it with the previewed bucket. */
const EXPOSED = 1;
const FOCUS = 2;

/**
 * The postcard under its mosaic. Every cell is one instance of a plain box in one shared material. At first each
 * is covered by a tile in the color of the bucket that can peel it: raised, soft edges, matte with a sheen.
 * Particles carries the tile away; here its place opens at once and shows that part of the level picture
 * (without a picture the flat color). Open cells have no shape at all, so they join into one smooth picture.
 *
 * After the last tile, `join` melts cells and frame into a single sheet with a white border and holds it up to
 * the camera. From then on the card moves as a whole, never cell by cell.
 *
 * Tiles are not lit: the shader writes the exact colors, plus the shape of the tiles and the
 * shadows that fall on them. Alpha 0 tells Post to leave them alone (no tone mapping, no occlusion).
 */
export class Board {
  /** Turns around the middle of the board. `card` in it holds everything, in the coordinates of the table. */
  readonly group = new THREE.Group();
  private card = new THREE.Group();
  private frame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  /** The finished picture in one piece, over the cells. */
  private sheet: THREE.Mesh;
  private rest = new THREE.Vector3(0, 0, worldZ(BOARD_Y + BOARD_PX / 2));
  private held = heldUp(CARD.y, CARD.lift);
  /** Time since `join` and since `shine` (ms), or nothing. */
  private joined = 0;
  private shining = 0;
  private dip = 0;
  private lastPeeled = 0;
  private cells: THREE.InstancedMesh;
  /** x = 0 covered, up to 1 as the picture comes up; y = 1: comes up livelier; z = can be peeled; w = previewed. */
  private state: THREE.InstancedBufferAttribute;
  /** Where z and w are heading. */
  private hints: Uint8Array;
  /** Cells whose picture is coming up, and how far (0..1). */
  private active = new Map<number, number>();
  private readonly size: number;
  readonly width = W;
  readonly depth = D;
  private picture?: THREE.CanvasTexture;
  private disposed = false;
  private uniforms = {
    uSize: { value: 1 },
    /** Light around the tiles that the previewed bucket would peel. */
    uGlow: { value: new THREE.Color(THEME.warn) },
    uPicture: { value: null as THREE.Texture | null },
    uHasPicture: { value: 0 },
    /** 0..1 how far the other tiles step back while a bucket is previewed. */
    uFocus: { value: 0 },
    uPulse: { value: 0 },
    /** Drawing buffer px per CSS px, so contours are equally wide on every screen. */
    uRatio: { value: 1 },
    /** 0..1 how far the light has run that joins the picture, and where it starts (place in the picture). */
    uJoin: { value: 0 },
    uFrom: { value: new THREE.Vector2(0.5, 0.5) },
    /** Where the band of light is on the finished card, 0..1 along its diagonal. */
    uShine: { value: -1 },
  };
  private focused = false;
  private depth_: THREE.Material;

  constructor(
    layout: Layout,
    target: number[],
    palette: number[],
    /** Level picture, relative to public/. */
    image?: string,
  ) {
    const n = (this.size = layout.size);
    this.uniforms.uSize.value = n;
    this.group.position.copy(this.rest);
    this.card.position.copy(this.rest).negate();
    this.group.add(this.card);
    this.frame = new THREE.Mesh(slab(W + 2 * FRAME, D + 2 * FRAME, 0.14, FRAME_H, 0.03), new THREE.MeshLambertMaterial({ color: THEME.frame }));
    this.frame.position.copy(this.rest);
    this.frame.castShadow = this.frame.receiveShadow = true;
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), this.sheetMaterial());
    this.sheet.position.copy(this.rest).setY(BOARD_TOP + 0.004);
    this.sheet.receiveShadow = true;
    this.sheet.visible = false;
    this.card.add(this.frame, this.sheet);

    if (image) {
      // Until it has loaded, and if it cannot be loaded, open cells show their flat color.
      loadSquare(image).then(
        (canvas) => {
          if (this.disposed) return;
          this.picture = new THREE.CanvasTexture(canvas);
          this.picture.colorSpace = THREE.SRGBColorSpace;
          this.picture.anisotropy = 8;
          this.uniforms.uPicture.value = this.picture;
          this.uniforms.uHasPicture.value = 1;
        },
        () => console.warn(`Picture public/${image} could not be loaded; using flat colors`),
      );
    }

    const colors = palette.map((c) => new THREE.Color(c));
    const paint = new Float32Array(target.length * 3);
    const cell = new Float32Array(target.length * 2);
    const edges = palette.map(tileEdge).map((e) => ({ groove: new THREE.Color(e.groove), contour: new THREE.Color(e.contour) }));
    const groove = new Float32Array(target.length * 3);
    const contour = new Float32Array(target.length * 3);
    /** Per side (left, right, far, near): 1 where another color begins, so patches of one color read as one. */
    const border = new Float32Array(target.length * 4);
    this.hints = new Uint8Array(target.length);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(target.length * 4), 4);
    this.state.setUsage(THREE.DynamicDrawUsage);

    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.cells = new THREE.InstancedMesh(geo, this.material(), target.length);
    this.cells.receiveShadow = this.cells.castShadow = true;
    this.cells.customDepthMaterial = this.depth_ = this.depthMaterial();
    const m = new THREE.Matrix4();
    const filled = fillVoids(target, n);
    target.forEach((c, i) => {
      const p = this.cellWorld(i);
      this.cells.setMatrixAt(i, m.makeScale(W / n, 1, D / n).setPosition(p.x, FRAME_H, p.z));
      cell.set([i % n, Math.floor(i / n)], i * 2);
      colors[filled[i]].toArray(paint, i * 3);
      edges[filled[i]].groove.toArray(groove, i * 3);
      edges[filled[i]].contour.toArray(contour, i * 3);
      const [x, y] = [i % n, Math.floor(i / n)];
      const differs = (inside: boolean, j: number) => (inside && filled[j] === filled[i] ? 0 : 1);
      border.set([differs(x > 0, i - 1), differs(x < n - 1, i + 1), differs(y > 0, i - n), differs(y < n - 1, i + n)], i * 4);
      // The four corners belong to no bucket (counts must be multiples of 10). For the rules they are
      // done already, and that is how they look: a first glimpse of the picture.
      if (c === VOID) this.state.setX(i, 1);
    });
    geo.setAttribute('aPaint', new THREE.InstancedBufferAttribute(paint, 3));
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
    geo.setAttribute('aGroove', new THREE.InstancedBufferAttribute(groove, 3));
    geo.setAttribute('aContour', new THREE.InstancedBufferAttribute(contour, 3));
    geo.setAttribute('aBorder', new THREE.InstancedBufferAttribute(border, 4));
    geo.setAttribute('aState', this.state);
    this.cells.onBeforeRender = (renderer) => (this.uniforms.uRatio.value = renderer.getPixelRatio());
    this.card.add(this.cells);
  }

  /** Geometry and materials go with the scene tree; the picture is ours to free. */
  dispose(): void {
    this.disposed = true;
    this.picture?.dispose();
    this.depth_.dispose();
  }

  /** Change the picture on the tiles. */
  drawOnPicture(draw: (ctx: CanvasRenderingContext2D) => void): void {
    if (!this.picture) return;
    draw((this.picture.image as HTMLCanvasElement).getContext('2d')!);
    this.picture.needsUpdate = true;
  }

  /** World position ↔ place in the picture (0..1 from its top left corner). */
  toPicture(x: number, z: number): [number, number] {
    return [(x - worldX(BOARD_X)) / W, (z - worldZ(BOARD_Y)) / D];
  }

  fromPicture(u: number, v: number): { x: number; z: number } {
    return { x: worldX(BOARD_X) + u * W, z: worldZ(BOARD_Y) + v * D };
  }

  /** Cell center in world space (from logical px, so it matches the simulation's stations). */
  cellWorld(cell: number): { x: number; z: number } {
    const c = BOARD_PX / this.size;
    return { x: worldX(BOARD_X + ((cell % this.size) + 0.5) * c), z: worldZ(BOARD_Y + (Math.floor(cell / this.size) + 0.5) * c) };
  }

  /** Tiles that can be peeled now stand out; `focus` = those one bucket would peel, if one is previewed. */
  setHints(exposed: ReadonlySet<number>, focus: ReadonlySet<number> | null): void {
    this.focused = !!focus;
    for (let i = 0; i < this.hints.length; i++) this.hints[i] = (exposed.has(i) ? EXPOSED : 0) | (focus?.has(i) ? FOCUS : 0);
  }

  /** Lies on the card and moves with it, placed in the coordinates of the table. */
  add(object: THREE.Object3D): void {
    this.card.add(object);
  }

  /** Where a spot on the board (table coordinates) really is, now that the card may be up in the air. */
  toWorld(x: number, z: number, y = BOARD_TOP): THREE.Vector3 {
    this.card.updateWorldMatrix(true, false);
    return this.card.localToWorld(new THREE.Vector3(x, y, z));
  }

  /** The spot on the board (table coordinates) that a ray meets. */
  hit(ray: THREE.Ray): { x: number; z: number } {
    this.card.updateWorldMatrix(true, false);
    const { origin, direction } = ray.clone().applyMatrix4(this.card.matrixWorld.clone().invert());
    const at = origin.addScaledVector(direction, (BOARD_TOP - origin.y) / direction.y);
    return { x: at.x, z: at.z };
  }

  /** The tile comes off (Particles takes it from here) and the picture under it comes up; `lively` = with more light. */
  peel(cell: number, lively = false): void {
    this.state.setX(cell, 0.01);
    this.state.setY(cell, lively ? 1 : 0);
    this.active.set(cell, 0);
    this.lastPeeled = cell;
  }

  /** All tiles are off: from the last one, light runs over the picture and turns it into one postcard. Takes JOIN_MS. */
  join(): void {
    const n = this.size;
    this.uniforms.uFrom.value.set(((this.lastPeeled % n) + 0.5) / n, 1 - (Math.floor(this.lastPeeled / n) + 0.5) / n);
    this.joined = Number.EPSILON;
  }

  /** A band of light passes over the finished card. Returns how long that takes (ms). */
  shine(): number {
    this.shining = Number.EPSILON;
    return SHINE_MS;
  }

  /** The card gives a little, for a moment: something landed on it. */
  thump(depth: number): void {
    this.dip = depth;
  }

  update(dt: number, timeMs: number): void {
    const u = this.uniforms;
    const ease = (v: { value: number }, goal: number, ms: number) => (v.value += (goal - v.value) * (1 - Math.exp(-dt / ms)));
    ease(u.uFocus, this.focused ? 1 : 0, 70);
    u.uPulse.value = Math.sin(timeMs / 260);

    const a = this.state.array as Float32Array;
    const [kz, kw] = [1 - Math.exp(-dt / 90), 1 - Math.exp(-dt / 55)];
    const approach = (k: number, goal: number, f: number) => {
      if (a[k] === goal) return;
      a[k] = Math.abs(goal - a[k]) < 0.01 ? goal : a[k] + (goal - a[k]) * f;
      this.state.needsUpdate = true;
    };
    this.hints.forEach((h, i) => {
      approach(i * 4 + 2, h & EXPOSED ? 1 : 0, kz);
      approach(i * 4 + 3, h & FOCUS ? 1 : 0, kw);
    });

    for (const [cell, t] of this.active) {
      const next = Math.min(1, t + dt / REVEAL_MS);
      a[cell * 4] = Math.max(0.01, next);
      if (next < 1) this.active.set(cell, next);
      else this.active.delete(cell);
      this.state.needsUpdate = true;
    }
    if (this.joined) this.updateCard(dt);
  }

  // ---------------------------------------------------------------- internals

  private updateCard(dt: number): void {
    this.joined += dt;
    const u = this.uniforms;
    u.uJoin.value = Math.min(1, this.joined / LIGHT_MS);
    // Without a picture the cells stay: they are all there is to see.
    this.sheet.visible = u.uHasPicture.value === 1;
    this.cells.visible = !this.sheet.visible || u.uJoin.value < 1;
    if (this.shining) this.shining += dt;
    u.uShine.value = this.shining ? -0.2 + (1.4 * this.shining) / SHINE_MS : -1;
    this.dip *= Math.exp(-dt / 70);

    const { smootherstep, lerp } = THREE.MathUtils;
    const k = smootherstep(this.joined, RISE_FROM, JOIN_MS);
    const { at, toCamera, scale } = this.held;
    const size = (CARD.px / BOARD_PX) * scale;
    this.group.position.lerpVectors(this.rest, at, k).addScaledVector(toCamera, 0.35 * Math.sin(Math.PI * k) - this.dip);
    this.group.rotation.x = TILT * k;
    // On the table the board is stretched towards the player. Held up, the card is as square as its picture.
    this.group.scale.set(lerp(1, size, k), lerp(1, size, k), lerp(1, size / Z_STRETCH, k));

    // The frame turns into the white border of the card.
    const wide = smootherstep(this.joined, RISE_FROM + 120, JOIN_MS);
    const border = (CARD.border / CARD.px) * W;
    this.frame.scale.set(lerp(1, (W + 2 * border) / (W + 2 * FRAME), wide), 1, lerp(1, (D + 2 * border * Z_STRETCH) / (D + 2 * FRAME), wide));
    this.frame.material.color.set(THEME.frame).lerp(WHITE, wide);
  }

  /** Height of a cell: a tile, a little higher if it can be peeled, more if it is previewed; or the bare picture. */
  private readonly height = `
    float cellHeight(vec4 s){
      float tile = ${TILE_H.toFixed(3)} + .024 * s.z + s.w * (.055 + .012 * uPulse);
      return mix(tile, ${OPEN_H.toFixed(3)}, step(.001, s.x));
    }`;

  /** For the shadow map: tiles throw a soft shadow on the open picture beside them. */
  private depthMaterial(): THREE.Material {
    const mat = new THREE.MeshDepthMaterial();
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec4 aState; uniform float uPulse; ${this.height}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y *= cellHeight(aState);');
    };
    return mat;
  }

  /** One material for all cells. Lambert is only the carrier: it brings the shadow map along. */
  private material(): THREE.Material {
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      const shared = 'varying vec3 vPaint, vGroove, vContour; varying vec4 vState, vBorder; varying vec2 vLocal, vPic; varying float vTop;';
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aPaint, aGroove, aContour; attribute vec4 aState, aBorder; attribute vec2 aCell;
          uniform float uSize, uPulse; ${shared} ${this.height}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vPaint = aPaint; vGroove = aGroove; vContour = aContour; vState = aState; vBorder = aBorder;
          vLocal = position.xz; vTop = step(.5, normal.y);
          // (column, row) of this cell → its part of the picture; v runs upwards, rows run down.
          vec2 pic = (aCell + .5 + position.xz) / uSize;
          vPic = vec2(pic.x, 1. - pic.y);
          transformed.y *= cellHeight(aState);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uPicture; uniform float uHasPicture, uFocus, uPulse, uSize, uRatio; uniform vec3 uGlow; ${shared}
          // Distance to a rounded rectangle, negative inside.
          float box(vec2 p, vec2 half_, float r){ vec2 q = abs(p) - half_ + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
          // Direction to its nearest edge.
          vec2 outward(vec2 p, vec2 half_, float r){
            vec2 q = abs(p) - half_ + r, g = max(q, 0.);
            return (g.x + g.y > 0. ? normalize(g) : step(q.yx, q)) * sign(p);
          }`)
        .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
        .replace('#include <opaque_fragment>', `
          float open = vState.x, exposed = vState.z, focus = vState.w;
          vec3 color;
          if (open > 0.) {
            // The picture itself, nothing on it. For a moment after the tile is gone it comes up out of its shade.
            color = mix(vPaint, texture2D(uPicture, vPic).rgb, uHasPicture);
            color *= mix(.55, 1., smoothstep(0., .8, open)) + .5 * open * (1. - open);
            color += (color * .5 + .3) * 3. * vState.y * open * (1. - open) * (1. - open);
            color *= mix(.7, 1., vTop);
          } else {
            // Fine boards get a bolder shape: their tiles are tiny.
            float bold = 1. + .3 * smoothstep(12., 24., uSize);
            float gap = ${TILE.gap} * bold, front = ${TILE.front} * bold, R = ${TILE.radius.toFixed(3)};
            vec2 half_ = vec2(.5 - gap), at = vLocal + vec2(0., front * .5); // z grows towards the player
            vec2 face = half_ - vec2(0., front * .5);
            float dTile = box(vLocal, half_, R), dFace = box(at, face, R);
            float aa = max(fwidth(vLocal.x) + fwidth(vLocal.y), 1e-4) * .5;
            // Rounded edge: 1 where it faces the light in the upper left, -1 on the far side, 0 on the flat top.
            float bevel = smoothstep(-${TILE.bevel} * bold, 0., dFace) * dot(outward(at, face, R), vec2(-.5, -.866));

            // Every tile has the clean color of its bucket. Those that can be peeled are set off by light and by
            // their contour, never by darkening the others; the same goes for a preview.
            float back = uFocus * (1. - focus);
            vec3 base = vPaint * (1. + .05 * exposed) * (1. - .06 * back);
            base = mix(base * (1. + .1 * focus), vec3(1.), focus * (.05 + .05 * uPulse));

            // Matte top with a broad sheen from the upper left, then the soft edge.
            color = mix(base * mix(1.03, .98, at.y + .5), vec3(1.), .07 * smoothstep(.15, -.6, dot(at, vec2(.6, .8))));
            color = mix(mix(color, vec3(1.), .45 * max(bevel, 0.)), vGroove, .32 * max(-bevel, 0.));
            // Contour of the tiles that can be peeled: the outer wall, seen at a glance.
            float line = min(mix(1.2, 2., focus) * uRatio * aa, .14);
            float ring = smoothstep(-aa, aa, dFace + line);
            color = mix(color, vContour, ring * max(exposed * mix(.8, .25, back), focus));
            // The side towards the player, deeper further down; then the groove. It is deepest where another color
            // begins, so patches of one color stand apart from a distance, and lights up around previewed tiles.
            float down = clamp((vLocal.y - face.y + front * .5) / front, 0., 1.);
            color = mix(color, mix(base, vGroove, mix(.4, .8, down)), smoothstep(-aa, aa, dFace));
            vec2 q = abs(vLocal);
            float side = q.x > q.y ? (vLocal.x < 0. ? vBorder.x : vBorder.y) : (vLocal.y < 0. ? vBorder.z : vBorder.w);
            vec3 groove = mix(vGroove * mix(1., .5, side), uGlow * (1. + .15 * uPulse), .9 * focus);
            color = mix(color, groove, smoothstep(-aa, aa, dTile));
            color = mix(mix(base, vGroove, .7), color, vTop);
          }
          color *= mix(vec3(.62, .59, .6), vec3(1.), getShadowMask());
          gl_FragColor = vec4(color, 0.);`);
    };
    return mat;
  }

  /** The picture in one piece. Like the cells it writes its exact colors, and brings alpha to 0 for Post. */
  private sheetMaterial(): THREE.Material {
    const mat = new THREE.MeshLambertMaterial({
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vPic;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPic = uv;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uPicture; uniform float uJoin, uShine; uniform vec2 uFrom; varying vec2 vPic;')
        .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
        .replace('#include <opaque_fragment>', `
          float there = smoothstep(-.4, 0., uJoin * 1.85 - .4 - distance(vPic, uFrom));
          float band = smoothstep(.15, 0., abs((vPic.x + 1. - vPic.y) * .5 - uShine));
          vec3 color = texture2D(uPicture, vPic).rgb * mix(vec3(.62, .59, .6), vec3(1.), getShadowMask());
          color += (color * .5 + .3) * (1.6 * there * (1. - there) + .45 * band);
          gl_FragColor = vec4(color, there);`);
    };
    return mat;
  }
}
