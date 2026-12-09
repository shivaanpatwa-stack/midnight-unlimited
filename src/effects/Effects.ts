/**
 * Gameplay visual effects: tyre smoke, sparks, nitro flames, landing dust,
 * skid marks, rain, speed lines and wet-road light streaks. Everything uses
 * fixed-size pools sized by the graphics preset.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../core/rng';
import type { GraphicsPreset } from '../core/Settings';
import { ParticlePool } from './Particles';
import { glowTexture, streakTexture } from '../world/Textures';
import type { VehicleVisual } from '../vehicles/VehicleBuilder';
import type { VehiclePhysics } from '../physics/VehiclePhysics';

// ---------------------------------------------------------------- skid marks
class SkidMarks {
  readonly mesh: THREE.Mesh;
  private cap: number;
  private cursor = 0;
  private pos: Float32Array;
  private alpha: Float32Array;
  private last = Array.from({ length: 4 }, () => new THREE.Vector3());
  private grounded = [false, false, false, false];
  private lastR: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor(segments: number) {
    this.cap = segments;
    this.pos = new Float32Array(segments * 4 * 3);
    this.alpha = new Float32Array(segments * 4);
    const idx = new Uint32Array(segments * 6);
    for (let i = 0; i < segments; i++) {
      const v = i * 4;
      idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
      vertexShader: /* glsl */ `
        attribute float aAlpha; varying float vA;
        #include <common>
        #include <fog_pars_vertex>
        void main(){ vA = aAlpha; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        #include <common>
        #include <fog_pars_fragment>
        void main(){ gl_FragColor = vec4(0.01,0.01,0.012, vA);
        #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** p: wheel contact point in render space; right: lateral unit vector. */
  add(wheel: number, p: THREE.Vector3, rightX: number, rightZ: number, strength: number): void {
    const last = this.last[wheel];
    if (!this.grounded[wheel]) {
      this.grounded[wheel] = true;
      last.copy(p);
      this.lastR[wheel].set(rightX, 0, rightZ);
      return;
    }
    const dist = last.distanceTo(p);
    if (dist < 0.35) return;
    if (dist > 4) {
      last.copy(p);
      return;
    }
    const w = 0.13;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.cap;
    const lr = this.lastR[wheel];
    const y = 0.025;
    this.pos.set(
      [
        last.x - lr.x * w, last.y + y, last.z - lr.z * w,
        last.x + lr.x * w, last.y + y, last.z + lr.z * w,
        p.x - rightX * w, p.y + y, p.z - rightZ * w,
        p.x + rightX * w, p.y + y, p.z + rightZ * w,
      ],
      i * 12,
    );
    const a = 0.55 * clamp(strength, 0.2, 1);
    this.alpha.set([a, a, a, a], i * 4);
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    last.copy(p);
    lr.set(rightX, 0, rightZ);
  }

  lift(wheel: number): void {
    this.grounded[wheel] = false;
  }

  shiftOrigin(dx: number, dy: number, dz: number): void {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] -= dx;
      this.pos[i + 1] -= dy;
      this.pos[i + 2] -= dz;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    for (const l of this.last) l?.set(l.x - dx, l.y - dy, l.z - dz);
  }

  clear(): void {
    this.alpha.fill(0);
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
    this.grounded.fill(false);
  }
}

// ---------------------------------------------------------------- rain
class Rain {
  readonly lines: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  constructor(count: number) {
    const B = 60, H = 30;
    const off = new Float32Array(count * 2 * 3);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * B, y = Math.random() * H, z = Math.random() * B;
      off.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0;
      end[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(off, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uCenter: { value: new THREE.Vector3() },
        uVel: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aEnd;
        uniform vec3 uCenter; uniform vec3 uVel; uniform float uTime;
        varying float vEnd;
        const float B = 60.0; const float H = 30.0;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uTime * 22.0, H);
          // wrap in world space so drops don't slide with the camera
          p.xz = mod(p.xz - uCenter.xz, B) - B * 0.5 + uCenter.xz;
          p.y += uCenter.y - H * 0.4;
          // streak length / angle from fall speed relative to the moving car
          vec3 rel = vec3(0.0, -22.0, 0.0) - uVel;
          p += normalize(rel) * -aEnd * (0.5 + length(rel) * 0.012);
          vEnd = aEnd;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity; varying float vEnd;
        void main(){ gl_FragColor = vec4(0.55,0.62,0.8, uOpacity * (0.25 + 0.75 * vEnd)); }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 7;
    this.lines.visible = false;
  }
  update(t: number, center: THREE.Vector3, vel: THREE.Vector3, intensity: number): void {
    this.lines.visible = intensity > 0.01;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uCenter.value.copy(center);
    this.mat.uniforms.uVel.value.copy(vel);
    this.mat.uniforms.uOpacity.value = intensity * 0.35;
  }
}

// A camera-centred field. The GPU wraps it in world space without updating a CPU particle array.
class Snow {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(count: number) {
    const data = new Float32Array(Math.ceil(count * 0.48) * 3);
    for (let i = 0; i < data.length; i++) data[i] = (Math.sin((i + 7) * 1627.52) * 1191.34) % 1 * 44;
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uOpacity: { value: 0 } },
      vertexShader: `
        uniform float uTime; uniform vec3 uCenter;
        varying float vFade;
        void main() {
          vec3 p = position + vec3(uTime * 0.8 + sin(uTime * 1.2 + position.z), -uTime * 2.4, 0.0);
          p = mod(p - uCenter, vec3(58.0, 31.0, 58.0)) - vec3(29.0, 10.0, 29.0) + uCenter;
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = clamp(33.0 / max(1.0, -view.z), 1.2, 4.6);
          vFade = smoothstep(1.0, 5.0, -view.z) * (1.0 - smoothstep(24.0, 36.0, -view.z));
        }`,
      fragmentShader: `
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float a = 1.0 - smoothstep(0.08, 0.49, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(0.82, 0.9, 1.0, a * vFade * uOpacity);
        }`,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  update(time: number, center: THREE.Vector3, intensity: number): void {
    this.points.visible = intensity > 0.01;
    if (!this.points.visible) return;
    const uniforms = this.points.material.uniforms;
    uniforms.uTime.value = time;
    uniforms.uCenter.value.copy(center);
    uniforms.uOpacity.value = intensity;
  }
}

// ---------------------------------------------------------------- speed lines
class SpeedLines {
  readonly lines: THREE.LineSegments;
  private pos: Float32Array;
  private data: Float32Array; // angle, radius, z
  private mat: THREE.LineBasicMaterial;
  private n = 64;
  constructor() {
    this.pos = new Float32Array(this.n * 6);
    this.data = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) this.respawn(i, -Math.random() * 40);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    // Depth-tested: lines pass behind the car and the ground instead of being drawn over them.
    this.mat = new THREE.LineBasicMaterial({ color: 0xbcd4ff, transparent: true, opacity: 0, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 20;
  }
  private respawn(i: number, z: number): void {
    // Sides and sky only (-30..210 degrees): never across the road ahead or the car.
    this.data[i * 3] = -Math.PI / 6 + Math.random() * (Math.PI * 4 / 3);
    this.data[i * 3 + 1] = 2.8 + Math.random() * 3.2;
    this.data[i * 3 + 2] = z;
  }
  update(dt: number, speed: number, intensity: number): void {
    this.mat.opacity += (intensity * 0.24 - this.mat.opacity) * damp(5, dt);
    this.lines.visible = this.mat.opacity > 0.01;
    if (!this.lines.visible) return;
    const len = 0.6 + speed * 0.035;
    for (let i = 0; i < this.n; i++) {
      let z = this.data[i * 3 + 2] + speed * 1.4 * dt;
      if (z > -1) {
        this.respawn(i, -30 - Math.random() * 15);
        z = this.data[i * 3 + 2];
      }
      this.data[i * 3 + 2] = z;
      const a = this.data[i * 3], r = this.data[i * 3 + 1];
      const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.7;
      this.pos.set([x, y, z, x, y, z - len], i * 6);
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- nitro flame
let flameTex: THREE.CanvasTexture | null = null;
/** Teardrop flame: hot white core at u=0 (nozzle) fading to a blue tip at u=1. */
function flameTexture(): THREE.CanvasTexture {
  if (flameTex) return flameTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 32);
  for (let x = 0; x < 128; x++) {
    const u = x / 127;
    const halfW = 0.5 * (1 - u) ** 0.7 * (0.6 + 0.4 * Math.sin(Math.min(1, u * 6) * Math.PI / 2));
    for (let y = 0; y < 32; y++) {
      const v = Math.abs(y / 31 - 0.5);
      const a = Math.max(0, 1 - v / Math.max(halfW, 1e-3)) ** 1.5 * (1 - u) ** 0.8;
      const core = Math.max(0, 1 - u * 3) * Math.max(0, 1 - v * 5);
      const i = (y * 128 + x) * 4;
      img.data[i] = 255 * Math.min(1, 0.25 + core);
      img.data[i + 1] = 255 * Math.min(1, 0.45 + core);
      img.data[i + 2] = 255;
      img.data[i + 3] = 255 * Math.min(1, a);
    }
  }
  g.putImageData(img, 0, 0);
  flameTex = new THREE.CanvasTexture(c);
  flameTex.colorSpace = THREE.SRGBColorSpace;
  return flameTex;
}

/** Two crossed planes along -z (exhaust direction), unit length, nozzle at z = 0. */
function flameGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 0.22).rotateY(Math.PI / 2).translate(0, 0, -0.5);
  const b = new THREE.PlaneGeometry(1, 0.22).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, -0.5);
  // PlaneGeometry u runs along +x before rotation -> after rotateY(π/2) along -z. Good: u=0 at nozzle.
  const g = mergeGeometries([a, b])!;
  return g;
}

// ---------------------------------------------------------------- effects facade
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

export class Effects {
  readonly group = new THREE.Group();
  readonly smoke: ParticlePool;
  readonly glow: ParticlePool;
  private skids: SkidMarks;
  private rain: Rain;
  private snow: Snow;
  private speedLines: SpeedLines;
  private flames: THREE.Mesh[] = [];
  private flameCores: THREE.Mesh[] = [];
  private flameTips: THREE.Sprite[] = [];
  private flameMat: THREE.MeshBasicMaterial;
  private flameCoreMat: THREE.MeshBasicMaterial;
  private flameTipMat: THREE.SpriteMaterial;
  private flameGeo = flameGeometry();
  private flameLevel = 0;
  /** Seconds since nitro was last engaged (drives the short ignition surge). */
  private nitroTime = 0;
  private wetStreaks: THREE.Mesh[] = [];
  private wetMatTail: THREE.MeshBasicMaterial;
  private wetMatHead: THREE.MeshBasicMaterial;
  private time = 0;
  private smokeAccum = 0;
  private quality: GraphicsPreset;

  constructor(preset: GraphicsPreset, camera: THREE.Camera) {
    this.quality = preset;
    this.smoke = new ParticlePool(Math.floor(preset.maxParticles * 0.7), false);
    this.glow = new ParticlePool(Math.floor(preset.maxParticles * 0.3), true);
    this.skids = new SkidMarks(preset.maxSkidSegments);
    this.rain = new Rain(preset.rainDrops);
    this.snow = new Snow(preset.rainDrops);
    this.speedLines = new SpeedLines();
    this.group.add(this.smoke.points, this.glow.points, this.skids.mesh, this.rain.lines, this.snow.points);
    camera.add(this.speedLines.lines);
    this.flameMat = new THREE.MeshBasicMaterial({ map: flameTexture(), color: new THREE.Color(0.75, 0.95, 1.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, opacity: 0 });
    // White-hot inner core and a nozzle glow: give the flame depth without making it bigger.
    this.flameCoreMat = new THREE.MeshBasicMaterial({ map: flameTexture(), color: new THREE.Color(1.2, 1.2, 1.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, opacity: 0 });
    this.flameTipMat = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.55, 0.8, 1.9), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    this.wetMatTail = new THREE.MeshBasicMaterial({ map: streakTexture(), color: 0xff2a1a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.wetMatHead = new THREE.MeshBasicMaterial({ map: streakTexture(), color: 0xd8e4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    // These live on whichever car is active; mark them so disposing a car never frees them.
    for (const m of [this.flameMat, this.flameCoreMat, this.flameTipMat, this.wetMatTail, this.wetMatHead]) m.userData.shared = true;
    this.flameGeo.userData.shared = true;
  }

  setViewportHeight(h: number): void {
    this.smoke.setViewportHeight(h);
    this.glow.setViewportHeight(h);
  }

  /** Attach car-bound effects (nitro flames, wet light streaks) to a new car. */
  attachCar(visual: VehicleVisual): void {
    for (const f of this.flames) f.removeFromParent();
    for (const f of this.flameCores) f.removeFromParent();
    for (const f of this.flameTips) f.removeFromParent();
    for (const s of this.wetStreaks) { s.removeFromParent(); s.geometry.dispose(); }
    this.flames = [];
    this.flameCores = [];
    this.flameTips = [];
    this.wetStreaks = [];
    for (const p of visual.exhausts) {
      const fl = new THREE.Mesh(this.flameGeo, this.flameMat);
      fl.position.copy(p).add(_v.set(0, 0, -0.07));
      fl.visible = false;
      fl.renderOrder = 6;
      visual.body.add(fl);
      this.flames.push(fl);
      const core = new THREE.Mesh(this.flameGeo, this.flameCoreMat);
      core.position.copy(fl.position);
      core.visible = false;
      core.renderOrder = 7;
      visual.body.add(core);
      this.flameCores.push(core);
      const tip = new THREE.Sprite(this.flameTipMat);
      tip.position.copy(p).add(_v.set(0, 0, -0.05));
      tip.scale.setScalar(0.45);
      tip.visible = false;
      tip.renderOrder = 7;
      visual.body.add(tip);
      this.flameTips.push(tip);
    }
    // Simulated wet-road reflections: light streaks stretched on the road
    // below each light (what a real reflection of a lamp on wet asphalt looks like from a low angle).
    const L = visual.shape.length;
    const streak = (mat: THREE.Material, x: number, z: number, len: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, len).rotateX(-Math.PI / 2), mat);
      m.position.set(x, 0.03, z);
      m.renderOrder = 4;
      visual.root.add(m);
      this.wetStreaks.push(m);
    };
    for (const s of [-1, 1]) {
      streak(this.wetMatTail, s * visual.shape.width * 0.36, -L / 2 - 1.6, 3.2);
      streak(this.wetMatHead, s * visual.shape.width * 0.33, L / 2 + 2.6, 5);
    }
  }

  /**
   * Per-frame car effects. `vis` must have up-to-date world matrices.
   * Positions given to particle pools are absolute (render + origin).
   */
  updateCar(dt: number, vis: VehicleVisual, ph: VehiclePhysics, origin: THREE.Vector3, wetness: number, calm: boolean): void {
    this.time += dt;
    const speed = ph.speed;
    const fx = Math.sin(ph.yaw), fz = Math.cos(ph.yaw);
    const rx = -fz, rz = fx;
    // ---- nitro flames ----
    // Flames ramp in/out instead of popping, with a length flicker.
    this.flameLevel += ((ph.nitroActive ? 1 : 0) - this.flameLevel) * damp(ph.nitroActive ? 14 : 8, dt);
    this.nitroTime = ph.nitroActive ? this.nitroTime + dt : 0;
    // Ignition surge: ~30% longer for the first moment of a boost, settling in ~0.4 s.
    const surge = 1 + (calm ? 0.06 : 0.25) * Math.exp(-this.nitroTime * 6) * (ph.nitroActive ? 1 : 0);
    const lv = this.flameLevel;
    const on = lv > 0.02;
    const luminosity = lv * (calm ? 0.62 : 0.94);
    this.flameMat.opacity = luminosity;
    this.flameCoreMat.opacity = luminosity * 0.88;
    this.flameTipMat.opacity = luminosity * 0.52;
    for (let i = 0; i < this.flames.length; i++) {
      // Offset the smooth flame pulses so twin pipes retain separate shapes.
      const flick = calm ? 0.9 : 0.98 + 0.1 * Math.sin(this.time * 24 + i * 2.4);
      const w = 1.0 + 0.4 * lv;
      const len = (0.75 + 0.55 * lv) * flick * surge; // ~1.3-1.5 m at full boost
      const f = this.flames[i];
      f.visible = on;
      f.scale.set(w, w, len);
      const c = this.flameCores[i];
      c.visible = on;
      c.scale.set(w * 0.45, w * 0.45, len * 0.5);
      const t = this.flameTips[i];
      t.visible = on;
      t.scale.setScalar((0.41 + (flick - 0.98) * 0.39) * (0.6 + 0.4 * lv));
    }
    if (ph.nitroActive) {
      for (const p of vis.exhausts) {
        _w.copy(p).applyMatrix4(vis.body.matrixWorld);
        // Sparse, dim sparks: additive particles stack up fast, so keep them a subtle trail.
        if (Math.random() < (calm ? 0.16 : 0.52)) {
          this.glow.emit({
            x: _w.x + origin.x, y: _w.y + origin.y, z: _w.z + origin.z,
            vx: ph.vel.x * 0.8 - fx * (8 + Math.random() * 6), vy: Math.random() * 0.4, vz: ph.vel.z * 0.8 - fz * (8 + Math.random() * 6),
            life: 0.1 + Math.random() * 0.1, size0: 0.32, size1: 0.06,
            r: 0.25 + Math.random() * 0.3, g: 0.45, b: 1.5, alpha: 0.55, gravity: 0, drag: 2,
          });
        }
      }
    }

    // ---- tyre smoke + skid marks ----
    const sliding = ph.onGround && (ph.drifting || (ph.handbrake && speed > 6) || Math.abs(ph.slip) > 0.25);
    const burnout = ph.onGround && ph.throttle > 0.88 && speed < 4.2 && ph.vF > 0.5;
    const lockup = ph.onGround && ph.brakeInput > 0.8 && speed > 18 && ph.vF > 0;
    const smokeRate = (sliding ? clamp(Math.abs(ph.slip) * 1.8 + 0.25, 0.25, 1) * clamp(speed / 12, 0.4, 1) : 0) + (burnout ? 0.12 : 0);
    this.smokeAccum += smokeRate * dt * 60 * (this.quality.maxParticles / 2000);
    for (let wi = 0; wi < 4; wi++) {
      const w = vis.wheels[wi];
      const rear = !w.front;
      const marks = ph.onGround && ((sliding && (rear || ph.drifting)) || (lockup && !rear) || (burnout && rear && ph.handbrake));
      if (marks) {
        w.pivot.getWorldPosition(_v);
        _v.y -= vis.shape.wheelRadius;
        this.skids.add(wi, _v, rx, rz, sliding ? Math.abs(ph.slip) * 2 : 0.6);
      } else this.skids.lift(wi);
    }
    while (this.smokeAccum >= 1) {
      this.smokeAccum -= 1;
      const w = vis.wheels[2 + (Math.random() < 0.5 ? 0 : 1)];
      w.pivot.getWorldPosition(_v);
      // Light, slightly cool smoke from the contact patch that billows, rises and lingers.
      const grey = 0.62 + Math.random() * 0.18;
      const out = w.side * (0.8 + Math.random() * 1.2);
      this.smoke.emit({
        x: _v.x + origin.x + (Math.random() - 0.5) * 0.35,
        y: _v.y + origin.y - vis.shape.wheelRadius * 0.6,
        z: _v.z + origin.z + (Math.random() - 0.5) * 0.35,
        vx: ph.vel.x * 0.3 + (Math.random() - 0.5) * 1.6 - rx * out,
        vy: 0.35 + Math.random() * 0.9,
        vz: ph.vel.z * 0.3 + (Math.random() - 0.5) * 1.6 - rz * out,
        life: sliding ? 1.3 + Math.random() * 1.1 : 0.55,
        size0: sliding ? 0.65 : 0.27, size1: sliding ? 3.4 + Math.random() * 1.8 : 0.95,
        r: grey, g: grey, b: grey * 1.06, alpha: (calm ? 0.16 : 0.25) * (1 - wetness * 0.6), gravity: -0.25, drag: 1.3,
      });
    }

    // ---- wet road streaks ----
    const targetWet = clamp(wetness, 0, 1) * (ph.onGround ? 1 : 0);
    this.wetMatTail.opacity += (targetWet * (0.35 + (ph.brakeInput > 0 ? 0.35 : 0)) - this.wetMatTail.opacity) * damp(8, dt);
    this.wetMatHead.opacity += (targetWet * 0.22 - this.wetMatHead.opacity) * damp(8, dt);
    for (const s of this.wetStreaks) s.visible = this.wetMatTail.opacity > 0.01;
  }

  sparks(x: number, y: number, z: number, vx: number, vz: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.glow.emit({
        x, y, z,
        vx: vx * 0.6 + (Math.random() - 0.5) * 9, vy: 1 + Math.random() * 5, vz: vz * 0.6 + (Math.random() - 0.5) * 9,
        life: 0.25 + Math.random() * 0.45, size0: 0.22, size1: 0.05,
        r: 2.6, g: 1.3 + Math.random() * 0.6, b: 0.35, alpha: 1, gravity: 14, drag: 1.2,
      });
    }
  }

  landing(x: number, y: number, z: number, strength: number): void {
    const n = Math.floor(12 + strength * 20);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = 3 + strength * 5;
      this.smoke.emit({
        x: x + Math.cos(a) * 1.2, y: y + 0.2, z: z + Math.sin(a) * 1.8,
        vx: Math.cos(a) * sp, vy: 0.4 + Math.random(), vz: Math.sin(a) * sp,
        life: 0.8 + Math.random() * 0.6, size0: 1, size1: 3.5,
        r: 0.45, g: 0.44, b: 0.46, alpha: 0.28, gravity: 0, drag: 3,
      });
    }
  }

  /** World-level per-frame update. */
  update(dt: number, origin: THREE.Vector3, camera: THREE.Camera, carVel: THREE.Vector3, speed: number, nitro: boolean, rain: number, time: number, reducedMotion: boolean, speedEffects = true, snow = 0): void {
    this.smoke.update(dt, origin);
    this.glow.update(dt, origin);
    this.rain.update(time, camera.position, carVel, rain * (reducedMotion ? 0.72 : 1));
    this.snow.update(time, camera.position, snow);
    const lineIntensity = clamp((speed - 32) / 52, 0, 1) ** 1.6 * 0.66 + (nitro ? 0.25 : 0);
    const show = !reducedMotion && speedEffects && lineIntensity > 0.01;
    this.speedLines.lines.visible = show;
    if (show) this.speedLines.update(dt, speed, Math.min(1, lineIntensity));
  }

  shiftOrigin(dx: number, dy: number, dz: number): void {
    this.skids.shiftOrigin(dx, dy, dz);
  }

  hideCarEffects(): void {
    for (const flame of this.flames) flame.visible = false;
    for (const flame of this.flameCores) flame.visible = false;
    for (const tip of this.flameTips) tip.visible = false;
    this.flameLevel = 0;
    this.nitroTime = 0;
    for (const streak of this.wetStreaks) streak.visible = false;
  }

  dispose(): void {
    for (const f of this.flames) f.removeFromParent();
    for (const f of this.flameCores) f.removeFromParent();
    for (const f of this.flameTips) f.removeFromParent();
    for (const streak of this.wetStreaks) { streak.removeFromParent(); streak.geometry.dispose(); }
    this.flameMat.dispose();
    this.flameCoreMat.dispose();
    this.flameTipMat.dispose();
    this.flameGeo.dispose();
    this.wetMatTail.dispose();
    this.wetMatHead.dispose();
    for (const drawable of [...this.group.children, this.speedLines.lines]) {
      if (drawable instanceof THREE.Mesh || drawable instanceof THREE.Points || drawable instanceof THREE.LineSegments) {
        drawable.geometry.dispose();
        (drawable.material as THREE.Material).dispose();
      }
    }
    this.speedLines.lines.removeFromParent();
    this.group.removeFromParent();
  }

  clear(): void {
    this.hideCarEffects();
    this.smoke.clear();
    this.glow.clear();
    this.skids.clear();
  }
}
