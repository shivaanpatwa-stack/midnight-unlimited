/**
 * PUBLIC damage interface (v1.3 "Limit Break").
 *
 * Presentation code (HUD, car visuals, audio, results) reads the damage state ONLY through
 * `engine.getDamage()` (a read-only snapshot, cheap to call every frame, the same object is
 * reused, so copy values you need to keep) and the `damage:*` / `vehicle:disabled` /
 * `streak:section` events on `engine.events`. Nothing here is graphic: the numbers describe a
 * fictional arcade "integrity" of the car, never occupants.
 */

/** Five stages plus the disabled state. Boundaries: see `severityOf`. */
export type DamageSeverity = 'healthy' | 'light' | 'moderate' | 'heavy' | 'critical' | 'disabled';

/** How hard a single hit was (from the relative contact speed, after deduplication). */
export type ImpactCategory = 'scrape' | 'minor' | 'light' | 'moderate' | 'major';

/** What the car hit. */
export type DamageSource = 'wall' | 'traffic' | 'rival' | 'obstacle' | 'environment';

/** State of one lamp cluster for presentation. */
export type LightState = 'ok' | 'flicker' | 'broken';

/** Custom Run / per-session damage choice. 'standard' follows the driving difficulty. */
export type DamageIntensity = 'off' | 'light' | 'standard' | 'heavy';
export type RecoveryOption = 'off' | 'slow' | 'standard' | 'fast';

export interface DamageOptions {
  intensity?: DamageIntensity;
  recovery?: RecoveryOption;
}

export interface CleanStreakSnapshot {
  /** Metres driven since the last damaging hit. */
  distance: number;
  /** Seconds since the last damaging hit (driving time only). */
  time: number;
  /** Clean 1 km sections completed in the current streak. */
  sections: number;
  /** Longest streak this run (m). */
  best: number;
}

export interface DamageSnapshot {
  /** False when damage is switched off for this session (Custom Run). Integrity then stays 100. */
  enabled: boolean;
  /** 0..100. Starts every event at 100. */
  integrity: number;
  severity: DamageSeverity;
  /** True while integrity is being restored by clean driving. */
  recovering: boolean;
  /**
   * 0..1. While waiting: how far through the clean-driving delay the car is (0 right after a hit).
   * While recovering: 1.
   */
  recoveryProgress: number;
  /** Integrity points per second currently being restored (0 when not recovering). */
  recoveryRate: number;
  /** Whether this event allows automatic recovery. */
  recoveryEnabled: boolean;
  /** Integrity removed by the most recent damaging hit (0 before any). */
  lastImpact: number;
  lastImpactCategory: ImpactCategory | null;
  lastImpactSource: DamageSource | null;
  /** Most recent impact side in the driver's frame: −1 left, 0 center, +1 right. */
  lastImpactSide: number;
  /** Seconds since the most recent damaging hit (large before any). */
  timeSinceImpact: number;
  /** 1 on a damaging hit, decays to 0 in about half a second (screen / body flash). */
  impactFlash: number;
  /** Cosmetic presentation data, 0..1 each. */
  scratchIntensity: number;
  dentIntensity: number;
  smokeIntensity: number;
  /** Lamp clusters (left/right from the driver's view). */
  lights: { headLeft: LightState; headRight: LightState; tail: LightState };
  /** Integrity below 20 and not disabled: show a clear warning. */
  critical: boolean;
  /** Integrity reached 0: the run has ended. */
  disabled: boolean;
  /** Fictional performance multipliers currently applied to the car (1 = undamaged). */
  performance: { power: number; grip: number };
  /** Run statistics. */
  collisions: number;
  damageTaken: number;
  recovered: number;
  minIntegrity: number;
  clean: CleanStreakSnapshot;
}

/** Event payloads (added to GameEvents in core/EventBus.ts). */
export interface DamageEvents {
  /** A damaging hit was applied (after cooldowns / dedup). */
  'damage:impact': { amount: number; integrity: number; category: ImpactCategory; source: DamageSource; impact: number; side: number };
  /** Whole-number integrity changed (hits or recovery). */
  'damage:change': { integrity: number; severity: DamageSeverity };
  /** The damage stage changed. */
  'damage:severity': { severity: DamageSeverity; prev: DamageSeverity };
  'damage:recovery-start': { integrity: number };
  /** A new hit stopped recovery that was running. */
  'damage:recovery-interrupt': { integrity: number };
  /** Integrity reached 0. Emitted exactly once per run, just before the results. */
  'vehicle:disabled': { mode: string; distance: number; elapsed: number };
  /** A clean-driving section was completed. */
  'streak:section': { sections: number; distance: number; bonus: number };
}

export const SEVERITY_LABELS: Record<DamageSeverity, string> = {
  healthy: 'Healthy', light: 'Light damage', moderate: 'Moderate damage', heavy: 'Heavy damage', critical: 'Critical', disabled: 'Disabled',
};

/** 80–100 healthy, 60–79 light, 40–59 moderate, 20–39 heavy, 1–19 critical, 0 disabled. */
export function severityOf(raw: number): DamageSeverity {
  // Stages follow the displayed (rounded-up) percentage, so "20 %" never reads as critical.
  const integrity = displayIntegrity(raw);
  if (integrity <= 0) return 'disabled';
  if (integrity < 20) return 'critical';
  if (integrity < 40) return 'heavy';
  if (integrity < 60) return 'moderate';
  if (integrity < 80) return 'light';
  return 'healthy';
}

/** Whole-number percentage shown to the player (rounded up: 0 only when truly disabled). */
export function displayIntegrity(raw: number): number {
  return raw <= 0 ? 0 : Math.min(100, Math.max(1, Math.ceil(raw - 1e-6)));
}
