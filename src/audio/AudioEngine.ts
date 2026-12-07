/**
 * Audio foundations: fully synthesised with Web Audio (no sample files), so it
 * works offline and adds zero download size. Phase 2 can swap any voice for
 * recorded samples behind the same methods.
 *
 * Browsers only allow audio after a user gesture: call `unlock()` from a
 * click / key handler.
 */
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

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineOsc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private screechGain!: GainNode;
  private screechFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private effectsBus!: GainNode;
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
    this.engineFilter.connect(this.engineGain).connect(this.master);
    const types: OscillatorType[] = ['sawtooth', 'triangle', 'sine'];
    const mix = [0.5, 0.25, 0.3];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = types[i];
      const g = ctx.createGain();
      g.gain.value = mix[i];
      o.connect(g).connect(this.engineFilter);
      o.start();
      this.engineOsc.push(o);
    }

    const loopNoise = (filterType: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.effectsBus);
      src.start();
      return [f, g] as const;
    };
    [this.screechFilter, this.screechGain] = loopNoise('bandpass', 1800, 6);
    [this.windFilter, this.windGain] = loopNoise('lowpass', 400, 0.7);
    const [, ng] = loopNoise('highpass', 2500, 0.5);
    this.nitroGain = ng;
    [, this.rainGain] = loopNoise('bandpass', 1900, 0.55);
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

  setMuted(m: boolean): void {
    this.muted = m;
    this.setVolume(this.volume);
  }

  /** Engine character per archetype: 0.8 = deep V8, 1.3 = high-revving four. */
  setCharacter(c: number): void {
    this.character = c;
  }

  update(s: EngineAudioState): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const base = (32 + s.rpm * 135) * this.character;
    this.engineOsc[0].frequency.setTargetAtTime(base, t, 0.03);
    this.engineOsc[1].frequency.setTargetAtTime(base * 0.5, t, 0.03);
    this.engineOsc[2].frequency.setTargetAtTime(base * 2.01, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime((260 + s.rpm * 1250 + s.throttle * 760) * (1 - s.tunnel * 0.32), t, 0.05);
    this.engineGain.gain.setTargetAtTime((0.06 + s.throttle * 0.09 + s.rpm * 0.04 + s.tunnel * 0.035) * this.engineLevel, t, 0.05);
    this.screechGain.gain.setTargetAtTime(clamp(s.slip, 0, 1) * 0.16 * (s.airborne ? 0 : 1), t, 0.04);
    this.screechFilter.frequency.setTargetAtTime(1400 + s.speed * 12, t, 0.1);
    const wind = clamp(s.speed / 90, 0, 1);
    this.windGain.gain.setTargetAtTime(wind * wind * 0.22, t, 0.1);
    this.windFilter.frequency.setTargetAtTime(300 + wind * 1500, t, 0.1);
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
