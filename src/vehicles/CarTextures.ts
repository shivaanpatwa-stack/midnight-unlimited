/**
 * Canvas-drawn textures for car details (original artwork, generated at
 * runtime): light clusters, grilles, vents, carbon weave and the number plate.
 * Light textures are drawn in neutral tones so the material colour tints them
 * (headlight colour customisation, brake-light intensity).
 */
import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function make(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = false): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const HOUSING = '#0b0c10';
const CHROME = '#5a5e66';

/** Headlight cluster. Bright pixels light up; the dark housing stays dark. u=0 is the car's centre side. */
export function headlightTexture(style: string): THREE.CanvasTexture {
  return make('head-' + style, 256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const glow = (x: number, y: number, r: number) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, '#f4f6ff');
      grad.addColorStop(0.75, '#8c93a6');
      grad.addColorStop(1, '#2a2d36');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    };
    switch (style) {
      case 'slim': {
        // Angular slit housing narrowing towards the car's centre.
        g.fillStyle = HOUSING;
        g.beginPath();
        g.moveTo(6, 70); g.lineTo(250, 18); g.lineTo(250, 104); g.lineTo(18, 112);
        g.closePath();
        g.fill();
        g.fillStyle = CHROME;
        g.fillRect(40, 92, 200, 4);
        glow(196, 62, 26);
        glow(140, 70, 22);
        // Daytime running light: a thin bright blade along the top edge.
        g.strokeStyle = '#ffffff';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(22, 74); g.lineTo(244, 28);
        g.stroke();
        break;
      }
      case 'round':
        g.fillStyle = HOUSING;
        roundRect(g, 4, 10, 248, 108, 50);
        g.fill();
        for (const x of [66, 190]) {
          g.fillStyle = CHROME;
          g.beginPath(); g.arc(x, 64, 50, 0, Math.PI * 2); g.fill();
          g.fillStyle = HOUSING;
          g.beginPath(); g.arc(x, 64, 44, 0, Math.PI * 2); g.fill();
          glow(x, 64, 38);
          g.strokeStyle = '#ffffff';
          g.lineWidth = 3;
          g.beginPath(); g.arc(x, 64, 41, 0, Math.PI * 2); g.stroke();
        }
        break;
      case 'popup':
        g.fillStyle = HOUSING;
        roundRect(g, 4, 6, 248, 116, 14);
        g.fill();
        glow(128, 64, 52);
        g.strokeStyle = '#d8dbe6';
        g.lineWidth = 2;
        for (let x = 40; x < 230; x += 24) { g.beginPath(); g.moveTo(x, 18); g.lineTo(x, 110); g.stroke(); }
        break;
      case 'quad':
        // Two lamps side by side in a chrome bezel; on the tall decal they read as a stacked pair.
        g.fillStyle = CHROME;
        roundRect(g, 2, 4, 252, 120, 18);
        g.fill();
        g.fillStyle = HOUSING;
        roundRect(g, 10, 12, 236, 104, 14);
        g.fill();
        for (const x of [70, 186]) { glow(x, 64, 46); g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.arc(x, 64, 40, 0, Math.PI * 2); g.stroke(); }
        break;
      case 'strip':
        // A thin continuous light blade with a brighter outer end.
        g.fillStyle = HOUSING;
        roundRect(g, 0, 30, 256, 68, 30);
        g.fill();
        {
          const grad = g.createLinearGradient(0, 0, 256, 0);
          grad.addColorStop(0, '#cfd6ea');
          grad.addColorStop(0.7, '#ffffff');
          grad.addColorStop(1, '#ffffff');
          g.fillStyle = grad;
          roundRect(g, 4, 50, 248, 28, 14);
          g.fill();
        }
        for (let x = 24; x < 250; x += 22) { g.fillStyle = '#9aa2b8'; g.fillRect(x, 50, 2, 28); }
        break;
      case 'split': {
        // Blade on top, two small projectors below.
        g.fillStyle = HOUSING;
        roundRect(g, 2, 8, 252, 112, 16);
        g.fill();
        g.fillStyle = '#ffffff';
        roundRect(g, 10, 14, 236, 18, 9);
        g.fill();
        for (const x of [110, 190]) { g.fillStyle = '#1b1d24'; roundRect(g, x - 30, 46, 60, 60, 14); g.fill(); glow(x, 76, 24); }
        break;
      }
      case 'bar':
      default: {
        g.fillStyle = HOUSING;
        roundRect(g, 2, 26, 252, 78, 20);
        g.fill();
        // Projector row + continuous light blade.
        for (const x of [160, 202, 236]) {
          g.fillStyle = '#1b1d24';
          roundRect(g, x - 16, 50, 32, 32, 8);
          g.fill();
          glow(x, 66, 13);
        }
        g.fillStyle = '#ffffff';
        roundRect(g, 10, 34, 244, 9, 4);
        g.fill();
        break;
      }
    }
  });
}

/** Tail light cluster, drawn red; brightness comes from the material colour. u=0 is the car's centre side. */
export function taillightTexture(style: string): THREE.CanvasTexture {
  return make('tail-' + style, 256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const red = '#ff2a20', dim = '#6a0c0a', smoke = '#16090b';
    switch (style) {
      case 'round':
        g.fillStyle = smoke;
        roundRect(g, 4, 12, 248, 104, 50);
        g.fill();
        for (const x of [66, 190]) {
          g.fillStyle = dim;
          g.beginPath(); g.arc(x, 64, 46, 0, Math.PI * 2); g.fill();
          g.strokeStyle = red;
          g.lineWidth = 12;
          g.beginPath(); g.arc(x, 64, 34, 0, Math.PI * 2); g.stroke();
          g.fillStyle = '#ffd9d0';
          g.beginPath(); g.arc(x, 64, 9, 0, Math.PI * 2); g.fill();
        }
        break;
      case 'split':
        g.fillStyle = smoke;
        g.beginPath();
        g.moveTo(4, 20); g.lineTo(252, 20); g.lineTo(252, 108); g.lineTo(120, 108); g.lineTo(104, 70); g.lineTo(4, 70);
        g.closePath();
        g.fill();
        g.strokeStyle = red;
        g.lineWidth = 11;
        g.beginPath();
        g.moveTo(14, 38); g.lineTo(234, 38); g.lineTo(234, 94); g.lineTo(140, 94);
        g.stroke();
        g.fillStyle = dim;
        g.fillRect(150, 54, 70, 26);
        g.fillStyle = '#d8d8dc'; // reverse lamp
        g.fillRect(24, 52, 60, 10);
        break;
      case 'full':
        // Full-width light bar: a continuous red line with fine vertical ribs.
        g.fillStyle = smoke;
        roundRect(g, 0, 28, 256, 72, 14);
        g.fill();
        g.fillStyle = dim;
        g.fillRect(0, 44, 256, 40);
        g.fillStyle = red;
        g.fillRect(0, 54, 256, 20);
        g.fillStyle = '#ff7a66';
        for (let x = 6; x < 256; x += 14) g.fillRect(x, 56, 3, 16);
        break;
      case 'quad':
        // Two square lamps per side.
        g.fillStyle = smoke;
        roundRect(g, 2, 14, 252, 100, 10);
        g.fill();
        for (const x of [64, 190]) {
          g.fillStyle = dim;
          roundRect(g, x - 52, 24, 104, 80, 10);
          g.fill();
          g.strokeStyle = red;
          g.lineWidth = 12;
          g.strokeRect(x - 38, 38, 76, 52);
          g.fillStyle = red;
          g.fillRect(x - 20, 56, 40, 16);
        }
        break;
      case 'vertical':
        // Tall corner lamp: stacked horizontal light bars.
        g.fillStyle = smoke;
        roundRect(g, 4, 2, 248, 124, 18);
        g.fill();
        g.fillStyle = dim;
        g.fillRect(24, 10, 208, 108);
        g.fillStyle = red;
        for (let y = 16; y < 116; y += 20) g.fillRect(30, y, 196, 9);
        g.fillStyle = '#d8d8dc';
        g.fillRect(30, 104, 196, 8); // reverse lamp
        break;
      case 'bar':
      default:
        g.fillStyle = smoke;
        roundRect(g, 0, 34, 256, 60, 12);
        g.fill();
        g.fillStyle = dim;
        g.fillRect(4, 48, 248, 32);
        g.fillStyle = red;
        g.fillRect(0, 56, 256, 12);
        for (let x = 150; x < 250; x += 16) g.fillRect(x, 44, 10, 40);
        break;
    }
  });
}

/** Grilles and intakes, alpha-tested: transparent pixels show the body. */
export function grilleTexture(style: string): THREE.CanvasTexture {
  return make('grille-' + style, 256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const frame = style === 'split' ? '#9aa0aa' : '#15161a';
    const back = '#050506';
    switch (style) {
      case 'mesh':
      case 'intake': {
        g.fillStyle = frame;
        roundRect(g, 2, 2, w - 4, h - 4, 22);
        g.fill();
        g.fillStyle = back;
        roundRect(g, 8, 8, w - 16, h - 16, 18);
        g.fill();
        g.save();
        roundRect(g, 8, 8, w - 16, h - 16, 18);
        g.clip();
        g.strokeStyle = '#2a2c33';
        g.lineWidth = 2;
        const s = 12;
        for (let y = 0; y < h + s; y += s * 0.87) {
          for (let x = 0; x < w + s; x += s * 1.5) {
            const ox = (Math.round(y / (s * 0.87)) % 2) * s * 0.75;
            g.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (k / 6) * Math.PI * 2;
              g.lineTo(x + ox + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5);
            }
            g.closePath();
            g.stroke();
          }
        }
        g.restore();
        break;
      }
      case 'slats':
        g.fillStyle = frame;
        roundRect(g, 2, 30, w - 4, 70, 12);
        g.fill();
        g.fillStyle = back;
        roundRect(g, 8, 36, w - 16, 58, 8);
        g.fill();
        g.fillStyle = '#2b2d34';
        for (let y = 44; y < 92; y += 10) g.fillRect(10, y, w - 20, 4);
        break;
      case 'wide':
        g.fillStyle = frame;
        g.beginPath();
        g.moveTo(10, 10); g.lineTo(w - 10, 10); g.lineTo(w - 34, h - 8); g.lineTo(34, h - 8);
        g.closePath();
        g.fill();
        g.fillStyle = back;
        g.beginPath();
        g.moveTo(18, 16); g.lineTo(w - 18, 16); g.lineTo(w - 40, h - 14); g.lineTo(40, h - 14);
        g.closePath();
        g.fill();
        g.fillStyle = '#25272e';
        for (let y = 30; y < h - 16; y += 14) g.fillRect(30, y, w - 60, 4);
        break;
      case 'split':
        for (const x0 of [6, 134]) {
          g.fillStyle = frame;
          roundRect(g, x0, 20, 116, 88, 10);
          g.fill();
          g.fillStyle = back;
          roundRect(g, x0 + 6, 26, 104, 76, 6);
          g.fill();
          g.fillStyle = '#7a7f88';
          for (let y = 34; y < 100; y += 11) g.fillRect(x0 + 8, y, 100, 3);
        }
        break;
      case 'vent':
        g.fillStyle = '#0a0a0c';
        roundRect(g, 4, 10, w - 8, h - 20, 16);
        g.fill();
        g.fillStyle = '#26282e';
        for (let x = 22; x < w - 18; x += 22) g.fillRect(x, 16, 8, h - 32);
        break;
      case 'louvre':
        g.fillStyle = '#0a0a0c';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#1f2026';
        for (let y = 6; y < h; y += 16) g.fillRect(0, y, w, 6);
        break;
      default:
        break;
    }
  });
}

/** Twill weave. Mid/light greys so the material colour tints it (black secondary = classic carbon). */
export function carbonTexture(): THREE.CanvasTexture {
  return make('carbon', 64, 64, (g) => {
    const s = 8;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const on = (x + y) % 4 < 2;
        const grad = g.createLinearGradient(x * s, y * s, x * s + (on ? s : 0), y * s + (on ? 0 : s));
        grad.addColorStop(0, on ? '#c8c8cc' : '#8e8e94');
        grad.addColorStop(1, on ? '#9a9aa0' : '#d8d8dc');
        g.fillStyle = grad;
        g.fillRect(x * s, y * s, s, s);
      }
    }
  }, true);
}

/** Each edited vehicle owns one reusable canvas texture for its number plate. */
export function updatePlate(texture: THREE.CanvasTexture, text: string): void {
  const canvas = texture.image as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  g.fillStyle = '#0c0c0e';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#e8e6de';
  roundRect(g, 4, 6, w - 8, h - 12, 6);
  g.fill();
  g.fillStyle = '#1a1b20';
  g.font = 'bold 34px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2, 235);
  texture.needsUpdate = true;
}

export function plateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  updatePlate(texture, 'MDN-2400');
  return texture;
}

/** Soft dark blob used as a contact shadow under the car. */
export function contactShadowTexture(): THREE.CanvasTexture {
  return make('contact', 128, 256, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, h / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.9)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.65)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.scale(1, 1);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.restore();
  });
}
