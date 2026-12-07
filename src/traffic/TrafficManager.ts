/**
 * Lane-based traffic. Cars are road-relative agents (distance s, lateral d)
 * so they are immune to floating-origin shifts and can follow any road shape.
 * The same `RoadAgent` state + `TrafficManager.agents` list is the intended
 * hook for Phase 2 AI opponents and race events (give an agent a smarter
 * `targetSpeed`/`targetD` policy and it drives the same road).
 */
import * as THREE from 'three';
import { Rng, clamp, damp } from '../core/rng';
import { BARRIER, LANES, LANE_WIDTH, Road, type RoadPoint } from '../world/Road';
import { TRAFFIC_BODIES, TRAFFIC_COLORS } from '../vehicles/VehicleDefs';
import { trafficGeometry } from '../vehicles/VehicleBuilder';
import { glowTexture } from '../world/Textures';
import type { PhysicsWorld, ContactResult } from '../physics/PhysicsWorld';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import type { BiomeId } from '../world/Biomes';

export interface RoadAgent {
  id: number;
  active: boolean;
  s: number;
  d: number;
  y: number;
  vy: number;
  speed: number;
  targetSpeed: number;
  cruiseSpeed: number;
  targetD: number;
  laneIndex: number;
  braking: boolean;
  laneTimer: number;
  /** Post-collision state. */
  knockVd: number;
  knockYaw: number;
  knockSpin: number;
  hitCooldown: number;
  passedRel: number;
  nearMissDone: boolean;
  halfLength: number;
  halfWidth: number;
  // interpolation (absolute coords)
  px: number;
  pz: number;
  py: number;
  pyaw: number;
  x: number;
  z: number;
  yaw: number;
}

interface TrafficVisual {
  group: THREE.Group;
  tailMat: THREE.MeshBasicMaterial;
  tailGlow: THREE.SpriteMaterial;
}

const DENSITY: Record<BiomeId, number> = {
  highway: 1, mountain: 0.35, city: 1, industrial: 0.7, expressway: 1, coastal: 0.6, forest: 0.4,
};

export interface NearMissInfo {
  agent: RoadAgent;
  gap: number;
  relSpeed: number;
}

export interface TrafficCollision {
  agent: RoadAgent;
  impact: number;
  x: number;
  y: number;
  z: number;
}

export class TrafficManager {
  readonly group = new THREE.Group();
  readonly agents: RoadAgent[] = [];
  private visuals: TrafficVisual[] = [];
  private rng: Rng;
  private road: Road;
  private physics: PhysicsWorld;
  private maxCount: number;
  private spawnTimer = 0;
  private pt: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };
  densityScale = 1;
  enabled = true;

  constructor(road: Road, physics: PhysicsWorld, maxCount: number, seed: number) {
    this.road = road;
    this.physics = physics;
    this.maxCount = maxCount;
    this.rng = new Rng(seed ^ 0xbeef);
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.35, envMapIntensity: 1.2 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6e8 });
    for (let i = 0; i < maxCount; i++) {
      const bi = i % TRAFFIC_BODIES.length;
      const shape = TRAFFIC_BODIES[bi];
      const geo = trafficGeometry(shape, bi, TRAFFIC_COLORS[(i * 3 + 1) % TRAFFIC_COLORS.length]);
      const g = new THREE.Group();
      const body = new THREE.Mesh(geo.body, bodyMat);
      body.castShadow = false;
      g.add(body);
      g.add(new THREE.Mesh(geo.head, headMat));
      const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.05, 0.04) });
      g.add(new THREE.Mesh(geo.tail, tailMat));
      const tailGlow = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 });
      for (const p of geo.tailPos) {
        const sp = new THREE.Sprite(tailGlow);
        sp.position.copy(p);
        sp.scale.setScalar(1.1);
        g.add(sp);
      }
      // Headlight splash on the road ahead (fake light, no real light cost).
      const splash = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 9).rotateX(-Math.PI / 2).translate(0, 0.06, shape.length / 2 + 5),
        new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x6a6450, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      g.add(splash);
      g.visible = false;
      this.group.add(g);
      this.visuals.push({ group: g, tailMat, tailGlow });
      this.agents.push({
        id: i, active: false, s: 0, d: 0, y: 0, vy: 0, speed: 0, targetSpeed: 0, cruiseSpeed: 0, targetD: 0, laneIndex: 0,
        braking: false, laneTimer: 0, knockVd: 0, knockYaw: 0, knockSpin: 0, hitCooldown: 0, passedRel: 0, nearMissDone: false,
        halfLength: shape.length / 2, halfWidth: shape.width / 2, px: 0, pz: 0, py: 0, pyaw: 0, x: 0, z: 0, yaw: 0,
      });
      physics.addBox(i, shape.width / 2, 0.7, shape.length / 2);
      physics.setEnabled(i, false);
    }
  }

  clear(): void {
    for (const a of this.agents) this.deactivate(a);
  }

  setRoad(road: Road): void {
    this.clear();
    this.road = road;
  }

  /** Remove traffic within `range` metres of road distance s (used after a vehicle reset). */
  clearAround(s: number, range: number): void {
    for (const a of this.agents) if (a.active && Math.abs(a.s - s) < range) this.deactivate(a);
  }

  dispose(): void {
    this.clear();
    for (const a of this.agents) this.physics.removeBox(a.id);
    this.group.removeFromParent();
  }

  private deactivate(a: RoadAgent): void {
    a.active = false;
    this.visuals[a.id].group.visible = false;
    this.physics.setEnabled(a.id, false);
  }

  private laneFree(laneD: number, s: number, range: number, except?: RoadAgent): boolean {
    for (const o of this.agents) {
      if (!o.active || o === except) continue;
      if (Math.abs(o.d - laneD) < LANE_WIDTH * 0.8 && Math.abs(o.s - s) < range) return false;
      if (Math.abs(o.targetD - laneD) < LANE_WIDTH * 0.8 && Math.abs(o.s - s) < range) return false;
    }
    return true;
  }

  private trySpawn(playerS: number, playerD: number, playerSpeed: number, biome: BiomeId): void {
    const a = this.agents.find((x) => !x.active);
    if (!a) return;
    const rng = this.rng;
    // Mostly ahead, beyond the reaction distance at the player's current speed.
    const ahead = rng.chance(0.85) || playerSpeed < 15;
    const minAhead = Math.max(230, playerSpeed * 4.5);
    const s = ahead ? playerS + rng.range(minAhead, minAhead + 220) : playerS - rng.range(80, 140);
    const lane = rng.int(0, 3);
    const d = LANES[lane];
    if (!this.laneFree(d, s, 35)) return;
    if (this.road.rampAhead(s - 30, 90, d)) return;
    // Fairness: avoid dropping a slow car straight into the player's line close-ish ahead.
    if (ahead && Math.abs(d - playerD) < LANE_WIDTH && s - playerS < playerSpeed * 5.5 && playerSpeed > 40) return;
    const laneSpeed = [31, 27, 23, 19][lane] * (biome === 'mountain' || biome === 'forest' ? 0.75 : 1);
    a.active = true;
    a.s = s;
    a.d = a.targetD = d;
    a.laneIndex = lane;
    a.cruiseSpeed = laneSpeed * rng.range(0.85, 1.12);
    // Cars spawned behind must be faster than the player, or they would never be seen.
    if (!ahead) a.cruiseSpeed = Math.max(a.cruiseSpeed, playerSpeed + 6);
    a.speed = a.targetSpeed = a.cruiseSpeed;
    a.laneTimer = rng.range(4, 14);
    a.knockVd = a.knockYaw = a.knockSpin = 0;
    a.hitCooldown = 0;
    a.nearMissDone = false;
    a.passedRel = s - playerS;
    a.y = this.road.surfaceHeight(s, d);
    a.vy = 0;
    this.poseAgent(a);
    a.px = a.x;
    a.pz = a.z;
    a.py = a.y;
    a.pyaw = a.yaw;
    this.visuals[a.id].group.visible = true;
    this.physics.setEnabled(a.id, true);
  }

  private poseAgent(a: RoadAgent): void {
    const p = this.road.pointAt(a.s, this.pt);
    a.x = p.x + p.rx * a.d;
    a.z = p.z + p.rz * a.d;
    const lateralRate = (a.targetD - a.d) * 0.5 + a.knockVd;
    a.yaw = p.heading - Math.atan2(lateralRate, Math.max(a.speed, 5)) + a.knockYaw;
  }

  /** Fixed-step simulation. */
  step(dt: number, player: VehiclePhysics, biome: BiomeId): NearMissInfo | null {
    if (!this.enabled) return null;
    const playerS = player.roadS;
    let activeCount = 0;
    for (const a of this.agents) if (a.active) activeCount++;
    const want = Math.round(this.maxCount * DENSITY[biome] * this.densityScale);
    this.spawnTimer -= dt;
    if (activeCount < want && this.spawnTimer <= 0) {
      this.trySpawn(playerS, player.roadD, player.speed, biome);
      this.spawnTimer = 0.25;
    }
    let nearMiss: NearMissInfo | null = null;
    for (const a of this.agents) {
      if (!a.active) continue;
      a.px = a.x;
      a.pz = a.z;
      a.py = a.y;
      a.pyaw = a.yaw;
      a.hitCooldown = Math.max(0, a.hitCooldown - dt);
      // Leader following
      let gap = Infinity;
      let leaderSpeed = a.cruiseSpeed;
      for (const o of this.agents) {
        if (!o.active || o === a) continue;
        const ds = o.s - a.s;
        if (ds > 0 && ds < gap && Math.abs(o.d - a.d) < 2.4) {
          gap = ds;
          leaderSpeed = o.speed;
        }
      }
      // Treat the player as a leader too (traffic won't rear-end a slow player).
      const pds = playerS - a.s;
      if (pds > 0 && pds < gap && Math.abs(player.roadD - a.d) < 2.4) {
        gap = pds;
        leaderSpeed = Math.max(0, player.vF);
      }
      const safe = 12 + a.speed * 0.9;
      a.targetSpeed = gap < safe ? Math.min(a.cruiseSpeed, leaderSpeed * (gap / safe)) : a.cruiseSpeed;
      const accel = a.targetSpeed > a.speed ? 3 : 7;
      a.braking = a.targetSpeed < a.speed - 0.5;
      a.speed += clamp(a.targetSpeed - a.speed, -accel * dt, accel * dt);
      a.speed = Math.max(0, a.speed);

      // Lane changes (random overtakes, blocked lanes, ramps ahead)
      a.laneTimer -= dt;
      const ramp = this.road.rampAhead(a.s, 110, a.targetD);
      const blocked = gap < safe * 0.9 && leaderSpeed < a.cruiseSpeed - 3;
      if ((a.laneTimer <= 0 || ramp || blocked) && Math.abs(a.d - a.targetD) < 0.3 && a.knockSpin === 0) {
        a.laneTimer = this.rng.range(5, 14);
        const options: number[] = [];
        for (const dl of [-1, 1]) {
          const li = a.laneIndex + dl;
          if (li < 0 || li > 3) continue;
          const ld = LANES[li];
          if (ramp && ld >= ramp.dMin - 1.2 && ld <= ramp.dMax + 1.2) continue;
          if (!this.laneFree(ld, a.s, 22, a)) continue;
          if (Math.abs(player.roadD - ld) < 2.2 && Math.abs(playerS - a.s) < 14) continue;
          options.push(li);
        }
        if (options.length) {
          a.laneIndex = this.rng.pick(options);
          a.targetD = LANES[a.laneIndex];
        }
      }
      a.d += clamp(a.targetD - a.d, -1.6 * dt, 1.6 * dt);

      // Knock recovery after a hit
      if (a.knockSpin !== 0 || a.knockVd !== 0 || a.knockYaw !== 0) {
        a.d += a.knockVd * dt;
        a.knockVd *= Math.exp(-2.5 * dt);
        a.knockYaw += a.knockSpin * dt;
        a.knockSpin *= Math.exp(-2 * dt);
        a.knockYaw *= Math.exp(-1.2 * dt);
        if (Math.abs(a.knockVd) < 0.05 && Math.abs(a.knockSpin) < 0.05 && Math.abs(a.knockYaw) < 0.02) {
          a.knockVd = a.knockSpin = a.knockYaw = 0;
          // Resume in the nearest lane.
          let best = 0;
          for (let i = 1; i < 4; i++) if (Math.abs(LANES[i] - a.d) < Math.abs(LANES[best] - a.d)) best = i;
          a.laneIndex = best;
          a.targetD = LANES[best];
        }
        const lim = BARRIER - 0.4 - a.halfWidth;
        if (Math.abs(a.d) > lim) {
          a.d = Math.sign(a.d) * lim;
          a.knockVd *= -0.3;
        }
      }
      a.s += a.speed * dt;

      // Vertical: follow road, fall off ramp lips with gravity.
      const gy = this.road.surfaceHeight(a.s, a.d);
      if (gy >= a.y - 0.3) {
        a.y = gy;
        a.vy = 0;
      } else {
        a.vy -= 15 * dt;
        a.y = Math.max(gy, a.y + a.vy * dt);
      }
      this.poseAgent(a);

      // Near miss: the player passes this car with a small lateral gap.
      const rel = a.s - playerS;
      if (!a.nearMissDone && a.passedRel > 0 && rel <= 0) {
        const lateral = Math.abs(a.d - player.roadD) - a.halfWidth - player.halfWidth;
        const relSpeed = player.vF - a.speed;
        if (lateral < 1.3 && lateral > -0.2 && relSpeed > 6 && a.hitCooldown <= 0 && player.speed > 22) {
          a.nearMissDone = true;
          nearMiss = { agent: a, gap: Math.max(0, lateral), relSpeed };
        }
      }
      a.passedRel = rel;

      // Despawn
      if (rel < -170 || rel > 900) this.deactivate(a);
    }
    return nearMiss;
  }

  /** Push poses (render space) into Rapier for collision queries. */
  syncColliders(origin: THREE.Vector3): void {
    for (const a of this.agents) {
      if (!a.active) continue;
      this.physics.setPose(a.id, a.x - origin.x, a.y + 0.75 - origin.y, a.z - origin.z, a.yaw);
    }
  }

  /** Resolve player-vs-traffic contacts. Returns the strongest collision this step. */
  resolveContacts(contacts: ContactResult[], player: VehiclePhysics, origin: THREE.Vector3): TrafficCollision | null {
    let worst: TrafficCollision | null = null;
    for (const c of contacts) {
      const a = this.agents[c.id];
      if (!a || !a.active) continue;
      let nx = c.nx, nz = c.nz;
      const len = Math.hypot(nx, nz);
      if (len < 1e-4) continue;
      nx /= len;
      nz /= len;
      // Separate (player takes most of the correction; traffic is "heavy").
      player.pos.x += nx * c.depth * 0.8;
      player.pos.z += nz * c.depth * 0.8;
      const p = this.road.pointAt(a.s, this.pt);
      const tvx = p.fx * a.speed, tvz = p.fz * a.speed;
      const rvx = player.vel.x - tvx, rvz = player.vel.z - tvz;
      const vn = rvx * nx + rvz * nz;
      // Push traffic out a bit too.
      const lat = -(nx * p.rx + nz * p.rz);
      const lon = -(nx * p.fx + nz * p.fz);
      a.d += lat * c.depth * 0.2;
      a.s += lon * c.depth * 0.2;
      if (vn >= 0) continue;
      const mP = player.stats.mass, mT = 1400;
      const e = 0.25;
      const j = (-(1 + e) * vn) / (1 / mP + 1 / mT);
      player.applyImpulse((j / mP) * nx, (j / mP) * nz, ((Math.random() - 0.5) * Math.min(-vn, 20)) * 0.06);
      // Traffic reaction: lateral knock, spin, speed change.
      const dvT = j / mT;
      a.knockVd += lat * dvT * 0.8;
      a.speed = Math.max(0, a.speed + lon * dvT);
      a.knockSpin += (Math.random() - 0.5) * Math.min(dvT, 12) * 0.25 + lat * 0.3;
      a.targetD = a.d;
      const impact = -vn;
      if (a.hitCooldown <= 0 || impact > 6) {
        if (!worst || impact > worst.impact) worst = { agent: a, impact, x: c.px + origin.x, y: c.py + origin.y, z: c.pz + origin.z };
      }
      a.hitCooldown = 1.0;
      a.nearMissDone = true;
    }
    return worst;
  }

  /** Render update with interpolation between fixed steps. */
  render(alpha: number, origin: THREE.Vector3, dt: number): void {
    for (const a of this.agents) {
      if (!a.active) continue;
      const v = this.visuals[a.id];
      const g = v.group;
      g.position.set(a.px + (a.x - a.px) * alpha - origin.x, a.py + (a.y - a.py) * alpha - origin.y, a.pz + (a.z - a.pz) * alpha - origin.z);
      let dy = a.yaw - a.pyaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      g.rotation.set(0, a.pyaw + dy * alpha, 0);
      const target = a.braking ? 3.5 : 1.2;
      const cur = v.tailMat.color.r;
      const nv = cur + (target - cur) * damp(12, dt);
      v.tailMat.color.setRGB(nv, nv * 0.04, nv * 0.03);
      v.tailGlow.opacity = 0.35 + (nv - 1.2) * 0.25;
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const a of this.agents) if (a.active) n++;
    return n;
  }
}
