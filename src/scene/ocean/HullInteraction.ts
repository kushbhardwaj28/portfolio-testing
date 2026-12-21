import * as THREE from 'three';
import type { CascadeOutput } from './OceanSimulation';

/**
 * Local water simulation around the boat: a 2D wave equation on a 22 m patch (256², ~9 cm cells),
 * driven by how the real ocean surface moves against the hull.
 *
 *  - Inside the hull's footprint, changes in how deep the hull sits in the water displace water and
 *    launch ripples outward (heave, pitch and roll against passing waves).
 *  - Just outside the hull, water rising and falling against the side (waves slapping it), water
 *    climbing high up the side, and steep ripples all make foam, which spreads a little and fades.
 *  - The bobber does the same at a smaller scale.
 *
 * State texture: (ripple height, previous ripple height, foam, ocean height at the previous step).
 * Hull forcing compares this step's ocean height and hull pose with the previous ones, so every
 * cell measures the same thing whichever side of the hull it is on.
 */

const N = 256;
const SIZE = 22;
const STEP = 1 / 60;

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uState;
uniform sampler2D uDisp0; uniform sampler2D uDisp1; uniform sampler2D uDisp2;
uniform vec3 uSizes;
uniform float uOceanN;
uniform vec2 uCenter;
uniform float uSize;
uniform vec4 uBoat;  // x, z, yaw, y
uniform vec2 uTilt;  // pitch, roll
uniform vec3 uPrevPose; // previous y, pitch, roll
uniform vec4 uBob;   // x, z, y, radius
uniform float uPrevBobY;
out vec4 outState;

const int R = ${N};
const float DT = ${STEP.toFixed(6)};

float oceanY(vec2 xz) {
  return textureLod(uDisp0, xz / uSizes.x + 0.5 / uOceanN, 0.0).y
       + textureLod(uDisp1, xz / uSizes.y + 0.5 / uOceanN, 0.0).y
       + textureLod(uDisp2, xz / uSizes.z + 0.5 / uOceanN, 0.0).y;
}
// half-width profile of the hull along its length (matches boat.ts)
float prof(float t) { if (t < 0.45) return 0.72 + 0.28 * sin(t / 0.45 * 1.5708); return pow(max(cos((t - 0.45) / 0.55 * 1.5708), 0.0), 0.75); }

vec4 S(ivec2 q) { return texelFetch(uState, clamp(q, ivec2(0), ivec2(R - 1)), 0); }

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 st = S(p);
  float h = st.r, hp = st.g, foam = st.b, wPrev = st.a;
  vec4 l = S(p - ivec2(1, 0)), r = S(p + ivec2(1, 0)), d = S(p - ivec2(0, 1)), u = S(p + ivec2(0, 1));

  // wave equation (c·dt/dx)² = 0.25, lightly damped
  float hn = (2.0 * h - hp + 0.25 * (l.r + r.r + d.r + u.r - 4.0 * h)) * 0.994;

  vec2 uv = (vec2(p) + 0.5) / float(R);
  vec2 xz = uCenter + (uv - 0.5) * uSize;
  float w = oceanY(xz);

  // hull in its own frame
  vec2 dB = xz - uBoat.xy; float c = cos(uBoat.z), s = sin(uBoat.z);
  float lx = dB.x * c - dB.y * s, lz = dB.x * s + dB.y * c;
  float W = 1.25 * prof(clamp(lx / 6.4 + 0.5, 0.0, 1.0));
  float sd = max(abs(lz) - 0.82 * W, abs(lx) - 3.05);      // signed distance to the waterline outline
  // hull surface height: flat bottom, sides rising to the rim
  float alz = min(abs(lz), W);
  float side = clamp((alz - 0.58 * W) / max(0.42 * W, 0.02), 0.0, 1.0);
  float lxc = clamp(lx, -3.2, 3.2), sz = sign(lz) * alz;
  float tilt = lxc * sin(uTilt.x) - sz * sin(uTilt.y);
  float tiltPrev = lxc * sin(uPrevPose.y) - sz * sin(uPrevPose.z);
  float hullY = uBoat.w - 0.3 + 0.85 * side + tilt;
  float hullYPrev = uPrevPose.x - 0.3 + 0.85 * side + tiltPrev;

  float foamSrc = 0.0;
  if (sd < 0.0) {
    // inside: the hull displaces water as its immersion changes
    float src = clamp(clamp(w - hullY, 0.0, 0.9) - clamp(wPrev - hullYPrev, 0.0, 0.9), -0.02, 0.02);
    hn = hn * 0.8 + src * 1.6;
  } else {
    // outside: water moving up and down against the side, and climbing it
    float rel = w - (uBoat.w + tilt);
    float relPrev = wPrev - (uPrevPose.x + tiltPrev);
    float band = 1.0 - smoothstep(0.0, 0.35, sd);
    foamSrc += band * smoothstep(0.004, 0.02, abs(rel - relPrev));
    foamSrc += band * smoothstep(0.15, 0.35, rel) * 0.5;
  }

  // bobber
  float db = length(xz - uBob.xy);
  if (db < uBob.w) {
    float k = sqrt(max(uBob.w * uBob.w - db * db, 0.0));
    float src = clamp(clamp(w - (uBob.z - k), 0.0, 0.3) - clamp(wPrev - (uPrevBobY - k), 0.0, 0.3), -0.02, 0.02);
    hn += src * 1.2;
  } else if (db < uBob.w + 0.25) {
    foamSrc += (1.0 - smoothstep(0.0, 0.25, db - uBob.w)) * smoothstep(0.004, 0.02, abs(hn - h)) * 0.6;
  }

  // steep ripples break into foam too
  float cell = uSize / float(R);
  float steep = length(vec2(r.r - l.r, u.r - d.r)) / (2.0 * cell);
  foamSrc += smoothstep(0.2, 0.45, steep) * 0.5;

  // soak up waves at the patch edge so nothing reflects back
  vec2 e = abs(uv - 0.5) * 2.0;
  float edge = smoothstep(0.82, 1.0, max(e.x, e.y));
  hn = clamp(hn * (1.0 - edge * 0.25), -0.4, 0.4);

  // foam spreads a little and fades over a couple of seconds
  float spread = (l.b + r.b + d.b + u.b) * 0.25;
  foam = mix(foam, spread, 0.02) * exp(-DT / 1.4);
  foam = clamp(foam + foamSrc * 2.5 * DT, 0.0, 1.0) * (1.0 - edge);   // full source saturates in ~0.4 s

  outState = vec4(hn, h, foam, w);
}
`;

export interface HullState {
  x: number; z: number; y: number;
  yaw: number; pitch: number; roll: number;
}

export class HullInteraction {
  /** (ripple height, previous height, foam, —) around the boat. */
  readonly state: THREE.IUniform<THREE.Texture | null>;
  readonly center = new THREE.Vector2();
  readonly size = SIZE;
  readonly resolution = N;
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private front = 0;
  private acc = 0;
  private primed = false;
  private material: THREE.RawShaderMaterial;
  private quadScene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private renderer: THREE.WebGLRenderer, outputs: CascadeOutput[], sizes: [number, number, number], oceanResolution: number) {
    const target = () => new THREE.WebGLRenderTarget(N, N, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    this.targets = [target(), target()];
    this.state = { value: this.targets[0].texture };
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uState: { value: null },
        uDisp0: outputs[0].displacement, uDisp1: outputs[1].displacement, uDisp2: outputs[2].displacement,
        uSizes: { value: new THREE.Vector3(...sizes) },
        uOceanN: { value: oceanResolution },
        uCenter: { value: this.center },
        uSize: { value: SIZE },
        uBoat: { value: new THREE.Vector4() },
        uTilt: { value: new THREE.Vector2() },
        uPrevPose: { value: new THREE.Vector3() },
        uPrevBobY: { value: 0 },
        uBob: { value: new THREE.Vector4(0, 0, 0, 0.15) },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** Run as many fixed 1/60 s steps as the elapsed time needs (at most 4 per frame). */
  update(dt: number, boat: HullState, bobber: { x: number; z: number; y: number }): void {
    // the patch is centred between the boat and the bobber, both of which stay put
    this.center.set((boat.x + bobber.x) / 2, (boat.z + bobber.z) / 2);
    const u = this.material.uniforms;
    u.uBoat.value.set(boat.x, boat.z, boat.yaw, boat.y);
    u.uTilt.value.set(boat.pitch, boat.roll);
    u.uBob.value.set(bobber.x, bobber.z, bobber.y, 0.15);
    if (!this.primed) {
      // first frame: no history yet, so record the current state without forcing anything
      u.uPrevPose.value.set(boat.y, boat.pitch, boat.roll);
      u.uPrevBobY.value = bobber.y;
      this.primed = true;
    }

    this.acc = Math.min(this.acc + dt, STEP * 4);
    if (this.acc < STEP) return;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    while (this.acc >= STEP) {
      this.acc -= STEP;
      u.uState.value = this.targets[this.front].texture;
      this.front = 1 - this.front;
      r.setRenderTarget(this.targets[this.front]);
      r.render(this.quadScene, this.cam);
      // later substeps this frame see no further hull motion
      u.uPrevPose.value.set(boat.y, boat.pitch, boat.roll);
      u.uPrevBobY.value = bobber.y;
    }
    r.setRenderTarget(prev);
    this.state.value = this.targets[this.front].texture;
  }

  dispose(): void {
    this.targets.forEach((t) => t.dispose());
    this.material.dispose();
  }
}
