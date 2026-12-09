import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from '../world/Textures';

export const STUDIO_LIGHTING_NAMES = {
  dark: 'Dark luxury studio',
  white: 'White photography studio',
  neon: 'Neon garage',
  sunset: 'Outdoor sunset',
  paddock: 'Motorsport paddock',
} as const;

export type StudioLightingId = keyof typeof STUDIO_LIGHTING_NAMES;

const LIGHTING = {
  dark: { sky: 0x10131b, floor: 0x242731, structure: 0x1b202c, accent: 0xff314e, softbox: 0xc9d9ff, key: 0xfff0e7, rim: 0xc97482, fill: 0.88, direct: 2.95, reflection: 0.95, exposure: 1.02, roughness: 0.43 },
  white: { sky: 0xbcc7d9, floor: 0xb4bed0, structure: 0xc6cfdf, accent: 0x9babbe, softbox: 0xffffff, key: 0xf6fbff, rim: 0xcbdcff, fill: 1.95, direct: 2.8, reflection: 1.25, exposure: 0.94, roughness: 0.61 },
  neon: { sky: 0x120f20, floor: 0x272036, structure: 0x271e36, accent: 0xfe367e, softbox: 0x81d1ff, key: 0xabdfff, rim: 0xf74692, fill: 0.95, direct: 2.65, reflection: 1.12, exposure: 0.96, roughness: 0.35 },
  sunset: { sky: 0x896486, floor: 0x433542, structure: 0x473347, accent: 0xffa46f, softbox: 0xffb47a, key: 0xffb582, rim: 0xb7a5ff, fill: 1.27, direct: 3.35, reflection: 0.85, exposure: 1.02, roughness: 0.74 },
  paddock: { sky: 0x273447, floor: 0x303642, structure: 0x344050, accent: 0xff4b59, softbox: 0xf4f7ff, key: 0xfff4e5, rim: 0xadcaff, fill: 1.12, direct: 3.5, reflection: 1.0, exposure: 1.00, roughness: 0.64 },
} as const;

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function batch(parent: THREE.Group, geometry: THREE.BufferGeometry[], material: THREE.Material): void {
  if (!geometry.length) return;
  const merged = mergeGeometries(geometry);
  if (merged) parent.add(new THREE.Mesh(merged, material));
  for (const part of geometry) part.dispose();
}

function buildSet(id: StudioLightingId): THREE.Group {
  const p = LIGHTING[id];
  const set = new THREE.Group();
  const structure = new THREE.MeshStandardMaterial({ color: p.structure, metalness: 0.22, roughness: 0.66 });
  const accent = new THREE.MeshBasicMaterial({ color: p.accent });
  const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.softbox).multiplyScalar(3.5), side: THREE.DoubleSide });
  const solids: THREE.BufferGeometry[] = [];
  const accents: THREE.BufferGeometry[] = [];
  const lights: THREE.BufferGeometry[] = [];
  if (id === 'dark') {
    // Two large slashes form the stage's visible signature. The car stays unoccluded from every shot.
    for (const side of [-1, 1]) {
      solids.push(box(34, 4.2, 0.23, 0, 2.1, side * 13));
      accents.push(box(34, 0.032, 0.085, 0, 0.25, side * 12.82));
      lights.push(box(12.0, 0.10, 0.07, 0, 3.96, side * 12.72));
      for (const x of [-10, -5, 0, 5, 10]) {
        solids.push(box(0.22, 4.2, 0.38, x, 2.1, side * 12.84));
      }
    }
    for (const x of [-3.35, 3.35]) {
      lights.push(box(0.14, 0.035, 16.4, 0, 0, 0).rotateY(0.54).translate(x, 4.4, 0));
      accents.push(box(0.027, 0.012, 12.4, x * 1.25, -0.009, 0));
    }
  } else if (id === 'white') {
    for (const x of [-4.1, 0, 4.1]) lights.push(box(2.4, 0.04, 7.8, x, 5.3, 0));
    solids.push(box(42, 5, 0.2, 0, 2.5, -17));
    for (const x of [-7.4, 7.4]) lights.push(box(1.8, 2.6, 0.06, x, 2.4, -8));
  } else if (id === 'neon') {
    for (const z of [-12, -8.4, 8.4, 12]) {
      for (const x of [-7.7, 7.7]) {
        solids.push(box(0.34, 4.3, 0.38, x, 2.15, z));
        accents.push(box(0.07, 3.8, 0.07, x, 2.3, z + Math.sign(-z) * 0.25));
      }
      lights.push(box(15.4, 0.04, 0.12, 0, 4.34, z));
    }
    solids.push(box(23, 4.2, 0.22, 0, 2.1, -13.4));
    accents.push(box(23, 0.07, 0.08, 0, 0.58, -13.23));
  } else if (id === 'sunset') {
    for (let i = 0; i < 15; i++) {
      const angle = i * Math.PI * 2 / 15;
      const height = 2.8 + 4.8 * Math.sin(i * 4.2) ** 2;
      solids.push(new THREE.ConeGeometry(7 + 3 * Math.cos(i * 2.1), height, 5)
        .rotateY(angle).translate(Math.sin(angle) * 31, height / 2 - 0.045, Math.cos(angle) * 31));
    }
    const sun = new THREE.Mesh(new THREE.SphereGeometry(2.25, 22, 12), lit);
    sun.position.set(15, 4.2, -26);
    set.add(sun);
  } else {
    for (const z of [-12, -7, 7, 12]) {
      solids.push(box(0.24, 4.5, 0.26, -8, 2.25, z), box(0.24, 4.5, 0.26, 8, 2.25, z));
      solids.push(box(16, 0.22, 0.32, 0, 4.45, z));
      lights.push(box(3.1, 0.07, 0.25, -4, 4.29, z), box(3.1, 0.07, 0.25, 4, 4.29, z));
      for (const side of [-1, 1]) for (let cell = 0; cell < 6; cell++) {
        const strip = box(0.28, 0.012, 0.88, side * (5.95 + cell * 0.43), -0.006, z);
        (cell % 2 ? accents : lights).push(strip);
      }
    }
    solids.push(box(25, 1.15, 0.38, 0, 0.57, -13.7));
    accents.push(box(24.8, 0.07, 0.06, 0, 0.83, -13.46));
  }
  batch(set, solids, structure);
  batch(set, accents, accent);
  batch(set, lights, lit);
  return set;
}

export class StudioLighting {
  private readonly groups = new Map<StudioLightingId, THREE.Group>();
  private readonly floor = new THREE.MeshStandardMaterial({ metalness: 0.37, roughness: 0.45 });
  private readonly hemisphere = new THREE.HemisphereLight(0xc2d1ef, 0x352733, 0.9);
  private readonly key = new THREE.DirectionalLight();
  private readonly rim = new THREE.DirectionalLight();
  private readonly sweep = new THREE.DirectionalLight(0xb3c9ff, 0.54);
  private readonly wash = new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  private readonly scene: THREE.Scene;
  private readonly environment: THREE.Texture;
  private active: THREE.Group | undefined;
  private id: StudioLightingId = 'dark';

  constructor(scene: THREE.Scene, environment: THREE.Texture) {
    this.scene = scene;
    this.environment = environment;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(72, 72).rotateX(-Math.PI / 2), this.floor);
    floor.position.y = -0.035;
    this.floor.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vStage;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStage = position.xz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vStage;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 tile = abs(fract(vStage * 0.47 + 0.5) - 0.5);
          float grout = 1.0 - smoothstep(0.002, 0.012, min(tile.x, tile.y));
          float grain = sin(vStage.x * 44.7) * cos(vStage.y * 53.2);
          float filtered = 1.0 - smoothstep(0.016, 0.05, length(fwidth(vStage)));
          diffuseColor.rgb *= 1.0 - grout * 0.17 + grain * filtered * 0.055;`);
    };
    scene.background = new THREE.Color();
    scene.fog = new THREE.FogExp2(0x10131b);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 6.65).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
    shadow.position.y = 0.007;
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(23, 15).rotateX(-Math.PI / 2), this.wash);
    wash.position.set(1.75, -0.016, -4.5);
    this.rim.position.set(5, 2.6, -6);
    scene.add(floor, shadow, wash, this.hemisphere, this.key, this.rim, this.sweep);
    this.set('dark');
  }

  set(id: StudioLightingId): void {
    if (this.active && this.id === id) return;
    this.active?.removeFromParent();
    this.id = id;
    let group = this.groups.get(id);
    if (!group) {
      group = buildSet(id);
      this.groups.set(id, group);
    }
    this.active = group;
    this.scene.add(group);
    const p = LIGHTING[id];
    (this.scene.background as THREE.Color).setHex(p.sky);
    (this.scene.fog as THREE.FogExp2).color.setHex(p.sky);
    (this.scene.fog as THREE.FogExp2).density = id === 'sunset' ? 0.019 : id === 'white' ? 0.012 : 0.033;
    this.floor.color.setHex(p.floor);
    this.wash.color.setHex(p.accent);
    this.wash.opacity = id === 'neon' ? 0.34 : 0.11;
    this.key.color.setHex(p.key);
    this.key.position.set(id === 'sunset' ? 7 : -4, id === 'sunset' ? 2.4 : 6.6, id === 'sunset' ? -12 : 3.3);
    this.rim.color.setHex(p.rim);
    this.hemisphere.color.setHex(p.softbox);
    this.sweep.color.setHex(p.softbox);
  }

  update(time: number, reveal: number, reflections: boolean): number {
    const p = LIGHTING[this.id];
    this.scene.environment = reflections ? this.environment : null;
    this.scene.environmentIntensity = p.reflection * (0.42 + reveal * 0.58);
    this.scene.environmentRotation.y = Math.sin(time * 0.3) * 0.28;
    this.floor.roughness = reflections ? p.roughness : 0.84;
    this.hemisphere.intensity = p.fill * (0.45 + reveal * 0.55);
    this.key.intensity = p.direct * (0.13 + reveal * 0.87);
    this.rim.intensity = (this.id === 'dark' ? 0.72 : 1.34) + reveal * 0.36;
    this.sweep.position.set(-7 * Math.cos(time * 0.36), 2.25, 6 * Math.sin(time * 0.36));
    this.sweep.intensity = 0.42 + 0.17 * Math.sin(time * 0.6);
    return p.exposure;
  }
}
