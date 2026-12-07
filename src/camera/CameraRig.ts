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
  private camYaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 62;
  private shake = 0;
  private impulse = 0;
  private time = 0;
  private nitroBlend = 0;
  private driftOffset = 0;
  private height = 2.2;
  private initialised = false;
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private cp = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.1, 2200);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  cycle(): CameraMode {
    this.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length];
    this.initialised = false;
    return this.mode;
  }

  setMode(m: CameraMode): void {
    this.mode = m;
    this.initialised = false;
  }

  /** Kick the camera (landing, collision). Strength ~0..1. */
  addImpulse(strength: number): void {
    this.impulse = Math.min(1.5, this.impulse + strength);
  }

  /** Snap without smoothing (after resets / teleports). */
  snap(): void {
    this.initialised = false;
  }

  update(dt: number, t: CameraTarget): void {
    this.time += dt;
    const cam = this.camera;
    const speed = t.speed;
    const back = this.lookBack ? Math.PI : 0;
    this.nitroBlend += ((t.nitro ? 1 : 0) - this.nitroBlend) * damp(4, dt);

    if (!this.initialised) {
      this.camYaw = t.yaw;
      this.driftOffset = 0;
    }

    // Shake: speed rumble + impulses, scaled by the user setting.
    this.impulse *= Math.exp(-5 * dt);
    const speedShake = clamp((speed - 30) / 60, 0, 1) * 0.35 + this.nitroBlend * 0.4 + (t.drifting ? 0.15 : 0);
    this.shake = (speedShake * 0.02 + this.impulse * 0.12) * this.shakeAmount;
    const sx = noise1D(11, this.time * 23) * this.shake;
    const sy = noise1D(23, this.time * 27) * this.shake;

    let baseFov = 62;
    if (this.mode === 'chase' || this.mode === 'cinematic') {
      const cine = this.mode === 'cinematic';
      // Camera yaw lags the car's yaw; during drifts it follows the velocity more, showing the car's angle.
      const travelYaw = t.yaw - (t.drifting ? t.slip * 0.75 : t.slip * 0.3);
      let dy = travelYaw - this.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.camYaw += dy * damp(cine ? 2.2 : t.airborne ? 2 : 4.2, dt);
      // In reverse, keep looking forward along the car (no spinning around).
      const yaw = this.camYaw + back;
      this.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
      const right = this.tmp.set(-this.fwd.z, 0, this.fwd.x);
      this.driftOffset += ((t.drifting ? clamp(t.slip, -0.6, 0.6) * (cine ? 2.6 : 1.4) : 0) - this.driftOffset) * damp(3, dt);
      const dist = cine ? 8.2 + clamp(speed / 90, 0, 1) * 2.2 : 5.6 + clamp(speed / 90, 0, 1) * 1.4 - this.nitroBlend * 0.4;
      const targetH = (cine ? 1.55 : 2.15) + (t.airborne ? 0.6 : 0);
      this.height += (targetH - this.height) * damp(3, dt);
      const swing = cine && !this.reducedMotion ? Math.sin(this.time * 0.15) * 1.2 : 0;
      const desired = this.desired.set(
        t.position.x - this.fwd.x * dist + right.x * (this.driftOffset + swing),
        t.position.y + this.height,
        t.position.z - this.fwd.z * dist + right.z * (this.driftOffset + swing),
      );
      if (!this.initialised) this.pos.copy(desired);
      // Position follows tightly vertically (ramps) but softly horizontally.
      const kxz = damp(cine ? 5 : 12, dt);
      this.pos.x += (desired.x - this.pos.x) * kxz;
      this.pos.z += (desired.z - this.pos.z) * kxz;
      this.pos.y += (desired.y - this.pos.y) * damp(t.airborne ? 4 : 8, dt);
      const ahead = cine ? 3 : 5 + clamp(speed / 40, 0, 1) * 3;
      const lookTarget = this.tmp.set(
        t.position.x + this.fwd.x * ahead,
        t.position.y + (cine ? 0.9 : 1.15),
        t.position.z + this.fwd.z * ahead,
      );
      if (!this.initialised) this.look.copy(lookTarget);
      this.look.lerp(lookTarget, damp(14, dt));
      cam.position.copy(this.pos);
      cam.position.x += sx * 2;
      cam.position.y += sy * 2;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.look);
      // Gentle roll into drifts / nitro feels dynamic but not nauseating.
      if (!this.reducedMotion) cam.rotateZ(-this.driftOffset * 0.025 + sx * 0.5);
      baseFov = cine ? 54 : 62;
    } else {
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
      cam.position.y += sy;
      cam.rotation.set(0, 0, 0, 'YXZ');
      cam.rotation.y = yaw + Math.PI; // three cameras look down -Z
      cam.rotation.x = (this.lookBack ? t.pitch : -t.pitch) * 0.8 + sy * 0.3;
      cam.rotation.z = (this.lookBack ? -t.roll : t.roll) * 0.8 + sx * 0.4;
      this.pos.copy(cam.position);
      baseFov = hood ? 70 : 74;
    }

    // Speed-responsive field of view, with a nitro kick.
    const targetFov = this.reducedMotion ? baseFov : baseFov + clamp(speed / 95, 0, 1) * 12 + this.nitroBlend * 9 + (t.airborne ? 3 : 0);
    this.fov = lerp(this.fov, targetFov, damp(3.5, dt));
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
