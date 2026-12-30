import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Quality } from './quality';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, unknown> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });

/** Ambient occlusion from the depth buffer alone (normals are rebuilt from depth), at half resolution. */
const AO_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform highp sampler2D tDepth; uniform mat4 invProj; uniform vec2 texel; uniform float radius; uniform float pxPerUnit;
  vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = invProj * vec4(vec3(uv, d) * 2. - 1., 1.); return p.xyz / p.w; }
  void main(){
    float d = texture2D(tDepth, vUv).r;
    if (d >= 1.) { gl_FragColor = vec4(1., 0., 0., 1.); return; }
    vec3 p = viewPos(vUv);
    vec3 r = viewPos(vUv + vec2(texel.x, 0.)) - p, l = p - viewPos(vUv - vec2(texel.x, 0.));
    vec3 t = viewPos(vUv + vec2(0., texel.y)) - p, b = p - viewPos(vUv - vec2(0., texel.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float reach = radius * pxPerUnit / -p.z, sum = 0.;
    for (int i = 0; i < SAMPLES; i++) {
      float a = (float(i) + noise) / float(SAMPLES), th = a * 6.2831853 * 3. + noise * 6.2831853;
      vec3 v = viewPos(vUv + vec2(cos(th), sin(th)) * texel * reach * a) - p;
      float vv = dot(v, v), f = max(radius * radius - vv, 0.) / (radius * radius);
      sum += f * f * max(0., (dot(v, n) - .012) / sqrt(vv + 1e-4));
    }
    gl_FragColor = vec4(clamp(1. - 2.4 * sum / float(SAMPLES), 0., 1.), -p.z / 60., 0., 1.);
  }`;

/** 4×4 box blur that stops at depth edges; hides the sample noise. */
const AO_BLUR_FRAG = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tAo; uniform vec2 texel;
  void main(){
    vec2 c = texture2D(tAo, vUv).rg; float s = 0., w = 0.;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      vec2 q = texture2D(tAo, vUv + (vec2(x, y) - 1.5) * texel).rg;
      float k = max(1e-3, 1. - abs(q.g - c.g) * 400.); s += q.r * k; w += k;
    }
    gl_FragColor = vec4(s / w, c.g, 0., 1.);
  }`;

/** Everything that happens once per screen pixel, merged into a single pass. */
const FINAL_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene, tAo;
  uniform float dim, flash; uniform vec4 uiRect; uniform vec2 res;
  // Highlight roll-off of Khronos PBR Neutral: colors stay exactly as they are until they get very bright.
  vec3 neutral(vec3 c){
    float p = max(c.r, max(c.g, c.b)); if (p < .76) return c;
    float d = .24, np = 1. - d * d / (p + d - .76); c *= np / p;
    return mix(c, vec3(np), 1. - 1. / (.15 * (p - np) + 1.));
  }
  vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
  void main(){
    // Alpha 0 = board tiles, 1 = everything else. Tiles already are the picture's exact colors.
    vec4 scene = texture2D(tScene, vUv);
    vec3 c = scene.rgb; float lit = clamp(scene.a, 0., 1.);
    #ifdef USE_AO
      float ao = texture2D(tAo, vUv).r;
      c *= mix(vec3(.5, .47, .48), vec3(1.), mix(1., ao, lit));
    #endif
    c *= 1. + flash;
    c = clamp(srgb(mix(c, neutral(c), lit)), 0., 1.);
    // The UI canvas dims itself behind dialogs; continue that dim into the letterbox around it.
    vec2 px = vec2(vUv.x, 1. - vUv.y) * res;
    float inside = step(uiRect.x, px.x) * step(px.x, uiRect.z) * step(uiRect.y, px.y) * step(px.y, uiRect.w);
    c = mix(c, vec3(.23, .18, .15), dim * .5 * (1. - inside));
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
    gl_FragColor = vec4(c, 1.);
  }`;

const colorTarget = (samples: number) =>
  new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
const plainTarget = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });

/** Scene target → soft contact shadows (ambient occlusion) → tone map → screen. */
export class Post {
  readonly scene: THREE.WebGLRenderTarget;
  private ao = plainTarget();
  private aoBlur = plainTarget();
  private quad = new FullScreenQuad();
  private mAo: THREE.ShaderMaterial;
  private mAoBlur = pass(AO_BLUR_FRAG, { tAo: { value: null }, texel: { value: new THREE.Vector2() } });
  private mFinal: THREE.ShaderMaterial;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private q: Quality,
  ) {
    this.scene = colorTarget(q.msaa);
    this.mAo = pass(
      AO_FRAG,
      {
        tDepth: { value: this.scene.depthTexture },
        invProj: { value: new THREE.Matrix4() },
        texel: { value: new THREE.Vector2() },
        radius: { value: 0.42 },
        pxPerUnit: { value: 1 },
      },
      { SAMPLES: Math.max(1, q.aoSamples) },
    );
    this.mFinal = pass(
      FINAL_FRAG,
      {
        tScene: { value: this.scene.texture },
        tAo: { value: this.aoBlur.texture },
        dim: { value: 0 },
        flash: { value: 0 },
        uiRect: { value: new THREE.Vector4() },
        res: { value: new THREE.Vector2() },
      },
      q.aoSamples > 0 ? { USE_AO: '' } : {},
    );
  }

  /** `ui` = the UI canvas in CSS px, `w`/`h` = drawing buffer, `cssW`/`cssH` = window. */
  setSize(w: number, h: number, cssW: number, cssH: number, ui: { left: number; top: number; width: number; height: number }): void {
    this.scene.setSize(w, h);
    this.ao.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.aoBlur.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.mFinal.uniforms.res.value.set(cssW, cssH);
    this.mFinal.uniforms.uiRect.value.set(ui.left, ui.top, ui.left + ui.width, ui.top + ui.height);
  }

  render(camera: THREE.PerspectiveCamera, opts: { dim: number; flash: number }): void {
    const { width: w, height: h } = this.scene;
    if (this.q.aoSamples > 0) {
      const u = this.mAo.uniforms;
      u.invProj.value.copy(camera.projectionMatrixInverse);
      u.texel.value.set(1 / w, 1 / h);
      u.pxPerUnit.value = (camera.projectionMatrix.elements[5] * h) / 2;
      this.draw(this.mAo, this.ao);
      this.mAoBlur.uniforms.tAo.value = this.ao.texture;
      this.mAoBlur.uniforms.texel.value.set(2 / w, 2 / h);
      this.draw(this.mAoBlur, this.aoBlur);
    }

    const f = this.mFinal.uniforms;
    f.dim.value = opts.dim;
    f.flash.value = opts.flash;
    this.draw(this.mFinal, null);
  }

  dispose(): void {
    for (const t of [this.scene, this.ao, this.aoBlur]) t.dispose();
    for (const m of [this.mAo, this.mAoBlur, this.mFinal]) m.dispose();
    this.quad.dispose();
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }
}
