/**
 * Score rules. Pure gameplay logic fed by the simulation; it emits events on
 * the bus so UI/audio/progression never need to poll.
 *
 * - Drift: points accrue from slip angle x speed. The multiplier climbs the
 *   longer a drift chain lasts and with near misses during it. A chain is
 *   banked after a short grace period without sliding; crashing loses it.
 * - Near miss: passing traffic with a small gap. Chained within 4 s for a combo.
 * - Jumps: airtime bonus on landing (needs > 0.45 s to count).
 */
import type { EventBus } from '../core/EventBus';

export interface ScoreState {
  total: number;
  driftPoints: number;
  driftMultiplier: number;
  drifting: boolean;
  nearMissCombo: number;
  distance: number;
  topSpeed: number;
  bestDrift: number;
  longestJump: number;
  nearMisses: number;
}

const DRIFT_GRACE = 1.4; // s without sliding before the chain is banked
const NEAR_MISS_WINDOW = 4;

export class Scoring {
  readonly state: ScoreState = {
    total: 0, driftPoints: 0, driftMultiplier: 1, drifting: false, nearMissCombo: 0,
    distance: 0, topSpeed: 0, bestDrift: 0, longestJump: 0, nearMisses: 0,
  };
  private chainActive = false;
  private graceTimer = 0;
  private chainTime = 0;
  private nearMissTimer = 0;
  private lastKm = 0;
  private bus: EventBus;
  private updateTimer = 0;

  constructor(bus: EventBus) {
    this.bus = bus;
  }

  reset(): void {
    Object.assign(this.state, {
      total: 0, driftPoints: 0, driftMultiplier: 1, drifting: false, nearMissCombo: 0,
      distance: 0, topSpeed: 0, bestDrift: 0, longestJump: 0, nearMisses: 0,
    });
    this.chainActive = false;
    this.graceTimer = this.chainTime = this.nearMissTimer = 0;
    this.lastKm = 0;
  }

  /** Called every fixed step. slip in radians, speed m/s. */
  update(dt: number, drifting: boolean, slip: number, speed: number, airborne: boolean): void {
    const st = this.state;
    st.topSpeed = Math.max(st.topSpeed, speed);
    const sliding = drifting && speed > 11 && Math.abs(slip) > 0.12;
    if (sliding) {
      if (!this.chainActive) {
        this.chainActive = true;
        st.driftPoints = 0;
        st.driftMultiplier = 1;
        this.chainTime = 0;
        this.bus.emit('drift:start', {});
      }
      this.graceTimer = DRIFT_GRACE;
      this.chainTime += dt;
      const angleDeg = Math.min(Math.abs(slip), 1.2) * 57.3;
      st.driftPoints += angleDeg * speed * dt * 0.9;
      // Multiplier steps up every 2.5 s of sustained chain, max x10.
      const m = Math.min(10, 1 + Math.floor(this.chainTime / 2.5));
      if (m > st.driftMultiplier) st.driftMultiplier = m;
    } else if (this.chainActive && !airborne) {
      this.graceTimer -= dt;
      if (this.graceTimer <= 0) this.endDrift(true);
    }
    st.drifting = sliding;

    if (this.nearMissTimer > 0) {
      this.nearMissTimer -= dt;
      if (this.nearMissTimer <= 0) st.nearMissCombo = 0;
    }

    this.updateTimer -= dt;
    if (this.chainActive && this.updateTimer <= 0) {
      this.updateTimer = 0.1;
      this.bus.emit('drift:update', { score: Math.floor(st.driftPoints), multiplier: st.driftMultiplier, angle: Math.abs(slip) * 57.3 });
    }
  }

  setDistance(m: number): void {
    this.state.distance = Math.max(this.state.distance, m);
    const km = Math.floor(this.state.distance / 1000);
    if (km > this.lastKm) {
      this.lastKm = km;
      this.addPoints(1000);
      this.bus.emit('milestone', { distanceKm: km });
    }
  }

  private addPoints(p: number): void {
    this.state.total += Math.floor(p);
    this.bus.emit('score:change', { total: this.state.total });
  }

  private endDrift(banked: boolean): void {
    if (!this.chainActive) return;
    const st = this.state;
    const score = Math.floor(st.driftPoints * st.driftMultiplier);
    this.chainActive = false;
    if (banked && score > 0) {
      st.bestDrift = Math.max(st.bestDrift, score);
      this.addPoints(score);
    }
    this.bus.emit('drift:end', { score: banked ? score : 0, multiplier: st.driftMultiplier, banked });
    st.driftPoints = 0;
    st.driftMultiplier = 1;
  }

  /** A crash cancels the current drift chain and near-miss combo. */
  crash(impact: number): void {
    if (impact > 5) {
      this.endDrift(false);
      this.state.nearMissCombo = 0;
      this.nearMissTimer = 0;
    }
  }

  nearMiss(gap: number, speedKmh: number): void {
    const st = this.state;
    st.nearMisses++;
    st.nearMissCombo = this.nearMissTimer > 0 ? st.nearMissCombo + 1 : 1;
    this.nearMissTimer = NEAR_MISS_WINDOW;
    const closeness = 1 + Math.max(0, 1.3 - gap); // up to ~2.3x for a hair's breadth
    const bonus = Math.floor(150 * closeness * (speedKmh / 150) * st.nearMissCombo);
    this.addPoints(bonus);
    // Near misses while drifting raise the drift multiplier.
    if (this.chainActive) st.driftMultiplier = Math.min(10, st.driftMultiplier + 1);
    this.bus.emit('nearMiss', { bonus, combo: st.nearMissCombo, speedKmh });
  }

  /** Returns the bonus awarded. */
  landed(airtime: number, impact: number): number {
    if (airtime < 0.45) {
      this.bus.emit('jump:land', { airtime, bonus: 0, impact });
      return 0;
    }
    this.state.longestJump = Math.max(this.state.longestJump, airtime);
    const bonus = Math.floor(airtime * airtime * 400 + airtime * 200);
    this.addPoints(bonus);
    this.bus.emit('jump:land', { airtime, bonus, impact });
    return bonus;
  }

  /** v1.3: award bonus points (clean-driving sections). */
  bonus(points: number): void {
    if (points > 0) this.addPoints(points);
  }

  /** Bank anything pending (end of session). */
  flush(): void {
    this.endDrift(true);
  }
}
