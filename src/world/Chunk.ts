/**
 * A pooled 200 m world chunk. Every mesh is allocated once with a fixed
 * vertex count / instance capacity; `build()` rewrites the buffers in place,
 * so recycling chunks never allocates GPU memory.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng, clamp } from '../core/rng';
import { BIOMES } from './Biomes';
import { BARRIER, CHUNK_LENGTH, CHUNK_SAMPLES, LANE_WIDTH, ROAD_HALF, Road, STEP, type ChunkInfo, type RoadSample } from './Road';
import type { WorldMaterials } from './Materials';

const ROWS = CHUNK_SAMPLES + 1;

/** Fixed-topology ribbon: ROWS x cols grid, optional column breaks. */
class Ribbon {
  geometry = new THREE.BufferGeometry();
  pos: Float32Array;
  col: Float32Array | null;
  uv: Float32Array | null;
  cols: number;
  constructor(cols: number, opts: { colors?: boolean; uvs?: boolean; breaks?: number[] } = {}) {
    this.cols = cols;
    const n = ROWS * cols;
    this.pos = new Float32Array(n * 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.col = opts.colors ? new Float32Array(n * 3) : null;
    if (this.col) this.geometry.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.uv = opts.uvs ? new Float32Array(n * 2) : null;
    if (this.uv) this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    const idx: number[] = [];
    const breaks = new Set(opts.breaks ?? []);
    for (let r = 0; r < ROWS - 1; r++)
      for (let c = 0; c < cols - 1; c++) {
        if (breaks.has(c)) continue;
        const a = r * cols + c, b = (r + 1) * cols + c, cc = r * cols + c + 1, d = (r + 1) * cols + c + 1;
        idx.push(a, cc, b, cc, d, b);
      }
    this.geometry.setIndex(idx);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  }
  set(r: number, c: number, x: number, y: number, z: number): void {
    const i = (r * this.cols + c) * 3;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
  }
  color(r: number, c: number, col: THREE.Color): void {
    const i = (r * this.cols + c) * 3;
    this.col![i] = col.r;
    this.col![i + 1] = col.g;
    this.col![i + 2] = col.b;
  }
  setUv(r: number, c: number, u: number, v: number): void {
    const i = (r * this.cols + c) * 2;
    this.uv![i] = u;
    this.uv![i + 1] = v;
  }
  commit(): void {
    const g = this.geometry;
    g.attributes.position.needsUpdate = true;
    if (this.col) g.attributes.color.needsUpdate = true;
    if (this.uv) g.attributes.uv.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.computeBoundingBox();
  }
}

// ---------- shared prop geometries (built once) ----------
let shared: {
  pole: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  pool: THREE.BufferGeometry;
  building: THREE.BufferGeometry;
  neon: THREE.BufferGeometry;
  tree: THREE.BufferGeometry;
  pillar: THREE.BufferGeometry;
  tank: THREE.BufferGeometry;
  ramp: THREE.BufferGeometry;
  rampLights: THREE.BufferGeometry;
  gantry: THREE.BufferGeometry;
  gantrySign: THREE.BufferGeometry;
  portal: THREE.BufferGeometry;
  marker: THREE.BufferGeometry;
} | null = null;

function colorize(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function buildCedar(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.09, 0.23, 5.7, 5).translate(0, 2.85, 0);
  const parts = [colorize(trunk, new THREE.Color(0x342c28))];
  const rng = new Rng(8947);
  const shades = [0x273b33, 0x30493e, 0x334c41, 0x385348, 0x415b50];

  for (let tier = 0; tier < shades.length; tier++) {
    const radius = 1.92 - tier * 0.29;
    const height = 3.2 - tier * 0.17;
    const crown = new THREE.ConeGeometry(radius, height, 9, 2, true)
      .rotateY(tier * 0.59)
      .translate(Math.sin(tier * 1.4) * 0.16, 2.96 + tier * 1.18, -tier * 0.035);
    const pos = crown.attributes.position;
    const localShade = new THREE.Color(shades[tier]);
    const color = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const angle = Math.atan2(z, x);
      const branch = Math.sin(4 * angle + tier * 0.48);
      const tip = y > 2.96 + tier * 1.18 + height * 0.28;
      const scale = tip ? 1 : 0.94 + branch * 0.17;
      pos.setXYZ(i, x * scale, y + (tip ? 0 : branch * 0.19), z * scale);
      const brightness = 0.83 + 0.14 * branch + rng.next() * 0.05;
      color.set([localShade.r * brightness, localShade.g * brightness, localShade.b * brightness], i * 3);
    }
    crown.computeVertexNormals();
    crown.setAttribute('color', new THREE.BufferAttribute(color, 3));
    parts.push(crown);
  }

  const cedar = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return cedar;
}

function buildShared() {
  // Street light: pole at origin, arm toward -X (the road side), head at the tip.
  const post = new THREE.CylinderGeometry(0.12, 0.18, 10, 6).translate(0, 5, 0);
  const arm = new THREE.BoxGeometry(2.8, 0.14, 0.14).translate(-1.3, 9.9, 0);
  const pole = mergeGeometries([post, arm])!;
  const head = new THREE.BoxGeometry(0.9, 0.16, 0.42).translate(-2.6, 9.78, 0);
  const pool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // Building: unit box with base at y=0.
  const building = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const neon = new THREE.PlaneGeometry(1, 1);
  const tree = buildCedar();
  const pillar = new THREE.BoxGeometry(2.4, 1, 5).translate(0, 0.5, 0);
  const tank = mergeGeometries([
    new THREE.CylinderGeometry(1, 1, 1, 16).translate(0, 0.5, 0),
    new THREE.CylinderGeometry(1.02, 1.02, 0.04, 16).translate(0, 0.5, 0),
  ])!;
  // Ramp: unit kicker, x in [-.5,.5], z in [0,1], top follows the physics profile.
  const segs = 12;
  const rp: number[] = [];
  const rc: number[] = [];
  const yellow = new THREE.Color(0.9, 0.62, 0.05);
  const dark = new THREE.Color(0.08, 0.08, 0.09);
  const prof = (t: number) => t * 0.55 + t * t * 0.45;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const y0 = prof(t0), y1 = prof(t1);
    const c = i % 2 === 0 ? yellow : dark;
    // top
    rp.push(-0.5, y0, t0, -0.5, y1, t1, 0.5, y0, t0, 0.5, y0, t0, -0.5, y1, t1, 0.5, y1, t1);
    for (let k = 0; k < 6; k++) rc.push(c.r, c.g, c.b);
    // sides
    for (const x of [-0.5, 0.5]) {
      rp.push(x, 0, t0, x, y0, t0, x, y1, t1, x, 0, t0, x, y1, t1, x, 0, t1);
      for (let k = 0; k < 6; k++) rc.push(dark.r, dark.g, dark.b);
    }
  }
  // back face
  rp.push(-0.5, 0, 1, -0.5, 1, 1, 0.5, 1, 1, -0.5, 0, 1, 0.5, 1, 1, 0.5, 0, 1);
  for (let k = 0; k < 6; k++) rc.push(dark.r, dark.g, dark.b);
  const ramp = new THREE.BufferGeometry();
  ramp.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  ramp.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  ramp.computeVertexNormals();
  const rampLights = mergeGeometries([
    new THREE.BoxGeometry(1, 0.05, 0.02).translate(0, 1.0, 0.999),
    new THREE.BoxGeometry(0.02, 0.05, 1).translate(-0.5, 0.02, 0.5),
    new THREE.BoxGeometry(0.02, 0.05, 1).translate(0.5, 0.02, 0.5),
  ])!;
  const gw = BARRIER + 0.6;
  const gantry = mergeGeometries([
    new THREE.BoxGeometry(0.4, 8, 0.4).translate(-gw, 4, 0),
    new THREE.BoxGeometry(0.4, 8, 0.4).translate(gw, 4, 0),
    new THREE.BoxGeometry(gw * 2 + 0.4, 0.5, 0.5).translate(0, 7.8, 0),
    new THREE.BoxGeometry(gw * 2, 0.15, 0.15).translate(0, 7.3, 0.3),
  ])!;
  const gantrySign = mergeGeometries([
    new THREE.PlaneGeometry(7.5, 1.9).rotateY(Math.PI).translate(-3.6, 6.4, -0.3),
    new THREE.PlaneGeometry(7.5, 1.9).rotateY(Math.PI).translate(4.2, 6.4, -0.3),
  ])!;
  // Tunnel portal: concrete face with an opening, facing -Z (toward oncoming player).
  const pw = BARRIER + 0.4;
  const portal = mergeGeometries([
    new THREE.BoxGeometry(40, 30, 2).translate(-pw - 20, 10, 1),
    new THREE.BoxGeometry(40, 30, 2).translate(pw + 20, 10, 1),
    new THREE.BoxGeometry(pw * 2, 18, 2).translate(0, 7.2 + 9, 1),
  ])!;
  // Reflector post on the barrier top: a small bright tab that streams past at speed.
  const marker = mergeGeometries([
    new THREE.BoxGeometry(0.07, 0.34, 0.07).translate(0, 1.12, 0),
    new THREE.BoxGeometry(0.1, 0.12, 0.09).translate(0, 1.24, 0),
  ])!;
  shared = { pole, head, pool, building, neon, tree, pillar, tank, ramp, rampLights, gantry, gantrySign, portal, marker };
}

/** How far scenery may reach from the barrier: open roads 140 m, circuits 60 m, the short park 28 m. */
function sideReach(road: Road): number {
  return road.loopLength === 0 ? 140 : road.loopLength < 2000 ? 28 : 60;
}

const CAP = { poles: 30, pools: 34, buildings: 44, neon: 30, trees: 140, pillars: 12, tanks: 10, markers: 18 };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

export class Chunk {
  readonly group = new THREE.Group();
  index = -1;
  info: ChunkInfo | null = null;
  /** Absolute position of the first sample (chunk local origin). */
  readonly originAbs = new THREE.Vector3();

  private road = new Ribbon(2, { uvs: true });
  private base = new Ribbon(2);
  private barriers = new Ribbon(14, { colors: true, breaks: [6] });
  private terrainL = new Ribbon(5, { colors: true });
  private terrainR = new Ribbon(5, { colors: true });
  private tunnel = new Ribbon(8, { colors: true, uvs: true });
  private tunnelLights = new Ribbon(4, { breaks: [1], uvs: true });

  private meshes: {
    road: THREE.Mesh; base: THREE.Mesh; barriers: THREE.Mesh; terrainL: THREE.Mesh; terrainR: THREE.Mesh;
    tunnel: THREE.Mesh; tunnelLights: THREE.Mesh; ramp: THREE.Mesh; rampLights: THREE.Mesh; gantry: THREE.Mesh;
    gantrySign: THREE.Mesh; portalIn: THREE.Mesh; portalOut: THREE.Mesh;
  };
  private inst: {
    poles: THREE.InstancedMesh; heads: THREE.InstancedMesh; pools: THREE.InstancedMesh; buildings: THREE.InstancedMesh;
    neon: THREE.InstancedMesh; trees: THREE.InstancedMesh; pillars: THREE.InstancedMesh; tanks: THREE.InstancedMesh;
    markers: THREE.InstancedMesh;
  };
  private buildingSeed: THREE.InstancedBufferAttribute;
  private neonCell: THREE.InstancedBufferAttribute;

  constructor(mats: WorldMaterials, shadows: boolean) {
    if (!shared) buildShared();
    const S = shared!;
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, receive = true, cast = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = receive && shadows;
      m.castShadow = cast && shadows;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    };
    this.meshes = {
      road: mk(this.road.geometry, mats.road),
      base: mk(this.base.geometry, mats.base, false),
      barriers: mk(this.barriers.geometry, mats.barrier),
      terrainL: mk(this.terrainL.geometry, mats.terrain),
      terrainR: mk(this.terrainR.geometry, mats.terrain),
      tunnel: mk(this.tunnel.geometry, mats.tunnel),
      tunnelLights: mk(this.tunnelLights.geometry, mats.tunnelLights, false),
      ramp: mk(S.ramp, mats.ramp, true, true),
      rampLights: mk(S.rampLights, mats.rampLights, false),
      gantry: mk(S.gantry, mats.gantry, false, true),
      gantrySign: mk(S.gantrySign, mats.gantrySign, false),
      portalIn: mk(S.portal, mats.tunnel, true),
      portalOut: mk(S.portal, mats.tunnel, true),
    };
    const im = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, cast = false) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.count = 0;
      m.castShadow = cast && shadows;
      m.receiveShadow = false;
      m.matrixAutoUpdate = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    this.inst = {
      poles: im(S.pole, mats.pole, CAP.poles),
      heads: im(S.head, mats.lampHead, CAP.poles),
      pools: im(S.pool, mats.lightPool, CAP.pools),
      buildings: im(S.building, mats.building, CAP.buildings),
      neon: im(S.neon, mats.neon, CAP.neon),
      trees: im(S.tree, mats.tree, CAP.trees),
      pillars: im(S.pillar, mats.pillar, CAP.pillars),
      tanks: im(S.tank, mats.tank, CAP.tanks),
      markers: im(S.marker, mats.marker, CAP.markers),
    };
    this.inst.pools.renderOrder = 2;
    // Per-instance attributes need a geometry per chunk (cheap clone sharing nothing large).
    const bGeo = S.building.clone();
    this.buildingSeed = new THREE.InstancedBufferAttribute(new Float32Array(CAP.buildings), 1);
    bGeo.setAttribute('aSeed', this.buildingSeed);
    this.inst.buildings.geometry = bGeo;
    const nGeo = S.neon.clone();
    this.neonCell = new THREE.InstancedBufferAttribute(new Float32Array(CAP.neon), 1);
    nGeo.setAttribute('aCell', this.neonCell);
    this.inst.neon.geometry = nGeo;
    // Instance colours on head lamps let streetlights vary per biome.
    this.inst.heads.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP.poles * 3), 3);
    this.inst.pools.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP.pools * 3), 3);
    this.group.visible = false;
  }

  /** Update group position after a floating-origin shift. */
  applyOrigin(origin: THREE.Vector3): void {
    this.group.position.set(this.originAbs.x - origin.x, this.originAbs.y - origin.y, this.originAbs.z - origin.z);
    this.group.updateMatrix();
    this.group.updateMatrixWorld(true);
  }

  /** Far chunks drop small details. */
  setDetail(near: boolean): void {
    for (const mesh of [this.inst.trees, this.inst.pools, this.inst.poles, this.inst.tanks, this.inst.markers]) mesh.visible = near && mesh.count > 0;
  }

  build(index: number, road: Road, origin: THREE.Vector3, density: number): void {
    this.index = index;
    const info = road.chunkInfo(index);
    this.info = info;
    const def = BIOMES[info.biome];
    const i0 = index * CHUNK_SAMPLES;
    const first = road.getSample(i0);
    this.originAbs.set(first.x, 0, first.z);
    const ox = first.x, oz = first.z;
    const rng = new Rng(info.seed >>> 0);

    // ---- per-row ribbons ----
    const ground = _c.set(def.groundColor);
    const groundFar = _c2.set(def.groundColor).multiplyScalar(0.55);
    const barrierCol = new THREE.Color(0x55565c);
    const reflector = new THREE.Color(0xd09040).multiplyScalar(1.6);
    const tunnelWall = new THREE.Color(0x958d80);
    const tunnelCeil = new THREE.Color(0x40434a);
    const elevatedChunk = info.elevated;

    for (let r = 0; r < ROWS; r++) {
      const smp = road.getSample(i0 + r);
      const ch = Math.cos(smp.heading), sh = Math.sin(smp.heading);
      const rx = -ch, rz = sh; // right vector
      const px = smp.x - ox, pz = smp.z - oz, py = smp.y;
      const at = (d: number, y: number, rib: Ribbon, c: number) => rib.set(r, c, px + rx * d, y, pz + rz * d);

      // Road surface
      at(-ROAD_HALF, py, this.road, 0);
      at(ROAD_HALF, py, this.road, 1);
      const v = smp.s / 24;
      this.road.setUv(r, 0, 0, v);
      this.road.setUv(r, 1, 1, v);
      // Base under the road (visible beneath elevated sections)
      at(-BARRIER - 0.4, smp.terrainY - 0.35, this.base, 0);
      at(BARRIER + 0.4, smp.terrainY - 0.35, this.base, 1);

      // Jersey barriers incl. deck fascia (cols 0-6 left, 7-13 right)
      const prof: [number, number][] = [[-0.4, -1.6], [-0.4, 0], [-0.3, 0.3], [-0.12, 0.95], [0.12, 0.95], [0.3, 0.3], [0.4, 0]];
      for (let k = 0; k < 7; k++) {
        const [dd, hh] = prof[k];
        at(-BARRIER + dd, py + hh, this.barriers, k);
        at(BARRIER - prof[6 - k][0], py + prof[6 - k][1], this.barriers, 7 + k);
        const isTop = hh > 0.9;
        this.barriers.color(r, k, isTop && k === 4 ? reflector : barrierCol);
        this.barriers.color(r, 7 + k, isTop && k === 2 ? reflector : barrierCol);
      }

      // Curvature, to stop terrain folding on the inside of tight bends.
      const hPrev = road.getSample(i0 + r - 1).heading, hNext = road.getSample(i0 + r + 1).heading;
      const k = (hNext - hPrev) / (2 * STEP);
      // Loops (circuit / park) bring other parts of the track close: keep the ground strip narrower.
      const sideCap = sideReach(road);
      const maxInside = Math.abs(k) > 1e-5 ? clamp(0.85 / Math.abs(k) - BARRIER, 18, sideCap) : sideCap;
      const dists = [0.45, 4, 16, Math.min(50, sideCap * 0.45), sideCap];
      // Left terrain (cols ordered by increasing d => far left first)
      for (let c = 0; c < 5; c++) {
        let dist = dists[4 - c];
        if (k > 0) dist = Math.min(dist, maxInside * (dist / sideCap) + (c === 4 ? 0.45 : 0));
        const y = Road.sideProfile(smp, -1, dist) - 0.3 - (dist > 3 ? smp.waterLeft * 4 : 0);
        at(-BARRIER - dist, y, this.terrainL, c);
        this.terrainL.color(r, c, dist > 40 ? groundFar : ground);
      }
      for (let c = 0; c < 5; c++) {
        let dist = dists[c];
        if (k < 0) dist = Math.min(dist, maxInside * (dist / sideCap) + (c === 0 ? 0.45 : 0));
        const y = Road.sideProfile(smp, 1, dist) - 0.3 - (dist > 3 ? smp.waterRight * 4 : 0);
        at(BARRIER + dist, y, this.terrainR, c);
        this.terrainR.color(r, c, dist > 40 ? groundFar : ground);
      }

      // Tunnel arch
      if (info.tunnel) {
        const tp: [number, number][] = [[-BARRIER - 0.5, -0.2], [-BARRIER - 0.5, 4.2], [-6.5, 6.8], [-2, 7.3], [2, 7.3], [6.5, 6.8], [BARRIER + 0.5, 4.2], [BARRIER + 0.5, -0.2]];
        for (let c = 0; c < 8; c++) {
          at(tp[c][0], py + tp[c][1], this.tunnel, c);
          this.tunnel.color(r, c, c >= 2 && c <= 5 ? tunnelCeil : tunnelWall);
          this.tunnel.setUv(r, c, c / 7, ((index * CHUNK_LENGTH) % 14000 + r * STEP) / 14);
        }
        at(-3.4, py + 7.18, this.tunnelLights, 0);
        at(-2.9, py + 7.2, this.tunnelLights, 1);
        at(2.9, py + 7.2, this.tunnelLights, 2);
        at(3.4, py + 7.18, this.tunnelLights, 3);
        for (let i = 0; i < 4; i++) this.tunnelLights.setUv(r, i, i % 2, ((index * CHUNK_LENGTH) % 14000 + r * STEP) / 14);
      }
    }
    this.road.commit();
    this.base.commit();
    this.barriers.commit();
    this.terrainL.commit();
    this.terrainR.commit();
    this.meshes.tunnel.visible = info.tunnel;
    this.meshes.tunnelLights.visible = info.tunnel;
    if (info.tunnel) {
      this.tunnel.commit();
      this.tunnelLights.commit();
    }
    this.meshes.base.visible = elevatedChunk || first.elevation > 1;

    // ---- portals ----
    const prevInfo = index > 0 ? road.chunkInfo(index - 1) : null;
    const nextInfo = road.chunkInfo(index + 1);
    this.placeAtS(this.meshes.portalIn, road, index * 200 + 0.5, 0, 0, ox, oz, info.tunnel && !prevInfo?.tunnel);
    this.placeAtS(this.meshes.portalOut, road, (index + 1) * 200 - 0.5, 0, Math.PI, ox, oz, info.tunnel && !nextInfo.tunnel);

    // ---- ramp ----
    const rmp = info.ramp;
    this.meshes.ramp.visible = this.meshes.rampLights.visible = !!rmp;
    if (rmp) {
      for (const m of [this.meshes.ramp, this.meshes.rampLights]) {
        this.placeAtS(m, road, rmp.s0, (rmp.dMin + rmp.dMax) / 2, 0, ox, oz, true, rmp.dMax - rmp.dMin, rmp.height, rmp.length);
      }
    }

    // ---- gantry ----
    const hasGantry = info.gantryS >= 0;
    this.placeAtS(this.meshes.gantry, road, info.gantryS, 0, 0, ox, oz, hasGantry);
    this.placeAtS(this.meshes.gantrySign, road, info.gantryS, 0, 0, ox, oz, hasGantry);

    // ---- instanced props ----
    let nPole = 0, nPool = 0, nBld = 0, nNeon = 0, nTree = 0, nPil = 0, nTank = 0, nMark = 0;
    const I = this.inst;
    const lampCol = new THREE.Color(def.lightColor);
    const sAbs0 = index * 200;

    const placeProp = (mesh: THREE.InstancedMesh, i: number, s: number, d: number, yOff: number, yaw: number, sx: number, sy: number, sz: number, yAbs?: number) => {
      const p = road.pointAt(s, tmpPt);
      _p.set(p.x - ox + p.rx * d, (yAbs ?? p.y) + yOff, p.z - oz + p.rz * d);
      _q.setFromEuler(_e.set(0, p.heading + yaw, 0));
      _s.set(sx, sy, sz);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    };

    // Street lights / tunnel lights
    if (info.tunnel) {
      for (let s = 8; s < 200 && nPool < CAP.pools; s += 14) {
        for (const d of [-LANE_WIDTH, LANE_WIDTH]) {
          if (nPool >= CAP.pools) break;
          placeProp(I.pools, nPool, sAbs0 + s, d, 0.03, 0, 7, 1, 12);
          I.pools.setColorAt(nPool++, _c.setRGB(1.0, 0.6, 0.25).multiplyScalar(0.9));
        }
      }
    } else if (def.streetlightSpacing > 0) {
      const sp = def.streetlightSpacing / Math.max(0.5, density);
      let side = 1;
      for (let s = rng.range(0, sp); s < 200 && nPole < CAP.poles; s += sp * 0.5) {
        side = -side;
        const sAbs = sAbs0 + s;
        const d = side * (BARRIER + 0.9);
        // Arm points toward road: local -X must face the road centre.
        placeProp(I.poles, nPole, sAbs, d, 0, side > 0 ? Math.PI : 0, 1, 1, 1);
        placeProp(I.heads, nPole, sAbs, d, 0, side > 0 ? Math.PI : 0, 1, 1, 1);
        I.heads.setColorAt(nPole, _c.copy(lampCol).multiplyScalar(2.5));
        nPole++;
        if (nPool < CAP.pools) {
          placeProp(I.pools, nPool, sAbs, side * (BARRIER - 2.9), 0.03 + 0.001 * nPool, 0, 11, 1, 15);
          I.pools.setColorAt(nPool++, _c.copy(lampCol));
        }
      }
    }

    // Reflector posts on both barrier tops every 25 m (absolute spacing, so they line up across chunks).
    for (let s = 12.5; s < 200 && nMark + 1 < CAP.markers; s += 25) {
      placeProp(I.markers, nMark++, sAbs0 + s, -BARRIER, 0, 0, 1, 1, 1);
      placeProp(I.markers, nMark++, sAbs0 + s, BARRIER, 0, 0, 1, 1, 1);
    }

    // Elevated pillars
    for (let s = 12; s < 200 && nPil < CAP.pillars; s += 25) {
      const sAbs = sAbs0 + s;
      const elev = road.sampleField(sAbs, 'elevation');
      if (elev < 3) continue;
      const ty = road.sampleField(sAbs, 'terrainY');
      placeProp(I.pillars, nPil++, sAbs, 0, -1.0, 0, 1, elev, 1, ty - 0.3);
    }

    // Buildings (+ neon signs on their faces)
    if (!info.tunnel && def.buildings > 0) {
      for (const side of [-1, 1] as const) {
        const water = road.sampleField(sAbs0 + 100, side < 0 ? 'waterLeft' : 'waterRight');
        if (water > 0.4) continue;
        let s = rng.range(0, 10);
        while (s < 200 && nBld < CAP.buildings) {
          const w = rng.range(10, 26);
          const sAbs = sAbs0 + s + w / 2;
          s += w + rng.range(2, 14) / def.buildings;
          if (!rng.chance(def.buildings * density)) continue;
          const depth = rng.range(12, 30);
          const near = info.biome === 'city' ? 4 : 8;
          const dist = near + rng.range(0, 18) + depth / 2;
          if (dist + depth / 2 > sideReach(road)) continue;
          // Avoid the inside of bends.
          const hA = road.pointAt(sAbs - 20, tmpPt).heading, hB = road.pointAt(sAbs + 20, tmpPt).heading;
          const kk = (hB - hA) / 40;
          if (kk * -side > 0 && Math.abs(kk) > 1e-4 && dist + depth > 0.7 / Math.abs(kk)) continue;
          const smp = sampleNear(road, sAbs);
          const baseY = Road.sideProfile(smp, side, dist) - 1.2;
          const [h0, h1] = def.buildingHeight;
          let h = h0 + (h1 - h0) * rng.next() * rng.next();
          if (smp.elevation > 6) h = Math.max(h, smp.elevation + 8 + rng.range(0, 20));
          placeProp(I.buildings, nBld, sAbs, side * (BARRIER + dist), 0, 0, depth, h, w, baseY);
          const facadeSeed = rng.next() * 100;
          this.buildingSeed.setX(nBld++, facadeSeed);
          if (h > 28 && nBld < CAP.buildings && rng.chance(0.74)) {
            const crown = rng.range(0.11, 0.26) * h;
            placeProp(I.buildings, nBld, sAbs, side * (BARRIER + dist), 0, 0, depth * 0.63, crown, w * 0.64, baseY + h - 0.1);
            this.buildingSeed.setX(nBld++, facadeSeed + 0.7);
          }
          // Neon sign on the face toward the road.
          if (nNeon < CAP.neon && rng.chance(def.neon)) {
            const tall = rng.chance(0.4);
            const sw = tall ? 3 : rng.range(4, 7), shh = tall ? 7 : sw * 0.6;
            const sy = Math.min(h - shh, rng.range(3, 14) + (smp.elevation > 6 ? smp.elevation : 0));
            placeProp(I.neon, nNeon, sAbs + rng.range(-w / 3, w / 3), side * (BARRIER + dist - depth / 2 - 0.15), 0, side > 0 ? Math.PI / 2 : -Math.PI / 2, sw, shh, 1, baseY + sy + shh / 2);
            // Plane faces +Z by default; rotate so it faces the road.
            this.neonCell.setX(nNeon, rng.int(0, 15));
            nNeon++;
          }
          // Industrial tanks between buildings
          if (info.biome === 'industrial' && nTank < CAP.tanks && rng.chance(0.4)) {
            const r = rng.range(4, 8);
            placeProp(I.tanks, nTank++, sAbs + w, side * (BARRIER + dist + 6), 0, 0, r, rng.range(6, 14), r, baseY);
          }
        }
      }
    }

    // Trees
    if (!info.tunnel && def.trees > 0) {
      const count = Math.floor(CAP.trees * def.trees * density);
      for (let t = 0; t < count && nTree < CAP.trees; t++) {
        const side = rng.chance(0.5) ? -1 : 1;
        const water = road.sampleField(sAbs0 + 100, side < 0 ? 'waterLeft' : 'waterRight');
        if (water > 0.4) continue;
        const sAbs = sAbs0 + rng.range(0, 200);
        const dist = 3 + rng.range(0, 1) * rng.range(0, 70);
        if (dist > sideReach(road)) continue;
        const hA = road.pointAt(sAbs - 15, tmpPt).heading, hB = road.pointAt(sAbs + 15, tmpPt).heading;
        const kk = (hB - hA) / 30;
        if (kk * -side > 0 && Math.abs(kk) > 1e-4 && dist > 0.7 / Math.abs(kk) - BARRIER) continue;
        const smp = sampleNear(road, sAbs);
        const sc = rng.range(0.7, 1.6);
        placeProp(I.trees, nTree++, sAbs, side * (BARRIER + 1 + dist), -0.3, rng.range(0, 6), sc, sc * rng.range(0.9, 1.3), sc, Road.sideProfile(smp, side, dist + 1));
      }
    }

    const fin = (m: THREE.InstancedMesh, n: number) => {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      if (n > 0) m.computeBoundingSphere();
      m.visible = n > 0;
    };
    fin(I.poles, nPole);
    fin(I.heads, nPole);
    fin(I.pools, nPool);
    fin(I.buildings, nBld);
    fin(I.neon, nNeon);
    fin(I.trees, nTree);
    fin(I.pillars, nPil);
    fin(I.tanks, nTank);
    fin(I.markers, nMark);
    this.buildingSeed.needsUpdate = true;
    this.neonCell.needsUpdate = true;

    this.applyOrigin(origin);
    this.group.visible = true;
  }

  private placeAtS(m: THREE.Mesh, road: Road, s: number, d: number, yaw: number, ox: number, oz: number, visible: boolean, sx = 1, sy = 1, sz = 1): void {
    m.visible = visible;
    if (!visible) return;
    const p = road.pointAt(s, tmpPt);
    m.position.set(p.x - ox + p.rx * d, p.y, p.z - oz + p.rz * d);
    m.rotation.set(-Math.atan(p.slope), p.heading + yaw, 0, 'YXZ');
    m.scale.set(sx, sy, sz);
    m.updateMatrix();
  }

  dispose(): void {
    for (const ribbon of [this.road, this.base, this.barriers, this.terrainL, this.terrainR, this.tunnel, this.tunnelLights]) {
      ribbon.geometry.dispose();
    }
    this.inst.buildings.geometry.dispose();
    this.inst.neon.geometry.dispose();
    for (const mesh of Object.values(this.inst)) mesh.dispose();
    this.group.removeFromParent();
  }

  release(): void {
    this.group.visible = false;
    this.index = -1;
    this.info = null;
  }
}

const tmpPt = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };
function sampleNear(road: Road, s: number): RoadSample {
  return road.getSample(Math.round(s / STEP));
}
