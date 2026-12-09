/**
 * v1.3: light grey smoke from the bonnet of a heavily damaged car. Presentation only (render
 * time), uses the existing pooled smoke particles, so it allocates nothing and stays bounded.
 * Intensity comes from DamageSnapshot.smokeIntensity (0 = none, heavy ≈ 0.1–0.4, critical → 1).
 */
import type { Effects } from './Effects';
import type { EmitParams } from './Particles';

export class DamageSmoke {
  private accum = 0;
  private readonly puff: EmitParams = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size0: 0.5, size1: 2.4,
    r: 0, g: 0, b: 0, alpha: 0, gravity: -0.6, drag: 1.6,
  };

  /** Absolute car position / yaw, car half length (m), intensity 0..1, car velocity (m/s). */
  update(effects: Effects, x: number, y: number, z: number, yaw: number, halfLength: number, intensity: number, dt: number, vx: number, vz: number, calm: boolean): void {
    if (intensity <= 0 || dt <= 0) { this.accum = 0; return; }
    // Heavy damage only puffs now and then; critical damage smokes steadily.
    this.accum += dt * (intensity < 0.45 ? 4 * intensity : 4 + 14 * intensity) * (calm ? 0.5 : 1);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hx = x + fx * halfLength * 0.62, hz = z + fz * halfLength * 0.62;
    while (this.accum >= 1) {
      this.accum -= 1;
      const shade = 0.32 + Math.random() * 0.12;
      const puff = this.puff;
      puff.x = hx + (Math.random() - 0.5) * 0.6;
      puff.y = y + 0.95;
      puff.z = hz + (Math.random() - 0.5) * 0.6;
      puff.vx = vx * 0.55 + (Math.random() - 0.5) * 1.2;
      puff.vy = 1.1 + Math.random() * 1.2;
      puff.vz = vz * 0.55 + (Math.random() - 0.5) * 1.2;
      puff.life = 0.9 + Math.random() * 0.8;
      puff.size1 = 2.4 + intensity * 1.6;
      puff.r = puff.g = shade;
      puff.b = shade * 1.04;
      puff.alpha = 0.16 + intensity * 0.16;
      effects.smoke.emit(puff);
    }
  }

  reset(): void {
    this.accum = 0;
  }
}
