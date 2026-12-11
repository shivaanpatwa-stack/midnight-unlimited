import type { DamageSnapshot, LightState } from '../game/damage/DamageTypes';
import { applyPaintFinish, brushedMetalTexture, rubberTreadTexture } from './SurfaceFinishes';
/**
 * Procedural vehicles. The body and greenhouse come from BodyGen (smooth lofted
 * surfaces with real wheel arches); lights, grilles and vents are projected onto
 * the body so they follow its curves; wheels, brakes and aero come from CarParts.
 * Everything stays fully customisable at runtime (paint, finish, wheels,
 * spoilers, kits, bumpers, liveries, decals, tint, lights, underglow).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyShape } from './VehicleDefs';
import { DECALS, LIVERIES, type Bumper, type CustomizationConfig } from './Customization';
import { glowTexture } from '../world/Textures';
import { BodySampler, bodyShell, greenhouse } from './BodyGen';
import {
  box, brakeGeometries, bumperGeometry, diffuserGeometry, exhaustPositions, kitGeometry, merge, mirrorGeometry,
  projectDecal, rimGeometry, spoilerGeometry, tireGeometry,
} from './CarParts';
import { APPEARANCE_PARTS, appearanceGeometry, type AppearancePart } from './AppearanceParts';
import { carbonTexture, contactShadowTexture, grilleTexture, headlightTexture, plateTexture, taillightTexture, updatePlate } from './CarTextures';

export { rimGeometry } from './CarParts';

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

// ---------------------------------------------------------------- shared detail layout

interface DecalSpec {
  geo: THREE.BufferGeometry;
  kind: 'head' | 'tail' | 'grille' | 'intake' | 'vent' | 'louvre' | 'plate';
  lamp: number;
}

interface Layout {
  decals: DecalSpec[];
  headPos: THREE.Vector3[];
  tailPos: THREE.Vector3[];
  exhausts: THREE.Vector3[];
  /** Raised pop-up headlight pods (pop-up style only). */
  pods: THREE.BufferGeometry | null;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const FWD = V(0, 0, 1);

/** Projects all surface details onto a body (and greenhouse) mesh. */
function layoutDetails(s: BodySampler, body: THREE.Mesh, glass: THREE.Mesh | null, full: boolean): Layout {
  const b = s.b;
  const st = b.style ?? {};
  const L2 = s.L2, W = b.width;
  const targets = [body];
  const out: Layout = { decals: [], headPos: [], tailPos: [], exhausts: [], pods: null };
  const add = (kind: DecalSpec['kind'], target: THREE.Vector3, dir: THREE.Vector3, w: number, h: number, flip = false, up = UP, seg: [number, number] = [10, 5], tg = targets) => {
    const d = dir.clone().normalize();
    const geo = projectDecal(tg, target.clone().addScaledVector(d, -1.2), d, up, w, h, seg[0], seg[1], kind === 'head' || kind === 'tail' ? 0.008 : 0.005, flip);
    if (geo) out.decals.push({ geo, kind, lamp: lampIndex(target.x) });
    return geo;
  };
  const surfaceZ = (x: number, y: number, front: boolean): number => {
    const ray = new THREE.Raycaster(V(x, y, front ? L2 + 1 : -L2 - 1), V(0, 0, front ? -1 : 1), 0, 3);
    const hit = ray.intersectObject(body, false)[0];
    return hit ? hit.point.z : front ? L2 : -L2;
  };

  // ---- headlights ----
  for (const sd of [-1, 1]) {
    const flip = sd < 0;
    switch (b.headlights) {
      case 'slim':
        add('head', V(sd * W * 0.31, b.noseH - 0.075, L2 - 0.15), V(-sd * 0.35, -0.5, -1), 0.5, 0.15, flip);
        out.headPos.push(V(sd * W * 0.31, b.noseH - 0.08, L2 - 0.08));
        break;
      case 'round':
        add('head', V(sd * W * 0.3, b.noseH - 0.14, L2 - 0.05), V(-sd * 0.15, -0.12, -1), 0.44, 0.19, flip);
        out.headPos.push(V(sd * W * 0.3, b.noseH - 0.14, L2));
        break;
      case 'bar':
        add('head', V(sd * W * 0.25, b.noseH - 0.08, L2 - 0.08), V(-sd * 0.2, -0.3, -1), 0.56, 0.13, flip);
        out.headPos.push(V(sd * W * 0.3, b.noseH - 0.08, L2 - 0.04));
        break;
      case 'popup': {
        const z = L2 - 0.4;
        const y = s.top(z);
        out.headPos.push(V(sd * W * 0.3, y + 0.08, z + 0.12));
        break;
      }
      case 'quad':
        // Two lamps stacked in a tall chrome bezel (classic) / twin projectors (modern).
        add('head', V(sd * W * 0.33, b.noseH - 0.16, L2 - 0.06), V(-sd * 0.2, -0.1, -1), 0.24, 0.3, flip);
        out.headPos.push(V(sd * W * 0.33, b.noseH - 0.12, L2 - 0.01), V(sd * W * 0.33, b.noseH - 0.24, L2 - 0.01));
        break;
      case 'strip':
        // Slim corner lamps joined by a full-width light blade (added below).
        add('head', V(sd * W * 0.34, b.noseH - 0.06, L2 - 0.2), V(-sd * 0.45, -0.55, -1), 0.4, 0.075, flip);
        out.headPos.push(V(sd * W * 0.36, b.noseH - 0.06, L2 - 0.12));
        break;
      case 'split':
        // Thin running-light blade on top, main lamps lower in the bumper.
        add('head', V(sd * W * 0.32, b.noseH - 0.05, L2 - 0.12), V(-sd * 0.35, -0.5, -1), 0.46, 0.06, flip);
        add('head', V(sd * W * 0.34, b.noseH - 0.2, L2 - 0.03), V(-sd * 0.25, -0.1, -1), 0.3, 0.12, flip);
        out.headPos.push(V(sd * W * 0.34, b.noseH - 0.2, L2 + 0.01));
        break;
    }
  }
  if (b.headlights === 'strip') add('head', V(0, b.noseH - 0.035, L2 - 0.05), V(0, -0.6, -1), W * 0.42, 0.03, false, UP, [16, 2]);
  if (b.headlights === 'popup') {
    // Raised pods with a forward-facing lens; small amber-free lower lamps in the bumper.
    const parts: THREE.BufferGeometry[] = [];
    const z = L2 - 0.4;
    const y = s.top(z);
    for (const sd of [-1, 1]) {
      parts.push(box(0.36, 0.11, 0.24, sd * W * 0.3, y + 0.035, z, -0.05));
      const lens = new THREE.PlaneGeometry(0.32, 0.085).translate(sd * W * 0.3, y + 0.04, z + 0.123);
      out.decals.push({ geo: lens, kind: 'head', lamp: lampIndex(sd) });
      add('head', V(sd * W * 0.3, b.clearance + 0.25, L2), V(-sd * 0.2, 0, -1), 0.34, 0.07, sd < 0);
    }
    out.pods = merge(parts);
  }

  // ---- tail lights ----
  for (const sd of [-1, 1]) {
    const flip = sd > 0;
    const y = b.tailH;
    switch (b.taillights) {
      case 'bar':
        add('tail', V(sd * W * 0.235, y - 0.12, -L2 + 0.05), V(sd * 0.08, -0.2, 1), W * 0.48, 0.13, flip);
        out.tailPos.push(V(sd * W * 0.33, y - 0.12, -L2 - 0.03));
        break;
      case 'round':
        add('tail', V(sd * W * 0.3, y - 0.15, -L2 + 0.05), V(sd * 0.15, -0.12, 1), 0.42, 0.17, flip);
        out.tailPos.push(V(sd * W * 0.3, y - 0.15, -L2 - 0.03));
        break;
      case 'split':
        add('tail', V(sd * W * 0.3, y - 0.13, -L2 + 0.08), V(sd * 0.3, -0.12, 1), 0.46, 0.2, flip);
        out.tailPos.push(V(sd * W * 0.32, y - 0.12, -L2 - 0.03));
        break;
      case 'full':
        // Corner sections of a full-width bar (the centre is added below).
        add('tail', V(sd * W * 0.36, y - 0.11, -L2 + 0.08), V(sd * 0.35, -0.15, 1), 0.36, 0.09, flip);
        out.tailPos.push(V(sd * W * 0.36, y - 0.11, -L2 - 0.03));
        break;
      case 'quad':
        add('tail', V(sd * W * 0.29, y - 0.14, -L2 + 0.06), V(sd * 0.2, -0.12, 1), 0.48, 0.15, flip);
        out.tailPos.push(V(sd * W * 0.24, y - 0.14, -L2 - 0.03), V(sd * W * 0.38, y - 0.14, -L2 - 0.03));
        break;
      case 'vertical':
        // Tall lamps wrapping the rear corners.
        add('tail', V(sd * (W * 0.5 - 0.1), y - 0.2, -L2 + 0.12), V(sd * 0.7, -0.05, 1), 0.16, 0.36, flip);
        out.tailPos.push(V(sd * (W * 0.5 - 0.08), y - 0.2, -L2 + 0.02));
        break;
    }
  }
  if (b.taillights === 'full') add('tail', V(0, b.tailH - 0.11, -L2 + 0.03), V(0, -0.15, 1), W * 0.5, 0.05, false, UP, [16, 2]);
  if (!full) return out;

  // ---- grille & intakes ----
  const grille = st.grille ?? 'mesh';
  const lowY = b.clearance + 0.21;
  switch (grille) {
    case 'mesh': add('grille', V(0, lowY, L2), V(0, -0.05, -1), W * 0.46, 0.2, false, UP, [12, 5]); break;
    case 'slats': add('grille', V(0, b.noseH - 0.21, L2), V(0, -0.1, -1), W * 0.5, 0.16, false, UP, [12, 5]); break;
    case 'wide': add('grille', V(0, lowY + 0.01, L2), V(0, -0.05, -1), W * 0.58, 0.24, false, UP, [12, 5]); break;
    case 'split': add('grille', V(0, b.noseH - 0.16, L2), V(0, -0.05, -1), W * 0.62, 0.2, false, UP, [12, 5]); break;
    case 'none': add('grille', V(0, b.clearance + 0.13, L2), V(0, -0.05, -1), W * 0.5, 0.09, false, UP, [12, 3]); break;
  }
  if (grille !== 'split') {
    for (const sd of [-1, 1]) add('intake', V(sd * W * 0.36, b.clearance + 0.17, L2 - 0.05), V(-sd * 0.4, -0.05, -1), 0.26, 0.12, sd < 0, UP, [6, 3]);
  }
  if (st.hoodVents) {
    const z = (b.windshieldZ + L2) / 2 + 0.05;
    for (const sd of [-1, 1]) add('vent', V(sd * W * 0.17, s.top(z), z), V(0, -1, -0.25), 0.26, 0.22, false, FWD, [5, 5]);
  }
  for (const sd of [-1, 1]) {
    const side = V(-sd, -0.05, 0);
    if (st.sideIntake) {
      const z = s.zR + s.Ra + 0.32;
      add('intake', V(sd * W * 0.5, s.shoulder(z, s.top(z)) - 0.2, z), side, 0.46, 0.2, false, UP, [8, 4]);
    }
    if (st.fenderVent) {
      const z = s.zF - s.Ra - 0.17;
      add('vent', V(sd * W * 0.5, s.R + 0.22, z), side, 0.24, 0.11, false, UP, [6, 3]);
    }
  }
  if (st.rearLouvres && glass) {
    const deckLen = b.rearGlassZ + L2;
    if (deckLen > 0.7) {
      // Engine cover louvres on the rear deck.
      const z = (b.rearGlassZ - L2) / 2 + 0.05;
      add('louvre', V(0, s.top(z), z), V(0, -1, 0.05), W * 0.42, deckLen * 0.55, false, FWD, [8, 8]);
    } else {
      const z = (b.roofRearZ + b.rearGlassZ) / 2;
      add('louvre', V(0, s.roofLine(z), z), V(0, -0.75, 0.6), W * 0.5 * b.cabinWidth, Math.abs(b.roofRearZ - b.rearGlassZ) * 0.9, false, UP, [8, 8], [glass]);
    }
  }
  // Number plate.
  const plateY = Math.max(b.clearance + 0.26, b.tailH - 0.33);
  add('plate', V(0, plateY, -L2), V(0, 0, 1), 0.46, 0.11, false, UP, [6, 2]);

  // ---- exhaust tips (sit on the rear surface) ----
  const ey = s.sill(-L2 + 0.05) + 0.04;
  out.exhausts = exhaustPositions(b, ey, L2).map((p) => (b.exhaust === 'side' ? p : p.setZ(surfaceZ(p.x, p.y, false) - 0.02)));
  return out;
}

// ---------------------------------------------------------------- player-grade visual

export interface WheelRig {
  pivot: THREE.Group; // steering yaw
  spin: THREE.Group; // rolling rotation
  rim: THREE.Mesh;
  front: boolean;
  side: -1 | 1;
  base: THREE.Vector3;
}

// The car faces +Z, so the driver's left is +X in the model.
const lampIndex = (x: number): number => x > 0 ? 0 : x < 0 ? 1 : 2;

function lampOutput(state: LightState | undefined, blink: boolean): number {
  if (state === 'broken') return 0;
  if (state === 'flicker') return blink ? 0.1 : 0.68;
  return 1;
}

export class VehicleVisual {
  readonly root = new THREE.Group();
  /** Sprung mass: receives pitch/roll/bob. */
  readonly body = new THREE.Group();
  readonly wheels: WheelRig[] = [];
  readonly exhausts: THREE.Vector3[];
  readonly shape: BodyShape;
  readonly sampler: BodySampler;
  readonly headlightSpot: THREE.SpotLight;
  readonly headlightTarget = new THREE.Object3D();
  private paint: THREE.MeshPhysicalMaterial;
  private secondary: THREE.MeshPhysicalMaterial;
  private glass: THREE.MeshPhysicalMaterial;
  private readonly headMats: THREE.MeshBasicMaterial[][] = [[], [], []];
  private tailMat: THREE.MeshBasicMaterial;
  private rimMat: THREE.MeshStandardMaterial;
  private readonly glowHeadMats: THREE.SpriteMaterial[];
  private glowTailMat: THREE.SpriteMaterial;
  private underglow: THREE.Mesh;
  private underglowMat: THREE.MeshBasicMaterial;
  private spoiler: THREE.Mesh | null = null;
  private kit: THREE.Mesh | null = null;
  private config: CustomizationConfig | null = null;
  private trackExtra = 0;
  private bumper: THREE.Mesh | null = null;
  private factoryDiffuser: THREE.Mesh | null = null;
  private paintParts = new Map<AppearancePart, THREE.Mesh>();
  private readonly exhaustMesh = new THREE.Group();
  private tipMaterial: THREE.MeshStandardMaterial;
  private plateMap: THREE.CanvasTexture | null = null;
  rideOffset = 0;
  /** Meshes that would block the driver's-eye view; hidden while the cockpit is shown. */
  private readonly cabinParts: THREE.Mesh[] = [];
  private bodyMesh: THREE.Mesh;
  private hoodMesh: THREE.Mesh | null = null;
  private hoodLining: THREE.Mesh | null = null;
  private liveryUniform = { value: 0 };
  private decalUniform = { value: 0 };
  private graphicColor = { value: new THREE.Color() };
  private flakeUniform = { value: 1 };
  private headColor = new THREE.Color();
  private readonly lampLevels = [1.15, 1.15, 1.15];
  private readonly cosmeticWear = { value: new THREE.Vector3() };

  constructor(shape: BodyShape, shadows: boolean) {
    this.shape = shape;
    const b = shape;
    const s = (this.sampler = new BodySampler(b));
    const st = b.style ?? {};
    this.root.add(this.body);

    // ---- materials ----
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0x2255ff, metalness: 0.6, roughness: 0.36, clearcoat: 0.86, clearcoatRoughness: 0.15, envMapIntensity: 1.34 });
    this.paint.iridescenceIOR = 1.43;
    this.paint.iridescenceThicknessRange = [140, 330];
    const seams = s.seams;
    this.paint.onBeforeCompile = (shader) => {
      shader.uniforms.uLivery = this.liveryUniform;
      shader.uniforms.uDecal = this.decalUniform;
      shader.uniforms.uGraphic = this.graphicColor;
      shader.uniforms.uBadge = { value: decals() };
      shader.uniforms.uBelt = { value: b.beltH };
      shader.uniforms.uFlake = this.flakeUniform;
      shader.uniforms.uCosmeticWear = this.cosmeticWear;
      shader.uniforms.uSeams = { value: new THREE.Vector4(seams.doorF, seams.doorM, seams.doorR, seams.hood) };
      shader.uniforms.uSeams2 = { value: new THREE.Vector4(seams.trunk, b.clearance + 0.1, b.width * 0.36, s.L2) };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPanel; varying vec3 vLocalNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel = position; vLocalNormal = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vPanel; varying vec3 vLocalNormal;
        uniform float uLivery; uniform float uDecal; uniform float uBelt; uniform float uFlake;
        uniform vec4 uSeams; uniform vec4 uSeams2;
        uniform vec3 uGraphic; uniform sampler2D uBadge; uniform vec3 uCosmeticWear;
        float seamLine(float d) { float w = fwidth(d) * 1.2 + 0.0025; return 1.0 - smoothstep(w * 0.5, w, abs(d)); }
        float hash3(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float stripe = 0.0;
          float x = abs(vPanel.x);
          if (uLivery > 0.5 && uLivery < 1.5) stripe = step(0.10,x)*step(x,0.23)*step(0.3, vLocalNormal.y + 0.35);
          if (uLivery > 1.5 && uLivery < 2.5) stripe = smoothstep(0.63,0.65,vPanel.y + 0.22*vPanel.z);
          if (uLivery > 2.5 && uLivery < 3.5) stripe = step(0.03,abs(vPanel.z + 2.9*vPanel.y - 2.35))*step(abs(vPanel.z + 2.9*vPanel.y - 2.35),0.28);
          if (uLivery > 3.5) {
            float line = abs(vPanel.z - vPanel.y * 1.9 + abs(vPanel.x) * 0.9);
            if (uLivery < 4.5) stripe = step(0.075, line) * step(line, 0.32) + 0.65 * step(0.39, line) * step(line, 0.43);
            else if (uLivery < 5.5) stripe = step(vPanel.y, 0.55 + 0.22 * sin(vPanel.z * 1.8)) * (0.55 + 0.45 * step(0.56, fract(vPanel.z * 8.0)));
            else if (uLivery < 6.5) stripe = step(0.43, abs(vPanel.x)) * step(0.45, fract((vPanel.z + vPanel.y * 3.0) * 1.52));
            else if (uLivery < 7.5) stripe = step(0.75, vPanel.y + abs(vPanel.z) * 0.23) * (0.60 + 0.4 * step(0.61, fract(vPanel.x * 14.0 + vPanel.z * 1.45)));
            else stripe = step(0.07, x) * step(x, 0.17) + step(0.75, vPanel.y + abs(vPanel.z) * 0.17) * step(0.71, x);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, uGraphic, stripe);
          if (uDecal > 0.5 && abs(vLocalNormal.x) > 0.7) {
            vec2 badge = vec2(0.5 - sign(vPanel.x)*(vPanel.z + 0.19)/0.68, 0.5 + (vPanel.y-uBelt+0.22)/0.39);
            if (all(greaterThan(badge,vec2(0))) && all(lessThan(badge,vec2(1)))) {
              vec4 mark = texture2D(uBadge,vec2(badge.x*0.5 + (uDecal > 1.5 ? 0.5 : 0.0),badge.y));
              diffuseColor.rgb = mix(diffuseColor.rgb, mark.rgb, mark.a);
            }
          }
          // Panel gaps: doors on the sides, hood and boot lid on top.
          float side = step(0.45, abs(vLocalNormal.x)) * step(uSeams2.y, vPanel.y) * step(vPanel.y, uBelt + 0.03);
          float gap = side * max(max(seamLine(vPanel.z - uSeams.x), seamLine(vPanel.z - uSeams.y)), seamLine(vPanel.z - uSeams.z));
          float topFace = step(0.55, vLocalNormal.y);
          float hood = topFace * step(uSeams.w - 0.01, vPanel.z) * max(seamLine(vPanel.z - uSeams.w), seamLine(abs(vPanel.x) - uSeams2.z) * step(vPanel.z, uSeams2.w - 0.25));
          float boot = topFace * step(vPanel.z, uSeams2.x + 0.01) * max(seamLine(vPanel.z - uSeams2.x), seamLine(abs(vPanel.x) - uSeams2.z) * step(-uSeams2.w + 0.2, vPanel.z));
          // Door handle recess.
          float handle = side * step(abs(vPanel.z - (uSeams.z + 0.2)), 0.07) * step(abs(vPanel.y - (uBelt - 0.09)), 0.012);
          diffuseColor.rgb *= 1.0 - 0.65 * max(max(gap, max(hood, boot)), handle * 0.8);
          if (uCosmeticWear.y > 0.0) {
            vec2 impact = vec2(vPanel.y - (uBelt - 0.13), abs(vPanel.z) - uSeams2.w * 0.59);
            float impactMask = 1.0 - smoothstep(0.23, 1.0, length(impact / vec2(0.31, uSeams2.w * 0.46)));
            float damagedSide = smoothstep(0.02, 0.43, vPanel.x * uCosmeticWear.x);
            impactMask *= max(damagedSide, 0.36 + uCosmeticWear.z * 0.34);
            float scratches = pow(0.5 + 0.5 * sin(impact.x * 137.0 + vPanel.z * 24.0), 13.0);
            float dentEdge = smoothstep(-0.16, 0.14, impact.y + impact.x * 0.8);
            diffuseColor.rgb *= 1.0 - impactMask * uCosmeticWear.z * 0.53 * dentEdge;
            diffuseColor.rgb += vec3(0.19, 0.17, 0.15) * scratches * impactMask * uCosmeticWear.y;
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          if (uFlake > 0.0) {
            vec3 footprint = fwidth(vPanel) * 510.0;
            float flakeAA = 1.0 - smoothstep(0.62, 1.55, max(footprint.x, max(footprint.y, footprint.z)));
            roughnessFactor = clamp(roughnessFactor + uFlake * flakeAA * (hash3(vPanel * 510.0) - 0.5) * 0.095, 0.02, 1.0);
          }`);
    };
    this.secondary = new THREE.MeshPhysicalMaterial({ color: 0x111111, metalness: 0.34, roughness: 0.41, clearcoat: 0.58, clearcoatRoughness: 0.18, envMapIntensity: 1.15 });
    const weave = carbonTexture();
    weave.repeat.set(9, 9);
    this.secondary.map = weave;
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d14, metalness: 0, roughness: 0.14, transparent: true, opacity: 0.8, envMapIntensity: 1.85, specularIntensity: 0.9, clearcoat: 0.38, clearcoatRoughness: 0.13 });
    this.tailMat = new THREE.MeshBasicMaterial({ map: taillightTexture(b.taillights), transparent: true, alphaTest: 0.3 });
    this.rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.86, roughness: 0.34, envMapIntensity: 1.34, side: THREE.DoubleSide });
    const trim = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.45, metalness: 0.2 });
    const well = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.95 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dce4, metalness: 1, roughness: 0.12, envMapIntensity: 2 });
    const carbon = new THREE.MeshPhysicalMaterial({ color: 0x2a2b30, map: weave, metalness: 0.35, roughness: 0.41, clearcoat: 0.65, clearcoatRoughness: 0.18 });
    const interior = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.85, side: THREE.BackSide });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x1b1c21, roughness: 0.9 });

    // ---- body shell & greenhouse ----
    const bodyMesh = new THREE.Mesh(bodyShell(s, 1), [this.paint, well]);
    bodyMesh.castShadow = shadows;
    this.body.add(bodyMesh);
    this.bodyMesh = bodyMesh;
    const gh = greenhouse(s, 1);
    const ghPos = gh.attributes.position;
    const uv = new Float32Array(ghPos.count * 2);
    for (let i = 0; i < ghPos.count; i++) { uv[i * 2] = ghPos.getX(i); uv[i * 2 + 1] = ghPos.getZ(i); }
    gh.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const cabin = new THREE.Mesh(gh, [this.glass, this.paint, this.secondary, trim]);
    cabin.castShadow = shadows;
    this.body.add(cabin);
    bodyMesh.updateMatrixWorld(true);
    cabin.updateMatrixWorld(true);

    // ---- interior (visible through the tinted glass) ----
    const midZ = (b.roofFrontZ + b.roofRearZ) / 2;
    const base = s.cabinBase(midZ);
    const tubZ0 = b.rearGlassZ + 0.12, tubZ1 = b.windshieldZ - 0.08;
    const tub = new THREE.Mesh(new THREE.BoxGeometry(base.w * 1.85, base.y - b.clearance - 0.08, tubZ1 - tubZ0), interior);
    tub.position.set(0, (base.y + b.clearance + 0.08) / 2 - 0.01, (tubZ0 + tubZ1) / 2);
    this.body.add(tub);
    const seatZ = Math.min(midZ - 0.15, b.roofFrontZ - 0.55);
    const seatParts: THREE.BufferGeometry[] = [];
    const seatX = base.w * 0.48;
    for (const sd of [-1, 1]) {
      seatParts.push(box(0.46, 0.12, 0.48, sd * seatX, b.clearance + 0.3, seatZ));
      seatParts.push(box(0.46, 0.62, 0.12, sd * seatX, b.clearance + 0.62, seatZ - 0.27, -0.22));
      seatParts.push(box(0.12, 0.5, 0.14, sd * (seatX + 0.2), b.clearance + 0.58, seatZ - 0.25, -0.22));
      seatParts.push(box(0.12, 0.5, 0.14, sd * (seatX - 0.2), b.clearance + 0.58, seatZ - 0.25, -0.22));
    }
    // Dashboard under the windshield and a centre console.
    const dashZ = b.windshieldZ - 0.32;
    seatParts.push(box(base.w * 1.8, 0.16, 0.42, 0, s.cabinBase(dashZ).y - 0.08, dashZ));
    seatParts.push(box(0.22, 0.18, 0.9, 0, b.clearance + 0.3, seatZ + 0.2));
    const seats = new THREE.Mesh(merge(seatParts), seatMat);
    this.body.add(seats);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 24), trim);
    wheel.position.set(seatX, s.cabinBase(dashZ).y - 0.02, dashZ - 0.25);
    wheel.rotation.x = -0.45;
    this.body.add(wheel);
    this.cabinParts.push(bodyMesh, cabin, tub, seats, wheel);

    // ---- surface details ----
    const lay = layoutDetails(s, bodyMesh, cabin, true);
    const grilleMat = (style: string) => new THREE.MeshStandardMaterial({ map: grilleTexture(style), alphaTest: 0.5, roughness: 0.45, metalness: style === 'split' ? 0.85 : 0.35, envMapIntensity: 1.3 });
    const grouped = new Map<string, THREE.BufferGeometry[]>();
    for (const d of lay.decals) {
      const group = d.kind === 'head' ? `head:${d.lamp}` : d.kind;
      const list = grouped.get(group) ?? [];
      list.push(d.geo);
      grouped.set(group, list);
    }
    for (const [kind, geos] of grouped) {
      const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)))!;
      let mat: THREE.Material;
      if (kind.startsWith('head:')) {
        const m = new THREE.MeshBasicMaterial({ map: headlightTexture(b.headlights), transparent: true, alphaTest: 0.3 });
        this.headMats[Number(kind.at(-1))].push(m);
        mat = m;
      } else if (kind === 'tail') mat = this.tailMat;
      else if (kind === 'plate') {
        this.plateMap = plateTexture();
        mat = new THREE.MeshStandardMaterial({ map: this.plateMap, roughness: 0.5 });
      }
      else mat = grilleMat(kind === 'grille' ? st.grille ?? 'mesh' : kind);
      this.body.add(new THREE.Mesh(g, mat));
    }
    if (lay.pods) this.body.add(new THREE.Mesh(lay.pods, this.paint));
    if (st.diffuser) {
      this.factoryDiffuser = new THREE.Mesh(diffuserGeometry(s, st.diffuser === 'race'), carbon);
      this.body.add(this.factoryDiffuser);
    }
    if (b.hoodScoop) {
      const z = (b.windshieldZ + s.L2) / 2 - 0.05;
      const scoop = new THREE.Shape();
      scoop.moveTo(0.32, 0);
      scoop.lineTo(-0.34, 0);
      scoop.lineTo(-0.34, 0.11);
      scoop.quadraticCurveTo(0.0, 0.1, 0.32, 0.0);
      const g = new THREE.ExtrudeGeometry(scoop, { depth: 0.56, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 });
      g.translate(0, 0, -0.28);
      g.rotateY(-Math.PI / 2);
      g.translate(0, s.top(z) - 0.03, z);
      const m = new THREE.Mesh(g, this.paint);
      m.castShadow = shadows;
      this.body.add(m);
      this.body.add(new THREE.Mesh(box(0.42, 0.07, 0.02, 0, s.top(z) + 0.05, z - 0.31), trim));
    }
    if (st.chrome) {
      const bar = (z: number) => {
        const g = new THREE.CapsuleGeometry(0.038, s.halfWidth(z) * 1.75, 6, 12).rotateZ(Math.PI / 2);
        g.translate(0, b.clearance + 0.2, z);
        return g;
      };
      this.body.add(new THREE.Mesh(merge([bar(s.L2 - 0.02), bar(-s.L2 + 0.02)]), chrome));
    }
    // Mirrors.
    const mirrorGlass = new THREE.MeshStandardMaterial({ color: 0x9aa4b4, metalness: 1, roughness: 0.05, envMapIntensity: 2 });
    for (const sd of [-1, 1]) {
      const m = mirrorGeometry(s, sd);
      const h = new THREE.Mesh(m.housing, this.paint);
      h.castShadow = shadows;
      this.body.add(h, new THREE.Mesh(m.glass, mirrorGlass));
    }
    // Lights glow sprites (kept subtle: the textured lenses carry the look).
    const headGlow = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xddeeff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.38 });
    this.glowHeadMats = [headGlow, headGlow.clone(), headGlow.clone()];
    this.glowTailMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2018, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4 });
    for (const p of lay.headPos) {
      const sp = new THREE.Sprite(this.glowHeadMats[lampIndex(p.x)]);
      sp.position.copy(p).add(V(0, 0, 0.12));
      sp.scale.setScalar(0.32);
      this.body.add(sp);
    }
    for (const p of lay.tailPos) {
      const sp = new THREE.Sprite(this.glowTailMat);
      sp.position.copy(p);
      sp.scale.setScalar(0.5);
      this.body.add(sp);
    }
    // ---- v1.2 body features (data-driven from BodyStyle) ----
    const W = b.width;
    if (st.roof === 'open') {
      const before = this.body.children.length;
      // Open cockpit: a dark tub opening on the body top, seat backs, headrests and the wheel.
      const z0 = b.rearGlassZ + 0.08, z1 = b.windshieldZ - 0.1, n = 12;
      const verts: number[] = [], idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const z = z0 + (z1 - z0) * (i / n);
        const hw = s.cabinBase(z).w * 0.92 * Math.min(1, Math.sin(Math.PI * (0.06 + 0.88 * i / n)) * 1.8);
        const y = s.top(z) + 0.004;
        verts.push(-hw, y, z, hw, y, z);
        if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      const tubTop = new THREE.BufferGeometry();
      tubTop.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      tubTop.setIndex(idx);
      tubTop.computeVertexNormals();
      this.body.add(new THREE.Mesh(tubTop, new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.95, side: THREE.DoubleSide })));
      const top = s.top(seatZ);
      const seatsUp: THREE.BufferGeometry[] = [];
      for (const sd of [-1, 1]) {
        seatsUp.push(box(0.42, 0.34, 0.09, sd * seatX, top + 0.12, seatZ - 0.24, -0.2));
        seatsUp.push(box(0.24, 0.16, 0.1, sd * seatX, top + 0.34, seatZ - 0.3, -0.2));
      }
      this.body.add(new THREE.Mesh(merge(seatsUp), seatMat));
      const sw = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 24), trim);
      sw.position.set(seatX, s.top(dashZ) + 0.1, dashZ - 0.22);
      sw.rotation.x = -0.6;
      this.body.add(sw);
      if (st.rollHoops) {
        const hoops: THREE.BufferGeometry[] = [];
        for (const sd of [-1, 1]) {
          hoops.push(new THREE.TorusGeometry(0.17, 0.024, 8, 18, Math.PI).translate(sd * seatX, top + 0.24, seatZ - 0.44));
          for (const dx of [-0.17, 0.17]) hoops.push(new THREE.CylinderGeometry(0.024, 0.024, 0.25, 8).translate(sd * seatX + dx, top + 0.115, seatZ - 0.44));
        }
        this.body.add(new THREE.Mesh(merge(hoops), chrome));
      }
      // The closed-top stand-in would cover the real dashboard in the driver's view.
      for (const o of this.body.children.slice(before)) this.cabinParts.push(o as THREE.Mesh);
    }
    if (st.roofRack) {
      const zA = b.roofFrontZ - 0.12, zB = b.roofRearZ + 0.12, y = b.roofH + 0.07;
      const xr = s.cabinBase((zA + zB) / 2).w * (1 - s.st.tumblehome) * 0.8;
      const rack: THREE.BufferGeometry[] = [];
      for (const sd of [-1, 1]) {
        rack.push(box(0.04, 0.035, zA - zB, sd * xr, y, (zA + zB) / 2));
        for (const z of [zA - 0.04, zB + 0.04]) rack.push(box(0.05, 0.08, 0.06, sd * xr, y - 0.04, z));
      }
      for (const z of [zA - 0.4, (zA + zB) / 2, zB + 0.4]) rack.push(box(xr * 2 + 0.06, 0.022, 0.05, 0, y + 0.025, z));
      // Brushed aluminium so the rails read against dark paint.
      this.body.add(new THREE.Mesh(merge(rack), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.85, roughness: 0.35 })));
    }
    if (st.rallyLights) {
      // Bar of four auxiliary lamps in front of the grille; lenses follow the headlight colour.
      const yB = b.noseH - 0.15, zB = s.L2 + 0.05;
      const pod: THREE.BufferGeometry[] = [box(W * 0.74, 0.03, 0.035, 0, yB - 0.085, zB - 0.03)];
      const lenses: THREE.BufferGeometry[][] = [[], []];
      for (const f of [-0.3, -0.1, 0.1, 0.3]) {
        pod.push(new THREE.CylinderGeometry(0.075, 0.068, 0.08, 18).rotateX(Math.PI / 2).translate(f * W, yB, zB));
        const lamp = lampIndex(f);
        lenses[lamp].push(new THREE.CircleGeometry(0.063, 18).translate(f * W, yB, zB + 0.041));
        const sp = new THREE.Sprite(this.glowHeadMats[lamp]);
        sp.position.set(f * W, yB, zB + 0.1);
        sp.scale.setScalar(0.22);
        this.body.add(sp);
      }
      this.body.add(new THREE.Mesh(merge(pod), trim));
      for (let lamp = 0; lamp < lenses.length; lamp++) {
        const lensMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
        this.headMats[lamp].push(lensMat);
        this.body.add(new THREE.Mesh(merge(lenses[lamp]), lensMat));
      }
    }
    if (st.mudflaps) {
      const flaps: THREE.BufferGeometry[] = [];
      for (const z of [s.zF - s.Ra - 0.06, s.zR - s.Ra - 0.06]) for (const sd of [-1, 1]) flaps.push(box(b.wheelWidth + 0.05, 0.3, 0.012, sd * b.track / 2, 0.26, z));
      this.body.add(new THREE.Mesh(merge(flaps), this.secondary));
    }
    if (st.sidePipes) {
      const zA = s.zF - s.Ra - 0.06, zB = s.zR + b.wheelRadius + 0.2;
      const pipes: THREE.BufferGeometry[] = [];
      for (const sd of [-1, 1]) pipes.push(new THREE.CapsuleGeometry(0.045, zA - zB, 4, 12).rotateX(Math.PI / 2).translate(sd * (W / 2 + 0.05), b.clearance + 0.1, (zA + zB) / 2));
      this.body.add(new THREE.Mesh(merge(pipes), chrome));
    }
    if (st.fin) {
      // Shark fin on the spine of the rear glass / engine cover.
      const base = (z: number) => (z > b.rearGlassZ ? s.roofLine(z) : s.top(z));
      const zA = b.roofRearZ + 0.02, zB = -s.L2 + 0.32;
      const shape = new THREE.Shape();
      shape.moveTo(zA, base(zA) - 0.005);
      shape.lineTo(zB + 0.06, base(zB) + 0.19);
      shape.lineTo(zB, base(zB) + 0.17);
      for (let i = 0; i <= 8; i++) { const z = zB + (zA - zB) * (i / 8); shape.lineTo(z, base(z) - 0.01); }
      const fin = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.009, 0, 0);
      const m = new THREE.Mesh(fin, this.paint);
      m.castShadow = shadows;
      this.body.add(m);
    }
    if (st.canards) {
      const fins: THREE.BufferGeometry[] = [];
      for (const sd of [-1, 1]) for (const [dy, len] of [[0.2, 0.2], [0.31, 0.15]] as const) fins.push(box(len, 0.012, 0.11, sd * (W / 2 - 0.1), b.clearance + dy, s.L2 - 0.24, 0, sd * 0.35, sd * 0.18));
      this.body.add(new THREE.Mesh(merge(fins), carbon));
    }
    if (st.accent !== undefined) {
      // Thin accent light line along each sill, traced on the actual body side.
      const ray = new THREE.Raycaster();
      const accentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.accent).multiplyScalar(1.5) });
      const zA = s.zF - s.Ra - 0.12, zB = s.zR + s.Ra + 0.12;
      const strips: THREE.BufferGeometry[] = [];
      for (const sd of [-1, 1]) {
        const verts: number[] = [];
        const idx: number[] = [];
        const n = 10;
        for (let i = 0; i <= n; i++) {
          const z = zB + (zA - zB) * (i / n);
          const y = s.sill(z) + 0.07;
          ray.set(V(sd * (W + 1), y, z), V(-sd, 0, 0));
          const hit = ray.intersectObject(bodyMesh, false)[0];
          const x = hit ? hit.point.x + sd * 0.004 : sd * s.halfWidth(z);
          verts.push(x, y - 0.009, z, x, y + 0.009, z);
          if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        g.setIndex(idx);
        strips.push(g);
      }
      const m = new THREE.Mesh(merge(strips), accentMat);
      (m.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
      this.body.add(m);
    }

    // Exhaust tips: polished outer pipe and a dark inner.
    this.exhausts = lay.exhausts;
    const tipMat = this.tipMaterial = new THREE.MeshStandardMaterial({ color: 0xb0b4bc, metalness: 0.88, roughness: 0.44, roughnessMap: brushedMetalTexture(), side: THREE.DoubleSide });
    const sootMat = new THREE.MeshBasicMaterial({ color: 0x060606 });
    const big = b.exhaust === 'center' || b.exhaust === 'quad' ? 0.042 : 0.05;
    for (const p of this.exhausts) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(big, big * 1.05, 0.16, 16, 1, true).rotateX(Math.PI / 2), tipMat);
      const inner = new THREE.Mesh(new THREE.CircleGeometry(big * 0.88, 14).rotateY(Math.PI), sootMat);
      inner.position.z = 0.03;
      const tip = new THREE.Group();
      tip.position.copy(p);
      if (b.exhaust === 'side') tip.rotation.y = -Math.sign(p.x) * Math.PI / 2;
      tip.add(t, inner);
      this.exhaustMesh.add(tip);
    }

    if (!this.exhausts.length) {
      const trimZ = -s.L2 - 0.008;
      for (const side of [-1, 1]) {
        const tip = new THREE.Mesh(box(b.width * 0.21, 0.03, 0.035, 0, 0, 0), tipMat);
        tip.position.set(side * b.width * 0.26, b.clearance + 0.1, trimZ);
        this.exhaustMesh.add(tip);
      }
      sootMat.dispose();
    }
    this.body.add(this.exhaustMesh);

    // ---- ground contact shadow + underglow ----
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(b.width * 1.3, b.length * 1.12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    );
    contact.position.y = 0.012;
    contact.renderOrder = 2;
    this.root.add(contact);
    this.underglowMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff00ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
    this.underglow = new THREE.Mesh(new THREE.PlaneGeometry(b.width * 2.2, b.length * 1.5).rotateX(-Math.PI / 2), this.underglowMat);
    this.underglow.position.y = 0.03;
    this.underglow.visible = false;
    this.underglow.renderOrder = 3;
    this.root.add(this.underglow);

    // ---- wheels (on the root: unsprung) ----
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x151619, roughness: 0.91, bumpMap: rubberTreadTexture(), bumpScale: 0.012, metalness: 0 });
    const discMat = new THREE.MeshStandardMaterial({ color: 0xa2a5ab, metalness: 0.87, roughness: 0.53, roughnessMap: brushedMetalTexture() });
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x2a2b30, metalness: 0.6, roughness: 0.5 });
    const caliperMat = new THREE.MeshPhysicalMaterial({ color: st.caliper ?? 0xc0202a, roughness: 0.35, clearcoat: 1, metalness: 0.1 });
    const brakes = brakeGeometries(b.wheelRadius);
    const zF = s.zF, zR = s.zR;
    for (const [z, front] of [[zF, true], [zR, false]] as const) {
      for (const side of [-1, 1] as const) {
        const pivot = new THREE.Group();
        const basePos = V(side * b.track / 2, b.wheelRadius, z);
        pivot.position.copy(basePos);
        const spin = new THREE.Group();
        pivot.add(spin);
        const tire = new THREE.Mesh(tireGeometry(b.wheelRadius, b.wheelWidth), tireMat);
        tire.castShadow = shadows;
        spin.add(tire);
        const rim = new THREE.Mesh(rimGeometry('spoke5', b.wheelRadius, b.wheelWidth), this.rimMat);
        rim.position.x = side * (b.wheelWidth / 2 - 0.015);
        if (side < 0) rim.rotation.y = Math.PI;
        spin.add(rim);
        const inboard = side * (b.wheelWidth / 2 - 0.115);
        const disc = new THREE.Mesh(brakes.disc, discMat);
        disc.position.x = inboard - side * 0.015;
        const hat = new THREE.Mesh(brakes.hat, hatMat);
        hat.position.x = inboard;
        spin.add(disc, hat);
        const caliper = new THREE.Mesh(brakes.caliper, caliperMat);
        caliper.position.x = inboard;
        if (!front) caliper.rotation.x = Math.PI * 0.35;
        pivot.add(caliper);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, rim, front, side, base: basePos });
      }
    }

    // Headlight beam (one spot for both lamps keeps the light count low).
    this.headlightSpot = new THREE.SpotLight(0xe8f0ff, 75, 110, 0.48, 0.65, 1.4);
    this.headlightSpot.position.set(0, b.noseH - 0.05, b.length / 2 + 0.1);
    this.headlightTarget.position.set(0, -0.6, 32);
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
    this.flakeUniform.value = applyPaintFinish(this.paint, c.finish);
    if (!prev || prev.finish !== c.finish) this.paint.needsUpdate = true;
    this.liveryUniform.value = LIVERIES.indexOf(c.livery);
    this.decalUniform.value = DECALS.indexOf(c.decal);
    this.graphicColor.value.set(c.secondaryColor);
    this.rimMat.color.set(c.wheelColor);
    this.headColor.set(c.headlightColor);
    for (let lamp = 0; lamp < this.headMats.length; lamp++) {
      for (const material of this.headMats[lamp]) material.color.copy(this.headColor).multiplyScalar(this.lampLevels[lamp]);
      this.glowHeadMats[lamp].color.copy(this.headColor);
    }
    this.headlightSpot.color.set(c.headlightColor);
    // Tint: darker and less see-through as tint rises; interior stays faintly visible.
    this.glass.opacity = 0.55 + 0.4 * c.windowTint;
    this.glass.color.setRGB(0.02 + 0.06 * (1 - c.windowTint), 0.028 + 0.07 * (1 - c.windowTint), 0.04 + 0.085 * (1 - c.windowTint));
    this.underglow.visible = !!c.underglow;
    if (c.underglow) this.underglowMat.color.set(c.underglow);

    if (!prev || prev.wheelDesign !== c.wheelDesign) {
      for (const w of this.wheels) w.rim.geometry = rimGeometry(c.wheelDesign, this.shape.wheelRadius, this.shape.wheelWidth);
    }
    if (!prev || prev.spoiler !== c.spoiler) {
      if (this.spoiler) { this.spoiler.removeFromParent(); this.spoiler.geometry.dispose(); }
      const g = spoilerGeometry(this.sampler, c.spoiler);
      this.spoiler = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.spoiler) {
        this.spoiler.castShadow = true;
        this.body.add(this.spoiler);
      }
    }
    if (!prev || prev.bodyKit !== c.bodyKit) {
      if (this.kit) { this.kit.removeFromParent(); this.kit.geometry.dispose(); }
      const g = kitGeometry(this.sampler, c.bodyKit);
      this.kit = g ? new THREE.Mesh(g, this.secondary) : null;
      if (this.kit) this.body.add(this.kit);
      this.trackExtra = c.bodyKit === 'widebody' ? 0.07 : 0;
      for (const w of this.wheels) w.pivot.position.x = w.base.x + w.side * this.trackExtra;
    }
    if (!prev || prev.bumper !== c.bumper) this.setBumper(c.bumper);
    if (this.plateMap && prev?.plate !== c.plate) updatePlate(this.plateMap, c.plate);
    this.rideOffset = c.rideHeight === 'lowered' ? -Math.min(0.045, this.shape.clearance * 0.24)
      : c.rideHeight === 'raised' ? 0.052 : 0;
    this.body.position.y = this.rideOffset;
    if (!prev || prev.exhaust !== c.exhaust) {
      this.exhaustMesh.visible = this.exhausts.length > 0 || c.exhaust !== 'stock';
      this.tipMaterial.color.set(c.exhaust === 'titanium' ? 0x689ed0 : c.exhaust === 'oval' ? 0x555962 : 0xb0b4bc);
      for (const tip of this.exhaustMesh.children) {
        tip.scale.set(c.exhaust === 'oval' ? 1.55 : c.exhaust === 'titanium' ? 1.12 : 1, c.exhaust === 'oval' ? 0.72 : 1, 1);
      }
    }
    for (const part of APPEARANCE_PARTS) {
      if (prev && prev[part] === c[part]) continue;
      const old = this.paintParts.get(part);
      if (old) {
        old.removeFromParent();
        old.geometry.dispose();
        this.paintParts.delete(part);
      }
      if (part === 'diffuser' && this.factoryDiffuser) this.factoryDiffuser.visible = c.diffuser === 'stock';
      const geometry = appearanceGeometry(this.sampler, part, c);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, part === 'hood' && c.hood === 'raised' ? this.paint : this.secondary);
      this.paintParts.set(part, mesh);
      this.body.add(mesh);
    }
  }

  private setBumper(style: Bumper): void {
    if (this.bumper) {
      this.bumper.removeFromParent();
      this.bumper.geometry.dispose();
      this.bumper = null;
    }
    const g = bumperGeometry(this.sampler, style);
    if (!g) return;
    this.bumper = new THREE.Mesh(g, this.secondary);
    this.body.add(this.bumper);
  }

  /**
   * Driver's-eye view: hide the closed body shell and rough cabin, keeping only the bonnet
   * (a subset of the same shell, so paint and livery match). The Cockpit supplies the rest.
   */
  setCockpitView(on: boolean): void {
    if (on && !this.hoodMesh) {
      const src = this.bodyMesh.geometry;
      const pos = src.attributes.position;
      const index = src.index!;
      const paint = src.groups[0];
      const zMin = this.shape.windshieldZ - 0.06;
      const keep: number[] = [];
      for (let i = paint.start; i < paint.start + paint.count; i += 3) {
        const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
        if (pos.getZ(a) > zMin && pos.getZ(b) > zMin && pos.getZ(c) > zMin) keep.push(a, b, c);
      }
      const g = new THREE.BufferGeometry();
      for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.attributes[name]);
      g.setIndex(keep);
      this.hoodMesh = new THREE.Mesh(g, this.paint);
      this.hoodMesh.castShadow = this.bodyMesh.castShadow;
      this.body.add(this.hoodMesh);
      // Dark inside of the shell, so the wheels and road never show underneath the bonnet.
      this.hoodLining = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x030304, side: THREE.BackSide }));
      this.body.add(this.hoodLining);
    }
    if (this.hoodMesh) this.hoodMesh.visible = on;
    if (this.hoodLining) this.hoodLining.visible = on;
    for (const part of this.cabinParts) part.visible = !on;
  }

  /** Visual state updates (called every render frame). */
  /**
   * Free this car's GPU resources (geometry, materials, shadow map). Cached wheel/tyre geometry,
   * shared textures, sprite geometry and the effects' materials are left alone.
   */
  dispose(): void {
    this.root.removeFromParent();
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!(o instanceof THREE.Sprite) && mesh.geometry && !mesh.geometry.userData.shared) geos.add(mesh.geometry);
      const mat = mesh.material;
      if (mat) for (const m of Array.isArray(mat) ? mat : [mat]) if (!m.userData.shared) mats.add(m);
    });
    for (const material of this.glowHeadMats) mats.add(material);
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    this.plateMap?.dispose();
    this.headlightSpot.shadow?.map?.dispose();
  }

  /** Shading only. The showroom clears wear when it reuses a driving model. */
  setIntegrityAppearance(snapshot?: Readonly<DamageSnapshot>): void {
    this.cosmeticWear.value.set(-(snapshot?.lastImpactSide ?? 0), snapshot?.scratchIntensity ?? 0, snapshot?.dentIntensity ?? 0);
  }

  setLights(brake: number, headlightsOn = true, lights?: Readonly<DamageSnapshot['lights']>, time = 0, steady = true): void {
    const flicker = !steady && Math.sin(time * 31) * Math.sin(time * 13.1) < -0.48;
    const left = lampOutput(lights?.headLeft, flicker);
    const right = lampOutput(lights?.headRight, flicker);
    const tail = lampOutput(lights?.tail, flicker);
    const k = (1.15 + brake * 2.4) * Math.max(0.13, tail);
    this.tailMat.color.setRGB(k, k, k);
    this.glowTailMat.opacity = (0.3 + brake * 0.45) * tail;
    const level = headlightsOn ? 1.6 : 0.94;
    for (let lamp = 0; lamp < this.headMats.length; lamp++) {
      const output = lamp === 0 ? left : lamp === 1 ? right : (left + right) / 2;
      const brightness = level * Math.max(0.12, output);
      if (brightness !== this.lampLevels[lamp]) {
        this.lampLevels[lamp] = brightness;
        for (const material of this.headMats[lamp]) material.color.copy(this.headColor).multiplyScalar(brightness);
      }
      this.glowHeadMats[lamp].opacity = headlightsOn ? 0.27 * output : 0;
    }
    this.headlightSpot.visible = headlightsOn && left + right > 0;
    this.headlightSpot.intensity = 75 * (left + right) / 2;
  }

  setUnderglowPulse(t: number): void {
    this.underglowMat.opacity = 0.75 + Math.sin(t * 3) * 0.12;
  }
}

// ---------------------------------------------------------------- merged traffic meshes

interface TrafficGeo {
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  tailPos: THREE.Vector3[];
  headMap: THREE.Texture;
  tailMap: THREE.Texture;
}
const trafficCache = new Map<string, TrafficGeo>();
const trafficShells = new Map<number, { sampler: BodySampler; shell: THREE.BufferGeometry; gh: THREE.BufferGeometry; lay: Layout }>();

/** Non-indexed copy of a grouped geometry with a vertex colour per group. */
function groupsToColors(g: THREE.BufferGeometry, colors: THREE.Color[]): THREE.BufferGeometry {
  const src = g.index ? g : g;
  const index = src.index!;
  const pos = src.attributes.position, nrm = src.attributes.normal;
  const n = index.count;
  const p = new Float32Array(n * 3), nn = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (const grp of src.groups) {
    const col = colors[grp.materialIndex ?? 0];
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      const v = index.getX(i);
      p.set([pos.getX(v), pos.getY(v), pos.getZ(v)], i * 3);
      nn.set([nrm.getX(v), nrm.getY(v), nrm.getZ(v)], i * 3);
      c.set([col.r, col.g, col.b], i * 3);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return out;
}

function vcol(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(ng.attributes)) if (name !== 'position' && name !== 'normal') ng.deleteAttribute(name);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  const n = ng.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return ng;
}

/** Single merged body geometry (vertex coloured) for cheap traffic and rival rendering. */
export function trafficGeometry(shape: BodyShape, bodyIndex: number, color: number): TrafficGeo {
  const key = bodyIndex + ':' + color;
  const c = trafficCache.get(key);
  if (c) return c;
  let base = trafficShells.get(bodyIndex);
  if (!base) {
    const sampler = new BodySampler(shape);
    const shell = bodyShell(sampler, 0.55);
    const gh = greenhouse(sampler, 0.45);
    const mesh = new THREE.Mesh(shell, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
    mesh.updateMatrixWorld(true);
    const lay = layoutDetails(sampler, mesh, null, false);
    base = { sampler, shell, gh, lay };
    trafficShells.set(bodyIndex, base);
  }
  const paint = new THREE.Color(color);
  const dark = new THREE.Color(0x060607);
  const glassC = new THREE.Color(0x070a10);
  const rim = new THREE.Color(0x8a8e96);
  const parts: THREE.BufferGeometry[] = [
    groupsToColors(base.shell, [paint, dark]),
    groupsToColors(base.gh, [glassC, paint, paint, dark]),
  ];
  const s = base.sampler;
  for (const z of [s.zF, s.zR]) {
    for (const sd of [-1, 1]) {
      parts.push(vcol(tireGeometry(shape.wheelRadius, shape.wheelWidth, 14).clone().translate((sd * shape.track) / 2, shape.wheelRadius, z), dark));
      parts.push(vcol(new THREE.CylinderGeometry(shape.wheelRadius * 0.68, shape.wheelRadius * 0.68, 0.02, 12).rotateZ(Math.PI / 2).translate(sd * (shape.track / 2 + shape.wheelWidth / 2 - 0.02), shape.wheelRadius, z), rim));
    }
  }
  const decal = (kind: string) => {
    const list = base!.lay.decals.filter((d) => d.kind === kind).map((d) => (d.geo.index ? d.geo.toNonIndexed() : d.geo));
    return list.length ? mergeGeometries(list)! : new THREE.BufferGeometry();
  };
  const out: TrafficGeo = {
    body: mergeGeometries(parts)!,
    head: decal('head'),
    tail: decal('tail'),
    tailPos: base.lay.tailPos,
    headMap: headlightTexture(shape.headlights),
    tailMap: taillightTexture(shape.taillights),
  };
  out.body.computeBoundingSphere();
  trafficCache.set(key, out);
  return out;
}
