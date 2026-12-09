export type RunMode =
  | 'endless' | 'drift' | 'time' | 'sprint' | 'stunt' | 'zen' | 'custom'
  // v1.2
  | 'elimination' | 'checkpoint' | 'drag' | 'circuit' | 'precision' | 'gymkhana' | 'survival' | 'rival' | 'championship' | 'arcade';

/** v1.2 menu categories (the main menu shows categories, not 17 buttons). */
export type ModeCategory = 'free' | 'competitive' | 'skill' | 'career';
export const MODE_CATEGORIES: Record<ModeCategory, { name: string; detail: string }> = {
  free: { name: 'Free Drive', detail: 'No pressure: cruise, explore and set your own conditions.' },
  competitive: { name: 'Competitive Racing', detail: 'Race AI drivers: sprints, circuits, eliminations and drags.' },
  skill: { name: 'Skill Challenges', detail: 'Beat targets: drifting, jumps, gates, checkpoints and survival.' },
  career: { name: 'Career Events', detail: 'Rival ladder and championship series.' },
};

export const RUN_MODES = {
  endless: { name: 'Endless Drive', category: 'Free roam', group: 'free', detail: 'Chase a higher score across an endless night highway.', target: 'Bank points and credits as you drive' },
  zen: { name: 'Zen Drive', category: 'Free roam', group: 'free', detail: 'A quiet coastal drive without traffic or score popups.', target: 'Drive at your own pace' },
  custom: { name: 'Custom Run', category: 'Free roam', group: 'free', detail: 'Choose the road, weather and amount of traffic.', target: 'Set your own driving conditions' },
  sprint: { name: 'AI Sprint Race', category: 'Race', group: 'competitive', detail: 'Line up against three rivals on a closed expressway.', target: 'Finish first over 3 km' },
  circuit: { name: 'Circuit Racing', category: 'Race', group: 'competitive', detail: 'Three laps of a closed circuit against five AI drivers. Positions update live.', target: 'Win a 3-lap race' },
  elimination: { name: 'Elimination', category: 'Race', group: 'competitive', detail: 'Six cars start. Every 30 seconds the driver in last place is out.', target: 'Be the last car running' },
  drag: { name: 'Drag Race', category: 'Race', group: 'competitive', detail: 'A dead-straight quarter mile. Nail the launch, shift on time, beat the other lane.', target: 'Win over 402 m' },
  drift: { name: 'Drift Session', category: 'Style', group: 'skill', detail: 'Link slides and bank drift points before time runs out.', target: 'Bank 2,500 drift points in 60 seconds' },
  time: { name: 'Time Attack', category: 'Speed', group: 'skill', detail: 'A fixed route. A clean road. Just you and the clock.', target: 'Cover 2.5 km in 65 seconds' },
  stunt: { name: 'Stunt Run', category: 'Style', group: 'skill', detail: 'Hit the kickers and land jumps to earn airtime.', target: 'Bank 5 seconds of airtime in 75 seconds' },
  checkpoint: { name: 'Checkpoint Rush', category: 'Speed', group: 'skill', detail: 'Live traffic and a ticking clock. Every checkpoint adds time — keep it alive.', target: 'Reach 10 checkpoints' },
  precision: { name: 'Precision Challenge', category: 'Control', group: 'skill', detail: 'Thread narrow cone gates at speed. Accuracy matters more than pace.', target: 'Clear 24 of 30 gates' },
  gymkhana: { name: 'Gymkhana', category: 'Style', group: 'skill', detail: 'An arena of cones, gates, drift zones and kickers. Score everything in two minutes.', target: 'Score 6,000 points' },
  survival: { name: 'Survival Arena', category: 'Control', group: 'skill', detail: 'Barricades, barrels and oil keep coming. Protect your hull and grab repairs.', target: 'Survive 120 seconds' },
  arcade: { name: 'Arcade Challenge', category: 'Mixed', group: 'skill', detail: 'Three random objectives on a random road. A new set every day, or shuffle.', target: 'Complete all three objectives' },
  rival: { name: 'Rival Battles', category: 'Career', group: 'career', detail: 'One-on-one against named rivals, each with a personality and a home road.', target: 'Beat the next rival on the ladder' },
  championship: { name: 'Championship', category: 'Career', group: 'career', detail: 'A four-round series against five drivers. Points for every finish.', target: 'Win the championship' },
} satisfies Record<RunMode, { name: string; category: string; group: ModeCategory; detail: string; target: string }>;

export const RUN_LIMITS = {
  drift: { seconds: 60, goal: 2500 },
  time: { seconds: 65, goal: 2500 },
  sprint: { seconds: 130, goal: 3000 },
  stunt: { seconds: 75, goal: 5 },
};

/** What a new mode shows in the HUD objective panel (built by its controller each frame). */
export interface ObjectiveView {
  label: string;
  /** Right-hand value (usually a time). */
  time: string;
  /** Under the bar: progress text. */
  progress: string;
  /** Bar fill 0..1. */
  fill: number;
  /** Position / lap text on the right of the readout. */
  position: string;
  /** Optional extra lines (arcade checklist, hull). */
  lines?: string[];
}

export interface RunStatus {
  mode: RunMode;
  countdown: number;
  elapsed: number;
  remaining: number | null;
  goal: number;
  progress: number;
  place: number;
  challengeId: string | null;
  /** v1.2 modes: objective panel content (null = use the v1.1 objective rules). */
  objective: ObjectiveView | null;
}

export interface RunResult extends RunStatus {
  success: boolean;
  completed: boolean;
  promotion?: string;
  distance: number;
  score: number;
  topSpeedKmh: number;
  credits: number;
  xp: number;
  /** v1.2: dedicated results content. */
  title?: string;
  details?: [string, string][];
  /** Standings / leaderboard table. */
  table?: { head: string[]; rows: string[][]; highlight: number };
  /** Personal record line (e.g. "New record: 9.84 s"). */
  record?: string;
  /** Championship: show a "Next round" button. */
  nextRound?: boolean;
  /** v1.3: the run ended because the car reached 0 % integrity (DNF in races). */
  disabled?: boolean;
  /** v1.3: integrity summary for results screens. */
  damage?: RunDamageSummary;
}

/** v1.3: what happened to the car during the run. */
export interface RunDamageSummary {
  enabled: boolean;
  /** Integrity at the end (0..100, whole number). */
  final: number;
  lowest: number;
  collisions: number;
  damageTaken: number;
  recovered: number;
  /** Longest clean-driving streak (m). */
  bestClean: number;
  cleanRecord: boolean;
  /** Credits awarded for finishing without taking damage (0 if none). */
  flawlessBonus: number;
}

export function newRun(mode: RunMode, challengeId: string | null): RunStatus {
  const limit = mode in RUN_LIMITS ? RUN_LIMITS[mode as keyof typeof RUN_LIMITS] : null;
  return {
    mode, challengeId, countdown: limit ? 3 : 0, elapsed: 0,
    remaining: limit?.seconds ?? null, goal: limit?.goal ?? 0, progress: 0, place: 1, objective: null,
  };
}
