/**
 * v1.2 game modes. Each mode is a controller: it picks its road (biome, layout, seed), sets up rivals
 * and track objects, runs its rules every fixed step, describes its HUD objective and builds a
 * dedicated results screen. Game owns the world; modes only talk to it through ModeContext.
 */
import { Rng, clamp } from '../core/rng';
import type { AiDifficulty } from '../core/Settings';
import type { VehiclePhysics } from '../physics/VehiclePhysics';
import type { Personality } from '../traffic/RacerAI';
import type { RivalEntry, RoadAgent, TrafficManager } from '../traffic/TrafficManager';
import { VEHICLES, getVehicleDef } from '../vehicles/VehicleDefs';
import type { BiomeId } from '../world/Biomes';
import type { ObstacleEvent, Obstacles } from '../world/Obstacles';
import { LANES, type Road, type RoadLayout } from '../world/Road';
import { careerDivision, DIVISIONS, divisionIndex, type CareerData } from './Career';
import type { Division } from '../vehicles/VehicleDefs';
import type { ObjectiveView, RunMode, RunStatus } from './Run';

// ---------------------------------------------------------------- shared types

export interface ModeContext {
  readonly player: VehiclePhysics;
  readonly road: Road;
  readonly traffic: TrafficManager;
  readonly obstacles: Obstacles;
  readonly run: RunStatus;
  readonly startS: number;
  readonly difficulty: AiDifficulty;
  readonly career: CareerData;
  readonly vehicleId: string;
  readonly seed: number;
  /** Live counters kept by Game. */
  readonly bankedDrift: number;
  readonly airtime: number;
  readonly nearMisses: number;
  readonly crashes: number;
  readonly nitroUsed: number;
  readonly topSpeed: number;
  /** Strongest traffic / wall impact since the last step (reset by Game). */
  readonly impact: number;
  /** Hold the throttle closed for this many seconds (drag jump start). */
  hold: number;
  /** v1.3: shared vehicle integrity (0..100). */
  readonly integrity: number;
  /** v1.3: true once the car reached 0 % integrity (the run is ending as a DNF / wreck). */
  readonly disabled: boolean;
  /** v1.3: integrity removed by collisions during the current step. */
  readonly stepDamage: number;
  /** v1.3: rule damage / repairs on the shared integrity (Survival stall drain, repair pickups). */
  damage(amount: number): void;
  repair(amount: number): number;
  end(success: boolean): void;
  popup(text: string, value: string, kind: 'good' | 'bad' | 'info'): void;
  sound(kind: 'good' | 'bad' | 'tick'): void;
}

export interface ModeRoute {
  biome: BiomeId;
  layout: RoadLayout;
  seed: number;
  rain: boolean | null;
  /** Civilian traffic scale (0 = none). */
  traffic: number;
  countdown: number;
  /** Seconds, or null for no clock. */
  limit: number | null;
}

export interface ModeFinish {
  title: string;
  details: [string, string][];
  table?: { head: string[]; rows: string[][]; highlight: number };
  /** Record key (career.records), value and whether lower is better. */
  record?: { key: string; value: number; lower: boolean; text: string };
  credits: number;
  xp: number;
  win?: boolean;
  nextRound?: boolean;
}

export interface ModeController {
  readonly mode: RunMode;
  route(): ModeRoute;
  setup(ctx: ModeContext): void;
  /** During the countdown (drag launch timing). */
  preStart?(ctx: ModeContext, dt: number, throttle: boolean): void;
  step(ctx: ModeContext, dt: number, events: readonly ObstacleEvent[], count: number): void;
  objective(ctx: ModeContext): ObjectiveView;
  finish(ctx: ModeContext, success: boolean): ModeFinish;
  /** Finish / start line to show (absolute s), or null. */
  finishLine(ctx: ModeContext): number | null;
}

export interface ModeOptions {
  difficulty: AiDifficulty;
  track?: number;
  seriesDivision?: Division;
  rivalId?: string;
  arcade?: 'daily' | 'shuffle';
  arcadeSeed?: number;
}

// ---------------------------------------------------------------- helpers

export const fmtTime = (t: number): string => {
  if (!Number.isFinite(t) || t <= 0) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m > 0 ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)} s`;
};
const num = (n: number) => Math.round(n).toLocaleString('en-US');

const DIFF_ORDER: AiDifficulty[] = ['easy', 'normal', 'hard', 'expert'];
function shiftDifficulty(base: AiDifficulty, chosen: AiDifficulty): AiDifficulty {
  const i = clamp(DIFF_ORDER.indexOf(base) + DIFF_ORDER.indexOf(chosen) - 1, 0, 3);
  return DIFF_ORDER[i];
}

/** Fictional AI drivers. */
const DRIVERS: { name: string; personality: Personality; car: string }[] = [
  { name: 'Aki Mori', personality: 'technical', car: 'raiden-kai' },
  { name: 'Rafe Dumont', personality: 'aggressive', car: 'warhound-v8' },
  { name: 'Sana Ito', personality: 'consistent', car: 'shiden-four' },
  { name: 'Tomo Hayashi', personality: 'drifter', car: 'tsubame-gs' },
  { name: 'Mara Quill', personality: 'defensive', car: 'kestrel-600s' },
  { name: 'Jett Ward', personality: 'balanced', car: 'chrono-84' },
  { name: 'Yuna Sato', personality: 'technical', car: 'meridian-z' },
];

function field(count: number, difficulty: AiDifficulty, playerCar: string, offset = 0): RivalEntry[] {
  const out: RivalEntry[] = [];
  for (let i = 0; out.length < count && i < DRIVERS.length * 2; i++) {
    const d = DRIVERS[(i + offset) % DRIVERS.length];
    if (out.some((e) => e.name === d.name)) continue;
    const car = d.car === playerCar ? 'vesper-rs' : d.car;
    out.push({ carId: car, name: d.name, personality: d.personality, difficulty });
  }
  return out;
}

export interface RaceRow { name: string; car: string; player: boolean; time: number; progress: number; finished: boolean; out: number }

/** Order: finished (by time), then by distance covered. */
function standings(ctx: ModeContext, playerTime: number, playerFinished: boolean): RaceRow[] {
  // A disabled player is classified behind every car still running (DNF).
  const rows: RaceRow[] = [{ name: 'You', car: getVehicleDef(ctx.vehicleId).name, player: true, time: playerTime, progress: ctx.player.roadS - ctx.startS, finished: playerFinished, out: ctx.disabled && !playerFinished ? 2 : 0 }];
  for (const a of ctx.traffic.agents) {
    if (!a.rival || !a.brain || !a.name) continue;
    rows.push({ name: a.name, car: getVehicleDef(a.carId).name, player: false, time: a.finishTime, progress: a.s - ctx.startS, finished: a.finished, out: a.eliminated ? 1 : 0 });
  }
  rows.sort((x, y) => (x.out - y.out) || (Number(y.finished) - Number(x.finished)) || (x.finished && y.finished ? x.time - y.time : y.progress - x.progress));
  return rows;
}

function raceTable(rows: RaceRow[], winnerTime: number): ModeFinish['table'] {
  return {
    head: ['Pos', 'Driver', 'Car', 'Time'],
    rows: rows.map((r, i) => [String(i + 1), r.name, r.car, r.finished ? (i === 0 ? fmtTime(r.time) : `+${(r.time - winnerTime).toFixed(2)} s`) : r.player ? 'DNF' : 'On track']),
    highlight: rows.findIndex((r) => r.player),
  };
}

const PLACE_CREDITS = [1500, 1050, 750, 520, 360, 240, 160, 100];
const PLACE_XP = [420, 320, 250, 190, 150, 120, 100, 80];

// ---------------------------------------------------------------- circuits

export const CIRCUITS: { name: string; biome: BiomeId; seed: number; laps: number }[] = [
  { name: 'Vesper Raceway', biome: 'motorsport', seed: 4101, laps: 3 },
  { name: 'Neon Loop', biome: 'city', seed: 4202, laps: 3 },
  { name: 'Cedar Ring', biome: 'forest', seed: 4303, laps: 3 },
  { name: 'Meridian GP', biome: 'cyberpunk', seed: 4404, laps: 3 },
  { name: 'Whiteglass Ring', biome: 'snow', seed: 4505, laps: 3 },
];

class CircuitRace implements ModeController {
  readonly mode: RunMode;
  private laps: number;
  private L = 0;
  private lapStart = 0;
  private sector = 0;
  private lap = 1;
  private best = Infinity;
  private place = 1;
  private finished = false;
  private finishTime = 0;
  private opts: ModeOptions;
  private track: number;
  private roster: RivalEntry[] | null;
  constructor(opts: ModeOptions, track: number, roster: RivalEntry[] | null = null, mode: RunMode = 'circuit', laps?: number) {
    this.opts = opts;
    this.track = track;
    this.roster = roster;
    this.mode = mode;
    this.laps = laps ?? CIRCUITS[track].laps;
  }
  route(): ModeRoute {
    const t = CIRCUITS[this.track];
    return { biome: t.biome, layout: 'circuit', seed: t.seed, rain: false, traffic: 0, countdown: 3, limit: null };
  }
  setup(ctx: ModeContext): void {
    this.L = ctx.road.loopLength;
    this.markSectors(ctx, 1);
    ctx.traffic.startRace({ start: ctx.startS, distance: this.laps * this.L, rivals: this.roster ?? field(5, this.opts.difficulty, ctx.vehicleId), seed: ctx.seed, match: ctx.player.stats });
  }
  private markSectors(ctx: ModeContext, lap: number): void {
    for (const fraction of [1 / 3, 2 / 3]) {
      ctx.obstacles.add('checkpoint', ctx.startS + this.L * (lap - 1 + fraction), 0);
    }
  }

  step(ctx: ModeContext): void {
    const prog = ctx.player.roadS - ctx.startS;
    this.place = ctx.traffic.getRacePlace(ctx.player.roadS);
    ctx.run.place = this.place;
    const lapNow = Math.floor(prog / this.L) + 1;
    const sectorNow = Math.floor(prog / (this.L / 3));
    if (sectorNow > this.sector) {
      this.sector = sectorNow;
      if (sectorNow % 3) ctx.popup(`Sector ${sectorNow % 3} complete`, fmtTime(ctx.run.elapsed - this.lapStart), 'info');
    }
    if (lapNow > this.lap && !this.finished) {
      const lt = ctx.run.elapsed - this.lapStart;
      const newBest = lt < this.best;
      this.best = Math.min(this.best, lt);
      this.lapStart = ctx.run.elapsed;
      this.lap = lapNow;
      if (lapNow <= this.laps) {
        this.markSectors(ctx, lapNow);
        ctx.popup(lapNow === this.laps ? 'Final lap' : `Lap ${lapNow} / ${this.laps}`, fmtTime(lt) + (newBest ? ' · best' : ''), newBest ? 'good' : 'info');
      }
    }
    if (!this.finished && prog >= this.laps * this.L) {
      this.finished = true;
      this.finishTime = ctx.run.elapsed;
      ctx.end(this.place === 1);
    }
    // Safety net: never run forever (e.g. stopped); ~4 minutes per 10 km.
    if (ctx.run.elapsed > (this.laps * this.L) / 9 + 60) ctx.end(false);
  }
  objective(ctx: ModeContext): ObjectiveView {
    const prog = ctx.player.roadS - ctx.startS;
    return {
      label: `Lap ${Math.min(this.lap, this.laps)} / ${this.laps}`, time: fmtTime(ctx.run.elapsed),
      progress: `Sector ${this.sector % 3 + 1}/3 · Best ${Number.isFinite(this.best) ? fmtTime(this.best) : '—'}`,
      fill: clamp(prog / (this.laps * this.L), 0, 1), position: `P${this.place} / ${ctx.traffic.racers().length + 1}`,
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const rows = standings(ctx, this.finished ? this.finishTime : 0, this.finished);
    const pos = rows.findIndex((r) => r.player);
    ctx.run.place = pos + 1;
    const winner = rows.find((r) => r.finished)?.time ?? 0;
    const t = CIRCUITS[this.track];
    return {
      title: !this.finished ? (ctx.disabled ? 'DNF · Vehicle disabled' : 'Race abandoned') : pos === 0 ? 'Victory' : `Finished P${pos + 1}`,
      details: [['Track', t.name], ['Position', `${pos + 1} / ${rows.length}`], ['Race time', this.finished ? fmtTime(this.finishTime) : 'DNF'], ['Best lap', Number.isFinite(this.best) ? fmtTime(this.best) : '—']],
      table: raceTable(rows, winner),
      record: Number.isFinite(this.best) ? { key: `circuit:${this.track}`, value: this.best, lower: true, text: `best lap ${fmtTime(this.best)}` } : undefined,
      credits: this.finished ? PLACE_CREDITS[pos] ?? 100 : 0, xp: this.finished ? PLACE_XP[pos] ?? 80 : 60, win: success && pos === 0,
    };
  }
  finishLine(ctx: ModeContext): number | null {
    const prog = ctx.player.roadS - ctx.startS;
    return ctx.startS + Math.min(this.laps, Math.floor(prog / this.L) + 1) * this.L;
  }
  /** For championships. */
  order(ctx: ModeContext): RaceRow[] {
    return standings(ctx, this.finished ? this.finishTime : 0, this.finished);
  }
}

// ---------------------------------------------------------------- sprint (rival battles + championship)

class SprintRace implements ModeController {
  private place = 1;
  private finished = false;
  private finishTime = 0;
  readonly mode: RunMode;
  private r: { biome: BiomeId; seed: number; distance: number };
  private roster: RivalEntry[];
  constructor(mode: RunMode, r: { biome: BiomeId; seed: number; distance: number }, roster: RivalEntry[]) {
    this.mode = mode;
    this.r = r;
    this.roster = roster;
  }
  route(): ModeRoute {
    return { biome: this.r.biome, layout: 'closed', seed: this.r.seed, rain: false, traffic: 0, countdown: 3, limit: null };
  }
  setup(ctx: ModeContext): void {
    ctx.traffic.startRace({ start: ctx.startS, distance: this.r.distance, rivals: this.roster, seed: ctx.seed, match: ctx.player.stats });
  }
  step(ctx: ModeContext): void {
    this.place = ctx.traffic.getRacePlace(ctx.player.roadS);
    ctx.run.place = this.place;
    if (!this.finished && ctx.player.roadS - ctx.startS >= this.r.distance) {
      this.finished = true;
      this.finishTime = ctx.run.elapsed;
      ctx.end(this.place === 1);
    }
    if (ctx.run.elapsed > this.r.distance / 12 + 45) ctx.end(false);
  }
  objective(ctx: ModeContext): ObjectiveView {
    const prog = ctx.player.roadS - ctx.startS;
    return {
      label: this.roster.length === 1 ? `vs ${this.roster[0].name}` : 'Reach the finish', time: fmtTime(ctx.run.elapsed),
      progress: `${(prog / 1000).toFixed(2)} / ${(this.r.distance / 1000).toFixed(1)} km`, fill: clamp(prog / this.r.distance, 0, 1),
      position: `P${this.place} / ${this.roster.length + 1}`,
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const rows = standings(ctx, this.finishTime, this.finished);
    const pos = rows.findIndex((r) => r.player);
    ctx.run.place = pos + 1;
    const winner = rows.find((r) => r.finished)?.time ?? 0;
    return {
      title: !this.finished ? (ctx.disabled ? 'DNF · Vehicle disabled' : 'Race abandoned') : pos === 0 ? 'Victory' : `Finished P${pos + 1}`,
      details: [['Position', `${pos + 1} / ${rows.length}`], ['Race time', this.finished ? fmtTime(this.finishTime) : 'DNF'], ['Distance', `${(this.r.distance / 1000).toFixed(1)} km`]],
      table: raceTable(rows, winner), credits: this.finished ? PLACE_CREDITS[pos] ?? 100 : 0, xp: this.finished ? PLACE_XP[pos] ?? 80 : 60, win: success && pos === 0,
    };
  }
  finishLine(ctx: ModeContext): number | null {
    return ctx.startS + this.r.distance;
  }
  order(ctx: ModeContext): RaceRow[] {
    return standings(ctx, this.finishTime, this.finished);
  }
}

// ---------------------------------------------------------------- elimination

class Elimination implements ModeController {
  readonly mode: RunMode;
  private readonly interval = 30;
  private timer = 30;
  private out: string[] = [];
  private playerOut = false;
  private place = 1;
  private opts: ModeOptions;
  private roster: RivalEntry[] | null;
  private where: { biome: BiomeId; seed: number };
  constructor(opts: ModeOptions, roster: RivalEntry[] | null = null, mode: RunMode = 'elimination', where: { biome: BiomeId; seed: number } = { biome: 'city', seed: 8080 }) {
    this.opts = opts;
    this.roster = roster;
    this.where = where;
    this.mode = mode;
  }
  route(): ModeRoute {
    return { biome: this.where.biome, layout: 'closed', seed: this.where.seed, rain: false, traffic: 0, countdown: 3, limit: null };
  }
  setup(ctx: ModeContext): void {
    ctx.traffic.startRace({ start: ctx.startS, distance: 1e6, rivals: this.roster ?? field(5, this.opts.difficulty, ctx.vehicleId, 2), seed: ctx.seed, match: ctx.player.stats });
  }
  step(ctx: ModeContext, dt: number): void {
    this.place = ctx.traffic.getRacePlace(ctx.player.roadS);
    ctx.run.place = this.place;
    this.timer -= dt;
    if (this.timer <= 5 && this.timer + dt > Math.ceil(this.timer) && this.timer > 0) ctx.sound('tick');
    if (this.timer <= 0) {
      const racers = ctx.traffic.racers();
      this.timer = this.interval;
      // Last place among the drivers still in.
      let last: RoadAgent | null = null;
      for (const a of racers) if (!last || a.s < last.s) last = a;
      if (!last || ctx.player.roadS < last.s) {
        this.playerOut = true;
        ctx.popup('Eliminated', `P${racers.length + 1}`, 'bad');
        ctx.end(false);
        return;
      }
      ctx.traffic.eliminate(last);
      this.out.push(last.name);
      ctx.popup(`${last.name} is out`, `${racers.length - 1 + 1} left`, 'info');
      if (racers.length - 1 === 0) ctx.end(true);
    }
  }
  objective(ctx: ModeContext): ObjectiveView {
    const left = ctx.traffic.racers().length + 1;
    return {
      label: 'Stay out of last place', time: `Out in ${Math.ceil(this.timer)} s`, progress: `${left} cars left`,
      fill: clamp(this.timer / this.interval, 0, 1), position: `P${this.place} / ${left}`,
    };
  }
  private isOut(ctx: ModeContext): boolean {
    return this.playerOut || ctx.disabled;
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const total = this.out.length + ctx.traffic.racers().length + 1;
    const pos = this.isOut(ctx) ? ctx.traffic.racers().length + 1 : success ? 1 : this.place;
    ctx.run.place = pos;
    const rows: string[][] = [];
    const names = this.order(ctx);
    names.forEach((n, i) => rows.push([String(i + 1), n, i === 0 && success ? 'Winner' : this.out.includes(n) ? 'Eliminated' : n === 'You' && ctx.disabled ? 'DNF' : n === 'You' && this.playerOut ? 'Eliminated' : 'Running']));
    return {
      title: success ? 'Last car running' : ctx.disabled ? 'DNF · Vehicle disabled' : this.playerOut ? 'Eliminated' : 'Run ended',
      details: [['Position', `${pos} / ${total}`], ['Survived', fmtTime(ctx.run.elapsed)], ['Eliminated rivals', String(this.out.length)]],
      table: { head: ['Pos', 'Driver', 'Status'], rows, highlight: names.indexOf('You') },
      record: ctx.disabled ? undefined : { key: 'elimination', value: pos, lower: true, text: `best finish P${pos}` },
      credits: PLACE_CREDITS[pos - 1] ?? 100, xp: PLACE_XP[pos - 1] ?? 80, win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
  order(ctx: ModeContext): string[] {
    const racers = ctx.traffic.racers().sort((a, b) => b.s - a.s).map((a) => a.name);
    const alive = this.isOut(ctx) ? [...racers, 'You'] : [...racers.filter((_, i) => i < this.place - 1), 'You', ...racers.filter((_, i) => i >= this.place - 1)];
    return [...alive, ...[...this.out].reverse()];
  }
}

// ---------------------------------------------------------------- drag race

class DragRace implements ModeController {
  readonly mode: RunMode = 'drag';
  private readonly distance = 402.336;
  private reaction = -1;
  private jump = false;
  private finished = false;
  private et = 0;
  private trap = 0;
  private eighth = 0;
  private sixty = 0;
  private rival: RivalEntry | null = null;
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
  }
  route(): ModeRoute {
    return { biome: 'industrial', layout: 'drag', seed: 9090, rain: false, traffic: 0, countdown: 3, limit: 40 };
  }
  setup(ctx: ModeContext): void {
    // A rival car close to the player's own car in pace.
    const mine = getVehicleDef(ctx.vehicleId).stats;
    const pool = VEHICLES.filter((v) => v.id !== ctx.vehicleId).sort((a, b) => Math.abs(a.stats.accel - mine.accel) - Math.abs(b.stats.accel - mine.accel));
    const pick = pool[new Rng(ctx.seed).int(0, 2)];
    this.rival = { carId: pick.id, name: 'Jett Ward', personality: 'consistent', difficulty: this.opts.difficulty };
    ctx.traffic.startRace({ start: ctx.startS, distance: this.distance, rivals: [this.rival], seed: ctx.seed, match: ctx.player.stats, grid: [[1, 0]] });
  }
  preStart(ctx: ModeContext, _dt: number, throttle: boolean): void {
    if (throttle && ctx.run.countdown < 0.35 && !this.jump) {
      this.jump = true;
      ctx.popup('Jump start', this.opts.difficulty === 'easy' ? '+0.3 s' : '+0.6 s', 'bad');
    }
  }
  step(ctx: ModeContext): void {
    const t = ctx.run.elapsed;
    if (this.jump && t < 0.02) ctx.hold = this.opts.difficulty === 'easy' ? 0.3 : 0.6;
    if (this.reaction < 0 && ctx.player.throttle > 0.5 && ctx.hold <= 0) {
      this.reaction = this.jump ? 0 : t;
      if (!this.jump && this.reaction < 0.2) {
        ctx.popup('Perfect launch', `${this.reaction.toFixed(3)} s`, 'good');
        ctx.player.addNitro(0.3);
      }
    }
    const prog = ctx.player.roadS - ctx.startS;
    if (!this.sixty && prog >= 18.29) this.sixty = t;
    if (!this.eighth && prog >= this.distance / 2) this.eighth = t;
    if (!this.finished && prog >= this.distance) {
      this.finished = true;
      this.et = t;
      this.trap = ctx.player.speed * 3.6;
      const r = ctx.traffic.agents.find((a) => a.rival && a.brain);
      ctx.end(!r || !r.finished || r.finishTime > t);
    }
  }
  objective(ctx: ModeContext): ObjectiveView {
    const prog = clamp(ctx.player.roadS - ctx.startS, 0, this.distance);
    const place = ctx.traffic.getRacePlace(ctx.player.roadS);
    return {
      label: 'Quarter mile', time: fmtTime(ctx.run.elapsed), progress: `${Math.round(prog)} / 402 m`,
      fill: prog / this.distance, position: place === 1 ? 'Leading' : 'Behind',
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const r = ctx.traffic.agents.find((a) => a.rival && a.brain);
    const rivalEt = r?.finished ? r.finishTime : 0;
    ctx.run.place = success ? 1 : 2;
    return {
      title: !this.finished ? (ctx.disabled ? 'DNF · Vehicle disabled' : 'Run aborted') : success ? 'Win light' : 'Beaten to the line',
      details: [
        ['Reaction', this.jump ? 'Jump start' : this.reaction >= 0 ? `${this.reaction.toFixed(3)} s` : '—'],
        ['60 ft', this.sixty ? `${this.sixty.toFixed(3)} s` : '—'], ['1/8 mile', this.eighth ? `${this.eighth.toFixed(3)} s` : '—'],
        ['Elapsed time', this.finished ? `${this.et.toFixed(3)} s` : '—'], ['Trap speed', this.finished ? `${Math.round(this.trap)} km/h` : '—'],
        [`${this.rival?.name ?? 'Rival'} (${getVehicleDef(this.rival?.carId ?? 'kaze-gt').name})`, rivalEt ? `${rivalEt.toFixed(3)} s` : r ? `${Math.max(0, Math.round(this.distance - (r.s - ctx.startS)))} m behind` : '—'],
      ],
      record: this.finished ? { key: 'drag', value: this.et, lower: true, text: `best ${this.et.toFixed(3)} s` } : undefined,
      credits: this.finished ? (success ? 900 : 350) : 0, xp: success ? 260 : 120, win: success,
    };
  }
  finishLine(ctx: ModeContext): number | null {
    return ctx.startS + this.distance;
  }
}

// ---------------------------------------------------------------- checkpoint rush

class CheckpointRush implements ModeController {
  readonly mode: RunMode = 'checkpoint';
  private readonly goal = 10;
  private remaining = 35;
  private reached = 0;
  private nextS = 0;
  private placed = 0;
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
  }
  route(): ModeRoute {
    return { biome: 'highway', layout: 'open', seed: 2121, rain: null, traffic: 0.8, countdown: 3, limit: null };
  }
  setup(ctx: ModeContext): void {
    this.remaining = this.opts.difficulty === 'easy' ? 48 : this.opts.difficulty === 'expert' ? 30 : 36;
    this.nextS = ctx.startS + 750;
    this.placeAhead(ctx);
  }
  private placeAhead(ctx: ModeContext): void {
    while (this.placed < 40 && this.nextS < ctx.player.roadS + 2600) {
      ctx.obstacles.add('checkpoint', this.nextS, 0, { value: this.placed });
      this.placed++;
      this.nextS += 800 + this.placed * 15;
    }
  }
  step(ctx: ModeContext, dt: number, events: readonly ObstacleEvent[], count: number): void {
    for (let i = 0; i < count; i++) {
      if (events[i].kind !== 'checkpoint') continue;
      this.reached++;
      // At ~230 km/h average (with traffic) a normal run reaches 10 checkpoints with a few seconds spare.
      const bonus = Math.max(9, 15 - this.reached * 0.5) * (this.opts.difficulty === 'easy' ? 1.15 : this.opts.difficulty === 'expert' ? 0.9 : 1);
      this.remaining += bonus;
      ctx.popup(`Checkpoint ${this.reached}`, `+${bonus.toFixed(1)} s`, 'good');
      if (this.reached >= this.goal) { ctx.end(true); return; }
    }
    this.placeAhead(ctx);
    this.remaining -= dt;
    if (this.remaining <= 5 && this.remaining + dt > Math.ceil(this.remaining) && this.remaining > 0) ctx.sound('tick');
    if (this.remaining <= 0) {
      this.remaining = 0;
      ctx.end(this.reached >= this.goal);
    }
  }
  objective(ctx: ModeContext): ObjectiveView {
    const next = ctx.obstacles.list.find((o) => o.kind === 'checkpoint' && o.state === 0);
    return {
      label: this.reached >= this.goal ? 'Target met' : 'Reach the next checkpoint', time: `${this.remaining.toFixed(1)} s`,
      progress: `${this.reached} / ${this.goal} checkpoints`, fill: clamp(this.reached / this.goal, 0, 1),
      position: next ? `${Math.max(0, Math.round(next.s - ctx.player.roadS))} m` : '',
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    return {
      title: success ? 'Checkpoints cleared' : ctx.disabled ? 'Vehicle disabled' : 'Out of time',
      details: [['Checkpoints', `${this.reached}`], ['Distance', `${((ctx.player.roadS - ctx.startS) / 1000).toFixed(2)} km`], ['Time driven', fmtTime(ctx.run.elapsed)], ['Near misses', String(ctx.nearMisses)]],
      record: { key: 'checkpoint', value: this.reached, lower: false, text: `${this.reached} checkpoints` },
      credits: 120 * this.reached + (success ? 400 : 0), xp: 40 * this.reached + (success ? 150 : 0), win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
}

// ---------------------------------------------------------------- precision

class Precision implements ModeController {
  readonly mode: RunMode = 'precision';
  private readonly total = 30;
  private readonly need = 24;
  private passed = 0;
  private missed = 0;
  private limit = 110;
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
  }
  route(): ModeRoute {
    return { biome: 'coastal', layout: 'closed', seed: 7070, rain: false, traffic: 0, countdown: 3, limit: this.limit };
  }
  setup(ctx: ModeContext): void {
    const rng = new Rng(ctx.seed ^ 0x51);
    const extra = { easy: 2.55, normal: 1.8, hard: 1.2, expert: 0.95 }[this.opts.difficulty];
    const w = ctx.player.halfWidth * 2 + extra;
    let s = ctx.startS + 180;
    let d = 0;
    for (let i = 0; i < this.total; i++) {
      d = clamp(d + rng.range(-3.6, 3.6), -5.4 + w / 2, 5.4 - w / 2);
      ctx.obstacles.add('gate', s, d, { w });
      // A cone pair marks each gate from a distance.
      s += rng.range(52, 74);
    }
  }
  step(ctx: ModeContext, _dt: number, events: readonly ObstacleEvent[], count: number): void {
    for (let i = 0; i < count; i++) {
      const e = events[i];
      if (e.kind === 'gate') { this.passed++; ctx.popup('Clean', `${this.passed} / ${this.total}`, 'good'); }
      if (e.kind === 'gate-miss') { this.missed++; ctx.popup('Missed gate', `${this.missed}`, 'bad'); }
    }
    if (this.passed + this.missed >= this.total || (ctx.run.remaining !== null && ctx.run.remaining <= 0)) ctx.end(this.passed >= this.need);
  }
  objective(ctx: ModeContext): ObjectiveView {
    return {
      label: 'Thread the gates', time: `${(ctx.run.remaining ?? 0).toFixed(1)} s`, progress: `${this.passed} clean · ${this.missed} missed`,
      fill: (this.passed + this.missed) / this.total, position: `Gate ${Math.min(this.total, this.passed + this.missed + 1)} / ${this.total}`,
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const acc = (this.passed / this.total) * 100;
    const score = this.passed * 100 + Math.max(0, this.limit - ctx.run.elapsed);
    return {
      title: success ? 'Precision cleared' : ctx.disabled ? 'Vehicle disabled' : 'Not precise enough',
      details: [['Gates cleared', `${this.passed} / ${this.total}`], ['Accuracy', `${acc.toFixed(0)} %`], ['Time', fmtTime(ctx.run.elapsed)], ['Target', `${this.need} gates`]],
      record: { key: 'precision', value: score, lower: false, text: `${this.passed}/${this.total} in ${fmtTime(ctx.run.elapsed)}` },
      credits: 40 * this.passed + (success ? 500 : 0), xp: 15 * this.passed + (success ? 180 : 0), win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
}

// ---------------------------------------------------------------- gymkhana

class Gymkhana implements ModeController {
  readonly mode: RunMode = 'gymkhana';
  private goal = 6000;
  private score = 0;
  private gates = 0;
  private cones = 0;
  private slaloms = 0;
  private zoneDrift = 0;
  private lastDrift = 0;
  private lastAir = 0;
  private slalomGates = 0;
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
  }
  route(): ModeRoute {
    return { biome: 'industrial', layout: 'park', seed: 5150, rain: false, traffic: 0, countdown: 3, limit: 120 };
  }
  setup(ctx: ModeContext): void {
    this.goal = { easy: 4500, normal: 6000, hard: 7500, expert: 9000 }[this.opts.difficulty];
    const L = ctx.road.loopLength;
    // Generate the road first so the kickers exist (objects are never placed on them).
    ctx.road.ensure(ctx.startS + 4 * L + 400);
    // The same arena layout every lap (4 laps worth).
    for (let lap = 0; lap < 4; lap++) {
      const rng = new Rng(ctx.seed ^ 0x6b);
      const base = ctx.startS + lap * L;
      let s = base + (lap === 0 ? 120 : 0);
      while (s < base + L - 60) {
        const kind = rng.int(0, 3);
        const span = kind === 0 ? 120 : kind === 1 ? 90 : 80;
        if (ctx.road.rampAhead(s - 10, span + 20, 0)) { s += 40; continue; }
        if (kind === 0) {
          // Clear four alternating gates to bank the entire slalom.
          for (let i = 0; i < 4; i++) ctx.obstacles.add('gate', s + i * 30, i % 2 ? 2.3 : -2.3, { w: 4.2, tag: 'slalom', value: i });
          ctx.obstacles.add('cone', s + 15, 0);
          ctx.obstacles.add('cone', s + 75, 0);
        } else if (kind === 1) {
          // Three gates with a lateral weave.
          for (let i = 0; i < 3; i++) ctx.obstacles.add('gate', s + i * 30, rng.range(-3.8, 3.8), { w: 4.4 });
        } else if (kind === 2) {
          ctx.obstacles.add('zone', s, rng.range(-1.5, 1.5), { w: 11, len: 70, tag: 'drift' });
        } else {
          // Barrel chicane.
          ctx.obstacles.add('barrel', s, -3.6);
          ctx.obstacles.add('barrel', s + 2, -5.2);
          ctx.obstacles.add('barrel', s + 30, 3.6);
          ctx.obstacles.add('barrel', s + 32, 5.2);
        }
        s += span + rng.range(25, 50);
      }
    }
    this.lastDrift = ctx.bankedDrift;
    this.lastAir = ctx.airtime;
  }
  step(ctx: ModeContext, dt: number, events: readonly ObstacleEvent[], count: number): void {
    for (let i = 0; i < count; i++) {
      const event = events[i];
      if (event.kind === 'gate' || event.kind === 'gate-miss') {
        const clean = event.kind === 'gate';
        if (clean) { this.gates++; this.score += 260; ctx.popup('Gate', '+260', 'good'); }
        else ctx.popup('Gate missed', '', 'bad');
        if (event.o.tag === 'slalom') {
          if (event.o.value === 0) this.slalomGates = 0;
          if (clean) this.slalomGates++;
          if (event.o.value === 3 && this.slalomGates === 4) {
            this.slaloms++;
            this.score += 600;
            ctx.popup('Clean slalom', '+600', 'good');
          }
        }
      }
      if (event.kind === 'cone' || event.kind === 'barrel') {
        this.cones++;
        this.score = Math.max(0, this.score - 40);
        ctx.popup('Cone', '−40', 'bad');
      }
      if (event.kind === 'zone-enter') ctx.popup('Drift zone', 'Hold Shift and steer', 'info');
    }
    const drift = ctx.bankedDrift - this.lastDrift;
    if (drift > 0) this.score += drift * 0.33;
    this.lastDrift = ctx.bankedDrift;
    if (ctx.obstacles.zone && ctx.player.drifting) {
      const points = Math.abs(ctx.player.slip) * ctx.player.speed * dt * 36;
      this.zoneDrift += points;
      this.score += points;
    }
    const air = ctx.airtime - this.lastAir;
    if (air > 0) this.score += air * 450;
    this.lastAir = ctx.airtime;
    if (ctx.run.remaining !== null && ctx.run.remaining <= 0) ctx.end(this.score >= this.goal);
  }
  objective(ctx: ModeContext): ObjectiveView {
    return {
      label: 'Gymkhana', time: `${(ctx.run.remaining ?? 0).toFixed(1)} s`, progress: `${num(this.score)} / ${num(this.goal)} pts`,
      fill: clamp(this.score / this.goal, 0, 1), position: ctx.obstacles.zone ? 'Drift zone' : '',
      lines: [`${this.gates} gates · ${this.slaloms} clean slaloms`, `${num(this.zoneDrift)} zone drift pts · ${ctx.airtime.toFixed(1)} s airborne`],
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    return {
      title: success ? 'Gymkhana master' : ctx.disabled ? 'Vehicle disabled' : 'Time up',
      details: [['Score', num(this.score)], ['Gates', String(this.gates)], ['Clean slaloms', String(this.slaloms)], ['Zone drift', `${num(this.zoneDrift)} pts`], ['Airtime', `${ctx.airtime.toFixed(1)} s`], ['Cones hit', String(this.cones)]],
      record: { key: 'gymkhana', value: this.score, lower: false, text: `${num(this.score)} pts` },
      credits: Math.round(this.score / 9) + (success ? 500 : 0), xp: Math.round(this.score / 25) + (success ? 150 : 0), win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
}

// ---------------------------------------------------------------- survival

/**
 * v1.3: the Survival hull IS the shared vehicle integrity (one health system). Hazard damage is
 * applied by the engine's damage rules (Survival profile in damage/DamageConfig.ts), repairs go
 * through ctx.repair and the "keep moving" drain through ctx.damage. Reaching 0 % wrecks the car.
 */
class Survival implements ModeController {
  readonly mode: RunMode = 'survival';
  private readonly target = 120;
  private wave = 1;
  private nextSpawn = 0;
  private dodged = 0;
  private repairs = 0;
  private hits = 0;
  private met = false;
  private stalled = 0;
  private rng = new Rng(1);
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
  }
  route(): ModeRoute {
    return { biome: 'city', layout: 'park', seed: 6160, rain: null, traffic: 0, countdown: 3, limit: null };
  }
  setup(ctx: ModeContext): void {
    this.rng = new Rng(ctx.seed ^ 0x9e);
    this.nextSpawn = ctx.startS + 220;
  }
  private spawn(ctx: ModeContext): void {
    const s = this.nextSpawn;
    ctx.road.ensure(s + 200);
    if (ctx.road.rampAhead(s - 30, 140, 0)) { this.nextSpawn += 40; return; }
    const r = this.rng;
    const kind = r.next();
    if (kind < 0.35) {
      // Barricade blocking one or two lanes.
      const lanes = r.chance(0.3 + this.wave * 0.08) ? 2 : 1;
      const first = r.int(0, 4 - lanes);
      for (let i = 0; i < lanes; i++) ctx.obstacles.add('barricade', s, LANES[first + i], { w: 3 });
    } else if (kind < 0.6) {
      for (let i = 0; i < 3 + this.wave; i++) ctx.obstacles.add('barrel', s + r.range(0, 30), r.range(-6.5, 6.5));
    } else if (kind < 0.78) {
      ctx.obstacles.add('oil', s, r.range(-4.5, 4.5), { w: r.range(3.5, 6), len: r.range(6, 12) });
    } else {
      for (let i = 0; i < 6; i++) ctx.obstacles.add('cone', s + i * 6, r.range(-6.8, 6.8));
    }
    if (r.chance(0.28)) ctx.obstacles.add('pickup', s + 70, LANES[r.int(0, 3)], { tag: r.chance(0.7) ? 'repair' : 'nitro' });
    const spacing = { easy: 150, normal: 125, hard: 105, expert: 90 }[this.opts.difficulty];
    this.nextSpawn += Math.max(55, spacing - this.wave * 9) + r.range(0, 40);
  }
  step(ctx: ModeContext, dt: number, events: readonly ObstacleEvent[], count: number): void {
    this.stalled = ctx.player.speed < 5 ? this.stalled + dt : 0;
    if (this.stalled > 5) ctx.damage(dt * 11);
    while (this.nextSpawn < ctx.player.roadS + 420) this.spawn(ctx);
    for (let i = 0; i < count; i++) {
      const e = events[i];
      if (e.kind === 'pickup') {
        if (e.o.tag === 'repair') {
          const fixed = ctx.repair(30);
          this.repairs++;
          ctx.popup('Repair', `+${Math.round(fixed)} %`, 'good');
        } else { ctx.player.addNitro(0.5); ctx.popup('Nitro', '+50 %', 'good'); }
      }
    }
    if (ctx.stepDamage >= 0.5) { this.hits++; ctx.popup('Hull damage', `−${Math.round(ctx.stepDamage)} %`, 'bad'); }
    // Hazards left behind untouched count as dodged.
    for (const o of ctx.obstacles.list) {
      if (o.state === 0 && o.s < ctx.player.roadS - 10 && (o.kind === 'barricade' || o.kind === 'barrel')) { o.state = 2; this.dodged++; }
    }
    this.wave = 1 + Math.floor(ctx.run.elapsed / 20);
    // Reaching 0 % is handled once by the engine (vehicle disabled → results).
    if (!ctx.disabled && ctx.run.elapsed >= this.target) { this.met = true; ctx.end(true); }
  }
  objective(ctx: ModeContext): ObjectiveView {
    return {
      label: `Wave ${this.wave}`, time: fmtTime(ctx.run.elapsed), progress: `Hull ${Math.ceil(ctx.integrity)} %`,
      fill: ctx.integrity / 100, position: this.met ? 'Target met' : this.stalled > 3 ? 'Keep moving' : `${Math.ceil(this.target - ctx.run.elapsed)} s to go`,
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    return {
      title: ctx.disabled ? 'Wrecked' : success ? 'Survivor' : 'Run ended',
      details: [['Time survived', fmtTime(ctx.run.elapsed)], ['Waves', String(this.wave)], ['Hazards dodged', String(this.dodged)], ['Hits taken', String(this.hits)], ['Repairs', String(this.repairs)]],
      record: { key: 'survival', value: ctx.run.elapsed, lower: false, text: `${fmtTime(ctx.run.elapsed)} survived` },
      credits: Math.round(ctx.run.elapsed * 6) + (success ? 400 : 0), xp: Math.round(ctx.run.elapsed * 2) + (success ? 150 : 0), win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
}

// ---------------------------------------------------------------- arcade challenge

interface ArcadeGoal { id: string; label: string; target: number; unit: string; value: number; done: boolean }

class Arcade implements ModeController {
  readonly mode: RunMode = 'arcade';
  private goals: ArcadeGoal[] = [];
  private biome: BiomeId = 'highway';
  private daySeed: number;
  private cleanTimer = 0;
  private lastCrashes = 0;
  private opts: ModeOptions;
  constructor(opts: ModeOptions) {
    this.opts = opts;
    const d = new Date();
    this.daySeed = opts.arcade === 'shuffle' ? (opts.arcadeSeed ?? (Date.now() >>> 0)) : d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    const biomes: BiomeId[] = ['highway', 'city', 'industrial', 'coastal', 'expressway', 'desert', 'cyberpunk', 'forest'];
    this.biome = biomes[new Rng(this.daySeed).int(0, biomes.length - 1)];
  }
  route(): ModeRoute {
    return { biome: this.biome, layout: 'open', seed: this.daySeed % 100000, rain: null, traffic: 0.85, countdown: 3, limit: 120 };
  }
  setup(ctx: ModeContext): void {
    const rng = new Rng(this.daySeed ^ 0xa11);
    const top = ctx.player.stats.topSpeed * 3.6;
    // 0.04 s of boost refills per driving second. Leave time to use the refill in bursts.
    const nitroBudget = Math.max(3, Math.floor(ctx.player.nitro + 3.0));
    const nitroGoal = Math.min(nitroBudget, rng.int(4, 7));
    const pool: ArcadeGoal[] = [
      { id: 'drift', label: 'Bank drift points', target: 500 * rng.int(3, 5), unit: 'pts', value: 0, done: false },
      { id: 'near', label: 'Near misses', target: rng.int(4, 7), unit: '', value: 0, done: false },
      { id: 'speed', label: 'Reach top speed', target: Math.round((top * 0.82) / 10) * 10, unit: 'km/h', value: 0, done: false },
      { id: 'air', label: 'Airtime', target: rng.int(2, 4) * 0.5 + 0.5, unit: 's', value: 0, done: false },
      { id: 'distance', label: 'Distance', target: rng.int(3, 5), unit: 'km', value: 0, done: false },
      { id: 'clean', label: 'Drive clean (no crash)', target: 40, unit: 's', value: 0, done: false },
      { id: 'nitro', label: 'Nitro time', target: nitroGoal, unit: 's', value: 0, done: false },
    ];
    if (!ctx.traffic.civiliansEnabled) pool.splice(pool.findIndex(({ id }) => id === 'near'), 1);
    while (this.goals.length < 3) {
      const g = pool.splice(rng.int(0, pool.length - 1), 1)[0];
      this.goals.push(g);
    }
  }
  step(ctx: ModeContext, dt: number): void {
    if (ctx.crashes !== this.lastCrashes) { this.cleanTimer = 0; this.lastCrashes = ctx.crashes; } else if (ctx.player.speed > 11) this.cleanTimer += dt;
    for (const g of this.goals) {
      if (g.done) continue;
      switch (g.id) {
        case 'drift': g.value = ctx.bankedDrift; break;
        case 'near': g.value = ctx.nearMisses; break;
        case 'speed': g.value = Math.max(g.value, ctx.player.speed * 3.6); break;
        case 'air': g.value = ctx.airtime; break;
        case 'distance': g.value = (ctx.player.roadS - ctx.startS) / 1000; break;
        case 'clean': g.value = this.cleanTimer; break;
        case 'nitro': g.value = ctx.nitroUsed; break;
      }
      if (g.value >= g.target) { g.done = true; ctx.popup('Objective complete', g.label, 'good'); }
    }
    if (this.goals.every((g) => g.done)) ctx.end(true);
    else if (ctx.run.remaining !== null && ctx.run.remaining <= 0) ctx.end(false);
  }
  private line(g: ArcadeGoal): string {
    const v = g.unit === 's' || g.unit === 'km' ? g.value.toFixed(1) : num(g.value);
    return `${g.done ? '✓' : '○'} ${g.label}: ${v} / ${g.unit === 's' || g.unit === 'km' ? g.target : num(g.target)} ${g.unit}`.trim();
  }
  objective(ctx: ModeContext): ObjectiveView {
    const done = this.goals.filter((g) => g.done).length;
    return {
      label: this.opts.arcade === 'shuffle' ? 'Arcade · shuffle' : 'Arcade · daily', time: `${(ctx.run.remaining ?? 0).toFixed(1)} s`,
      progress: `${done} / 3 complete`, fill: done / 3, position: '', lines: this.goals.map((g) => this.line(g)),
    };
  }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const done = this.goals.filter((g) => g.done).length;
    const score = done * 1000 + (success ? Math.round(ctx.run.remaining ?? 0) * 10 : 0);
    return {
      title: success ? 'All objectives complete' : ctx.disabled ? `Vehicle disabled · ${done} of 3` : `${done} of 3 complete`,
      details: this.goals.map((g): [string, string] => [g.label, `${g.done ? 'Done' : 'Missed'} · ${this.line(g).split(': ')[1]}`]),
      record: { key: this.opts.arcade === 'shuffle' ? 'arcade' : `arcade:${this.daySeed}`, value: score, lower: false, text: `${done}/3 objectives` },
      credits: done * 350 + (success ? 400 : 0), xp: done * 120 + (success ? 120 : 0), win: success,
    };
  }
  finishLine(): number | null {
    return null;
  }
}

// ---------------------------------------------------------------- rival battles

export interface RivalDef {
  id: string; name: string; nick: string; personality: Personality; car: string; difficulty: AiDifficulty;
  biome: BiomeId; seed: number; distance: number; intro: string; win: string; lose: string; reward: number;
}

export const RIVALS: RivalDef[] = [
  { id: 'static', name: 'Mika Arai', nick: 'Static', personality: 'technical', car: 'raiden-kai', difficulty: 'easy', biome: 'city', seed: 3101, distance: 3000, reward: 900,
    intro: 'Knows every apex in the Neon District and never wastes a line.', win: '"Fine. You earned that one."', lose: '"Come back when you can carry speed."' },
  { id: 'brick', name: 'Dex Calloway', nick: 'Brick', personality: 'defensive', car: 'brigand-fastback', difficulty: 'normal', biome: 'expressway', seed: 3202, distance: 3500, reward: 1200,
    intro: 'Drives a wall on wheels. Getting past him is the whole race.', win: '"Nobody gets by me. Until now."', lose: '"My lane. My race."' },
  { id: 'velvet', name: 'Iris Vance', nick: 'Velvet', personality: 'consistent', car: 'solace-gc', difficulty: 'normal', biome: 'coastal', seed: 3303, distance: 4000, reward: 1500,
    intro: 'Smooth, patient and never makes a mistake. Waits for yours.', win: '"Clean driving. I respect that."', lose: '"Patience wins on this coast."' },
  { id: 'smoke', name: 'Kenta Hoshi', nick: 'Smoke', personality: 'drifter', car: 'chrono-84', difficulty: 'hard', biome: 'mountain', seed: 3404, distance: 3000, reward: 1900,
    intro: 'Takes every hairpin sideways and somehow comes out faster.', win: '"You out-gripped my slide. Respect."', lose: '"You can smell the tyres from here, right?"' },
  { id: 'riot', name: 'Nova Reyes', nick: 'Riot', personality: 'aggressive', car: 'warhound-v8', difficulty: 'hard', biome: 'desert', seed: 3505, distance: 4000, reward: 2400,
    intro: 'Late on the brakes, close on your bumper, never backs off.', win: '"Next time I will not be so gentle."', lose: '"Too slow to keep up."' },
  { id: 'apex', name: 'Luca Ferri', nick: 'Apex', personality: 'technical', car: 'furia-v10', difficulty: 'expert', biome: 'snow', seed: 3606, distance: 4500, reward: 3200,
    intro: 'A former circuit racer. Brakes later and exits earlier than anyone.', win: '"Perfetto. You are the real thing."', lose: '"The forest punishes mistakes."' },
  { id: 'midnight', name: 'The Midnight', nick: 'Legend', personality: 'balanced', car: 'helion-hx', difficulty: 'expert', biome: 'cyberpunk', seed: 3707, distance: 6000, reward: 5000,
    intro: 'Nobody knows who drives it. Everyone knows nobody beats it.', win: '"...The night is yours now."', lose: '"Not tonight."' },
];

/** The next rival on the ladder (first not yet beaten). */
export function nextRival(career: CareerData): RivalDef {
  return RIVALS.find((r) => !(career.rivals ?? []).includes(r.id)) ?? RIVALS[RIVALS.length - 1];
}

class RivalBattle implements ModeController {
  readonly mode: RunMode = 'rival';
  private inner: SprintRace;
  readonly rival: RivalDef;
  constructor(opts: ModeOptions, career: CareerData) {
    this.rival = RIVALS.find((r) => r.id === opts.rivalId) ?? nextRival(career);
    const r = this.rival;
    this.inner = new SprintRace('rival', { biome: r.biome, seed: r.seed, distance: r.distance }, [{ carId: r.car, name: `${r.name} "${r.nick}"`, personality: r.personality, difficulty: shiftDifficulty(r.difficulty, opts.difficulty) }]);
  }
  route(): ModeRoute { return this.inner.route(); }
  setup(ctx: ModeContext): void { this.inner.setup(ctx); }
  step(ctx: ModeContext): void { this.inner.step(ctx); }
  objective(ctx: ModeContext): ObjectiveView { return this.inner.objective(ctx); }
  finishLine(ctx: ModeContext): number | null { return this.inner.finishLine(ctx); }
  finish(ctx: ModeContext, success: boolean): ModeFinish {
    const f = this.inner.finish(ctx, success);
    const r = this.rival;
    const first = success && !(ctx.career.rivals ?? []).includes(r.id);
    if (success) { ctx.career.rivals = [...new Set([...(ctx.career.rivals ?? []), r.id])]; }
    const rows = this.inner.order(ctx);
    const margin = ctx.disabled ? 'DNF' : rows[0].player && rows[1]?.finished ? `${(rows[1].time - rows[0].time).toFixed(2)} s ahead` : rows[0].player ? `${Math.max(0, Math.round(rows[0].progress - (rows[1]?.progress ?? 0)))} m ahead at the line` : `${(rows[0].time - (rows[1]?.time ?? 0)).toFixed(2)} s`;
    return {
      ...f, title: success ? `${r.nick} beaten` : ctx.disabled ? `DNF · ${r.nick} wins` : `${r.nick} wins`,
      details: [['Rival', `${r.name} "${r.nick}"`], ['Style', r.personality], ['Margin', margin], ...f.details.slice(1, 2), [success ? 'Says' : 'Says', success ? r.win : r.lose]],
      credits: success ? r.reward + (first ? Math.round(r.reward * 0.5) : 0) : ctx.disabled ? 0 : 200, xp: success ? 350 : ctx.disabled ? 60 : 120,
      record: { key: 'rival', value: (ctx.career.rivals ?? []).length, lower: false, text: `${(ctx.career.rivals ?? []).length} / ${RIVALS.length} rivals beaten` },
    };
  }
}

// ---------------------------------------------------------------- championship

export interface ChampionshipState { round: number; points: Record<string, number>; history: string[]; division?: Division; challengeId?: string }
export const CHAMP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const CHAMP_DRIVERS = ['Aki Mori', 'Rafe Dumont', 'Sana Ito', 'Tomo Hayashi', 'Mara Quill'];

type ChampionshipRound =
  | { name: string; detail: string; kind: 'sprint'; biome: BiomeId; seed: number; distance: number }
  | { name: string; detail: string; kind: 'circuit'; track: number; laps: number }
  | { name: string; detail: string; kind: 'elimination'; biome: BiomeId; seed: number };

const SERIES: Record<Division, { start: [BiomeId, string]; mid: number; elim: [BiomeId, string]; final: number }> = {
  rookie: { start: ['expressway', 'Shuto Sprint'], mid: 0, elim: ['city', 'Kogane Elimination'], final: 2 },
  challenger: { start: ['coastal', 'Moonwake Sprint'], mid: 2, elim: ['industrial', 'Bayside Elimination'], final: 0 },
  pro: { start: ['desert', 'Copper Basin Sprint'], mid: 1, elim: ['tunnels', 'Undercity Elimination'], final: 3 },
  elite: { start: ['mountain', 'Hoshimine Sprint'], mid: 4, elim: ['cyberpunk', 'Meridian Elimination'], final: 1 },
  legend: { start: ['snow', 'Whiteglass Sprint'], mid: 3, elim: ['desert', 'Copper Basin Elimination'], final: 4 },
};

export function championshipRounds(division: Division = 'rookie'): ChampionshipRound[] {
  const s = SERIES[division];
  const i = divisionIndex(division);
  return [
    { name: `Round 1 · ${s.start[1]}`, kind: 'sprint', detail: '3.5 km head-to-head sprint', biome: s.start[0], seed: 5301 + i * 100, distance: 3500 },
    { name: `Round 2 · ${CIRCUITS[s.mid].name}`, kind: 'circuit', detail: 'Two laps against five rivals', track: s.mid, laps: 2 },
    { name: `Round 3 · ${s.elim[1]}`, kind: 'elimination', detail: 'Last place out every 30 seconds', biome: s.elim[0], seed: 5303 + i * 100 },
    { name: `Round 4 · ${CIRCUITS[s.final].name}`, kind: 'circuit', detail: 'Three laps for double points', track: s.final, laps: 3 },
  ];
}

export function championshipState(career: CareerData, selection?: Division): ChampionshipState {
  if (career.championship) return career.championship;
  const current = careerDivision(career);
  const division = selection && DIVISIONS.includes(selection) && divisionIndex(selection) <= divisionIndex(current) ? selection : current;
  return { round: 0, points: Object.fromEntries(['You', ...CHAMP_DRIVERS].map((n) => [n, 0])), history: [], division };
}

export function championshipTable(st: ChampionshipState): { name: string; points: number }[] {
  return Object.entries(st.points).map(([name, points]) => ({ name, points })).sort((a, b) => b.points - a.points || Number(a.name === 'You') - Number(b.name === 'You'));
}

class Championship implements ModeController {
  readonly mode: RunMode = 'championship';
  private inner: CircuitRace | SprintRace | Elimination;
  private round: number;
  private venue: ChampionshipRound;
  private division: Division;
  constructor(opts: ModeOptions, career: CareerData, playerCar: string) {
    const st = championshipState(career, opts.seriesDivision);
    this.round = st.round;
    this.division = st.division ?? 'rookie';
    this.venue = championshipRounds(this.division)[this.round];
    const roster = field(5, opts.difficulty, playerCar, divisionIndex(this.division))
      .map((entry, i) => ({ ...entry, name: CHAMP_DRIVERS[i] }));
    const v = this.venue;
    if (v.kind === 'sprint') this.inner = new SprintRace('championship', v, roster);
    else if (v.kind === 'circuit') this.inner = new CircuitRace(opts, v.track, roster, 'championship', v.laps);
    else this.inner = new Elimination(opts, roster, 'championship', v);
  }
  route(): ModeRoute { return this.inner.route(); }
  setup(ctx: ModeContext): void { this.inner.setup(ctx); }
  step(ctx: ModeContext, dt: number, events: readonly ObstacleEvent[], count: number): void { (this.inner as ModeController).step(ctx, dt, events, count); }
  objective(ctx: ModeContext): ObjectiveView {
    const o = this.inner.objective(ctx);
    const points = ctx.career.championship?.points.You ?? 0;
    return { ...o, label: `Round ${this.round + 1}/4 · ${o.label}`, lines: [...(o.lines ?? []), `${points} series pts`] };
  }
  finishLine(ctx: ModeContext): number | null { return this.inner.finishLine(ctx); }
  finish(ctx: ModeContext, _success: boolean): ModeFinish {
    const st = championshipState(ctx.career, this.division);
    st.division = this.division;
    if (ctx.run.challengeId) st.challengeId = ctx.run.challengeId;
    const order: string[] = this.inner instanceof Elimination ? this.inner.order(ctx) : this.inner.order(ctx).map((r) => (r.player ? 'You' : r.name));
    const last = this.round === 3;
    const mult = last ? 2 : 1;
    // A disabled car is classified last and scores no points (DNF); rivals score by their order.
    const dnf = ctx.disabled;
    order.forEach((name, i) => { if (Object.hasOwn(st.points, name) && !(dnf && name === 'You')) st.points[name] += (CHAMP_POINTS[i] ?? 0) * mult; });
    const pos = order.indexOf('You') + 1;
    ctx.run.place = pos;
    st.history.push(`${this.venue.name}: ${dnf ? 'DNF' : `P${pos}`}`);
    const table = championshipTable(st);
    const champion = last && table[0].name === 'You';
    st.round++;
    ctx.career.championship = last ? null : st;
    if (champion) {
      ctx.career.titles++;
      ctx.career.trophies[this.division] = (ctx.career.trophies[this.division] ?? 0) + 1;
    }
    return {
      title: last ? (champion ? 'Champion' : `Championship · P${table.findIndex((r) => r.name === 'You') + 1}`) : `Round ${this.round + 1} · ${dnf ? 'DNF' : `P${pos}`}`,
      details: [['Round', this.venue.name], ['Finish', dnf ? 'DNF' : `P${pos}`], ['Points scored', `+${dnf ? 0 : (CHAMP_POINTS[pos - 1] ?? 0) * mult}`], ['Standing', `P${table.findIndex((r) => r.name === 'You') + 1} of ${table.length}`]],
      table: { head: ['Pos', 'Driver', 'Points'], rows: table.map((r, i) => [String(i + 1), r.name, String(r.points)]), highlight: table.findIndex((r) => r.name === 'You') },
      credits: (dnf ? 0 : PLACE_CREDITS[pos - 1] ?? 100) + (champion ? 6000 : 0), xp: (dnf ? 60 : PLACE_XP[pos - 1] ?? 80) + (champion ? 1500 : 0),
      win: champion || (!last && pos === 1 && !dnf), nextRound: !last,
      record: last ? { key: 'championship', value: ctx.career.titles, lower: false, text: `${ctx.career.titles} titles` } : undefined,
    };
  }
}

// ---------------------------------------------------------------- factory

export const CONTROLLED_MODES: RunMode[] = ['elimination', 'checkpoint', 'drag', 'circuit', 'precision', 'gymkhana', 'survival', 'rival', 'championship', 'arcade'];

export function createMode(mode: RunMode, opts: ModeOptions, career: CareerData, playerCar: string): ModeController | null {
  switch (mode) {
    case 'circuit': return new CircuitRace(opts, clamp(Math.trunc(opts.track || 0), 0, CIRCUITS.length - 1));
    case 'elimination': return new Elimination(opts);
    case 'drag': return new DragRace(opts);
    case 'checkpoint': return new CheckpointRush(opts);
    case 'precision': return new Precision(opts);
    case 'gymkhana': return new Gymkhana(opts);
    case 'survival': return new Survival(opts);
    case 'arcade': return new Arcade(opts);
    case 'rival': return new RivalBattle(opts, career);
    case 'championship': return new Championship(opts, career, playerCar);
    default: return null;
  }
}

/** Rival line-up for the v1.1 sprint (now with racing brains). */
export function sprintField(difficulty: AiDifficulty, playerCar: string): RivalEntry[] {
  const base: RivalEntry[] = [
    { carId: 'meridian-z', name: 'Yuna Sato', personality: 'technical', difficulty },
    { carId: 'vesper-rs', name: 'Sana Ito', personality: 'consistent', difficulty },
    { carId: 'nocturne-gt', name: 'Rafe Dumont', personality: 'aggressive', difficulty },
  ];
  return base.map((e) => (e.carId === playerCar ? { ...e, carId: 'chrono-84' } : e));
}
