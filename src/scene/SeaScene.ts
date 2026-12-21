import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAM_SURFACE_Y, diveCameraY, diveState, hookY, smoothstep01 } from '../lib/dive';
import { createBoat } from './boat';
import { rng } from './rng';
import { createSeaLife } from './sealife';
import { createSky } from './sky';
import { Ocean } from './ocean';
import { createTackle } from './tackle';

export interface SeaSceneOptions {
  /** Screen position (CSS px) where the fishing line meets the water in the opening shot. */
  onLineAnchor?: (x: number, y: number) => void;
  reduceMotion?: boolean;
}

// Light levels are scaled by π: three.js uses physically based light units since r155.
const SUN = 1.2 * Math.PI;
const HEMI = 0.62 * Math.PI;
const AIR_FOG = new THREE.Color(0xbfd9e2);
// three.js r128 (which the look was tuned on) blended fog in after the sRGB conversion; current
// three.js blends it before. Linearising the underwater fog colours once more keeps the same depth.
const SHALLOW = new THREE.Color(0x2f8ea8).convertSRGBToLinear();
const DEEP = new THREE.Color(0x0b2c40).convertSRGBToLinear();
/** Camera pitch that puts the horizon one third of the way down the screen (fov 70). */
const PITCH = Math.atan(Math.tan((35 * Math.PI) / 180) / 3);

/**
 * The whole 3D sea behind the page. It reads window.scrollY every frame and poses the camera,
 * the hook and the underwater atmosphere from it (see lib/dive.ts for the mapping).
 */
export class SeaScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1500);
  private raf = 0;
  private clock = new THREE.Clock();
  private lastT = 0;
  private vw = 1;
  private vh = 1;
  private poseA = { p: new THREE.Vector3(), t: new THREE.Vector3() };
  private poseB = { p: new THREE.Vector3(), t: new THREE.Vector3() };
  private lookTarget = new THREE.Vector3();
  private tip = new THREE.Vector3();
  private clear = new THREE.Color();
  private line: { x: number; z: number };

  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fog: THREE.Fog;
  private backdrop: THREE.Mesh;
  private waterBody: THREE.Mesh;
  private refraction: THREE.WebGLRenderTarget;
  private bufferSize = new THREE.Vector2();
  private aboveOnly: THREE.Object3D[];
  private boat: ReturnType<typeof createBoat>;
  private tackle: ReturnType<typeof createTackle>;
  private ocean: Ocean;
  private life: ReturnType<typeof createSeaLife>;

  constructor(canvas: HTMLCanvasElement, private opts: SeaSceneOptions = {}) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const rand = rng(7);
    const scene = this.scene;

    this.hemi = new THREE.HemisphereLight(0xffe4c6, 0xc98a52, HEMI);
    this.sun = new THREE.DirectionalLight(0xfff0d8, SUN);
    this.sun.position.set(7, 22, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 80 });
    this.sun.shadow.bias = -0.0005;
    scene.add(this.hemi, this.sun);

    this.boat = createBoat(rand, renderer.capabilities.getMaxAnisotropy());
    scene.add(this.boat.group);
    const tip = this.boat.rodTip();
    this.line = { x: tip.x, z: tip.z };

    this.ocean = new Ocean(renderer);
    scene.add(this.ocean.surface.mesh);

    this.aboveOnly = createSky();
    scene.add(...this.aboveOnly);

    this.tackle = createTackle();
    scene.add(...this.tackle.objects);

    this.life = createSeaLife(rand, this.line, (m) => this.ocean.receiveCaustics(m));
    scene.add(...this.life.objects, ...this.life.shallow, ...this.life.rays, this.life.particles);

    this.fog = new THREE.Fog(AIR_FOG.clone(), 45, 220);
    scene.fog = this.fog;
    this.backdrop = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, depthWrite: false }));
    this.backdrop.renderOrder = -2;
    scene.add(this.backdrop);
    // An open-topped volume of water under the sea: whenever a view ray passes below the surface
    // (e.g. with the camera right at the waterline) it ends in water colour, never the sky dome.
    const bodyGeo = new THREE.CylinderGeometry(1400, 1400, 70, 48, 1, true);
    bodyGeo.translate(0, -35, 0);
    const floorGeo = new THREE.CircleGeometry(1400, 48);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(0, -70, 0);
    this.waterBody = new THREE.Mesh(mergeGeometries([bodyGeo, floorGeo]), new THREE.MeshBasicMaterial({ color: SHALLOW.clone(), side: THREE.DoubleSide, fog: false }));
    this.waterBody.renderOrder = -1;
    scene.add(this.waterBody);

    // what lies under the surface, rendered without the water each frame for refraction
    this.refraction = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });

    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  start(): void {
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.ocean.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    });
    this.refraction.depthTexture?.dispose();
    this.refraction.dispose();
    this.renderer.dispose();
  }

  /** Re-measure the viewport, re-derive both camera poses and report where the line meets the water. */
  resize(): void {
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    const aspect = this.vw / this.vh;
    this.renderer.setSize(this.vw, this.vh, false);
    // half resolution is plenty for a view that is blurred by waves and absorbed by water
    const pr = this.renderer.getPixelRatio() * 0.5;
    this.refraction.setSize(Math.max(1, Math.floor(this.vw * pr)), Math.max(1, Math.floor(this.vh * pr)));
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    // A: aerial shot, boat on the left third, horizon a third of the way down.
    const ax = this.line.x + 1.2 * aspect - (aspect < 1 ? (1 - aspect) * 3 : 0);
    this.poseA.p.set(ax, 8, 14);
    this.poseA.t.set(ax, 8 - Math.sin(PITCH) * 10, 14 - Math.cos(PITCH) * 10);
    // B: just under the surface, level, with the line on the left and room for panels on the right.
    const bx = this.line.x + 2.52 * aspect;
    this.poseB.p.set(bx, CAM_SURFACE_Y, this.line.z + 9);
    this.poseB.t.set(bx, CAM_SURFACE_Y, this.line.z - 1);

    if (this.opts.onLineAnchor) {
      this.camera.position.copy(this.poseA.p);
      this.camera.lookAt(this.poseA.t);
      this.camera.updateMatrixWorld();
      const v = new THREE.Vector3(this.line.x, 0, this.line.z).project(this.camera);
      this.opts.onLineAnchor((v.x * 0.5 + 0.5) * this.vw, (-v.y * 0.5 + 0.5) * this.vh);
    }
  }

  private poseCamera(hero: number, dive: number, t: number): void {
    if (hero < 1) {
      const e = smoothstep01(hero);
      this.camera.position.lerpVectors(this.poseA.p, this.poseB.p, e);
      this.lookTarget.lerpVectors(this.poseA.t, this.poseB.t, e);
    } else {
      const y = diveCameraY(dive);
      this.camera.position.set(this.poseB.p.x + Math.sin(t * 0.4) * 0.08, y + Math.sin(t * 0.6) * 0.05, this.poseB.p.z);
      this.lookTarget.set(this.poseB.t.x, y - 0.6 * dive, this.poseB.t.z);
    }
    this.camera.lookAt(this.lookTarget);
  }

  private frame(): void {
    this.raf = requestAnimationFrame(this.frame);
    const reduce = !!this.opts.reduceMotion;
    const t = reduce ? 0 : this.clock.getElapsedTime();
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - this.vh);
    const { hero, dive } = diveState(window.scrollY, this.vh, maxScroll);
    this.poseCamera(hero, dive, t);
    const camY = this.camera.position.y;
    // above or below the actual waves at the camera, not the flat y = 0 plane
    const underwater = this.ocean.isUnderwater(this.camera.position, t);

    const heightAt = (x: number, z: number, time: number) => this.ocean.heightAt(x, z, time);
    this.boat.update(t, dt, reduce, heightAt);
    const tip = this.boat.rodTip(this.tip);
    this.tackle.update(tip, hookY(camY, dive), t, heightAt);
    const b = this.boat.group;
    this.ocean.update(t, dt, this.camera,
      { x: b.position.x, z: b.position.z, y: b.position.y, yaw: b.rotation.y, pitch: b.rotation.z, roll: b.rotation.x },
      { x: tip.x, z: tip.z, y: this.tackle.bobberY() }, underwater);
    this.life.update(t);

    for (const o of this.aboveOnly) o.visible = !underwater;
    for (const o of this.life.objects) o.visible = underwater;
    this.backdrop.visible = underwater;
    // the water volume only fills views below the surface from above; underwater the fog does that
    this.waterBody.visible = !underwater;
    this.life.particles.visible = underwater;

    const waterColour = (this.waterBody.material as THREE.MeshBasicMaterial).color;
    if (underwater) {
      const dk = Math.min(1, dive * 1.1);
      waterColour.copy(SHALLOW).lerp(DEEP, dk);
      this.fog.color.copy(SHALLOW).lerp(DEEP, dk);
      this.fog.near = 1.5;
      this.fog.far = 42 - 20 * dk;
      this.clear.copy(SHALLOW).lerp(DEEP, dk);
      this.renderer.setClearColor(this.clear);
      this.sun.intensity = SUN * (1 - 0.7 * dk);
      this.hemi.intensity = HEMI * (1 - 0.45 * dk);
    } else {
      waterColour.copy(SHALLOW);
      this.fog.color.copy(AIR_FOG);
      this.fog.near = 45;
      this.fog.far = 220;
      this.sun.intensity = SUN;
      this.hemi.intensity = HEMI;
    }
    for (const r of this.life.rays) {
      const mat = r.material as THREE.MeshBasicMaterial;
      mat.opacity = underwater ? r.userData.base * (0.65 + 0.35 * Math.sin(t * 0.5 + r.userData.phase)) * Math.max(0, 1 - dive * 1.7) : 0;
    }

    if (!underwater) {
      const surface = this.ocean.surface.mesh;
      surface.visible = false;
      this.renderer.setRenderTarget(this.refraction);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      surface.visible = true;
      this.ocean.surface.setRefraction(this.refraction, this.camera, this.renderer.getDrawingBufferSize(this.bufferSize));
    } else {
      this.ocean.surface.setRefraction(null, this.camera, this.bufferSize);
    }
    this.renderer.render(this.scene, this.camera);
  }
}
