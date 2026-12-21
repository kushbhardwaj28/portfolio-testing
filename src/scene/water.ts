import * as THREE from 'three';

export const SKY_TOP = 0x6aa4dc;
export const SKY_MID = 0x9cc8ea;
export const HORIZON = 0xe4eff1;

/**
 * Four Gerstner swells: [dirX, dirZ, wavelength, amplitude, steepness].
 * The vertex shader moves the surface with them, and waterHeight() evaluates the same sum on the CPU
 * so the boat and bobber can ride the surface they sit on. Keep both in sync by editing only this table.
 */
const WAVE_DEFS: [number, number, number, number, number][] = [
  [1.0, 0.35, 13.0, 0.2, 1.0],
  [0.6, 0.9, 8.0, 0.11, 1.0],
  [-0.4, 1.0, 5.5, 0.07, 0.9],
  [0.95, -0.4, 3.6, 0.04, 0.8],
];
const WAVE_SUM = WAVE_DEFS.reduce((s, w) => s + w[3], 0);
const TIME_SCALE = 0.6;
/** Half-size of the finely tessellated patch around the scene; outside it the surface is flat geometry with wave normals. */
const PATCH_HALF = 80;
const HORIZON_EXTENT = 1500;

const WAVES = WAVE_DEFS.map(([x, z, L, A, Q]) => {
  const l = Math.hypot(x, z);
  const k = (2 * Math.PI) / L;
  return { dx: x / l, dz: z / l, k, c: Math.sqrt(9.8 / k), A, Q };
});

function displacement(x: number, z: number, t: number): [number, number, number] {
  let px = 0, py = 0, pz = 0;
  for (const w of WAVES) {
    const f = w.k * (w.dx * x + w.dz * z - w.c * t * TIME_SCALE);
    const co = Math.cos(f);
    px += w.Q * w.A * w.dx * co;
    pz += w.Q * w.A * w.dz * co;
    py += w.A * Math.sin(f);
  }
  return [px, py, pz];
}

/** Height of the displaced surface directly above world (x, z) at time t. */
export function waterHeight(x: number, z: number, t: number): number {
  // Gerstner waves also move points sideways, so walk back to the undisplaced point first.
  let sx = x, sz = z;
  for (let i = 0; i < 3; i++) {
    const d = displacement(sx, sz, t);
    sx = x - d[0];
    sz = z - d[2];
  }
  return displacement(sx, sz, t)[1];
}

const f = (n: number) => n.toFixed(3);

const WAVE_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2 uPatch;
void wave(vec2 p, vec2 d, float L, float A, float Q, inout vec3 P, inout vec3 T, inout vec3 B){
  d = normalize(d); float k = 6.2831853/L; float c = sqrt(9.8/k);
  float ph = k*(dot(d,p) - c*uTime*${f(TIME_SCALE)}); float s = sin(ph); float co = cos(ph);
  P += vec3(Q*A*d.x*co, A*s, Q*A*d.y*co);
  T += vec3(-Q*d.x*d.x*k*A*s, d.x*k*A*co, -Q*d.x*d.y*k*A*s);
  B += vec3(-Q*d.x*d.y*k*A*s, d.y*k*A*co, -Q*d.y*d.y*k*A*s);
}
float patchFade(vec2 p){ vec2 q = abs(p - uPatch); return 1.0 - smoothstep(${f(PATCH_HALF * 0.5)}, ${f(PATCH_HALF - 2.0)}, max(q.x, q.y)); }
void swell(vec2 p, float a, inout vec3 P, inout vec3 T, inout vec3 B){
${WAVE_DEFS.map(([x, z, L, A, Q]) => `  wave(p, vec2(${f(x)}, ${f(z)}), ${f(L)}, ${f(A)}*a, ${f(Q)}, P, T, B);`).join('\n')}
}
`;

const vertexShader = /* glsl */ `
${WAVE_GLSL}
varying vec3 vW; varying vec2 vP; varying float vH; varying float vF;
void main(){
  vec4 w = modelMatrix*vec4(position, 1.0);
  vP = w.xz; vF = patchFade(w.xz);
  vec3 P = vec3(0.0); vec3 T = vec3(0.0); vec3 B = vec3(0.0);
  swell(w.xz, vF, P, T, B);
  w.xyz += P; vH = P.y/${f(WAVE_SUM)}; vW = w.xyz;
  gl_Position = projectionMatrix*viewMatrix*w;
}
`;

const fragmentShader = /* glsl */ `
${WAVE_GLSL}
uniform vec3 uBoat; // x, z, yaw
uniform vec2 uBob;
uniform vec3 deepc; uniform vec3 sss; uniform vec3 hor; uniform vec3 mid; uniform vec3 top;
uniform vec3 below; uniform vec3 belowDeep; uniform vec3 glint;
varying vec3 vW; varying vec2 vP; varying float vH; varying float vF;

float hash(vec2 p){ p = fract(p*vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y)*p.x); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 fr = fract(p); fr = fr*fr*(3.0 - 2.0*fr);
  return mix(mix(hash(i), hash(i + vec2(1.0,0.0)), fr.x), mix(hash(i + vec2(0.0,1.0)), hash(i + vec2(1.0,1.0)), fr.x), fr.y); }
float fbm(vec2 p){ return vnoise(p)*0.5 + vnoise(p*2.03 + 3.1)*0.3 + vnoise(p*4.11 + 7.7)*0.2; }
// half-width profile of the hull along its length (matches boat.ts)
float prof(float t){ if (t < 0.45) return 0.72 + 0.28*sin(t/0.45*1.5708); return pow(max(cos((t - 0.45)/0.55*1.5708), 0.0), 0.75); }

void main(){
  vec3 P = vec3(0.0); vec3 T = vec3(1.0, 0.0, 0.0); vec3 B = vec3(0.0, 0.0, 1.0);
  float dist = length(cameraPosition - vW);
  float df = 1.0 - smoothstep(10.0, 45.0, dist);
  // swell normals reach the horizon even where the geometry is flat
  swell(vP, max(vF, 1.0 - 0.55*smoothstep(60.0, 600.0, dist)), P, T, B);
  vec3 P2 = vec3(0.0);
  wave(vP, vec2(0.3, 1.0), 2.1, 0.012*df, 0.0, P2, T, B);
  wave(vP, vec2(1.0, -0.6), 1.35, 0.007*df, 0.0, P2, T, B);
  wave(vP, vec2(-0.8, 0.5), 0.9, 0.0045*df, 0.0, P2, T, B);
  wave(vP, vec2(0.6, 0.7), 0.55, 0.0025*df, 0.0, P2, T, B);
  vec3 n = normalize(cross(B, T));
  n = normalize(mix(vec3(0.0, 1.0, 0.0), n, 0.6 + 0.4*(1.0 - smoothstep(60.0, 500.0, dist))));

  // boat-local coordinates: keep water out of the hull and churn foam along it
  vec2 dB = vW.xz - uBoat.xy; float cr = cos(uBoat.z); float sr = sin(uBoat.z);
  float lx = dB.x*cr - dB.y*sr; float lz = dB.x*sr + dB.y*cr;
  float hw = 0.92*1.25*prof(clamp(lx/6.0 + 0.5, 0.0, 1.0)) + 0.02;
  float sd = max(abs(lz) - hw, abs(lx) - 3.02);
  if (sd < -0.02) discard;

  float fn = fbm(vP*5.5 + vec2(uTime*0.35, -uTime*0.25));
  float fn2 = fbm(vP*7.0 - vec2(uTime*0.5, uTime*0.2));
  float hull = (1.0 - smoothstep(0.0, 0.3 + 0.1*sin(uTime*1.7 + lx*1.3), sd)) * smoothstep(0.25, 0.6, fn*0.6 + fn2*0.55);
  hull = max(hull, (1.0 - smoothstep(0.0, 0.07, sd))*0.85);
  float db = length(vW.xz - uBob);
  float bob = (1.0 - smoothstep(0.12, 0.32 + 0.05*sin(uTime*2.3), db)) * smoothstep(0.3, 0.55, fn2);
  float crest = smoothstep(0.8, 1.0, vH) * smoothstep(0.64, 0.82, fn*0.6 + fn2*0.5) * vF * 0.6;
  float streak = smoothstep(0.62, 0.8, fbm(vP*vec2(1.2, 4.0) + vec2(uTime*0.1, 0.0))) * smoothstep(0.55, 0.9, vH) * 0.1 * vF;
  float foam = clamp(max(max(hull, bob), max(crest, streak)), 0.0, 1.0) * mix(0.8, 1.0, fn2);
  vec3 foamCol = vec3(0.93, 0.97, 0.98);

  vec3 v = normalize(cameraPosition - vW);
  if (cameraPosition.y >= 0.0) {
    float NdV = max(dot(n, v), 0.0);
    float F = min(0.72, 0.02 + 0.98*pow(1.0 - NdV, 5.0));
    vec3 r = reflect(-v, n); float ry = max(r.y, 0.0);
    vec3 skyc = mix(mix(hor, mid, 0.45), mid, smoothstep(0.0, 0.22, ry));
    skyc = mix(skyc, top, smoothstep(0.22, 0.7, ry));
    float lift = clamp(vH*0.5 + 0.5, 0.0, 1.0);
    vec3 base = mix(deepc*0.85, sss, pow(lift, 2.2)*0.55*(1.0 - F));
    float sp = max(dot(r, glint), 0.0);
    vec3 col = mix(base, skyc, F) + vec3(1.0, 0.95, 0.85)*pow(sp, 900.0)*1.1*df;
    col = mix(col, mix(mix(hor, mid, 0.5), deepc, 0.25), smoothstep(120.0, 1100.0, dist)*0.55);
    col = mix(col, foamCol, foam);
    gl_FragColor = vec4(col, 1.0);
  } else {
    // from below: bright Snell's window overhead, darker total internal reflection around it
    float c = max(dot(-n, v), 0.0);
    vec3 col = mix(belowDeep, below*1.25, smoothstep(0.58, 0.74, c));
    col = mix(col, foamCol, foam*0.8);
    gl_FragColor = vec4(col, min(1.0, exp(-dist/16.0)*0.85 + foam*0.5));
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface Water {
  group: THREE.Group;
  update(t: number, boat: { x: number; z: number; yaw: number }, bobber: { x: number; z: number }): void;
  dispose(): void;
}

/** Builds the sea surface: a detailed patch centred on `center`, ringed by four flat skirts out to the horizon. */
export function createWater(center: { x: number; z: number }): Water {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPatch: { value: new THREE.Vector2(center.x, center.z) },
      uBoat: { value: new THREE.Vector3() },
      uBob: { value: new THREE.Vector2() },
      deepc: { value: new THREE.Color(0x15536f) },
      sss: { value: new THREE.Color(0x2fa3ae) },
      hor: { value: new THREE.Color(HORIZON) },
      mid: { value: new THREE.Color(SKY_MID) },
      top: { value: new THREE.Color(SKY_TOP) },
      below: { value: new THREE.Color(0xa6e2ec) },
      belowDeep: { value: new THREE.Color(0x2a7f98) },
      glint: { value: new THREE.Vector3(-0.25, 0.32, -1.0).normalize() },
    },
    vertexShader,
    fragmentShader,
  });

  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, x: number, z: number) => {
    const m = new THREE.Mesh(geo, material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0, z);
    m.renderOrder = 2;
    m.frustumCulled = false;
    group.add(m);
  };
  const E = HORIZON_EXTENT, H = PATCH_HALF;
  const x0 = center.x - H, x1 = center.x + H, z0 = center.z - H, z1 = center.z + H;
  add(new THREE.PlaneGeometry(H * 2, H * 2, 320, 320), center.x, center.z);
  add(new THREE.PlaneGeometry(2 * E, z0 + E), 0, (z0 - E) / 2);
  add(new THREE.PlaneGeometry(2 * E, E - z1), 0, (z1 + E) / 2);
  add(new THREE.PlaneGeometry(x0 + E, z1 - z0), (x0 - E) / 2, center.z);
  add(new THREE.PlaneGeometry(E - x1, z1 - z0), (x1 + E) / 2, center.z);

  return {
    group,
    update(t, boat, bobber) {
      material.uniforms.uTime.value = t;
      material.uniforms.uBoat.value.set(boat.x, boat.z, boat.yaw);
      material.uniforms.uBob.value.set(bobber.x, bobber.z);
    },
    dispose() {
      group.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
      material.dispose();
    },
  };
}
