import * as THREE from 'three';
import { applyCaustics, causticsUniforms, type CausticsUniforms } from './caustics';
import { HullInteraction, type HullState } from './HullInteraction';
import { OceanSimulation } from './OceanSimulation';
import { OceanSurface } from './OceanSurface';
import type { Atmosphere } from '../environment/atmosphere';
import { dominantWavelengthFor } from '../environment/settings';
import { DEFAULT_OCEAN, type OceanSettings } from './settings';

export { DEFAULT_OCEAN, type OceanSettings } from './settings';

/**
 * The sea: GPU FFT simulation + infinite surface + caustics, and a CPU sampler so floating objects
 * ride the same waves. heightAt() sums the strongest spectral components of the swell and wave
 * cascades (with the same choppy displacement), which carry nearly all of the motion a boat feels.
 */
export class Ocean {
  readonly surface: OceanSurface;
  readonly caustics: CausticsUniforms;
  /** Direction toward the sun, used for glints, subsurface glow and caustic offset. */
  readonly sun = new THREE.Vector3(-0.25, 0.32, -1).normalize();
  private sim: OceanSimulation;
  private hull: HullInteraction;
  private settings: OceanSettings;
  private pending: Partial<OceanSettings> | null = null;
  private lastConfigured = -Infinity;

  constructor(renderer: THREE.WebGLRenderer, settings: OceanSettings = DEFAULT_OCEAN) {
    this.settings = settings;
    this.sim = new OceanSimulation(renderer, settings);
    const sizes = settings.cascades.map((c) => c.size) as [number, number, number];
    this.surface = new OceanSurface({
      outputs: this.sim.outputs,
      sizes,
      resolution: settings.resolution,
      significantHeight: () => this.sim.spectrum.significantHeight * 1,
      surfaceFoam: settings.foam.surface,
      sun: this.sun,
    });
    this.hull = new HullInteraction(renderer, this.sim.outputs, sizes, settings.resolution);
    this.surface.setInteraction(this.hull.state, this.hull.center, this.hull.size);
    this.caustics = causticsUniforms(this.sim.outputs, sizes, settings.resolution, this.sun);
  }

  get significantHeight(): number {
    return this.sim.spectrum.significantHeight;
  }

  /** Change any setting; the spectrum is rebuilt from the new values. */
  configure(patch: Partial<OceanSettings>): void {
    this.settings = { ...this.settings, ...patch, foam: { ...this.settings.foam, ...(patch.foam ?? {}) } };
    this.sim.setSettings(this.settings);
  }

  /**
   * Set the wind. Stronger wind gives longer, taller waves (and more whitecaps); the direction
   * sets where they travel. Spectrum rebuilds are rate-limited so a dragged slider stays smooth.
   */
  setWind(speed: number, directionDeg: number): void {
    this.pending = {
      windSpeed: speed,
      windDirection: THREE.MathUtils.degToRad(directionDeg),
      dominantWavelength: dominantWavelengthFor(speed),
      choppiness: THREE.MathUtils.clamp(0.7 + speed * 0.035, 0.7, 1.15),
      foam: { ...this.settings.foam, surface: THREE.MathUtils.clamp((speed - 2.5) / 9, 0.05, 0.6) },
    };
  }

  /** Recolour the water and move the sun/moon for a time of day. */
  setAtmosphere(a: Atmosphere): void {
    this.sun.copy(a.lightDir);
    this.surface.setColors({
      deep: a.waterDeep,
      glow: a.waterGlow.clone().multiplyScalar(0.3 + 0.7 * a.daylight),
      horizon: a.horizon, skyMid: a.skyMid, skyTop: a.skyTop, glint: a.glint,
    });
    this.caustics.uCausticStrength.value = 1.8 * a.underwaterLight;
  }

  receiveCaustics(material: THREE.MeshStandardMaterial): void {
    applyCaustics(material, this.caustics);
  }

  private displacement(x: number, z: number, t: number): [number, number, number] {
    const T = t * this.settings.timeScale, chop = this.settings.choppiness;
    let px = 0, py = 0, pz = 0;
    for (const w of this.sim.spectrum.waves) {
      const th = w.kx * x + w.kz * z - w.omega * T + w.phase;
      const k = Math.hypot(w.kx, w.kz), s = Math.sin(th);
      py += w.amp * Math.cos(th);
      px -= chop * w.amp * (w.kx / k) * s;
      pz -= chop * w.amp * (w.kz / k) * s;
    }
    return [px, py, pz];
  }

  /** Height of the surface directly above world (x, z) at scene time t. */
  heightAt(x: number, z: number, t: number): number {
    // choppy waves also move points sideways, so walk back to the undisplaced point first
    let sx = x, sz = z;
    for (let i = 0; i < 4; i++) {
      const d = this.displacement(sx, sz, t);
      sx = x - d[0];
      sz = z - d[2];
    }
    return this.displacement(sx, sz, t)[1];
  }

  /** True when `point` is below the actual wave surface above it. */
  isUnderwater(point: THREE.Vector3, t: number): boolean {
    return point.y < this.heightAt(point.x, point.z, t);
  }

  update(t: number, dt: number, camera: THREE.Camera, boat: HullState, bobber: { x: number; z: number; y: number }, underwater: boolean): void {
    if (this.pending && performance.now() - this.lastConfigured > 150) {
      this.configure(this.pending);
      this.pending = null;
      this.lastConfigured = performance.now();
    }
    this.sim.update(t, dt);
    this.hull.update(dt, boat, bobber);
    this.surface.update(t, camera, boat, this.settings.foam.surface, underwater);
  }

  dispose(): void {
    this.sim.dispose();
    this.hull.dispose();
    this.surface.dispose();
  }
}
