import type { MidnightEngine } from '../game/EngineAPI';
import { button, icon } from './Presentation';

export class CinematicIntro {
  private readonly engine: MidnightEngine;
  private readonly preference: { get: () => boolean; set: (enabled: boolean) => void };
  private readonly dialog = document.createElement('dialog');
  private timer = 0;

  constructor(engine: MidnightEngine, parent: HTMLElement, preference: CinematicIntro['preference']) {
    this.engine = engine;
    this.preference = preference;
    this.dialog.className = 'cinematic-intro';
    this.dialog.setAttribute('aria-labelledby', 'intro-title');
    this.dialog.innerHTML = `
      <div class="intro-brand">
        <p class="eyebrow">Version 1.3</p>
        <strong id="intro-title">MIDNIGHT<span>UNLIMITED</span></strong>
        <p class="intro-edition"><i aria-hidden="true"></i>LIMIT BREAK</p>
      </div>
      <div class="intro-actions">
        ${button('Skip intro ' + icon('drive'), 'skip-intro')}
      </div>`;
    this.dialog.querySelector('[data-act="skip-intro"]')!.addEventListener('click', () => this.finish());
    this.dialog.addEventListener('cancel', (event) => { event.preventDefault(); this.finish(); });
    this.engine.events.on('state:change', ({ state }) => { if (state !== 'menu') this.finish(); });
    parent.append(this.dialog);
  }

  get enabled(): boolean { return this.preference.get(); }
  set enabled(value: boolean) { this.preference.set(value); }

  play(automatic = true): void {
    if (this.dialog.open || this.engine.state !== 'menu' || (automatic && !this.enabled)) return;
    if (this.engine.getSettings().reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.engine.setShowroomIntro(true);
    this.dialog.showModal();
    this.timer = window.setTimeout(() => this.finish(), 2250);
  }

  private finish(): void {
    if (!this.dialog.open) return;
    window.clearTimeout(this.timer);
    this.engine.setShowroomIntro(false);
    this.dialog.close();
    document.querySelector<HTMLButtonElement>('[data-act="quick-drive"]')?.focus({ preventScroll: true });
  }
}
