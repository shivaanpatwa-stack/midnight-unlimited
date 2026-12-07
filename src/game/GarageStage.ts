import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp, Rng } from '../core/rng';
import type { Renderer } from '../core/Renderer';
import type { VehicleVisual } from '../vehicles/VehicleBuilder';
import { glowTexture, streakTexture } from '../world/Textures';

export class GarageStage {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(39, 1, 0.1, 90);
  private readonly environment: THREE.Texture;
  private readonly floorScuff: THREE.MeshStandardMaterial;
  private readonly carMount = new THREE.Group();
  private readonly target = new THREE.Vector3();
  private car: VehicleVisual | null = null;
  private yaw = -0.88;
  private targetYaw = -0.88;
  private rise = 0.17;
  private targetRise = 0.17;
  private zoom = 9.1;
  private targetZoom = 9.1;
  private manual = false;
  private time = 0;

  constructor(environment: THREE.Texture) {
    this.environment = environment;
    this.scene.environment = environment;
    this.scene.background = new THREE.Color(0x0a0c10);
    this.scene.fog = new THREE.FogExp2(0x12151b, 0.024);
    this.scene.add(this.carMount);
    this.scene.add(new THREE.HemisphereLight(0xb4c8e2, 0x424246, 1.42));
    this.directional(0xc3dcff, 1.85, -5, 5.5, 4);
    this.directional(0xfcebd2, 1.5, 3, 4, -6);
    this.directional(0xf1bc7a, 1.18, 7, 1, 0);

    const concrete = new THREE.MeshStandardMaterial({ color: 0x383b41, roughness: 0.83 });
    const column = new THREE.MeshStandardMaterial({ color: 0x4d525a, roughness: 0.76 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x191d24, roughness: 0.63, metalness: 0.42 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0xba8849, roughness: 0.55, metalness: 0.2 });
    const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.7, 3, 3.35) });
    const amber = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.64, 0.19) });
    const rng = new Rng(803);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#676970';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 12500; i++) {
      const n = rng.int(56, 128);
      ctx.fillStyle = `rgba(${n},${n},${n + 4},${rng.range(0.12, 0.3)})`;
      ctx.fillRect(rng.range(0, 512), rng.range(0, 512), rng.range(1, 6), rng.range(1, 4));
    }
    ctx.strokeStyle = '#464851';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 512, 512);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(10, 12);
    this.floorScuff = new THREE.MeshStandardMaterial({ map, color: 0x777e8a, metalness: 0.48, roughness: 0.34, envMapIntensity: 0.35 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(50, 56).rotateX(-Math.PI / 2), this.floorScuff);
    floor.position.y = -0.01;
    this.scene.add(floor);

    const roomParts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const surface = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
      let parts = roomParts.get(material);
      if (!parts) roomParts.set(material, parts = []);
      parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    };
    surface(50, 0.25, 56, 0, 5.7, 0, dark);
    for (const sign of [-1, 1]) {
      surface(50, 5.7, 0.55, 0, 2.85, sign * 14.4, concrete);
      surface(0.55, 5.7, 29, sign * 17.2, 2.85, 0, concrete);
      surface(48, 0.19, 0.08, 0, 1.05, sign * 14.08, stripe);
      surface(0.08, 0.19, 26, sign * 16.88, 1.05, 0, stripe);
      surface(52, 0.16, 0.16, 0, 2.75, sign * 14.06, dark);
      surface(0.16, 0.16, 28.5, sign * 16.84, 2.75, 0, dark);
      for (const x of [-13.1, -6.6, 6.6, 13.1]) {
        surface(1.17, 5.65, 1.15, x, 2.83, sign * 11.4, column);
        surface(1.22, 0.36, 1.2, x, 1.04, sign * 11.4, stripe);
        surface(0.35, 0.12, 0.06, x, 2.5, sign * 10.8, amber);
      }
      for (const x of [-9, 0, 9]) {
        surface(5.4, 3.65, 0.22, x, 1.82, sign * 14, dark);
        for (let i = 1; i < 15; i++) surface(5.44, 0.034, 0.06, x, i * 0.23, sign * 13.86, column);
      }
    }

    for (let z = -12; z <= 12; z += 4) {
      surface(35, 0.43, 0.33, 0, 5.37, z, concrete);
      for (const x of [-10, -3.8, 3.8, 10]) {
        surface(3.55, 0.15, 0.29, x, 5.11, z + 0.56, dark);
        surface(3.35, 0.036, 0.19, x, 5.03, z + 0.56, white);
      }
    }
    for (const side of [-1, 1]) {
      surface(0.055, 0.011, 5.2, side * 1.68, 0.003, 0, stripe);
      surface(0.41, 0.012, 0.054, side * 1.48, 0.003, -2.6, stripe);
      surface(0.41, 0.012, 0.054, side * 1.48, 0.003, 2.6, stripe);
      surface(0.08, 0.012, 24, side * 6.3, 0.001, 0, dark);
    }

    const floorReflection = new THREE.MeshBasicMaterial({
      map: streakTexture(), color: 0xb9c8e7, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.23, depthWrite: false,
    });
    for (const x of [-4.1, 3.8, 5.8]) {
      const reflection = new THREE.Mesh(new THREE.PlaneGeometry(1.13, 10).rotateX(-Math.PI / 2), floorReflection);
      reflection.position.set(x, 0.008, -4);
      this.scene.add(reflection);
    }
    const beam = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 2.43, 2.9) });
    for (const side of [-1, 1]) {
      for (const x of [-10, 0, 10]) {
        surface(5.5, 0.27, 0.25, x, 3.93, side * 13.93, dark);
        surface(5.0, 0.052, 0.14, x, 3.88, side * 13.75, beam);
        surface(6.1, 0.12, 1.1, x, 4.16, side * 13.4, concrete);
      }
    }
    for (const [material, parts] of roomParts) {
      const merged = mergeGeometries(parts);
      if (merged) this.scene.add(new THREE.Mesh(merged, material));
      for (const part of parts) part.dispose();
    }
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 7.8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x000000, transparent: true, opacity: 0.96, depthWrite: false }),
    );
    shadow.position.y = 0.014;
    this.scene.add(shadow);

    const bay = document.createElement('canvas');
    bay.width = 512;
    bay.height = 256;
    const label = bay.getContext('2d')!;
    label.fillStyle = '#b1b5b7';
    label.font = 'bold 126px sans-serif';
    label.fillText('B–03', 43, 152);
    label.font = '22px monospace';
    label.fillText('SERVICE LEVEL', 50, 200);
    const signage = new THREE.CanvasTexture(bay);
    signage.colorSpace = THREE.SRGBColorSpace;
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 2.05), new THREE.MeshBasicMaterial({
      map: signage, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
    }));
    plaque.position.set(-4.45, 3.5, -14.06);
    this.scene.add(plaque);
  }

  private directional(color: number, intensity: number, x: number, y: number, z: number): void {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    this.scene.add(light);
  }

  show(car: VehicleVisual): void {
    if (this.car !== car) this.car?.root.removeFromParent();
    this.car = car;
    this.carMount.add(car.root);
    car.root.position.set(0, 0, 0);
    car.root.rotation.set(0, 0, 0);
    car.body.position.set(0, 0, 0);
    car.body.rotation.set(0, 0, 0);
    car.root.visible = true;
    car.setLights(0, false);
    for (const wheel of car.wheels) {
      wheel.spin.rotation.set(0, 0, 0);
      wheel.pivot.rotation.set(0, wheel.front ? -0.14 : 0, 0);
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.82 ? 69 : aspect < 1.07 ? 51 : 39;
    this.camera.setViewOffset(1000 * aspect, 1000, aspect > 1.07 ? -1000 * aspect * 0.165 : 0, aspect > 1.07 ? 18 : 170, 1000 * aspect, 1000);
  }

  orbit(yaw: number, pitch: number, zoom: number): void {
    this.manual = true;
    this.targetYaw += yaw;
    this.targetRise = clamp(this.targetRise + pitch, 0.08, 0.47);
    this.targetZoom = clamp(this.targetZoom + zoom, 6.5, 12);
  }

  resetView(): void {
    this.targetYaw = -0.88;
    this.targetRise = 0.17;
    this.targetZoom = 9.1;
    this.manual = false;
    this.time = 0;
  }

  render(renderer: Renderer, dt: number, reducedMotion: boolean, reflections: boolean): void {
    if (!reducedMotion) this.time += dt;
    const sway = this.manual || reducedMotion ? 0 : Math.sin(this.time * 0.24) * 0.13;
    const blend = reducedMotion ? 1 : damp(7, dt);
    this.yaw += (this.targetYaw + sway - this.yaw) * blend;
    this.rise += (this.targetRise - this.rise) * blend;
    this.zoom += (this.targetZoom - this.zoom) * blend;
    const radius = this.zoom;
    this.camera.position.set(Math.sin(this.yaw) * radius, 0.72 + this.rise * Math.min(radius, 10), Math.cos(this.yaw) * radius);
    this.camera.lookAt(this.target.set(0, 0.77, 0));
    this.scene.environment = reflections ? this.environment : null;
    this.floorScuff.roughness = reflections ? 0.34 : 0.8;
    this.car?.setUnderglowPulse(this.time);
    renderer.renderer.toneMappingExposure = 1.02;
    renderer.setBloomStrength(0.30);
    renderer.render(this.scene, this.camera);
  }
}
