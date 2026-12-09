export type IntegritySeverity = 'nominal' | 'light' | 'heavy' | 'critical';
export type ImpactZone = 'front-left' | 'front-right' | 'rear-left' | 'rear-right';

export interface VehicleIntegritySnapshot {
  /** Percent in [0, 100]. */
  integrity: number;
  severity: IntegritySeverity;
  recovering: boolean;
  /** Recovery progress in [0, 1]. */
  recoveryProgress: number;
  lastImpact: Readonly<{ id: number; zone: ImpactZone; intensity: number }> | null;
  /** Smoke intensity in [0, 1]. */
  smokeIntensity: number;
  disabled: boolean;
}

export interface VehicleDisabledResult {
  distanceM?: number;
  score?: number;
  credits: number;
  xp: number;
  records: readonly string[];
}
