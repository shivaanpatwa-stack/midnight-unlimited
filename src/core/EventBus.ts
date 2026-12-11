import type { ActiveWeather } from '../world/Atmosphere';
/**
 * Typed gameplay event bus. Phase 2 systems (UI, progression, audio, missions)
 * subscribe here instead of reaching into engine internals.
 */
import type { RunResult } from '../game/Run';
import type { BiomeId } from '../world/Biomes';
import type { DamageEvents } from '../game/damage/DamageTypes';

/** v1.3: damage / recovery / disabled / clean-streak events live in DamageEvents (game/damage). */
export interface GameEvents extends DamageEvents {
  'state:change': { state: GameStateId; prev: GameStateId };
  'session:start': { seed: number; vehicleId: string };
  'session:reset': {};
  'session:finish': RunResult;
  'career:change': {};
  'countdown:tick': { second: number };
  'drift:start': {};
  'drift:update': { score: number; multiplier: number; angle: number };
  /** banked = false when the drift was lost by crashing. */
  'drift:end': { score: number; multiplier: number; banked: boolean };
  'nearMiss': { bonus: number; combo: number; speedKmh: number };
  'jump:start': {};
  'jump:land': { airtime: number; bonus: number; impact: number };
  'collision': { kind: 'traffic' | 'wall'; impact: number };
  'nitro:start': {};
  'nitro:end': {};
  'vehicle:reset': {};
  'vehicle:change': { vehicleId: string };
  'customization:change': { vehicleId: string };
  'biome:change': { biome: BiomeId; name: string };
  'score:change': { total: number };
  'weather:change': { raining: boolean; weather: ActiveWeather };
  'milestone': { distanceKm: number };
  /** quality: 1 perfect manual shift, 0 other manual shift, -1 automatic. */
  'gear:shift': { gear: number; up: boolean; quality: number };
  /** v1.2 mode messages (checkpoint +time, gate missed, eliminated...). */
  'camera:change': { name: string };
  'mode:popup': { text: string; value: string; kind: 'good' | 'bad' | 'info' };
}

export type GameStateId = 'boot' | 'menu' | 'playing' | 'paused' | 'results' | 'photo';

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<string, Set<Handler<any>>>();

  on<K extends keyof GameEvents>(event: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  once<K extends keyof GameEvents>(event: K, fn: Handler<GameEvents[K]>): () => void {
    const off = this.on(event, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (e) {
        console.error(`[EventBus] handler for ${event} failed`, e);
      }
    }
  }
}
