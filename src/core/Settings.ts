/** Graphics presets and runtime settings. */

export type QualityLevel = 'low' | 'medium' | 'high';

export interface GraphicsPreset {
  /** Max device pixel ratio used by the adaptive resolution system. */
  maxPixelRatio: number;
  minPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  /** Number of chunks kept ahead of the player. */
  chunksAhead: number;
  /** Prop density multiplier (buildings, trees, lights). */
  propDensity: number;
  maxParticles: number;
  maxSkidSegments: number;
  rainDrops: number;
  trafficCount: number;
  antialias: boolean;
}

export const GRAPHICS_PRESETS: Record<QualityLevel, GraphicsPreset> = {
  low: {
    maxPixelRatio: 1,
    minPixelRatio: 0.6,
    shadows: false,
    shadowMapSize: 512,
    bloom: false,
    chunksAhead: 5,
    propDensity: 0.55,
    maxParticles: 600,
    maxSkidSegments: 600,
    rainDrops: 1500,
    trafficCount: 12,
    antialias: false,
  },
  medium: {
    maxPixelRatio: 1.5,
    minPixelRatio: 0.75,
    shadows: true,
    shadowMapSize: 1024,
    bloom: true,
    chunksAhead: 7,
    propDensity: 0.8,
    maxParticles: 1200,
    maxSkidSegments: 1200,
    rainDrops: 3000,
    trafficCount: 18,
    antialias: false,
  },
  high: {
    maxPixelRatio: 2,
    minPixelRatio: 0.85,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    chunksAhead: 9,
    propDensity: 1,
    maxParticles: 2000,
    maxSkidSegments: 2000,
    rainDrops: 5000,
    trafficCount: 24,
    antialias: true,
  },
};

export interface UserSettings {
  quality: QualityLevel;
  adaptiveResolution: boolean;
  cameraShake: number; // 0..1
  masterVolume: number; // 0..1
  showFps: boolean;
  hudMode: 'full' | 'minimal' | 'off';
  resolutionScale: number;
  shadows: boolean;
  bloom: boolean;
  reflections: boolean;
  reducedMotion: boolean;
  engineVolume: number;
  effectsVolume: number;
  units: 'kmh' | 'mph';
  /** Arcade handling preset (see physics/Handling.ts). */
  handling: HandlingMode;
  /** Chase camera distance multiplier (0.8 = close .. 1.3 = far). */
  cameraDistance: number;
  trafficDensity: TrafficDensity;
  // ---- v1.2 ----
  /** Steering sensitivity multiplier, 0..2. 1 = the v1.1 steering response. */
  steeringSensitivity: number;
  /** Driving difficulty preset (assist strength). Separate from the handling preset. */
  difficulty: DrivingDifficulty;
  assists: DrivingAssists;
  /** Subtle radial motion blur at speed. */
  motionBlur: boolean;
  /** Speed lines, extra FOV widening and edge streaks. */
  speedEffects: boolean;
  musicVolume: number;
  ambienceVolume: number;
  /** AI opponent difficulty for competitive modes. */
  aiDifficulty: AiDifficulty;
}

export type DrivingDifficulty = 'casual' | 'arcade' | 'expert';
export const DIFFICULTIES: DrivingDifficulty[] = ['casual', 'arcade', 'expert'];
export const DIFFICULTY_LABELS: Record<DrivingDifficulty, string> = {
  casual: 'Casual — maximum assistance',
  arcade: 'Arcade — balanced (default)',
  expert: 'Expert — minimal assistance',
};

export interface DrivingAssists {
  /** Softer key taps and extra turn-in while steering into a bend. Never steers by itself. */
  steering: boolean;
  /** Quick recovery after collisions and automatic reset when stuck. */
  recovery: boolean;
  /** Easier drift entry, angle holding and a smooth exit. */
  drift: boolean;
  /** Extra grip and yaw damping during normal driving. */
  stability: boolean;
  /** Automatic gear changes (off = shift with the gear keys). */
  autoTransmission: boolean;
}

/** Assist toggles each difficulty preset starts with. Players can change them individually. */
export const DIFFICULTY_ASSISTS: Record<DrivingDifficulty, DrivingAssists> = {
  casual: { steering: true, recovery: true, drift: true, stability: true, autoTransmission: true },
  arcade: { steering: true, recovery: true, drift: true, stability: true, autoTransmission: true },
  expert: { steering: false, recovery: true, drift: false, stability: false, autoTransmission: true },
};

/**
 * How strong each assist is at a given difficulty (fictional arcade tuning).
 * An assist that is switched off contributes nothing regardless of these numbers.
 */
export interface AssistTuning {
  /** Fraction of the road's own curvature added while the player steers into a bend (0..1). */
  curveAssist: number;
  /** Extra lateral grip multiplier in normal driving (0 = none). */
  stability: number;
  /** Drift entry help, angle holding and exit smoothing (0..1). */
  drift: number;
  /** Fraction of collision speed loss kept (1 = full v1.1 loss). */
  collisionLoss: number;
  /** Seconds before an automatic reset when stuck / facing backwards. */
  stuckDelay: number;
  /** Heading recovery strength right after a collision (0..1). */
  impactRecovery: number;
}

export const ASSIST_TUNING: Record<DrivingDifficulty, AssistTuning> = {
  casual: { curveAssist: 0.4, stability: 0.4, drift: 1, collisionLoss: 0.35, stuckDelay: 1.2, impactRecovery: 1 },
  arcade: { curveAssist: 0.2, stability: 0.22, drift: 0.65, collisionLoss: 0.6, stuckDelay: 2, impactRecovery: 0.65 },
  expert: { curveAssist: 0.08, stability: 0.08, drift: 0.3, collisionLoss: 0.9, stuckDelay: 3.5, impactRecovery: 0.3 },
};

export type AiDifficulty = 'easy' | 'normal' | 'hard' | 'expert';
export const AI_DIFFICULTIES: AiDifficulty[] = ['easy', 'normal', 'hard', 'expert'];

export const TRAFFIC_DENSITIES = {
  off: { label: 'Off', scale: 0 },
  low: { label: 'Low', scale: 0.15 },
  medium: { label: 'Medium', scale: 0.35 },
  high: { label: 'High', scale: 0.65 },
  heavy: { label: 'Heavy', scale: 1 },
} as const;
export type TrafficDensity = keyof typeof TRAFFIC_DENSITIES;

export type HandlingMode = 'grip' | 'balanced' | 'drift';
export const HANDLING_MODES: HandlingMode[] = ['grip', 'balanced', 'drift'];
export const HANDLING_LABELS: Record<HandlingMode, string> = {
  grip: 'Grip — stable, easy',
  balanced: 'Balanced — default',
  drift: 'Drift — looser slides',
};

export const DEFAULT_SETTINGS: UserSettings = {
  quality: 'medium',
  adaptiveResolution: true,
  cameraShake: 0.7,
  masterVolume: 0.6,
  showFps: false,
  hudMode: 'full',
  resolutionScale: 1,
  shadows: true,
  bloom: true,
  reflections: true,
  reducedMotion: false,
  engineVolume: 0.85,
  effectsVolume: 0.8,
  units: 'kmh',
  handling: 'balanced',
  cameraDistance: 1,
  trafficDensity: 'medium',
  steeringSensitivity: 1.45,
  difficulty: 'arcade',
  assists: { ...DIFFICULTY_ASSISTS.arcade },
  motionBlur: true,
  speedEffects: true,
  musicVolume: 0.45,
  ambienceVolume: 0.7,
  aiDifficulty: 'normal',
};
