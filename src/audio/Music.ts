/**
 * Procedural soundtrack: original generative synth music, fully synthesised with
 * Web Audio (no sample files, nothing to license, zero download size), in the
 * same spirit as AudioEngine.
 *
 * Four styles (menu / cruise / drive / pursuit). Each 8-bar section picks a
 * chord progression, an arpeggio shape and the odd drum fill or breakdown from a
 * seeded Rng, so a given seed always plays the same piece.
 *
 * Intensity (0..1) brings layers in and out smoothly:
 *   0    pad + soft bass
 *   0.3  hi-hats, fuller bass
 *   0.45 kick (with a gentle pump on pad and bass)
 *   0.6  arpeggio (with delay)
 *   0.75 snare, fills
 *   1    everything, filters fully open
 *
 * No per-note allocation: every voice is a persistent oscillator or looping
 * noise source whose pitch and envelope are automated note by note. Nodes are
 * created in `start()` and released after `stop()` has faded out.
 *
 * Usage (from AudioEngine, once the AudioContext exists):
 *   const music = new MusicPlayer(ctx, musicBus, seed);
 *   music.start('menu');      // calling start('drive') while playing switches at the next bar
 *   music.setIntensity(0.7);  // cheap; may be called every frame
 *   music.stop();             // fades out (default 1.5 s), then frees its nodes
 *   music.dispose();          // immediate teardown
 */
import { Rng, clamp } from '../core/rng';

export type MusicStyle = 'menu' | 'garage' | 'cruise' | 'drive' | 'pursuit';
export const MUSIC_STYLES: readonly MusicStyle[] = ['menu', 'garage', 'cruise', 'drive', 'pursuit'];

interface StyleDef {
  bpm: number;
  /** MIDI note of the key's tonic in the bass octave. */
  root: number;
  /** Seven-note scale, semitones above the tonic. */
  scale: readonly number[];
  /** Four-chord progressions as scale degrees (0 = tonic). One is picked per 8-bar section. */
  progressions: readonly (readonly number[])[];
  /** 16-step drum patterns: 'x' hit, 'a' accented hit, '.' rest. */
  kick: string;
  snare: string;
  hat: string;
  /** 16-step bass line: 'r' chord root, 'f' fifth, 'o' octave, '.' rest. */
  bass: string;
  /** 16-step arpeggio rhythm: 'x' plays the next note of the section's arp shape. */
  arp: string;
  /** Delay of odd 16ths, as a fraction of a 16th (0 = straight). */
  swing: number;
  padWave: OscillatorType;
  arpWave: OscillatorType;
  bassWave: OscillatorType;
  /** Low-pass cutoffs (Hz) at intensity 0.5; intensity opens or closes them. */
  padCutoff: number;
  arpCutoff: number;
  bassCutoff: number;
  /** Per-layer ceilings (0..1): a style can keep a layer quiet or leave it out. */
  mix: { pad: number; bass: number; kick: number; snare: number; hat: number; arp: number };
}

const AEOLIAN = [0, 2, 3, 5, 7, 8, 10] as const;
const DORIAN = [0, 2, 3, 5, 7, 9, 10] as const;
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10] as const;

const STYLES: Record<MusicStyle, StyleDef> = {
  // Slow, spacious: garage / menus / results.
  menu: {
    bpm: 84, root: 45, scale: AEOLIAN,
    progressions: [[0, 5, 2, 6], [0, 3, 5, 4], [5, 3, 0, 6]],
    kick: 'x.........x.....', snare: '................', hat: '..x...x...x...x.',
    bass: 'r.......r...f...', arp: 'x..x..x.x..x..x.', swing: 0,
    padWave: 'sawtooth', arpWave: 'triangle', bassWave: 'triangle',
    padCutoff: 900, arpCutoff: 1900, bassCutoff: 320,
    mix: { pad: 1, bass: 0.8, kick: 0.45, snare: 0, hat: 0.35, arp: 0.75 },
  },
  garage: {
    bpm: 91, root: 43, scale: DORIAN,
    progressions: [[0, 2, 4, 6], [0, 5, 3, 4], [3, 1, 0, 0]],
    kick: 'x.......x.......', snare: '............x...', hat: '..a...x...a..x.x',
    bass: 'r....f..r..o....', arp: 'x...x.x.x.....x.', swing: 0.12,
    padWave: 'triangle', arpWave: 'triangle', bassWave: 'sine',
    padCutoff: 1050, arpCutoff: 1950, bassCutoff: 400,
    mix: { pad: 0.95, bass: 0.79, kick: 0.44, snare: 0.36, hat: 0.38, arp: 0.68 },
  },
  // Laid-back, swung: free roam, relaxed runs.
  cruise: {
    bpm: 96, root: 38, scale: DORIAN,
    progressions: [[0, 3, 0, 4], [0, 6, 5, 3], [3, 4, 0, 0]],
    kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.a.x.a.x.a.x.ax',
    bass: 'r..r..r...r.f.o.', arp: 'x.x.x.x.x.x.x.x.', swing: 0.14,
    padWave: 'sawtooth', arpWave: 'square', bassWave: 'sawtooth',
    padCutoff: 1100, arpCutoff: 2000, bassCutoff: 380,
    mix: { pad: 0.9, bass: 1, kick: 0.9, snare: 0.8, hat: 0.7, arp: 0.8 },
  },
  // Straight four-on-the-floor with an octave-bouncing bass: races.
  drive: {
    bpm: 112, root: 40, scale: AEOLIAN,
    progressions: [[0, 5, 2, 6], [0, 5, 6, 4], [5, 6, 0, 0]],
    kick: 'x...x...x...x...', snare: '....a.......a...', hat: 'x.a.x.a.x.a.x.a.',
    bass: 'r.o.r.o.r.o.r.o.', arp: 'xxxxxxxxxxxxxxxx', swing: 0,
    padWave: 'sawtooth', arpWave: 'sawtooth', bassWave: 'sawtooth',
    padCutoff: 1300, arpCutoff: 2400, bassCutoff: 420,
    mix: { pad: 0.85, bass: 1, kick: 1, snare: 0.9, hat: 0.8, arp: 0.85 },
  },
  // Fast, tense (Phrygian), driving 16th bass: pursuits, time attack, final laps.
  pursuit: {
    bpm: 132, root: 41, scale: PHRYGIAN,
    progressions: [[0, 1, 0, 6], [0, 5, 1, 0], [0, 0, 1, 6]],
    kick: 'x...x...x...x..x', snare: '....a.......a...', hat: 'xxaxxxaxxxaxxxax',
    bass: 'rrrrrrrorrrrrrfr', arp: 'x.xxx.xxx.xxx.xx', swing: 0,
    padWave: 'sawtooth', arpWave: 'square', bassWave: 'sawtooth',
    padCutoff: 1000, arpCutoff: 2600, bassCutoff: 500,
    mix: { pad: 0.7, bass: 1, kick: 1, snare: 0.9, hat: 0.75, arp: 0.8 },
  },
};

/** A style with its patterns parsed into typed arrays (once, at module load). */
const TRACK_NAMES: Record<MusicStyle, string> = {
  menu: 'Night Signal', garage: 'Service Bay', cruise: 'Moonwake FM', drive: 'Redline Relay', pursuit: 'Last Light',
};
export const MUSIC_TRACKS = MUSIC_STYLES.map((id) => ({ id, title: TRACK_NAMES[id], bpm: STYLES[id].bpm }));

export interface MusicStatus {
  title: string;
  bpm: number;
  playing: boolean;
  enabled: boolean;
  shuffle: boolean;
  repeat: boolean;
  auto: boolean;
}
export type MusicAction = 'toggle' | 'previous' | 'next' | 'shuffle' | 'repeat' | 'auto';

interface Compiled {
  def: StyleDef;
  kick: Uint8Array;
  snare: Uint8Array;
  hat: Uint8Array;
  bass: Uint8Array;
  arp: Uint8Array;
}

function parsePattern(p: string, codes: string): Uint8Array {
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = Math.max(0, codes.indexOf(p[i] ?? '.'));
  return out;
}

const COMPILED = {} as Record<MusicStyle, Compiled>;
for (const id of MUSIC_STYLES) {
  const d = STYLES[id];
  COMPILED[id] = {
    def: d,
    kick: parsePattern(d.kick, '.xa'),
    snare: parsePattern(d.snare, '.xa'),
    hat: parsePattern(d.hat, '.xa'),
    bass: parsePattern(d.bass, '.rfo'),
    arp: parsePattern(d.arp, '.x'),
  };
}

/** Arpeggio shapes: indices into the 8-note arp table (4 chord tones + the same an octave up). */
const ARP_SHAPES: readonly Uint8Array[] = [
  Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7), // up
  Uint8Array.of(0, 1, 2, 3, 4, 3, 2, 1), // up-down
  Uint8Array.of(0, 2, 1, 3, 2, 4, 3, 5), // broken
  Uint8Array.of(0, 3, 1, 3, 2, 3, 1, 3), // pedal
  Uint8Array.of(4, 2, 3, 1, 2, 0, 1, 2), // falling
];

const ramp = (x: number, a: number, b: number) => clamp((x - a) / (b - a), 0, 1);
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const degSemis = (scale: readonly number[], deg: number) => scale[deg % 7] + 12 * Math.floor(deg / 7);

/** Retrigger an envelope at `t`: quick fade of any tail, fast attack, exponential decay. */
function pluck(p: AudioParam, t: number, peak: number, tau: number, attack = 0.003): void {
  p.setTargetAtTime(0, t - 0.006, 0.0015);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, tau);
}

interface Graph {
  out: GainNode;
  sources: AudioScheduledSourceNode[];
  all: AudioNode[];
  duck: GainNode;
  padLayer: GainNode;
  bassLayer: GainNode;
  kickLayer: GainNode;
  snareLayer: GainNode;
  hatLayer: GainNode;
  arpLayer: GainNode;
  padOsc: OscillatorNode[];
  padFilter: BiquadFilterNode;
  padLfoDepth: GainNode;
  bassOsc: OscillatorNode;
  bassSub: OscillatorNode;
  bassFilter: BiquadFilterNode;
  bassEnv: GainNode;
  kickOsc: OscillatorNode;
  kickEnv: GainNode;
  snareEnv: GainNode;
  snareToneEnv: GainNode;
  hatEnv: GainNode;
  arpOscA: OscillatorNode;
  arpOscB: OscillatorNode;
  arpFilter: BiquadFilterNode;
  arpEnv: GainNode;
  delay: DelayNode;
}

export class MusicPlayer {
  /** Seconds of music scheduled ahead of the audio clock. */
  private lookahead = 0.12;
  private readonly rng: Rng;
  private readonly bufferSeed: number;
  private noiseBuf: AudioBuffer | null = null;
  private reverbBuf: AudioBuffer | null = null;
  private g: Graph | null = null;
  private timer = 0;
  private teardownTimer = 0;
  private playing = false;

  private styleId: MusicStyle = 'menu';
  private st: Compiled = COMPILED.menu;
  private pending: MusicStyle | null = null;

  private intensity = 0.5;
  private appliedIntensity = -1;
  private mixDirty = true;
  // Current layer targets (skip scheduling notes for silent layers).
  private kickOn = false;
  private snareOn = false;
  private hatOn = false;
  private arpOn = false;
  private kickLevel = 0;
  private bassCut = 400;
  private arpCut = 2000;

  // Sequencer state.
  private nextTime = 0;
  private stepInBar = 0;
  private bar = 0;
  private progression: readonly number[] = STYLES.menu.progressions[0];
  private arpShape: Uint8Array = ARP_SHAPES[0];
  private arpIndex = 0;
  private wantFill = false;
  private fillBar = false;
  private breakdown = false;
  private bassRootHz = 110;
  private bassFifthHz = 165;
  /** Arp table: MIDI notes while building, then Hz. */
  private readonly arpNotes = new Float32Array(8);

  private readonly onTick = () => this.tick();
  private readonly onTeardown = () => this.teardown();

  private readonly ctx: BaseAudioContext;
  private readonly dest: AudioNode;

  /** `dest` is the music bus; `seed` picks the piece (same seed, same music). */
  constructor(ctx: BaseAudioContext, dest: AudioNode, seed = 1) {
    this.ctx = ctx;
    this.dest = dest;
    this.rng = new Rng(seed * 7919 + 17);
    this.bufferSeed = seed * 104729 + 3;
  }

  /** Style currently playing, or null when stopped. */
  get style(): MusicStyle | null {
    return this.playing ? this.styleId : null;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Start playing, or switch style at the next bar if already playing. */
  start(style: MusicStyle = 'menu'): void {
    if (this.ctx.state === 'closed') return;
    if (this.teardownTimer) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = 0;
    }
    const now = this.ctx.currentTime;
    if (this.g) {
      // Already running (possibly fading out): fade back in and change style on the next bar.
      this.pending = style === this.styleId ? null : style;
      const out = this.g.out.gain;
      if (this.pending && this.playing) {
        const untilBar = this.nextTime + (this.stepInBar === 0 ? 0 : 16 - this.stepInBar) * 15 / this.st.def.bpm;
        const seam = Math.max(now + 0.05, untilBar);
        out.cancelScheduledValues(now);
        out.setTargetAtTime(1, now, 0.075);
        out.setTargetAtTime(0.32, Math.max(now, seam - 0.17), 0.055);
        out.setTargetAtTime(1, seam, 0.17);
      }
      if (!this.playing) {
        this.g.out.gain.cancelScheduledValues(now);
        this.g.out.gain.setTargetAtTime(1, now, 0.3);
      }
      this.playing = true;
      return;
    }
    this.build();
    this.applyStyle(style);
    this.pending = null;
    this.stepInBar = 0;
    this.bar = 0;
    this.arpIndex = 0;
    this.nextTime = now + 0.08;
    const out = this.g!.out.gain;
    out.setValueAtTime(0, now);
    out.setTargetAtTime(1, now, 0.6);
    this.playing = true;
    this.timer = window.setInterval(this.onTick, 25);
    this.tick();
  }

  /** Fade out over `fade` seconds, then release all nodes. */
  stop(fade = 1.5): void {
    if (!this.playing || !this.g) return;
    this.playing = false;
    const now = this.ctx.currentTime;
    this.g.out.gain.cancelScheduledValues(now);
    this.g.out.gain.setTargetAtTime(0, now, Math.max(0.01, fade / 5));
    this.teardownTimer = window.setTimeout(this.onTeardown, fade * 1000 + 100);
  }

  /** 0 = pad only … 1 = full band. Smoothed internally; cheap to call every frame. */
  setIntensity(x: number): void {
    this.intensity = clamp(x, 0, 1);
    if (Math.abs(this.intensity - this.appliedIntensity) > 0.02) this.mixDirty = true;
  }

  /** Stop immediately and release everything. */
  dispose(): void {
    this.playing = false;
    if (this.teardownTimer) clearTimeout(this.teardownTimer);
    this.teardown();
  }

  // ---------------------------------------------------------------- graph

  private build(): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.01;
    const all: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const gain = (v: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      all.push(n);
      return n;
    };
    const filter = (type: BiquadFilterType, freq: number, q: number): BiquadFilterNode => {
      const n = ctx.createBiquadFilter();
      n.type = type;
      n.frequency.value = freq;
      n.Q.value = q;
      all.push(n);
      return n;
    };
    const osc = (type: OscillatorType, freq: number, detune = 0): OscillatorNode => {
      const n = ctx.createOscillator();
      n.type = type;
      n.frequency.value = freq;
      n.detune.value = detune;
      n.start(t0);
      all.push(n);
      sources.push(n);
      return n;
    };
    const noise = (offset: number): AudioBufferSourceNode => {
      const n = ctx.createBufferSource();
      n.buffer = this.noise();
      n.loop = true;
      n.loopStart = 0;
      n.loopEnd = n.buffer.duration;
      n.start(t0, offset);
      all.push(n);
      sources.push(n);
      return n;
    };

    const out = gain(0);
    out.connect(this.dest);

    // Shared reverb (generated impulse) for pad, snare and arp.
    const reverb = ctx.createConvolver();
    reverb.buffer = this.reverb();
    all.push(reverb);
    const reverbSend = gain(0.28);
    reverbSend.connect(reverb).connect(out);

    // Sidechain-style pump on pad + bass, driven by the kick.
    const duck = gain(1);
    duck.connect(out);

    // Pad: 4 chord tones x 2 detuned oscillators, slow filter drift.
    const padFilter = filter('lowpass', 1000, 0.8);
    const padVoice = gain(0.045);
    const padLayer = gain(0);
    padFilter.connect(padVoice).connect(padLayer);
    padLayer.connect(duck);
    padLayer.connect(reverbSend);
    const padOsc: OscillatorNode[] = [];
    for (let i = 0; i < 8; i++) {
      const o = osc('sawtooth', 220, i & 1 ? 7 : -7);
      o.connect(padFilter);
      padOsc.push(o);
    }
    const padLfo = osc('sine', 0.09);
    const padLfoDepth = gain(300);
    padLfo.connect(padLfoDepth).connect(padFilter.frequency);

    // Bass: oscillator + sub an octave down, filter envelope.
    const bassFilter = filter('lowpass', 400, 5);
    const bassEnv = gain(0);
    const bassLayer = gain(0);
    bassFilter.connect(bassEnv).connect(bassLayer).connect(duck);
    const bassOsc = osc('sawtooth', 55);
    const bassSub = osc('sine', 27.5);
    const subLevel = gain(0.8);
    bassOsc.connect(bassFilter);
    bassSub.connect(subLevel).connect(bassFilter);

    // Kick: sine with a pitch drop.
    const kickEnv = gain(0);
    const kickLayer = gain(0);
    const kickOsc = osc('sine', 45);
    kickOsc.connect(kickEnv).connect(kickLayer).connect(out);

    // Snare: band-passed noise + a short tone.
    const snareLayer = gain(0);
    snareLayer.connect(out);
    snareLayer.connect(reverbSend);
    const snareNoise = noise(0.31);
    const snareBp = filter('bandpass', 1900, 0.8);
    const snareEnv = gain(0);
    snareNoise.connect(snareBp).connect(snareEnv).connect(snareLayer);
    const snareTone = osc('triangle', 185);
    const snareToneEnv = gain(0);
    snareTone.connect(snareToneEnv).connect(snareLayer);

    // Hi-hat: high-passed noise.
    const hatLayer = gain(0);
    hatLayer.connect(out);
    const hatNoise = noise(0.67);
    const hatHp = filter('highpass', 7500, 0.7);
    const hatEnv = gain(0);
    hatNoise.connect(hatHp).connect(hatEnv).connect(hatLayer);

    // Arp: two detuned oscillators, filter envelope, filtered feedback delay.
    const arpFilter = filter('lowpass', 2000, 3);
    const arpEnv = gain(0);
    const arpLayer = gain(0);
    arpFilter.connect(arpEnv).connect(arpLayer);
    arpLayer.connect(out);
    arpLayer.connect(reverbSend);
    const arpOscA = osc('square', 440);
    const arpOscB = osc('square', 440, 9);
    arpOscA.connect(arpFilter);
    arpOscB.connect(arpFilter);
    const delay = ctx.createDelay(2);
    all.push(delay);
    const delaySend = gain(0.32);
    const delayTone = filter('lowpass', 2200, 0.5);
    const delayFb = gain(0.38);
    arpEnv.connect(delaySend).connect(delay).connect(delayTone);
    delayTone.connect(delayFb).connect(delay);
    delayTone.connect(arpLayer);

    this.g = {
      out, sources, all, duck, padLayer, bassLayer, kickLayer, snareLayer, hatLayer, arpLayer,
      padOsc, padFilter, padLfoDepth, bassOsc, bassSub, bassFilter, bassEnv, kickOsc, kickEnv,
      snareEnv, snareToneEnv, hatEnv, arpOscA, arpOscB, arpFilter, arpEnv, delay,
    };
  }

  private teardown(): void {
    this.teardownTimer = 0;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    const g = this.g;
    if (!g) return;
    for (const s of g.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const n of g.all) n.disconnect();
    this.g = null;
    this.pending = null;
  }

  /** One second of white noise, shared by snare and hats (seeded, built once). */
  private noise(): AudioBuffer {
    if (this.noiseBuf) return this.noiseBuf;
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr, sr);
    const d = buf.getChannelData(0);
    const rng = new Rng(this.bufferSeed);
    for (let i = 0; i < d.length; i++) d[i] = rng.next() * 2 - 1;
    return (this.noiseBuf = buf);
  }

  /** Stereo reverb impulse: decaying seeded noise (built once). */
  private reverb(): AudioBuffer {
    if (this.reverbBuf) return this.reverbBuf;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 2.4);
    const buf = this.ctx.createBuffer(2, len, sr);
    const rng = new Rng(this.bufferSeed + 1);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (rng.next() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    return (this.reverbBuf = buf);
  }

  // ---------------------------------------------------------------- style + mix

  private applyStyle(id: MusicStyle): void {
    this.styleId = id;
    this.st = COMPILED[id];
    const g = this.g;
    if (!g) return;
    const d = this.st.def;
    for (const o of g.padOsc) o.type = d.padWave;
    g.arpOscA.type = d.arpWave;
    g.arpOscB.type = d.arpWave;
    g.bassOsc.type = d.bassWave;
    // Dotted-eighth echo on the arp.
    g.delay.delayTime.setTargetAtTime((60 / d.bpm) * 0.75, this.ctx.currentTime, 0.05);
    this.bar = 0;
    this.mixDirty = true;
  }

  private applyMix(now: number): void {
    const g = this.g;
    if (!g) return;
    const i = this.intensity;
    const d = this.st.def;
    const m = d.mix;
    const tc = 0.6;
    const pad = m.pad * (1 - 0.3 * i);
    const bass = m.bass * (0.35 + 0.65 * ramp(i, 0, 0.3));
    const hat = m.hat * ramp(i, 0.2, 0.4);
    const kick = m.kick * ramp(i, 0.35, 0.55);
    const arp = m.arp * ramp(i, 0.5, 0.7);
    const snare = m.snare * ramp(i, 0.65, 0.85);
    g.padLayer.gain.setTargetAtTime(pad, now, tc);
    g.bassLayer.gain.setTargetAtTime(bass, now, tc);
    g.hatLayer.gain.setTargetAtTime(hat, now, tc);
    g.kickLayer.gain.setTargetAtTime(kick, now, tc);
    g.arpLayer.gain.setTargetAtTime(arp, now, tc);
    g.snareLayer.gain.setTargetAtTime(snare, now, tc);
    const open = 0.6 + 0.8 * i;
    g.padFilter.frequency.setTargetAtTime(d.padCutoff * open, now, tc);
    g.padLfoDepth.gain.setTargetAtTime(d.padCutoff * 0.3, now, tc);
    this.bassCut = d.bassCutoff * (0.75 + 0.5 * i);
    this.arpCut = d.arpCutoff * open;
    this.kickOn = kick > 0.01;
    this.snareOn = snare > 0.01;
    this.hatOn = hat > 0.01;
    this.arpOn = arp > 0.01;
    this.kickLevel = kick;
    this.appliedIntensity = i;
    this.mixDirty = false;
  }

  // ---------------------------------------------------------------- sequencer

  private tick(): void {
    if (!this.g) return;
    const now = this.ctx.currentTime;
    if (this.mixDirty) this.applyMix(now);
    // Background tabs throttle timers to ~1 Hz: schedule further ahead there.
    const hidden = typeof document !== 'undefined' && document.hidden;
    const until = now + (hidden ? 1.3 : this.lookahead);
    // Fell behind (stalled tab): skip ahead rather than fire a burst of late notes.
    if (this.nextTime < now - 0.05) this.nextTime = now + 0.03;
    while (this.nextTime < until) {
      this.scheduleStep(this.nextTime);
      this.nextTime += 15 / this.st.def.bpm; // one 16th note
      if (++this.stepInBar === 16) {
        this.stepInBar = 0;
        this.bar++;
      }
    }
  }

  private onBar(t: number): void {
    if (this.pending) {
      this.applyStyle(this.pending);
      this.pending = null;
      this.applyMix(t);
    }
    const inSection = this.bar % 8;
    if (inSection === 0) {
      const rng = this.rng;
      this.progression = rng.pick(this.st.def.progressions);
      this.arpShape = rng.pick(ARP_SHAPES);
      this.wantFill = rng.chance(0.6);
      this.breakdown = this.bar > 0 && rng.chance(0.18);
    }
    this.fillBar = inSection === 7 && this.wantFill && this.intensity > 0.6;
    this.setChord(this.progression[this.bar % this.progression.length], t);
  }

  private setChord(deg: number, t: number): void {
    const g = this.g!;
    const d = this.st.def;
    const sc = d.scale;
    const root = d.root;
    const base = degSemis(sc, deg);
    const rootSemi = base % 12;
    this.bassRootHz = mtof(root + rootSemi);
    this.bassFifthHz = mtof(root + rootSemi + degSemis(sc, deg + 4) - base);

    // Pad: root, third, fifth, seventh folded into one octave (smooth voice leading).
    const padLo = root + 15;
    const arp = this.arpNotes;
    for (let j = 0; j < 4; j++) {
      let m = root + degSemis(sc, deg + 2 * j);
      while (m < padLo) m += 12;
      while (m >= padLo + 12) m -= 12;
      const hz = mtof(m);
      g.padOsc[2 * j].frequency.setTargetAtTime(hz, t, 0.06);
      g.padOsc[2 * j + 1].frequency.setTargetAtTime(hz, t, 0.06);
      arp[j] = m + 12;
    }
    // Arp table: the four tones sorted (insertion sort, no allocation), then an octave up.
    for (let a = 1; a < 4; a++) {
      const v = arp[a];
      let b = a - 1;
      while (b >= 0 && arp[b] > v) {
        arp[b + 1] = arp[b];
        b--;
      }
      arp[b + 1] = v;
    }
    for (let j = 0; j < 4; j++) arp[j + 4] = arp[j] + 12;
    for (let j = 0; j < 8; j++) arp[j] = mtof(arp[j]);
  }

  private scheduleStep(time: number): void {
    const g = this.g!;
    const s = this.stepInBar;
    if (s === 0) this.onBar(time);
    const st = this.st;
    const d = st.def;
    const sd = 15 / d.bpm;
    const t = s & 1 ? time + d.swing * sd : time;
    const drumsOut = this.breakdown && this.bar % 8 < 4;

    const k = st.kick[s];
    if (k && this.kickOn && !drumsOut) {
      const v = k === 2 ? 1 : 0.88;
      // Pitch drop must finish before the next 16th (back-to-back kicks at fast tempos).
      g.kickOsc.frequency.setValueAtTime(150, t);
      g.kickOsc.frequency.exponentialRampToValueAtTime(44, t + Math.min(0.13, sd * 0.85));
      pluck(g.kickEnv.gain, t, 0.9 * v, 0.09, 0.002);
      const depth = 0.38 * this.kickLevel;
      g.duck.gain.setTargetAtTime(1 - depth, t, 0.008);
      g.duck.gain.setTargetAtTime(1, t + 0.05, 0.11);
    }

    let sn = st.snare[s];
    let snVel = sn === 2 ? 1 : 0.8;
    if (this.fillBar && s >= 12) {
      sn = 1;
      snVel = 0.5 + 0.15 * (s - 12);
    }
    if (sn && this.snareOn && !drumsOut) {
      pluck(g.snareEnv.gain, t, 0.42 * snVel, 0.055, 0.002);
      pluck(g.snareToneEnv.gain, t, 0.2 * snVel, 0.03, 0.002);
    }

    const h = st.hat[s];
    if (h && this.hatOn) {
      if (h === 2) pluck(g.hatEnv.gain, t, 0.13, 0.04, 0.002);
      else pluck(g.hatEnv.gain, t, 0.08, 0.018, 0.002);
    }

    const b = st.bass[s];
    if (b) {
      const hz = b === 1 ? this.bassRootHz : b === 2 ? this.bassFifthHz : this.bassRootHz * 2;
      g.bassOsc.frequency.setValueAtTime(hz, t);
      g.bassSub.frequency.setValueAtTime(this.bassRootHz * 0.5, t);
      pluck(g.bassEnv.gain, t, 0.34, Math.max(0.05, sd * 1.1), 0.005);
      g.bassFilter.frequency.setValueAtTime(this.bassCut * 2.6, t);
      g.bassFilter.frequency.setTargetAtTime(this.bassCut, t, 0.07);
    }

    if (st.arp[s] && this.arpOn) {
      const hz = this.arpNotes[this.arpShape[this.arpIndex & 7]];
      this.arpIndex++;
      g.arpOscA.frequency.setValueAtTime(hz, t);
      g.arpOscB.frequency.setValueAtTime(hz, t);
      pluck(g.arpEnv.gain, t, 0.12, Math.max(0.04, sd * 0.7), 0.003);
      g.arpFilter.frequency.setValueAtTime(this.arpCut * 2, t);
      g.arpFilter.frequency.setTargetAtTime(this.arpCut, t, 0.05);
    }
  }
}
