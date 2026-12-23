import * as THREE from 'three';
import { rng } from './rng';
import type { Atmosphere } from './environment/atmosphere';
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

function moonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.28, 'rgba(240,244,255,0.95)');
  glow.addColorStop(0.34, 'rgba(200,215,255,0.25)');
  glow.addColorStop(1, 'rgba(200,215,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Gradient sky dome with a sun glow, soft clouds that drift with the wind, two hazy ridgelines,
 * and stars and a moon at night. Everything here is hidden underwater.
 */
export class Sky {
  readonly objects: THREE.Object3D[];
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private clouds: THREE.Sprite[];
  private ridges: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>[];
  private stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private moon: THREE.Sprite;
  private wind = new THREE.Vector2();
  private night = 0;
  private shown = true;

  constructor() {
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(900, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color(SKY_TOP) }, mid: { value: new THREE.Color(SKY_MID) }, hor: { value: new THREE.Color(HORIZON) },
          sunDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() }, disc: { value: new THREE.Color(0xfff6e0) }, discStrength: { value: 0 },
        },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 disc; uniform float discStrength;
          varying vec3 vP;
          void main(){
            float h = max(vP.y, 0.0);
            vec3 c = mix(hor, mid, smoothstep(0.0, 0.12, h));
            c = mix(c, top, smoothstep(0.12, 0.45, h));
            // glow around the sun (or moon), wider and warmer near the horizon
            float d = max(dot(normalize(vP), sunDir), 0.0);
            c += disc * (pow(d, 900.0) * 6.0 + pow(d, 24.0) * 0.35 + pow(d, 4.0) * 0.12) * discStrength;
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.dome.renderOrder = -1;

    // the first few are always out; the rest fill in as cloud cover rises
    this.clouds = ([
      [-320, 150, -700, 420, 1],
      [80, 230, -800, 520, 2],
      [420, 130, -650, 360, 3],
      [-60, 90, -560, 260, 4],
      [650, 210, -760, 440, 5],
      [-700, 180, -760, 480, 6],
      [250, 120, -600, 330, 7],
      [-480, 250, -840, 560, 8],
      [900, 140, -700, 400, 9],
      [-150, 300, -880, 600, 10],
      [520, 280, -860, 580, 11],
      [-900, 120, -650, 380, 12],
      [120, 70, -540, 300, 13],
      [-560, 80, -580, 320, 14],
    ] as const).map(([x, y, z, size, seed]) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTexture(seed * 13), fog: false, depthWrite: false, transparent: true }));
      sp.position.set(x, y, z);
      sp.scale.set(size, size * 0.5, 1);
      sp.renderOrder = -1;
      return sp;
    });

    this.ridges = [ridge(-620, 14, 12, 0xb7cbd2, 3), ridge(-520, 8, 7, 0x93b2a9, 9)] as THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>[];

    const r = rng(42), starPos: number[] = [];
    for (let i = 0; i < 1400; i++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.03, s = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(a) * s * 850, y * 850, Math.sin(a) * s * 850);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.renderOrder = -1;

    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false, transparent: true, opacity: 0 }));
    this.moon.scale.set(90, 90, 1);
    this.moon.renderOrder = -1;

    this.objects = [this.dome, this.stars, this.moon, ...this.clouds, ...this.ridges];
  }

  /** Recolour everything for a time of day. */
  apply(a: Atmosphere): void {
    const u = this.dome.material.uniforms;
    u.top.value.copy(a.skyTop);
    u.mid.value.copy(a.skyMid);
    u.hor.value.copy(a.horizon);
    u.disc.value.copy(a.disc);
    u.sunDir.value.copy(a.lightDir);
    u.discStrength.value = a.night > 0.5 ? 0.25 : 1;
    const shown = 4 + a.cloudCover * (this.clouds.length - 4);
    this.clouds.forEach((c, i) => {
      const m = c.material as THREE.SpriteMaterial;
      m.color.copy(a.cloud);
      m.opacity = THREE.MathUtils.clamp(shown - i, 0, 1) * (0.85 + 0.15 * a.cloudCover);
    });
    this.ridges[0].material.color.copy(a.ridgeFar);
    this.ridges[1].material.color.copy(a.ridgeNear);
    this.stars.material.opacity = a.night * 0.9;
    (this.moon.material as THREE.SpriteMaterial).opacity = a.night;
    this.moon.position.copy(a.lightDir).multiplyScalar(700);
    this.night = a.night;
    this.setVisible(this.shown);
  }

  /** Show the sky (above water) or hide it (underwater). Stars and the moon only show at night. */
  setVisible(shown: boolean): void {
    this.shown = shown;
    for (const o of this.objects) o.visible = shown;
    this.stars.visible = this.moon.visible = shown && this.night > 0.01;
  }

  /** Wind in m/s toward a direction (radians, 0 = +x, π/2 = away from the viewer). */
  setWind(speed: number, direction: number): void {
    this.wind.set(Math.cos(direction), -Math.sin(direction)).multiplyScalar(speed);
  }

  update(dt: number): void {
    // clouds drift with the wind and wrap around
    for (const c of this.clouds) {
      c.position.x += this.wind.x * dt * 0.8;
      c.position.z += this.wind.y * dt * 0.4;
      if (c.position.x > 1100) c.position.x -= 2200;
      if (c.position.x < -1100) c.position.x += 2200;
      c.position.z = THREE.MathUtils.clamp(c.position.z, -900, -450);
    }
  }
}
