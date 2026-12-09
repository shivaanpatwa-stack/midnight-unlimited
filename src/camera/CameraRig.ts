/**
 * Camera modes: chase, cinematic chase, hood, bumper, plus look-behind
 * (rear view) on any mode. All motion is frame-rate independent damping,
 * so it is smooth at any refresh rate.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, noise1D } from '../core/rng';

export type CameraMode = 'chase' | 'cinematic' | 'hood' | 'bumper';
export const CAMERA_MODES: CameraMode[] = ['chase', 'cinematic', 'hood', 'bumper'];

export interface CameraTarget {
  /** Car root position in render space (ground level). */
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  /** Forward speed (negative when reversing). */
  vF: number;
  slip: number;
  drifting: boolean;
  nitro: boolean;
  airborne: boolean;
  /** Car body dimensions for hood / bumper placement. */
  length: number;
  hoodH: number;
  noseH: number;
  roofH: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';
  lookBack = false;
  /** 0..1 user setting. */
  shakeAmount = 0.7;
  reducedMotion = false;
  /** Settings → Speed effects. Off keeps a gentle FOV change only. */
  speedEffects = true;
  private camYaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 60;
  private shake = 0;
  private impulse = 0;
  private time = 0;
  private nitroBlend = 0;
  private driftOffset = 0;
  private height = 1.8;
  private driftBlend = 0;
  private cineBlend = 0;
  private chaseInit = false;
  private dip = 0;
  private dipVel = 0;
  /** User setting: chase distance multiplier (0.8..1.3). */
  distanceScale = 1;
  private initialised = false;
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private cp = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 2200);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  cycle(): CameraMode {
    const prev = this.mode;
    this.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length];
    // chase <-> cinematic blend smoothly; cockpit cameras cut.
    if (!(prev === 'chase' && this.mode === 'cinematic')) this.initialised = false;
    return this.mode;
  }

  setMode(m: CameraMode): void {
    const blend = (this.mode === 'chase' || this.mode === 'cinematic') && (m === 'chase' || m === 'cinematic');
    this.mode = m;
    if (!blend) this.initialised = false;
  }

  /** Kick the camera (landing, collision). Strength ~0..1. */
  addImpulse(strength: number): void {
    this.impulse = Math.min(1.5, this.impulse + strength);
  }

  /** Landing feedback: a short spring dip of the camera. Strength ~0..1. */
  addLanding(strength: number): void {
    if (this.reducedMotion) return;
    this.dipVel -= clamp(strength, 0, 1) * 2.2;
  }

  /** Snap without smoothing (after resets / teleports). */
  snap(): void {
    this.initialised = false;
    this.chaseInit = false;
    this.dip = this.dipVel = 0;
  }

  update(dt: number, t: CameraTarget): void {
    this.time += dt;
    const cam = this.camera;
    const speed = t.speed;
    const back = this.lookBack ? Math.PI : 0;
    // Slow, eased nitro blend: no sudden zoom when boost starts or stops.
    this.nitroBlend += ((t.nitro ? 1 : 0) - this.nitroBlend) * damp(t.nitro ? 2.6 : 1.8, dt);
    this.driftBlend += ((t.drifting ? 1 : 0) - this.driftBlend) * damp(2.5, dt);

    if (!this.initialised) {
      this.camYaw = t.yaw;
      this.driftOffset = 0;
    }

    // Shake: only impacts and a faint high-speed rumble, scaled by the user setting.
    this.impulse *= Math.exp(-6 * dt);
    const speedShake = clamp((speed - 49) / 49, 0, 1) * 0.20 + this.nitroBlend * 0.13;
    this.shake = (speedShake * 0.012 + this.impulse * 0.08) * this.shakeAmount;
    const sx = noise1D(11, this.time * 19) * this.shake;
    const sy = noise1D(23, this.time * 23) * this.shake;
    // Landing: a damped spring dip (camera sinks, then settles) instead of random shake.
    this.dipVel += (-90 * this.dip - 13 * this.dipVel) * dt;
    this.dip += this.dipVel * dt;

    let baseFov = 60;
    if (this.mode === 'chase' || this.mode === 'cinematic') {
      const cine = this.mode === 'cinematic';
      // Smoothly blend chase <-> cinematic framing instead of snapping between them.
      this.cineBlend += ((cine ? 1 : 0) - this.cineBlend) * damp(this.chaseInit ? 2.5 : 100, dt);
      const cb = this.cineBlend;
      // Camera yaw follows the direction of travel, so during a drift the car's angle is visible.
      const travelYaw = t.yaw - t.slip * (0.25 + 0.35 * this.driftBlend);
      let dy = travelYaw - this.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const yawRate = lerp(t.airborne ? 2 : 4.5, 2.2, cb);
      this.camYaw += dy * damp(yawRate, dt);
      const yaw = this.camYaw + back;
      this.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
      const right = this.tmp.set(-this.fwd.z, 0, this.fwd.x);
      const driftTarget = clamp(t.slip, -0.7, 0.7) * lerp(0.9, 2.2, cb) * this.driftBlend;
      this.driftOffset += (driftTarget - this.driftOffset) * damp(2.2, dt);
      const sp = clamp(speed / 90, 0, 1);
      // v1.2: the camera eases back and down a little at speed (stretches the road) and
      // tucks in slightly under nitro, so speed reads without hiding the car.
      const chaseDist = (5.0 + sp * 1.15) * this.distanceScale - this.nitroBlend * 0.35;
      const cineDist = 7.6 + sp * 1.6;
      const dist = lerp(chaseDist, cineDist, cb);
      const targetH = lerp(1.68 + (this.distanceScale - 1) * 1.1 - sp * 0.16, 1.28, cb) + (t.airborne ? 0.45 : 0);
      this.height += (targetH - this.height) * damp(2.5, dt);
      const swing = !this.reducedMotion ? Math.sin(this.time * 0.17) * 1.6 * cb : 0;
      const side = this.driftOffset + swing + 0.9 * cb;
      const desired = this.desired.set(
        t.position.x - this.fwd.x * dist + right.x * side,
        t.position.y + this.height + this.dip,
        t.position.z - this.fwd.z * dist + right.z * side,
      );
      if (!this.initialised || !this.chaseInit) this.pos.copy(desired);
      // Soft horizontal follow; firmer vertical follow so ramps and crests never hide the car.
      const kxz = damp(this.reducedMotion ? 13 : lerp(9.5, 4.5, cb), dt);
      this.pos.x += (desired.x - this.pos.x) * kxz;
      this.pos.z += (desired.z - this.pos.z) * kxz;
      this.pos.y += (desired.y - this.pos.y) * damp(t.airborne ? 3.5 : 7, dt);
      // Keep the camera a fixed distance band from the car so lag never lets it drift too far.
      const ddx = this.pos.x - t.position.x, ddz = this.pos.z - t.position.z;
      const flat = Math.hypot(ddx, ddz);
      const maxD = dist * 1.25;
      if (flat > maxD) {
        this.pos.x = t.position.x + (ddx / flat) * maxD;
        this.pos.z = t.position.z + (ddz / flat) * maxD;
      }
      const ahead = lerp(3.5 + sp * 3, 1.2, cb);
      const lookTarget = this.tmp.set(
        t.position.x + this.fwd.x * ahead,
        t.position.y + lerp(1.0, 0.75, cb) + this.dip * 0.4,
        t.position.z + this.fwd.z * ahead,
      );
      if (!this.initialised || !this.chaseInit) this.look.copy(lookTarget);
      this.look.lerp(lookTarget, damp(10, dt));
      cam.position.copy(this.pos);
      cam.position.x += sx;
      cam.position.y += sy;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.look);
      // A touch of roll into drifts; none with reduced motion.
      if (!this.reducedMotion) cam.rotateZ(-this.driftOffset * 0.02 + sx * 0.3);
      baseFov = lerp(60, 46, cb);
      this.chaseInit = true;
    } else {
      this.chaseInit = false;
      // Cockpit-style cameras are rigid to the car body.
      const hood = this.mode === 'hood';
      const yaw = t.yaw + back;
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      const zOff = hood ? 0.35 : t.length / 2 + 0.05;
      const h = hood ? t.hoodH + 0.32 : Math.max(0.5, t.noseH * 0.85);
      const p = this.cp.set(t.position.x + fx * zOff, t.position.y + h, t.position.z + fz * zOff);
      if (this.lookBack) {
        // Rear view: from the rear of the car looking backwards.
        p.set(t.position.x - fx * (t.length / 2 - 0.2), t.position.y + t.roofH * 0.85, t.position.z - fz * (t.length / 2 - 0.2));
      }
      cam.position.copy(p);
      cam.position.y += sy * 0.5 + this.dip * 0.3;
      cam.rotation.set(0, 0, 0, 'YXZ');
      cam.rotation.y = yaw + Math.PI; // three cameras look down -Z
      cam.rotation.x = (this.lookBack ? t.pitch : -t.pitch) * 0.8 + sy * 0.2;
      cam.rotation.z = (this.lookBack ? -t.roll : t.roll) * 0.8 + sx * 0.25;
      this.pos.copy(cam.position);
      baseFov = hood ? 70 : 74;
    }

    // Speed-responsive field of view, with a nitro kick.
    // v1.2: a stronger, eased curve (little change in town, widening at motorway speed).
    const fx = this.speedEffects ? 1 : 0.45;
    const targetFov = this.reducedMotion ? baseFov : baseFov + clamp((speed - 7) / 87, 0, 1) ** 1.55 * 11 * fx + this.nitroBlend * 6.5 * fx + (t.airborne ? 1.6 : 0);
    this.fov = lerp(this.fov, targetFov, damp(2.5, dt));
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    this.initialised = true;
  }

  /** Shift internal state after a floating-origin rebase. */
  shiftOrigin(dx: number, dy: number, dz: number): void {
    this.pos.x -= dx;
    this.pos.y -= dy;
    this.pos.z -= dz;
    this.look.x -= dx;
    this.look.y -= dy;
    this.look.z -= dz;
    this.camera.position.x -= dx;
    this.camera.position.y -= dy;
    this.camera.position.z -= dz;
  }
}
