import { DEFAULT_SETTINGS, GRAPHICS_PRESETS, HANDLING_MODES, TRAFFIC_DENSITIES, type UserSettings } from '../core/Settings';
import { CHALLENGES, newCareer, STARTER_IDS, type CareerData } from '../game/Career';
import { RUN_MODES, type RunMode } from '../game/Run';
import { defaultCustomization, mergeCustomization, type CustomizationConfig } from '../vehicles/Customization';
import { VEHICLES } from '../vehicles/VehicleDefs';
import { ACTIONS, BINDINGS_VERSION } from '../input/InputManager';

const KEY = 'midnight-unlimited:save';
const VERSION = 3;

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
  if (!save || (save.version !== 1 && save.version !== 2 && save.version !== VERSION)) throw new Error('Unsupported Midnight save file.');
  const data = defaults();
  const s = save.settings;
  if (s && Object.hasOwn(GRAPHICS_PRESETS, s.quality)) {
    const preset = GRAPHICS_PRESETS[s.quality];
    data.settings.quality = s.quality;
    data.settings.shadows = preset.shadows;
    data.settings.bloom = preset.bloom;
  }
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
    for (const mode of Object.keys(RUN_MODES) as RunMode[]) {
      const value = nonnegative(career.records?.[mode]);
      if (value > 0) data.career.records[mode] = value;
    }
  } else if (save.version === 1) {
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

  constructor() {
    this.data = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = decode(raw);
    } catch {
      /* Unavailable or corrupt storage. */
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, this.export());
    } catch {
      /* The browser may block storage. The run remains playable in memory. */
    }
  }

  export(): string {
    return JSON.stringify(this.data, null, 2);
  }

  import(raw: string): void {
    this.data = decode(raw);
    this.save();
  }
}
