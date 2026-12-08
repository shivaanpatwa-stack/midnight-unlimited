/**
 * Vehicle customization data model. Pure data: serialisable to LocalStorage
 * and applied to the rendered car by VehicleVisual.applyCustomization(), and
 * to handling by computeStats().
 */
import type { HandlingStats, VehicleDef } from './VehicleDefs';

export type Finish = 'gloss' | 'metallic' | 'matte' | 'pearl';
export type WheelDesign = 'spoke5' | 'mesh' | 'dish' | 'turbine' | 'split6' | 'aero';
export type SpoilerType = 'none' | 'ducktail' | 'wing' | 'gtwing';
export type BodyKit = 'stock' | 'street' | 'widebody';
export type Bumper = 'stock' | 'track' | 'club';
export type Livery = 'none' | 'twin-stripe' | 'split' | 'sweep';
export type Decal = 'none' | 'number' | 'midnight';
export const BUMPERS: Bumper[] = ['stock', 'track', 'club'];
export const LIVERIES: Livery[] = ['none', 'twin-stripe', 'split', 'sweep'];
export const DECALS: Decal[] = ['none', 'number', 'midnight'];

export interface PerformanceUpgrades {
  /** 0..3 each. */
  engine: number;
  tires: number;
  nitro: number;
  weight: number;
}

export interface CustomizationConfig {
  primaryColor: string; // CSS hex '#rrggbb'
  secondaryColor: string;
  finish: Finish;
  wheelDesign: WheelDesign;
  wheelColor: string;
  spoiler: SpoilerType;
  bodyKit: BodyKit;
  bumper: Bumper;
  livery: Livery;
  decal: Decal;
  underglow: string | null; // null = off
  headlightColor: string;
  /** 0 = clear, 1 = limo black. */
  windowTint: number;
  performance: PerformanceUpgrades;
}

export const FINISHES: Finish[] = ['gloss', 'metallic', 'matte', 'pearl'];
export const WHEEL_DESIGNS: WheelDesign[] = ['spoke5', 'mesh', 'dish', 'turbine', 'split6', 'aero'];
export const SPOILERS: SpoilerType[] = ['none', 'ducktail', 'wing', 'gtwing'];
export const BODY_KITS: BodyKit[] = ['stock', 'street', 'widebody'];

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function defaultCustomization(def: VehicleDef): CustomizationConfig {
  const byArch: Record<string, Partial<CustomizationConfig>> = {
    tuner: { spoiler: 'wing', wheelDesign: 'spoke5', bodyKit: 'street' },
    drift: { spoiler: 'ducktail', wheelDesign: 'mesh', bodyKit: 'stock', secondaryColor: '#111111' },
    supercar: { spoiler: 'none', wheelDesign: 'turbine', bodyKit: 'stock', finish: 'pearl' },
    muscle: { spoiler: 'ducktail', wheelDesign: 'dish', bodyKit: 'stock', secondaryColor: '#111111' },
  };
  // v1.2 cars carry their own factory look; it wins over the class default.
  return {
    primaryColor: hex(def.defaultColor),
    secondaryColor: '#16161a',
    finish: 'metallic',
    wheelDesign: 'spoke5',
    wheelColor: '#b8bcc4',
    spoiler: 'none',
    bodyKit: 'stock',
    bumper: 'stock', livery: 'none', decal: 'none',
    underglow: null,
    headlightColor: '#e8f0ff',
    windowTint: 0.55,
    performance: { engine: 0, tires: 0, nitro: 0, weight: 0 },
    ...(byArch[def.archetype] ?? {}),
    ...(def.look ?? {}),
  };
}

/** Merge a partial update into a config, validating enum fields. */
export function mergeCustomization(base: CustomizationConfig, patch: Partial<CustomizationConfig>): CustomizationConfig {
  const out: CustomizationConfig = { ...base, ...patch, performance: { ...base.performance, ...(patch.performance ?? {}) } };
  if (!FINISHES.includes(out.finish)) out.finish = base.finish;
  if (!WHEEL_DESIGNS.includes(out.wheelDesign)) out.wheelDesign = base.wheelDesign;
  if (!SPOILERS.includes(out.spoiler)) out.spoiler = base.spoiler;
  if (!BODY_KITS.includes(out.bodyKit)) out.bodyKit = base.bodyKit;
  if (!BUMPERS.includes(out.bumper)) out.bumper = base.bumper;
  if (!LIVERIES.includes(out.livery)) out.livery = base.livery;
  if (!DECALS.includes(out.decal)) out.decal = base.decal;
  const validColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  for (const key of ['primaryColor', 'secondaryColor', 'wheelColor', 'headlightColor'] as const) {
    if (!validColor(out[key])) out[key] = base[key];
  }
  if (out.underglow !== null && !validColor(out.underglow)) out.underglow = base.underglow;
  out.windowTint = Number.isFinite(out.windowTint) ? Math.min(1, Math.max(0, out.windowTint)) : base.windowTint;
  for (const k of ['engine', 'tires', 'nitro', 'weight'] as const) {
    const level = out.performance[k];
    out.performance[k] = Number.isFinite(level) ? Math.min(3, Math.max(0, Math.round(level))) : base.performance[k];
  }
  return out;
}

/** Final handling stats after upgrades and body kit. */
export function computeStats(def: VehicleDef, c: CustomizationConfig): HandlingStats {
  const s = { ...def.stats };
  const p = c.performance;
  s.accel *= 1 + 0.07 * p.engine + 0.03 * p.weight;
  s.topSpeed *= 1 + 0.035 * p.engine;
  s.grip *= 1 + 0.06 * p.tires;
  s.driftGrip *= 1 + 0.04 * p.tires;
  s.brake *= 1 + 0.05 * p.tires;
  s.nitroCapacity *= 1 + 0.15 * p.nitro;
  s.nitroAccel *= 1 + 0.08 * p.nitro;
  s.steerRate *= 1 + 0.025 * p.weight;
  s.mass *= 1 - 0.04 * p.weight;
  if (c.bodyKit === 'widebody') s.grip *= 1.05;
  if (c.spoiler === 'gtwing') {
    s.grip *= 1.04;
    s.topSpeed *= 0.99;
  }
  return s;
}

/** Normalised 0..1 ratings for UI bars. */
export function statRatings(s: HandlingStats): { speed: number; acceleration: number; handling: number; drift: number; nitro: number } {
  const n = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
  return {
    speed: n(s.topSpeed, 60, 110),
    acceleration: n(s.accel, 11, 22),
    handling: n(s.grip * s.steerRate, 7, 18),
    drift: n(s.driftSteer / s.driftGrip, 0.4, 1.7),
    nitro: n(s.nitroCapacity * s.nitroAccel, 40, 90),
  };
}
