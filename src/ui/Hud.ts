import type { MidnightEngine } from '../game/EngineAPI';
import { RUN_MODES } from '../game/Run';

export class Hud {
  readonly root = document.createElement('div');
  private cache = new Map<string, string>();
  private nodes: Record<string, HTMLElement> = {};
  private timer = 0;
  private go = 0;
  private debug = false;
  private engine: MidnightEngine;

  constructor(engine: MidnightEngine, parent: HTMLElement) {
    this.engine = engine;
    this.root.className = 'hud';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="hud-route"><span class="micro" data-read="mode"></span><strong data-read="route"></strong><span class="micro" data-read="conditions"></span></div>
      <div class="hud-score"><span class="micro">Score</span><strong data-read="score"></strong><span class="micro" data-read="distance"></span></div>
      <div class="hud-objective"><strong data-read="objective"></strong><div class="objective-track"><i data-read="progress"></i></div></div>
      <div class="countdown" data-read="countdown"></div>
      <div class="hud-popups"></div>
      <div class="hud-drift" data-read="drift"></div>
      <div class="hud-speed"><div class="rpm"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="speed-row"><strong data-read="speed">000</strong><div><span class="micro" data-read="unit">KM/H</span><b data-read="gear">N</b></div></div>
        <div class="hud-nitro"><span class="micro">Nitro</span><div class="nitro-track"><i data-read="nitro"></i></div></div>
      </div>
      <div class="hud-fps micro" data-read="fps"></div>
      <pre class="hud-debug" data-read="debug"></pre>`;
    for (const node of this.root.querySelectorAll<HTMLElement>('[data-read]')) this.nodes[node.dataset.read!] = node;
    parent.append(this.root);
    engine.events.on('session:start', () => {
      this.go = 0;
      this.update(1);
      this.root.querySelector('.hud-popups')!.replaceChildren();
    });
    engine.events.on('nearMiss', (e) => this.popup(e.combo > 1 ? `Near miss ×${e.combo}` : 'Near miss', e.bonus));
    engine.events.on('jump:land', (e) => { if (e.bonus) this.popup(`Airtime · ${e.airtime.toFixed(2)} s`, e.bonus); });
    engine.events.on('drift:end', (e) => this.popup(e.banked ? `Drift banked ×${e.multiplier}` : 'Drift lost', e.score));
    engine.events.on('collision', ({ impact }) => {
      if (impact < 9 || engine.getSettings().reducedMotion) return;
      this.root.animate([{ boxShadow: 'inset 0 0 95px #ff403d66' }, { boxShadow: 'inset 0 0 95px transparent' }], { duration: 360 });
    });
    engine.events.on('countdown:tick', ({ second }) => { if (!second) this.go = 0.7; });
    window.addEventListener('keydown', (event) => {
      if (engine.state !== 'playing' || (event.code !== 'Backquote' && event.code !== 'F3')) return;
      this.debug = !this.debug;
      event.preventDefault();
    });
    engine.onFrame((dt) => this.update(dt));
  }

  private write(key: string, value: string): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    this.nodes[key].textContent = value;
  }

  private popup(name: string, points: number): void {
    const stack = this.root.querySelector('.hud-popups')!;
    const node = document.createElement('div');
    node.textContent = points ? `${name}  +${points.toLocaleString()}` : name;
    stack.append(node);
    while (stack.children.length > 3) stack.firstElementChild?.remove();
    window.setTimeout(() => node.remove(), 1800);
  }

  private update(dt: number): void {
    const g = this.engine;
    const visible = g.isHudVisible && g.state === 'playing';
    this.root.hidden = !visible;
    if (!visible) return;
    this.go = Math.max(0, this.go - dt);
    this.timer += dt;
    if (this.timer < 1 / 24) return;
    this.timer = 0;
    const t = g.getTelemetry();
    const r = g.getRun();
    const settings = g.getSettings();
    const zen = r.mode === 'zen';
    this.root.classList.toggle('zen-hud', zen);
    this.root.classList.toggle('has-target', r.goal > 0);
    this.root.classList.toggle('boosting', t.nitroActive);
    const mph = settings.units === 'mph';
    this.write('speed', String(Math.round(t.speedKmh * (mph ? 0.621371 : 1))).padStart(3, '0'));
    this.write('unit', mph ? 'MPH' : 'KM/H');
    this.write('gear', t.gear === -1 ? 'R' : t.speedMs < 0.5 ? 'N' : String(t.gear));
    this.write('mode', RUN_MODES[r.mode].name);
    this.write('route', t.inTunnel ? `${t.biomeName} · Tunnel` : t.biomeName);
    this.write('conditions', t.raining ? 'RAIN / WET ROAD' : 'CLEAR');
    this.write('distance', `${((zen ? r.progress : t.distance) / 1000).toFixed(2)} KM`);
    this.write('score', t.score.toLocaleString());
    this.write('drift', t.driftScore > 0 ? `${t.driftScore.toLocaleString()}  ×${t.driftMultiplier}` : '');
    this.write('countdown', r.countdown > 0 ? String(Math.ceil(r.countdown)) : this.go > 0 ? 'GO' : '');
    this.write('fps', settings.showFps ? `${Math.round(t.fps)} FPS` : '');
    const lit = String(Math.min(16, Math.round(t.rpm * 16)));
    if (this.root.dataset.rpm !== lit) {
      this.root.dataset.rpm = lit;
      const segments = this.root.querySelectorAll('.rpm i');
      for (let i = 0; i < segments.length; i++) segments[i].classList.toggle('lit', i < Number(lit));
    }
    const nitro = t.nitro.toFixed(2);
    if (this.nodes.nitro.dataset.amount !== nitro) {
      this.nodes.nitro.dataset.amount = nitro;
      this.nodes.nitro.style.transform = `scaleX(${nitro})`;
    }
    if (r.goal > 0 && r.remaining !== null) {
      const progress = r.mode === 'drift' ? `${Math.floor(r.progress).toLocaleString()} / ${r.goal.toLocaleString()} PTS`
        : r.mode === 'stunt' ? `${r.progress.toFixed(1)} / ${r.goal} S AIR` : `${(r.progress / 1000).toFixed(2)} / ${r.goal / 1000} KM`;
      const place = r.mode === 'sprint' ? ` · P${r.place}/4` : '';
      this.write('objective', `${r.remaining.toFixed(1)} S · ${progress}${place}`);
      this.nodes.progress.style.transform = `scaleX(${Math.min(1, r.progress / r.goal)})`;
    }
    this.nodes.debug.hidden = !this.debug;
    if (this.debug) {
      const d = g.getDebugInfo();
      this.write('debug', `${t.fps.toFixed(0)} FPS · ${d.drawCalls} draws · ${(d.triangles / 1000).toFixed(0)}k tris\nChunks ${d.activeChunks}/${d.chunkPool} · Traffic ${d.traffic} · Particles ${d.particles}\nGeometry ${d.geometries} · Textures ${d.textures} · Resolution ${d.pixelRatio.toFixed(2)}\nRoad ${t.roadS.toFixed(0)} m · Camera ${t.cameraMode}`);
    }
  }
}
