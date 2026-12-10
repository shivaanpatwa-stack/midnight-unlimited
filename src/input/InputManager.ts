/**
 * Action-based input. Gameplay code reads actions/axes, never raw keys, so
 * keys can be remapped and gamepads plugged in without touching gameplay.
 */
import { clamp } from '../core/rng';

export type Action =
  | 'accelerate'
  | 'brake'
  | 'steerLeft'
  | 'steerRight'
  | 'handbrake'
  | 'nitro'
  | 'jump'
  | 'camera'
  | 'reset'
  | 'pause'
  | 'lookBack'
  | 'shiftUp'
  | 'shiftDown';

export const ACTIONS: Action[] = [
  'accelerate', 'brake', 'steerLeft', 'steerRight', 'handbrake', 'nitro',
  'jump', 'camera', 'reset', 'pause', 'lookBack', 'shiftUp', 'shiftDown',
];

/** KeyboardEvent.code values. WASD + arrow-key driving layout (bindings version 3). */
export const DEFAULT_BINDINGS: Record<Action, string[]> = {
  accelerate: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  steerLeft: ['KeyA', 'ArrowLeft'],
  steerRight: ['KeyD', 'ArrowRight'],
  handbrake: ['ShiftLeft', 'ShiftRight'],
  nitro: ['KeyE'],
  jump: ['Space'],
  camera: ['KeyC'],
  reset: ['KeyR'],
  pause: ['Escape'],
  lookBack: ['KeyV'],
  // v1.2: only used with manual transmission (automatic is the default).
  shiftUp: ['KeyF'],
  shiftDown: ['KeyQ'],
};

/** Bump when DEFAULT_BINDINGS changes so saved copies of old defaults are upgraded. */
export const BINDINGS_VERSION = 3;

/**
 * Previous default layouts, oldest first. A saved binding that still equals the
 * default of the version it was saved with was never customised by the player,
 * so it is replaced by the current default; anything else is a custom remap and kept.
 */
const LEGACY_DEFAULTS: Record<number, Record<Action, string[]>> = {
  1: {
    accelerate: ['KeyW', 'ArrowUp'],
    brake: ['KeyS', 'ArrowDown'],
    steerLeft: ['KeyA', 'ArrowLeft'],
    steerRight: ['KeyD', 'ArrowRight'],
    handbrake: ['Space'],
    nitro: ['ShiftLeft', 'ShiftRight'],
    jump: ['KeyQ'],
    camera: ['KeyC'],
    reset: ['KeyR'],
    pause: ['Escape', 'KeyP'],
    lookBack: ['KeyV'],
    shiftUp: [],
    shiftDown: [],
  },
  2: {
    accelerate: ['ArrowUp'],
    brake: ['ArrowDown'],
    steerLeft: ['ArrowLeft'],
    steerRight: ['ArrowRight'],
    handbrake: ['ShiftLeft', 'ShiftRight'],
    nitro: ['KeyE'],
    jump: ['Space'],
    camera: ['KeyC'],
    reset: ['KeyR'],
    pause: ['Escape'],
    lookBack: ['KeyV'],
    shiftUp: ['KeyW'],
    shiftDown: ['KeyQ'],
  },
};

/**
 * Turn saved bindings (any version) into a full, current binding table.
 * Custom remaps survive; untouched old defaults become the new defaults.
 */
export function migrateBindings(saved: Record<string, string[]> | null | undefined, savedVersion: number): Record<Action, string[]> {
  const out: Record<Action, string[]> = {} as Record<Action, string[]>;
  for (const a of ACTIONS) out[a] = [...DEFAULT_BINDINGS[a]];
  if (!saved) return out;
  const legacy = savedVersion < BINDINGS_VERSION ? LEGACY_DEFAULTS[savedVersion] ?? LEGACY_DEFAULTS[1] : null;
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((c, i) => c === y[i]);
  const custom: Action[] = [];
  for (const a of ACTIONS) {
    const list = saved[a];
    if (!Array.isArray(list)) continue;
    if (legacy && legacy[a] && same(list, legacy[a])) continue; // untouched old default
    out[a] = list.filter((c) => typeof c === 'string');
    custom.push(a);
  }
  // A custom key wins: strip it from any default that would otherwise share it.
  for (const a of custom)
    for (const code of out[a])
      for (const b of ACTIONS) if (b !== a && !custom.includes(b)) out[b] = out[b].filter((c) => c !== code);
  return out;
}

/** Keys whose browser default (scrolling, button activation) must be blocked while playing. */
const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Tab']);

/** Standard-mapping gamepad buttons per action. */
const PAD_BUTTONS: Partial<Record<Action, number[]>> = {
  handbrake: [0], // A / Cross
  nitro: [1], // B / Circle
  jump: [3], // Y / Triangle
  camera: [2], // X / Square
  reset: [8], // Back/Select
  pause: [9], // Start
  lookBack: [4, 5], // bumpers
};

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
  nitro: boolean;
}

export class InputManager {
  bindings: Record<Action, string[]>;
  private keysDown = new Set<string>();
  private pressedThisFrame = new Set<Action>();
  private padPrev = new Map<number, boolean>();
  private padSteer = 0;
  private padThrottle = 0;
  private padBrake = 0;
  private padActions = new Set<Action>();
  /** v1.3: index of the pad in use (-1 = none), for collision rumble. */
  private padIndex = -1;
  enabled = true;
  /** When true (during gameplay), every bound key has its browser default suppressed. */
  blockBoundKeys = true;
  /** Smoothed keyboard steering, gives analogue feel to digital keys. */
  private steerSmoothed = 0;
  /** Steering sensitivity (0..2). Higher = quicker build-up of keyboard steering. */
  steerSensitivity = 1.45;
  private listening: ((code: string) => void) | null = null;

  constructor(bindings?: Record<string, string[]> | null, bindingsVersion = BINDINGS_VERSION) {
    this.bindings = migrateBindings(bindings, bindingsVersion);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.listening) {
      e.preventDefault();
      const cb = this.listening;
      this.listening = null;
      cb(e.code);
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    // Cmd shortcuts (Cmd+A, Cmd+S…) are not driving input; macOS also never sends their keyup,
    // which would leave the letter stuck down.
    if (e.metaKey && !e.code.startsWith('Meta')) return;
    let bound = false;
    for (const a of ACTIONS) {
      if (!this.bindings[a].includes(e.code)) continue;
      bound = true;
      if (!e.repeat) this.pressedThisFrame.add(a);
    }
    this.keysDown.add(e.code);
    // Stop arrows / Space scrolling the page or "clicking" a focused button, and
    // stop any bound game key from triggering browser behaviour while driving.
    if (this.shouldBlock(e, bound)) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
    if (this.shouldBlock(e, false)) e.preventDefault();
  };

  private shouldBlock(e: KeyboardEvent, bound: boolean): boolean {
    if (e.metaKey || e.ctrlKey) return false; // never eat browser shortcuts
    const t = e.target as HTMLElement | null;
    const onControl = !!t && t !== document.body && t.tagName !== 'CANVAS';
    // In menus, leave Tab/Space/arrows to focused buttons; otherwise block scrolling.
    if (BLOCK_DEFAULT.has(e.code)) return this.blockBoundKeys || !onControl;
    return bound && this.blockBoundKeys;
  }

  /** Release everything (window blur / focus loss). */
  clear = () => {
    this.keysDown.clear();
    this.pressedThisFrame.clear();
    this.padActions.clear();
    this.steerSmoothed = 0;
  };

  /** Rebind an action. Replaces the primary binding (index 0) by default. */
  rebind(action: Action, code: string, slot = 0): void {
    for (const a of ACTIONS) this.bindings[a] = this.bindings[a].filter((c) => c !== code);
    const list = [...this.bindings[action]];
    list[slot] = code;
    this.bindings[action] = list.filter(Boolean);
  }

  /** Capture the next key press (for a remapping UI). */
  captureNextKey(cb: (code: string) => void): void {
    this.listening = cb;
  }

  cancelCapture(): void {
    this.listening = null;
  }

  loadBindings(bindings: Record<string, string[]> | null, version: number): void {
    this.bindings = migrateBindings(bindings, version);
    this.clear();
  }

  resetBindings(): void {
    this.bindings = migrateBindings(null, BINDINGS_VERSION);
  }

  isDown(action: Action): boolean {
    if (!this.enabled) return false;
    if (this.padActions.has(action)) return true;
    const codes = this.bindings[action];
    for (let i = 0; i < codes.length; i++) if (this.keysDown.has(codes[i])) return true;
    return false;
  }

  /** True once on the frame the action was pressed. */
  wasPressed(action: Action): boolean {
    return this.pressedThisFrame.has(action);
  }

  /** Call once per rendered frame, before reading input. */
  poll(dt: number): void {
    this.pollGamepad();
    const target = (this.isDown('steerRight') ? 1 : 0) - (this.isDown('steerLeft') ? 1 : 0);
    // v1.2: at 100 % sensitivity this is exactly the v1.1 keyboard response. Above 100 %
    // a key press responds at once (a small immediate input, no dead time), builds up
    // faster and returns to centre faster. Below 100 % it builds up more slowly.
    const sens = Math.max(0.1, this.steerSensitivity);
    const boost = clamp((sens - 1) / 0.45, 0, 1.3); // 0 at 100 %, 1 at the 145 % default
    const snap = 0.22 * boost;
    const reversing = target !== 0 && Math.sign(target) !== Math.sign(this.steerSmoothed);
    if (snap > 0 && target !== 0 && (reversing || Math.abs(this.steerSmoothed) < snap)) this.steerSmoothed = target * snap;
    const rise = sens >= 1 ? Math.min(13, 5.5 + 6.45 * (sens - 1)) : Math.max(3, 5.5 * Math.sqrt(sens));
    const ret = Math.min(13, 9 + 4 * boost);
    const rate = target === 0 || reversing ? ret : rise;
    this.steerSmoothed += (target - this.steerSmoothed) * (1 - Math.exp(-rate * dt));
    if (Math.abs(this.steerSmoothed) < 0.001) this.steerSmoothed = 0;
  }

  /** Call at end of frame. */
  endFrame(): void {
    this.pressedThisFrame.clear();
  }

  getDriveInput(out: DriveInput): DriveInput {
    const kbThrottle = this.isDown('accelerate') ? 1 : 0;
    const kbBrake = this.isDown('brake') ? 1 : 0;
    out.throttle = Math.max(kbThrottle, this.padThrottle);
    out.brake = Math.max(kbBrake, this.padBrake);
    out.steer = Math.abs(this.padSteer) > Math.abs(this.steerSmoothed) ? this.padSteer : this.steerSmoothed;
    out.handbrake = this.isDown('handbrake');
    out.nitro = this.isDown('nitro');
    if (!this.enabled) {
      out.throttle = out.brake = out.steer = 0;
      out.handbrake = out.nitro = false;
    }
    return out;
  }

  private pollGamepad(): void {
    this.padActions.clear();
    this.padSteer = this.padThrottle = this.padBrake = 0;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.padIndex = -1;
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      this.padIndex = pad.index;
      const x = pad.axes[0] ?? 0;
      const dz = 0.12;
      this.padSteer = Math.abs(x) < dz ? 0 : Math.sign(x) * ((Math.abs(x) - dz) / (1 - dz));
      this.padThrottle = pad.buttons[7]?.value ?? 0; // RT
      this.padBrake = pad.buttons[6]?.value ?? 0; // LT
      if (pad.buttons[12]?.pressed) this.padThrottle = 1;
      if (pad.buttons[13]?.pressed) this.padBrake = 1;
      for (const a of ACTIONS) {
        const btns = PAD_BUTTONS[a];
        if (!btns) continue;
        const down = btns.some((b) => pad.buttons[b]?.pressed);
        if (down) this.padActions.add(a);
        const key = pad.index * 100 + ACTIONS.indexOf(a);
        if (down && !this.padPrev.get(key)) this.pressedThisFrame.add(a);
        this.padPrev.set(key, down);
      }
      break; // first connected pad only
    }
  }

  /**
   * v1.3: short controller rumble for collision feedback (0..1). No-op without a pad or haptics,
   * so keyboard and controller play stay otherwise identical.
   */
  rumble(strength: number, ms: number): void {
    if (this.padIndex < 0 || !navigator.getGamepads) return;
    const pad = navigator.getGamepads()[this.padIndex] as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null;
    const s = Math.max(0, Math.min(1, strength));
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: Math.min(1, s * 1.3) })?.catch(() => {});
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
  }
}
