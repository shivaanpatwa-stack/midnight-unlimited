import type { CustomizationConfig } from './Customization';

/**
 * Data-driven vehicle catalogue. To add a car: append a VehicleDef. The
 * procedural builder turns `body` into a mesh; `model` optionally points to a
 * bundled GLB (see src/assets/README.md) with automatic procedural fallback.
 */

export interface HandlingStats {
  /** Top speed without nitro (m/s). */
  topSpeed: number;
  /** Peak forward acceleration (m/s²). */
  accel: number;
  brake: number;
  /** Lateral grip: how fast sideways velocity is removed (1/s). */
  grip: number;
  /** Lateral grip while drifting (1/s). Lower = longer, wider slides. */
  driftGrip: number;
  /** Max yaw rate at low/medium speed (rad/s). */
  steerRate: number;
  /** Speed (m/s) at which steering authority halves. */
  steerFalloff: number;
  /** Extra yaw authority while drifting (multiplier). */
  driftSteer: number;
  /** How easily the rear steps out under handbrake (0..1). */
  driftEase: number;
  /** Nitro tank, seconds of continuous boost. */
  nitroCapacity: number;
  nitroAccel: number;
  /** Extra top speed while boosting (m/s). */
  nitroTopSpeed: number;
  /** Visual body roll / pitch amount. */
  bodyRoll: number;
  gears: number;
  mass: number;
}

export interface BodyShape {
  length: number;
  width: number;
  wheelbase: number;
  /** Axle offset from body centre along length (+ = forward). */
  axleShift: number;
  wheelRadius: number;
  wheelWidth: number;
  track: number;
  clearance: number;
  noseH: number;
  hoodH: number;
  beltH: number;
  deckH: number;
  tailH: number;
  roofH: number;
  /** z positions (from centre, + forward) of windshield base, roof front, roof rear, rear glass base. */
  windshieldZ: number;
  roofFrontZ: number;
  roofRearZ: number;
  rearGlassZ: number;
  /** Greenhouse width as fraction of body width. */
  cabinWidth: number;
  /** Headlight style. */
  headlights: 'slim' | 'round' | 'popup' | 'bar' | 'quad' | 'strip' | 'split';
  taillights: 'bar' | 'round' | 'split' | 'full' | 'quad' | 'vertical';
  hoodScoop?: boolean;
  /** 'side' = pipes exiting ahead of the rear wheels, 'none' = electric. */
  exhaust: 'single' | 'dual' | 'quad' | 'center' | 'side' | 'none';
  /** Optional styling details for the procedural body (all default to a plain body). */
  style?: BodyStyle;
}

export interface BodyStyle {
  /** Number of side doors (panel lines). Default 2. */
  doors?: 2 | 4;
  /** Main front grille texture. */
  grille?: 'mesh' | 'slats' | 'wide' | 'split' | 'none';
  /** Extra half-width at the front / rear wheel arches (m). */
  flare?: number;
  haunch?: number;
  /** Greenhouse inward lean (0..0.35). */
  tumblehome?: number;
  /** Side air intake ahead of the rear wheel (mid-engine cars). */
  sideIntake?: boolean;
  /** Vent behind the front wheel. */
  fenderVent?: boolean;
  hoodVents?: boolean;
  /** Louvres over the rear glass / engine cover. */
  rearLouvres?: boolean;
  diffuser?: 'small' | 'race';
  /** Chrome bumper bars (classic cars). */
  chrome?: boolean;
  /** Brake caliper colour. */
  caliper?: number;
  /** v1.2 — roof: fixed (default), open roadster (windscreen only) or a glass canopy. */
  roof?: 'hard' | 'open' | 'canopy';
  /** Roll hoops behind the seats (open cars). */
  rollHoops?: boolean;
  /** Roof rails with cross bars. */
  roofRack?: boolean;
  /** Bar of four auxiliary lamps on the nose (rally). */
  rallyLights?: boolean;
  mudflaps?: boolean;
  /** Chrome side exhaust pipes along the sills. */
  sidePipes?: boolean;
  /** Shark fin along the engine cover. */
  fin?: boolean;
  /** Front bumper canards. */
  canards?: boolean;
  /** Accent light colour (light strips, concept glow). */
  accent?: number;
}

export type VehicleClass =
  | 'tuner' | 'drift' | 'supercar' | 'muscle' | 'sedan' | 'roadster' | 'classic' | 'gt'
  | 'track' | 'hyper' | 'electric' | 'suv' | 'rally' | 'concept' | 'retro' | 'traffic';

export const CLASS_NAMES: Record<VehicleClass, string> = {
  tuner: 'Tuner', drift: 'Drift', supercar: 'Supercar', muscle: 'Muscle', sedan: 'Sport sedan', roadster: 'Roadster',
  classic: 'Classic', gt: 'Grand tourer', track: 'Track', hyper: 'Hypercar', electric: 'Electric', suv: 'Performance SUV',
  rally: 'Rally', concept: 'Concept', retro: 'Retro-future', traffic: 'Traffic',
};

/** Procedural engine sound voicing (see AudioEngine.setProfile). */
export type EngineVoice = 'v8' | 'v6' | 'i4' | 'boxer4' | 'i6' | 'flat6' | 'v10' | 'v12' | 'rotary' | 'electric' | 'hybrid';
export interface EngineSound {
  voice: EngineVoice;
  /** Pitch multiplier (0.7 deep .. 1.6 shrill). */
  pitch: number;
  /** Lumpy cross-plane burble at low revs (0..1). */
  lope?: number;
  /** Turbo whistle / supercharger whine (0..1). */
  boost?: number;
  /** Pops and crackles on lift-off (0..1). */
  pops?: number;
}

/** Division of the v1.2 career whose cars unlock it (shown in the dealership). */
export type Division = 'rookie' | 'challenger' | 'pro' | 'elite' | 'legend';

export interface VehicleDef {
  id: string;
  name: string;
  archetype: VehicleClass;
  description: string;
  stats: HandlingStats;
  body: BodyShape;
  defaultColor: number;
  price: number;
  unlockLevel: number;
  /** Engine sound profile. */
  sound: EngineSound;
  drivetrain: 'RWD' | 'AWD' | 'FWD';
  /** Career division required to buy it (in addition to the level). */
  division?: Division;
  /** Factory look applied before the player customises it. */
  look?: Partial<Pick<CustomizationConfig, 'spoiler' | 'wheelDesign' | 'finish' | 'bodyKit' | 'secondaryColor' | 'wheelColor' | 'livery'>>;
  /** Optional bundled GLB, path relative to the site base (e.g. 'models/car.glb'). */
  model?: { url: string; scale: number; rotationY: number; yOffset: number; license: string };
}

export const VEHICLES: VehicleDef[] = [
  {
    id: 'kaze-gt', sound: { voice: 'i6', pitch: 1.12, boost: 0.55, pops: 0.3 }, drivetrain: 'AWD',
    name: 'Kaze Nightjar',
    archetype: 'tuner',
    description: 'Twin-turbo Japanese tuner coupe. Balanced, planted, loves long sweepers.',
    defaultColor: 0x1f4fd8, price: 0, unlockLevel: 1,
    stats: {
      topSpeed: 82, accel: 15.5, brake: 30, grip: 7.5, driftGrip: 1.7, steerRate: 1.75, steerFalloff: 42, driftSteer: 1.45,
      driftEase: 0.6, nitroCapacity: 5, nitroAccel: 11, nitroTopSpeed: 16, bodyRoll: 0.8, gears: 6, mass: 1500,
    },
    body: {
      length: 4.55, width: 1.82, wheelbase: 2.66, axleShift: 0.05, wheelRadius: 0.34, wheelWidth: 0.26, track: 1.54,
      clearance: 0.16, noseH: 0.58, hoodH: 0.86, beltH: 0.92, deckH: 0.98, tailH: 0.94, roofH: 1.34,
      windshieldZ: 0.7, roofFrontZ: -0.05, roofRearZ: -0.95, rearGlassZ: -1.55, cabinWidth: 0.84,
      headlights: 'slim', taillights: 'round', exhaust: 'single',
      style: { grille: 'mesh', flare: 0.025, haunch: 0.04, tumblehome: 0.2, fenderVent: true, diffuser: 'small', caliper: 0xd4a020 },
    },
  },
  {
    id: 'hachi-s', sound: { voice: 'i4', pitch: 1.32, pops: 0.45 }, drivetrain: 'RWD',
    name: 'Hachi S-Touge',
    archetype: 'drift',
    description: 'Featherweight rear-drive hatch. Low power, endless angle, a mountain-pass specialist.',
    defaultColor: 0xeeeeee, price: 1800, unlockLevel: 1,
    stats: {
      topSpeed: 70, accel: 14, brake: 31, grip: 6.2, driftGrip: 1.15, steerRate: 2.05, steerFalloff: 38, driftSteer: 1.8,
      driftEase: 1, nitroCapacity: 4.5, nitroAccel: 10, nitroTopSpeed: 13, bodyRoll: 1.1, gears: 5, mass: 950,
    },
    body: {
      length: 4.2, width: 1.66, wheelbase: 2.4, axleShift: 0.02, wheelRadius: 0.31, wheelWidth: 0.22, track: 1.4,
      clearance: 0.15, noseH: 0.62, hoodH: 0.84, beltH: 0.9, deckH: 0.96, tailH: 0.98, roofH: 1.36,
      windshieldZ: 0.62, roofFrontZ: 0.0, roofRearZ: -1.25, rearGlassZ: -1.95, cabinWidth: 0.86,
      headlights: 'popup', taillights: 'bar', exhaust: 'single',
      style: { grille: 'slats', flare: 0.01, haunch: 0.015, tumblehome: 0.14, caliper: 0x3a3d44 },
    },
  },
  {
    id: 'volante-r', sound: { voice: 'v12', pitch: 1.08 }, drivetrain: 'RWD',
    name: 'Volante R12',
    archetype: 'supercar',
    description: 'Mid-engine European supercar. Brutal speed and grip; slides are short and sharp.',
    defaultColor: 0xc8101a, price: 8500, unlockLevel: 4,
    stats: {
      topSpeed: 96, accel: 19, brake: 36, grip: 9.5, driftGrip: 2.3, steerRate: 1.6, steerFalloff: 50, driftSteer: 1.25,
      driftEase: 0.4, nitroCapacity: 5.5, nitroAccel: 12, nitroTopSpeed: 18, bodyRoll: 0.55, gears: 7, mass: 1450,
    },
    body: {
      length: 4.65, width: 2.0, wheelbase: 2.7, axleShift: -0.05, wheelRadius: 0.36, wheelWidth: 0.32, track: 1.7,
      clearance: 0.12, noseH: 0.42, hoodH: 0.72, beltH: 0.86, deckH: 0.98, tailH: 0.98, roofH: 1.16,
      windshieldZ: 1.0, roofFrontZ: 0.25, roofRearZ: -0.45, rearGlassZ: -1.55, cabinWidth: 0.76,
      headlights: 'slim', taillights: 'bar', exhaust: 'quad',
      style: { grille: 'wide', flare: 0.045, haunch: 0.085, tumblehome: 0.26, sideIntake: true, hoodVents: true, rearLouvres: true, diffuser: 'race', caliper: 0xe0b020 },
    },
  },
  {
    id: 'ironclad-69', sound: { voice: 'v8', pitch: 0.76, lope: 0.85 }, drivetrain: 'RWD',
    name: 'Ironclad 69 Valiant',
    archetype: 'muscle',
    description: 'Big-block American muscle. Huge torque, lazy turn-in, smoky power slides.',
    defaultColor: 0xf0a020, price: 3400, unlockLevel: 2,
    stats: {
      topSpeed: 84, accel: 17.5, brake: 26, grip: 5.8, driftGrip: 1.45, steerRate: 1.5, steerFalloff: 40, driftSteer: 1.4,
      driftEase: 0.8, nitroCapacity: 6, nitroAccel: 12.5, nitroTopSpeed: 15, bodyRoll: 1.3, gears: 4, mass: 1650,
    },
    body: {
      length: 4.95, width: 1.92, wheelbase: 2.8, axleShift: -0.1, wheelRadius: 0.36, wheelWidth: 0.3, track: 1.58,
      clearance: 0.17, noseH: 0.78, hoodH: 0.98, beltH: 1.0, deckH: 1.0, tailH: 0.92, roofH: 1.38,
      windshieldZ: 0.25, roofFrontZ: -0.45, roofRearZ: -1.2, rearGlassZ: -1.7, cabinWidth: 0.8,
      headlights: 'round', taillights: 'split', hoodScoop: true, exhaust: 'dual',
      style: { grille: 'split', flare: 0.015, haunch: 0.06, tumblehome: 0.12, chrome: true, caliper: 0xb02020 },
    },
  },
  {
    id: 'vesper-rs', sound: { voice: 'boxer4', pitch: 1.05, boost: 0.6, pops: 0.35 }, drivetrain: 'AWD', name: 'Vesper RS', archetype: 'tuner', defaultColor: 0x5d947d, price: 4200, unlockLevel: 2,
    description: 'Compact rally-bred sedan with quick turn-in and a strong second gear.',
    stats: {
      topSpeed: 77, accel: 16.8, brake: 32, grip: 8.3, driftGrip: 1.66, steerRate: 1.99,
      steerFalloff: 45, driftSteer: 1.36, driftEase: 0.6, nitroCapacity: 4.8, nitroAccel: 11,
      nitroTopSpeed: 16, bodyRoll: 0.9, gears: 6, mass: 1320,
    },
    body: {
      length: 4.38, width: 1.8, wheelbase: 2.52, axleShift: 0.09, wheelRadius: 0.32, wheelWidth: 0.255, track: 1.54,
      clearance: 0.17, noseH: 0.67, hoodH: 0.91, beltH: 0.98, deckH: 1.0, tailH: 1.04, roofH: 1.45,
      windshieldZ: 0.91, roofFrontZ: 0.27, roofRearZ: -0.76, rearGlassZ: -1.39, cabinWidth: 0.89,
      headlights: 'bar', taillights: 'split', hoodScoop: true, exhaust: 'dual',
      style: { doors: 4, grille: 'mesh', flare: 0.04, haunch: 0.04, tumblehome: 0.16, diffuser: 'small', caliper: 0x2a62d0 },
    },
  },
  {
    id: 'meridian-z', sound: { voice: 'v6', pitch: 1.0, pops: 0.25 }, drivetrain: 'RWD', name: 'Meridian Z', archetype: 'drift', defaultColor: 0xdc794b, price: 5200, unlockLevel: 3,
    description: 'A long-hood fastback with a progressive rear axle and room to hold big slides.',
    stats: {
      topSpeed: 83, accel: 16.4, brake: 32, grip: 7.2, driftGrip: 1.2, steerRate: 1.85,
      steerFalloff: 45, driftSteer: 1.75, driftEase: 0.91, nitroCapacity: 5.3, nitroAccel: 11.8,
      nitroTopSpeed: 16, bodyRoll: 0.78, gears: 6, mass: 1285,
    },
    body: {
      length: 4.66, width: 1.88, wheelbase: 2.55, axleShift: 0.1, wheelRadius: 0.355, wheelWidth: 0.29, track: 1.61,
      clearance: 0.145, noseH: 0.58, hoodH: 0.82, beltH: 0.89, deckH: 0.92, tailH: 0.86, roofH: 1.22,
      windshieldZ: 0.38, roofFrontZ: -0.18, roofRearZ: -0.79, rearGlassZ: -2.03, cabinWidth: 0.76,
      headlights: 'round', taillights: 'bar', exhaust: 'dual',
      style: { grille: 'slats', flare: 0.02, haunch: 0.055, tumblehome: 0.22, rearLouvres: true, fenderVent: true, caliper: 0xd03020 },
    },
  },
  {
    id: 'nocturne-gt', sound: { voice: 'v8', pitch: 0.92, lope: 0.2, boost: 0.35 }, drivetrain: 'RWD', name: 'Nocturne GT', archetype: 'supercar', defaultColor: 0x8d78ad, price: 7000, unlockLevel: 3,
    description: 'A wingless grand tourer with high-speed stability and a deep boost reserve.',
    stats: {
      topSpeed: 92, accel: 17.9, brake: 34, grip: 8.5, driftGrip: 2.04, steerRate: 1.66,
      steerFalloff: 54, driftSteer: 1.4, driftEase: 0.54, nitroCapacity: 6.9, nitroAccel: 10.7,
      nitroTopSpeed: 18, bodyRoll: 0.63, gears: 7, mass: 1620,
    },
    body: {
      length: 4.91, width: 1.98, wheelbase: 2.86, axleShift: -0.02, wheelRadius: 0.37, wheelWidth: 0.31, track: 1.7,
      clearance: 0.14, noseH: 0.65, hoodH: 0.88, beltH: 0.89, deckH: 0.91, tailH: 0.93, roofH: 1.25,
      windshieldZ: 0.5, roofFrontZ: -0.08, roofRearZ: -0.88, rearGlassZ: -1.75, cabinWidth: 0.8,
      headlights: 'slim', taillights: 'split', exhaust: 'center',
      style: { grille: 'wide', flare: 0.03, haunch: 0.06, tumblehome: 0.22, fenderVent: true, diffuser: 'small', caliper: 0x9aa0a8 },
    },
  },
  {
    id: 'ion-r9', sound: { voice: 'v10', pitch: 1.15, pops: 0.2 }, drivetrain: 'RWD', name: 'Ion R9', archetype: 'supercar', defaultColor: 0x59b4c4, price: 11500, unlockLevel: 5,
    description: 'A low prototype with a short cabin, tight gearing and the quickest launch in the lineup.',
    stats: {
      topSpeed: 101, accel: 21.5, brake: 38, grip: 10.1, driftGrip: 2.55, steerRate: 1.73,
      steerFalloff: 51, driftSteer: 1.2, driftEase: 0.37, nitroCapacity: 4.7, nitroAccel: 13.2,
      nitroTopSpeed: 21, bodyRoll: 0.46, gears: 8, mass: 1280,
    },
    body: {
      length: 4.78, width: 2.07, wheelbase: 2.91, axleShift: -0.04, wheelRadius: 0.37, wheelWidth: 0.34, track: 1.77,
      clearance: 0.11, noseH: 0.44, hoodH: 0.61, beltH: 0.8, deckH: 0.92, tailH: 0.88, roofH: 1.09,
      windshieldZ: 0.99, roofFrontZ: 0.28, roofRearZ: -0.35, rearGlassZ: -1.4, cabinWidth: 0.69,
      headlights: 'bar', taillights: 'bar', exhaust: 'center',
      style: { grille: 'none', flare: 0.06, haunch: 0.1, tumblehome: 0.3, sideIntake: true, hoodVents: true, diffuser: 'race', caliper: 0x60d0e0 },
    },
  },

  // ------------------------------------------------------------------ v1.2 additions (original designs)
  {
    id: 'raiden-kai', name: 'Raiden Kai', archetype: 'tuner', defaultColor: 0xf2c21a, price: 4400, unlockLevel: 2,
    description: 'A light, curvy Japanese coupe with a buzzing rotary heart. Eager to rotate, easy to hold sideways.',
    sound: { voice: 'rotary', pitch: 1.45, pops: 0.6 }, drivetrain: 'RWD',
    look: { spoiler: 'wing', wheelDesign: 'split6', bodyKit: 'street', wheelColor: '#2a2b30' },
    stats: {
      topSpeed: 80, accel: 16.2, brake: 31, grip: 7.8, driftGrip: 1.45, steerRate: 1.95, steerFalloff: 44, driftSteer: 1.6,
      driftEase: 0.78, nitroCapacity: 5, nitroAccel: 11.5, nitroTopSpeed: 16, bodyRoll: 0.8, gears: 6, mass: 1250,
    },
    body: {
      length: 4.32, width: 1.78, wheelbase: 2.45, axleShift: 0.03, wheelRadius: 0.335, wheelWidth: 0.265, track: 1.52,
      clearance: 0.13, noseH: 0.52, hoodH: 0.76, beltH: 0.86, deckH: 0.9, tailH: 0.88, roofH: 1.2,
      windshieldZ: 0.5, roofFrontZ: -0.18, roofRearZ: -0.78, rearGlassZ: -1.72, cabinWidth: 0.78,
      headlights: 'split', taillights: 'quad', exhaust: 'center',
      style: { grille: 'none', flare: 0.035, haunch: 0.065, tumblehome: 0.24, fenderVent: true, diffuser: 'small', caliper: 0xe8c020 },
    },
  },
  {
    id: 'shiden-four', name: 'Shiden Four', archetype: 'sedan', defaultColor: 0xe9ebee, price: 4600, unlockLevel: 2,
    description: 'All-wheel-drive Japanese sports sedan. Four doors, a turbo boxer and grip that forgives mistakes.',
    sound: { voice: 'boxer4', pitch: 0.98, boost: 0.75, pops: 0.4 }, drivetrain: 'AWD',
    look: { spoiler: 'gtwing', wheelDesign: 'spoke5', wheelColor: '#1a1a1e', finish: 'pearl' },
    stats: {
      topSpeed: 76, accel: 17.2, brake: 33, grip: 8.6, driftGrip: 1.8, steerRate: 1.9, steerFalloff: 44, driftSteer: 1.35,
      driftEase: 0.55, nitroCapacity: 5, nitroAccel: 11.2, nitroTopSpeed: 15, bodyRoll: 0.95, gears: 6, mass: 1480,
    },
    body: {
      length: 4.55, width: 1.8, wheelbase: 2.63, axleShift: 0.06, wheelRadius: 0.335, wheelWidth: 0.255, track: 1.54,
      clearance: 0.16, noseH: 0.66, hoodH: 0.92, beltH: 0.99, deckH: 1.04, tailH: 1.04, roofH: 1.46,
      windshieldZ: 0.82, roofFrontZ: 0.2, roofRearZ: -0.95, rearGlassZ: -1.5, cabinWidth: 0.88,
      headlights: 'slim', taillights: 'vertical', hoodScoop: true, exhaust: 'quad',
      style: { doors: 4, grille: 'mesh', flare: 0.045, haunch: 0.045, tumblehome: 0.15, diffuser: 'small', caliper: 0xd0a020 },
    },
  },
  {
    id: 'vela-spyder', name: 'Vela Spyder', archetype: 'roadster', defaultColor: 0x1f4a33, price: 2200, unlockLevel: 1,
    description: 'An open two-seater that weighs next to nothing. Modest power, sharp turn-in and pure fun on twisty roads.',
    sound: { voice: 'i4', pitch: 1.2, pops: 0.35 }, drivetrain: 'RWD',
    look: { spoiler: 'none', wheelDesign: 'spoke5', finish: 'gloss', wheelColor: '#c9ccd2' },
    stats: {
      topSpeed: 68, accel: 14.5, brake: 32, grip: 8.0, driftGrip: 1.35, steerRate: 2.1, steerFalloff: 40, driftSteer: 1.65,
      driftEase: 0.75, nitroCapacity: 4.5, nitroAccel: 10.5, nitroTopSpeed: 13, bodyRoll: 1.05, gears: 6, mass: 900,
    },
    body: {
      length: 3.95, width: 1.72, wheelbase: 2.31, axleShift: -0.02, wheelRadius: 0.31, wheelWidth: 0.225, track: 1.48,
      clearance: 0.13, noseH: 0.56, hoodH: 0.78, beltH: 0.84, deckH: 0.86, tailH: 0.88, roofH: 1.12,
      windshieldZ: 0.35, roofFrontZ: -0.05, roofRearZ: -0.6, rearGlassZ: -1.0, cabinWidth: 0.84,
      headlights: 'round', taillights: 'round', exhaust: 'dual',
      style: { roof: 'open', rollHoops: true, grille: 'slats', flare: 0.02, haunch: 0.04, tumblehome: 0.1, caliper: 0xc02020 },
    },
  },
  {
    id: 'tsubame-gs', name: 'Tsubame GS', archetype: 'classic', defaultColor: 0xc9b48a, price: 2600, unlockLevel: 1,
    description: 'A seventies Japanese grand tourer: long bonnet, chrome bumpers and a silky straight-six.',
    sound: { voice: 'i6', pitch: 0.95 }, drivetrain: 'RWD',
    look: { spoiler: 'ducktail', wheelDesign: 'dish', wheelColor: '#9aa0a8', finish: 'gloss' },
    stats: {
      topSpeed: 72, accel: 14.5, brake: 28, grip: 6.6, driftGrip: 1.2, steerRate: 1.85, steerFalloff: 40, driftSteer: 1.7,
      driftEase: 0.85, nitroCapacity: 5, nitroAccel: 10.5, nitroTopSpeed: 14, bodyRoll: 1.2, gears: 5, mass: 1100,
    },
    body: {
      length: 4.25, width: 1.65, wheelbase: 2.33, axleShift: -0.08, wheelRadius: 0.315, wheelWidth: 0.2, track: 1.38,
      clearance: 0.16, noseH: 0.64, hoodH: 0.86, beltH: 0.9, deckH: 0.92, tailH: 0.92, roofH: 1.28,
      windshieldZ: 0.2, roofFrontZ: -0.38, roofRearZ: -0.9, rearGlassZ: -1.85, cabinWidth: 0.84,
      headlights: 'round', taillights: 'quad', exhaust: 'single',
      style: { grille: 'slats', chrome: true, flare: 0.03, haunch: 0.035, tumblehome: 0.12, caliper: 0x3a3d44 },
    },
  },
  {
    id: 'brigand-fastback', name: 'Brigand Fastback', archetype: 'muscle', defaultColor: 0x6b0f14, price: 4900, unlockLevel: 3,
    description: 'Sixties American fastback with side pipes and a lumpy big-block. Point it straight and hang on.',
    sound: { voice: 'v8', pitch: 0.72, lope: 1 }, drivetrain: 'RWD',
    look: { spoiler: 'ducktail', wheelDesign: 'dish', finish: 'gloss', wheelColor: '#c9ccd2' },
    stats: {
      topSpeed: 80, accel: 17, brake: 25, grip: 5.6, driftGrip: 1.35, steerRate: 1.5, steerFalloff: 39, driftSteer: 1.45,
      driftEase: 0.85, nitroCapacity: 6.2, nitroAccel: 12.5, nitroTopSpeed: 15, bodyRoll: 1.35, gears: 4, mass: 1580,
    },
    body: {
      length: 4.85, width: 1.86, wheelbase: 2.75, axleShift: -0.12, wheelRadius: 0.35, wheelWidth: 0.28, track: 1.56,
      clearance: 0.17, noseH: 0.76, hoodH: 0.95, beltH: 0.98, deckH: 0.98, tailH: 0.96, roofH: 1.33,
      windshieldZ: 0.18, roofFrontZ: -0.42, roofRearZ: -0.95, rearGlassZ: -2.05, cabinWidth: 0.82,
      headlights: 'quad', taillights: 'full', exhaust: 'side',
      style: { grille: 'split', chrome: true, sidePipes: true, flare: 0.02, haunch: 0.07, tumblehome: 0.12, caliper: 0xb02020 },
    },
  },
  {
    id: 'warhound-v8', name: 'Warhound V8', archetype: 'muscle', defaultColor: 0x3d4248, price: 6800, unlockLevel: 4,
    description: 'Modern supercharged muscle. Wide, heavy and absurdly fast in a straight line, with a whine to match.',
    sound: { voice: 'v8', pitch: 0.82, lope: 0.45, boost: 0.8 }, drivetrain: 'RWD',
    look: { spoiler: 'ducktail', wheelDesign: 'split6', wheelColor: '#1c1c20', finish: 'matte' },
    stats: {
      topSpeed: 88, accel: 18.5, brake: 30, grip: 7.0, driftGrip: 1.4, steerRate: 1.6, steerFalloff: 44, driftSteer: 1.45,
      driftEase: 0.75, nitroCapacity: 6, nitroAccel: 12.8, nitroTopSpeed: 16, bodyRoll: 1.0, gears: 8, mass: 1850,
    },
    body: {
      length: 5.0, width: 1.95, wheelbase: 2.95, axleShift: -0.06, wheelRadius: 0.37, wheelWidth: 0.31, track: 1.64,
      clearance: 0.15, noseH: 0.74, hoodH: 0.98, beltH: 1.02, deckH: 1.04, tailH: 1.02, roofH: 1.36,
      windshieldZ: 0.3, roofFrontZ: -0.32, roofRearZ: -1.1, rearGlassZ: -1.72, cabinWidth: 0.78,
      headlights: 'bar', taillights: 'full', hoodScoop: true, exhaust: 'quad',
      style: { grille: 'wide', flare: 0.03, haunch: 0.075, tumblehome: 0.2, hoodVents: true, diffuser: 'small', caliper: 0xd03020 },
    },
  },
  {
    id: 'solace-gc', name: 'Solace Grand Coupe', archetype: 'gt', defaultColor: 0x2b3d4f, price: 9400, unlockLevel: 5,
    description: 'A long, quiet European grand tourer. Twelve cylinders, huge range and calm at any speed.',
    sound: { voice: 'v12', pitch: 0.95 }, drivetrain: 'RWD',
    look: { spoiler: 'none', wheelDesign: 'turbine', finish: 'pearl', wheelColor: '#d4d6da' },
    stats: {
      topSpeed: 90, accel: 17, brake: 32, grip: 8.0, driftGrip: 1.9, steerRate: 1.6, steerFalloff: 52, driftSteer: 1.3,
      driftEase: 0.45, nitroCapacity: 7.2, nitroAccel: 10.5, nitroTopSpeed: 18, bodyRoll: 0.7, gears: 8, mass: 1900,
    },
    body: {
      length: 4.95, width: 1.95, wheelbase: 2.9, axleShift: 0.02, wheelRadius: 0.37, wheelWidth: 0.28, track: 1.66,
      clearance: 0.14, noseH: 0.66, hoodH: 0.9, beltH: 0.94, deckH: 0.96, tailH: 0.96, roofH: 1.32,
      windshieldZ: 0.42, roofFrontZ: -0.18, roofRearZ: -0.95, rearGlassZ: -1.82, cabinWidth: 0.8,
      headlights: 'split', taillights: 'split', exhaust: 'dual',
      style: { grille: 'wide', flare: 0.02, haunch: 0.05, tumblehome: 0.2, fenderVent: true, caliper: 0x9aa0a8 },
    },
  },
  {
    id: 'kestrel-600s', name: 'Kestrel 600S', archetype: 'sedan', defaultColor: 0x5a6470, price: 8200, unlockLevel: 5,
    description: 'A twin-turbo European executive sedan that hides supercar pace behind four doors.',
    sound: { voice: 'v8', pitch: 0.9, lope: 0.15, boost: 0.5, pops: 0.25 }, drivetrain: 'AWD',
    look: { spoiler: 'ducktail', wheelDesign: 'spoke5', finish: 'metallic', wheelColor: '#2a2b30' },
    stats: {
      topSpeed: 86, accel: 18, brake: 34, grip: 8.4, driftGrip: 1.75, steerRate: 1.65, steerFalloff: 50, driftSteer: 1.3,
      driftEase: 0.5, nitroCapacity: 6, nitroAccel: 11.5, nitroTopSpeed: 17, bodyRoll: 0.8, gears: 8, mass: 1850,
    },
    body: {
      length: 4.98, width: 1.92, wheelbase: 2.95, axleShift: 0.05, wheelRadius: 0.36, wheelWidth: 0.285, track: 1.62,
      clearance: 0.15, noseH: 0.7, hoodH: 0.95, beltH: 1.0, deckH: 1.04, tailH: 1.04, roofH: 1.44,
      windshieldZ: 0.72, roofFrontZ: 0.1, roofRearZ: -1.15, rearGlassZ: -1.72, cabinWidth: 0.86,
      headlights: 'quad', taillights: 'bar', exhaust: 'quad',
      style: { doors: 4, grille: 'wide', flare: 0.04, haunch: 0.05, tumblehome: 0.16, diffuser: 'small', caliper: 0x2a62d0 },
    },
  },
  {
    id: 'furia-v10', name: 'Furia V10', archetype: 'supercar', defaultColor: 0x1a8f6e, price: 12500, unlockLevel: 4,
    description: 'A sharp-edged mid-engine wedge with a shrieking V10. Explosive, loud and a little wild at the limit.',
    sound: { voice: 'v10', pitch: 1.05, pops: 0.5 }, drivetrain: 'AWD', division: 'pro',
    look: { spoiler: 'none', wheelDesign: 'turbine', finish: 'pearl', wheelColor: '#2a2b30' },
    stats: {
      topSpeed: 97, accel: 19.8, brake: 37, grip: 9.2, driftGrip: 2.1, steerRate: 1.7, steerFalloff: 50, driftSteer: 1.35,
      driftEase: 0.5, nitroCapacity: 5.4, nitroAccel: 12.5, nitroTopSpeed: 19, bodyRoll: 0.5, gears: 7, mass: 1480,
    },
    body: {
      length: 4.55, width: 2.0, wheelbase: 2.62, axleShift: -0.06, wheelRadius: 0.36, wheelWidth: 0.33, track: 1.7,
      clearance: 0.11, noseH: 0.4, hoodH: 0.66, beltH: 0.84, deckH: 0.96, tailH: 0.98, roofH: 1.14,
      windshieldZ: 1.05, roofFrontZ: 0.3, roofRearZ: -0.4, rearGlassZ: -1.6, cabinWidth: 0.74,
      headlights: 'slim', taillights: 'quad', exhaust: 'center',
      style: { grille: 'wide', flare: 0.05, haunch: 0.1, tumblehome: 0.3, sideIntake: true, hoodVents: true, rearLouvres: true, diffuser: 'race', caliper: 0xf0c000 },
    },
  },
  {
    id: 'revenant-tr', name: 'Revenant TR', archetype: 'track', defaultColor: 0xf4f4f2, price: 14000, unlockLevel: 5,
    description: 'A road-legal track weapon. Enormous wing, a shark fin and the most grip in the garage.',
    sound: { voice: 'flat6', pitch: 1.22, pops: 0.4 }, drivetrain: 'RWD', division: 'pro',
    look: { spoiler: 'gtwing', wheelDesign: 'mesh', bodyKit: 'street', livery: 'sweep', secondaryColor: '#c8102e', wheelColor: '#1c1c20' },
    stats: {
      topSpeed: 90, accel: 19.5, brake: 40, grip: 10.5, driftGrip: 2.5, steerRate: 1.8, steerFalloff: 52, driftSteer: 1.2,
      driftEase: 0.35, nitroCapacity: 4.6, nitroAccel: 12, nitroTopSpeed: 17, bodyRoll: 0.42, gears: 7, mass: 1380,
    },
    body: {
      length: 4.6, width: 1.98, wheelbase: 2.5, axleShift: -0.12, wheelRadius: 0.355, wheelWidth: 0.33, track: 1.68,
      clearance: 0.1, noseH: 0.48, hoodH: 0.72, beltH: 0.86, deckH: 0.92, tailH: 0.96, roofH: 1.22,
      windshieldZ: 0.62, roofFrontZ: 0.02, roofRearZ: -0.62, rearGlassZ: -1.65, cabinWidth: 0.76,
      headlights: 'bar', taillights: 'round', exhaust: 'center',
      style: { grille: 'none', flare: 0.06, haunch: 0.1, tumblehome: 0.26, canards: true, fin: true, hoodVents: true, fenderVent: true, diffuser: 'race', caliper: 0x40d060 },
    },
  },
  {
    id: 'helion-hx', name: 'Helion HX', archetype: 'hyper', defaultColor: 0x0d0f14, price: 21000, unlockLevel: 6,
    description: 'Hybrid hypercar: a screaming V8 and electric motors under a glass canopy. The fastest car on the road.',
    sound: { voice: 'hybrid', pitch: 1.1, boost: 0.3, pops: 0.3 }, drivetrain: 'AWD', division: 'elite',
    look: { spoiler: 'none', wheelDesign: 'turbine', finish: 'pearl', wheelColor: '#2a2b30' },
    stats: {
      topSpeed: 104, accel: 22, brake: 40, grip: 10.3, driftGrip: 2.5, steerRate: 1.72, steerFalloff: 54, driftSteer: 1.2,
      driftEase: 0.38, nitroCapacity: 6, nitroAccel: 13.5, nitroTopSpeed: 22, bodyRoll: 0.42, gears: 8, mass: 1500,
    },
    body: {
      length: 4.75, width: 2.04, wheelbase: 2.78, axleShift: -0.06, wheelRadius: 0.37, wheelWidth: 0.34, track: 1.74,
      clearance: 0.1, noseH: 0.42, hoodH: 0.6, beltH: 0.78, deckH: 0.9, tailH: 0.92, roofH: 1.12,
      windshieldZ: 1.05, roofFrontZ: 0.3, roofRearZ: -0.4, rearGlassZ: -1.5, cabinWidth: 0.66,
      headlights: 'strip', taillights: 'full', exhaust: 'center',
      style: { roof: 'canopy', grille: 'none', flare: 0.07, haunch: 0.11, tumblehome: 0.32, sideIntake: true, fin: true, diffuser: 'race', caliper: 0xff8a20, accent: 0xffa040 },
    },
  },
  {
    id: 'lumen-zero', name: 'Lumen Zero', archetype: 'electric', defaultColor: 0xdfe3e8, price: 16500, unlockLevel: 5,
    description: 'Silent electric hypercar. One gear, no exhaust and the hardest launch you will ever feel.',
    sound: { voice: 'electric', pitch: 1.0 }, drivetrain: 'AWD', division: 'elite',
    look: { spoiler: 'none', wheelDesign: 'aero', finish: 'matte', wheelColor: '#e8eaee' },
    stats: {
      topSpeed: 92, accel: 23, brake: 38, grip: 9.4, driftGrip: 2.3, steerRate: 1.7, steerFalloff: 50, driftSteer: 1.25,
      driftEase: 0.35, nitroCapacity: 7, nitroAccel: 11, nitroTopSpeed: 16, bodyRoll: 0.5, gears: 1, mass: 1950,
    },
    body: {
      length: 4.7, width: 2.0, wheelbase: 2.85, axleShift: 0, wheelRadius: 0.365, wheelWidth: 0.31, track: 1.72,
      clearance: 0.11, noseH: 0.46, hoodH: 0.66, beltH: 0.8, deckH: 0.9, tailH: 0.9, roofH: 1.16,
      windshieldZ: 0.98, roofFrontZ: 0.25, roofRearZ: -0.55, rearGlassZ: -1.6, cabinWidth: 0.72,
      headlights: 'strip', taillights: 'bar', exhaust: 'none',
      style: { grille: 'none', flare: 0.05, haunch: 0.08, tumblehome: 0.28, diffuser: 'race', caliper: 0x40c0ff, accent: 0x60d8ff },
    },
  },
  {
    id: 'bastion-xr', name: 'Bastion XR', archetype: 'suv', defaultColor: 0x2f3a2e, price: 7600, unlockLevel: 4,
    description: 'A twin-turbo performance SUV. Tall, heavy and surprisingly quick, with grip from all four wheels.',
    sound: { voice: 'v8', pitch: 0.8, lope: 0.25, boost: 0.6 }, drivetrain: 'AWD',
    look: { spoiler: 'none', wheelDesign: 'split6', finish: 'metallic', wheelColor: '#2a2b30' },
    stats: {
      topSpeed: 78, accel: 16.5, brake: 30, grip: 7.0, driftGrip: 1.7, steerRate: 1.55, steerFalloff: 42, driftSteer: 1.3,
      driftEase: 0.5, nitroCapacity: 6, nitroAccel: 12, nitroTopSpeed: 14, bodyRoll: 1.4, gears: 8, mass: 2250,
    },
    body: {
      length: 4.92, width: 2.0, wheelbase: 2.95, axleShift: 0.02, wheelRadius: 0.43, wheelWidth: 0.31, track: 1.7,
      clearance: 0.28, noseH: 1.0, hoodH: 1.2, beltH: 1.26, deckH: 1.3, tailH: 1.3, roofH: 1.82,
      windshieldZ: 0.86, roofFrontZ: 0.28, roofRearZ: -1.76, rearGlassZ: -2.18, cabinWidth: 0.86,
      headlights: 'split', taillights: 'vertical', exhaust: 'quad',
      style: { doors: 4, grille: 'mesh', flare: 0.05, haunch: 0.055, tumblehome: 0.1, roofRack: true, fenderVent: true, diffuser: 'small', caliper: 0xd03020 },
    },
  },
  {
    id: 'strix-r', name: 'Strix R', archetype: 'rally', defaultColor: 0xf2f2f0, price: 3800, unlockLevel: 2,
    description: 'A short rally hatch with mud flaps, a light pod and anti-lag crackle. Loves loose, tight corners.',
    sound: { voice: 'i4', pitch: 1.1, boost: 0.7, pops: 0.9 }, drivetrain: 'AWD',
    look: { spoiler: 'wing', wheelDesign: 'spoke5', wheelColor: '#f0f0f0', livery: 'sweep', secondaryColor: '#c8102e' },
    stats: {
      topSpeed: 72, accel: 16, brake: 32, grip: 7.6, driftGrip: 1.3, steerRate: 2.1, steerFalloff: 40, driftSteer: 1.75,
      driftEase: 0.95, nitroCapacity: 4.8, nitroAccel: 11, nitroTopSpeed: 14, bodyRoll: 1.15, gears: 6, mass: 1180,
    },
    body: {
      length: 4.1, width: 1.8, wheelbase: 2.5, axleShift: 0.05, wheelRadius: 0.33, wheelWidth: 0.25, track: 1.55,
      clearance: 0.19, noseH: 0.68, hoodH: 0.9, beltH: 0.98, deckH: 1.2, tailH: 1.22, roofH: 1.46,
      windshieldZ: 0.85, roofFrontZ: 0.25, roofRearZ: -1.5, rearGlassZ: -1.9, cabinWidth: 0.88,
      headlights: 'quad', taillights: 'split', exhaust: 'single',
      style: { grille: 'mesh', flare: 0.06, haunch: 0.06, tumblehome: 0.14, rallyLights: true, mudflaps: true, hoodVents: true, caliper: 0xd0d0d0 },
    },
  },
  {
    id: 'aether-concept', name: 'Aether Concept', archetype: 'concept', defaultColor: 0x6e7480, price: 26000, unlockLevel: 7,
    description: 'A show-stand concept that escaped. A wedge of glass and light, turbine-like whine, no exhaust at all.',
    sound: { voice: 'electric', pitch: 1.35, boost: 0.5 }, drivetrain: 'AWD', division: 'legend',
    look: { spoiler: 'none', wheelDesign: 'aero', finish: 'pearl', wheelColor: '#3a3d44' },
    stats: {
      topSpeed: 100, accel: 20.5, brake: 39, grip: 9.6, driftGrip: 2.2, steerRate: 1.75, steerFalloff: 54, driftSteer: 1.35,
      driftEase: 0.45, nitroCapacity: 6.5, nitroAccel: 13, nitroTopSpeed: 21, bodyRoll: 0.45, gears: 1, mass: 1550,
    },
    body: {
      length: 4.85, width: 2.08, wheelbase: 2.95, axleShift: -0.02, wheelRadius: 0.38, wheelWidth: 0.34, track: 1.78,
      clearance: 0.1, noseH: 0.36, hoodH: 0.56, beltH: 0.74, deckH: 0.86, tailH: 0.9, roofH: 1.06,
      windshieldZ: 1.2, roofFrontZ: 0.35, roofRearZ: -0.45, rearGlassZ: -1.7, cabinWidth: 0.64,
      headlights: 'strip', taillights: 'vertical', exhaust: 'none',
      style: { roof: 'canopy', grille: 'none', flare: 0.08, haunch: 0.12, tumblehome: 0.34, fin: true, sideIntake: true, diffuser: 'race', caliper: 0xa060ff, accent: 0xb070ff },
    },
  },
  {
    id: 'chrono-84', name: 'Chrono 84', archetype: 'retro', defaultColor: 0x2a1a3a, price: 6200, unlockLevel: 3,
    description: 'The future as imagined in 1984: pop-up lamps, louvres and a glowing tail strip. Balanced and playful.',
    sound: { voice: 'v6', pitch: 1.12, boost: 0.45, pops: 0.3 }, drivetrain: 'RWD',
    look: { spoiler: 'ducktail', wheelDesign: 'dish', finish: 'gloss', wheelColor: '#c9ccd2' },
    stats: {
      topSpeed: 85, accel: 17, brake: 31, grip: 7.6, driftGrip: 1.5, steerRate: 1.8, steerFalloff: 45, driftSteer: 1.55,
      driftEase: 0.7, nitroCapacity: 5.5, nitroAccel: 11.8, nitroTopSpeed: 17, bodyRoll: 0.75, gears: 5, mass: 1300,
    },
    body: {
      length: 4.45, width: 1.86, wheelbase: 2.52, axleShift: -0.04, wheelRadius: 0.33, wheelWidth: 0.27, track: 1.56,
      clearance: 0.13, noseH: 0.46, hoodH: 0.7, beltH: 0.84, deckH: 0.92, tailH: 0.96, roofH: 1.16,
      windshieldZ: 0.75, roofFrontZ: 0.05, roofRearZ: -0.55, rearGlassZ: -1.5, cabinWidth: 0.78,
      headlights: 'popup', taillights: 'full', exhaust: 'dual',
      style: { grille: 'slats', flare: 0.02, haunch: 0.04, tumblehome: 0.22, rearLouvres: true, sideIntake: true, caliper: 0xff3080, accent: 0xff3a6e },
    },
  },
];

/** Traffic body types (visual only; traffic is kinematic). */
export const TRAFFIC_BODIES: BodyShape[] = [
  // Sedan
  {
    length: 4.7, width: 1.8, wheelbase: 2.75, axleShift: 0, wheelRadius: 0.33, wheelWidth: 0.22, track: 1.55, clearance: 0.17,
    noseH: 0.7, hoodH: 0.9, beltH: 0.95, deckH: 1.0, tailH: 0.98, roofH: 1.45, windshieldZ: 0.85, roofFrontZ: 0.25, roofRearZ: -0.85,
    rearGlassZ: -1.45, cabinWidth: 0.85, headlights: 'slim', taillights: 'bar', exhaust: 'single',
  },
  // Kei/hatch
  {
    length: 3.6, width: 1.5, wheelbase: 2.35, axleShift: 0, wheelRadius: 0.29, wheelWidth: 0.18, track: 1.3, clearance: 0.16,
    noseH: 0.75, hoodH: 0.95, beltH: 0.98, deckH: 1.4, tailH: 1.45, roofH: 1.6, windshieldZ: 0.95, roofFrontZ: 0.45, roofRearZ: -1.55,
    rearGlassZ: -1.75, cabinWidth: 0.9, headlights: 'round', taillights: 'split', exhaust: 'single',
  },
  // Van / box truck
  {
    length: 5.4, width: 1.95, wheelbase: 3.2, axleShift: 0.1, wheelRadius: 0.36, wheelWidth: 0.24, track: 1.65, clearance: 0.22,
    noseH: 1.0, hoodH: 1.2, beltH: 1.25, deckH: 2.25, tailH: 2.25, roofH: 2.3, windshieldZ: 2.05, roofFrontZ: 1.6, roofRearZ: 1.3,
    rearGlassZ: 1.25, cabinWidth: 0.96, headlights: 'bar', taillights: 'split', exhaust: 'single',
  },
  // SUV
  {
    length: 4.8, width: 1.9, wheelbase: 2.85, axleShift: 0, wheelRadius: 0.38, wheelWidth: 0.25, track: 1.62, clearance: 0.24,
    noseH: 0.95, hoodH: 1.15, beltH: 1.2, deckH: 1.25, tailH: 1.3, roofH: 1.78, windshieldZ: 0.95, roofFrontZ: 0.35, roofRearZ: -1.9,
    rearGlassZ: -2.25, cabinWidth: 0.9, headlights: 'slim', taillights: 'bar', exhaust: 'single',
  },
];

export const TRAFFIC_COLORS = [0xd0d0d4, 0x202024, 0x8a8f98, 0x3a4a68, 0x6a1a1a, 0xe8e4dc, 0x1c3a2a, 0x4a3a2a];

export function getVehicleDef(id: string): VehicleDef {
  return VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
}
