import * as THREE from 'three';
import type { BodySampler } from './BodyGen';
import { box, diffuserGeometry, merge } from './CarParts';
import type { CustomizationConfig } from './Customization';

export type AppearancePart = 'splitter' | 'hood' | 'diffuser' | 'skirts';
export const APPEARANCE_PARTS: AppearancePart[] = ['splitter', 'hood', 'diffuser', 'skirts'];

export function appearanceGeometry(s: BodySampler, part: AppearancePart, look: CustomizationConfig): THREE.BufferGeometry | null {
  if (look[part] === 'stock') return null;
  const b = s.b;
  switch (part) {
    case 'splitter': {
      const w = s.halfWidth(s.L2 - 0.24);
      const y = b.clearance + 0.012;
      const z = s.L2 - 0.09;
      const race = look.splitter === 'fabricated';
      const parts = [box(w * 2.06, 0.025, race ? 0.57 : 0.36, 0, y, z)];
      for (const side of [-1, 1]) {
        parts.push(box(0.035, race ? 0.15 : 0.09, 0.33, side * w, y + 0.05, z));
        if (race) parts.push(box(0.016, 0.12, 0.014, side * w * 0.6, y + 0.05, z + 0.21, -0.2));
      }
      return merge(parts);
    }
    case 'diffuser':
      return diffuserGeometry(s, look.diffuser === 'endurance');
    case 'skirts': {
      const from = s.zR + s.R + 0.13, to = s.zF - s.R - 0.13;
      const z = (to + from) / 2;
      const wide = look.skirts === 'sill';
      return merge([-1, 1].map((side) => box(wide ? 0.24 : 0.13, wide ? 0.105 : 0.035,
        Math.max(0.25, to - from), side * (s.halfWidth(z) - 0.025), b.clearance + 0.028, z)));
    }
    case 'hood': {
      const z = b.windshieldZ + (s.L2 - b.windshieldZ) * 0.46;
      const y = s.top(z) + 0.019;
      const length = Math.min(0.57, (s.L2 - b.windshieldZ) * 0.38);
      const trim = Math.min(s.halfWidth(z) * 0.32, 0.26);
      const slope = Math.atan2(s.top(z - 0.07) - s.top(z + 0.07), 0.14);
      if (look.hood === 'raised') return new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(trim * 1.35, 0.11, length * 0.57).rotateX(slope).translate(0, y, z);
      const vents: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        for (let i = -2; i <= 2; i++) {
          const at = z + i * length / 5;
          vents.push(box(trim * 0.87, 0.018, 0.035, side * trim, s.top(at) + 0.012, at, slope));
        }
      }
      return merge(vents);
    }
  }
}
