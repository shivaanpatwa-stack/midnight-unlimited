/**
 * Procedurally drawn canvas textures, created once and shared. Keeps the
 * build free of binary assets while still giving surfaces detail.
 */
import * as THREE from 'three';
import { Rng } from '../core/rng';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}

/**
 * Road texture: u spans the full asphalt width, v repeats every 24 m.
 * Lane dashes, edge lines and asphalt grain are baked in. Alpha channel unused.
 */
export function roadTexture(maxAniso: number): THREE.Texture {
  return cached('road', () => {
    const W = 512, H = 1024;
    const [c, g] = canvas(W, H);
    g.fillStyle = '#2b2c33';
    g.fillRect(0, 0, W, H);
    const rng = new Rng(42);
    // Grain
    for (let i = 0; i < 26000; i++) {
      const v = 31 + rng.next() * 30;
      g.fillStyle = `rgb(${v},${v},${v + 4})`;
      g.fillRect(rng.next() * W, rng.next() * H, 1.5, 1.5);
    }
    // Darker wheel tracks (worn, polished lanes look more reflective once wet).
    const laneW = W / (4 + (2 * 1.4) / 3.6);
    const shoulder = (W - laneW * 4) / 2;
    for (let l = 0; l < 4; l++) {
      for (const off of [0.28, 0.72]) {
        const x = shoulder + laneW * (l + off);
        const grad = g.createLinearGradient(x - 14, 0, x + 14, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.5, 'rgba(0,0,0,0.28)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x - 14, 0, 28, H);
      }
    }
    // Cracks / patches
    g.strokeStyle = 'rgba(8,8,10,0.6)';
    for (let i = 0; i < 20; i++) {
      g.lineWidth = 1 + rng.next() * 1.5;
      g.beginPath();
      let x = rng.next() * W, y = rng.next() * H;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rng.next() - 0.5) * 30;
        y += rng.next() * 25;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // Edge lines (solid white) and lane dashes (6 m on / 6 m off => 256 px each)
    g.fillStyle = '#e5e1d4';
    g.fillRect(shoulder - 10, 0, 7, H);
    g.fillRect(W - shoulder + 3, 0, 7, H);
    g.fillStyle = '#bf8c50';
    g.fillRect(shoulder - 22, 0, 2, H);
    g.fillRect(W - shoulder + 20, 0, 2, H);
    g.fillStyle = '#e5e1d4';
    for (let l = 1; l < 4; l++) {
      const x = shoulder + laneW * l - 3;
      for (let y = 0; y < H; y += 512) g.fillRect(x, y + 40, 6, 256);
    }
    // Shoulder rumble hint
    g.fillStyle = 'rgba(200,190,170,0.18)';
    for (let y = 0; y < H; y += 24) {
      g.fillRect(shoulder - 28, y, 12, 8);
      g.fillRect(W - shoulder + 16, y, 12, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Roughness variation for wet asphalt: puddles are near-mirror. */
export function roadRoughnessTexture(): THREE.Texture {
  return cached('roadRough', () => {
    const W = 256, H = 512;
    const [c, g] = canvas(W, H);
    g.fillStyle = 'rgb(150,150,150)';
    g.fillRect(0, 0, W, H);
    const rng = new Rng(7);
    for (let i = 0; i < 40; i++) {
      const x = rng.next() * W, y = rng.next() * H, r = 8 + rng.next() * 34;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(30,30,30,0.95)');
      grad.addColorStop(1, 'rgba(30,30,30,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y, r, r * 1.8, 0, 0, Math.PI * 2);
      g.fill();
    }
    // Wheel tracks are smoother.
    const laneW = W / (4 + (2 * 1.4) / 3.6);
    const shoulder = (W - laneW * 4) / 2;
    g.fillStyle = 'rgba(60,60,60,0.5)';
    for (let l = 0; l < 4; l++) for (const off of [0.28, 0.72]) g.fillRect(shoulder + laneW * (l + off) - 6, 0, 12, H);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** Soft radial glow used for light pools, headlight splashes and flares. */
export function glowTexture(): THREE.Texture {
  return cached('glow', () => {
    const [c, g] = canvas(128, 128);
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  });
}

/** Elongated streak used for wet-road light reflections. */
export function streakTexture(): THREE.Texture {
  return cached('streak', () => {
    const [c, g] = canvas(64, 256);
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.15, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 256);
    const img = g.getImageData(0, 0, 64, 256);
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 64; x++) {
        const k = Math.max(0, 1 - Math.abs(x - 32) / 32);
        img.data[(y * 64 + x) * 4 + 3] *= k * k;
      }
    g.putImageData(img, 0, 0);
    return new THREE.CanvasTexture(c);
  });
}

const NEON_WORDS = ['夜', 'NIGHT', '走', 'RAMEN', '24H', 'TUNE', '湾岸', 'BAR', 'HOTEL', '首都', 'DRIFT', 'MOTO'];
const NEON_COLORS = ['#ff2bd6', '#26f0ff', '#ff4060', '#7a5cff', '#ffd23a', '#30ff9c', '#ff7a1a', '#3aa0ff'];

/** 4x4 atlas of neon signs (emissive). */
export function neonAtlas(): THREE.Texture {
  return cached('neon', () => {
    const S = 256;
    const [c, g] = canvas(S * 4, S * 4);
    g.fillStyle = '#000';
    g.fillRect(0, 0, S * 4, S * 4);
    const rng = new Rng(99);
    for (let i = 0; i < 16; i++) {
      const x = (i % 4) * S, y = Math.floor(i / 4) * S;
      const col = NEON_COLORS[i % NEON_COLORS.length];
      const word = NEON_WORDS[i % NEON_WORDS.length];
      g.save();
      g.translate(x + S / 2, y + S / 2);
      g.fillStyle = 'rgba(10,8,18,1)';
      g.fillRect(-S / 2 + 6, -S / 2 + 6, S - 12, S - 12);
      g.strokeStyle = col;
      g.shadowColor = col;
      g.shadowBlur = 18;
      g.lineWidth = 6;
      if (rng.chance(0.6)) g.strokeRect(-S / 2 + 18, -S / 2 + 18, S - 36, S - 36);
      g.fillStyle = col;
      const big = word.length <= 2;
      g.font = `bold ${big ? 130 : word.length > 4 ? 52 : 72}px "Hiragino Sans", "Yu Gothic", Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(word, 0, 4);
      g.fillStyle = '#fff';
      g.globalAlpha = 0.55;
      g.shadowBlur = 0;
      g.fillText(word, 0, 4);
      g.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Green expressway direction sign board. */
export function gantrySignTexture(): THREE.Texture {
  return cached('gantry', () => {
    const [c, g] = canvas(1024, 256);
    g.fillStyle = '#0d5a34';
    g.fillRect(0, 0, 1024, 256);
    g.strokeStyle = '#e8f0e8';
    g.lineWidth = 8;
    g.strokeRect(10, 10, 1004, 236);
    g.fillStyle = '#eef3ee';
    g.font = 'bold 64px Arial, sans-serif';
    g.fillText('MIDNIGHT LOOP', 40, 100);
    g.font = 'bold 48px "Hiragino Sans", Arial, sans-serif';
    g.fillText('湾岸線  ↑  WANGAN', 40, 190);
    g.font = 'bold 90px Arial';
    g.fillText('→', 860, 160);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Distant skyline silhouette strip with lit windows (RGBA). */
export function skylineTexture(): THREE.Texture {
  return cached('skyline', () => {
    const W = 2048, H = 256;
    const [c, g] = canvas(W, H);
    g.clearRect(0, 0, W, H);
    const rng = new Rng(1234);
    let x = 0;
    while (x < W) {
      const w = 20 + rng.next() * 60;
      const h = 24 + rng.next() * rng.next() * 179;
      g.fillStyle = `rgb(${8 + rng.next() * 8},${8 + rng.next() * 6},${18 + rng.next() * 14})`;
      g.fillRect(x, H - h, w, h);
      const crown = rng.range(3, 21);
      if (h > 82) {
        g.fillRect(x + w * 0.14, H - h - crown, w * 0.72, crown);
        g.fillRect(x + w * 0.30, H - h - crown * 1.56, w * 0.42, crown);
        if (rng.chance(0.3)) {
          g.fillStyle = '#455267';
          g.fillRect(x + w * 0.5, H - h - crown * 2.3, 1, crown);
        }
      }
      g.fillStyle = 'rgba(76,95,126,0.19)';
      g.fillRect(x + w * 0.82, H - h, w * 0.18, h);
      for (let wy = H - h + 6; wy < H - 4; wy += 6)
        for (let wx = x + 3; wx < x + w - 3; wx += 5)
          if (rng.chance(0.18)) {
            g.fillStyle = rng.chance(0.7) ? 'rgba(255,210,150,0.85)' : 'rgba(150,200,255,0.8)';
            g.fillRect(wx, wy, 2, 2);
          }
      if (rng.chance(0.15)) {
        g.fillStyle = '#ff2030';
        g.fillRect(x + w / 2 - 1, H - h - 4, 3, 3);
      }
      x += w + rng.next() * 6;
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Distant mountain ridge silhouette (RGBA). */
export function mountainTexture(): THREE.Texture {
  return cached('mountains', () => {
    const W = 2048, H = 256;
    const [c, g] = canvas(W, H);
    const rng = new Rng(77);
    const pts: number[] = [];
    for (let i = 0; i <= 64; i++) pts.push(60 + rng.next() * 150);
    pts[64] = pts[0];
    for (const [layer, col] of [[0, '#282f49'], [1, '#171e32'], [2, '#101622']] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) {
        const f = (x / W) * 64;
        const i = Math.floor(f);
        const t = f - i;
        const a = pts[i % 64], b = pts[(i + 1) % 64];
        const y = H - (a + (b - a) * t) * (1 - layer * 0.21) - Math.sin(x * 0.05 + layer * 1.8) * 8 - Math.sin(x * 0.18) * 2;
        g.lineTo(x, y);
      }
      g.lineTo(W, H);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}
