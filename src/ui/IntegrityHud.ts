import { displayIntegrity, SEVERITY_LABELS, type DamageSnapshot } from '../game/damage/DamageTypes';

export class IntegrityHud {
  readonly root = document.createElement('aside');
  private readonly number: HTMLElement;
  private readonly note: HTMLElement;
  private readonly hit: HTMLElement;
  private readonly meter: HTMLProgressElement;
  private readonly recovery: HTMLProgressElement;
  private hitTime = 0;
  private motion?: Animation;

  constructor() {
    this.root.className = 'hud-integrity';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Vehicle integrity');
    this.root.innerHTML = `<div class="integrity-heading"><span class="micro">Integrity <span class="integrity-hit" aria-hidden="true"></span></span><strong>100%</strong></div>
      <progress max="100" value="100" aria-label="Vehicle integrity"></progress>
      <span class="integrity-note" role="status"></span>
      <progress max="1" value="0" aria-label="Clean-driving recovery progress" hidden></progress>`;
    this.number = this.root.querySelector('strong')!;
    this.note = this.root.querySelector('.integrity-note')!;
    this.hit = this.root.querySelector('.integrity-hit')!;
    const meters = this.root.querySelectorAll<HTMLProgressElement>('progress');
    this.meter = meters[0];
    this.recovery = meters[1];
  }

  reset(): void {
    this.motion?.cancel();
    this.hitTime = 0;
    this.hit.textContent = '';
  }

  impact(amount: number, reducedMotion: boolean): void {
    if (amount < 1) return;
    this.hitTime = 0.75;
    this.hit.textContent = `−${Math.round(amount)}%`;
    this.motion?.cancel();
    if (!reducedMotion) {
      this.motion = this.root.animate([{ transform: 'translateY(-3px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    }
  }

  update(damage: Readonly<DamageSnapshot>, dt: number): void {
    this.root.hidden = !damage.enabled;
    if (!damage.enabled) return;
    this.hitTime = Math.max(0, this.hitTime - dt);
    if (!this.hitTime && this.hit.textContent) this.hit.textContent = '';

    const pct = displayIntegrity(damage.integrity);
    if (this.meter.value !== pct) {
      this.meter.value = pct;
      this.number.textContent = `${pct}%`;
    }
    if (this.root.dataset.severity !== damage.severity) this.root.dataset.severity = damage.severity;
    this.root.classList.toggle('is-recovering', damage.recoveryRate > 0);
    const stage = SEVERITY_LABELS[damage.severity];
    let status = stage;
    if (damage.recoveryRate > 0) {
      const recovery = `Recovering +${damage.recoveryRate.toFixed(1)}%/s`;
      status = damage.critical ? `Critical · ${recovery}` : recovery;
    } else if (damage.recoveryEnabled && damage.integrity < 100 && !damage.disabled) {
      status = `${stage} · drive clean to recover`;
    } else if (damage.clean.distance >= 200 && pct === 100) {
      status = `Clean streak ${(damage.clean.distance / 1000).toFixed(1)} km`;
    }
    if (this.note.textContent !== status) this.note.textContent = status;
    this.recovery.hidden = !damage.recoveryEnabled || damage.integrity >= 100 || damage.disabled;
    if (!this.recovery.hidden && this.recovery.value !== damage.recoveryProgress) this.recovery.value = damage.recoveryProgress;
  }
}
