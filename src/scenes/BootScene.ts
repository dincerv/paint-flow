import Phaser from 'phaser';
import { app } from '../game/app';
import { Progress } from '../game/progress';
import { LEVELS } from '../levels';
import { LocalStorageStore } from '../services/storage';
import { Analytics } from '../utils/analytics';
import { Feedback } from '../utils/feedback';
import type { GameSceneData } from './GameScene';
import { Stage } from './stage/Stage';
import { FrameWatch, parseQuality, type Tier } from './stage/quality';

/**
 * Entry scene: loads the save, then opens the level select.
 * Dev URL params skip straight into a level:
 *   ?level=3      play level 3 (1-based)
 *   ?autoplay=1   let the greedy autoplayer play
 *   ?quality=low  force a graphics tier (low, medium, high); default is automatic
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    void this.boot();
  }

  private async boot(): Promise<void> {
    const store = new LocalStorageStore();
    [app.progress, app.feedback, app.analytics] = await Promise.all([Progress.load(store, LEVELS), Feedback.load(store), Analytics.load(store)]);
    this.wireFeedback();
    const params = new URLSearchParams(window.location.search);
    this.createStage(parseQuality(params.get('quality')) ?? 'auto');
    if (params.has('level') || params.has('autoplay')) {
      const data: GameSceneData = {
        levelIndex: Math.max(0, Number(params.get('level') ?? 1) - 1) || 0,
        autoplay: params.get('autoplay') === '1',
      };
      this.scene.start('Game', data);
    } else {
      this.scene.start('Map');
    }
  }

  /**
   * Sound may only start from a touch. For a browser that is a mouse button going down but a finger lifting, so
   * `pointerdown` would be too early on a phone. In the background both the sound and the game loop (which also
   * drives the 3D stage) stop. Phaser leaves the loop to the browser, which an app's web view may keep running.
   */
  private wireFeedback(): void {
    for (const type of ['mousedown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(type, () => app.feedback.unlock(), { capture: true });
    this.game.events.on(Phaser.Core.Events.HIDDEN, () => {
      app.feedback.sleep();
      this.game.loop.sleep();
    });
    this.game.events.on(Phaser.Core.Events.VISIBLE, () => {
      this.game.loop.wake();
      app.feedback.wake();
    });
  }

  /** Automatic quality starts from the kind of device and steps down if frames stay slow. */
  private createStage(setting: Tier | 'auto'): void {
    const phone = window.matchMedia('(pointer: coarse)').matches;
    const tier: Tier = setting !== 'auto' ? setting : phone ? 'medium' : 'high';
    app.stage = new Stage(document.getElementById('game')!, tier);
    if (import.meta.env.DEV) (window as unknown as { stage: Stage }).stage = app.stage;
    if (setting !== 'auto') return;
    const watch = new FrameWatch(tier);
    this.game.events.on(Phaser.Core.Events.POST_STEP, (_t: number, delta: number) => {
      const next = watch.push(delta);
      if (next) app.stage.setTier(next);
    });
  }
}
