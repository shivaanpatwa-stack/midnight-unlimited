export type PhotoAspect = 'sensor' | 'wide' | 'square';

export interface PhotoFinish {
  exposure: number;
  contrast: number;
  warmth: number;
  vignette: number;
  focus: number;
  aspect: PhotoAspect;
}

export interface PhotoSettings extends PhotoFinish {
  angle: number;
  elevation: number;
  distance: number;
  fov: number;
}

export const DEFAULT_PHOTO: PhotoSettings = {
  angle: 138, elevation: 15, distance: 7, fov: 42, exposure: 0, contrast: 0, warmth: 0, vignette: 0, focus: 0, aspect: 'sensor',
};

export const PHOTO_RANGES = {
  angle: [-180, 180], elevation: [3, 65], distance: [3.6, 22], fov: [25, 75], exposure: [-1.35, 1.35],
  contrast: [-0.24, 0.38], warmth: [-1, 1], vignette: [0, 1], focus: [0, 1],
} as const satisfies Record<Exclude<keyof PhotoSettings, 'aspect'>, readonly [number, number]>;

export const PHOTO_ASPECTS: Record<PhotoAspect, number> = { sensor: 0, wide: 2.39, square: 1 };

export const PhotoFinishShader = {
  uniforms: {
    tDiffuse: { value: null }, uExposure: { value: 1 }, uContrast: { value: 1 }, uWarmth: { value: 0 },
    uVignette: { value: 0 }, uFocus: { value: 0 }, uCrop: { value: { x: 1, y: 1 } },
    uPixel: { value: { x: 1, y: 1 } },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uContrast, uWarmth, uVignette, uFocus;
    uniform vec2 uCrop, uPixel;
    varying vec2 vUv;
    void main() {
      vec2 frame = (vUv - 0.5) / uCrop;
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      if (uFocus > 0.001) {
        vec2 spread = uPixel * uFocus * 7.0 * smoothstep(0.18, 0.52, length(frame * vec2(0.82, 1.0)));
        vec3 neighbors = texture2D(tDiffuse, vUv + spread).rgb + texture2D(tDiffuse, vUv - spread).rgb;
        neighbors += texture2D(tDiffuse, vUv + vec2(spread.x, -spread.y)).rgb;
        neighbors += texture2D(tDiffuse, vUv + vec2(-spread.x, spread.y)).rgb;
        color = color * 0.36 + neighbors * 0.16;
      }
      color *= uExposure * vec3(1.0 + 0.24 * uWarmth, 1.0 + 0.045 * uWarmth, 1.0 - 0.29 * uWarmth);
      color = max(vec3(0.0), (color - 0.17) * uContrast + 0.17);
      color *= 1.0 - smoothstep(0.16, 0.72, length(frame)) * 0.68 * uVignette;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};
