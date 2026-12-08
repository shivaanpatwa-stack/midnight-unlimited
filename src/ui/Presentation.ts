import type { RunMode } from '../game/Run';
import type { HandlingStats } from '../vehicles/VehicleDefs';
import type { WheelDesign } from '../vehicles/Customization';

export const cap = (value: string) => value.replace(/(^|-)(\w)/g, (_, separator: string, first: string) => (separator ? ' ' : '') + first.toUpperCase());
export const num = (n: number) => Math.round(n).toLocaleString();
export const cr = (n: number) => `${num(n)} CR`;
export const km = (m: number) => `${(m / 1000).toFixed(2)} km`;
export const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

const icons = {
  drive: 'M4 12h15m-6-6 6 6-6 6', back: 'M20 12H5m6-6-6 6 6 6', chevron: 'm9 5 7 7-7 7',
  play: 'm8 5 12 7-12 7Z', pause: 'M9 5v14m6-14v14',
  prevTrack: 'M6 5v14m12-14L8 12l10 7Z', nextTrack: 'M18 5v14M6 5l10 7-10 7Z',
  shuffle: 'M4 6h3c4 0 6 12 10 12h3m-3-3 3 3-3 3M4 18h3c2 0 3-3 5-6s3-6 5-6h3m-3-3 3 3-3 3',
  repeat: 'M6 7h13m-3-3 3 3-3 3M18 17H5m3 3-3-3 3-3M5 17v-6m14-4v6',
  music: 'M8 18V6l12-3v12M8 18a3 2 0 1 1-6 0 3 2 0 0 1 6 0Zm12-3a3 2 0 1 1-6 0 3 2 0 0 1 6 0Z',
  left: 'm15 5-7 7 7 7', minus: 'M5 12h14', plus: 'M5 12h14m-7-7v14',
  rotate: 'M20 11a8 8 0 1 0-2 6m2-12v6h-6', check: 'm5 12 4 4 10-10',
  clock: 'M12 8v5l3 2m5-3a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  flag: 'M5 21V4m0 0c5-5 9 4 15 0v11c-6 4-10-5-15 0',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3Zm12 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  wheel: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 10l7 2m11-2-7 2m-2 2v7m2-9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3m2 0H5v10h14Z',
  grid: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
  trophy: 'M8 3h8v8a4 4 0 0 1-8 0Zm0 3H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 3v5m-4 1h8',
} as const;

export function icon(name: keyof typeof icons): string {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

export function button(label: string, action: string, primary = false, disabled = false): string {
  return `<button type="button" class="button${primary ? ' primary' : ''}" data-act="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
}

export function iconButton(label: string, action: string, glyph: keyof typeof icons): string {
  return `<button type="button" class="icon-button" data-act="${action}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
}

export function select(name: string, key: string, current: string, entries: (string | [string, string])[], data = 'part'): string {
  return `<label class="form-row"><span>${name}</span><select data-${data}="${key}">${entries.map((entry) => {
    const [value, label] = typeof entry === 'string' ? [entry, cap(entry)] : entry;
    return `<option value="${value}" ${current === value ? 'selected' : ''}>${label}</option>`;
  }).join('')}</select></label>`;
}

export function range(name: string, key: string, value: number, min: number, max: number, step: number, data: string, unit = '', scale = 1): string {
  return `<label class="form-row range-row"><span>${name}</span><output>${Math.round(value * scale * 100) / 100}${unit}</output><input type="range" aria-label="${name}" data-${data}="${key}" data-unit="${unit}" data-scale="${scale}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
}

export function color(name: string, key: string, value: string): string {
  return `<label class="form-row color-row"><span>${name}</span><span class="color-code">${value.toUpperCase()}</span><input type="color" aria-label="${name}" data-part="${key}" value="${value}"></label>`;
}

export function toggle(name: string, key: string, checked: boolean, data: string): string {
  return `<label class="form-row"><span>${name}</span><input type="checkbox" data-${data}="${key}" ${checked ? 'checked' : ''}></label>`;
}

export const paints = [
  ['Cobalt', '#1f4fd8'], ['Crimson', '#b52e33'], ['Arctic', '#d4dadf'], ['Copper', '#d16a36'],
  ['Graphite', '#2b343a'], ['Tourmaline', '#728d79'], ['Amethyst', '#8d78ad'], ['Champagne', '#d9b465'],
  ['Signal Orange', '#ed6e2b'], ['Glacier', '#92cbd5'], ['Midnight Wine', '#471d39'], ['Juniper', '#244839'],
];

export const wheelNames: Record<WheelDesign, string> = { spoke5: 'Five-spoke', mesh: 'Mesh', dish: 'Deep dish', turbine: 'Turbine', split6: 'Split six', aero: 'Aero cover', forged8: 'Forged eight', 'rally-disc': 'Rally disc' };
const rims: Record<WheelDesign, [number, string]> = {
  spoke5: [5, 'M25 23 19 9l4-2 5 13-1 4Z'], mesh: [10, 'M24 23 18 8l2-1 6 12 2-12 2 1-3 16Z'],
  dish: [5, 'M23 23 18 13l4-2h5l2 12Z'], turbine: [12, 'M24 24C25 18 22 12 19 9l3-2c5 6 6 10 5 18Z'],
  split6: [6, 'm24 24-8-15 2-1 7 11 1-12h3l-1 17Z'],
  aero: [5, 'M23 12.5 26 9l3 3.5-3 1.5Z'],
  forged8: [8, 'M25 23 20 10l4-2 4 14-1 4Z'],
  'rally-disc': [12, 'M23 12 22 9l3-1 2 4Z'],
};

export function wheelVisual(design: WheelDesign): string {
  const [count, spoke] = rims[design];
  const face = (design === 'aero' || design === 'rally-disc') ? '<circle cx="26" cy="26" r="17.5" class="rim-spoke"/>' : '';
  return `<svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" class="tire"/><circle cx="26" cy="26" r="19" class="rim-barrel"/>${face}${Array.from({ length: count }, (_, i) => `<path d="${spoke}" class="rim-spoke" transform="rotate(${i * 360 / count} 26 26)"/>`).join('')}<circle cx="26" cy="26" r="5" class="rim-hub"/></svg>`;
}

export const modeVisuals: Record<RunMode, { route: string; position: string }> = {
  endless: { route: 'Mixed route', position: 'center 56%' }, drift: { route: 'Mountain pass', position: 'center 56%' },
  time: { route: 'Neon city', position: 'center 52%' }, sprint: { route: 'Elevated expressway', position: 'center 63%' },
  stunt: { route: 'Industrial district', position: 'center 48%' }, zen: { route: 'Coastal road', position: 'center 55%' },
  custom: { route: 'Your route', position: 'center 56%' },
  circuit: { route: 'Closed circuits', position: 'center 56%' }, elimination: { route: 'Neon District', position: 'center 54%' },
  drag: { route: 'Bayside drag strip', position: 'center 58%' }, checkpoint: { route: 'Wangan Highway', position: 'center 56%' },
  precision: { route: 'Coastline Route', position: 'center 55%' }, gymkhana: { route: 'Bayside arena', position: 'center 50%' },
  survival: { route: 'Neon arena', position: 'center 52%' }, arcade: { route: 'Random road', position: 'center 56%' },
  rival: { route: "Each rival's home road", position: 'center 56%' }, championship: { route: 'Four venues', position: 'center 58%' },
};

/** Mode preview images (in-game captures, see src/assets/README.md). */
export function modeImage(mode: RunMode): string {
  return `${import.meta.env.BASE_URL}previews/${mode}.webp`;
}

export function specifications(stats: HandlingStats): [string, string][] {
  return [['Top speed', `${num(stats.topSpeed * 3.6)} km/h`], ['Weight', `${num(stats.mass)} kg`], ['Transmission', `${stats.gears} speed`]];
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
