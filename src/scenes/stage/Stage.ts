import * as THREE from 'three';
import type { GameState, LevelData } from '../../core';
import { GAME_H, GAME_W, type Layout } from '../view/layout';
import { Backdrop, HORIZON_Y } from './backdrop';
import { Belt } from './belt';
import { Board } from './board';
import { Buckets, type BucketPose } from './buckets';
import { CAMERA_DIST, CAMERA_Y, FOV, TILT, UNIT, windowInLogicalPx, worldX, worldZ } from './coords';
import { FinishingTouch } from './finish';
import { moodFor, type Mood } from './mood';
import { Particles } from './particles';
import { loadSquare } from './picture';
import { Post } from './post';
import { QUALITY, type Quality, type Tier } from './quality';
import { disposeTree } from './shapes';
import { SCREEN, Table } from './table';

/**
 * One soft light from the upper left, plus even fill. Together they add up to 1 on anything that faces up, so
 * the colors in THEME are the colors on screen. The same in every chapter.
 */
const KEY_DIR = new THREE.Vector3(-0.58, 1, -0.3).normalize();

/** Everything on the table for one level. */
export interface LevelView {
  board: Board;
  belt: Belt;
  table: Table;
  buckets: Buckets;
  particles: Particles;
  /** There once its layer has loaded, if the level has one. */
  finish?: FinishingTouch;
}

/**
 * The 3D world behind the UI: one full-window WebGL canvas that outlives scenes. GameScene drives
 * a level on the table; MapScene shows just the landscape.
 */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private post: Post;
  private q: Quality;
  private backdrop = new Backdrop();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, GAME_W / GAME_H, 8, 60);
  private key = new THREE.DirectionalLight(0xfffaf3, 2.35);
  private mood!: Mood;
  private level?: LevelView & { root: THREE.Group };
  private time = 0;
  private view = { x: 0, y: 0, w: GAME_W, h: GAME_H };
  private shakeT = 0;
  private flash = 0;
  /** 0..1 darkening behind dialogs. */
  dim = 0;

  constructor(
    private ui: HTMLElement,
    public tier: Tier,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'stage';
    ui.before(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping; // done in Post
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // idem
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    this.q = QUALITY[tier];
    this.post = new Post(this.renderer, this.q);
    this.key.castShadow = true;
    this.key.shadow.camera.left = -6;
    this.key.shadow.camera.right = 6;
    this.key.shadow.camera.top = 8.5;
    this.key.shadow.camera.bottom = -8.5;
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 40;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    this.key.shadow.intensity = 0.72;
    this.key.position.copy(KEY_DIR).multiplyScalar(20);
    this.scene.add(this.key, this.key.target, new THREE.HemisphereLight(0xffffff, 0x9aa3b2, 1.15));
    this.applyQuality();
    this.setChapter(0);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setTier(tier: Tier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.q = QUALITY[tier];
    this.post.dispose();
    this.post = new Post(this.renderer, this.q);
    this.applyQuality();
    this.resize();
  }

  setChapter(chapter: number, album = false): void {
    const mood = moodFor(chapter, album);
    if (mood === this.mood) return;
    this.mood = mood;
    this.backdrop.setMood(mood);
  }

  loadLevel(state: GameState, layout: Layout, palette: number[], level: Pick<LevelData, 'image' | 'finish'>): LevelView {
    this.clearLevel();
    const root = new THREE.Group();
    const v: LevelView & { root: THREE.Group } = {
      root,
      table: new Table(state, layout),
      belt: new Belt(layout),
      board: new Board(layout, state.target, palette, level.image),
      buckets: new Buckets(),
      particles: new Particles(layout.cell / UNIT),
    };
    root.add(v.table.group, v.belt.group, v.board.group, v.buckets.group, v.particles.group);
    this.scene.add(root);
    this.level = v;
    this.dim = this.flash = this.shakeT = 0; // captions are placed with this camera
    if (level.image && level.finish) void this.loadFinish(v, level.finish.image);
    return v;
  }

  clearLevel(): void {
    if (this.level) {
      this.level.board.dispose();
      this.level.finish?.dispose();
      disposeTree(this.level.root);
    }
    this.level = undefined;
  }

  /** The tray got longer: build the table anew around it. */
  refitTable(state: GameState, layout: Layout): void {
    const v = this.level;
    if (!v) return;
    v.root.remove(v.table.group);
    disposeTree(v.table.group);
    v.table = new Table(state, layout);
    v.root.add(v.table.group);
  }

  drawBuckets(poses: Iterable<BucketPose>): void {
    this.level?.buckets.draw(poses);
  }

  /** 0..1 how hard. A light one is also over sooner. */
  shake(amount = 1): void {
    this.shakeT = amount;
  }

  /** Win: a soft flash of light. */
  celebrate(): void {
    this.flash = 0.22;
  }

  /** World point → logical UI px. */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: this.view.x + (v.x * 0.5 + 0.5) * this.view.w, y: this.view.y + (0.5 - v.y * 0.5) * this.view.h };
  }

  /** Logical UI px → the spot on the board or the finished card under it (table coordinates). */
  boardPoint(lx: number, ly: number): { x: number; z: number } | null {
    const ndc = new THREE.Vector2(((lx - this.view.x) / this.view.w) * 2 - 1, 1 - ((ly - this.view.y) / this.view.h) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return this.level?.board.hit(ray.ray) ?? null;
  }

  resize(): void {
    const ui = (this.ui.querySelector('canvas') ?? this.ui).getBoundingClientRect();
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!w || !h || !ui.width) return;
    this.view = windowInLogicalPx(ui, w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.maxPixelRatio));
    this.renderer.setSize(w, h, true);
    SCREEN.uView.value.set(this.view.x, this.view.y, this.view.w, this.view.h);
    SCREEN.uRes.value.set(this.canvas.width, this.canvas.height);
    this.post.setSize(this.canvas.width, this.canvas.height, w, h, ui);
    this.aim();
  }

  /** Moves everything on, the camera included. Call it before `project` places anything, or that is one frame behind. */
  update(dt: number): void {
    this.time += dt;
    this.shakeT = Math.max(0, this.shakeT - dt / 420);
    this.flash *= Math.exp(-dt / 260);
    this.level?.board.update(dt, this.time);
    this.level?.particles.update(dt);
    this.level?.finish?.update(dt);
    this.aim();
  }

  render(): void {
    const r = this.renderer;
    r.setRenderTarget(this.post.scene);
    r.clear();
    r.render(this.backdrop.scene, this.backdrop.camera);
    r.clearDepth();
    if (this.level) r.render(this.scene, this.camera);
    this.post.render(this.camera, { dim: this.dim, flash: this.flash });
    r.setRenderTarget(null);
  }

  // ---------------------------------------------------------------- internals

  private async loadFinish(v: LevelView & { root: THREE.Group }, path: string): Promise<void> {
    const layer = await loadSquare(path).catch(() => console.warn(`Finishing touch public/${path} could not be loaded; skipping it`));
    if (!layer || this.level !== v) return;
    v.finish = new FinishingTouch(layer, v.board, (at) => {
      if (!v.finish?.few) return;
      v.board.thump(0.05);
      v.particles.sparkle(v.board.toWorld(at.x, at.z), 0xffffff, 10, 1.6);
    });
  }

  private aim(): void {
    const target = new THREE.Vector3(worldX(GAME_W / 2), 0, worldZ(CAMERA_Y));
    const jitter = this.shakeT > 0 ? Math.sin(this.shakeT * 46) * 0.07 * this.shakeT : 0;
    this.camera.position.set(target.x + jitter, target.y + CAMERA_DIST * Math.cos(TILT), target.z + CAMERA_DIST * Math.sin(TILT));
    this.camera.lookAt(target.x + jitter, target.y, target.z);
    this.camera.setViewOffset(GAME_W, GAME_H, this.view.x, this.view.y, this.view.w, this.view.h);
    this.camera.updateMatrixWorld();
    if (this.level) this.backdrop.aim(this.view, HORIZON_Y, 1);
    else this.backdrop.aim(this.view, 640, 0); // the cards would hide most of the landmark
  }

  private applyQuality(): void {
    this.key.shadow.mapSize.set(this.q.shadowSize, this.q.shadowSize);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
  }
}
