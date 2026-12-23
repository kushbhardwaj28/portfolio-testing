import * as THREE from 'three';
import { HORIZON, SKY_MID, SKY_TOP } from '../palette';
import type { CascadeOutput } from './OceanSimulation';

/**
 * Infinite ocean geometry: one grid that follows the camera, with cells that grow smoothly from
 * ~0.2 m under the camera to tens of metres at the horizon (radius R(r) = Rmax·sinh(B·r)/sinh(B)).
 * Being a single mesh it has no seams or T-junctions between LOD levels; each vertex samples the
 * cascades at a mip level matched to its own cell size, so distant geometry never aliases.
 */
function gradedGrid(cells: number, radius: number, centreSpacing: number): THREE.BufferGeometry {
  const dr = 2 / cells;
  const target = centreSpacing / (radius * dr); // = B / sinh(B)
  let lo = 0.01, hi = 30;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (mid / Math.sinh(mid) > target) lo = mid; else hi = mid; }
  const B = (lo + hi) / 2, sB = Math.sinh(B);
  const R = (r: number) => (radius * Math.sinh(B * r)) / sB;
  const spacingAt = (r: number) => ((radius * B * Math.cosh(B * r)) / sB) * dr;

  const verts = cells + 1;
  const pos = new Float32Array(verts * verts * 3);
  const spacing = new Float32Array(verts * verts);
  for (let j = 0; j < verts; j++) {
    for (let i = 0; i < verts; i++) {
      const u = -1 + i * dr, v = -1 + j * dr;
      const r = Math.max(Math.abs(u), Math.abs(v));
      const s = r > 0 ? R(r) / r : (radius * B) / sB;
      const o = j * verts + i;
      pos[o * 3] = u * s;
      pos[o * 3 + 2] = v * s;
      spacing[o] = spacingAt(r);
    }
  }
  const idx = new Uint32Array(cells * cells * 6);
  let k = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * verts + i, b = a + 1, c = a + verts, d = c + 1;
      idx.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSpacing', new THREE.BufferAttribute(spacing, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const COMMON = /* glsl */ `
uniform sampler2D uDisp0; uniform sampler2D uDisp1; uniform sampler2D uDisp2;
uniform sampler2D uDeriv0; uniform sampler2D uDeriv1; uniform sampler2D uDeriv2;
uniform vec3 uSizes;
uniform float uN;
uniform vec3 uFadeNear;
uniform vec3 uFadeFar;
vec2 tileUv(vec2 xz, float L) { return xz / L + 0.5 / uN; }
// local water simulation around the boat (ripples + foam), see HullInteraction.ts
uniform sampler2D uInter;
uniform vec2 uInterCenter;
uniform float uInterSize;
vec2 interUv(vec2 xz) { return (xz - uInterCenter) / uInterSize + 0.5; }
float interMask(vec2 uv) { vec2 e = abs(uv - 0.5) * 2.0; return 1.0 - smoothstep(0.8, 0.98, max(e.x, e.y)); }
`;

const vertexShader = /* glsl */ `
${COMMON}
attribute float aSpacing;
varying vec3 vW;
varying vec2 vXZ;
varying float vH;
varying float vViewZ;
vec3 cascade(sampler2D t, vec2 xz, float L, float spacing, float fade) {
  // pick the mip whose texels are about as large as this vertex's cell
  float lod = log2(max(spacing * uN / L, 1.0));
  return textureLod(t, tileUv(xz, L), lod).xyz * fade;
}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float d = length(w.xz - cameraPosition.xz);
  vec3 f = 1.0 - smoothstep(uFadeNear, uFadeFar, vec3(d));
  vec3 D = cascade(uDisp0, w.xz, uSizes.x, aSpacing, f.x)
         + cascade(uDisp1, w.xz, uSizes.y, aSpacing, f.y)
         + cascade(uDisp2, w.xz, uSizes.z, aSpacing, f.z);
  vec2 iuv = interUv(w.xz);
  D.y += textureLod(uInter, iuv, 0.0).r * interMask(iuv);
  vXZ = w.xz;
  w.xyz += D;
  vH = D.y;
  vW = w.xyz;
  vec4 mv = viewMatrix * w;
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
${COMMON}
uniform float uTime;
uniform float uHs;
uniform float uSurfaceFoam;
uniform float uUnderwater; // 1 when the camera is below the actual wave surface above it
// refraction: the scene rendered without the water, plus its depth
uniform sampler2D uRefrColor;
uniform sampler2D uRefrDepth;
uniform float uRefract;   // 0 disables (e.g. while underwater)
uniform vec2 uResolution; // drawing-buffer size in pixels (gl_FragCoord space)
uniform float uNear;
uniform float uFar;
uniform vec3 uAbsorb;     // per-channel absorption per metre of water
uniform vec3 uBoat; // x, z, yaw
uniform vec3 uSun;  // direction toward the sun (or moon)
uniform vec3 uGlint; // colour of its reflection
uniform vec3 deepc; uniform vec3 sss; uniform vec3 hor; uniform vec3 mid; uniform vec3 top;
uniform vec3 below; uniform vec3 belowDeep;
varying vec3 vW;
varying vec2 vXZ;
varying float vH;
varying float vViewZ;
#include <packing>

float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.03 + 3.1) * 0.3 + vnoise(p * 4.11 + 7.7) * 0.2; }
// half-width profile of the hull along its length (matches boat.ts)
float prof(float t) { if (t < 0.45) return 0.72 + 0.28 * sin(t / 0.45 * 1.5708); return pow(max(cos((t - 0.45) / 0.55 * 1.5708), 0.0), 0.75); }
vec3 skyColour(float y) {
  float ry = max(y, 0.0);
  vec3 c = mix(mix(hor, mid, 0.45), mid, smoothstep(0.0, 0.22, ry));
  return mix(c, top, smoothstep(0.22, 0.7, ry));
}

void main() {
  // sample every cascade before any discard so mip selection stays well defined
  vec4 d0 = texture(uDeriv0, tileUv(vXZ, uSizes.x));
  vec4 d1 = texture(uDeriv1, tileUv(vXZ, uSizes.y));
  vec4 d2 = texture(uDeriv2, tileUv(vXZ, uSizes.z));
  vec2 iuv = interUv(vXZ);
  float im = interMask(iuv);
  float ic = 1.0 / 256.0;
  vec4 it = texture(uInter, iuv);
  vec2 islope = vec2(texture(uInter, iuv + vec2(ic, 0.0)).r - texture(uInter, iuv - vec2(ic, 0.0)).r,
                     texture(uInter, iuv + vec2(0.0, ic)).r - texture(uInter, iuv - vec2(0.0, ic)).r) / (2.0 * ic * uInterSize) * im;
  float fn = fbm(vXZ * 0.9 + uTime * vec2(0.05, 0.02));
  float fn2 = fbm(vXZ * 3.7 - uTime * vec2(0.12, 0.04));

  float dist = length(cameraPosition - vW);
  vec2 slope = d0.xy + d1.xy + d2.xy * 0.7 + islope;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  // calm the normals toward the horizon, where a pixel spans many waves
  n = normalize(mix(vec3(0.0, 1.0, 0.0), n, 0.55 + 0.45 * (1.0 - smoothstep(80.0, 700.0, dist))));

  // boat-local coordinates: keep water out of the hull and churn foam along it
  vec2 dB = vW.xz - uBoat.xy; float cr = cos(uBoat.z); float sr = sin(uBoat.z);
  float lx = dB.x * cr - dB.y * sr; float lz = dB.x * sr + dB.y * cr;
  float hw = 0.92 * 1.25 * prof(clamp(lx / 6.0 + 0.5, 0.0, 1.0)) + 0.02;
  float sd = max(abs(lz) - hw, abs(lx) - 3.02);
  if (sd < -0.02) discard;

  // foam: Jacobian whitecaps (persisting as they decay), broken up and left as lacy residue
  // ripples are too small to break, so only the swell and wave bands make whitecaps
  float jf = clamp(d0.z * 0.8 + d1.z, 0.0, 1.0);
  float lace = smoothstep(0.35, 0.75, fn2 * 0.7 + fn * 0.5);
  float whitecap = jf * mix(0.5, 1.0, lace);
  float residue = smoothstep(0.05, 0.45, jf) * smoothstep(0.55, 0.8, fn2) * uSurfaceFoam;
  // foam churned up where the water meets the boat and bobber, broken into bubbly patches
  float churn = clamp(it.b * im, 0.0, 1.0);
  float bubbles = smoothstep(0.2, 0.7, fn2 * 0.8 + fbm(vXZ * 9.0 + uTime * vec2(0.3, -0.2)) * 0.5);
  float contact = (1.0 - smoothstep(0.0, 0.05, sd)) * 0.35;   // thin wet line right at the hull
  float boatFoam = max(churn * mix(0.35, 1.0, bubbles) * smoothstep(0.02, 0.25, churn), contact);
  float fadeFoam = 1.0 - smoothstep(150.0, 600.0, dist);
  float foam = clamp(max(max(whitecap, residue) * fadeFoam, boatFoam), 0.0, 1.0);
  vec3 foamCol = vec3(0.93, 0.97, 0.98);

  vec3 v = normalize(cameraPosition - vW);
  // Shade each pixel by which side of the drawn surface it is seen from: grid triangles face up, so a
  // back face is water seen from below. This follows the actual GPU waves exactly, even when the
  // camera sits right at the waterline with crests above it.
  if (gl_FrontFacing) {
    float NdV = max(dot(n, v), 0.0);
    float F = min(0.72, 0.02 + 0.98 * pow(1.0 - NdV, 5.0));
    vec3 r = reflect(-v, n);
    // refraction: look through the surface, bent by the wave normals, and dim and tint what is seen by
    // the thickness of water in between (reds are absorbed first, then everything fades to deep blue)
    vec3 base = deepc * 0.85;
    if (uRefract > 0.5) {
      vec2 suv = gl_FragCoord.xy / uResolution;
      vec2 duv = suv + n.xz * vec2(1.0, -1.0) * 0.06 / max(1.0, vViewZ * 0.15);
      float sceneZ = -perspectiveDepthToViewZ(texture(uRefrDepth, duv).x, uNear, uFar);
      if (sceneZ < vViewZ) { duv = suv; sceneZ = -perspectiveDepthToViewZ(texture(uRefrDepth, duv).x, uNear, uFar); }
      float thickness = max(sceneZ - vViewZ, 0.0);
      vec3 seen = texture(uRefrColor, duv).rgb;
      vec3 trans = exp(-uAbsorb * thickness);
      base = mix(base, seen * mix(vec3(1.0), sss, 0.35), trans);
    }
    vec3 col = mix(base, skyColour(r.y), F);

    // subsurface scattering: sunlight passing through the thin tops of crests glows teal,
    // strongest when looking toward the sun
    vec2 sunH = normalize(uSun.xz);
    vec2 viewH = normalize(-v.xz + 1e-5);
    float back = pow(clamp(dot(viewH, sunH), 0.0, 1.0), 3.0);
    float crest = clamp(vH / max(0.5 * uHs, 0.05), 0.0, 1.6);
    float thin = pow(1.0 - clamp(dot(n, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 0.5);
    float sssAmt = (crest * crest * (0.25 + 0.75 * back) * 0.5 + thin * back * 0.25) * (1.0 - F);
    col += sss * sssAmt;

    float sp = max(dot(r, uSun), 0.0);
    col += uGlint * (pow(sp, 900.0) * 1.2 + pow(sp, 90.0) * 0.05) * (1.0 - smoothstep(40.0, 260.0, dist));
    col = mix(col, mix(mix(hor, mid, 0.5), deepc, 0.25), smoothstep(150.0, 1300.0, dist) * 0.55);
    col = mix(col, foamCol, foam);
    gl_FragColor = vec4(col, 1.0);
  } else {
    // from below: refract the view through the surface (Snell's window), total internal reflection outside it
    vec3 I = -v;
    vec3 nd = -n;
    vec3 T = refract(I, nd, 1.333);
    float cosI = clamp(dot(-I, nd), 0.0, 1.0);
    float R0 = 0.02;
    float Fr = dot(T, T) < 1e-4 ? 1.0 : R0 + (1.0 - R0) * pow(1.0 - cosI, 5.0);
    vec3 window = skyColour(T.y) * 1.15 + uGlint * pow(max(dot(normalize(T), uSun), 0.0), 400.0) * 0.25;
    vec3 col = mix(window * below, belowDeep, clamp(Fr, 0.0, 1.0));
    col = mix(col, foamCol, foam * 0.8);
    gl_FragColor = vec4(col, min(1.0, exp(-dist / 16.0) * 0.9 + foam * 0.5 * exp(-dist / 40.0)));
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface OceanSurfaceOptions {
  outputs: CascadeOutput[];
  sizes: [number, number, number];
  resolution: number;
  significantHeight: () => number;
  surfaceFoam: number;
  sun: THREE.Vector3;
}

export class OceanSurface {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor(private opts: OceanSurfaceOptions) {
    const [o0, o1, o2] = opts.outputs;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      // write depth so the nearest stretch of surface hides wave backs and farther water behind it
      depthWrite: true,
      side: THREE.DoubleSide,
      uniforms: {
        uDisp0: o0.displacement, uDisp1: o1.displacement, uDisp2: o2.displacement,
        uDeriv0: o0.derivatives, uDeriv1: o1.derivatives, uDeriv2: o2.derivatives,
        uSizes: { value: new THREE.Vector3(...opts.sizes) },
        uN: { value: opts.resolution },
        // each cascade's geometry fades out with distance (normals carry on, mip-filtered)
        uFadeNear: { value: new THREE.Vector3(500, 120, 20) },
        uFadeFar: { value: new THREE.Vector3(1100, 260, 55) },
        uTime: { value: 0 },
        uHs: { value: opts.significantHeight() },
        uSurfaceFoam: { value: opts.surfaceFoam },
        uUnderwater: { value: 0 },
        uRefrColor: { value: null },
        uRefrDepth: { value: null },
        uRefract: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 1500 },
        uAbsorb: { value: new THREE.Vector3(0.9, 0.32, 0.22) },
        uBoat: { value: new THREE.Vector3() },
        uInter: { value: null },
        uInterCenter: { value: new THREE.Vector2() },
        uInterSize: { value: 1 },
        uSun: { value: opts.sun },
        uGlint: { value: new THREE.Color(0xfff2d9) },
        deepc: { value: new THREE.Color(0x15536f) },
        sss: { value: new THREE.Color(0x3cc7b8) },
        hor: { value: new THREE.Color(HORIZON) },
        mid: { value: new THREE.Color(SKY_MID) },
        top: { value: new THREE.Color(SKY_TOP) },
        below: { value: new THREE.Color(0xa6e2ec) },
        belowDeep: { value: new THREE.Color(0x2a7f98) },
      },
      vertexShader,
      fragmentShader,
    });
    this.mesh = new THREE.Mesh(gradedGrid(320, 1600, 0.22), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Recolour the water for the time of day. */
  setColors(c: { deep: THREE.Color; glow: THREE.Color; horizon: THREE.Color; skyMid: THREE.Color; skyTop: THREE.Color; glint: THREE.Color }): void {
    const u = this.material.uniforms;
    u.deepc.value.copy(c.deep);
    u.sss.value.copy(c.glow);
    u.hor.value.copy(c.horizon);
    u.mid.value.copy(c.skyMid);
    u.top.value.copy(c.skyTop);
    u.uGlint.value.copy(c.glint);
  }

  /** Scene colour and depth rendered without the water, for refraction (null disables it). */
  setRefraction(target: THREE.WebGLRenderTarget | null, camera: THREE.PerspectiveCamera, drawingBuffer: THREE.Vector2): void {
    const u = this.material.uniforms;
    u.uRefract.value = target ? 1 : 0;
    if (!target) return;
    u.uRefrColor.value = target.texture;
    u.uRefrDepth.value = target.depthTexture;
    // the target may be smaller than the screen; screen UVs come from the full drawing buffer
    u.uResolution.value.copy(drawingBuffer);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
  }

  /** Hook up the boat's local water simulation. */
  setInteraction(state: THREE.IUniform<THREE.Texture | null>, center: THREE.Vector2, size: number): void {
    const u = this.material.uniforms;
    u.uInter = state;
    u.uInterCenter.value = center;
    u.uInterSize.value = size;
  }

  update(time: number, camera: THREE.Camera, boat: { x: number; z: number; yaw: number }, surfaceFoam: number, underwater: boolean): void {
    // follow the camera in 2 m steps so the grid never swims under the waves
    this.mesh.position.set(Math.round(camera.position.x / 2) * 2, 0, Math.round(camera.position.z / 2) * 2);
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uHs.value = this.opts.significantHeight();
    u.uSurfaceFoam.value = surfaceFoam;
    u.uUnderwater.value = underwater ? 1 : 0;
    u.uBoat.value.set(boat.x, boat.z, boat.yaw);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
