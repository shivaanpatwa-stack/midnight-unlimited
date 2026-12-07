/**
 * Temporary, functional HUD (Phase 2 will redesign it). Pure DOM, driven by
 * engine telemetry (polled per frame) and gameplay events. Writes to the DOM
 * only when a displayed value changes.
 */
import type { Game } from '../game/Game';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

export class Hud {
  readonly root: HTMLDivElement;
  private game: Game;
  private speed: HTMLDivElement;
  private unit: HTMLDivElement;
  private gear: HTMLDivElement;
  private rpmArc: SVGPathElement;
  private nitroFill: HTMLDivElement;
  private nitroBox: HTMLDivElement;
  private score: HTMLDivElement;
  private distance: HTMLDivElement;
  private biome: HTMLDivElement;
  private drift: HTMLDivElement;
  private driftScore: HTMLDivElement;
  private driftMult: HTMLDivElement;
  private popups: HTMLDivElement;
  private toast: HTMLDivElement;
  private debug: HTMLDivElement;
  private weather: HTMLDivElement;
  private cache: Record<string, string | number | boolean> = {};
  private toastTimer = 0;
  private debugVisible = false;

  constructor(game: Game, parent: HTMLElement) {
    this.game = game;
    this.root = el('div', 'hud', parent);

    const tl = el('div', 'hud-tl', this.root);
    el('div', 'hud-label', tl, 'SCORE');
    this.score = el('div', 'hud-score', tl, '0');
    const row = el('div', 'hud-row', tl);
    this.distance = el('div', 'hud-distance', row, '0.00 km');
    this.weather = el('div', 'hud-weather', row, '');
    this.biome = el('div', 'hud-biome', tl, '');

    // Speedometer
    const br = el('div', 'hud-br', this.root);
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.classList.add('hud-gauge');
    const track = document.createElementNS(svgNS, 'path');
    track.setAttribute('d', arcPath(1));
    track.setAttribute('class', 'gauge-track');
    this.rpmArc = document.createElementNS(svgNS, 'path');
    this.rpmArc.setAttribute('class', 'gauge-fill');
    svg.append(track, this.rpmArc);
    br.appendChild(svg);
    const center = el('div', 'hud-gauge-center', br);
    this.speed = el('div', 'hud-speed', center, '0');
    this.unit = el('div', 'hud-unit', center, 'KM/H');
    this.gear = el('div', 'hud-gear', center, 'N');
    this.nitroBox = el('div', 'hud-nitro', br);
    el('span', 'hud-nitro-label', this.nitroBox, 'NOS');
    const bar = el('div', 'hud-nitro-bar', this.nitroBox);
    this.nitroFill = el('div', 'hud-nitro-fill', bar);

    // Drift counter (top centre)
    this.drift = el('div', 'hud-drift', this.root);
    this.driftScore = el('div', 'hud-drift-score', this.drift, '0');
    this.driftMult = el('div', 'hud-drift-mult', this.drift, 'x1');
    el('div', 'hud-drift-label', this.drift, 'DRIFT');

    this.popups = el('div', 'hud-popups', this.root);
    this.toast = el('div', 'hud-toast', this.root);
    this.debug = el('div', 'hud-debug', this.root);

    const hints = el('div', 'hud-hints', this.root);
    hints.textContent = '↑/↓ drive · ←/→ steer · SHIFT drift · E nitro · SPACE jump · C camera · V look back · R reset · ESC pause';

    this.bindEvents();
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Backquote' || e.code === 'F3') {
        this.debugVisible = !this.debugVisible;
        e.preventDefault();
      }
    });
    game.onFrame((dt) => this.update(dt));
  }

  private bindEvents(): void {
    const ev = this.game.events;
    ev.on('nearMiss', (e) => {
      this.popup(`NEAR MISS${e.combo > 1 ? ` x${e.combo}` : ''}`, `+${e.bonus}`, 'cyan');
      this.game.audio.blip(700 + e.combo * 80);
    });
    ev.on('jump:land', (e) => {
      if (e.bonus > 0) this.popup(`AIR ${e.airtime.toFixed(2)}s`, `+${e.bonus}`, 'amber');
    });
    ev.on('drift:end', (e) => {
      if (e.banked && e.score > 0) this.popup(`DRIFT x${e.multiplier}`, `+${e.score.toLocaleString()}`, 'magenta');
      else if (!e.banked) this.popup('DRIFT LOST', '', 'red');
    });
    ev.on('collision', (e) => {
      if (e.impact > 8) this.flash();
    });
    ev.on('biome:change', (e) => this.showToast(e.name));
    ev.on('milestone', (e) => this.popup(`${e.distanceKm} KM`, '+1000', 'white'));
    ev.on('weather:change', (e) => this.showToast(e.raining ? 'Rain moving in' : 'Skies clearing'));
    ev.on('vehicle:reset', () => this.popup('RESET', '', 'white'));
  }

  private set(key: string, value: string | number | boolean, apply: () => void): void {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply();
  }

  private popup(title: string, value: string, tone: string): void {
    const p = el('div', `hud-popup tone-${tone}`, this.popups);
    el('div', 'hud-popup-title', p, title);
    if (value) el('div', 'hud-popup-value', p, value);
    setTimeout(() => p.remove(), 1600);
    while (this.popups.children.length > 4) this.popups.firstElementChild?.remove();
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = 3;
  }

  private flash(): void {
    this.root.classList.remove('hit');
    void this.root.offsetWidth;
    this.root.classList.add('hit');
  }

  private update(dt: number): void {
    const g = this.game;
    const show = g.isHudVisible && (g.state === 'playing' || g.state === 'paused');
    this.set('visible', show, () => this.root.classList.toggle('hidden', !show));
    if (!show) return;
    const t = g.getTelemetry();
    const mph = g.getSettings().units === 'mph';
    const spd = Math.round(mph ? t.speedKmh * 0.621371 : t.speedKmh);
    this.set('speed', spd, () => (this.speed.textContent = String(spd)));
    this.set('unit', mph, () => (this.unit.textContent = mph ? 'MPH' : 'KM/H'));
    const gear = t.gear < 0 ? 'R' : t.speedMs < 0.5 ? 'N' : String(t.gear);
    this.set('gear', gear, () => (this.gear.textContent = gear));
    const rpm = Math.round(t.rpm * 100) / 100;
    this.set('rpm', rpm, () => {
      this.rpmArc.setAttribute('d', arcPath(Math.max(0.001, rpm)));
      this.rpmArc.classList.toggle('redline', rpm > 0.9);
    });
    const n = Math.round(t.nitro * 200) / 200;
    this.set('nitro', n, () => (this.nitroFill.style.transform = `scaleX(${n})`));
    this.set('nitroOn', t.nitroActive, () => this.nitroBox.classList.toggle('active', t.nitroActive));
    this.set('score', t.score, () => (this.score.textContent = t.score.toLocaleString()));
    const km = (t.distance / 1000).toFixed(2);
    this.set('dist', km, () => (this.distance.textContent = `${km} km`));
    const biome = t.biomeName + (t.inTunnel ? ' · Tunnel' : '');
    this.set('biome', biome, () => (this.biome.textContent = biome));
    this.set('rain', t.raining, () => (this.weather.textContent = t.raining ? '☂ RAIN' : ''));
    const driftOn = t.drifting || t.driftScore > 0;
    this.set('driftOn', driftOn, () => this.drift.classList.toggle('show', driftOn));
    if (driftOn) {
      this.set('driftScore', t.driftScore, () => (this.driftScore.textContent = t.driftScore.toLocaleString()));
      this.set('driftMult', t.driftMultiplier, () => (this.driftMult.textContent = `x${t.driftMultiplier}`));
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }
    this.debug.style.display = this.debugVisible ? 'block' : 'none';
    if (this.debugVisible) {
      const d = g.getDebugInfo();
      this.debug.textContent =
        `${t.fps.toFixed(0)} fps · ${d.drawCalls} draws · ${(d.triangles / 1000).toFixed(0)}k tris\n` +
        `chunks ${d.activeChunks}/${d.chunkPool} · traffic ${d.traffic} · particles ${d.particles}\n` +
        `geo ${d.geometries} · tex ${d.textures} · px ${d.pixelRatio.toFixed(2)}\n` +
        `s ${t.roadS.toFixed(0)} m · origin ${d.origin.x.toFixed(0)},${d.origin.z.toFixed(0)} · cam ${t.cameraMode}`;
    }
  }
}

/** 270° gauge arc path for a fill fraction. */
function arcPath(f: number): string {
  const cx = 100, cy = 100, r = 86;
  const a0 = (135 * Math.PI) / 180;
  const a1 = a0 + (270 * Math.PI * f) / 180;
  const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
  const large = f * 270 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
