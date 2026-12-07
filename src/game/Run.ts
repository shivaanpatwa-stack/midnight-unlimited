export type RunMode = 'endless' | 'drift' | 'time' | 'sprint' | 'stunt' | 'zen' | 'custom';

export const RUN_MODES = {
  endless: { name: 'Endless Drive', category: 'Free roam', detail: 'Chase a higher score across an endless night highway.', target: 'Bank points and credits as you drive' },
  drift: { name: 'Drift Session', category: 'Style', detail: 'Link slides and bank drift points before time runs out.', target: 'Bank 2,500 drift points in 60 seconds' },
  time: { name: 'Time Attack', category: 'Speed', detail: 'A fixed route. A clean road. Just you and the clock.', target: 'Cover 2.5 km in 65 seconds' },
  sprint: { name: 'AI Sprint Race', category: 'Race', detail: 'Line up against three rivals on a closed expressway.', target: 'Finish first over 3 km' },
  stunt: { name: 'Stunt Run', category: 'Style', detail: 'Hit the kickers and land jumps to earn airtime.', target: 'Bank 5 seconds of airtime in 75 seconds' },
  zen: { name: 'Zen Drive', category: 'Free roam', detail: 'A quiet coastal drive without traffic or score popups.', target: 'Drive at your own pace' },
  custom: { name: 'Custom Run', category: 'Free roam', detail: 'Choose the road, weather and amount of traffic.', target: 'Set your own driving conditions' },
} satisfies Record<RunMode, { name: string; category: string; detail: string; target: string }>;

export const RUN_LIMITS = {
  drift: { seconds: 60, goal: 2500 },
  time: { seconds: 65, goal: 2500 },
  sprint: { seconds: 130, goal: 3000 },
  stunt: { seconds: 75, goal: 5 },
};

export interface RunStatus {
  mode: RunMode;
  countdown: number;
  elapsed: number;
  remaining: number | null;
  goal: number;
  progress: number;
  place: number;
  challengeId: string | null;
}

export interface RunResult extends RunStatus {
  success: boolean;
  distance: number;
  score: number;
  topSpeedKmh: number;
  credits: number;
  xp: number;
}

export function newRun(mode: RunMode, challengeId: string | null): RunStatus {
  const limit = mode in RUN_LIMITS ? RUN_LIMITS[mode as keyof typeof RUN_LIMITS] : null;
  return {
    mode, challengeId, countdown: limit ? 3 : 0, elapsed: 0,
    remaining: limit?.seconds ?? null, goal: limit?.goal ?? 0, progress: 0, place: 1,
  };
}
