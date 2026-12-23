import * as THREE from 'three';
import type { OceanSettings } from './settings';
import { buildSpectrum, type Spectrum } from './spectrum';

/**
 * GPU FFT ocean (Tessendorf). Every frame:
 *  1. evolve the initial spectrum h0(k) to time t and expand it into the eight spectra we need
 *     (height, two choppy displacements, two slopes, three displacement derivatives), packed two
 *     real fields per complex number into two RGBA targets;
 *  2. inverse-FFT all three cascades at once with Stockham radix-2 passes (rows, then columns);
 *  3. per cascade, assemble a displacement texture (dx, dy, dz, Jacobian) and a derivatives texture
 *     (slope x, slope z, persistent foam, surface curvature for caustics), both mip-mapped and tiling.
 */

const HEADER = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const QUAD_VERT = /* glsl */ `${HEADER}
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const SPECTRUM_FRAG = /* glsl */ `${HEADER}
uniform sampler2D uH0;
uniform vec3 uSizes;
uniform float uTime;
uniform int uN;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
// pack the spectra of two real fields as A + iB so one complex IFFT returns both
vec2 pack(vec2 a, vec2 b) { return vec2(a.x - b.y, a.y + b.x); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int c = p.x / uN;
  int n = p.x - c * uN;
  int m = p.y;
  float L = c == 0 ? uSizes.x : (c == 1 ? uSizes.y : uSizes.z);
  vec2 k = 6.28318530718 * vec2(float(n < uN / 2 ? n : n - uN), float(m < uN / 2 ? m : m - uN)) / L;
  float kl = length(k);
  if (kl < 1e-6) { outA = vec4(0.0); outB = vec4(0.0); return; }
  vec4 h0 = texelFetch(uH0, p, 0);
  float w = sqrt(9.81 * kl) * uTime;
  vec2 e = vec2(cos(w), sin(w));
  // h(k,t) = h0(k)·e^{-iωt} + conj(h0(-k))·e^{iωt}: waves travel along +k
  vec2 h = cmul(h0.xy, vec2(e.x, -e.y)) + cmul(vec2(h0.z, -h0.w), e);
  vec2 ih = vec2(-h.y, h.x);
  vec2 dx = ih * (k.x / kl), dz = ih * (k.y / kl);         // choppy displacement (sharpens crests)
  vec2 sx = ih * k.x, sz = ih * k.y;                        // slopes dy/dx, dy/dz
  vec2 dxx = h * (-k.x * k.x / kl), dzz = h * (-k.y * k.y / kl), dxz = h * (-k.x * k.y / kl);
  outA = vec4(pack(dx, h), pack(dz, sx));
  outB = vec4(pack(sz, dxx), pack(dzz, dxz));
}
`;

const BUTTERFLY_FRAG = /* glsl */ `${HEADER}
uniform sampler2D uA;
uniform sampler2D uB;
uniform int uN;
uniform int uSize;
uniform bool uHorizontal;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int idx = uHorizontal ? p.x % uN : p.y;
  int half_ = uSize / 2;
  int even = (idx / uSize) * half_ + idx % half_;
  ivec2 pe = p, po = p;
  if (uHorizontal) { int base = p.x - idx; pe.x = base + even; po.x = base + even + uN / 2; }
  else { pe.y = even; po.y = even + uN / 2; }
  float ang = 6.28318530718 * float(idx) / float(uSize);
  vec2 tw = vec2(cos(ang), sin(ang));
  vec4 ea = texelFetch(uA, pe, 0), oa = texelFetch(uA, po, 0);
  vec4 eb = texelFetch(uB, pe, 0), ob = texelFetch(uB, po, 0);
  outA = vec4(ea.xy + cmul(tw, oa.xy), ea.zw + cmul(tw, oa.zw));
  outB = vec4(eb.xy + cmul(tw, ob.xy), eb.zw + cmul(tw, ob.zw));
}
`;

const ASSEMBLE_FRAG = /* glsl */ `${HEADER}
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uPrev;
uniform int uN;
uniform int uCascade;
uniform float uSize;
uniform float uChop;
uniform float uDt;
uniform float uFoamThreshold;
uniform float uFoamGain;
uniform float uFoamDecay;
layout(location = 0) out vec4 outDisp;
layout(location = 1) out vec4 outDeriv;
ivec2 atlas(ivec2 q) { return ivec2((q.x + uN) % uN + uCascade * uN, (q.y + uN) % uN); }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uA, atlas(q), 0);
  vec4 b = texelFetch(uB, atlas(q), 0);
  float dxx = uChop * b.y, dzz = uChop * b.z, dxz = uChop * b.w;
  float J = (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;
  // slopes with respect to the displaced surface
  vec2 slope = vec2(a.w / max(0.25, 1.0 + dxx), b.x / max(0.25, 1.0 + dzz));
  // foam builds where the surface folds over and fades once the wave has passed
  float prev = texelFetch(uPrev, q, 0).z;
  float source = clamp((uFoamThreshold - J) * uFoamGain, 0.0, 1.0);
  float foam = max(prev * exp(-uDt / uFoamDecay), source);
  // surface curvature (Laplacian of height) focuses sunlight into caustics below
  float cell = uSize / float(uN);
  float lap = (texelFetch(uA, atlas(q + ivec2(1, 0)), 0).w - texelFetch(uA, atlas(q - ivec2(1, 0)), 0).w
             + texelFetch(uB, atlas(q + ivec2(0, 1)), 0).x - texelFetch(uB, atlas(q - ivec2(0, 1)), 0).x) / (2.0 * cell);
  outDisp = vec4(uChop * a.x, a.y, uChop * a.z, J);
  outDeriv = vec4(slope, foam, lap);
}
`;

export interface CascadeOutput {
  /** (dx, dy, dz, Jacobian) */
  displacement: THREE.IUniform<THREE.Texture | null>;
  /** (slope x, slope z, foam, curvature) */
  derivatives: THREE.IUniform<THREE.Texture | null>;
}

export class OceanSimulation {
  readonly outputs: CascadeOutput[];
  spectrum: Spectrum;
  private settings: OceanSettings;
  private readonly N: number;
  private h0Tex: THREE.DataTexture;
  private h0Data: Float32Array<ArrayBuffer>;
  private fft: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private cascades: { targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]; front: 0 | 1 }[];
  private quadScene = new THREE.Scene();
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private spectrumMat: THREE.RawShaderMaterial;
  private butterflyMat: THREE.RawShaderMaterial;
  private assembleMat: THREE.RawShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer, settings: OceanSettings) {
    this.settings = settings;
    const N = (this.N = settings.resolution);
    const C = settings.cascades.length;
    const exactType = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;

    this.spectrum = buildSpectrum(settings);
    this.h0Data = new Float32Array(N * C * N * 4);
    this.h0Data.set(this.spectrum.h0);
    this.h0Tex = new THREE.DataTexture(this.h0Data, N * C, N, THREE.RGBAFormat, THREE.FloatType);
    this.h0Tex.minFilter = this.h0Tex.magFilter = THREE.NearestFilter;
    this.h0Tex.needsUpdate = true;

    const fftTarget = () => new THREE.WebGLRenderTarget(N * C, N, {
      count: 2, type: exactType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
    this.fft = [fftTarget(), fftTarget()];

    const outTarget = () => new THREE.WebGLRenderTarget(N, N, {
      count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      generateMipmaps: true, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    });
    this.cascades = settings.cascades.map(() => ({ targets: [outTarget(), outTarget()] as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget], front: 0 as 0 | 1 }));
    this.outputs = this.cascades.map((c) => ({
      displacement: { value: c.targets[0].textures[0] },
      derivatives: { value: c.targets[0].textures[1] },
    }));

    const raw = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.spectrumMat = raw(SPECTRUM_FRAG, {
      uH0: { value: this.h0Tex },
      uSizes: { value: new THREE.Vector3(...settings.cascades.map((c) => c.size)) },
      uTime: { value: 0 },
      uN: { value: N },
    });
    this.butterflyMat = raw(BUTTERFLY_FRAG, { uA: { value: null }, uB: { value: null }, uN: { value: N }, uSize: { value: 2 }, uHorizontal: { value: true } });
    this.assembleMat = raw(ASSEMBLE_FRAG, {
      uA: { value: null }, uB: { value: null }, uPrev: { value: null },
      uN: { value: N }, uCascade: { value: 0 }, uSize: { value: 1 }, uChop: { value: settings.choppiness }, uDt: { value: 0 },
      uFoamThreshold: { value: settings.foam.threshold }, uFoamGain: { value: settings.foam.gain }, uFoamDecay: { value: settings.foam.decay },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.spectrumMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** Apply new settings. Spectrum-shaping changes rebuild h0 on the CPU (a few ms). */
  setSettings(settings: OceanSettings): void {
    this.settings = settings;
    this.spectrum = buildSpectrum(settings);
    this.h0Data.set(this.spectrum.h0);
    this.h0Tex.needsUpdate = true;
    const u = this.assembleMat.uniforms;
    u.uChop.value = settings.choppiness;
    u.uFoamThreshold.value = settings.foam.threshold;
    u.uFoamGain.value = settings.foam.gain;
    u.uFoamDecay.value = settings.foam.decay;
  }

  private pass(material: THREE.Material, target: THREE.WebGLRenderTarget) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.cam);
  }

  /** Advance the simulation. `time` is scene time in seconds (timeScale is applied here). */
  update(time: number, dt: number): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.autoClear = false;

    this.spectrumMat.uniforms.uTime.value = time * this.settings.timeScale;
    this.pass(this.spectrumMat, this.fft[0]);

    let src = 0;
    const bu = this.butterflyMat.uniforms;
    for (const horizontal of [true, false]) {
      bu.uHorizontal.value = horizontal;
      for (let size = 2; size <= this.N; size *= 2) {
        bu.uSize.value = size;
        bu.uA.value = this.fft[src].textures[0];
        bu.uB.value = this.fft[src].textures[1];
        this.pass(this.butterflyMat, this.fft[1 - src]);
        src = 1 - src;
      }
    }

    const au = this.assembleMat.uniforms;
    au.uA.value = this.fft[src].textures[0];
    au.uB.value = this.fft[src].textures[1];
    au.uDt.value = dt;
    this.cascades.forEach((c, i) => {
      const back = (1 - c.front) as 0 | 1;
      au.uCascade.value = i;
      au.uSize.value = this.settings.cascades[i].size;
      au.uPrev.value = c.targets[c.front].textures[1];
      this.pass(this.assembleMat, c.targets[back]);
      c.front = back;
      this.outputs[i].displacement.value = c.targets[back].textures[0];
      this.outputs[i].derivatives.value = c.targets[back].textures[1];
    });

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.h0Tex.dispose();
    this.fft.forEach((t) => t.dispose());
    this.cascades.forEach((c) => c.targets.forEach((t) => t.dispose()));
    [this.spectrumMat, this.butterflyMat, this.assembleMat].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
