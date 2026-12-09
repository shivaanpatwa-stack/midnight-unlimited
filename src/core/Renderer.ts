/**
 * WebGL renderer, post-processing (controlled bloom) and adaptive resolution.
 * Also owns the night environment map used for wet-road and paint reflections.
 */
import * as THREE from 'three';
import { PHOTO_ASPECTS, PhotoFinishShader, type PhotoFinish } from './PhotoFinish';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Subtle radial motion blur for speed. The centre of the screen (the road ahead) is
 * left sharp; only the periphery streaks, so the road stays readable.
 */
const RadialBlurShader = {
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.56) } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uStrength; uniform vec2 uCenter; varying vec2 vUv;
    void main() {
      vec2 dir = vUv - uCenter;
      float m = smoothstep(0.16, 0.72, length(dir * vec2(1.6, 1.0)));
      vec4 acc = texture2D(tDiffuse, vUv);
      float k = uStrength * m;
      for (int i = 1; i < 7; i++) acc += texture2D(tDiffuse, vUv - dir * (k * float(i) / 6.0));
      gl_FragColor = acc / 7.0;
    }`,
};
import { GRAPHICS_PRESETS, type GraphicsPreset, type QualityLevel, type UserSettings } from './Settings';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private blur: ShaderPass;
  private photoFinish: ShaderPass;
  private blurStrength = 0;
  preset: GraphicsPreset;
  quality: QualityLevel;
  adaptive = true;
  pixelRatio = 1;
  private frameTimes: number[] = [];
  private adaptTimer = 0;
  envMap: THREE.Texture | null = null;
  private bloomEnabled = true;
  private resolutionScale = 1;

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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.composer.addPass(this.renderPass);
    // High threshold: only genuinely bright emitters (lamps, neon, tail lights) bloom.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.92);
    this.composer.addPass(this.bloom);
    this.blur = new ShaderPass(RadialBlurShader);
    this.blur.enabled = false;
    this.composer.addPass(this.blur);
    this.photoFinish = new ShaderPass(PhotoFinishShader);
    this.photoFinish.enabled = false;
    this.composer.addPass(this.photoFinish);
    this.composer.addPass(new OutputPass());
    this.renderer.info.autoReset = false;
    this.applyPreset();
  }

  configure(settings: UserSettings): void {
    const resize = this.quality !== settings.quality || this.resolutionScale !== settings.resolutionScale || this.adaptive !== settings.adaptiveResolution;
    this.quality = settings.quality;
    this.preset = GRAPHICS_PRESETS[this.quality];
    this.resolutionScale = settings.resolutionScale;
    this.adaptive = settings.adaptiveResolution;
    this.renderer.shadowMap.enabled = settings.shadows;
    const samples = this.preset.antialias ? Math.min(2, this.renderer.capabilities.maxSamples) : 0;
    if (this.composer.renderTarget1.samples !== samples) {
      this.composer.renderTarget1.samples = this.composer.renderTarget2.samples = samples;
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
    }
    this.bloomEnabled = settings.bloom;
    if (resize) this.applyPreset();
  }

  private get maxRatio(): number {
    return Math.min(window.devicePixelRatio, this.preset.maxPixelRatio) * this.resolutionScale;
  }

  private applyPreset(): void {
    this.pixelRatio = this.maxRatio;
    this.resize();
  }

  buildStudioEnvironment(): THREE.Texture {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x191b24);
    const panel = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, color: THREE.Color) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      scene.add(mesh);
    };
    for (const z of [-6, -2, 2, 6]) panel(13, 1.06, 0, 5, z, Math.PI / 2, 0, new THREE.Color(2.35, 2.45, 2.7));
    panel(12, 2.5, -8, 3.2, 0, 0, Math.PI / 2, new THREE.Color(0.98, 1.12, 1.46));
    panel(10, 1.5, 8, 2, 0, 0, Math.PI / 2, new THREE.Color(2.1, 1.22, 1.36));
    return this.bakeEnvironment(scene);
  }

  private bakeEnvironment(scene: THREE.Scene): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const target = pmrem.fromScene(scene, 0.04);
    pmrem.dispose();
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    return target.texture;
  }

  /** Builds a PMREM environment that looks like a night city: dark, with warm and neon light strips. */
  buildEnvironment(): THREE.Texture {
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
    this.envMap = this.bakeEnvironment(env);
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

  }

  /** Feed frame times; nudges resolution to hold ~60 fps. */
  adapt(dtReal: number): void {
    if (!this.adaptive || dtReal <= 0) return;
    this.frameTimes.push(dtReal);
    this.adaptTimer += dtReal;
    if (this.adaptTimer < 1.5) return;
    this.adaptTimer = 0;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes.length = 0;
    // Use a high percentile so occasional hitches don't trigger changes.
    const p75 = sorted[Math.floor(sorted.length * 0.75)] ?? 0.016;
    const max = this.maxRatio;
    let next = this.pixelRatio;
    if (p75 > 1 / 52) next = Math.max(Math.min(max, this.preset.minPixelRatio * this.resolutionScale), this.pixelRatio - 0.1);
    else if (p75 < 1 / 59) next = Math.min(max, this.pixelRatio + 0.05);
    if (Math.abs(next - this.pixelRatio) > 0.001) {
      this.pixelRatio = next;
      this.resize();
    }
  }

  setBloomStrength(s: number): void {
    this.bloom.strength = s;
  }

  /** Radial motion blur amount (0 = off, ~0.05 = strong). Disabled on the Low preset. */
  setMotionBlur(s: number): void {
    this.blurStrength = this.quality === 'low' ? 0 : s;
    this.blur.enabled = this.blurStrength > 0.002;
    this.blur.uniforms.uStrength.value = this.blurStrength;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, photo?: PhotoFinish): void {
    this.photoFinish.enabled = !!photo;
    if (photo) {
      const uniforms = this.photoFinish.uniforms;
      const ratio = PHOTO_ASPECTS[photo.aspect];
      const canvasRatio = this.canvas.width / this.canvas.height;
      uniforms.uExposure.value = 2 ** photo.exposure;
      uniforms.uContrast.value = 1 + photo.contrast;
      uniforms.uWarmth.value = photo.warmth;
      uniforms.uVignette.value = photo.vignette;
      uniforms.uFocus.value = photo.focus;
      uniforms.uCrop.value.x = ratio > 0 ? Math.min(1, ratio / canvasRatio) : 1;
      uniforms.uCrop.value.y = ratio > 0 ? Math.min(1, canvasRatio / ratio) : 1;
      uniforms.uPixel.value.x = 1 / this.canvas.width;
      uniforms.uPixel.value.y = 1 / this.canvas.height;
    }
    this.renderer.info.reset();
    this.bloom.enabled = this.bloomEnabled;
    if (this.bloomEnabled || this.blur.enabled || this.photoFinish.enabled) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  capture(ratio = 0): Promise<Blob> {
    let source = this.canvas;
    if (ratio > 0) {
      const { width, height } = source;
      const output = document.createElement('canvas');
      output.width = Math.min(width, Math.round(height * ratio));
      output.height = Math.min(height, Math.round(width / ratio));
      const ctx = output.getContext('2d');
      if (!ctx) return Promise.reject(new Error('The browser could not crop this frame.'));
      ctx.drawImage(source, Math.floor((width - output.width) / 2), Math.floor((height - output.height) / 2),
        output.width, output.height, 0, 0, output.width, output.height);
      source = output;
    }
    return new Promise((resolve, reject) => source.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The browser could not capture this frame.'));
    }, 'image/png'));
  }

  get info() {
    return this.renderer.info;
  }
}
