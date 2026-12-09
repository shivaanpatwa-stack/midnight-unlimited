import { AI_DIFFICULTIES, DEFAULT_SETTINGS, DIFFICULTIES, DIFFICULTY_ASSISTS, GRAPHICS_PRESETS, HANDLING_MODES, TRAFFIC_DENSITIES, type UserSettings } from '../core/Settings';
import { CHALLENGES, DIVISIONS, HISTORY_LIMIT, newCareer, STARTER_IDS, type CareerData } from '../game/Career';
import { RUN_MODES, type RunMode } from '../game/Run';
import { COSMETICS, cosmeticItems, defaultCustomization, mergeCustomization, type CustomizationConfig } from '../vehicles/Customization';
import { VEHICLES } from '../vehicles/VehicleDefs';
import { ACTIONS, BINDINGS_VERSION } from '../input/InputManager';

/**
 * Save slot. `?save=<name>` in the URL selects an isolated slot (used for testing so a
 * player's real save is never touched). Without it the normal save key is used.
 */
function saveKey(): string {
  const slot = new URLSearchParams(location.search).get('save');
  return slot && /^[\w-]{1,40}$/.test(slot) ? `midnight-unlimited:save:${slot}` : 'midnight-unlimited:save';
}
const KEY = saveKey();
const BACKUP_KEY = KEY + ":backup";

// A presentation preference has its own slot-specific key and never rewrites career data.
let introductionEnabled = true;
export const introPreference = {
  get(): boolean {
    try { return (localStorage.getItem(KEY + ':intro-v1') ?? (introductionEnabled ? 'on' : 'off')) === 'on'; }
    catch { return introductionEnabled; }
  },
  set(enabled: boolean): void {
    introductionEnabled = enabled;
    try { localStorage.setItem(KEY + ':intro-v1', enabled ? 'on' : 'off'); }
    catch { /* Storage may be unavailable in private browsing. The session still remembers. */ }
  },
};
/**
 * v4 (1.2): driving assists, sensitivity, difficulty, audio mix, effects toggles.
 * v5 (1.2): records by track/day, rival ladder, championship progress, titles.
 * v6: per-car cosmetics and mastery, event history, division rewards and trophies.
 */
export const VERSION = 6;

export interface SaveData {
  version: number;
  settings: UserSettings;
  selectedVehicle: string;
  customization: Record<string, CustomizationConfig>;
  bindings: Record<string, string[]> | null;
  bindingsVersion: number;
  career: CareerData;
  stats: {
    bestDistance: number;
    bestScore: number;
    bestDrift: number;
    totalDistance: number;
    bestTopSpeedKmh: number;
  };
}

function defaults(): SaveData {
  return {
    version: VERSION,
    settings: { ...DEFAULT_SETTINGS, reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches },
    selectedVehicle: STARTER_IDS[0],
    customization: {},
    bindings: null,
    bindingsVersion: BINDINGS_VERSION,
    career: newCareer(),
    stats: { bestDistance: 0, bestScore: 0, bestDrift: 0, totalDistance: 0, bestTopSpeedKmh: 0 },
  };
}

const nonnegative = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1e12, value)) : fallback;

function decode(raw: string): SaveData {
  const save = JSON.parse(raw) as Partial<SaveData> | null;
  if (!save || typeof save.version !== 'number' || save.version < 1 || save.version > VERSION) throw new Error('Unsupported Midnight save file.');
  const data = defaults();
  const s = save.settings;
  if (s && Object.hasOwn(GRAPHICS_PRESETS, s.quality)) {
    const preset = GRAPHICS_PRESETS[s.quality];
    data.settings.quality = s.quality;
    data.settings.shadows = preset.shadows;
    data.settings.bloom = preset.bloom;
  }
  if (s?.hudMode === 'minimal' || s?.hudMode === 'off') data.settings.hudMode = s.hudMode;
  if (s?.units === 'kmh' || s?.units === 'mph') data.settings.units = s.units;
  if (s?.trafficDensity && Object.hasOwn(TRAFFIC_DENSITIES, s.trafficDensity)) data.settings.trafficDensity = s.trafficDensity;
  // Added in v1.1 (optional fields, older saves fall back to the defaults).
  if (s && HANDLING_MODES.includes(s.handling)) data.settings.handling = s.handling;
  data.settings.cameraDistance = Math.min(1.3, Math.max(0.8, nonnegative(s?.cameraDistance, 1)));
  for (const key of ['adaptiveResolution', 'showFps', 'shadows', 'bloom', 'reflections', 'reducedMotion'] as const) {
    if (typeof s?.[key] === 'boolean') data.settings[key] = s[key];
  }
  for (const key of ['cameraShake', 'masterVolume', 'engineVolume', 'effectsVolume'] as const) {
    data.settings[key] = Math.min(1, nonnegative(s?.[key], data.settings[key]));
  }
  data.settings.resolutionScale = Math.min(1.5, Math.max(0.5, nonnegative(s?.resolutionScale, 1)));
  // Added in v1.2 (save v4). Older saves get the new defaults, including the new steering default.
  if (s && typeof s.steeringSensitivity === 'number') data.settings.steeringSensitivity = Math.min(2, nonnegative(s.steeringSensitivity, DEFAULT_SETTINGS.steeringSensitivity));
  if (s && DIFFICULTIES.includes(s.difficulty)) data.settings.difficulty = s.difficulty;
  data.settings.assists = { ...DIFFICULTY_ASSISTS[data.settings.difficulty] };
  if (s?.assists && typeof s.assists === 'object') {
    for (const key of Object.keys(data.settings.assists) as (keyof UserSettings['assists'])[]) {
      if (typeof s.assists[key] === 'boolean') data.settings.assists[key] = s.assists[key];
    }
  }
  for (const key of ['motionBlur', 'speedEffects'] as const) if (typeof s?.[key] === 'boolean') data.settings[key] = s[key];
  for (const key of ['musicVolume', 'ambienceVolume'] as const) data.settings[key] = Math.min(1, nonnegative(s?.[key], data.settings[key]));
  if (s && AI_DIFFICULTIES.includes(s.aiDifficulty)) data.settings.aiDifficulty = s.aiDifficulty;

  for (const key of Object.keys(data.stats) as (keyof SaveData['stats'])[]) data.stats[key] = nonnegative(save.stats?.[key]);
  for (const car of VEHICLES) {
    const custom = save.customization?.[car.id];
    if (custom && typeof custom === 'object') data.customization[car.id] = mergeCustomization(defaultCustomization(car), custom);
  }
  const career = save.career;
  if (career && typeof career === 'object') {
    for (const key of ['credits', 'xp', 'runs', 'wins', 'driftPoints', 'jumps', 'airtime', 'nearMisses', 'earned'] as const) {
      const value = nonnegative(career[key], data.career[key]);
      data.career[key] = key === 'airtime' ? value : Math.floor(value);
    }
    for (const car of VEHICLES) {
      if (Array.isArray(career.owned) && career.owned.includes(car.id) && !data.career.owned.includes(car.id)) data.career.owned.push(car.id);
    }
    data.career.challenges = CHALLENGES.filter((c) => Array.isArray(career.challenges) && career.challenges.includes(c.id)).map((c) => c.id);
    if (career.records && typeof career.records === 'object') {
      for (const [key, raw] of Object.entries(career.records as Record<string, unknown>)) {
        const mode = key.split(':')[0];
        if (!Object.hasOwn(RUN_MODES, mode) || !/^[\w:-]{1,40}$/.test(key)) continue;
        const value = nonnegative(raw);
        if (value > 0) data.career.records[key] = value;
      }
    }
    data.career.rivals = Array.isArray(career.rivals) ? career.rivals.filter((r: unknown) => typeof r === 'string' && /^[\w-]{1,24}$/.test(r)).slice(0, 20) : [];
    data.career.titles = Math.floor(nonnegative(career.titles, 0));
    for (const division of DIVISIONS) {
      const trophies = Math.floor(nonnegative(career.trophies?.[division]));
      if (trophies > 0) data.career.trophies[division] = trophies;
    }
    if (save.version < 6 && data.career.titles > 0) data.career.trophies.rookie = data.career.titles;
    if (Array.isArray(career.promotionRewards)) data.career.promotionRewards = DIVISIONS.filter((division) => career.promotionRewards.includes(division));
    for (const car of VEHICLES) {
      const entry = career.mastery?.[car.id];
      if (entry && typeof entry === 'object') data.career.mastery[car.id] = { distance: nonnegative(entry.distance), finishes: Math.floor(nonnegative(entry.finishes)) };
      const paid = career.cosmetics?.[car.id];
      const owned = Array.isArray(paid) ? paid.filter((id) => typeof id === 'string' && Object.hasOwn(COSMETICS, id)) : [];
      const equipped = data.customization[car.id];
      if (equipped) owned.push(...cosmeticItems(equipped));
      if (owned.length) data.career.cosmetics[car.id] = [...new Set(owned)];
    }
    if (Array.isArray(career.history)) {
      data.career.history = career.history.slice(0, HISTORY_LIMIT).flatMap((event) => {
        if (!event || typeof event.mode !== 'string' || !Object.hasOwn(RUN_MODES, event.mode) || !data.career.owned.includes(event.vehicle)) return [];
        return [{
          mode: event.mode as RunMode, vehicle: event.vehicle, elapsed: nonnegative(event.elapsed),
          credits: Math.round(nonnegative(event.credits)), score: Math.round(nonnegative(event.score)),
          success: event.success === true, completed: event.completed === true,
        }];
      });
    }
    const ch = career.championship;
    if (ch && typeof ch === 'object' && Number.isInteger(ch.round) && ch.round >= 0 && ch.round < 4 && ch.points && typeof ch.points === 'object') {
      const points: Record<string, number> = {};
      for (const [name, v] of Object.entries(ch.points as Record<string, unknown>)) if (/^[A-Za-z][A-Za-z ]{0,38}$/.test(name)) points[name] = Math.floor(nonnegative(v));

      const challengeId = CHALLENGES.find(({ id, mode }) => mode === 'championship' && id === ch.challengeId)?.id;
      data.career.championship = { round: ch.round, points, division: DIVISIONS.includes(ch.division!) ? ch.division : 'rookie', challengeId, history: Array.isArray(ch.history) ? ch.history.filter((h: unknown) => typeof h === 'string').slice(0, 8) : [] };
    }
  }
  if (save.version === 1) {
    for (const car of VEHICLES) {
      if ((save.selectedVehicle === car.id || data.customization[car.id]) && !data.career.owned.includes(car.id)) data.career.owned.push(car.id);
    }
  }
  if (save.selectedVehicle && data.career.owned.includes(save.selectedVehicle)) data.selectedVehicle = save.selectedVehicle;
  if (save.bindings && typeof save.bindings === 'object') {
    data.bindings = {};
    for (const action of ACTIONS) {
      const codes = save.bindings[action];
      if (Array.isArray(codes)) data.bindings[action] = codes.filter((c) => typeof c === 'string' && /^[\w]+$/.test(c)).slice(0, 4);
    }
  }
  data.bindingsVersion = Number.isInteger(save.bindingsVersion) ? save.bindingsVersion! : 1;
  return data;
}

export class Storage {
  data: SaveData;
  private lastGood: string | null = null;
  private preserveNewer = false;

  constructor() {
    this.data = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        this.preserveNewer = Number(JSON.parse(raw)?.version) > VERSION;
        this.data = decode(raw);
        this.lastGood = raw;
        return;
      }
    } catch {
      // Try the last verified copy without discarding either saved payload.
    }
    if (this.preserveNewer) return;
    try {
      const backup = localStorage.getItem(BACKUP_KEY);
      if (backup) {
        this.data = decode(backup);
        this.lastGood = backup;
      }
    } catch {
      // Storage may be unavailable, or both copies may be unreadable.
    }
  }

  save(): void {
    if (this.preserveNewer) return;
    try {
      const next = this.export();
      if (next === this.lastGood) return;
      if (this.lastGood) localStorage.setItem(BACKUP_KEY, this.lastGood);
      localStorage.setItem(KEY, next);
      this.lastGood = next;
    } catch {
      // The run remains playable in memory when storage is unavailable or full.
    }
  }

  export(): string {
    return JSON.stringify(this.data, null, 2);
  }

  import(raw: string): void {
    const decoded = decode(raw);
    if (this.preserveNewer) throw new Error('The current save was made by a newer version of the game.');
    this.data = decoded;
    this.save();
  }
}
