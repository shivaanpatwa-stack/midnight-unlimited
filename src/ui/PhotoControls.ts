import type { PhotoSettings } from '../game/EngineAPI';
import { button, icon, iconButton, range, select } from './Presentation';

export const PHOTO_PRESETS = {
  clean: { angle: 138, elevation: 15, distance: 7, fov: 42, exposure: 0, contrast: 0, warmth: 0, vignette: 0, focus: 0, aspect: 'sensor' },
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
        ${range('Orbit', 'angle', photo.angle, -180, 180, 1, 'photo', '°')}${range('Elevation', 'elevation', photo.elevation, 3, 65, 1, 'photo', '°')}
        ${range('Distance', 'distance', photo.distance, 3.6, 22, 0.1, 'photo', ' m')}${range('Field of view', 'fov', photo.fov, 25, 75, 1, 'photo', '°')}
        ${range('Exposure', 'exposure', photo.exposure, -1.35, 1.35, 0.01, 'photo', ' EV')}${range('Contrast', 'contrast', photo.contrast, -0.24, 0.38, 0.01, 'photo', '%', 100)}
        ${range('Warmth', 'warmth', photo.warmth, -1, 1, 0.01, 'photo', '%', 100)}${range('Vignette', 'vignette', photo.vignette, 0, 1, 0.01, 'photo', '%', 100)}
        ${range('Edge defocus', 'focus', photo.focus, 0, 1, 0.01, 'photo', '%', 100)}
      </div>
      <div class="photo-actions">${button('Save PNG ' + icon('camera'), 'capture', true)}${button('Back', 'close-photo')}</div>
    </section>
    <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <button class="button photo-restore" data-act="hide-photo" hidden>Show photo controls</button>`;
}
