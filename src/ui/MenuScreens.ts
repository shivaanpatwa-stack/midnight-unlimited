import { achievements, careerLevel, CHALLENGES, levelThreshold } from '../game/Career';
import type { MidnightEngine } from '../game/EngineAPI';
import { RUN_MODES, type RunMode } from '../game/Run';
import { GRAPHICS_PRESETS, HANDLING_LABELS, HANDLING_MODES, TRAFFIC_DENSITIES, type TrafficDensity, type UserSettings } from '../core/Settings';
import { ACTIONS, type Action } from '../input/InputManager';
import { BIOMES } from '../world/Biomes';
import { statRatings } from '../vehicles/Customization';
import { button, cap, cr, icon, iconButton, km, modeImage, modeVisuals, num, range, select, specifications, time, toggle } from './Presentation';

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
const classNames = { tuner: 'Tuner', drift: 'Drift', supercar: 'Supercar', muscle: 'Muscle', traffic: 'Traffic' };
const trafficOptions = Object.entries(TRAFFIC_DENSITIES).map(([key, { label, scale }]): [string, string] =>
  [key, scale === 0 ? label : `${label} (${Math.round(scale * 100)}%)`]);

export function home(engine: MidnightEngine): string {
  const car = engine.getVehicles().find(({ id }) => id === engine.getVehicleId())!;
  return `<section class="home-hero">
    <h1>MIDNIGHT<span><i aria-hidden="true"></i>UNLIMITED</span></h1>
    <p>Own the road after dark.</p>
    <div class="home-actions">${button(`Drive now ${icon('drive')}`, 'quick-drive', true)}<button class="button" data-tab="Modes">Choose mode ${icon('grid')}</button></div>
  </section>
  <div class="home-model"><span class="micro">Active vehicle</span><strong>${car.name}</strong><span>${classNames[car.archetype]} class</span></div>`;
}

export function modes(mode: RunMode, environment: string, weather: string, traffic: TrafficDensity | '', defaultTraffic: TrafficDensity): string {
  const selected = RUN_MODES[mode];
  const visual = modeVisuals[mode];
  return `<section class="mode-page">
    <div class="section-heading"><h1>Game modes</h1></div>
    <div class="mode-layout">
      <div class="mode-list" aria-label="Game modes">${(Object.keys(RUN_MODES) as RunMode[]).map((id) => `
        <button class="mode-choice" data-mode="${id}" aria-pressed="${id === mode}">
          <img src="${modeImage(id)}" alt="" width="96" height="56"><span><strong>${RUN_MODES[id].name}</strong><small class="micro">${RUN_MODES[id].category}</small></span>${icon('chevron')}
        </button>`).join('')}</div>
      <div class="mode-preview" data-mode-preview="${mode}" style="--mode-position:${visual.position}">
        <img class="mode-image" src="${modeImage(mode)}" alt="" fetchpriority="high">
        <div class="mode-preview-inner">
          <p class="eyebrow">${selected.category} <span> / </span> ${visual.route}</p><h2>${selected.name}</h2><p>${selected.detail}</p>
          ${mode === 'custom' ? `<div class="custom-options">
            ${select('Environment', 'environment', environment, [['', 'Mixed route'], ...Object.values(BIOMES).map((b): [string, string] => [b.id, b.name])], 'run')}
            ${select('Weather', 'weather', weather, ['dynamic', 'clear', 'rain'], 'run')}
            ${select('Traffic', 'traffic', traffic, [['', `Use settings (${TRAFFIC_DENSITIES[defaultTraffic].label})`], ...trafficOptions], 'run')}
          </div>` : `<p class="mode-objective">${icon('flag')} ${selected.target}</p>`}
          ${button(`Start drive ${icon('drive')}`, 'drive', true)}
        </div>
      </div>
    </div>
  </section>`;
}

export function dealership(g: MidnightEngine, index: number, compare: boolean): string {
  const cars = g.getVehicles();
  const car = cars[index];
  const career = g.getSave().career;
  const active = cars.find(({ id }) => id === g.getVehicleId())!;
  const selected = active.id === car.id;
  const owned = career.owned.includes(car.id);
  const open = careerLevel(career.xp) >= car.unlockLevel;
  const affordable = career.credits >= car.price;
  const stats = g.getStats(car.id);
  const ratings = statRatings(stats);
  const reference = statRatings(g.getStats(active.id));
  const action = selected ? 'Equipped' : owned ? 'Equip car' : !open ? `Unlocks at level ${car.unlockLevel}` : affordable ? 'Buy car' : 'Insufficient credits';
  return `<section class="stage-panel dealer-panel">
    <h1 class="eyebrow">Dealership</h1>
    <div class="dealer-index"><span class="micro">${classNames[car.archetype]} / ${String(index + 1).padStart(2, '0')} of ${String(cars.length).padStart(2, '0')}</span><div>${iconButton('Previous car', 'prev-car', 'left')}${iconButton('Next car', 'next-car', 'chevron')}</div></div>
    <h2 class="vehicle-title">${car.name}</h2><p class="vehicle-description">${car.description}</p>
    <div class="dealer-specs">${specifications(stats).map(([label, value]) => `<div><span class="micro">${label}</span><strong>${value}</strong></div>`).join('')}</div>
    <button class="compare-toggle" data-act="compare-car" aria-pressed="${compare}" ${selected ? 'disabled' : ''}><i></i>Compare with ${active.name}</button>
    <div class="ratings" ${compare && !selected ? 'data-compare' : ''}>${Object.entries(ratings).map(([label, value]) => `<div class="rating-row"><span>${cap(label)}</span><div class="rating-track" role="meter" aria-label="${cap(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(value * 100)}"><i style="--value:${value}"></i>${compare && !selected ? `<em style="--ref:${reference[label as keyof typeof reference]}" title="${active.name}"></em>` : ''}</div><b>${Math.round(value * 100)}</b></div>`).join('')}</div>
    ${compare && !selected ? `<p class="compare-legend micro"><i></i>${active.name} marker</p>` : ''}
    <div class="dealer-price"><span>${owned ? 'In your collection' : open ? 'Available at your level' : `${icon('lock')} Requires level ${car.unlockLevel}`}</span><strong>${owned ? 'Owned' : cr(car.price)}</strong></div>
    ${button(`${action}${!selected && (owned || open && affordable) ? icon('drive') : ''}`, owned ? 'select-car' : 'buy-car', true, selected || (!owned && (!open || !affordable)))}
  </section>`;
}

export function careerScreen(engine: MidnightEngine, view: 'overview' | 'achievements'): string {
  const { stats, career } = engine.getSave();
  const level = careerLevel(career.xp);
  const next = levelThreshold(level + 1);
  const xpBase = levelThreshold(level);
  const records = Object.entries(career.records) as [RunMode, number][];
  const medals = achievements(career, stats.totalDistance);
  return `<section class="wide-panel career-page">
    <header class="section-heading"><h1>Career</h1><div class="subnav" aria-label="Career sections"><button data-career-tab="overview" aria-pressed="${view === 'overview'}">Overview</button><button data-career-tab="achievements" aria-pressed="${view === 'achievements'}">Achievements</button></div></header>
    ${view === 'overview' ? `<div class="career-level"><div><span class="eyebrow">Driver level</span><strong>${String(level).padStart(2, '0')}</strong></div><div><span>Progress to level ${level + 1}</span><progress value="${career.xp - xpBase}" max="${next - xpBase}" aria-label="Experience toward next level"></progress><small class="micro">${num(career.xp)} / ${num(next)} XP</small></div></div>
    <div class="stat-grid">${[
      ['Total distance', km(stats.totalDistance)], ['Best score', num(stats.bestScore)], ['Top speed', `${num(stats.bestTopSpeedKmh)} km/h`],
      ['Finishes', num(career.runs)], ['Sprint wins', num(career.wins)], ['Credits earned', cr(career.earned)],
    ].map(([label, value]) => `<div><span class="micro">${label}</span><b>${value}</b></div>`).join('')}</div>
    <div class="record-list"><h2>Personal records</h2>${records.length ? records.map(([mode, value]) => `<div><span>${RUN_MODES[mode].name}</span><b>${mode === 'time' || mode === 'sprint' ? time(value) : mode === 'stunt' ? `${value.toFixed(2)} s` : `${num(value)} pts`}</b></div>`).join('') : '<p>Complete a timed or scored event to set your first record.</p>'}</div>` :
    `<div class="achievement-summary"><h2>Achievements</h2><span class="micro">${medals.filter((a) => a.value >= a.goal).length} of ${medals.length} earned</span></div><div class="achievement-list">${medals.map((a) => {
      const earned = a.value >= a.goal;
      return `<article class="achievement${earned ? ' earned' : ''}"><div class="medal-icon">${icon(earned ? 'trophy' : 'lock')}</div><div><h3>${a.name}</h3><p>${a.detail}</p></div><progress value="${Math.min(a.goal, a.value)}" max="${a.goal}" aria-label="${a.name} progress"></progress><span class="micro">${earned ? 'Earned' : `${num(Math.floor(a.value))} / ${num(a.goal)}`}</span></article>`;
    }).join('')}</div>`}
  </section>`;
}

export function challengeScreen(engine: MidnightEngine): string {
  const completed = engine.getSave().career.challenges;
  return `<section class="wide-panel"><header class="section-heading"><h1>Challenges</h1><span class="micro">${completed.length} of ${CHALLENGES.length} completed</span></header><div class="challenge-list">${CHALLENGES.map((c) => `
    <article class="challenge"><img src="${modeImage(c.mode)}" alt=""><div class="challenge-copy"><span class="eyebrow">${RUN_MODES[c.mode].name}</span><h2>${c.name}</h2><p>${c.detail}</p></div><div class="challenge-end"><b>${completed.includes(c.id) ? 'Completed' : `+${cr(c.reward)}`}</b>${button(`${completed.includes(c.id) ? 'Replay' : 'Start challenge'} ${icon('drive')}`, `challenge:${c.id}`)}</div></article>
  `).join('')}</div></section>`;
}

export function settings(g: MidnightEngine, inRun: boolean): string {
  const s = g.getSettings();
  const switcher = (key: keyof UserSettings, label: string) => toggle(label, key, !!s[key], 'setting');
  const slider = (key: keyof UserSettings, label: string, min = 0, max = 1, multiplier = false) => range(label, key, Number(s[key]), min, max, 0.05, 'setting', multiplier ? '×' : '%', multiplier ? 1 : 100);
  return `<div class="settings-grid">
    <div><h2>Display</h2>
      ${select('Graphics quality', 'quality', s.quality, Object.keys(GRAPHICS_PRESETS), 'setting')}
      ${select('Speed units', 'units', s.units, [['kmh', 'km/h'], ['mph', 'mph']], 'setting')}
      ${slider('resolutionScale', 'Resolution scale', 0.5, 1.5, true)}
      ${switcher('adaptiveResolution', 'Adaptive resolution')}${switcher('shadows', 'Shadows')}${switcher('bloom', 'Bloom')}${switcher('reflections', 'Reflections')}${switcher('showFps', 'Show FPS')}
      <h2>Sound</h2>${slider('masterVolume', 'Master volume')}${slider('engineVolume', 'Engine volume')}${slider('effectsVolume', 'Effects volume')}
    </div><div><h2>Handling</h2>
      ${select('Handling preset', 'handling', s.handling, HANDLING_MODES.map((m) => [m, HANDLING_LABELS[m]]), 'setting')}
      <p class="setting-help" data-handling-help>${handlingHelp(s.handling)}</p>
      <h2>Camera & motion</h2>${slider('cameraDistance', 'Camera distance', 0.8, 1.3, true)}${slider('cameraShake', 'Camera shake')}${switcher('reducedMotion', 'Reduced motion')}
      <h2>Traffic</h2>${select('Traffic density', 'trafficDensity', s.trafficDensity, trafficOptions, 'setting')}
      <p class="setting-help">Used for Endless Drive and Custom Runs that follow Settings.</p>
      <h2>Save data</h2>
      ${button('Export save', 'export-save')}
      ${inRun ? '<p>Return to the main menu to import a save.</p>' : `<label class="button file-button">Import save <input type="file" aria-label="Import save" accept=".json,application/json" data-import></label><p>Importing replaces your current save.</p>`}
    </div><div class="bindings"><h2>Keyboard controls</h2>
      ${ACTIONS.map((a) => `<div class="form-row"><span>${ACTION_LABELS[a]}</span><button class="button key" data-bind="${a}">${g.input.bindings[a].map(keyName).join(' / ') || 'Unbound'}</button></div>`).join('')}
      ${button('Reset controls', 'reset-keys')}
      <h2>Controller</h2><p>Triggers drive, left stick steers. A drifts, B boosts, Y jumps, X switches camera. Bumpers look behind, Back resets, Start pauses.</p>
    </div></div>`;
}

export function handlingHelp(mode: UserSettings['handling']): string {
  if (mode === 'grip') return 'More stability through corners and a quicker drift recovery.';
  if (mode === 'drift') return 'Easier drift entry and longer slides while accelerating.';
  return 'Stable cornering with predictable Shift-initiated drifts.';
}
