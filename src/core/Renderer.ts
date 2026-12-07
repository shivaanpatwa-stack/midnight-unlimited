/**
 * WebGL renderer, post-processing (controlled bloom) and adaptive resolution.
 * Also owns the night environment map used for wet-road and paint reflections.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GRAPHICS_PRESETS, type GraphicsPreset, type QualityLevel } from './Settings';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  preset: GraphicsPreset;
  quality: QualityLevel;
  adaptive = true;
  pixelRatio = 1;
  private frameTimes: number[] = [];
  private adaptTimer = 0;
  envMap: THREE.Texture | null = null;

  constructor(container: HTMLElement, quality: QualityLevel) {
    this.quality = quality;
    this.preset = GRAPHICS_PRESETS[quality];
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'game-canvas';
    container.appendChild(this.canvas);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.composer.addPass(this.renderPass);
    // High threshold: only genuinely bright emitters (lamps, neon, tail lights) bloom.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyPreset();
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    this.preset = GRAPHICS_PRESETS[q];
    this.applyPreset();
  }

  private applyPreset(): void {
    const p = this.preset;
    this.renderer.shadowMap.enabled = p.shadows;
    this.pixelRatio = Math.min(window.devicePixelRatio, p.maxPixelRatio);
    this.resize();
  }

  /** Builds a PMREM environment that looks like a night city: dark, with warm and neon light strips. */
  buildEnvironment(): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x05060c);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(60, 30, 60),
      new THREE.MeshBasicMaterial({ color: 0x080a14, side: THREE.BackSide }),
    );
    env.add(box);
    const strip = (color: THREE.Color, w: number, h: number, x: number, y: number, z: number, ry: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      env.add(m);
    };
    // Overhead sodium lamps (warm) and a cool moon fill.
    for (let i = -2; i <= 2; i++) strip(new THREE.Color(4, 2.4, 1.1), 2, 6, i * 9, 14, 0, 0);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.07, 0.16) }));
    top.rotation.x = Math.PI / 2;
    top.position.y = 14.9;
    env.add(top);
    // Neon accents on the walls.
    strip(new THREE.Color(3, 0.3, 2.4), 14, 1.2, -29, 6, 8, Math.PI / 2);
    strip(new THREE.Color(0.3, 2.6, 3), 10, 1, 29, 4, -6, -Math.PI / 2);
    strip(new THREE.Color(2.2, 1.6, 3.2), 18, 2, 0, 5, 29, Math.PI);
    strip(new THREE.Color(1.4, 1.2, 1.0), 30, 3, 0, 3, -29, 0);
    this.envMap = pmrem.fromScene(env, 0.035).texture;
    pmrem.dispose();
    return this.envMap;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    // Bloom at reduced resolution is plenty and much cheaper.
    this.bloom.resolution.set(w * 0.5, h * 0.5);
  }

  /** Feed frame times; nudges resolution to hold ~60 fps. */
  adapt(dtReal: number): void {
    if (!this.adaptive) return;
    this.frameTimes.push(dtReal);
    this.adaptTimer += dtReal;
    if (this.adaptTimer < 1.5) return;
    this.adaptTimer = 0;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes.length = 0;
    // Use a high percentile so occasional hitches don't trigger changes.
    const p75 = sorted[Math.floor(sorted.length * 0.75)] ?? 0.016;
    const max = Math.min(window.devicePixelRatio, this.preset.maxPixelRatio);
    let next = this.pixelRatio;
    if (p75 > 1 / 52) next = Math.max(this.preset.minPixelRatio, this.pixelRatio - 0.1);
    else if (p75 < 1 / 70) next = Math.min(max, this.pixelRatio + 0.05);
    if (Math.abs(next - this.pixelRatio) > 0.001) {
      this.pixelRatio = next;
      this.resize();
    }
  }

  setBloomStrength(s: number): void {
    this.bloom.strength = s;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.preset.bloom) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  get info() {
    return this.renderer.info;
  }
}
