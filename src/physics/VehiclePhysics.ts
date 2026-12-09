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
import { clamp, damp, smoothstep } from '../core/rng';
import { ASSIST_TUNING, DIFFICULTY_ASSISTS, type AssistTuning, type DrivingAssists } from '../core/Settings';
import type { DriveInput } from '../input/InputManager';
import { Road } from '../world/Road';
import type { HandlingStats } from '../vehicles/VehicleDefs';
import { HANDLING_PRESETS, type HandlingPreset } from './Handling';

export const AIR_GRAVITY = 15;

export interface PhysicsEvents {
  onLand(airtime: number, impact: number): void;
  onTakeoff(): void;
  onWallHit(impact: number, x: number, y: number, z: number, side: number): void;
  onDriftStart(): void;
  onDriftEnd(): void;
  /** Gear change (auto or manual). quality: 1 = perfect manual shift, 0 = early/late, -1 = auto. */
  onShift?(gear: number, up: boolean, quality: number): void;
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
  /** Steering sensitivity (0..2, 1 = v1.1 response). */
  sensitivity = 1.45;
  assists: DrivingAssists = { ...DIFFICULTY_ASSISTS.arcade };
  tuning: AssistTuning = ASSIST_TUNING.arcade;
  /** Seconds left of post-collision recovery help. */
  impactTimer = 0;
  /** Heading error to the road (rad, + = pointing left of the road), updated every step. */
  headingError = 0;
  /** Recovery assist: heading offset (rad, road frame) that steers away from a wall just touched. */
  private wallAway = 0;
  /** Manual gearbox state (used when assists.autoTransmission is false). */
  private shiftRequest = 0;
  private shiftTimer = 0;
  private perfectShift = 0;
  /** Grip multiplier from the surface (oil, gravel). 1 = normal. Set by the game each step. */
  surfaceGrip = 1;
  weatherGrip = 1;
  /** v1.3 damage: fictional engine output (accel, half of it on top speed) and grip multipliers. Set by Game. */
  damagePower = 1;
  damageGrip = 1;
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
  private pt2 = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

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
    this.impactTimer = this.shiftTimer = this.perfectShift = 0;
    this.shiftRequest = 0;
    this.gear = 1;
    this.headingError = 0;
    this.wallAway = 0;
  }

  /** Manual gearbox: request a shift (+1 up, -1 down). Ignored with automatic transmission. */
  requestShift(dir: number): void {
    if (!this.assists.autoTransmission) this.shiftRequest = Math.sign(dir);
  }

  /** Upper speed (m/s) of gear g's band. */
  private gearTop(g: number): number {
    return this.stats.topSpeed * Math.pow(g / this.stats.gears, 1 / 0.85);
  }

  /** Manual-mode engine speed 0..~1.2 for gear g at forward speed v. */
  private manualRpm(g: number, v: number): number {
    return 0.18 + 0.82 * Math.abs(v) / this.gearTop(g);
  }

  /** Road curvature (rad/m) around s, positive = bending left. */
  private curvatureAt(s: number): number {
    const a = this.road.pointAt(s - 8, this.pt2).heading;
    const b = this.road.pointAt(s + 12, this.pt2).heading;
    return (b - a) / 20;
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
      const top = (st.topSpeed + (this.nitroActive ? st.nitroTopSpeed : 0)) * (0.5 + 0.5 * this.damagePower);
      const manual = !this.assists.autoTransmission;
      let a = 0;
      if (input.throttle > 0 && !(input.brake > 0 && vF > 1)) {
        const r = clamp(vF / top, -1, 1.3);
        const curve = r < 0 ? 1 : 1 - r * r * (0.6 + 0.4 * r);
        // Low-speed torque bonus makes launches punchy (v1.2: stronger, for a more eager pull).
        const launch = 1 + 0.5 * clamp(1 - vF / 22, 0, 1);
        let gearFactor = 1;
        if (manual && vF > 0.5) {
          const rpm = this.manualRpm(this.gear, vF);
          // Rev limiter above the band, lugging below it, and a short cut while shifting.
          gearFactor = rpm > 1.02 ? 0.04 : rpm < 0.42 ? 0.45 + rpm : 1;
          if (this.shiftTimer > 0) gearFactor *= 0.15;
          if (this.perfectShift > 0) gearFactor *= 1.1;
        }
        a += input.throttle * st.accel * 1.04 * this.damagePower * Math.max(curve, -0.4) * launch * gearFactor * (this.drifting ? 0.9 : 1);
      }
      if (input.brake > 0) {
        // Firmer, immediate braking; slightly stronger at speed so stops feel decisive.
        if (vF > 0.5) a -= input.brake * st.brake * (1.12 + 0.08 * clamp(vF / 40, 0, 1));
        else if (vF > -16) a -= input.brake * st.accel * 0.5; // reverse
      }
      if (this.nitroActive) a += st.nitroAccel * (vF < top ? 1 : 0.15);
      // drag, rolling resistance, engine braking
      a -= Math.sign(vF) * (0.35 + 0.0007 * vF * vF);
      if (input.throttle === 0 && input.brake === 0) a -= Math.sign(vF) * 1.9;
      if (input.handbrake) a -= Math.sign(vF) * (this.drifting ? 1.6 : 5);
      // gravity along slope
      const p = this.road.pointAt(this.roadS, this.pt);
      a -= 9.81 * p.slope * 0.7;
      const nv = vF + a * dt;
      // Don't let braking / drag flip the direction of travel.
      if (input.throttle === 0 && !(input.brake > 0 && vF <= 0.5) && Math.sign(nv) !== Math.sign(vF) && vF !== 0) vF = 0;
      else vF = nv;
      this.updateGearbox(dt, vF, manual);

      // ---------- drift state ----------
      // Normal driving never turns into a drift by itself: drifts start with Shift
      // (or, on the Drift preset only, with throttle at a big slip angle). Releasing
      // Shift starts a timed recovery that blends grip and steering back to normal.
      const h = this.handlingPreset;
      const as = this.assists;
      const tune = this.tuning;
      const da = as.drift ? tune.drift : 0;
      this.slip = Math.atan2(vR, Math.max(Math.abs(vF), 1));
      const absSlip = Math.abs(this.slip);
      const powerOver = h.powerOver > 0 && input.throttle > 0.6 && speed > 14;
      if (!this.drifting) {
        // Drift assist lowers the entry speed and the steering needed to start a slide.
        const flick = input.handbrake && speed > 11 - 3 * da && vF > 5 && Math.abs(input.steer) > 0.2 - 0.1 * da;
        if (flick || (powerOver && absSlip > h.powerOver)) {
          this.drifting = true;
          this.recover = 0;
          if (flick) this.yawRate += -Math.sign(input.steer) * Math.max(Math.abs(input.steer), 0.6) * 0.6 * (0.5 + st.driftEase) * h.entryKick * (1 + 0.2 * da);
          this.events.onDriftStart();
        }
      } else {
        const held = input.handbrake || (powerOver && absSlip > h.powerOver * 0.75);
        // Drift assist shortens the exit so the car straightens promptly when Shift is released.
        this.recover = held ? Math.max(0, this.recover - dt * 4) : Math.min(1, this.recover + dt / (h.recoverTime * (1 - 0.3 * da)));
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
      const lowSpeed = clamp(absV / 4, 0, 1);
      const gripScale = Math.sqrt(st.grip / 7.5);
      const sens = Math.max(0.1, this.sensitivity);
      // Road frame: heading error and curvature for the steering assist.
      let he = this.yaw - p.heading;
      he = Math.atan2(Math.sin(he), Math.cos(he));
      this.headingError = he;
      // Normal: speed-sensitive authority, capped by a cornering-acceleration limit so
      // high-speed steering stays smooth instead of twitchy. Sensitivity scales both
      // (the cap less, so 200 % stays controllable at motorway speed).
      let authority = (st.steerRate * sens / (1 + absV / st.steerFalloff)) * lowSpeed;
      authority = Math.min(authority, (h.maxLateral * gripScale * (0.7 + 0.3 * sens)) / Math.max(absV, 1));
      const steerMag = Math.abs(input.steer);
      // Precision curve (part of the steering assist): a short key tap gives a gentle,
      // predictable lane change while a held key still reaches full lock for corners.
      const shaped = as.steering ? input.steer * (0.4 + 0.6 * steerMag) : input.steer;
      let normalTarget = -shaped * authority * dir;
      if (as.steering && dir > 0 && absV > 3 && this.impactTimer <= 0.3) {
        // Curve feed-forward: part of the yaw rate needed to follow the road. Full help
        // when steering into the bend or not steering; little when steering out of it.
        const follow = this.curvatureAt(this.roadS) * vF;
        const into = steerMag < 0.08 || Math.sign(-input.steer) === Math.sign(follow);
        normalTarget += follow * tune.curveAssist * (into ? 1 : 0.25);
        // Straightening: once the key is released, ease the nose back parallel to the road
        // (ends lane changes cleanly instead of drifting toward the barrier).
        const idle = 1 - smoothstep(0.02, 0.16, steerMag);
        if (idle > 0 && Math.abs(he) < 0.6) {
          normalTarget += follow * (1 - tune.curveAssist) * tune.idleFollow * idle;
          normalTarget -= clamp(he - this.wallAway, -0.3, 0.3) * tune.straighten * idle * clamp(absV / 12, 0, 1);
        }
      }
      if (as.recovery && this.impactTimer > 0 && dir > 0 && Math.abs(he) < 1.2 && steerMag < 0.5) {
        // After a knock: steer the nose back toward the road direction.
        normalTarget -= clamp(he - this.wallAway, -0.5, 0.5) * 4 * tune.impactRecovery * Math.min(1, this.impactTimer / 0.3);
      }
      let yawTarget = normalTarget;
      if (db > 0.001) {
        // Drift: steering sets the angle, the slide self-aligns unless held, and
        // counter-steer catches it. Past maxAngle the car is pulled back (no spins).
        const driftAuth = (st.steerRate / (1 + absV / (st.steerFalloff * 1.5))) * lowSpeed * (0.85 + 0.15 * sens);
        let driftTarget = -input.steer * driftAuth * st.driftSteer - this.slip * 0.9 * st.driftEase * (1 - 0.35 * da);
        if (Math.sign(input.steer) === Math.sign(this.slip) && Math.abs(input.steer) > 0.1) driftTarget -= Math.sign(this.slip) * 0.35 * Math.abs(input.steer);
        // Drift assist: while Shift is held, gently hold a controllable angle (~24 degrees).
        if (da > 0 && input.handbrake && absSlip > 0.08) driftTarget += (Math.sign(this.slip) * 0.42 - this.slip) * 1.5 * da;
        const over = absSlip - h.maxAngle * (1 - 0.12 * da);
        if (over > 0) driftTarget -= Math.sign(this.slip) * over * (7 + 6 * da);
        yawTarget = normalTarget + (driftTarget - normalTarget) * db;
      }
      // Yaw response: quicker with higher sensitivity and with the stability assist.
      const respond = clamp(9 + 3.2 * (sens - 1), 6, 13) + (as.stability ? 1.5 * tune.stability * 4 : 0);
      this.yawRate += (yawTarget - this.yawRate) * damp(respond - 4 * db, dt);

      // ---------- lateral grip ----------
      const wet = (1 - 0.17 * this.surfaceWetness) * this.surfaceGrip * this.weatherGrip;
      let normalGrip = st.grip * h.gripMul * wet * this.damageGrip;
      if (as.stability) {
        // Extra grip in normal driving, more the further the car starts to slide.
        normalGrip *= 1 + tune.stability * (1 + 2 * smoothstep(0.05, 0.2, absSlip));
      }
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
      if (this.drifting) vF -= 0.9 * dt * (1 - input.throttle * 0.6) * db * (1 - 0.4 * da);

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
    this.impactTimer = Math.max(0, this.impactTimer - dt);
    this.wallAway -= this.wallAway * Math.min(1, 2.5 * dt);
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
    if (this.roadS <= this.road.backtrackLimit) {
      const behind = (this.pos.x - p.x) * p.fx + (this.pos.z - p.z) * p.fz;
      if (behind < 0) {
        this.pos.x -= behind * p.fx;
        this.pos.z -= behind * p.fz;
        const reverse = Math.min(0, this.vel.x * p.fx + this.vel.z * p.fz);
        this.vel.x -= reverse * p.fx;
        this.vel.z -= reverse * p.fz;
      }
    }
    // Effective half extent depends on the car's angle to the road.
    const rel = this.yaw - p.heading;
    const ext = Math.abs(Math.cos(rel)) * this.halfWidth + Math.abs(Math.sin(rel)) * this.halfLength;
    const limit = this.road.barrierAt(this.roadS) - 0.4 - ext;
    this.wallContact += dt;
    if (Math.abs(this.roadD) > limit && this.pos.y - p.y < 1.4) {
      const side = Math.sign(this.roadD);
      const pen = Math.abs(this.roadD) - limit;
      this.pos.x -= p.rx * side * pen;
      this.pos.z -= p.rz * side * pen;
      this.roadD -= side * pen;
      const vn = (this.vel.x * p.rx + this.vel.z * p.rz) * side;
      if (vn > 0) {
        // Recovery assist: softer bounce and less scrape loss on glancing hits.
        const soft = this.assists.recovery ? this.tuning.collisionLoss : 1;
        const bounce = 1 + 0.25 * soft;
        this.vel.x -= p.rx * side * vn * bounce;
        this.vel.z -= p.rz * side * vn * bounce;
        // Scrape: friction along the wall, and nudge the nose back to the road direction.
        // With the recovery assist the rubbing loss is per second (not per physics step)
        // and the nose is aimed ~2 degrees away from the wall so the car slides off it.
        const rub = this.assists.recovery ? 0.35 * soft * dt : 0.015;
        const loss = clamp(rub + vn * 0.025 * (vn < 6 ? soft : Math.max(soft, 0.8)), 0, 0.35);
        if (this.assists.recovery) {
          this.impactTimer = Math.max(this.impactTimer, 0.45);
          this.wallAway = side * 0.035;
        }
        this.vel.x *= 1 - loss;
        this.vel.z *= 1 - loss;
        let dyaw = p.heading + this.wallAway - this.yaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        this.yaw += dyaw * clamp(vn * 0.03 * (1 + (this.assists.recovery ? this.tuning.impactRecovery : 0)), 0, 0.4);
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

    // Engine speed (audio / HUD). Automatic follows the band model; manual uses the selected gear.
    let rpmT: number;
    if (!this.assists.autoTransmission && this.gear > 0) {
      rpmT = clamp(this.manualRpm(this.gear, vF), 0.18, 1.05);
      if (!this.onGround) rpmT = Math.min(1.05, rpmT + 0.2 * input.throttle);
    } else {
      const top = st.topSpeed;
      const r = clamp(Math.abs(vF) / top, 0, 1.2);
      const g = Math.max(1, this.gear);
      const bandLo = Math.pow((g - 1) / st.gears, 1 / 0.85);
      const bandHi = Math.pow(g / st.gears, 1 / 0.85);
      rpmT = 0.25 + 0.75 * clamp((r - bandLo) / (bandHi - bandLo), 0, 1);
      if (!this.onGround || (this.drifting && input.throttle > 0)) rpmT = Math.min(1, rpmT + 0.25 * input.throttle);
    }
    if (vF < 1 && input.throttle > 0) rpmT = Math.max(rpmT, 0.35 + 0.4 * input.throttle);
    if (this.shiftTimer > 0) rpmT *= 0.82;
    this.rpm += (rpmT - this.rpm) * damp(this.shiftTimer > 0 ? 18 : 10, dt);
  }

  /** Gear selection. Automatic picks the band for the speed; manual obeys shift requests. */
  private updateGearbox(dt: number, vF: number, manual: boolean): void {
    const st = this.stats;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.perfectShift = Math.max(0, this.perfectShift - dt);
    if (vF < -0.5) {
      this.gear = -1;
      this.shiftRequest = 0;
      return;
    }
    if (this.gear < 1) this.gear = 1;
    if (!manual) {
      const r = clamp(Math.abs(vF) / st.topSpeed, 0, 1.2);
      const g = clamp(Math.floor(Math.pow(r, 0.85) * st.gears) + 1, 1, st.gears);
      if (g !== this.gear) {
        const up = g > this.gear;
        this.gear = g;
        this.events.onShift?.(g, up, -1);
      }
      return;
    }
    if (this.shiftRequest !== 0) {
      const next = clamp(this.gear + this.shiftRequest, 1, st.gears);
      if (next !== this.gear) {
        const rpm = this.manualRpm(this.gear, vF);
        const up = next > this.gear;
        // A well-timed upshift (high in the band, before the limiter) earns a short pull.
        const quality = up && rpm > 0.86 && rpm < 1.0 ? 1 : 0;
        if (quality) this.perfectShift = 0.6;
        this.gear = next;
        this.shiftTimer = 0.11;
        this.events.onShift?.(next, up, quality);
      }
      this.shiftRequest = 0;
    }
  }

  /** Revs as a fraction of the shift point (manual only), for shift lights. */
  get shiftLight(): number {
    if (this.assists.autoTransmission || this.gear < 1) return 0;
    return clamp(this.manualRpm(this.gear, this.vF), 0, 1.2);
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
    let k = 1;
    if (this.assists.recovery) {
      // Minor knocks keep most of the car's speed; big crashes still hurt.
      const mag = Math.hypot(dvx, dvz);
      k = this.tuning.collisionLoss + (1 - this.tuning.collisionLoss) * smoothstep(9, 20, mag);
      this.impactTimer = Math.max(this.impactTimer, 0.7);
    }
    this.vel.x += dvx * k;
    this.vel.z += dvz * k;
    this.yawRate += yawKick * k;
  }

  addNitro(seconds: number): void {
    this.nitro = Math.min(this.stats.nitroCapacity, this.nitro + seconds);
  }

  /** Shift absolute coordinates are untouched by floating origin; nothing to do. */
}
