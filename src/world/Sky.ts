/**
 * Night sky and far-field scenery: gradient dome, stars, moon, distant skyline
 * and mountain bands, and the water plane. Everything here follows the camera
 * (it is effectively at infinity), so it never needs floating-origin handling.
 */
import * as THREE from 'three';
import { glowTexture, mountainTexture, skylineTexture } from './Textures';
import { Rng } from '../core/rng';

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const skyFrag = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uGlowAmt;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.05, 0.6, h), 0.7));
  // city light pollution glow at the horizon
  col += uGlow * uGlowAmt * exp(-abs(h) * 9.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly group = new THREE.Group();
  private dome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private skyline: THREE.Mesh;
  private mountains: THREE.Mesh;
  private skylineMat: THREE.MeshBasicMaterial;
  private mountainMat: THREE.MeshBasicMaterial;
  private stars: THREE.Points;
  readonly moon: THREE.Sprite;
  readonly water: THREE.Mesh;
  private skylineTarget = 1;
  private mountainTarget = 0.3;

  constructor(waterMat: THREE.Material) {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x02030a) },
        uHorizon: { value: new THREE.Color(0x1a1238) },
        uGlow: { value: new THREE.Color(0x4c3b62) },
        uGlowAmt: { value: 0.5 },
      },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), this.skyMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    // Stars
    const rng = new Rng(2024);
    const n = 1800;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = rng.next() * Math.PI * 2;
      const v = 0.08 + Math.pow(rng.next(), 0.8) * 0.92;
      const r = 1400;
      pos[i * 3] = Math.cos(u) * Math.sqrt(1 - v * v) * r;
      pos[i * 3 + 1] = v * r;
      pos[i * 3 + 2] = Math.sin(u) * Math.sqrt(1 - v * v) * r;
      const b = 0.4 + rng.next() * 0.6;
      col.set([b * (0.8 + rng.next() * 0.2), b * 0.9, b], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    this.group.add(this.stars);

    // Moon with halo
    this.moon = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.85, 0.9, 1.0).multiplyScalar(1.6), fog: false, depthWrite: false, transparent: true }),
    );
    this.moon.scale.setScalar(110);
    this.moon.position.set(-500, 700, 900);
    this.moon.renderOrder = -8;
    this.group.add(this.moon);

    // Distant bands (open cylinders).
    const band = (r: number, h: number, y: number) => {
      const g = new THREE.CylinderGeometry(r, r, h, 64, 1, true);
      g.translate(0, y + h / 2, 0);
      return g;
    };
    this.mountainMat = new THREE.MeshBasicMaterial({ map: mountainTexture(), transparent: true, side: THREE.BackSide, fog: false, depthWrite: false });
    this.mountainMat.map!.repeat.set(2, 1);
    this.mountains = new THREE.Mesh(band(1300, 340, -60), this.mountainMat);
    this.mountains.renderOrder = -7;
    this.mountains.frustumCulled = false;
    this.group.add(this.mountains);
    this.skylineMat = new THREE.MeshBasicMaterial({ map: skylineTexture(), transparent: true, side: THREE.BackSide, fog: false, depthWrite: false });
    this.skylineMat.map!.repeat.set(3, 1);
    this.skyline = new THREE.Mesh(band(1200, 200, -30), this.skylineMat);
    this.skyline.renderOrder = -6;
    this.skyline.frustumCulled = false;
    this.group.add(this.skyline);

    // Water plane (positioned in render space each frame).
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), waterMat);
    this.water.visible = false;
    this.water.receiveShadow = false;
  }

  setTargets(skyline: number, mountains: number): void {
    this.skylineTarget = skyline;
    this.mountainTarget = mountains;
  }

  /** Follow the camera and blend layer visibility. */
  update(camera: THREE.Camera, dt: number, fogColor: THREE.Color, rain: number): void {
    this.group.position.copy(camera.position);
    const k = 1 - Math.exp(-0.5 * dt);
    this.skylineMat.opacity += (this.skylineTarget - this.skylineMat.opacity) * k;
    this.mountainMat.opacity += (this.mountainTarget - this.mountainMat.opacity) * k;
    this.skyline.visible = this.skylineMat.opacity > 0.02;
    this.mountains.visible = this.mountainMat.opacity > 0.02;
    (this.skyMat.uniforms.uHorizon.value as THREE.Color).copy(fogColor).multiplyScalar(1.6);
    this.skyMat.uniforms.uGlowAmt.value = 0.16 + this.skylineMat.opacity * 0.39;
    const sm = this.stars.material as THREE.PointsMaterial;
    sm.opacity = 0.9 * (1 - rain * 0.85);
    (this.moon.material as THREE.SpriteMaterial).opacity = 1 - rain * 0.8;
  }
}
