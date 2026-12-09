import type { VehicleDisabledResult, VehicleIntegritySnapshot } from '../game/IntegrityPresentation';
import { button, cr, icon, km, num } from './Presentation';

const STATE_LABEL = { nominal: 'Nominal', light: 'Light damage', heavy: 'Heavy damage', critical: 'Critical damage' } as const;

export class IntegrityHud {
  readonly root = document.createElement('aside');
  private readonly number: HTMLElement;
  private readonly note: HTMLElement;
  private readonly meter: HTMLProgressElement;
  private readonly recovery: HTMLProgressElement;
  private previousImpact: number | undefined;

  constructor() {
    this.root.className = 'hud-integrity';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Vehicle integrity');
    this.root.innerHTML = `<div class="integrity-heading"><span class="micro">Integrity</span><strong>100%</strong></div>
      <progress max="100" value="100" aria-label="Vehicle integrity"></progress>
      <span class="integrity-note" role="status"></span>
      <progress max="1" value="0" aria-label="Recovery progress" hidden></progress>`;
    this.number = this.root.querySelector('strong')!;
    this.note = this.root.querySelector('.integrity-note')!;
    const meters = this.root.querySelectorAll<HTMLProgressElement>('progress');
    this.meter = meters[0];
    this.recovery = meters[1];
  }

  update(snapshot: Readonly<VehicleIntegritySnapshot> | undefined, reducedMotion: boolean): void {
    this.root.hidden = !snapshot;
    if (!snapshot) {
      this.previousImpact = undefined;
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(snapshot.integrity)));
    const status = snapshot.disabled ? 'Vehicle disabled' : snapshot.recovering ? 'Recovering' : STATE_LABEL[snapshot.severity];
    this.root.dataset.severity = snapshot.disabled ? 'critical' : snapshot.severity;
    this.root.classList.toggle('is-disabled', snapshot.disabled);
    if (this.meter.value !== pct) {
      this.meter.value = pct;
      this.number.textContent = `${pct}%`;
    }
    if (this.note.textContent !== status) this.note.textContent = status;
    this.recovery.hidden = !snapshot.recovering || snapshot.disabled;
    if (!this.recovery.hidden) this.recovery.value = Math.max(0, Math.min(1, snapshot.recoveryProgress));
    const impact = snapshot.lastImpact?.id;
    if (!reducedMotion && impact !== undefined && this.previousImpact !== impact) {
      this.root.animate([{ transform: 'translateY(-3px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    }
    this.previousImpact = impact;
  }
}

export function disabledResults(result: VehicleDisabledResult): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'result-panel';
  panel.dataset.outcome = 'disabled';
  panel.setAttribute('aria-label', 'Vehicle disabled result');
  const rows = [
    result.distanceM === undefined ? null : ['Distance', km(result.distanceM)],
    result.score === undefined ? null : ['Score', num(result.score)],
  ].flatMap((row) => row ? [row] : []);
  panel.innerHTML = `<p class="eyebrow">Vehicle disabled</p><h1>Run ended</h1>
    <div class="stat-grid">${rows.map(([name, value]) => `<div><span class="micro">${name}</span><b>${value}</b></div>`).join('')}</div>
    <div class="disabled-records"></div>
    <div class="result-reward"><span class="micro">Run earnings</span><strong>+${cr(result.credits)}</strong><span>+${num(result.xp)} XP</span></div>
    <div class="result-actions">${button('Restart ' + icon('drive'), 'restart', true)}${button('Return to menu ' + icon('back'), 'menu-home')}</div>`;
  const records = panel.querySelector('.disabled-records')!;
  for (const entry of result.records) {
    const record = document.createElement('p');
    record.className = 'result-record';
    record.textContent = entry;
    records.append(record);
  }
  return panel;
}
