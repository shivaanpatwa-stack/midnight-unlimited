/**
 * Procedural car body surfaces.
 *
 * The body is a loft: a cross-section ring is evaluated at many points along
 * the car's length from smooth profile curves (monotone cubic splines through
 * the BodyShape heights), so panels are curved rather than faceted. Wheel
 * arches are real openings with dark wheel wells, fenders swell around the
 * wheels, the plan view has rounded corners and the greenhouse has tumblehome.
 *
 * Geometry groups split the shell into materials without extra meshes:
 *   body:       0 = paint, 1 = dark underbody / wheel wells
 *   greenhouse: 0 = glass, 1 = paint (pillars), 2 = roof (secondary), 3 = black trim
 */
import * as THREE from 'three';
import type { BodyShape, BodyStyle } from './VehicleDefs';

// ---------------------------------------------------------------- curves

/** Monotone cubic (Fritsch–Carlson) interpolation through sorted knots. */
export function smoothCurve(input: [number, number][]): (x: number) => number {
  const k = [...input].sort((a, b) => a[0] - b[0]);
  // Merge knots that are too close together.
  const pts: [number, number][] = [];
  for (const p of k) {
    const last = pts[pts.length - 1];
    if (last && p[0] - last[0] < 0.02) last[1] = (last[1] + p[1]) / 2;
    else pts.push([p[0], p[1]]);
  }
  const n = pts.length;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

const smoothstep = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

// ---------------------------------------------------------------- sampler

/** Analytic description of a body: heights and widths as functions of z (+ forward). */
export class BodySampler {
  readonly b: BodyShape;
  readonly st: Required<Pick<BodyStyle, 'flare' | 'haunch' | 'tumblehome' | 'doors'>>;
  readonly L2: number;
  readonly zF: number;
  readonly zR: number;
  readonly R: number;
  /** Arch opening radius. */
  readonly Ra: number;
  readonly top: (z: number) => number;
  readonly roofLine: (z: number) => number;
  /** Door / hood / trunk seam positions used by the paint shader. */
  readonly seams: { doorF: number; doorM: number; doorR: number; hood: number; trunk: number; bPillar: number };

  constructor(b: BodyShape) {
    this.b = b;
    const s = b.style ?? {};
    this.st = { flare: s.flare ?? 0.02, haunch: s.haunch ?? 0.03, tumblehome: s.tumblehome ?? 0.18, doors: s.doors ?? 2 };
    this.L2 = b.length / 2;
    this.zF = b.axleShift + b.wheelbase / 2;
    this.zR = b.axleShift - b.wheelbase / 2;
    this.R = b.wheelRadius;
    this.Ra = b.wheelRadius + 0.07;
    const L2 = this.L2;

    // Centre-line top of the body (hood, cowl, beltline under the glass, deck, tail).
    const knots: [number, number][] = [
      [-L2, b.tailH - 0.17], [-L2 + 0.05, b.tailH - 0.05], [-L2 + 0.17, b.tailH],
      [L2 - 0.18, b.noseH], [L2 - 0.06, b.noseH - 0.06], [L2, b.noseH - 0.19],
      [b.windshieldZ + 0.02, b.hoodH],
    ];
    if (b.rearGlassZ - (-L2 + 0.17) > 0.12) knots.push([b.rearGlassZ - 0.02, b.deckH]);
    const hoodMid = (b.windshieldZ + L2 - 0.18) / 2;
    if (L2 - 0.18 - b.windshieldZ > 0.4) knots.push([hoodMid, b.hoodH + (b.noseH - b.hoodH) * 0.45 + 0.012]);
    const mid = (b.roofFrontZ + b.roofRearZ) / 2;
    if (mid > b.rearGlassZ + 0.12 && mid < b.windshieldZ - 0.12) knots.push([mid, b.beltH]);
    const baseTop = smoothCurve(knots);
    // Keep the hood / deck within ~14 cm of the fender crowns so low cars get sculpted
    // fenders rather than a deep valley between them.
    this.top = (z: number) => {
      const t = baseTop(z);
      const crown = this.crown(z);
      const endFade = 1 - smoothstep(Math.abs(z), this.L2 - 0.35, this.L2);
      return crown > 0 ? smax(t, (crown - 0.14) * endFade + t * (1 - endFade), 0.06) : t;
    };

    // Side profile of the greenhouse: windshield, roof and rear glass, slightly bowed.
    const wsBase = this.top(b.windshieldZ) - 0.01;
    const rgBase = this.top(b.rearGlassZ) - 0.01;
    this.roofLine = smoothCurve([
      [b.rearGlassZ, rgBase],
      [(b.rearGlassZ + b.roofRearZ) / 2, rgBase + (b.roofH - rgBase) * 0.6],
      [b.roofRearZ, b.roofH],
      [(b.roofFrontZ + b.roofRearZ) / 2, b.roofH + 0.012],
      [b.roofFrontZ, b.roofH],
      [(b.windshieldZ + b.roofFrontZ) / 2, wsBase + (b.roofH - wsBase) * 0.58],
      [b.windshieldZ, wsBase],
    ]);

    // Panel seams.
    const roofSpan = b.roofFrontZ - b.roofRearZ;
    const bPillar = this.st.doors === 4 ? b.roofFrontZ - roofSpan * 0.42 : b.roofFrontZ - roofSpan * 0.72;
    const doorF = Math.min(b.windshieldZ + 0.08, this.zF - this.Ra - 0.07);
    const doorR = this.st.doors === 4 ? Math.max(this.zR + this.Ra + 0.06, bPillar - 0.75) : Math.max(this.zR + this.Ra + 0.12, bPillar - 0.04);
    this.seams = {
      doorF,
      doorM: this.st.doors === 4 ? bPillar - 0.02 : -99,
      doorR,
      hood: b.windshieldZ + 0.13,
      trunk: Math.max(-L2 + 0.25, b.rearGlassZ - 0.07),
      bPillar,
    };
  }

  /** 0..1 plan-view rounding of the nose and tail corners. */
  plan(z: number): number {
    const L2 = this.L2;
    const front = this.b.noseH < 0.55 ? 0.42 : 0.3;
    if (z > L2 - front) {
      const t = Math.min(1, (z - (L2 - front)) / front);
      return Math.pow(1 - Math.pow(t, 3.2), 1 / 3.2);
    }
    const rear = 0.28;
    if (z < -L2 + rear) {
      const t = Math.min(1, (-L2 + rear - z) / rear);
      return Math.pow(1 - Math.pow(t, 3.6), 1 / 3.6);
    }
    return 1;
  }

  /** Half width at the widest point of the cross-section (shoulder), incl. fender swell. */
  halfWidth(z: number): number {
    const b = this.b;
    const gF = Math.exp(-(((z - this.zF) / 0.55) ** 2));
    const gR = Math.exp(-(((z - this.zR) / 0.62) ** 2));
    // Slight waist between the axles.
    const waist = 0.012 * Math.exp(-(((z - (this.zF + this.zR) / 2) / 0.6) ** 2));
    return (b.width / 2 - this.st.haunch * 0.35 - waist + this.st.flare * gF + this.st.haunch * gR) * this.plan(z);
  }

  /** Top of the wheel-arch opening at z, or -1 outside the arch. */
  archY(z: number): number {
    for (const zc of [this.zF, this.zR]) {
      const dz = z - zc;
      if (Math.abs(dz) < this.Ra) return this.R + Math.sqrt(this.Ra * this.Ra - dz * dz);
    }
    return -1;
  }

  /** Bottom edge of the body side (rocker), rising at the overhangs. */
  sill(z: number): number {
    const b = this.b;
    const base = b.clearance + 0.05;
    const front = smoothstep(z, this.zF + this.Ra, this.L2) * 0.08;
    const rear = smoothstep(-z, -this.zR + this.Ra, this.L2) * 0.12;
    return base + front + rear;
  }

  /** Fender crown height at z (a low arc ~6 cm above the arch opening), or -1 away from the wheels. */
  crown(z: number): number {
    const Rf = this.Ra + 0.26;
    let y = -1;
    for (const zc of [this.zF, this.zR]) {
      const dz = z - zc;
      if (Math.abs(dz) < Rf) y = Math.max(y, this.R + Math.sqrt(Rf * Rf - dz * dz) - 0.2);
    }
    return y;
  }

  /** Shoulder crease height: follows the body top, raised over the wheels as a fender crown. */
  shoulder(z: number, top: number): number {
    const c = this.crown(z);
    return c > 0 ? smax(top - 0.08, c, 0.08) : top - 0.08;
  }

  /** Height of the body's top surface at the greenhouse base for this z. */
  cabinBase(z: number): { y: number; w: number } {
    const top = this.top(z);
    const hw = this.halfWidth(z);
    const sh = this.shoulder(z, top);
    const edge = Math.max(top - 0.025, sh + 0.03);
    const frac = Math.min(this.b.cabinWidth, 0.84);
    // Interpolate the ring between the outer top edge (0.88) and the inner crown point (0.5).
    const t = (0.88 - frac) / 0.38;
    const inner = edge + (top - edge) * 0.75;
    return { y: edge + (inner - edge) * t - 0.012, w: hw * frac };
  }
}

// ---------------------------------------------------------------- body shell

const HALF = 11; // points per half ring (incl. both centre points)

/** Smooth body shell with arch openings. `detail` scales the number of rings. */
export function bodyShell(s: BodySampler, detail = 1): THREE.BufferGeometry {
  const b = s.b;
  const L2 = s.L2;
  // Ring positions: dense near the rounded ends, paired rings at the arch edges (vertical arch sides).
  const zs: number[] = [];
  const endN = Math.round(9 * detail) + 3;
  for (let i = 0; i <= endN; i++) zs.push(-L2 + 0.42 * (1 - Math.cos((i / endN) * Math.PI / 2)));
  const step = 0.05 / detail;
  for (let z = -L2 + 0.42 + step; z < L2 - 0.44; z += step) zs.push(z);
  for (let i = endN; i >= 0; i--) zs.push(L2 - 0.44 * (1 - Math.cos((i / endN) * Math.PI / 2)));
  // Remove uniform rings inside the arches, then add arch rings (round opening) and
  // paired rings at the arch edges (vertical sides of the opening).
  const edges: number[] = [];
  const inArch = (z: number) => Math.abs(z - s.zF) < s.Ra + 0.02 || Math.abs(z - s.zR) < s.Ra + 0.02;
  const kept = zs.filter((z) => !inArch(z));
  zs.length = 0;
  zs.push(...kept);
  for (const zc of [s.zF, s.zR]) {
    for (const e of [-s.Ra, s.Ra]) {
      const a = zc + e - Math.sign(e) * 2e-4, c = zc + e + Math.sign(e) * 2e-4;
      edges.push(a, c);
      zs.push(a, c);
    }
    const n = Math.max(6, Math.round(12 * detail));
    for (let k = 1; k < n; k++) zs.push(zc - s.Ra + (2 * s.Ra * k) / n);
  }
  zs.sort((a, c) => a - c);
  // Keep ring spacing even (very close rings cause shading ripples), except the arch edge pairs.
  const isEdge = (z: number) => edges.includes(z);
  const uniq: number[] = [];
  for (const z of zs) {
    const last = uniq[uniq.length - 1];
    if (last === undefined || isEdge(z) || isEdge(last) || z - last > 0.018) uniq.push(z);
  }

  const ringN = HALF * 2 - 2;
  const pos: number[] = [];
  const wellFlags: boolean[] = [];
  const pts: [number, number][] = new Array(HALF);
  const innerWheel = b.track / 2 - b.wheelWidth / 2 - 0.05;
  for (const z of uniq) {
    const hw = Math.max(0.001, s.halfWidth(z));
    const top = s.top(z);
    const arch = s.archY(z);
    const well = arch > 0;
    const lower = well ? arch : s.sill(z);
    const floor = Math.max(b.clearance, Math.min(s.sill(z) - 0.04, lower - 0.02));
    let sh = s.shoulder(z, top);
    sh = Math.max(sh, lower + 0.1);
    const edge = Math.max(top - 0.025, sh + 0.03);
    const fx = Math.min(well ? innerWheel : hw * 0.84, hw * 0.84);
    const hwLow = hw * 0.955;
    pts[0] = [0, floor];
    pts[1] = [fx, floor];
    pts[2] = well ? [fx, lower] : [fx + (hwLow - fx) * 0.75, floor + (lower - floor) * 0.6];
    pts[3] = [hwLow, lower];
    pts[4] = [hw * 0.99, lower + 0.3 * (sh - lower)];
    pts[5] = [hw, lower + 0.75 * (sh - lower)];
    pts[6] = [hw * 0.99, sh];
    pts[7] = [hw * 0.955, sh + (edge - sh) * 0.6];
    pts[8] = [hw * 0.88, edge];
    pts[9] = [hw * 0.5, edge + (top - edge) * 0.75];
    pts[10] = [0, top];
    for (let j = 0; j < HALF; j++) pos.push(-pts[j][0], pts[j][1], z); // right side (−x)
    for (let j = HALF - 2; j >= 1; j--) pos.push(pts[j][0], pts[j][1], z); // left side (+x)
    wellFlags.push(well);
  }
  // Faces, split into paint (0) and dark underbody / wells (1).
  const paint: number[] = [], dark: number[] = [];
  const rings = uniq.length;
  for (let i = 0; i < rings - 1; i++) {
    const both = wellFlags[i] && wellFlags[i + 1];
    for (let j = 0; j < ringN; j++) {
      const a = i * ringN + j, c = i * ringN + ((j + 1) % ringN);
      const a2 = a + ringN, c2 = c + ringN;
      // Segment index on the half ring (0 = floor .. 9 = top).
      const seg = j < HALF - 1 ? j : ringN - 1 - j;
      const isDark = seg === 0 || seg === 1 || (seg === 2 && both);
      const list = isDark ? dark : paint;
      list.push(a, a2, c, c, a2, c2);
    }
  }
  // End caps (tiny, the rings collapse to x = 0 at the ends).
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([...paint, ...dark]);
  g.addGroup(0, paint.length, 0);
  g.addGroup(paint.length, dark.length, 1);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- greenhouse

export function greenhouse(s: BodySampler, detail = 1): THREE.BufferGeometry {
  const b = s.b;
  const roof = b.style?.roof ?? 'hard';
  // Open cars keep only the windscreen: from its base up to the top of the screen frame.
  const zBack = roof === 'open' ? b.roofFrontZ : b.rearGlassZ;
  const n = Math.round((roof === 'open' ? 16 : 44) * detail);
  const pos: number[] = [];
  const zs: number[] = [];
  const HG = 9; // points per half ring incl. top centre
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Denser near the ends where the glass curves the most.
    const u = 0.5 - 0.5 * Math.cos(t * Math.PI);
    zs.push(zBack + (b.windshieldZ - zBack) * u);
  }
  const tumble = s.st.tumblehome;
  for (const z of zs) {
    const base = s.cabinBase(z);
    const r = Math.max(base.y + 0.001, s.roofLine(z));
    const h = r - base.y;
    const wb = base.w;
    const wt = wb * (1 - tumble);
    const crown = 0.03 * wb;
    const seal = Math.min(0.035, h * 0.15);
    const corner = Math.min(0.04, h * 0.2);
    const side = (f: number): [number, number] => [wb + (wt - wb) * Math.pow(f, 1.25), base.y + seal + f * (h - seal - corner)];
    const ring: [number, number][] = [
      [wb + 0.004, base.y],
      [wb, base.y + seal],
      side(0.45),
      side(0.8),
      [wt, r - corner],
      [wt * 0.93, r - corner * 0.25],
      [wt * 0.8, r],
      [wt * 0.42, r + crown * 0.7],
      [0, r + crown],
    ];
    for (let j = 0; j < HG; j++) pos.push(-ring[j][0], ring[j][1], z);
    for (let j = HG - 2; j >= 0; j--) pos.push(ring[j][0], ring[j][1], z);
  }
  const ringN = HG * 2 - 1;
  const groups: number[][] = [[], [], [], []];
  const sm = s.seams;
  const roofF = b.roofFrontZ - 0.02, roofR = b.roofRearZ + 0.02;
  const sideEnd = b.roofRearZ - 0.08;
  for (let i = 0; i < zs.length - 1; i++) {
    const zc = (zs[i] + zs[i + 1]) / 2;
    for (let j = 0; j < ringN - 1; j++) {
      const a = i * ringN + j, c = a + 1, a2 = a + ringN, c2 = c + ringN;
      const seg = j < HG - 1 ? j : ringN - 2 - j; // 0 = seal .. 7 = top centre
      let mat = 0;
      if (seg === 0) mat = 3;
      else if (roof === 'canopy') mat = seg >= 6 && zc < roofF && zc > roofR ? 3 : 0; // all glass, thin dark spine
      else if (roof === 'open') mat = seg <= 2 ? 3 : 0; // windscreen with a dark frame at the base
      else if (seg <= 3) {
        if (Math.abs(zc - sm.bPillar) < 0.045) mat = 3;
        else if (zc < sideEnd) mat = 1;
      } else if (seg <= 5) mat = zc < roofF && zc > roofR ? 2 : 1;
      else mat = zc < roofF && zc > roofR ? 2 : 0;
      const list = groups[mat];
      list.push(a, a2, c, c, a2, c2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const index: number[] = [];
  let start = 0;
  groups.forEach((list, m) => {
    index.push(...list);
    g.addGroup(start, list.length, m);
    start += list.length;
  });
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
