/**
 * Data-driven damage balancing: driving-difficulty presets, per-mode adjustments and the
 * Custom Run options. All numbers are fictional arcade tuning, measured in scripted drives
 * (see GAMEPLAY_HANDOFF.md for the calibration runs).
 */
import type { AiDifficulty, DrivingDifficulty } from '../../core/Settings';
import type { RunMode } from '../Run';
import type { DamageIntensity, DamageOptions, DamageSource, RecoveryOption } from './DamageTypes';

export interface DamageConfig {
  enabled: boolean;
  /** Global multiplier on hit damage. */
  scale: number;
  /** Relative contact speed (m/s) at or below which a contact is a harmless scrape. */
  threshold: number;
  /** Damage curve: amount = curveA × (impact − threshold)^curveP before multipliers. */
  curveA: number;
  curveP: number;
  /** Most integrity a single hit can remove. */
  maxHit: number;
  /** Most integrity that can be removed within any rolling second (stacked contacts). */
  maxPerSecond: number;
  /** A hit taken above this integrity always leaves at least 1 % (no instant wipe-outs). */
  lastChance: number;
  sourceScale: Record<DamageSource, number>;
  /** Base damage for knocking over track objects at about 108 km/h (scaled by speed). */
  obstacle: { cone: number; barrel: number; barricade: number };
  /** Scale obstacle damage with speed (off in Survival, whose hazard table is fixed). */
  obstacleSpeedScale: boolean;
  /** Seconds of damage-free driving before recovery starts. */
  recoveryDelay: number;
  /** Integrity per second when lightly damaged; badly damaged cars recover more slowly. */
  recoveryRate: number;
  /** Seconds over which recovery ramps up to full rate. */
  recoveryRamp: number;
  /** Recovery also runs while parked (Zen). Otherwise the car must be moving (> 8 m/s). */
  recoveryWhileStopped: boolean;
  /** 0..1 share of the performance penalty applied at heavy/critical damage. */
  performancePenalty: number;
  /** Hits within this many seconds of the previous one count as repeated contact. */
  repeatWindow: number;
  /** Extra damage per repeated hit, capped at repeatMax (multiplier). */
  repeatStep: number;
  repeatMax: number;
}

const BASE: DamageConfig = {
  enabled: true,
  scale: 1,
  threshold: 3.5,
  curveA: 0.34,
  curveP: 1.41,
  maxHit: 28,
  maxPerSecond: 38,
  lastChance: 22,
  sourceScale: { wall: 1, traffic: 1, rival: 0.8, obstacle: 1, environment: 1 },
  obstacle: { cone: 0.6, barrel: 4, barricade: 12 },
  obstacleSpeedScale: true,
  recoveryDelay: 10,
  recoveryRate: 2.4,
  recoveryRamp: 2,
  recoveryWhileStopped: false,
  performancePenalty: 1,
  repeatWindow: 3,
  repeatStep: 0.12,
  repeatMax: 1.5,
};

/**
 * Driving difficulty presets (Settings → Driving → Difficulty).
 * Casual: forgiving hits, quick recovery. Arcade: balanced. Expert: harder hits, slower recovery.
 */
export const DAMAGE_DIFFICULTY: Record<DrivingDifficulty, Partial<DamageConfig>> = {
  casual: { scale: 0.55, threshold: 4.5, maxHit: 18, maxPerSecond: 26, lastChance: 18, recoveryDelay: 7, recoveryRate: 4, performancePenalty: 0.6 },
  arcade: {},
  expert: { scale: 1.3, threshold: 3, maxHit: 34, maxPerSecond: 45, lastChance: 26, recoveryDelay: 12, recoveryRate: 1.6, performancePenalty: 1 },
};

/** Survival's own event difficulty (AI difficulty selector) still scales its hazards, as in v1.2. */
const SURVIVAL_SCALE: Record<AiDifficulty, number> = { easy: 0.6, normal: 0.85, hard: 1, expert: 1.2 };

const RACE_MODES: RunMode[] = ['sprint', 'circuit', 'elimination', 'drag', 'rival', 'championship'];

/** Menu labels. 'standard' follows Settings → Driving difficulty. */
export const DAMAGE_INTENSITIES: Record<DamageIntensity, string> = {
  off: 'Off', light: 'Light', standard: 'Standard', heavy: 'Heavy',
};
export const RECOVERY_OPTIONS: Record<RecoveryOption, string> = {
  off: 'Off', slow: 'Slow', standard: 'Standard', fast: 'Fast',
};

/** Resolve the damage rules for one session. Pure: the same inputs always give the same rules. */
export function resolveDamageConfig(difficulty: DrivingDifficulty, mode: RunMode, options: DamageOptions = {}, eventDifficulty: AiDifficulty = 'normal'): DamageConfig {
  const c: DamageConfig = { ...BASE, ...DAMAGE_DIFFICULTY[difficulty] ?? {}, sourceScale: { ...BASE.sourceScale }, obstacle: { ...BASE.obstacle } };
  switch (mode) {
    case 'zen':
      // A calm drive: soft hits, quick repairs, recovery even when parked to look at the view.
      c.scale *= 0.4;
      c.recoveryDelay = Math.min(c.recoveryDelay, 5);
      c.recoveryRate *= 2;
      c.recoveryWhileStopped = true;
      break;
    case 'drift':
      // Glancing wall contact is part of drifting on the mountain road.
      c.sourceScale.wall = 0.8;
      c.threshold += 0.5;
      break;
    case 'stunt':
      // Landings never cause damage (see Game); kicker sides and barriers count less.
      c.sourceScale.wall = 0.85;
      break;
    case 'precision':
    case 'gymkhana':
      // Cones already cost points or gates; keep their damage token.
      c.obstacle.cone = 0.4;
      break;
    case 'survival':
      // The integrity meter IS the Survival hull: the hazard table matches the v1.2 hull values,
      // and repair pickups matter because automatic recovery is slow.
      {
        const k = SURVIVAL_SCALE[eventDifficulty] ?? 0.85;
        c.obstacle = { cone: 2 * k, barrel: 9 * k, barricade: 22 * k };
        c.obstacleSpeedScale = false;
      }
      c.recoveryDelay += 4;
      c.recoveryRate *= 0.35;
      break;
    default:
      break;
  }
  if (RACE_MODES.includes(mode)) c.sourceScale.rival = 0.8;

  const intensity = options.intensity ?? 'standard';
  if (intensity === 'off') c.enabled = false;
  else if (intensity === 'light') { c.scale *= 0.55; c.maxHit *= 0.8; }
  else if (intensity === 'heavy') { c.scale *= 1.4; c.maxHit *= 1.15; c.lastChance = Math.min(c.lastChance, 15); }

  const recovery = options.recovery ?? 'standard';
  if (recovery === 'off') c.recoveryRate = 0;
  else if (recovery === 'slow') { c.recoveryDelay *= 1.4; c.recoveryRate *= 0.5; }
  else if (recovery === 'fast') { c.recoveryDelay *= 0.6; c.recoveryRate *= 1.8; }
  return c;
}

export function isDamageIntensity(v: unknown): v is DamageIntensity {
  return typeof v === 'string' && Object.hasOwn(DAMAGE_INTENSITIES, v);
}
export function isRecoveryOption(v: unknown): v is RecoveryOption {
  return typeof v === 'string' && Object.hasOwn(RECOVERY_OPTIONS, v);
}

/** AI rivals: a separate, gentler balance (they can never be disabled; see AiIntegrity.ts). */
export const AI_DAMAGE = {
  /** Share of the player's curve applied to the rival in the same contact. */
  scale: 0.7,
  threshold: 4,
  maxHit: 18,
  /** Rivals never drop below this integrity, so a race can't be won by wrecking the field. */
  floor: 30,
  /** Pace lost at the floor (fraction of cruise speed). */
  maxPaceLoss: 0.06,
  recoveryDelay: 6,
  recoveryRate: 3,
  cooldown: 0.5,
};
