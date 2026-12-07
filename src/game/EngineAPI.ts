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
import type { HandlingStats, VehicleDef } from '../vehicles/VehicleDefs';
import type { BiomeId } from '../world/Biomes';
import type { SaveData } from '../persistence/Storage';

export interface SessionOptions {
  /** World seed. Same seed => same road. Omit for random. */
  seed?: number;
  vehicleId?: string;
  /** Traffic density multiplier (default 1). 0 disables traffic. */
  trafficDensity?: number;
  /** Force weather: true = rain all session, false = dry, undefined = dynamic. */
  rain?: boolean;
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
  cameraMode: CameraMode;
  fps: number;
  roadS: number;
  topSpeedKmh: number;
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
  /** Return to the attract/menu state (world keeps rendering behind the UI). */
  toMenu(): void;
  /** Put the player car back on the road at its current position. */
  resetVehicle(): void;

  // ---- vehicles & customization ----
  getVehicles(): readonly VehicleDef[];
  getVehicleId(): string;
  setVehicle(id: string): void;
  getCustomization(vehicleId?: string): CustomizationConfig;
  /** Merge and apply to the rendered car immediately (if it is the current car). Persists. */
  applyCustomization(patch: Partial<CustomizationConfig>, vehicleId?: string): CustomizationConfig;
  /** Effective handling stats after upgrades. */
  getStats(vehicleId?: string): HandlingStats;

  // ---- presentation ----
  setCameraMode(mode: CameraMode): void;
  setHudVisible(visible: boolean): void;
  setRain(raining: boolean | null): void;

  // ---- settings & persistence ----
  getSettings(): UserSettings;
  updateSettings(patch: Partial<UserSettings>): void;
  setQuality(q: QualityLevel): void;
  getSave(): Readonly<SaveData>;

  // ---- read-only state ----
  getTelemetry(): Telemetry;
  getDebugInfo(): DebugInfo;
}
