import * as THREE from 'three';
import type { CustomizationConfig } from './Customization';

const PAINT: Record<CustomizationConfig['finish'], {
  metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number; iridescence: number; flakes: number;
}> = {
  gloss: { metalness: 0.12, roughness: 0.27, clearcoat: 0.9, clearcoatRoughness: 0.17, iridescence: 0, flakes: 0 },
  metallic: { metalness: 0.63, roughness: 0.36, clearcoat: 0.86, clearcoatRoughness: 0.15, iridescence: 0, flakes: 1 },
  matte: { metalness: 0.06, roughness: 0.79, clearcoat: 0.1, clearcoatRoughness: 0.67, iridescence: 0, flakes: 0 },
  pearl: { metalness: 0.37, roughness: 0.32, clearcoat: 0.91, clearcoatRoughness: 0.14, iridescence: 0.26, flakes: 0.66 },
};

export function applyPaintFinish(paint: THREE.MeshPhysicalMaterial, finish: CustomizationConfig['finish']): number {
  const properties = PAINT[finish];
  paint.metalness = properties.metalness;
  paint.roughness = properties.roughness;
  paint.clearcoat = properties.clearcoat;
  paint.clearcoatRoughness = properties.clearcoatRoughness;
  paint.iridescence = properties.iridescence;
  return properties.flakes;
}

let brushed: THREE.DataTexture | undefined;
let rubber: THREE.DataTexture | undefined;

export function brushedMetalTexture(): THREE.DataTexture {
  if (brushed) return brushed;
  const size = 96;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot(x - size / 2, y - size / 2);
    const line = 173 + 32 * Math.sin(radius * 2.67) + 29 * Math.cos(radius * 1.7);
    pixels.set([line, line, line, 255], (y * size + x) * 4);
  }
  brushed = finishTexture(pixels, size);
  return brushed;
}

export function rubberTreadTexture(): THREE.DataTexture {
  if (rubber) return rubber;
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const outer = Math.abs(y - size / 2) / size;
    const siping = (x + Math.abs(y - size / 2) * 1.18) % 16 < 2.3;
    const channel = outer > 0.17 && outer < 0.196 || outer < 0.021;
    const tread = !channel && (!siping || outer < 0.085);
    const value = tread ? 172 + (x * 73 + y * 137) % 19 : 69;
    pixels.set([value, value, value, 255], (y * size + x) * 4);
  }
  rubber = finishTexture(pixels, size);
  rubber.wrapS = THREE.RepeatWrapping;
  rubber.repeat.x = 5;
  return rubber;
}

function finishTexture(pixels: Uint8Array, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}
