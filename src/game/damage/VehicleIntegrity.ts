/**
 * The player's vehicle integrity (v1.3). Pure gameplay logic driven from Game.fixedStep at 120 Hz:
 * no rendering, no allocation per step, deterministic for a given sequence of inputs.
 *
 *  - Hits arrive as a relative contact speed (m/s) with a source and a contact key. A per-key
 *    cooldown deduplicates the many physics steps of one contact, so touching something for
 *    several frames counts once; a clearly harder hit inside the cooldown only adds the excess.
 *  - A leaky budget caps the total damage in any rolling second (contacts stacking in one frame).
 *  - Hits taken above `lastChance` integrity always leave at least 1 %: only a car that is
 *    already in trouble can be disabled.
 *  - Clean driving restores integrity after a delay, gradually, slower when badly damaged.
 *    Recovery only advances inside fixedStep, so it stops while paused, in menus and after the run.
 */
import type { EventBus } from '../../core/EventBus';
import type { DamageConfig } from './DamageConfig';
import { resolveDamageConfig } from './DamageConfig';
import { displayIntegrity, severityOf, type DamageSeverity, type DamageSnapshot, type DamageSource, type ImpactCategory, type LightState } from './DamageTypes';

/** Contact keys: 0..63 traffic / rival agent ids, then fixed slots. */
export const KEY_WALL_LEFT = 64;
export const KEY_WALL_RIGHT = 65;
export const KEY_OBSTACLE = 66;
export const KEY_OTHER = 67;
const KEYS = 68;
/** Seconds a contact stays "the same contact" (dedup window). */
const CONTACT_COOLDOWN = 0.6;
/** A harder hit within the window must exceed the previous one by this much to add damage. */
const ESCALATE = 2;
/** Plausibility cap on reported contact speed (physics glitches never exceed real crashes). */
const MAX_IMPACT = 40;
/** Clean-driving section length (m). */
export const SECTION_LENGTH = 1000;
/** Below this speed the car is not "driving" for recovery purposes (m/s). */
const MOVING = 8;

export class VehicleIntegrity {
  private cfg: DamageConfig = resolveDamageConfig('arcade', 'endless');
  readonly state: DamageSnapshot = {
    enabled: true, integrity: 100, severity: 'healthy', recovering: false, recoveryProgress: 0, recoveryRate: 0, recoveryEnabled: true,
    lastImpact: 0, lastImpactCategory: null, lastImpactSource: null, lastImpactSide: 0, timeSinceImpact: 999, impactFlash: 0,
    scratchIntensity: 0, dentIntensity: 0, smokeIntensity: 0,
    lights: { headLeft: 'ok', headRight: 'ok', tail: 'ok' },
    critical: false, disabled: false, performance: { power: 1, grip: 1 },
    collisions: 0, damageTaken: 0, recovered: 0, minIntegrity: 100,
    clean: { distance: 0, time: 0, sections: 0, best: 0 },
  };
  private readonly bus: EventBus;
  private readonly cooldown = new Float64Array(KEYS);
  private readonly cooldownImpact = new Float64Array(KEYS);
  private budget = 0;
  private cleanTimer = 0;
  private recoveryElapsed = 0;
  private repeatCount = 0;
  private grace = 0;
  private shownIntegrity = 100;
  /** Damage taken on the left / right of the car (lights presentation). */
  private sideLeft = 0;
  private sideRight = 0;

  constructor(bus: EventBus) {
    this.bus = bus;
  }

  get config(): Readonly<DamageConfig> { return this.cfg; }
  get disabled(): boolean { return this.state.disabled; }
  get integrity(): number { return this.state.integrity; }

  /** New rules for the next event (call before reset). */
  configure(cfg: DamageConfig): void {
    this.cfg = cfg;
  }

  /** Every event starts with a repaired car. */
  reset(): void {
    const s = this.state;
    s.enabled = this.cfg.enabled;
    s.integrity = 100;
    s.severity = 'healthy';
    s.recovering = false;
    s.recoveryProgress = 0;
    s.recoveryRate = 0;
    s.recoveryEnabled = this.cfg.enabled && this.cfg.recoveryRate > 0;
    s.lastImpact = 0;
    s.lastImpactCategory = null;
    s.lastImpactSource = null;
    s.lastImpactSide = 0;
    s.timeSinceImpact = 999;
    s.impactFlash = 0;
    s.disabled = false;
    s.collisions = s.damageTaken = s.recovered = 0;
    s.minIntegrity = 100;
    s.clean.distance = s.clean.time = s.clean.sections = s.clean.best = 0;
    this.cooldown.fill(0);
    this.cooldownImpact.fill(0);
    this.budget = this.cfg.maxPerSecond;
    this.cleanTimer = this.recoveryElapsed = this.repeatCount = 0;
    this.sideLeft = this.sideRight = 0;
    this.grace = 0;
    this.shownIntegrity = 100;
    this.derive();
  }

  /** Ignore all damage for a moment (race start overlap, after a vehicle reset). */
  setGrace(seconds: number): void {
    this.grace = Math.max(this.grace, seconds);
  }

  /** A reset or stuck recovery is not clean driving: restart the recovery delay. */
  interruptRecovery(): void {
    this.stopRecovery();
    this.cleanTimer = 0;
    this.state.recoveryProgress = 0;
  }

  /** Classify a contact speed (m/s) under the current rules. */
  category(impact: number): ImpactCategory {
    const over = impact - this.cfg.threshold;
    if (over <= 0) return 'scrape';
    if (over < 3.5) return 'minor';
    if (over < 7.5) return 'light';
    if (over < 13.5) return 'moderate';
    return 'major';
  }

  private curve(impact: number): number {
    const over = impact - this.cfg.threshold;
    return over <= 0 ? 0 : this.cfg.curveA * Math.pow(over, this.cfg.curveP);
  }

  /**
   * A physical contact. `impact` = closing speed along the contact normal (m/s), `key` identifies
   * the thing touched (dedup), `side` −1 left / +1 right / 0 front-rear. Returns integrity removed.
   */
  hit(source: DamageSource, impact: number, key: number, side = 0): number {
    if (!this.state.enabled || this.state.disabled || this.grace > 0 || !(impact > 0)) return 0;
    const v = Math.min(impact, MAX_IMPACT);
    if (v <= this.cfg.threshold) return 0; // scrape: sparks and sound only
    const k = key >= 0 && key < KEYS ? key | 0 : KEY_OTHER;
    let base: number;
    if (this.cooldown[k] > 0) {
      // Same contact still settling: only a clearly harder hit counts, and only its excess.
      if (v <= this.cooldownImpact[k] + ESCALATE) return 0;
      base = this.curve(v) - this.curve(this.cooldownImpact[k]);
    } else base = this.curve(v);
    this.cooldown[k] = CONTACT_COOLDOWN;
    this.cooldownImpact[k] = v;
    return this.apply(base * this.cfg.sourceScale[source], source, this.category(v), v, side);
  }

  /** Knocked a track object over at `speed` m/s. Each object reports once (Obstacles marks it hit). */
  obstacle(kind: 'cone' | 'barrel' | 'barricade', speed: number, side = 0): number {
    if (!this.state.enabled || this.state.disabled || this.grace > 0) return 0;
    // Several objects in one step (a two-block barricade) count as the hardest one.
    const k = KEY_OBSTACLE;
    const base = this.cfg.obstacle[kind] * (this.cfg.obstacleSpeedScale ? Math.min(1.6, Math.max(0.35, speed / 30)) : 1);
    if (this.cooldown[k] > 0 && base <= this.cooldownImpact[k]) return 0;
    const extra = this.cooldown[k] > 0 ? base - this.cooldownImpact[k] : base;
    this.cooldown[k] = 0.15;
    this.cooldownImpact[k] = base;
    const category: ImpactCategory = kind === 'cone' ? 'minor' : kind === 'barrel' ? 'light' : base > 14 ? 'major' : 'moderate';
    return this.apply(extra * this.cfg.sourceScale.obstacle, 'obstacle', category, speed, side, true);
  }

  /** Rule damage from a mode (e.g. Survival's stall drain). Not deduplicated, still budgeted. */
  damage(amount: number, source: DamageSource = 'environment'): number {
    if (!this.state.enabled || this.state.disabled || !(amount > 0)) return 0;
    return this.apply(amount, source, 'minor', 0, 0, true, true);
  }

  /** Repair pickup. Returns integrity restored. */
  repair(amount: number): number {
    const s = this.state;
    if (!s.enabled || s.disabled || !(amount > 0)) return 0;
    const before = s.integrity;
    s.integrity = Math.min(100, s.integrity + amount);
    s.recovered += s.integrity - before;
    this.derive();
    return s.integrity - before;
  }

  private apply(raw: number, source: DamageSource, category: ImpactCategory, impact: number, side: number, unscaledRepeat = false, quiet = false): number {
    const s = this.state;
    const c = this.cfg;
    if (!(raw > 0)) return 0;
    if (!quiet) {
      this.repeatCount = s.timeSinceImpact < c.repeatWindow ? this.repeatCount + 1 : 0;
    }
    const repeat = unscaledRepeat ? 1 : Math.min(c.repeatMax, 1 + c.repeatStep * this.repeatCount);
    let amount = Math.min(raw * c.scale * repeat, c.maxHit, this.budget);
    if (s.integrity > c.lastChance && s.integrity - amount < 1) amount = s.integrity - 1;
    if (!(amount > 0.01)) return 0;
    this.budget -= amount;
    s.integrity = Math.max(0, s.integrity - amount);
    s.damageTaken += amount;
    s.minIntegrity = Math.min(s.minIntegrity, s.integrity);
    if (side < 0) this.sideLeft += amount;
    else if (side > 0) this.sideRight += amount;
    else { this.sideLeft += amount * 0.5; this.sideRight += amount * 0.5; }
    if (!quiet) {
      s.collisions++;
      s.lastImpact = amount;
      s.lastImpactCategory = category;
      s.lastImpactSource = source;
      s.lastImpactSide = side;
      s.timeSinceImpact = 0;
      s.impactFlash = Math.min(1, 0.35 + amount / 14);
      // Any real hit breaks the clean-driving streak and restarts the recovery delay.
      s.clean.distance = s.clean.time = s.clean.sections = 0;
    }
    if (s.recovering) this.bus.emit('damage:recovery-interrupt', { integrity: s.integrity });
    this.stopRecovery();
    this.cleanTimer = 0;
    s.recoveryProgress = 0;
    if (s.integrity <= 0) {
      s.integrity = 0;
      s.disabled = true;
    }
    this.derive();
    if (!quiet) this.bus.emit('damage:impact', { amount, integrity: s.integrity, category, source, impact, side });
    return amount;
  }

  private stopRecovery(): void {
    this.state.recovering = false;
    this.state.recoveryRate = 0;
    this.recoveryElapsed = 0;
  }

  /**
   * Fixed step. `speed` m/s, `driven` metres advanced along the road this step (clean streak).
   * Returns the clean-section count when a new section completes this step, else 0.
   */
  step(dt: number, speed: number, driven: number): number {
    const s = this.state;
    const c = this.cfg;
    for (let i = 0; i < KEYS; i++) if (this.cooldown[i] > 0) this.cooldown[i] = Math.max(0, this.cooldown[i] - dt);
    this.budget = Math.min(c.maxPerSecond, this.budget + c.maxPerSecond * dt);
    this.grace = Math.max(0, this.grace - dt);
    s.timeSinceImpact = Math.min(999, s.timeSinceImpact + dt);
    s.impactFlash = Math.max(0, s.impactFlash - dt * 2);
    if (!s.enabled || s.disabled) return 0;

    // ---- clean-driving streak ----
    let section = 0;
    if (driven > 0) {
      s.clean.distance += driven;
      s.clean.best = Math.max(s.clean.best, s.clean.distance);
      const sections = Math.floor(s.clean.distance / SECTION_LENGTH);
      if (sections > s.clean.sections) { s.clean.sections = sections; section = sections; }
    }
    if (speed > MOVING) s.clean.time += dt;

    // ---- recovery ----
    const moving = c.recoveryWhileStopped || speed > MOVING;
    if (s.integrity >= 100 || c.recoveryRate <= 0) {
      if (s.recovering) this.stopRecovery();
      if (moving) this.cleanTimer = Math.min(c.recoveryDelay, this.cleanTimer + dt);
      s.recoveryProgress = c.recoveryRate > 0 && s.integrity < 100 ? this.cleanTimer / c.recoveryDelay : 0;
    } else {
      if (moving) this.cleanTimer += dt;
      if (this.cleanTimer >= c.recoveryDelay) {
        if (!s.recovering) {
          s.recovering = true;
          this.recoveryElapsed = 0;
          this.bus.emit('damage:recovery-start', { integrity: s.integrity });
        }
        if (moving) {
          this.recoveryElapsed += dt;
          const ramp = Math.min(1, this.recoveryElapsed / c.recoveryRamp);
          // Minor damage recovers faster than critical damage.
          s.recoveryRate = c.recoveryRate * (0.4 + 0.6 * (s.integrity / 100)) * ramp;
          const before = s.integrity;
          s.integrity = Math.min(100, s.integrity + s.recoveryRate * dt);
          s.recovered += s.integrity - before;
          // Lamp damage heals with the car.
          const heal = (s.integrity - before) * 2;
          this.sideLeft = Math.max(0, this.sideLeft - heal);
          this.sideRight = Math.max(0, this.sideRight - heal);
        } else s.recoveryRate = 0;
        s.recoveryProgress = 1;
      } else s.recoveryProgress = this.cleanTimer / c.recoveryDelay;
    }
    this.derive();
    return section;
  }

  /** Presentation data + stage changes + whole-number change events. */
  private derive(): void {
    const s = this.state;
    const i = s.integrity;
    const prev: DamageSeverity = s.severity;
    s.severity = severityOf(i);
    s.critical = s.severity === 'critical';
    s.scratchIntensity = s.severity === 'healthy' ? 0 : clamp01((80 - i) / 56);
    s.dentIntensity = clamp01((59 - i) / 43);
    s.smokeIntensity = i >= 39 ? 0 : i >= 20 ? 0.45 * (39 - i) / 19 : 0.45 + 0.55 * clamp01((20 - i) / 19);
    const loss = clamp01((60 - i) / 55) * this.cfg.performancePenalty;
    s.performance.power = 1 - 0.15 * loss;
    s.performance.grip = 1 - 0.1 * loss;
    const weakLeft = this.sideLeft >= this.sideRight;
    let weak: LightState = 'ok', strong: LightState = 'ok';
    if (s.severity === 'heavy') weak = 'flicker';
    else if (s.severity === 'critical' || s.severity === 'disabled') { weak = 'broken'; strong = 'flicker'; }
    s.lights.headLeft = weakLeft ? weak : strong;
    s.lights.headRight = weakLeft ? strong : weak;
    s.lights.tail = s.severity === 'critical' || s.severity === 'disabled' ? 'flicker' : 'ok';
    if (s.severity !== prev) this.bus.emit('damage:severity', { severity: s.severity, prev });
    const shown = displayIntegrity(i);
    if (shown !== this.shownIntegrity) {
      this.shownIntegrity = shown;
      this.bus.emit('damage:change', { integrity: shown, severity: s.severity });
    }
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
