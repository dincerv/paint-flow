import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { MapScene } from './scenes/MapScene';
import { GAME_H, GAME_W, RENDER_SCALE } from './scenes/view/layout';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_W * RENDER_SCALE,
  height: GAME_H * RENDER_SCALE,
  transparent: true, // the 3D stage shows through
  audio: { noAudio: true }, // see utils/feedback.ts
  disableContextMenu: true, // a long press is a game control
  // Whole CSS px, so the dim behind dialogs meets that of the stage around the UI canvas without a gap.
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, autoRound: true },
  scene: [BootScene, MapScene, GameScene],
});
