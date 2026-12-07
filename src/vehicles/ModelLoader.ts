/**
 * Optional GLB/GLTF car bodies. If a VehicleDef has `model`, the file is loaded
 * from the site (bundled under public/), scaled and attached to the car's
 * sprung body; the procedural bodywork is then hidden. Lights, wheels,
 * exhausts and customisation hooks of the procedural rig stay active, so a
 * GLB should contain the BODY ONLY (no wheels). Any load failure silently
 * keeps the procedural car (reliable fallback).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VehicleDef } from './VehicleDefs';
import type { VehicleVisual } from './VehicleBuilder';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Object3D | null>>();

function load(url: string): Promise<THREE.Object3D | null> {
  let p = cache.get(url);
  if (!p) {
    const full = import.meta.env.BASE_URL + url.replace(/^\//, '');
    p = loader
      .loadAsync(full)
      .then((g) => g.scene as THREE.Object3D)
      .catch((e) => {
        console.warn(`[ModelLoader] ${url} failed, using procedural body`, e);
        return null;
      });
    cache.set(url, p);
  }
  return p;
}

/** Resolves true when a model was attached. */
export async function attachModelIfAvailable(def: VehicleDef, visual: VehicleVisual): Promise<boolean> {
  if (!def.model) return false;
  const src = await load(def.model.url);
  if (!src) return false;
  const obj = src.clone(true);
  obj.scale.setScalar(def.model.scale);
  obj.rotation.y = def.model.rotationY;
  obj.position.y = def.model.yOffset;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = false;
    }
  });
  // Hide procedural bodywork (lit materials); keep emissive lights / sprites.
  for (const child of visual.body.children) {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && !(mesh.material instanceof THREE.MeshBasicMaterial)) mesh.visible = false;
  }
  visual.body.add(obj);
  return true;
}
