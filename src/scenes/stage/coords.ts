import * as THREE from 'three';
import { GAME_H, GAME_W } from '../view/layout';

/**
 * The 2D layout (720×1280 logical px) stays the single source of positions. In 3D it lies on a
 * table seen from above at an angle: x = right, z = towards the player, y = up off the table.
 */
export const UNIT = 100; // logical px per world unit
/** Camera angle away from straight-down. More = more 3D, less = easier to read the board. */
export const TILT = (27 * Math.PI) / 180;
/** Stretching z cancels the foreshortening of the tilt, so board cells still look square. */
export const Z_STRETCH = 1 / Math.cos(TILT);

export const FOV = 30;
/** The camera looks at the middle of this screen row (logical px), from this far away. */
export const CAMERA_Y = 648;
export const CAMERA_DIST = GAME_H / 2 / UNIT / Math.tan((FOV * Math.PI) / 360);

export const worldX = (lx: number): number => (lx - GAME_W / 2) / UNIT;
export const worldZ = (ly: number): number => ((ly - GAME_H / 2) / UNIT) * Z_STRETCH;

/**
 * A place in the air where something held square to the camera appears in the middle of screen row `ly`: `lift`
 * world units nearer than the table. `scale` keeps its size in logical px what it is on the table.
 */
export function heldUp(ly: number, lift: number): { at: THREE.Vector3; toCamera: THREE.Vector3; scale: number } {
  const scale = (CAMERA_DIST - lift) / CAMERA_DIST;
  const toCamera = new THREE.Vector3(0, Math.cos(TILT), Math.sin(TILT));
  const up = new THREE.Vector3(0, Math.sin(TILT), -Math.cos(TILT));
  const at = new THREE.Vector3(0, 0, worldZ(CAMERA_Y)).addScaledVector(toCamera, lift).addScaledVector(up, ((CAMERA_Y - ly) / UNIT) * scale);
  return { at, toCamera, scale };
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The 3D canvas fills the whole window while the UI canvas is letterboxed inside it. This is the
 * window expressed in logical px, for PerspectiveCamera.setViewOffset: the 720×1280 frame keeps
 * lining up with the UI and the scene simply continues into the letterbox.
 */
export function windowInLogicalPx(ui: Rect, winW: number, winH: number): { x: number; y: number; w: number; h: number } {
  const s = ui.width / GAME_W || 1;
  return { x: -ui.left / s, y: -ui.top / s, w: winW / s, h: winH / s };
}
