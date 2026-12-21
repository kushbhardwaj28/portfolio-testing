import * as THREE from 'three';
import type { Rand } from './rng';

const LENGTH = 6.4;
const BEAM = 1.25; // half-width at the widest point
/** Heading of the boat; the person and rod are turned so they still face screen-right. */
export const BOAT_YAW = -0.5;
export const BOAT_POSITION = new THREE.Vector3(-1.2, 0, 0.8);

/** Half-width profile along the hull, t = 0 at the transom, 1 at the bow (mirrored in the water shader). */
function profile(t: number): number {
  if (t < 0.45) return 0.72 + 0.28 * Math.sin((t / 0.45) * (Math.PI / 2));
  return Math.pow(Math.cos(((t - 0.45) / 0.55) * (Math.PI / 2)), 0.75);
}

type P3 = [number, number, number];
const SEGMENTS = 40;

function ring(lengthScale: number, widthScale: number, y: number): P3[] {
  const pts: P3[] = [];
  for (let i = 0; i <= SEGMENTS; i++) { const t = i / SEGMENTS; pts.push([(-0.5 + t) * LENGTH * lengthScale, y, profile(t) * BEAM * widthScale]); }
  for (let j = SEGMENTS; j >= 0; j--) { const t = j / SEGMENTS; pts.push([(-0.5 + t) * LENGTH * lengthScale, y, -profile(t) * BEAM * widthScale]); }
  return pts;
}
const uvOf = (p: P3): [number, number] => [(p[0] + LENGTH / 2) / LENGTH, (p[2] + BEAM) / (2 * BEAM)];

function wall(a: P3[], b: P3[]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], m = a.length;
  [...a, ...b].forEach((p) => { pos.push(...p); uv.push(...uvOf(p)); });
  for (let k = 0; k < m; k++) { const k2 = (k + 1) % m; idx.push(k, m + k, m + k2, k, m + k2, k2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function cap(r: P3[]): THREE.BufferGeometry {
  const cx = r.reduce((s, p) => s + p[0], 0) / r.length;
  const pos: number[] = [cx, r[0][1], 0], uv: number[] = [...uvOf([cx, 0, 0])], idx: number[] = [];
  r.forEach((p) => { pos.push(...p); uv.push(...uvOf(p)); });
  for (let k = 0; k < r.length; k++) idx.push(0, 1 + k, 1 + ((k + 1) % r.length));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function woodTexture(rand: Rand, anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  const rows = 9, rh = 512 / rows;
  for (let i = 0; i < rows; i++) {
    g.fillStyle = `hsl(${24 + rand() * 4},62%,${52 + (rand() - 0.5) * 8}%)`;
    g.fillRect(0, i * rh, 1024, rh);
    for (let s = 0; s < 14; s++) {
      g.strokeStyle = `rgba(90,40,15,${0.05 + rand() * 0.08})`;
      g.lineWidth = 1 + rand() * 1.5;
      const y = i * rh + rand() * rh;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(300, y + (rand() - 0.5) * 6, 700, y + (rand() - 0.5) * 6, 1024, y + (rand() - 0.5) * 4);
      g.stroke();
    }
    g.fillStyle = 'rgba(80,35,12,.75)';
    g.fillRect(0, i * rh, 1024, 3);
    g.fillRect(150 + rand() * 700, i * rh, 3, rh);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Direction given in world space, expressed in the boat's local frame. */
function worldToBoat(x: number, y: number, z: number): THREE.Vector3 {
  const c = Math.cos(-BOAT_YAW), s = Math.sin(-BOAT_YAW);
  return new THREE.Vector3(x * c + z * s, y, -x * s + z * c).normalize();
}

/** Surface height above world (x, z) at time t. */
export type HeightFn = (x: number, z: number, t: number) => number;

export interface Boat {
  group: THREE.Group;
  /** World position of the rod tip right now. */
  rodTip(target?: THREE.Vector3): THREE.Vector3;
  /** Rides the waves: heave, pitch and roll follow the surface under bow, stern and both sides. */
  update(t: number, dt: number, instant: boolean, heightAt: HeightFn): void;
}

export function createBoat(rand: Rand, anisotropy: number): Boat {
  const wood = woodTexture(rand, anisotropy);
  const woodIn = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.75, side: THREE.DoubleSide });
  const woodOut = new THREE.MeshStandardMaterial({ map: wood, color: 0xd9a27a, roughness: 0.8, side: THREE.DoubleSide });
  const rim = new THREE.MeshStandardMaterial({ color: 0xc4783f, roughness: 0.6, side: THREE.DoubleSide });
  const seatMat = new THREE.MeshStandardMaterial({ map: wood, color: 0xe8b88c, roughness: 0.7 });

  const group = new THREE.Group();
  const add = (m: THREE.Mesh) => { m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  const outerTop = ring(1.0, 1.0, 0.55), outerBottom = ring(0.9, 0.58, -0.3);
  const innerTop = ring(0.965, 0.9, 0.55), innerBottom = ring(0.86, 0.52, -0.02);
  add(new THREE.Mesh(wall(outerTop, outerBottom), woodOut));
  add(new THREE.Mesh(cap(outerBottom), woodOut));
  add(new THREE.Mesh(wall(outerTop, innerTop), rim));
  add(new THREE.Mesh(wall(innerTop, innerBottom), woodIn));
  add(new THREE.Mesh(cap(innerBottom), woodIn));
  for (const x of [-1.75, 0.15, 1.75]) {
    const w = profile(x / LENGTH + 0.5) * BEAM * 0.9 * 2 - 0.05;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, w), seatMat)).position.set(x, 0.38, 0);
  }

  // The fisher: a capsule in a yellow cap, facing screen-right.
  const facing = worldToBoat(1, 0, 0);
  const personMat = new THREE.MeshStandardMaterial({ color: 0x8592ad, roughness: 0.32, metalness: 0.05 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xe9b23f, roughness: 0.55 });
  const seat = new THREE.Vector3(0.15, 0, 0);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.9, 32), personMat)).position.set(seat.x, 0.9, seat.z);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.44, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), personMat)).position.set(seat.x, 1.35, seat.z);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.455, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), capMat)).position.set(seat.x, 1.37, seat.z);
  const brim = add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 24, 1, false, 0, Math.PI), capMat));
  brim.position.set(seat.x + facing.x * 0.36, 1.48, seat.z + facing.z * 0.36);
  brim.rotation.y = Math.atan2(facing.x, facing.z) + Math.PI / 2;
  brim.scale.set(1, 1, 1.1);
  const armGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.55, 12);
  for (const side of [-0.22, 0.22]) {
    const arm = add(new THREE.Mesh(armGeo, personMat));
    const off = new THREE.Vector3(-facing.z, 0, facing.x).multiplyScalar(side);
    arm.position.set(seat.x + facing.x * 0.42 + off.x, 1.08, seat.z + facing.z * 0.42 + off.z);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(facing.x, 0.35, facing.z).normalize());
  }

  // Oar resting toward the viewer.
  const oarMat = new THREE.MeshStandardMaterial({ color: 0xb8733d, roughness: 0.7 });
  const oar = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 4.2, 10), oarMat);
  shaft.rotation.z = Math.PI / 2; shaft.position.x = 2.1; oar.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.32), oarMat);
  blade.position.x = 4.55; oar.add(blade);
  oar.traverse((o) => { o.castShadow = true; });
  oar.position.set(-0.6, 0.55, 1.0);
  oar.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-0.41, -0.16, 0.91).normalize());
  group.add(oar);

  // Rod held out over the water to the right.
  const rodDir = worldToBoat(0.9, 0.44, -0.12);
  const rodLen = 4.8;
  const rodStart = new THREE.Vector3(seat.x + facing.x * 0.6, 1.08, seat.z + facing.z * 0.6);
  const rod = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.035, rodLen, 8), new THREE.MeshStandardMaterial({ color: 0x2e2a28, roughness: 0.5 })));
  rod.position.copy(rodStart).addScaledVector(rodDir, rodLen / 2);
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rodDir);
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.09, 16), new THREE.MeshStandardMaterial({ color: 0xb9c1c9, metalness: 0.7, roughness: 0.35 }));
  reel.position.copy(rodStart).addScaledVector(rodDir, 0.45).add(new THREE.Vector3(0, -0.1, 0));
  reel.quaternion.copy(rod.quaternion); reel.rotateZ(Math.PI / 2);
  group.add(reel);
  const tipLocal = rodStart.clone().addScaledVector(rodDir, rodLen);

  group.rotation.order = 'YZX';
  group.rotation.y = BOAT_YAW;
  group.position.copy(BOAT_POSITION);
  group.updateMatrixWorld();

  const ride = { y: 0, pitch: 0, roll: 0 };
  const fwd = { x: Math.cos(BOAT_YAW), z: -Math.sin(BOAT_YAW) };
  const side = { x: Math.sin(BOAT_YAW), z: Math.cos(BOAT_YAW) };
  const { x: bx, z: bz } = BOAT_POSITION;

  return {
    group,
    rodTip(target = new THREE.Vector3()) {
      return group.localToWorld(target.copy(tipLocal));
    },
    update(t, dt, instant, waterHeight) {
      const bow = waterHeight(bx + fwd.x * 2.6, bz + fwd.z * 2.6, t);
      const stern = waterHeight(bx - fwd.x * 2.6, bz - fwd.z * 2.6, t);
      const port = waterHeight(bx + side.x * 0.9, bz + side.z * 0.9, t);
      const starboard = waterHeight(bx - side.x * 0.9, bz - side.z * 0.9, t);
      const mid = waterHeight(bx, bz, t);
      // ease toward the surface so the boat feels like it has some weight
      const k = instant ? 1 : Math.min(1, dt * 2.6);
      ride.y += ((bow + stern + port + starboard + 2 * mid) / 6 - 0.03 - ride.y) * k;
      ride.pitch += (Math.atan2(bow - stern, 5.2) - ride.pitch) * k;
      ride.roll += (-Math.atan2(port - starboard, 1.8) * 1.4 - ride.roll) * k;
      group.position.y = ride.y;
      group.rotation.set(ride.roll, BOAT_YAW + Math.sin(t * 0.17) * 0.02, ride.pitch);
      group.updateMatrixWorld();
    },
  };
}
