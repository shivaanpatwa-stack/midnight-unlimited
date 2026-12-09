import type { PhotoSettings } from '../game/EngineAPI';
import { DEFAULT_PHOTO, PHOTO_RANGES } from '../core/PhotoFinish';
import { button, icon, iconButton, range, select } from './Presentation';

export const PHOTO_PRESETS = {
  clean: DEFAULT_PHOTO,
  film: { angle: -46, elevation: 10, distance: 7.5, fov: 39, exposure: 0.48, contrast: 0.06, warmth: 0.31, vignette: 0.38, focus: 0.34, aspect: 'wide' },
  night: { angle: 143, elevation: 11, distance: 7.4, fov: 40, exposure: 0.4, contrast: 0.1, warmth: -0.37, vignette: 0.28, focus: 0.27, aspect: 'wide' },
  detail: { angle: -58, elevation: 22, distance: 5, fov: 34, exposure: 0.22, contrast: 0.06, warmth: 0.08, vignette: 0.17, focus: 0.43, aspect: 'square' },
} as const satisfies Record<string, PhotoSettings>;

export function photoControls(photo: Readonly<PhotoSettings>): string {
  return `
    <div class="photo-matte" data-aspect="${photo.aspect}" aria-hidden="true"></div>
    <section class="photo-panel" aria-label="Photo Mode">
      <div class="photo-heading"><h1>Photo Mode</h1>${iconButton('Hide photo controls', 'hide-photo', 'minus')}</div>
      <div class="photo-presets" role="group" aria-label="Photography presets">${Object.entries({ clean: 'Clean', film: 'Film', night: 'Night', detail: 'Detail' }).map(([id, label]) =>
        `<button type="button" data-act="photo-preset:${id}">${label}</button>`).join('')}</div>
      <div class="photo-sliders">
        ${select('Aspect ratio', 'ratio', photo.aspect, [['sensor', 'Full frame'], ['wide', '2.39:1 Cinema'], ['square', '1:1 Square']], 'photo-aspect')}
        ${range('Orbit', 'angle', photo.angle, ...PHOTO_RANGES.angle, 1, 'photo', '°')}${range('Elevation', 'elevation', photo.elevation, ...PHOTO_RANGES.elevation, 1, 'photo', '°')}
        ${range('Distance', 'distance', photo.distance, ...PHOTO_RANGES.distance, 0.1, 'photo', ' m')}${range('Field of view', 'fov', photo.fov, ...PHOTO_RANGES.fov, 1, 'photo', '°')}
        ${range('Exposure', 'exposure', photo.exposure, ...PHOTO_RANGES.exposure, 0.01, 'photo', ' EV')}${range('Contrast', 'contrast', photo.contrast, ...PHOTO_RANGES.contrast, 0.01, 'photo', '%', 100)}
        ${range('Warmth', 'warmth', photo.warmth, ...PHOTO_RANGES.warmth, 0.01, 'photo', '%', 100)}${range('Vignette', 'vignette', photo.vignette, ...PHOTO_RANGES.vignette, 0.01, 'photo', '%', 100)}
        ${range('Edge defocus', 'focus', photo.focus, ...PHOTO_RANGES.focus, 0.01, 'photo', '%', 100)}
      </div>
      <div class="photo-actions">${button('Save PNG ' + icon('camera'), 'capture', true)}${button('Back', 'close-photo')}</div>
    </section>
    <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <button class="button photo-restore" data-act="hide-photo" hidden>Show photo controls</button>`;
}
