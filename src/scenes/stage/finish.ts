import * as THREE from 'three';
import { BOARD_TOP, type Board } from './board';
import { findPieces, PICTURE_PX, type Piece } from './picture';

/** Up to this many pieces are placed one by one (clouds); more are sprinkled (sesame, stars). */
const FEW = 12;
/** Once this share is left, the rest falls by itself: nobody should have to hunt for the last seed. */
const REST = 0.12;
const REST_MS = 700;
/** The picture is a texture that has to be sent to the GPU again after a change, so changes are bundled. */
const FLUSH_MS = 60;

interface Falling {
  piece: Piece;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  ms: number;
  spin: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * The finishing touch: what the player adds by hand when all cells are painted. Every separate shape
 * of the level's transparent layer is a piece that falls from the finger onto its own spot and then
 * becomes part of the picture. It lives on the postcard and moves with it.
 */
export class FinishingTouch {
  readonly mesh: THREE.InstancedMesh;
  readonly few: boolean;
  private waiting: Piece[];
  private falling: Falling[] = [];
  private landed: Piece[] = [];
  private readonly total: number;
  private readonly rgba: Uint32Array;
  private scratch = document.createElement('canvas');
  private rects: THREE.InstancedBufferAttribute;
  private texture: THREE.CanvasTexture;
  private sinceFlush = 0;
  private sinceDrop = 0;
  private byItself = false;
  /** Pause between pieces that fall by themselves (ms). */
  private pace = 22;
  private o = new THREE.Object3D();

  constructor(
    layer: HTMLCanvasElement,
    private board: Board,
    /** A piece has arrived at this spot (table coordinates, like everything here). */
    private onLand: (at: THREE.Vector3) => void,
  ) {
    const data = layer.getContext('2d')!.getImageData(0, 0, PICTURE_PX, PICTURE_PX).data;
    this.rgba = new Uint32Array(data.buffer);
    this.waiting = findPieces(data, PICTURE_PX, PICTURE_PX);
    this.total = this.waiting.length;
    this.few = this.total <= FEW;

    this.texture = new THREE.CanvasTexture(layer);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.rects = new THREE.InstancedBufferAttribute(new Float32Array(this.total * 4), 4);
    geo.setAttribute('aRect', this.rects);
    // Every instance shows its own part of the layer, in the picture and in the shadow.
    const ownPart = (s: { vertexShader: string }) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aRect;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aRect.xy + uv * aRect.zw;');
    };
    // Leaves the alpha below untouched, so pieces over the board skip tone mapping like the tiles do.
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    const shadow = new THREE.MeshDepthMaterial({ map: this.texture, alphaTest: 0.5 });
    mat.onBeforeCompile = shadow.onBeforeCompile = ownPart;
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this.total));
    this.mesh.customDepthMaterial = shadow;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 1; // over the postcard, which is see-through while it comes together
    board.add(this.mesh);
  }

  /** 0..1 share of the pieces in place. */
  get progress(): number {
    return this.total ? 1 - (this.waiting.length + this.falling.length + this.landed.length) / this.total : 1;
  }

  /** Spot of a piece that is still missing, to point the player at. */
  get nextSpot(): THREE.Vector3 | null {
    return this.waiting.length ? this.spot(this.waiting[0]) : null;
  }

  /** The finger is on the board at (x, z), in table coordinates. Called on every tap and then every frame while it stays down. */
  touch(x: number, z: number, tap: boolean): void {
    const [u, v] = this.board.toPicture(x, z).map((c) => c * PICTURE_PX);
    const reach = (this.few ? 0.03 : 0.1) * PICTURE_PX;
    const away = (p: Piece) => Math.hypot(Math.max(p.x - u, 0, u - p.x - p.w), Math.max(p.y - v, 0, v - p.y - p.h));
    let hit = this.waiting.filter((p) => away(p) <= reach);
    if (!this.few) hit = hit.sort(() => Math.random() - 0.5).slice(0, 2); // trickles out of the hand
    // A tap is never wasted: next to nothing, it brings what is closest.
    if (!hit.length && tap) hit = [...this.waiting].sort((a, b) => away(a) - away(b)).slice(0, this.few ? 1 : 3);
    for (const p of hit) this.drop(p, new THREE.Vector3(x + rand(-0.25, 0.25), 0, z + rand(-0.25, 0.25)));
    if (this.waiting.length <= this.total * REST) this.complete();
  }

  /** Let everything that is left fall by itself, within about REST_MS. */
  complete(): void {
    if (this.byItself) return;
    this.byItself = true;
    this.sinceDrop = 0;
    this.pace = REST_MS / Math.max(1, this.waiting.length);
  }

  update(dt: number): void {
    this.sinceDrop += dt;
    while (this.byItself && this.waiting.length && this.sinceDrop > this.pace) {
      this.sinceDrop -= this.pace;
      const p = this.waiting[Math.floor(Math.random() * this.waiting.length)];
      this.drop(p, this.spot(p));
    }

    this.falling = this.falling.filter((f) => {
      f.t = Math.min(1, f.t + dt / f.ms);
      if (f.t < 1) return true;
      this.landed.push(f.piece);
      this.onLand(f.to);
      return false;
    });
    this.sinceFlush += dt;
    if (this.landed.length && this.sinceFlush > FLUSH_MS) {
      this.sinceFlush = 0;
      this.board.drawOnPicture((ctx) => this.landed.forEach((p) => this.stamp(ctx, p)));
      this.landed = [];
    }
    this.draw();
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.customDepthMaterial?.dispose();
  }

  // ---------------------------------------------------------------- internals

  private spot(p: Piece): THREE.Vector3 {
    const { x, z } = this.board.fromPicture((p.x + p.w / 2) / PICTURE_PX, (p.y + p.h / 2) / PICTURE_PX);
    return new THREE.Vector3(x, BOARD_TOP + 0.012, z);
  }

  private drop(piece: Piece, hand: THREE.Vector3): void {
    this.waiting.splice(this.waiting.indexOf(piece), 1);
    const to = this.spot(piece);
    const from = this.few ? to.clone().setY(BOARD_TOP + 2) : hand.clone().setY(BOARD_TOP + rand(0.9, 1.4));
    this.falling.push({ piece, from, to, t: 0, ms: this.few ? 480 : rand(260, 430), spin: this.few ? rand(-0.25, 0.25) : rand(-4, 4) });
  }

  /** Paint one piece, and nothing of its neighbors, into the picture. */
  private stamp(ctx: CanvasRenderingContext2D, p: Piece): void {
    const own = new ImageData(p.w, p.h);
    const out = new Uint32Array(own.data.buffer);
    for (const i of p.pixels) out[(Math.floor(i / PICTURE_PX) - p.y) * p.w + (i % PICTURE_PX) - p.x] = this.rgba[i];
    this.scratch.width = p.w; // also clears it
    this.scratch.height = p.h;
    this.scratch.getContext('2d')!.putImageData(own, 0, 0);
    ctx.drawImage(this.scratch, p.x, p.y);
  }

  private draw(): void {
    let k = 0;
    const put = (p: Piece, at: THREE.Vector3, turn: number, scale: number) => {
      this.o.position.copy(at);
      this.o.rotation.set(0, turn, 0);
      this.o.scale.set((p.w / PICTURE_PX) * this.board.width * scale, 1, (p.h / PICTURE_PX) * this.board.depth * scale);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(k, this.o.matrix);
      this.rects.setXYZW(k, p.x / PICTURE_PX, 1 - (p.y + p.h) / PICTURE_PX, p.w / PICTURE_PX, p.h / PICTURE_PX);
      k++;
    };
    const at = new THREE.Vector3();
    for (const p of this.landed) put(p, this.spot(p), 0, 1);
    for (const f of this.falling) {
      at.lerpVectors(f.from, f.to, f.t);
      at.y = f.from.y + (f.to.y - f.from.y) * f.t * f.t; // gravity
      put(f.piece, at, f.spin * (1 - f.t), 1 + 0.3 * (1 - f.t));
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = this.rects.needsUpdate = true;
  }
}
