import * as THREE from 'three';
import { makeFish } from './fish';
import type { Rand } from './rng';

export interface FlockOptions {
  /** The school stays inside this box (soft walls). */
  bounds: THREE.Box3;
  material: THREE.Material;
  count: number;
  /** Fish scale. */
  size: number;
  /** Cruising speed in m/s. */
  speed: number;
  rand: Rand;
}

interface Boid {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  phase: number;
  wag: number;
}

const _sep = new THREE.Vector3(), _ali = new THREE.Vector3(), _coh = new THREE.Vector3();
const _d = new THREE.Vector3(), _steer = new THREE.Vector3();

/**
 * A school of fish steered by boids rules (Reynolds 1987): keep apart from close neighbours, match
 * their heading, drift toward the group, stay inside the bounds, wander a little, and dart away
 * from a threat (the hook). Fish mostly swim level, turn smoothly and wag faster when they hurry.
 */
export class Flock {
  readonly group = new THREE.Group();
  private boids: Boid[] = [];
  private heading: number;

  constructor(private opts: FlockOptions) {
    this.heading = opts.rand() * Math.PI * 2;
    this.setCount(opts.count);
  }

  setCount(n: number): void {
    const { bounds, rand, size, speed } = this.opts;
    while (this.boids.length < n) {
      const mesh = makeFish(this.opts.material);
      mesh.scale.setScalar(size * (0.8 + rand() * 0.4));
      const pos = new THREE.Vector3(
        THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, rand()),
        THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, rand()),
        THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, rand()),
      );
      const h = this.heading + (rand() - 0.5) * 0.8;
      const vel = new THREE.Vector3(Math.cos(h), 0, Math.sin(h)).multiplyScalar(speed);
      this.group.add(mesh);
      this.boids.push({ mesh, pos, vel, phase: rand() * 100, wag: rand() * 6 });
    }
    while (this.boids.length > n) this.group.remove(this.boids.pop()!.mesh);
  }

  update(dt: number, t: number, threat?: THREE.Vector3): void {
    if (dt <= 0) return;
    const { bounds, speed } = this.opts;
    const R = 2.4, SEP = 0.8, margin = 1.5;
    const maxV = speed * 1.6, minV = speed * 0.5;
    for (const b of this.boids) {
      _sep.set(0, 0, 0); _ali.set(0, 0, 0); _coh.set(0, 0, 0);
      let n = 0;
      for (const o of this.boids) {
        if (o === b) continue;
        _d.subVectors(b.pos, o.pos);
        const dist = _d.length();
        if (dist > R) continue;
        n++;
        _ali.add(o.vel);
        _coh.add(o.pos);
        if (dist < SEP && dist > 1e-4) _sep.addScaledVector(_d, (SEP - dist) / (dist * SEP));
      }
      _steer.set(0, 0, 0);
      if (n > 0) {
        _ali.divideScalar(n).sub(b.vel).multiplyScalar(0.9);
        _coh.divideScalar(n).sub(b.pos).multiplyScalar(0.45);
        _steer.add(_ali).add(_coh);
      }
      _steer.addScaledVector(_sep, 2.2);

      // soft walls
      const push = (v: number, lo: number, hi: number) => (v < lo + margin ? (lo + margin - v) : v > hi - margin ? (hi - margin - v) : 0);
      _steer.x += push(b.pos.x, bounds.min.x, bounds.max.x) * 1.6;
      _steer.y += push(b.pos.y, bounds.min.y, bounds.max.y) * 2.0;
      _steer.z += push(b.pos.z, bounds.min.z, bounds.max.z) * 1.6;

      // gentle wander so the school never settles into a straight line
      const w = t * 0.25 + b.phase;
      _steer.x += Math.sin(w) * 0.35;
      _steer.z += Math.cos(w * 1.3) * 0.35;
      _steer.y += Math.sin(w * 0.7) * 0.08;

      // dart away from the hook
      if (threat) {
        _d.subVectors(b.pos, threat);
        const dist = _d.length();
        if (dist < 2.8 && dist > 1e-4) _steer.addScaledVector(_d, ((2.8 - dist) / dist) * 3.5);
      }

      b.vel.addScaledVector(_steer, dt);
      b.vel.y *= 1 - Math.min(1, 1.5 * dt); // fish prefer to swim level
      const v = b.vel.length();
      if (v > maxV) b.vel.multiplyScalar(maxV / v);
      else if (v < minV) b.vel.multiplyScalar(minV / Math.max(v, 1e-4));
    }
    for (const b of this.boids) {
      b.pos.addScaledVector(b.vel, dt);
      const h = Math.hypot(b.vel.x, b.vel.z);
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.set(0, Math.atan2(-b.vel.z, b.vel.x), 0);
      b.mesh.rotateZ(THREE.MathUtils.clamp(Math.atan2(b.vel.y, h), -0.5, 0.5));
      b.wag += dt * (5 + b.vel.length() * 5);
      b.mesh.children[1].rotation.y = Math.sin(b.wag) * 0.4;
    }
  }
}
