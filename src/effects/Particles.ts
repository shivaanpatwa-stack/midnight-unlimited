/**
 * Pooled GPU point particles. Fixed capacity ring buffer: emitting when full
 * overwrites the oldest particle, so memory never grows. Positions are kept in
 * absolute float64 coordinates and written relative to the floating origin
 * when uploaded, so particles survive origin shifts untouched.
 */
import * as THREE from 'three';

const vert = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
varying vec4 vColor;
uniform float uScale;
#include <common>
#include <fog_pars_vertex>
void main() {
  vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
varying vec4 vColor;
uniform float uSoft;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, uSoft, d);
  if (a <= 0.001) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface EmitParams {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size0: number;
  size1: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  gravity: number;
  drag: number;
}

export class ParticlePool {
  readonly points: THREE.Points;
  private cap: number;
  private cursor = 0;
  private px: Float64Array;
  private py: Float64Array;
  private pz: Float64Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private sizes: Float32Array; // size0, size1
  private rgba: Float32Array; // base colour + alpha
  private phys: Float32Array; // gravity, drag
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private material: THREE.ShaderMaterial;
  alive = 0;

  constructor(capacity: number, additive: boolean) {
    this.cap = capacity;
    this.px = new Float64Array(capacity);
    this.py = new Float64Array(capacity);
    this.pz = new Float64Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.sizes = new Float32Array(capacity * 2);
    this.rgba = new Float32Array(capacity * 4);
    this.phys = new Float32Array(capacity * 2);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('aColor', this.colAttr);
    g.setAttribute('aSize', this.sizeAttr);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uScale: { value: 600 },
        uSoft: { value: additive ? 0.0 : 0.15 },
      },
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  /** Point size scale depends on viewport height. */
  setViewportHeight(h: number): void {
    this.material.uniforms.uScale.value = h * 0.9;
  }

  emit(p: EmitParams): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.cap;
    this.px[i] = p.x;
    this.py[i] = p.y;
    this.pz[i] = p.z;
    this.vel[i * 3] = p.vx;
    this.vel[i * 3 + 1] = p.vy;
    this.vel[i * 3 + 2] = p.vz;
    this.life[i] = p.life;
    this.maxLife[i] = p.life;
    this.sizes[i * 2] = p.size0;
    this.sizes[i * 2 + 1] = p.size1;
    this.rgba[i * 4] = p.r;
    this.rgba[i * 4 + 1] = p.g;
    this.rgba[i * 4 + 2] = p.b;
    this.rgba[i * 4 + 3] = p.alpha;
    this.phys[i * 2] = p.gravity;
    this.phys[i * 2 + 1] = p.drag;
  }

  update(dt: number, origin: THREE.Vector3): void {
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      let l = this.life[i];
      if (l <= 0) {
        if (size[i] !== 0) size[i] = 0;
        continue;
      }
      l -= dt;
      this.life[i] = l;
      if (l <= 0) {
        size[i] = 0;
        continue;
      }
      alive++;
      const drag = Math.exp(-this.phys[i * 2 + 1] * dt);
      const v = this.vel;
      v[i * 3] *= drag;
      v[i * 3 + 1] = v[i * 3 + 1] * drag - this.phys[i * 2] * dt;
      v[i * 3 + 2] *= drag;
      this.px[i] += v[i * 3] * dt;
      this.py[i] += v[i * 3 + 1] * dt;
      this.pz[i] += v[i * 3 + 2] * dt;
      const t = 1 - l / this.maxLife[i]; // 0 -> 1 over life
      pos[i * 3] = this.px[i] - origin.x;
      pos[i * 3 + 1] = this.py[i] - origin.y;
      pos[i * 3 + 2] = this.pz[i] - origin.z;
      size[i] = this.sizes[i * 2] + (this.sizes[i * 2 + 1] - this.sizes[i * 2]) * t;
      col[i * 4] = this.rgba[i * 4];
      col[i * 4 + 1] = this.rgba[i * 4 + 1];
      col[i * 4 + 2] = this.rgba[i * 4 + 2];
      // Fade in quickly, fade out smoothly.
      col[i * 4 + 3] = this.rgba[i * 4 + 3] * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.3);
    }
    this.alive = alive;
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
  }
}
