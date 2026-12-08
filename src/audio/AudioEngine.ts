/**
 * Audio foundations: fully synthesised with Web Audio (no sample files), so it
 * works offline and adds zero download size. Phase 2 can swap any voice for
 * recorded samples behind the same methods.
 *
 * Browsers only allow audio after a user gesture: call `unlock()` from a
 * click / key handler.
 */
import type { EngineSound, EngineVoice } from '../vehicles/VehicleDefs';
import { Rng, clamp } from '../core/rng';
import { MusicPlayer, MUSIC_TRACKS, type MusicAction, type MusicStatus, type MusicStyle } from './Music';

export interface EngineAudioState {
  rpm: number; // 0..1
  throttle: number; // 0..1
  speed: number; // m/s
  slip: number; // 0..1 tyre screech amount
  nitro: boolean;
  airborne: boolean;
  rain: number;
  tunnel: number;
  snow: number;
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
  /** Independent soundtrack controls. */
  private musicBus!: GainNode;
  private ambienceLevel = 0.7;
  private musicLevel = 0.45;
  private rainGain!: GainNode;
  private roomWash!: GainNode;
  private tunnelSend!: GainNode;
  private driveBus!: GainNode;
  private music: MusicPlayer | null = null;
  private track = 0;
  private theme: MusicStyle = 'menu';
  private musicEnabled = true;
  private shuffle = false;
  private repeat = false;
  private followScene = true;
  private nextTrackAt = 0;
  private scene: 'menu' | 'garage' | 'drive' | 'quiet' = 'menu';
  private lastNitro = false;
  private lastTick = 0;
  private nextMenuTick = 0;
  private readonly playlistRng = new Rng(Date.now());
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
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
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
    this.music = new MusicPlayer(ctx, this.musicBus, 7129);
    this.driveBus = ctx.createGain();
    this.driveBus.gain.value = this.scene === 'drive' ? 1 : 0;
    this.driveBus.connect(this.master);
    const tunnel = ctx.createConvolver();
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 0.85), ctx.sampleRate);
    const impulseRng = new Rng(9584);
    for (let channel = 0; channel < 2; channel++) {
      const samples = impulse.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) samples[i] = (impulseRng.next() * 2 - 1) * (1 - i / samples.length) ** 5;
    }
    tunnel.buffer = impulse;
    this.tunnelSend = ctx.createGain();
    this.tunnelSend.gain.value = 0;
    this.tunnelSend.connect(tunnel).connect(this.driveBus);
    this.selectTrack(this.track);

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
    this.engineFilter.connect(this.lopeGain).connect(this.engineDuck).connect(this.engineGain).connect(this.driveBus);
    this.engineGain.connect(this.tunnelSend);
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

    const loopNoise = (filterType: BiquadFilterType, freq: number, q: number, bus: GainNode = this.effectsBus, moving = true) => {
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
      if (moving) g.connect(this.tunnelSend);
      src.start();
      return [f, g] as const;
    };
    [this.screechFilter, this.screechGain] = loopNoise('bandpass', 1800, 6);
    [this.windFilter, this.windGain] = loopNoise('lowpass', 400, 0.7, this.ambienceBus);
    const [, ng] = loopNoise('highpass', 2500, 0.5);
    this.nitroGain = ng;
    [, this.rainGain] = loopNoise('bandpass', 1900, 0.55, this.ambienceBus);
    [, this.roomWash] = loopNoise('lowpass', 145, 1.25, this.ambienceBus, false);
    this.setScene(this.scene, this.theme);
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  }

  setScene(scene: 'menu' | 'garage' | 'drive' | 'quiet', theme: MusicStyle): void {
    const changed = theme !== this.theme;
    this.theme = theme;
    this.scene = scene;
    if (changed && this.followScene) this.selectTrack(MUSIC_TRACKS.findIndex((track) => track.id === theme));
    this.music?.setIntensity(scene === 'drive' ? 0.64 : scene === 'garage' ? 0.39 : 0.30);
    if (!this.ctx || !this.roomWash) return;
    const now = this.ctx.currentTime;
    this.driveBus.gain.setTargetAtTime(scene === 'drive' ? 1 : 0, now, 0.07);
    this.roomWash.gain.setTargetAtTime(scene === 'garage' ? 0.025 : 0, now, 0.2);
    if (scene === 'drive') return;
    for (const layer of [this.screechGain, this.windGain, this.rainGain, this.nitroGain, this.tunnelSend]) {
      layer.gain.setTargetAtTime(0, now, 0.07);
    }
    this.lastNitro = false;
    this.lastThrottle = 0;
  }

  getMusic(): MusicStatus {
    const selected = MUSIC_TRACKS[this.track];
    const playing = this.unlocked && !!this.music?.isPlaying;
    const track = playing ? MUSIC_TRACKS.find(({ id }) => id === this.music?.style) ?? selected : selected;
    return { title: track.title, bpm: track.bpm, playing, enabled: this.musicEnabled, shuffle: this.shuffle, repeat: this.repeat, auto: this.followScene };
  }

  musicAction(action: MusicAction): void {
    if (action === 'shuffle') { this.shuffle = !this.shuffle; return; }
    if (action === 'repeat') { this.repeat = !this.repeat; return; }
    if (action === 'auto') {
      this.followScene = !this.followScene;
      if (this.followScene) this.selectTrack(MUSIC_TRACKS.findIndex(({ id }) => id === this.theme));
      return;
    }
    if (action === 'toggle') {
      if (!this.unlocked) {
        this.musicEnabled = true;
        this.unlock();
        this.selectTrack(this.track);
        return;
      }
      this.musicEnabled = !this.musicEnabled;
      if (this.musicEnabled) this.selectTrack(this.track);
      else this.music?.stop(0.38);
      return;
    }
    this.followScene = false;
    this.advanceTrack(action === 'previous' ? -1 : 1);
  }

  updateMusic(): void {
    if (!this.unlocked || !this.musicEnabled || !this.music || !this.ctx) return;
    if (!this.repeat && this.ctx.currentTime >= this.nextTrackAt) this.advanceTrack(1);
  }

  private advanceTrack(step: number): void {
    const n = MUSIC_TRACKS.length;
    const offset = this.shuffle && step > 0 ? this.playlistRng.int(1, n - 1) : step;
    this.selectTrack((this.track + offset + n) % n);
  }

  private selectTrack(index: number): void {
    if (index < 0 || index >= MUSIC_TRACKS.length) return;
    this.track = index;
    if (!this.musicEnabled || !this.music || !this.ctx) return;
    const track = MUSIC_TRACKS[index];
    this.nextTrackAt = this.ctx.currentTime + 48 * 240 / track.bpm;
    this.music.start(track.id);
  }

  uiTick(): void {
    const now = this.ctx?.currentTime ?? 0;
    if (now < this.nextMenuTick) return;
    this.nextMenuTick = now + 0.065;
    this.blip(370, 0.022, 0.06);
  }

  finishCue(success: boolean): void {
    if (success) {
      this.blip(392, 0.075, 0.24);
      this.blip(523, 0.06, 0.30, 0.105);
      this.blip(659, 0.05, 0.42, 0.22);
    } else {
      this.blip(330, 0.052, 0.24);
      this.blip(247, 0.046, 0.30, 0.13);
    }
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
    if (!ctx || ctx.state !== 'running' || this.scene !== 'drive') return;
    const t = ctx.currentTime;
    if (t - this.lastTick < 1 / 45) return;
    const dt = t - this.lastTick;
    this.lastTick = t;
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
    this.popCooldown = Math.max(0, this.popCooldown - dt);
    const pops = pr.pops ?? 0;
    if (pops > 0 && !electric && this.lastThrottle > 0.7 && s.throttle < 0.2 && s.rpm > 0.55 && this.popCooldown <= 0) {
      const n = 1 + Math.floor(Math.random() * (1 + pops * 3));
      for (let i = 0; i < n; i++) this.burst(700 + Math.random() * 900, 'bandpass', 0.12 + pops * 0.18, 0.05, undefined, i * 0.065);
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
    if (s.nitro && !this.lastNitro) this.burst(480, 'bandpass', 0.19, 0.32, 5100);
    this.lastNitro = s.nitro;
    this.tunnelSend.gain.setTargetAtTime(s.tunnel * 0.20, t, 0.18);
    this.roomWash.gain.setTargetAtTime(s.snow * 0.022 + s.tunnel * 0.036, t, 0.16);
    this.music?.setIntensity(clamp(0.38 + s.speed / 150 + (s.nitro ? 0.19 : 0), 0.34, 1));
  }

  /** Short one-shot noise burst (impacts, landings, whooshes). */
  private burst(freq: number, type: BiquadFilterType, gain: number, dur: number, sweepTo?: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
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
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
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
  blip(pitch = 880, level = 0.06, duration = 0.15, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(pitch, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.effectsBus);
    o.start(t);
    o.stop(t + duration + 0.04);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  /** Silence continuous voices (pause). */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}
