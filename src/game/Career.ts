import type { ChampionshipState } from './Modes';
import type { PerformanceUpgrades } from '../vehicles/Customization';

export interface CareerData {
  credits: number;
  xp: number;
  owned: string[];
  runs: number;
  wins: number;
  driftPoints: number;
  jumps: number;
  airtime: number;
  nearMisses: number;
  earned: number;
  challenges: string[];
  /** Personal records by mode (v1.2 also by track / day, e.g. 'circuit:1', 'arcade:20261208'). */
  records: Record<string, number>;
  /** v1.2: rivals beaten on the Rival Battles ladder. */
  rivals: string[];
  /** v1.2: championship in progress (null = none). */
  championship: ChampionshipState | null;
  /** v1.2: championships won. */
  titles: number;
}

export const STARTER_IDS = ['kaze-gt'];
export const UPGRADE_NAMES: Record<keyof PerformanceUpgrades, string> = {
  engine: 'Engine', tires: 'Tires', nitro: 'Nitro', weight: 'Weight reduction',
};
export const upgradePrice = (currentTier: number) => [650, 1250, 2200][currentTier] ?? 0;
export const careerLevel = (xp: number) => 1 + Math.floor(Math.sqrt(xp / 350));
export const levelThreshold = (level: number) => 350 * (level - 1) ** 2;

export function newCareer(): CareerData {
  return {
    credits: 2200, xp: 0, owned: [...STARTER_IDS], runs: 0, wins: 0, driftPoints: 0,
    jumps: 0, airtime: 0, nearMisses: 0, earned: 0, challenges: [], records: {}, rivals: [], championship: null, titles: 0,
  };
}

export const CHALLENGES = [
  { id: 'first-shift', name: 'First Shift', mode: 'time', reward: 850, detail: 'Beat the Time Attack target.' },
  { id: 'sideways', name: 'Sideways Society', mode: 'drift', reward: 900, detail: 'Bank 2,500 drift points in a single session.' },
  { id: 'headliner', name: 'Headliner', mode: 'sprint', reward: 1200, detail: 'Beat all three rivals to the finish.' },
  { id: 'air-mail', name: 'Air Mail', mode: 'stunt', reward: 950, detail: 'Land a total of five seconds of airtime in one run.' },
] as const satisfies readonly { id: string; name: string; mode: import('./Run').RunMode; reward: number; detail: string }[];

export function achievements(career: CareerData, distance: number) {
  return [
    { name: 'Night Shift', detail: 'Drive 5 km', value: distance / 1000, goal: 5 },
    { name: 'Sideways', detail: 'Bank 10,000 drift points', value: career.driftPoints, goal: 10000 },
    { name: 'Frequent Flyer', detail: 'Land 10 scored jumps', value: career.jumps, goal: 10 },
    { name: 'Thread the Needle', detail: 'Make 15 near misses', value: career.nearMisses, goal: 15 },
    { name: 'First Across', detail: 'Win an AI sprint', value: career.wins, goal: 1 },
    { name: 'Collector', detail: 'Own 4 cars', value: career.owned.length, goal: 4 },
  ];
}
