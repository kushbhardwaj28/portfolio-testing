import * as THREE from 'three';
import { Flock } from './flock';
import { Jellyfish } from './jellyfish';
import type { Rand } from './rng';

export const FLOOR_Y = -50;
const WORLD = 120;

export interface SeaLife {
  /** Everything here is only shown once the camera is underwater. */
  objects: THREE.Object3D[];
  /** A small school just under the boat, always shown so it can be seen through the surface. */
  shallow: THREE.Object3D[];
  rays: THREE.Mesh[];
  particles: THREE.Points;
  /** Scale the number of fish in every school (1 = default). */
  setFishDensity(multiplier: number): void;
  /** `threat` is the hook: fish dart away from it. */
  update(t: number, dt: number, threat?: THREE.Vector3): void;
}

function floorTexture(rand: Rand): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9c8a6a'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 60; i++) {
    const x = rand() * 1024, y = rand() * 1024, r = 40 + rand() * 120;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rand() < 0.5 ? 'rgba(180,160,120,.35)' : 'rgba(100,90,70,.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let j = 0; j < 20000; j++) { g.fillStyle = `rgba(60,50,35,${(rand() * 0.14).toFixed(3)})`; g.fillRect(rand() * 1024, rand() * 1024, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  return t;
}

function sandPatchTexture(rand: Rand): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(256, 256, 20, 256, 256, 256);
  gr.addColorStop(0, '#d8b27e'); gr.addColorStop(0.75, '#b89466'); gr.addColorStop(1, 'rgba(150,128,96,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(80,60,30,${(rand() * 0.12).toFixed(3)})`; g.fillRect(rand() * 512, rand() * 512, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
    const h = 1 - Math.abs(x - 31.5) / 32, v = Math.pow(1 - y / 256, 1.6);
    const o = (y * 64 + x) * 4;
    img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 240; img.data[o + 3] = Math.pow(h, 2.2) * v * 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/**
 * Fish schools (one band per section), jellyfish, rock stacks, kelp, the sea floor with its chest
 * and starfish, light rays and drifting particles. `line` is where the fishing line enters the water.
 */
export function createSeaLife(rand: Rand, line: { x: number; z: number }, receiveCaustics: (m: THREE.MeshStandardMaterial) => void): SeaLife {
  const { x: LX, z: LZ } = line;
  const objects: THREE.Object3D[] = [];
  const add = <T extends THREE.Object3D>(o: T) => { objects.push(o); return o; };
  // Opaque lit surfaces down here receive caustics from the simulated sea surface.
  const lit = <T extends THREE.MeshStandardMaterial>(m: T) => { receiveCaustics(m); return m; };

  // Sea floor, with a dark plane under it so nothing reads as a void.
  const under = add(new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), lit(new THREE.MeshStandardMaterial({ color: 0x1d4c62, roughness: 1 }))));
  under.rotation.x = -Math.PI / 2; under.position.y = FLOOR_Y - 0.6;
  const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD), lit(new THREE.MeshStandardMaterial({ map: floorTexture(rand), roughness: 1 }))));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y;

  // Fish schools, one band per section, each steered as a flock
  const schoolDefs: { y: number; n: number; color: number; size: number; speed: number }[] = [
    { y: -9, n: 9, color: 0xb9cad6, size: 0.75, speed: 1.2 },
    { y: -15, n: 7, color: 0xf2c14e, size: 0.9, speed: 0.9 },
    { y: -22, n: 11, color: 0x8fd3c9, size: 0.6, speed: 1.4 },
    { y: -29, n: 6, color: 0xef7d3c, size: 1.0, speed: 0.8 },
    { y: -35, n: 8, color: 0x9a8be6, size: 0.7, speed: 1.1 },
    { y: -42, n: 6, color: 0xb9cad6, size: 0.9, speed: 0.7 },
  ];
  const schools = schoolDefs.map((d) => {
    const flock = new Flock({
      bounds: new THREE.Box3(new THREE.Vector3(LX - 9, d.y - 1.6, LZ - 9), new THREE.Vector3(LX + 20, d.y + 1.6, LZ - 0.5)),
      material: lit(new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.35, metalness: 0.35 })),
      count: d.n, size: d.size, speed: d.speed, rand,
    });
    add(flock.group);
    return { flock, base: d.n };
  });

  // A small school just under the boat, visible through the surface from above
  const shallowSchool = {
    flock: new Flock({
      bounds: new THREE.Box3(new THREE.Vector3(LX - 7, -2.8, LZ - 2.5), new THREE.Vector3(LX + 1.5, -0.8, LZ + 4)),
      material: lit(new THREE.MeshStandardMaterial({ color: 0xd9a54a, roughness: 0.4, metalness: 0.3 })),
      count: 7, size: 0.6, speed: 0.7, rand,
    }),
    base: 7,
  };

  // Rock stacks rising from the floor
  const rockMats = [0x8a8170, 0x6e6a5c].map((c) => lit(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })));
  const outcrop = (x: number, z: number, h: number, w: number) => {
    const parts = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < parts; i++) {
      const r = w * (1 - (i / parts) * 0.6) * (0.8 + rand() * 0.4);
      const m = add(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), rockMats[rand() < 0.5 ? 0 : 1]));
      m.position.set(x + (rand() - 0.5) * w * 0.6, FLOOR_Y + (i * h) / parts + r * 0.4, z + (rand() - 0.5) * w * 0.6);
      m.scale.set(1, 0.9 + rand() * 0.5, 1);
      m.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    }
  };
  outcrop(LX - 9, LZ - 8, 14, 4);
  outcrop(LX - 4, LZ - 14, 20, 5);
  outcrop(LX + 15, LZ - 12, 16, 4.5);
  outcrop(LX - 3.5, LZ - 3, 3, 1.6);
  outcrop(LX + 8, LZ - 6, 4, 2);

  // Kelp
  const kelpMats = [0x3f8a4a, 0x5d9a3a, 0x2f7a5a].map((c) => lit(new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })));
  const kelps: { g: THREE.Group; phase: number }[] = [];
  for (let i = 0; i < 40; i++) {
    const h = 4 + rand() * 10, lean = (rand() - 0.5) * 1.2, pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 6; s++) { const t = s / 6; pts.push(new THREE.Vector3(Math.sin(t * 2.2 + rand()) * 0.35 + lean * t, t * h, Math.cos(t * 1.7) * 0.25)); }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.09 + rand() * 0.05, 6, false), kelpMats[Math.floor(rand() * 3)]);
    const g = add(new THREE.Group());
    g.add(m);
    g.position.set(LX - 12 + rand() * 30, FLOOR_Y + 0.1, LZ - 14 + rand() * 11);
    kelps.push({ g, phase: rand() * 6 });
  }

  // Jellyfish, swimming by pulses
  const jellyMat = new THREE.MeshStandardMaterial({
    color: 0xf4b8d4, emissive: new THREE.Color().setHex(0xd9709f, THREE.LinearSRGBColorSpace), emissiveIntensity: 0.35,
    transparent: true, opacity: 0.6, roughness: 0.3, side: THREE.DoubleSide, depthWrite: false,
  });
  const tentacleMat = new THREE.LineBasicMaterial({ color: 0xf6c9de, transparent: true, opacity: 0.45 });
  const domeGeo = new THREE.SphereGeometry(0.6, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const jellies = ([[-8, -11, -3, 1.0], [-5, -19, -5, 0.8], [-10, -26, -2, 1.2], [-4, -33, -6, 0.9], [-7, -40, -4, 1.0], [13, -16, -8, 0.9], [16, -30, -9, 1.1]] as const).map(([dx, y, dz, s]) => {
    const j = new Jellyfish(new THREE.Vector3(LX + dx, y, LZ + dz), s, domeGeo, jellyMat, tentacleMat, rand);
    add(j.group);
    return j;
  });

  // The bottom: sand patch, glowing chest, starfish
  const sand = add(new THREE.Mesh(new THREE.CircleGeometry(16, 48), lit(new THREE.MeshStandardMaterial({ map: sandPatchTexture(rand), roughness: 1, transparent: true }))));
  sand.rotation.x = -Math.PI / 2; sand.position.set(LX + 5, FLOOR_Y + 0.06, LZ - 3);

  const chest = add(new THREE.Group());
  const chestWood = lit(new THREE.MeshStandardMaterial({ color: 0x8a5230, roughness: 0.7 }));
  const chestBand = new THREE.MeshStandardMaterial({ color: 0xd6a63c, metalness: 0.6, roughness: 0.35 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.0), chestWood); box.position.y = 0.45; chest.add(box);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 16, 1, false, 0, Math.PI), chestWood);
  lid.rotation.z = Math.PI / 2; lid.position.y = 0.9; chest.add(lid);
  for (const x of [-0.55, 0.55]) { const band = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 1.04), chestBand); band.position.set(x, 0.46, 0); chest.add(band); }
  const glow = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  glow.position.y = 0.92; chest.add(glow);
  chest.position.set(LX + 1.6, FLOOR_Y + 0.05, LZ - 2.4); chest.rotation.y = -0.4;
  const chestLight = add(new THREE.PointLight(0xffc86b, 2.4 * Math.PI, 10, 2));
  chestLight.position.set(LX + 1.6, FLOOR_Y + 1.8, LZ - 1.4);

  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 0.16 : 0.42;
    if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r); else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  for (const [x, z, color] of [[LX + 3.4, LZ - 0.8, 0xf08a5d], [LX + 6.5, LZ - 4.0, 0xe9648a], [LX + 0.2, LZ - 0.4, 0xf4c25b]]) {
    const m = add(new THREE.Mesh(starGeo, lit(new THREE.MeshStandardMaterial({ color, roughness: 0.6 }))));
    m.rotation.x = -Math.PI / 2; m.rotation.z = rand() * 6; m.position.set(x, FLOOR_Y + 0.1, z);
  }

  // Light rays slanting down from the surface (faded in by the scene as you dive)
  const rayTex = rayTexture();
  const rays: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const ray = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6 + rand() * 2.2, 34),
      new THREE.MeshBasicMaterial({ map: rayTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }),
    );
    ray.position.set(LX - 2 + rand() * 18, -16, LZ - 9 + rand() * 7);
    ray.rotation.z = 0.18 + rand() * 0.12;
    ray.userData = { phase: rand() * 6, base: 0.12 + rand() * 0.12 };
    rays.push(ray);
  }

  const partPos: number[] = [];
  for (let i = 0; i < 900; i++) partPos.push(LX - 6 + rand() * 26, FLOOR_Y + rand() * -FLOOR_Y, LZ - 12 + rand() * 20);
  const partGeo = new THREE.BufferGeometry();
  partGeo.setAttribute('position', new THREE.Float32BufferAttribute(partPos, 3));
  const particles = new THREE.Points(partGeo, new THREE.PointsMaterial({ color: 0xdff6ff, size: 0.07, transparent: true, opacity: 0.55, depthWrite: false }));

  return {
    objects,
    shallow: [shallowSchool.flock.group],
    rays,
    particles,
    setFishDensity(m) {
      for (const s of [...schools, shallowSchool]) s.flock.setCount(Math.max(1, Math.round(s.base * m)));
    },
    update(t, dt, threat) {
      for (const s of schools) s.flock.update(dt, t, threat);
      shallowSchool.flock.update(dt, t, threat);
      for (const j of jellies) j.update(dt, t);
      for (const k of kelps) {
        k.g.rotation.z = Math.sin(t * 0.6 + k.phase) * 0.08;
        k.g.rotation.x = Math.cos(t * 0.5 + k.phase) * 0.05;
      }
    },
  };
}
