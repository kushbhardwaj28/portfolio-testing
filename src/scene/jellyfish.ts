import * as THREE from 'three';
import type { Rand } from './rng';

const TENTACLES = 7;
const SEGMENTS = 8;

/**
 * A jellyfish that swims by jet propulsion: the bell contracts sharply (pushing the jellyfish up),
 * relaxes, and the animal glides and slowly sinks until the next pulse. Tentacles trail behind,
 * stretching while it rises and drifting with a lagging sway.
 */
export class Jellyfish {
  readonly group = new THREE.Group();
  private bell: THREE.Mesh;
  private lines: THREE.BufferAttribute[] = [];
  private y: number;
  private vy = 0;
  private period: number;
  private phase: number;

  constructor(
    private base: THREE.Vector3,
    size: number,
    bellGeo: THREE.BufferGeometry,
    bellMat: THREE.Material,
    tentacleMat: THREE.LineBasicMaterial,
    rand: Rand,
  ) {
    this.bell = new THREE.Mesh(bellGeo, bellMat);
    this.group.add(this.bell);
    for (let i = 0; i < TENTACLES; i++) {
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 3), 3);
      geo.setAttribute('position', attr);
      const line = new THREE.Line(geo, tentacleMat);
      line.frustumCulled = false;
      this.group.add(line);
      this.lines.push(attr);
    }
    this.group.scale.setScalar(size);
    this.y = base.y + (rand() - 0.5) * 2;
    this.period = 2.2 + rand() * 1.0;
    this.phase = rand() * 10;
    this.group.position.copy(base);
  }

  update(dt: number, t: number): void {
    const u = (((t + this.phase) / this.period) % 1 + 1) % 1;
    // contraction: a quick squeeze over the first 30% of the cycle
    const c = u < 0.3 ? Math.sin((Math.PI * u) / 0.3) : 0;
    if (dt > 0) {
      const room = THREE.MathUtils.clamp((this.base.y + 2.2 - this.y) / 1.5, 0, 1);
      this.vy += (2.4 * c * room - 0.2) * dt;      // thrust while squeezing, a slow sink otherwise
      this.vy -= this.vy * Math.min(1, 1.6 * dt);   // water drag
      this.y += this.vy * dt;
      if (this.y < this.base.y - 3) { this.y = this.base.y - 3; this.vy = Math.max(this.vy, 0); }
    }
    this.group.position.set(
      this.base.x + Math.sin(t * 0.05 + this.phase) * 1.5,
      this.y,
      this.base.z + Math.cos(t * 0.04 + this.phase * 1.3) * 1.0,
    );
    this.group.rotation.z = Math.sin(t * 0.3 + this.phase) * 0.12;
    this.group.rotation.x = Math.cos(t * 0.23 + this.phase) * 0.08;
    this.bell.scale.set(1 - 0.24 * c, 1 + 0.16 * c, 1 - 0.24 * c);

    const stretch = 1 + THREE.MathUtils.clamp(this.vy, 0, 1.2) * 0.5;
    const rim = 0.35 * (1 - 0.24 * c);
    for (let i = 0; i < TENTACLES; i++) {
      const a = (i / TENTACLES) * Math.PI * 2;
      const p = this.lines[i];
      for (let k = 0; k <= SEGMENTS; k++) {
        const f = k / SEGMENTS;
        // sway lags further down the tentacle, and the tips gather inward
        const sway = Math.sin(t * 1.8 - k * 0.55 + i * 1.7) * 0.09 * f;
        const r = rim * (1 - f * 0.35);
        p.setXYZ(k, Math.cos(a) * r + sway, -k * 0.28 * stretch, Math.sin(a) * r + Math.cos(t * 1.5 - k * 0.5 + i) * 0.07 * f);
      }
      p.needsUpdate = true;
    }
  }
}
