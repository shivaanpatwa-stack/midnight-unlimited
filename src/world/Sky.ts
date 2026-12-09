/**
 * Night sky and far-field scenery: gradient dome, stars, moon, distant skyline
 * and mountain bands, and the water plane. Everything here follows the camera
 * (it is effectively at infinity), so it never needs floating-origin handling.
 */
import * as THREE from 'three';
import { glowTexture, mountainTexture, skylineTexture } from './Textures';
import { SKY_LIGHT, type SessionClock } from './Atmosphere';
import { Rng } from '../core/rng';
import { ROUTE_ART } from './RouteArt';
import type { BiomeId } from './Biomes';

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
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uSunStrength;
uniform float uClouds;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.05, 0.6, h), 0.7));
  // city light pollution glow at the horizon
  col += uGlow * uGlowAmt * exp(-abs(h) * 9.0);
  vec3 dir = normalize(vDir);
  float haze = sin(dir.x * 13.0 + dir.z * 14.0) * cos(h * 24.0 + dir.z * 6.0);
  float strata = sin(h * 48.0 + haze * 2.1) * cos(dir.x * 9.0 + dir.z * 6.6);
  col += uGlow * uGlowAmt * (0.055 + 0.038 * strata) * exp(-abs(h - 0.08) * 12.0);
  col = mix(col, uHorizon * (0.71 + haze * 0.12), uClouds * 0.46);
  float d = dot(dir, uSun);
  col += uSunColor * uSunStrength * (smoothstep(0.99975, 0.99988, d) * 4.0 + pow(max(d, 0.0), 72.0) * 0.32);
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
  private readonly routeSky = new THREE.Color();
  private readonly routeHaze = new THREE.Color();
  private readonly routeBlend = new THREE.Color();
  private scratchColor = new THREE.Color();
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
        uSun: { value: new THREE.Vector3() },
        uSunColor: { value: new THREE.Color() },
        uSunStrength: { value: 0 },
        uClouds: { value: 0 },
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

  setTargets(skyline: number, mountains: number, dominant: BiomeId, secondary: BiomeId, weight: number): void {
    this.skylineTarget = skyline;
    this.mountainTarget = mountains;
    const a = ROUTE_ART[secondary], b = ROUTE_ART[dominant];
    this.routeSky.setHex(a.sky).lerp(this.routeBlend.setHex(b.sky), weight);
    this.routeHaze.setHex(a.haze).lerp(this.routeBlend.setHex(b.haze), weight);
  }

  /** Follow the camera and blend layer visibility. */
  update(camera: THREE.Camera, dt: number, fogColor: THREE.Color, clouds: number, clock: SessionClock): void {
    this.group.position.copy(camera.position);
    const k = 1 - Math.exp(-0.5 * dt);
    this.skylineMat.opacity += (this.skylineTarget - this.skylineMat.opacity) * k;
    this.mountainMat.opacity += (this.mountainTarget - this.mountainMat.opacity) * k;
    this.skyline.visible = this.skylineMat.opacity > 0.02;
    this.mountains.visible = this.mountainMat.opacity > 0.02;
    const u = this.skyMat.uniforms;
    const a = SKY_LIGHT[clock.from], b = SKY_LIGHT[clock.to];
    (u.uTop.value as THREE.Color).set(a.top).lerp(this.scratchColor.set(b.top), clock.blend);
    u.uTop.value.lerp(this.routeSky, (1 - clock.daylight) * 0.36);
    u.uHorizon.value.copy(fogColor).lerp(this.routeSky, (1 - clock.daylight) * 0.22).multiplyScalar(1.48);
    u.uGlow.value.copy(this.routeHaze);
    this.mountainMat.color.copy(this.routeHaze).lerp(this.routeBlend.setRGB(0.86, 0.91, 0.98), 0.73 + clock.daylight * 0.23);
    u.uGlowAmt.value = (0.16 + this.skylineMat.opacity * 0.39) * (1 - clock.daylight);
    u.uClouds.value = clouds;
    const angle = (clock.hour - 6) * Math.PI / 12;
    u.uSun.value.set(Math.cos(angle) * 0.95, Math.max(0.055, Math.sin(angle) * 0.85), 0.52).normalize();
    u.uSunColor.value.set(a.sun).lerp(this.scratchColor.set(b.sun), clock.blend);
    u.uSunStrength.value = clock.daylight * (1 - clouds * 0.86);
    const sm = this.stars.material as THREE.PointsMaterial;
    sm.opacity = 0.9 * (1 - clouds * 0.9) * (1 - Math.min(1, clock.daylight * 3));
    (this.moon.material as THREE.SpriteMaterial).opacity = sm.opacity;
    this.stars.visible = this.moon.visible = sm.opacity > 0.02;
  }
}
