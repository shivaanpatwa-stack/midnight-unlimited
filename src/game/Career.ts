import type { ChampionshipState } from './Modes';
import type { RunMode } from './Run';
import { VEHICLES, type Division, type VehicleDef } from '../vehicles/VehicleDefs';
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
  history: EventHistory[];
  mastery: Record<string, Mastery>;
  trophies: Partial<Record<Division, number>>;
  promotionRewards: Division[];
  cosmetics: Record<string, string[]>;

}

export interface EventHistory {
  mode: RunMode;
  vehicle: string;
  elapsed: number;
  credits: number;
  score: number;
  success: boolean;
  completed: boolean;
  disabled?: boolean;
}

export interface Mastery {
  distance: number;
  finishes: number;
}

export const HISTORY_LIMIT = 36;
export const DIVISIONS = ['rookie', 'challenger', 'pro', 'elite', 'legend'] as const satisfies readonly Division[];
export const DIVISION_NAMES: Record<Division, string> = {
  rookie: 'Rookie', challenger: 'Challenger', pro: 'Pro', elite: 'Elite', legend: 'Midnight Legend',
};

export const DIVISION_EVENTS = {
  rookie: { xp: 0, credit: 0, feature: 'First Shift · Time Attack', challenge: 'first-shift', requirement: 'Start your career' },
  challenger: { xp: 850, credit: 950, feature: 'Launch Window · Drag Race', challenge: 'launch-window', requirement: 'Earn 850 XP and finish events in two modes' },
  pro: { xp: 2900, credit: 1800, feature: 'Apex Line · Circuit Racing', challenge: 'apex-line', requirement: 'Earn 2,900 XP and win a race or clear four mode records' },
  elite: { xp: 6900, credit: 2900, feature: 'The Cut · Elimination', challenge: 'the-cut', requirement: 'Earn 6,900 XP and beat two rivals or win four races' },
  legend: { xp: 13000, credit: 4400, feature: 'Crown Run · Championship', challenge: 'crown-run', requirement: 'Earn 13,000 XP and win a title or beat five rivals' },
} as const;

export function divisionIndex(division: Division): number {
  return DIVISIONS.indexOf(division);
}

export function careerDivision(career: CareerData): Division {
  const modes = new Set([
    ...Object.keys(career.records).map((key) => key.split(':')[0]),
    ...career.history.filter((event) => event.completed && event.mode !== 'zen').map((event) => event.mode),
  ]).size;
  if (career.xp >= DIVISION_EVENTS.legend.xp && (career.titles > 0 || career.rivals.length >= 5)) return 'legend';
  if (career.xp >= DIVISION_EVENTS.elite.xp && (career.rivals.length >= 2 || career.wins >= 4)) return 'elite';
  if (career.xp >= DIVISION_EVENTS.pro.xp && (career.wins >= 1 || modes >= 4)) return 'pro';
  if (career.xp >= DIVISION_EVENTS.challenger.xp && modes >= 2) return 'challenger';
  return 'rookie';
}

export function vehicleDivision(car: VehicleDef): Division {
  return car.division ?? (car.unlockLevel >= 2 ? 'challenger' : 'rookie');
}

export function vehicleAvailable(career: CareerData, car: VehicleDef): boolean {
  return careerLevel(career.xp) >= car.unlockLevel && divisionIndex(careerDivision(career)) >= divisionIndex(vehicleDivision(car));
}

export function masteryLevel(mastery: Mastery): number {
  const points = mastery.distance / 1000 + mastery.finishes * 2;
  return [0, 5, 14, 30, 54].filter((target) => points >= target).length;
}

export function careerCompletion(career: CareerData, distance: number): number {
  const medals = achievements(career, distance);
  const achievementsDone = medals.filter((a) => a.value >= a.goal).length;
  const mastered = Object.values(career.mastery).filter((entry) => masteryLevel(entry) >= 5).length;
  const trophies = DIVISIONS.filter((division) => (career.trophies[division] ?? 0) > 0).length;
  return Math.floor(100 * (
    0.20 * divisionIndex(careerDivision(career)) / 4 + 0.20 * career.owned.length / VEHICLES.length +
    0.15 * career.challenges.length / CHALLENGES.length + 0.15 * career.rivals.length / 7 +
    0.10 * achievementsDone / medals.length + 0.10 * mastered / VEHICLES.length + 0.10 * trophies / DIVISIONS.length
  ));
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
    jumps: 0, airtime: 0, nearMisses: 0, earned: 0, challenges: [], records: {}, rivals: [], championship: null, titles: 0, history: [], mastery: {}, trophies: {}, promotionRewards: [], cosmetics: {},
  };
}

export const CHALLENGES = [
  { id: 'first-shift', name: 'First Shift', mode: 'time', reward: 850, detail: 'Beat the Time Attack target.' },
  { id: 'sideways', name: 'Sideways Society', mode: 'drift', reward: 900, detail: 'Bank 2,500 drift points in a single session.' },
  { id: 'headliner', name: 'Headliner', mode: 'sprint', reward: 1200, detail: 'Beat all three rivals to the finish.' },
  { id: 'air-mail', name: 'Air Mail', mode: 'stunt', reward: 950, detail: 'Land a total of five seconds of airtime in one run.' },
  { id: 'launch-window', name: 'Launch Window', mode: 'drag', reward: 1250, detail: 'Win the drag race with a clean launch.', division: 'challenger' },
  { id: 'apex-line', name: 'Apex Line', mode: 'circuit', reward: 2250, detail: 'Win a three-lap race at Vesper Raceway.', division: 'pro' },
  { id: 'the-cut', name: 'The Cut', mode: 'elimination', reward: 3200, detail: 'Be the last driver standing.', division: 'elite' },
  { id: 'crown-run', name: 'Crown Run', mode: 'championship', reward: 6000, detail: 'Win a four-round championship on aggregate.', division: 'legend' },
] as const satisfies readonly { id: string; name: string; mode: RunMode; reward: number; detail: string; division?: Division }[];

export function challengeAvailable(career: CareerData, challenge: typeof CHALLENGES[number]): boolean {
  if (challenge.id === 'crown-run' && career.championship && career.championship.division !== 'legend') return false;
  return !('division' in challenge) || divisionIndex(careerDivision(career)) >= divisionIndex(challenge.division);
}

export function achievements(career: CareerData, distance: number) {
  return [
    { name: 'Night Shift', detail: 'Drive 5 km', value: distance / 1000, goal: 5 },
    { name: 'Sideways', detail: 'Bank 10,000 drift points', value: career.driftPoints, goal: 10000 },
    { name: 'Frequent Flyer', detail: 'Land 10 scored jumps', value: career.jumps, goal: 10 },
    { name: 'Thread the Needle', detail: 'Make 15 near misses', value: career.nearMisses, goal: 15 },
    { name: 'First Across', detail: 'Win a race', value: career.wins, goal: 1 },
    { name: 'Crown keeper', detail: 'Win a Championship series', value: career.titles, goal: 1 },
    { name: 'Rival hunter', detail: 'Beat every rival', value: career.rivals.length, goal: 7 },
    { name: 'One with the machine', detail: 'Reach mastery level 5 on any car', value: Math.max(0, ...Object.values(career.mastery).map(masteryLevel)), goal: 5 },
    { name: 'Collector', detail: 'Own 4 cars', value: career.owned.length, goal: 4 },
  ];
}
