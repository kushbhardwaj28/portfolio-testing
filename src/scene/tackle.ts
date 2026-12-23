import * as THREE from 'three';
import type { HeightFn } from './boat';

export interface Tackle {
  objects: THREE.Object3D[];
  /** Line runs from the rod tip straight down to the hook; the bobber rides the surface under the tip. */
  update(tip: THREE.Vector3, hookY: number, t: number, heightAt: HeightFn): void;
  /** Current height of the bobber's centre. */
  bobberY(): number;
  /** World position of the hook. */
  hookPosition(): THREE.Vector3;
}

export function createTackle(): Tackle {
  const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xf4f8fa, transparent: true, opacity: 0.85 }));
  line.frustumCulled = false;

  const bobber = new THREE.Group();
  bobber.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe0453a, roughness: 0.4 })));
  bobber.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf6f2ea, roughness: 0.4 })));

  const hook = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.85, roughness: 0.25 });
  const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), steel);
  shank.position.y = -0.21; hook.add(shank);
  const bend = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.02, 8, 20, Math.PI * 1.3), steel);
  bend.position.set(0.11, -0.42, 0); bend.rotation.z = Math.PI * 0.85; hook.add(bend);
  const bait = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.035, 8, 16), new THREE.MeshStandardMaterial({ color: 0xe8806a, roughness: 0.6 }));
  bait.position.set(0.04, -0.5, 0.02); bait.rotation.x = 1.2; hook.add(bait);
  hook.scale.setScalar(2.1);

  return {
    objects: [line, bobber, hook],
    bobberY: () => bobber.position.y,
    hookPosition: () => hook.position,
    update(tip, hookY, t, heightAt) {
      const sway = Math.sin(t * 0.7) * 0.06;
      hook.position.set(tip.x + sway, hookY, tip.z);
      hook.rotation.y = Math.sin(t * 0.5) * 0.4;
      bobber.position.set(tip.x, heightAt(tip.x, tip.z, t) + 0.04, tip.z);
      bobber.rotation.z = Math.sin(t * 1.3) * 0.12;
      const p = lineGeo.attributes.position as THREE.BufferAttribute;
      p.setXYZ(0, tip.x, tip.y, tip.z);
      p.setXYZ(1, tip.x + sway, hookY, tip.z);
      p.needsUpdate = true;
    },
  };
}
