/**
 * Shared world materials. Created once per renderer and reused by every chunk
 * (keeps shader programs and GPU state changes to a minimum).
 */
import * as THREE from 'three';
import { glowTexture, neonAtlas, roadRoughnessTexture, roadTexture, gantrySignTexture } from './Textures';

export interface WorldMaterials {
  road: THREE.MeshStandardMaterial;
  barrier: THREE.MeshStandardMaterial;
  terrain: THREE.MeshStandardMaterial;
  base: THREE.MeshStandardMaterial;
  tunnel: THREE.MeshStandardMaterial;
  tunnelLights: THREE.MeshBasicMaterial;
  pole: THREE.MeshStandardMaterial;
  lampHead: THREE.MeshBasicMaterial;
  lightPool: THREE.MeshBasicMaterial;
  building: THREE.ShaderMaterial;
  neon: THREE.ShaderMaterial;
  tree: THREE.MeshStandardMaterial;
  pillar: THREE.MeshStandardMaterial;
  tank: THREE.MeshStandardMaterial;
  ramp: THREE.MeshStandardMaterial;
  rampLights: THREE.MeshBasicMaterial;
  /** Roadside reflector posts (sense of speed). */
  marker: THREE.MeshBasicMaterial;
  gantry: THREE.MeshStandardMaterial;
  gantrySign: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  /** Set each frame (seconds). */
  setTime(t: number): void;
  /** 0 dry .. 1 soaked. */
  setWetness(w: number): void;
  setAtmosphere(daylight: number, snow: number): void;
}

const buildingVert = /* glsl */ `
attribute float aSeed;
varying vec3 vLocal;
varying vec3 vN;
varying float vSeed;
#include <common>
#include <fog_pars_vertex>
void main() {
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vLocal = position * sc;
  vN = normal;
  vSeed = aSeed;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const buildingFrag = /* glsl */ `
uniform vec3 uWinA;
uniform vec3 uWinB;
uniform float uTime;
uniform float uDay;
varying vec3 vLocal;
varying vec3 vN;
varying float vSeed;
#include <common>
#include <fog_pars_fragment>
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed * 17.13) * 43758.5453); }
void main() {
  float tone = 0.55 + 0.45 * fract(vSeed * 3.71);
  float archetype = fract(vSeed * 0.51);
  vec3 col = mix(vec3(0.016, 0.022, 0.037), vec3(0.05, 0.044, 0.043), archetype) * tone;
  col *= (0.72 + 0.28 * (0.5 + 0.5 * vN.x));
  if (abs(vN.y) < 0.5) {
    vec2 uv = abs(vN.x) > 0.5 ? vec2(vLocal.z, vLocal.y) : vec2(vLocal.x, vLocal.y);
    vec2 cell = vec2(1.95 + fract(vSeed * 7.3) * 1.6, mix(2.8, 4.1, archetype));
    float corner = abs(vN.x) > 0.5 ? abs(vLocal.z) : abs(vLocal.x);
    col *= 0.86 + smoothstep(0.00, 0.13, fract(corner * 0.61)) * 0.25;
    vec2 id = floor(uv / cell);
    vec2 f = fract(uv / cell);
    float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.26, f.y) * step(f.y, 0.78);
    float litRatio = 0.18 + 0.3 * fract(vSeed * 1.37);
    float lit = step(1.0 - litRatio, h21(id)) * step(1.0, id.y);
    // a few windows slowly switch on/off
    lit *= step(0.04, fract(h21(id + 11.0) + uTime * 0.002));
    vec3 wc = mix(uWinA, uWinB, step(0.72, h21(id + 7.0)));
    col += win * (lit * wc * (0.35 + 0.9 * h21(id + 3.0)) + (1.0 - lit) * vec3(0.012, 0.016, 0.03));
    // floor separation bands
    col += vec3(0.017, 0.021, 0.025) * step(0.92, f.y);
    float crown = smoothstep(0.28, 0.48, vLocal.y / (vLocal.y + 18.0)) * step(0.95, fract(uv.y * 0.12));
    col += mix(vec3(0.03, 0.064, 0.095), vec3(0.12, 0.048, 0.062), archetype) * crown * step(0.52, archetype);
    col += vec3(0.042, 0.034, 0.027) * step(0.87, f.x) * (1.0 - step(0.28, archetype));
    float lobby = (1.0 - smoothstep(4.0, 4.2, vLocal.y)) * smoothstep(0.4, 0.5, vLocal.y);
    col += lobby * step(0.19, f.x) * step(f.x, 0.91) * vec3(0.12,0.094,0.07) * (0.3 + fract(vSeed * 13.7));
    // street spill light at the base
    col += vec3(0.06, 0.045, 0.07) * exp(-vLocal.y * 0.22);
  } else {
    col *= 0.6;
    // roof beacon
  }
  col += uDay * tone * vec3(0.075, 0.092, 0.114);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const neonVert = /* glsl */ `
attribute float aCell;
varying vec2 vUv;
varying float vCell;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vCell = aCell;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const neonFrag = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vCell;
#include <common>
#include <fog_pars_fragment>
void main() {
  float hologram = step(15.5, vCell);
  float c = mod(floor(vCell + 0.5), 16.0);
  vec2 cellOff = vec2(mod(c, 4.0), 3.0 - floor(c / 4.0)) * 0.25;
  vec3 tex = texture2D(uAtlas, cellOff + vUv * 0.25).rgb;
  // occasional flicker per sign
  float fl = step(0.985, fract(sin(c * 91.7 + floor(uTime * 12.0)) * 4375.85));
  float on = 1.0 - fl * step(0.6, fract(c * 0.37));
  vec3 tint = mix(tex, tex * vec3(0.71, 1.05, 1.34) + vec3(0.01, 0.045, 0.09), hologram);
  float scan = mix(1.0, 0.63 + 0.40 * smoothstep(0.20, 0.70, fract(vUv.y * 37.0 - uTime * 1.4)), hologram);
  gl_FragColor = vec4(tint * uIntensity * on * scan, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWorldMaterials(renderer: THREE.WebGLRenderer): WorldMaterials {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const road = new THREE.MeshStandardMaterial({
    map: roadTexture(aniso),
    roughnessMap: roadRoughnessTexture(),
    roughness: 0.55,
    metalness: 0.13,
    envMapIntensity: 1.2,
  });
  // Wet asphalt: puddles (low-frequency noise along the road's continuous UVs) turn
  // mirror-smooth and darker as wetness rises, so lights reflect in patches, not everywhere.
  const roadWet = { value: 0 };
  const roadSnow = { value: 0 };
  road.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = roadWet;
    shader.uniforms.uSnow = roadSnow;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoadUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadUv = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vRoadUv; uniform float uWet; uniform float uSnow;
      float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float rNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(rHash(i), rHash(i + vec2(1, 0)), f.x), mix(rHash(i + vec2(0, 1)), rHash(i + vec2(1, 1)), f.x), f.y);
      }
      float puddleMask() {
        vec2 p = vec2(vRoadUv.x * 3.0, vRoadUv.y * 5.0);
        float n = rNoise(p) * 0.65 + rNoise(p * 2.7 + 7.1) * 0.35;
        // Puddles gather in the wheel ruts and near the edges.
        float ruts = 0.12 * (sin(vRoadUv.x * 6.2832 * 4.0) * 0.5 + 0.5);
        return smoothstep(0.62, 0.8, n + ruts) * uWet;
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float puddle = puddleMask();
        float shoulder = smoothstep(0.42, 0.496, abs(vRoadUv.x - 0.5));
        diffuseColor.rgb *= (1.0 - 0.18 * uWet - 0.28 * puddle) * (1.0 - 0.20 * shoulder);
        float edge = smoothstep(0.32, 0.49, abs(vRoadUv.x - 0.5) + rNoise(vRoadUv * vec2(12.0, 3.0)) * 0.055);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.49, 0.58, 0.7), edge * uSnow * 0.71);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float rubberRuns = pow(0.5 + 0.5 * sin((vRoadUv.x * 8.0 + 0.06) * 6.2832), 8.0);
        roughnessFactor = mix(roughnessFactor, 0.14, min(0.94, puddle + uWet * rubberRuns * 0.20));`);
  };
  const barrier = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const terrain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.15 });
  const base = new THREE.MeshStandardMaterial({ color: 0x0a0b10, roughness: 1, envMapIntensity: 0.1 });
  const tunnel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.4 });
  tunnel.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTunnel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTunnel = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTunnel;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wall = step(vTunnel.x, 0.15) + step(0.85, vTunnel.x);
        float gap = smoothstep(0.905, 0.98, fract(vTunnel.y));
        float tiles = smoothstep(0.91, 0.99, fract(vTunnel.y * 7.0)) * wall;
        float band = wall * step(0.034, min(vTunnel.x, 1.0-vTunnel.x)) * step(min(vTunnel.x, 1.0-vTunnel.x), 0.052);
        diffuseColor.rgb *= 1.0 - gap * 0.27 - tiles * 0.24;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33,0.18,0.058), band * 0.85);`);
  };
  const tunnelLights = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tunnelLights.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFixture;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFixture = uv.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFixture;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (abs(fract(vFixture) - 0.57) > 0.18) discard;');
  };
  const pole = new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.5, metalness: 0.6 });
  const lampHead = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lightPool = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: 0xffe5cc, transparent: true, opacity: 0.40, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const fogUniforms = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const building = new THREE.ShaderMaterial({
    vertexShader: buildingVert,
    fragmentShader: buildingFrag,
    fog: true,
    uniforms: {
      ...fogUniforms,
      uDay: { value: 0 },
      uWinA: { value: new THREE.Color(0.62, 0.38, 0.23) },
      uWinB: { value: new THREE.Color(0.28, 0.41, 0.63) },
      uTime: { value: 0 },
    },
  });
  const neon = new THREE.ShaderMaterial({
    vertexShader: neonVert,
    fragmentShader: neonFrag,
    fog: true,
    side: THREE.DoubleSide,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uAtlas: { value: neonAtlas() },
      uTime: { value: 0 },
      uIntensity: { value: 2.2 },
    },
  });
  const tree = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.1 });
  const pillar = new THREE.MeshStandardMaterial({ color: 0x4a4b52, roughness: 0.9, envMapIntensity: 0.3 });
  const tank = new THREE.MeshStandardMaterial({ color: 0x6a6c70, roughness: 0.5, metalness: 0.5 });
  const ramp = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  const rampLights = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.55, 0.1).multiplyScalar(3) });
  const marker = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.7, 0.38) });
  const gantry = new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.5, metalness: 0.7 });
  const gantrySign = new THREE.MeshStandardMaterial({
    map: gantrySignTexture(), emissiveMap: gantrySignTexture(), emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.6,
  });
  const water = new THREE.MeshStandardMaterial({ color: 0x153748, roughness: 0.31, metalness: 0.66, envMapIntensity: 1.25 });
  const waveTime = { value: 0 };
  water.onBeforeCompile = (shader) => {
    shader.uniforms.uWaveTime = waveTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vOcean;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOcean = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vOcean; uniform float uWaveTime;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 p = vOcean;
        float wave = sin(dot(p, vec2(0.44, 0.28)) + uWaveTime * 1.2);
        normal = normalize(normal + mat3(viewMatrix) * vec3(wave * 0.08, 0.0, sin(dot(p, vec2(-0.24, 0.67)) - uWaveTime * 2.1) * 0.105));`);
  };

  return {
    road, barrier, terrain, base, tunnel, tunnelLights, pole, lampHead, lightPool, building, neon, tree, pillar, tank,
    ramp, rampLights, marker, gantry, gantrySign, water,
    setTime(t: number) {
      waveTime.value = t;
      building.uniforms.uTime.value = t;
      neon.uniforms.uTime.value = t;
    },
    setAtmosphere(daylight: number, snow: number) {
      roadSnow.value = snow;
      building.uniforms.uDay.value = daylight;
      neon.uniforms.uIntensity.value = 2.2 - daylight * 0.66;
      lightPool.opacity = 0.40 - daylight * 0.32;
    },
    setWetness(w: number) {
      // Wet asphalt: lower roughness and stronger environment reflection.
      road.roughness = 0.74 - 0.3 * w;
      road.envMapIntensity = 0.7 + 1.8 * w;
      road.color.setScalar(1 - 0.1 * w);
      roadWet.value = w;
    },
  };
}
