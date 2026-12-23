import * as THREE from 'three';

/** Everything the scene needs to look right at one moment of the day. Colours are linear. */
export interface Atmosphere {
  /** Unit vector toward the sun (or the moon at night): reflections, glow, caustics. */
  lightDir: THREE.Vector3;
  /** Sun elevation in degrees (negative at night). */
  sunElevation: number;
  /** 0 at night, 1 in full daylight. */
  daylight: number;
  /** 1 in deep night (stars and moon), 0 otherwise. */
  night: number;
  skyTop: THREE.Color; skyMid: THREE.Color; horizon: THREE.Color;
  /** Colour of the sun/moon disc and glow in the sky. */
  disc: THREE.Color;
  fog: THREE.Color;
  waterDeep: THREE.Color; waterGlow: THREE.Color;
  /** Colour of reflected sun/moon glints on the water. */
  glint: THREE.Color;
  keyColor: THREE.Color; keyIntensity: number;
  hemiSky: THREE.Color; hemiGround: THREE.Color; hemiIntensity: number;
  cloud: THREE.Color; ridgeFar: THREE.Color; ridgeNear: THREE.Color;
  /** Underwater fog colours just below the surface and at depth. */
  shallow: THREE.Color; deep: THREE.Color;
  /** Brightness of light rays and caustics underwater. */
  underwaterLight: number;
  /** Cloud cover 0-1 this was computed for. */
  cloudCover: number;
}

interface Key {
  elevation: number;
  skyTop: number; skyMid: number; horizon: number; disc: number; fog: number;
  waterDeep: number; waterGlow: number; glint: number; glintStrength: number;
  key: number; keyIntensity: number; hemiSky: number; hemiGround: number; hemiIntensity: number;
  cloud: number; ridgeFar: number; ridgeNear: number; shallow: number; deep: number; underwaterLight: number;
}

// Palettes at a few sun elevations; everything in between is blended. `day` is the look the scene
// was designed around. Intensities are in three.js physical units (× π).
const KEYS: Key[] = [
  { elevation: -14, skyTop: 0x070d1f, skyMid: 0x0f1a33, horizon: 0x1f2b45, disc: 0xd8e2ff, fog: 0x1a2438,
    waterDeep: 0x061a2c, waterGlow: 0x0b3138, glint: 0xbfd0ff, glintStrength: 0.6,
    key: 0xaec2ff, keyIntensity: 0.35, hemiSky: 0x3a4a78, hemiGround: 0x15151f, hemiIntensity: 0.22,
    cloud: 0x2e3550, ridgeFar: 0x1f2740, ridgeNear: 0x161c2c, shallow: 0x0f3448, deep: 0x03101a, underwaterLight: 0.06 },
  { elevation: -5, skyTop: 0x1e2f5a, skyMid: 0x5a5a86, horizon: 0xc98a76, disc: 0xffb08a, fog: 0x6f6a80,
    waterDeep: 0x0e2c42, waterGlow: 0x1d5e66, glint: 0xff9f7a, glintStrength: 0.5,
    key: 0x9aa7d6, keyIntensity: 0.35, hemiSky: 0x6a74a8, hemiGround: 0x3a3448, hemiIntensity: 0.3,
    cloud: 0x8c7f9a, ridgeFar: 0x5f5c78, ridgeNear: 0x45485a, shallow: 0x1b4f66, deep: 0x061a26, underwaterLight: 0.18 },
  { elevation: 5, skyTop: 0x5d86c0, skyMid: 0xc9b4b8, horizon: 0xf3c89a, disc: 0xffc27a, fog: 0xe9c7a6,
    waterDeep: 0x1a4a66, waterGlow: 0x5cc4a8, glint: 0xffb36b, glintStrength: 1.0,
    key: 0xffb36b, keyIntensity: 1.0, hemiSky: 0xffc79a, hemiGround: 0xa86a48, hemiIntensity: 0.5,
    cloud: 0xffd6b0, ridgeFar: 0xc9a99a, ridgeNear: 0x8f8a7e, shallow: 0x2a7a92, deep: 0x0a2636, underwaterLight: 0.65 },
  { elevation: 24, skyTop: 0x6aa4dc, skyMid: 0x9cc8ea, horizon: 0xe4eff1, disc: 0xfff6e0, fog: 0xbfd9e2,
    waterDeep: 0x15536f, waterGlow: 0x3cc7b8, glint: 0xfff2d9, glintStrength: 1.0,
    key: 0xfff0d8, keyIntensity: 1.2, hemiSky: 0xffe4c6, hemiGround: 0xc98a52, hemiIntensity: 0.62,
    cloud: 0xffffff, ridgeFar: 0xb7cbd2, ridgeNear: 0x93b2a9, shallow: 0x2f8ea8, deep: 0x0b2c40, underwaterLight: 1.0 },
];

const MOON_DIR = new THREE.Vector3(0.35, 0.3, -1).normalize();
const _a = new THREE.Color(), _b = new THREE.Color();

function mixHex(a: number, b: number, t: number, out: THREE.Color) {
  return out.copy(_a.setHex(a)).lerp(_b.setHex(b), t);
}

/**
 * Sun position for an hour of the day: it rises on the left, crosses high in front of the viewer at
 * noon and sets on the right, so its glitter path stays in view. Elevation peaks near 58°.
 */
export function sunDirection(hours: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = ((hours - 12) / 12) * Math.PI;
  const elevation = Math.asin(0.85 * Math.cos(h)) - 0.05;
  const horizontal = new THREE.Vector2(0.6 * Math.sin(h), -0.45 - 0.55 * Math.cos(h)).normalize();
  const c = Math.cos(elevation);
  return out.set(horizontal.x * c, Math.sin(elevation), horizontal.y * c).normalize();
}

export function computeAtmosphere(hours: number, cloudCover = 0): Atmosphere {
  const sun = sunDirection(hours);
  const elevation = THREE.MathUtils.radToDeg(Math.asin(sun.y));
  let i = 0;
  while (i < KEYS.length - 2 && elevation > KEYS[i + 1].elevation) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const t = THREE.MathUtils.smoothstep(elevation, k0.elevation, k1.elevation);
  const c = (f: keyof Key) => mixHex(k0[f] as number, k1[f] as number, t, new THREE.Color());
  const n = (f: keyof Key) => THREE.MathUtils.lerp(k0[f] as number, k1[f] as number, t);

  const night = 1 - THREE.MathUtils.smoothstep(elevation, -12, -4);
  // light comes from the sun by day and the moon at night, blending through twilight
  const lightDir = sun.clone();
  if (lightDir.y < 0.12) lightDir.lerp(MOON_DIR, THREE.MathUtils.smoothstep(-lightDir.y + 0.12, 0, 0.25)).normalize();
  if (lightDir.y < 0.08) { lightDir.y = 0.08; lightDir.normalize(); }

  const a: Atmosphere = {
    lightDir,
    sunElevation: elevation,
    daylight: THREE.MathUtils.smoothstep(elevation, -6, 20),
    night,
    skyTop: c('skyTop'), skyMid: c('skyMid'), horizon: c('horizon'), disc: c('disc'), fog: c('fog'),
    waterDeep: c('waterDeep'), waterGlow: c('waterGlow'), glint: c('glint').multiplyScalar(n('glintStrength')),
    keyColor: c('key'), keyIntensity: n('keyIntensity') * Math.PI,
    hemiSky: c('hemiSky'), hemiGround: c('hemiGround'), hemiIntensity: n('hemiIntensity') * Math.PI,
    cloud: c('cloud'), ridgeFar: c('ridgeFar'), ridgeNear: c('ridgeNear'),
    // see SeaScene: underwater fog colours are linearised twice to keep the original depth of colour
    shallow: c('shallow').convertSRGBToLinear(), deep: c('deep').convertSRGBToLinear(),
    underwaterLight: n('underwaterLight'),
    cloudCover,
  };
  return overcast(a, cloudCover);
}

const _grey = new THREE.Color();
/**
 * Cloud cover: the sky greys toward a flat overcast, the sun's direct light, glints and glow fade,
 * and less light reaches underwater. Ambient light stays, so an overcast day is soft, not dark.
 */
function overcast(a: Atmosphere, cover: number): Atmosphere {
  const k = THREE.MathUtils.clamp(cover, 0, 1);
  if (k <= 0) return a;
  const grey = (c: THREE.Color, amount: number) => {
    const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
    _grey.setRGB(l, l, l * 1.04);
    return c.lerp(_grey, amount);
  };
  const g = 0.75 * k;
  for (const c of [a.skyTop, a.skyMid, a.horizon, a.fog, a.waterDeep, a.ridgeFar, a.ridgeNear]) grey(c, g);
  a.skyTop.multiplyScalar(1 - 0.25 * k);
  a.cloud.lerp(_grey.setRGB(0.55, 0.57, 0.6).multiplyScalar(0.4 + 0.6 * a.daylight), 0.6 * k);
  a.waterGlow.multiplyScalar(1 - 0.7 * k);
  a.glint.multiplyScalar(1 - 0.85 * k);
  a.disc.multiplyScalar(1 - 0.8 * k);
  a.keyIntensity *= 1 - 0.6 * k;
  a.hemiIntensity *= 1 + 0.15 * k;
  a.underwaterLight *= 1 - 0.55 * k;
  return a;
}
