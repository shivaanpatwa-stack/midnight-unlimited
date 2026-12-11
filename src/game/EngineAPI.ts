import type { MusicAction, MusicStatus } from '../audio/Music';
import type { AiDifficulty, DrivingDifficulty } from '../core/Settings';
import type { PhotoSettings } from '../core/PhotoFinish';
import type { StudioLightingId } from './StudioLighting';
/**
 * THE public contract between the engine (Phase 1) and game layer / UI
 * (Phase 2). Phase 2 code should only talk to the engine through this
 * interface plus the EventBus (`engine.events`). Anything not exposed here is
 * an engine internal and may change.
 *
 * In the browser the running engine is also exposed as `window.midnight`
 * for debugging and automated tests.
 */
import type { EventBus, GameStateId } from '../core/EventBus';
import type { QualityLevel, UserSettings } from '../core/Settings';
import type { InputManager } from '../input/InputManager';
import type { CameraMode } from '../camera/CameraRig';
import type { CustomizationConfig } from '../vehicles/Customization';
import type { Division, HandlingStats, VehicleDef } from '../vehicles/VehicleDefs';
import type { ActiveWeather, TimeOfDay, Weather } from '../world/Atmosphere';
import type { BiomeId } from '../world/Biomes';
import type { RunMode, RunResult, RunStatus } from './Run';
import type { PerformanceUpgrades } from '../vehicles/Customization';
import type { PlayerPreferences, SaveData } from '../persistence/Storage';
import type { DamageOptions, DamageSnapshot } from './damage/DamageTypes';

export interface SessionOptions {
  /** World seed. Same seed => same road. Omit for random. */
  seed?: number;
  mode?: RunMode;
  biome?: BiomeId;
  challengeId?: string;
  vehicleId?: string;
  /** Civilian traffic multiplier. Omit to use Settings. 0 disables traffic. */
  trafficDensity?: number;
  /** Force weather: true = rain all session, false = dry, undefined = dynamic. */
  rain?: boolean;
  weather?: Weather;
  timeOfDay?: TimeOfDay;
  cycleTime?: boolean;
  /** v1.2: AI / mode difficulty (defaults to Settings → AI opponents). */
  difficulty?: AiDifficulty;
  /** Custom Run can override driving assists and standard damage scaling for one event. */
  drivingDifficulty?: DrivingDifficulty;
  /** v1.2: circuit index (Circuit Racing). */
  track?: number;
  /** Select an unlocked series when starting a fresh Championship. */
  seriesDivision?: Division;
  /** v1.2: rival to race (Rival Battles); defaults to the next on the ladder. */
  rivalId?: string;
  /** v1.2: Arcade Challenge — the daily set or a random shuffle. */
  arcade?: 'daily' | 'shuffle';
  /** Keeps a shuffled challenge repeatable when restarting. */
  arcadeSeed?: number;
  /** v1.3: damage intensity / recovery (Custom Run). Omit for the difficulty defaults. */
  damage?: DamageOptions;
}

/** Live read-only snapshot, cheap to call every frame. */
export interface Telemetry {
  speedKmh: number;
  speedMs: number;
  gear: number; // -1 reverse, 1..n
  rpm: number; // 0..1
  nitro: number; // 0..1 of capacity
  nitroActive: boolean;
  drifting: boolean;
  driftAngle: number; // degrees
  driftScore: number; // pending (un-banked) drift points
  driftMultiplier: number;
  nearMissCombo: number;
  score: number;
  distance: number; // metres this session
  airborne: boolean;
  airtime: number;
  biome: BiomeId;
  biomeName: string;
  inTunnel: boolean;
  raining: boolean;
  weather: ActiveWeather;
  timeOfDay: TimeOfDay;
  cameraMode: CameraMode;
  fps: number;
  roadS: number;
  topSpeedKmh: number;
  /** True when the player shifts gears (automatic transmission off). */
  manualGearbox: boolean;
  /** Manual only: revs relative to the shift point (≥ 0.86 = shift now). */
  shiftLight: number;
}

/** Position in metres from the player, oriented along the road. */
export interface MinimapPoint {
  right: number;
  ahead: number;
}

export interface MinimapSnapshot {
  readonly road: readonly Readonly<MinimapPoint>[];
  readonly aheadIndex: number;
  readonly playerHeading: number;
  readonly rivals: readonly Readonly<MinimapPoint>[];
  readonly rivalCount: number;
}

export interface DebugInfo {
  activeChunks: number;
  chunkPool: number;
  traffic: number;
  particles: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  origin: { x: number; y: number; z: number };
}

export type { PhotoSettings } from '../core/PhotoFinish';

export type ShowroomView = 'home' | 'paint' | 'wheels' | 'body' | 'front' | 'graphics' | 'lights' | 'tuning' | 'dealer' | 'rear' | 'side' | 'threeQuarter' | 'hidden';

export interface MidnightEngine {
  readonly events: EventBus;
  readonly input: InputManager;
  readonly state: GameStateId;

  // ---- session flow ----
  startSession(opts?: SessionOptions): void;
  /** Restart with the same seed and vehicle. */
  restart(): void;
  pause(): void;
  resume(): void;
  togglePause(): void;
  /** Return to the showroom menu. */
  toMenu(): void;
  /** Put the player car back on the road at its current position. */
  resetVehicle(): void;
  finishRun(): void;
  getRun(): Readonly<RunStatus>;
  getResult(): Readonly<RunResult> | null;

  // ---- vehicles & customization ----
  getVehicles(): readonly VehicleDef[];
  getVehicleId(): string;
  previewVehicle(id: string): void;
  setShowroomView(view: ShowroomView): void;
  setShowroomLighting(id: StudioLightingId): void;
  setShowroomIntro(active: boolean): void;
  getShowroomHotspot(): Readonly<{ x: number; y: number; visible: boolean }>;
  /** Appearance preview is transient and only applies to the car in the showroom. */
  previewCustomization(config: CustomizationConfig): void;
  clearCustomizationPreview(): void;
  orbitShowroom(yaw: number, pitch: number, zoom?: number): void;
  resetShowroomView(): void;
  buyVehicle(id: string): boolean;
  /** v1.2: abandon the championship in progress (points reset). */
  resetChampionship(): void;
  buyUpgrade(part: keyof PerformanceUpgrades): boolean;
  setVehicle(id: string): void;
  getCustomization(vehicleId?: string): CustomizationConfig;
  /** Merge and apply to the rendered car immediately (if it is the current car). Persists. */
  applyCustomization(patch: Partial<CustomizationConfig>, vehicleId?: string): CustomizationConfig;
  getAppearanceQuote(look: CustomizationConfig, vehicleId?: string): { price: number; locked: boolean };
  equipAppearance(look: CustomizationConfig): boolean;
  /** Effective handling stats after upgrades. */
  getStats(vehicleId?: string): HandlingStats;

  // ---- presentation ----
  setCameraMode(mode: CameraMode): void;
  setHudVisible(visible: boolean): void;
  readonly isHudVisible: boolean;
  openPhoto(): void;
  closePhoto(): void;
  getPhoto(): Readonly<PhotoSettings>;
  updatePhoto(patch: Partial<PhotoSettings>, persist?: boolean): void;
  updatePreferences(patch: Partial<PlayerPreferences>): void;
  capturePhoto(): Promise<Blob>;
  onFrame(cb: (dt: number) => void): () => void;
  setRain(raining: boolean | null): void;
  getMusic(): MusicStatus;
  musicAction(action: MusicAction): void;
  playMenuSound(): void;

  // ---- settings & persistence ----
  getSettings(): UserSettings;
  updateSettings(patch: Partial<UserSettings>): void;
  setQuality(q: QualityLevel): void;
  getSave(): Readonly<SaveData>;
  saveBindings(): void;
  exportSave(): string;
  importSave(raw: string): void;

  // ---- read-only state ----
  getTelemetry(): Telemetry;
  /** Local road preview and active AI racers. The points are reused between calls. */
  getMinimap(): MinimapSnapshot;
  getDebugInfo(): DebugInfo;
  /**
   * v1.3: read-only vehicle integrity snapshot (see game/damage/DamageTypes.ts). Cheap, safe to
   * call every frame; the same object is reused, so copy values you want to keep.
   */
  getDamage(): Readonly<DamageSnapshot>;
}
