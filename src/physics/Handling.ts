/**
 * Arcade handling presets (fictional game tuning, not real vehicle setup).
 * They scale each car's own HandlingStats, so the cars keep their character
 * whichever preset is chosen.
 *
 *  - grip:     planted and forgiving. Drifts only with Shift, short angles, quick recovery.
 *  - balanced: default. Planted normal driving; Shift starts and holds a drift.
 *  - drift:    looser rear. Shift starts drifts, and a drift can be held on throttle after
 *              Shift is released (power-over). Normal driving is still stable.
 */
import type { HandlingMode } from '../core/Settings';

export interface HandlingPreset {
  /** Multiplier on the car's normal lateral grip (how quickly sideways speed is removed). */
  gripMul: number;
  /** Multiplier on the car's drift grip. Lower = longer slides. */
  driftGripMul: number;
  /** Cap on cornering acceleration in normal driving (m/s²), scaled by the car's grip. */
  maxLateral: number;
  /** Slip angle (rad) above which throttle alone can keep or start a drift. 0 = never (Shift only). */
  powerOver: number;
  /** Largest drift angle (rad) before the car is gently pulled back (prevents spins). */
  maxAngle: number;
  /** Seconds to blend from drift handling back to normal handling after Shift is released. */
  recoverTime: number;
  /** Strength of the yaw kick when a drift is started with Shift. */
  entryKick: number;
}

export const HANDLING_PRESETS: Record<HandlingMode, HandlingPreset> = {
  grip: { gripMul: 2.6, driftGripMul: 1.35, maxLateral: 36, powerOver: 0, maxAngle: 0.62, recoverTime: 0.38, entryKick: 0.7 },
  balanced: { gripMul: 2.1, driftGripMul: 1.0, maxLateral: 33, powerOver: 0, maxAngle: 0.88, recoverTime: 0.55, entryKick: 1 },
  drift: { gripMul: 1.6, driftGripMul: 0.85, maxLateral: 30, powerOver: 0.34, maxAngle: 1.05, recoverTime: 0.8, entryKick: 1.2 },
};
