/**
 * Lane-based traffic. Cars are road-relative agents (distance s, lateral d)
 * so they are immune to floating-origin shifts and can follow any road shape.
 * The same `RoadAgent` state + `TrafficManager.agents` list is the intended
 * hook for Phase 2 AI opponents and race events (give an agent a smarter
 * `targetSpeed`/`targetD` policy and it drives the same road).
 */
import * as THREE from 'three';
import { Rng, clamp, damp } from '../core/rng';
import { LANES, LANE_WIDTH, Road, type RoadPoint } from '../world/Road';
import { TRAFFIC_BODIES, TRAFFIC_COLORS, VEHICLES, getVehicleDef, type BodyShape } from '../vehicles/VehicleDefs';
import { computeStats, defaultCustomization } from '../vehicles/Customization';
import { RacerBrain, matchStats, type Personality } from './RacerAI';
import type { AiDifficulty } from '../core/Settings';
import { trafficGeometry } from '../vehicles/VehicleBuilder';
import { glowTexture } from '../world/Textures';
import type { PhysicsWorld, ContactResult } from '../physics/PhysicsWorld';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import type { BiomeId } from '../world/Biomes';
import { aiHit, aiPace, aiStep, resetAiIntegrity, type AiIntegrityState } from '../game/damage/AiIntegrity';

export interface RoadAgent extends AiIntegrityState {
  id: number;
  active: boolean;
  rival: boolean;
  finished: boolean;
  colliderActive: boolean;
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
  /** v1.2 racing: brain (null for civilians), display name, results. */
  brain: RacerBrain | null;
  name: string;
  carId: string;
  finishTime: number;
  eliminated: boolean;
  launchDelay: number;
  thinkTimer: number;
  /** Visual yaw offset (drift specialist). */
  slide: number;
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
  desert: 0.45, snow: 0.3, cyberpunk: 0.85, tunnels: 0.55, motorsport: 0,
};
const FIRST_CIVILIAN_LANE = 1; // Leave the left lane open for passing.

function nearestLane(d: number): number {
  let best = 0;
  for (let i = 1; i < LANES.length; i++) if (Math.abs(LANES[i] - d) < Math.abs(LANES[best] - d)) best = i;
  return best;
}
const SPAWN_SPACING = 40; // Longitudinal distance across all lanes.

/** Rival car slots available for races (visuals and colliders are rebuilt per race). */
export const RIVAL_SLOTS = 7;

export interface RivalEntry {
  carId: string;
  name: string;
  personality: Personality;
  difficulty: AiDifficulty;
  color?: number;
}

export interface RaceSetup {
  start: number;
  /** Total race distance in metres (laps × loop length for circuits). */
  distance: number;
  rivals: RivalEntry[];
  seed: number;
  /** Grid slots [lane, row] (row −1 = 9 m ahead of the player, 0 = level, 1 = behind). */
  grid?: [number, number][];
  /** The player's stats: rivals are balanced towards them (omit for raw car stats). */
  match?: import('../vehicles/VehicleDefs').HandlingStats;
}

export interface NearMissInfo {
  agent: RoadAgent;
  gap: number;
  relSpeed: number;
}

export interface TrafficCollision {
  agent: RoadAgent;
  impact: number;
  /** v1.3: contact normal (render space, pushes the player away from the agent). */
  nx: number;
  nz: number;
  x: number;
  y: number;
  z: number;
}

export class TrafficManager {
  readonly group = new THREE.Group();
  readonly agents: RoadAgent[] = [];
  private visuals: TrafficVisual[] = [];
  private rng: Rng;
  private quietRng: Rng;
  private road: Road;
  private physics: PhysicsWorld;
  private maxCount: number;
  private readonly lanespeed = [31, 27, 23, 19];
  private spawnTimer = 0;
  private nextQuietAt = 0;
  private quietEnd: number | null = null;
  private raceFinish = Infinity;
  private contactRng: Rng;
  private readonly rivals = ['meridian-z', 'vesper-rs', 'nocturne-gt', 'raiden-kai', 'chrono-84', 'warhound-v8', 'kestrel-600s'];
  private bodyMat: THREE.MeshStandardMaterial;
  /** Seconds since the race lights went green (rivals wait for their launch reaction). */
  raceTime = 0;
  private raceActive = false;
  private pt: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };
  private densityScale = 0;
  enabled = true;

  constructor(road: Road, physics: PhysicsWorld, maxCount: number, seed: number) {
    this.road = road;
    this.physics = physics;
    this.maxCount = maxCount;
    this.rng = new Rng(seed ^ 0xbeef);
    this.quietRng = new Rng(seed ^ 0x254e);
    this.contactRng = new Rng(seed ^ 0xfa23);
    this.bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.35, envMapIntensity: 1.2 });
    for (let i = 0; i < maxCount + RIVAL_SLOTS; i++) {
      const bi = i % TRAFFIC_BODIES.length;
      const racer = i >= maxCount ? getVehicleDef(this.rivals[i - maxCount]) : null;
      const shape = racer?.body ?? TRAFFIC_BODIES[bi];
      const visual = this.buildVisual(shape, racer ? 100 + VEHICLES.indexOf(racer) : bi, racer?.defaultColor ?? TRAFFIC_COLORS[(i * 3 + 1) % TRAFFIC_COLORS.length]);
      this.group.add(visual.group);
      this.visuals.push(visual);
      this.agents.push({
        id: i, active: false, rival: racer !== null, finished: false, colliderActive: false, s: 0, d: 0, y: 0, vy: 0, speed: 0, targetSpeed: 0, cruiseSpeed: 0, targetD: 0, laneIndex: 0,
        braking: false, laneTimer: 0, knockVd: 0, knockYaw: 0, knockSpin: 0, hitCooldown: 0, passedRel: 0, nearMissDone: false,
        halfLength: shape.length / 2, halfWidth: shape.width / 2, px: 0, pz: 0, py: 0, pyaw: 0, x: 0, z: 0, yaw: 0,
        brain: null, name: racer?.name ?? '', carId: racer?.id ?? '', finishTime: 0, eliminated: false, launchDelay: 0, thinkTimer: 0, slide: 0,
        integrity: 100, damageCooldown: 0, damageClean: 0,
      });
      physics.addBox(i, shape.width / 2, 0.7, shape.length / 2);
      physics.setEnabled(i, false);
    }
  }

  private buildVisual(shape: BodyShape, bodyIndex: number, color: number): TrafficVisual {
    const geo = trafficGeometry(shape, bodyIndex, color);
    const g = new THREE.Group();
    const body = new THREE.Mesh(geo.body, this.bodyMat);
    body.castShadow = false;
    g.add(body);
    g.add(new THREE.Mesh(geo.head, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.36, 1.3), map: geo.headMap, transparent: true, alphaTest: 0.3 })));
    const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.2, 1.2), map: geo.tailMap, transparent: true, alphaTest: 0.3 });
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
    return { group: g, tailMat, tailGlow };
  }

  /** Put the given cars in the rival slots (rebuilds visuals / colliders only when the car changes). */
  setRivals(entries: RivalEntry[]): void {
    for (let k = 0; k < RIVAL_SLOTS; k++) {
      const a = this.agents[this.maxCount + k];
      const e = entries[k];
      if (!e) continue;
      const def = getVehicleDef(e.carId);
      const color = e.color ?? def.defaultColor;
      if (a.carId !== def.id || (e.color !== undefined)) {
        const old = this.visuals[a.id];
        old.group.removeFromParent();
        old.group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.material && m.material !== this.bodyMat) (m.material as THREE.Material).dispose();
          if (o === old.group.children.at(-1)) m.geometry.dispose();
        });
        const visual = this.buildVisual(def.body, 100 + VEHICLES.indexOf(def), color);
        this.group.add(visual.group);
        this.visuals[a.id] = visual;
        a.carId = def.id;
        a.halfLength = def.body.length / 2;
        a.halfWidth = def.body.width / 2;
        this.physics.removeBox(a.id);
        this.physics.addBox(a.id, a.halfWidth, 0.7, a.halfLength);
        this.physics.setEnabled(a.id, false);
        a.colliderActive = false;
      }
      a.name = e.name;
    }
  }

  clear(): void {
    for (const a of this.agents) this.deactivate(a);
  }

  setRoad(road: Road): void {
    this.clear();
    this.road = road;
    this.rng = new Rng(road.seed ^ 0xbeef);
    this.quietRng = new Rng(road.seed ^ 0x254e);
    this.contactRng = new Rng(road.seed ^ 0xfa23);
    this.spawnTimer = 0;
    this.nextQuietAt = 0;
    this.quietEnd = null;
    this.raceFinish = Infinity;
    this.raceActive = false;
    this.raceTime = 0;
  }

  setDensityScale(scale: number): void {
    if (this.densityScale === scale) return;
    this.densityScale = scale;
    if (scale > 0) return;
    for (const a of this.agents) if (a.active && !a.rival) this.deactivate(a);
    this.spawnTimer = this.nextQuietAt = 0;
    this.quietEnd = null;
  }

  /**
   * Line rivals up on a grid around the player (who starts in lane 2 at `start`) and give each a
   * racing brain. Front row: lanes 0, 1, 3 level with the player; further rows 9 m apart behind.
   */
  startRace(setup: RaceSetup): void {
    this.raceFinish = setup.start + setup.distance;
    this.raceActive = true;
    this.raceTime = 0;
    this.setRivals(setup.rivals);
    // The player (lane 2) starts mid-grid: three cars ahead, the rest level or behind.
    const slots: [number, number][] = setup.grid ?? [[0, -1], [1, -1], [3, -1], [1, 0], [3, 0], [0, 1], [1, 1]];
    for (let k = 0; k < RIVAL_SLOTS; k++) {
      const a = this.agents[this.maxCount + k];
      const e = setup.rivals[k];
      if (!e) { if (a.active) this.deactivate(a); a.brain = null; continue; }
      const [lane, row] = slots[k];
      this.activate(a, setup.start - row * 9, lane, 0, setup.start);
      const def = getVehicleDef(e.carId);
      const own = computeStats(def, defaultCustomization(def));
      a.brain = new RacerBrain(setup.match ? matchStats(own, setup.match) : own, e.personality, e.difficulty, setup.seed * 13 + k * 101);
      a.launchDelay = a.brain.reactionTime();
      a.cruiseSpeed = a.brain.topSpeed;
      a.speed = a.targetSpeed = 0;
      a.finishTime = 0;
      a.eliminated = false;
      a.thinkTimer = k * 0.008;
      a.slide = 0;
    }
  }

  get civiliansEnabled(): boolean { return this.densityScale > 0; }

  /** Place in the race (1 = leading). Eliminated rivals do not count. */
  getRacePlace(playerS: number): number {
    let place = 1;
    for (const a of this.agents) if (a.active && a.rival && !a.eliminated && (a.finished || a.s > playerS + 0.1)) place++;
    return place;
  }

  /** Active, non-eliminated rival racers. */
  racers(out: RoadAgent[] = []): RoadAgent[] {
    out.length = 0;
    for (let i = this.maxCount; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.active && a.brain && !a.eliminated) out.push(a);
    }
    return out;
  }

  /** Knock a rival out (Elimination): it lifts off and pulls over to the right, then leaves. */
  eliminate(a: RoadAgent): void {
    a.eliminated = true;
    a.laneIndex = LANES.length - 1;
    a.targetD = LANES[a.laneIndex];
  }

  /** Remove traffic within `range` metres of road distance s (used after a vehicle reset). */
  clearAround(s: number, range: number): void {
    for (const a of this.agents) if (a.active && !a.rival && Math.abs(a.s - s) < range) this.deactivate(a);
  }

  dispose(): void {
    this.clear();
    for (const a of this.agents) this.physics.removeBox(a.id);
    const materials = new Set<THREE.Material>();
    for (const visual of this.visuals) {
      visual.group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) materials.add(object.material as THREE.Material);
      });
      const splash = visual.group.children.at(-1) as THREE.Mesh;
      splash.geometry.dispose();
    }
    for (const material of materials) material.dispose();
    this.group.removeFromParent();
  }

  private deactivate(a: RoadAgent): void {
    a.active = false;
    this.visuals[a.id].group.visible = false;
    this.setCollider(a, false);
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
    const a = this.agents.find((x) => !x.rival && !x.active);
    if (!a) return;
    const rng = this.rng;
    const minAhead = Math.max(230, playerSpeed * 4.5);
    const maxAhead = Math.max(minAhead + 45, Math.min(760, this.nextQuietAt - playerS));
    // A wider window has room for Heavy without putting cars side by side.
    for (let attempt = 0; attempt < 4; attempt++) {
      const ahead = rng.chance(0.85) || playerSpeed > 25 || playerS < 180;
      const s = ahead ? playerS + rng.range(minAhead, maxAhead) : playerS - rng.range(80, 140);
      const lane = rng.int(FIRST_CIVILIAN_LANE, LANES.length - 1);
      const d = LANES[lane];
      if (!this.spawnSpaceFree(s) || this.road.rampAhead(s - 30, 90, d)) continue;
      // Keep a slow car out of the player's lane when reaction time would be short.
      if (ahead && Math.abs(d - playerD) < LANE_WIDTH && s - playerS < playerSpeed * 5.5 && playerSpeed > 40) continue;
      const laneSpeed = this.lanespeed[lane] * (biome === 'mountain' || biome === 'forest' ? 0.75 : 1);
      this.activate(a, s, lane, laneSpeed * rng.range(0.85, 1.12), playerS);
      return;
    }
  }

  private spawnSpaceFree(s: number): boolean {
    for (const a of this.agents) if (a.active && Math.abs(a.s - s) < SPAWN_SPACING) return false;
    return true;
  }

  private spawningAllowed(playerS: number, activeCount: number): boolean {
    if (this.nextQuietAt === 0) this.nextQuietAt = playerS + this.quietRng.range(2400, 3900);
    if (this.quietEnd !== null) {
      if (playerS < this.quietEnd) return false;
      this.quietEnd = null;
      this.nextQuietAt = playerS + this.quietRng.range(6100, 8500);
    }
    if (playerS < this.nextQuietAt) return true;
    // Let cars leave naturally, then hold a completely empty stretch by distance.
    if (activeCount === 0) this.quietEnd = playerS + this.quietRng.range(320, 520);
    return false;
  }

  private activate(a: RoadAgent, s: number, lane: number, speed: number, playerS: number): void {
    const d = LANES[lane];
    a.active = true;
    a.finished = false;
    a.s = s;
    a.d = a.targetD = d;
    a.laneIndex = lane;
    a.cruiseSpeed = speed;
    a.speed = a.targetSpeed = a.cruiseSpeed;
    a.laneTimer = this.rng.range(4, 14);
    a.knockVd = a.knockYaw = a.knockSpin = 0;
    a.hitCooldown = 0;
    resetAiIntegrity(a);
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
  }

  private poseAgent(a: RoadAgent): void {
    const p = this.road.pointAt(a.s, this.pt);
    a.x = p.x + p.rx * a.d;
    a.z = p.z + p.rz * a.d;
    const lateralRate = (a.targetD - a.d) * 0.5 + a.knockVd;
    a.yaw = p.heading - Math.atan2(lateralRate, Math.max(a.speed, 5)) + a.knockYaw + a.slide;
  }

  /** Fixed-step simulation. */
  step(dt: number, player: VehiclePhysics, biome: BiomeId): NearMissInfo | null {
    if (!this.enabled) return null;
    const playerS = player.roadS;
    if (this.densityScale > 0) {
      let activeCount = 0;
      for (const a of this.agents) if (a.active && !a.rival) activeCount++;
      const want = Math.round(this.maxCount * DENSITY[biome] * this.densityScale);
      this.spawnTimer -= dt;
      if (this.spawningAllowed(playerS, activeCount) && activeCount < want && this.spawnTimer <= 0) {
        this.trySpawn(playerS, player.roadD, player.speed, biome);
        this.spawnTimer = 0.25;
      }
    }
    let nearMiss: NearMissInfo | null = null;
    for (const a of this.agents) {
      if (!a.active) continue;
      a.px = a.x;
      a.pz = a.z;
      a.py = a.y;
      a.pyaw = a.yaw;
      a.hitCooldown = Math.max(0, a.hitCooldown - dt);
      if (a.rival) aiStep(a, dt);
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
      const brain = a.rival ? a.brain : null;
      if (brain) {
        // Racing brain: corner-aware speed at ~30 Hz, mild capped catch-up, launch reaction.
        a.thinkTimer -= dt;
        if (a.thinkTimer <= 0) {
          a.thinkTimer = 1 / 30;
          let v = brain.targetSpeed(this.road, a.s, a.speed, 1 / 30);
          if (!a.finished && !a.eliminated) v *= brain.bandFactor(a.s - playerS);
          // v1.3: a damaged rival loses a few percent of pace until it recovers (never disabled).
          a.cruiseSpeed = v * aiPace(a);
          // Drift specialist: nose into the bend.
          const h0 = this.road.pointAt(a.s, this.pt).heading, h1 = this.road.pointAt(a.s + 12, this.pt).heading;
          a.slide = brain.slideYaw * Math.sign(h1 - h0);
        }
      }
      const safe = brain ? brain.safeGap(a.speed) : a.rival ? 8 + a.speed * 0.42 : 19 + a.speed * 0.8;
      let cruise = a.rival && (a.finished || a.eliminated) ? (a.eliminated ? 0 : 18) : a.cruiseSpeed;
      if (brain && this.raceActive && this.raceTime < a.launchDelay) cruise = 0;
      a.targetSpeed = gap < safe ? Math.min(cruise, leaderSpeed * Math.max(0, (gap - 4) / (safe - 4))) : cruise;
      const accel = brain
        ? (a.targetSpeed > a.speed ? brain.accelAt(a.speed) : brain.stats.brake * (a.eliminated ? 0.25 : 0.72))
        : a.targetSpeed > a.speed ? (a.rival ? 11 : 3) : 8;
      a.braking = a.targetSpeed < a.speed - 0.5;
      a.speed += clamp(a.targetSpeed - a.speed, -accel * dt, accel * dt);
      a.speed = Math.max(0, a.speed);

      // Lane changes (random overtakes, blocked lanes, ramps ahead)
      a.laneTimer -= dt;
      const ramp = this.road.rampAhead(a.s, 110, a.targetD);
      const blocked = gap < safe * 0.9 && leaderSpeed < a.cruiseSpeed - 3;
      const firstLane = a.rival ? 0 : FIRST_CIVILIAN_LANE;
      if (brain && !a.eliminated && Math.abs(a.d - a.targetD) < 0.3 && a.knockSpin === 0) {
        const playerLane = nearestLane(player.roadD);
        const pick = brain.chooseLane(dt, a.laneIndex, LANES.length, blocked, a.s - playerS, playerLane, (li) => {
          if (li < 0 || li >= LANES.length) return false;
          if (ramp && LANES[li] >= ramp.dMin - 1.2 && LANES[li] <= ramp.dMax + 1.2) return false;
          if (Math.abs(player.roadD - LANES[li]) < 2.6 && Math.abs(pds) < 7) return false; // never swipe the player
          return this.laneFree(LANES[li], a.s, 14, a);
        });
        if (pick >= 0) { a.laneIndex = pick; a.targetD = LANES[pick]; }
      } else if (!brain && (a.laneTimer <= 0 || ramp || blocked) && Math.abs(a.d - a.targetD) < 0.3 && a.knockSpin === 0) {
        a.laneTimer = this.rng.range(5, 14);
        let option = -1;
        for (let dl = -1; dl <= 1; dl += 2) {
          const li = a.laneIndex + dl;
          if (li < firstLane || li >= LANES.length) continue;
          const ld = LANES[li];
          if (ramp && ld >= ramp.dMin - 1.2 && ld <= ramp.dMax + 1.2) continue;
          if (!this.laneFree(ld, a.s, a.rival ? 22 : 35, a)) continue;
          const closing = Math.max(0, player.vF - a.speed);
          if (Math.abs(player.roadD - ld) < 2.5 && pds > -18 - closing * 2.5 && pds < 23) continue;
          if (option < 0 || this.rng.chance(0.5)) option = li;
        }
        if (option >= 0) {
          a.laneIndex = option;
          a.targetD = LANES[option];
        }
      }
      const lateral = brain ? 2.6 : 1.6;
      a.d += clamp(a.targetD - a.d, -lateral * dt, lateral * dt);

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
          let best = firstLane;
          for (let i = firstLane + 1; i < LANES.length; i++) if (Math.abs(LANES[i] - a.d) < Math.abs(LANES[best] - a.d)) best = i;
          a.laneIndex = best;
          a.targetD = LANES[best];
        }
        const lim = this.road.barrierAt(a.s) - 0.4 - a.halfWidth;
        if (Math.abs(a.d) > lim) {
          a.d = Math.sign(a.d) * lim;
          a.knockVd *= -0.3;
        }
      }
      a.s += a.speed * dt;
      if (a.rival && !a.finished && a.s >= this.raceFinish) {
        a.finished = true;
        a.finishTime = this.raceTime;
      }
      if (a.eliminated && a.speed < 0.5 && playerS - a.s > 60) { this.deactivate(a); continue; }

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
      if (!a.rival && !a.nearMissDone && Math.abs(a.y - player.pos.y) < 1.4 && a.passedRel > 0 && rel <= 0) {
        const lateral = Math.abs(a.d - player.roadD) - a.halfWidth - player.halfWidth;
        const relSpeed = player.vF - a.speed;
        if (lateral < 1.3 && lateral > -0.2 && relSpeed > 6 && a.hitCooldown <= 0 && player.speed > 22) {
          a.nearMissDone = true;
          nearMiss = { agent: a, gap: Math.max(0, lateral), relSpeed };
        }
      }
      a.passedRel = rel;

      // Despawn
      if (!a.rival && (rel < -170 || rel > 900)) this.deactivate(a);
    }
    if (this.raceActive) this.raceTime += dt;
    return nearMiss;
  }

  /** Push poses (render space) into Rapier for collision queries. */
  syncColliders(origin: THREE.Vector3, playerS: number): boolean {
    let nearby = false;
    for (const a of this.agents) {
      if (!a.active) continue;
      const check = Math.abs(a.s - playerS) < 18;
      this.setCollider(a, check);
      if (!check) continue;
      nearby = true;
      this.physics.setPose(a.id, a.x - origin.x, a.y + 0.75 - origin.y, a.z - origin.z, a.yaw);
    }
    return nearby;
  }

  private setCollider(agent: RoadAgent, enabled: boolean): void {
    if (agent.colliderActive === enabled) return;
    this.physics.setEnabled(agent.id, enabled);
    agent.colliderActive = enabled;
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
      player.applyImpulse((j / mP) * nx, (j / mP) * nz, ((this.contactRng.next() - 0.5) * Math.min(-vn, 20)) * 0.06);
      // Traffic reaction: lateral knock, spin, speed change.
      const dvT = j / mT;
      a.knockVd += lat * dvT * 0.8;
      a.speed = Math.max(0, a.speed + lon * dvT);
      a.knockSpin += (this.contactRng.next() - 0.5) * Math.min(dvT, 12) * 0.25 + lat * 0.3;
      a.targetD = a.d;
      const impact = -vn;
      if (a.rival && a.brain) aiHit(a, impact);
      if (a.hitCooldown <= 0 || impact > 6) {
        if (!worst || impact > worst.impact) worst = { agent: a, impact, nx, nz, x: c.px + origin.x, y: c.py + origin.y, z: c.pz + origin.z };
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
      const target = a.braking ? 3.2 : 1.2;
      const cur = v.tailMat.color.r;
      const nv = cur + (target - cur) * damp(12, dt);
      v.tailMat.color.setRGB(nv, nv, nv);
      v.tailGlow.opacity = 0.35 + (nv - 1.2) * 0.25;
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const a of this.agents) if (a.active) n++;
    return n;
  }
}
