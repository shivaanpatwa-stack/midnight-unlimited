/**
 * Procedural driver's-seat interior. One reusable kit, varied by vehicle type, sized from
 * each car's own body numbers and laid out around the driver's eye, so every car keeps a
 * clear road view. Geometry is merged per material (a handful of draw calls) and only
 * attached to the car while the cockpit camera is in use.
 *
 * It holds no gameplay state: `update` draws the values it is given on canvas screens.
 * Model frame: the car faces +Z and the driver's left is +X.
 */
import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { DamageSnapshot } from '../game/damage/DamageTypes';
import type { BodySampler } from './BodyGen';
import { box, merge } from './CarParts';
import type { VehicleClass, VehicleDef } from './VehicleDefs';

type Style = 'sport' | 'luxury' | 'race' | 'electric';

const STYLE_OF: Partial<Record<VehicleClass, Style>> = {
  sedan: 'luxury', gt: 'luxury', suv: 'luxury',
  track: 'race', rally: 'race', hyper: 'race',
  electric: 'electric', concept: 'electric',
};

interface Kit {
  trim: number;
  /** Stitching / accent strips: null = the car's paint colour. */
  accent: number | null;
  screen: string;
  wheelR: number;
  /** Eye height below the roof (m): larger = lower seat. */
  seat: number;
  clusterW: number;
}

const KITS: Record<Style, Kit> = {
  sport: { trim: 0x1b1c20, accent: null, screen: '#ff7a3c', wheelR: 0.162, seat: 0.23, clusterW: 0.3 },
  luxury: { trim: 0x2a2320, accent: 0x9a7b58, screen: '#e8d9bd', wheelR: 0.178, seat: 0.2, clusterW: 0.34 },
  race: { trim: 0x141518, accent: 0xc8202a, screen: '#ffd23c', wheelR: 0.15, seat: 0.235, clusterW: 0.27 },
  electric: { trim: 0x2b2f36, accent: 0x4fb8d8, screen: '#62d8ff', wheelR: 0.165, seat: 0.21, clusterW: 0.36 },
};

export interface CockpitData {
  speed: number;
  unit: string;
  gear: number;
  moving: boolean;
  manual: boolean;
  rpm: number;
  shiftLight: number;
  nitro: number;
  nitroActive: boolean;
  /** -1 (left) .. 1 (right). */
  steer: number;
  handbrake: boolean;
  headlights: boolean;
  damage: Readonly<DamageSnapshot>;
  daylight: number;
  tunnel: number;
  roadS: number;
  roadD: number;
  agents: readonly { active: boolean; s: number; d: number }[];
  reducedMotion: boolean;
}

const CW = 512, CH = 384; // instrument canvas: 512x256 cluster + 512x128 centre screen
const MW = 192, MH = 64;

/** Straight bar between two points. */
function beam(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const g = new THREE.BoxGeometry(w, dir.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** Flat panel facing `eye`, showing the given slice (v0..v1) of its texture. */
function panel(w: number, h: number, at: THREE.Vector3, eye: THREE.Vector3, v0 = 0, v1 = 1): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + (v1 - v0) * uv.getY(i));
  g.applyMatrix4(new THREE.Matrix4().lookAt(eye, at, new THREE.Vector3(0, 1, 0)));
  return g.translate(at.x, at.y, at.z);
}

function screen(w: number, h: number): { g: CanvasRenderingContext2D; map: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  return { g: canvas.getContext('2d')!, map };
}

export class Cockpit {
  readonly root = new THREE.Group();
  /** Driver's eye point in the car body's frame. */
  readonly eye = new THREE.Vector3();
  private readonly style: Style;
  private readonly kit: Kit;
  private readonly wheel = new THREE.Group();
  private readonly dash = screen(CW, CH);
  private readonly mirror = screen(MW, MH);
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private timer = 1;
  private mirrorTimer = 1;
  private key = '';
  private angle = 0;

  constructor(def: VehicleDef, s: BodySampler, paint: string) {
    const b = def.body;
    this.style = STYLE_OF[def.archetype] ?? 'sport';
    const kit = (this.kit = KITS[this.style]);
    const roof = b.style?.roof ?? 'hard';

    // ---- measurements ----
    const ez = b.roofFrontZ - 0.22;
    const cabin = s.cabinBase(ez + 0.3).w;
    const ex = cabin * 0.46;
    const eye = this.eye.set(ex, b.roofH - kit.seat, ez);
    const at = (x: number, y: number, z: number) => new THREE.Vector3(ex + x, eye.y + y, ez + z);
    const span = b.windshieldZ - ez;
    const zN = ez + Math.min(0.6, span - 0.14); // dashboard face
    const dashY = eye.y - 0.26;
    const halfW = s.cabinBase(b.windshieldZ - 0.1).w;
    const roofW = cabin * (1 - s.st.tumblehome) * 0.96;
    const cowl = Math.min(s.cabinBase(b.windshieldZ).y, dashY + 0.05);

    const trim: THREE.BufferGeometry[] = [];
    const soft: THREE.BufferGeometry[] = [];
    const accent: THREE.BufferGeometry[] = [];

    // ---- dashboard ----
    const depth = b.windshieldZ - zN + 0.02;
    const wide = Math.max(halfW, cabin) * 2;
    soft.push(box(wide, 0.05, depth, 0, dashY - 0.025, zN + depth / 2, Math.atan2(dashY - cowl, depth) * 0.5));
    if (this.style === 'race') {
      // Bare crossbar and a small pod.
      trim.push(box(wide, 0.1, 0.05, 0, dashY - 0.1, zN + 0.05));
      soft.push(box(wide, 0.5, 0.04, 0, dashY - 0.28, zN + 0.1));
    } else {
      trim.push(box(wide, 0.32, 0.06, 0, dashY - 0.19, zN + 0.05, -0.12));
      accent.push(box(wide * 0.97, this.style === 'luxury' ? 0.03 : 0.012, 0.014, 0, dashY - 0.075, zN + 0.005));
      // Air vents.
      if (this.style !== 'electric') for (const x of [cabin * 0.93, 0.13, -0.13, -cabin * 0.93]) trim.push(box(0.1, 0.045, 0.03, x, dashY - 0.12, zN));
    }
    // Firewall closing the gap between the dashboard and the bonnet's rear edge.
    const lip = s.top(b.windshieldZ - 0.05) + 0.014;
    soft.push(box(halfW * 1.9, 0.5, 0.02, 0, lip - 0.25, b.windshieldZ - 0.05));
    // ---- instrument binnacle ----
    const cw = kit.clusterW, ch = cw / 2;
    const cluster = at(0, -0.25, zN - ez - 0.03);
    soft.push(box(cw + 0.05, 0.016, 0.13, ex, cluster.y + ch / 2 + 0.012, cluster.z + 0.01, 0.1));
    soft.push(box(cw + 0.04, ch + 0.03, 0.02, ex, cluster.y, cluster.z + 0.045, 0.45));
    // ---- centre console & screen ----
    const centre = new THREE.Vector3(Math.min(0, ex - cw * 0.5 - 0.15), dashY - (this.style === 'electric' ? 0.02 : 0.055), zN - 0.03);
    const infoW = this.style === 'electric' ? 0.3 : 0.22;
    const centreAim = new THREE.Vector3(centre.x + (ex - centre.x) * 0.3, centre.y + 0.1, ez);
    trim.push(panelBox(infoW + 0.02, infoW / 4 + 0.02, centre, centreAim));
    const floor = b.clearance + 0.12;
    trim.push(box(0.2, Math.max(0.1, dashY - 0.28 - floor), 0.8, 0, (dashY - 0.28 + floor) / 2, zN - 0.3));
    accent.push(box(0.205, 0.008, 0.7, 0, dashY - 0.275, zN - 0.3));
    // ---- doors ----
    const doorY = Math.min(s.cabinBase(ez).y, eye.y - 0.2);
    for (const sd of [-1, 1]) {
      trim.push(box(0.06, 0.5, b.windshieldZ - ez + 0.8, sd * (cabin + 0.01), doorY - 0.25, (b.windshieldZ + ez - 0.8) / 2));
      accent.push(box(0.07, 0.012, b.windshieldZ - ez + 0.6, sd * (cabin + 0.005), doorY - 0.05, (b.windshieldZ + ez - 0.8) / 2));
    }
    // ---- windscreen frame & roof ----
    const pillar = roof === 'canopy' ? 0.028 : this.style === 'luxury' ? 0.055 : 0.046;
    for (const sd of [-1, 1]) {
      soft.push(beam(new THREE.Vector3(sd * halfW, cowl - 0.04, b.windshieldZ - 0.02), new THREE.Vector3(sd * roofW, b.roofH - 0.03, b.roofFrontZ), pillar, pillar));
      if (roof === 'hard') soft.push(beam(new THREE.Vector3(sd * roofW, b.roofH - 0.035, b.roofFrontZ), new THREE.Vector3(sd * roofW, b.roofH - 0.035, b.roofRearZ), 0.06, 0.05));
    }
    if (roof !== 'canopy') soft.push(box(roofW * 2, 0.06, 0.07, 0, b.roofH - 0.05, b.roofFrontZ + 0.02));
    if (roof === 'hard') soft.push(box(roofW * 2, 0.02, b.roofFrontZ - b.roofRearZ, 0, b.roofH - 0.012, (b.roofFrontZ + b.roofRearZ) / 2));
    // Roll cage.
    if (this.style === 'race' && roof === 'hard') {
      const side = roofW * 0.93;
      for (const sd of [-1, 1]) trim.push(beam(new THREE.Vector3(sd * cabin * 0.95, doorY - 0.3, zN + 0.1), new THREE.Vector3(sd * side, b.roofH - 0.07, b.roofFrontZ + 0.01), 0.03, 0.03));
    }
    // ---- mirrors ----
    const rear = at(-0.24, 0.085, 0.45);
    const mirrorGeos = [panel(0.2, 0.052, rear, eye)];
    soft.push(panelBox(0.212, 0.064, rear, eye));
    soft.push(box(0.016, 0.07, 0.016, rear.x, rear.y + 0.06, rear.z + 0.02));
    for (const sd of [-1, 1]) {
      const p = new THREE.Vector3(sd * (cabin + 0.1), eye.y - 0.17, ez + Math.min(0.62, span - 0.1));
      mirrorGeos.push(panel(0.15, 0.085, p, eye));
      trim.push(panelBox(0.168, 0.102, p, eye));
      trim.push(box(0.1, 0.02, 0.03, sd * (cabin + 0.05), p.y - 0.045, p.z + 0.02));
    }

    // ---- steering wheel ----
    const R = kit.wheelR;
    const column = new THREE.Group();
    column.position.copy(at(0, -0.465, Math.min(0.43, zN - ez - 0.13)));
    column.rotation.x = 0.36;
    column.add(this.wheel);
    const rim: THREE.BufferGeometry[] = [];
    const marks: THREE.BufferGeometry[] = [];
    if (this.style === 'race') {
      // Flat-topped motorsport yoke.
      rim.push(box(R * 1.5, 0.026, 0.03, 0, R * 0.62, 0), box(R * 1.2, 0.024, 0.028, 0, -R * 0.8, 0));
      for (const sd of [-1, 1]) rim.push(new THREE.CapsuleGeometry(0.02, R * 1.05, 4, 8).rotateZ(sd * 0.12).translate(sd * R * 0.88, -0.01, 0));
      rim.push(box(R * 1.7, 0.1, 0.025, 0, -0.01, 0.005));
      for (let i = 0; i < 6; i++) marks.push(box(0.012, 0.012, 0.006, (i - 2.5) * 0.03, 0.02 - (i % 2) * 0.03, -0.012));
    } else {
      rim.push(new THREE.TorusGeometry(R, this.style === 'luxury' ? 0.015 : 0.0165, 8, 40));
      rim.push(box(R * 1.95, 0.034, 0.016, 0, -0.005, 0.008));
      if (this.style !== 'electric') rim.push(box(0.036, R, 0.016, 0, -R / 2, 0.008));
      rim.push(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 20).rotateX(Math.PI / 2));
    }
    marks.push(box(0.026, 0.037, 0.037, 0, this.style === 'race' ? R * 0.62 : R, 0)); // top-centre marker
    trim.push(beam(column.position.clone(), new THREE.Vector3(ex, column.position.y + 0.06, zN + 0.05), 0.05, 0.05));

    // ---- materials & meshes ----
    const mat = <T extends THREE.Material>(m: T): T => (this.mats.push(m), m);
    const trimMat = mat(new THREE.MeshStandardMaterial({ color: kit.trim, emissive: kit.trim, emissiveIntensity: 0.28, roughness: 0.72, metalness: 0.15, envMapIntensity: 0.5 }));
    const softMat = mat(new THREE.MeshStandardMaterial({ color: 0x0c0d10, emissive: 0x0a0b0e, emissiveIntensity: 0.5, roughness: 0.95, envMapIntensity: 0.3 }));
    const accentMat = mat(new THREE.MeshStandardMaterial({ color: kit.accent ?? new THREE.Color(paint).getHex(), roughness: 0.45, metalness: 0.25, envMapIntensity: 0.6 }));
    const dashMat = mat(new THREE.MeshBasicMaterial({ map: this.dash.map, color: 0xb4b4b4, toneMapped: false, fog: false }));
    const mirrorMat = mat(new THREE.MeshBasicMaterial({ map: this.mirror.map, fog: false }));
    const add = (parent: THREE.Object3D, parts: THREE.BufferGeometry[], m: THREE.Material): THREE.Mesh => {
      const g = merge(parts);
      for (const p of parts) p.dispose();
      this.geos.push(g);
      const mesh = new THREE.Mesh(g, m);
      parent.add(mesh);
      return mesh;
    };
    add(this.root, trim, trimMat);
    add(this.root, soft, softMat);
    add(this.root, accent, accentMat);
    add(this.root, [panel(cw, ch, cluster, eye, 1 / 3, 1), panel(infoW, infoW / 4, centre, centreAim, 0, 1 / 3)], dashMat);
    add(this.root, mirrorGeos, mirrorMat);
    add(this.wheel, rim, mat(new THREE.MeshStandardMaterial({ color: 0x3a3c42, emissive: 0x3a3c42, emissiveIntensity: 0.3, roughness: 0.6, envMapIntensity: 0.6 })));
    add(this.wheel, marks, accentMat);
    this.root.add(column);
    // Windscreen: a barely-there tint so the glass reads without dimming the road.
    if (roof !== 'open') {
      const glass = new THREE.BufferGeometry();
      const y0 = cowl - 0.02, y1 = b.roofH - 0.05, z0 = b.windshieldZ - 0.02, z1 = b.roofFrontZ;
      glass.setAttribute('position', new THREE.Float32BufferAttribute([-halfW, y0, z0, halfW, y0, z0, roofW, y1, z1, -roofW, y1, z1], 3));
      glass.setIndex([0, 1, 2, 0, 2, 3]);
      this.geos.push(glass);
      this.root.add(new THREE.Mesh(glass, mat(new THREE.MeshBasicMaterial({ color: 0x88a4c0, transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide, fog: false }))));
    }
  }

  update(dt: number, d: CockpitData): void {
    // Purely visual: about 110 degrees of lock, easing back to centre when the keys are released.
    this.angle += (clamp(d.steer, -1, 1) * 1.9 - this.angle) * damp(10, dt);
    this.wheel.rotation.z = this.angle;
    this.timer += dt;
    if (this.timer >= 1 / 20) {
      this.timer = 0;
      const i = d.damage;
      const blink = d.reducedMotion || (performance.now() % 700) < 420;
      const key = `${Math.round(d.speed)}|${d.unit}|${d.gear}|${d.moving}|${d.manual}|${Math.round(d.rpm * 60)}|${Math.round(d.nitro * 60)}|${d.nitroActive}|${Math.ceil(i.integrity)}|${i.severity}|${i.recovering}|${i.enabled}|${i.lights.headLeft}${i.lights.headRight}${i.lights.tail}|${d.handbrake}|${d.headlights}|${blink}`;
      if (key !== this.key) {
        this.key = key;
        this.drawDash(d, blink);
        this.dash.map.needsUpdate = true;
      }
    }
    this.mirrorTimer += dt;
    if (this.mirrorTimer >= 1 / 12) {
      this.mirrorTimer = 0;
      this.drawMirror(d);
      this.mirror.map.needsUpdate = true;
    }
  }

  private drawDash(d: CockpitData, blink: boolean): void {
    const g = this.dash.g;
    const tint = this.kit.screen;
    const rpm = clamp(d.rpm, 0, 1);
    const hot = rpm > 0.88;
    const gear = d.gear === -1 ? 'R' : !d.moving && !d.manual ? 'N' : String(d.gear);
    const speed = String(Math.round(d.speed));
    g.globalAlpha = 1;
    g.fillStyle = '#05070b';
    g.fillRect(0, 0, CW, CH);
    g.textBaseline = 'alphabetic';
    const text = (t: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center') => {
      g.font = `700 ${size}px "Helvetica Neue", Arial, sans-serif`;
      g.fillStyle = color;
      g.textAlign = align;
      g.fillText(t, x, y);
    };
    const bar = (x: number, y: number, w: number, h: number, f: number, color: string) => {
      g.fillStyle = '#1b2028';
      g.fillRect(x, y, w, h);
      g.fillStyle = color;
      g.fillRect(x, y, w * clamp(f, 0, 1), h);
    };
    const dial = (x: number, y: number, r: number, f: number, color: string) => {
      const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      g.lineWidth = 12;
      g.strokeStyle = '#1b2028';
      g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke();
      g.strokeStyle = '#70242a';
      g.beginPath(); g.arc(x, y, r, a0 + (a1 - a0) * 0.88, a1); g.stroke();
      g.strokeStyle = color;
      g.beginPath(); g.arc(x, y, r, a0, a0 + (a1 - a0) * f + 0.001); g.stroke();
    };
    const rpmColor = hot ? '#ff3b3b' : tint;
    const nitroColor = d.nitroActive ? '#8ff0ff' : '#2fa8ff';
    switch (this.style) {
      case 'race': {
        // Shift-light strip, big gear.
        for (let i = 0; i < 15; i++) {
          g.fillStyle = rpm * 15 > i ? (i > 12 ? '#ff3b3b' : i > 8 ? '#ffd23c' : '#46e07a') : '#1b2028';
          g.fillRect(14 + i * 32.5, 12, 27, 26);
        }
        text(gear, 256, 178, 150, hot ? '#ff3b3b' : '#ffffff');
        text(speed, 96, 130, 76, '#ffffff');
        text(d.unit, 96, 162, 24, '#93a0b0');
        text(String(Math.round(rpm * 90) * 100), 416, 130, 50, rpmColor);
        text('RPM', 416, 162, 24, '#93a0b0');
        break;
      }
      case 'electric':
        text(speed, 256, 136, 128, '#ffffff');
        text(d.unit, 256, 172, 26, '#93a0b0');
        text(gear, 72, 122, 64, tint);
        text('GEAR', 72, 156, 22, '#93a0b0');
        text(`${Math.round(rpm * 100)}%`, 440, 122, 52, rpmColor);
        text('MOTOR', 440, 156, 22, '#93a0b0');
        bar(20, 14, 472, 12, rpm, rpmColor);
        break;
      case 'luxury':
        text(speed, 256, 118, 84, '#ffffff');
        text(d.unit, 256, 156, 24, '#93a0b0');
        dial(86, 104, 72, rpm, rpmColor);
        text(String(Math.round(rpm * 70) / 10), 86, 112, 38, '#ffffff');
        text('x1000', 86, 140, 18, '#93a0b0');
        dial(426, 104, 72, d.nitro, nitroColor);
        text(gear, 426, 122, 60, tint);
        break;
      default:
        dial(150, 112, 92, rpm, rpmColor);
        text(gear, 150, 138, 92, hot ? '#ff3b3b' : '#ffffff');
        text('RPM', 150, 186, 20, '#93a0b0');
        text(speed, 384, 126, 112, '#ffffff');
        text(d.unit, 384, 162, 26, '#93a0b0');
    }
    // Nitro bar (all styles).
    text('NOS', 20, 244, 20, nitroColor, 'left');
    bar(72, 229, 190, 14, d.nitro, nitroColor);
    // Warning lamps.
    const i = d.damage;
    const broken = i.lights.headLeft !== 'ok' || i.lights.headRight !== 'ok' || i.lights.tail !== 'ok';
    const lamp = (x: number, label: string, on: boolean, color: string) => text(label, x, 245, 24, on ? color : '#1d222a');
    lamp(306, '(P)', d.handbrake, '#ff4a3c');
    lamp(364, 'LAMP', broken ? blink : d.headlights, broken ? '#ffb020' : '#46e07a');
    lamp(422, '!', i.enabled && i.integrity < 80, '#ffb020');
    lamp(470, 'STOP', i.enabled && i.integrity < 40 && (i.severity !== 'critical' || blink), '#ff3b3b');

    // ---- centre screen: vehicle status ----
    const y = 256;
    g.fillStyle = '#090d13';
    g.fillRect(0, y, CW, 128);
    const health = !i.enabled ? '#93a0b0' : i.integrity < 20 ? '#ff3b3b' : i.integrity < 60 ? '#ffb020' : '#46e07a';
    text('INTEGRITY', 22, y + 38, 26, '#93a0b0', 'left');
    text(i.enabled ? `${Math.max(0, Math.ceil(i.integrity))}%` : 'OFF', 490, y + 46, 46, health, 'right');
    bar(22, y + 62, 468, 16, i.enabled ? i.integrity / 100 : 1, health);
    const status = !i.enabled ? 'DAMAGE OFF' : i.recovering ? 'RECOVERING' : i.severity === 'critical' ? 'CRITICAL DAMAGE' : i.integrity < 80 ? 'CHECK VEHICLE' : 'ALL SYSTEMS OK';
    text(status, 22, y + 112, 26, i.severity === 'critical' && !blink ? '#3a1416' : health, 'left');
    text(d.nitroActive ? 'BOOST' : `NOS ${Math.round(d.nitro * 100)}%`, 490, y + 112, 26, nitroColor, 'right');
  }

  /** Cheap stand-in for a reflection: the road behind with the real traffic plotted on it. */
  private drawMirror(d: CockpitData): void {
    const g = this.mirror.g;
    const day = d.daylight * (1 - d.tunnel);
    const mix = (n: number, l: number) => Math.round(n + (l - n) * day);
    const hz = 26;
    g.fillStyle = `rgb(${mix(16 + d.tunnel * 40, 150)},${mix(20 + d.tunnel * 18, 172)},${mix(34, 196)})`;
    g.fillRect(0, 0, MW, hz);
    g.fillStyle = `rgb(${mix(9, 78)},${mix(11, 84)},${mix(16, 82)})`;
    g.fillRect(0, hz, MW, MH - hz);
    // The plotted road shifts with the car's lateral position. f: pixels per (metre / metre).
    const f = 100, cx = MW / 2, eyeH = 1.3;
    const px = (lat: number, z: number) => cx + ((lat - d.roadD) / z) * f;
    const py = (z: number) => hz + (eyeH / z) * f;
    g.fillStyle = `rgb(${mix(20, 62)},${mix(22, 64)},${mix(28, 70)})`;
    g.beginPath();
    g.moveTo(px(-8.6, 3), py(3)); g.lineTo(px(8.6, 3), py(3)); g.lineTo(px(8.6, 150), py(150)); g.lineTo(px(-8.6, 150), py(150));
    g.fill();
    g.strokeStyle = 'rgba(190,200,215,0.4)';
    g.lineWidth = 1;
    for (const lat of [-7.2, -3.6, 0, 3.6, 7.2]) {
      g.beginPath(); g.moveTo(px(lat, 3), py(3)); g.lineTo(px(lat, 150), py(150)); g.stroke();
    }
    for (const a of d.agents) {
      const z = d.roadS - a.s;
      if (!a.active || z < 4 || z > 130) continue;
      const x = px(a.d, z), base = py(z), w = (1.8 / z) * f, h = w * 0.72;
      g.fillStyle = `rgb(${mix(14, 48)},${mix(15, 50)},${mix(20, 58)})`;
      g.fillRect(x - w / 2, base - h, w, h);
      g.fillStyle = '#fff4d8';
      const r = Math.max(1.1, w * 0.12);
      for (const sd of [-1, 1]) {
        g.beginPath(); g.arc(x + sd * w * 0.34, base - h * 0.42, r, 0, 7); g.fill();
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.dash.map.dispose();
    this.mirror.map.dispose();
  }
}

/** Thin housing just behind a panel. */
function panelBox(w: number, h: number, at: THREE.Vector3, eye: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, 0.02).translate(0, 0, -0.012);
  g.applyMatrix4(new THREE.Matrix4().lookAt(eye, at, new THREE.Vector3(0, 1, 0)));
  return g.translate(at.x, at.y, at.z);
}
