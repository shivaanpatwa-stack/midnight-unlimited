/**
 * v1.3: minimal functional integrity meter (bottom centre of the driving view). Self-contained
 * presentation: reads engine.getDamage() each frame and the damage events; Codex's HUD can
 * replace it later by reading the same snapshot (see GAMEPLAY_HANDOFF.md).
 */
import type { MidnightEngine } from '../game/EngineAPI';
import { SEVERITY_LABELS, displayIntegrity } from '../game/damage/DamageTypes';
import './DamageIndicator.css';

export class DamageIndicator {
  readonly root = document.createElement('div');
  private readonly engine: MidnightEngine;
  private readonly pct: HTMLElement;
  private readonly label: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly status: HTMLElement;
  private readonly hit: HTMLElement;
  private readonly cache = new Map<string, string>();
  private hitTimer = 0;

  constructor(engine: MidnightEngine, parent: HTMLElement) {
    this.engine = engine;
    this.root.className = 'damage-meter';
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    this.root.innerHTML = `
      <div class="damage-head"><span class="micro">Integrity</span><b data-d="label"></b><strong data-d="pct"></strong></div>
      <div class="damage-track" aria-hidden="true"><i data-d="fill"></i></div>
      <div class="damage-status micro" data-d="status"></div>
      <span class="damage-hit" data-d="hit" aria-hidden="true"></span>`;
    const q = (k: string) => this.root.querySelector<HTMLElement>(`[data-d="${k}"]`)!;
    this.pct = q('pct');
    this.label = q('label');
    this.fill = q('fill');
    this.status = q('status');
    this.hit = q('hit');
    parent.append(this.root);
    engine.events.on('damage:impact', ({ amount }) => {
      if (amount < 1) return;
      this.hit.textContent = `−${Math.round(amount)} %`;
      this.hitTimer = 1.1;
      this.root.classList.remove('struck');
      void this.root.offsetWidth; // restart the flash
      this.root.classList.add('struck');
    });
    engine.events.on('session:start', () => { this.hitTimer = 0; this.root.classList.remove('struck'); this.cache.clear(); });
    engine.onFrame((dt) => this.update(dt));
  }

  private write(el: HTMLElement, key: string, value: string): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    el.textContent = value;
  }

  private update(dt: number): void {
    const g = this.engine;
    const settings = g.getSettings();
    const d = g.getDamage();
    const show = g.state === 'playing' && g.isHudVisible && settings.hudMode !== 'off' && d.enabled;
    this.root.hidden = !show;
    if (!show) return;
    const value = displayIntegrity(d.integrity);
    this.write(this.pct, 'pct', `${value} %`);
    this.write(this.label, 'label', SEVERITY_LABELS[d.severity]);
    this.fill.style.transform = `scaleX(${(d.integrity / 100).toFixed(3)})`;
    if (this.root.dataset.severity !== d.severity) this.root.dataset.severity = d.severity;
    this.root.classList.toggle('minimal', settings.hudMode === 'minimal');
    this.root.classList.toggle('critical', d.critical);
    this.root.classList.toggle('recovering', d.recovering);
    let status: string;
    if (d.critical) status = d.recovering ? `Critical · recovering +${d.recoveryRate.toFixed(1)}/s` : 'Critical · avoid contact to recover';
    else if (d.recovering) status = `Recovering +${d.recoveryRate.toFixed(1)} %/s`;
    else if (value < 100 && d.recoveryProgress > 0) status = `Clean driving · repairs start ${Math.round(d.recoveryProgress * 100)} %`;
    else if (value < 100) status = 'Drive clean to recover';
    else status = d.clean.distance >= 200 ? `Clean streak ${(d.clean.distance / 1000).toFixed(1)} km` : '';
    this.write(this.status, 'status', status);
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.root.classList.remove('struck');
    }
  }
}
