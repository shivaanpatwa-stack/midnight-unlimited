/**
 * Game: owns every engine system, the main loop and the session/state
 * machine, and implements the public MidnightEngine contract.
 *
 * Coordinate spaces:
 *  - ABSOLUTE (float64, JS numbers): road, vehicle physics, traffic, particles.
 *  - RENDER (float32 on GPU): absolute minus `origin`. The origin is rebased
 *    whenever the player strays > REBASE metres from it (floating origin), so
 *    precision never degrades no matter how far you drive.
 *
 * Loop: input -> fixed 120 Hz simulation steps -> interpolated render.
 */
import * as THREE from 'three';
import { EventBus, type GameStateId } from '../core/EventBus';
import { Renderer } from '../core/Renderer';
import { GRAPHICS_PRESETS, type GraphicsPreset, type QualityLevel, type UserSettings } from '../core/Settings';
import { Rng, clamp, damp, lerp } from '../core/rng';
import { InputManager, BINDINGS_VERSION, type DriveInput } from '../input/InputManager';
import { Storage, type SaveData } from '../persistence/Storage';
import { CameraRig, type CameraMode } from '../camera/CameraRig';
import { Effects } from '../effects/Effects';
import { AudioEngine } from '../audio/AudioEngine';
import { Scoring } from './Scoring';
import type { MidnightEngine, SessionOptions, Telemetry, DebugInfo } from './EngineAPI';
import { Road, LANES, CHUNK_LENGTH, type RoadPoint } from '../world/Road';
import { BIOMES, makeBlend, type BiomeId } from '../world/Biomes';
import { ChunkManager } from '../world/ChunkManager';
import { createWorldMaterials, type WorldMaterials } from '../world/Materials';
import { Sky } from '../world/Sky';
import { PhysicsWorld, type ContactResult } from '../physics/PhysicsWorld';
import { VehiclePhysics, type PhysicsEvents } from '../physics/VehiclePhysics';
import { TrafficManager } from '../traffic/TrafficManager';
import { VEHICLES, getVehicleDef, type HandlingStats, type VehicleDef } from '../vehicles/VehicleDefs';
import { VehicleVisual } from '../vehicles/VehicleBuilder';
import { computeStats, defaultCustomization, mergeCustomization, type CustomizationConfig } from '../vehicles/Customization';
import { attachModelIfAvailable } from '../vehicles/ModelLoader';

const STEP = 1 / 120;
const MAX_STEPS = 12;
const REBASE = 800;

const ENGINE_CHARACTER: Record<string, number> = { tuner: 1.15, drift: 1.3, supercar: 1.05, muscle: 0.78, traffic: 1 };

export class Game implements MidnightEngine {
  readonly events = new EventBus();
  readonly input: InputManager;
  readonly storage = new Storage();
  readonly scene = new THREE.Scene();
  readonly renderer: Renderer;
  readonly rig: CameraRig;
  readonly origin = new THREE.Vector3();
  readonly audio = new AudioEngine();
  readonly scoring: Scoring;
  private _state: GameStateId = 'boot';

  // world
  private preset: GraphicsPreset;
  private builtPreset: GraphicsPreset | null = null;
  private mats: WorldMaterials;
  private sky: Sky;
  road: Road;
  private chunks!: ChunkManager;
  private physicsWorld: PhysicsWorld;
  traffic!: TrafficManager;
  private effects!: Effects;
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private moon: THREE.DirectionalLight;
  private passLight: THREE.PointLight;

  // player
  player!: VehiclePhysics;
  private visual!: VehicleVisual;
  private visuals = new Map<string, VehicleVisual>();
  private vehicleId: string;
  private prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private renderPos = new THREE.Vector3();
  private renderYaw = 0;
  private driveInput: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  private ghostTimer = 0;
  private stuckTimer = 0;
  private brakeLight = 0;
  private contacts: ContactResult[] = [];
  private autoTargetD = LANES[2];
  autopilot = false;

  // session
  private seed = 1;
  private startS = 0;
  private sessionOpts: SessionOptions = {};
  private acc = 0;
  private lastTime = 0;
  private time = 0;
  private fps = 60;
  private biome: BiomeId = 'highway';
  private inTunnel = false;
  private tunnelBlend = 0;
  private hudVisible = true;
  private frameListeners = new Set<(dt: number) => void>();
  private saveTimer = 0;
  private blend = makeBlend();
  private tmpColor = new THREE.Color();
  private pt: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

  // weather
  private raining = false;
  private forcedRain: boolean | null = null;
  private rainIntensity = 0;
  private wetness = 0;
  private weatherTimer = 60;
  private weatherRng = new Rng(99);

  constructor(container: HTMLElement) {
    const settings = this.storage.data.settings;
    this.preset = GRAPHICS_PRESETS[settings.quality];
    this.renderer = new Renderer(container, settings.quality);
    this.renderer.adaptive = settings.adaptiveResolution;
    this.input = new InputManager(this.storage.data.bindings, this.storage.data.bindingsVersion);
    // Store the upgraded layout so old untouched defaults never come back.
    if (this.storage.data.bindings && this.storage.data.bindingsVersion !== BINDINGS_VERSION) this.saveBindings();
    this.rig = new CameraRig(window.innerWidth / window.innerHeight);
    this.rig.shakeAmount = settings.cameraShake;
    this.scene.add(this.rig.camera);
    this.scoring = new Scoring(this.events);
    this.audio.setVolume(settings.masterVolume);

    // Lighting: dim moon + sky fill, the car headlights and one "passing" light.
    this.scene.environment = this.renderer.buildEnvironment();
    this.scene.environmentIntensity = 0.55;
    this.fog = new THREE.FogExp2(0x0b0f24, 0.0024);
    this.scene.fog = this.fog;
    this.scene.background = null;
    this.hemi = new THREE.HemisphereLight(0x5068b0, 0x0c0a12, 0.55);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0x9aaee0, 0.45);
    this.moon.shadow.camera.left = this.moon.shadow.camera.bottom = -22;
    this.moon.shadow.camera.right = this.moon.shadow.camera.top = 22;
    this.moon.shadow.camera.near = 1;
    this.moon.shadow.camera.far = 160;
    this.moon.shadow.bias = -0.0005;
    this.scene.add(this.moon, this.moon.target);
    this.passLight = new THREE.PointLight(0xffb46b, 0, 22, 1.6);
    this.scene.add(this.passLight);

    this.mats = createWorldMaterials(this.renderer.renderer);
    this.sky = new Sky(this.mats.water);
    this.scene.add(this.sky.group, this.sky.water);
    this.physicsWorld = new PhysicsWorld();
    this.road = new Road(1);
    this.buildWorldSystems();

    this.vehicleId = getVehicleDef(this.storage.data.selectedVehicle).id;
    this.createPlayer(this.vehicleId);

    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    this.onResize();
    (window as unknown as { midnight: Game }).midnight = this;
  }

  // ======================================================== setup helpers

  /** (Re)build systems whose size depends on the graphics preset. */
  private buildWorldSystems(): void {
    if (this.builtPreset === this.preset) return;
    if (this.chunks) this.chunks.dispose();
    if (this.traffic) this.traffic.dispose();
    if (this.effects) {
      this.effects.group.removeFromParent();
      this.rig.camera.clear();
    }
    const p = this.preset;
    this.chunks = new ChunkManager(this.road, this.mats, this.origin, p.chunksAhead, p.propDensity, p.shadows);
    this.scene.add(this.chunks.group);
    this.traffic = new TrafficManager(this.road, this.physicsWorld, p.trafficCount, this.seed);
    this.scene.add(this.traffic.group);
    this.effects = new Effects(p, this.rig.camera);
    this.effects.setViewportHeight(window.innerHeight * this.renderer.pixelRatio);
    this.scene.add(this.effects.group);
    if (this.visual) this.effects.attachCar(this.visual);
    this.moon.castShadow = p.shadows;
    this.moon.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null;
    this.builtPreset = p;
  }

  private physicsEvents: PhysicsEvents = {
    onLand: (airtime, impact) => {
      const playing = this._state === 'playing';
      if (playing) this.scoring.landed(airtime, impact);
      const strength = clamp(impact / 12, 0, 1);
      if (airtime > 0.25) {
        this.rig.addImpulse(strength * 0.9);
        this.effects.landing(this.player.pos.x, this.player.pos.y, this.player.pos.z, strength);
        this.audio.land(impact);
      }
    },
    onTakeoff: () => {
      if (this._state === 'playing') this.events.emit('jump:start', {});
    },
    onWallHit: (impact, x, y, z) => {
      this.effects.sparks(x, y, z, this.player.vel.x, this.player.vel.z, Math.floor(4 + impact * 2));
      if (impact > 3) {
        this.rig.addImpulse(clamp(impact / 20, 0, 0.8));
        this.audio.impact(impact);
        if (this._state === 'playing') {
          this.events.emit('collision', { kind: 'wall', impact });
          this.scoring.crash(impact);
        }
      }
    },
    onDriftStart: () => {},
    onDriftEnd: () => {},
  };

  private getVisual(id: string): VehicleVisual {
    let v = this.visuals.get(id);
    if (!v) {
      const def = getVehicleDef(id);
      v = new VehicleVisual(def.body, this.preset.shadows);
      v.applyCustomization(this.getCustomization(id));
      this.visuals.set(id, v);
      void attachModelIfAvailable(def, v);
    }
    return v;
  }

  private createPlayer(id: string): void {
    const def = getVehicleDef(id);
    const old = this.player;
    if (this.visual) this.scene.remove(this.visual.root);
    this.visual = this.getVisual(def.id);
    this.scene.add(this.visual.root);
    this.effects.attachCar(this.visual);
    const stats = computeStats(def, this.getCustomization(def.id));
    this.player = new VehiclePhysics(
      stats,
      { halfWidth: def.body.width / 2, halfLength: def.body.length / 2, wheelRadius: def.body.wheelRadius },
      this.road,
      this.physicsEvents,
    );
    this.physicsWorld.setPlayerBox(def.body.width / 2, 0.7, def.body.length / 2);
    if (old) {
      // Swap cars in place, keeping speed.
      this.player.placeOnRoad(old.roadS, old.roadD, Math.max(0, old.vF));
    } else this.player.placeOnRoad(30, LANES[2], 0);
    this.prevPos.copy(this.player.pos);
    this.prevYaw = this.player.yaw;
    this.audio.setCharacter(ENGINE_CHARACTER[def.archetype] ?? 1);
    this.rig.snap();
  }

  // ======================================================== MidnightEngine

  get state(): GameStateId {
    return this._state;
  }

  private setState(s: GameStateId): void {
    if (s === this._state) return;
    const prev = this._state;
    this._state = s;
    if (s === 'paused') this.audio.suspend();
    else this.audio.resume();
    this.input.clear();
    this.input.blockBoundKeys = s === 'playing';
    // Drop focus from any menu button so Space/arrows can't "click" it while driving.
    if (s === 'playing' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.events.emit('state:change', { state: s, prev });
  }

  startSession(opts: SessionOptions = {}): void {
    this.sessionOpts = { ...opts };
    this.seed = opts.seed ?? ((Date.now() ^ (Math.random() * 1e9)) >>> 0) % 1e8;
    this.sessionOpts.seed = this.seed;
    if (opts.vehicleId && opts.vehicleId !== this.vehicleId) {
      this.vehicleId = getVehicleDef(opts.vehicleId).id;
      this.storage.data.selectedVehicle = this.vehicleId;
    }
    this.beginWorld();
    this.traffic.densityScale = opts.trafficDensity ?? 1;
    this.forcedRain = opts.rain ?? null;
    this.setState('playing');
    this.events.emit('session:start', { seed: this.seed, vehicleId: this.vehicleId });
  }

  /** Fresh road + car at the start line. Shared by sessions and the menu attract mode. */
  private beginWorld(): void {
    this.buildWorldSystems();
    this.road = new Road(this.seed);
    this.origin.set(0, 0, 0);
    this.chunks.setRoad(this.road);
    this.traffic.setRoad(this.road);
    this.effects.clear();
    this.player = undefined as unknown as VehiclePhysics;
    this.createPlayer(this.vehicleId);
    this.startS = this.player.roadS;
    this.scoring.reset();
    this.savedDistance = 0;
    this.raining = false;
    this.rainIntensity = 0;
    this.wetness = 0;
    this.weatherTimer = 50 + (this.seed % 40);
    this.weatherRng = new Rng(this.seed ^ 0x77);
    this.biome = this.road.zones.biomeAt(this.player.roadS);
    this.rebase(true);
    this.chunks.warm(this.player.roadS);
    this.ghostTimer = 0;
    this.acc = 0;
    this.rig.snap();
    this.events.emit('biome:change', { biome: this.biome, name: BIOMES[this.biome].name });
  }

  restart(): void {
    this.saveStats();
    this.startSession({ ...this.sessionOpts, vehicleId: this.vehicleId });
  }

  pause(): void {
    if (this._state === 'playing') this.setState('paused');
  }

  resume(): void {
    if (this._state === 'paused') this.setState('playing');
  }

  togglePause(): void {
    if (this._state === 'playing') this.pause();
    else if (this._state === 'paused') this.resume();
  }

  toMenu(): void {
    this.saveStats();
    this.seed = ((Date.now() ^ (Math.random() * 1e9)) >>> 0) % 1e8;
    this.beginWorld();
    this.traffic.densityScale = 1;
    this.forcedRain = null;
    this.setState('menu');
  }

  resetVehicle(): void {
    const p = this.player;
    let lane = 0;
    for (let i = 1; i < LANES.length; i++) if (Math.abs(LANES[i] - p.roadD) < Math.abs(LANES[lane] - p.roadD)) lane = i;
    const nitro = p.nitro;
    p.placeOnRoad(p.roadS, LANES[lane], 0);
    p.nitro = nitro;
    this.prevPos.copy(p.pos);
    this.prevYaw = p.yaw;
    this.traffic.clearAround(p.roadS, 35);
    this.ghostTimer = 2;
    this.stuckTimer = 0;
    this.rig.snap();
    if (this._state === 'playing') {
      this.scoring.crash(99);
      this.events.emit('vehicle:reset', {});
    }
  }

  getVehicles(): readonly VehicleDef[] {
    return VEHICLES;
  }

  getVehicleId(): string {
    return this.vehicleId;
  }

  setVehicle(id: string): void {
    const def = getVehicleDef(id);
    if (def.id === this.vehicleId) return;
    this.vehicleId = def.id;
    this.storage.data.selectedVehicle = def.id;
    this.storage.save();
    this.createPlayer(def.id);
    this.events.emit('vehicle:change', { vehicleId: def.id });
  }

  getCustomization(vehicleId = this.vehicleId): CustomizationConfig {
    const def = getVehicleDef(vehicleId);
    const saved = this.storage.data.customization[def.id];
    return saved ? mergeCustomization(defaultCustomization(def), saved) : defaultCustomization(def);
  }

  applyCustomization(patch: Partial<CustomizationConfig>, vehicleId = this.vehicleId): CustomizationConfig {
    const def = getVehicleDef(vehicleId);
    const next = mergeCustomization(this.getCustomization(def.id), patch);
    this.storage.data.customization[def.id] = next;
    this.storage.save();
    const vis = this.visuals.get(def.id);
    if (vis) vis.applyCustomization(next);
    if (def.id === this.vehicleId) this.player.stats = computeStats(def, next);
    this.events.emit('customization:change', { vehicleId: def.id });
    return next;
  }

  getStats(vehicleId = this.vehicleId): HandlingStats {
    const def = getVehicleDef(vehicleId);
    return computeStats(def, this.getCustomization(def.id));
  }

  setCameraMode(mode: CameraMode): void {
    this.rig.setMode(mode);
  }

  setHudVisible(v: boolean): void {
    this.hudVisible = v;
  }

  get isHudVisible(): boolean {
    return this.hudVisible;
  }

  setRain(r: boolean | null): void {
    this.forcedRain = r;
    if (r !== null) this.setRaining(r);
  }

  getSettings(): UserSettings {
    return { ...this.storage.data.settings };
  }

  updateSettings(patch: Partial<UserSettings>): void {
    const s = { ...this.storage.data.settings, ...patch };
    this.storage.data.settings = s;
    this.storage.save();
    if (patch.quality && patch.quality !== this.renderer.quality) this.setQuality(patch.quality);
    this.renderer.adaptive = s.adaptiveResolution;
    this.rig.shakeAmount = s.cameraShake;
    this.audio.setVolume(s.masterVolume);
  }

  setQuality(q: QualityLevel): void {
    this.storage.data.settings.quality = q;
    this.storage.save();
    this.renderer.setQuality(q);
    this.preset = GRAPHICS_PRESETS[q];
    // Pool sizes (chunks, traffic, particles) are rebuilt in place, keeping the car where it is.
    const p = this.player;
    const s = p.roadS, d = p.roadD, v = Math.max(0, p.vF);
    this.buildWorldSystems();
    this.visuals.clear(); // shadow flags depend on preset
    this.player = undefined as unknown as VehiclePhysics;
    this.createPlayer(this.vehicleId);
    this.player.placeOnRoad(s, d, v);
    this.prevPos.copy(this.player.pos);
    this.prevYaw = this.player.yaw;
    this.chunks.setRoad(this.road);
    this.traffic.setRoad(this.road);
    this.rebase(true);
    this.chunks.warm(s);
  }

  getSave(): Readonly<SaveData> {
    return this.storage.data;
  }

  /** Persist remapped controls. */
  saveBindings(): void {
    this.storage.data.bindings = { ...this.input.bindings };
    this.storage.data.bindingsVersion = BINDINGS_VERSION;
    this.storage.save();
  }

  onFrame(cb: (dt: number) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  getTelemetry(): Telemetry {
    const p = this.player;
    const st = this.scoring.state;
    return {
      speedKmh: p.speed * 3.6,
      speedMs: p.speed,
      gear: p.gear,
      rpm: p.rpm,
      nitro: p.nitro / p.stats.nitroCapacity,
      nitroActive: p.nitroActive,
      drifting: st.drifting,
      driftAngle: Math.abs(p.slip) * 57.3,
      driftScore: Math.floor(st.driftPoints),
      driftMultiplier: st.driftMultiplier,
      nearMissCombo: st.nearMissCombo,
      score: st.total,
      distance: st.distance,
      airborne: !p.onGround,
      airtime: p.onGround ? 0 : p.airTime,
      biome: this.biome,
      biomeName: BIOMES[this.biome].name,
      inTunnel: this.inTunnel,
      raining: this.raining,
      cameraMode: this.rig.mode,
      fps: this.fps,
      roadS: p.roadS,
      topSpeedKmh: st.topSpeed * 3.6,
    };
  }

  getDebugInfo(): DebugInfo {
    const info = this.renderer.info;
    return {
      activeChunks: this.chunks.activeCount,
      chunkPool: this.chunks.poolSize,
      traffic: this.traffic.activeCount,
      particles: this.effects.smoke.alive + this.effects.glow.alive,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.renderer.pixelRatio,
      origin: { x: this.origin.x, y: this.origin.y, z: this.origin.z },
    };
  }

  // ======================================================== loop

  start(): void {
    this.lastTime = performance.now();
    this.renderer.renderer.setAnimationLoop(this.frame);
  }

  private frame = (now: number): void => {
    const dtReal = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (dtReal > 0) this.fps = lerp(this.fps, 1 / dtReal, 0.05);
    this.input.poll(dtReal);
    this.handleActions();

    const simulate = this._state === 'playing' || this._state === 'menu';
    if (simulate) {
      this.time += dtReal;
      this.acc += dtReal;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS) {
        this.fixedStep(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) this.acc = 0; // drop time rather than spiral
    }
    const alpha = simulate ? this.acc / STEP : 1;
    this.renderFrame(simulate ? dtReal : 0, dtReal, alpha);
    for (const cb of this.frameListeners) cb(dtReal);
    this.renderer.adapt(dtReal);
    this.input.endFrame();
  };

  private handleActions(): void {
    const inp = this.input;
    if (inp.wasPressed('pause')) {
      if (this._state === 'playing' || this._state === 'paused') this.togglePause();
    }
    if (this._state === 'playing') {
      if (inp.wasPressed('camera')) this.rig.cycle();
      if (inp.wasPressed('reset')) this.resetVehicle();
      if (inp.wasPressed('jump') && this.player.jump()) this.audio.whoosh();
      this.rig.lookBack = inp.isDown('lookBack');
    } else this.rig.lookBack = false;
  }

  /** Simple lane-keeping driver for the menu attract mode and the autopilot test hook. */
  private autoDrive(out: DriveInput): DriveInput {
    const p = this.player;
    // Pick the lane with the most room ahead every so often.
    if (Math.abs(p.roadD - this.autoTargetD) < 0.6) {
      let bestGap = -1;
      let best = this.autoTargetD;
      for (const d of LANES) {
        let gap = 400;
        for (const a of this.traffic.agents) {
          if (!a.active) continue;
          const ds = a.s - p.roadS;
          if (ds > -6 && ds < gap && Math.abs(a.d - d) < 2.4) gap = ds;
        }
        if (this.road.rampAhead(p.roadS, 60, d)) gap = Math.min(gap, 60);
        const bias = d === this.autoTargetD ? 25 : 0;
        if (gap + bias > bestGap) {
          bestGap = gap + bias;
          best = d;
        }
      }
      this.autoTargetD = best;
    }
    const pt = this.road.pointAt(p.roadS + Math.max(6, p.speed * 0.5), this.pt);
    let he = p.yaw - pt.heading;
    he = Math.atan2(Math.sin(he), Math.cos(he));
    out.steer = clamp(-(p.roadD - this.autoTargetD) * 0.14 + he * 2.2 - p.yawRate * 0.15, -1, 1);
    const cruise = this._state === 'menu' ? 33 : 45;
    out.throttle = p.speed < cruise ? 1 : 0.2;
    out.brake = 0;
    out.handbrake = false;
    out.nitro = false;
    return out;
  }

  private fixedStep(dt: number): void {
    const p = this.player;
    const playing = this._state === 'playing';
    const inp = !playing || this.autopilot ? this.autoDrive(this.driveInput) : this.input.getDriveInput(this.driveInput);
    this.prevPos.copy(p.pos);
    this.prevYaw = p.yaw;
    const wasNitro = p.nitroActive;
    p.step(dt, inp);
    if (playing && p.nitroActive !== wasNitro) this.events.emit(p.nitroActive ? 'nitro:start' : 'nitro:end', {});

    const biome = this.road.zones.biomeAt(p.roadS);
    if (biome !== this.biome) {
      this.biome = biome;
      this.events.emit('biome:change', { biome, name: BIOMES[biome].name });
    }

    const nm = this.traffic.step(dt, p, biome);
    if (nm && playing) {
      this.scoring.nearMiss(nm.gap, p.speed * 3.6);
      this.audio.whoosh();
      // Reward: a sliver of nitro for every near miss.
      p.addNitro(0.35);
    }

    // Collisions vs traffic (Rapier, render space).
    this.ghostTimer = Math.max(0, this.ghostTimer - dt);
    this.traffic.syncColliders(this.origin);
    this.physicsWorld.setPlayerPose(p.pos.x - this.origin.x, p.pos.y + 0.75 - this.origin.y, p.pos.z - this.origin.z, p.yaw);
    if (this.ghostTimer <= 0 && this.physicsWorld.queryPlayer(this.contacts) > 0) {
      const hit = this.traffic.resolveContacts(this.contacts, p, this.origin);
      if (hit) {
        const strength = clamp(hit.impact / 20, 0, 1);
        this.effects.sparks(hit.x, hit.y, hit.z, p.vel.x, p.vel.z, Math.floor(8 + hit.impact * 2));
        this.rig.addImpulse(0.3 + strength);
        this.audio.impact(hit.impact);
        if (playing) {
          this.events.emit('collision', { kind: 'traffic', impact: hit.impact });
          this.scoring.crash(hit.impact);
        }
        if (p.drifting && hit.impact > 5) p.drifting = false;
      }
    }

    if (playing) {
      this.scoring.update(dt, p.drifting, p.slip, p.speed, !p.onGround);
      this.scoring.setDistance(p.roadS - this.startS);
      // Small nitro trickle for drifting (rewards style).
      if (p.drifting && p.speed > 15) p.addNitro(dt * 0.12);
    }

    // Auto-recovery: stuck facing the wrong way / stopped against a wall.
    this.road.pointAt(p.roadS, this.pt);
    let he = p.yaw - this.pt.heading;
    he = Math.atan2(Math.sin(he), Math.cos(he));
    const stuck = p.speed < 2.5 && (Math.abs(he) > 1.4 || (this.input.isDown('accelerate') && playing));
    this.stuckTimer = stuck ? this.stuckTimer + dt : 0;
    if (this.stuckTimer > (Math.abs(he) > 1.4 ? 2.5 : 4)) this.resetVehicle();
    if (!playing && Math.abs(he) > 1.2 && p.speed < 6) this.resetVehicle();

    this.road.prune(p.roadS - 2 * CHUNK_LENGTH - 400);
  }

  private setRaining(r: boolean): void {
    if (r === this.raining) return;
    this.raining = r;
    this.events.emit('weather:change', { raining: r });
  }

  private updateWeather(dt: number): void {
    if (this.forcedRain !== null) this.setRaining(this.forcedRain);
    else {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.setRaining(this.raining ? this.weatherRng.chance(0.3) : this.weatherRng.chance(0.4));
        this.weatherTimer = this.weatherRng.range(45, 110);
      }
    }
    const target = this.raining ? 1 : 0;
    this.rainIntensity += (target - this.rainIntensity) * damp(0.35, dt);
    this.wetness += ((this.raining ? 1 : 0.12) - this.wetness) * damp(this.raining ? 0.15 : 0.04, dt);
    this.mats.setWetness(this.wetness);
  }

  /** Floating origin: keep render coordinates near zero. */
  private rebase(force = false): void {
    const p = this.player.pos;
    const dx = p.x - this.origin.x, dz = p.z - this.origin.z, dy = p.y - this.origin.y;
    if (!force && Math.abs(dx) < REBASE && Math.abs(dz) < REBASE && Math.abs(dy) < REBASE / 2) return;
    const nx = Math.round(p.x), ny = Math.round(p.y), nz = Math.round(p.z);
    const sx = nx - this.origin.x, sy = ny - this.origin.y, sz = nz - this.origin.z;
    this.origin.set(nx, ny, nz);
    this.chunks.applyOrigin();
    if (!force) {
      this.effects.shiftOrigin(sx, sy, sz);
      this.rig.shiftOrigin(sx, sy, sz);
    }
  }

  private renderFrame(dt: number, dtReal: number, alpha: number): void {
    const p = this.player;
    const o = this.origin;
    this.rebase();
    this.chunks.update(p.roadS);
    if (dt > 0) this.updateWeather(dt);
    this.mats.setTime(this.time);

    // ---- player transform (interpolated) ----
    this.renderPos.lerpVectors(this.prevPos, p.pos, alpha);
    let dy = p.yaw - this.prevYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.renderYaw = this.prevYaw + dy * alpha;
    const v = this.visual;
    v.root.position.set(this.renderPos.x - o.x, this.renderPos.y - o.y, this.renderPos.z - o.z);
    v.root.rotation.set(0, this.renderYaw, 0);
    v.body.rotation.set(p.pitch, 0, p.roll);
    v.body.position.y = p.suspension;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      w.spin.rotation.x = p.wheelSpin[i];
      if (w.front) w.pivot.rotation.y = -p.steerVisual;
    }
    const braking = (p.brakeInput > 0 && p.vF > 0.5) || (p.handbrake && p.speed > 1) ? 1 : 0;
    this.brakeLight += (braking - this.brakeLight) * damp(18, Math.max(dtReal, 0.001));
    v.setLights(this.brakeLight);
    v.setUnderglowPulse(this.time);
    // Ghost flicker after reset.
    v.root.visible = this.ghostTimer <= 0 || Math.floor(this.ghostTimer * 10) % 2 === 0;
    v.root.updateMatrixWorld(true);
    if (dt > 0) this.effects.updateCar(dt, v, p, o, this.wetness);

    // ---- traffic ----
    this.traffic.render(alpha, o, dtReal);

    // ---- environment / atmosphere ----
    const b = this.road.zones.blendAt(p.roadS, this.blend);
    const ci = Math.floor(p.roadS / CHUNK_LENGTH);
    const info = this.road.chunkInfo(ci);
    this.inTunnel = info.tunnel;
    this.tunnelBlend += ((this.inTunnel ? 1 : 0) - this.tunnelBlend) * damp(3, Math.max(dtReal, 0.001));
    const da = BIOMES[b.dominant], db = BIOMES[b.secondary];
    const fogCol = this.fog.color.set(db.fogColor).lerp(this.tmpColor.set(da.fogColor), b.weight);
    fogCol.lerp(this.tmpColor.set(0x1a1a22), this.rainIntensity * 0.35);
    this.fog.density = b.fogDensity * (1 + this.rainIntensity * 0.6) * (1 - this.tunnelBlend * 0.4);
    this.hemi.intensity = 0.55 * b.ambient * (1 - this.tunnelBlend * 0.6);
    this.sky.setTargets(lerp(db.skyline, da.skyline, b.weight), lerp(db.mountains, da.mountains, b.weight));
    this.renderer.renderer.toneMappingExposure = 1.05 + this.tunnelBlend * 0.1;

    // Moon light + shadow frustum follow the car.
    const cr = v.root.position;
    this.moon.position.set(cr.x - 30, cr.y + 70, cr.z + 40);
    this.moon.target.position.copy(cr);
    this.moon.intensity = 0.45 * (1 - this.rainIntensity * 0.5) * (1 - this.tunnelBlend * 0.8);

    // "Passing light": one point light that pulses as the car passes lamps
    // (tunnel lamps every 14 m, streetlights at the biome's spacing).
    const spacing = this.inTunnel ? 14 : da.streetlightSpacing / Math.max(0.5, this.preset.propDensity) / 2;
    if (spacing > 0) {
      const phase = Math.cos(((p.roadS % spacing) / spacing) * Math.PI * 2) * 0.5 + 0.5;
      const base = this.inTunnel ? 14 : 6;
      this.passLight.intensity = base * (0.35 + 0.65 * phase * phase);
      this.passLight.color.set(this.inTunnel ? 0xffa050 : da.lightColor);
    } else this.passLight.intensity *= 0.9;
    this.passLight.position.set(cr.x, cr.y + (this.inTunnel ? 6 : 8), cr.z);

    // Water plane for coastal sections.
    const water = Math.max(b.waterLeft, b.waterRight);
    this.sky.water.visible = water > 0.05;
    if (this.sky.water.visible) {
      const ty = this.road.sampleField(p.roadS, 'terrainY');
      this.sky.water.position.set(cr.x, ty - 3.2 - o.y, cr.z);
    }

    // ---- camera ----
    const def = getVehicleDef(this.vehicleId);
    this.rig.update(Math.max(dtReal, 0.0001), {
      position: v.root.position,
      yaw: this.renderYaw,
      pitch: p.pitch,
      roll: p.roll,
      speed: p.speed,
      vF: p.vF,
      slip: p.slip,
      drifting: p.drifting,
      nitro: p.nitroActive,
      airborne: !p.onGround && p.airTime > 0.15,
      length: def.body.length,
      hoodH: def.body.hoodH,
      noseH: def.body.noseH,
      roofH: def.body.roofH,
    });
    this.sky.update(this.rig.camera, Math.max(dtReal, 0.0001), this.fog.color, this.rainIntensity);
    this.effects.update(dt, o, this.rig.camera, p.vel, p.speed, p.nitroActive, this.rainIntensity * (1 - this.tunnelBlend), this.time);
    this.renderer.setBloomStrength(0.5 + (p.nitroActive ? 0.15 : 0) + this.tunnelBlend * 0.05);

    // ---- audio ----
    this.audio.update({
      rpm: p.rpm,
      throttle: this._state === 'playing' ? this.driveInput.throttle : 0.3,
      speed: p.speed,
      slip: p.onGround ? clamp((Math.abs(p.slip) - 0.08) * 2.5, 0, 1) * clamp(p.speed / 15, 0, 1) : 0,
      nitro: p.nitroActive,
      airborne: !p.onGround,
    });

    this.renderer.render(this.scene, this.rig.camera);

    this.saveTimer += dtReal;
    if (this.saveTimer > 10 && this._state === 'playing') {
      this.saveTimer = 0;
      this.saveStats();
    }
  }

  private saveStats(): void {
    if (this._state !== 'playing' && this._state !== 'paused') return;
    const st = this.scoring.state;
    const s = this.storage.data.stats;
    s.bestDistance = Math.max(s.bestDistance, st.distance);
    s.bestScore = Math.max(s.bestScore, st.total);
    s.bestDrift = Math.max(s.bestDrift, st.bestDrift);
    s.bestTopSpeedKmh = Math.max(s.bestTopSpeedKmh, st.topSpeed * 3.6);
    s.totalDistance += Math.max(0, st.distance - this.savedDistance);
    this.savedDistance = st.distance;
    this.storage.save();
  }
  private savedDistance = 0;

  // ======================================================== browser events

  private onResize = (): void => {
    this.renderer.resize();
    this.rig.setAspect(window.innerWidth / window.innerHeight);
    this.effects.setViewportHeight(window.innerHeight * this.renderer.pixelRatio);
  };

  private onBlur = (): void => {
    this.input.clear();
    this.pause();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.pause();
    // Avoid a huge dt on return.
    this.lastTime = performance.now();
  };
}
