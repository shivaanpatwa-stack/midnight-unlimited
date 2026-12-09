/**
 * Arcade integrity for AI rivals. Rivals use the same idea as the player (hits lower integrity,
 * clean driving restores it) with independent, gentler balance (AI_DAMAGE):
 *  - a rival can never be disabled: integrity stops at a floor, so no race is ever abandoned or
 *    won by wrecking the field, and positions stay continuous;
 *  - damage only costs a few percent of pace, and recovers after a short clean spell.
 * Civilian traffic does not track integrity.
 */
import { AI_DAMAGE } from './DamageConfig';

/** The fields a road agent carries for this (see TrafficManager.RoadAgent). */
export interface AiIntegrityState {
  integrity: number;
  damageCooldown: number;
  damageClean: number;
}

export function resetAiIntegrity(a: AiIntegrityState): void {
  a.integrity = 100;
  a.damageCooldown = 0;
  a.damageClean = 0;
}

/** Contact with the player at `impact` m/s closing speed. Returns integrity removed. */
export function aiHit(a: AiIntegrityState, impact: number): number {
  const over = impact - AI_DAMAGE.threshold;
  if (over <= 0 || a.damageCooldown > 0) return 0;
  a.damageCooldown = AI_DAMAGE.cooldown;
  a.damageClean = 0;
  const amount = Math.min(AI_DAMAGE.maxHit, 0.34 * Math.pow(Math.min(over, 36), 1.41) * AI_DAMAGE.scale);
  const before = a.integrity;
  a.integrity = Math.max(AI_DAMAGE.floor, a.integrity - amount);
  return before - a.integrity;
}

/** Fixed step: cooldown and clean-driving recovery. */
export function aiStep(a: AiIntegrityState, dt: number): void {
  if (a.damageCooldown > 0) a.damageCooldown = Math.max(0, a.damageCooldown - dt);
  if (a.integrity >= 100) return;
  a.damageClean += dt;
  if (a.damageClean > AI_DAMAGE.recoveryDelay) a.integrity = Math.min(100, a.integrity + AI_DAMAGE.recoveryRate * dt);
}

/** Cruise-speed multiplier from integrity (1 at ≥ 60 %, 1 − maxPaceLoss at the floor). */
export function aiPace(a: AiIntegrityState): number {
  if (a.integrity >= 60) return 1;
  return 1 - AI_DAMAGE.maxPaceLoss * Math.min(1, (60 - a.integrity) / (60 - AI_DAMAGE.floor));
}
