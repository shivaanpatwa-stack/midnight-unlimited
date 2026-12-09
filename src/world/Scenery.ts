import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BiomeId } from './Biomes';

interface Prop {
  geometry: THREE.BufferGeometry;
  spacing: number;
  offset: number;
  spread: number;
}

interface SceneProps {
  landmark: Prop;
  roadside: Prop;
}

const box = (w: number, h: number, d: number, x = 0, y = h / 2, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylinder = (top: number, base: number, h: number, x = 0, y = h / 2, z = 0, sides = 7) =>
  new THREE.CylinderGeometry(top, base, h, sides).translate(x, y, z);

function model(...parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  const meshes = parts.map(([source, color]) => {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    const c = new THREE.Color(color);
    const data = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < data.length; i += 3) {
      data[i] = c.r;
      data[i + 1] = c.g;
      data[i + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(data, 3));
    return g;
  });
  const geometry = mergeGeometries(meshes)!;
  for (const mesh of meshes) mesh.dispose();
  return geometry;
}

const prop = (geometry: THREE.BufferGeometry, spacing: number, offset: number, spread: number): Prop =>
  ({ geometry, spacing, offset, spread });

function palm(): THREE.BufferGeometry {
  const fronds: [THREE.BufferGeometry, number][] = [];
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 7;
    const g = new THREE.SphereGeometry(1, 6, 4).scale(0.64, 0.17, 2.15)
      .rotateX(-0.22 - (i % 3) * 0.17).translate(0, 6.9, 1.8).rotateY(angle);
    fronds.push([g, i % 2 ? 0x53764e : 0x385b46]);
  }
  return model([cylinder(0.16, 0.32, 7), 0x75634d], ...fronds);
}

function peak(snow = true): THREE.BufferGeometry {
  return model(
    [cylinder(5, 30, 42, 0, 18, 0, 8), 0x4c535b],
    [cylinder(0.3, 11.5, 12, 0, 40, 0, 8).rotateY(0.06), snow ? 0xe1e8ec : 0x8e8171],
    [cylinder(1, 19, 24, 12, 10, 11, 7), 0x373d4b],
  );
}

function chalet(): THREE.BufferGeometry {
  const roof = cylinder(4.4, 4.4, 11, 0, 0, 0, 3).rotateX(Math.PI / 2).translate(0, 5.3, 0);
  return model([box(7, 4.1, 10), 0x554039], [roof, 0xdce5ed],
    [box(1.05, 2.2, 1.1, 2.4, 6, -2.8), 0x383b42], [box(7.05, 0.8, 5.5, 0, 2.55), 0xc09154]);
}

function evergreen(snow: boolean): THREE.BufferGeometry {
  return model([cylinder(0.12, 0.22, 7), 0x503e37],
    [cylinder(0.55, 2.1, 3.0, 0, 3.1), 0x294632],
    [cylinder(0.4, 1.66, 3.1, 0, 4.65), snow ? 0xd4e2ea : 0x3a5b42],
    [cylinder(0.05, 1.25, 3.4, 0, 6.3), snow ? 0xe4edf5 : 0x4b6651]);
}

function grandstand(): THREE.BufferGeometry {
  const rows: [THREE.BufferGeometry, number][] = [];
  for (let i = 0; i < 7; i++) {
    rows.push([box(1.3, 0.6 + i * 0.64, 35, i * 1.28), i % 2 ? 0x4a505d : 0x752d39]);
  }
  return model(...rows, [box(8, 0.55, 36, 4, 7.4), 0xaab4be],
    [box(0.36, 7.3, 0.36, 7, 3.65, -16), 0x697480], [box(0.36, 7.3, 0.36, 7, 3.65, 16), 0x697480]);
}

let library: Partial<Record<BiomeId, SceneProps>> | undefined;

export function sceneryFor(biome: BiomeId): SceneProps | undefined {
  if (!library) library = {
    highway: {
      landmark: prop(model([cylinder(0.21, 0.68, 28), 0x656d72], [box(10, 0.62, 0.8, 0, 22.8), 0x617079],
        [box(6.6, 1.3, 0.3, 0, 25), 0x9a704a], [box(2.7, 0.21, 0.35, 0, 26.2), 0xc6a271]), 163, 29, 19),
      roadside: prop(model([box(0.27, 2.4, 0.29), 0x59616d], [box(0.28, 0.45, 0.30, 0, 1.76), 0xdea45f]), 20, 1.8, 2.2),
    },
    expressway: {
      landmark: prop(model([box(7, 34, 7), 0x364b5d], [box(4.4, 9, 4.4, 0, 38), 0x475f70],
        [box(7.05, .38, 7.05, 0, 32), 0x80afc7], [cylinder(0.11, 0.36, 12, 0, 47), 0x8098a6]), 99, 35, 13),
      roadside: prop(model([box(.22, 3.4, .22), 0x566b7f], [box(1.32, .065, .16, 0, 3.5), 0x91c6db],
        [box(.85, .54, .12, 0, 2.65), 0x3e627a]), 27, 2.9, 2.4),
    },
    city: {
      landmark: prop(model([box(1, 8, 1, -7), 0x643943], [box(1, 8, 1, 7), 0x643943],
        [box(18, 0.55, 2, 0, 7.15), 0x9a3c40], [box(20, 0.45, 2.1, 0, 8.6), 0x513b43]), 153, 53, 10),
      roadside: prop(model([box(8, 3.1, 6), 0x514657], [box(9, 0.35, 7.5, 0, 3.05), 0xa53448],
        [box(5, 1.5, 6.08, 0, 1.55), 0xcd8b55]), 43, 10, 3),
    },
    coastal: {
      landmark: prop(model([cylinder(0.86, 2.25, 15), 0x9d9d91], [cylinder(1.9, 1.5, 1.6, 0, 15.5), 0xffd18a],
        [cylinder(0.12, 2.04, 1.8, 0, 17.1), 0x673a40]), 167, 65, 10),
      roadside: prop(palm(), 26, 7, 15),
    },
    desert: {
      landmark: prop(model([cylinder(12, 19, 18, 0, 7, 0, 6), 0x956a52],
        [cylinder(10, 13, 6, 0, 18, 0, 6), 0xb78660], [cylinder(6, 8, 17, 15, 5, 8, 6), 0x785543]), 82, 43, 31),
      roadside: prop(model([cylinder(0.24, 0.43, 3.3), 0x656b39], [cylinder(0.18, 0.3, 1.45, 0.65, 1.9), 0x59603b],
        [box(0.85, 0.35, 0.35, 0.35, 1.2), 0x59603b], [cylinder(0.15, 1.3, 0.5), 0xc29469]), 16, 6, 18),
    },
    mountain: {
      landmark: prop(peak(false), 121, 73, 23),
      roadside: prop(model([cylinder(.4, 1.8, 3.8, 0, 1, 0, 5), 0x5b636c],
        [box(.18, 2.8, .18, 1.8), 0x68635c], [box(.19, .39, .19, 1.8, 2.5), 0xd2a569]), 38, 8.4, 13),
    },
    industrial: {
      landmark: prop(model([box(1.1, 24, 1.1), 0xab7144], [box(24, 1.1, 1.4, 6, 23), 0xb17a4d],
        [box(0.14, 15, 0.14, 13, 15), 0x666b76], [box(3, 2.2, 3, 13, 7.5), 0x783d36]), 97, 47, 12),
      roadside: prop(model([box(4.5, 2.65, 12), 0x814139], [box(4.4, 2.55, 11, 0.45, 3.9, -0.3), 0x406367],
        [box(0.075, 0.15, 11.8, 2.27, 1.9), 0xa56657]), 32, 9, 4),
    },
    cyberpunk: {
      landmark: prop(model([cylinder(3, 10, 39, 0, 19, 0, 6), 0x37374d],
        [cylinder(3, 14, 7, 0, 40, 0, 6), 0x737297], [cylinder(11, 11, 0.8, 0, 37.5, 0, 6), 0x6abdc5],
        [cylinder(0.15, 1.3, 19, 0, 49, 0, 6), 0x926aaa]), 87, 68, 16),
      roadside: prop(model([box(1.3, 16.5, 1.25), 0x444f6c], [box(5.8, 6, 0.8, 0, 19), 0x7a57a0],
        [box(5.2, 0.4, 0.82, 0, 18), 0x83ccda], [box(3.1, 0.5, 0.82, 0, 20), 0xcf86b6]), 35, 4, 3),
    },
    forest: {
      landmark: prop(model([cylinder(0.5, 2.2, 1), 0x566161],
        [cylinder(0.4, 1.7, 1.8, 2.1, 0.3, -0.7, 6), 0x48524d]), 27, 9, 12),
      roadside: prop(evergreen(false), 13, 3.8, 13),
    },
    snow: { landmark: prop(peak(), 89, 57, 26), roadside: prop(chalet(), 74, 12, 11) },
    tunnels: {
      landmark: prop(model([box(8, 3.1, 10), 0x667183], [box(8.2, 0.23, 10.2, 0, 3.1), 0xa2bac2]), 85, 22, 4),
      roadside: prop(model([box(0.36, 4.1, 0.58), 0x49505c], [box(0.43, 0.18, 0.65, 0, 2.2), 0x9dcfdb],
        [box(0.55, 0.68, 1.04, 0, 1.05), 0xda854a]), 14, 0.24, 0),
    },
    motorsport: {
      landmark: prop(grandstand(), 53, 12, 3),
      roadside: prop(model([box(8, 3.6, 23), 0x90979a], [box(8.7, 0.4, 24, 0, 3.7), 0x87313e],
        [box(8.1, 2.0, 19, 0, 1.26), 0x344b56], [box(4.4, 1.75, 16, 0, 4.6), 0x525f6b]), 51, 11, 2),
    },
  };
  return library[biome];
}

let snowTrees: THREE.BufferGeometry | undefined;
export function snowyTree(): THREE.BufferGeometry {
  return snowTrees ??= evergreen(true);
}
