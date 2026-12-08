/**
 * v1.2 track objects for the skill modes: cones, barrels, barricades, gates, checkpoint arches,
 * drift zones, oil slicks and pickups. Everything is road-relative (s, d) like traffic, collides
 * analytically in the road frame (no physics bodies) and renders through small fixed pools
 * (instanced meshes), so the cost does not grow with distance. Objects behind the player are pruned.
 */
import * as THREE from 'three';
import { BARRIER, type Road, type RoadPoint } from './Road';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import { glowTexture } from './Textures';

export type ObstacleKind = 'cone' | 'barrel' | 'barricade' | 'gate' | 'checkpoint' | 'zone' | 'oil' | 'pickup';

export interface Obstacle {
  kind: ObstacleKind;
  s: number;
  d: number;
  /** Gate opening / zone / barricade / oil width (m). */
  w: number;
  /** Zone / oil length along the road (m). */
  len: number;
  /** 0 waiting, 1 hit / passed / collected, 2 missed. */
  state: number;
  /** Mode-defined payload (points, seconds, repair...). */
  value: number;
  /** Pickup flavour / zone tint. */
  tag: string;
  // Absolute placement (cached) and knock-over animation.
  x: number; y: number; z: number; heading: number;
  vx: number; vy: number; vz: number; spin: number; t: number;
}

export interface ObstacleEvent {
  kind: 'cone' | 'barrel' | 'barricade' | 'gate' | 'gate-miss' | 'checkpoint' | 'pickup' | 'zone-enter' | 'zone-exit';
  o: Obstacle;
  impact: number;
}

const HALF: Record<ObstacleKind, [number, number]> = {
  // [half length along road, half width]
  cone: [0.3, 0.3], barrel: [0.38, 0.38], barricade: [0.36, 1], gate: [0, 0], checkpoint: [0, 0],
  zone: [0, 0], oil: [0, 0], pickup: [0.9, 0.9],
};

function colored(g: THREE.BufferGeometry, paint: (y: number, c: THREE.Color) => void): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    paint(pos.getY(i), c);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

const ORANGE = new THREE.Color(0xff5a10), WHITE = new THREE.Color(0xf2f2ee), DARK = new THREE.Color(0x18181a), RED = new THREE.Color(0xc81c1c);

function coneGeometry(): THREE.BufferGeometry {
  const body = new THREE.ConeGeometry(0.2, 0.7, 14, 1, true).translate(0, 0.39, 0);
  const base = new THREE.BoxGeometry(0.44, 0.04, 0.44).translate(0, 0.02, 0);
  const parts = [colored(body, (y, c) => c.copy(y > 0.38 && y < 0.5 ? WHITE : ORANGE)), colored(base, (_y, c) => c.copy(DARK))];
  return mergeSimple(parts);
}

function barrelGeometry(): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(0.3, 0.3, 0.92, 16, 6).translate(0, 0.46, 0), (y, c) => c.copy(Math.floor(y / 0.23) % 2 ? WHITE : RED));
}

function barricadeGeometry(): THREE.BufferGeometry {
  // Water-filled barrier block, 2 m long (scaled per object), striped.
  return colored(new THREE.BoxGeometry(2, 0.85, 0.55, 8, 3, 1).translate(0, 0.43, 0), (y, c) => c.copy(y > 0.55 ? WHITE : ORANGE));
}

function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    col.set(p.attributes.color.array as Float32Array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

let chevronTex: THREE.CanvasTexture | null = null;
function chevrons(): THREE.CanvasTexture {
  if (chevronTex) return chevronTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 256);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(0, 0, 128, 256);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.strokeRect(4, -10, 120, 280);
  g.lineWidth = 14;
  for (let y = 40; y < 256; y += 80) { g.beginPath(); g.moveTo(14, y + 34); g.lineTo(64, y); g.lineTo(114, y + 34); g.stroke(); }
  chevronTex = new THREE.CanvasTexture(c);
  chevronTex.colorSpace = THREE.SRGBColorSpace;
  chevronTex.wrapT = THREE.RepeatWrapping;
  return chevronTex;
}

function signTexture(text: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0c0e13';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = accent;
  g.fillRect(0, 0, 512, 8);
  g.fillRect(0, 120, 512, 8);
  g.font = 'bold 60px sans-serif';
  g.textAlign = 'center';
  g.fillText(text, 256, 86);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const MAX_CONES = 220, MAX_BARRELS = 40, MAX_BARRICADES = 40, MAX_POSTS = 80, MAX_OIL = 12, MAX_PICKUPS = 12;
const ARCHES = 3, ZONES = 5;
const VIEW_AHEAD = 480, VIEW_BEHIND = 60, PRUNE_BEHIND = 250;

export class Obstacles {
  readonly group = new THREE.Group();
  readonly list: Obstacle[] = [];
  private readonly events: ObstacleEvent[] = [];
  private eventCount = 0;
  private road: Road;
  private cones: THREE.InstancedMesh;
  private barrels: THREE.InstancedMesh;
  private barricades: THREE.InstancedMesh;
  private posts: THREE.InstancedMesh;
  private gateLines: THREE.InstancedMesh;
  private oil: THREE.InstancedMesh;
  private pickups: THREE.InstancedMesh;
  private pickupGlow: THREE.Sprite[] = [];
  private arches: THREE.Group[] = [];
  private zones: THREE.Mesh[] = [];
  private zoneOwner: (Obstacle | null)[] = [];
  private insideZone: Obstacle | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly pt: RoadPoint = { x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1, rx: -1, rz: 0, slope: 0 };
  private time = 0;
  private seq = 1;

  constructor(road: Road) {
    this.road = road;
    const lit = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
    this.cones = new THREE.InstancedMesh(coneGeometry(), lit, MAX_CONES);
    this.barrels = new THREE.InstancedMesh(barrelGeometry(), lit, MAX_BARRELS);
    this.barricades = new THREE.InstancedMesh(barricadeGeometry(), lit, MAX_BARRICADES);
    // Gate posts: slim poles with a bright cap (colour shows waiting / passed / missed).
    const post = new THREE.CylinderGeometry(0.13, 0.16, 2.3, 10).translate(0, 1.15, 0);
    this.posts = new THREE.InstancedMesh(post, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_POSTS);
    // Glowing line across the road between a gate's posts.
    this.gateLines = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.35).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), MAX_POSTS / 2);
    this.gateLines.frustumCulled = false;
    this.gateLines.count = 0;
    this.gateLines.setColorAt(0, this.c.set(0xffffff));
    this.group.add(this.gateLines);
    this.oil = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.85 }), MAX_OIL);
    this.pickups = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_PICKUPS);
    for (const mesh of [this.cones, this.barrels, this.barricades, this.posts, this.oil, this.pickups]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
    this.posts.setColorAt(0, this.c.set(0xffffff));
    this.pickups.setColorAt(0, this.c.set(0xffffff));
    const glowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0x80ffb0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 });
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const sp = new THREE.Sprite(glowMat);
      sp.scale.setScalar(2.4);
      sp.visible = false;
      this.pickupGlow.push(sp);
      this.group.add(sp);
    }
    // Checkpoint arches (a small pool, reused as the player advances).
    const steel = new THREE.MeshStandardMaterial({ color: 0x3e4650, roughness: 0.5, metalness: 0.5 });
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.9, 1.6) });
    const signMat = new THREE.MeshBasicMaterial({ map: signTexture('CHECKPOINT', '#5ff0d8') });
    const edge = BARRIER + 0.6;
    for (let i = 0; i < ARCHES; i++) {
      const g = new THREE.Group();
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 0.4), steel);
        p.position.set(side * edge, 3, 0);
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.4, 0.06), lamp);
        l.position.set(side * edge, 3, -0.23);
        g.add(p, l);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(edge * 2 + 0.3, 0.22, 0.4), steel);
      beam.position.set(0, 5.95, 0);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(edge * 2, 0.045, 0.045), lamp);
      strip.position.set(0, 5.84, -0.22);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), signMat);
      sign.rotation.y = Math.PI;
      sign.position.set(0, 5.05, -0.22);
      g.add(beam, strip, sign);
      g.visible = false;
      this.arches.push(g);
      this.group.add(g);
    }
    // Drift / bonus zones: ribbons that follow the road.
    for (let i = 0; i < ZONES; i++) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: chevrons(), color: 0xff3a8a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.zones.push(mesh);
      this.zoneOwner.push(null);
      this.group.add(mesh);
    }
  }

  setRoad(road: Road): void {
    this.road = road;
    this.clear();
  }

  clear(): void {
    this.list.length = 0;
    this.insideZone = null;
    for (let i = 0; i < ZONES; i++) { this.zoneOwner[i] = null; this.zones[i].visible = false; }
    for (const a of this.arches) a.visible = false;
  }

  /** Add an object. Keep additions roughly in s order (spawning ahead); the list is re-sorted if needed. */
  add(kind: ObstacleKind, s: number, d: number, opts: { w?: number; len?: number; value?: number; tag?: string } = {}): Obstacle {
    this.road.pointAt(s, this.pt);
    const o: Obstacle = {
      kind, s, d, w: opts.w ?? (kind === 'barricade' ? 2 : kind === 'oil' ? 4 : 4), len: opts.len ?? (kind === 'oil' ? 6 : 40),
      state: 0, value: opts.value ?? 0, tag: opts.tag ?? '',
      x: this.pt.x + this.pt.rx * d, y: this.road.surfaceHeight(s, d), z: this.pt.z + this.pt.rz * d, heading: this.pt.heading,
      vx: 0, vy: 0, vz: 0, spin: 0, t: 0,
    };
    const last = this.list[this.list.length - 1];
    this.list.push(o);
    if (last && last.s > s) this.list.sort((a, b) => a.s - b.s);
    this.seq++;
    return o;
  }

  /** The zone the player is in (drift zone etc.), or null. */
  get zone(): Obstacle | null {
    return this.insideZone;
  }

  /** Is there an object (other than zones) within `range` ahead of s in the lateral band? Used for spawning. */
  occupied(s: number, range: number, d: number, halfW: number): boolean {
    for (const o of this.list) {
      if (o.s < s - range || o.s > s + range) continue;
      if (o.kind === 'zone' || o.kind === 'checkpoint') continue;
      if (Math.abs(o.d - d) < halfW + o.w / 2 + 0.5) return true;
    }
    return false;
  }

  /**
   * Collide / pass-test against the player for this fixed step. Returns events (valid until the next call).
   * Physical reactions (speed loss, grip on oil) are applied here so every mode behaves the same.
   */
  step(player: VehiclePhysics, prevS: number, dt: number): { events: readonly ObstacleEvent[]; count: number } {
    this.eventCount = 0;
    this.time += dt;
    const s = player.roadS, d = player.roadD;
    const hl = player.halfLength, hw = player.halfWidth;
    player.surfaceGrip = 1;
    let zoneNow: Obstacle | null = null;
    let cut = 0;
    for (let i = 0; i < this.list.length; i++) {
      const o = this.list[i];
      if (o.s < s - PRUNE_BEHIND) { cut = i + 1; continue; }
      if (o.state === 1 && (o.kind === 'cone' || o.kind === 'barrel' || o.kind === 'barricade')) this.animateKnock(o, dt);
      if (o.kind === 'zone') {
        if (s >= o.s && s <= o.s + o.len && Math.abs(d - o.d) < o.w / 2) zoneNow = o;
        continue;
      }
      if (o.s > s + 40) break;
      if (o.kind === 'gate' || o.kind === 'checkpoint') {
        if (o.state === 0 && prevS < o.s && s >= o.s) {
          const inside = o.kind === 'checkpoint' || Math.abs(d - o.d) <= o.w / 2 - hw * 0.55;
          o.state = inside ? 1 : 2;
          this.emit(inside ? (o.kind === 'gate' ? 'gate' : 'checkpoint') : 'gate-miss', o, 0);
        }
        continue;
      }
      if (o.kind === 'oil') {
        if (Math.abs(s - o.s) < o.len / 2 + hl * 0.5 && Math.abs(d - o.d) < o.w / 2 + hw * 0.3) player.surfaceGrip = 0.42;
        continue;
      }
      if (o.state !== 0) continue;
      const [ol, ow] = HALF[o.kind];
      const owW = o.kind === 'barricade' ? o.w / 2 : ow;
      if (Math.abs(s - o.s) > hl + ol || Math.abs(d - o.d) > hw + owW) continue;
      // Hit.
      o.state = 1;
      const vF = Math.max(0, player.vF);
      this.road.pointAt(o.s, this.pt);
      if (o.kind === 'pickup') { this.emit('pickup', o, 0); continue; }
      const side = Math.sign(o.d - d) || 1;
      const kick = o.kind === 'cone' ? 0.55 : o.kind === 'barrel' ? 0.45 : 0.25;
      o.vx = this.pt.fx * vF * kick + this.pt.rx * side * (2 + vF * 0.08);
      o.vz = this.pt.fz * vF * kick + this.pt.rz * side * (2 + vF * 0.08);
      o.vy = o.kind === 'cone' ? 3 + vF * 0.06 : 2;
      o.spin = (side * (4 + vF * 0.15));
      o.t = 0;
      const loss = o.kind === 'cone' ? 0.012 : o.kind === 'barrel' ? 0.08 : 0.3;
      player.applyImpulse(-this.pt.fx * vF * loss, -this.pt.fz * vF * loss, (o.kind === 'cone' ? 0.05 : 0.35) * -side);
      this.emit(o.kind, o, vF * loss);
    }
    if (cut > 0) this.list.splice(0, cut);
    if (zoneNow !== this.insideZone) {
      if (this.insideZone) this.emit('zone-exit', this.insideZone, 0);
      if (zoneNow) this.emit('zone-enter', zoneNow, 0);
      this.insideZone = zoneNow;
    }
    return { events: this.events, count: this.eventCount };
  }

  private emit(kind: ObstacleEvent['kind'], o: Obstacle, impact: number): void {
    const ev = this.events[this.eventCount] ?? (this.events[this.eventCount] = { kind, o, impact });
    ev.kind = kind;
    ev.o = o;
    ev.impact = impact;
    this.eventCount++;
  }

  private animateKnock(o: Obstacle, dt: number): void {
    if (o.t > 1.6) return;
    o.t += dt;
    o.x += o.vx * dt;
    o.z += o.vz * dt;
    o.y += o.vy * dt;
    o.vy -= 14 * dt;
    const ground = this.road.surfaceHeight(o.s, o.d);
    if (o.y < ground) { o.y = ground; o.vy = Math.abs(o.vy) * 0.25; o.vx *= 0.6; o.vz *= 0.6; }
  }

  /** Update instance transforms around the player (render space = absolute − origin). */
  render(origin: THREE.Vector3, playerS: number): void {
    let nc = 0, nb = 0, nr = 0, np = 0, no = 0, nk = 0, na = 0, ng = 0;
    const lo = playerS - VIEW_BEHIND, hi = playerS + VIEW_AHEAD;
    for (let z = 0; z < ZONES; z++) {
      const owner = this.zoneOwner[z];
      if (owner && (owner.s + owner.len < lo || owner.s > hi || !this.list.includes(owner))) { this.zoneOwner[z] = null; this.zones[z].visible = false; }
    }
    for (const o of this.list) {
      if (o.s > hi) break;
      if (o.s < lo && o.kind !== 'zone') continue;
      const knocked = o.state === 1 && o.t > 1.5;
      switch (o.kind) {
        case 'cone':
          // Arcade-sized (about 1 m tall) so they read from the chase camera.
          if (!knocked && nc < MAX_CONES) this.place(this.cones, nc++, o, origin, 1.35, 1.35, 1.35);
          break;
        case 'barrel':
          if (!knocked && nb < MAX_BARRELS) this.place(this.barrels, nb++, o, origin, 1.2, 1.2, 1.2);
          break;
        case 'barricade':
          if (!knocked && nr < MAX_BARRICADES) this.place(this.barricades, nr++, o, origin, o.w / 2, 1.25, 1.2);
          break;
        case 'gate': {
          const col = o.state === 0 ? 0xfff2c8 : o.state === 1 ? 0x40ff90 : 0xff3040;
          if (ng < MAX_POSTS / 2) {
            this.q.setFromEuler(this.e.set(0, o.heading, 0));
            this.road.pointAt(o.s, this.pt);
            this.m.compose(this.v.set(this.pt.x + this.pt.rx * o.d - origin.x, this.road.surfaceHeight(o.s, o.d) + 0.04 - origin.y, this.pt.z + this.pt.rz * o.d - origin.z), this.q, this.sc.set(o.w, 1, 1));
            this.gateLines.setMatrixAt(ng, this.m);
            this.gateLines.setColorAt(ng, this.c.set(col).multiplyScalar(o.state === 0 ? 0.9 : 1.2));
            ng++;
          }
          for (const side of [-1, 1]) {
            if (np >= MAX_POSTS) break;
            this.road.pointAt(o.s, this.pt);
            const dd = o.d + side * o.w / 2;
            this.m.makeTranslation(this.pt.x + this.pt.rx * dd - origin.x, this.road.surfaceHeight(o.s, dd) - origin.y, this.pt.z + this.pt.rz * dd - origin.z);
            this.posts.setMatrixAt(np, this.m);
            this.posts.setColorAt(np, this.c.set(col).multiplyScalar(o.state === 0 ? 1.6 : 2));
            np++;
          }
          break;
        }
        case 'oil':
          if (no < MAX_OIL) {
            this.road.pointAt(o.s, this.pt);
            this.q.setFromEuler(this.e.set(0, o.heading, 0));
            this.m.compose(this.v.set(o.x - origin.x, o.y + 0.025 - origin.y, o.z - origin.z), this.q, this.sc.set(o.w / 2, 1, o.len / 2));
            this.oil.setMatrixAt(no++, this.m);
          }
          break;
        case 'pickup':
          if (o.state === 0 && nk < MAX_PICKUPS) {
            const bob = 1.1 + Math.sin(this.time * 3 + o.s) * 0.15;
            this.q.setFromEuler(this.e.set(0, this.time * 2.4, 0));
            this.m.compose(this.v.set(o.x - origin.x, o.y + bob - origin.y, o.z - origin.z), this.q, this.sc.set(1, 1, 1));
            this.pickups.setMatrixAt(nk, this.m);
            this.pickups.setColorAt(nk, this.c.set(o.tag === 'time' ? 0x60b8ff : o.tag === 'nitro' ? 0xb070ff : 0x50ff90).multiplyScalar(1.6));
            const glow = this.pickupGlow[nk];
            glow.visible = true;
            glow.position.copy(this.v);
            (glow.material as THREE.SpriteMaterial).color.set(o.tag === 'time' ? 0x60b8ff : o.tag === 'nitro' ? 0xb070ff : 0x50ff90);
            nk++;
          }
          break;
        case 'checkpoint':
          if (na < ARCHES && o.s >= lo) {
            const a = this.arches[na++];
            a.visible = true;
            a.position.set(o.x - origin.x, o.y - origin.y, o.z - origin.z);
            a.rotation.y = o.heading;
            a.scale.x = this.road.widthScaleAt(o.s);
          }
          break;
        case 'zone':
          if (o.s + o.len >= lo) this.showZone(o, origin);
          break;
      }
    }
    this.cones.count = nc;
    this.barrels.count = nb;
    this.barricades.count = nr;
    this.posts.count = np;
    this.gateLines.count = ng;
    this.gateLines.instanceMatrix.needsUpdate = true;
    if (this.gateLines.instanceColor) this.gateLines.instanceColor.needsUpdate = true;
    this.oil.count = no;
    this.pickups.count = nk;
    for (let i = nk; i < MAX_PICKUPS; i++) this.pickupGlow[i].visible = false;
    for (let i = na; i < ARCHES; i++) this.arches[i].visible = false;
    for (const mesh of [this.cones, this.barrels, this.barricades, this.posts, this.oil, this.pickups]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    // Zones are built in absolute space relative to their start; re-position each frame.
    for (let z = 0; z < ZONES; z++) {
      const owner = this.zoneOwner[z];
      if (!owner) continue;
      this.zones[z].position.set(owner.x - origin.x, owner.y - origin.y, owner.z - origin.z);
      const mat = this.zones[z].material as THREE.MeshBasicMaterial;
      mat.opacity = owner === this.insideZone ? 0.95 : 0.6;
    }
  }

  private place(mesh: THREE.InstancedMesh, i: number, o: Obstacle, origin: THREE.Vector3, sx: number, sy = 1, sz = 1): void {
    const tilt = o.state === 1 ? Math.min(1.5, o.t * 4) : 0;
    this.q.setFromEuler(this.e.set(tilt * 0.9, o.heading + o.spin * o.t * 0.2, tilt * 0.5));
    this.m.compose(this.v.set(o.x - origin.x, o.y - origin.y, o.z - origin.z), this.q, this.sc.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  /** Assign a pooled ribbon mesh to a zone (built once per assignment, follows the road). */
  private showZone(o: Obstacle, _origin: THREE.Vector3): void {
    if (this.zoneOwner.includes(o)) return;
    const slot = this.zoneOwner.indexOf(null);
    if (slot < 0) return;
    this.zoneOwner[slot] = o;
    const mesh = this.zones[slot];
    const n = Math.max(2, Math.ceil(o.len / 4));
    const pos = new Float32Array((n + 1) * 2 * 3), uv = new Float32Array((n + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = o.s + (o.len * i) / n;
      this.road.pointAt(s, this.pt);
      for (let k = 0; k < 2; k++) {
        const dd = o.d + (k === 0 ? -1 : 1) * o.w / 2;
        const j = i * 2 + k;
        pos[j * 3] = this.pt.x + this.pt.rx * dd - o.x;
        pos[j * 3 + 1] = this.road.surfaceHeight(s, dd) + 0.035 - o.y;
        pos[j * 3 + 2] = this.pt.z + this.pt.rz * dd - o.z;
        uv[j * 2] = k;
        uv[j * 2 + 1] = (o.len * i) / n / 12;
      }
      if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    mesh.geometry = g;
    (mesh.material as THREE.MeshBasicMaterial).color.set(o.tag === 'bonus' ? 0x40d8ff : 0xff3a8a);
    mesh.visible = true;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }
}
