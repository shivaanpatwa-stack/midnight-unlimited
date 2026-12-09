import * as THREE from 'three';
import type { VehicleIntegritySnapshot } from '../game/IntegrityPresentation';
import { glowTexture } from '../world/Textures';

const PUFFS = 6;

/** Local-space, cosmetic-only smoke. Created on the first nonzero request. */
export class IntegritySmoke {
  readonly root = new THREE.Group();
  private readonly sprites: THREE.Sprite[] = [];

  constructor() {
    for (let index = 0; index < PUFFS; index++) {
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture(), color: 0x7b8490, transparent: true, opacity: 0, depthWrite: false,
      }));
      puff.renderOrder = 4;
      this.sprites.push(puff);
      this.root.add(puff);
    }
  }

  update(snapshot: Readonly<VehicleIntegritySnapshot>, nose: number, height: number, time: number, reducedMotion: boolean): void {
    const strength = THREE.MathUtils.clamp(snapshot.smokeIntensity, 0, 1);
    this.root.visible = strength > 0.01;
    if (!this.root.visible) return;
    for (let index = 0; index < this.sprites.length; index++) {
      const puff = this.sprites[index];
      const age = reducedMotion ? (index + 0.5) / PUFFS : (time * 0.46 + index / PUFFS) % 1;
      puff.position.set((index % 2 - 0.5) * age * 0.74, height + 0.18 + age * 1.35, nose - age * 0.85);
      puff.scale.setScalar(0.3 + age * (0.55 + strength * 0.6));
      puff.material.opacity = strength * Math.sin(age * Math.PI) * (reducedMotion ? 0.25 : 0.46);
    }
  }
}
