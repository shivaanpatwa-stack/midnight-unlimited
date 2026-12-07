/**
 * Versioned LocalStorage persistence. All saved data lives under one key so it
 * can be migrated as a unit. Never throws (private mode / quota errors are ignored).
 */
import { DEFAULT_SETTINGS, type UserSettings } from '../core/Settings';
import type { CustomizationConfig } from '../vehicles/Customization';
import { BINDINGS_VERSION } from '../input/InputManager';

const KEY = 'midnight-unlimited:save';
const VERSION = 1;

export interface SaveData {
  version: number;
  settings: UserSettings;
  selectedVehicle: string;
  /** Customization per vehicle id. */
  customization: Record<string, CustomizationConfig>;
  /** Action -> key codes, see InputManager. */
  bindings: Record<string, string[]> | null;
  /** Control-layout version the bindings were saved with (missing in old saves = 1). */
  bindingsVersion: number;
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
    settings: { ...DEFAULT_SETTINGS },
    selectedVehicle: 'kaze-gt',
    customization: {},
    bindings: null,
    bindingsVersion: BINDINGS_VERSION,
    stats: { bestDistance: 0, bestScore: 0, bestDrift: 0, totalDistance: 0, bestTopSpeedKmh: 0 },
  };
}

export class Storage {
  data: SaveData;

  constructor() {
    this.data = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SaveData>;
        const d = defaults();
        this.data = {
          ...d,
          ...parsed,
          settings: { ...d.settings, ...(parsed.settings ?? {}) },
          stats: { ...d.stats, ...(parsed.stats ?? {}) },
          customization: parsed.customization ?? {},
          bindingsVersion: typeof parsed.bindingsVersion === 'number' ? parsed.bindingsVersion : 1,
          version: VERSION,
        };
      }
    } catch {
      /* corrupt save: keep defaults */
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignore */
    }
  }

  reset(): void {
    this.data = defaults();
    this.save();
  }
}
