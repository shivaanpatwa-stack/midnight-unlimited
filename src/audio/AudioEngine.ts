/**
 * Audio foundations: fully synthesised with Web Audio (no sample files), so it
 * works offline and adds zero download size. Phase 2 can swap any voice for
 * recorded samples behind the same methods.
 *
 * Browsers only allow audio after a user gesture: call `unlock()` from a
 * click / key handler.
 */
import type { EngineSound, EngineVoice } from '../vehicles/VehicleDefs';
import { clamp } from '../core/rng';

export interface EngineAudioState {
  rpm: number; // 0..1
  throttle: number; // 0..1
  speed: number; // m/s
  slip: number; // 0..1 tyre screech amount
  nitro: boolean;
  airborne: boolean;
  rain: number;
  tunnel: number;
}

interface Voicing {
  types: [OscillatorType, OscillatorType, OscillatorType];
  ratios: [number, number, number];
  mix: [number, number, number];
  /** Frequency at idle and the rise to the limiter (Hz, before the car's pitch). */
  base: number;
  span: number;
  q: number;
}

/** Procedural engine voicings: three detuned oscillators through a resonant low-pass. */
const VOICES: Record<EngineVoice, Voicing> = {
  v8: { types: ['sawtooth', 'square', 'sine'], ratios: [1, 0.5, 2.01], mix: [0.5, 0.2, 0.26], base: 31, span: 125, q: 2.6 },
  v6: { types: ['sawtooth', 'triangle', 'sine'], ratios: [1, 1.5, 3.02], mix: [0.5, 0.26, 0.2], base: 35, span: 145, q: 2.3 },
  i4: { types: ['sawtooth', 'sawtooth', 'sine'], ratios: [1, 2.0, 4.01], mix: [0.45, 0.18, 0.15], base: 40, span: 175, q: 2.0 },
  boxer4: { types: ['square', 'sawtooth', 'sine'], ratios: [1, 0.5, 2.0], mix: [0.34, 0.3, 0.2], base: 34, span: 145, q: 2.8 },
  i6: { types: ['sawtooth', 'triangle', 'sine'], ratios: [1, 1.5, 3.0], mix: [0.45, 0.3, 0.25], base: 36, span: 150, q: 1.8 },
  flat6: { types: ['square', 'sawtooth', 'triangle'], ratios: [1, 1.5, 3.0], mix: [0.28, 0.36, 0.26], base: 38, span: 170, q: 2.4 },
  v10: { types: ['sawtooth', 'sawtooth', 'square'], ratios: [1, 2.5, 5.0], mix: [0.4, 0.24, 0.1], base: 40, span: 185, q: 2.2 },
  v12: { types: ['sawtooth', 'triangle', 'sawtooth'], ratios: [1, 1.5, 3.0], mix: [0.34, 0.36, 0.16], base: 40, span: 172, q: 1.6 },
  rotary: { types: ['square', 'square', 'sawtooth'], ratios: [1, 2.0, 3.0], mix: [0.3, 0.2, 0.2], base: 46, span: 195, q: 3.2 },
  electric: { types: ['sine', 'sine', 'triangle'], ratios: [1, 3.02, 6.0], mix: [0.42, 0.18, 0.06], base: 70, span: 820, q: 1.1 },
  hybrid: { types: ['sawtooth', 'square', 'sine'], ratios: [1, 0.5, 2.01], mix: [0.45, 0.2, 0.2], base: 33, span: 145, q: 2.4 },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineOsc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private engineDuck!: GainNode;
  private engineMix: GainNode[] = [];
  /** Lumpy idle: amplitude modulation of the engine note. */
  private lopeGain!: GainNode;
  private lopeOsc!: OscillatorNode;
  private lopeDepth!: GainNode;
  /** Turbo whistle / supercharger whine / electric motor layer. */
  private whineOsc!: OscillatorNode;
  private whineGain!: GainNode;
  private profile: EngineSound = { voice: 'i6', pitch: 1 };
  private voicing: Voicing = VOICES.i6;
  private profileTop = 80;
  private lastThrottle = 0;
  private popCooldown = 0;
  private screechGain!: GainNode;
  private screechFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private effectsBus!: GainNode;
  /** Wind, rain and other environment sound (Settings → Ambience). */
  private ambienceBus!: GainNode;
  /** Music (Settings → Music). Nothing plays on it yet; the v1.2 music arrives in Phase 6. */
  private musicBus!: GainNode;
  private ambienceLevel = 0.7;
  private musicLevel = 0.45;
  private rainGain!: GainNode;
  private engineLevel = 0.85;
  private effectsLevel = 0.8;
  private nitroGain!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.6;
  private muted = false;
  private character = 1;

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.effectsBus = ctx.createGain();
    this.effectsBus.gain.value = this.effectsLevel;
    this.effectsBus.connect(this.master);
    this.ambienceBus = ctx.createGain();
    this.ambienceBus.gain.value = this.ambienceLevel;
    this.ambienceBus.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicLevel;
    this.musicBus.connect(this.master);

    // White noise buffer shared by noise voices.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Engine: detuned saw + square through a resonant low-pass.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.3;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineDuck = ctx.createGain();
    this.lopeGain = ctx.createGain();
    this.engineFilter.connect(this.lopeGain).connect(this.engineDuck).connect(this.engineGain).connect(this.master);
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g).connect(this.engineFilter);
      o.start();
      this.engineOsc.push(o);
      this.engineMix.push(g);
    }
    this.lopeOsc = ctx.createOscillator();
    this.lopeOsc.type = 'sine';
    this.lopeDepth = ctx.createGain();
    this.lopeDepth.gain.value = 0;
    this.lopeOsc.connect(this.lopeDepth).connect(this.lopeGain.gain);
    this.lopeOsc.start();
    this.whineOsc = ctx.createOscillator();
    this.whineOsc.type = 'sine';
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whineOsc.connect(this.whineGain).connect(this.engineDuck);
    this.whineOsc.start();
    this.applyVoicing();

    const loopNoise = (filterType: BiquadFilterType, freq: number, q: number, bus: GainNode = this.effectsBus) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(bus);
      src.start();
      return [f, g] as const;
    };
    [this.screechFilter, this.screechGain] = loopNoise('bandpass', 1800, 6);
    [this.windFilter, this.windGain] = loopNoise('lowpass', 400, 0.7, this.ambienceBus);
    const [, ng] = loopNoise('highpass', 2500, 0.5);
    this.nitroGain = ng;
    [, this.rainGain] = loopNoise('bandpass', 1900, 0.55, this.ambienceBus);
  }

  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  setMix(engine: number, effects: number): void {
    this.engineLevel = engine;
    this.effectsLevel = effects;
    if (this.ctx) this.effectsBus.gain.setTargetAtTime(effects, this.ctx.currentTime, 0.05);
  }

  /** Ambience (wind, rain) and music levels, 0..1. */
  setAmbience(ambience: number, music: number): void {
    this.ambienceLevel = clamp(ambience, 0, 1);
    this.musicLevel = clamp(music, 0, 1);
    if (!this.ctx) return;
    this.ambienceBus.gain.setTargetAtTime(this.ambienceLevel, this.ctx.currentTime, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicLevel, this.ctx.currentTime, 0.05);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.setVolume(this.volume);
  }

  /** Engine character per archetype: 0.8 = deep V8, 1.3 = high-revving four. (v1.1 API, kept.) */
  setCharacter(c: number): void {
    this.character = c;
  }

  /** v1.2: per-car engine sound (voice, pitch, lope, boost whine, pops). */
  setProfile(sound: EngineSound, gears: number, topSpeed = 80): void {
    this.profile = sound;
    this.voicing = VOICES[sound.voice] ?? VOICES.i6;
    this.character = sound.pitch;
    this.profileTop = topSpeed;
    void gears;
    this.applyVoicing();
  }

  private applyVoicing(): void {
    if (!this.ctx) return;
    const v = this.voicing;
    for (let i = 0; i < 3; i++) {
      this.engineOsc[i].type = v.types[i];
      this.engineMix[i].gain.setTargetAtTime(v.mix[i], this.ctx.currentTime, 0.05);
    }
    this.engineFilter.Q.setTargetAtTime(v.q, this.ctx.currentTime, 0.05);
    this.whineOsc.type = this.profile.voice === 'electric' ? 'triangle' : 'sine';
  }

  update(s: EngineAudioState): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const v = this.voicing, pr = this.profile;
    const electric = pr.voice === 'electric';
    // Electric motors follow road speed (one gear); combustion engines follow the revs.
    const drive = electric ? clamp(s.speed / Math.max(30, this.profileTop), 0, 1.1) : s.rpm;
    const base = (v.base + drive * v.span) * this.character;
    for (let i = 0; i < 3; i++) this.engineOsc[i].frequency.setTargetAtTime(base * v.ratios[i], t, 0.03);
    const open = electric ? 2600 + drive * 3200 : 260 + s.rpm * 1250 + s.throttle * 760;
    this.engineFilter.frequency.setTargetAtTime(open * (1 - s.tunnel * 0.32), t, 0.05);
    const level = electric ? 0.035 + s.throttle * 0.05 + drive * 0.04 : 0.06 + s.throttle * 0.09 + s.rpm * 0.04;
    this.engineGain.gain.setTargetAtTime((level + s.tunnel * 0.035) * this.engineLevel, t, 0.05);
    // Lumpy idle (cross-plane V8 burble), fading out as the revs rise.
    const lope = (pr.lope ?? 0) * Math.pow(1 - clamp(s.rpm, 0, 1), 1.5);
    this.lopeOsc.frequency.setTargetAtTime(5 + s.rpm * 22, t, 0.05);
    this.lopeDepth.gain.setTargetAtTime(lope * 0.45, t, 0.08);
    // Whine layer: turbo whistle / supercharger (boost), electric motor, or the hybrid's e-motor at low speed.
    let whineF = 0, whineG = 0;
    if (electric) {
      whineF = 380 + drive * 2600 * this.character;
      whineG = (0.012 + s.throttle * 0.03) * (0.3 + drive);
    } else {
      const boost = pr.boost ?? 0;
      whineF = 1500 + s.rpm * 4200 * Math.min(1.2, this.character);
      whineG = boost * 0.03 * s.throttle * s.rpm;
      if (pr.voice === 'hybrid') {
        const lowSpeed = 1 - clamp(s.speed / 25, 0, 1);
        whineF = lowSpeed > 0.3 ? 420 + s.speed * 60 : whineF;
        whineG = Math.max(whineG, 0.03 * s.throttle * lowSpeed);
      }
    }
    this.whineOsc.frequency.setTargetAtTime(whineF, t, 0.05);
    this.whineGain.gain.setTargetAtTime(whineG * this.engineLevel, t, 0.06);
    // Pops and crackles when lifting off at high revs.
    this.popCooldown = Math.max(0, this.popCooldown - 1 / 60);
    const pops = pr.pops ?? 0;
    if (pops > 0 && !electric && this.lastThrottle > 0.7 && s.throttle < 0.2 && s.rpm > 0.55 && this.popCooldown <= 0) {
      const n = 1 + Math.floor(Math.random() * (1 + pops * 3));
      for (let i = 0; i < n; i++) setTimeout(() => this.burst(700 + Math.random() * 900, 'bandpass', 0.12 + pops * 0.18, 0.05), i * (50 + Math.random() * 70));
      this.popCooldown = 0.5;
    }
    this.lastThrottle = s.throttle;
    this.screechGain.gain.setTargetAtTime(clamp(s.slip, 0, 1) * 0.16 * (s.airborne ? 0 : 1), t, 0.04);
    this.screechFilter.frequency.setTargetAtTime(1400 + s.speed * 12, t, 0.1);
    // Wind: rises with speed, gusts slightly, rushes under nitro and booms lower in tunnels.
    const wind = clamp(s.speed / 90, 0, 1);
    const gust = 1 + 0.12 * Math.sin(t * 0.9) * Math.sin(t * 2.3 + 1);
    const rush = s.nitro ? 1.25 : 1;
    this.windGain.gain.setTargetAtTime(wind * wind * 0.24 * gust * rush * (1 + s.tunnel * 0.35), t, 0.12);
    this.windFilter.frequency.setTargetAtTime((300 + wind * 1500) * (s.nitro ? 1.3 : 1) * (1 - s.tunnel * 0.25), t, 0.1);
    this.rainGain.gain.setTargetAtTime(s.rain * (0.048 + wind * 0.065) * (1 - s.tunnel), t, 0.12);
    this.nitroGain.gain.setTargetAtTime(s.nitro ? 0.1 : 0, t, 0.05);
  }

  /** Short one-shot noise burst (impacts, landings, whooshes). */
  private burst(freq: number, type: BiquadFilterType, gain: number, dur: number, sweepTo?: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.effectsBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  /** Gear change: a short throttle-lift dip plus a mechanical click; upshifts add a pop. */
  shift(up: boolean, quality: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    // Dip the engine briefly so the shift is audible as a change in the note.
    const g = this.engineDuck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(0.45, t + 0.04);
    g.linearRampToValueAtTime(1, t + 0.16);
    this.burst(up ? 2200 : 1400, 'bandpass', 0.07, 0.06);
    if (up) this.burst(180, 'lowpass', quality > 0 ? 0.32 : 0.18, 0.12);
    if (quality > 0) this.blip(1320);
  }

  impact(strength: number): void {
    this.burst(220, 'lowpass', clamp(strength / 15, 0.1, 0.9), 0.35);
    this.burst(3000, 'bandpass', clamp(strength / 25, 0.05, 0.4), 0.2);
  }

  land(strength: number): void {
    this.burst(140, 'lowpass', clamp(strength / 12, 0.1, 0.7), 0.3);
  }

  whoosh(): void {
    this.burst(600, 'bandpass', 0.35, 0.45, 2400);
  }

  /** Small UI tick (score popups). */
  blip(pitch = 880): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(pitch, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    o.connect(g).connect(this.effectsBus);
    o.start(t);
    o.stop(t + 0.2);
  }

  /** Silence continuous voices (pause). */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}
