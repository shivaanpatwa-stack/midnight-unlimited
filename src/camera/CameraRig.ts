/**
 * Camera modes: five chase framings, a cinematic chase, hood, bumper and the driver's
 * seat, plus look-behind (rear view) on any mode. All motion is frame-rate independent damping,
 * so it is smooth at any refresh rate.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, noise1D } from '../core/rng';

export type CameraMode = 'chase' | 'close' | 'wide' | 'low' | 'hood' | 'bumper' | 'cockpit' | 'cinematic' | 'high';
export const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'wide', 'low', 'hood', 'bumper', 'cockpit', 'cinematic', 'high'];
export const CAMERA_NAMES: Record<CameraMode, string> = {
  chase: 'Standard chase', close: 'Close chase', wide: 'Wide chase', low: 'Low road', hood: 'Hood', bumper: 'Bumper',
  cockpit: 'Cockpit', cinematic: 'Cinematic chase', high: 'High chase',
};

/** Framing and character of a third-person view. Switching views blends between these numbers. */
interface ChaseView {
  /** Distance behind the car, and how much further back at top speed (m). */
  dist: number;
  distSpeed: number;
  /** Camera height, and height lost at top speed (m). */
  height: number;
  heightSpeed: number;
  /** Where the camera looks: height and distance ahead of the car (m). */
  lookH: number;
  ahead: number;
  aheadSpeed: number;
  fov: number;
  /** Strength of the speed / nitro FOV widening. */
  fovGain: number;
  /** How quickly the camera swings behind the car, and follows it (1/s). */
  yawRate: number;
  follow: number;
  /** How much the camera shows the car's side in a drift. */
  drift: number;
  /** Acceleration / braking sway, and cornering sway. */
  surge: number;
  sway: number;
  /** Height change while cornering hard or sliding (cinematic movement, m). */
  lift: number;
}

const CHASE_VIEWS: Record<Exclude<CameraMode, 'hood' | 'bumper' | 'cockpit'>, ChaseView> = {
  chase: { dist: 5, distSpeed: 1.15, height: 1.68, heightSpeed: 0.16, lookH: 1, ahead: 3.5, aheadSpeed: 3, fov: 60, fovGain: 1, yawRate: 4.5, follow: 9.5, drift: 0.9, surge: 0.55, sway: 0.5, lift: 0 },
  close: { dist: 3.85, distSpeed: 0.45, height: 1.46, heightSpeed: 0.14, lookH: 0.98, ahead: 3.5, aheadSpeed: 3, fov: 65, fovGain: 1.35, yawRate: 6.5, follow: 14, drift: 0.6, surge: 0.8, sway: 0.75, lift: 0 },
  wide: { dist: 7.6, distSpeed: 1.5, height: 2.45, heightSpeed: 0.1, lookH: 1, ahead: 4.5, aheadSpeed: 3, fov: 62, fovGain: 0.8, yawRate: 3.4, follow: 7.5, drift: 1.1, surge: 0.6, sway: 0.6, lift: 0 },
  low: { dist: 4.5, distSpeed: 0.7, height: 0.62, heightSpeed: 0.08, lookH: 0.86, ahead: 4, aheadSpeed: 3, fov: 68, fovGain: 1.3, yawRate: 5.5, follow: 12, drift: 1, surge: 0.5, sway: 0.9, lift: 0 },
  cinematic: { dist: 6.6, distSpeed: 1.6, height: 1.3, heightSpeed: 0.2, lookH: 0.8, ahead: 2, aheadSpeed: 2, fov: 50, fovGain: 1, yawRate: 2.8, follow: 5.5, drift: 2.2, surge: 1.3, sway: 2, lift: 0.55 },
  high: { dist: 7.4, distSpeed: 1.2, height: 4.7, heightSpeed: 0, lookH: 0.5, ahead: 4.5, aheadSpeed: 4, fov: 56, fovGain: 0.6, yawRate: 3.2, follow: 9, drift: 0.5, surge: 0.4, sway: 0.2, lift: 0 },
};
const CHASE_KEYS = Object.keys(CHASE_VIEWS.chase) as (keyof ChaseView)[];
const isChase = (m: CameraMode): m is keyof typeof CHASE_VIEWS => m in CHASE_VIEWS;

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
  windshieldZ: number;
  /** Vertical suspension travel (m). */
  suspension: number;
  /** Player steering input, -1 (left) .. 1 (right). */
  steer: number;
  /** Driver's eye point in render space while the cockpit is shown, else null. */
  eye: THREE.Vector3 | null;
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
  /** Current third-person framing (eases toward the selected view). */
  private readonly view: ChaseView = { ...CHASE_VIEWS.chase };
  /** Smoothed forward acceleration and cornering force, -1..1. */
  private accel = 0;
  private corner = 0;
  private prevV = 0;
  private prevYaw = 0;
  private steer = 0;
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
    // Third-person views blend smoothly; mounted cameras cut.
    if (!(isChase(prev) && isChase(this.mode))) this.initialised = false;
    return this.mode;
  }

  setMode(m: CameraMode): void {
    const blend = isChase(this.mode) && isChase(m);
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
      this.prevV = t.vF;
      this.prevYaw = t.yaw;
    }
    // Weight transfer felt by the camera: smoothed, limited, and off with reduced motion.
    const yawStep = Math.atan2(Math.sin(t.yaw - this.prevYaw), Math.cos(t.yaw - this.prevYaw));
    const calm = this.reducedMotion || t.airborne;
    const accelT = calm ? 0 : clamp((t.vF - this.prevV) / dt / 28, -1, 1);
    const cornerT = calm ? 0 : clamp((-yawStep / dt) * t.vF / 30, -1, 1); // + = turning right
    this.prevV = t.vF;
    this.prevYaw = t.yaw;
    this.accel += (accelT - this.accel) * damp(3.5, dt);
    this.corner += (cornerT - this.corner) * damp(3.5, dt);
    this.steer += ((calm ? 0 : t.steer) - this.steer) * damp(4, dt);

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
    let fovGain = 1;
    if (isChase(this.mode)) {
      // Ease every framing number toward the selected view instead of snapping.
      const goal = CHASE_VIEWS[this.mode], w = this.view;
      const ease = this.chaseInit ? damp(4, dt) : 1;
      for (const k of CHASE_KEYS) w[k] += (goal[k] - w[k]) * ease;
      // Camera yaw follows the direction of travel, so during a drift the car's angle is visible.
      const travelYaw = t.yaw - t.slip * (0.25 + 0.35 * this.driftBlend);
      let dy = travelYaw - this.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.camYaw += dy * damp(t.airborne ? Math.min(2, w.yawRate) : w.yawRate, dt);
      const yaw = this.camYaw + back;
      this.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
      const right = this.tmp.set(-this.fwd.z, 0, this.fwd.x);
      const driftTarget = clamp(t.slip, -0.7, 0.7) * w.drift * this.driftBlend;
      this.driftOffset += (driftTarget - this.driftOffset) * damp(2.2, dt);
      const sp = clamp(speed / 90, 0, 1);
      // Eases back and down at speed (stretches the road); tucks in under nitro; falls back
      // a little under power and closes up under braking.
      const dist = (w.dist + sp * w.distSpeed) * (1 + (this.distanceScale - 1) * 0.9) - this.nitroBlend * 0.35 + this.accel * w.surge;
      // Taller cars need a taller camera to see over.
      const tall = Math.max(0, t.roofH - 1.35) * 0.8;
      const targetH = w.height + tall + (this.distanceScale - 1) * 1.1 - sp * w.heightSpeed + (t.airborne ? 0.45 : 0)
        + w.lift * Math.max(Math.abs(this.corner), this.driftBlend) * (this.reducedMotion ? 0 : 1);
      this.height += (targetH - this.height) * damp(2.5, dt);
      // Swings gently to the outside of the bend, opening the view into it.
      const side = this.driftOffset - (this.corner * 0.5 + this.steer * 0.3) * w.sway;
      const desired = this.desired.set(
        t.position.x - this.fwd.x * dist + right.x * side,
        t.position.y + Math.max(0.4, this.height + this.dip - this.accel * 0.06 * w.surge),
        t.position.z - this.fwd.z * dist + right.z * side,
      );
      if (!this.initialised || !this.chaseInit) {
        this.height = targetH;
        this.pos.copy(desired);
      }
      // Soft horizontal follow; firmer vertical follow so ramps and crests never hide the car.
      const kxz = damp(this.reducedMotion ? 13 : w.follow, dt);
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
      const ahead = w.ahead + sp * w.aheadSpeed;
      const lookTarget = this.tmp.set(
        t.position.x + this.fwd.x * ahead,
        t.position.y + w.lookH + tall * 0.5 + this.dip * 0.4 + this.accel * 0.05 * w.surge,
        t.position.z + this.fwd.z * ahead,
      );
      if (!this.initialised || !this.chaseInit) this.look.copy(lookTarget);
      this.look.lerp(lookTarget, damp(10, dt));
      cam.position.copy(this.pos);
      cam.position.x += sx;
      cam.position.y += sy;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.look);
      // A touch of roll into drifts and bends; none with reduced motion.
      if (!this.reducedMotion) cam.rotateZ(-this.driftOffset * 0.02 - this.corner * 0.012 * w.sway + sx * 0.3);
      baseFov = w.fov;
      fovGain = w.fovGain;
      this.chaseInit = true;
    } else {
      this.chaseInit = false;
      // Mounted cameras are fixed to the car body.
      const hood = this.mode === 'hood';
      const cockpit = this.mode === 'cockpit';
      const yaw = t.yaw + back;
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      const zOff = hood ? t.windshieldZ + 0.04 : t.length / 2 + 0.05;
      const h = (hood ? t.hoodH + 0.3 : clamp(t.noseH * 0.72, 0.36, 0.6)) + t.suspension;
      const p = this.cp.set(t.position.x + fx * zOff, t.position.y + h, t.position.z + fz * zOff);
      let lookPitch = 0, lookYaw = 0;
      if (this.lookBack) {
        // Rear view: from the rear of the car looking backwards.
        p.set(t.position.x - fx * (t.length / 2 - 0.2), t.position.y + t.roofH * 0.85, t.position.z - fz * (t.length / 2 - 0.2));
      } else if (cockpit && t.eye) {
        // The driver's head: pushed back under power, forward under braking, outward in bends,
        // and the eyes turn slightly into the corner. A few centimetres at most.
        const backward = this.accel * 0.03, out = -this.corner * 0.03;
        p.copy(t.eye);
        p.x += -fx * backward - fz * out;
        p.z += -fz * backward + fx * out;
        lookPitch = -0.1 + this.accel * 0.008;
        lookYaw = this.reducedMotion ? 0 : -this.steer * 0.035;
      }
      const body = cockpit ? 0.85 : 0.8;
      cam.position.copy(p);
      cam.position.y += sy * (cockpit ? 0.25 : 0.5) + this.dip * (cockpit ? 0.08 : 0.3);
      cam.rotation.set(0, 0, 0, 'YXZ');
      cam.rotation.y = yaw + Math.PI + lookYaw; // three cameras look down -Z
      cam.rotation.x = (this.lookBack ? t.pitch : -t.pitch) * body + sy * 0.2 + lookPitch;
      cam.rotation.z = (this.lookBack ? t.roll : -t.roll) * body + sx * 0.25;
      this.pos.copy(cam.position);
      baseFov = cockpit ? 69 : hood ? 70 : 76;
      fovGain = this.lookBack ? 0 : cockpit ? 0.55 : hood ? 1 : 1.3;
    }

    // Speed-responsive field of view, with a nitro kick.
    // v1.2: a stronger, eased curve (little change in town, widening at motorway speed).
    const fx = this.speedEffects ? 1 : 0.45;
    const targetFov = this.reducedMotion ? baseFov : baseFov + (clamp((speed - 7) / 87, 0, 1) ** 1.55 * 11 + this.nitroBlend * 6.5) * fx * fovGain + (t.airborne ? 1.6 : 0);
    this.fov = this.initialised ? lerp(this.fov, targetFov, damp(2.5, dt)) : targetFov;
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
