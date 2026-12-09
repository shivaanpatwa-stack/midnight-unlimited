# MIDNIGHT // UNLIMITED v1.3 — LIMIT BREAK

Visual branch `v1.3-visuals` in `~/Downloads/midnight-visuals`. Start the development build with `npm run dev -- --host 127.0.0.1 --port 5189 --strictPort`. The source changes are local and uncommitted.

## Reference analysis

| Reference | What was visible | Principle used in Limit Break |
| --- | --- | --- |
| [Shopify Horizon Drive](https://www.shopify.com/ca/editions/summer2025/drive) | Start leads directly into a large countdown and low chase view. Luminous edges outline the road against a vivid skyline. The timer, exit and speed instruments stay near the edges of the frame. | Keep the road legible in the center. Use trackside light as a guide and place event instruments outside the sightline. |
| [Road Thruster](https://versezero.com/play?game=road_thruster) | The public launch artwork shows a high-contrast rear silhouette, bright thrust and reflections aligned with the road. Starting play requires accepting VerseZero’s terms. Camera and movement observations are limited to the launch artwork. | Align short boost highlights and reflections with the direction of travel. Use the center of the road to retain visibility. |
| [Faraday Future FF 91 VR](https://vr.ff.com/us/) | The launch view places a top-down car next to one short prompt on a patterned charcoal surface. The page exposes camera drag, scroll zoom and orbit controls. The isolated browser stayed at the launch scene after activation, so in-ride and VR camera behavior remain unverified. | Put the vehicle first and keep the available camera controls discoverable. |
| [Renault Espace WebGL Visualizer](https://renaultespace.littleworkshop.fr/) | A backlit silhouette gives way to a bright, front-lit studio. The floor grain, close contact shadow and broad highlights show the car’s shape and paint. | Use a short light reveal, a textured contact surface and broad reflections. |
| [+360° Three.js Car Visualizer](https://carvisualizer.plus360degrees.com/threejs/) | The loaded scene keeps the car at the center of a parking bay. Drag changes the angle. Model, body and wheel controls sit low while corridor lighting and floor joints make depth readable. | Keep inspection tools at the perimeter. Give presets distinct targets and retain drag, zoom and keyboard controls. |

The graphite-and-crimson interface uses an Apple Dark-inspired scale for display typography and the existing system font stack. The car, track details, light rigs, typography animation and textures are original in-game artwork. The reference screenshots are QA material stored outside the repository.

## Presentation

- **Intro and home.** A 2.25-second title animation accompanies a low camera swing, a controlled lighting reveal and showroom ambience once browser audio has been activated. Skip and Escape expose the Drive screen immediately. Settings includes a startup toggle and replay. System and game Reduced Motion skip the cinematic. Drive Now still goes directly into Endless Drive from the home screen. The equipped car also supports drag, keyboard orbit, zoom and reset there.
- **Garage.** Smooth drag, wheel scrolling and arrow-key orbit complement front and rear three-quarter, side profile, paint, wheel, lighting and aero shots. Projected component hotspots open short inspection notes. Front and rear modifications can bring their relevant parts into view. The dark luxury studio has controlled crimson rim light and a textured floor, the white studio has large overhead lights and diffuse fill, the neon garage uses paired colored fixtures, the sunset stage has warm low light and a ridge line, and the motorsport paddock surrounds the car with gantries and marker stripes. Paint, aero, wheels, tint and other draft controls continue to use the existing appearance preview and Equip Look flow.
- **Cars and catalogue.** All 24 cars use a retuned set of gloss, metallic, matte and pearl paint. Broad highlights, gentler panel seams, carbon clearcoat, tinted glass, rubber tread, brushed brakes and exhaust, and quieter headlamp halos support the existing class silhouettes. The Dealership adds direct model selection and collection progress to the existing filters, comparison, prices, ownership and unlock requirements. The new stage keeps one vehicle on display and reuses the existing bounded car cache.
- **Gameplay and events.** Chase framing, shake, speed-responsive field of view and nitro motion are gentler. Edge streaks stay out of the center and skip rendering below their visibility threshold. Reduced Motion and Speed Effects lower intense effects. The HUD groups speed, gear, RPM and nitro. Event mode data drives the target, timer, position, laps, drift and standings. Countdowns name the event and results emphasize the finish, personal records, promotions and earnings. The Minimal and Off modes remain available.
- **Photo Mode.** Orbit, elevation, distance and field of view are joined by exposure, contrast, warmth, vignette and edge defocus. Clean, Film, Night and Detail presets set the camera and finish together. Full-frame, 2.39:1 and square exports use the same color pass and centered crop shown on screen. Hide Controls leaves a clean view with the crop matte. Open Photo Mode through Pause, then Save PNG.
- **Performance.** Each showroom architecture is batched by material, created on first use and held in a five-set cache. A shared environment reflection is baked at startup and moves slowly with the stage. Brushed metal and tread textures are shared. Existing pooled chunks and scenery instances carry the new route art. The photo finishing pass runs only in Photo Mode and smoke sprites are created only when the integrity adapter asks for smoke.

## Route presentation

| Route | Treatment |
| --- | --- |
| Wangan Highway | Warm marker posts, amber barrier highlights and distant service masts against a blue-black sky. |
| Hoshimine Alpine Pass | Slate-blue air, exposed rock, and roadside survey posts distinguish the higher, darker pass. |
| Kogane Neon District | Rose horizon, warmer rails, storefronts and window detail. |
| Bayside Industrial | Rust-colored haze with existing crane and container silhouettes. |
| Shuto Expressway | Cool blue haze and rails, deck-side structures and tall beacons beyond the barriers. |
| Moonwake Coast | Teal marine haze and pale shoulder highlights complement the lighthouse, palms and water. |
| Cedar Forest | Dark green haze, a more legible ground layer and dense evergreen silhouettes. |
| Copper Basin | Warm dusty horizon, amber rails, erosion-colored formations and desert plants. |
| Whiteglass Range | Icy blue haze, white-blue highlights, brighter snowbanks and recurring snowbound peaks and chalets. |
| New Meridian | Violet horizon with ice-blue rails, holographic signage and tall tower forms. |
| Undercity Link | Cool exterior haze and rails lead into the existing tiled passages with alternating fixture palettes. |
| Vesper Raceway | Crimson rails, slate horizon and the existing grandstands, pit structures and curbing. |

Route colors blend using the existing zone blend. The surface treatment changes shoulder and wet wheel-path roughness. All new roadside props use the existing seeded scenery placement beyond the Jersey barriers. Road centerlines, lane widths, barrier positions, checkpoints and circuits come from the original layout code.

## Integrity integration

`src/game/IntegrityPresentation.ts` defines the contract.

| Field | Meaning |
| --- | --- |
| `integrity` | Vehicle condition from 0 to 100. |
| `severity` | `nominal`, `light`, `heavy`, or `critical`. |
| `recovering`, `recoveryProgress` | State supplied by gameplay and progress as a fraction from 0 to 1. |
| `lastImpact` | `null` or an object containing a stable numeric `id`, impact `zone` and normalized `intensity`. Zone is front-left, front-right, rear-left or rear-right. Use a new ID once per impact, so the HUD animates once. |
| `smokeIntensity`, `disabled` | A fraction from 0 to 1 and the current disabled flag. |

1. Map the gameplay integrity state to a read-only snapshot and expose it via `MidnightEngine.getVehicleIntegrity?()`. Return `undefined` with no active snapshot. The HUD shows condition, amber and red severity, recovery progress and a disabled warning. Minimal shows critical condition or ongoing recovery.
2. Wire `VehicleVisual.setIntegrityAppearance(snapshot, visualTime, reducedMotion)` in the vehicle render path. Pass the snapshot once per rendered frame after the vehicle pose is available and before setting the current brake/headlamp level. Pass `undefined` when reusing the visual in a new run or the showroom. The implementation adds local scratches, dent shading, dimmed lenses and optional smoke. The impact intensity is available to future presentation consumers.
3. When the gameplay branch emits its final disabled result, expose the already-calculated display values through `MidnightEngine.getVehicleDisabledResult?()`. Fields are optional `distanceM` and `score`, plus `credits`, `xp` and a list of display-ready record strings. The screen appears on the standard results transition and delegates Restart and Return to Menu to the existing commands. Clear the adapter value when starting a new run.

The adapter is exercised with an injected in-browser fixture. Vehicle damage, recovery, penalties, rewards, transitions and save ownership belong to the gameplay branch.

## Files changed

| Area | Files |
| --- | --- |
| Studio, camera and car art | `src/game/GarageStage.ts`, `src/game/StudioLighting.ts`, `src/ui/StudioControls.ts`, `src/camera/CameraRig.ts`, `src/vehicles/SurfaceFinishes.ts`, `src/vehicles/VehicleBuilder.ts` |
| Menu, garage, catalogue and results | `src/ui/CinematicIntro.ts`, `src/ui/Menus.ts`, `src/ui/MenuScreens.ts`, `src/ui/LimitBreak.css`, `src/style.css` |
| HUD, motion, and integrity presentation | `src/ui/Hud.ts`, `src/ui/Hud.css`, `src/ui/IntegrityHud.ts`, `src/effects/Effects.ts`, `src/effects/IntegrityAppearance.ts`, `src/game/IntegrityPresentation.ts` |
| Route art and rendering | `src/world/RouteArt.ts`, `src/world/Scenery.ts`, `src/world/Chunk.ts`, `src/world/Materials.ts`, `src/world/Sky.ts` |
| Photo rendering and controls | `src/core/PhotoFinish.ts`, `src/core/Renderer.ts`, `src/ui/PhotoControls.ts` |
| Shared runtime entry points | `src/game/Game.ts`, `src/game/EngineAPI.ts`, `src/main.ts`, `src/persistence/Storage.ts` |

### Shared-file integration details

- `Game.ts` holds showroom light, camera and intro hooks, a photo settings object and capture path, and presentation calls in `renderFrame` for palette blending, camera motion, bloom and effects. `syncSoundScene` selects showroom ambience during the intro.
- `EngineAPI.ts` adds studio, hotspot and photo getters plus optional integrity and disabled-result readers.
- `VehicleBuilder.ts` adds the cosmetic wear uniform and smoke hook. It reads the existing body definitions and customization data. `Effects.ts` receives a reduced-effects flag from the render call and stays in the visual layer.
- `Storage.ts` owns the per-slot intro sidecar at `<save slot key>:intro-v1`. Career serialization and its schema version stay at v6. `main.ts` wires the preference to the intro controller.
- `Chunk.ts`, `Sky.ts` and `Materials.ts` consume art and presentation data. `Road.ts`, vehicle definitions, physics, traffic AI and run logic retain the branch baseline.

## Verification

QA used a fresh Chrome profile for each suite and the dedicated `?save=limit-break-qa` and `?save=limit-break-production` slots. The browser verified that testing did not create the default career save.

- Captured each of the 24 dealership models and visually inspected the contact sheet for body, paint, wheels, lighting and framing. Exercised model jumping, comparison, appearance preview and Undo. The main controls and all five lighting presets and seven camera presets were exercised in the Garage.
- Captured and inspected all 12 environments. Checked Clear, Overcast, Light rain, Heavy rain, Fog and Snow across the Sunrise, Daytime, Sunset, Twilight and Midnight profiles. Verified entry into all 17 modes and sampled active driving, Pause, Photo Mode and Results.
- Captured the main menu, Events, Career, Garage, Dealership, Settings, Pause, Photo Mode and Results. Exercised intro Skip and startup preference persistence, keyboard orbit and zoom, physical keyboard driving, the integrity mock, and its disabled-results actions. Verified the Garage layout at 375 px.
- Opened the production build at `http://[::1]:5189/midnight-unlimited/` using Vite preview with `--base /midnight-unlimited/`. The browser loaded the prefixed JS and event images and entered a drive. The dev server stays at `http://127.0.0.1:5189/`.

### Performance

Apple M6, Chrome headless with hardware WebGL on Apple Metal, 1280×720, device pixel ratio 1. Each preset ran Kogane Neon District in Heavy Rain at Midnight, seed 781, normal traffic setting, with the app’s test driver. Each run sampled 12 seconds after 4.5 seconds of warmup. The table reports requestAnimationFrame pacing, WebGL GPU timer measurements and CPU render submission.

| Preset | Average FPS, before → after | Frame time p95, ms | GPU median, ms | GPU p95, ms | CPU median, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 60.00 → 59.92 | 16.70 → 16.70 | 1.00 → 1.12 | 1.32 → 1.46 | 2.30 → 2.60 |
| Medium | 59.92 → 59.92 | 16.80 → 16.80 | 2.91 → 3.03 | 4.19 → 4.12 | 2.10 → 2.90 |
| High | 60.00 → 60.00 | 16.70 → 16.80 | 4.52 → 4.52 | 6.49 → 5.81 | 2.00 → 2.80 |

Medium submitted 219 draw calls at both sampled endpoints in each run. CPU render submission time increased while the game sustained the 60 Hz target. These are separate browser passes with naturally varying traffic and chunk positions, so endpoint counts are snapshots. The browser suite reported zero uncaught errors or shader compile errors on the final main pass.

### Screenshots and logs

All QA files are under `~/Downloads/Midnight Limit Break QA/`.

- `before/` contains 54 baseline PNGs and the baseline timing JSON.
- `after/` contains 72 PNGs including 24 vehicle frames, 12 route frames, the studio and camera presets, the gameplay screens and a Photo Mode export. `report.json` contains the final timing samples and browser assertions.
- `contact/` contains `comparison.jpg`, `vehicles.jpg`, `routes.jpg` and `studio.jpg`.
- `production/` contains the prefixed-build browser check. `detail/` contains keyboard, hotspot and Photo Mode checks. `references-detail/` contains the public reference captures.

`npm run build` and `git diff --check` passed. The browser QA harness lives in the ignored local directory `.qa.local/` and writes its captures to Downloads.

## Known limitations

- Cars retain their procedural meshes. The stage supports exterior inspection and existing visible cabin detail. Door and hood interactions would require compatible articulated geometry.
- Photo edge defocus is a screen-space approximation. The color grade and crop are applied to the exported PNG. Under heavy graphics load, the PNG uses the active render resolution.
- The drive setting still uses the dark studio for home and catalogue. The five lighting sets are a Garage control.
- The integrity and disabled-result presentations currently use the optional adapter. Full integration requires a gameplay branch that supplies it.
- This pass benchmarks a single Apple Silicon machine and viewport. The separate 375 px check covers menu layout.
