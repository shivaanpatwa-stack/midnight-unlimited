/**
 * v1.2 racing AI for rival cars. Rivals stay kinematic road agents (s, d) — they never teleport —
 * but their speed now comes from their own car's stats and the road ahead:
 *   - corner speed from the curvature of the next ~200 m and the car's grip (v = sqrt(a_lat / k)),
 *     braking early enough to make every corner (v² = v_c² + 2·brake·x);
 *   - acceleration that fades towards the car's top speed;
 *   - a personality (line choice, blocking, overtaking, mistakes, drift style) and a difficulty.
 * Catch-up help is mild and capped (Expert: none).
 */
import { Rng, clamp } from '../core/rng';
import type { AiDifficulty } from '../core/Settings';
import type { Road, RoadPoint } from '../world/Road';
import type { HandlingStats } from '../vehicles/VehicleDefs';

export type Personality = 'balanced' | 'defensive' | 'technical' | 'consistent' | 'aggressive' | 'drifter';

export const PERSONALITY_LABELS: Record<Personality, string> = {
  balanced: 'Balanced', defensive: 'Defensive', technical: 'Technical', consistent: 'Consistent',
  aggressive: 'Aggressive', drifter: 'Drift specialist',
};

interface Skill {
  /** Fraction of the car's straight-line pace. */
  pace: number;
  /** Fraction of the car's cornering grip used. */
  corner: number;
  /** Chance per corner of a small mistake (lift / late brake). */
  mistakes: number;
  /** Launch reaction (s). */
  reaction: number;
  /** Max catch-up / slow-down when far from the player (fraction of speed). */
  band: number;
  /** Share of the car's nitro the AI uses on average (top speed / accel boost). */
  nitro: number;
}

export const AI_SKILL: Record<AiDifficulty, Skill> = {
  // Calibrated against scripted drivers on the Harbor Ring (v1.2): a beginner-style driver (1.8 g, no nitro)
  // should be able to win on Easy, a good driver (3 g + nitro) on Normal, and Expert should push a skilled one.
  easy: { pace: 0.74, corner: 0.68, mistakes: 0.35, reaction: 0.5, band: 0.1, nitro: 0 },
  normal: { pace: 0.9, corner: 0.87, mistakes: 0.12, reaction: 0.3, band: 0.035, nitro: 0.25 },
  hard: { pace: 0.975, corner: 0.97, mistakes: 0.04, reaction: 0.22, band: 0.02, nitro: 0.45 },
  expert: { pace: 1.01, corner: 1.02, mistakes: 0, reaction: 0.16, band: 0, nitro: 0.6 },
};

interface Style { pace: number; corner: number; mistakes: number; gap: number; overtake: number; block: boolean; drift: number }
const STYLE: Record<Personality, Style> = {
  balanced: { pace: 1, corner: 1, mistakes: 1, gap: 1, overtake: 1, block: false, drift: 0 },
  defensive: { pace: 0.99, corner: 1, mistakes: 1, gap: 1, overtake: 0.7, block: true, drift: 0 },
  technical: { pace: 0.975, corner: 1.06, mistakes: 0.7, gap: 1, overtake: 1, block: false, drift: 0 },
  consistent: { pace: 0.985, corner: 0.99, mistakes: 0, gap: 1.1, overtake: 0.8, block: false, drift: 0 },
  aggressive: { pace: 1.01, corner: 0.99, mistakes: 1.4, gap: 0.65, overtake: 1.6, block: false, drift: 0 },
  drifter: { pace: 0.985, corner: 1.0, mistakes: 1.1, gap: 1, overtake: 1, block: false, drift: 1 },
};

/**
 * Performance balancing: rival stats are pulled towards the player's car, keeping a quarter of their own
 * car's character, so races stay winnable whatever the player drives.
 */
export function matchStats(own: HandlingStats, player: HandlingStats): HandlingStats {
  const out = { ...own };
  for (const k of ['topSpeed', 'accel', 'brake', 'grip', 'nitroTopSpeed', 'nitroAccel'] as const) {
    out[k] = player[k] * Math.pow(own[k] / Math.max(1e-3, player[k]), 0.25);
  }
  return out;
}

export interface RacerState {
  s: number;
  d: number;
  speed: number;
}

export class RacerBrain {
  readonly stats: HandlingStats;
  readonly personality: Personality;
  readonly skill: Skill;
  readonly style: Style;
  private rng: Rng;
  private mistakeTimer = 0;
  private nextMistakeCheck = 0;
  private blockTimer = 0;
  private plan = 0;
  private planTimer = 0;
  /** Visual yaw offset (drift specialist slides through corners). */
  slideYaw = 0;
  private readonly p: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

  constructor(stats: HandlingStats, personality: Personality, difficulty: AiDifficulty, seed: number) {
    this.stats = stats;
    this.personality = personality;
    this.skill = AI_SKILL[difficulty];
    this.style = STYLE[personality];
    this.rng = new Rng(seed);
  }

  /** Launch delay after the lights go green. */
  reactionTime(): number {
    return this.skill.reaction * (0.75 + this.rng.next() * 0.5);
  }

  /** Top speed this racer aims for on a straight (m/s). */
  get topSpeed(): number {
    return (this.stats.topSpeed + this.stats.nitroTopSpeed * this.skill.nitro) * this.skill.pace * this.style.pace;
  }

  /** Acceleration available at speed v (m/s²). Tuned to race the player's physics closely. */
  accelAt(v: number): number {
    const top = this.topSpeed;
    const fade = 1 - (v / Math.max(1, top)) ** 2.2;
    return (this.stats.accel + this.stats.nitroAccel * this.skill.nitro * 0.5) * 0.9 * this.skill.pace * Math.max(0.04, fade);
  }

  /** Lateral grip the AI is willing to use (m/s²). */
  get lateralGrip(): number {
    // Matches the player's arcade cornering (~2.5–3.5 g depending on the car).
    return (12 + this.stats.grip * 2.4) * this.skill.corner * this.style.corner;
  }

  /**
   * Speed target from the road ahead: the slowest corner within braking range, with enough
   * distance to brake for it. Evaluated at ~30 Hz by the caller.
   */
  targetSpeed(road: Road, s: number, speed: number, dt: number): number {
    const brake = this.stats.brake * 0.72;
    const look = 30 + (speed * speed) / (2 * brake);
    let v = this.topSpeed;
    let maxK = 0;
    let prevH = road.pointAt(s, this.p).heading;
    for (let x = 10; x <= look; x += 10) {
      const h = road.pointAt(s + x, this.p).heading;
      const k = Math.abs(h - prevH) / 10;
      prevH = h;
      if (k < 1e-4) continue;
      maxK = Math.max(maxK, k);
      const vc = Math.sqrt(this.lateralGrip / k);
      v = Math.min(v, Math.sqrt(vc * vc + 2 * brake * Math.max(0, x - 8)));
    }
    // Mistakes: an occasional lift or late brake in a corner (never on Expert / consistent).
    this.nextMistakeCheck -= dt;
    if (this.nextMistakeCheck <= 0) {
      this.nextMistakeCheck = 2.5;
      if (maxK > 0.004 && this.rng.chance(this.skill.mistakes * this.style.mistakes)) this.mistakeTimer = this.rng.range(0.5, 1.2);
    }
    if (this.mistakeTimer > 0) {
      this.mistakeTimer -= dt;
      v *= 0.86;
    }
    // Drift specialist: slower entry, but visibly sideways through the bend.
    const targetSlide = this.style.drift > 0 ? clamp(maxK * speed * 1.6, 0, 0.45) : 0;
    this.slideYaw += (targetSlide - this.slideYaw) * Math.min(1, dt * 3);
    return v;
  }

  /** Mild catch-up: ±band, scaled by the gap to the player (positive gap = rival ahead). */
  bandFactor(gapToPlayer: number): number {
    const b = this.skill.band;
    if (b === 0) return 1;
    return 1 - clamp(gapToPlayer / 220, -1, 1) * b;
  }

  /** Safe following distance (m) at speed. */
  safeGap(speed: number): number {
    return (6 + speed * 0.36) * this.style.gap;
  }

  /**
   * Lane choice: overtake slower cars, sometimes cover the player (defensive), otherwise hold a
   * preferred lane. Returns a lane index or -1 to keep the current lane.
   */
  chooseLane(dt: number, laneIndex: number, lanes: number, blocked: boolean, playerBehind: number, playerLane: number, free: (li: number) => boolean): number {
    this.planTimer -= dt;
    this.blockTimer -= dt;
    if (this.style.block && this.blockTimer <= 0 && playerBehind > 0 && playerBehind < 28 && playerLane !== laneIndex) {
      // Cover the player's lane (only one lane at a time, never at the last moment).
      const li = laneIndex + Math.sign(playerLane - laneIndex);
      if (playerBehind > 10 && free(li)) { this.blockTimer = 3.2; return li; }
    }
    if (blocked && this.rng.chance(Math.min(1, dt * 6 * this.style.overtake))) {
      const order = this.rng.chance(0.5) ? [-1, 1] : [1, -1];
      for (const dl of order) {
        const li = laneIndex + dl;
        if (li >= 0 && li < lanes && free(li)) return li;
      }
    }
    if (this.planTimer <= 0) {
      this.planTimer = this.rng.range(6, 14) / this.style.overtake;
      this.plan = this.rng.int(0, lanes - 1);
      if (this.plan !== laneIndex && free(laneIndex + Math.sign(this.plan - laneIndex))) return laneIndex + Math.sign(this.plan - laneIndex);
    }
    return -1;
  }
}
