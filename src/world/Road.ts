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

/**
 * Road layouts. 'open' = public road (ramps), 'closed' = clean race road, 'stunt' = kickers every chunk,
 * v1.2: 'drag' = dead straight and flat, 'circuit' / 'park' = closed loops that repeat lap after lap
 * (s keeps increasing; every lap re-uses the same centreline, so all systems work unchanged).
 */
export type RoadLayout = 'open' | 'closed' | 'stunt' | 'drag' | 'circuit' | 'park';

export interface RoadSample {
  s: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Terrain height under the road (y minus elevation). */
  terrainY: number;
  widthScale: number;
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
  private layout: RoadLayout;
  /** Loop length in metres for circuit / park layouts (a multiple of CHUNK_LENGTH), else 0. */
  readonly loopLength: number = 0;
  private loop: { x: Float64Array; z: Float64Array; h: Float64Array; y: Float64Array; n: number; turn: number } | null = null;

  constructor(seed: number, biome: BiomeId | null = null, layout: RoadLayout | string = 'open') {
    this.seed = seed;
    this.zones = new ZoneSequence(seed, biome);
    this.layout = layout as RoadLayout;
    if (layout === 'circuit' || layout === 'park') {
      this.loop = this.buildLoop(layout === 'park' ? 1400 : 2400, layout === 'park');
      this.loopLength = this.loop.n * STEP;
    }
    this.pushSample(0);
  }

  get isCircuit(): boolean { return this.layout === 'circuit'; }

  /** True for laid-out loops (circuit / park). */
  get isLoop(): boolean {
    return this.loop !== null;
  }

  /**
   * A smooth closed centreline: base curvature 2π/L plus zero-mean harmonics, closed exactly by a
   * small linear correction. Shapes with too-tight corners or parts closer than `minGap` are rejected.
   */
  private buildLoop(target: number, park: boolean) {
    const n = Math.round(target / CHUNK_LENGTH) * CHUNK_SAMPLES;
    const L = n * STEP;
    const k0 = (Math.PI * 2) / L;
    const minRadius = park ? 42 : 95;
    const minGap = park ? 95 : 170;
    let best: { x: Float64Array; z: Float64Array; h: Float64Array; y: Float64Array; n: number; turn: number } | null = null;
    for (let attempt = 0; attempt < 60; attempt++) {
      const rng = new Rng(this.seed * 31 + attempt * 7919);
      const terms: [number, number, number][] = [];
      for (let m = 2; m <= (park ? 6 : 5); m++) terms.push([m, k0 * rng.range(0.5, park ? 3.2 : 2.4) / Math.sqrt(m - 1), rng.range(0, Math.PI * 2)]);
      const x = new Float64Array(n + 1), z = new Float64Array(n + 1), h = new Float64Array(n + 1), y = new Float64Array(n);
      let heading = 0;
      for (let i = 0; i < n; i++) {
        const sm = (i + 0.5) * STEP;
        let k = k0;
        for (const [m, a, ph] of terms) k += a * Math.sin((Math.PI * 2 * m * sm) / L + ph);
        const h0 = heading;
        heading += k * STEP;
        const hm = (h0 + heading) / 2;
        x[i + 1] = x[i] + Math.sin(hm) * STEP;
        z[i + 1] = z[i] + Math.cos(hm) * STEP;
      }
      const gx = x[n] - x[0], gz = z[n] - z[0];
      for (let i = 0; i <= n; i++) { x[i] -= (gx * i) / n; z[i] -= (gz * i) / n; }
      // Headings from the corrected points (central differences, unwrapped).
      let prev = 0;
      for (let i = 0; i < n; i++) {
        const a = (i - 1 + n) % n, b = (i + 1) % n;
        let hh = Math.atan2(x[b] - x[a] + (b < a ? gx * 0 : 0), z[b] - z[a]);
        if (i > 0) hh = prev + Math.atan2(Math.sin(hh - prev), Math.cos(hh - prev));
        h[i] = prev = hh;
      }
      h[n] = h[0] + Math.PI * 2;
      // Validate: tightest corner and closest approach of non-neighbouring parts.
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const dh = Math.abs(h[(i + 2) % n] + (i + 2 >= n ? Math.PI * 2 : 0) - h[i]) / (2 * STEP);
        if (dh > 1 / minRadius) ok = false;
      }
      for (let i = 0; i < n && ok; i += 3) {
        for (let j = i + 3; j < n; j += 3) {
          const along = Math.min(j - i, n - (j - i)) * STEP;
          if (along < minGap * 2.2) continue;
          if (Math.hypot(x[i] - x[j], z[i] - z[j]) < minGap) { ok = false; break; }
        }
      }
      // Gentle periodic elevation (identical every lap).
      const e1 = rng.range(1, park ? 2 : 6), e2 = rng.range(0.5, park ? 1 : 3), p1 = rng.range(0, 6.3), p2 = rng.range(0, 6.3);
      for (let i = 0; i < n; i++) y[i] = e1 * Math.sin((Math.PI * 2 * i) / n + p1) + e2 * Math.sin((Math.PI * 4 * i) / n + p2);
      best = { x, z, h, y, n, turn: Math.PI * 2 };
      if (ok) break;
    }
    return best!;
  }

  get maxS(): number {
    return (this.baseIndex + this.samples.length - 1) * STEP;
  }
  get minS(): number {
    return this.baseIndex * STEP;
  }

  get backtrackLimit(): number {
    return this.minS > 0 ? this.minS + 2 * CHUNK_LENGTH : 0;
  }

  private pushSample(i: number): void {
    const s = i * STEP;
    const b = this.zones.blendAt(s, this.blend);
    if (this.loop) {
      // Loop layouts: the same centreline every lap; heading unwrapped so it stays continuous.
      const L = this.loop, k = ((i % L.n) + L.n) % L.n, lap = Math.floor(i / L.n);
      const y = L.y[k] + 0.5;
      this.samples.push({
        s, x: L.x[k], z: L.z[k], heading: L.h[k] + lap * L.turn, y, terrainY: y, elevation: 0, widthScale: b.widthScale,
        sideLeft: Math.min(b.sideLeft, 2), sideRight: Math.min(b.sideRight, 2), waterLeft: 0, waterRight: 0,
      });
      return;
    }
    const flat = this.layout === 'drag';
    const terrainY = flat ? 0 : b.hillAmp * fbm1D(this.seed + 7, s / b.hillScale);
    const bridge = (b.dominant === 'coastal' || b.dominant === 'mountain')
      ? 12 * smoothstep(0.2, 0.8, Math.sin(s * Math.PI * 2 / 1020)) * smoothstep(0.5, 1, b.weight) : 0;
    const district = b.dominant === 'city'
      ? 9 * smoothstep(0.4, 0.9, Math.sin(s * Math.PI * 2 / 1500)) * smoothstep(0.5, 1, b.weight) : 0;
    const elevation = flat ? 0 : b.elevation + bridge + district;
    const y0 = terrainY + elevation;
    this.samples.push({
      s, x: this.x, z: this.z, heading: this.heading, y: y0, terrainY, widthScale: b.widthScale,
      elevation, sideLeft: b.sideLeft, sideRight: b.sideRight,
      waterLeft: b.waterLeft, waterRight: b.waterRight,
    });
  }

  /** Generate samples (and chunk metadata) until maxS >= s. */
  ensure(s: number): void {
    while (this.maxS < s) {
      const i = this.baseIndex + this.samples.length;
      const sPrev = (i - 1) * STEP;
      const b = this.zones.blendAt(sPrev, this.blend);
      if (this.loop) {
        this.pushSample(i);
        if (i % CHUNK_SAMPLES === 0) this.buildChunkInfo(i / CHUNK_SAMPLES - 1);
        continue;
      }
      let k = this.layout === 'drag' ? 0 : b.curvature * fbm1D(this.seed + 3, sPrev / b.curveScale) * 1.6;
      // Keep the road roughly travelling along +Z so it can never loop back on itself.
      k *= smoothstep(50, 220, sPrev);
      k -= this.heading * 0.0009;
      if (Math.abs(this.heading) > 1.1) k -= Math.sign(this.heading) * 0.004;
      const h0 = this.heading;
      this.heading = clamp(this.heading + k * STEP, -1.34, 1.34);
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
    // Loops repeat the same chunk every lap (same props, same signs).
    const cc = this.loop ? c % (this.loop.n / CHUNK_SAMPLES) : c;
    const rng = new Rng(this.seed * 7919 + cc * 104729);
    const startSample = this.sampleIndex(c * CHUNK_LENGTH);
    const elevated = this.samples[startSample].elevation > 6 && this.samples[startSample + CHUNK_SAMPLES].elevation > 6;
    const prev = this.chunks.get(c - 1);
    // Tunnels come in runs of 1–3 chunks and never on elevated sections or the first km.
    let tunnel = false;
    if (biome === 'tunnels' && !elevated && c % 6 !== 2 && c % 6 !== 3) {
      tunnel = this.zones.biomeAt(c * CHUNK_LENGTH) === biome && this.zones.biomeAt((c + 1) * CHUNK_LENGTH) === biome;
    } else if (biome !== 'tunnels' && !elevated && c > 4 && (this.layout === 'open' || this.layout === 'closed')) {
      if (prev?.tunnel) tunnel = rng.chance(0.45);
      else tunnel = rng.chance(def.tunnelChance);
      // Tunnels need the whole chunk to share a biome (no half-blended sides).
      if (this.zones.biomeAt(c * CHUNK_LENGTH) !== biome || this.zones.biomeAt((c + 1) * CHUNK_LENGTH) !== biome) tunnel = false;
    }
    let ramp: Ramp | null = null;
    // The park (gymkhana / survival) has a kicker in every third chunk, identical every lap.
    const parkRamp = this.layout === 'park' && cc % 3 === 1;
    if (!tunnel && (parkRamp || this.layout === 'stunt' || (this.layout === 'open' && biome !== 'motorsport' && c > 2 && rng.chance(def.rampChance)))) {
      const s0 = c * CHUNK_LENGTH + rng.range(60, 140);
      const wide = this.layout === 'stunt' || rng.chance(0.3);
      ramp = { s0, length: 24, height: rng.range(1.8, 2.8), dMin: wide ? -LANE_WIDTH * 2 : -LANE_WIDTH, dMax: wide ? LANE_WIDTH * 2 : LANE_WIDTH };
      this.ramps.push(ramp);
    }
    const gantryS = !tunnel && rng.chance(def.signs) ? c * CHUNK_LENGTH + rng.range(20, 60) : -1;
    this.chunks.set(c, { index: c, biome, tunnel, elevated, ramp, gantryS, seed: hashFloat(this.seed, cc) * 1e9 });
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
    const drop = Math.floor(s / CHUNK_LENGTH) * CHUNK_SAMPLES - this.baseIndex;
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
  sampleField(s: number, field: 'elevation' | 'terrainY' | 'waterLeft' | 'waterRight' | 'widthScale'): number {
    const i = this.sampleIndex(s);
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const t = clamp((s - a.s) / STEP, 0, 1);
    return a[field] + (b[field] - a[field]) * t;
  }

  widthScaleAt(s: number): number {
    return this.sampleField(s, 'widthScale');
  }

  barrierAt(s: number): number {
    return BARRIER * this.widthScaleAt(s);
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
    s = Math.max(s, this.backtrackLimit);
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
