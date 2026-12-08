/**
 * Procedural car parts: tyres, alloy wheels, brakes, surface-projected
 * details (lights, grilles, vents), aero parts and body kits.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyShape } from './VehicleDefs';
import type { BodyKit, Bumper, SpoilerType, WheelDesign } from './Customization';
import type { BodySampler } from './BodyGen';

const ni = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
/** Merge geometries that may differ in attributes (drops uv/colour mismatches). */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((p) => {
    const g = ni(p);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    // Keep texture coordinates (carbon weave) where present; zero-fill elsewhere.
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  });
  return mergeGeometries(clean)!;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}

// ---------------------------------------------------------------- tyres & wheels

/** Rim radius as a fraction of the tyre radius (low-profile performance tyres). */
export const RIM_FRACTION = 0.71;

const tireCache = new Map<string, THREE.BufferGeometry>();
/** Tyre with rounded shoulders, sidewall bulge and tread grooves. Axis = X. */
export function tireGeometry(r: number, w: number, segments = 40): THREE.BufferGeometry {
  const key = `${r.toFixed(3)}:${w.toFixed(3)}:${segments}`;
  let g = tireCache.get(key);
  if (g) return g;
  const hw = w / 2;
  const rr = r * RIM_FRACTION;
  const prof: [number, number][] = [
    [rr - 0.004, -hw * 0.9], [rr + 0.012, -hw * 0.99], [r * 0.82, -hw * 1.03], [r - 0.026, -hw * 0.97],
    [r - 0.007, -hw * 0.86], [r, -hw * 0.7],
  ];
  if (segments >= 24) {
    for (const c of [-0.36, 0.0, 0.36]) {
      prof.push([r, (c - 0.07) * hw], [r - 0.009, (c - 0.05) * hw], [r - 0.009, (c + 0.05) * hw], [r, (c + 0.07) * hw]);
    }
  }
  prof.push([r, hw * 0.7], [r - 0.007, hw * 0.86], [r - 0.026, hw * 0.97], [r * 0.82, hw * 1.03], [rr + 0.012, hw * 0.99], [rr - 0.004, hw * 0.9]);
  // Lathe profile must run in +y; points ordered from -hw to +hw. Reverse for outward normals.
  const pts = prof.map(([x, y]) => new THREE.Vector2(x, y)).reverse();
  g = new THREE.LatheGeometry(pts, segments).rotateZ(Math.PI / 2);
  g.userData.shared = true; // cached: never disposed with a car
  tireCache.set(key, g);
  return g;
}

function spokeGeom(rIn: number, rOut: number, wIn: number, wOut: number, depth: number, concave: number, angle: number, twist = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-wIn / 2, rIn);
  shape.lineTo(-wOut / 2, rOut);
  shape.lineTo(wOut / 2, rOut);
  shape.lineTo(wIn / 2, rIn);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, steps: 1 });
  // Shape lies in XY (x = across spoke, y = radial), extruded along +Z. Map to wheel space:
  // wheel axis = X (outer face at x≈0), spoke plane = (z across, y radial).
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const across = p.getX(i), radial = p.getY(i), d = p.getZ(i);
    const t = (radial - rIn) / (rOut - rIn);
    const x = -d - concave * (1 - t); // centre sits deeper: concave face
    // Twist = sideways sweep of the outer end (curved turbine / laced mesh spokes), in metres.
    p.setXYZ(i, x, radial, across + twist * t * t * 0.05);
  }
  g.computeVertexNormals();
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(angle));
  return g;
}

const rimCache = new Map<string, THREE.BufferGeometry>();
/** Alloy wheel facing +X (outer face at x ≈ 0, barrel extends to −x). r = tyre radius. */
export function rimGeometry(design: WheelDesign, r: number, width = 0.26): THREE.BufferGeometry {
  const key = design + r.toFixed(3) + width.toFixed(3);
  const c = rimCache.get(key);
  if (c) return c;
  const rr = r * RIM_FRACTION;
  const parts: THREE.BufferGeometry[] = [];
  // Barrel and polished outer lip.
  parts.push(new THREE.CylinderGeometry(rr * 0.97, rr * 0.97, width - 0.05, 28, 1, true).rotateZ(Math.PI / 2).translate(-(width - 0.05) / 2 - 0.012, 0, 0));
  const lip = [new THREE.Vector2(rr * 0.86, -0.01), new THREE.Vector2(rr * 0.99, -0.012), new THREE.Vector2(rr * 1.01, 0.0), new THREE.Vector2(rr * 0.98, 0.006), new THREE.Vector2(rr * 0.9, 0.0)];
  parts.push(new THREE.LatheGeometry(lip, 32).rotateZ(-Math.PI / 2));
  const hubR = rr * 0.24;
  // Hub, centre cap and lug nuts (set back inside the concave face).
  parts.push(new THREE.CylinderGeometry(hubR, hubR * 1.1, 0.05, 20).rotateZ(Math.PI / 2).translate(-0.05, 0, 0));
  parts.push(new THREE.CylinderGeometry(hubR * 0.45, hubR * 0.5, 0.03, 16).rotateZ(Math.PI / 2).translate(-0.022, 0, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    parts.push(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6).rotateZ(Math.PI / 2).translate(-0.028, Math.cos(a) * hubR * 0.7, Math.sin(a) * hubR * 0.7));
  }
  // Inner face disc closing the barrel (seen through the spokes).
  parts.push(new THREE.CylinderGeometry(rr * 0.9, rr * 0.9, 0.01, 28).rotateZ(Math.PI / 2).translate(-width * 0.55, 0, 0));
  const out = rr * 0.9;
  switch (design) {
    case 'spoke5':
      for (let i = 0; i < 5; i++) parts.push(spokeGeom(hubR * 0.8, out, 0.075, 0.05, 0.028, 0.035, (i / 5) * Math.PI * 2));
      break;
    case 'mesh':
      // Cross-laced mesh: two sets of thin spokes leaning opposite ways.
      for (let i = 0; i < 10; i++) {
        parts.push(spokeGeom(hubR * 0.85, out, 0.02, 0.016, 0.02, 0.025, (i / 10) * Math.PI * 2, 0.55));
        parts.push(spokeGeom(hubR * 0.85, out, 0.02, 0.016, 0.02, 0.025, (i / 10) * Math.PI * 2, -0.55));
      }
      parts.push(new THREE.TorusGeometry(out * 0.97, 0.008, 6, 40).rotateY(Math.PI / 2).translate(-0.012, 0, 0));
      break;
    case 'dish': {
      // Deep dish: wide polished lip, recessed flat face with round holes.
      const face = [new THREE.Vector2(hubR, -0.06), new THREE.Vector2(rr * 0.7, -0.065), new THREE.Vector2(rr * 0.78, -0.05), new THREE.Vector2(rr * 0.86, -0.012)];
      parts.push(new THREE.LatheGeometry(face, 36).rotateZ(-Math.PI / 2));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        parts.push(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10).rotateZ(Math.PI / 2).translate(-0.058, Math.cos(a) * rr * 0.5, Math.sin(a) * rr * 0.5));
      }
      break;
    }
    case 'turbine':
      for (let i = 0; i < 14; i++) parts.push(spokeGeom(hubR * 0.9, out, 0.028, 0.034, 0.022, 0.03, (i / 14) * Math.PI * 2, 0.9));
      break;
    case 'aero': {
      // Smooth aero cover: a near-flat disc with five small cooling slots near the rim.
      const face = [new THREE.Vector2(hubR * 0.9, -0.004), new THREE.Vector2(rr * 0.55, -0.012), new THREE.Vector2(rr * 0.8, -0.02), new THREE.Vector2(rr * 0.88, -0.012)];
      parts.push(new THREE.LatheGeometry(face, 40).rotateZ(-Math.PI / 2));
      for (let i = 0; i < 5; i++) parts.push(spokeGeom(rr * 0.62, rr * 0.8, 0.03, 0.05, 0.006, 0.0, (i / 5) * Math.PI * 2 + 0.3, 0.6));
      break;
    }
    case 'forged8':
      for (let i = 0; i < 8; i++) parts.push(spokeGeom(hubR * 0.75, out, 0.054, 0.035, 0.01, 0.027, i * Math.PI / 4, 0.24));
      break;
    case 'rally-disc': {
      const face = [new THREE.Vector2(hubR, -0.022), new THREE.Vector2(rr * 0.7, -0.018), new THREE.Vector2(rr * 0.77, 0)];
      parts.push(new THREE.LatheGeometry(face, 32).rotateZ(-Math.PI / 2));
      for (let i = 0; i < 12; i++) parts.push(spokeGeom(rr * 0.69, out, 0.025, 0.024, 0.009, 0.018, i * Math.PI / 6));
      break;
    }
    case 'split6':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(spokeGeom(hubR * 0.8, out, 0.05, 0.022, 0.026, 0.04, a - 0.05, 0.18));
        parts.push(spokeGeom(hubR * 0.8, out, 0.05, 0.022, 0.026, 0.04, a + 0.05, -0.18));
      }
      break;
  }
  const g = merge(parts);
  g.userData.shared = true;
  rimCache.set(key, g);
  return g;
}

/** Brake disc (with darker hat) and a caliper, placed inboard of the rim. Axis = X, outer side = +X. */
export function brakeGeometries(r: number): { disc: THREE.BufferGeometry; hat: THREE.BufferGeometry; caliper: THREE.BufferGeometry } {
  const rr = r * RIM_FRACTION;
  const discR = rr * 0.82;
  const disc = new THREE.CylinderGeometry(discR, discR, 0.026, 32).rotateZ(Math.PI / 2);
  const hat = new THREE.CylinderGeometry(rr * 0.36, rr * 0.36, 0.034, 20).rotateZ(Math.PI / 2).translate(0.006, 0, 0);
  const shape = new THREE.Shape();
  const a0 = Math.PI * 0.55, a1 = Math.PI * 0.95;
  const ri = discR * 0.66, ro = discR * 1.07;
  shape.absarc(0, 0, ro, a0, a1, false);
  shape.absarc(0, 0, ri, a1, a0, true);
  shape.closePath();
  const cal = new THREE.ExtrudeGeometry(shape, { depth: 0.075, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 10 });
  // Shape in XY plane -> wheel plane (z, y); extrude along x centred on the disc.
  cal.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  cal.translate(-0.0375, 0, 0);
  return { disc, hat, caliper: cal };
}

// ---------------------------------------------------------------- surface projection

const _ray = new THREE.Raycaster();
const _o = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Builds a grid decal that hugs the body surface: each grid vertex is cast along
 * `dir` onto `targets` and lifted off the surface by `offset`.
 * `center` is a point OUTSIDE the body on the decal's centre ray.
 */
export function projectDecal(
  targets: THREE.Object3D[], center: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3,
  w: number, h: number, segX = 10, segY = 5, offset = 0.006, flipU = false,
): THREE.BufferGeometry | null {
  const d = dir.clone().normalize();
  const right = new THREE.Vector3().crossVectors(d, up).normalize();
  const upv = new THREE.Vector3().crossVectors(right, d).normalize();
  const g = new THREE.PlaneGeometry(1, 1, segX, segY);
  const p = g.attributes.position, uv = g.attributes.uv;
  const normals = new Float32Array(p.count * 3);
  let hits = 0;
  _ray.far = 4;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i);
    _o.copy(center).addScaledVector(right, u * w).addScaledVector(upv, v * h);
    _ray.set(_o, d);
    const hit = _ray.intersectObjects(targets, false)[0];
    if (hit && hit.face) {
      _n.copy(hit.face.normal);
      if (_n.dot(d) > 0) _n.negate();
      p.setXYZ(i, hit.point.x + _n.x * offset, hit.point.y + _n.y * offset, hit.point.z + _n.z * offset);
      normals.set([_n.x, _n.y, _n.z], i * 3);
      hits++;
    } else {
      p.setXYZ(i, NaN, NaN, NaN);
    }
    if (flipU) uv.setX(i, 1 - uv.getX(i));
  }
  if (hits < p.count * 0.6) return null;
  // Missing vertices (ray slipped past an edge): borrow the nearest hit in the same row.
  for (let i = 0; i < p.count; i++) {
    if (!Number.isNaN(p.getX(i))) continue;
    let best = -1, bd = Infinity;
    for (let j = 0; j < p.count; j++) {
      if (Number.isNaN(p.getX(j))) continue;
      const dd = Math.abs(uv.getX(i) - uv.getX(j)) + Math.abs(uv.getY(i) - uv.getY(j));
      if (dd < bd) { bd = dd; best = j; }
    }
    p.setXYZ(i, p.getX(best), p.getY(best), p.getZ(best));
    normals.set([normals[best * 3], normals[best * 3 + 1], normals[best * 3 + 2]], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- aero & kits

/** Airfoil section extruded across the car (x), chord along z. */
function airfoil(span: number, chord: number, thick: number, y: number, z: number, aoa: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // (z, y) outline: rounded leading edge at +z, sharp trailing edge at −z.
  s.moveTo(chord / 2, 0);
  s.bezierCurveTo(chord / 2, thick * 0.9, chord * 0.1, thick, -chord / 2, thick * 0.15);
  s.lineTo(-chord / 2, -thick * 0.05);
  s.bezierCurveTo(chord * 0.1, -thick * 0.35, chord / 2, -thick * 0.4, chord / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -span / 2);
  g.rotateY(-Math.PI / 2); // extrude axis -> x; shape x -> z
  g.rotateX(-aoa);
  g.translate(0, y, z);
  return g;
}

function endplate(x: number, y: number, z: number, h: number, l: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(l / 2, -h * 0.4);
  s.lineTo(l / 2, h * 0.35);
  s.quadraticCurveTo(l * 0.1, h * 0.65, -l / 2, h * 0.5);
  s.lineTo(-l / 2, -h * 0.5);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false });
  g.rotateY(-Math.PI / 2);
  g.translate(x + 0.006, y, z);
  return g;
}

function upright(x: number, y0: number, y1: number, z: number, lean: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const h = y1 - y0;
  s.moveTo(0.05, 0);
  s.lineTo(0.03 + lean, h);
  s.lineTo(-0.05 + lean, h);
  s.lineTo(-0.07, 0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
  g.rotateY(-Math.PI / 2);
  g.translate(x + 0.01, y0, z);
  return g;
}

export function spoilerGeometry(s: BodySampler, type: SpoilerType): THREE.BufferGeometry | null {
  const b = s.b;
  const L2 = s.L2;
  const zMount = Math.max(-L2 + 0.28, Math.min(b.rearGlassZ - 0.25, -L2 + 0.5));
  const deck = s.top(zMount);
  const hw = s.halfWidth(zMount);
  switch (type) {
    case 'none':
      return null;
    case 'ducktail': {
      // Kicked-up lip that follows the tail.
      const z = -L2 + 0.13;
      const y = s.top(z);
      const sh = new THREE.Shape();
      sh.moveTo(0.16, 0);
      sh.lineTo(-0.1, 0.07);
      sh.lineTo(-0.13, 0.05);
      sh.lineTo(-0.02, -0.015);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: s.halfWidth(z) * 1.86, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
      g.translate(0, 0, -s.halfWidth(z) * 0.93);
      g.rotateY(-Math.PI / 2);
      g.translate(0, y - 0.005, z);
      return g;
    }
    case 'wing': {
      const y = deck + 0.2;
      return merge([
        airfoil(hw * 1.9, 0.26, 0.04, y, zMount - 0.04, 0.12),
        upright(-hw * 0.62, deck - 0.02, y, zMount, -0.03),
        upright(hw * 0.62, deck - 0.02, y, zMount, -0.03),
        endplate(-hw * 0.95 - 0.012, y + 0.02, zMount - 0.04, 0.12, 0.3),
        endplate(hw * 0.95, y + 0.02, zMount - 0.04, 0.12, 0.3),
      ]);
    }
    case 'gtwing': {
      const y = deck + 0.4;
      const zw = zMount - 0.12;
      return merge([
        airfoil(hw * 2.05, 0.34, 0.045, y, zw, 0.16),
        airfoil(hw * 2.0, 0.14, 0.02, y + 0.07, zw - 0.18, 0.45),
        upright(-hw * 0.45, deck - 0.02, y, zw + 0.06, -0.08),
        upright(hw * 0.45, deck - 0.02, y, zw + 0.06, -0.08),
        endplate(-hw * 1.025 - 0.012, y + 0.02, zw - 0.06, 0.26, 0.48),
        endplate(hw * 1.025, y + 0.02, zw - 0.06, 0.26, 0.48),
      ]);
    }
  }
}

export function fenderFlare(width: number, radius: number, center: number, side: number): THREE.BufferGeometry {
  const points: number[] = [];
  const indices: number[] = [];
  const profile = [[0.0, 0.06], [0.05, 0.065], [0.075, 0.09], [0.05, 0.135], [-0.03, 0.15]];
  for (let i = 0; i <= 18; i++) {
    const angle = (Math.PI * i) / 18;
    for (let j = 0; j < profile.length; j++) {
      const [offset, extra] = profile[j];
      const r = radius + extra;
      const swell = Math.sin(angle) * 0.02;
      points.push(side * (width + offset - swell), radius + Math.sin(angle) * r, center + Math.cos(angle) * r);
      if (i > 0 && j > 0) {
        const d = i * profile.length + j, c = d - 1, b = d - profile.length, a = b - 1;
        if (side > 0) indices.push(a, c, b, c, d, b);
        else indices.push(a, b, c, c, b, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Extruded profile running along z (for skirts) or across x (for lips). */
function strip(profile: [number, number][], length: number, alongZ: boolean): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 });
  g.translate(0, 0, -length / 2);
  if (!alongZ) g.rotateY(Math.PI / 2);
  return g;
}

export function kitGeometry(s: BodySampler, kit: BodyKit): THREE.BufferGeometry | null {
  if (kit === 'stock') return null;
  const b = s.b;
  const L2 = s.L2;
  const parts: THREE.BufferGeometry[] = [];
  // Front lip following the nose width.
  const zl = L2 - 0.17;
  const lipY = s.sill(zl) - 0.04;
  const lip = strip([[0.12, 0], [-0.14, 0], [-0.14, 0.05], [0.08, 0.035]], s.halfWidth(L2 - 0.12) * 1.7, false);
  lip.translate(0, lipY, zl);
  parts.push(lip);
  // Side skirts between the arches.
  const z0 = s.zR + s.Ra + 0.05, z1 = s.zF - s.Ra - 0.05;
  const zm = (z0 + z1) / 2;
  for (const side of [-1, 1]) {
    const sk = strip([[0, 0], [0.07, 0], [0.06, 0.09], [0, 0.11]].map(([x, y]) => [x * side, y]) as [number, number][], z1 - z0, true);
    sk.translate(side * (s.halfWidth(zm) * 0.95 - 0.01), b.clearance - 0.01, zm);
    parts.push(sk);
  }
  if (kit === 'widebody') {
    for (const side of [-1, 1]) {
      parts.push(fenderFlare(s.halfWidth(s.zF) - 0.03, b.wheelRadius, s.zF, side));
      parts.push(fenderFlare(s.halfWidth(s.zR) - 0.03, b.wheelRadius, s.zR, side));
    }
    const wide = strip([[0.14, 0], [-0.1, 0], [-0.1, 0.03], [0.12, 0.02]], s.halfWidth(L2 - 0.1) * 1.8, false);
    wide.translate(0, lipY - 0.025, zl + 0.03);
    parts.push(wide);
  }
  return merge(parts);
}

/** Front bumper add-ons (secondary colour) and carbon blades. */
export function bumperGeometry(s: BodySampler, style: Bumper): THREE.BufferGeometry | null {
  if (style === 'stock') return null;
  const z = s.L2 - 0.2;
  const hw = s.halfWidth(s.L2 - 0.3);
  const y0 = s.sill(z) - 0.05;
  const parts: THREE.BufferGeometry[] = [];
  const splitter = strip([[0.24, 0], [-0.12, 0], [-0.12, 0.025], [0.2, 0.02]], s.halfWidth(s.L2 - 0.12) * 1.75, false);
  splitter.translate(0, y0, z);
  parts.push(splitter);
  for (const side of [-1, 1]) {
    if (style === 'track') {
      // Canards on the bumper corners.
      const c = strip([[0.12, 0], [-0.08, 0.03], [-0.08, 0.045], [0.1, 0.012]], 0.18, false);
      c.rotateZ(side * 0.12);
      c.translate(side * hw * 0.8, y0 + 0.2, z - 0.02);
      parts.push(c);
    } else {
      // Club: tall corner intakes surround.
      parts.push(box(0.05, 0.2, 0.2, side * hw * 0.7, y0 + 0.12, z + 0.08, 0, -side * 0.25));
    }
  }
  if (style === 'club') parts.push(box(hw * 1.2, 0.04, 0.06, 0, y0 + 0.08, z + 0.17));
  return merge(parts);
}

/** Rear diffuser: dark panel with vertical fins. */
export function diffuserGeometry(s: BodySampler, race: boolean): THREE.BufferGeometry {
  const b = s.b;
  const z = -s.L2 + 0.2;
  const hw = s.halfWidth(-s.L2 + 0.3) * (race ? 0.8 : 0.6);
  const parts: THREE.BufferGeometry[] = [box(hw * 2, 0.02, 0.42, 0, b.clearance + 0.06, z + 0.02, -0.22)];
  const fins = race ? 7 : 5;
  for (let i = 0; i < fins; i++) {
    const x = -hw + (2 * hw * (i + 0.5)) / fins;
    parts.push(box(0.012, race ? 0.16 : 0.11, 0.42, x, b.clearance + (race ? 0.06 : 0.04), z, -0.22));
  }
  return merge(parts);
}

export function mirrorGeometry(s: BodySampler, side: number): { housing: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const b = s.b;
  const z = b.windshieldZ - 0.1;
  const base = s.cabinBase(z);
  const outer = Math.max(base.w + 0.09, s.halfWidth(z) + 0.02);
  const x = side * outer;
  const y = base.y + 0.05;
  const housing = new THREE.SphereGeometry(1, 14, 10);
  housing.scale(0.085, 0.05, 0.065);
  // Flatten the back (mirror face side) a little.
  const p = housing.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.02) p.setZ(i, -0.02 + (p.getZ(i) + 0.02) * 0.3);
  housing.computeVertexNormals();
  housing.translate(x, y, z);
  const armLen = outer - base.w + 0.02;
  const arm = box(armLen, 0.022, 0.05, side * (base.w + armLen / 2 - 0.02), y - 0.035, z + 0.01, 0, 0, side * 0.2);
  const glass = new THREE.CircleGeometry(1, 16).scale(0.068, 0.038, 1).rotateY(Math.PI).translate(x, y, z - 0.032);
  return { housing: merge([housing, arm]), glass };
}

export function exhaustPositions(b: BodyShape, y: number, L2: number): THREE.Vector3[] {
  const W = b.width;
  switch (b.exhaust) {
    case 'single':
      return [new THREE.Vector3(-W * 0.3, y, -L2)];
    case 'dual':
      return [new THREE.Vector3(-W * 0.33, y, -L2), new THREE.Vector3(W * 0.33, y, -L2)];
    case 'quad':
      return [-0.36, -0.27, 0.27, 0.36].map((o) => new THREE.Vector3(W * o, y + 0.03, -L2));
    case 'center':
      return [new THREE.Vector3(-0.07, y + 0.02, -L2), new THREE.Vector3(0.07, y + 0.02, -L2)];
    case 'side': {
      // Side pipes exit just ahead of the rear wheels (z is set by the caller).
      const zR = b.axleShift - b.wheelbase / 2 + b.wheelRadius + 0.2;
      return [new THREE.Vector3(-W / 2 - 0.05, b.clearance + 0.1, zR), new THREE.Vector3(W / 2 + 0.05, b.clearance + 0.1, zR)];
    }
    case 'none':
    default:
      return [];
  }
}
