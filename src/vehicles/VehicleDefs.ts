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
  headlights: 'slim' | 'round' | 'popup' | 'bar';
  taillights: 'bar' | 'round' | 'split';
  hoodScoop?: boolean;
  exhaust: 'single' | 'dual' | 'quad' | 'center';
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
}

export interface VehicleDef {
  id: string;
  name: string;
  archetype: 'tuner' | 'drift' | 'supercar' | 'muscle' | 'traffic';
  description: string;
  stats: HandlingStats;
  body: BodyShape;
  defaultColor: number;
  price: number;
  unlockLevel: number;
  /** Optional bundled GLB, path relative to the site base (e.g. 'models/car.glb'). */
  model?: { url: string; scale: number; rotationY: number; yOffset: number; license: string };
}

export const VEHICLES: VehicleDef[] = [
  {
    id: 'kaze-gt',
    name: 'Kaze GT-R34X',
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
    id: 'hachi-s',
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
    id: 'volante-r',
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
    id: 'ironclad-69',
    name: 'Ironclad 69 SS',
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
    id: 'vesper-rs', name: 'Vesper RS', archetype: 'tuner', defaultColor: 0x5d947d, price: 4200, unlockLevel: 2,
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
    id: 'meridian-z', name: 'Meridian Z', archetype: 'drift', defaultColor: 0xdc794b, price: 5200, unlockLevel: 3,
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
    id: 'nocturne-gt', name: 'Nocturne GT', archetype: 'supercar', defaultColor: 0x8d78ad, price: 7000, unlockLevel: 3,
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
    id: 'ion-r9', name: 'Ion R9', archetype: 'supercar', defaultColor: 0x59b4c4, price: 11500, unlockLevel: 5,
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
