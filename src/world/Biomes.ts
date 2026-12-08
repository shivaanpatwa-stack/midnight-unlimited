/**
 * Data-driven environment ("biome") definitions. Continuous parameters
 * (curvature, hills, elevation, fog, side terrain) are blended across zone
 * boundaries so environments flow into each other instead of popping.
 */
import { Rng, lerp, smoothstep } from '../core/rng';

export type BiomeId = 'highway' | 'mountain' | 'city' | 'industrial' | 'expressway' | 'coastal' | 'forest' | 'desert' | 'snow' | 'cyberpunk' | 'tunnels' | 'motorsport';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  /** Peak road curvature (rad / m). */
  curvature: number;
  /** Wavelength of curvature noise (m). */
  curveScale: number;
  widthScale: number;
  hillAmp: number;
  hillScale: number;
  /** Road height above local terrain (m). >6 = elevated with pillars. */
  elevation: number;
  /** Terrain height change at ~100m to the left / right of the road. Negative = drops away. */
  sideLeft: number;
  sideRight: number;
  water: 'none' | 'left' | 'right' | 'both';
  fogColor: number;
  fogDensity: number;
  ambient: number;
  tunnelChance: number;
  rampChance: number;
  buildings: number; // 0..1 density
  buildingHeight: [number, number];
  trees: number; // 0..1
  streetlightSpacing: number; // m, 0 = none
  neon: number; // 0..1 neon sign density
  skyline: number; // 0..1 distant city skyline visibility
  mountains: number; // 0..1 distant mountain silhouette visibility
  signs: number; // overhead gantry chance per chunk
  groundColor: number;
  lightColor: number; // streetlight color
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  highway: {
    id: 'highway', widthScale: 1, name: 'Wangan Highway', curvature: 0.0035, curveScale: 520, hillAmp: 6, hillScale: 600,
    elevation: 0, sideLeft: 2, sideRight: 2, water: 'none', fogColor: 0x0b0f24, fogDensity: 0.0024, ambient: 1,
    tunnelChance: 0.05, rampChance: 0.35, buildings: 0.15, buildingHeight: [8, 30], trees: 0.25,
    streetlightSpacing: 48, neon: 0.1, skyline: 0.8, mountains: 0.3, signs: 0.45, groundColor: 0x10131c, lightColor: 0xffb46b,
  },
  mountain: {
    id: 'mountain', widthScale: 0.9, name: 'Hoshimine Alpine Pass', curvature: 0.016, curveScale: 190, hillAmp: 26, hillScale: 420,
    elevation: 0, sideLeft: 38, sideRight: -30, water: 'none', fogColor: 0x0a0c1c, fogDensity: 0.0032, ambient: 0.8,
    tunnelChance: 0.28, rampChance: 0.1, buildings: 0, buildingHeight: [4, 8], trees: 0.75,
    streetlightSpacing: 0, neon: 0, skyline: 0.15, mountains: 1, signs: 0.05, groundColor: 0x0d1210, lightColor: 0xffc890,
  },
  city: {
    id: 'city', widthScale: 1, name: 'Kogane Neon District', curvature: 0.006, curveScale: 300, hillAmp: 3, hillScale: 500,
    elevation: 0, sideLeft: 0, sideRight: 0, water: 'none', fogColor: 0x15182c, fogDensity: 0.0028, ambient: 1.2,
    tunnelChance: 0.12, rampChance: 0.15, buildings: 1, buildingHeight: [18, 90], trees: 0,
    streetlightSpacing: 32, neon: 0.66, skyline: 1, mountains: 0, signs: 0.6, groundColor: 0x14121a, lightColor: 0xfff0e0,
  },
  industrial: {
    id: 'industrial', widthScale: 1.04, name: 'Bayside Industrial', curvature: 0.005, curveScale: 360, hillAmp: 2, hillScale: 500,
    elevation: 0, sideLeft: 0, sideRight: 0, water: 'none', fogColor: 0x14130f, fogDensity: 0.003, ambient: 0.9,
    tunnelChance: 0.05, rampChance: 0.45, buildings: 0.7, buildingHeight: [10, 26], trees: 0,
    streetlightSpacing: 40, neon: 0.25, skyline: 0.6, mountains: 0.2, signs: 0.3, groundColor: 0x15140f, lightColor: 0xffa040,
  },
  expressway: {
    id: 'expressway', widthScale: 1.07, name: 'Shuto Expressway', curvature: 0.0075, curveScale: 280, hillAmp: 4, hillScale: 500,
    elevation: 14, sideLeft: 0, sideRight: 0, water: 'none', fogColor: 0x101728, fogDensity: 0.0022, ambient: 1.1,
    tunnelChance: 0, rampChance: 0.3, buildings: 0.85, buildingHeight: [20, 70], trees: 0,
    streetlightSpacing: 36, neon: 0.6, skyline: 1, mountains: 0.1, signs: 0.55, groundColor: 0x121018, lightColor: 0xfff4e6,
  },
  coastal: {
    id: 'coastal', widthScale: 0.96, name: 'Moonwake Coast', curvature: 0.0065, curveScale: 340, hillAmp: 5, hillScale: 450,
    elevation: 5, sideLeft: 26, sideRight: -19, water: 'right', fogColor: 0x0a1426, fogDensity: 0.0021, ambient: 0.9,
    tunnelChance: 0.12, rampChance: 0.25, buildings: 0.05, buildingHeight: [6, 14], trees: 0.3,
    streetlightSpacing: 52, neon: 0.05, skyline: 0.4, mountains: 0.8, signs: 0.15, groundColor: 0x10140f, lightColor: 0xffc47a,
  },
  forest: {
    id: 'forest', widthScale: 0.9, name: 'Cedar Forest', curvature: 0.01, curveScale: 240, hillAmp: 12, hillScale: 380,
    elevation: 0, sideLeft: 8, sideRight: 6, water: 'none', fogColor: 0x070d10, fogDensity: 0.0036, ambient: 0.7,
    tunnelChance: 0.08, rampChance: 0.15, buildings: 0, buildingHeight: [4, 6], trees: 1,
    streetlightSpacing: 0, neon: 0, skyline: 0.1, mountains: 0.7, signs: 0.05, groundColor: 0x0b120b, lightColor: 0xffc890,
  },
  desert: {
    id: 'desert', name: 'Copper Basin', widthScale: 1.06, curvature: 0.0042, curveScale: 490, hillAmp: 12, hillScale: 660,
    elevation: 0, sideLeft: 13, sideRight: 8, water: 'none', fogColor: 0x2b1920, fogDensity: 0.0017, ambient: 1.2,
    tunnelChance: 0, rampChance: 0.12, buildings: 0, buildingHeight: [3, 9], trees: 0,
    streetlightSpacing: 86, neon: 0, skyline: 0, mountains: 1, signs: 0.1, groundColor: 0xa27852, lightColor: 0xffb86f,
  },
  snow: {
    id: 'snow', name: 'Whiteglass Range', widthScale: 0.94, curvature: 0.009, curveScale: 310, hillAmp: 28, hillScale: 490,
    elevation: 0, sideLeft: 25, sideRight: 4, water: 'none', fogColor: 0x25334c, fogDensity: 0.003, ambient: 1.13,
    tunnelChance: 0.08, rampChance: 0, buildings: 0, buildingHeight: [4, 8], trees: 0.65,
    streetlightSpacing: 58, neon: 0, skyline: 0, mountains: 1, signs: 0.1, groundColor: 0xbfcddb, lightColor: 0xb8d8ff,
  },
  cyberpunk: {
    id: 'cyberpunk', name: 'New Meridian', widthScale: 1.08, curvature: 0.007, curveScale: 290, hillAmp: 5, hillScale: 550,
    elevation: 10, sideLeft: 0, sideRight: 0, water: 'none', fogColor: 0x201431, fogDensity: 0.0031, ambient: 1.2,
    tunnelChance: 0, rampChance: 0.08, buildings: 1, buildingHeight: [35, 125], trees: 0,
    streetlightSpacing: 32, neon: 1, skyline: 1, mountains: 0, signs: 0.4, groundColor: 0x212136, lightColor: 0x90c9ff,
  },
  tunnels: {
    id: 'tunnels', name: 'Undercity Link', widthScale: 0.95, curvature: 0.0051, curveScale: 290, hillAmp: 10, hillScale: 530,
    elevation: 0, sideLeft: 14, sideRight: 14, water: 'none', fogColor: 0x101b26, fogDensity: 0.003, ambient: 0.83,
    tunnelChance: 1, rampChance: 0, buildings: 0, buildingHeight: [3, 8], trees: 0.2,
    streetlightSpacing: 44, neon: 0, skyline: 0.3, mountains: 0.25, signs: 0.7, groundColor: 0x343742, lightColor: 0xb9ddf4,
  },
  motorsport: {
    id: 'motorsport', name: 'Vesper Raceway', widthScale: 1.14, curvature: 0.005, curveScale: 350, hillAmp: 5, hillScale: 450,
    elevation: 0, sideLeft: 0, sideRight: 0, water: 'none', fogColor: 0x171d32, fogDensity: 0.0022, ambient: 1.14,
    tunnelChance: 0, rampChance: 0, buildings: 0, buildingHeight: [3, 12], trees: 0,
    streetlightSpacing: 32, neon: 0, skyline: 0.15, mountains: 0.45, signs: 0, groundColor: 0x3a5137, lightColor: 0xeff5ff,
  },
};

/** Which environments can follow which, so transitions make geographic sense. */
const NEXT: Record<BiomeId, BiomeId[]> = {
  highway: ['city', 'industrial', 'forest', 'coastal', 'expressway', 'mountain', 'desert'],
  mountain: ['forest', 'snow', 'coastal'],
  city: ['expressway', 'industrial', 'cyberpunk', 'tunnels'],
  industrial: ['highway', 'city', 'coastal', 'expressway'],
  expressway: ['city', 'highway', 'industrial', 'coastal'],
  coastal: ['highway', 'forest', 'mountain', 'industrial'],
  forest: ['mountain', 'highway', 'coastal', 'snow'],
  desert: ['highway', 'industrial', 'mountain'],
  snow: ['mountain', 'forest'],
  cyberpunk: ['tunnels', 'city', 'expressway'],
  tunnels: ['city', 'industrial', 'cyberpunk'],
  motorsport: ['highway'],
};

export interface Zone {
  biome: BiomeId;
  /** Start distance along road (m). */
  start: number;
  end: number;
}

/** Blendable numeric fields. */
export interface BlendedBiome {
  curvature: number;
  curveScale: number;
  widthScale: number;
  hillAmp: number;
  hillScale: number;
  elevation: number;
  sideLeft: number;
  sideRight: number;
  waterLeft: number;
  waterRight: number;
  fogDensity: number;
  ambient: number;
  dominant: BiomeId;
  secondary: BiomeId;
  weight: number; // weight of dominant
}

export const TRANSITION = 220; // m

/** Deterministic sequence of biome zones along the road. */
export class ZoneSequence {
  zones: Zone[] = [];
  private seed: number;
  private zoneOffset = 0;

  constructor(seed: number, fixed: BiomeId | null = null) {
    this.seed = seed;
    const rng = new Rng(seed ^ 0x5151);
    // Always start on a forgiving highway.
    this.zones.push({ biome: fixed ?? 'highway', start: -Infinity, end: fixed ? Infinity : 1000 + rng.int(0, 3) * 200 });
  }

  private extendTo(s: number): void {
    while (this.zones[this.zones.length - 1].end < s + TRANSITION) {
      const last = this.zones[this.zones.length - 1];
      const rng = new Rng(this.seed * 31 + (this.zoneOffset + this.zones.length) * 977);
      const options = NEXT[last.biome];
      // Avoid immediately returning to the biome before the last one.
      const prev = this.zones.length > 1 ? this.zones[this.zones.length - 2].biome : null;
      let biome = rng.pick(options);
      if (biome === prev && options.length > 1) biome = rng.pick(options);
      const length = 200 * rng.int(5, 9);
      this.zones.push({ biome, start: last.end, end: last.end + length });
    }
  }

  prune(s: number): void {
    if (this.zones.length < 8) return;
    const drop = Math.max(0, this.zoneIndexAt(s) - 2);
    this.zones.splice(0, drop);
    this.zoneOffset += drop;
  }

  zoneIndexAt(s: number): number {
    this.extendTo(s);
    // Zones are few; search from the end (queries are mostly near the frontier).
    for (let i = this.zones.length - 1; i >= 0; i--) if (s >= this.zones[i].start) return i;
    return 0;
  }

  biomeAt(s: number): BiomeId {
    return this.zones[this.zoneIndexAt(s)].biome;
  }

  blendAt(s: number, out: BlendedBiome): BlendedBiome {
    const i = this.zoneIndexAt(s);
    const z = this.zones[i];
    let a: BiomeDef = BIOMES[z.biome];
    let b: BiomeDef = a;
    let w = 1;
    if (i > 0 && s < z.start + TRANSITION * 0.5) {
      b = BIOMES[this.zones[i - 1].biome];
      w = smoothstep(z.start - TRANSITION * 0.5, z.start + TRANSITION * 0.5, s);
    } else if (s > z.end - TRANSITION * 0.5) {
      b = BIOMES[this.zones[i + 1].biome];
      w = 1 - smoothstep(z.end - TRANSITION * 0.5, z.end + TRANSITION * 0.5, s);
    }
    const m = (k: keyof BiomeDef) => lerp(b[k] as number, a[k] as number, w);
    out.curvature = m('curvature');
    out.curveScale = m('curveScale');
    out.widthScale = m('widthScale');
    out.hillAmp = m('hillAmp');
    out.hillScale = m('hillScale');
    out.elevation = m('elevation');
    out.sideLeft = m('sideLeft');
    out.sideRight = m('sideRight');
    out.fogDensity = m('fogDensity');
    out.ambient = m('ambient');
    const wl = (d: BiomeDef) => (d.water === 'left' || d.water === 'both' ? 1 : 0);
    const wr = (d: BiomeDef) => (d.water === 'right' || d.water === 'both' ? 1 : 0);
    out.waterLeft = lerp(wl(b), wl(a), w);
    out.waterRight = lerp(wr(b), wr(a), w);
    out.dominant = w >= 0.5 ? a.id : b.id;
    out.secondary = w >= 0.5 ? b.id : a.id;
    out.weight = Math.max(w, 1 - w);
    return out;
  }
}

export function makeBlend(): BlendedBiome {
  return {
    curvature: 0, curveScale: 300, widthScale: 1, hillAmp: 0, hillScale: 400, elevation: 0, sideLeft: 0, sideRight: 0,
    waterLeft: 0, waterRight: 0, fogDensity: 0.002, ambient: 1, dominant: 'highway', secondary: 'highway', weight: 1,
  };
}
