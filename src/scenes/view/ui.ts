import Phaser from 'phaser';
import { parseGrid, type LevelData } from '../../core';
import { GAME_H, GAME_W, INFO_H, INFO_Y } from './layout';
import { loadSquare } from '../stage/picture';
import { DEPTH, FONT, THEME, fillVoids, palePalette, paints, shade, tileEdge } from './theme';

export function text(
  scene: Phaser.Scene,
  x: number,
  y: number,
  str: string,
  size: number,
  color = THEME.inkCss,
  bold = true,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, str, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: bold ? 'bold' : 'normal', color, resolution: 2 })
    .setOrigin(0.5);
}

/** Smallest touch target in logical px: 44 CSS px on a 360 px wide phone. */
const TOUCH = 88;

/** Rounded pill button. The hit zone is never smaller than a thumb. */
export function button(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
  fill: number = THEME.accent,
  fontSize = 26,
): Phaser.GameObjects.Container {
  const t = text(scene, 0, -1, label, fontSize, '#ffffff');
  return pressable(scene, x, y, w, h, fill, t, onClick);
}

export type Icon = 'back' | 'restart' | 'sound' | 'mute';

/** Round ivory button with a drawn icon. `setIcon` changes it later. */
export function iconButton(scene: Phaser.Scene, x: number, y: number, icon: Icon, onClick: () => void): { setIcon: (icon: Icon) => void } {
  const g = scene.add.graphics();
  const setIcon = (i: Icon) => drawIcon(g.clear(), i);
  setIcon(icon);
  pressable(scene, x, y, 68, 68, THEME.ivory, g, onClick);
  return { setIcon };
}

function drawIcon(g: Phaser.GameObjects.Graphics, icon: Icon): void {
  g.lineStyle(2.5, THEME.gold, 1).strokeCircle(0, 0, 32.5); // the same thin line that frames the landscape
  g.lineStyle(6, THEME.ink, 1).fillStyle(THEME.ink, 1);
  const line = (...p: number[]) => {
    g.beginPath().moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.strokePath();
    for (let i = 0; i < p.length; i += 2) g.fillCircle(p[i], p[i + 1], 3); // round ends and corners
  };
  if (icon === 'back') line(6, -12, -7, 0, 6, 12);
  if (icon === 'restart') {
    g.beginPath().arc(0, 1, 13, -0.6, Math.PI * 1.45).strokePath();
    g.fillTriangle(-1, -21, -1, -3, 11, -12);
  }
  if (icon === 'sound' || icon === 'mute') {
    g.fillRect(-16, -6, 8, 12).fillTriangle(-14, 0, 0, -14, 0, 14);
    if (icon === 'mute') {
      line(7, -6, 19, 6);
      line(19, -6, 7, 6);
    } else {
      g.lineStyle(4.5, THEME.ink, 1);
      g.beginPath().arc(1, 0, 9, -0.85, 0.85).strokePath();
      g.beginPath().arc(1, 0, 17, -0.85, 0.85).strokePath();
    }
  }
}

function pressable(scene: Phaser.Scene, x: number, y: number, w: number, h: number, fill: number, face: Phaser.GameObjects.GameObject, onClick: () => void): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  g.fillStyle(shade(fill, -0.2), 1);
  g.fillRoundedRect(-w / 2, -h / 2 + 5, w, h, h / 2);
  g.fillStyle(fill, 1);
  g.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  const zone = scene.add.zone(0, 0, Math.max(TOUCH, w + 12), Math.max(TOUCH, h + 12)).setInteractive({ useHandCursor: true });
  const c = scene.add.container(x, y, [g, face, zone]).setDepth(DEPTH.hud);
  zone.on('pointerdown', () => {
    scene.tweens.add({ targets: c, scale: 0.92, duration: 60, yoyo: true });
    onClick();
  });
  return c;
}

/** Dimmed overlay + card that pops in. Returns the card container to add content to. */
export function panel(scene: Phaser.Scene, w: number, h: number): Phaser.GameObjects.Container {
  const dim = scene.add
    .rectangle(GAME_W / 2, GAME_H / 2, GAME_W * 2, GAME_H * 2, 0x3b2e26, 0.5)
    .setDepth(DEPTH.overlay)
    .setInteractive(); // swallow taps behind the panel
  dim.setAlpha(0);
  scene.tweens.add({ targets: dim, alpha: 1, duration: 200 });

  const g = scene.add.graphics();
  g.fillStyle(0x3b2e26, 0.22);
  g.fillRoundedRect(-w / 2 + 2, -h / 2 + 10, w, h, 30);
  g.fillStyle(THEME.ivory, 1);
  g.fillRoundedRect(-w / 2, -h / 2, w, h, 30);
  const card = scene.add.container(GAME_W / 2, GAME_H / 2, [g]).setDepth(DEPTH.overlay + 1).setScale(0.6).setAlpha(0);
  scene.tweens.add({ targets: card, scale: 1, alpha: 1, duration: 280, ease: 'Back.easeOut' });
  card.once('destroy', () => dim.destroy());
  return card;
}

/** Says in a few words what finishing touch to add, with a bar that fills up. The finger shows how. */
export function touchUpPrompt(scene: Phaser.Scene, title: string): { prompt: Phaser.GameObjects.Container; bar: Phaser.GameObjects.Rectangle } {
  const t = text(scene, 0, -10, title, 31, THEME.accentCss);
  const [w, h] = [Math.max(340, t.width + 84), 96];
  const g = scene.add.graphics();
  g.fillStyle(0x1d120c, 0.35).fillRoundedRect(-w / 2 + 1, -h / 2 + 7, w, h, h / 2);
  g.fillStyle(THEME.postcard, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  g.fillStyle(THEME.lane, 1).fillRoundedRect(-w / 2 + 48, 20, w - 96, 12, 6);
  const bar = scene.add.rectangle(-w / 2 + 50, 26, w - 100, 8, THEME.accent).setOrigin(0, 0.5);
  bar.scaleX = 0;
  const prompt = scene.add.container(GAME_W / 2, 916, [g, t, bar]).setDepth(DEPTH.hud).setScale(0.6).setAlpha(0);
  scene.tweens.add({ targets: prompt, scale: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
  return { prompt, bar };
}

/** A fingertip that taps on one spot, or rubs from one to the other, to show what to do. */
export function fingerHint(scene: Phaser.Scene, from: { x: number; y: number }, to: { x: number; y: number }): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  g.lineStyle(4, THEME.ink, 0.55).strokeCircle(0, 0, 44); // so it shows on white pictures too
  g.fillStyle(THEME.ink, 0.22).fillCircle(0, 0, 42);
  g.lineStyle(5, 0xffffff, 0.95);
  g.strokeCircle(0, 0, 40);
  g.fillStyle(0xffffff, 0.95);
  g.fillCircle(0, 0, 17);
  const finger = scene.add.container(from.x, from.y, [g]).setDepth(DEPTH.hud);
  const rubs = from.x !== to.x;
  scene.tweens.add({ targets: finger, ...(rubs ? { x: to.x, y: to.y } : { scale: 0.72 }), duration: rubs ? 900 : 480, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  return finger;
}

/**
 * One line that says what a bucket will do: a dark, opaque badge in a strip that nothing else uses (INFO_Y), so
 * it never covers a caption, a lamp or a bucket. Hidden until `say`.
 */
export class Bubble {
  private box: Phaser.GameObjects.Container;
  private g: Phaser.GameObjects.Graphics;
  private t: Phaser.GameObjects.Text;
  private shown = '';

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics();
    this.t = text(scene, 0, 0, '', 23, THEME.creamCss);
    this.box = scene.add.container(GAME_W / 2, INFO_Y, [this.g, this.t]).setDepth(DEPTH.hud + 1).setVisible(false);
  }

  say(str: string, alert: boolean): void {
    const key = `${str}|${alert}`;
    if (key !== this.shown) {
      this.shown = key;
      this.t.setText(str);
      const [w, h] = [this.t.width + 44, INFO_H];
      this.g.clear().fillStyle(alert ? THEME.badgeAlert : THEME.badge, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
      this.g.lineStyle(2.5, alert ? THEME.full : THEME.gold, 1).strokeRoundedRect(-w / 2 + 1.25, -h / 2 + 1.25, w - 2.5, h - 2.5, h / 2 - 1.25);
    }
    this.box.setVisible(true);
  }

  hide(): void {
    this.box.setVisible(false);
  }
}

/** Small badge of a fixed size in a fixed place, so nothing moves when it comes, goes or changes its text. */
export class Tag {
  static readonly W = 104;
  private box: Phaser.GameObjects.Container;
  private g: Phaser.GameObjects.Graphics;
  private t: Phaser.GameObjects.Text;

  constructor(
    scene: Phaser.Scene,
    x: number,
    public y: number,
  ) {
    this.g = scene.add.graphics();
    this.t = text(scene, 0, 0, '', 18, THEME.creamCss);
    this.box = scene.add.container(x, y, [this.g, this.t]).setDepth(DEPTH.hud).setVisible(false);
  }

  /** Nothing to say = hidden. */
  set(str: string, color: number): void {
    this.box.setVisible(!!str);
    if (!str) return;
    this.t.setText(str).setColor(`#${color.toString(16).padStart(6, '0')}`);
    this.g.clear().fillStyle(THEME.badge, 1).fillRoundedRect(-Tag.W / 2, -16, Tag.W, 32, 16);
    this.g.lineStyle(2, color, 1).strokeRoundedRect(-Tag.W / 2 + 1, -15, Tag.W - 2, 30, 15);
  }

  moveTo(y: number): void {
    this.box.setY(y);
  }
}

/** Side of the picture textures used in thumbnails: sharp on the win card, light on memory. */
const THUMB_PX = 560;
const pictureKey = (level: LevelData, finished: boolean) => `${finished ? 'postcard' : 'picture'}:${level.image}`;

/**
 * Makes the level's picture available as a Phaser texture and returns its key, or null if the level
 * has none or it cannot be loaded. `finished` = with the finishing touch on it.
 */
export async function pictureTexture(scene: Phaser.Scene, level: LevelData, finished = true): Promise<string | null> {
  if (!level.image) return null;
  const { textures } = scene;
  const key = pictureKey(level, finished);
  if (textures.exists(key)) return key;
  const [picture, finish] = await Promise.all(
    [level.image, finished ? level.finish?.image : undefined].map((path) => (path ? loadSquare(path, THUMB_PX).catch(() => null) : null)),
  );
  if (!picture) return null;
  if (textures.exists(key)) return key; // someone else asked for it meanwhile
  if (finish) picture.getContext('2d')!.drawImage(finish, 0, 0);
  return textures.addCanvas(key, picture) ? key : null;
}

/**
 * A postcard thumbnail in a white frame. 'color' = the finished postcard: the level's picture, or its
 * colored cells when there is no picture. 'pale' = a soft silhouette of what is still to be collected. With
 * `painted` (per cell) it shows how far the player has got: the picture so far, the rest still under its tiles.
 */
export function postcardThumb(
  scene: Phaser.Scene,
  level: LevelData,
  cx: number,
  cy: number,
  px: number,
  mode: 'color' | 'pale',
  painted?: boolean[],
): Phaser.GameObjects.Container {
  const pad = Math.max(5, px * 0.05);
  const frame = scene.add.graphics();
  frame.fillStyle(0x3b2e26, 0.14);
  frame.fillRoundedRect(-px / 2 - pad + 2, -px / 2 - pad + 4, px + pad * 2, px + pad * 2, 10);
  frame.fillStyle(THEME.postcard, 1);
  frame.fillRoundedRect(-px / 2 - pad, -px / 2 - pad, px + pad * 2, px + pad * 2, 10);
  const thumb = scene.add.container(cx, cy, [frame]);

  const colors = paints(level.palette);
  if (painted) {
    const covered = (i: number) => !painted[i];
    thumb.add([cellsOf(scene, level, px, (c) => tileEdge(colors[c]).groove, covered), cellsOf(scene, level, px, (c) => colors[c], covered, 0.07)]);
  }
  // Right above the frame, so the tiles stay on top.
  const showPicture = (key: string) => thumb.addAt(scene.add.image(0, 0, key).setDisplaySize(px, px), 1);
  const showCells = () => thumb.addAt(cellsOf(scene, level, px, (color) => colors[color]), 1);
  const ready = pictureKey(level, !painted);
  if (mode === 'pale') showPicture(silhouette(scene, level, colors));
  else if (!level.image) showCells();
  else if (scene.textures.exists(ready)) showPicture(ready);
  else {
    void pictureTexture(scene, level, !painted).then((key) => {
      if (!thumb.active) return; // the screen was closed meanwhile
      if (key) showPicture(key);
      else showCells();
    });
  }
  return thumb;
}

/** One pixel per cell in its own color, a little lighter; stretched to size it blurs into a hint of the picture. */
function silhouette(scene: Phaser.Scene, level: LevelData, colors: number[]): string {
  const key = `pale:${level.id}`;
  if (scene.textures.exists(key)) return key;
  const n = level.size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!;
  const pale = palePalette(colors);
  fillVoids(parseGrid(level), n).forEach((c, i) => {
    g.fillStyle = `#${pale[c].toString(16).padStart(6, '0')}`;
    g.fillRect(i % n, Math.floor(i / n), 1, 1);
  });
  scene.textures.addCanvas(key, canvas);
  return key;
}

function cellsOf(
  scene: Phaser.Scene,
  level: LevelData,
  px: number,
  fill: (color: number) => number,
  only: (cell: number) => boolean = () => true,
  /** Left free around each cell, as a fraction of it. */
  gap = 0,
): Phaser.GameObjects.Graphics {
  const n = level.size;
  const c = px / n;
  const g = scene.add.graphics();
  fillVoids(parseGrid(level), n).forEach((color, i) => {
    const size = gap ? c * (1 - 2 * gap) : c + 0.4; // without a gap they overlap a little, against seams
    if (only(i)) g.fillStyle(fill(color), 1).fillRect(-px / 2 + ((i % n) + gap) * c, -px / 2 + (Math.floor(i / n) + gap) * c, size, size);
  });
  return g;
}

/** Small rounded label, e.g. the HARD badge. */
export function badge(scene: Phaser.Scene, x: number, y: number, label: string, fill: number, size = 15): Phaser.GameObjects.Container {
  const t = text(scene, 0, 0, label, size, '#ffffff');
  const w = t.width + 18;
  const h = size + 12;
  const g = scene.add.graphics();
  g.fillStyle(fill, 1);
  g.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  return scene.add.container(x, y, [g, t]).setDepth(DEPTH.hud);
}
