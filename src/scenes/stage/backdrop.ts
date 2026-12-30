import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Mood } from './mood';

/** Screen row (logical px) where the hills begin, just above the lower edge of the landscape card. */
export const HORIZON_Y = 104;
/** Half the width of the scenery: enough for very wide windows. */
const HALF_W = 3000;

/**
 * What lies behind the table: a pastel sky, soft rolling hills and the chapter's landmark, all flat
 * paper tones without light, texture or haze. Drawn in logical px (x right, y up from the horizon).
 */
export class Backdrop {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -2000, 2000);
  private scenery = new THREE.Group();
  private landmark = new THREE.Object3D();

  constructor() {
    this.scene.add(this.scenery);
  }

  /** `view` = the window in logical px; `horizon` = the row the hills stand on; `size` = landmark scale. */
  aim(view: { x: number; y: number; w: number; h: number }, horizon: number, size: number): void {
    const c = this.camera;
    c.left = view.x;
    c.right = view.x + view.w;
    c.top = -view.y;
    c.bottom = -(view.y + view.h);
    c.updateProjectionMatrix();
    this.scenery.position.y = -horizon;
    this.landmark.scale.setScalar(size);
  }

  setMood(m: Mood): void {
    this.scenery.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    this.scenery.clear();
    // Tall windows show more sky: one tone above the gradient.
    this.add(new THREE.PlaneGeometry(HALF_W * 2, 3000).translate(360, 2100, 0), m.sky[0], 0);
    const sky = new THREE.PlaneGeometry(HALF_W * 2, 620).translate(360, 310, 0);
    const top = new THREE.Color(m.sky[0]);
    const low = new THREE.Color(m.sky[1]);
    sky.setAttribute('color', new THREE.Float32BufferAttribute([top, top, low, low].flatMap((c) => c.toArray()), 3));
    this.add(sky, 0xffffff, 0, true);
    this.add(new THREE.CircleGeometry(58, 48).translate(560, 150, 0), m.sun, 1);

    this.landmark = new THREE.Object3D();
    this.landmark.position.set(m.landmark === 'fuji' ? 300 : 330, 0, 0);
    const mark = m.landmark === 'eiffel' ? eiffel() : m.landmark === 'mosque' ? mosque() : fuji(m.landmarkColor);
    const mesh = this.add(mark, m.landmark === 'fuji' ? 0xffffff : m.landmarkColor, 3, m.landmark === 'fuji');
    this.landmark.add(mesh);
    this.scenery.add(this.landmark);

    this.add(hills(46, 330, 0.4), m.hills[0], 2);
    this.add(hills(30, 420, 2.1), m.hills[1], 4);
    this.add(hills(14, 610, 4.4), m.hills[2], 5);
  }

  /** Later `order` covers earlier. */
  private add(g: THREE.BufferGeometry, color: number, order: number, vertexColors = false): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({ color, vertexColors, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    // Alpha 0: Post leaves these exact colors alone, like the board's (see Board).
    mat.onBeforeCompile = (s) => (s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, 0.);'));
    const mesh = new THREE.Mesh(g, mat);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.scenery.add(mesh);
    return mesh;
  }
}

/** Gentle waves, filled down to well below any screen. */
function hills(height: number, wave: number, phase: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-HALF_W, -4000);
  for (let x = -HALF_W; x <= HALF_W; x += 12) {
    s.lineTo(x, height * (1 + 0.55 * Math.sin(x / wave + phase) + 0.3 * Math.sin(x / (wave * 0.43) + phase * 2.3)));
  }
  s.lineTo(HALF_W, -4000);
  return new THREE.ShapeGeometry(s);
}

function eiffel(): THREE.BufferGeometry {
  // A four-sided lathe with the tower's exponential profile, plus its two decks.
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) profile.push(new THREE.Vector2(0.4 + 9.5 * Math.exp((-3.6 * i) / 24), (i / 24) * 46));
  return mergeGeometries([
    new THREE.LatheGeometry(profile, 4).toNonIndexed(),
    new THREE.CylinderGeometry(5.6, 5.9, 1.2, 4).translate(0, 9.4, 0).toNonIndexed(),
    new THREE.CylinderGeometry(3.1, 3.3, 1, 4).translate(0, 18.5, 0).toNonIndexed(),
  ])!.scale(4.4, 4.4, 4.4);
}

function mosque(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(30, 8, 16).translate(0, 4, 0),
    new THREE.SphereGeometry(8.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 11, 0),
    new THREE.CylinderGeometry(8.4, 8.8, 3.2, 24).translate(0, 9.5, 0),
    new THREE.SphereGeometry(5.4, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2).translate(-8.6, 7.6, 1),
    new THREE.SphereGeometry(5.4, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2).translate(8.6, 7.6, 1),
  ];
  for (const [x, h] of [[-23, 30], [-16.5, 34], [16.5, 34], [23, 30]]) {
    parts.push(new THREE.CylinderGeometry(0.62, 0.8, h, 10).translate(x, h / 2, 0));
    parts.push(new THREE.CylinderGeometry(1.15, 1, 0.7, 10).translate(x, h * 0.68, 0));
    parts.push(new THREE.ConeGeometry(0.85, 4.6, 10).translate(x, h + 2.2, 0));
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!.scale(5, 5, 5);
}

/** The mountain with its snow cap: two tones, concave slopes. */
function fuji(rock: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 1, 96, 40).translate(0, 0.5, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const [base, snow] = [new THREE.Color(rock), new THREE.Color(0xf8f6f8)];
  for (let i = 0; i < p.count; i++) {
    const [u, y] = [p.getX(i), p.getY(i)];
    p.setX(i, u * (26 + 330 * (1 - y) ** 1.75));
    p.setY(i, y * 210);
    const line = 0.66 + 0.05 * Math.sin(u * 17) + 0.03 * Math.sin(u * 41);
    colors.push(...(y > line ? snow : base).toArray());
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}
