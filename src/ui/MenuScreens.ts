import { achievements, careerLevel, CHALLENGES, levelThreshold } from '../game/Career';
import type { MidnightEngine } from '../game/EngineAPI';
import { MODE_CATEGORIES, RUN_MODES, type ModeCategory, type RunMode } from '../game/Run';
import { CHAMP_ROUNDS, CIRCUITS, RIVALS, championshipState, championshipTable, fmtTime, nextRival } from '../game/Modes';
import type { CareerData } from '../game/Career';
import { PERSONALITY_LABELS } from '../traffic/RacerAI';
import { AI_DIFFICULTIES, type AiDifficulty, DIFFICULTIES, DIFFICULTY_LABELS, GRAPHICS_PRESETS, HANDLING_LABELS, HANDLING_MODES, TRAFFIC_DENSITIES, type DrivingAssists, type TrafficDensity, type UserSettings } from '../core/Settings';
import { ACTIONS, type Action } from '../input/InputManager';
import { BIOMES } from '../world/Biomes';
import { statRatings } from '../vehicles/Customization';
import { CLASS_NAMES, getVehicleDef } from '../vehicles/VehicleDefs';
import { button, cap, cr, icon, iconButton, km, modeImage, modeVisuals, num, range, select, specifications, time, toggle } from './Presentation';

const ACTION_LABELS: Record<Action, string> = {
  accelerate: 'Accelerate', brake: 'Brake / reverse', steerLeft: 'Steer left', steerRight: 'Steer right',
  handbrake: 'Handbrake / drift', nitro: 'Nitro', jump: 'Jump', camera: 'Change camera',
  reset: 'Reset car', pause: 'Pause', lookBack: 'Look behind',
  shiftUp: 'Shift up (manual)', shiftDown: 'Shift down (manual)',
};
const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Space: 'Space', Escape: 'Esc', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
};
const keyName = (code: string) => KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '');
const trafficOptions = Object.entries(TRAFFIC_DENSITIES).map(([key, { label, scale }]): [string, string] =>
  [key, scale === 0 ? label : `${label} (${Math.round(scale * 100)}%)`]);

export function home(engine: MidnightEngine): string {
  const car = engine.getVehicles().find(({ id }) => id === engine.getVehicleId())!;
  return `<section class="home-hero">
    <h1>MIDNIGHT<span><i aria-hidden="true"></i>UNLIMITED</span></h1>
    <p>Own the road after dark.</p>
    <div class="home-actions">${button(`Drive now ${icon('drive')}`, 'quick-drive', true)}<button class="button" data-tab="Modes">Choose mode ${icon('grid')}</button></div>
  </section>
  <div class="home-model"><span class="micro">Active vehicle</span><strong>${car.name}</strong><span>${CLASS_NAMES[car.archetype]} class</span></div>`;
}

export interface ModeMenuState {
  group: ModeCategory;
  mode: RunMode;
  environment: string;
  weather: string;
  traffic: TrafficDensity | '';
  defaultTraffic: TrafficDensity;
  difficulty: AiDifficulty | '';
  defaultDifficulty: AiDifficulty;
  track: number;
  rivalId: string;
  arcade: 'daily' | 'shuffle';
  career: CareerData;
}

const DIFF_LABEL: Record<AiDifficulty, string> = { easy: 'Easy — beginner friendly', normal: 'Normal', hard: 'Hard', expert: 'Expert' };
const COMPETITIVE_AI: RunMode[] = ['sprint', 'circuit', 'elimination', 'drag', 'rival', 'championship', 'checkpoint', 'precision', 'gymkhana', 'survival'];

function recordLine(mode: RunMode, st: ModeMenuState): string {
  const rec = st.career.records;
  const fmt = (key: string, kind: 'time' | 'num' | 'place' | 'pts') => {
    const v = rec[key];
    if (v === undefined) return '';
    return kind === 'time' ? fmtTime(v) : kind === 'place' ? `P${v}` : kind === 'pts' ? `${num(v)} pts` : num(v);
  };
  const map: Partial<Record<RunMode, string>> = {
    circuit: fmt(`circuit:${st.track}`, 'time') && `Best lap ${fmt(`circuit:${st.track}`, 'time')}`,
    drag: rec.drag ? `Best ${rec.drag.toFixed(3)} s` : '', elimination: fmt('elimination', 'place') && `Best finish ${fmt('elimination', 'place')}`,
    checkpoint: fmt('checkpoint', 'num') && `${fmt('checkpoint', 'num')} checkpoints`, precision: rec.precision ? `${Math.floor(rec.precision / 100)} gates cleared` : '',
    gymkhana: fmt('gymkhana', 'pts'), survival: fmt('survival', 'time') && `${fmt('survival', 'time')} survived`,
    rival: `${st.career.rivals.length} / ${RIVALS.length} rivals beaten`, championship: `${st.career.titles} title${st.career.titles === 1 ? '' : 's'}`,
    drift: fmt('drift', 'pts'), stunt: rec.stunt ? `${rec.stunt.toFixed(2)} s airtime` : '', time: fmt('time', 'time'), sprint: fmt('sprint', 'time'),
  };
  const text = map[mode];
  return text ? `<p class="mode-record">${icon('flag')} Personal record: ${text}</p>` : '';
}

function modeOptions(mode: RunMode, st: ModeMenuState): string {
  const parts: string[] = [];
  if (mode === 'custom') {
    parts.push(select('Environment', 'environment', st.environment, [['', 'Mixed route'], ...Object.values(BIOMES).map((b): [string, string] => [b.id, b.name])], 'run'));
    parts.push(select('Weather', 'weather', st.weather, ['dynamic', 'clear', 'rain'], 'run'));
    parts.push(select('Traffic', 'traffic', st.traffic, [['', `Use settings (${TRAFFIC_DENSITIES[st.defaultTraffic].label})`], ...trafficOptions], 'run'));
  }
  if (mode === 'circuit') parts.push(select('Circuit', 'track', String(st.track), CIRCUITS.map((c, i): [string, string] => [String(i), `${c.name} · ${c.laps} laps`]), 'run'));
  if (mode === 'rival') {
    const next = nextRival(st.career);
    const open = RIVALS.filter((r) => st.career.rivals.includes(r.id) || r.id === next.id);
    const sel = open.find((r) => r.id === st.rivalId) ?? next;
    parts.push(select('Rival', 'rival', sel.id, open.map((r): [string, string] => [r.id, `${r.name} "${r.nick}"${st.career.rivals.includes(r.id) ? ' · beaten' : ' · next'}`]), 'run'));
    parts.push(`<div class="rival-card"><strong>${sel.name} "${sel.nick}"</strong><span>${PERSONALITY_LABELS[sel.personality]} · ${CLASS_NAMES[getVehicleDef(sel.car).archetype]} · ${getVehicleDef(sel.car).name}</span><p>${sel.intro}</p><span class="micro">${(sel.distance / 1000).toFixed(1)} km · ${BIOMES[sel.biome].name} · reward ${cr(sel.reward)}</span></div>`);
  }
  if (mode === 'championship') {
    const ch = championshipState(st.career);
    const table = championshipTable(ch);
    parts.push(`<div class="rival-card"><strong>${CHAMP_ROUNDS[ch.round].name}</strong><span>${CHAMP_ROUNDS[ch.round].detail}</span>
      <ol class="mini-standings">${table.map((r) => `<li${r.name === 'You' ? ' class="you"' : ''}><span>${r.name}</span><b>${r.points}</b></li>`).join('')}</ol>
      ${st.career.championship ? button(`Restart series ${icon('rotate')}`, 'champ-reset') : ''}</div>`);
  }
  if (mode === 'arcade') parts.push(select('Objectives', 'arcade', st.arcade, [['daily', "Today's daily set"], ['shuffle', 'Shuffle (random)']], 'run'));
  if (COMPETITIVE_AI.includes(mode)) parts.push(select('Difficulty', 'difficulty', st.difficulty, [['', `Use settings (${DIFF_LABEL[st.defaultDifficulty]})`], ...AI_DIFFICULTIES.map((d): [string, string] => [d, DIFF_LABEL[d]])], 'run'));
  return parts.length ? `<div class="custom-options">${parts.join('')}</div>` : '';
}

export function modes(st: ModeMenuState): string {
  const mode = st.mode;
  const selected = RUN_MODES[mode];
  const visual = modeVisuals[mode];
  const list = (Object.keys(RUN_MODES) as RunMode[]).filter((id) => RUN_MODES[id].group === st.group);
  return `<section class="mode-page">
    <div class="section-heading"><h1>Game modes</h1>
      <div class="mode-groups" role="tablist">${(Object.keys(MODE_CATEGORIES) as ModeCategory[]).map((g) => `<button role="tab" data-group="${g}" aria-selected="${g === st.group}">${MODE_CATEGORIES[g].name}</button>`).join('')}</div></div>
    <div class="mode-layout">
      <div class="mode-list" aria-label="${MODE_CATEGORIES[st.group].name}" style="--mode-rows:${Math.max(4, list.length)}">${list.map((id) => `
        <button class="mode-choice" data-mode="${id}" aria-pressed="${id === mode}">
          <img src="${modeImage(id)}" alt="" width="96" height="56"><span><strong>${RUN_MODES[id].name}</strong><small class="micro">${RUN_MODES[id].category}</small></span>${icon('chevron')}
        </button>`).join('')}</div>
      <div class="mode-preview" data-mode-preview="${mode}" style="--mode-position:${visual.position}">
        <img class="mode-image" src="${modeImage(mode)}" alt="" fetchpriority="high">
        <div class="mode-preview-inner">
          <p class="eyebrow">${selected.category} <span> / </span> ${visual.route}</p><h2>${selected.name}</h2><p>${selected.detail}</p>
          ${mode === 'custom' ? '' : `<p class="mode-objective">${icon('flag')} ${selected.target}</p>`}
          ${recordLine(mode, st)}
          ${modeOptions(mode, st)}
          ${button(`${mode === 'championship' && st.career.championship ? 'Continue series' : 'Start drive'} ${icon('drive')}`, 'drive', true)}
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
    <div class="dealer-index"><span class="micro">${CLASS_NAMES[car.archetype]} / ${String(index + 1).padStart(2, '0')} of ${String(cars.length).padStart(2, '0')}</span><div>${iconButton('Previous car', 'prev-car', 'left')}${iconButton('Next car', 'next-car', 'chevron')}</div></div>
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

const ASSIST_LABELS: Record<keyof DrivingAssists, [string, string]> = {
  steering: ['Steering assist', 'Helps through ordinary corners and straightens the car after a lane change.'],
  recovery: ['Automatic recovery', 'Keeps speed through minor knocks and resets the car when it is stuck.'],
  drift: ['Drift assist', 'Easier drift entry, holds a steady angle while Shift is held, smooth exit.'],
  stability: ['Stability assist', 'Extra grip and steadier steering during normal driving.'],
  autoTransmission: ['Automatic transmission', 'Off: change gear yourself with the shift keys (W up, Q down by default).'],
};

export function settings(g: MidnightEngine, inRun: boolean): string {
  const s = g.getSettings();
  const switcher = (key: keyof UserSettings, label: string) => toggle(label, key, !!s[key], 'setting');
  const slider = (key: keyof UserSettings, label: string, min = 0, max = 1, multiplier = false) => range(label, key, Number(s[key]), min, max, 0.05, 'setting', multiplier ? '×' : '%', multiplier ? 1 : 100);
  const assist = (key: keyof DrivingAssists) => `<label class="form-row" title="${ASSIST_LABELS[key][1]}"><span>${ASSIST_LABELS[key][0]}</span><input type="checkbox" data-assist="${key}" ${s.assists[key] ? 'checked' : ''}></label>`;
  return `<div class="settings-grid">
    <div><h2>Driving</h2>
      ${select('Driving difficulty', 'difficulty', s.difficulty, DIFFICULTIES.map((d) => [d, DIFFICULTY_LABELS[d]]), 'setting')}
      <p class="setting-help" data-difficulty-help>${difficultyHelp(s.difficulty)}</p>
      ${range('Steering sensitivity', 'steeringSensitivity', s.steeringSensitivity, 0, 2, 0.05, 'setting', '%', 100)}
      <p class="setting-help">100% is the v1.1 steering. The new default is 145%.</p>
      <h2>Driving assists</h2>
      <div data-assists>${(Object.keys(ASSIST_LABELS) as (keyof DrivingAssists)[]).map(assist).join('')}</div>
      <h2>Handling</h2>
      ${select('Handling preset', 'handling', s.handling, HANDLING_MODES.map((m) => [m, HANDLING_LABELS[m]]), 'setting')}
      <p class="setting-help" data-handling-help>${handlingHelp(s.handling)}</p>
      ${select('AI opponents', 'aiDifficulty', s.aiDifficulty, AI_DIFFICULTIES.map((d) => [d, d === 'easy' ? 'Easy — beginner friendly' : cap(d)]), 'setting')}
      <h2>Traffic</h2>${select('Traffic density', 'trafficDensity', s.trafficDensity, trafficOptions, 'setting')}
      <p class="setting-help">Used for Endless Drive, Zen-free roaming and Custom Runs that follow Settings. Race circuits never have civilian traffic.</p>
    </div><div><h2>Display</h2>
      ${select('Graphics quality', 'quality', s.quality, Object.keys(GRAPHICS_PRESETS), 'setting')}
      ${select('Speed units', 'units', s.units, [['kmh', 'km/h'], ['mph', 'mph']], 'setting')}
      ${slider('resolutionScale', 'Resolution scale', 0.5, 1.5, true)}
      ${switcher('adaptiveResolution', 'Adaptive resolution')}${switcher('shadows', 'Shadows')}${switcher('bloom', 'Bloom')}${switcher('reflections', 'Reflections')}${switcher('showFps', 'Show FPS')}
      <h2>Camera & motion</h2>${slider('cameraDistance', 'Camera distance', 0.8, 1.3, true)}${slider('cameraShake', 'Camera shake (0 = off)')}
      ${switcher('motionBlur', 'Motion blur')}${switcher('speedEffects', 'Speed effects')}${switcher('reducedMotion', 'Reduced motion')}
      <h2>Sound</h2>${slider('masterVolume', 'Master volume')}${slider('musicVolume', 'Music')}${slider('engineVolume', 'Engine')}${slider('effectsVolume', 'Sound effects')}${slider('ambienceVolume', 'Ambience')}
      <h2>Save data</h2>
      ${button('Export save', 'export-save')}
      ${inRun ? '<p>Return to the main menu to import a save.</p>' : `<label class="button file-button">Import save <input type="file" aria-label="Import save" accept=".json,application/json" data-import></label><p>Importing replaces your current save.</p>`}
    </div><div class="bindings"><h2>Keyboard controls</h2>
      ${ACTIONS.map((a) => `<div class="form-row"><span>${ACTION_LABELS[a]}</span><button class="button key" data-bind="${a}">${g.input.bindings[a].map(keyName).join(' / ') || 'Unbound'}</button></div>`).join('')}
      ${button('Reset controls', 'reset-keys')}
      <h2>Controller</h2><p>Triggers drive, left stick steers. A drifts, B boosts, Y jumps, X switches camera. Bumpers look behind, Back resets, Start pauses.</p>
    </div></div>`;
}

export function difficultyHelp(mode: UserSettings['difficulty']): string {
  if (mode === 'casual') return 'Strong steering help, very forgiving knocks and quick automatic recovery.';
  if (mode === 'expert') return 'Light help only. Steering, drift and stability assists start switched off.';
  return 'Balanced help for keyboard driving. Choosing a difficulty resets the assist switches below.';
}

export function handlingHelp(mode: UserSettings['handling']): string {
  if (mode === 'grip') return 'More stability through corners and a quicker drift recovery.';
  if (mode === 'drift') return 'Easier drift entry and longer slides while accelerating.';
  return 'Stable cornering with predictable Shift-initiated drifts.';
}
