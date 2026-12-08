import type { BiomeId } from './Biomes';
import { lerp, smoothstep } from '../core/rng';

export const WEATHER = {
  dynamic: 'Dynamic weather',
  clear: 'Clear',
  overcast: 'Overcast',
  'light-rain': 'Light rain',
  'heavy-rain': 'Heavy rain',
  fog: 'Fog',
  snow: 'Snow',
} as const;

export type Weather = keyof typeof WEATHER;
export function supportsSnow(biome?: BiomeId): boolean {
  return biome === 'mountain' || biome === 'snow';
}
export type ActiveWeather = Exclude<Weather, 'dynamic'>;

export const CLIMATE: Record<ActiveWeather, { clouds: number; mist: number; rain: number; snow: number; wet: number }> = {
  clear: { clouds: 0, mist: 0, rain: 0, snow: 0, wet: 0.08 },
  overcast: { clouds: 0.8, mist: 0.16, rain: 0, snow: 0, wet: 0.12 },
  'light-rain': { clouds: 0.67, mist: 0.17, rain: 0.43, snow: 0, wet: 0.57 },
  'heavy-rain': { clouds: 0.95, mist: 0.37, rain: 1, snow: 0, wet: 1 },
  fog: { clouds: 0.5, mist: 0.9, rain: 0, snow: 0, wet: 0.19 },
  snow: { clouds: 0.7, mist: 0.32, rain: 0, snow: 0.8, wet: 0.31 },
};

export const TIME_OF_DAY = {
  sunrise: 'Sunrise',
  daytime: 'Daytime',
  sunset: 'Sunset',
  twilight: 'Twilight',
  midnight: 'Midnight',
} as const;

export type TimeOfDay = keyof typeof TIME_OF_DAY;

const HOURS: Record<TimeOfDay, number> = { midnight: 0, sunrise: 6, daytime: 12, sunset: 18, twilight: 20 };
const CLOCK: readonly TimeOfDay[] = ['midnight', 'sunrise', 'daytime', 'sunset', 'twilight', 'midnight'];

export const SKY_LIGHT: Record<TimeOfDay, { top: number; horizon: number; sun: number; fill: number; day: number }> = {
  midnight: { top: 0x02030a, horizon: 0x12162c, sun: 0xbdcfff, fill: 0.58, day: 0 },
  sunrise: { top: 0x395886, horizon: 0xf9a276, sun: 0xffbf83, fill: 0.96, day: 0.52 },
  daytime: { top: 0x477db8, horizon: 0xb0cddd, sun: 0xffefca, fill: 1.77, day: 1 },
  sunset: { top: 0x433965, horizon: 0xfb8965, sun: 0xffa362, fill: 0.87, day: 0.43 },
  twilight: { top: 0x10132e, horizon: 0x614164, sun: 0xdaacbd, fill: 0.68, day: 0.11 },
};

export class SessionClock {
  hour = 0;
  from: TimeOfDay = 'midnight';
  to: TimeOfDay = 'midnight';
  blend = 0;
  daylight = 0;
  fill = 0.58;
  private cycle = false;

  start(time: TimeOfDay, cycle: boolean): void {
    this.hour = HOURS[time];
    this.cycle = cycle;
    this.update(0);
  }

  update(dt: number): void {
    if (this.cycle) this.hour = (this.hour + dt * 24 / (14 * 60)) % 24;
    let stage = 0;
    while (stage < CLOCK.length - 2 && this.hour >= HOURS[CLOCK[stage + 1]]) stage++;
    this.from = CLOCK[stage];
    this.to = CLOCK[stage + 1];
    this.blend = smoothstep(HOURS[this.from], this.to === 'midnight' ? 24 : HOURS[this.to], this.hour);
    const a = SKY_LIGHT[this.from], b = SKY_LIGHT[this.to];
    this.daylight = lerp(a.day, b.day, this.blend);
    this.fill = lerp(a.fill, b.fill, this.blend);
  }

  get label(): TimeOfDay {
    return this.blend < 0.5 ? this.from : this.to;
  }
}
