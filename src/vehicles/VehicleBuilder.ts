/**
 * Procedural vehicle geometry. Bodies are extruded side silhouettes (with
 * wheel-arch cut-outs) so each archetype has a recognisable profile, then
 * layered with a glass greenhouse, roof panel, lights, aero and wheels.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyShape } from './VehicleDefs';
import { DECALS, LIVERIES, type BodyKit, type Bumper, type CustomizationConfig, type SpoilerType, type WheelDesign } from './Customization';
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

function contourBody(b: BodyShape): THREE.BufferGeometry {
  const half = b.length / 2;
  const frontAxle = b.axleShift + b.wheelbase / 2;
  const rearAxle = b.axleShift - b.wheelbase / 2;
  const radial: number[] = [];
  const vertices: number[] = [];
  const indices: number[] = [];
  const steps = 72;
  const ring = 16;
  for (let i = 0; i <= steps; i++) {
    const z = THREE.MathUtils.lerp(-half, half, i / steps);
    const top = z >= b.windshieldZ
      ? THREE.MathUtils.lerp(b.noseH, b.hoodH, 1 - THREE.MathUtils.smoothstep(z, b.windshieldZ, half))
      : z < b.rearGlassZ
        ? THREE.MathUtils.lerp(b.tailH, b.deckH, THREE.MathUtils.smoothstep(z, -half, b.rearGlassZ))
        : THREE.MathUtils.lerp(b.beltH, b.hoodH, THREE.MathUtils.smoothstep(z, b.rearGlassZ, b.windshieldZ));
    const distance = Math.min(Math.abs(z - frontAxle), Math.abs(z - rearAxle));
    const r = b.wheelRadius + 0.062;
    const arch = distance < r ? b.wheelRadius + Math.sqrt(r * r - distance * distance) : b.clearance;
    const sill = Math.min(top - 0.075, Math.max(b.clearance, THREE.MathUtils.lerp(b.clearance, arch, 1 - THREE.MathUtils.smoothstep(distance, r - 0.065, r))));
    const flare = Math.exp(-((distance / 0.39) ** 2));
    const width = b.width / 2 * (0.96 + flare * 0.052 - 0.21 * THREE.MathUtils.smoothstep(Math.abs(z / half), 0.76, 1.04));
    const points = [
      [0, b.clearance], [0.55, b.clearance], [0.80, sill - 0.006], [0.92, sill],
      [1.00, THREE.MathUtils.lerp(sill, top, 0.43)], [0.98, THREE.MathUtils.lerp(sill, top, 0.8)],
      [0.89, top - 0.027], [0.59, top - 0.007], [0, top],
    ];
    radial.length = 0;
    for (let j = 0; j < ring; j++) {
      const [x, y] = points[j <= 8 ? j : ring - j];
      const side = j <= 8 ? 1 : -1;
      radial.push(x * width * side, y, z - Math.sign(z) * x * x * 0.067 * THREE.MathUtils.smoothstep(Math.abs(z / half), 0.89, 1));
    }
    vertices.push(...radial);
    if (!i) continue;
    for (let j = 0; j < ring; j++) {
      const a = (i - 1) * ring + j, b = (i - 1) * ring + (j + 1) % ring;
      indices.push(a, b, a + ring, b, b + ring, a + ring);
    }
  }
  for (const end of [0, steps]) {
    const base = vertices.length / 3;
    const center = base + ring;
    const start = end * ring * 3;
    vertices.push(...vertices.slice(start, start + ring * 3));
    vertices.push(0, (b.clearance + (end ? b.noseH : b.tailH)) / 2, end ? half : -half);
    for (let j = 0; j < ring; j++) {
      const a = base + j, n = base + (j + 1) % ring;
      if (end) indices.push(center, a, n);
      else indices.push(center, n, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function sculptShell(geometry: THREE.BufferGeometry, shape: BodyShape, cabin = false): THREE.BufferGeometry {
  const a = geometry.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const z = a.getZ(i);
    const y = a.getY(i);
    const end = Math.abs(z / (shape.length / 2));
    const ratio = cabin
      ? 1 - 0.23 * THREE.MathUtils.smoothstep(y, shape.beltH - 0.1, shape.roofH + 0.04)
      : 0.94 + Math.sin(z * 2.4) ** 2 * 0.046 - 0.17 * THREE.MathUtils.smoothstep(end, 0.76, 1.04)
        - 0.075 * (1 - THREE.MathUtils.smoothstep(y, shape.clearance, shape.clearance + 0.47));
    a.setX(i, a.getX(i) * ratio);
  }
  geometry.computeVertexNormals();
  return geometry;
}

let decalMap: THREE.CanvasTexture | undefined;
function decals(): THREE.CanvasTexture {
  if (decalMap) return decalMap;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f5ecda';
  g.fillRect(16, 22, 216, 212);
  g.fillStyle = '#17181d';
  g.fillRect(26, 32, 196, 192);
  g.fillStyle = '#f5ecda';
  g.textAlign = 'center';
  g.font = 'bold italic 108px sans-serif';
  g.fillText('07', 122, 155);
  g.font = 'bold 19px monospace';
  g.fillText('MIDNIGHT', 124, 187);
  g.fillRect(273, 83, 215, 3);
  g.fillRect(273, 166, 215, 3);
  g.font = 'bold italic 34px sans-serif';
  g.fillText('MIDNIGHT', 380, 139);
  decalMap = new THREE.CanvasTexture(canvas);
  decalMap.colorSpace = THREE.SRGBColorSpace;
  return decalMap;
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
  const g = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))!;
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
        head.push(box(0.43, 0.06, 0.08, s * W * 0.30, hy + 0.02, L2 - 0.019, 0, s * -0.28, s * 0.09));
        head.push(box(0.27, 0.018, 0.08, s * W * 0.32, hy - 0.037, L2 - 0.011, 0, s * -0.28, s * 0.09));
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

function fenderFlare(width: number, radius: number, center: number, side: number): THREE.BufferGeometry {
  const points: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const profile = [[0.015, 0.044], [0.078, 0.054], [0.093, 0.085], [0.047, 0.139], [-0.045, 0.151]];
  for (let i = 0; i <= 18; i++) {
    const angle = Math.PI * i / 18;
    for (let j = 0; j < profile.length; j++) {
      const [offset, extra] = profile[j];
      const r = radius + extra;
      const swell = Math.sin(angle) * 0.037;
      points.push(side * (width / 2 + offset - swell), radius + Math.sin(angle) * r, center + Math.cos(angle) * r);
      uv.push(i / 18, j / 4);
      if (i > 0 && j > 0) {
        const d = i * profile.length + j, c = d - 1, b = d - profile.length, a = b - 1;
        if (side > 0) indices.push(a, c, b, c, d, b);
        else indices.push(a, b, c, c, b, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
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
    for (const side of [-1, 1]) {
      for (const axle of [zF, zR]) parts.push(fenderFlare(W, R, axle, side));
    }
    parts.push(box(W * 1.0, 0.04, 0.12, 0, b.clearance - 0.04, L2 + 0.04));
  }
  return mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))!;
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
  private bumper: THREE.Mesh | null = null;
  private liveryUniform = { value: 0 };
  private decalUniform = { value: 0 };
  private graphicColor = { value: new THREE.Color() };

  constructor(shape: BodyShape, shadows: boolean) {
    this.shape = shape;
    const b = shape;
    this.root.add(this.body);
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0x2255ff, metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4 });
    this.paint.onBeforeCompile = (shader) => {
      shader.uniforms.uLivery = this.liveryUniform;
      shader.uniforms.uDecal = this.decalUniform;
      shader.uniforms.uGraphic = this.graphicColor;
      shader.uniforms.uBadge = { value: decals() };
      shader.uniforms.uBelt = { value: b.beltH };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPanel; varying vec3 vLocalNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel = position; vLocalNormal = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vPanel; varying vec3 vLocalNormal;
        uniform float uLivery; uniform float uDecal; uniform float uBelt;
        uniform vec3 uGraphic; uniform sampler2D uBadge;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float stripe = 0.0;
          float x = abs(vPanel.x);
          if (uLivery > 0.5 && uLivery < 1.5) stripe = step(0.10,x)*step(x,0.23);
          if (uLivery > 1.5 && uLivery < 2.5) stripe = smoothstep(0.63,0.65,vPanel.y + 0.22*vPanel.z);
          if (uLivery > 2.5) stripe = step(0.03,abs(vPanel.z + 2.9*vPanel.y - 2.35))*step(abs(vPanel.z + 2.9*vPanel.y - 2.35),0.28);
          diffuseColor.rgb = mix(diffuseColor.rgb, uGraphic, stripe);
          if (uDecal > 0.5 && abs(vLocalNormal.x) > 0.7) {
            vec2 badge = vec2(0.5 - sign(vPanel.x)*(vPanel.z + 0.19)/0.68, 0.5 + (vPanel.y-uBelt+0.22)/0.39);
            if (all(greaterThan(badge,vec2(0))) && all(lessThan(badge,vec2(1)))) {
              vec4 mark = texture2D(uBadge,vec2(badge.x*0.5 + (uDecal > 1.5 ? 0.5 : 0.0),badge.y));
              diffuseColor.rgb = mix(diffuseColor.rgb, mark.rgb, mark.a);
            }
          }`);
    };
    this.secondary = new THREE.MeshPhysicalMaterial({ color: 0x111111, metalness: 0.3, roughness: 0.4, clearcoat: 0.6, envMapIntensity: 1.2 });
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d14, metalness: 0.2, roughness: 0.05, transparent: false, envMapIntensity: 2 });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.04, 0.04).multiplyScalar(1.5) });
    this.rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.25, envMapIntensity: 1.5 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.6 });

    const bodyMesh = new THREE.Mesh(contourBody(b), this.paint);
    bodyMesh.castShadow = shadows;
    this.body.add(bodyMesh);
    const cabinW = b.width * b.cabinWidth;
    const cabin = new THREE.Mesh(sculptShell(extrudeSide(cabinProfile(b), cabinW, 0.055), b, true), this.glass);
    this.body.add(cabin);
    // Roof panel in body colour (secondary when two-tone).
    const roofShape = new THREE.Shape();
    const rf = b.roofFrontZ - 0.04, rr = b.roofRearZ + 0.04;
    roofShape.moveTo(rf, b.roofH - 0.03);
    roofShape.lineTo(rf, b.roofH + 0.025);
    roofShape.lineTo(rr, b.roofH + 0.025);
    roofShape.lineTo(rr, b.roofH - 0.03);
    roofShape.closePath();
    const roof = new THREE.Mesh(extrudeSide(roofShape, cabinW * 0.80, 0.018), this.secondary);
    this.body.add(roof);
    // Pillars (A and C) for silhouette definition.
    const pillar = (z0: number, y0: number, z1: number, y1: number, x: number) => {
      const len = Math.hypot(z1 - z0, y1 - y0);
      const g = new THREE.BoxGeometry(0.06, 0.06, len);
      const m = new THREE.Mesh(g, trim);
      m.position.set(x * 0.88, (y0 + y1) / 2, (z0 + z1) / 2);
      m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
      m.rotation.y = Math.sign(x) * (z1 > z0 ? -0.12 : 0.12);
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
    const accent = new THREE.MeshStandardMaterial({ color: 0x7c8693, roughness: 0.38, metalness: 0.8 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x252830, roughness: 0.52, metalness: 0.35 });
    const details = (material: THREE.Material, ...parts: THREE.BufferGeometry[]) => {
      this.body.add(new THREE.Mesh(mergeGeometries(parts)!, material));
    };
    const length = b.length / 2;
    const width = b.width;
    details(trim,
      box(width * 0.37, 0.21, 0.018, 0, b.tailH - 0.21, -length - 0.008),
      box(width * 0.64, 0.135, 0.04, 0, b.clearance + 0.17, length - 0.006),
      box(width * 0.44, 0.035, 0.022, 0, b.clearance + 0.273, length + 0.02),
      box(width * 0.61, 0.065, 0.18, 0, b.clearance + 0.06, -length),
    );
    details(accent,
      box(0.095, 0.023, 0.015, 0, b.noseH - 0.067, length + 0.019),
      box(width * 0.57, 0.011, 0.04, 0, b.clearance + 0.206, length + 0.021),
      box(width * 0.57, 0.011, 0.04, 0, b.clearance + 0.159, length + 0.021),
      box(0.32, 0.098, 0.027, 0, b.tailH - 0.24, -length - 0.05),
      box(0.19, 0.026, 0.031, width * 0.464, b.beltH - 0.21, -0.61, 0, Math.PI / 2),
      box(0.19, 0.026, 0.031, -width * 0.464, b.beltH - 0.21, -0.61, 0, Math.PI / 2),
    );
    details(edge,
      box(0.18, 0.118, 0.04, width * 0.33, b.clearance + 0.16, length - 0.016, 0, -0.2),
      box(0.18, 0.118, 0.04, -width * 0.33, b.clearance + 0.16, length - 0.016, 0, 0.2),
    );
    if (b.hoodScoop) {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.8), trim);
      scoop.position.set(0, b.hoodH + 0.02, (b.length / 2 + b.windshieldZ) / 2);
      this.body.add(scoop);
    }
    // Lights
    const lg = lightGeometries(b);
    this.body.add(new THREE.Mesh(lg.head, this.headMat));
    this.body.add(new THREE.Mesh(lg.tail, this.tailMat));
    this.glowHeadMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xddeeff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.52 });
    this.glowTailMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 });
    for (const p of lg.headPos) {
      const sp = new THREE.Sprite(this.glowHeadMat);
      sp.position.copy(p).add(new THREE.Vector3(0, 0, 0.1));
      sp.scale.setScalar(0.34);
      this.body.add(sp);
    }
    for (const p of lg.tailPos) {
      const sp = new THREE.Sprite(this.glowTailMat);
      sp.position.copy(p);
      sp.scale.setScalar(0.66);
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
    if (!prev || prev.finish !== c.finish) this.paint.needsUpdate = true;
    this.liveryUniform.value = LIVERIES.indexOf(c.livery);
    this.decalUniform.value = DECALS.indexOf(c.decal);
    this.graphicColor.value.set(c.secondaryColor);
    this.rimMat.color.set(c.wheelColor);
    this.headMat.color.set(c.headlightColor);
    this.glowHeadMat.color.set(c.headlightColor);
    this.headlightSpot.color.set(c.headlightColor);
    this.glass.roughness = 0.075 + 0.035 * c.windowTint;
    this.glass.color.setRGB(0.017 + 0.07 * (1 - c.windowTint), 0.025 + 0.075 * (1 - c.windowTint), 0.038 + 0.09 * (1 - c.windowTint));
    this.underglow.visible = !!c.underglow;
    if (c.underglow) this.underglowMat.color.set(c.underglow);

    if (!prev || prev.wheelDesign !== c.wheelDesign) {
      for (const w of this.wheels) w.rim.geometry = rimGeometry(c.wheelDesign, this.shape.wheelRadius);
    }
    if (!prev || prev.spoiler !== c.spoiler) {
      if (this.spoiler) { this.spoiler.removeFromParent(); this.spoiler.geometry.dispose(); }
      const g = spoilerGeometry(this.shape, c.spoiler);
      this.spoiler = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.spoiler) {
        this.spoiler.castShadow = true;
        this.body.add(this.spoiler);
      }
    }
    if (!prev || prev.bodyKit !== c.bodyKit) {
      if (this.kit) { this.kit.removeFromParent(); this.kit.geometry.dispose(); }
      const g = kitGeometry(this.shape, c.bodyKit);
      this.kit = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.kit) this.body.add(this.kit);
      this.trackExtra = c.bodyKit === 'widebody' ? 0.08 : 0;
      for (const w of this.wheels) w.pivot.position.x = w.base.x + w.side * this.trackExtra;
    }
    if (!prev || prev.bumper !== c.bumper) this.setBumper(c.bumper);
  }

  private setBumper(style: Bumper): void {
    if (this.bumper) {
      this.bumper.removeFromParent();
      this.bumper.geometry.dispose();
      this.bumper = null;
    }
    if (style === 'stock') return;
    const b = this.shape;
    const z = b.length / 2;
    const y = b.clearance;
    const width = b.width;
    const pieces = [box(width * 0.92, 0.068, 0.32, 0, y - 0.012, z - 0.035)];
    for (const side of [-1, 1]) {
      pieces.push(box(0.19, style === 'track' ? 0.13 : 0.24, 0.24, side * width * 0.38, y + 0.08, z - 0.013, 0, -side * 0.24));
      if (style === 'track') pieces.push(box(0.31, 0.028, 0.2, side * width * 0.42, y + 0.24, z - 0.11, -0.22, -side * 0.27));
    }
    if (style === 'club') pieces.push(box(width * 0.72, 0.07, 0.075, 0, y + 0.27, z + 0.035));
    this.bumper = new THREE.Mesh(mergeGeometries(pieces)!, this.secondary);
    this.body.add(this.bumper);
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
  const shell = bodyIndex >= 10 ? contourBody(shape) : sculptShell(extrudeSide(bodyProfile(shape), shape.width, 0.04), shape);
  parts.push(vcol(shell, paint));
  parts.push(vcol(sculptShell(extrudeSide(cabinProfile(shape), shape.width * shape.cabinWidth, 0.03), shape, true), glassC));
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
