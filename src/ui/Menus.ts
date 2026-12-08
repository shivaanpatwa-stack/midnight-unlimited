import type { MidnightEngine, SessionOptions, ShowroomView } from '../game/EngineAPI';
import { careerLevel, CHALLENGES } from '../game/Career';
import { RUN_MODES, type ModeCategory, type RunMode } from '../game/Run';
import type { Action } from '../input/InputManager';
import { DIFFICULTY_ASSISTS, TRAFFIC_DENSITIES, type AiDifficulty, type DrivingAssists, type DrivingDifficulty, type QualityLevel, type TrafficDensity, type UserSettings } from '../core/Settings';
import type { CustomizationConfig, PerformanceUpgrades, WheelDesign } from '../vehicles/Customization';
import type { BiomeId } from '../world/Biomes';
import { GarageStudio, type GarageTab } from './GarageStudio';
import { careerScreen, challengeScreen, dealership, difficultyHelp, handlingHelp, home, modes, settings } from './MenuScreens';
import { button, cr, download, icon, iconButton, km, num, range, time } from './Presentation';

const TABS = ['Drive', 'Modes', 'Garage', 'Dealership', 'Career', 'Challenges', 'Settings'] as const;
type Tab = typeof TABS[number];
const VIEWS: Record<GarageTab, ShowroomView> = { Paint: 'paint', Wheels: 'wheels', Body: 'body', Graphics: 'graphics', Lights: 'lights', Tuning: 'tuning' };
const ARROWS: Record<string, [number, number, number?]> = {
  ArrowUp: [0, -0.08], ArrowDown: [0, 0.08], ArrowLeft: [-0.17, 0], ArrowRight: [0.17, 0],
  Equal: [0, 0, -0.55], Minus: [0, 0, 0.55],
};

export class Menus {
  private readonly engine: MidnightEngine;
  private readonly shell = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly notice = document.createElement('div');
  private readonly viewport = document.createElement('div');
  private readonly veil = document.createElement('div');
  private readonly confirmation = document.createElement('dialog');
  private readonly garage: GarageStudio;
  private tab: Tab = 'Drive';
  private returnTab: Tab = 'Drive';
  private careerTab: 'overview' | 'achievements' = 'overview';
  private mode: RunMode = 'endless';
  private dealerIndex = 0;
  private bodyView: 'body' | 'front' = 'body';
  private compare = false;
  private weather = 'dynamic';
  private traffic: TrafficDensity | '' = '';
  private environment = '';
  private modeGroup: ModeCategory = 'free';
  private modeDifficulty: AiDifficulty | '' = '';
  private track = 0;
  private rivalId = '';
  private arcade: 'daily' | 'shuffle' = 'daily';
  private pauseSettings = false;
  private photoHidden = false;
  private noticeTimer = 0;
  private purchase: (() => void) | null = null;
  private purchaseTrigger = '';

  constructor(engine: MidnightEngine, parent: HTMLElement) {
    this.engine = engine;
    this.garage = new GarageStudio(engine);
    this.shell.className = 'menu-shell';
    this.overlay.className = 'overlay';
    this.viewport.className = 'showroom-input';
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute('role', 'region');
    this.viewport.setAttribute('aria-label', 'Vehicle preview. Drag or use arrow keys to orbit. Scroll or use plus and minus to zoom.');
    this.veil.className = 'launch-veil';
    this.veil.setAttribute('aria-hidden', 'true');
    this.notice.className = 'menu-notice';
    this.notice.setAttribute('role', 'status');
    this.confirmation.className = 'purchase-dialog';
    this.confirmation.setAttribute('aria-labelledby', 'purchase-title');
    parent.append(this.viewport, this.shell, this.overlay, this.veil, this.notice, this.confirmation);
    for (const root of [this.shell, this.overlay]) {
      root.addEventListener('click', this.onClick);
      root.addEventListener('change', this.onChange);
      root.addEventListener('input', this.onInput);
    }
    this.confirmation.addEventListener('click', this.onClick);
    this.confirmation.addEventListener('close', () => {
      this.purchase = null;
      if (!this.confirmation.open) this.focus(this.purchaseTrigger);
    });
    engine.events.on('state:change', ({ state, prev }) => {
      engine.input.cancelCapture();
      this.confirmation.close();
      if (state === 'menu') {
        this.tab = this.returnTab;
        this.returnTab = 'Drive';
        this.engine.resetShowroomView();
      }
      if (state === 'paused' && prev !== 'photo') this.pauseSettings = false;
      if (state === 'photo') this.photoHidden = false;
      this.refresh();
      if (state === 'playing' && (prev === 'menu' || prev === 'results')) this.launchTransition();
      if (state === 'paused' || state === 'photo' || state === 'results') this.overlay.querySelector<HTMLButtonElement>('button.primary')?.focus();
    });
    this.bindPreview();
    this.refresh();
  }

  private bindPreview(): void {
    let pointer: { id: number; x: number; y: number } | null = null;
    this.viewport.addEventListener('pointerdown', (event) => {
      if (pointer || event.button !== 0) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.viewport.setPointerCapture(event.pointerId);
      this.viewport.classList.add('dragging');
    });
    this.viewport.addEventListener('pointermove', (event) => {
      if (pointer?.id !== event.pointerId) return;
      this.engine.orbitShowroom((pointer.x - event.clientX) * 0.009, (event.clientY - pointer.y) * 0.004);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    });
    this.viewport.addEventListener('lostpointercapture', () => {
      pointer = null;
      this.viewport.classList.remove('dragging');
    });
    this.viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.engine.orbitShowroom(0, 0, Math.sign(event.deltaY) * 0.48);
    }, { passive: false });
    this.viewport.addEventListener('keydown', (event) => {
      const offset = ARROWS[event.code];
      if (!offset) return;
      event.preventDefault();
      this.engine.orbitShowroom(...offset);
    });
  }

  private refresh(focus?: string): void {
    const state = this.engine.state;
    const stage = state === 'menu' && (this.tab === 'Drive' || this.tab === 'Garage' || this.tab === 'Dealership');
    this.shell.hidden = state !== 'menu';
    this.viewport.hidden = !stage;
    this.overlay.hidden = state !== 'paused' && state !== 'photo' && state !== 'results';
    this.overlay.dataset.state = state;
    if (state === 'menu') this.renderMenu();
    if (state === 'paused') this.renderPause();
    if (state === 'photo') this.renderPhoto();
    if (state === 'results') this.renderResults();
    if (focus) this.focus(focus);
  }

  private focus(selector: string): void {
    if (!selector) return;
    const root = this.engine.state === 'menu' ? this.shell : this.overlay;
    root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }

  private renderMenu(): void {
    const g = this.engine;
    const save = g.getSave();
    const level = careerLevel(save.career.xp);
    const car = g.getVehicles().find(({ id }) => id === g.getVehicleId())!;
    const stage = this.tab === 'Drive' || this.tab === 'Garage' || this.tab === 'Dealership';
    const entered = this.shell.dataset.page !== this.tab;
    const scroll = entered ? 0 : this.shell.querySelector('.menu-content')?.scrollTop ?? 0;
    const previousPanel = this.shell.querySelector('.stage-panel');
    const panelScroll = entered ? 0 : previousPanel?.scrollTop ?? 0;
    const modeScroll = this.shell.querySelector('.mode-list')?.scrollLeft ?? 0;
    let content: string;
    switch (this.tab) {
      case 'Drive': content = home(g); break;
      case 'Modes': content = modes({
        group: this.modeGroup, mode: this.mode, environment: this.environment, weather: this.weather, traffic: this.traffic,
        defaultTraffic: save.settings.trafficDensity, difficulty: this.modeDifficulty, defaultDifficulty: save.settings.aiDifficulty,
        track: this.track, rivalId: this.rivalId, arcade: this.arcade, career: save.career,
      }); break;
      case 'Garage': content = this.garage.render(); break;
      case 'Dealership': content = dealership(g, this.dealerIndex, this.compare); break;
      case 'Career': content = careerScreen(g, this.careerTab); break;
      case 'Challenges': content = challengeScreen(g); break;
      case 'Settings': content = `<section class="wide-panel"><header class="section-heading"><h1>Settings</h1></header>${settings(g, false)}</section>`; break;
    }
    this.shell.dataset.page = this.tab;
    this.viewport.dataset.page = this.tab;
    this.shell.innerHTML = `<header class="topbar">
      <button class="wordmark" data-tab="Drive" aria-label="Midnight Unlimited home"><i aria-hidden="true"></i><span>MIDNIGHT<small>UNLIMITED</small></span></button>
      <nav aria-label="Main menu">${TABS.map((tab) => `<button data-tab="${tab}" ${this.tab === tab ? 'aria-current="page"' : ''}>${tab}</button>`).join('')}</nav>
      <div class="account"><span class="account-level">LVL <b>${String(level).padStart(2, '0')}</b></span><strong>${num(save.career.credits)} <small>CR</small></strong></div>
    </header>
    <main class="menu-content ${stage ? 'stage-content' : 'wide-content'}">${content}</main>
    ${stage ? `<footer class="stage-footer"><div class="stage-context">${this.tab === 'Drive' ? `<span><b>Quick drive</b><small>Endless Drive</small></span><button data-tab="Garage">${icon('wheel')} Garage ${icon('chevron')}</button>` : `<span><b>${this.tab === 'Garage' ? car.name : g.getVehicles()[this.dealerIndex].name}</b><small>${this.tab === 'Garage' ? `${this.garage.tab} view` : 'Showroom view'}</small></span>`}</div>${this.viewControls()}</footer>` : ''}`;
    this.shell.querySelector('.menu-content')!.scrollTop = scroll;
    const panel = this.shell.querySelector('.stage-panel');
    if (panel) panel.scrollTop = panelScroll;
    const modeList = this.shell.querySelector('.mode-list');
    if (modeList) {
      modeList.scrollLeft = modeScroll;
      const selected = modeList.querySelector('[aria-pressed="true"]');
      if (selected && modeList.scrollWidth > modeList.clientWidth) {
        const item = selected.getBoundingClientRect();
        const rail = modeList.getBoundingClientRect();
        if (item.left < rail.left) modeList.scrollLeft += item.left - rail.left;
        if (item.right > rail.right) modeList.scrollLeft += item.right - rail.right;
      }
    }
    const view = this.tab === 'Drive' ? 'home' : this.tab === 'Garage' ? this.garageView() : this.tab === 'Dealership' ? 'dealer' : 'hidden';
    g.setShowroomView(view);
    if (stage) g.previewVehicle(this.tab === 'Dealership' ? g.getVehicles()[this.dealerIndex].id : car.id);
    if (this.tab === 'Garage') this.garage.preview();
    else g.clearCustomizationPreview();
    if (entered) this.reveal(this.shell.querySelector('.menu-content'));
  }

  private garageView(): ShowroomView {
    return this.garage.tab === 'Body' ? this.bodyView : VIEWS[this.garage.tab];
  }

  private viewControls(): string {
    return `<div class="view-controls" role="group" aria-label="Vehicle view">
      <span>Drag to orbit</span>${iconButton('Rotate car left', 'rotate-left', 'left')}${iconButton('Rotate car right', 'rotate-right', 'chevron')}
      ${iconButton('Zoom out', 'zoom-out', 'minus')}${iconButton('Zoom in', 'zoom-in', 'plus')}${iconButton('Reset view', 'reset-view', 'rotate')}
    </div>`;
  }

  private renderPause(): void {
    this.overlay.innerHTML = this.pauseSettings ? `<section class="run-settings wide-panel" aria-label="Settings">
      <header class="section-heading"><h1>Settings</h1>${button(`${icon('back')} Back to pause`, 'back-pause')}</header>${settings(this.engine, true)}</section>` :
      `<section class="pause-panel" aria-label="Game paused"><p class="eyebrow">${RUN_MODES[this.engine.getRun().mode].name}</p>
        <h1>Paused</h1><div class="pause-actions">
        ${button(`Resume drive ${icon('drive')}`, 'resume', true)}${button(`Restart ${icon('rotate')}`, 'restart')}${button(`Photo Mode ${icon('camera')}`, 'photo')}
        ${button(`Settings ${icon('chevron')}`, 'pause-settings')}${button(`End run ${icon('flag')}`, 'end-run')}
        </div></section>`;
    this.reveal(this.overlay.firstElementChild);
  }

  private renderPhoto(): void {
    this.overlay.innerHTML = `<section class="photo-panel" aria-label="Photo Mode"><div class="photo-heading"><h1>Photo Mode</h1>${iconButton('Hide photo controls', 'hide-photo', 'minus')}</div>
      <div class="photo-sliders">${range('Orbit', 'angle', 138, -180, 180, 1, 'photo', '°')}${range('Height', 'elevation', 15, 3, 65, 1, 'photo', '°')}${range('Distance', 'distance', 7, 3.6, 22, 0.2, 'photo', ' m')}${range('Lens', 'fov', 42, 25, 75, 1, 'photo', '°')}</div>
      <div class="photo-actions">${button(`Save PNG ${icon('camera')}`, 'capture', true)}${button('Back', 'close-photo')}</div></section>
      <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <button class="button photo-restore" data-act="hide-photo" hidden>Show photo controls</button>`;
  }

  private renderResults(): void {
    const r = this.engine.getResult();
    if (!r) return;
    if (r.details) {
      // v1.2 modes: a dedicated results screen per mode.
      const table = r.table ? `<table class="result-table"><thead><tr>${r.table.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${r.table.rows.map((row, i) => `<tr${i === r.table!.highlight ? ' class="you"' : ''}>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
      this.overlay.innerHTML = `<section class="result-panel${r.table ? ' has-table' : ''}" aria-label="Run results">
        <p class="eyebrow">${icon('flag')} ${RUN_MODES[r.mode].name}</p><h1>${r.title ?? (r.success ? 'Target met' : 'Run ended')}</h1>
        <div class="stat-grid">${r.details.map(([key, val]) => `<div><span class="micro">${key}</span><b>${val}</b></div>`).join('')}</div>
        ${table}${r.record ? `<p class="result-record">${icon('flag')} ${r.record}</p>` : ''}
        <div class="result-reward"><span class="micro">Run earnings</span><strong>+${cr(r.credits)}</strong><span>+${num(r.xp)} XP</span></div>
        <div class="result-actions">${button(r.nextRound ? `Next round ${icon('drive')}` : `Drive again ${icon('drive')}`, 'restart', true)}${button(`${icon('back')} Return to garage`, 'menu')}</div></section>`;
      this.reveal(this.overlay.firstElementChild);
      return;
    }
    const title = r.remaining === null ? 'Drive complete' : r.mode === 'sprint' && r.success ? 'Race won' : r.success ? 'Target met' : 'Run ended';
    const result = r.mode === 'stunt' ? `${r.progress.toFixed(2)} s` : r.mode === 'drift' ? `${num(r.progress)} pts` : time(r.elapsed);
    const runStat = r.mode === 'stunt' ? 'Airtime' : r.mode === 'drift' ? 'Banked drift' : 'Elapsed time';
    const rows = [['Distance', km(r.distance || r.progress)], ['Score', num(r.score)], [runStat, result], ['Top speed', `${num(r.topSpeedKmh)} km/h`]];
    if (r.mode === 'sprint') rows.unshift(['Position', `${r.place} / 4`]);
    this.overlay.innerHTML = `<section class="result-panel" aria-label="Run results">
      <p class="eyebrow">${icon('flag')} ${RUN_MODES[r.mode].name}</p><h1>${title}</h1>
      <div class="stat-grid">${rows.map(([key, val]) => `<div><span class="micro">${key}</span><b>${val}</b></div>`).join('')}</div>
      <div class="result-reward"><span class="micro">Run earnings</span><strong>+${cr(r.credits)}</strong><span>+${num(r.xp)} XP</span></div>
      <div class="result-actions">${button(`Drive again ${icon('drive')}`, 'restart', true)}${button(`${icon('back')} Return to garage`, 'menu')}</div></section>`;
    this.reveal(this.overlay.firstElementChild);
  }

  private reducedMotion(): boolean {
    return this.engine.getSettings().reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private reveal(target: Element | null): void {
    if (this.reducedMotion()) return;
    target?.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.19,1,.22,1)' });
  }

  private launchTransition(): void {
    if (this.reducedMotion()) return;
    this.veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 440, easing: 'cubic-bezier(.32,.03,.38,1)' });
  }

  private start(mode: RunMode, challengeId?: string): void {
    const options: SessionOptions = { mode, challengeId };
    if (this.modeDifficulty) options.difficulty = this.modeDifficulty;
    if (mode === 'circuit') options.track = this.track;
    if (mode === 'rival' && this.rivalId) options.rivalId = this.rivalId;
    if (mode === 'arcade') options.arcade = this.arcade;
    if (mode === 'custom') {
      options.biome = this.environment ? this.environment as BiomeId : undefined;
      options.trafficDensity = this.traffic ? TRAFFIC_DENSITIES[this.traffic].scale : undefined;
      options.rain = this.weather === 'dynamic' ? undefined : this.weather === 'rain';
    }
    this.engine.startSession(options);
  }

  private notify(message: string): void {
    this.notice.textContent = message;
    this.notice.classList.add('show');
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => this.notice.classList.remove('show'), 2800);
  }

  private setTab(tab: Tab): void {
    if (tab === 'Dealership' && this.tab !== tab) {
      this.dealerIndex = Math.max(0, this.engine.getVehicles().findIndex((v) => v.id === this.engine.getVehicleId()));
      this.compare = false;
    }
    this.engine.input.cancelCapture();
    this.garage.stopContinuousEdit();
    this.tab = tab;
    this.refresh(`nav [data-tab="${tab}"]`);
  }

  private confirmPurchase(title: string, detail: string, price: number, trigger: string, purchase: () => void): void {
    if (this.confirmation.open) return;
    this.purchase = purchase;
    this.purchaseTrigger = trigger;
    this.confirmation.innerHTML = `<p class="eyebrow">Confirm purchase</p><h2 id="purchase-title">${title}</h2><p>${detail}</p>
      <div class="purchase-balance"><span>Cost <strong>${cr(price)}</strong></span><span>Balance after purchase <strong>${cr(this.engine.getSave().career.credits - price)}</strong></span></div>
      <div class="purchase-actions"><button type="button" class="button" data-act="cancel-buy" autofocus>Cancel</button>${button(`Confirm ${icon('check')}`, 'confirm-buy', true)}</div>`;
    this.confirmation.showModal();
  }

  private onClick = (event: Event): void => {
    const control = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!control || control.disabled) return;
    const d = control.dataset;
    const g = this.engine;
    if (d.tab) { this.setTab(d.tab as Tab); return; }
    if (d.group) {
      this.modeGroup = d.group as ModeCategory;
      const first = (Object.keys(RUN_MODES) as RunMode[]).find((m) => RUN_MODES[m].group === this.modeGroup);
      if (first && RUN_MODES[this.mode].group !== this.modeGroup) this.mode = first;
      this.refresh(`[data-group="${d.group}"]`);
      return;
    }
    if (d.mode) {
      this.mode = d.mode as RunMode;
      this.refresh(`[data-mode="${d.mode}"]`);
      this.reveal(this.shell.querySelector('.mode-preview-inner'));
      return;
    }
    if (d.careerTab) {
      this.careerTab = d.careerTab as typeof this.careerTab;
      this.refresh(`[data-career-tab="${d.careerTab}"]`);
      this.reveal(this.shell.querySelector('.achievement-list, .career-level'));
      return;
    }
    if (d.garageTab) {
      this.garage.stopContinuousEdit();
      this.garage.tab = d.garageTab as GarageTab;
      this.bodyView = 'body';
      this.refresh(`[data-garage-tab="${d.garageTab}"]`);
      this.reveal(this.shell.querySelector('.part-options'));
      return;
    }
    if (d.paint || d.wheel) {
      this.garage.edit(d.paint ? { primaryColor: d.paint } : { wheelDesign: d.wheel as WheelDesign });
      this.refresh(d.paint ? `[data-paint="${d.paint}"]` : `[data-wheel="${d.wheel}"]`);
      return;
    }
    if (d.bind) {
      const action = d.bind as Action;
      const buttons = control.closest('.bindings')?.querySelectorAll<HTMLButtonElement>('[data-bind]');
      buttons?.forEach((item) => { if (item.dataset.label) item.textContent = item.dataset.label; });
      control.dataset.label = control.textContent ?? '';
      control.textContent = 'Press a key';
      g.input.captureNextKey((code) => {
        if (code !== 'Escape') {
          g.input.rebind(action, code);
          g.saveBindings();
        }
        this.refresh(`[data-bind="${action}"]`);
      });
      return;
    }
    const [action, value] = (d.act ?? '').split(':');
    const selected = g.getVehicles()[this.dealerIndex];
    const target = `[data-act="${d.act}"]`;
    switch (action) {
      case 'quick-drive': this.start('endless'); break;
      case 'drive': this.start(this.mode); break;
      case 'champ-reset': g.resetChampionship(); this.refresh('[data-act="drive"]'); break;
      case 'challenge': {
        const challenge = CHALLENGES.find(({ id }) => id === value);
        if (challenge) this.start(challenge.mode, challenge.id);
        break;
      }
      case 'rotate-left': g.orbitShowroom(-0.36, 0); break;
      case 'rotate-right': g.orbitShowroom(0.36, 0); break;
      case 'zoom-in': g.orbitShowroom(0, 0, -0.6); break;
      case 'zoom-out': g.orbitShowroom(0, 0, 0.6); break;
      case 'reset-view': g.resetShowroomView(); break;
      case 'prev-car':
      case 'next-car': {
        const count = g.getVehicles().length;
        this.dealerIndex = (this.dealerIndex + (action === 'next-car' ? 1 : -1) + count) % count;
        this.refresh(target);
        this.reveal(this.shell.querySelector('.vehicle-title'));
        break;
      }
      case 'compare-car': this.compare = !this.compare; this.refresh(target); break;
      case 'buy-car':
        this.confirmPurchase(selected.name, 'Add this car to your collection.', selected.price, target, () => {
          this.notify(g.buyVehicle(selected.id) ? `${selected.name} added to your garage` : 'This car could not be purchased');
          this.refresh('[data-act="select-car"]');
        });
        break;
      case 'select-car':
        g.setVehicle(selected.id);
        this.compare = false;
        this.notify(`${selected.name} equipped`);
        this.refresh('[data-act="next-car"]');
        break;
      case 'upgrade': {
        const part = value as keyof PerformanceUpgrades;
        const upgrade = this.garage.upgrade(part);
        this.confirmPurchase(upgrade.title, upgrade.detail, upgrade.price, target, () => {
          this.notify(g.buyUpgrade(part) ? 'Upgrade installed' : 'This upgrade could not be purchased');
          this.refresh(target);
        });
        break;
      }
      case 'cancel-buy': this.confirmation.close(); break;
      case 'confirm-buy': {
        const commit = this.purchase;
        this.confirmation.close();
        commit?.();
        break;
      }
      case 'undo-part': this.garage.undo(); this.refresh(target); break;
      case 'reset-parts': this.garage.resetAppearance(); this.refresh('[data-act="undo-part"]'); break;
      case 'equip-parts':
        this.garage.equip();
        this.notify('Appearance equipped');
        this.refresh(`[data-garage-tab="${this.garage.tab}"]`);
        break;
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'menu': this.returnTab = 'Garage'; g.toMenu(); break;
      case 'end-run': g.finishRun(); break;
      case 'photo': g.openPhoto(); break;
      case 'close-photo': g.closePhoto(); break;
      case 'hide-photo': {
        this.photoHidden = !this.photoHidden;
        this.overlay.querySelector<HTMLElement>('.photo-panel')!.hidden = this.photoHidden;
        this.overlay.querySelector<HTMLElement>('.photo-frame')!.hidden = this.photoHidden;
        this.overlay.querySelector<HTMLElement>('.photo-restore')!.hidden = !this.photoHidden;
        this.focus(this.photoHidden ? '.photo-restore' : '.photo-heading button');
        break;
      }
      case 'pause-settings': this.pauseSettings = true; this.refresh('[data-act="back-pause"]'); break;
      case 'back-pause': g.input.cancelCapture(); this.pauseSettings = false; this.refresh('[data-act="resume"]'); break;
      case 'reset-keys': g.input.cancelCapture(); g.input.resetBindings(); g.saveBindings(); this.refresh(target); break;
      case 'export-save': download(new Blob([g.exportSave()], { type: 'application/json' }), 'midnight-save.json'); break;
      case 'capture':
        control.disabled = true;
        void g.capturePhoto().then((blob) => { download(blob, `midnight-${Date.now()}.png`); this.notify('Photo saved'); })
          .catch(() => this.notify('The photo could not be saved'))
          .finally(() => { control.disabled = false; });
        break;
    }
  };

  private updateDraftActions(): void {
    const status = this.shell.querySelector<HTMLElement>('[data-draft-status]')!;
    const next = this.garage.pending ? 'Live preview · equip to save' : 'Equipped appearance';
    if (status.textContent !== next) status.textContent = next;
    this.shell.querySelector<HTMLButtonElement>('[data-act="equip-parts"]')!.disabled = !this.garage.pending;
    this.shell.querySelector<HTMLButtonElement>('[data-act="undo-part"]')!.disabled = !this.garage.canUndo;
    this.shell.querySelector<HTMLButtonElement>('[data-act="reset-parts"]')!.disabled = !this.garage.canReset;
  }

  private onInput = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    const d = input.dataset;
    if (input.type === 'range') {
      const output = input.closest('label')?.querySelector('output');
      if (output) output.value = `${Math.round(Number(input.value) * Number(d.scale) * 100) / 100}${d.unit ?? ''}`;
    }
    if (d.photo) this.engine.updatePhoto({ [d.photo]: Number(input.value) });
    else if (d.setting && input.type === 'range') this.engine.updateSettings({ [d.setting]: Number(input.value) });
    else if (d.part && (input.type === 'range' || input.type === 'color')) {
      this.garage.edit({ [d.part]: input.type === 'range' ? Number(input.value) : input.value }, d.part as keyof CustomizationConfig);
      const code = input.closest('label')?.querySelector('.color-code');
      if (code) code.textContent = input.value.toUpperCase();
      if (d.part === 'primaryColor') for (const swatch of this.shell.querySelectorAll<HTMLElement>('[data-paint]')) swatch.setAttribute('aria-pressed', String(swatch.dataset.paint === input.value));
      if (d.part === 'underglow') this.shell.querySelector<HTMLInputElement>('[data-part="glowToggle"]')!.checked = true;
      this.updateDraftActions();
    }
  };

  private onChange = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    const d = input.dataset;
    const g = this.engine;
    if (d.run === 'weather') this.weather = input.value;
    if (d.run === 'traffic') this.traffic = input.value as TrafficDensity | '';
    if (d.run === 'environment') this.environment = input.value;
    if (d.run === 'difficulty') this.modeDifficulty = input.value as AiDifficulty | '';
    if (d.run === 'track') { this.track = Number(input.value) || 0; this.refresh('[data-run="track"]'); }
    if (d.run === 'rival') { this.rivalId = input.value; this.refresh('[data-run="rival"]'); }
    if (d.run === 'arcade') this.arcade = input.value === 'shuffle' ? 'shuffle' : 'daily';
    if (d.garage === 'car') {
      this.garage.stopContinuousEdit();
      g.setVehicle(input.value);
      this.refresh('[data-garage="car"]');
    }
    if (d.part) {
      if (input.type === 'range' || input.type === 'color') {
        this.onInput(event);
        this.garage.stopContinuousEdit();
      } else {
        if (d.part === 'glowToggle') {
          const glow = this.shell.querySelector<HTMLInputElement>('[data-part="underglow"]')!;
          this.garage.edit({ underglow: input.checked ? glow.value : null });
        } else {
          this.garage.edit({ [d.part]: input.value });
          if (d.part === 'bumper' || d.part === 'spoiler') {
            this.bodyView = d.part === 'bumper' ? 'front' : 'body';
            g.setShowroomView(this.bodyView);
          }
        }
        this.shell.querySelector<HTMLElement>('[data-garage-stats]')!.innerHTML = this.garage.stats();
        this.updateDraftActions();
      }
    }
    if (d.assist) {
      g.updateSettings({ assists: { ...g.getSettings().assists, [d.assist as keyof DrivingAssists]: input.checked } });
    }
    if (d.setting === 'difficulty') {
      // A difficulty preset sets assist strength and resets the switches to its defaults.
      const difficulty = input.value as DrivingDifficulty;
      g.updateSettings({ difficulty, assists: { ...DIFFICULTY_ASSISTS[difficulty] } });
      this.refresh('[data-setting="difficulty"]');
      return;
    }
    if (d.setting === 'quality') { g.setQuality(input.value as QualityLevel); this.refresh('[data-setting="quality"]'); }
    else if (d.setting && input.type !== 'range') {
      g.updateSettings({ [d.setting]: input.type === 'checkbox' ? input.checked : input.value });
      if (d.setting === 'handling') input.closest('.settings-grid')!.querySelector('[data-handling-help]')!.textContent = handlingHelp(input.value as UserSettings['handling']);
      if (d.setting === 'difficulty') input.closest('.settings-grid')!.querySelector('[data-difficulty-help]')!.textContent = difficultyHelp(input.value as DrivingDifficulty);
    }
    if (d.import !== undefined && input.files?.[0]) {
      void input.files[0].text().then((raw) => {
        g.importSave(raw);
        this.garage.clearDrafts();
        this.refresh('[data-import]');
        this.notify('Save imported');
      }).catch(() => { input.value = ''; this.notify('Choose a valid Midnight save file'); });
    }
  };
}
