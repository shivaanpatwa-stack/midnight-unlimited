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
}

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
};
