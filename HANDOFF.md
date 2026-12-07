# MIDNIGHT // UNLIMITED — Handoff (v1.1)

Phase 1 delivers the engine: an endless, procedurally generated night driving
world with arcade vehicle physics, traffic, scoring, cameras, effects, audio
foundations, persistence and a temporary HUD/menu. Phase 2 (Codex) builds the
full game layer on top **without rebuilding the core engine**.

- Run: `npm install` then `npm run dev` (http://localhost:5173)
- Type check + production build: `npm run build` → static site in `dist/`
- Deploy: push to `main`; `.github/workflows/deploy.yml` publishes `dist/` to GitHub Pages
  at `https://<user>.github.io/midnight-unlimited/` (repo Settings → Pages → Source: *GitHub Actions*).

**Current state (v1.1):** the vehicle and gameplay overhaul is committed on branch
`v1.1-overhaul`. It is **not merged into `main` and not deployed**, because pushing to `main`
deploys the public site; that needs the owner's approval. The next step is Codex's UI/UX
overhaul (see §11). Start from `v1.1-overhaul`.

Stack: Three.js 0.187, TypeScript, Vite 8, Rapier 3D (compat/WASM), Web Audio, LocalStorage.
No backend, no paid APIs, no external asset URLs.

---

## 1. Architecture

```
main.ts ── boots Rapier WASM → new Game() → Hud + Menus (temporary UI) → game.toMenu()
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
`boot → menu ⇄ playing ⇄ paused`. In `menu` the world runs in attract mode (an autopilot
drives the selected car, no scoring). `startSession()` → `playing`. Esc toggles `paused`.
Window blur / tab hidden auto-pauses.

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

**Vehicles**: 4 archetypes, data-driven (`VehicleDefs.ts`): Kaze GT‑R34X (tuner),
Hachi S‑Touge (drift), Volante R12 (supercar), Ironclad 69 SS (muscle) — distinct silhouettes
and handling. 4 traffic body types (sedan, kei, van, SUV). Optional GLB bodies with fallback.

**Customization** (`Customization.ts`): primary/secondary colour, finishes (gloss, metallic,
matte, pearl), 5 wheel designs, wheel colour, spoilers (none, ducktail, wing, GT wing),
body kits (stock, street, widebody), underglow colour/off, headlight colour, window tint,
performance upgrades (engine, tires, nitro, weight 0–3) → `computeStats()`. Applied live
to the rendered car and to physics. Persisted per vehicle.

**Traffic**: lane-based agents, per-lane speeds, leader following/braking (brake lights),
lane changes (random, blocked, ramp avoidance, never into the player), fair spawning
(beyond reaction distance, not in the player's lane when fast), despawning, biome density,
knock-back/spin after hits, headlight splashes, near-miss detection.

**Cameras**: chase (default), cinematic, hood, bumper (C cycles), look-behind/rear view (V)
in every mode, speed FOV, nitro FOV kick, drift-responsive offset and roll, airborne lift,
shake from speed/impacts/landings scaled by the user setting.

**Effects**: pooled tyre smoke, sparks, nitro flames + exhaust particles, landing dust,
ring-buffer skid marks, rain streaks (world-wrapped, velocity-skewed), speed lines,
collision flash in the HUD.

**Audio** (foundation): synthesized engine (pitch from RPM, character per archetype),
tyre screech, wind, nitro hiss, impact/landing thumps, near-miss whoosh, UI blips.

**UI (temporary)**: HUD with speed gauge, gear, RPM arc, nitro bar, score, distance,
environment, weather, drift counter + multiplier, popups, environment toasts, debug overlay
(` or F3). Title menu (car select with stat bars, paint/underglow swatches, best stats).
Pause menu (resume/restart/main menu, quality, adaptive res, shake, volume, units,
key remapping).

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
  style.css               temporary UI styles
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
  ui/     Hud, Menus           (temporary — replace in Phase 2)
  persistence/ Storage
public/models/                 bundled GLB models go here (currently none)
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
- Audio is synthesized placeholders; no music.
- Rapier compat build inlines WASM (≈1.7 MB gzipped) — the largest download.
- Mobile/touch controls are not implemented.
- In-browser testing is done (Chrome, Apple Silicon). See `DEVELOPMENT_PROGRESS.md`. Handling
  numbers come from scripted drives; hands-on keyboard playtesting is still recommended.
- There is no interactive tutorial yet; the title screen shows a controls card and the HUD
  shows a one-line key reminder.

## 7. Remaining work (Phase 2)
Garage UI (all customization APIs exist), progression/economy, events & races (use
`TrafficManager.agents`/`RoadAgent` for AI opponents with their own target speed/lane
policy), opponents/police, HUD redesign, menus/front-end, music + sample-based audio,
achievements, photo mode, leaderboards (local), tutorial, touch controls, licensed GLB cars.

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
art, audio, fonts or models are bundled.** Libraries: three.js (MIT), Rapier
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

| Preset | Normal slip | Shift-drift end after release |
| --- | --- | --- |
| Grip | about 2.5–4° | about 0.37 s |
| Balanced (default) | about 3–4.5° | about 0.54 s |
| Drift | about 3–5° (power-over can hold a slide on throttle) | held while on throttle |

These were measured with scripted full-lock turns before the first wall contact. Drift angles
differ by car: Hachi 41–48°, Kaze 26–31°, Ironclad 20–26°, Ion about 18°.
Settings → Handling → *Handling preset* (`UserSettings.handling`). Old saves default to Balanced.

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

## 11. Next: UI/UX overhaul (Codex)

The engine, cars, handling, camera and effects are done for this phase. The UI layer is the
remaining work. What Codex needs to know:

**Keep (do not change behaviour):**
- **Controls, exactly as they are:** Arrows drive/steer, E nitro, Shift drift, Space jump,
  C camera, V look behind, R reset, Esc pause. No WASD defaults. Remapping stays in Settings.
- **All 7 modes:** Endless Drive, Drift Session, Time Attack, AI Sprint Race, Stunt Run,
  Zen Drive and Custom Run. Their definitions are in `src/game/Run.ts` (`RUN_MODES`).
  Custom Run passes `biome`, `trafficDensity` and `rain` in `SessionOptions`
  (see `Menus.start`).
- **Every customization option** (`src/vehicles/Customization.ts`). The garage preview and
  gameplay use the same `VehicleVisual`, so `engine.applyCustomization()` updates both.

**New settings the new UI must expose** (both are in `UserSettings`, saved via `Storage`):
- `handling`: `'grip' | 'balanced' | 'drift'`. Use `HANDLING_MODES` and `HANDLING_LABELS`
  from `src/core/Settings.ts`, not from physics. Currently in Settings → Handling.
- `cameraDistance`: a number from 0.8 to 1.3 (default 1). Currently a range slider in Settings.
- Apply both with `engine.updateSettings(...)`. `Game.applyPresentation` pushes them to
  the physics and the camera.

**Files Codex owns:** `src/ui/Hud.ts`, `src/ui/Menus.ts`, `src/style.css`. Replace them
freely, keeping the boot order in `main.ts`. Use only `MidnightEngine` and `engine.events`
(§4). If the UI needs something new (for example per-preset stat previews), add it to
`EngineAPI.ts` and implement it in `Game.ts`.

**Showroom hooks for the garage UI:**
- `previewVehicle(id)`: works only in the `menu` state.
- `orbitShowroom(yaw, pitch, zoom)`.
- Visual quality per car is about 22k triangles. The body generator runs once per car and
  is cached; switching customization rebuilds only the affected parts.

**Testing tips:**
- `window.midnight` is the Game. Set `.autopilot = true` for hands-free driving, and
  `.autoNitro` / `.autoHandbrake` to test nitro and drift visuals.
- Scripted runs **earn real credits** in the local save. Back up the
  `midnight-unlimited:save` localStorage key first and restore it afterwards.
- Run `npm run build` before every commit. Don't merge to `main` or deploy without the
  owner's approval.

**Ideas worth considering (not started):**
- A short handling-preset explainer when a player first drifts.
- A HUD cue for drift recovery.
- A camera-distance preview in Settings.

