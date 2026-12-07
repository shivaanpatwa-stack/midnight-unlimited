/**
 * The endless road centreline. Generated deterministically from a seed in
 * fixed 4 m samples, grouped into 200 m chunks. Coordinates here are ABSOLUTE
 * (float64); renderers subtract the floating origin before uploading to the GPU.
 *
 * Conventions: heading h -> forward = (sin h, 0, cos h), right = (-cos h, 0, sin h).
 * Lateral offset d > 0 is to the right of the direction of travel.
 */
import { Rng, clamp, fbm1D, hashFloat, smoothstep } from '../core/rng';
import { BIOMES, ZoneSequence, makeBlend, type BiomeId, type BlendedBiome } from './Biomes';

export const STEP = 4;
export const CHUNK_SAMPLES = 50;
export const CHUNK_LENGTH = STEP * CHUNK_SAMPLES; // 200 m
export const LANE_WIDTH = 3.6;
export const LANES = [-1.5 * LANE_WIDTH, -0.5 * LANE_WIDTH, 0.5 * LANE_WIDTH, 1.5 * LANE_WIDTH];
export const ROAD_HALF = 2 * LANE_WIDTH + 1.4; // asphalt half width incl. shoulder
export const BARRIER = ROAD_HALF + 0.3; // lateral position of barriers

export interface RoadSample {
  s: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Terrain height under the road (y minus elevation). */
  terrainY: number;
  elevation: number;
  sideLeft: number;
  sideRight: number;
  waterLeft: number;
  waterRight: number;
}

export interface Ramp {
  s0: number;
  length: number;
  height: number;
  dMin: number;
  dMax: number;
}

export interface ChunkInfo {
  index: number;
  biome: BiomeId;
  tunnel: boolean;
  elevated: boolean;
  ramp: Ramp | null;
  /** Overhead sign gantry position (m along road), or -1. */
  gantryS: number;
  seed: number;
}

export interface RoadPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  slope: number;
}

export class Road {
  readonly seed: number;
  readonly zones: ZoneSequence;
  /** samples[i - baseIndex] has s = i * STEP. */
  private samples: RoadSample[] = [];
  private baseIndex = 0;
  private chunks = new Map<number, ChunkInfo>();
  ramps: Ramp[] = [];
  private blend: BlendedBiome = makeBlend();
  private heading = 0;
  private x = 0;
  private z = 0;
  private layout: string;

  constructor(seed: number, biome: BiomeId | null = null, layout = 'open') {
    this.seed = seed;
    this.zones = new ZoneSequence(seed, biome);
    this.layout = layout;
    this.pushSample(0);
  }

  get maxS(): number {
    return (this.baseIndex + this.samples.length - 1) * STEP;
  }
  get minS(): number {
    return this.baseIndex * STEP;
  }

  private pushSample(i: number): void {
    const s = i * STEP;
    const b = this.zones.blendAt(s, this.blend);
    const y0 = b.hillAmp * fbm1D(this.seed + 7, s / b.hillScale) + b.elevation;
    this.samples.push({
      s, x: this.x, z: this.z, heading: this.heading, y: y0, terrainY: y0 - b.elevation,
      elevation: b.elevation, sideLeft: b.sideLeft, sideRight: b.sideRight,
      waterLeft: b.waterLeft, waterRight: b.waterRight,
    });
  }

  /** Generate samples (and chunk metadata) until maxS >= s. */
  ensure(s: number): void {
    while (this.maxS < s) {
      const i = this.baseIndex + this.samples.length;
      const sPrev = (i - 1) * STEP;
      const b = this.zones.blendAt(sPrev, this.blend);
      let k = b.curvature * fbm1D(this.seed + 3, sPrev / b.curveScale) * 1.6;
      // Keep the road roughly travelling along +Z so it can never loop back on itself.
      k *= smoothstep(50, 220, sPrev);
      k -= this.heading * 0.0009;
      if (Math.abs(this.heading) > 1.1) k -= Math.sign(this.heading) * 0.004;
      const h0 = this.heading;
      this.heading += k * STEP;
      const hm = (h0 + this.heading) * 0.5;
      this.x += Math.sin(hm) * STEP;
      this.z += Math.cos(hm) * STEP;
      this.pushSample(i);
      if (i % CHUNK_SAMPLES === 0) this.buildChunkInfo(i / CHUNK_SAMPLES - 1);
    }
  }

  private buildChunkInfo(c: number): void {
    const sMid = (c + 0.5) * CHUNK_LENGTH;
    const biome = this.zones.biomeAt(sMid);
    const def = BIOMES[biome];
    const rng = new Rng(this.seed * 7919 + c * 104729);
    const startSample = this.sampleIndex(c * CHUNK_LENGTH);
    const elevated = this.samples[startSample].elevation > 6 && this.samples[startSample + CHUNK_SAMPLES].elevation > 6;
    const prev = this.chunks.get(c - 1);
    // Tunnels come in runs of 1–3 chunks and never on elevated sections or the first km.
    let tunnel = false;
    if (!elevated && c > 4 && this.layout !== 'stunt') {
      if (prev?.tunnel) tunnel = rng.chance(0.45);
      else tunnel = rng.chance(def.tunnelChance);
      // Tunnels need the whole chunk to share a biome (no half-blended sides).
      if (this.zones.biomeAt(c * CHUNK_LENGTH) !== biome || this.zones.biomeAt((c + 1) * CHUNK_LENGTH) !== biome) tunnel = false;
    }
    let ramp: Ramp | null = null;
    if (!tunnel && (this.layout === 'stunt' || (this.layout === 'open' && c > 2 && rng.chance(def.rampChance)))) {
      const s0 = c * CHUNK_LENGTH + rng.range(60, 140);
      const wide = this.layout === 'stunt' || rng.chance(0.3);
      ramp = { s0, length: 24, height: rng.range(1.8, 2.8), dMin: wide ? -LANE_WIDTH * 2 : -LANE_WIDTH, dMax: wide ? LANE_WIDTH * 2 : LANE_WIDTH };
      this.ramps.push(ramp);
    }
    const gantryS = !tunnel && rng.chance(def.signs) ? c * CHUNK_LENGTH + rng.range(20, 60) : -1;
    this.chunks.set(c, { index: c, biome, tunnel, elevated, ramp, gantryS, seed: hashFloat(this.seed, c) * 1e9 });
  }

  chunkInfo(c: number): ChunkInfo {
    this.ensure((c + 1) * CHUNK_LENGTH + STEP);
    return this.chunks.get(c)!;
  }

  private sampleIndex(s: number): number {
    return clamp(Math.floor(s / STEP) - this.baseIndex, 0, this.samples.length - 2);
  }

  getSample(i: number): RoadSample {
    return this.samples[clamp(i - this.baseIndex, 0, this.samples.length - 1)];
  }

  /** Drop samples/metadata behind s to bound memory. */
  prune(s: number): void {
    const drop = Math.floor(s / STEP) - this.baseIndex;
    if (drop > 400) {
      this.samples.splice(0, drop);
      this.baseIndex += drop;
      const minChunk = Math.floor(this.minS / CHUNK_LENGTH) - 1;
      for (const k of this.chunks.keys()) if (k < minChunk) this.chunks.delete(k);
      this.ramps = this.ramps.filter((r) => r.s0 + r.length > this.minS);
      this.zones.prune(this.minS);
    }
  }

  /** Interpolated road frame at distance s. */
  pointAt(s: number, out: RoadPoint): RoadPoint {
    this.ensure(s + STEP);
    const i = this.sampleIndex(s);
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const t = clamp((s - a.s) / STEP, 0, 1);
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.heading = a.heading + (b.heading - a.heading) * t;
    out.fx = Math.sin(out.heading);
    out.fz = Math.cos(out.heading);
    out.rx = -out.fz;
    out.rz = out.fx;
    out.slope = (b.y - a.y) / STEP;
    return out;
  }

  /** Interpolated sample field. */
  sampleField(s: number, field: 'elevation' | 'terrainY' | 'waterLeft' | 'waterRight'): number {
    const i = this.sampleIndex(s);
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const t = clamp((s - a.s) / STEP, 0, 1);
    return a[field] + (b[field] - a[field]) * t;
  }

  private tmp: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };

  /**
   * Project a world XZ position onto the road. Returns road distance s and
   * lateral offset d. `hintS` should be the previous result for stability.
   */
  project(x: number, z: number, hintS: number, out: { s: number; d: number }): { s: number; d: number } {
    let s = hintS;
    const p = this.tmp;
    for (let iter = 0; iter < 4; iter++) {
      this.pointAt(s, p);
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.fx + dz * p.fz;
      s += along;
      if (Math.abs(along) < 0.01) break;
    }
    s = Math.max(s, this.minS);
    this.pointAt(s, p);
    out.s = s;
    out.d = (x - p.x) * p.rx + (z - p.z) * p.rz;
    return out;
  }

  /** Ramp height contribution at (s, d). */
  rampHeight(s: number, d: number): number {
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (s >= r.s0 && s <= r.s0 + r.length && d >= r.dMin && d <= r.dMax) {
        const t = (s - r.s0) / r.length;
        // Slightly concave kicker profile.
        return r.height * (t * 0.55 + t * t * 0.45);
      }
    }
    return 0;
  }

  /** Drivable surface height at (s, d). */
  surfaceHeight(s: number, d: number): number {
    this.pointAt(s, this.tmp);
    return this.tmp.y + this.rampHeight(s, d);
  }

  /** Ramp ahead within `range` metres in lateral band, for AI avoidance. */
  rampAhead(s: number, range: number, d: number): Ramp | null {
    for (const r of this.ramps) {
      if (r.s0 + r.length > s && r.s0 < s + range && d >= r.dMin - 1.2 && d <= r.dMax + 1.2) return r;
    }
    return null;
  }

  /** Side terrain height at lateral offset |d| beyond the road edge. */
  static sideProfile(sample: RoadSample, side: -1 | 1, dist: number): number {
    const rise = side < 0 ? sample.sideLeft : sample.sideRight;
    const t = smoothstep(4, 110, dist);
    return sample.terrainY + rise * t;
  }
}
