import { CAMERA_MODES, CAMERA_NAMES } from '../camera/CameraRig';
import { achievements, careerCompletion, careerDivision, careerLevel, challengeAvailable, CHALLENGES, DIVISIONS, DIVISION_EVENTS, DIVISION_NAMES, divisionIndex, levelThreshold, masteryLevel, vehicleAvailable, vehicleDivision } from '../game/Career';
import type { MidnightEngine } from '../game/EngineAPI';
import { MODE_CATEGORIES, RUN_MODES, type ModeCategory, type RunMode } from '../game/Run';
import { CIRCUITS, championshipRounds, RIVALS, championshipState, championshipTable, fmtTime, nextRival } from '../game/Modes';
import type { CareerData } from '../game/Career';
import { PERSONALITY_LABELS } from '../traffic/RacerAI';
import { AI_DIFFICULTIES, type AiDifficulty, DIFFICULTIES, DIFFICULTY_LABELS, GRAPHICS_PRESETS, HANDLING_LABELS, HANDLING_MODES, TRAFFIC_DENSITIES, type DrivingAssists, type TrafficDensity, type UserSettings } from '../core/Settings';
import { ACTIONS, type Action } from '../input/InputManager';
import { TIME_OF_DAY, WEATHER, supportsSnow, type TimeOfDay, type Weather } from '../world/Atmosphere';
import { BIOMES } from '../world/Biomes';
import { statRatings } from '../vehicles/Customization';
import { CLASS_NAMES, getVehicleDef, type Division, type VehicleDef } from '../vehicles/VehicleDefs';
import { DAMAGE_INTENSITIES, RECOVERY_OPTIONS } from '../game/damage/DamageConfig';
import type { RunPreferences } from '../persistence/Storage';
import { button, cap, cr, icon, iconButton, km, modeImage, modeVisuals, num, range, select, specifications, time, toggle } from './Presentation';

const ACTION_LABELS: Record<Action, string> = {
  accelerate: 'Accelerate', brake: 'Brake / reverse', steerLeft: 'Steer left', steerRight: 'Steer right',
  handbrake: 'Handbrake / drift', nitro: 'Nitro', jump: 'Jump', camera: 'Next camera (9 views)',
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
    <p class="release-label">Midnight Unlimited · v1.3</p>
    <h1>LIMIT<span><i aria-hidden="true"></i>BREAK</span></h1>
    <div class="home-actions">${button(`Drive now ${icon('drive')}`, 'quick-drive', true)}<button class="button" data-tab="Modes">Browse events ${icon('grid')}</button></div>
  </section>
  <div class="home-model"><span class="micro">Active vehicle</span><strong>${car.name}</strong><span>${CLASS_NAMES[car.archetype]} class</span></div>`;
}

export interface ModeMenuState {
  group: ModeCategory;
  mode: RunMode;
  weather: Weather;
  timeOfDay: TimeOfDay;
  cycleTime: boolean;
  defaultTraffic: TrafficDensity;
  difficulty: AiDifficulty | '';
  defaultDifficulty: AiDifficulty;
  track: number;
  seriesDivision: Division | '';
  rivalId: string;
  arcade: 'daily' | 'shuffle';
  career: CareerData;
  custom: RunPreferences;
  defaultDrivingDifficulty: UserSettings['difficulty'];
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
  const custom = st.custom;
  if (mode === 'custom') {
    parts.push(select('Environment', 'environment', custom.environment, [['', 'Mixed route'], ...Object.values(BIOMES).map((b): [string, string] => [b.id, b.name])], 'run'));
    if (custom.environment !== 'motorsport') parts.push(select('Traffic', 'traffic', custom.traffic, [['', `Use settings (${TRAFFIC_DENSITIES[st.defaultTraffic].label})`], ...trafficOptions], 'run'));
    parts.push(select('Driving difficulty', 'drivingDifficulty', custom.drivingDifficulty, [
      ['', `Use settings (${st.defaultDrivingDifficulty})`], ...DIFFICULTIES.map((id): [string, string] => [id, DIFFICULTY_LABELS[id]]),
    ], 'run'));
    parts.push(select('Vehicle damage', 'damage', custom.damage, Object.entries(DAMAGE_INTENSITIES), 'run'));
    if (custom.damage !== 'off') parts.push(select('Damage recovery', 'recovery', custom.recovery, Object.entries(RECOVERY_OPTIONS), 'run'));
  }
  if (mode === 'custom' || mode === 'zen' || mode === 'circuit') {
    const biome = mode === 'circuit' ? CIRCUITS[st.track].biome : mode === 'zen' ? 'coastal' : custom.environment || undefined;
    const conditions = mode === 'custom' ? custom : st;
    const snowRoute = supportsSnow(biome);
    const choices = Object.entries(WEATHER).filter(([id]) => id !== 'snow' || snowRoute);
    parts.push(select('Weather', 'weather', conditions.weather === 'snow' && !snowRoute ? 'dynamic' : conditions.weather, choices, 'run'));
    parts.push(select('Time of day', 'timeOfDay', conditions.timeOfDay, Object.entries(TIME_OF_DAY), 'run'));
    parts.push(select('Clock', 'cycleTime', conditions.cycleTime ? 'cycle' : 'fixed', [['fixed', 'Fixed time'], ['cycle', 'Dynamic cycle']], 'run'));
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
    const ch = championshipState(st.career, st.seriesDivision || undefined);
    if (!st.career.championship) {
      const current = careerDivision(st.career);
      const unlocked = DIVISIONS.slice(0, divisionIndex(current) + 1);
      parts.push(select('Division series', 'seriesDivision', st.seriesDivision, [['', `Current · ${DIVISION_NAMES[current]}`],
        ...unlocked.map((division): [string, string] => [division, DIVISION_NAMES[division]])], 'run'));
    }
    const table = championshipTable(ch);
    const rounds = championshipRounds(ch.division);
    parts.push(`<div class="rival-card"><strong>${rounds[ch.round].name}</strong><span>${rounds[ch.round].detail}</span>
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
  const venue = mode === 'custom' ? st.custom.environment : mode === 'circuit' ? CIRCUITS[st.track].biome : '';
  const photographed = venue !== '';
  const cover = photographed ? `${import.meta.env.BASE_URL}previews/environments/${venue}.webp` : modeImage(mode);
  return `<section class="mode-page">
    <div class="section-heading"><h1>Events</h1>
      <div class="mode-groups" role="tablist">${(Object.keys(MODE_CATEGORIES) as ModeCategory[]).map((g) => `<button role="tab" data-group="${g}" aria-selected="${g === st.group}">${MODE_CATEGORIES[g].name}</button>`).join('')}</div></div>
    <div class="mode-layout">
      <div class="mode-list" aria-label="${MODE_CATEGORIES[st.group].name}" style="--mode-rows:${Math.max(4, list.length)}">${list.map((id) => `
        <button class="mode-choice" data-mode="${id}" aria-pressed="${id === mode}">
          <img src="${modeImage(id)}" alt="" width="96" height="56"><span><strong>${RUN_MODES[id].name}</strong><small class="micro">${RUN_MODES[id].category}</small></span>${icon('chevron')}
        </button>`).join('')}</div>
      <div class="mode-preview" data-mode-preview="${mode}" style="--mode-position:${visual.position}">
        <img class="mode-image" src="${cover}" alt="" fetchpriority="high">
        <div class="mode-preview-inner">
          <p class="eyebrow">${selected.category} <span> / </span> ${venue ? BIOMES[venue].name : visual.route}</p><h2>${selected.name}</h2><p>${selected.detail}</p>
          ${mode === 'custom' ? '' : `<p class="mode-objective">${icon('flag')} ${selected.target}</p>`}
          ${recordLine(mode, st)}
          <p class="mode-rewards">${mode === 'zen' ? 'Free drive · no career rewards' : selected.group === 'competitive' || selected.group === 'career'
            ? 'Earn credits and XP from your finish' : 'Earn credits and XP from driving and scoring'}</p>
          ${modeOptions(mode, st)}
          ${button(`${mode === 'championship' && st.career.championship ? 'Continue series' : 'Start drive'} ${icon('drive')}`, 'drive', true)}
        </div>
      </div>
    </div>
  </section>`;
}

export interface DealerFilter { className: string; sort: string; ownership: string }

export function dealerCars(engine: MidnightEngine, filters: DealerFilter): VehicleDef[] {
  const owned = engine.getSave().career.owned;
  const cars = engine.getVehicles().filter((car) =>
    (!filters.className || car.archetype === filters.className) &&
    (filters.ownership === 'all' || (filters.ownership === 'owned') === owned.includes(car.id)));
  if (filters.sort === 'price') cars.sort((a, b) => a.price - b.price);
  if (filters.sort === 'speed') cars.sort((a, b) => b.stats.topSpeed - a.stats.topSpeed);
  if (filters.sort === 'handling') cars.sort((a, b) => b.stats.grip * b.stats.steerRate - a.stats.grip * a.stats.steerRate);
  return cars;
}

export function dealership(g: MidnightEngine, cars: VehicleDef[], index: number, compare: boolean, filters: DealerFilter): string {
  const all = g.getVehicles();
  const car = cars[index];
  const career = g.getSave().career;
  const controls = `<header class="dealer-heading"><h1>Dealership</h1><div class="dealer-collection"><span class="micro">${career.owned.length} / ${all.length} collected</span>
    <progress value="${career.owned.length}" max="${all.length}" aria-label="Collection progress"></progress></div></header>
    <div class="dealer-filters">${select('Class', 'className', filters.className, [['', 'All classes'], ...[...new Set(all.map((model) => model.archetype))]
      .map((id): [string, string] => [id, CLASS_NAMES[id]])], 'dealer')}
    ${select('Ownership', 'ownership', filters.ownership, [['all', 'All cars'], ['owned', 'Owned'], ['unowned', 'Unowned']], 'dealer')}
    ${select('Sort by', 'sort', filters.sort, [['catalog', 'Showroom order'], ['price', 'Lowest price'], ['speed', 'Top speed'], ['handling', 'Handling']], 'dealer')}</div>`;
  if (!car) return `<section class="stage-panel dealer-panel">${controls}<p>No cars match these filters.</p>${button('Reset filters', 'reset-dealer')}</section>`;
  const active = all.find(({ id }) => id === g.getVehicleId())!;
  const selected = active.id === car.id;
  const owned = career.owned.includes(car.id);
  const open = vehicleAvailable(career, car);
  const affordable = career.credits >= car.price;
  const stats = g.getStats(car.id);
  const ratings = statRatings(stats);
  const reference = statRatings(g.getStats(active.id));
  const action = selected ? 'Equipped' : owned ? 'Equip car' : !open ? 'Locked' : affordable ? 'Buy car' : 'Insufficient credits';
  return `<section class="stage-panel dealer-panel">
    ${controls}
    <div class="dealer-picker">${select('Model', 'model', car.id, cars.map((model) => [model.id, model.name]), 'dealer-model')}</div>
    <div class="dealer-index"><span class="micro">${CLASS_NAMES[car.archetype]} / ${String(index + 1).padStart(2, '0')} of ${String(cars.length).padStart(2, '0')}</span><div>${iconButton('Previous car', 'prev-car', 'left')}${iconButton('Next car', 'next-car', 'chevron')}</div></div>
    <h2 class="vehicle-title">${car.name}</h2><p class="vehicle-description">${car.description}</p>
    <div class="dealer-specs">${[...specifications(stats), ['Drive', car.drivetrain]].map(([label, value]) => `<div><span class="micro">${label}</span><strong>${value}</strong></div>`).join('')}</div>
    <button class="compare-toggle" data-act="compare-car" aria-pressed="${compare}" ${selected ? 'disabled' : ''}><i></i>Compare with ${active.name}</button>
    <div class="ratings" ${compare && !selected ? 'data-compare' : ''}>${Object.entries(ratings).map(([label, value]) => `<div class="rating-row"><span>${cap(label)}</span><div class="rating-track" role="meter" aria-label="${cap(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(value * 100)}"><i style="--value:${value}"></i>${compare && !selected ? `<em style="--ref:${reference[label as keyof typeof reference]}" title="${active.name}"></em>` : ''}</div><b>${Math.round(value * 100)}</b></div>`).join('')}</div>
    ${compare && !selected ? `<p class="compare-legend micro"><i></i>${active.name} marker</p>` : ''}
    <div class="dealer-price"><span>${owned ? 'In your collection' : open ? 'Available to buy' : `${icon('lock')} ${DIVISION_NAMES[vehicleDivision(car)]} · driver level ${car.unlockLevel}`}</span><strong>${owned ? 'Owned' : cr(car.price)}</strong></div>
    ${button(`${action}${!selected && (owned || open && affordable) ? icon('drive') : ''}`, owned ? 'select-car' : 'buy-car', true, selected || (!owned && (!open || !affordable)))}
  </section>`;
}

export const CAREER_VIEWS = ['overview', 'history', 'mastery', 'achievements', 'challenges'] as const;
export type CareerView = typeof CAREER_VIEWS[number];

function recordValue(key: string, value: number): string {
  const mode = key.split(':')[0];
  if (['time', 'sprint', 'drag', 'circuit', 'survival', 'stunt'].includes(mode)) return time(value);
  if (mode === 'elimination') return `P${value}`;
  if (mode === 'checkpoint') return `${value} checkpoints`;
  if (mode === 'precision') return `${Math.floor(value / 100)} gates`;
  if (mode === 'rival') return `${value} rivals`;
  if (mode === 'championship') return `${value} titles`;
  if (mode === 'endless' || mode === 'custom') return km(value);
  return `${num(value)} pts`;
}

export function careerScreen(engine: MidnightEngine, view: CareerView): string {
  const { stats, career } = engine.getSave();
  const level = careerLevel(career.xp), next = levelThreshold(level + 1), xpBase = levelThreshold(level);
  const current = careerDivision(career), stage = divisionIndex(current);
  const cars = engine.getVehicles();
  const activeCar = cars.find(({ id }) => id === engine.getVehicleId())!;
  const records = Object.entries(career.records);
  const medals = achievements(career, stats.totalDistance);
  const series = championshipState(career);
  const rounds = championshipRounds(series.division);
  const completion = careerCompletion(career, stats.totalDistance);
  let content: string;
  switch (view) {
    case 'overview':
      content = `<div class="career-masthead">
        <div><p class="eyebrow">Current division</p><h2>${DIVISION_NAMES[current]}</h2><p>Driver level ${level} · ${num(career.xp)} XP</p>
        <progress value="${career.xp - xpBase}" max="${next - xpBase}" aria-label="Experience toward next driver level"></progress></div>
        <div class="career-completion"><strong>${completion}%</strong><small>Career complete</small></div>
      </div>
      <div class="division-roadmap">${DIVISIONS.map((division, i) => {
        const data = DIVISION_EVENTS[division];
        const unlocked = cars.filter((car) => vehicleDivision(car) === division);
        const livery = ['Gridline', 'After Hours', 'Vesper Works', 'Whiteglass', 'Midnight Crown'][i];
        return `<article class="division-row" data-status="${i === stage ? 'current' : i < stage ? 'earned' : 'locked'}">
          <span class="division-emblem">${icon(i <= stage ? 'flag' : 'lock')}</span>
          <div><h3>${DIVISION_NAMES[division]}</h3><p>${data.requirement}</p></div><div><b>${data.feature}</b>
          <p>${unlocked.length} cars · ${livery} livery${data.credit ? ` · ${cr(data.credit)}` : ''}</p></div>
          <span class="micro">${(career.trophies[division] ?? 0) > 0 ? `${icon('trophy')} Champion` : i === stage ? 'Current' : i < stage ? 'Open' : 'Locked'}</span>
        </article>`;
      }).join('')}</div>
      <div class="career-columns"><section><h2>Championship</h2><p>${rounds[series.round].name} · ${DIVISION_NAMES[series.division ?? 'rookie']}</p>
        <ol class="mini-standings">${championshipTable(series).map((row) => `<li${row.name === 'You' ? ' class="you"' : ''}><span>${row.name}</span><b>${row.points} pts</b></li>`).join('')}</ol>
        ${button('View championship', 'career-event:championship')}</section>
        <section><h2>Milestones</h2><div class="record-list">${[
          ['Collection', `${career.owned.length} / ${cars.length}`], ['Rivals beaten', `${career.rivals.length} / ${RIVALS.length}`],
          ['Championship titles', num(career.titles)], ['Event wins', num(career.wins)], ['Total distance', km(stats.totalDistance)],
          ['Current car', activeCar.name],
        ].map(([name, value]) => `<div><span>${name}</span><b>${value}</b></div>`).join('')}</div>
        ${button('View rival ladder', 'career-event:rival')}</section></div>`;
      break;
    case 'history':
      content = `<div class="career-columns"><section class="record-list"><h2>Event history</h2>${career.history.length ? career.history.map((event) =>
        `<div><span>${RUN_MODES[event.mode].name}<small>${getVehicleDef(event.vehicle).name} · ${time(event.elapsed)}</small></span><b>${event.disabled ? event.success ? 'Target met · Vehicle disabled' : 'Vehicle disabled' : event.success ? 'Target met' : event.completed ? 'Result recorded' : 'Stopped early'}<small>+${cr(event.credits)}</small></b></div>`
      ).join('') : '<p>Your latest completed or ended events will appear here.</p>'}</section>
      <section class="record-list"><h2>Personal records</h2>${records.length ? records.map(([key, value]) => {
        const [mode, variant] = key.split(':');
        const label = mode === 'circuit' && variant ? CIRCUITS[Number(variant)]?.name : mode === 'arcade' && variant ? `Daily challenge ${variant}` : undefined;
        return `<div><span>${label ?? RUN_MODES[mode as RunMode]?.name ?? 'Event'}</span><b>${recordValue(key, value)}</b></div>`;
      }).join('') : '<p>Drive or complete a scored event to set a record.</p>'}</section></div>`;
      break;
    case 'mastery':
      content = `<h2>Vehicle mastery</h2><p>Drive and finish events in a car to build mastery. Each finish counts for the same progress as 2 km.</p>
        <div class="record-list">${cars.filter((car) => career.owned.includes(car.id)).map((car) => {
          const entry = career.mastery[car.id] ?? { distance: 0, finishes: 0 };
          const rank = masteryLevel(entry);
          return `<div><span>${car.name}<small>${km(entry.distance)} · ${entry.finishes} finishes</small></span><b>Mastery ${rank}/5<progress value="${Math.min(54, entry.distance / 1000 + entry.finishes * 2)}" max="54" aria-label="${car.name} mastery"></progress></b></div>`;
        }).join('')}</div>`;
      break;
    case 'achievements':
      content = `<div class="achievement-summary"><h2>Achievements</h2><span class="micro">${medals.filter((a) => a.value >= a.goal).length} of ${medals.length} earned</span></div><div class="achievement-list">${medals.map((a) => {
        const earned = a.value >= a.goal;
        return `<article class="achievement${earned ? ' earned' : ''}"><div class="medal-icon">${icon(earned ? 'trophy' : 'lock')}</div><div><h3>${a.name}</h3><p>${a.detail}</p></div><progress value="${Math.min(a.goal, a.value)}" max="${a.goal}" aria-label="${a.name} progress"></progress><span class="micro">${earned ? 'Earned' : `${num(Math.floor(a.value))} / ${num(a.goal)}`}</span></article>`;
      }).join('')}</div>`;
      break;
    case 'challenges':
      content = challengeScreen(engine);
      break;
  }
  return `<section class="wide-panel career-page">
    <header class="section-heading"><h1>Career</h1><div class="subnav" aria-label="Career sections">${CAREER_VIEWS.map((item) => `<button data-career-tab="${item}" aria-pressed="${view === item}">${cap(item)}</button>`).join('')}</div></header>
    ${content}
  </section>`;
}

export function challengeScreen(engine: MidnightEngine): string {
  const career = engine.getSave().career;
  return `<div class="challenge-list">${CHALLENGES.map((c) => {
    const owned = career.challenges.includes(c.id);
    const available = challengeAvailable(career, c);
    const locked = c.id === 'crown-run' && career.championship && careerDivision(career) === 'legend'
      ? 'Finish current series' : 'division' in c ? DIVISION_NAMES[c.division] : 'Locked';
    return `<article class="challenge"><img src="${modeImage(c.mode)}" alt=""><div class="challenge-copy"><span class="eyebrow">${RUN_MODES[c.mode].name}</span><h2>${c.name}</h2><p>${c.detail}</p></div><div class="challenge-end"><b>${owned ? 'Completed' : !available ? locked : `+${cr(c.reward)}`}</b>${button(`${owned ? 'Replay' : !available ? 'Locked' : 'Start challenge'} ${icon(available ? 'drive' : 'lock')}`, `challenge:${c.id}`, false, !available)}</div></article>`;
  }).join('')}</div>`;
}

const ASSIST_LABELS: Record<keyof DrivingAssists, [string, string]> = {
  steering: ['Steering assist', 'Smooths short taps and adds a little help while you steer into a bend. It never steers for you.'],
  recovery: ['Automatic recovery', 'Keeps speed through minor knocks and resets the car when it is stuck.'],
  drift: ['Drift assist', 'Easier drift entry, holds a steady angle while Shift is held, smooth exit.'],
  stability: ['Stability assist', 'Extra grip and steadier steering during normal driving.'],
  autoTransmission: ['Automatic transmission', 'Off: change gear yourself with the shift keys (F up, Q down by default).'],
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
      ${select('HUD layout', 'hudMode', s.hudMode, [['full', 'Full'], ['minimal', 'Minimal'], ['off', 'Off']], 'setting')}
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
      <p class="setting-help">Camera views: ${CAMERA_MODES.map((m) => CAMERA_NAMES[m]).join(', ')}. Hold ${g.input.bindings.lookBack.map(keyName).join(' / ') || 'look behind'} to look behind.</p>
      <h2>Controller</h2><p>Triggers drive, left stick steers. A drifts, B boosts, Y jumps, X switches camera. Bumpers look behind, Back resets, Start pauses.</p>
    </div></div>`;
}

export function difficultyHelp(mode: UserSettings['difficulty']): string {
  if (mode === 'casual') return 'Extra help while you steer, very forgiving knocks and quick automatic recovery.';
  if (mode === 'expert') return 'Light help only. Steering, drift and stability assists start switched off.';
  return 'Balanced help for keyboard driving. Choosing a difficulty resets the assist switches below.';
}

export function handlingHelp(mode: UserSettings['handling']): string {
  if (mode === 'grip') return 'More stability through corners and a quicker drift recovery.';
  if (mode === 'drift') return 'Easier drift entry and longer slides while accelerating.';
  return 'Stable cornering with predictable Shift-initiated drifts.';
}
