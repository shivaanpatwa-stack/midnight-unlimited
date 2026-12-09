import type { BiomeId } from './Biomes';

interface RouteArt {
  sky: number;
  haze: number;
  rail: number;
  groundLift: number;
}

// Each treatment is blended at zone boundaries. The road and collision data live in Biomes.
export const ROUTE_ART: Record<BiomeId, RouteArt> = {
  highway: { sky: 0x111731, haze: 0x766042, rail: 0xe89c55, groundLift: 0.85 },
  mountain: { sky: 0x101b31, haze: 0x526b8f, rail: 0xadc8e9, groundLift: 1.1 },
  city: { sky: 0x21142d, haze: 0x934064, rail: 0xf4836e, groundLift: 1.18 },
  industrial: { sky: 0x201b21, haze: 0x875335, rail: 0xf3ae67, groundLift: 1.12 },
  expressway: { sky: 0x0d203e, haze: 0x47758d, rail: 0x85c9e8, groundLift: 1.1 },
  coastal: { sky: 0x0c2033, haze: 0x437b90, rail: 0xc7dabc, groundLift: 1.19 },
  forest: { sky: 0x0b221f, haze: 0x4e7468, rail: 0xa2bb82, groundLift: 1.31 },
  desert: { sky: 0x301926, haze: 0x9d624d, rail: 0xf0a975, groundLift: 1.05 },
  snow: { sky: 0x172641, haze: 0x739bbb, rail: 0xd0eaff, groundLift: 1.08 },
  cyberpunk: { sky: 0x1c1238, haze: 0x8559b5, rail: 0x7dddf3, groundLift: 1.14 },
  tunnels: { sky: 0x0c1b2d, haze: 0x57787d, rail: 0x9dd5db, groundLift: 0.9 },
  motorsport: { sky: 0x1b243b, haze: 0x687a9c, rail: 0xf37c87, groundLift: 1.18 },
};
