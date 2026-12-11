import { TIME_OF_DAY, WEATHER } from '../world/Atmosphere';
import type { MidnightEngine } from '../game/EngineAPI';
import { RUN_MODES } from '../game/Run';
import { icon } from './Presentation';
import { IntegrityHud } from './IntegrityHud';
import { MinimapHud } from './MinimapHud';
import './Hud.css';

const RPM_SEGMENTS = 22;

export class Hud {
  private readonly engine: MidnightEngine;
  readonly root = document.createElement('div');
  private readonly nodes: Record<string, HTMLElement> = {};
  private readonly rpm: NodeListOf<HTMLElement>;
  private readonly drift: HTMLElement;
  private readonly countdown: HTMLElement;
  private readonly objective: HTMLElement;
  private readonly scoreHud: HTMLElement;
  private readonly integrity = new IntegrityHud();
  private readonly minimap = new MinimapHud();
  private readonly cache = new Map<string, string>();
  private timer = 0;
  private go = 0;
  private debug = false;
  private motion = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(engine: MidnightEngine, parent: HTMLElement) {
    this.engine = engine;
    this.root.className = 'hud';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="hud-event">
        <div class="hud-route"><span class="micro" data-read="mode"></span><strong data-read="route"></strong><span class="micro" data-read="conditions"></span></div>
        <div class="hud-objective" hidden>
          <div class="objective-detail"><span data-read="objective-label"></span><strong data-read="objective-time"></strong></div>
          <div class="objective-track"><i data-read="progress"></i></div>
          <div class="objective-readout"><span data-read="objective-progress"></span><b data-read="position"></b></div>
          <div class="objective-lines" data-read="objective-lines"></div>
        </div>
      </div>
      <div class="hud-side">
        <div class="hud-score"><span class="micro" data-read="score-label">Score</span><strong data-read="score"></strong><span class="micro" data-read="distance"></span></div>
        <div class="hud-fps micro" data-read="fps"></div>
      </div>
      <div class="countdown" role="status" aria-live="polite" hidden><div class="start-lights" aria-hidden="true"><i></i><i></i><i></i></div><span data-read="countdown"></span><span class="countdown-event" data-read="countdown-event"></span></div>
      <div class="hud-combos"><div class="hud-drift" hidden><span class="micro">Drift chain</span><div><strong data-read="drift"></strong><b data-read="multiplier"></b></div></div><div class="hud-popups"></div></div>
      <div class="hud-speed">
        <div class="tach-heading"><span class="micro">Engine RPM</span><span class="micro" data-read="redline"></span></div>
        <div class="rpm" aria-hidden="true">${'<i></i>'.repeat(RPM_SEGMENTS)}</div>
        <div class="speed-row"><div class="speed-figure"><strong data-read="speed">0</strong><span class="micro" data-read="unit">KM/H</span></div><div class="gear-figure"><span class="micro">Gear</span><b data-read="gear">N</b></div></div>
        <div class="hud-nitro"><span class="micro">${icon('drive')} Nitro</span><div class="nitro-track"><i data-read="nitro"></i></div><span class="micro" data-read="nitro-percent"></span></div>
      </div>
      <pre class="hud-debug" data-read="debug" hidden></pre>`;
    for (const node of this.root.querySelectorAll<HTMLElement>('[data-read]')) this.nodes[node.dataset.read!] = node;
    this.rpm = this.root.querySelectorAll('.rpm i');
    this.drift = this.root.querySelector('.hud-drift')!;
    this.countdown = this.root.querySelector('.countdown')!;
    this.objective = this.root.querySelector('.hud-objective')!;
    this.scoreHud = this.root.querySelector('.hud-score')!;
    this.root.querySelector('.hud-side')!.prepend(this.minimap.root);
    this.root.append(this.integrity.root);
    parent.append(this.root);
    engine.events.on('session:start', () => {
      this.integrity.reset();
      this.go = 0;
      this.update(1);
      this.root.querySelector('.hud-popups')!.replaceChildren();
    });
    engine.events.on('nearMiss', (e) => this.popup('Near miss', e.bonus, e.combo));
    engine.events.on('jump:land', (e) => { if (e.bonus) this.popup(`${e.airtime.toFixed(2)} s airtime`, e.bonus); });
    engine.events.on('drift:end', (e) => this.popup(e.banked ? 'Drift banked' : 'Drift lost', e.banked ? e.score : 0, e.multiplier));
    engine.events.on('mode:popup', (e) => this.popup(e.text, 0, 1, e.value, e.kind));
    const cameraLabel = document.createElement('div');
    cameraLabel.className = 'hud-camera';
    cameraLabel.setAttribute('role', 'status');
    this.root.append(cameraLabel);
    let cameraTimer = 0;
    engine.events.on('camera:change', ({ name }) => {
      cameraLabel.textContent = name;
      cameraLabel.classList.add('on');
      window.clearTimeout(cameraTimer);
      cameraTimer = window.setTimeout(() => cameraLabel.classList.remove('on'), 1400);
    });
    engine.events.on('collision', ({ impact }) => {
      if (impact < 9 || !engine.getSettings().speedEffects || engine.getSettings().reducedMotion || this.motion.matches) return;
      this.root.animate([{ boxShadow: 'inset 0 0 78px #b92e494d' }, { boxShadow: 'inset 0 0 78px transparent' }], { duration: 290 });
    });
    engine.events.on('damage:impact', ({ amount }) => {
      const settings = engine.getSettings();
      if (!engine.isHudVisible || settings.hudMode === 'off') return;
      this.integrity.impact(amount, settings.reducedMotion || this.motion.matches);
    });
    engine.events.on('countdown:tick', ({ second }) => { if (!second) this.go = 0.7; });
    window.addEventListener('keydown', (event) => {
      if (engine.state !== 'playing' || (event.code !== 'Backquote' && event.code !== 'F3')) return;
      this.debug = !this.debug;
      event.preventDefault();
    });
    engine.onFrame((dt) => this.update(dt));
  }

  private write(key: string, value: string): boolean {
    if (this.cache.get(key) === value) return false;
    this.cache.set(key, value);
    this.nodes[key].textContent = value;
    return true;
  }

  private popup(name: string, points: number, multiplier = 1, value = '', kind: 'good' | 'bad' | 'info' = 'good'): void {
    const stack = this.root.querySelector('.hud-popups')!;
    const node = document.createElement('div');
    node.dataset.kind = kind;
    const label = document.createElement('span');
    label.textContent = multiplier > 1 ? `${name} ×${multiplier}` : name;
    node.append(label);
    if (points || value) {
      const reward = document.createElement('strong');
      reward.textContent = value || `+${points.toLocaleString()}`;
      node.append(reward);
    }
    stack.append(node);
    while (stack.children.length > 3) stack.firstElementChild?.remove();
    window.setTimeout(() => node.remove(), 1850);
  }

  private update(dt: number): void {
    const g = this.engine;
    if (!g.isHudVisible || g.state !== 'playing') {
      this.root.hidden = true;
      return;
    }
    const settings = g.getSettings();
    this.root.hidden = settings.hudMode === 'off';
    if (this.root.hidden) return;
    this.root.classList.toggle('minimal-hud', settings.hudMode === 'minimal');
    this.integrity.update(g.getDamage(), dt);
    this.go = Math.max(0, this.go - dt);
    this.timer += dt;
    if (this.timer < 1 / 30) return;
    this.timer = 0;
    this.minimap.update(g.getMinimap());
    const t = g.getTelemetry();
    // The cockpit has its own speed, gear, RPM and nitro gauges (not shown while looking behind).
    this.root.classList.toggle('cockpit-hud', t.cameraMode === 'cockpit' && !g.input.isDown('lookBack'));
    const r = g.getRun();
    const zen = r.mode === 'zen';
    this.root.classList.toggle('zen-hud', zen);
    const showScore = !zen && !r.objective && !['sprint', 'time', 'checkpoint', 'circuit', 'championship'].includes(r.mode);
    this.scoreHud.hidden = settings.hudMode === 'minimal' || (!showScore && !zen);
    this.write('score-label', zen ? 'Distance' : 'Score');
    this.root.classList.toggle('boosting', t.nitroActive);
    this.root.classList.toggle('no-speedfx', !settings.speedEffects);
    const mph = settings.units === 'mph';
    this.write('speed', String(Math.round(t.speedKmh * (mph ? 0.621371 : 1))));
    this.write('unit', mph ? 'MPH' : 'KM/H');
    this.write('gear', t.gear === -1 ? 'R' : t.speedMs < 0.5 && !t.manualGearbox ? 'N' : `${t.manualGearbox ? 'M' : ''}${t.gear}`);
    this.write('mode', RUN_MODES[r.mode].name);
    this.write('route', t.inTunnel ? `${t.biomeName} · Tunnel` : t.biomeName);
    this.write('conditions', `${WEATHER[t.weather]} · ${TIME_OF_DAY[t.timeOfDay]}`);
    this.write('distance', `${((zen ? r.progress : t.distance) / 1000).toFixed(2)} km`);
    this.write('score', zen ? `${(t.distance / 1000).toFixed(2)} km` : t.score.toLocaleString());
    this.drift.hidden = t.driftScore <= 0;
    this.write('drift', t.driftScore.toLocaleString());
    if (this.write('multiplier', `×${t.driftMultiplier}`) && t.driftMultiplier > 1 && !settings.reducedMotion && !this.motion.matches) {
      this.nodes.multiplier.animate([{ transform: 'scale(1.32)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    }
    const countdown = r.countdown > 0 ? String(Math.ceil(r.countdown)) : this.go > 0 ? 'GO' : '';
    this.countdown.hidden = !countdown;
    if (countdown) this.write('countdown-event', RUN_MODES[r.mode].name);
    if (this.write('countdown', countdown)) {
      this.countdown.dataset.lights = countdown;
      if (countdown && !settings.reducedMotion && !this.motion.matches) this.nodes.countdown.animate([{ opacity: 0.35, transform: 'scale(.83)' }, { opacity: 1, transform: 'none' }], { duration: 255, easing: 'ease-out' });
    }
    this.write('fps', settings.showFps ? `${Math.round(t.fps)} FPS` : '');
    const lit = Math.min(RPM_SEGMENTS, Math.round(t.rpm * RPM_SEGMENTS));
    if (this.root.dataset.rpm !== String(lit)) {
      this.root.dataset.rpm = String(lit);
      for (let i = 0; i < this.rpm.length; i++) this.rpm[i].classList.toggle('lit', i < lit);
    }
    this.write('redline', t.manualGearbox ? (t.shiftLight > 1.0 ? 'Limiter' : t.shiftLight > 0.86 ? 'Shift up' : '') : '');
    this.root.classList.toggle('shift-now', t.manualGearbox && t.shiftLight > 0.86);
    const amount = Math.round(t.nitro * 100);
    if (this.write('nitro-percent', `${amount}%`)) this.nodes.nitro.style.transform = `scaleX(${amount / 100})`;
    const obj = r.objective;
    const showObjective = obj !== null || (r.goal > 0 && r.remaining !== null);
    this.objective.hidden = !showObjective;
    if (obj) {
      // v1.2 modes describe their own objective.
      this.write('objective-label', obj.label);
      this.write('objective-progress', obj.progress);
      this.write('position', obj.position);
      this.write('objective-time', obj.time);
      this.write('objective-lines', obj.lines ? obj.lines.join('\n') : '');
      this.nodes.progress.style.transform = `scaleX(${Math.min(1, Math.max(0, obj.fill))})`;
    } else if (showObjective) {
      this.write('objective-lines', '');
      const label = r.mode === 'drift' ? 'Bank drift points' : r.mode === 'stunt' ? 'Land jumps' : r.mode === 'sprint' ? 'Reach the finish' : 'Beat the clock';
      const progress = r.mode === 'drift' ? `${Math.floor(r.progress).toLocaleString()} / ${r.goal.toLocaleString()} pts`
        : r.mode === 'stunt' ? `${r.progress.toFixed(1)} / ${r.goal} s airtime` : `${(r.progress / 1000).toFixed(2)} / ${r.goal / 1000} km`;
      this.write('objective-label', label);
      this.write('objective-progress', progress);
      this.write('position', r.mode === 'sprint' ? `P${r.place} / 4` : '');
      this.write('objective-time', `${r.remaining!.toFixed(1)} s`);
      this.nodes.progress.style.transform = `scaleX(${Math.min(1, r.progress / r.goal)})`;
    }
    this.nodes.debug.hidden = !this.debug;
    if (this.debug) {
      const d = g.getDebugInfo();
      this.write('debug', `${t.fps.toFixed(0)} FPS · ${d.drawCalls} draws · ${(d.triangles / 1000).toFixed(0)}k tris\nChunks ${d.activeChunks}/${d.chunkPool} · Traffic ${d.traffic} · Particles ${d.particles}\nGeometry ${d.geometries} · Textures ${d.textures} · Resolution ${d.pixelRatio.toFixed(2)}\nRoad ${t.roadS.toFixed(0)} m · Camera ${t.cameraMode}`);
    }
  }
}
