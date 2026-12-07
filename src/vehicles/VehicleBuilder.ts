/**
 * Procedural vehicle geometry. Bodies are extruded side silhouettes (with
 * wheel-arch cut-outs) so each archetype has a recognisable profile, then
 * layered with a glass greenhouse, roof panel, lights, aero and wheels.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyShape } from './VehicleDefs';
import type { BodyKit, CustomizationConfig, SpoilerType, WheelDesign } from './Customization';
import { glowTexture } from '../world/Textures';

// ---------------- geometry helpers ----------------

function bodyProfile(b: BodyShape): THREE.Shape {
  const L2 = b.length / 2;
  const zF = b.axleShift + b.wheelbase / 2;
  const zR = b.axleShift - b.wheelbase / 2;
  const R = b.wheelRadius;
  const Ra = R + 0.06;
  const cl = b.clearance;
  const pts: [number, number][] = [];
  pts.push([-L2 + 0.12, cl]);
  const arch = (zc: number) => {
    pts.push([zc - Ra, cl]);
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI - (i / 10) * Math.PI;
      pts.push([zc + Math.cos(a) * Ra, R + Math.sin(a) * Ra]);
    }
    pts.push([zc + Ra, cl]);
  };
  arch(zR);
  arch(zF);
  pts.push([L2 - 0.18, cl + 0.02]);
  pts.push([L2 - 0.02, cl + 0.14]);
  pts.push([L2, b.noseH - 0.12]);
  pts.push([L2 - 0.08, b.noseH]);
  const hoodMid = (L2 + b.windshieldZ) / 2;
  pts.push([hoodMid, (b.noseH + b.hoodH) / 2 + 0.05]);
  pts.push([b.windshieldZ, b.hoodH]);
  pts.push([b.rearGlassZ, b.beltH]);
  const deckEnd = Math.min(-L2 + 0.16, b.rearGlassZ - 0.06);
  if (Math.abs(b.deckH - b.beltH) > 0.03) pts.push([b.rearGlassZ - 0.03, b.deckH]);
  pts.push([deckEnd, b.tailH]);
  pts.push([-L2, b.tailH - 0.12]);
  pts.push([-L2 - 0.01, cl + 0.18]);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  return shape;
}

function cabinProfile(b: BodyShape): THREE.Shape {
  const base = Math.min(b.hoodH, b.beltH) - 0.04;
  const s = new THREE.Shape();
  s.moveTo(b.windshieldZ - 0.02, base);
  s.lineTo(b.roofFrontZ, b.roofH);
  s.lineTo(b.roofRearZ, b.roofH);
  s.lineTo(b.rearGlassZ + 0.02, Math.max(b.beltH, base) - 0.02);
  s.closePath();
  return s;
}

/** Extrude a (z,y) profile across the car width (x), centred. */
function extrudeSide(shape: THREE.Shape, width: number, bevel = 0.04): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  g.rotateY(-Math.PI / 2);
  g.translate((width - bevel * 2) / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}

const rimCache = new Map<string, THREE.BufferGeometry>();
/** Rim geometry facing +X (outer face at x = +0), radius r. */
export function rimGeometry(design: WheelDesign, r: number): THREE.BufferGeometry {
  const key = design + r.toFixed(3);
  const c = rimCache.get(key);
  if (c) return c;
  const parts: THREE.BufferGeometry[] = [];
  const rr = r * 0.7;
  const disk = new THREE.CylinderGeometry(rr, rr, 0.03, 24).rotateZ(Math.PI / 2);
  parts.push(disk.clone().translate(-0.06, 0, 0));
  const lip = new THREE.TorusGeometry(rr, 0.022, 6, 28).rotateY(Math.PI / 2);
  parts.push(lip);
  parts.push(new THREE.CylinderGeometry(rr * 0.18, rr * 0.18, 0.06, 10).rotateZ(Math.PI / 2).translate(0.0, 0, 0));
  const spoke = (angle: number, width: number, depthX: number, tilt = 0) => {
    const g = new THREE.BoxGeometry(depthX, rr * 0.95, width);
    g.translate(0, rr * 0.5, 0);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(angle));
    if (tilt) g.applyMatrix4(new THREE.Matrix4().makeRotationY(tilt));
    return g;
  };
  switch (design) {
    case 'spoke5':
      for (let i = 0; i < 5; i++) parts.push(spoke((i / 5) * Math.PI * 2, 0.07, 0.05));
      break;
    case 'mesh':
      for (let i = 0; i < 14; i++) parts.push(spoke((i / 14) * Math.PI * 2, 0.018, 0.04, i % 2 ? 0.25 : -0.25));
      break;
    case 'dish': {
      parts.push(new THREE.CylinderGeometry(rr * 0.95, rr * 0.95, 0.02, 24).rotateZ(Math.PI / 2).translate(-0.005, 0, 0));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2).translate(0.01, Math.cos(a) * rr * 0.35, Math.sin(a) * rr * 0.35));
      }
      break;
    }
    case 'turbine':
      for (let i = 0; i < 12; i++) parts.push(spoke((i / 12) * Math.PI * 2, 0.035, 0.04, 0.5));
      break;
    case 'split6':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(spoke(a - 0.09, 0.03, 0.05));
        parts.push(spoke(a + 0.09, 0.03, 0.05));
      }
      break;
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  rimCache.set(key, g);
  return g;
}

const tireCache = new Map<string, THREE.BufferGeometry>();
function tireGeometry(r: number, w: number): THREE.BufferGeometry {
  const key = r.toFixed(3) + w.toFixed(3);
  let g = tireCache.get(key);
  if (!g) {
    // Lathe gives a rounded sidewall.
    const pts: THREE.Vector2[] = [];
    const rr = r * 0.72;
    pts.push(new THREE.Vector2(rr, -w / 2));
    pts.push(new THREE.Vector2(r - 0.03, -w / 2));
    pts.push(new THREE.Vector2(r, -w / 2 + 0.03));
    pts.push(new THREE.Vector2(r, w / 2 - 0.03));
    pts.push(new THREE.Vector2(r - 0.03, w / 2));
    pts.push(new THREE.Vector2(rr, w / 2));
    g = new THREE.LatheGeometry(pts, 22).rotateZ(Math.PI / 2);
    tireCache.set(key, g);
  }
  return g;
}

function lightGeometries(b: BodyShape): { head: THREE.BufferGeometry; tail: THREE.BufferGeometry; headPos: THREE.Vector3[]; tailPos: THREE.Vector3[] } {
  const L2 = b.length / 2;
  const W = b.width;
  const head: THREE.BufferGeometry[] = [];
  const tail: THREE.BufferGeometry[] = [];
  const headPos: THREE.Vector3[] = [];
  const tailPos: THREE.Vector3[] = [];
  const hy = b.noseH - 0.12;
  for (const s of [-1, 1]) {
    switch (b.headlights) {
      case 'slim':
        head.push(box(0.46, 0.07, 0.12, s * W * 0.33, hy, L2 - 0.1, 0, s * -0.25, 0));
        headPos.push(new THREE.Vector3(s * W * 0.33, hy, L2));
        break;
      case 'round':
        for (const o of [0.26, 0.4]) {
          head.push(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 14).rotateX(Math.PI / 2).translate(s * W * o, hy + 0.02, L2 + 0.005));
        }
        headPos.push(new THREE.Vector3(s * W * 0.33, hy, L2));
        break;
      case 'popup':
        head.push(box(0.38, 0.12, 0.1, s * W * 0.32, b.noseH + 0.07, L2 - 0.35, -0.3, 0, 0));
        headPos.push(new THREE.Vector3(s * W * 0.32, b.noseH + 0.07, L2 - 0.3));
        break;
      case 'bar':
        head.push(box(0.5, 0.14, 0.06, s * W * 0.32, hy + 0.05, L2 + 0.0));
        headPos.push(new THREE.Vector3(s * W * 0.32, hy, L2));
        break;
    }
    const ty = b.tailH - 0.18;
    switch (b.taillights) {
      case 'bar':
        tail.push(box(W * 0.42, 0.06, 0.05, s * W * 0.22, ty, -L2 - 0.005));
        break;
      case 'round':
        for (const o of [0.22, 0.37]) tail.push(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 14).rotateX(Math.PI / 2).translate(s * W * o, ty, -L2 - 0.005));
        break;
      case 'split':
        tail.push(box(0.36, 0.12, 0.05, s * W * 0.33, ty, -L2 - 0.005));
        break;
    }
    tailPos.push(new THREE.Vector3(s * W * 0.33, ty, -L2 - 0.05));
  }
  return {
    head: mergeGeometries(head.map((g) => g.toNonIndexed()))!,
    tail: mergeGeometries(tail.map((g) => g.toNonIndexed()))!,
    headPos,
    tailPos,
  };
}

function spoilerGeometry(b: BodyShape, type: SpoilerType): THREE.BufferGeometry | null {
  const L2 = b.length / 2;
  const W = b.width;
  const z = Math.max(-L2 + 0.25, b.rearGlassZ - 0.4);
  const deckY = b.tailH;
  switch (type) {
    case 'none':
      return null;
    case 'ducktail':
      return box(W * 0.86, 0.06, 0.3, 0, deckY + 0.04, -L2 + 0.16, -0.35, 0, 0);
    case 'wing':
      return mergeGeometries([
        box(0.05, 0.24, 0.12, -W * 0.32, deckY + 0.12, z + 0.05),
        box(0.05, 0.24, 0.12, W * 0.32, deckY + 0.12, z + 0.05),
        box(W * 0.95, 0.04, 0.32, 0, deckY + 0.26, z, 0.12, 0, 0),
      ])!;
    case 'gtwing':
      return mergeGeometries([
        box(0.05, 0.45, 0.14, -W * 0.28, deckY + 0.22, z + 0.05),
        box(0.05, 0.45, 0.14, W * 0.28, deckY + 0.22, z + 0.05),
        box(W * 1.02, 0.05, 0.4, 0, deckY + 0.46, z - 0.05, 0.18, 0, 0),
        box(0.03, 0.22, 0.46, -W * 0.51, deckY + 0.44, z - 0.05),
        box(0.03, 0.22, 0.46, W * 0.51, deckY + 0.44, z - 0.05),
      ])!;
  }
}

function kitGeometry(b: BodyShape, kit: BodyKit): THREE.BufferGeometry | null {
  if (kit === 'stock') return null;
  const L2 = b.length / 2;
  const W = b.width;
  const zF = b.axleShift + b.wheelbase / 2;
  const zR = b.axleShift - b.wheelbase / 2;
  const R = b.wheelRadius;
  const parts: THREE.BufferGeometry[] = [];
  const skirtLen = b.wheelbase - 2 * (R + 0.12);
  // Front lip, side skirts, rear diffuser
  parts.push(box(W * 0.94, 0.05, 0.25, 0, b.clearance - 0.03, L2 - 0.05));
  for (const s of [-1, 1]) parts.push(box(0.08, 0.1, skirtLen, s * (W / 2 + 0.01), b.clearance + 0.02, b.axleShift));
  for (let i = -2; i <= 2; i++) parts.push(box(0.025, 0.12, 0.3, i * 0.18, b.clearance + 0.04, -L2 + 0.08));
  if (kit === 'widebody') {
    for (const s of [-1, 1])
      for (const zc of [zF, zR]) {
        // Fender flare: arch-hugging band.
        for (let i = 0; i <= 6; i++) {
          const a = Math.PI - (i / 6) * Math.PI;
          parts.push(box(0.12, 0.08, 0.22, s * (W / 2 + 0.03), R + Math.sin(a) * (R + 0.1), zc + Math.cos(a) * (R + 0.1), -a + Math.PI / 2, 0, 0));
        }
      }
    parts.push(box(W * 1.0, 0.04, 0.12, 0, b.clearance - 0.04, L2 + 0.04));
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
}

function exhaustPositions(b: BodyShape): THREE.Vector3[] {
  const L2 = b.length / 2;
  const y = b.clearance + 0.1;
  const W = b.width;
  switch (b.exhaust) {
    case 'single':
      return [new THREE.Vector3(-W * 0.3, y, -L2 - 0.05)];
    case 'dual':
      return [new THREE.Vector3(-W * 0.32, y, -L2 - 0.05), new THREE.Vector3(W * 0.32, y, -L2 - 0.05)];
    case 'quad':
      return [-0.38, -0.28, 0.28, 0.38].map((o) => new THREE.Vector3(W * o, y + 0.05, -L2 - 0.03));
    case 'center':
      return [new THREE.Vector3(-0.06, y, -L2 - 0.05), new THREE.Vector3(0.06, y, -L2 - 0.05)];
  }
}

// ---------------- player-grade visual ----------------

export interface WheelRig {
  pivot: THREE.Group; // steering yaw
  spin: THREE.Group; // rolling rotation
  rim: THREE.Mesh;
  front: boolean;
  side: -1 | 1;
  base: THREE.Vector3;
}

export class VehicleVisual {
  readonly root = new THREE.Group();
  /** Sprung mass: receives pitch/roll/bob. */
  readonly body = new THREE.Group();
  readonly wheels: WheelRig[] = [];
  readonly exhausts: THREE.Vector3[];
  readonly shape: BodyShape;
  readonly headlightSpot: THREE.SpotLight;
  readonly headlightTarget = new THREE.Object3D();
  private paint: THREE.MeshPhysicalMaterial;
  private secondary: THREE.MeshPhysicalMaterial;
  private glass: THREE.MeshPhysicalMaterial;
  private headMat: THREE.MeshBasicMaterial;
  private tailMat: THREE.MeshBasicMaterial;
  private rimMat: THREE.MeshStandardMaterial;
  private glowHeadMat: THREE.SpriteMaterial;
  private glowTailMat: THREE.SpriteMaterial;
  private underglow: THREE.Mesh;
  private underglowMat: THREE.MeshBasicMaterial;
  private spoiler: THREE.Mesh | null = null;
  private kit: THREE.Mesh | null = null;
  private config: CustomizationConfig | null = null;
  private trackExtra = 0;

  constructor(shape: BodyShape, shadows: boolean) {
    this.shape = shape;
    const b = shape;
    this.root.add(this.body);
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0x2255ff, metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4 });
    this.secondary = new THREE.MeshPhysicalMaterial({ color: 0x111111, metalness: 0.3, roughness: 0.4, clearcoat: 0.6, envMapIntensity: 1.2 });
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d14, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.85, envMapIntensity: 2 });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.04, 0.04).multiplyScalar(1.5) });
    this.rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.25, envMapIntensity: 1.5 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.6 });

    const bodyMesh = new THREE.Mesh(extrudeSide(bodyProfile(b), b.width, 0.05), this.paint);
    bodyMesh.castShadow = shadows;
    this.body.add(bodyMesh);
    const cabinW = b.width * b.cabinWidth;
    const cabin = new THREE.Mesh(extrudeSide(cabinProfile(b), cabinW, 0.04), this.glass);
    this.body.add(cabin);
    // Roof panel in body colour (secondary when two-tone).
    const roofShape = new THREE.Shape();
    const rf = b.roofFrontZ - 0.04, rr = b.roofRearZ + 0.04;
    roofShape.moveTo(rf, b.roofH - 0.03);
    roofShape.lineTo(rf, b.roofH + 0.025);
    roofShape.lineTo(rr, b.roofH + 0.025);
    roofShape.lineTo(rr, b.roofH - 0.03);
    roofShape.closePath();
    const roof = new THREE.Mesh(extrudeSide(roofShape, cabinW + 0.04, 0.02), this.secondary);
    this.body.add(roof);
    // Pillars (A and C) for silhouette definition.
    const pillar = (z0: number, y0: number, z1: number, y1: number, x: number) => {
      const len = Math.hypot(z1 - z0, y1 - y0);
      const g = new THREE.BoxGeometry(0.06, 0.06, len);
      const m = new THREE.Mesh(g, this.secondary);
      m.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
      m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
      this.body.add(m);
    };
    const base = Math.min(b.hoodH, b.beltH) - 0.02;
    for (const s of [-1, 1]) {
      pillar(b.windshieldZ, base, b.roofFrontZ, b.roofH, s * (cabinW / 2));
      pillar(b.rearGlassZ, b.beltH, b.roofRearZ, b.roofH, s * (cabinW / 2));
    }
    // Mirrors
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.12), this.secondary);
      m.position.set(s * (b.width / 2 + 0.06), b.beltH + 0.08, b.windshieldZ - 0.12);
      this.body.add(m);
    }
    // Grille / bumper trim
    const grille = new THREE.Mesh(new THREE.BoxGeometry(b.width * 0.5, 0.12, 0.04), trim);
    grille.position.set(0, b.clearance + 0.22, b.length / 2 + 0.005);
    this.body.add(grille);
    if (b.hoodScoop) {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.8), trim);
      scoop.position.set(0, b.hoodH + 0.02, (b.length / 2 + b.windshieldZ) / 2);
      this.body.add(scoop);
    }
    // Lights
    const lg = lightGeometries(b);
    this.body.add(new THREE.Mesh(lg.head, this.headMat));
    this.body.add(new THREE.Mesh(lg.tail, this.tailMat));
    this.glowHeadMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xddeeff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 });
    this.glowTailMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 });
    for (const p of lg.headPos) {
      const sp = new THREE.Sprite(this.glowHeadMat);
      sp.position.copy(p).add(new THREE.Vector3(0, 0, 0.1));
      sp.scale.setScalar(0.9);
      this.body.add(sp);
    }
    for (const p of lg.tailPos) {
      const sp = new THREE.Sprite(this.glowTailMat);
      sp.position.copy(p);
      sp.scale.setScalar(0.8);
      this.body.add(sp);
    }
    // Exhaust tips
    this.exhausts = exhaustPositions(b);
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 1, roughness: 0.3 });
    for (const p of this.exhausts) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.16, 12, 1, true).rotateX(Math.PI / 2), tipMat);
      t.position.copy(p);
      this.body.add(t);
    }
    // Underglow
    this.underglowMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff00ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
    this.underglow = new THREE.Mesh(new THREE.PlaneGeometry(b.width * 2.2, b.length * 1.5).rotateX(-Math.PI / 2), this.underglowMat);
    this.underglow.position.y = 0.03;
    this.underglow.visible = false;
    this.underglow.renderOrder = 3;
    this.root.add(this.underglow);

    // Wheels (attached to root, not the sprung body)
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.85 });
    const zF = b.axleShift + b.wheelbase / 2;
    const zR = b.axleShift - b.wheelbase / 2;
    for (const [z, front] of [[zF, true], [zR, false]] as const) {
      for (const side of [-1, 1] as const) {
        const pivot = new THREE.Group();
        const basePos = new THREE.Vector3(side * b.track / 2, b.wheelRadius, z);
        pivot.position.copy(basePos);
        const spin = new THREE.Group();
        pivot.add(spin);
        const tire = new THREE.Mesh(tireGeometry(b.wheelRadius, b.wheelWidth), tireMat);
        tire.castShadow = shadows;
        spin.add(tire);
        const rim = new THREE.Mesh(rimGeometry('spoke5', b.wheelRadius), this.rimMat);
        rim.position.x = side * (b.wheelWidth / 2 - 0.02);
        if (side < 0) rim.rotation.y = Math.PI;
        spin.add(rim);
        // Brake disc
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(b.wheelRadius * 0.55, b.wheelRadius * 0.55, 0.03, 16).rotateZ(Math.PI / 2), tipMat);
        disc.position.x = side * (b.wheelWidth / 2 - 0.1);
        pivot.add(disc);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, rim, front, side, base: basePos });
      }
    }

    // Headlight beam (one spot for both lamps keeps light count low).
    this.headlightSpot = new THREE.SpotLight(0xe8f0ff, 60, 95, 0.5, 0.55, 1.3);
    this.headlightSpot.position.set(0, b.noseH, b.length / 2 + 0.1);
    this.headlightTarget.position.set(0, -0.5, 30);
    this.headlightSpot.target = this.headlightTarget;
    this.headlightSpot.castShadow = false;
    this.root.add(this.headlightSpot);
    this.root.add(this.headlightTarget);
  }

  applyCustomization(c: CustomizationConfig): void {
    const prev = this.config;
    this.config = c;
    this.paint.color.set(c.primaryColor);
    this.secondary.color.set(c.secondaryColor);
    switch (c.finish) {
      case 'gloss':
        Object.assign(this.paint, { metalness: 0.05, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0 });
        break;
      case 'metallic':
        Object.assign(this.paint, { metalness: 0.75, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0 });
        break;
      case 'matte':
        Object.assign(this.paint, { metalness: 0.15, roughness: 0.75, clearcoat: 0, clearcoatRoughness: 1, sheen: 0 });
        break;
      case 'pearl':
        Object.assign(this.paint, { metalness: 0.45, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 1, sheenRoughness: 0.4 });
        this.paint.sheenColor.set(0xbfd8ff);
        break;
    }
    this.paint.needsUpdate = true;
    this.rimMat.color.set(c.wheelColor);
    this.headMat.color.set(c.headlightColor);
    this.glowHeadMat.color.set(c.headlightColor);
    this.headlightSpot.color.set(c.headlightColor);
    this.glass.opacity = 0.55 + 0.42 * c.windowTint;
    this.glass.color.setRGB(0.04 + 0.12 * (1 - c.windowTint), 0.05 + 0.13 * (1 - c.windowTint), 0.07 + 0.15 * (1 - c.windowTint));
    this.underglow.visible = !!c.underglow;
    if (c.underglow) this.underglowMat.color.set(c.underglow);

    if (!prev || prev.wheelDesign !== c.wheelDesign) {
      for (const w of this.wheels) w.rim.geometry = rimGeometry(c.wheelDesign, this.shape.wheelRadius);
    }
    if (!prev || prev.spoiler !== c.spoiler) {
      if (this.spoiler) this.body.remove(this.spoiler);
      const g = spoilerGeometry(this.shape, c.spoiler);
      this.spoiler = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.spoiler) {
        this.spoiler.castShadow = true;
        this.body.add(this.spoiler);
      }
    }
    if (!prev || prev.bodyKit !== c.bodyKit) {
      if (this.kit) this.body.remove(this.kit);
      const g = kitGeometry(this.shape, c.bodyKit);
      this.kit = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.kit) this.body.add(this.kit);
      this.trackExtra = c.bodyKit === 'widebody' ? 0.08 : 0;
      for (const w of this.wheels) w.pivot.position.x = w.base.x + w.side * this.trackExtra;
    }
  }

  /** Visual state updates (called every render frame). */
  setLights(brake: number, headlightsOn = true): void {
    const k = 1.2 + brake * 3.2;
    this.tailMat.color.setRGB(k, 0.04 * k, 0.03 * k);
    this.glowTailMat.opacity = 0.45 + brake * 0.55;
    this.headlightSpot.visible = headlightsOn;
  }

  setUnderglowPulse(t: number): void {
    this.underglowMat.opacity = 0.75 + Math.sin(t * 3) * 0.12;
  }
}

// ---------------- merged traffic meshes ----------------

const trafficCache = new Map<string, { body: THREE.BufferGeometry; head: THREE.BufferGeometry; tail: THREE.BufferGeometry; tailPos: THREE.Vector3[] }>();

function vcol(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const n = ng.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (ng.attributes.uv) ng.deleteAttribute('uv');
  return ng;
}

/** Single merged body geometry (vertex coloured) for cheap traffic rendering. */
export function trafficGeometry(shape: BodyShape, bodyIndex: number, color: number) {
  const key = bodyIndex + ':' + color;
  const c = trafficCache.get(key);
  if (c) return c;
  const paint = new THREE.Color(color);
  const glassC = new THREE.Color(0x06080c);
  const dark = new THREE.Color(0x0c0c0e);
  const rim = new THREE.Color(0x777a80);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(vcol(extrudeSide(bodyProfile(shape), shape.width, 0.04), paint));
  parts.push(vcol(extrudeSide(cabinProfile(shape), shape.width * shape.cabinWidth, 0.03), glassC));
  parts.push(vcol(box(shape.width * 0.5, 0.12, 0.04, 0, shape.clearance + 0.22, shape.length / 2 + 0.005), dark));
  const zF = shape.axleShift + shape.wheelbase / 2;
  const zR = shape.axleShift - shape.wheelbase / 2;
  for (const z of [zF, zR])
    for (const s of [-1, 1]) {
      parts.push(vcol(tireGeometry(shape.wheelRadius, shape.wheelWidth).clone().translate((s * shape.track) / 2, shape.wheelRadius, z), dark));
      parts.push(vcol(new THREE.CylinderGeometry(shape.wheelRadius * 0.62, shape.wheelRadius * 0.62, 0.02, 12).rotateZ(Math.PI / 2).translate(s * (shape.track / 2 + shape.wheelWidth / 2 - 0.01), shape.wheelRadius, z), rim));
    }
  const lg = lightGeometries(shape);
  const out = { body: mergeGeometries(parts)!, head: lg.head, tail: lg.tail, tailPos: lg.tailPos };
  out.body.computeVertexNormals();
  out.body.computeBoundingSphere();
  trafficCache.set(key, out);
  return out;
}
