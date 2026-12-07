/**
 * Deterministic seeded random utilities. All procedural generation must go
 * through these so that a given seed always produces the same world.
 */

/** Integer hash (32-bit). */
export function hash32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Hash two integers (seed + index) to a float in [0,1). */
export function hashFloat(seed: number, i: number): number {
  return hash32(hash32(seed) ^ Math.imul(i | 0, 0x9e3779b1)) / 4294967296;
}

/** Mulberry32 PRNG. */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

/** Smooth 1D value noise in [-1,1], deterministic per seed. */
export function noise1D(seed: number, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hashFloat(seed, i) * 2 - 1;
  const b = hashFloat(seed, i + 1) * 2 - 1;
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

/** Fractal 1D noise (2 octaves). */
export function fbm1D(seed: number, x: number): number {
  return noise1D(seed, x) * 0.7 + noise1D(seed + 101, x * 2.13) * 0.3;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential damping factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
