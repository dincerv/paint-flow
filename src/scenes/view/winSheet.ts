import type Phaser from 'phaser';
import { app } from '../../game/app';
import { CHAPTERS, LEVELS, chapterOf, cityOf } from '../../levels';
import { GAME_W } from './layout';
import { DEPTH, THEME } from './theme';
import { emptyStamp, miniStamp } from './stamps';
import { badge, button, postcardThumb, text } from './ui';

const W = 684;
const H = 443; // hides the empty tray and lanes
const TOP = 836;
/** The sheet comes up, then the new stamp goes into the city's row. */
const SLIDE_MS = 240;
const FILL_AT = 430;

/**
 * What comes after the postmark, below the finished postcard: how far the city is (one line, one place per
 * postcard) and the next postcard under its tiles, one tap away. `isNew` = this postcard was just collected.
 */
export function winSheet(scene: Phaser.Scene, index: number, isNew: boolean, go: { next: () => void; album: () => void; cityDone: () => void }): void {
  const g = scene.add.graphics();
  g.fillStyle(0x1d120c, 0.35).fillRoundedRect(-W / 2 + 1, 7, W, H, 32);
  g.fillStyle(THEME.ivory, 1).fillRoundedRect(-W / 2, 0, W, H, 32);
  g.lineStyle(2, THEME.lane, 1).lineBetween(-W / 2 + 30, 110, W / 2 - 30, 110);
  const sheet = scene.add.container(GAME_W / 2, TOP + 60, [g]).setDepth(DEPTH.hud).setAlpha(0);
  scene.tweens.add({ targets: sheet, y: TOP, alpha: 1, duration: SLIDE_MS, ease: 'Cubic.easeOut' });

  // ---- Paris 4/10, and a place for each postcard of the city
  const chapter = CHAPTERS[chapterOf(index)];
  const city = cityOf(chapter.name);
  const all = Array.from({ length: chapter.count }, (_, k) => chapter.start + k);
  const count = all.filter((i) => app.progress.isCompleted(i)).length;
  const label = text(scene, -W / 2 + 30, 56, `${city} ${isNew ? count - 1 : count}/${chapter.count}`, 30).setOrigin(0, 0.5);
  sheet.add(label);
  const pitch = Math.min(44, 410 / chapter.count);
  const place = (i: number) => W / 2 - 30 - pitch * (chapter.start + chapter.count - i - 0.5);
  for (const i of all) {
    const hard = !!LEVELS[i].hard;
    const filled = app.progress.isCompleted(i) && !(isNew && i === index);
    sheet.add(filled ? miniStamp(scene, place(i), 56, pitch - 5, hard) : emptyStamp(scene, place(i), 56, pitch - 5, hard, hard ? THEME.hard : THEME.lock));
  }
  scene.time.delayedCall(FILL_AT, () => {
    const mini = miniStamp(scene, place(index), 56, pitch - 5, !!LEVELS[index].hard);
    sheet.add(mini);
    const { scale } = mini;
    if (!isNew) return void scene.tweens.add({ targets: mini, scale: scale * 1.25, duration: 130, yoyo: true });
    mini.setAlpha(0);
    scene.tweens.add({
      targets: mini,
      scale: { from: scale * 2.6, to: scale },
      alpha: { from: 0, to: 1 },
      duration: 200,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        app.feedback.slot();
        label.setText(`${city} ${count}/${chapter.count}`);
        scene.tweens.add({ targets: label, scale: 1.12, duration: 90, yoyo: true });
        if (count < chapter.count) return;
        label.setColor(`#${THEME.good.toString(16)}`);
        scene.time.delayedCall(220, go.cityDone);
      },
    });
  });

  // ---- the next postcard, still under its tiles
  const next = LEVELS[index + 1];
  if (!next) {
    const done = app.progress.completedCount === LEVELS.length;
    sheet.add([
      text(scene, 0, 186, done ? 'Your album is complete!' : 'The last postcard!', 34),
      button(scene, 0, 306, 460, 96, 'Open Album', go.album, THEME.accent, 34),
    ]);
    return;
  }
  const px = 218;
  const left = -W / 2 + 40 + px / 2;
  const x = left + px / 2 + 32;
  const nextCity = cityOf(next.location);
  const name = text(scene, x, 186, next.name, 32).setOrigin(0, 0.5);
  const room = W / 2 - 28 - x - (next.hard ? 86 : 0);
  name.setScale(Math.min(1, room / name.width));
  sheet.add([
    postcardThumb(scene, next, left, 267, px, 'color', new Array<boolean>(next.size ** 2).fill(false)),
    text(scene, x, 146, nextCity === city ? 'Up next' : `Next stop: ${nextCity}`, 22, THEME.mutedCss).setOrigin(0, 0.5),
    name,
    button(scene, (x + W / 2 - 28) / 2, 296, W / 2 - 28 - x, 100, 'Next Postcard', go.next, THEME.accent, 34),
  ]);
  if (next.hard) sheet.add(badge(scene, x + name.displayWidth + 46, 186, 'HARD', THEME.hard, 17));
}
