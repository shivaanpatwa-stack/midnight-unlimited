import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { Renderer } from '../core/Renderer';
import type { BodyShape } from '../vehicles/VehicleDefs';
import type { VehicleVisual } from '../vehicles/VehicleBuilder';
import { StudioLighting, type StudioLightingId } from './StudioLighting';
import type { ShowroomView } from './EngineAPI';

interface Shot {
  yaw: number;
  rise: number;
  distance: number;
  focus: 'car' | 'wheel' | 'front' | 'rear' | 'roof';
}

const SHOTS: Record<Exclude<ShowroomView, 'hidden'>, Shot> = {
  home: { yaw: -0.9, rise: 0.15, distance: 7.45, focus: 'car' },
  paint: { yaw: -0.84, rise: 0.28, distance: 6.85, focus: 'car' },
  wheels: { yaw: -1.54, rise: 0.11, distance: 2.45, focus: 'wheel' },
  body: { yaw: -2.22, rise: 0.16, distance: 6.25, focus: 'rear' },
  front: { yaw: -0.55, rise: 0.10, distance: 5.95, focus: 'front' },
  graphics: { yaw: -1.43, rise: 0.28, distance: 6.2, focus: 'roof' },
  lights: { yaw: -0.42, rise: 0.055, distance: 5.75, focus: 'front' },
  tuning: { yaw: -1.08, rise: 0.18, distance: 7.45, focus: 'car' },
  dealer: { yaw: -0.91, rise: 0.13, distance: 7.65, focus: 'car' },
  rear: { yaw: -2.45, rise: 0.19, distance: 7.25, focus: 'car' },
  side: { yaw: -Math.PI / 2, rise: 0.07, distance: 7.35, focus: 'car' },
  threeQuarter: { yaw: -0.84, rise: 0.15, distance: 7.35, focus: 'car' },
};

export class GarageStage {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(37, 1, 0.1, 80);
  private readonly lighting: StudioLighting;
  private readonly hotspot = new THREE.Vector3();
  private readonly hotspotPosition = { x: 0, y: 0, visible: false };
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

  private introActive = false;
  private reveal = 1;

  constructor(environment: THREE.Texture) {
    this.scene.add(this.carMount);
    this.lighting = new StudioLighting(this.scene, environment);
  }

  setLighting(id: StudioLightingId): void {
    this.lighting.set(id);
  }

  setIntro(active: boolean): void {
    this.introActive = active;
    if (active) {
      this.reveal = 0;
      this.resetView();
    }
    this.car?.setLights(0, this.view === 'lights');
  }

  getHotspot(): Readonly<{ x: number; y: number; visible: boolean }> {
    const point = this.hotspotPosition;
    point.visible = !!this.car && !this.manual && !this.introActive;
    if (point.visible) {
      this.hotspot.copy(this.targetFocus);
      if (this.view === 'paint' || this.view === 'threeQuarter') {
        this.hotspot.set(-this.shape!.width * 0.34, this.shape!.hoodH + 0.05, this.shape!.length * 0.31);
      }
      this.hotspot.project(this.camera);
      point.x = 0.5 + this.hotspot.x * 0.5;
      point.y = 0.5 - this.hotspot.y * 0.5;
      point.visible = this.hotspot.z < 1 && point.x > 0.1 && point.x < 0.94 && point.y > 0.17 && point.y < 0.86;
    }
    return point;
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
    this.camera.fov = compact ? (aspect < 0.72 ? 77 : 51) : aspect < 1.3 ? 45 : 37;
    const x = compact ? 0 : this.view === 'home' ? -0.179 : -0.173;
    const y = compact ? 0.225 : this.view === 'home' ? -0.09 : -0.012;
    this.camera.setViewOffset(1000 * aspect, 1000, 1000 * aspect * x, 1000 * y, 1000 * aspect, 1000);
  }

  orbit(yaw: number, pitch: number, zoom: number): void {
    this.manual = true;
    this.targetYaw = this.yaw + Math.atan2(Math.sin(this.targetYaw + yaw - this.yaw), Math.cos(this.targetYaw + yaw - this.yaw));
    this.targetRise = clamp(this.targetRise + pitch, -0.015, 0.83);
    this.targetZoom = clamp(this.targetZoom + zoom, Math.max(1.8, SHOTS[this.view].distance * 0.62), 13);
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
    this.reveal = reducedMotion ? 1 : Math.min(1, this.reveal + dt / (this.introActive ? 1.78 : 0.48));
    const light = this.reveal * this.reveal * (3 - 2 * this.reveal);
    const yaw = this.yaw - (1 - light) * 1.1 - this.arrival * 0.28;
    const radius = this.zoom + this.arrival * 0.51 - (1 - light) * 1.1;
    this.camera.position.set(this.focus.x + Math.sin(yaw) * radius, this.focus.y + this.rise * Math.min(radius, 10), this.focus.z + Math.cos(yaw) * radius);
    this.camera.lookAt(this.focus);
    const exposure = this.lighting.update(reducedMotion ? 0 : this.time, light, reflections);
    this.car?.setUnderglowPulse(reducedMotion ? 0 : this.time);
    renderer.renderer.toneMappingExposure = exposure * (this.view === 'lights' ? 0.88 : 1);
    renderer.setMotionBlur(0);
    renderer.setBloomStrength(this.view === 'lights' ? 0.2 : 0.11);
    renderer.render(this.scene, this.camera);
  }
}
