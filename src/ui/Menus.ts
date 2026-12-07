import type { MidnightEngine, PhotoSettings, SessionOptions } from '../game/EngineAPI';
import { achievements, careerLevel, CHALLENGES, levelThreshold, UPGRADE_NAMES, upgradePrice } from '../game/Career';
import { RUN_MODES, type RunMode } from '../game/Run';
import { ACTIONS, type Action } from '../input/InputManager';
import { GRAPHICS_PRESETS, HANDLING_LABELS, HANDLING_MODES, type QualityLevel, type UserSettings } from '../core/Settings';
import { BODY_KITS, BUMPERS, DECALS, FINISHES, LIVERIES, SPOILERS, WHEEL_DESIGNS, statRatings, type CustomizationConfig, type PerformanceUpgrades } from '../vehicles/Customization';
import { BIOMES, type BiomeId } from '../world/Biomes';

const TABS = ['Drive', 'Garage', 'Dealership', 'Career', 'Challenges', 'Settings'] as const;
type Tab = typeof TABS[number];
const GARAGE_TABS = ['Paint', 'Wheels', 'Body', 'Graphics', 'Lights', 'Tuning'] as const;
type GarageTab = typeof GARAGE_TABS[number];
const ACTION_LABELS: Record<Action, string> = {
  accelerate: 'Accelerate', brake: 'Brake / reverse', steerLeft: 'Steer left', steerRight: 'Steer right',
  handbrake: 'Handbrake / drift', nitro: 'Nitro', jump: 'Jump', camera: 'Change camera',
  reset: 'Reset car', pause: 'Pause', lookBack: 'Look behind',
};
const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Space: 'Space', Escape: 'Esc', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
};
const keyName = (code: string) => KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '');
const cap = (val: string) => val.replace(/(^|-)(\w)/g, (_, separator: string, initial: string) => (separator ? ' ' : '') + initial.toUpperCase());
const num = (n: number) => Math.round(n).toLocaleString();
const cr = (n: number) => `${num(n)} CR`;
const km = (m: number) => `${(m / 1000).toFixed(2)} km`;
const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const paintSwatches = ['#1f4fd8', '#b52e33', '#d4dadf', '#d16a36', '#2b343a', '#728d79', '#8d78ad', '#d9b465'];
const carClasses = { tuner: 'Tuner', drift: 'Drift', supercar: 'Supercar', muscle: 'Muscle', traffic: 'Traffic' };

function select(name: string, key: string, current: string, entries: (string | [string, string])[], data = 'part'): string {
  return `<label class="form-row"><span>${name}</span><select data-${data}="${key}">${entries.map((entry) => {
    const [value, label] = typeof entry === 'string' ? [entry, cap(entry)] : entry;
    return `<option value="${value}" ${current === value ? 'selected' : ''}>${label}</option>`;
  }).join('')}</select></label>`;
}

function color(name: string, key: keyof CustomizationConfig, value: string): string {
  return `<label class="form-row"><span>${name}</span><input type="color" data-part="${key}" value="${value}"></label>`;
}

function button(label: string, action: string, primary = false, disabled = false): string {
  return `<button type="button" class="button ${primary ? 'primary' : ''}" data-act="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export class Menus {
  private readonly shell = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly notice = document.createElement('div');
  private readonly viewport = document.createElement('div');
  private tab: Tab = 'Drive';
  private garageTab: GarageTab = 'Paint';
  private mode: RunMode = 'endless';
  private dealerIndex = 0;
  private weather = 'dynamic';
  private traffic = '1';
  private environment = '';
  private pauseSettings = false;
  private noticeTimer = 0;

  private readonly engine: MidnightEngine;

  constructor(engine: MidnightEngine, parent: HTMLElement) {
    this.engine = engine;
    this.shell.className = 'dashboard';
    this.overlay.className = 'overlay';
    this.viewport.className = 'showroom-input';
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute('aria-label', 'Vehicle preview. Drag or use arrow keys to rotate. Scroll to zoom.');
    this.notice.className = 'menu-notice';
    this.notice.setAttribute('role', 'status');
    parent.append(this.viewport, this.shell, this.overlay, this.notice);
    this.shell.addEventListener('click', this.onClick);
    this.overlay.addEventListener('click', this.onClick);
    this.shell.addEventListener('change', this.onChange);
    this.overlay.addEventListener('change', this.onChange);
    this.overlay.addEventListener('input', this.onInput);
    this.shell.addEventListener('input', this.onInput);
    engine.events.on('state:change', ({ state, prev }) => {
      if (state === 'menu') {
        this.tab = 'Drive';
        this.engine.resetShowroomView();
      }
      if (state === 'paused' && prev !== 'photo') this.pauseSettings = false;
      this.refresh();
    });
    this.bindPreview();
    this.refresh();
  }

  private bindPreview(): void {
    let start: { x: number; y: number } | null = null;
    this.viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      this.viewport.setPointerCapture(event.pointerId);
      this.viewport.classList.add('dragging');
    });
    this.viewport.addEventListener('pointermove', (event) => {
      if (!start) return;
      this.engine.orbitShowroom((start.x - event.clientX) * 0.009, (event.clientY - start.y) * 0.004);
      start.x = event.clientX;
      start.y = event.clientY;
    });
    this.viewport.addEventListener('lostpointercapture', () => {
      start = null;
      this.viewport.classList.remove('dragging');
    });
    this.viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.engine.orbitShowroom(0, 0, Math.sign(event.deltaY) * 0.48);
    }, { passive: false });
    this.viewport.addEventListener('keydown', (event) => {
      const offset = { ArrowUp: [0, -0.08], ArrowDown: [0, 0.08], ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0] }[event.code];
      if (!offset) return;
      event.preventDefault();
      this.engine.orbitShowroom(offset[0], offset[1]);
    });
  }

  private refresh(): void {
    const state = this.engine.state;
    this.shell.hidden = state !== 'menu';
    this.viewport.hidden = state !== 'menu' || !['Drive', 'Garage', 'Dealership'].includes(this.tab);
    this.overlay.hidden = state !== 'paused' && state !== 'photo' && state !== 'results';
    this.overlay.classList.toggle('photo-overlay', state === 'photo');
    if (state === 'menu') this.renderDashboard();
    if (state === 'paused') this.renderPause();
    if (state === 'photo') this.renderPhoto();
    if (state === 'results') this.renderResults();
  }

  private renderDashboard(): void {
    const save = this.engine.getSave();
    const level = careerLevel(save.career.xp);
    const car = this.engine.getVehicles().find(({ id }) => id === this.engine.getVehicleId())!;
    let content: string;
    switch (this.tab) {
      case 'Drive': content = this.renderDrive(); break;
      case 'Garage': content = this.renderGarage(); break;
      case 'Dealership': content = this.renderDealership(); break;
      case 'Career': content = this.renderCareer(); break;
      case 'Challenges': content = this.renderChallenges(); break;
      case 'Settings': content = `<section class="wide-panel"><h1>Settings</h1>${this.settings(false)}</section>`; break;
    }
    const stage = ['Drive', 'Garage', 'Dealership'].includes(this.tab);
    const entered = this.shell.dataset.page !== this.tab;
    this.shell.dataset.page = this.tab;
    this.shell.innerHTML = `
      <header class="topbar">
        <button class="wordmark" data-tab="Drive" aria-label="Midnight Unlimited home"><i aria-hidden="true"></i><span>MIDNIGHT <small>// UNLIMITED</small></span></button>
        <nav aria-label="Main menu">${TABS.map((tab) => `<button data-tab="${tab}" ${this.tab === tab ? 'aria-current="page"' : ''}>${tab}</button>`).join('')}</nav>
        <div class="account" aria-label="Career balance"><span class="level-label">LVL ${String(level).padStart(2, '0')}</span><b>${num(save.career.credits)} <small>CR</small></b></div>
      </header>
      <main class="menu-content ${stage ? 'stage-content' : 'wide-content'}">${content}</main>
      ${stage ? `<footer class="stage-footer"><div class="active-car"><span class="micro">${this.tab === 'Dealership' ? 'Dealership' : 'Active vehicle'}</span><strong>${this.tab === 'Dealership' ? this.engine.getVehicles()[this.dealerIndex].name : car.name}</strong></div><div class="view-controls"><button class="text-button" data-act="rotate-left" aria-label="Rotate car left">‹</button><span>Drag to orbit</span><button class="text-button" data-act="rotate-right" aria-label="Rotate car right">›</button><button class="text-button reset-view" data-act="reset-view">Reset view</button></div></footer>` : ''}
    `;
    if (entered && !save.settings.reducedMotion) {
      this.shell.querySelector('.menu-content > section')?.animate([{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
    }
    if (stage) this.engine.previewVehicle(this.tab === 'Dealership' ? this.engine.getVehicles()[this.dealerIndex].id : car.id);
  }

  private renderDrive(): string {
    const mode = RUN_MODES[this.mode];
    return `<section class="drive-panel">
      <div class="hero-kicker"><i></i> NIGHT RACING</div>
      <h1 class="hero-title">MIDNIGHT<span>// UNLIMITED</span></h1>
      <div class="drive-selector">
        ${select('Game mode', 'mode', this.mode, Object.entries(RUN_MODES).map(([id, data]) => [id, data.name]), 'run')}
        <p>${mode.detail}</p>
        ${this.mode !== 'endless' && this.mode !== 'custom' && this.mode !== 'zen' ? `<p class="target-line">${mode.target}</p>` : ''}
        ${this.mode === 'custom' ? `<div class="custom-options">
          ${select('Weather', 'weather', this.weather, ['dynamic', 'clear', 'rain'], 'run')}
          ${select('Environment', 'environment', this.environment, [['', 'Mixed route'], ...Object.values(BIOMES).map((b): [string, string] => [b.id, b.name])], 'run')}
          ${select('Traffic', 'traffic', this.traffic, [['0', 'None'], ['0.5', 'Light'], ['1', 'Normal'], ['1.5', 'Heavy']], 'run')}
        </div>` : ''}
        ${button('Start drive <span aria-hidden="true">↗</span>', 'drive', true)}
      </div>
    </section>`;
  }

  private renderGarage(): string {
    const g = this.engine;
    const save = g.getSave();
    const c = g.getCustomization();
    const list = g.getVehicles().filter((v) => save.career.owned.includes(v.id));
    let body: string;
    switch (this.garageTab) {
      case 'Paint':
        body = `<div class="swatches" aria-label="Paint presets">${paintSwatches.map((hex) => `<button aria-label="Paint ${hex}" aria-pressed="${c.primaryColor === hex}" data-paint="${hex}" style="--swatch:${hex}"></button>`).join('')}</div>
          ${color('Paint color', 'primaryColor', c.primaryColor)}${color('Accent color', 'secondaryColor', c.secondaryColor)}
          ${select('Finish', 'finish', c.finish, FINISHES)}`;
        break;
      case 'Wheels':
        body = select('Rims', 'wheelDesign', c.wheelDesign, WHEEL_DESIGNS.map((v, i) => [v, ['Five-spoke', 'Mesh', 'Deep dish', 'Turbine', 'Split six'][i]])) +
          color('Wheel color', 'wheelColor', c.wheelColor);
        break;
      case 'Body':
        body = select('Body kit', 'bodyKit', c.bodyKit, BODY_KITS) + select('Front bumper', 'bumper', c.bumper, BUMPERS) +
          select('Spoiler', 'spoiler', c.spoiler, SPOILERS.map((v): string | [string, string] => v === 'gtwing' ? [v, 'GT wing'] : v)) +
          `<label class="form-row"><span>Window tint</span><input type="range" min="0" max="1" step="0.02" data-part="windowTint" value="${c.windowTint}"></label>`;
        break;
      case 'Graphics':
        body = select('Livery', 'livery', c.livery, LIVERIES) + select('Door decal', 'decal', c.decal, DECALS.map((v): string | [string, string] => v === 'number' ? [v, 'Race number 07'] : v)) +
          color('Livery color', 'secondaryColor', c.secondaryColor);
        break;
      case 'Lights':
        body = color('Headlights', 'headlightColor', c.headlightColor) + color('Underglow color', 'underglow', c.underglow ?? '#39c4f8') +
          `<label class="form-row"><span>Underglow</span><input type="checkbox" data-part="glowToggle" ${c.underglow ? 'checked' : ''}></label>`;
        break;
      case 'Tuning':
        body = `<div class="upgrade-list">${(Object.keys(UPGRADE_NAMES) as (keyof PerformanceUpgrades)[]).map((key) => {
          const current = c.performance[key];
          const price = upgradePrice(current);
          return `<div><span>${UPGRADE_NAMES[key]} <small>${current}/3</small></span>${button(price ? cr(price) : 'Maxed', `upgrade:${key}`, false, !price || save.career.credits < price)}</div>`;
        }).join('')}</div>`;
        break;
    }
    return `<section class="side-panel"><h1>Garage</h1>
      ${select('Collection', 'car', g.getVehicleId(), list.map((v) => [v.id, v.name]), 'garage')}
      <div class="subnav" aria-label="Customization categories">${GARAGE_TABS.map((item) => `<button data-garage-tab="${item}" aria-pressed="${item === this.garageTab}">${item}</button>`).join('')}</div>
      <div class="part-options">${body}</div>
      <div class="spec-line"><span>Top speed <b>${num(g.getStats().topSpeed * 3.6)} km/h</b></span><span>Power-to-weight <b>${(g.getStats().accel / g.getStats().mass * 1000).toFixed(1)}</b></span></div>
    </section>`;
  }

  private renderDealership(): string {
    const g = this.engine;
    const list = g.getVehicles();
    const car = list[this.dealerIndex];
    const career = g.getSave().career;
    const owned = career.owned.includes(car.id);
    const open = careerLevel(career.xp) >= car.unlockLevel;
    const ratings = statRatings(g.getStats(car.id));
    const cost = owned ? 'Select car' : !open ? `Unlocks at level ${car.unlockLevel}` : career.credits < car.price ? `Requires ${cr(car.price)}` : `Buy for ${cr(car.price)}`;
    return `<section class="side-panel"><h1>Dealership</h1>
      <div class="dealer-nav">
        <button class="text-button" data-act="prev-car" aria-label="Previous car">‹</button>
        <div><div class="micro">${carClasses[car.archetype]} · ${this.dealerIndex + 1} / ${list.length}</div><h2>${car.name}</h2></div>
        <button class="text-button" data-act="next-car" aria-label="Next car">›</button>
      </div>
      <p>${car.description}</p>
      <div class="ratings">${Object.entries(ratings).map(([name, rating]) => `<div><span>${cap(name)}</span><meter min="0" max="1" value="${rating}" aria-label="${name}"></meter></div>`).join('')}</div>
      ${!owned ? `<div class="spec-line"><span>Price <b>${cr(car.price)}</b></span><span>Required level <b>${car.unlockLevel}</b></span></div>` : ''}
      ${button(owned && car.id === g.getVehicleId() ? 'Active car' : cost, owned ? 'select-car' : 'buy-car', true, (owned && car.id === g.getVehicleId()) || (!owned && (!open || career.credits < car.price)))}
    </section>`;
  }

  private renderCareer(): string {
    const { stats, career } = this.engine.getSave();
    const level = careerLevel(career.xp);
    const next = levelThreshold(level + 1);
    const xpBase = levelThreshold(level);
    const records = Object.entries(career.records) as [RunMode, number][];
    return `<section class="wide-panel"><h1>Career</h1>
      <div class="level-progress"><span>Level ${level}</span><progress value="${career.xp - xpBase}" max="${next - xpBase}"></progress><small>${num(career.xp)} / ${num(next)} XP</small></div>
      <div class="stat-grid">${[
        ['Total distance', km(stats.totalDistance)], ['Best score', num(stats.bestScore)], ['Top speed', `${num(stats.bestTopSpeedKmh)} km/h`],
        ['Finishes', num(career.runs)], ['Sprint wins', num(career.wins)], ['Credits earned', cr(career.earned)],
      ].map(([label, value]) => `<div><span class="micro">${label}</span><b>${value}</b></div>`).join('')}</div>
      ${records.length ? `<h2>Personal records</h2><div class="list-grid">${records.map(([mode, value]) => `<article><h3>${RUN_MODES[mode].name}</h3><b>${mode === 'time' || mode === 'sprint' ? time(value) : mode === 'stunt' ? `${value.toFixed(2)} s` : `${num(value)} pts`}</b></article>`).join('')}</div>` : ''}
      <h2>Achievements</h2><div class="list-grid">${achievements(career, stats.totalDistance).map((a) => `<article><h3>${a.name}</h3><p>${a.detail}</p><progress value="${Math.min(a.goal, a.value)}" max="${a.goal}" aria-label="${a.name} progress"></progress><span class="micro">${a.value >= a.goal ? 'Achieved' : `${num(Math.floor(a.value))} / ${num(a.goal)}`}</span></article>`).join('')}</div>
    </section>`;
  }

  private renderChallenges(): string {
    const completed = this.engine.getSave().career.challenges;
    return `<section class="wide-panel"><h1>Challenges</h1><div class="list-grid challenge-grid">${CHALLENGES.map((c) => `
      <article><span class="micro">${RUN_MODES[c.mode].name}</span><h2>${c.name}</h2><p>${c.detail}</p><div class="challenge-end"><b>${completed.includes(c.id) ? 'Completed' : `+${cr(c.reward)}`}</b>${button(completed.includes(c.id) ? 'Replay' : 'Start challenge', `challenge:${c.id}`)}</div></article>`
    ).join('')}</div></section>`;
  }

  private settings(inRun: boolean): string {
    const g = this.engine;
    const s = g.getSettings();
    const toggle = (key: keyof UserSettings, label: string) => `<label class="form-row"><span>${label}</span><input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''}></label>`;
    const range = (key: keyof UserSettings, label: string, min = 0, max = 1) => `<label class="form-row"><span>${label}</span><input type="range" data-setting="${key}" min="${min}" max="${max}" step="0.05" value="${s[key]}"></label>`;
    return `<div class="settings-grid">
      <div><h2>Display</h2>
        ${select('Graphics quality', 'quality', s.quality, Object.keys(GRAPHICS_PRESETS), 'setting')}
        ${select('Speed units', 'units', s.units, [['kmh', 'km/h'], ['mph', 'mph']], 'setting')}
        ${range('resolutionScale', 'Resolution scale', 0.5, 1.5)}
        ${toggle('adaptiveResolution', 'Adaptive resolution')}${toggle('shadows', 'Shadows')}
        ${toggle('bloom', 'Bloom')}${toggle('reflections', 'Reflections')}${toggle('showFps', 'Show FPS')}
      </div><div><h2>Sound & motion</h2>
        ${range('masterVolume', 'Master volume')}${range('engineVolume', 'Engine volume')}${range('effectsVolume', 'Effects volume')}
        ${range('cameraShake', 'Camera shake')}${range('cameraDistance', 'Camera distance', 0.8, 1.3)}${toggle('reducedMotion', 'Reduced motion')}
        <h2>Handling</h2>
        ${select('Handling preset', 'handling', s.handling, HANDLING_MODES.map((m) => [m, HANDLING_LABELS[m]]), 'setting')}
        <h2>Save data</h2>
        ${button('Export save', 'export-save')}
        ${inRun ? '<p>Return to the garage to import a save.</p>' : `<label class="button file-button">Import save <input type="file" accept=".json,application/json" data-import></label><p>Importing replaces your current save.</p>`}
      </div><div class="bindings"><h2>Keyboard controls</h2>
        ${ACTIONS.map((a) => `<div class="form-row"><span>${ACTION_LABELS[a]}</span><button class="button key" data-bind="${a}">${g.input.bindings[a].map(keyName).join(' / ') || 'Unbound'}</button></div>`).join('')}
        ${button('Reset controls', 'reset-keys')}
        <h2>Controller</h2><p>Triggers to drive, left stick to steer. A drifts, B boosts, Y jumps, X switches camera. Bumpers look behind, Back resets and Start pauses.</p>
      </div></div>`;
  }

  private renderPause(): void {
    this.overlay.innerHTML = this.pauseSettings ? `<section class="dialog wide-dialog"><h1>Settings</h1>
      ${this.settings(true)}${button('Back to pause', 'back-pause', true)}</section>` :
      `<section class="dialog"><div class="hero-kicker"><i></i>${RUN_MODES[this.engine.getRun().mode].name}</div>
        <h1>Paused</h1><div class="dialog-actions">
        ${button('Resume drive', 'resume', true)}${button('Restart', 'restart')}${button('Photo mode', 'photo')}
        ${button('Settings', 'pause-settings')}${button('End run', 'end-run')}
        </div></section>`;
  }

  private renderPhoto(): void {
    const ranges: [keyof PhotoSettings, string, number, number, number, number][] = [
      ['angle', 'Orbit', -180, 180, 1, 138], ['elevation', 'Height', 3, 65, 1, 15],
      ['distance', 'Distance', 3.6, 22, 0.2, 7], ['fov', 'Lens', 25, 75, 1, 42],
    ];
    this.overlay.innerHTML = `<section class="photo-panel"><div><h1>Photo mode</h1><p>Frame the shot and save it as a PNG.</p></div>
      <div class="photo-sliders">${ranges.map(([key, name, min, max, step, value]) => `<label class="form-row"><span>${name}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-photo="${key}"></label>`).join('')}</div>
      <div class="dialog-actions">${button('Save PNG', 'capture', true)}${button('Back', 'close-photo')}</div></section>`;
  }

  private renderResults(): void {
    const r = this.engine.getResult();
    if (!r) return;
    const title = r.remaining === null ? 'Drive complete' : r.mode === 'sprint' && r.success ? 'Race won' : r.success ? 'Target met' : 'Run ended';
    const goal = r.mode === 'stunt' ? `${r.progress.toFixed(2)} s airtime` : r.mode === 'drift' ? `${num(r.progress)} pts drift` : time(r.elapsed);
    this.overlay.innerHTML = `<section class="dialog result-dialog">
      <div class="hero-kicker"><i></i>${RUN_MODES[r.mode].name}</div><h1>${title}</h1>
      <div class="stat-grid">${[['Distance', km(r.distance || r.progress)], ['Score', num(r.score)], [r.mode === 'sprint' ? 'Position' : 'Run', r.mode === 'sprint' ? `${r.place} / 4 · ${goal}` : goal], ['Top speed', `${num(r.topSpeedKmh)} km/h`]].map(([key, val]) => `<div><span class="micro">${key}</span><b>${val}</b></div>`).join('')}</div>
      <div class="result-reward">+${cr(r.credits)} <span>+${num(r.xp)} XP</span></div>
      <div class="dialog-actions">${button('Drive again', 'restart', true)}${button('Return to garage', 'menu')}</div></section>`;
  }

  private start(mode: RunMode, challengeId?: string): void {
    const options: SessionOptions = { mode, challengeId };
    if (mode === 'custom') {
      options.biome = this.environment ? this.environment as BiomeId : undefined;
      options.trafficDensity = Number(this.traffic);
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
    }
    this.engine.input.cancelCapture();
    this.tab = tab;
    this.refresh();
    this.shell.querySelector<HTMLButtonElement>(`nav [data-tab="${tab}"]`)?.focus({ preventScroll: true });
  }

  private onClick = (event: Event): void => {
    const control = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!control) return;
    const d = control.dataset;
    const g = this.engine;
    if (d.tab) { this.setTab(d.tab as Tab); return; }
    if (d.garageTab) {
      this.garageTab = d.garageTab as GarageTab;
      this.renderDashboard();
      this.shell.querySelector<HTMLButtonElement>(`[data-garage-tab="${this.garageTab}"]`)?.focus();
      return;
    }
    if (d.paint) {
      g.applyCustomization({ primaryColor: d.paint });
      this.renderDashboard();
      this.shell.querySelector<HTMLButtonElement>(`[data-paint="${d.paint}"]`)?.focus();
      return;
    }
    if (d.bind) {
      const action = d.bind as Action;
      control.textContent = 'Press a key';
      g.input.captureNextKey((code) => {
        if (code !== 'Escape') {
          g.input.rebind(action, code);
          g.saveBindings();
        }
        this.refresh();
        const root = g.state === 'menu' ? this.shell : this.overlay;
        root.querySelector<HTMLButtonElement>(`[data-bind="${action}"]`)?.focus();
      });
      return;
    }
    const [action, value] = (d.act ?? '').split(':');
    const selected = g.getVehicles()[this.dealerIndex];
    switch (action) {
      case 'drive': this.start(this.mode); break;
      case 'challenge': {
        const challenge = CHALLENGES.find(({ id }) => id === value);
        if (challenge) this.start(challenge.mode, challenge.id);
        break;
      }
      case 'rotate-left': g.orbitShowroom(-0.36, 0); break;
      case 'rotate-right': g.orbitShowroom(0.36, 0); break;
      case 'reset-view': g.resetShowroomView(); break;
      case 'prev-car':
      case 'next-car': {
        const count = g.getVehicles().length;
        this.dealerIndex = (this.dealerIndex + (action === 'next-car' ? 1 : -1) + count) % count;
        this.renderDashboard();
        this.shell.querySelector<HTMLButtonElement>(`[data-act="${action}"]`)?.focus();
        break;
      }
      case 'buy-car':
        if (g.buyVehicle(selected.id)) { this.notify(`${selected.name} added to your garage`); this.renderDashboard(); }
        break;
      case 'select-car': g.setVehicle(selected.id); this.renderDashboard(); break;
      case 'upgrade':
        if (g.buyUpgrade(value as keyof PerformanceUpgrades)) { this.notify('Upgrade installed'); this.renderDashboard(); }
        break;
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'menu': g.toMenu(); break;
      case 'end-run': g.finishRun(); break;
      case 'photo': g.openPhoto(); break;
      case 'close-photo': g.closePhoto(); break;
      case 'pause-settings': this.pauseSettings = true; this.renderPause(); break;
      case 'back-pause': g.input.cancelCapture(); this.pauseSettings = false; this.renderPause(); break;
      case 'reset-keys': g.input.cancelCapture(); g.input.resetBindings(); g.saveBindings(); this.refresh(); break;
      case 'export-save': download(new Blob([g.exportSave()], { type: 'application/json' }), 'midnight-save.json'); break;
      case 'capture':
        void g.capturePhoto().then((blob) => { download(blob, `midnight-${Date.now()}.png`); this.notify('Photo saved'); })
          .catch(() => this.notify('The photo could not be saved'));
        break;
    }
  };

  private onInput = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.photo) this.engine.updatePhoto({ [input.dataset.photo]: Number(input.value) });
    else if (input.dataset.setting && input.type === 'range') this.engine.updateSettings({ [input.dataset.setting]: Number(input.value) });
    else if (input.dataset.part && (input.type === 'range' || input.type === 'color')) {
      this.engine.applyCustomization({ [input.dataset.part]: input.type === 'range' ? Number(input.value) : input.value });
    }
  };

  private onChange = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    const d = input.dataset;
    const g = this.engine;
    if (d.run === 'mode') {
      this.mode = input.value as RunMode;
      this.renderDashboard();
      this.shell.querySelector<HTMLSelectElement>('[data-run="mode"]')?.focus();
    }
    if (d.run === 'weather') this.weather = input.value;
    if (d.run === 'traffic') this.traffic = input.value;
    if (d.run === 'environment') this.environment = input.value;
    if (d.garage === 'car') {
      g.setVehicle(input.value);
      this.renderDashboard();
      this.shell.querySelector<HTMLSelectElement>('[data-garage="car"]')?.focus();
    }
    if (d.part) {
      if (d.part === 'glowToggle') {
        const glow = this.shell.querySelector<HTMLInputElement>('[data-part="underglow"]')!;
        g.applyCustomization({ underglow: input.checked ? glow.value : null });
      } else {
        g.applyCustomization({ [d.part]: input.type === 'range' ? Number(input.value) : input.value });
        if (d.part === 'underglow') this.shell.querySelector<HTMLInputElement>('[data-part="glowToggle"]')!.checked = true;
      }
    }
    if (d.setting === 'quality') { g.setQuality(input.value as QualityLevel); this.refresh(); }
    else if (d.setting && input.type !== 'range') g.updateSettings({ [d.setting]: input.type === 'checkbox' ? input.checked : input.value });
    if (d.import !== undefined && input.files?.[0]) {
      const file = input.files[0];
      void file.text().then((raw) => { g.importSave(raw); this.refresh(); this.notify('Save imported'); })
        .catch(() => { input.value = ''; this.notify('Choose a valid Midnight save file'); });
    }
  };
}
