import type { Division } from '../vehicles/VehicleDefs';
import type { MusicAction, MusicStatus } from '../audio/Music';
import { supportsSnow, type TimeOfDay, type Weather } from '../world/Atmosphere';
import type { MidnightEngine, SessionOptions, ShowroomView } from '../game/EngineAPI';
import { careerLevel, CHALLENGES, challengeAvailable } from '../game/Career';
import { CIRCUITS } from '../game/Modes';
import { isDamageIntensity, isRecoveryOption } from '../game/damage/DamageConfig';
import type { RunPreferences } from '../persistence/Storage';
import { RUN_MODES, type ModeCategory, type RunMode } from '../game/Run';
import type { Action } from '../input/InputManager';
import { DIFFICULTY_ASSISTS, TRAFFIC_DENSITIES, type AiDifficulty, type DrivingAssists, type DrivingDifficulty, type QualityLevel, type UserSettings } from '../core/Settings';
import { STUDIO_PRESETS, type CustomizationConfig, type PerformanceUpgrades, type WheelDesign } from '../vehicles/Customization';
import { GarageStudio, type GarageTab } from './GarageStudio';
import { careerScreen, dealerCars, dealership, difficultyHelp, handlingHelp, home, modes, settings, type CareerView, type DealerFilter } from './MenuScreens';
import { button, cr, download, icon, iconButton, km, num, time, toggle } from './Presentation';

import type { CinematicIntro } from './CinematicIntro';
import { photoControls, PHOTO_PRESETS } from './PhotoControls';
import { INSPECTIONS, studioControls, studioHotspot, type InspectionId } from './StudioControls';
import { STUDIO_LIGHTING_NAMES, type StudioLightingId } from '../game/StudioLighting';

const TABS = ['Drive', 'Modes', 'Career', 'Garage', 'Dealership', 'Settings'] as const;
type Tab = typeof TABS[number];
const VIEWS: Record<GarageTab, ShowroomView> = { Paint: 'paint', Wheels: 'wheels', Body: 'body', Aero: 'body', Graphics: 'graphics', Lights: 'lights', Tuning: 'tuning' };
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
  private readonly intro: CinematicIntro;
  private hotspot: HTMLElement | null = null;
  private inspection: InspectionId | null = null;
  private tab: Tab = 'Drive';
  private returnTab: Tab = 'Drive';
  private careerTab: CareerView = 'overview';
  private mode: RunMode = 'endless';
  private dealerIndex = 0;
  private dealerFilter: DealerFilter = { className: '', ownership: 'all', sort: 'catalog' };
  private bodyView: 'body' | 'front' = 'body';
  private compare = false;
  private weather: Weather = 'dynamic';
  private timeOfDay: TimeOfDay = 'midnight';
  private cycleTime = false;
  private modeGroup: ModeCategory = 'free';
  private modeDifficulty: AiDifficulty | '' = '';
  private track = 0;
  private seriesDivision: Division | '' = '';
  private rivalId = '';
  private arcade: 'daily' | 'shuffle' = 'daily';
  private pauseSettings = false;
  private photoHidden = false;
  private noticeTimer = 0;
  private purchase: (() => void) | null = null;
  private purchaseTrigger = '';
  private musicTick = 0;
  private musicOpen = false;
  private musicSignature = '';

  constructor(engine: MidnightEngine, parent: HTMLElement, intro: CinematicIntro) {
    this.intro = intro;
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
      if (state === 'paused' || state === 'photo' || state === 'results') {
        this.overlay.querySelector<HTMLButtonElement>('button.primary')?.focus({ preventScroll: true });
      }
    });
    engine.onFrame((dt) => {
      if (this.tab === 'Garage' && engine.state === 'menu') this.placeHotspot();
      this.musicTick += dt;
      if (this.musicTick < 0.24) return;
      this.musicTick = 0;
      if (this.musicOpen && (engine.state === 'menu' || engine.state === 'paused')) this.updateMusic();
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

  private musicPlayer(): string {
    const state = this.engine.getMusic();
    return `<div class="music-wrap"><button type="button" class="icon-button" data-act="music-open" title="Soundtrack"
      aria-expanded="${this.musicOpen}" aria-label="Soundtrack">${icon('music')}</button>
      <div class="music-player" role="region" aria-label="Soundtrack player" ${this.musicOpen ? '' : 'hidden'}>
        <div class="music-track"><div><strong data-music-title>${state.title}</strong><span data-music-caption>${this.musicCaption(state)}</span></div>
        <button type="button" class="music-auto" data-act="music:auto" aria-pressed="${state.auto}">Auto</button></div>
        <div class="music-controls">
          <button type="button" data-act="music:shuffle" title="Shuffle" aria-label="Shuffle" aria-pressed="${state.shuffle}">${icon('shuffle')}</button>
          ${iconButton('Previous track', 'music:previous', 'prevTrack')}
          ${iconButton(state.playing ? 'Pause music' : 'Play music', 'music:toggle', state.playing ? 'pause' : 'play')}
          ${iconButton('Next track', 'music:next', 'nextTrack')}
          <button type="button" data-act="music:repeat" title="Repeat track" aria-label="Repeat track" aria-pressed="${state.repeat}">${icon('repeat')}</button>
        </div>
      </div></div>`;
  }

  private musicCaption(state: MusicStatus): string {
    return `${state.bpm} BPM · ${state.playing ? 'Playing' : 'Paused'}`;
  }

  private updateMusic(force = false): void {
    const root = this.engine.state === 'menu' ? this.shell : this.overlay;
    const player = root.querySelector<HTMLElement>('.music-player');
    if (!player) return;
    const state = this.engine.getMusic();
    const signature = `${state.title}|${state.playing}|${state.auto}|${state.shuffle}|${state.repeat}`;
    if (!force && signature === this.musicSignature) return;
    this.musicSignature = signature;
    player.querySelector<HTMLElement>('[data-music-title]')!.textContent = state.title;
    player.querySelector<HTMLElement>('[data-music-caption]')!.textContent = this.musicCaption(state);
    const toggle = player.querySelector<HTMLButtonElement>('[data-act="music:toggle"]')!;
    toggle.innerHTML = icon(state.playing ? 'pause' : 'play');
    toggle.title = state.playing ? 'Pause music' : 'Play music';
    toggle.setAttribute('aria-label', toggle.title);
    for (const key of ['shuffle', 'repeat', 'auto'] as const) {
      player.querySelector(`[data-act="music:${key}"]`)?.setAttribute('aria-pressed', String(state[key]));
    }
  }

  private renderMenu(): void {
    const g = this.engine;
    const save = g.getSave();
    const level = careerLevel(save.career.xp);
    const upcoming = this.tab === 'Drive' ? CHALLENGES.find((event) =>
      !save.career.challenges.includes(event.id) && challengeAvailable(save.career, event)) : undefined;
    const car = g.getVehicles().find(({ id }) => id === g.getVehicleId())!;
    const stage = this.tab === 'Drive' || this.tab === 'Garage' || this.tab === 'Dealership';
    const entered = this.shell.dataset.page !== this.tab;
    const scroll = entered ? 0 : this.shell.querySelector('.menu-content')?.scrollTop ?? 0;
    const previousPanel = this.shell.querySelector('.stage-panel');
    const panelScroll = entered ? 0 : previousPanel?.scrollTop ?? 0;
    const modeScroll = this.shell.querySelector('.mode-list')?.scrollLeft ?? 0;
    const showroomCars = this.tab === 'Dealership' ? dealerCars(g, this.dealerFilter) : [];
    this.dealerIndex = this.tab === 'Dealership' ? Math.min(this.dealerIndex, Math.max(0, showroomCars.length - 1)) : this.dealerIndex;
    const dealerCar = showroomCars[this.dealerIndex];
    let content: string;
    switch (this.tab) {
      case 'Drive': content = home(g); break;
      case 'Modes': content = modes({
        group: this.modeGroup, mode: this.mode, weather: this.weather, timeOfDay: this.timeOfDay, cycleTime: this.cycleTime,
        defaultTraffic: save.settings.trafficDensity, difficulty: this.modeDifficulty, defaultDifficulty: save.settings.aiDifficulty,
        track: this.track, seriesDivision: this.seriesDivision, rivalId: this.rivalId, arcade: this.arcade, career: save.career,
        custom: save.preferences.customRun, defaultDrivingDifficulty: save.settings.difficulty,
      }); break;
      case 'Garage':
        content = this.garage.render() + studioControls(save.preferences.studioLighting, this.inspection)
          + studioHotspot(this.inspection ?? this.defaultInspection());
        break;
      case 'Dealership': content = dealership(g, showroomCars, this.dealerIndex, this.compare, this.dealerFilter); break;
      case 'Career': content = careerScreen(g, this.careerTab); break;
      case 'Settings': content = `<section class="wide-panel"><header class="section-heading"><h1>Settings</h1></header>${settings(g, false)}<section class="intro-settings"><h2>Opening cinematic</h2>
        ${toggle('Play intro on startup', 'enabled', this.intro.enabled, 'intro')}
        ${button('Replay intro ' + icon('play'), 'replay-intro', false, this.reducedMotion())}</section></section>`; break;
    }
    this.shell.dataset.page = this.tab;
    this.viewport.dataset.page = this.tab;
    this.shell.innerHTML = `<header class="topbar">
      <button class="wordmark" data-tab="Drive" aria-label="Midnight Unlimited home"><i aria-hidden="true"></i><span>MIDNIGHT<small>UNLIMITED</small></span></button>
      <nav aria-label="Main menu">${TABS.map((tab) => `<button data-tab="${tab}" ${this.tab === tab ? 'aria-current="page"' : ''}>${tab === 'Modes' ? 'Events' : tab}</button>`).join('')}</nav>
      <div class="account"><span class="account-level">LVL <b>${String(level).padStart(2, '0')}</b></span><strong>${num(save.career.credits)} <small>CR</small></strong>${this.musicPlayer()}</div>
    </header>
    <main class="menu-content ${stage ? 'stage-content' : 'wide-content'}">${content}</main>
    ${stage ? `<footer class="stage-footer"><div class="stage-context">${this.tab === 'Drive' ? `<span><b>Quick drive</b><small>Endless Drive</small></span><button ${upcoming ? `data-act="challenge:${upcoming.id}"` : 'data-tab="Modes"'}>${icon('flag')} ${upcoming ? `Next · ${upcoming.name}` : 'Browse events'} ${icon('chevron')}</button>` : `<span><b>${this.tab === 'Garage' ? car.name : dealerCar?.name ?? 'Collection'}</b><small>${this.tab === 'Garage' ? `${this.garage.tab} view` : 'Showroom view'}</small></span>`}</div>${this.viewControls()}</footer>` : ''}`;
    this.hotspot = this.shell.querySelector<HTMLElement>('.studio-hotspot');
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
    const view = this.tab === 'Drive' ? 'home' : this.tab === 'Garage' ? this.inspection ? INSPECTIONS[this.inspection][2] : this.garageView() : this.tab === 'Dealership' ? 'dealer' : 'hidden';
    g.setShowroomLighting(this.tab === 'Garage' ? save.preferences.studioLighting : 'dark');
    g.setShowroomView(view);
    if (stage) g.previewVehicle(this.tab === 'Dealership' ? dealerCar?.id ?? car.id : car.id);
    if (this.tab === 'Garage') this.garage.preview();
    else g.clearCustomizationPreview();
    if (entered) this.reveal(this.shell.querySelector('.menu-content'));
  }

  private garageView(): ShowroomView {
    return this.garage.tab === 'Body' || this.garage.tab === 'Aero' ? this.bodyView : VIEWS[this.garage.tab];
  }

  private defaultInspection(): InspectionId {
    if (this.garage.tab === 'Lights') return 'lights';
    if (this.garage.tab === 'Wheels') return 'wheels';
    if (this.garage.tab === 'Body' || this.garage.tab === 'Aero') return this.bodyView;
    return 'paint';
  }

  private placeHotspot(): void {
    const pin = this.hotspot;
    if (!pin) return;
    const point = this.engine.getShowroomHotspot();
    if (pin.hidden !== !point.visible) pin.hidden = !point.visible;
    if (!point.visible) return;
    const position = `translate(${Math.round(point.x * innerWidth)}px, ${Math.round(point.y * innerHeight)}px)`;
    if (pin.style.transform !== position) pin.style.transform = position;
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
    if (!this.pauseSettings) this.overlay.querySelector('.pause-panel')?.insertAdjacentHTML('afterbegin', this.musicPlayer());
    this.reveal(this.overlay.firstElementChild);
  }

  private renderPhoto(): void {
    this.overlay.innerHTML = photoControls(this.engine.getPhoto());
  }

  private renderResults(): void {
    const r = this.engine.getResult();
    if (!r) return;
    const progression = r.promotion ? `<p class="result-record">${icon('trophy')} Promoted to ${r.promotion}</p>` : '';
    const table = r.table ? `<table class="result-table"><thead><tr>${r.table.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${r.table.rows.map((row, i) => `<tr${i === r.table!.highlight ? ' class="you"' : ''}>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
    const title = r.title ?? (r.remaining === null ? 'Drive complete' : r.mode === 'sprint' && r.success ? 'Race won' : r.success ? 'Target met' : 'Run ended');
    const result = r.mode === 'stunt' ? `${r.progress.toFixed(2)} s` : r.mode === 'drift' ? `${num(r.progress)} pts` : time(r.elapsed);
    const runStat = r.mode === 'stunt' ? 'Airtime' : r.mode === 'drift' ? 'Banked drift' : 'Elapsed time';
    const rows = r.details ? [...r.details] : [['Distance', km(r.distance)], ['Score', num(r.score)], [runStat, result], ['Top speed', `${num(r.topSpeedKmh)} km/h`]];
    if (!r.details && r.mode === 'sprint') rows.unshift(['Position', `${r.place} / 4`]);
    if (r.disabled && !rows.some(([label]) => label === 'Score')) rows.push(['Score', num(r.score)]);
    if (r.damage?.enabled) {
      const damage = r.damage;
      rows.push(['Integrity', `${damage.final}%`], ['Collisions', num(damage.collisions)]);
      if (damage.bestClean >= 500) rows.push(['Clean streak', `${km(damage.bestClean)}${damage.cleanRecord ? ' · record' : ''}`]);
      if (damage.flawlessBonus) rows.push(['Flawless bonus', `+${cr(damage.flawlessBonus)}`]);
    }
    const outcome = r.disabled ? 'disabled' : r.success ? 'success' : 'complete';
    const restart = r.nextRound ? 'Next round' : r.disabled ? 'Restart' : 'Drive again';
    this.overlay.innerHTML = `<section class="result-panel${r.table ? ' has-table' : ''}" data-outcome="${outcome}" aria-label="Run results">
      <p class="eyebrow">${icon('flag')} ${RUN_MODES[r.mode].name}${r.disabled ? ' · Vehicle disabled' : ''}</p><h1>${title}</h1>
      <div class="stat-grid">${rows.map(([key, val]) => `<div><span class="micro">${key}</span><b>${val}</b></div>`).join('')}</div>
      ${table}${progression}${r.record ? `<p class="result-record">${icon('flag')} ${r.record}</p>` : ''}
      <div class="result-reward"><span class="micro">Run earnings</span><strong>+${cr(r.credits)}</strong><span>+${num(r.xp)} XP</span></div>
      <div class="result-actions">${button(`${restart} ${icon('drive')}`, 'restart', true)}${button(`${icon('back')} Return to menu`, 'menu-home')}</div></section>`;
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
    if (mode !== 'custom' && this.modeDifficulty) options.difficulty = this.modeDifficulty;
    if (mode === 'circuit') options.track = this.track;
    if (mode === 'championship') options.seriesDivision = challengeId === 'crown-run' ? 'legend' : this.seriesDivision || undefined;
    if (mode === 'rival' && this.rivalId) options.rivalId = this.rivalId;
    if (mode === 'arcade') options.arcade = this.arcade;
    if (mode === 'zen' || mode === 'circuit') {
      const biome = mode === 'circuit' ? CIRCUITS[this.track].biome : 'coastal';
      options.weather = this.weather === 'snow' && !supportsSnow(biome) ? 'dynamic' : this.weather;
      options.timeOfDay = this.timeOfDay;
      options.cycleTime = this.cycleTime;
    }
    if (mode === 'custom') {
      const run = this.engine.getSave().preferences.customRun;
      options.biome = run.environment || undefined;
      options.weather = run.weather === 'snow' && !supportsSnow(options.biome) ? 'dynamic' : run.weather;
      options.timeOfDay = run.timeOfDay;
      options.cycleTime = run.cycleTime;
      options.trafficDensity = run.traffic ? TRAFFIC_DENSITIES[run.traffic].scale : undefined;
      options.drivingDifficulty = run.drivingDifficulty || undefined;
      options.damage = { intensity: run.damage, recovery: run.recovery };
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
      this.dealerIndex = Math.max(0, dealerCars(this.engine, this.dealerFilter).findIndex((v) => v.id === this.engine.getVehicleId()));
      this.compare = false;
    }
    this.engine.input.cancelCapture();
    this.garage.stopContinuousEdit();
    if (this.tab !== tab) this.inspection = null;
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
    if (d.act === 'music-open') {
      this.musicOpen = !this.musicOpen;
      control.setAttribute('aria-expanded', String(this.musicOpen));
      control.parentElement!.querySelector<HTMLElement>('.music-player')!.hidden = !this.musicOpen;
      this.updateMusic(true);
      return;
    }
    if (d.act?.startsWith('music:')) { g.musicAction(d.act.slice(6) as MusicAction); this.updateMusic(true); return; }
    if (g.state !== 'playing') g.playMenuSound();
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
      this.inspection = null;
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
    const selected = this.tab === 'Dealership' ? dealerCars(g, this.dealerFilter)[this.dealerIndex] : undefined;
    const target = `[data-act="${d.act}"]`;
    switch (action) {
      case 'quick-drive': this.start('endless'); break;
      case 'drive': this.start(this.mode); break;
      case 'champ-reset': g.resetChampionship(); this.refresh('[data-act="drive"]'); break;
      case 'career-event':
        this.tab = 'Modes';
        this.mode = value as RunMode;
        this.modeGroup = 'career';
        this.refresh('[data-act="drive"]');
        break;
      case 'challenge': {
        const challenge = CHALLENGES.find(({ id }) => id === value);
        if (challenge && challengeAvailable(g.getSave().career, challenge)) this.start(challenge.mode, challenge.id);
        break;
      }
      case 'rotate-left': g.orbitShowroom(-0.36, 0); break;
      case 'rotate-right': g.orbitShowroom(0.36, 0); break;
      case 'zoom-in': g.orbitShowroom(0, 0, -0.6); break;
      case 'zoom-out': g.orbitShowroom(0, 0, 0.6); break;
      case 'reset-view': g.resetShowroomView(); break;
      case 'inspect':
        if (Object.hasOwn(INSPECTIONS, value)) {
          this.inspection = value as InspectionId;
          this.refresh(target);
          g.resetShowroomView();
        }
        break;
      case 'hotspot': {
        const details = control.parentElement!.querySelector<HTMLElement>('#studio-inspection')!;
        details.hidden = !details.hidden;
        control.setAttribute('aria-expanded', String(!details.hidden));
        break;
      }
      case 'replay-intro':
        this.setTab('Drive');
        this.intro.play(false);
        break;
      case 'reset-dealer':
        this.dealerFilter = { className: '', ownership: 'all', sort: 'catalog' };
        this.dealerIndex = 0;
        this.refresh('[data-dealer="className"]');
        break;
      case 'prev-car':
      case 'next-car': {
        const count = dealerCars(g, this.dealerFilter).length;
        if (!count) break;
        this.dealerIndex = (this.dealerIndex + (action === 'next-car' ? 1 : -1) + count) % count;
        this.refresh(target);
        this.reveal(this.shell.querySelector('.vehicle-title'));
        break;
      }
      case 'compare-car': this.compare = !this.compare; this.refresh(target); break;
      case 'buy-car':
        if (!selected) break;
        this.confirmPurchase(selected.name, 'Add this car to your collection.', selected.price, target, () => {
          this.notify(g.buyVehicle(selected.id) ? `${selected.name} added to your garage` : 'This car could not be purchased');
          this.refresh('[data-act="select-car"]');
        });
        break;
      case 'select-car':
        if (!selected) break;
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
      case 'equip-parts': {
        const price = this.garage.quote.price;
        const equip = () => {
          this.notify(this.garage.equip() ? 'Appearance equipped' : 'The selected look could not be equipped');
          this.refresh(`[data-garage-tab="${this.garage.tab}"]`);
        };
        if (price > 0) this.confirmPurchase('Equip this look?', 'Purchase the new parts shown on your car.', price, target, equip);
        else equip();
        break;
      }
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'menu': this.returnTab = 'Garage'; g.toMenu(); break;
      case 'menu-home': this.returnTab = 'Drive'; g.toMenu(); break;
      case 'end-run': g.finishRun(); break;
      case 'photo': g.openPhoto(); break;
      case 'close-photo': g.closePhoto(); break;
      case 'photo-preset':
        if (Object.hasOwn(PHOTO_PRESETS, value)) {
          g.updatePhoto(PHOTO_PRESETS[value as keyof typeof PHOTO_PRESETS]);
          this.renderPhoto();
          this.focus(target);
        }
        break;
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
    const next = this.garage.status;
    if (status.textContent !== next) status.textContent = next;
    this.shell.querySelector<HTMLButtonElement>('[data-act="equip-parts"]')!.disabled = !this.garage.canEquip;
    this.shell.querySelector<HTMLElement>('[data-equip-label]')!.textContent = this.garage.equipLabel;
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
    if (d.photo) this.engine.updatePhoto({ [d.photo]: Number(input.value) }, false);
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
    if (d.photo) g.updatePhoto({ [d.photo]: Number(input.value) });
    if (d.intro === 'enabled') this.intro.enabled = input.checked;
    if (d.photoAspect && ['sensor', 'wide', 'square'].includes(input.value)) {
      const aspect = input.value as ReturnType<MidnightEngine['getPhoto']>['aspect'];
      g.updatePhoto({ aspect });
      this.overlay.querySelector<HTMLElement>('.photo-matte')!.dataset.aspect = aspect;
    }
    if (d.studioPreset && Object.hasOwn(STUDIO_LIGHTING_NAMES, input.value)) {
      const studioLighting = input.value as StudioLightingId;
      g.updatePreferences({ studioLighting });
      g.setShowroomLighting(studioLighting);
    }
    if (d.dealerModel) {
      const index = dealerCars(g, this.dealerFilter).findIndex((car) => car.id === input.value);
      if (index >= 0) {
        this.dealerIndex = index;
        this.refresh('[data-dealer-model]');
      }
    }
    if (d.dealer === 'sort' || d.dealer === 'ownership' || d.dealer === 'className') {
      this.dealerFilter[d.dealer] = input.value;
      this.dealerIndex = 0;
      this.compare = false;
      this.refresh(`[data-dealer="${d.dealer}"]`);
    }
    if (d.run && this.mode === 'custom') {
      this.setCustomOption(d.run, input.value);
      return;
    }
    if (d.run === 'weather') this.weather = input.value as Weather;
    if (d.run === 'timeOfDay') this.timeOfDay = input.value as TimeOfDay;
    if (d.run === 'cycleTime') this.cycleTime = input.value === 'cycle';
    if (d.run === 'difficulty') this.modeDifficulty = input.value as AiDifficulty | '';
    if (d.run === 'seriesDivision') {
      this.seriesDivision = input.value as Division | '';
      this.refresh('[data-run="seriesDivision"]');
    }
    if (d.run === 'track') { this.track = Number(input.value) || 0; this.refresh('[data-run="track"]'); }
    if (d.run === 'rival') { this.rivalId = input.value; this.refresh('[data-run="rival"]'); }
    if (d.run === 'arcade') this.arcade = input.value === 'shuffle' ? 'shuffle' : 'daily';
    if (d.studio === 'preset' && Object.hasOwn(STUDIO_PRESETS, input.value)) {
      this.garage.edit(STUDIO_PRESETS[input.value]);
      this.refresh('[data-studio="preset"]');
    }
    if (d.garage === 'car') {
      this.garage.stopContinuousEdit();
      g.setVehicle(input.value);
      this.refresh('[data-garage="car"]');
    }
    if (d.part) {
      if (d.part === 'hood' || d.part === 'splitter') { this.bodyView = 'front'; this.inspection = null; }
      if (d.part === 'diffuser' || d.part === 'exhaust' || d.part === 'spoiler') { this.bodyView = 'body'; this.inspection = null; }
      if (input.type === 'range' || input.type === 'color') {
        this.onInput(event);
        this.garage.stopContinuousEdit();
      } else {
        if (d.part === 'glowToggle') {
          const glow = this.shell.querySelector<HTMLInputElement>('[data-part="underglow"]')!;
          this.garage.edit({ underglow: input.checked ? glow.value : null });
        } else {
          this.garage.edit({ [d.part]: input.value });
          if (d.part === 'bumper') this.bodyView = 'front';
          if (this.garage.tab === 'Body' || this.garage.tab === 'Aero') g.setShowroomView(this.bodyView);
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

  private setCustomOption(key: string, value: string): void {
    const run = { ...this.engine.getSave().preferences.customRun };
    switch (key) {
      case 'environment':
        run.environment = value as RunPreferences['environment'];
        if (run.weather === 'snow' && !supportsSnow(run.environment || undefined)) run.weather = 'dynamic';
        break;
      case 'weather': run.weather = value as Weather; break;
      case 'timeOfDay': run.timeOfDay = value as TimeOfDay; break;
      case 'cycleTime': run.cycleTime = value === 'cycle'; break;
      case 'traffic': run.traffic = value as RunPreferences['traffic']; break;
      case 'drivingDifficulty': run.drivingDifficulty = value as RunPreferences['drivingDifficulty']; break;
      case 'damage': if (isDamageIntensity(value)) run.damage = value; break;
      case 'recovery': if (isRecoveryOption(value)) run.recovery = value; break;
      default: return;
    }
    this.engine.updatePreferences({ customRun: run });
    if (key === 'damage' || key === 'environment') this.refresh(`[data-run="${key}"]`);
  }
}
