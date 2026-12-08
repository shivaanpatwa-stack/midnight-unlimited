# MIDNIGHT // UNLIMITED — Handoff (v1.2 expansion, paused after Phase 3)

Phase 1 delivers the engine: an endless, procedurally generated night driving
world with arcade vehicle physics, traffic, scoring, cameras, effects, audio
foundations and persistence. The game layer adds seven driving modes, progression,
a showroom and customization studio, and the graphite/crimson interface.

- Run: `npm install` then `npm run dev` (http://localhost:5173)
- Type check + production build: `npm run build` → static site in `dist/`
- Deploy: push to `main`; `.github/workflows/deploy.yml` publishes `dist/` to GitHub Pages
  at `https://<user>.github.io/midnight-unlimited/` (repo Settings → Pages → Source: *GitHub Actions*).

**Current state (2026-12-08):** v1.1 is committed. The v1.2 "Beyond Midnight" expansion is on branch `v1.2-expansion` as **uncommitted local changes**: Phases 1–3 are done and browser-tested, Phases 4–7 are not started. `npm run build` passes. **Start with §12**, then the "Status at pause" and "Handover to Codex" sections at the end of `DEVELOPMENT_PROGRESS.md`. Owner approval is required for any commit, push, merge, or deployment.

Stack: Three.js 0.187, TypeScript, Vite 8, Rapier 3D (compat/WASM), Web Audio, LocalStorage.
No backend, no paid APIs, no external asset URLs. The seven mode previews are bundled WebP captures from the game.

---

## 1. Architecture

```
main.ts ── boots Rapier WASM → new Game() → Hud + Menus → game.toMenu()
             │
             ▼
Game (src/game/Game.ts)  implements MidnightEngine (src/game/EngineAPI.ts)
 ├─ EventBus            typed gameplay events (UI/audio/progression subscribe here)
 ├─ InputManager        action-based keyboard + gamepad, remappable
 ├─ Renderer            WebGLRenderer, bloom (UnrealBloom), adaptive resolution, env map
 ├─ CameraRig           chase / cinematic / hood / bumper + look-behind
 ├─ Road                deterministic endless centreline (seeded), ramps, chunk metadata
 │   └─ ZoneSequence    biome sequence + blended parameters (smooth transitions)
 ├─ ChunkManager        pooled 200 m chunks (Chunk.ts), built ahead, recycled behind
 ├─ Sky                 sky dome, stars, moon, skyline/mountain bands, water plane
 ├─ VehiclePhysics      arcade car model (fixed step, absolute coordinates)
 ├─ PhysicsWorld        Rapier collision queries (player vs traffic OBBs)
 ├─ TrafficManager      lane-based RoadAgents (reusable for AI opponents)
 ├─ VehicleVisual       procedural car meshes + customization application
 ├─ Effects             particles, skid marks, rain, speed lines, nitro, wet streaks
 ├─ Scoring             drift chains, near misses, jumps, distance milestones
 ├─ AudioEngine         synthesized engine/tyres/wind/nitro/impacts
 └─ Storage             versioned LocalStorage save
```

### Loop
`Game.frame()` per animation frame:
1. `input.poll()` → discrete actions (pause, camera, reset, jump, look back).
2. Fixed **120 Hz** simulation steps (`fixedStep`): player physics → traffic → Rapier
   collision query → scoring → auto-recovery → road pruning. Max 12 steps/frame.
3. Interpolated render (`renderFrame`): floating-origin rebase, chunk streaming,
   weather, car transform, atmosphere/fog/lights, camera, effects, audio, draw.
4. `onFrame` listeners (HUD), adaptive resolution, `input.endFrame()`.

### Coordinate spaces (important)
- **Absolute** (float64 JS numbers): road samples, `VehiclePhysics.pos`, traffic agents
  (`s`,`d` road-relative), particles.
- **Render** = absolute − `game.origin`. The origin is rebased when the player is > 800 m
  away (`Game.rebase`). Chunks, skid marks and the camera are shifted; everything else is
  re-derived from absolute positions every frame. Rapier colliders live in render space.
- Road frame convention: heading `h` → forward `(sin h, 0, cos h)`, right `(-cos h, 0, sin h)`.
  Lateral offset `d > 0` is right of travel. Lanes: `LANES = [-5.4, -1.8, 1.8, 5.4]`.

### States
`boot → menu ⇄ playing ⇄ paused`. Ending a run opens `results`. Photo Mode is reached from `paused` and returns there. The showroom renders in the three menus that display a car. Esc pauses or resumes driving and closes Photo Mode. Window blur or hiding the tab pauses a run.

---

## 2. Controls

Default keyboard layout (bindings version 2, `DEFAULT_BINDINGS` in `src/input/InputManager.ts`):

| Key | Action |
|---|---|
| ↑ Up Arrow | Accelerate |
| ↓ Down Arrow | Brake / reverse |
| ← / → Arrows | Steer |
| Shift (either) | Handbrake / drift |
| E | Nitro |
| Space | Jump |
| C | Change camera |
| V | Look behind |
| R | Reset vehicle |
| Esc | Pause |

Gamepad (standard mapping): RT/LT throttle/brake, left stick steer, A handbrake, B nitro,
Y jump, X camera, bumpers look back, Back reset, Start pause.

- **Remapping**: pause menu → Controls (or `engine.input.rebind(action, code)` +
  `game.saveBindings()`; `captureNextKey(cb)` for "press a key" UIs). A key can only belong
  to one action; rebinding steals it from the previous action.
- **Saved bindings migration**: saves record `bindingsVersion`. On load, `migrateBindings()`
  replaces any action whose saved keys still equal the *old* default of that version
  (`LEGACY_DEFAULTS`) with the new default, and keeps everything the player customised.
  When changing defaults again: add the current table to `LEGACY_DEFAULTS` and bump
  `BINDINGS_VERSION`.
- **Browser defaults**: arrows, Space, Tab, PageUp/Down, Home/End never scroll the page;
  while `playing`, every bound key has its browser default suppressed (Cmd/Ctrl shortcuts
  are left alone). In menus, Space/Tab still operate focused buttons. Starting a session
  blurs focused buttons so Space can't click them.
- **Simultaneous input**: keys are tracked as a held set, so any combination (e.g.
  accelerate + steer + Shift drift + E nitro, then Space to jump) works together.
  Keyboard steering is smoothed into an analogue value.

---

## 3. Implemented features

**Driving** (arrow keys): throttle, brake, reverse, speed-sensitive steering, Shift handbrake drift initiation
(flick; power-over only in the Drift preset — see §10), drift angle holding with counter-steer, lift/throttle balance,
nitro (E; tank, regen from drifting and near misses), Space arcade jump, ramps with real airtime and
in-air yaw control, landing impacts, spring suspension visual, pitch/roll, steering wheels and
spinning wheels (rear wheelspin in drifts / burnouts), cosmetic gearbox + RPM, barrier
collisions with scrape/bounce and sparks, traffic collisions (impulse exchange via Rapier
contacts), manual reset (R) with 2 s ghost, auto-recovery when stuck/wrong way.

**Scoring** (`Scoring.ts`): drift points = angle × speed, multiplier +1 per 2.5 s chain
(max ×10) and +1 per near miss during a drift, 1.4 s grace to chain drifts, banked on end,
lost on crash. Near misses with closeness/speed bonus and 4 s combo window. Jump bonus for
airtime > 0.45 s. Distance tracking with +1000 per km milestone. Top speed. Best stats saved.

**World**: seeded endless road, 4 m samples, 200 m chunks; biomes highway, mountain pass,
neon city, industrial, elevated expressway (pillars), coastal (water), forest; blended
transitions (220 m) of curvature/hills/elevation/terrain/fog; tunnels (runs of 1–3 chunks
with portals and lighting), jump ramps, overhead sign gantries, streetlights with light pools,
buildings with shader-lit windows, neon signs (flicker), trees, industrial tanks, Jersey
barriers with reflectors, distant skyline and mountain silhouettes, stars and moon.
Chunk pooling (no allocations after start), per-chunk detail reduction, road sample pruning.

**Atmosphere**: night sky gradient with horizon light pollution, biome-blended exponential
fog, moonlight with soft shadows following the car, PMREM night env map (paint and wet
asphalt reflections), dynamic rain (on/off every 45–110 s) with wetness ramp
(asphalt roughness/reflection), wet light streaks under the car's lights, tunnel lighting
and a "passing light" that pulses with lamp spacing, controlled bloom (threshold 0.92).

**Vehicles**: eight playable cars across four archetypes, data-driven in `VehicleDefs.ts`, plus four traffic body types (sedan, kei, van, SUV). Optional GLB bodies have a procedural fallback.

**Customization** (`Customization.ts`): primary/secondary colour, finishes (gloss, metallic,
matte, pearl), 5 wheel designs, wheel colour, spoilers (none, ducktail, wing, GT wing),
body kits (stock, street, widebody), underglow colour/off, headlight colour, window tint,
performance upgrades (engine, tires, nitro, weight 0–3) → `computeStats()`. Applied live
to the rendered car and to physics. Persisted per vehicle.

**Traffic**: the civilian traffic budget is Off, Low (15%), Medium (35%, default), High (65%), or Heavy (100%) in Settings → Traffic. The percentage scales the original budget for each route and graphics preset. Civilian spawns are staggered by at least 40 m across lanes. Civilians follow farther back and leave the left lane open for passing. Seeded spawn breaks let traffic clear naturally before an empty stretch. Custom Run follows Settings unless the player chooses an override. Sprint Race uses its own three opponents.

**Cameras**: chase (default), cinematic, hood, bumper (C cycles), look-behind/rear view (V)
in every mode, speed FOV, nitro FOV kick, drift-responsive offset and roll, airborne lift,
shake from speed/impacts/landings scaled by the user setting.

**Effects**: pooled tyre smoke, sparks, nitro flames + exhaust particles, landing dust,
ring-buffer skid marks, rain streaks (world-wrapped, velocity-skewed), speed lines,
collision flash in the HUD.

**Audio** (foundation): synthesized engine (pitch from RPM, character per archetype),
tyre screech, wind, nitro hiss, impact/landing thumps, near-miss whoosh, UI blips.

**UI**: single-click Quick Drive from the main menu, a visual seven-mode selector, live 3D garage and dealership, career overview and achievements, challenges, and settings. HUD instruments sit outside the driving line. The HUD also shows timed objectives, race position, a starting-light countdown, and drift and combo feedback. Backquote or F3 toggles the debug readout.

**Performance**: instanced props, shared materials, pooled chunks/particles/skids/traffic,
frustum culling (bounding spheres per chunk mesh), far-chunk detail reduction, single
shadow-casting light with tight frustum, one spot + one point light, fixed-timestep physics,
adaptive pixel ratio (p75 frame time), Low/Medium/High presets (`Settings.ts`), half-res bloom.

---

## 4. Public interfaces

### `MidnightEngine` (src/game/EngineAPI.ts) — the contract
```ts
engine.startSession({ seed?, vehicleId?, trafficDensity?, rain? })
engine.restart(); engine.pause(); engine.resume(); engine.togglePause(); engine.toMenu()
engine.resetVehicle()
engine.getVehicles(); engine.getVehicleId(); engine.setVehicle(id)
engine.getCustomization(id?); engine.applyCustomization(patch, id?); engine.getStats(id?)
engine.setCameraMode('chase'|'cinematic'|'hood'|'bumper'); engine.setHudVisible(b); engine.setRain(true|false|null)
engine.getSettings(); engine.updateSettings(patch); engine.setQuality('low'|'medium'|'high'); engine.getSave()
engine.getTelemetry()   // speed, gear, rpm, nitro, drift, score, distance, biome, ... (cheap, per frame)
engine.getDebugInfo()   // chunks, traffic, particles, draw calls, origin
engine.events           // EventBus
engine.input            // InputManager (rebind, captureNextKey, resetBindings)
engine.state            // 'boot' | 'menu' | 'playing' | 'paused'
```
Extra helpers on `Game` used by the temporary UI: `onFrame(cb)`, `saveBindings()`,
`audio`, `isHudVisible`, `autopilot` (test hook). In the browser: `window.midnight`.

### Events (src/core/EventBus.ts → `GameEvents`)
`state:change, session:start, session:reset, drift:start, drift:update, drift:end,
nearMiss, jump:start, jump:land, collision, nitro:start, nitro:end, vehicle:reset,
vehicle:change, customization:change, biome:change, score:change, weather:change, milestone`.
Payloads are typed. Subscribe with `engine.events.on(name, fn)` (returns an unsubscribe fn).

### Data
- Add a car: append a `VehicleDef` to `VEHICLES` (stats + `BodyShape`). Optional
  `model: { url: 'models/x.glb', scale, rotationY, yOffset, license }` (body only, no wheels).
- Add a biome: add to `BIOMES` and to the `NEXT` transition table in `Biomes.ts`.
- Customization fields: `CustomizationConfig`; add enum values to the lists and handle them
  in `VehicleVisual.applyCustomization` / `computeStats`.
- Save format: `Storage.ts` (`SaveData`, `VERSION`). Bump the version and migrate when changing.

---

## 5. File structure
```
src/
  main.ts                 boot
  style.css               shared typography, controls and loading styles
  core/   EventBus, Renderer, Settings (presets), rng (seeded RNG/noise/math)
  input/  InputManager
  game/   Game (loop/state/engine), EngineAPI (contract), Scoring
  camera/ CameraRig
  physics/ VehiclePhysics (arcade model), Handling (Grip/Balanced/Drift presets), PhysicsWorld (Rapier)
  vehicles/ VehicleDefs, Customization, VehicleBuilder (assembles a car + traffic meshes),
          BodyGen (lofted body shell + greenhouse), CarParts (wheels, brakes, aero, kits,
          mirrors, surface-projected decals), CarTextures (light/grille/carbon/plate canvases),
          ModelLoader (GLB)
  world/  Road, Biomes, Chunk, ChunkManager, Materials (shaders), Textures (canvas), Sky
  traffic/ TrafficManager
  effects/ Particles, Effects
  audio/  AudioEngine
  ui/     Menus, MenuScreens, GarageStudio, Hud, shared presentation and screen styles
  persistence/ Storage
public/previews/               seven local WebP captures used by the mode selector
public/models/                 optional bundled GLB models (currently none)
.github/workflows/deploy.yml   GitHub Pages
```

---

## 6. Known limitations
- Car bodies are procedural (no GLB cars are bundled — see §10 for why). The loader +
  fallback is implemented and documented.
- Vehicle physics is a custom arcade model; Rapier is used only for vehicle-vs-traffic
  contact detection (by design: deterministic, cheap, immune to chunk streaming).
  There is no off-road driving: barriers always bound the road.
- The road never forks/intersects; traffic all travels in the player's direction (4 lanes).
- Changing graphics quality rebuilds chunk/traffic/particle pools in place (brief hitch).
- Streetlight "passing light" timing approximates lamp spacing; it is not tied to exact poles.
- Building windows/neon are shader-based on boxes; no interiors or detailed facades.
- Audio is synthesized. Procedural music exists in `src/audio/Music.ts` but is not wired into the game yet (§12).
- Rapier compat build inlines WASM (≈1.7 MB gzipped) — the largest download.
- Mobile/touch controls are not implemented.
- In-browser testing is done (Chrome, Apple Silicon). See `DEVELOPMENT_PROGRESS.md`. Handling
  numbers come from scripted drives; hands-on keyboard playtesting is still recommended.
- There is no interactive tutorial yet. Settings lists keyboard and controller controls.

## 7. Remaining work

v1.2 Phases 4–7 (see §12). Still outside scope: sample-based audio, leaderboards, a tutorial, touch driving controls, and licensed GLB cars.

## 8. How Codex should integrate
1. Treat `MidnightEngine` + `engine.events` as the only API. If you need something new,
   add it to `EngineAPI.ts` and implement it in `Game.ts` rather than reaching into internals.
2. Replace `src/ui/Hud.ts` and `src/ui/Menus.ts` freely; keep `main.ts` boot order
   (await `initPhysics()` before `new Game()`).
3. Never allocate per-frame in hot paths; use the existing pools. Keep absolute vs render
   coordinates straight (see §1).
4. All procedural generation must use `core/rng.ts` with the session seed.
5. Persist new data through `Storage` (bump `VERSION`).
6. Run `npm run build` (type check + build) before committing.

## 9. Asset licensing
All visuals are generated at runtime in code: canvas textures (`world/Textures.ts`),
procedural geometry and GLSL shaders. Audio is synthesized with Web Audio. **No third-party
art, audio, fonts or models are bundled.** Mode previews were captured from the game. Libraries: three.js (MIT), Rapier
(`@dimforge/rapier3d-compat`, Apache-2.0), Vite (MIT), TypeScript (Apache-2.0).
If GLB models are added, place them in `public/models/`, record source + licence in
`src/assets/README.md` and in the `license` field of the `VehicleDef.model`.

## 10. v1.1 vehicle and gameplay overhaul (branch `v1.1-overhaul`)

**Why the cars drifted too much (fixed).** In v1.0 a "power-over" rule started a drift
whenever slip passed 0.32 rad above 14 m/s. Ordinary full-lock steering reached that, and
drift grip is very low, so normal corners turned into 30–47° slides lasting about 1.3 s.
The drift exit also needed slip below 0.1 for 0.22 s, so slides ran on.

**New drift model (`VehiclePhysics.ts`, `Handling.ts`).**
- Normal driving is planted. Steering authority is capped by a lateral-acceleration limit
  (`maxLateral`), so the car can't out-turn its grip.
- Drifts start mainly from a **Shift flick** (Shift + steer above about 40 km/h). Power-over
  entry exists only in the Drift preset.
- Releasing Shift starts a timed **recovery** (`recoverTime`). `driftBlend` (1→0) smoothly
  blends grip, yaw target, yaw damping and visual steer back to normal, so there is no snap.
- A max-angle limiter (`maxAngle`) pulls back over-rotation while drifting.
- Per-car handling stats are unchanged; the preset multiplies them.

The latest tuning increases grip during a slide, softens the initial yaw, and starts over-angle correction sooner. The Drift preset requires a larger slide for throttle alone to extend it.

| Preset | Average peak slip in the dry/wet tests | Recovery blend duration |
| --- | --- | --- |
| Grip | 22.3° (previously 26.2°) | 0.24 s |
| Balanced (default) | 24.2° (previously 29.5°) | 0.34 s |
| Drift | 26.1° (previously 31.3°) | 0.50 s |

The comparison used the same steering inputs on all eight cars in dry and wet conditions. The normal steering traces matched the previous build, and each car could still score Shift drifts. The starting car cleared the Drift Session target with all three presets. Choose a preset in Settings → Handling. Old saves default to Balanced.

**Camera (`CameraRig.ts`).**
- Exponential damping everywhere, with a closer and lower chase framing.
- Settings → *Camera distance* (0.8–1.3, `UserSettings.cameraDistance`).
- Speed and nitro FOV ease in and out instead of jumping.
- Shake is reduced.
- Landings give a spring dip (`addLanding`).
- Drift look-ahead is blended by `driftBlend`.
- Chase ↔ cinematic switches with a smooth blend; cinematic is a low side-offset shot with a slow swing.

**Cars (`BodyGen.ts`, `CarParts.ts`, `CarTextures.ts`, `VehicleBuilder.ts`).**
- Each body is a loft of rounded cross-sections driven by smooth profile curves. It has true
  wheel-arch openings, fender crowns, flares, rear haunches, sills and a tumblehome greenhouse
  with pillars and a roof.
- `VehicleDefs.shape.style` sets per-car traits: door count, grille type, side intakes, fender
  and hood vents, rear louvres, diffuser, chrome and caliper colour. That gives all 8 cars
  distinct silhouettes.
- Lights, grilles, vents and the plate are canvas textures projected onto the body surface.
- Panel seams, door handles and metallic flake are drawn in the paint shader.
- Other parts: lathe-built tyres with tread, 5 concave rim designs, brake discs and calipers,
  mirrors, airfoil spoilers and an interior.
- All customization still works. 256 car × option combinations were rendered without error.
  Each car is about 22k triangles.
- Traffic uses a cheap vertex-coloured version of the same body generator.

**Graphics.**
- Wet road: puddle patches become mirror-smooth and darker as wetness rises (`Materials.ts`).
- A soft cool fill light follows the player car so paint reads at night.
- Bloom is lower (base 0.28).
- Nitro: each exhaust gets a blue flame cone (two crossed textured planes), a white-hot inner
  core, a nozzle glow sprite and sparse spark particles. It ramps in and out, flickers per pipe,
  and surges about 25% longer for the first 0.4 s. Tuning is in `Effects.update` (search
  "nitro flames"). Spark particles are deliberately sparse: additive particles quickly stack
  into a white blob.
- Tyre smoke comes from the contact patch, billows outwards and lingers.
- Traffic lights are textured and brake lights are brighter.

**Why no GLB cars.** Free, legally reusable car models are mostly low-poly CC0 kits or
real-brand replicas (trademark risk). None support the game's customization (body kits, arches,
liveries, decals, tint) or match all 8 silhouettes. The procedural route keeps every option
working and needs no external assets.

**Test hooks (dev only).** `window.midnight.autopilot`, `autoNitro` and `autoHandbrake` drive
the car for automated screenshots and tests. They are off by default.

## 11. UI/UX overhaul

- **Main menu and showroom.** Drive Now starts Endless Drive. Modes opens the complete event selector. The showroom uses the same car model as gameplay, with a graphite studio, directional lighting and camera movement. The garage and dealership support drag, wheel zoom, keyboard orbit, view buttons and reset. The engine skips showroom rendering behind the other menus.
- **Garage.** Choose from Paint, Wheels, Body, Graphics, Lights and Tuning. Each gets its own framing. Changing the front bumper or spoiler shows the relevant end of the vehicle. Appearance edits are live drafts for each owned car. Undo and Reset operate on the draft, and Equip Look writes the chosen appearance through the existing save system. Drafts last until the page reloads or another save is imported. A run always uses the equipped appearance. Performance upgrades are purchased separately and the price and performance change appear before confirmation.
- **Dealership.** Browse all eight vehicles, see price, ownership and level requirements, and compare their ratings against the equipped car. Purchase adds a car to the collection. Equip selects it for driving.
- **Modes and runs.** `RUN_MODES` still defines Endless Drive, Drift Session, Time Attack, AI Sprint Race, Stunt Run, Zen Drive and Custom Run. Custom Run passes environment, weather, and any traffic override through `SessionOptions`. The HUD follows the existing simulation and scoring events. Pause, results, and Photo Mode share the menu styling. Photo Mode hides speed streaks and exports the scene as a PNG.
- **Settings.** Grip, Balanced and Drift use `HANDLING_MODES` and `HANDLING_LABELS`. Camera distance ranges from 0.8× to 1.3×. The default keys remain Arrows, E, Shift, Space, C, V, R and Esc. Graphics, audio, reduced motion, remapping, and JSON import and export remain available.

### Code and verification

- `Menus.ts` handles navigation, confirmations and engine calls. `MenuScreens.ts` and `Presentation.ts` render the shared screen elements. `GarageStudio.ts` owns appearance drafts and their undo history. `Hud.ts` updates the driving readouts and subscribes to gameplay events.
- `MidnightEngine.setShowroomView`, `previewCustomization` and `clearCustomizationPreview` expose presentation to UI code. The garage stage is drawn by the existing renderer. Committed customization still uses `applyCustomization` and the existing save format.
- Run `npm run build` for TypeScript and the production bundle. The built assets use `/midnight-unlimited/` for GitHub Pages. Use a fresh browser profile for screenshot runs, purchases and save import tests. See `DEVELOPMENT_PROGRESS.md` for the latest verification and screenshot location.

## 12. v1.2 "Beyond Midnight" expansion — status for the next developer

Branch `v1.2-expansion`, all work **uncommitted** in the working directory. The brief had 7 phases. The detailed
checklist and test numbers are in `DEVELOPMENT_PROGRESS.md` (v1.2 section).

### Done and browser-tested
- **Phase 1 — Driving.** Steering sensitivity 0–200 %, faster response, steering / straightening / drift assists,
  difficulty presets Casual / Arcade / Expert (`ASSIST_TUNING` in `Settings.ts`), softer wall glances, manual
  gearbox (W / Q when automatic is off), speed-eased FOV and camera, Music and Ambience volume sliders, AI
  difficulty setting.
- **Phase 2 — Vehicles.** 8 → 24 original cars in `VehicleDefs.ts`, built procedurally (`VehicleBuilder.ts`,
  `BodyGen.ts`, `CarParts.ts`), 11 engine voicings in `AudioEngine.ts`, full customization, a model cache that keeps
  the 4 most recent car models.
- **Phase 3 — Modes + AI.** 10 new modes in `src/game/Modes.ts` (Circuit, Elimination, Drag, Checkpoint Rush,
  Precision, Gymkhana, Survival, Arcade Challenge, Rival Battles, Championship), closed-loop `circuit` / `park` and
  `drag` road layouts in `Road.ts`, pooled obstacles in `src/world/Obstacles.ts`, racing AI in
  `src/traffic/RacerAI.ts` (6 personalities, 4 difficulties), a mode menu with categories and previews
  (`public/previews/*.webp`), save format v5 (`Storage.ts`, `VERSION = 5`).

### Partly done
- **Career divisions (Phase 5).** `Division` = `rookie | challenger | pro | elite | legend` (`VehicleDefs.ts`).
  Five top cars carry `division: 'pro' | 'elite' | 'legend'`, but **nothing enforces it**: the dealership
  (`MenuScreens.ts`, around the `careerLevel(career.xp) >= car.unlockLevel` check) only checks level and price.
  `CareerData` (`src/game/Career.ts`) has no division field yet. Its v1.2 additions are `records` per
  mode / track / day, `rivals`, `championship` and `titles`.
- **Music (Phase 6).** `src/audio/Music.ts` → `MusicPlayer` (procedural, no assets). It is **not imported anywhere
  and has never been listened to**. Only a mocked-AudioContext logic test was run: exact tempo, no NaN values,
  no nodes created while playing, clean teardown, deterministic per seed. API:
  `new MusicPlayer(ctx, musicBus, seed)`, `start(style)`, `stop(fade)`, `setIntensity(0..1)`, `dispose()`.
  The styles are `menu | cruise | drive | pursuit`, and `start()` while playing switches at the next bar.
  `AudioEngine` already has `musicBus` and the Music volume slider (`setAmbience(ambience, music)`).

### Not started — how to continue
1. **Phase 4 — Environments.** Add biomes (desert, alpine, snow, cyberpunk city, tunnels, motorsport circuit) to
   `BIOMES` in `src/world/Biomes.ts`. Adding a `BiomeId` exposes it in the Custom Run menu and the mixed route
   (`ZoneSequence`), so check every `Record<BiomeId, …>` and `switch` over biomes (TrafficManager, Chunk, Road,
   EventBus, EngineAPI). Add bridges, overpasses and landmarks in `Chunk.ts` using the pools. Variable road
   width is the hard part: `BARRIER`, `ROAD_HALF` and `LANES` are global constants used in about 45 places.
   Add snow and fog weather. Sunrise, sunset or day options conflict with rule 10 ("night only") in
   `CLAUDE.md` / `AGENTS.md`, so **ask the owner before changing that rule**. Add traffic variety.
2. **Phase 5 — Customization + career.** Expand the customization options in `Customization.ts`. Add a division
   to `CareerData` (bump `Storage.VERSION` to 6 and migrate older saves with a safe default), plus a way to earn
   promotion (for example championships or rival ladder progress). Enforce `car.division` in the dealership,
   next to the level check.
3. **Phase 6 — Audio / UI polish.** In `AudioEngine.unlock()`, after `musicBus` is created:
   `this.music = new MusicPlayer(ctx, this.musicBus, seed)`. Suggested mapping: menus / garage / results
   `'menu'` at intensity ≈ 0.3; free roam `'cruise'`; races `'drive'`; pursuit, time attack and the final lap
   `'pursuit'`. Drive intensity from speed / top speed, plus nitro and the last lap. Expose this through
   `MidnightEngine`, not from UI code. Pausing works already because `AudioEngine.suspend()` suspends the
   context. Then **listen to it** and tune the levels. After that: tunnel reverb, menu / countdown / finish /
   garage sounds, dealership filter and sort, vehicle comparison polish, career navigation.
4. **Phase 7 — Finish.** Full playtest of every mode, an FPS measurement on the Medium preset, update this file and write a final report.

### Known bugs / limits
- Racing AI rivals are kinematic road agents: they follow lanes, not a free racing line. Elimination is
  time-based (every 30 s), not per lap. Championship venues are fixed.
- With the Expert preset (steering assist off), the car keeps v1.1's habit of holding a small angle after a tap
  (intended). Gamepad steering has not been tested with a real controller.
- The v1.1 car name "Kaze GT-R34X" echoes a real model name; consider renaming it (owner's decision).
- No known crashes; `npm run build` passes.

### Temporary files
- The test bench `src/physics/_handling_lab.js` and `src/physics/_v11_baseline.ts` were **deleted at handover**
  (with the owner's approval); `npm run build` still passes. No other temporary files remain.
- Not temporary: `.claude/settings.local.json` is the owner's local sandbox setting and is gitignored on purpose.
  `public/previews/*.webp` are real mode previews.
- Browser tests used the isolated save `?save=test-v12` (inflated credits). The owner's real save is untouched.

