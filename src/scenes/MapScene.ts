import Phaser from 'phaser';
import { app } from '../game/app';
import { CHAPTERS, LEVELS, chapterOf, cityOf, placeName } from '../levels';
import { GAME_W, RENDER_SCALE, GAME_H } from './view/layout';
import { citySeal, emptyStamp, shortDay, stamp } from './view/stamps';
import { DEPTH, THEME } from './view/theme';
import { badge, button, iconButton, panel, postcardThumb, text } from './view/ui';
import type { GameSceneData } from './GameScene';

export interface MapSceneData {
  chapter?: number;
}

const COLS = 3;
const TILE_W = 208;
const TILE_H = 212;
const GAP = 14;
const GRID_TOP = 368;
const TABS_Y = 196;
const TAB_W = 216;
const TAB_H = 66;

/** Small print straight on the scenery, which is livelier here than behind a level. */
const SOFT = '#54483e';

const colX = (col: number) => GAME_W / 2 + (col - (COLS - 1) / 2) * (TILE_W + GAP);
const rowY = (row: number) => GRID_TOP + row * (TILE_H + GAP);

/**
 * The postcard album, which is also the level select: one page per city. Collected postcards show their picture
 * and postmark, the others a silhouette and an empty place for the stamp. Levels unlock one after another.
 */
export class MapScene extends Phaser.Scene {
  private chapter = 0;

  constructor() {
    super('Map');
  }

  init(data: MapSceneData): void {
    const fallback = Math.max(0, chapterOf(app.progress.current()));
    this.chapter = Phaser.Math.Clamp(data.chapter ?? fallback, 0, Math.max(0, CHAPTERS.length - 1));
  }

  create(): void {
    this.cameras.main.setZoom(RENDER_SCALE).centerOn(GAME_W / 2, GAME_H / 2);
    app.stage.clearLevel();
    app.stage.setChapter(this.chapter, true);
    app.stage.dim = 0;
    app.stage.resize();
    const progress = app.progress;

    text(this, GAME_W / 2, 64, 'Paint Flow', 52);
    text(this, GAME_W / 2, 112, `${progress.completedCount} / ${LEVELS.length} postcards collected`, 23, SOFT);
    const sound = iconButton(this, 662, 62, app.feedback.on ? 'sound' : 'mute', () => sound.setIcon(app.feedback.toggle() ? 'sound' : 'mute'));

    const chapter = CHAPTERS[this.chapter];
    if (!chapter) {
      text(this, GAME_W / 2, GAME_H / 2, 'No levels yet: run npm run levels', 24);
      return;
    }
    CHAPTERS.forEach((_, i) => this.tab(i));
    for (let k = 0; k < chapter.count; k++) this.tile(chapter.start + k, colX(k % COLS), rowY(Math.floor(k / COLS)));
    this.cityPlace(this.chapter);

    const current = progress.current();
    const allDone = progress.completedCount === LEVELS.length;
    button(this, GAME_W / 2, 1216, 360, 80, allDone ? 'Play again' : `Play  ·  Level ${current + 1}`, () => this.play(allDone ? 0 : current), THEME.accent, 28);
  }

  update(_time: number, delta: number): void {
    app.stage.update(Math.min(delta, 100));
    app.stage.render();
  }

  private collected(chapter: number): number {
    const { start, count } = CHAPTERS[chapter];
    return Array.from({ length: count }, (_, k) => app.progress.isCompleted(start + k)).filter(Boolean).length;
  }

  /** "Paris (4/10)" */
  private tab(index: number): void {
    const { name, count } = CHAPTERS[index];
    const active = index === this.chapter;
    const x = GAME_W / 2 + (index - (CHAPTERS.length - 1) / 2) * (TAB_W + 12);
    const done = this.collected(index);
    const g = this.add.graphics();
    if (active) g.fillStyle(0x3b2e26, 0.14).fillRoundedRect(x - TAB_W / 2 + 2, TABS_Y - TAB_H / 2 + 5, TAB_W, TAB_H, 20);
    g.fillStyle(active ? THEME.postcard : THEME.ivory, active ? 1 : 0.86).fillRoundedRect(x - TAB_W / 2, TABS_Y - TAB_H / 2, TAB_W, TAB_H, 20);
    if (active) g.lineStyle(4, THEME.accent, 1).strokeRoundedRect(x - TAB_W / 2, TABS_Y - TAB_H / 2, TAB_W, TAB_H, 20);
    const label = text(this, x, TABS_Y, `${cityOf(name)} (${done}/${count})`, 24, done === count ? `#${THEME.good.toString(16)}` : active ? THEME.inkCss : THEME.mutedCss);
    label.setScale(Math.min(1, (TAB_W - 24) / label.width));
    if (active) return;
    this.add
      .zone(x, TABS_Y, TAB_W + 12, 92)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.restart({ chapter: index } satisfies MapSceneData));
  }

  private tile(index: number, x: number, y: number): void {
    const level = LEVELS[index];
    const progress = app.progress;
    const unlocked = progress.isUnlocked(index);
    const completed = progress.isCompleted(index);
    const isCurrent = index === progress.current() && !completed;

    const card = this.add.graphics();
    card.fillStyle(0x3b2e26, 0.14);
    card.fillRoundedRect(x - TILE_W / 2 + 2, y - TILE_H / 2 + 6, TILE_W, TILE_H, 20);
    card.fillStyle(completed ? THEME.postcard : THEME.ivory, 1);
    card.fillRoundedRect(x - TILE_W / 2, y - TILE_H / 2, TILE_W, TILE_H, 20);

    const px = 154;
    const top = y - 15;
    const thumb = postcardThumb(this, level, x, top, px, completed ? 'color' : 'pale');
    if (!unlocked) thumb.setAlpha(0.8);
    const label = text(this, x, y + 86, completed ? level.name : `Level ${index + 1}`, 19, unlocked ? THEME.inkCss : THEME.mutedCss);
    label.setScale(Math.min(1, (TILE_W - 20) / label.width));

    const corner = { x: x + px / 2 - 14, y: top + px / 2 - 18 };
    if (completed) stamp(this, corner.x, corner.y, 76, { ...level, day: progress.day(index) }).setAngle(-9);
    else emptyStamp(this, corner.x, corner.y, 62, !!level.hard, level.hard ? THEME.hard : THEME.muted);
    if (level.hard && !completed) badge(this, x - px / 2 + 26, top - px / 2, 'HARD', THEME.hard, 13);

    if (!unlocked) this.lock(x, top);
    if (isCurrent) {
      const ring = this.add.graphics();
      ring.lineStyle(5, THEME.accent, 1);
      ring.strokeRoundedRect(x - TILE_W / 2 - 3, y - TILE_H / 2 - 3, TILE_W + 6, TILE_H + 6, 23);
      this.tweens.add({ targets: ring, alpha: 0.35, duration: 650, yoyo: true, repeat: -1 });
      badge(this, x, top, 'PLAY', THEME.accent, 19);
    }
    if (unlocked) {
      this.add
        .zone(x, y, TILE_W, TILE_H)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => (completed ? this.view(index) : this.play(index)));
    }
  }

  /** Beside the last postcard of the page: the seal of the city, or the place where it will go. */
  private cityPlace(chapter: number): void {
    const { name, count } = CHAPTERS[chapter];
    const [col, row] = [count % COLS, Math.floor(count / COLS)];
    if (!col) return; // no room on this page
    const x = (colX(col) + colX(COLS - 1)) / 2;
    const y = rowY(row);
    const done = this.collected(chapter);
    const left = x - (colX(COLS - 1) - colX(col) + TILE_W) / 2;
    const seal = left + 102;
    const wide = x * 2 - left - (seal + 104);
    const line = (dy: number, str: string, size: number, color?: string) => {
      const t = text(this, seal + 104, y + dy, str, size, color).setOrigin(0, 0.5);
      t.setScale(Math.min(1, wide / t.width));
    };
    if (done === count) {
      citySeal(this, seal, y, 188, name, count).setAngle(-7);
      line(-18, cityOf(name), 36);
      line(24, 'City complete!', 24, '#17523a');
    } else {
      emptyStamp(this, seal, y, 164, true, 0x54483e);
      text(this, seal, y, `${done}/${count}`, 30, SOFT);
      line(-18, 'City seal', 28);
      line(20, `${count - done} more to go`, 22, SOFT);
    }
  }

  private lock(x: number, y: number): void {
    const g = this.add.graphics().setDepth(DEPTH.hud);
    g.fillStyle(THEME.postcard, 0.94).fillCircle(x, y + 3, 36);
    g.lineStyle(7, THEME.muted, 1);
    g.beginPath();
    g.arc(x, y - 8, 15, Math.PI, Math.PI * 2, false);
    g.strokePath();
    g.fillStyle(THEME.muted, 1);
    g.fillRoundedRect(x - 22, y - 8, 44, 34, 8);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(x, y + 6, 5);
  }

  /** A collected postcard up close, to look at or to play once more. */
  private view(index: number): void {
    const level = LEVELS[index];
    const day = app.progress.day(index);
    const card = panel(this, 620, 860);
    const dim = (to: number) => this.tweens.add({ targets: app.stage, dim: to, duration: 200 }); // beside the UI canvas too
    dim(1);
    const close = () => {
      card.destroy();
      dim(0);
    };
    const when = day ? ` · ${shortDay(day)} ${day.slice(0, 4)}` : '';
    const mark = stamp(this, 186, 88, 176, { ...level, day }).setAngle(-11);
    card.add([
      postcardThumb(this, level, 0, -112, 512, 'color'),
      mark,
      text(this, 0, 222, level.name, 36),
      text(this, 0, 264, `Level ${index + 1} · ${placeName(level.location)}${when}`, 22, THEME.mutedCss, false),
      button(this, -122, 354, 250, 84, 'Play again', () => this.play(index), THEME.accent, 28),
      button(this, 152, 354, 210, 84, 'Close', close, THEME.muted, 28),
    ]);
  }

  private play(levelIndex: number): void {
    if (app.progress.isCompleted(levelIndex)) app.analytics.track('replay_level', { level: levelIndex + 1 });
    this.scene.start('Game', { levelIndex } satisfies GameSceneData);
  }
}
