import * as THREE from 'three';
import { rng } from './rng';
import { HORIZON, SKY_MID, SKY_TOP } from './palette';

function cloudTexture(seed: number): THREE.CanvasTexture {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  g.filter = 'blur(6px)';
  for (let i = 0; i < 14; i++) {
    const x = 90 + r() * 330, y = 150 - r() * 60, rad = 35 + r() * 45;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.7, 'rgba(255,255,255,0.75)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  g.filter = 'none';
  g.globalCompositeOperation = 'source-atop';
  const shade = g.createLinearGradient(0, 80, 0, 230);
  shade.addColorStop(0, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(176,196,222,0.55)');
  g.fillStyle = shade; g.fillRect(0, 0, 512, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ridge(z: number, base: number, amp: number, color: number, seed: number): THREE.Mesh {
  const r = rng(seed);
  const sh = new THREE.Shape();
  const x0 = -1600, x1 = 1600, n = 90;
  sh.moveTo(x0, -4);
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const h = base + amp * (0.55 * Math.sin(i * 0.37 + seed) + 0.3 * Math.sin(i * 1.13 + seed * 2) + 0.15 * (r() * 2 - 1));
    sh.lineTo(x, Math.max(1.5, h));
  }
  sh.lineTo(x1, -4); sh.lineTo(x0, -4);
  const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color, fog: false }));
  m.position.z = z;
  m.renderOrder = -0.5;
  return m;
}

/** Gradient sky dome, a few soft clouds and two hazy ridgelines on the horizon. Hidden underwater. */
export function createSky(): THREE.Object3D[] {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color(SKY_TOP) }, mid: { value: new THREE.Color(SKY_MID) }, hor: { value: new THREE.Color(HORIZON) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 mid; uniform vec3 hor; varying vec3 vP;
        void main(){
          float h = max(vP.y, 0.0);
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.12, h));
          c = mix(c, top, smoothstep(0.12, 0.45, h));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -1;

  const clouds = ([
    [-320, 150, -700, 420, 1],
    [80, 230, -800, 520, 2],
    [420, 130, -650, 360, 3],
    [-60, 90, -560, 260, 4],
    [650, 210, -760, 440, 5],
  ] as const).map(([x, y, z, size, seed]) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTexture(seed * 13), fog: false, depthWrite: false, transparent: true }));
    sp.position.set(x, y, z);
    sp.scale.set(size, size * 0.5, 1);
    sp.renderOrder = -1;
    return sp;
  });

  return [dome, ...clouds, ridge(-620, 14, 12, 0xb7cbd2, 3), ridge(-520, 8, 7, 0x93b2a9, 9)];
}
