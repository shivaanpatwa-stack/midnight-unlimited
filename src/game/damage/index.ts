/** v1.3 damage module. Public surface for the engine and presentation code. */
export * from './DamageTypes';
export { resolveDamageConfig, DAMAGE_DIFFICULTY, DAMAGE_INTENSITIES, RECOVERY_OPTIONS, AI_DAMAGE, isDamageIntensity, isRecoveryOption, type DamageConfig } from './DamageConfig';
export { VehicleIntegrity, SECTION_LENGTH, KEY_WALL_LEFT, KEY_WALL_RIGHT, KEY_OBSTACLE, KEY_OTHER } from './VehicleIntegrity';
export { aiHit, aiStep, aiPace, resetAiIntegrity, type AiIntegrityState } from './AiIntegrity';
