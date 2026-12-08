import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../core/rng';
import type { Renderer } from '../core/Renderer';
import type { BodyShape } from '../vehicles/VehicleDefs';
import type { VehicleVisual } from '../vehicles/VehicleBuilder';
import { glowTexture, streakTexture } from '../world/Textures';
import type { ShowroomView } from './EngineAPI';

interface Shot {
  yaw: number;
  rise: number;
  distance: number;
  focus: 'car' | 'wheel' | 'front' | 'rear' | 'roof';
}

const SHOTS: Record<Exclude<ShowroomView, 'hidden'>, Shot> = {
  home: { yaw: -1.02, rise: 0.125, distance: 7.85, focus: 'car' },
  paint: { yaw: -0.86, rise: 0.25, distance: 7.55, focus: 'car' },
  wheels: { yaw: -1.37, rise: 0.11, distance: 3.5, focus: 'wheel' },
  body: { yaw: -2.22, rise: 0.16, distance: 6.25, focus: 'rear' },
  front: { yaw: -0.55, rise: 0.10, distance: 5.95, focus: 'front' },
  graphics: { yaw: -1.43, rise: 0.28, distance: 6.2, focus: 'roof' },
  lights: { yaw: -0.42, rise: 0.055, distance: 5.75, focus: 'front' },
  tuning: { yaw: -1.08, rise: 0.18, distance: 7.45, focus: 'car' },
  dealer: { yaw: -0.89, rise: 0.105, distance: 8.0, focus: 'car' },
};

export class GarageStage {
  private readonly environment: THREE.Texture;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(37, 1, 0.1, 80);
  private readonly floor: THREE.MeshStandardMaterial;
  private readonly carMount = new THREE.Group();
  private readonly focus = new THREE.Vector3(0, 0.66, 0);
  private readonly targetFocus = new THREE.Vector3();
  private car: VehicleVisual | null = null;
  private shape: BodyShape | null = null;
  private view: Exclude<ShowroomView, 'hidden'> = 'home';
  private yaw = SHOTS.home.yaw;
  private targetYaw = SHOTS.home.yaw;
  private rise = SHOTS.home.rise;
  private targetRise = SHOTS.home.rise;
  private zoom = SHOTS.home.distance;
  private targetZoom = SHOTS.home.distance;
  private manual = false;
  private time = 0;
  private arrival = 0;

  constructor(environment: THREE.Texture) {
    this.environment = environment;
    this.scene.background = new THREE.Color(0x0d0b0f);
    this.scene.fog = new THREE.FogExp2(0x100c11, 0.035);
    this.scene.add(this.carMount, new THREE.HemisphereLight(0xc5c8d2, 0x524349, 1.25));
    this.directional(0xfff4ef, 0.95, 0, 8, 0.6);
    this.directional(0xe2e7ff, 0.92, 4, 4, -5);
    this.directional(0xed7083, 0.52, 3, 1.5, 2);

    this.floor = new THREE.MeshStandardMaterial({ color: 0x24212a, metalness: 0.44, roughness: 0.51, envMapIntensity: 0.52 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 48).rotateX(-Math.PI / 2), this.floor);
    floor.position.y = -0.026;
    this.scene.add(floor);
    const graphite = new THREE.MeshStandardMaterial({ color: 0x302c32, roughness: 0.82, envMapIntensity: 0.32 });
    const ribs = new THREE.MeshStandardMaterial({ color: 0x19171d, roughness: 0.72, metalness: 0.3, envMapIntensity: 0.3 });
    const deck = new THREE.MeshStandardMaterial({ color: 0x27242d, roughness: 0.58, metalness: 0.32, envMapIntensity: 0.56 });
    const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.88, 1.84) });
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 0.055, 0.12) });
    const darkRed = new THREE.MeshBasicMaterial({ color: 0x763242 });
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const box = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
      let group = parts.get(mat);
      if (!group) parts.set(mat, group = []);
      group.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    };
    box(deck, 8.1, 0.018, 11.25, 0, -0.012, 0);
    box(ribs, 37, 0.2, 38, 0, 5.3, 0);
    for (const side of [-1, 1]) {
      box(graphite, 38, 5.4, 0.45, 0, 2.7, side * 11.4);
      box(graphite, 0.45, 5.4, 24, side * 12.4, 2.7, 0);
      box(ribs, 38, 0.48, 0.45, 0, 0.23, side * 11.16);
      box(ribs, 0.45, 0.48, 24, side * 12.16, 0.23, 0);
      box(red, 38, 0.032, 0.08, 0, 0.47, side * 10.93);
      box(red, 0.08, 0.032, 24, side * 11.94, 0.47, 0);
      box(darkRed, 0.025, 0.018, 11.22, side * 4.06, -0.004, 0);
      box(darkRed, 8.11, 0.018, 0.025, 0, -0.004, side * 5.62);
      for (const slot of [-9, -6, -3, 0, 3, 6, 9]) {
        box(ribs, 0.08, 5.2, 0.16, slot, 2.65, side * 11.09);
        box(ribs, 0.16, 5.2, 0.08, side * 12.09, 2.65, slot);
      }
      for (const x of [-8.1, -3.35, 3.35, 8.1]) {
        box(ribs, 0.44, 0.18, 8.5, x, 5.07, side * 4.7);
        box(white, 0.065, 0.04, 8.25, x, 4.96, side * 4.7);
      }
      for (const end of [-1, 1]) box(white, 0.025, 2.8, 0.12, side * 11.98, 2.45, end * 9.8);
    }
    for (const [mat, geometry] of parts) {
      const merged = mergeGeometries(geometry);
      if (merged) this.scene.add(new THREE.Mesh(merged, mat));
      for (const boxGeometry of geometry) boxGeometry.dispose();
    }
    this.glow(0x000000, 4.25, 6.3, 0, 0.015, 0, 1, false);
    this.glow(0x522735, 26, 20, 1, 0.008, -6.5, 0.52);
    this.glow(0x82899f, 11, 12, -2.3, 0.009, 2, 0.15);
    const reflectedStrip = new THREE.MeshBasicMaterial({ map: streakTexture(), color: 0xd0b8b9, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    const reflectionPlane = new THREE.PlaneGeometry(0.58, 13).rotateX(-Math.PI / 2);
    for (const x of [-7.6, -3.5, 3.5, 7.6]) {
      const strip = new THREE.Mesh(reflectionPlane, reflectedStrip);
      strip.position.set(x, 0.012, -3.3);
      this.scene.add(strip);
    }
  }

  private glow(color: number, w: number, d: number, x: number, y: number, z: number, opacity: number, additive = true): void {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: glowTexture(), color, opacity, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
  }

  private directional(color: number, intensity: number, x: number, y: number, z: number): void {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    this.scene.add(light);
  }

  show(car: VehicleVisual, shape: BodyShape): void {
    if (this.car === car && car.root.parent === this.carMount) return;
    this.arrival = this.car && this.car !== car ? 1 : 0;
    this.car?.root.removeFromParent();
    this.car = car;
    this.shape = shape;
    this.carMount.add(car.root);
    car.root.position.set(0, 0, 0);
    car.root.rotation.set(0, 0, 0);
    car.body.position.set(0, car.rideOffset, 0);
    car.body.rotation.set(0, 0, 0);
    car.root.visible = true;
    car.setLights(0, this.view === 'lights');
    for (const wheel of car.wheels) {
      wheel.spin.rotation.set(0, 0, 0);
      wheel.pivot.rotation.set(0, wheel.front ? -0.11 : 0, 0);
    }
    this.frameShot();
  }

  setView(view: Exclude<ShowroomView, 'hidden'>): void {
    if (view === this.view) return;
    this.view = view;
    this.car?.setLights(0, view === 'lights');
    this.resetView();
    this.resize(this.camera.aspect);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    const compact = window.innerWidth <= 780;
    this.camera.fov = compact ? (aspect < 0.72 ? 70 : 51) : aspect < 1.3 ? 45 : 37;
    const x = compact ? 0 : this.view === 'home' ? -0.164 : -0.162;
    const y = compact ? 0.225 : this.view === 'home' ? -0.09 : -0.012;
    this.camera.setViewOffset(1000 * aspect, 1000, 1000 * aspect * x, 1000 * y, 1000 * aspect, 1000);
  }

  orbit(yaw: number, pitch: number, zoom: number): void {
    this.manual = true;
    this.targetYaw += yaw;
    this.targetRise = clamp(this.targetRise + pitch, -0.02, 0.55);
    this.targetZoom = clamp(this.targetZoom + zoom, SHOTS[this.view].distance * 0.68, 12.5);
  }

  resetView(): void {
    this.manual = false;
    this.frameShot();
  }

  private frameShot(): void {
    const shot = SHOTS[this.view];
    const car = this.shape;
    this.targetYaw = this.yaw + Math.atan2(Math.sin(shot.yaw - this.yaw), Math.cos(shot.yaw - this.yaw));
    this.targetRise = shot.rise;
    this.targetZoom = shot.distance * (car ? clamp(car.length / 4.5, 0.9, 1.12) : 1);
    this.targetFocus.set(0, car ? car.roofH * 0.48 : 0.66, 0);
    if (!car) return;
    if (shot.focus === 'wheel') this.targetFocus.set(-car.track * 0.43, car.wheelRadius + 0.16, car.wheelbase * 0.46 + car.axleShift);
    if (shot.focus === 'rear') this.targetFocus.z = -0.55;
    if (shot.focus === 'front') this.targetFocus.set(0, 0.57, 0.96);
    if (shot.focus === 'roof') this.targetFocus.y = car.roofH * 0.56;
  }

  render(renderer: Renderer, dt: number, reducedMotion: boolean, reflections: boolean): void {
    if (!reducedMotion) this.time += dt;
    const sway = this.manual || reducedMotion ? 0 : Math.sin(this.time * 0.35) * (this.view === 'home' ? 0.18 : 0.045);
    const blend = reducedMotion ? 1 : damp(7, dt);
    this.arrival *= 1 - blend * 0.63;
    this.yaw += (this.targetYaw + sway - this.yaw) * blend;
    this.rise += (this.targetRise - this.rise) * blend;
    this.zoom += (this.targetZoom - this.zoom) * blend;
    this.focus.lerp(this.targetFocus, blend);
    const yaw = this.yaw - this.arrival * 0.26;
    const radius = this.zoom + this.arrival * 0.38;
    this.camera.position.set(this.focus.x + Math.sin(yaw) * radius, this.focus.y + this.rise * Math.min(radius, 10), this.focus.z + Math.cos(yaw) * radius);
    this.camera.lookAt(this.focus);
    this.scene.environment = reflections ? this.environment : null;
    this.floor.roughness = reflections ? 0.51 : 0.82;
    this.car?.setUnderglowPulse(reducedMotion ? 0 : this.time);
    renderer.renderer.toneMappingExposure = this.view === 'lights' ? 0.91 : 1.025;
    renderer.setBloomStrength(0.15);
    renderer.render(this.scene, this.camera);
  }
}
