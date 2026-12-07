/**
 * Temporary menus: title / vehicle select, pause menu with settings and key
 * remapping. Deliberately simple DOM; Phase 2 replaces it with the full
 * garage and front-end, using the same engine API calls shown here.
 */
import type { Game } from '../game/Game';
import { ACTIONS, type Action } from '../input/InputManager';
import { statRatings } from '../vehicles/Customization';
import type { QualityLevel } from '../core/Settings';

const ACTION_LABELS: Record<Action, string> = {
  accelerate: 'Accelerate', brake: 'Brake / Reverse', steerLeft: 'Steer left', steerRight: 'Steer right',
  handbrake: 'Handbrake / Drift', nitro: 'Nitro', jump: 'Jump', camera: 'Change camera', reset: 'Reset car',
  pause: 'Pause', lookBack: 'Look behind',
};

const SWATCHES = ['#1f4fd8', '#c8101a', '#eeeeee', '#f0a020', '#18181c', '#7a2cff', '#12a37a', '#ff4fa3'];
const GLOWS: (string | null)[] = [null, '#ff2bd6', '#26f0ff', '#7a5cff', '#30ff9c'];

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Escape: 'Esc',
  ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt',
  Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace',
};
function keyName(code: string): string {
  return KEY_NAMES[code] ?? code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

export class Menus {
  private game: Game;
  private title: HTMLDivElement;
  private pause: HTMLDivElement;
  private carIndex = 0;

  constructor(game: Game, parent: HTMLElement) {
    this.game = game;
    this.title = document.createElement('div');
    this.title.className = 'menu menu-title';
    this.pause = document.createElement('div');
    this.pause.className = 'menu menu-pause';
    parent.append(this.title, this.pause);
    const ids = game.getVehicles().map((v) => v.id);
    this.carIndex = Math.max(0, ids.indexOf(game.getVehicleId()));
    game.events.on('state:change', () => this.refresh());
    window.addEventListener('keydown', (e) => {
      if (game.state === 'menu' && (e.code === 'Enter' || e.code === 'NumpadEnter')) this.drive();
    });
    this.refresh();
  }

  private refresh(): void {
    const s = this.game.state;
    this.title.classList.toggle('show', s === 'menu');
    this.pause.classList.toggle('show', s === 'paused');
    if (s === 'menu') this.renderTitle();
    if (s === 'paused') this.renderPause();
  }

  private drive(): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.game.audio.unlock();
    this.game.startSession({ vehicleId: this.game.getVehicles()[this.carIndex].id });
  }

  private renderTitle(): void {
    const g = this.game;
    const cars = g.getVehicles();
    const def = cars[this.carIndex];
    if (g.getVehicleId() !== def.id) g.setVehicle(def.id);
    const custom = g.getCustomization(def.id);
    const r = statRatings(g.getStats(def.id));
    const best = g.getSave().stats;
    this.title.innerHTML = `
      <div class="title-brand">
        <div class="brand-main">MIDNIGHT</div>
        <div class="brand-sub">// UNLIMITED</div>
      </div>
      <div class="car-panel">
        <div class="car-nav">
          <button class="btn-ghost" data-act="prev">‹</button>
          <div class="car-name">
            <div class="car-arch">${def.archetype.toUpperCase()}</div>
            <div>${def.name}</div>
          </div>
          <button class="btn-ghost" data-act="next">›</button>
        </div>
        <p class="car-desc">${def.description}</p>
        <div class="stats">
          ${(['speed', 'acceleration', 'handling', 'drift', 'nitro'] as const)
            .map((k) => `<div class="stat"><span>${k}</span><div class="stat-bar"><i style="width:${Math.round(r[k] * 100)}%"></i></div></div>`)
            .join('')}
        </div>
        <div class="swatches">
          <span class="sw-label">Paint</span>
          ${SWATCHES.map((c) => `<button class="swatch ${custom.primaryColor === c ? 'on' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}
        </div>
        <div class="swatches">
          <span class="sw-label">Underglow</span>
          ${GLOWS.map((c) => `<button class="swatch glow ${custom.underglow === c ? 'on' : ''}" data-glow="${c ?? ''}" style="background:${c ?? 'transparent'}">${c ? '' : '×'}</button>`).join('')}
        </div>
        <div class="how-to">
          <div><b>↑ ↓</b> drive / brake · reverse</div><div><b>← →</b> steer</div>
          <div><b>Shift</b> handbrake · drift</div><div><b>E</b> nitro</div>
          <div><b>Space</b> jump</div><div><b>C</b> camera · <b>V</b> look back</div>
          <div><b>R</b> reset car</div><div><b>Esc</b> pause · remap keys</div>
        </div>
        <button class="btn-primary" data-act="drive">DRIVE <small>ENTER</small></button>
      </div>
      <div class="best">
        <div><span>Best score</span>${best.bestScore.toLocaleString()}</div>
        <div><span>Best distance</span>${(best.bestDistance / 1000).toFixed(2)} km</div>
        <div><span>Best drift</span>${best.bestDrift.toLocaleString()}</div>
        <div><span>Top speed</span>${Math.round(best.bestTopSpeedKmh)} km/h</div>
      </div>`;
    this.title.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = () => {
        g.audio.unlock();
        const act = b.dataset.act;
        if (act === 'prev' || act === 'next') {
          this.carIndex = (this.carIndex + (act === 'next' ? 1 : -1) + cars.length) % cars.length;
          this.renderTitle();
        } else if (act === 'drive') this.drive();
        else if (b.dataset.color) {
          g.applyCustomization({ primaryColor: b.dataset.color });
          this.renderTitle();
        } else if (b.dataset.glow !== undefined) {
          g.applyCustomization({ underglow: b.dataset.glow || null });
          this.renderTitle();
        }
      };
    });
  }

  private renderPause(): void {
    const g = this.game;
    const st = g.getSettings();
    const q = (l: QualityLevel) => `<button class="seg ${st.quality === l ? 'on' : ''}" data-q="${l}">${l}</button>`;
    this.pause.innerHTML = `
      <div class="pause-card">
        <h2>PAUSED</h2>
        <div class="pause-actions">
          <button class="btn-primary" data-act="resume">Resume</button>
          <button class="btn-ghost" data-act="restart">Restart</button>
          <button class="btn-ghost" data-act="menu">Main menu</button>
        </div>
        <div class="settings">
          <label>Graphics <span class="segs">${q('low')}${q('medium')}${q('high')}</span></label>
          <label>Adaptive resolution <input type="checkbox" data-s="adaptiveResolution" ${st.adaptiveResolution ? 'checked' : ''}></label>
          <label>Camera shake <input type="range" min="0" max="1" step="0.05" value="${st.cameraShake}" data-s="cameraShake"></label>
          <label>Volume <input type="range" min="0" max="1" step="0.05" value="${st.masterVolume}" data-s="masterVolume"></label>
          <label>Units <span class="segs"><button class="seg ${st.units === 'kmh' ? 'on' : ''}" data-u="kmh">km/h</button><button class="seg ${st.units === 'mph' ? 'on' : ''}" data-u="mph">mph</button></span></label>
        </div>
        <h3>Controls <small>click a key to remap</small></h3>
        <div class="bindings">
          ${ACTIONS.map((a) => `<div class="bind"><span>${ACTION_LABELS[a]}</span><button class="key" data-bind="${a}">${g.input.bindings[a].map(keyName).join(' / ')}</button></div>`).join('')}
        </div>
        <button class="btn-ghost small" data-act="resetkeys">Reset controls</button>
      </div>`;
    const root = this.pause;
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'resume') g.resume();
        else if (a === 'restart') g.restart();
        else if (a === 'menu') g.toMenu();
        else if (a === 'resetkeys') {
          g.input.resetBindings();
          g.saveBindings();
          this.renderPause();
        }
      };
    });
    root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => {
      b.onclick = () => {
        g.updateSettings({ quality: b.dataset.q as QualityLevel });
        this.renderPause();
      };
    });
    root.querySelectorAll<HTMLButtonElement>('[data-u]').forEach((b) => {
      b.onclick = () => {
        g.updateSettings({ units: b.dataset.u as 'kmh' | 'mph' });
        this.renderPause();
      };
    });
    root.querySelectorAll<HTMLInputElement>('input[data-s]').forEach((inp) => {
      inp.oninput = () => {
        const k = inp.dataset.s!;
        g.updateSettings({ [k]: inp.type === 'checkbox' ? inp.checked : parseFloat(inp.value) });
      };
    });
    root.querySelectorAll<HTMLButtonElement>('[data-bind]').forEach((b) => {
      b.onclick = () => {
        b.textContent = 'press a key…';
        b.classList.add('listening');
        g.input.captureNextKey((code) => {
          if (code !== 'Escape') {
            g.input.rebind(b.dataset.bind as Action, code);
            g.saveBindings();
          }
          this.renderPause();
        });
      };
    });
  }
}
