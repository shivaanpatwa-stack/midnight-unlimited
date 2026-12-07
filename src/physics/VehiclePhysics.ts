/**
 * Arcade vehicle model, stepped at a fixed rate. Works in ABSOLUTE world
 * coordinates against the analytic road surface (no mesh raycasts), which
 * keeps it deterministic, cheap and immune to chunk streaming.
 *
 * Model: planar bicycle-style yaw control with separate longitudinal and
 * lateral velocity. Lateral velocity decays at a grip rate; drifting lowers
 * that rate and boosts yaw authority so the rear can be held out with
 * throttle and counter-steer. Vertical motion sticks to the road with a small
 * tolerance so ramps launch the car but road crests don't.
 */
import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { DriveInput } from '../input/InputManager';
import { BARRIER, Road } from '../world/Road';
import type { HandlingStats } from '../vehicles/VehicleDefs';
import { HANDLING_PRESETS, type HandlingPreset } from './Handling';

export const AIR_GRAVITY = 15;

export interface PhysicsEvents {
  onLand(airtime: number, impact: number): void;
  onTakeoff(): void;
  onWallHit(impact: number, x: number, y: number, z: number, side: number): void;
  onDriftStart(): void;
  onDriftEnd(): void;
}

export class VehiclePhysics {
  stats: HandlingStats;
  halfWidth: number;
  halfLength: number;
  wheelRadius: number;

  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  yawRate = 0;
  onGround = true;
  airTime = 0;
  roadS = 0;
  roadD = 0;
  /** Forward / lateral speed in the car frame (m/s). */
  vF = 0;
  vR = 0;
  slip = 0;
  drifting = false;
  /** 0..1 progress of the post-drift recovery (0 while the drift is held). */
  private recover = 0;
  /** 0 = normal handling, 1 = full drift handling (smoothed). */
  driftBlend = 0;
  handlingPreset: HandlingPreset = HANDLING_PRESETS.balanced;
  nitro = 0;
  nitroActive = false;
  jumpCooldown = 0;
  private noStick = 0;
  private prevGroundY = 0;
  // Visual state
  wheelSpin = [0, 0, 0, 0];
  steerVisual = 0;
  pitch = 0;
  roll = 0;
  suspension = 0;
  private suspVel = 0;
  private accelF = 0;
  rpm = 0.2;
  gear = 1;
  throttle = 0;
  brakeInput = 0;
  handbrake = false;
  /** Seconds since last wall scrape (for sparks rate limiting). */
  wallContact = 0;
  surfaceWetness = 0;
  private events: PhysicsEvents;
  private road: Road;
  private proj = { s: 0, d: 0 };
  private pt = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

  constructor(stats: HandlingStats, dims: { halfWidth: number; halfLength: number; wheelRadius: number }, road: Road, events: PhysicsEvents) {
    this.stats = stats;
    this.halfWidth = dims.halfWidth;
    this.halfLength = dims.halfLength;
    this.wheelRadius = dims.wheelRadius;
    this.road = road;
    this.events = events;
    this.nitro = stats.nitroCapacity * 0.5;
  }

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** Place the car on the road at distance s, lateral d, aligned with the road. */
  placeOnRoad(s: number, d: number, speed: number): void {
    const p = this.road.pointAt(s, this.pt);
    this.pos.set(p.x + p.rx * d, p.y, p.z + p.rz * d);
    this.yaw = p.heading;
    this.vel.set(p.fx * speed, 0, p.fz * speed);
    this.vF = speed;
    this.vR = this.slip = this.recover = this.driftBlend = this.noStick = 0;
    this.jumpCooldown = 0;
    this.nitroActive = false;
    this.yawRate = 0;
    this.onGround = true;
    this.airTime = 0;
    this.roadS = s;
    this.roadD = d;
    this.drifting = false;
    this.prevGroundY = this.pos.y = this.road.surfaceHeight(s, d);
    this.suspension = this.suspVel = 0;
  }

  step(dt: number, input: DriveInput): void {
    const st = this.stats;
    this.throttle = input.throttle;
    this.brakeInput = input.brake;
    this.handbrake = input.handbrake;
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    const fx = sinY, fz = cosY, rx = -cosY, rz = sinY;
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * rx + this.vel.z * rz;
    const speed = Math.hypot(vF, vR);

    // ---------- nitro ----------
    const wantNitro = input.nitro && this.nitro > (this.nitroActive ? 0 : 0.25);
    this.nitroActive = wantNitro && vF > -1;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt);
    else this.nitro = Math.min(st.nitroCapacity, this.nitro + dt * 0.04);

    const vF0 = vF;
    if (this.onGround) {
      // ---------- longitudinal ----------
      const top = st.topSpeed + (this.nitroActive ? st.nitroTopSpeed : 0);
      let a = 0;
      if (input.throttle > 0 && !(input.brake > 0 && vF > 1)) {
        const r = clamp(vF / top, -1, 1.3);
        const curve = r < 0 ? 1 : 1 - r * r * (0.6 + 0.4 * r);
        // Low-speed torque bonus makes launches punchy.
        const launch = 1 + 0.35 * clamp(1 - vF / 20, 0, 1);
        a += input.throttle * st.accel * Math.max(curve, -0.4) * launch * (this.drifting ? 0.9 : 1);
      }
      if (input.brake > 0) {
        if (vF > 0.5) a -= input.brake * st.brake;
        else if (vF > -16) a -= input.brake * st.accel * 0.5; // reverse
      }
      if (this.nitroActive) a += st.nitroAccel * (vF < top ? 1 : 0.15);
      // drag, rolling resistance, engine braking
      a -= Math.sign(vF) * (0.35 + 0.0007 * vF * vF);
      if (input.throttle === 0 && input.brake === 0) a -= Math.sign(vF) * 1.6;
      if (input.handbrake) a -= Math.sign(vF) * (this.drifting ? 1.6 : 5);
      // gravity along slope
      const p = this.road.pointAt(this.roadS, this.pt);
      a -= 9.81 * p.slope * 0.7;
      const nv = vF + a * dt;
      // Don't let braking / drag flip the direction of travel.
      if (input.throttle === 0 && !(input.brake > 0 && vF <= 0.5) && Math.sign(nv) !== Math.sign(vF) && vF !== 0) vF = 0;
      else vF = nv;

      // ---------- drift state ----------
      // Normal driving never turns into a drift by itself: drifts start with Shift
      // (or, on the Drift preset only, with throttle at a big slip angle). Releasing
      // Shift starts a timed recovery that blends grip and steering back to normal.
      const h = this.handlingPreset;
      this.slip = Math.atan2(vR, Math.max(Math.abs(vF), 1));
      const absSlip = Math.abs(this.slip);
      const powerOver = h.powerOver > 0 && input.throttle > 0.6 && speed > 14;
      if (!this.drifting) {
        const flick = input.handbrake && speed > 11 && vF > 5 && Math.abs(input.steer) > 0.2;
        if (flick || (powerOver && absSlip > h.powerOver)) {
          this.drifting = true;
          this.recover = 0;
          if (flick) this.yawRate += -input.steer * 0.6 * (0.5 + st.driftEase) * h.entryKick;
          this.events.onDriftStart();
        }
      } else {
        const held = input.handbrake || (powerOver && absSlip > h.powerOver * 0.75);
        this.recover = held ? Math.max(0, this.recover - dt * 4) : Math.min(1, this.recover + dt / h.recoverTime);
        if (this.recover >= 1 || (this.recover > 0.25 && absSlip < 0.06) || speed < 7) {
          this.drifting = false;
          this.recover = 0;
          this.events.onDriftEnd();
        }
      }
      // 1 = full drift handling, 0 = normal handling; smooth in between.
      const r = this.recover;
      const target = this.drifting ? 1 - r * r * (3 - 2 * r) : 0;
      this.driftBlend += (target - this.driftBlend) * damp(this.drifting ? 10 : 14, dt);
      const db = this.driftBlend;

      // ---------- steering / yaw ----------
      const dir = vF >= -0.5 ? 1 : -1;
      const absV = Math.abs(vF);
      const lowSpeed = clamp(absV / 5, 0, 1);
      const gripScale = Math.sqrt(st.grip / 7.5);
      // Normal: speed-sensitive authority, capped by a cornering-acceleration limit so
      // high-speed steering stays smooth instead of twitchy.
      let authority = (st.steerRate / (1 + absV / st.steerFalloff)) * lowSpeed;
      authority = Math.min(authority, (h.maxLateral * gripScale) / Math.max(absV, 1));
      const normalTarget = -input.steer * authority * dir;
      let yawTarget = normalTarget;
      if (db > 0.001) {
        // Drift: steering sets the angle, the slide self-aligns unless held, and
        // counter-steer catches it. Past maxAngle the car is pulled back (no spins).
        const driftAuth = (st.steerRate / (1 + absV / (st.steerFalloff * 1.5))) * lowSpeed;
        let driftTarget = -input.steer * driftAuth * st.driftSteer - this.slip * 0.9 * st.driftEase;
        if (Math.sign(input.steer) === Math.sign(this.slip) && Math.abs(input.steer) > 0.1) driftTarget -= Math.sign(this.slip) * 0.35 * Math.abs(input.steer);
        const over = absSlip - h.maxAngle;
        if (over > 0) driftTarget -= Math.sign(this.slip) * over * 7;
        yawTarget = normalTarget + (driftTarget - normalTarget) * db;
      }
      this.yawRate += (yawTarget - this.yawRate) * damp(9 - 4 * db, dt);

      // ---------- lateral grip ----------
      const wet = 1 - 0.17 * this.surfaceWetness;
      const normalGrip = st.grip * h.gripMul * wet;
      let driftGrip = st.driftGrip * h.driftGripMul * wet;
      if (this.drifting) {
        if (input.handbrake) driftGrip *= 0.75;
        // Throttle keeps the rear loose; lifting tightens it.
        driftGrip *= input.throttle > 0.5 ? 0.9 : 1.35;
      }
      // Blend geometrically so recovery feels progressive rather than a sudden grab.
      let grip = normalGrip * Math.pow(driftGrip / normalGrip, db);
      // Handbrake without a drift (straight-line Shift) loosens the rear a little.
      if (input.handbrake && !this.drifting) grip *= 0.7;
      const vR0 = vR;
      vR *= Math.exp(-grip * dt);
      // Arcade momentum: some of the scrubbed lateral speed carries forward.
      if (vF > 0) vF += Math.abs(vR0 - vR) * (0.12 + 0.4 * db);
      if (this.drifting) vF -= 0.9 * dt * (1 - input.throttle * 0.6) * db;

      this.vel.x = fx * vF + rx * vR;
      this.vel.z = fz * vF + rz * vR;
    } else {
      // ---------- airborne ----------
      this.yawRate *= Math.exp(-1.5 * dt);
      this.yawRate += -input.steer * 0.9 * dt;
      this.vel.y -= AIR_GRAVITY * dt;
      this.airTime += dt;
      if (this.drifting && this.airTime > 0.3) {
        this.drifting = false;
        this.events.onDriftEnd();
      }
    }
    this.yaw += this.yawRate * dt;
    this.accelF += ((vF - vF0) / dt - this.accelF) * damp(6, dt);
    this.vF = vF;
    this.vR = vR;

    // ---------- integrate ----------
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    // ---------- road boundary (barriers) ----------
    this.road.project(this.pos.x, this.pos.z, this.roadS, this.proj);
    this.roadS = this.proj.s;
    this.roadD = this.proj.d;
    const p = this.road.pointAt(this.roadS, this.pt);
    // Effective half extent depends on the car's angle to the road.
    const rel = this.yaw - p.heading;
    const ext = Math.abs(Math.cos(rel)) * this.halfWidth + Math.abs(Math.sin(rel)) * this.halfLength;
    const limit = BARRIER - 0.4 - ext;
    this.wallContact += dt;
    if (Math.abs(this.roadD) > limit && this.pos.y - p.y < 1.4) {
      const side = Math.sign(this.roadD);
      const pen = Math.abs(this.roadD) - limit;
      this.pos.x -= p.rx * side * pen;
      this.pos.z -= p.rz * side * pen;
      this.roadD -= side * pen;
      const vn = (this.vel.x * p.rx + this.vel.z * p.rz) * side;
      if (vn > 0) {
        this.vel.x -= p.rx * side * vn * 1.25;
        this.vel.z -= p.rz * side * vn * 1.25;
        // Scrape: friction along the wall, and nudge the nose back to the road direction.
        const loss = clamp(0.015 + vn * 0.025, 0, 0.35);
        this.vel.x *= 1 - loss;
        this.vel.z *= 1 - loss;
        let dyaw = p.heading - this.yaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        this.yaw += dyaw * clamp(vn * 0.03, 0, 0.3);
        this.yawRate *= 0.6;
        if (this.drifting && vn > 4) {
          this.drifting = false;
          this.events.onDriftEnd();
        }
        if (this.wallContact > 0.08 || vn > 3) {
          this.events.onWallHit(vn, this.pos.x - p.rx * side * -ext, this.pos.y + 0.4, this.pos.z - p.rz * side * -ext, side);
          this.wallContact = 0;
        }
      }
    }

    // ---------- vertical / ground ----------
    const gy = this.road.surfaceHeight(this.roadS, this.roadD);
    this.noStick = Math.max(0, this.noStick - dt);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.onGround) {
      const gap = this.pos.y - gy;
      if (gap < 0.35 && this.noStick <= 0) {
        const groundVy = (gy - this.prevGroundY) / dt;
        this.pos.y = gy;
        this.vel.y = clamp(groundVy, -30, 30);
      } else {
        this.onGround = false;
        this.airTime = 0;
        this.events.onTakeoff();
      }
    } else if (this.pos.y <= gy) {
      const impact = Math.max(0, -this.vel.y);
      this.pos.y = gy;
      this.vel.y = 0;
      this.onGround = true;
      this.suspVel -= impact * 0.35;
      this.events.onLand(this.airTime, impact);
      // Re-align heading partially toward travel direction on landing (forgiving).
      this.yawRate *= 0.5;
    }
    this.prevGroundY = gy;

    // ---------- visuals: suspension, pitch, roll, wheels, engine ----------
    const k = 220, c = 18;
    this.suspVel += (-k * this.suspension - c * this.suspVel) * dt;
    this.suspension += this.suspVel * dt;
    this.suspension = clamp(this.suspension, -0.12, 0.08);
    const latAcc = vF * this.yawRate;
    const targetRoll = clamp(latAcc * 0.0045 * st.bodyRoll, -0.08, 0.08);
    let targetPitch = clamp(-this.accelF * 0.0028 * st.bodyRoll, -0.06, 0.06);
    if (!this.onGround) targetPitch = clamp(-Math.atan2(this.vel.y, Math.max(this.speed, 1)) * 0.6, -0.35, 0.35);
    else targetPitch += -Math.atan(p.slope);
    this.roll += (targetRoll - this.roll) * damp(8, dt);
    this.pitch += (targetPitch - this.pitch) * damp(this.onGround ? 10 : 3, dt);

    const rollRate = vF / this.wheelRadius;
    const rearSpin = this.handbrake && this.onGround ? 0 : this.drifting && input.throttle > 0 ? rollRate * 1.5 + 25 : rollRate;
    this.wheelSpin[0] += rollRate * dt;
    this.wheelSpin[1] += rollRate * dt;
    this.wheelSpin[2] += rearSpin * dt;
    this.wheelSpin[3] += rearSpin * dt;
    const steerTarget = input.steer * 0.45 + (clamp(this.slip * 1.1, -0.6, 0.6) - input.steer * 0.45) * this.driftBlend;
    this.steerVisual += (steerTarget - this.steerVisual) * damp(12, dt);

    // Gearbox model (purely cosmetic / audio).
    const top = st.topSpeed;
    const r = clamp(Math.abs(vF) / top, 0, 1.2);
    const g = clamp(Math.floor(Math.pow(r, 0.85) * st.gears) + 1, 1, st.gears);
    this.gear = vF < -0.5 ? -1 : g;
    const bandLo = Math.pow((g - 1) / st.gears, 1 / 0.85);
    const bandHi = Math.pow(g / st.gears, 1 / 0.85);
    let rpmT = 0.25 + 0.75 * clamp((r - bandLo) / (bandHi - bandLo), 0, 1);
    if (!this.onGround || (this.drifting && input.throttle > 0)) rpmT = Math.min(1, rpmT + 0.25 * input.throttle);
    if (vF < 1 && input.throttle > 0) rpmT = Math.max(rpmT, 0.35 + 0.4 * input.throttle);
    this.rpm += (rpmT - this.rpm) * damp(10, dt);
  }

  jump(): boolean {
    if (!this.onGround || this.jumpCooldown > 0 || this.speed < 6) return false;
    this.vel.y = 7.5;
    this.onGround = false;
    this.noStick = 0.15;
    this.airTime = 0;
    this.jumpCooldown = 1.2;
    this.events.onTakeoff();
    return true;
  }

  /** Apply a velocity change (from collisions). */
  applyImpulse(dvx: number, dvz: number, yawKick: number): void {
    this.vel.x += dvx;
    this.vel.z += dvz;
    this.yawRate += yawKick;
  }

  addNitro(seconds: number): void {
    this.nitro = Math.min(this.stats.nitroCapacity, this.nitro + seconds);
  }

  /** Shift absolute coordinates are untouched by floating origin; nothing to do. */
}
