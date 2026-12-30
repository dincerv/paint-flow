import Phaser from 'phaser';
import * as THREE from 'three';
import {
  applyAction,
  canLaunch,
  chooseAction,
  createGame,
  exposedCells,
  forecast,
  landings,
  nextFireIn,
  paintedShare,
  rescue,
  RESCUE_SLOTS,
  step,
  type Action,
  type Forecast,
  type GameEvent,
  type GameState,
  type LevelData,
} from '../core';
import { app } from '../game/app';
import { CHAPTERS, LEVELS, chapterOf, placeName } from '../levels';
import type { EventInfo, GameEventName } from '../utils/analytics';
import { BOARD_TOP, JOIN_MS } from './stage/board';
import { BELT_TOP } from './stage/belt';
import { BUCKET_H } from './stage/buckets';
import { worldX, worldZ } from './stage/coords';
import type { FinishingTouch } from './stage/finish';
import type { LevelView } from './stage/Stage';
import { WELL_FLOOR } from './stage/table';
import { BucketView, fadeUnder } from './view/BucketView';
import { GAME_H, GAME_W, Layout, QUEUE_ROW, QUEUE_VISIBLE, QUEUE_Y, RENDER_SCALE, STATUS_Y, TRAY_Y, type Pt } from './view/layout';
import { citySeal, stamp } from './view/stamps';
import { DEPTH, luminance, paints, THEME } from './view/theme';
import { badge, Bubble, button, fingerHint, iconButton, panel, pictureTexture, postcardThumb, Tag, text, touchUpPrompt } from './view/ui';
import { winSheet } from './view/winSheet';
import type { MapSceneData } from './MapScene';

/** Seconds for a bucket to travel one full loop. Constant across board sizes, so pixel speed is too. */
const LOOP_SECONDS = 6.5;
/** Where nobody on the belt has anything to paint, it runs this much faster. */
const IDLE_SPEED = 3.2;
/** The home stretch: once only this share of the tiles is left, the belt runs a little faster. */
const FINALE_SHARE = 0.15;
const FINALE_SPEED = 1.22;
/** The very last tiles come off with more light and a fuller sound. */
const LAST_TILES = 6;
const TAP_RADIUS = 52;
/** A finger resting on a bucket this long asks what it would do instead of sending it. */
const HOLD_MS = 260;
/** The finishing touch is a quick gesture: what is missing this long after the first touch falls by itself. */
const TOUCH_UP_MS = 2000;
/** ... and if nobody touches the picture at all, it finishes itself after this. */
const TOUCH_UP_IDLE_MS = 2800;
/** After the last tile has gone, until the mosaic turns into one postcard. */
const JOIN_AFTER_MS = 260;
/** The light passes over the card, then the postmark comes down. */
const STAMP_AFTER_MS = 480;
const STAMP_FALL_MS = 150;
/** Middle of the postmark on the picture, and of the city's seal (0..1 from its top left corner). */
const STAMP_AT = { u: 0.85, v: 0.87 };
const CITY_SEAL_AT = { u: 0.15, v: 0.87 };
/** After a rescue the belt stands still for a moment, so the player can look before it moves on. */
const RESCUE_PAUSE_MS = 1200;

export interface GameSceneData {
  levelIndex?: number;
  autoplay?: boolean;
}

type FireEvent = Extract<GameEvent, { type: 'fire' }>;

/**
 * Gameplay. The core simulation is the source of truth; this scene runs it on a
 * fixed timestep and, every frame, moves the buckets towards where the state says
 * they are (interpolating belt positions between ticks). Events only drive effects.
 * The table is drawn in 3D by the Stage underneath; this Phaser scene draws the UI on top.
 */
export class GameScene extends Phaser.Scene {
  private levelIndex = 0;
  private level!: LevelData;
  private state!: GameState;
  private layout!: Layout;
  private palette: number[] = [];
  private world!: LevelView;
  private views = new Map<number, BucketView>();
  /** Empty buckets on their way out, and where they are on the belt. */
  private popping: { v: BucketView; pos: number }[] = [];
  /** Buckets that are done but still wait for their last tile, and where they are on the belt meanwhile. */
  private finishing = new Map<number, number>();
  private acc = 0;
  private tickMs = 100;
  private autoplay = false;
  private beltFlashUntil = 0;
  private hintsDirty = true;
  /** 1 = normal belt speed, up to IDLE_SPEED. */
  private speed = 1;
  private bubble!: Bubble;
  /** The bucket whose round is being previewed. */
  private preview: { id: number; action: Action } | null = null;
  private previewAt = 0;
  /** A bucket is being pressed. Letting go sends it, unless a finger rested on it for the preview. */
  private hold: { id: number; action: Action; since: number; touch: boolean } | null = null;
  private restDots: Phaser.GameObjects.Graphics[] = [];
  private restShown: number[] = [];
  private placed = 0;
  private moreLabels: Phaser.GameObjects.Text[] = [];
  private trayLabel!: Phaser.GameObjects.Text;
  private beltLabel!: Phaser.GameObjects.Text;
  private trayTag!: Tag;
  /** How the tray stands, and what its badge says: the same, except while a preview shows what would be. */
  private trayMood: TrayMood = 'calm';
  private trayShown: TrayMood = 'calm';
  private autoBadge!: Phaser.GameObjects.Text;
  /** What the info line says while no bucket is previewed. */
  private tip = '';
  /** On screen while the player adds the finishing touch by hand. */
  private touchUp?: { prompt: Phaser.GameObjects.Container; bar: Phaser.GameObjects.Rectangle; finger?: Phaser.GameObjects.Container; endsAt: number; touched: boolean };
  private fingerDown = false;
  /** Stamps on the finished card. They stay on their spot when it moves. */
  private marks: { image: Phaser.GameObjects.Image; u: number; v: number }[] = [];
  /** 0..1 how far the belt has turned to its home stretch look. */
  private warmth = 0;
  /** The postcard was collected just now, not on an earlier visit. */
  private isNew = false;
  /** The belt stands still until then (scene time). */
  private resumeAt = 0;

  constructor() {
    super('Game');
  }

  init(data: GameSceneData): void {
    this.levelIndex = Phaser.Math.Wrap(data.levelIndex ?? 0, 0, LEVELS.length);
    this.autoplay = data.autoplay ?? false;
    // Phaser reuses the scene instance on restart, so per-run state is reset here.
    this.views = new Map();
    this.popping = [];
    this.finishing.clear();
    this.acc = 0;
    this.beltFlashUntil = 0;
    this.hintsDirty = true;
    this.speed = 1;
    this.preview = this.hold = null;
    this.restDots = [];
    this.restShown = [];
    this.placed = 0;
    this.moreLabels = [];
    this.marks = [];
    this.warmth = 0;
    this.touchUp = undefined;
    this.fingerDown = false;
    this.resumeAt = 0;
    this.trayMood = this.trayShown = 'calm';
  }

  create(): void {
    this.cameras.main.setZoom(RENDER_SCALE).centerOn(GAME_W / 2, GAME_H / 2);

    this.level = LEVELS[this.levelIndex];
    this.state = createGame(this.level);
    this.layout = new Layout(this.level.size);
    this.palette = paints(this.level.palette);
    this.tickMs = (LOOP_SECONDS * 1000) / this.layout.loop;

    app.stage.setChapter(chapterOf(this.levelIndex));
    this.world = app.stage.loadLevel(this.state, this.layout, this.palette, this.level);
    app.stage.resize();
    void pictureTexture(this, this.level); // ready by the time the win card needs it
    this.drawHud();
    this.drawTrayAndQueue();
    this.bubble = new Bubble(this);
    this.tip = this.levelIndex === 0 ? 'Tap a bucket · hold it to see what it peels' : '';
    this.rest();
    for (const [ci, col] of this.state.queue.entries()) {
      for (const [ri, b] of col.entries()) {
        const at = this.layout.queuePos(ci, ri, this.state.queue.length);
        const view = new BucketView(this, b, this.palette[b.color], at.x, at.y, ri < QUEUE_VISIBLE, (from, to) => this.layout.route(from, to, this.state.tray.length));
        this.views.set(b.id, view);
      }
    }

    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length > 0) return;
      if (this.touchUp) return this.addByHand(p, true);
      const b = this.bucketAt(p);
      if (!b) return;
      if (this.hold) this.release(false); // a second finger
      this.hold = { ...b, since: this.time.now, touch: p.wasTouch };
      this.views.get(b.id)!.pressed = true;
    });
    this.input.on('pointerup', () => this.release(true));
    this.input.on('pointerupoutside', () => this.release(false));
    this.input.on('gameout', () => this.release(false));
    this.game.events.on(Phaser.Core.Events.HIDDEN, this.onHidden, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off(Phaser.Core.Events.HIDDEN, this.onHidden, this));
    const kb = this.input.keyboard;
    kb?.on('keydown-A', () => this.toggleAutoplay());
    kb?.on('keydown-R', () => this.goto(this.levelIndex));
    kb?.on('keydown-N', () => this.goto(this.levelIndex + 1));
    kb?.on('keydown-P', () => this.goto(this.levelIndex - 1));
    kb?.on('keydown-M', () => this.toMap());

    this.track('level_start');
    if (import.meta.env.DEV) (window as unknown as { paintFlow: GameScene }).paintFlow = this;
  }

  /** Dev/debug access to the simulation state. */
  getState(): GameState {
    return this.state;
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 100);
    const running = () => this.state.status === 'playing' && this.time.now >= this.resumeAt;
    if (running()) {
      this.speed += (this.wantedSpeed() - this.speed) * (1 - Math.exp(-dt / 80));
      this.acc += dt * this.speed;
      while (this.acc >= this.tickMs && this.state.status === 'playing') {
        this.acc -= this.tickMs;
        if (this.autoplay) {
          const a = chooseAction(this.state);
          if (a) this.tap(a);
        }
        for (const [id, pos] of this.finishing) this.finishing.set(id, pos + 1);
        for (const p of this.popping) p.pos++;
        this.handle(step(this.state));
      }
    }
    this.warmth += ((this.homeStretch() ? 1 : 0) - this.warmth) * (1 - Math.exp(-dt / 400));
    this.world.belt.warm(this.warmth);
    this.world.belt.update(running() ? (dt * this.speed) / this.tickMs / this.layout.loop : 0);
    this.sync(dt);
    this.updatePreview();
    if (this.touchUp) this.updateTouchUp();
    for (const { image, u, v } of this.marks) {
      const { x, y } = this.onCard(u, v);
      image.setPosition(x, y);
    }
    this.world.table.update(this.state, this.time.now, this.time.now < this.beltFlashUntil, TRAY_MOODS[this.trayShown].alarm);
    app.stage.render();
  }

  // ---------------------------------------------------------------- state → view

  private sync(dt: number): void {
    const s = this.state;
    const alpha = this.acc / this.tickMs;
    const pulse = canLaunch(s) ? 1 + 0.04 * Math.sin(this.time.now / 170) : 1;
    const view = (id: number) => this.views.get(id);

    s.queue.forEach((col, ci) => {
      col.forEach((b, ri) => {
        const front = ri === 0;
        view(b.id)?.follow(
          'queue',
          this.layout.queuePos(ci, ri, s.queue.length),
          dt,
          WELL_FLOOR,
          ri < QUEUE_VISIBLE ? (front ? 1.1 * pulse : 0.9) : 0,
        );
      });
      this.showRest(ci, col.slice(QUEUE_VISIBLE).map((b) => b.color));
    });
    s.launching.forEach((b, i) => view(b.id)?.follow('waiting', this.layout.waitPos(i), dt, 0, 0.8));
    for (const { bucket, pos } of s.belt) view(bucket.id)?.follow('belt', this.layout.beltPoint(pos + alpha), dt, BELT_TOP);
    s.tray.forEach((b, i) => {
      // A little smaller and towards the player, so handles stay clear of the BELT row.
      const { x, y } = this.layout.trayPos(i, s.tray.length);
      if (b) view(b.id)?.follow('tray', { x, y: y + 6 }, dt, WELL_FLOOR, 0.9);
    });
    // They ride on with the others: standing still, the next bucket would run into them.
    for (const [id, pos] of this.finishing) view(id)?.follow('belt', this.layout.beltPoint(pos + alpha), dt, BELT_TOP);
    if (s.overflow) view(s.overflow.id)?.follow('overflow', { x: GAME_W / 2, y: TRAY_Y - 72 }, dt, 0.5, 1.15);

    this.popping = this.popping.filter(({ v, pos }) => v.updateDying(dt, this.layout.beltPoint(pos + alpha)) || (v.destroy(), false));
    app.stage.update(dt); // tiles arrive and the camera moves first, then the numbers are put on their buckets
    const project = (x: number, y: number, z: number) => app.stage.project(x, y, z);
    const outlines = [...this.views.values()].filter((v) => v.pose.scale > 0.02).map((v) => v.outline(project));
    for (const v of this.views.values()) v.placeLabel(project, outlines);
    if (s.status !== 'won') for (const c of [this.trayLabel, this.beltLabel]) fadeUnder(c, outlines);
    app.stage.drawBuckets([...this.views.values(), ...this.popping.map((p) => p.v)].map((v) => v.pose));
  }

  private handle(events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          this.fire(e);
          this.hintsDirty = true;
          break;
        case 'tray':
          app.feedback.tray();
          if (this.state.tray.filter((b) => !b).length <= 1) app.feedback.warn();
          this.hintsDirty = true;
          break;
        case 'pop':
          this.finish(e.bucketId, e.pos);
          break;
        case 'win':
          this.onWin();
          break;
        case 'lose':
          this.onLose(e.bucketId);
          break;
        default:
          break; // launch / enter: movement is derived from state in sync()
      }
    }
  }

  private fire(e: FireEvent): void {
    const v = this.views.get(e.bucketId);
    if (!v) return;
    const { board, particles } = this.world;
    const { x, z } = board.cellWorld(e.cell);
    const tile = new THREE.Vector3(x, BOARD_TOP, z);
    v.incoming++;
    v.reach(x - v.pose.x, z - v.pose.z);
    const last = this.state.remaining < LAST_TILES;
    board.peel(e.cell, last);
    app.feedback.peel(last);
    particles.splash(tile, v.color, last ? 7 : 2, Math.max(0.018, this.layout.cell / 1800), last ? 1.6 : 1);
    if (last) particles.sparkle(tile, 0xffffff, 9, 1.9);
    const mouth = () => new THREE.Vector3(v.pose.x, v.pose.y + BUCKET_H * 0.85 * v.pose.scale, v.pose.z);
    particles.peel(tile, mouth, v.color, () => {
      v.swallow();
      if (this.finishing.has(e.bucketId) && v.incoming === 0) this.pop(e.bucketId, this.finishing.get(e.bucketId)!);
    });
  }

  /** Its job is done: it is off the belt, but waits for its last tile. */
  private finish(id: number, pos: number): void {
    if (this.views.get(id)?.incoming) this.finishing.set(id, pos);
    else this.pop(id, pos);
  }

  private pop(id: number, pos: number): void {
    this.finishing.delete(id);
    const v = this.views.get(id);
    if (!v) return;
    this.views.delete(id);
    const at = new THREE.Vector3(v.pose.x, BELT_TOP + BUCKET_H, v.pose.z);
    this.world.particles.splash(at, v.color, 14, 0.07, 1.9);
    this.world.particles.sparkle(at, v.color, 12, 2.4);
    app.feedback.pop();
    v.pop();
    this.popping.push({ v, pos });
  }

  // ---------------------------------------------------------------- input

  /** The bucket that can be sent (front of a column, or in the tray) nearest to the pointer. */
  private bucketAt(p: Phaser.Input.Pointer): { id: number; action: Action } | null {
    const s = this.state;
    if (s.status !== 'playing' || this.autoplay) return null;
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    let best: { id: number; action: Action } | null = null;
    let reach = TAP_RADIUS;
    const consider = (id: number | undefined, action: Action, home?: Pt) => {
      const v = id === undefined ? undefined : this.views.get(id);
      if (!v) return;
      const spots = [app.stage.project(v.pose.x, v.pose.y + BUCKET_H / 2, v.pose.z)];
      // Quick taps in one lane: the next bucket is still moving up, but its place at the front already counts.
      if (home) spots.push(app.stage.project(worldX(home.x), WELL_FLOOR + BUCKET_H / 2, worldZ(home.y)));
      const d = Math.min(...spots.map((at) => Phaser.Math.Distance.Between(at.x, at.y, w.x, w.y)));
      if (d < reach) [best, reach] = [{ id: id!, action }, d];
    };
    s.queue.forEach((col, i) => consider(col[0]?.id, { kind: 'queue', col: i }, this.layout.queuePos(i, 0, s.queue.length)));
    s.tray.forEach((b, slot) => consider(b?.id, { kind: 'tray', slot }));
    return best;
  }

  private release(send: boolean): void {
    this.fingerDown = false;
    const { hold } = this;
    this.hold = null;
    if (hold) {
      const v = this.views.get(hold.id);
      if (v) v.pressed = false;
    }
    if (send && hold && !(hold.touch && this.preview)) this.tap(hold.action, hold.id);
    this.setPreview(null);
  }

  private onHidden(): void {
    this.release(false);
  }

  private tap(action: Action, id?: number): void {
    const res = applyAction(this.state, action);
    if (!res.ok) {
      if (res.reason === 'belt-full') {
        if (id !== undefined) this.views.get(id)?.nudge();
        app.feedback.no();
        this.beltFlashUntil = this.time.now + 450;
      }
      return;
    }
    this.tip = '';
    if (!this.preview) this.bubble.hide();
    this.hintsDirty = true;
    app.feedback.launch();
    this.handle(res.events);
  }

  // ---------------------------------------------------------------- what would this bucket do?

  private rest(): void {
    if (this.tip) this.bubble.say(this.tip, false);
    else this.bubble.hide();
  }

  private setPreview(b: { id: number; action: Action } | null): void {
    if (b?.id === this.preview?.id) return;
    this.preview = b;
    this.hintsDirty = true;
    if (!b) this.rest();
  }

  /** Mouse: whatever is under the pointer. Finger: the bucket it has been resting on. */
  private updatePreview(): void {
    const p = this.input.activePointer;
    if (this.state.status !== 'playing' || this.autoplay) this.setPreview(null);
    else if (!p.wasTouch) this.setPreview(this.input.isOver ? this.bucketAt(p) : null);
    else if (this.hold && this.time.now - this.hold.since > HOLD_MS) this.setPreview(this.bucketAt(p));

    // Buckets on the belt keep painting, so the outlook changes even while the pointer rests.
    if (!this.hintsDirty && !(this.preview && this.time.now > this.previewAt)) return;
    this.hintsDirty = false;
    this.previewAt = this.time.now + 160;
    const { preview, state } = this;
    const f = preview && forecast(state, preview.action);
    this.world.board.setHints(exposedCells(state), f ? new Set(f.cells) : null);
    const back = landings(state);
    this.world.table.reserve(f ? f.landings : back, this.palette);
    this.setTrayMood(trayMood(state, back.length), trayMood(state, (f?.landings ?? back).length));
    if (preview) this.bubble.say(f ? outlook(f) : 'Belt is full', f?.end === 'no-room');
  }

  /** The belt hurries past places where nothing gets painted, and a little on the home stretch; never while the tray is full. */
  private wantedSpeed(): number {
    const s = this.state;
    if (!s.tray.includes(null)) return 1;
    const cruise = this.homeStretch() ? FINALE_SPEED : 1;
    if (s.belt.length === 0) return cruise;
    const ahead = Math.ceil(s.size / 5);
    return nextFireIn(s, ahead) > ahead ? IDLE_SPEED : cruise;
  }

  private homeStretch(): boolean {
    return paintedShare(this.state) >= 1 - FINALE_SHARE;
  }

  private setTrayMood(mood: TrayMood, shown: TrayMood): void {
    if (TRAY_MOODS[mood].alarm > TRAY_MOODS[this.trayMood].alarm) app.feedback.warn(); // never for a mere preview
    this.trayMood = mood;
    if (shown === this.trayShown) return;
    this.trayShown = shown;
    this.trayTag.set(TRAY_MOODS[shown].tag, TRAY_MOODS[shown].color);
  }

  private toggleAutoplay(): void {
    this.autoplay = !this.autoplay;
    this.autoBadge.setVisible(this.autoplay);
  }

  private goto(index: number): void {
    this.scene.restart({ levelIndex: index, autoplay: this.autoplay } satisfies GameSceneData);
  }

  /** Also what the back button of an Android phone does. */
  toMap(): void {
    this.track('album_open');
    this.scene.start('Map', { chapter: chapterOf(this.levelIndex) } satisfies MapSceneData);
  }

  /** The autoplayer is no player. */
  private track(event: GameEventName, info?: EventInfo): void {
    if (!this.autoplay) app.analytics.track(event, { level: this.levelIndex + 1, ...info });
  }

  // ---------------------------------------------------------------- win / lose

  /** The mosaic melts into one postcard, the player adds the finishing touch, the postmark comes down, on to the next. */
  private onWin(): void {
    this.isNew = !app.progress.isCompleted(this.levelIndex);
    void app.progress.complete(this.levelIndex);
    this.track('level_complete');
    this.time.delayedCall(JOIN_AFTER_MS, () => {
      this.world.board.join();
      this.tweens.add({ targets: [this.trayLabel, this.beltLabel], alpha: 0, duration: 250 });
      app.feedback.join();
    });
    this.time.delayedCall(JOIN_AFTER_MS + JOIN_MS, () => {
      if (this.world.finish) this.startTouchUp(this.world.finish);
      else this.celebrate();
    });
  }

  private celebrate(): void {
    this.world.board.shine();
    app.stage.celebrate();
    app.feedback.win();
    this.world.particles.confetti([...this.palette, THEME.accent, 0xffffff]);
    this.time.delayedCall(STAMP_AFTER_MS, () => {
      const { location, hard } = this.level;
      const day = app.progress.day(this.levelIndex);
      this.putDown(stamp(this, 0, 0, 176, { location, hard, day }), STAMP_AT, -11, () => this.showNext());
    });
  }

  /** Slams a stamp down on the finished card. */
  private putDown(image: Phaser.GameObjects.Image, at: { u: number; v: number }, angle: number, then: () => void): void {
    const { scale } = image;
    image.setDepth(DEPTH.hud).setAngle(angle).setAlpha(0);
    this.marks.push({ image, ...at });
    this.tweens.add({
      targets: image,
      scale: { from: scale * 2.5, to: scale },
      angle: { from: angle + 16, to: angle },
      alpha: { from: 0.75, to: 1 },
      duration: STAMP_FALL_MS,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        app.feedback.stamp();
        app.stage.shake(0.55);
        this.world.board.thump(0.16);
        const { x, z } = this.world.board.fromPicture(at.u, at.v);
        this.world.particles.sparkle(this.world.board.toWorld(x, z), 0xfff1d6, 22, 2.6);
        this.tweens.add({ targets: image, scale: scale * 0.93, duration: 50, yoyo: true });
        then();
      },
    });
  }

  private showNext(): void {
    winSheet(this, this.levelIndex, this.isNew, {
      next: () => this.goto(this.levelIndex + 1),
      album: () => this.toMap(),
      cityDone: () => {
        const city = CHAPTERS[chapterOf(this.levelIndex)];
        this.putDown(citySeal(this, 0, 0, 184, city.name, city.count), CITY_SEAL_AT, 9, () => app.feedback.city());
      },
    });
  }

  /** Where a place in the picture (0..1 from its top left corner) is on screen. */
  private onCard(u: number, v: number): Pt {
    const { board } = this.world;
    const { x, z } = board.fromPicture(u, v);
    const at = board.toWorld(x, z);
    return app.stage.project(at.x, at.y, at.z);
  }

  /** The cells are done; the last details are the player's own: "Sprinkle the sesame". */
  private startTouchUp(finish: FinishingTouch): void {
    this.touchUp = { ...touchUpPrompt(this, this.level.finish?.label ?? ''), endsAt: this.time.now + TOUCH_UP_IDLE_MS, touched: false };
    if (this.autoplay) return finish.complete();
    // Show where (one piece at a time) or how (rubbing over the picture), until the first touch.
    const spot = finish.few && finish.nextSpot && this.world.board.toPicture(finish.nextSpot.x, finish.nextSpot.z);
    const [from, to] = spot ? [spot, spot] : [[0.28, 0.4], [0.72, 0.6]];
    this.touchUp.finger = fingerHint(this, this.onCard(from[0], from[1]), this.onCard(to[0], to[1]));
  }

  private addByHand(p: Phaser.Input.Pointer, tap: boolean): void {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    const at = app.stage.boardPoint(w.x, w.y);
    if (!at || !this.world.board.toPicture(at.x, at.z).every((c) => c > -0.08 && c < 1.08)) return;
    if (tap && this.touchUp) {
      this.fingerDown = true;
      this.touchUp.finger?.destroy();
      if (!this.touchUp.touched) this.touchUp.endsAt = this.time.now + TOUCH_UP_MS;
      this.touchUp.touched = true;
    }
    this.world.finish?.touch(at.x, at.z, tap);
  }

  private updateTouchUp(): void {
    const { finish } = this.world;
    if (!finish || !this.touchUp) return;
    if (this.fingerDown) this.addByHand(this.input.activePointer, false);
    if (this.time.now > this.touchUp.endsAt) finish.complete();
    this.touchUp.bar.scaleX = finish.progress;
    if (finish.progress > this.placed) app.feedback.sprinkle();
    this.placed = finish.progress;
    if (finish.progress < 1) return;
    const { prompt, finger } = this.touchUp;
    this.touchUp = undefined;
    finger?.destroy();
    this.tweens.add({ targets: prompt, alpha: 0, duration: 180, onComplete: () => prompt.destroy() });
    this.time.delayedCall(120, () => this.celebrate());
  }

  private onLose(bucketId: number): void {
    const uncovered = Math.floor(paintedShare(this.state) * 100);
    this.track('level_fail', { uncovered });
    this.views.get(bucketId)?.nudge();
    app.stage.shake();
    app.feedback.lose();
    this.time.delayedCall(850, () => {
      this.dimStage();
      const canRescue = !this.state.rescued;
      const card = panel(this, 580, canRescue ? 760 : 650);
      const top = canRescue ? -380 : -325;
      card.add([
        text(this, 0, top + 58, 'Tray full!', 42, THEME.accentCss),
        text(this, 0, top + 106, 'A bucket came back with nowhere to go.', 23, THEME.mutedCss, false),
        postcardThumb(this, this.level, 0, top + 266, 240, 'color', this.state.painted),
        text(this, 0, top + 428, `${uncovered}% uncovered`, 30),
      ]);
      const row = canRescue ? top + 666 : top + 552;
      if (canRescue) {
        card.add([
          button(this, 0, top + 512, 380, 78, `Continue  +${RESCUE_SLOTS} slots`, () => this.playOn(card)),
          text(this, 0, top + 576, 'Once per try', 21, THEME.mutedCss, false),
        ]);
      }
      card.add([
        button(this, -118, row, 220, 70, 'Try again', () => this.goto(this.levelIndex), canRescue ? THEME.ink : THEME.accent, 25),
        button(this, 118, row, 180, 70, 'Map', () => this.toMap(), THEME.muted, 25),
      ]);
    });
  }

  /** The rescue: close the card and go on where it stopped, with a longer tray. */
  private playOn(card: Phaser.GameObjects.Container): void {
    if (!rescue(this.state)) return;
    this.track('continue_used');
    card.destroy();
    this.tweens.killTweensOf(app.stage);
    this.tweens.add({ targets: app.stage, dim: 0, duration: 200 });
    app.stage.refitTable(this.state, this.layout);
    this.trayLabel.setX(app.stage.project(worldX(this.layout.trayCaptionX(this.state.tray.length)), 0, worldZ(TRAY_Y)).x);
    this.trayTag.moveTo(this.trayTagY());
    this.hintsDirty = true;
    this.resumeAt = this.time.now + RESCUE_PAUSE_MS;
    const { length } = this.state.tray;
    for (let i = length - RESCUE_SLOTS; i < length; i++) {
      const p = this.layout.trayPos(i, length);
      this.world.particles.sparkle(new THREE.Vector3(worldX(p.x), 0.15, worldZ(p.y)), THEME.good, 14, 1.8);
    }
  }

  private dimStage(): void {
    this.tweens.add({ targets: app.stage, dim: 1, duration: 200 });
  }

  // ---------------------------------------------------------------- static chrome

  private drawHud(): void {
    iconButton(this, 54, 60, 'back', () => this.toMap());
    const name = text(this, 108, 44, this.level.name, this.level.name.length > 18 ? 26 : 30).setOrigin(0, 0.5).setDepth(DEPTH.hud);
    const where = text(this, 108, 79, `Level ${this.levelIndex + 1} · ${placeName(this.level.location)}`, 21, THEME.mutedCss).setOrigin(0, 0.5).setDepth(DEPTH.hud);
    if (this.level.hard) badge(this, Math.min(name.x + name.width, 470) + 46, 44, 'HARD', THEME.hard, 17);

    const sound = iconButton(this, 578, 60, app.feedback.on ? 'sound' : 'mute', () => sound.setIcon(app.feedback.toggle() ? 'sound' : 'mute'));
    iconButton(this, 666, 60, 'restart', () => this.goto(this.levelIndex));
    this.autoBadge = text(this, where.x + where.width + 40, 79, 'AUTO', 17, THEME.accentCss).setDepth(DEPTH.hud).setVisible(this.autoplay);
  }

  /** The badge sits at the right edge in line with the tray; 6 slots need that room, so there it moves up a row. */
  private trayTagY(): number {
    return app.stage.project(0, 0, worldZ(this.state.tray.length > 5 ? STATUS_Y : TRAY_Y)).y;
  }

  /** Buckets below the visible ones: their colors in order, or on Hard levels just how many there are. */
  private showRest(col: number, colors: number[]): void {
    if (this.restShown[col] === colors.length) return;
    this.restShown[col] = colors.length;
    if (this.level.hard) {
      this.moreLabels[col].setText(colors.length ? `+${colors.length}` : '');
      return;
    }
    const g = this.restDots[col].clear();
    const gap = Math.min(24, 104 / Math.max(1, colors.length));
    colors.forEach((c, i) => {
      const x = (i - (colors.length - 1) / 2) * gap;
      const color = this.palette[c];
      g.fillStyle(luminance(color) > 0.74 ? 0x8f99a8 : THEME.cream, 1).fillCircle(x, 0, 10.5);
      g.fillStyle(color, 1).fillCircle(x, 0, 8);
    });
  }

  /** Labels only: the tray, lanes and lamps themselves are part of the 3D table. */
  private drawTrayAndQueue(): void {
    const s = this.state;
    const label = (x: number, y: number, str: string, size: number) => {
      const at = app.stage.project(worldX(x), 0, worldZ(y));
      // Never below the UI canvas, which ends right under the lanes.
      return text(this, at.x, Math.min(at.y, GAME_H - 17), str, size, THEME.creamCss).setDepth(DEPTH.board);
    };
    this.trayLabel = label(this.layout.trayCaptionX(this.state.tray.length), TRAY_Y, 'TRAY', 22).setOrigin(1, 0.5);
    this.trayTag = new Tag(this, GAME_W - 12 - Tag.W / 2, this.trayTagY());
    this.beltLabel = label(GAME_W / 2 - 94, STATUS_Y, 'BELT', 22);
    s.queue.forEach((_, ci) => {
      this.moreLabels[ci] = label(this.layout.queueColumnX(ci, s.queue.length), QUEUE_Y + (QUEUE_VISIBLE - 1) * QUEUE_ROW + 32, '', 22);
      this.restDots[ci] = this.add.graphics({ x: this.moreLabels[ci].x, y: this.moreLabels[ci].y }).setDepth(DEPTH.board);
    });
  }
}

/** How the tray is doing. Works for every tray length: 2 slots on early Hard levels, up to 6 after a rescue. */
type TrayMood = 'calm' | 'last' | 'soon' | 'full';

const TRAY_MOODS: Record<TrayMood, { tag: string; color: number; alarm: 0 | 1 | 2 }> = {
  calm: { tag: '', color: THEME.cream, alarm: 0 },
  last: { tag: '1 left', color: THEME.warn, alarm: 1 },
  /** What is in it plus what is on its way back fills it. */
  soon: { tag: 'Full soon', color: THEME.warn, alarm: 1 },
  full: { tag: 'Full', color: THEME.full, alarm: 2 },
};

/** `returning` = buckets on the belt that will come back with paint left. Those that run empty do not count. */
function trayMood(s: GameState, returning: number): TrayMood {
  const free = s.tray.filter((b) => b === null).length;
  if (s.status === 'won') return 'calm';
  if (free === 0) return 'full';
  if (returning >= free) return 'soon';
  return free === 1 ? 'last' : 'calm';
}

/** What a bucket will do, in one line. */
function outlook(f: Forecast): string {
  const n = f.cells.length;
  if (f.end === 'empty') return `${n}/${f.ammo} · Clear!`;
  // No room: the free slots belong to buckets that come back earlier (dashed in the tray), or there are none.
  return `Peels ${n}/${f.ammo} · ${f.end === 'tray' ? `${f.left} left` : 'no tray slot free'}`;
}
