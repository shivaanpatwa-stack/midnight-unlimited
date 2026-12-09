import type { ShowroomView } from '../game/EngineAPI';
import { STUDIO_LIGHTING_NAMES, type StudioLightingId } from '../game/StudioLighting';
import { select } from './Presentation';

export const INSPECTIONS = {
  front: ['Front three-quarter', 'Follow the hood, front intake and wheel arch in one view.', 'threeQuarter'],
  rear: ['Rear three-quarter', 'Inspect the rear lamps, exhaust outlets and upper body profile.', 'rear'],
  side: ['Side profile', 'Compare the stance, wheelbase and roofline.', 'side'],
  paint: ['Paint', 'See how the finish changes from the hood highlight to the darker side panels.', 'paint'],
  wheels: ['Wheel close-up', 'Inspect the wheel face, tire sidewall and the brakes behind the spokes.', 'wheels'],
  lights: ['Lighting', 'See the daytime signature and headlight color with the lamps illuminated.', 'lights'],
  body: ['Aero', 'Inspect the rear bodywork, diffuser and any fitted spoiler.', 'body'],
} as const satisfies Record<string, readonly [string, string, ShowroomView]>;

export type InspectionId = keyof typeof INSPECTIONS;

export function studioControls(preset: StudioLightingId, inspection: InspectionId | null): string {
  return `<aside class="studio-controls" aria-label="Studio controls">
    ${select('Studio lighting', 'lighting', preset, Object.entries(STUDIO_LIGHTING_NAMES), 'studio-preset')}
    <div class="studio-views" role="group" aria-label="Camera presets">${Object.entries(INSPECTIONS).map(([id, [label]]) =>
      `<button type="button" data-act="inspect:${id}" aria-pressed="${inspection === id}">${label}</button>`).join('')}</div>
  </aside>`;
}

export function studioHotspot(inspection: InspectionId): string {
  const [label, description] = INSPECTIONS[inspection];
  return `<div class="studio-hotspot" hidden>
    <button type="button" data-act="hotspot" title="${label} details" aria-label="${label} details" aria-controls="studio-inspection" aria-expanded="false">+</button>
    <div id="studio-inspection" hidden><strong>${label}</strong><p>${description}</p></div>
  </div>`;
}
