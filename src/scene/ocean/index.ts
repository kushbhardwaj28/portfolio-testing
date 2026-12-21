import * as THREE from 'three';
import { applyCaustics, causticsUniforms, type CausticsUniforms } from './caustics';
import { HullInteraction, type HullState } from './HullInteraction';
import { OceanSimulation } from './OceanSimulation';
import { OceanSurface } from './OceanSurface';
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
