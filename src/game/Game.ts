import type { MusicAction, MusicStyle } from '../audio/Music';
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
import { PHOTO_ASPECTS } from '../core/PhotoFinish';
import type { StudioLightingId } from './StudioLighting';
import { ASSIST_TUNING, DIFFICULTY_ASSISTS, GRAPHICS_PRESETS, TRAFFIC_DENSITIES, type GraphicsPreset, type QualityLevel, type UserSettings } from '../core/Settings';
import { Rng, clamp, damp, lerp } from '../core/rng';
import { InputManager, BINDINGS_VERSION, type DriveInput } from '../input/InputManager';
import { Storage, type PlayerPreferences, type SaveData } from '../persistence/Storage';
import { CAMERA_NAMES, CameraRig, type CameraMode } from '../camera/CameraRig';
import { Cockpit } from '../vehicles/Cockpit';
import { Effects } from '../effects/Effects';
import { AudioEngine } from '../audio/AudioEngine';
import { Scoring } from './Scoring';
import { GarageStage } from './GarageStage';
import { CHALLENGES, DIVISIONS, DIVISION_EVENTS, DIVISION_NAMES, HISTORY_LIMIT, careerDivision, challengeAvailable, divisionIndex, upgradePrice, vehicleAvailable } from './Career';
import { newRun, RUN_LIMITS, RUN_MODES, type RunDamageSummary, type RunMode, type RunResult } from './Run';
import type { MidnightEngine, SessionOptions, Telemetry, DebugInfo, PhotoSettings, ShowroomView, MinimapPoint, MinimapSnapshot } from './EngineAPI';
import { Road, LANES, CHUNK_LENGTH, type RoadPoint } from '../world/Road';
import { CLIMATE, SessionClock, SKY_LIGHT, supportsSnow, type ActiveWeather, type Weather } from '../world/Atmosphere';
import { BIOMES, makeBlend, type BiomeId } from '../world/Biomes';
import { ChunkManager } from '../world/ChunkManager';
import { createWorldMaterials, type WorldMaterials } from '../world/Materials';
import { Sky } from '../world/Sky';
import { FinishGate } from '../world/FinishGate';
import { Obstacles } from '../world/Obstacles';
import { createMode, fmtTime, sprintField, type ModeContext, type ModeController } from './Modes';
import type { AiDifficulty } from '../core/Settings';
import { PhysicsWorld, type ContactResult } from '../physics/PhysicsWorld';
import { VehiclePhysics, type PhysicsEvents } from '../physics/VehiclePhysics';
import { HANDLING_PRESETS } from '../physics/Handling';
import { RIVAL_SLOTS, TrafficManager, type RoadAgent } from '../traffic/TrafficManager';
import { VEHICLES, getVehicleDef, type HandlingStats, type VehicleDef } from '../vehicles/VehicleDefs';
import { VehicleVisual } from '../vehicles/VehicleBuilder';
import { COSMETICS, computeStats, cosmeticItems, defaultCustomization, mergeCustomization, type CustomizationConfig, type PerformanceUpgrades } from '../vehicles/Customization';
import { attachModelIfAvailable } from '../vehicles/ModelLoader';
import { DamageSmoke } from '../effects/DamageSmoke';
import { KEY_WALL_LEFT, KEY_WALL_RIGHT, VehicleIntegrity, displayIntegrity, resolveDamageConfig, type DamageSnapshot } from './damage';

const STEP = 1 / 120;
const MAX_STEPS = 12;
const REBASE = 800;
const MINIMAP_STEP = 12; // metres along the road between points
const MINIMAP_BEHIND = 6;
const MINIMAP_AHEAD = 30;

/** Test-hook autopilot drives at racing pace in these modes. */
const RACE_MODES = new Set<RunMode>(['sprint', 'circuit', 'elimination', 'rival', 'championship', 'drag']);

/** v1.3: modes where completed clean-driving sections add score (free roam scoring modes). */
const CLEAN_BONUS_MODES = new Set<RunMode>(['endless', 'custom']);
/** v1.3: modes whose target is banked points (a disabled car keeps what it banked). */
const BANKED_TARGET_MODES = new Set<RunMode>(['drift', 'stunt']);

/** Car models kept in memory at once (the driven car is always kept on top of this). */
const MAX_CACHED_VISUALS = 4;

function setMinimapPoint(out: MinimapPoint, frame: RoadPoint, dx: number, dz: number): void {
  out.right = dx * frame.rx + dz * frame.rz;
  out.ahead = dx * frame.fx + dz * frame.fz;
}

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
  /** v1.3: player vehicle integrity (read through getDamage()). */
  private readonly integrity: VehicleIntegrity;
  private readonly damageSmoke = new DamageSmoke();
  /** Integrity removed by collisions in the current fixed step (Survival popups). */
  private stepDamage = 0;
  /** Seconds left in which wall contact is treated as part of a landing (never damage). */
  private landGrace = 0;
  /** True once the car reached 0 % this run (the run ends exactly once). */
  private disabledRun = false;
  private readonly garage: GarageStage;
  private showroomView: ShowroomView = 'home';
  private showroomIntro = false;
  private readonly reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private showroomVehicleId = '';
  private customizationPreviewId: string | null = null;
  private readonly photoCamera = new THREE.PerspectiveCamera(42, 1, 0.1, 2200);
  private get photo(): PhotoSettings { return this.storage.data.preferences.photo; }
  private readonly cameraTarget = new THREE.Vector3();
  /** Driver's-eye interior of the current car (built the first time the cockpit view is used). */
  private cockpit: Cockpit | null = null;
  private cockpitKey = '';
  private cockpitCar: VehicleVisual | null = null;
  private readonly eye = new THREE.Vector3();
  private run = newRun('endless', null);
  private result: RunResult | null = null;
  private bankedDrift = 0;
  private airtime = 0;
  // v1.2 modes
  private ctl: ModeController | null = null;
  private ctx!: ModeContext;
  private obstacles!: Obstacles;
  private sessionDifficulty: AiDifficulty = 'normal';
  private nearMissCount = 0;
  private crashCount = 0;
  private nitroTime = 0;
  private lastImpact = 0;
  private holdThrottle = 0;
  private runCredits = 0;
  private runXp = 0;
  private accountEnabled = true;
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
  private readonly finishGate = new FinishGate();
  private hemi: THREE.HemisphereLight;
  private moon: THREE.DirectionalLight;
  private passLight: THREE.PointLight;
  private carFill: THREE.PointLight;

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
  /** Test hook: lets the autopilot hold nitro / handbrake (dev screenshots only). */
  autoNitro = false;
  autoHandbrake = false;

  // session
  private seed = 1;
  private startS = 0;
  private sessionOpts: SessionOptions = {};
  private acc = 0;
  private lastTime = 0;
  private time = 0;
  private fps = 60;
  private needsRender = true;
  private biome: BiomeId = 'highway';
  private inTunnel = false;
  private tunnelBlend = 0;
  private eyeAdapt = 0;
  private nitroBlur = 0;
  private hudVisible = true;
  private frameListeners = new Set<(dt: number) => void>();
  private saveTimer = 0;
  private blend = makeBlend();
  private tmpColor = new THREE.Color();
  private pt: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };
  private readonly minimapFrame: RoadPoint = { ...this.pt };
  private readonly minimapRacers: RoadAgent[] = [];
  private readonly minimap = {
    road: Array.from({ length: MINIMAP_BEHIND + MINIMAP_AHEAD + 1 }, () => ({ right: 0, ahead: 0 })),
    aheadIndex: MINIMAP_BEHIND,
    playerHeading: 0,
    rivals: Array.from({ length: RIVAL_SLOTS }, () => ({ right: 0, ahead: 0 })),
    rivalCount: 0,
  };

  // weather
  private weather: ActiveWeather = 'clear';
  private weatherChoice: Weather = 'dynamic';
  private readonly clock = new SessionClock();
  private clouds = 0;
  private mist = 0;
  private snowIntensity = 0;
  private lightColor = new THREE.Color();
  private rainIntensity = 0;
  private wetness = 0;
  private weatherTimer = 60;
  private weatherRng = new Rng(99);

  constructor(container: HTMLElement) {
    const settings = this.storage.data.settings;
    this.preset = GRAPHICS_PRESETS[settings.quality];
    this.renderer = new Renderer(container, settings.quality);
    this.renderer.configure(settings);
    this.input = new InputManager(this.storage.data.bindings, this.storage.data.bindingsVersion);
    // Store the upgraded layout so old untouched defaults never come back.
    if (this.storage.data.bindings && this.storage.data.bindingsVersion !== BINDINGS_VERSION) this.saveBindings();
    this.rig = new CameraRig(window.innerWidth / window.innerHeight);
    this.rig.shakeAmount = settings.cameraShake;
    this.scene.add(this.rig.camera);
    this.scoring = new Scoring(this.events);
    this.integrity = new VehicleIntegrity(this.events);
    this.events.on('damage:impact', ({ amount, category, source }) => {
      const k = Math.min(1, amount / 20);
      // Wall and vehicle contacts already add camera impulse through physics.
      if (source === 'obstacle') this.rig.addImpulse(0.12 + k * 0.5);
      this.input.rumble(0.25 + k * 0.75, category === 'major' ? 320 : 180);
    });
    this.events.on('drift:end', ({ score, banked }) => {
      if (!banked || !this.accountEnabled) return;
      this.bankedDrift += score;
      this.storage.data.career.driftPoints += score;
    });
    this.events.on('jump:land', ({ airtime, bonus }) => {
      this.landGrace = 0.6;
      if (!bonus || !this.accountEnabled) return;
      this.airtime += airtime;
      this.storage.data.career.airtime += airtime;
      this.storage.data.career.jumps++;
    });
    this.events.on('nearMiss', () => {
      if (this.accountEnabled) this.storage.data.career.nearMisses++;
      this.nearMissCount++;
    });
    this.applyPresentation(settings);

    // Lighting: dim moon + sky fill, the car headlights and one "passing" light.
    this.scene.environment = this.renderer.buildEnvironment();
    this.scene.environmentIntensity = 0.75;
    this.garage = new GarageStage(this.renderer.buildStudioEnvironment());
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
    // Soft cool fill from behind/above the car so paint and shape read at night
    // (stands in for ambient city light; dimmed in tunnels which have their own lamps).
    this.carFill = new THREE.PointLight(0xa8b8ff, 0, 14, 1.4);
    this.scene.add(this.carFill);

    this.mats = createWorldMaterials(this.renderer.renderer);
    this.sky = new Sky(this.mats.water);
    this.scene.add(this.sky.group, this.sky.water, this.finishGate.group);
    this.physicsWorld = new PhysicsWorld();
    this.road = new Road(1);
    this.obstacles = new Obstacles(this.road);
    this.scene.add(this.obstacles.group);
    this.ctx = this.createModeContext();
    this.buildWorldSystems();

    this.vehicleId = getVehicleDef(this.storage.data.selectedVehicle).id;
    this.createPlayer(this.vehicleId);

    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', () => this.saveStats());
    const unlock = (event: Event) => {
      if (!event.isTrusted || (event.target instanceof Element && event.target.closest('[data-act="music:toggle"]'))) return;
      this.audio.unlock();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    this.onResize();
    (window as unknown as { midnight: Game }).midnight = this;
  }

  // ======================================================== setup helpers

  /** The narrow interface v1.2 mode controllers use (getters: no per-step allocation). */
  private createModeContext(): ModeContext {
    const g = this;
    return {
      get player() { return g.player; },
      get road() { return g.road; },
      get traffic() { return g.traffic; },
      get obstacles() { return g.obstacles; },
      get run() { return g.run; },
      get startS() { return g.startS; },
      get difficulty() { return g.sessionDifficulty; },
      get career() { return g.storage.data.career; },
      get vehicleId() { return g.vehicleId; },
      get seed() { return g.seed; },
      get bankedDrift() { return g.bankedDrift; },
      get airtime() { return g.airtime; },
      get nearMisses() { return g.nearMissCount; },
      get crashes() { return g.crashCount; },
      get nitroUsed() { return g.nitroTime; },
      get topSpeed() { return g.scoring.state.topSpeed; },
      get impact() { return g.lastImpact; },
      get hold() { return g.holdThrottle; },
      set hold(v: number) { g.holdThrottle = v; },
      get integrity() { return g.integrity.integrity; },
      get disabled() { return g.integrity.disabled; },
      get stepDamage() { return g.stepDamage; },
      damage: (amount: number) => { g.stepDamage += g.integrity.damage(amount); },
      repair: (amount: number) => g.integrity.repair(amount),
      end: (success: boolean) => g.endRun(success, true),
      popup: (text: string, value: string, kind: 'good' | 'bad' | 'info') => g.events.emit('mode:popup', { text, value, kind }),
      sound: (kind: 'good' | 'bad' | 'tick') => g.audio.blip(kind === 'tick' ? 660 : kind === 'good' ? 1180 : 240),
    };
  }

  /** (Re)build systems whose size depends on the graphics preset. */
  private buildWorldSystems(): void {
    if (this.builtPreset === this.preset) return;
    if (this.chunks) this.chunks.dispose();
    if (this.traffic) this.traffic.dispose();
    this.effects?.dispose();
    const p = this.preset;
    this.chunks = new ChunkManager(this.road, this.mats, this.origin, p.chunksAhead, p.propDensity, true);
    this.scene.add(this.chunks.group);
    this.traffic = new TrafficManager(this.road, this.physicsWorld, p.trafficCount, this.seed);
    this.scene.add(this.traffic.group);
    this.effects = new Effects(p, this.rig.camera);
    this.effects.setViewportHeight(window.innerHeight * this.renderer.pixelRatio);
    this.scene.add(this.effects.group);
    if (this.visual) this.effects.attachCar(this.visual);
    this.moon.castShadow = true;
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
        this.rig.addImpulse(strength * 0.35);
        this.rig.addLanding(strength);
        this.effects.landing(this.player.pos.x, this.player.pos.y, this.player.pos.z, strength);
        this.audio.land(impact);
      }
    },
    onTakeoff: () => {
      if (this._state === 'playing') this.events.emit('jump:start', {});
    },
    onWallHit: (impact, x, y, z, side) => {
      this.effects.sparks(x, y, z, this.player.vel.x, this.player.vel.z, Math.floor(4 + impact * 2));
      if (impact > 3) {
        this.rig.addImpulse(clamp(impact / 20, 0, 0.8));
        this.audio.impact(impact);
        if (this._state === 'playing') {
          this.events.emit('collision', { kind: 'wall', impact });
          this.scoring.crash(impact);
        }
      }
      // v1.3 damage: one deduplicated hit per side; harmless scrapes and the reset ghost never count.
      // Jumps and landings are never punished: no damage in the air or just after touchdown.
      if (this._state === 'playing' && this.run.countdown <= 0 && this.ghostTimer <= 0 && this.player.onGround && this.landGrace <= 0) {
        const dealt = this.integrity.hit('wall', impact, side < 0 ? KEY_WALL_LEFT : KEY_WALL_RIGHT, side < 0 ? -1 : 1);
        if (dealt > 0) { this.stepDamage += dealt; this.crashCount++; }
      }
    },
    onDriftStart: () => {},
    onDriftEnd: () => {},
    onShift: (gear, up, quality) => {
      if (this._state !== 'playing') return;
      this.audio.shift(up, quality);
      this.events.emit('gear:shift', { gear, up, quality });
    },
  };

  /** Push driving settings (sensitivity, assists, difficulty) into the player car and input. */
  private applyDriving(settings: UserSettings): void {
    this.input.steerSensitivity = settings.steeringSensitivity;
    const p = this.player;
    if (!p) return;
    p.handlingPreset = HANDLING_PRESETS[settings.handling] ?? HANDLING_PRESETS.balanced;
    p.sensitivity = settings.steeringSensitivity;
    const override = this.sessionOpts.drivingDifficulty;
    p.assists = { ...(override ? DIFFICULTY_ASSISTS[override] : settings.assists) };
    p.tuning = ASSIST_TUNING[override ?? settings.difficulty] ?? ASSIST_TUNING.arcade;
  }

  /**
   * Player-grade car models, built on demand. Only the few most recently used are kept
   * (plus the car being driven) so browsing all 24 cars never holds them all in memory.
   */
  private getVisual(id: string): VehicleVisual {
    let v = this.visuals.get(id);
    if (v) {
      this.visuals.delete(id); // move to the most-recent end
      this.visuals.set(id, v);
      return v;
    }
    const def = getVehicleDef(id);
    v = new VehicleVisual(def.body, true);
    v.applyCustomization(this.getCustomization(id));
    this.visuals.set(id, v);
    void attachModelIfAvailable(def, v);
    for (const [key, old] of this.visuals) {
      if (this.visuals.size <= MAX_CACHED_VISUALS) break;
      if (old === this.visual || key === id) continue;
      this.visuals.delete(key);
      old.dispose();
    }
    return v;
  }

  private createPlayer(id: string): void {
    const def = getVehicleDef(id);
    const old = this.player;
    this.hideCockpit();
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
    this.applyDriving(this.storage.data.settings);
    this.physicsWorld.setPlayerBox(def.body.width / 2, 0.7, def.body.length / 2);
    if (old) {
      // Swap cars in place, keeping speed.
      this.player.placeOnRoad(old.roadS, old.roadD, Math.max(0, old.vF));
    } else this.player.placeOnRoad(30, LANES[2], 0);
    this.prevPos.copy(this.player.pos);
    this.prevYaw = this.player.yaw;
    this.audio.setProfile(def.sound, def.stats.gears, def.stats.topSpeed);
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
    this.needsRender = true;
    this.syncSoundScene();
    this.input.cancelCapture();
    this.input.clear();
    this.input.blockBoundKeys = s === 'playing';
    // Drop focus from any menu button so Space/arrows can't "click" it while driving.
    if (s === 'playing' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.events.emit('state:change', { state: s, prev });
  }

  private runTrack(): MusicStyle {
    if (this.run.mode === 'time' || this.run.mode === 'elimination' || this.run.mode === 'survival') return 'pursuit';
    return ['endless', 'custom', 'zen'].includes(this.run.mode) ? 'cruise' : 'drive';
  }

  private syncSoundScene(): void {
    if (this._state === 'playing') this.audio.setScene('drive', this.runTrack());
    else if (this._state === 'paused' || this._state === 'photo') this.audio.setScene('quiet', this.runTrack());
    else if (this._state === 'menu' && (this.showroomIntro || !['home', 'hidden'].includes(this.showroomView))) this.audio.setScene('garage', 'garage');
    else this.audio.setScene('menu', 'menu');
  }

  getMusic() { return this.audio.getMusic(); }
  musicAction(action: MusicAction): void { this.audio.musicAction(action); }
  playMenuSound(): void { this.audio.uiTick(); }

  startSession(opts: SessionOptions = {}): void {
    this.clearCustomizationPreview();
    this.saveStats();
    const mode = opts.mode && Object.hasOwn(RUN_MODES, opts.mode)
      ? opts.mode : 'endless';
    const seriesChallenge = mode === 'championship' ? this.storage.data.career.championship?.challengeId : undefined;
    const challenge = CHALLENGES.find((entry) => entry.id === (opts.challengeId ?? seriesChallenge) && entry.mode === mode && challengeAvailable(this.storage.data.career, entry));
    this.run = newRun(mode, challenge?.id ?? null);
    this.result = null;
    this.accountEnabled = mode !== 'zen';
    this.bankedDrift = this.airtime = this.runCredits = this.runXp = 0;
    this.nearMissCount = this.crashCount = this.nitroTime = this.lastImpact = this.holdThrottle = 0;
    this.saveTimer = 0;
    if (opts.vehicleId && this.storage.data.career.owned.includes(opts.vehicleId)) {
      this.vehicleId = opts.vehicleId;
      this.storage.data.selectedVehicle = opts.vehicleId;
    }
    // v1.2 modes are controllers that choose their own road, rivals and rules.
    this.sessionDifficulty = opts.difficulty ?? this.storage.data.settings.aiDifficulty;
    const arcadeSeed = mode === 'arcade' && opts.arcade === 'shuffle' ? opts.arcadeSeed ?? (Date.now() >>> 0) : undefined;
    this.ctl = createMode(mode, { arcadeSeed, difficulty: this.sessionDifficulty, track: opts.track, seriesDivision: challenge?.id === 'crown-run' ? 'legend' : opts.seriesDivision, rivalId: opts.rivalId, arcade: opts.arcade }, this.storage.data.career, this.vehicleId);
    const route = this.ctl?.route() ?? null;
    const fixedSeeds = { drift: 1491, time: 220, sprint: 319, stunt: 770 };
    this.seed = route?.seed ?? opts.seed ?? fixedSeeds[mode as keyof typeof fixedSeeds] ?? (Date.now() >>> 0);
    this.sessionOpts = { ...opts, mode, arcadeSeed, seed: this.seed, challengeId: challenge?.id };
    // v1.3: every event starts with a repaired car under this session's damage rules.
    this.integrity.configure(resolveDamageConfig(opts.drivingDifficulty ?? this.storage.data.settings.difficulty, mode, opts.damage, this.sessionDifficulty));
    this.integrity.reset();
    this.integrity.setGrace(1.5);
    this.disabledRun = false;
    this.stepDamage = 0;
    this.landGrace = 0;
    this.damageSmoke.reset();
    if (route) {
      this.run.countdown = route.countdown;
      this.run.remaining = route.limit;
      this.run.goal = 0;
    }
    const routes: Partial<Record<RunMode, BiomeId>> = { drift: 'mountain', time: 'city', sprint: 'expressway', stunt: 'industrial', zen: 'coastal' };
    const biome = route?.biome ?? routes[mode] ?? opts.biome;
    const layout = route?.layout ?? (biome === 'motorsport' ? 'circuit' : mode === 'stunt' ? 'stunt' : mode === 'sprint' || mode === 'time' || mode === 'zen' ? 'closed' : 'open');
    this.beginWorld(biome, layout);
    this.obstacles.setRoad(this.road);
    this.applyTrafficDensity();
    if (mode === 'sprint') this.traffic.startRace({ start: this.startS, distance: this.run.goal, rivals: sprintField(this.sessionDifficulty, this.vehicleId), seed: this.seed, match: this.player.stats });
    if (this.ctl) this.ctl.setup(this.ctx);
    const rain = opts.rain ?? (route ? route.rain : mode === 'time' || mode === 'sprint' ? false : null);
    this.weatherChoice = opts.weather ?? (rain == null ? 'dynamic' : rain ? 'heavy-rain' : 'clear');
    if (this.weatherChoice === 'snow' && !supportsSnow(biome)) this.weatherChoice = 'overcast';
    this.clock.start(opts.timeOfDay ?? 'midnight', opts.cycleTime ?? false);
    this.setWeather(this.weatherChoice === 'dynamic' ? (biome === 'snow' ? 'snow' : 'clear') : this.weatherChoice);
    const climate = CLIMATE[this.weather];
    this.rainIntensity = climate.rain;
    this.snowIntensity = climate.snow;
    this.clouds = climate.clouds;
    this.mist = climate.mist;
    this.wetness = climate.wet;
    this.input.clear();
    this.setState('playing');
    this.syncSoundScene();
    if (this.run.countdown) this.audio.blip(440);
    this.events.emit('session:start', { seed: this.seed, vehicleId: this.vehicleId });
  }

  /** Load a fresh road and place the car at the start line. */
  private beginWorld(biome?: BiomeId, layout?: string): void {
    this.buildWorldSystems();
    this.road = new Road(this.seed, biome ?? null, layout);
    this.origin.set(0, 0, 0);
    this.chunks.setRoad(this.road);
    this.traffic.setRoad(this.road);
    this.effects.clear();
    this.player = undefined as unknown as VehiclePhysics;
    this.createPlayer(this.vehicleId);
    this.startS = this.player.roadS;
    this.scoring.reset();
    this.savedDistance = 0;
    this.weather = 'clear';
    this.rainIntensity = 0;
    this.wetness = 0;
    this.tunnelBlend = 0;
    this.stuckTimer = 0;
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
    this.effects.hideCarEffects();
    this.showVehicle(this.vehicleId);
    this.setState('menu');
  }

  resetChampionship(): void {
    this.storage.data.career.championship = null;
    this.storage.save();
    this.events.emit('career:change', {});
  }

  getRun() {
    if (this.ctl && this._state !== 'menu') this.run.objective = this.ctl.objective(this.ctx);
    return this.run;
  }
  getResult() { return this.result; }

  finishRun(): void {
    if (this._state !== 'playing' && this._state !== 'paused') return;
    this.endRun(false, !this.ctl && this.run.remaining === null);
  }

  private endRun(success: boolean, completed: boolean): void {
    if (this.result) return;
    if (this.accountEnabled) this.scoring.flush();
    if (this.run.mode === 'drift') this.run.progress = this.bankedDrift;
    const career = this.storage.data.career;
    const previousDivision = careerDivision(career);
    this.saveStats();
    if (this.accountEnabled && completed && this.run.elapsed > 1) career.runs++;
    if (success && this.run.mode === 'sprint') career.wins++;
    let extra: Partial<RunResult> = completed ? {} : { title: 'Run ended' };
    if (this.ctl && completed) {
      const f = this.ctl.finish(this.ctx, success);
      let recordText: string | undefined;
      if (f.record && f.record.value > 0 && this.accountEnabled) {
        const prev = career.records[f.record.key];
        const better = prev === undefined || (f.record.lower ? f.record.value < prev : f.record.value > prev);
        if (better) career.records[f.record.key] = f.record.value;
        recordText = better ? `New personal record · ${f.record.text}` : 'Personal record stands';
      }
      if (this.accountEnabled) {
        const modifier = { easy: 0.93, normal: 1, hard: 1.15, expert: 1.28 }[this.sessionDifficulty];
        const lengthBonus = 1 + Math.min(0.45, this.run.elapsed / 440);
        this.grant(Math.round(f.credits * modifier * lengthBonus), Math.round(f.xp * modifier * lengthBonus));
        if (f.win && ['circuit', 'elimination', 'drag', 'rival', 'championship'].includes(this.run.mode)) career.wins++;
      }
      success = !!f.win || success;
      extra = { title: f.title, details: f.details, table: f.table, record: recordText, nextRound: f.nextRound };
    } else if (!this.ctl && this.accountEnabled && completed) {
      const faster = this.run.mode === 'time' || this.run.mode === 'sprint';
      const record = faster ? this.run.elapsed : this.run.goal ? this.run.progress : this.scoring.state.distance;
      const last = career.records[this.run.mode];
      if (record > 0 && (!faster || success) && (!last || (faster ? record < last : record > last))) {
        career.records[this.run.mode] = record;
        extra.record = 'New personal record';
      }
      if (success) this.grant(this.run.mode === 'sprint' ? 1050 : 700, 300);
    }
    if (this.disabledRun && !this.ctl) {
      // v1.1 modes: a dedicated "vehicle disabled" result (DNF in the timed races).
      const mode = this.run.mode;
      const st = this.scoring.state;
      const race = mode === 'sprint' || mode === 'time';
      if (mode === 'sprint') this.run.place = this.traffic.racers().length + 1;
      // Short values: the title already says the car was disabled.
      const rows: [string, string][] = race ? [['Result', 'DNF'], ['Distance', `${(st.distance / 1000).toFixed(2)} km`]] : [['Distance', `${(st.distance / 1000).toFixed(2)} km`]];
      if (mode === 'sprint') rows.push(['Position', `${this.run.place} / ${this.run.place}`]);
      if (mode === 'drift') rows.push(['Banked drift', `${Math.round(this.bankedDrift).toLocaleString('en-US')} pts`]);
      else if (mode === 'stunt') rows.push(['Airtime', `${this.airtime.toFixed(2)} s`]);
      else if (race) rows.push(['Time', fmtTime(this.run.elapsed)]);
      else rows.push(['Score', st.total.toLocaleString('en-US')]);
      rows.push(['Top speed', `${Math.round(st.topSpeed * 3.6)} km/h`]);
      extra = { ...extra, title: race ? 'DNF · Vehicle disabled' : success ? 'Target met · vehicle disabled' : 'Vehicle disabled', details: rows };
    }
    // v1.3: integrity summary, clean-driving record and the flawless bonus.
    const dmg = this.integrity.state;
    let flawlessBonus = 0;
    if (this.accountEnabled && completed && !this.disabledRun && dmg.enabled && dmg.collisions === 0 && this.run.elapsed >= 30 && this.runCredits > 0) {
      // Proportional to what the run earned, so it can't be farmed with short clean runs.
      flawlessBonus = Math.min(1500, Math.round(this.runCredits * 0.12));
      this.grant(flawlessBonus, Math.round(flawlessBonus / 4));
    }
    let cleanRecord = false;
    if (this.accountEnabled && this.run.elapsed > 1 && dmg.enabled) {
      const stats = this.storage.data.stats;
      if (dmg.clean.best > stats.bestCleanStreak) {
        cleanRecord = dmg.clean.best >= 1000;
        stats.bestCleanStreak = dmg.clean.best;
      }
      if (this.disabledRun) stats.vehiclesDisabled++;
    }
    const damage: RunDamageSummary = {
      enabled: dmg.enabled, final: displayIntegrity(dmg.integrity), lowest: displayIntegrity(dmg.minIntegrity), collisions: dmg.collisions,
      damageTaken: Math.round(dmg.damageTaken), recovered: Math.round(dmg.recovered), bestClean: dmg.clean.best, cleanRecord, flawlessBonus,
    };
    if (success && this.accountEnabled && (this.run.mode !== 'championship' || !extra.nextRound)) {
      const challenge = CHALLENGES.find((entry) => entry.id === this.run.challengeId);
      if (challenge && !career.challenges.includes(challenge.id)) {
        career.challenges.push(challenge.id);
        this.grant(challenge.reward, 160);
      }
    }
    const score = this.scoring.state;
    if (this.accountEnabled && this.run.elapsed > 1) {
      if (completed) this.mastery().finishes++;
      career.history.unshift({
        mode: this.run.mode, vehicle: this.vehicleId, elapsed: this.run.elapsed, score: score.total,
        credits: this.runCredits, success, completed, disabled: this.disabledRun || undefined,
      });
      career.history.length = Math.min(career.history.length, HISTORY_LIMIT);
    }
    if (this.accountEnabled && this.run.elapsed > 1) {
      const division = careerDivision(career);
      for (const reached of DIVISIONS.slice(1, divisionIndex(division) + 1)) {
        if (career.promotionRewards.includes(reached)) continue;
        career.promotionRewards.push(reached);
        this.grant(DIVISION_EVENTS[reached].credit, 0);
        extra.promotion = DIVISION_NAMES[reached];
      }
      if (division !== previousDivision) extra.promotion = DIVISION_NAMES[division];
    }
    this.result = {
      ...this.run, completed, success: success || (!this.disabledRun && this.run.remaining === null && completed && !this.ctl),
      distance: score.distance, score: score.total, topSpeedKmh: score.topSpeed * 3.6,
      credits: this.runCredits, xp: this.runXp, ...extra, disabled: this.disabledRun, damage,
    };
    this.storage.save();
    this.setState('results');
    this.audio.finishCue(this.result.success);
    this.events.emit('session:finish', this.result);
  }

  private grant(credits: number, xp: number): void {
    const career = this.storage.data.career;
    career.credits += credits;
    career.earned += credits;
    career.xp += xp;
    this.runCredits += credits;
    this.runXp += xp;
  }

  previewVehicle(id: string): void {
    if (this._state !== 'menu' || !VEHICLES.some((car) => car.id === id)) return;
    this.showVehicle(id);
  }

  private showVehicle(id: string): void {
    if (this.showroomVehicleId !== id) this.clearCustomizationPreview();
    this.showroomVehicleId = id;
    this.hideCockpit();
    const visual = this.getVisual(id);
    visual.setIntegrityAppearance();
    this.garage.show(visual, getVehicleDef(id).body);
  }

  setShowroomView(view: ShowroomView): void {
    this.showroomView = view;
    if (view !== 'hidden') this.garage.setView(view);
    if (this._state === 'menu') this.syncSoundScene();
  }

  setShowroomLighting(id: StudioLightingId): void {
    this.garage.setLighting(id);
  }

  setShowroomIntro(active: boolean): void {
    this.showroomIntro = active;
    this.garage.setIntro(active);
    if (this._state === 'menu') this.syncSoundScene();
  }

  getShowroomHotspot(): ReturnType<GarageStage['getHotspot']> {
    return this.garage.getHotspot();
  }

  previewCustomization(config: CustomizationConfig): void {
    if (this._state !== 'menu' || !this.storage.data.career.owned.includes(this.showroomVehicleId)) return;
    this.customizationPreviewId = this.showroomVehicleId;
    this.getVisual(this.showroomVehicleId).applyCustomization(config);
  }

  clearCustomizationPreview(): void {
    const id = this.customizationPreviewId;
    if (!id) return;
    this.customizationPreviewId = null;
    this.visuals.get(id)?.applyCustomization(this.getCustomization(id));
  }

  orbitShowroom(yaw: number, pitch: number, zoom = 0): void {
    this.garage.orbit(yaw, pitch, zoom);
  }

  resetShowroomView(): void {
    this.garage.resetView();
  }

  buyVehicle(id: string): boolean {
    const car = VEHICLES.find((entry) => entry.id === id);
    const career = this.storage.data.career;
    if (!car || career.owned.includes(id) || career.credits < car.price || !vehicleAvailable(career, car)) return false;
    career.credits -= car.price;
    career.owned.push(id);
    this.storage.save();
    this.events.emit('career:change', {});
    return true;
  }

  buyUpgrade(part: keyof PerformanceUpgrades): boolean {
    const custom = this.getCustomization();
    const current = custom.performance[part];
    const price = upgradePrice(current);
    const career = this.storage.data.career;
    if (!price || career.credits < price) return false;
    career.credits -= price;
    this.storeCustomization({ performance: { ...custom.performance, [part]: current + 1 } }, this.vehicleId);
    this.events.emit('career:change', {});
    return true;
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
    // A reset never repairs the car, and it is not clean driving.
    this.integrity.setGrace(2);
    this.integrity.interruptRecovery();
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
    if (def.id === this.vehicleId || !this.storage.data.career.owned.includes(id)) return;
    this.vehicleId = def.id;
    this.storage.data.selectedVehicle = def.id;
    this.storage.save();
    this.createPlayer(def.id);
    if (this._state === 'menu') this.showVehicle(id);
    this.events.emit('vehicle:change', { vehicleId: def.id });
  }

  getCustomization(vehicleId = this.vehicleId): CustomizationConfig {
    const def = getVehicleDef(vehicleId);
    const saved = this.storage.data.customization[def.id];
    return saved ? mergeCustomization(defaultCustomization(def), saved) : defaultCustomization(def);
  }

  applyCustomization(patch: Partial<CustomizationConfig>, vehicleId = this.vehicleId): CustomizationConfig {
    const def = getVehicleDef(vehicleId);
    if (!this.storage.data.career.owned.includes(vehicleId)) return this.getCustomization(def.id);
    const current = this.getCustomization(def.id);
    const next = mergeCustomization(current, { ...patch, performance: current.performance });
    const quote = this.getAppearanceQuote(next, def.id);
    return quote.price || quote.locked ? current : this.storeCustomization(next, def.id);
  }

  getAppearanceQuote(look: CustomizationConfig, vehicleId = this.vehicleId): { price: number; locked: boolean } {
    const career = this.storage.data.career;
    const owned = career.cosmetics[vehicleId] ?? [];
    const division = divisionIndex(careerDivision(career));
    let price = 0;
    let locked = false;
    for (const id of cosmeticItems(look)) {
      if (owned.includes(id)) continue;
      const item = COSMETICS[id];
      price += item.price;
      locked ||= !!item.division && divisionIndex(item.division) > division;
    }
    return { price, locked };
  }

  equipAppearance(look: CustomizationConfig): boolean {
    const career = this.storage.data.career;
    if (this._state !== 'menu' || !career.owned.includes(this.vehicleId)) return false;
    const current = this.getCustomization();
    const next = mergeCustomization(current, { ...look, performance: current.performance });
    const quote = this.getAppearanceQuote(next);
    if (quote.locked || quote.price > career.credits) return false;
    career.credits -= quote.price;
    career.cosmetics[this.vehicleId] = [...new Set([...(career.cosmetics[this.vehicleId] ?? []), ...cosmeticItems(next)])];
    this.storeCustomization(next, this.vehicleId);
    this.events.emit('career:change', {});
    return true;
  }

  private storeCustomization(patch: Partial<CustomizationConfig>, vehicleId: string): CustomizationConfig {
    const def = getVehicleDef(vehicleId);
    const next = mergeCustomization(this.getCustomization(def.id), patch);
    this.storage.data.customization[def.id] = next;
    this.storage.save();
    const vis = this.visuals.get(def.id);
    if (vis) vis.applyCustomization(next);
    if (def.id === this.vehicleId) {
      this.player.stats = computeStats(def, next);
      this.player.nitro = Math.min(this.player.nitro, this.player.stats.nitroCapacity);
    }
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
    this.weatherChoice = r === null ? 'dynamic' : r ? 'heavy-rain' : 'clear';
    if (this.weatherChoice !== 'dynamic') this.setWeather(this.weatherChoice);
  }

  getSettings(): UserSettings {
    return { ...this.storage.data.settings };
  }

  updateSettings(patch: Partial<UserSettings>): void {
    this.storage.data.settings = { ...this.storage.data.settings, ...patch };
    this.storage.save();
    this.applyPresentation(this.storage.data.settings);
    if (patch.trafficDensity !== undefined) this.applyTrafficDensity();
  }

  private applyTrafficDensity(): void {
    if (this.road?.isLoop && this.biome === 'motorsport') {
      this.traffic.setDensityScale(0);
      return;
    }
    if (this.ctl) {
      // Modes with live traffic scale it by the player's density setting (Off stays off).
      const preference = TRAFFIC_DENSITIES[this.storage.data.settings.trafficDensity]?.scale ?? TRAFFIC_DENSITIES.medium.scale;
      const route = this.ctl.route();
      this.traffic.setDensityScale(route.traffic * preference);
      return;
    }
    if (this.run.mode !== 'endless' && this.run.mode !== 'custom') {
      this.traffic.setDensityScale(0);
      return;
    }
    const preference = TRAFFIC_DENSITIES[this.storage.data.settings.trafficDensity]?.scale ?? TRAFFIC_DENSITIES.medium.scale;
    const override = this.sessionOpts.trafficDensity;
    this.traffic.setDensityScale(override !== undefined && Number.isFinite(override) ? clamp(override, 0, 2) : preference);
  }

  private applyPresentation(settings: UserSettings): void {
    this.preset = GRAPHICS_PRESETS[settings.quality];
    this.needsRender = true;
    this.renderer.configure(settings);
    if (this.effects) this.effects.setViewportHeight(window.innerHeight * this.renderer.pixelRatio);
    this.rig.shakeAmount = settings.reducedMotion ? 0 : settings.cameraShake;
    this.rig.reducedMotion = settings.reducedMotion;
    this.rig.distanceScale = settings.cameraDistance;
    this.rig.speedEffects = settings.speedEffects;
    this.applyDriving(settings);
    this.audio.setVolume(settings.masterVolume);
    this.audio.setMix(settings.engineVolume, settings.effectsVolume);
    this.audio.setAmbience(settings.ambienceVolume, settings.musicVolume);
    document.documentElement.classList.toggle('reduce-motion', settings.reducedMotion);
  }

  setQuality(q: QualityLevel): void {
    this.updateSettings({ quality: q, shadows: GRAPHICS_PRESETS[q].shadows, bloom: GRAPHICS_PRESETS[q].bloom });
  }

  getSave(): Readonly<SaveData> {
    return this.storage.data;
  }

  exportSave(): string { return this.storage.export(); }

  importSave(raw: string): void {
    if (this._state !== 'menu') throw new Error('Return to the garage before importing a save.');
    this.clearCustomizationPreview();
    this.storage.import(raw);
    this.input.loadBindings(this.storage.data.bindings, this.storage.data.bindingsVersion);
    this.applyPresentation(this.storage.data.settings);
    for (const [id, visual] of this.visuals) visual.applyCustomization(this.getCustomization(id));
    this.vehicleId = this.storage.data.selectedVehicle;
    this.createPlayer(this.vehicleId);
    this.showVehicle(this.vehicleId);
    this.events.emit('career:change', {});
  }

  openPhoto(): void {
    if (this._state !== 'paused') return;
    this.setState('photo');
  }

  closePhoto(): void {
    if (this._state === 'photo') this.setState('paused');
  }

  getPhoto(): Readonly<PhotoSettings> {
    return this.photo;
  }

  updatePhoto(patch: Partial<PhotoSettings>, persist = true): void {
    Object.assign(this.photo, patch);
    if (persist) this.storage.save();
    this.needsRender = true;
  }

  updatePreferences(patch: Partial<PlayerPreferences>): void {
    Object.assign(this.storage.data.preferences, patch);
    this.storage.save();
  }

  capturePhoto(): Promise<Blob> {
    if (this._state !== 'photo') return Promise.reject(new Error('Open Photo Mode first.'));
    this.renderFrame(0, 0, 1);
    return this.renderer.capture(PHOTO_ASPECTS[this.photo.aspect]);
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
      raining: CLIMATE[this.weather].rain > 0,
      weather: this.weather,
      timeOfDay: this.clock.label,
      cameraMode: this.rig.mode,
      fps: this.fps,
      roadS: p.roadS,
      topSpeedKmh: st.topSpeed * 3.6,
      manualGearbox: !p.assists.autoTransmission,
      shiftLight: p.shiftLight,
    };
  }

  getDamage(): Readonly<DamageSnapshot> {
    return this.integrity.state;
  }

  getMinimap(): MinimapSnapshot {
    const { roadS, yaw, pos: { x, z } } = this.player;
    const frame = this.road.pointAt(roadS, this.minimapFrame);
    const map = this.minimap;
    map.playerHeading = frame.heading - yaw;
    for (let i = 0; i < map.road.length; i++) {
      const point = this.road.pointAt(roadS + (i - map.aheadIndex) * MINIMAP_STEP, this.pt);
      setMinimapPoint(map.road[i], frame, point.x - x, point.z - z);
    }
    const racers = this.traffic.racers(this.minimapRacers);
    map.rivalCount = racers.length;
    for (let i = 0; i < racers.length; i++) {
      setMinimapPoint(map.rivals[i], frame, racers[i].x - x, racers[i].z - z);
    }
    return map;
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
    this.audio.updateMusic();

    const state = this._state;
    const simulate = state === 'playing';
    if (simulate) {
      this.time += dtReal;
      this.acc += dtReal;
      let steps = 0;
      while (this._state === 'playing' && this.acc >= STEP && steps < MAX_STEPS) {
        this.fixedStep(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) this.acc = 0; // drop time rather than spiral
    }
    const alpha = simulate ? this.acc / STEP : 1;
    if (simulate || (state === 'menu' && this.showroomView !== 'hidden')) this.renderer.adapt(dtReal);
    if (state === 'menu') {
      const settings = this.storage.data.settings;
      if (this.showroomView !== 'hidden' && !document.hidden) this.garage.render(this.renderer, dtReal, settings.reducedMotion || this.reduceMotion.matches, settings.reflections);
    } else if (simulate || this.needsRender) {
      this.needsRender = false;
      this.renderFrame(this._state === 'playing' ? dtReal : 0, dtReal, this._state === 'results' ? 1 : alpha);
    }
    for (const cb of this.frameListeners) cb(dtReal);
    this.input.endFrame();
  };

  private handleActions(): void {
    const inp = this.input;
    if (inp.wasPressed('pause')) {
      if (this._state === 'photo') this.closePhoto();
      else if (this._state === 'playing' || this._state === 'paused') this.togglePause();
    }
    if (this._state === 'playing') {
      if (inp.wasPressed('camera')) this.events.emit('camera:change', { name: CAMERA_NAMES[this.rig.cycle()] });
      if (inp.wasPressed('reset') && this.run.countdown <= 0) this.resetVehicle();
      if (inp.wasPressed('jump') && this.run.countdown <= 0 && this.player.jump()) this.audio.whoosh();
      if (inp.wasPressed('shiftUp')) this.player.requestShift(1);
      if (inp.wasPressed('shiftDown')) this.player.requestShift(-1);
      this.rig.lookBack = inp.isDown('lookBack');
    } else this.rig.lookBack = false;
  }

  /** Lane-keeping driver for the autopilot test hook. */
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
    const cruise = RACE_MODES.has(this.run.mode) ? 65 : 48;
    out.throttle = p.speed < cruise ? 1 : 0.2;
    out.brake = 0;
    out.handbrake = this.autoHandbrake;
    out.nitro = this.autoNitro;
    return out;
  }

  private fixedStep(dt: number): void {
    const p = this.player;
    this.updateWeather(dt);
    if (this.run.countdown > 0) {
      const previous = Math.ceil(this.run.countdown);
      this.run.countdown = this.run.countdown <= dt + 1e-7 ? 0 : this.run.countdown - dt;
      const next = Math.ceil(this.run.countdown);
      if (next !== previous) {
        this.audio.blip(next ? 440 : 880);
        this.events.emit('countdown:tick', { second: next });
      }
      if (this.ctl?.preStart) this.ctl.preStart(this.ctx, dt, this.input.isDown('accelerate'));
      return;
    }
    const playing = this.accountEnabled;
    const inp = this.autopilot ? this.autoDrive(this.driveInput) : this.input.getDriveInput(this.driveInput);
    if (this.holdThrottle > 0) {
      this.holdThrottle = Math.max(0, this.holdThrottle - dt);
      inp.throttle = 0;
    }
    const prevS = p.roadS;
    this.prevPos.copy(p.pos);
    this.prevYaw = p.yaw;
    const wasNitro = p.nitroActive;
    p.surfaceWetness = this.wetness;
    p.weatherGrip = 1 - this.snowIntensity * 0.12;
    // v1.3: damage costs a little power and grip (steering response itself is untouched).
    const dmg = this.integrity.state;
    p.damagePower = dmg.performance.power;
    p.damageGrip = dmg.performance.grip;
    this.stepDamage = 0;
    if (this.landGrace > 0) this.landGrace -= dt;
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
    const nearbyTraffic = this.traffic.syncColliders(this.origin, p.roadS);
    this.physicsWorld.setPlayerPose(p.pos.x - this.origin.x, p.pos.y + 0.75 - this.origin.y, p.pos.z - this.origin.z, p.yaw);
    if (nearbyTraffic && this.ghostTimer <= 0 && this.physicsWorld.queryPlayer(this.contacts) > 0) {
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
        if (hit.impact > 4) this.crashCount++;
        this.lastImpact = Math.max(this.lastImpact, hit.impact);
        if (p.drifting && hit.impact > 5) p.drifting = false;
        // v1.3 damage: which side of the car took the hit (contact normal vs the car's right).
        const side = -(hit.nx * -Math.cos(p.yaw) + hit.nz * Math.sin(p.yaw));
        this.stepDamage += this.integrity.hit(hit.agent.rival ? 'rival' : 'traffic', hit.impact, hit.agent.id, side > 0.35 ? 1 : side < -0.35 ? -1 : 0);
      }
    }
    if (this.integrity.disabled) { this.disableVehicle(); return; }
    // Clean driving: recovery and the clean-section streak (forward progress only).
    const section = this.integrity.step(dt, p.speed, Math.max(0, p.roadS - prevS));
    if (section && playing) this.cleanSection(section);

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
    // Automatic recovery assist: reset sooner (per difficulty). Without it, only R resets.
    const stuck = p.assists.recovery && p.speed < 2.5 && (Math.abs(he) > 1.4 || (this.input.isDown('accelerate') && playing));
    this.stuckTimer = stuck ? this.stuckTimer + dt : 0;
    const delay = p.tuning.stuckDelay;
    if (this.stuckTimer > (Math.abs(he) > 1.4 ? delay : delay + 1.5)) this.resetVehicle();
    if (p.nitroActive) this.nitroTime += dt;
    if (this.ctl) {
      // v1.2 modes: obstacles, then the mode's own rules.
      const ob = this.obstacles.step(p, prevS, dt);
      for (let i = 0; i < ob.count; i++) {
        const e = ob.events[i];
        if (e.kind === 'cone' || e.kind === 'barrel' || e.kind === 'barricade') this.stepDamage += this.integrity.obstacle(e.kind, p.speed, e.o.d > p.roadD ? 1 : -1);
      }
      if (this.integrity.disabled) { this.disableVehicle(); return; }
      this.run.elapsed += dt;
      if (this.run.remaining !== null) this.run.remaining = this.run.remaining <= dt + 1e-7 ? 0 : this.run.remaining - dt;
      if (this._state === 'playing') this.ctl.step(this.ctx, dt, ob.events, ob.count);
      // Mode rule damage (Survival stall drain) can disable the car too.
      if (this._state === 'playing' && this.integrity.disabled) { this.disableVehicle(); return; }
      if (this._state === 'playing' && this.run.remaining === 0) this.endRun(false, true);
      this.lastImpact = 0;
      this.run.progress = Math.max(this.run.progress, p.roadS - this.startS);
    } else {
      this.run.elapsed += dt;
      if (this.run.remaining !== null) {
        this.run.remaining = this.run.remaining <= dt + 1e-7 ? 0 : this.run.remaining - dt;
        const mode = this.run.mode;
        if (mode === 'drift') this.run.progress = this.bankedDrift;
        else if (mode === 'stunt') this.run.progress = this.airtime;
        else this.run.progress = Math.max(0, p.roadS - this.startS);
        if (mode === 'sprint') this.run.place = this.traffic.getRacePlace(p.roadS);
        const reached = this.run.progress >= this.run.goal;
        if ((reached && (mode === 'sprint' || mode === 'time')) || this.run.remaining <= 0) {
          if (this.run.remaining === 0) this.run.elapsed = RUN_LIMITS[mode as keyof typeof RUN_LIMITS].seconds;
          if (mode === 'drift') this.scoring.flush();
          const success = mode === 'drift' ? this.bankedDrift >= this.run.goal : reached && (mode !== 'sprint' || this.run.place === 1);
          this.endRun(success, true);
        }
      } else this.run.progress = Math.max(this.run.progress, p.roadS - this.startS);
    }
    if (!playing) this.scoring.state.topSpeed = Math.max(this.scoring.state.topSpeed, p.speed);

    this.road.prune(p.roadS - 2 * CHUNK_LENGTH - 400);
  }

  /** v1.3: a clean 1 km section; free-roam scoring modes add bonus points (and so credits). */
  private cleanSection(sections: number): void {
    const bonus = CLEAN_BONUS_MODES.has(this.run.mode) ? 200 + 100 * Math.min(sections - 1, 5) : 0;
    if (bonus) this.scoring.bonus(bonus);
    this.events.emit('streak:section', { sections, distance: this.integrity.state.clean.distance, bonus });
    this.events.emit('mode:popup', { text: sections > 1 ? `Clean streak · ${sections} km` : 'Clean section', value: bonus ? `+${bonus}` : `${sections} km`, kind: 'good' });
  }

  /**
   * v1.3: integrity reached 0. Ends the run exactly once: the pending drift chain is lost like in
   * any crash, banked points stay, races record a DNF (mode controllers classify the car last).
   */
  private disableVehicle(): void {
    if (this.disabledRun || this.result) return;
    this.disabledRun = true;
    this.scoring.crash(99);
    this.events.emit('vehicle:disabled', { mode: this.run.mode, distance: this.scoring.state.distance, elapsed: this.run.elapsed });
    if (this.run.mode === 'stunt') this.run.progress = this.airtime;
    const mode = this.run.mode;
    // Drift / Stunt targets are banked points: a target already met before the wreck still counts.
    const banked = BANKED_TARGET_MODES.has(mode) && this.run.goal > 0 && (mode === 'drift' ? this.bankedDrift : this.airtime) >= this.run.goal;
    this.endRun(banked, true);
  }

  private setWeather(weather: ActiveWeather): void {
    if (weather === this.weather) return;
    this.weather = weather;
    this.events.emit('weather:change', { raining: CLIMATE[weather].rain > 0, weather });
  }

  private updateWeather(dt: number): void {
    this.clock.update(dt);
    if (this.weatherChoice !== 'dynamic') this.setWeather(this.weatherChoice);
    else {
      if (this.weather === 'snow' && !supportsSnow(this.biome)) this.setWeather('overcast');
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        const venues: ActiveWeather[] = supportsSnow(this.biome)
          ? ['clear', 'overcast', 'snow', 'fog']
          : this.biome === 'desert' ? ['clear', 'clear', 'overcast', 'fog']
            : ['clear', 'clear', 'overcast', 'light-rain', 'heavy-rain', 'fog'];
        this.setWeather(this.weatherRng.pick(venues));
        this.weatherTimer = this.weatherRng.range(65, 145);
      }
    }
    const climate = CLIMATE[this.weather];
    const transition = damp(0.4, dt);
    this.rainIntensity += (climate.rain - this.rainIntensity) * transition;
    this.snowIntensity += (climate.snow - this.snowIntensity) * transition;
    this.clouds += (climate.clouds - this.clouds) * transition;
    this.mist += (climate.mist - this.mist) * transition;
    this.wetness += (climate.wet - this.wetness) * damp(climate.wet > this.wetness ? 0.15 : 0.045, dt);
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
    const isRace = this.run.mode === 'time' || this.run.mode === 'sprint';
    const finishS = this.ctl ? this.ctl.finishLine(this.ctx) : isRace ? this.startS + this.run.goal : null;
    this.finishGate.update(this.road, p.roadS, finishS, o);
    this.obstacles.render(o, p.roadS);
    this.mats.setWetness(this.wetness);
    this.mats.setTime(this.time);

    // ---- player transform (interpolated) ----
    this.renderPos.lerpVectors(this.prevPos, p.pos, alpha);
    let dy = p.yaw - this.prevYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.renderYaw = this.prevYaw + dy * alpha;
    const v = this.visual;
    if (v.root.parent !== this.scene) this.scene.add(v.root);
    v.root.position.set(this.renderPos.x - o.x, this.renderPos.y - o.y, this.renderPos.z - o.z);
    v.root.rotation.set(0, this.renderYaw, 0);
    v.body.rotation.set(p.pitch, 0, p.roll);
    v.body.position.y = p.suspension + v.rideOffset;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      w.spin.rotation.x = p.wheelSpin[i];
      if (w.front) w.pivot.rotation.y = -p.steerVisual;
    }
    const braking = (p.brakeInput > 0 && p.vF > 0.5) || (p.handbrake && p.speed > 1) ? 1 : 0;
    this.brakeLight += (braking - this.brakeLight) * damp(18, Math.max(dtReal, 0.001));
    const st = this.storage.data.settings;
    const reducedMotion = st.reducedMotion || this.reduceMotion.matches;
    const damage = this.getDamage();
    v.setIntegrityAppearance(damage);
    const headlights = this.clock.daylight < 0.68 || this.tunnelBlend > 0.25 || this.mist > 0.45;
    v.setLights(this.brakeLight, headlights, damage.lights, this.time, reducedMotion || this._state === 'photo');
    v.setUnderglowPulse(reducedMotion ? 0 : this.time);
    const inCockpit = this.rig.mode === 'cockpit' && !this.rig.lookBack && this._state !== 'photo';
    if (inCockpit) this.showCockpit(v);
    else this.hideCockpit();
    // Ghost flicker after reset (not from the driver's seat, where it would blank the interior).
    v.root.visible = inCockpit || this._state === 'photo' || reducedMotion || this.ghostTimer <= 0 || Math.floor(this.ghostTimer * 10) % 2 === 0;
    v.root.updateMatrixWorld(true);
    if (dt > 0) {
      this.effects.updateCar(dt, v, p, o, this.wetness, reducedMotion || !st.speedEffects);
      this.damageSmoke.update(this.effects, this.renderPos.x, this.renderPos.y, this.renderPos.z, this.renderYaw,
        p.halfLength, damage.smokeIntensity, dt, p.vel.x, p.vel.z, reducedMotion);
    }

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
    const lightA = SKY_LIGHT[this.clock.from], lightB = SKY_LIGHT[this.clock.to];
    this.lightColor.set(lightA.horizon).lerp(this.tmpColor.set(lightB.horizon), this.clock.blend);
    fogCol.lerp(this.lightColor, this.clock.daylight * 0.87);
    fogCol.lerp(this.tmpColor.set(0x7c889e), this.mist * 0.36);
    this.fog.density = b.fogDensity * (1 + this.mist * 1.55) * (1 - this.tunnelBlend * 0.4);
    this.hemi.intensity = this.clock.fill * (1 - this.clouds * 0.25) * b.ambient * (1 - this.tunnelBlend * 0.5);
    this.sky.setTargets(lerp(db.skyline, da.skyline, b.weight), lerp(db.mountains, da.mountains, b.weight), b.dominant, b.secondary, b.weight);
    // Eye adaptation: briefly brighter leaving a tunnel, briefly darker entering one.
    this.eyeAdapt += (this.tunnelBlend - this.eyeAdapt) * damp(0.9, Math.max(dtReal, 0.001));
    this.renderer.renderer.toneMappingExposure = 1.05 + this.tunnelBlend * 0.1 + clamp(this.eyeAdapt - this.tunnelBlend, -0.3, 0.6) * 0.45;

    // Moon light + shadow frustum follow the car.
    const cr = v.root.position;
    const angle = (this.clock.hour - 6) * Math.PI / 12;
    this.moon.position.set(cr.x + Math.cos(angle) * 64, cr.y + 33 + Math.max(0, Math.sin(angle)) * 70, cr.z + 46);
    this.moon.color.set(lightA.sun).lerp(this.tmpColor.set(lightB.sun), this.clock.blend);
    this.moon.target.position.copy(cr);
    this.moon.intensity = (0.45 + this.clock.daylight * 2.35) * (1 - this.clouds * 0.66) * (1 - this.tunnelBlend * 0.8);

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
    const fyaw = this.renderYaw;
    this.carFill.position.set(cr.x - Math.sin(fyaw) * 4.5, cr.y + 3.2, cr.z - Math.cos(fyaw) * 4.5);
    this.carFill.intensity = 4.5 * (1 - this.tunnelBlend * 0.5);

    // Water plane for coastal sections.
    const water = Math.max(b.waterLeft, b.waterRight);
    this.sky.water.visible = water > 0.05;
    if (this.sky.water.visible) {
      this.sky.water.position.set(cr.x, -3.6 - o.y, cr.z);
    }

    // ---- camera ----
    const def = getVehicleDef(this.vehicleId);
    this.rig.reducedMotion = reducedMotion;
    this.rig.shakeAmount = reducedMotion ? 0 : st.cameraShake;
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
      windshieldZ: def.body.windshieldZ,
      suspension: p.suspension,
      steer: this.driveInput.steer,
      eye: inCockpit && this.cockpit ? v.body.localToWorld(this.eye.copy(this.cockpit.eye)) : null,
    });
    let camera = this.rig.camera;
    if (this._state === 'photo') {
      camera = this.photoCamera;
      const angle = this.renderYaw + THREE.MathUtils.degToRad(this.photo.angle);
      const rise = THREE.MathUtils.degToRad(this.photo.elevation);
      const radius = this.photo.distance;
      camera.position.set(cr.x + Math.sin(angle) * Math.cos(rise) * radius, cr.y + 0.7 + Math.sin(rise) * radius, cr.z + Math.cos(angle) * Math.cos(rise) * radius);
      camera.lookAt(this.cameraTarget.set(cr.x, cr.y + 0.73, cr.z));
      this.carFill.position.lerpVectors(cr, camera.position, 0.42);
      this.carFill.position.y += 2.4;
      this.carFill.intensity = 18;
      if (camera.fov !== this.photo.fov) {
        camera.fov = this.photo.fov;
        camera.updateProjectionMatrix();
      }
    }
    if (inCockpit && this.cockpit) {
      this.cockpit.update(dtReal, {
        speed: p.speed * 3.6 * (st.units === 'mph' ? 0.621371 : 1),
        unit: st.units === 'mph' ? 'MPH' : 'KM/H',
        gear: p.gear, moving: p.speed >= 0.5, manual: !p.assists.autoTransmission, rpm: p.rpm, shiftLight: p.shiftLight,
        nitro: p.nitro / p.stats.nitroCapacity, nitroActive: p.nitroActive,
        steer: this.driveInput.steer, handbrake: p.handbrake, headlights, damage,
        daylight: this.clock.daylight, tunnel: this.tunnelBlend, roadS: p.roadS, roadD: p.roadD, agents: this.traffic.agents,
        reducedMotion,
      });
    }
    this.scene.environmentIntensity = st.reflections ? 0.76 : 0;
    this.sky.update(camera, Math.max(dtReal, 0.0001), this.fog.color, this.clouds, this.clock);
    this.mats.setAtmosphere(this.clock.daylight, this.snowIntensity);
    const calm = reducedMotion || this._state === 'photo';
    this.effects.update(dt, o, camera, p.vel, p.speed, p.nitroActive, this.rainIntensity * (1 - this.tunnelBlend), this.time, calm, st.speedEffects, this.snowIntensity * (1 - this.tunnelBlend));
    this.nitroBlur += ((p.nitroActive ? 1 : 0) - this.nitroBlur) * damp(3, Math.max(dtReal, 0.001));
    this.renderer.setMotionBlur(st.motionBlur && !calm && this._state === 'playing' ? clamp((p.speed - 28) / 50, 0, 1) ** 1.5 * (inCockpit ? 0.01 : 0.032) + this.nitroBlur * (inCockpit ? 0.005 : 0.014) : 0);
    this.renderer.setBloomStrength(calm && this._state !== 'photo' ? 0.19 : 0.26 + this.nitroBlur * 0.05 + this.tunnelBlend * 0.03);

    // ---- audio ----
    this.audio.update({
      rpm: p.rpm,
      throttle: this._state === 'playing' ? this.driveInput.throttle : 0.3,
      speed: p.speed,
      slip: p.onGround ? clamp((Math.abs(p.slip) - 0.08) * 2.5, 0, 1) * clamp(p.speed / 15, 0, 1) : 0,
      nitro: p.nitroActive,
      airborne: !p.onGround, rain: this.rainIntensity, tunnel: this.tunnelBlend, snow: this.snowIntensity,
    });

    this.renderer.render(this.scene, camera, this._state === 'photo' ? this.photo : undefined);

    this.saveTimer += dtReal;
    if (this.saveTimer > 10 && this._state === 'playing') {
      this.saveTimer = 0;
      this.saveStats();
    }
  }

  private showCockpit(v: VehicleVisual): void {
    const key = `${this.vehicleId}:${this.getCustomization().primaryColor}`;
    if (!this.cockpit || this.cockpitKey !== key) {
      this.cockpit?.dispose();
      this.cockpit = new Cockpit(getVehicleDef(this.vehicleId), v.sampler, this.getCustomization().primaryColor);
      this.cockpitKey = key;
    }
    if (this.cockpitCar === v && this.cockpit.root.parent === v.body) return;
    this.hideCockpit();
    this.cockpitCar = v;
    v.body.add(this.cockpit.root);
    v.setCockpitView(true);
  }

  private hideCockpit(): void {
    if (!this.cockpitCar) return;
    this.cockpit?.root.removeFromParent();
    this.cockpitCar.setCockpitView(false);
    this.cockpitCar = null;
  }

  private saveStats(): void {
    if (!this.accountEnabled || (this._state !== 'playing' && this._state !== 'paused' && this._state !== 'photo')) return;
    const st = this.scoring.state;
    const s = this.storage.data.stats;
    s.bestDistance = Math.max(s.bestDistance, st.distance);
    s.bestScore = Math.max(s.bestScore, st.total);
    s.bestDrift = Math.max(s.bestDrift, st.bestDrift);
    s.bestTopSpeedKmh = Math.max(s.bestTopSpeedKmh, st.topSpeed * 3.6);
    const driven = Math.max(0, st.distance - this.savedDistance);
    s.totalDistance += driven;
    if (driven > 0) this.mastery().distance += driven;
    this.savedDistance = st.distance;
    const credits = Math.floor(st.distance / 35 + st.total / 26);
    const xp = Math.floor(st.distance / 20 + st.total / 42);
    this.grant(Math.max(0, credits - this.runCredits), Math.max(0, xp - this.runXp));
    this.storage.save();
  }
  private mastery() {
    const cars = this.storage.data.career.mastery;
    return cars[this.vehicleId] ??= { distance: 0, finishes: 0 };
  }

  private savedDistance = 0;

  // ======================================================== browser events

  private onResize = (): void => {
    this.needsRender = true;
    this.renderer.resize();
    const aspect = window.innerWidth / window.innerHeight;
    this.rig.setAspect(aspect);
    this.photoCamera.aspect = aspect;
    this.photoCamera.updateProjectionMatrix();
    this.garage.resize(aspect);
    this.effects.setViewportHeight(window.innerHeight * this.renderer.pixelRatio);
  };

  private onBlur = (): void => {
    this.input.clear();
    this.pause();
  };

  private onVisibility = (): void => {
    if (document.hidden) { this.pause(); this.saveStats(); this.audio.suspend(); }
    else this.audio.resume();
    // Avoid a huge dt on return.
    this.lastTime = performance.now();
  };
}
