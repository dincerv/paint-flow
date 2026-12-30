import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameState, Landing } from '../../core';
import { QUEUE_ROW, QUEUE_VISIBLE, QUEUE_Y, STATUS_Y, TRAY_Y, GAME_W, type Layout } from '../view/layout';
import { mix, THEME } from '../view/theme';
import { worldX, worldZ, Z_STRETCH } from './coords';
import { dashedOutline, slab, type Opening } from './shapes';

/** Bottom edge of the landscape, which lies on the table like a postcard (logical px). */
const CARD_Y = 128;
/** Height of the floor of the tray slots and queue lanes, which are cut into the table. */
export const WELL_FLOOR = -0.16;

/** The walnut table: tray slots and queue lanes are cut into it, the belt-capacity lamps lie on it. */
export class Table {
  readonly group = new THREE.Group();
  private lamps: THREE.InstancedMesh;
  /** Outline around the tray that breathes when the last slot is near. */
  private alarm: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Per tray slot: a faint dashed outline with a dot while a bucket on the belt is going to come back to it. */
  private marks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private reserved = new Set<number>();

  constructor(s: GameState, layout: Layout) {
    const matte = (color: number) => new THREE.MeshLambertMaterial({ color });
    const add = <M extends THREE.Material | THREE.Material[]>(g: THREE.BufferGeometry, mat: M, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    };

    // Everything that is cut out of the table top.
    const slots = s.tray.length;
    const cols = s.queue.length;
    const wells: Opening[] = [];
    for (let i = 0; i < slots; i++) {
      const p = layout.trayPos(i, slots);
      wells.push({ x: worldX(p.x), z: worldZ(p.y), w: 0.75, d: 0.78, r: 0.19 });
    }
    const top = QUEUE_Y - 50;
    const bottom = QUEUE_Y + (QUEUE_VISIBLE - 1) * QUEUE_ROW + 54;
    for (let c = 0; c < cols; c++) {
      wells.push({ x: worldX(layout.queueColumnX(c, cols)), z: worldZ((top + bottom) / 2), w: 0.96, d: ((bottom - top) / 100) * Z_STRETCH, r: 0.32 });
    }

    const far = worldZ(-1200); // beyond the top of any screen: the landscape card covers it
    const near = 11;
    const mid = (near + far) / 2;
    const cut = wells.map((o) => ({ ...o, z: (o.z ?? 0) - mid }));
    add(slab(60, near - far, 0.7, 0.6, 0.035, cut), [walnut(), matte(THEME.walnutSide)], 0, -0.6, mid); // wide enough for any window
    const [floorTop, floorBottom] = [worldZ(TRAY_Y - 60), worldZ(bottom + 20)];
    add(new THREE.PlaneGeometry(12, floorBottom - floorTop).rotateX(-Math.PI / 2), matte(THEME.well), 0, WELL_FLOOR, (floorTop + floorBottom) / 2).castShadow = false;
    // Where buckets stand in the lanes, they left a faint print. An empty lane does not look unfinished.
    const print = new THREE.CircleGeometry(0.23, 40).rotateX(-Math.PI / 2);
    const rim = new THREE.RingGeometry(0.23, 0.252, 40).rotateX(-Math.PI / 2);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < QUEUE_VISIBLE; r++) {
        const p = layout.queuePos(c, r, cols);
        add(print, matte(THEME.print), worldX(p.x), WELL_FLOOR + 0.004, worldZ(p.y)).castShadow = false;
        add(rim, matte(THEME.printRim), worldX(p.x), WELL_FLOOR + 0.004, worldZ(p.y)).castShadow = false;
      }
    }
    const brass = matte(THEME.brass);
    for (const o of wells) {
      add(slab(o.w + 0.07, o.d + 0.07, o.r + 0.035, 0.018, 0.006, { w: o.w + 0.012, d: o.d + 0.012, r: o.r }), brass, o.x, 0, o.z).castShadow = false;
    }

    const trayW = wells[slots - 1].x! - wells[0].x! + 0.75;
    this.alarm = add(
      slab(trayW + 0.3, 1.02, 0.34, 0.03, 0.01, { w: trayW + 0.15, d: 0.88, r: 0.27 }),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      0, 0.005, wells[0].z,
    );
    this.alarm.castShadow = this.alarm.receiveShadow = false;

    const dot = new THREE.CircleGeometry(0.085, 24).rotateX(-Math.PI / 2);
    dot.deleteAttribute('normal').deleteAttribute('uv');
    const dashed = mergeGeometries([dashedOutline(0.5, 0.5, 0.13, 0.034, 14), dot])!;
    for (let i = 0; i < slots; i++) {
      // On the floor of the slot, a little back: the near wall hides the front of it.
      const mark = add(dashed, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), wells[i].x, WELL_FLOOR + 0.012, wells[i].z! - 0.04);
      mark.castShadow = mark.receiveShadow = false;
      this.marks.push(mark);
    }

    // A small arrow above each lane, pointing at the belt.
    const arrow = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.075, 0), new THREE.Vector2(0.075, 0), new THREE.Vector2(0, 0.085)])).rotateX(-Math.PI / 2);
    for (let c = 0; c < cols; c++) add(arrow, brass, worldX(layout.queueColumnX(c, cols)), 0.006, worldZ(top - 10)).castShadow = false;

    // Capacity lamps: a ring per place on the belt, filled while it is in use.
    const at = new THREE.Matrix4();
    const flat = (r: number) => new THREE.CylinderGeometry(r, r, 0.02, 24);
    this.lamps = new THREE.InstancedMesh(flat(0.066), new THREE.MeshBasicMaterial({ color: 0xffffff }), s.beltCapacity);
    const rings = new THREE.InstancedMesh(flat(0.098), new THREE.MeshBasicMaterial({ color: THEME.cream }), s.beltCapacity);
    for (let i = 0; i < s.beltCapacity; i++) {
      const x = worldX(GAME_W / 2 - 40 + i * 27);
      rings.setMatrixAt(i, at.makeTranslation(x, 0.01, worldZ(STATUS_Y)));
      this.lamps.setMatrixAt(i, at.makeTranslation(x, 0.022, worldZ(STATUS_Y)));
    }
    this.group.add(rings, this.lamps);
  }

  /** Mark the slots that buckets on the belt will come back to, in the color of the bucket. */
  reserve(landings: readonly Landing[], palette: number[]): void {
    this.reserved = new Set(landings.map((l) => l.slot));
    // Mixed with cream, so dark paint shows on the dark floor too.
    for (const l of landings) this.marks[l.slot]?.material.color.set(mix(palette[l.color], THEME.cream, 0.45));
  }

  /** `alarm`: 0 = fine, 1 = the tray is about to be full, 2 = full. */
  update(s: GameState, timeMs: number, beltFlash: boolean, alarm: 0 | 1 | 2): void {
    const used = s.belt.length + s.launching.length;
    const c = new THREE.Color();
    for (let i = 0; i < s.beltCapacity; i++) {
      this.lamps.setColorAt(i, c.set(i >= used ? THEME.well : beltFlash ? THEME.full : THEME.cream));
    }
    this.lamps.instanceColor!.needsUpdate = true;

    this.marks.forEach((m, i) => {
      const goal = this.reserved.has(i) && !s.tray[i] && s.status === 'playing' ? 0.6 + 0.12 * Math.sin(timeMs / 420) : 0;
      m.material.opacity += (goal - m.material.opacity) * 0.18;
      m.visible = m.material.opacity > 0.01;
    });

    const level = s.status === 'won' ? 0 : alarm;
    const { material } = this.alarm;
    const breath = 0.5 + 0.5 * Math.sin(timeMs / (level === 2 ? 190 : 420));
    const goal = level === 0 ? 0 : level === 1 ? 0.4 + 0.45 * breath : 0.6 + 0.4 * breath;
    material.opacity += (goal - material.opacity) * 0.2;
    if (level) material.color.set(level === 1 ? THEME.warn : THEME.full);
    this.alarm.visible = material.opacity > 0.01;
  }
}

/** The window in logical px (x, y, width, height) and the drawing buffer. Kept up to date by the Stage. */
export const SCREEN = { uView: { value: new THREE.Vector4(0, 0, 1, 1) }, uRes: { value: new THREE.Vector2(1, 1) } };

/**
 * Smooth matte walnut: lighter in the middle, darker towards the edges, with a barely visible soft figure.
 * The landscape lies on it like a postcard: inside its outline the table is left out, along it runs a thin cream
 * and brass border, and it casts a soft shadow. That happens in screen space, so it fits every window.
 */
function walnut(): THREE.Material {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, SCREEN, {
      uMid: { value: new THREE.Color(THEME.walnut) },
      uEdge: { value: new THREE.Color(THEME.walnutEdge) },
      uCream: { value: new THREE.Color(THEME.cream) },
      uGold: { value: new THREE.Color(THEME.gold) },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTable;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTable = (modelMatrix * vec4(position, 1.)).xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vTable; uniform vec3 uMid, uEdge, uCream, uGold; uniform vec4 uView; uniform vec2 uRes;
        // Distance to the outline of the landscape card, negative inside.
        float card(vec2 p){
          vec2 q = abs(p - vec2(uView.x + uView.z * .5, ${CARD_Y}. - 2000.)) - vec2(uView.z * .5, 2000.) + 30.;
          return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 30.;
        }`)
      .replace('#include <color_fragment>', `
        vec2 px = uView.xy + vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uView.zw;
        float d = card(px), soft = uView.z / uRes.x; // logical px per pixel
        if (d < -8.5) discard;
        float flow = vTable.y * 2.6 + 1.1 * sin(vTable.x * .45 + vTable.y * .5) + .6 * sin(vTable.x * .21 - vTable.y * .9);
        diffuseColor.rgb = mix(uMid, uEdge, smoothstep(.25, 1.1, length(vTable / vec2(4.6, 8.))));
        diffuseColor.rgb *= 1. + .035 * sin(flow) + .02 * sin(flow * 2.7 + 1.);
        diffuseColor.rgb *= 1. - .62 * smoothstep(30., 0., card(px - vec2(5., 8.)));`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        // Alpha 0: exact colors, like the landscape's own (see Post).
        vec3 border = mix(uGold, uCream, smoothstep(-soft, soft, d + 6.5));
        gl_FragColor = mix(vec4(border, 0.), gl_FragColor, smoothstep(-soft, soft, d));`);
  };
  return mat;
}
