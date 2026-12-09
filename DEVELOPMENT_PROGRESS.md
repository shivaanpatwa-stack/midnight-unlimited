# MIDNIGHT // UNLIMITED development progress

See [Limit Break integration](#limit-break-v130-integration) for the current release candidate.

## Implemented

- **Garage and menus** — A live underground showroom, camera orbit and zoom, and six menu sections. The showroom and gameplay share each car’s model and customization.
- **Vehicles** — Eight fictional cars with distinct dimensions and handling. The garage supports paint finishes, rims, bumpers, body kits, spoilers, liveries, decals, tint, lights, underglow and four upgrade paths.
- **Career** — Credits and XP from distance, banked drifts, jumps, near misses and events. The dealership checks prices and unlock levels. Challenges, achievements, records and ownership persist. Existing version 1 saves retain their stats, bindings and custom cars.
- **Driving modes** — Endless Drive, Drift Session, Time Attack, AI Sprint Race, Stunt Run, Zen Drive and Custom Run. Timed runs use the fixed simulation clock. The sprint uses three road agents that share the traffic collision system.
- **Presentation** — Revised car bodies and reflections, city facades, mountain and skyline layers, road markings, tunnels and rain. The HUD shows RPM, speed, gear, nitro and event progress. Photo mode exports the 3D view as PNG.
- **Settings** — Quality presets, resolution, lighting effects, audio levels, keyboard remapping, standard gamepad input, reduced motion and JSON save import/export.
- **Maintenance** — Preserved the fixed-step engine, floating origin and static GitHub Pages deployment. Improved memory cleanup when swapping graphics presets and stopped continuous redraws on stationary overlays.

## Verification

- Passed TypeScript checks and the production build.
- Loaded the built site locally under the GitHub Pages path `/midnight-unlimited/`.
- Tested the six menus in Chrome. Verified a fictional car purchase, rejection of duplicate and locked purchases, performance upgrades, appearance changes in gameplay, key remapping and save persistence across reload.
- Drove with keyboard input including nitro and jump. Tested custom rain, city selection and disabled traffic. Verified that both the photo PNG and JSON save downloaded.
- Completed scripted runs in Drift Session, Time Attack, AI Sprint Race and Stunt Run. Verified the Time Attack challenge bonus on first completion and its absence on replay. Verified Zen Drive keeps traffic and payouts disabled.
- Imported a version 1 save through Settings and verified that the selected car, upgrades, distance, key bindings, and Low graphics settings survived.
- Ran a road-streaming stress check at six checkpoints from 2.5 to 150 km. The road held 851 samples and used 10 of 11 chunks at each checkpoint. Geometry and texture counts stayed steady across the checkpoints and after each graphics preset had warmed up.
- Inspected desktop renders and a 375 px wide screenshot. Corrected a garage camera obstruction at the narrow size.
- On the local Apple Silicon Mac, Chrome measured a median of 60 FPS in both the garage and a rainy city run at 1280 × 720 on Medium. The 95th-percentile frame times were 16.7 ms and 16.8 ms respectively.

The showroom and roads use original procedural assets. Controller mapping was verified with simulated standard gamepad input. Driving currently uses keyboard or controller input.

## v1.1 vehicle and gameplay overhaul (committed on `v1.1-overhaul`; not merged or deployed)

- **Handling** — Fixed unintended drifting in normal corners. Added smooth recovery when Shift is released and Grip / Balanced / Drift presets in Settings.
- **Cars** — Rebuilt all 8 cars with lofted, curved bodies. They now have real wheel arches, detailed bumpers, alloy wheels with brakes, mirrors, interiors, vents, louvres and projected light, grille and plate details. Each car has its own silhouette.
- **Camera** — Closer framing, adjustable distance, less shake, smooth nitro FOV, a landing dip and a smooth blend to cinematic mode.
- **Graphics** — Wet-road puddle reflections, a fill light on the player car, lower bloom and softer tyre smoke. Nitro flames are now a blue cone with a white-hot core, a nozzle glow and a short ignition surge.

### Verification (Chrome, local dev server, Apple Silicon, Medium preset)

- `npm run build` passes.
- All 8 cars rendered with every customization option (256 combinations) with no errors.
- All 7 driving modes (Endless Drive, Drift Session, Time Attack, AI Sprint Race, Stunt Run, Zen Drive, Custom Run) ran under autopilot with no console errors at about 120 FPS (display limit) on Medium. Custom Run was tested twice: city with rain and heavy traffic, and mountain dry with no traffic. Both applied the chosen settings.
- Handling was measured with scripted turns. Normal-driving slip is 2.5–5° across presets with no unintended drift (v1.0: 30–47°). A Shift drift ends 0.37 s (Grip) or 0.54 s (Balanced) after release.
- Before and after screenshots were compared for the garage (Hachi, Volante, Ironclad, Ion) and gameplay, including rain and nitro.


## v1.1 UI/UX overhaul (local on `v1.1-overhaul`)

- Rebuilt the main menu around the live vehicle. Drive Now opens Endless Drive immediately. The seven-mode selector uses original in-game previews and exposes Custom Run’s environment, weather and traffic.
- Rebuilt the garage as a customization studio with part-specific shots, orbit and zoom, paint swatches, illustrated wheel choices, and live appearance drafts with Undo, Reset and Equip Look. Tuning previews the effect and price of each upgrade before confirmation.
- Redesigned the eight-car dealership, career, achievements, challenges, settings, pause, Photo Mode, results and loading sequence. The HUD shows speed, gear, RPM, nitro, drift chains, event progress and starting lights.
- Preserved default keyboard controls, handling presets, the camera distance slider, the gameplay models and effects, the existing save format and the GitHub Pages base path.

### Verification

- `npm run build` passed, and all seven preview assets loaded from a local copy of the GitHub Pages production path `/midnight-unlimited/`. The browser suite reported no console errors.
- In separate Chrome profiles, drove all seven modes and reached results in all four timed events. Checked Custom Run’s chosen weather, route and traffic, and verified that Zen Drive leaves traffic and payouts disabled. Launched all four challenges and verified the six achievement entries.
- Exercised keyboard driving, boost, drift input, jump, camera, look behind, reset and pause. Checked remapping, handling, camera distance and the other settings controls. Verified PNG and JSON downloads, legacy save import and persistence after reload.
- Exercised every appearance choice, draft preview and save isolation, undo, reset and equip. Verified all vehicle purchases, level and credit restrictions, comparison, and all 12 upgrade tiers. Checked orbit, zoom, and key layouts at 375 px.
- Apple Silicon Chrome at 1280 × 720 on Medium measured a 60 FPS median with a 16.8 ms 95th-percentile frame time in both the garage and a rainy city run. Settings drew zero hidden showroom frames.
- Before-and-after screenshots are stored in `~/Downloads/Midnight Unlimited UI Review/`. The `before/` and `after/` folders contain 19 matching PNGs each, including a 375 px garage view.

## Drift tuning

- Tightened Shift drift angles and shortened the recovery blend on all three presets. Balanced’s average peak angle dropped from 29.5° to 24.2° across all eight cars in dry and wet tests. Normal steering matched the previous build.
- The starting car exceeded the 2,500-point Drift Session target on Grip, Balanced, and Drift in isolated Chrome tests. The build passed.

## Civilian traffic

- Added Off, Low (15%), Medium (35%, default), High (65%), and Heavy (100%) under Settings → Traffic. Custom Run can inherit the saved preference or use a per-run override. Version 1 and 2 saves default to Medium and retain their career data.
- Civilian spawns are at least 40 m apart across lanes, the left lane is kept open for passing, and cars follow farther apart. Seeded gaps give existing traffic time to clear before an empty stretch. Sprint Race still starts three rivals.
- On a repeatable highway run, Medium averaged 5.34 civilian cars versus 17.60 before. Heavy reached the original 18-car limit. All four populated presets produced empty stretches, with zero four-lane blocks in the samples. Isolated Chrome verified all five Custom Run overrides, Off during an active drive, save migration and persistence, and a complete Sprint Race. `npm run build` passed.

---

## v1.2 "Beyond Midnight" expansion (branch `v1.2-expansion`, in progress, NOT committed)

Brief: the owner's v1.2 prompt (16 sections, 7 phases). Status markers: [ ] todo, [~] in progress, [x] done + tested, [c] done (code only, not yet browser-tested).
Testing: browser tests use the owner's Chrome (extension) against a local dev server on port 5333, always with
`?save=test-…` (isolated save slot `midnight-unlimited:save:test-…` on its own origin — never the owner's save).

### Phase 1 — Driving responsiveness, sensitivity, accessibility  ✅ done (2026-12-08)
- [x] Steering sensitivity setting 0–200 % (Settings → Driving). 100 % reproduces the v1.1 keyboard response
      exactly (build-up 5.5/s, return 9/s, no instant input); the 145 % default adds an instant 22 % input on
      key press, build-up 8.4/s, return 13/s and ~45 % more steering authority (capped by cornering grip).
- [x] Faster response: the car starts turning 33 ms after a key press (v1.1: 50–67 ms).
- [x] Precision curve (part of the steering assist): short taps give gentle, predictable lane changes, a held key
      still reaches full lock. One lane (3.6 m) = a 0.23–0.32 s tap at 100 and 160 km/h on every car.
- [x] Assists (Settings → Driving assists): steering (curve help + straightening + precision curve), automatic
      recovery (soft knocks, steer away from walls, auto reset when stuck), drift assist, stability, automatic
      transmission. Each can be switched on/off.
- [x] Difficulty presets Casual / Arcade (default) / Expert (`ASSIST_TUNING`), separate from Grip/Balanced/Drift.
      Choosing one resets the assist switches to its defaults.
- [x] Straightening: after a lane change the car is parallel to the road again in ~0.9 s (v1.1 never straightened:
      it kept a 2–4° angle and slid into the barrier unless the player counter-steered).
- [x] Corners: hands-off the car follows part of the bend (Casual most, Expert least). Holding a lane through a
      146 m-radius bend needed ~3 s of key holding in v1.1 (worst wander 1.8–3.6 m) vs ~1–2 s (0.6–1.2 m) in Arcade.
- [x] Softer collisions: an 8° wall glance at 108 km/h now costs 1–3 % speed (v1.1: 58–70 %). Harder hits still
      cost more (20°: −23 %, 35°: −49 % at 144 km/h) and riding along a wall on purpose drops 144 → 73 km/h in 3 s,
      so walls are no shortcut. Recovery off = v1.1 behaviour.
- [x] Drift: entry from ~8 km/h lower speed and smaller steering input with drift assist, angle held while Shift is
      held, smooth exit: straight again 0.2–0.9 s after letting go (v1.1: 2.4 s – never), no direction flips.
- [x] Acceleration ~10 % quicker off the line (launch bonus), braking 100→0 ~1.5 m shorter, stronger engine braking.
- [x] Manual gearbox when automatic transmission is off: W shift up / Q shift down (remappable, defaults unchanged),
      HUD shows M1…M6 with a "Shift up" / "Limiter" cue; perfect shifts (top of the rev band) give a short boost
      and a chime. Tested in Chrome: M1→M5 with the cue each time.
- [x] Sense of speed: speed-eased FOV (+12° at top speed, +7° nitro), camera eases back/down at speed, speed lines
      from ~110 km/h (sides and sky only, depth-tested so never over the car or road), subtle radial motion blur
      (centre stays sharp, off on Low), blue edge glow while boosting, reflector posts on the barriers every 25 m,
      wind that rises with speed / gusts / rushes under nitro / booms in tunnels, brief eye adaptation in and out
      of tunnels. Separate switches: Motion blur, Speed effects, Camera shake (slider, 0 = off), Reduced motion.
- [x] Volumes: Music and Ambience sliders added (Ambience drives wind + rain now; Music has its own channel ready
      for the Phase 6 soundtrack — nothing plays on it yet).
- [x] AI opponents difficulty setting stored (Easy / Normal / Hard / Expert); used by the AI rework in Phase 3.
- [x] Save v4: new settings decoded with safe defaults, older saves load unchanged. `?save=<name>` URL parameter
      selects an isolated save slot for testing.

How Phase 1 was tested: `src/physics/_handling_lab.js` (TEMPORARY test bench, with `_v11_baseline.ts` = a copy of
the v1.1 physics) runs v1.1 and v1.2 side by side in the browser with the same scripted keyboard input at the
game's real rates (60 Hz input, 120 Hz physics) on all 8 cars: tap lane changes, held steering, curve holding,
drift entry/exit, 0–100 / 100–0, wall hits. Then checked in the real game with simulated key presses
(lane change at 145 km/h, manual gearbox, effects on/off screenshots). Both temporary files are kept for testing
the 16 new cars in Phase 2 and MUST be deleted before committing.

| Car | 1-lane tap @100 / @160 km/h | first turn (ms) v1.1→v1.2 | drift straightens v1.1→v1.2 | 0–100 s | 100–0 m | 8° wall loss |
|---|---|---|---|---|---|---|
| Kaze GT | 0.27 / 0.28 s | 50→33 | never→0.68 s | 1.73→1.57 | 12.4→10.8 | 67→3 % |
| Hachi S | 0.28 / 0.32 s | 50→33 | never→0.92 s | 1.95→1.77 | 12.0→10.4 | 70→2 % |
| Volante R | 0.23 / 0.27 s | 50→33 | 2.62→0.20 s | 1.38→1.25 | 10.4→9.0 | 62→2 % |
| Ironclad 69 | 0.28 / 0.32 s | 67→33 | never→0.67 s | 1.52→1.38 | 14.3→12.4 | 64→1 % |
| Vesper RS | 0.25 / 0.28 s | 50→33 | never→0.67 s | 1.60→1.45 | 11.6→10.1 | 65→3 % |
| Meridian Z | 0.27 / 0.30 s | 50→33 | never→0.73 s | 1.63→1.48 | 11.6→10.1 | 66→2 % |
| Nocturne GT | 0.25 / 0.27 s | 50→33 | 3.07→0.62 s | 1.48→1.33 | 11.0→9.5 | 63→2 % |
| Ion R9 | 0.23 / 0.25 s | 50→33 | 2.40→0.38 s | 1.22→1.10 | 9.8→8.5 | 58→2 % |

Known limits after Phase 1: Expert (steering assist off) keeps v1.1's habit of holding a small angle after a tap —
intended for the no-help setting. Gamepad steering uses the same physics but was not tested with a real pad.

### Phase 2 — Vehicles: 8 → 24 original cars  ✅ done (2026-12-08)
- [x] 16 new fictional cars (names checked against real models to avoid look-alike names), each with its own
      body proportions, head/tail light combination (all 24 combinations differ), wheels, factory look, stats,
      engine sound, price and unlock level:

| Car | Class (brief archetype) | Look | Engine voice | Price / level |
|---|---|---|---|---|
| Raiden Kai | Tuner (JP tuner coupe) | curvy coupe, split lamps, square twin tails, wing | rotary | 4,400 / 2 |
| Shiden Four | Sport sedan (JP sports sedan) | 4 doors, hood scoop, GT wing, vertical tails | turbo boxer-4 | 4,600 / 2 |
| Vela Spyder | Roadster (lightweight roadster) | OPEN TOP: cockpit, seats, roll hoops | i4 | 2,200 / 1 |
| Tsubame GS | Classic (retro JP sports car) | long bonnet, chrome bumpers, dish wheels | straight-6 | 2,600 / 1 |
| Brigand Fastback | Muscle (classic US muscle) | fastback, stacked quad lamps, SIDE PIPES | lumpy V8 | 4,900 / 3 |
| Warhound V8 | Muscle (modern US muscle) | wide, scoop, full-width tail bar | supercharged V8 | 6,800 / 4 |
| Solace Grand Coupe | Grand tourer (EU luxury coupe) | long, split lamps, turbine wheels | V12 | 9,400 / 5 |
| Kestrel 600S | Sport sedan (EU perf. sedan) | wide 4-door, twin projectors | twin-turbo V8 | 8,200 / 5 |
| Furia V10 | Supercar (Italian-inspired) | wedge, side intakes, louvres | V10 | 12,500 / 6 |
| Revenant TR | Track (track supercar) | GT wing, canards, shark fin, livery | flat-6 | 14,000 / 7 |
| Helion HX | Hypercar (hybrid hypercar) | GLASS CANOPY, light strips, fin | hybrid V8 + e-motor | 21,000 / 9 |
| Lumen Zero | Electric (EV hypercar) | aero wheel covers, no exhaust, 1 gear | electric whine | 16,500 / 8 |
| Bastion XR | Performance SUV | tall, big wheels, ROOF RACK | twin-turbo V8 | 7,600 / 4 |
| Strix R | Rally (rally hatchback) | RALLY LIGHT BAR, mud flaps, livery | anti-lag i4 | 3,800 / 2 |
| Aether Concept | Concept (futuristic concept) | very low canopy wedge, fin, accent light | turbine-like electric | 26,000 / 10 |
| Chrono 84 | Retro-future | pop-up lamps, louvres, full tail strip, neon accent | V6 | 6,200 / 3 |

- [x] Procedural builder extended (no recolours): roof types (hard / open / canopy), new headlights (quad, strip,
      split), new tail lights (full-width, square twin, vertical), roll hoops, roof rack, rally lights, mud flaps,
      side pipes (+ side-exit nitro flames), shark fin, canards, accent sill lights, aero wheel design, side / no
      exhaust. Classes: 15 (CLASS_NAMES).
- [x] Per-car engine sound: 11 procedural voicings (v8, v6, i4, boxer-4, i6, flat-6, v10, v12, rotary, electric,
      hybrid) with car pitch, V8 lope, turbo/supercharger whine, e-motor whine and lift-off pops. All 24 cars have a
      profile (the 8 original cars got their own voices too).
- [x] Full customisation works on the new cars (same system; each car has a factory look).
- [x] Memory: only the 4 most recently used car models are kept (+ the car being driven); older ones are disposed.
      Measured: after browsing all 24 cars in the dealership, 4 models cached.
- [x] Handling tested on all 16 new cars with the test bench: 1-lane tap 0.23–0.32 s at 100 and 160 km/h, straight
      in ~0.95 s, drift starts instantly, peak angle 41–56°, settles 0.2–0.97 s with no direction flips, 0–100
      1.03–1.70 s, 100–0 8.1–12.9 m, 8° wall glance 1–3 % loss. Character comes from drift angle, launch, braking,
      top speed and steering at speed.
- [x] Tested in Chrome: every new car viewed in the dealership (front 3/4, several from the rear); Brigand (side-pipe
      flames) and Lumen Zero (electric, no flames, single gear) driven in Endless with no console errors.
- [~] Unlock requirements: level + price work now. `division` (Pro / Elite / Legend) is stored on the top cars and
      will be enforced by the Phase 5 career divisions.
- Note: the v1.1 car name "Kaze GT-R34X" echoes a real model name; suggest renaming it (not changed, owner's car).

### Phase 3 — 10 new modes + racing AI  ✅ done (2026-12-08)
Mode menu: four categories (Free Drive · Competitive · Skill Challenges · Career), each mode with an in-game preview,
objective, personal record line and its own options (difficulty, circuit, rival, daily/shuffle, series status).

| Mode | Where / how | Objective · records · results |
|---|---|---|
| Circuit Racing | 3 closed-loop circuits (Harbor Ring, Neon Loop, Cedar Ring), 3 laps, 5 AI | live position + laps, best-lap record per circuit, standings table |
| Elimination | Neon District, 6 cars, last place out every 30 s | last car running; elimination order table |
| Drag Race | dead-straight flat strip, 402 m vs a rival in the next lane | jump-start penalty, perfect-launch bonus, reaction / 60 ft / 1/8 / ET / trap speed |
| Checkpoint Rush | Wangan Highway with traffic, checkpoint arches add time | 10 checkpoints; checkpoint record |
| Precision Challenge | Coastline Route, 30 cone gates (width by difficulty) | 24/30 clean; accuracy, gate posts turn green/red |
| Gymkhana | Bayside "park" loop: slaloms, gates, drift zones (×2), barrel chicanes, kickers | 6,000 pts (by difficulty), score breakdown |
| Survival Arena | Neon park loop: barricades, barrels, oil slicks, cones, repair/nitro pickups, waves | survive 120 s (continues until wrecked), hull bar |
| Arcade Challenge | random road, 3 objectives from 7 (daily seed or shuffle) | checklist in the HUD, objectives results |
| Rival Battles | 7-rival ladder, each with personality, car, home road, lines, reward | beat the next rival; rivals beaten saved |
| Championship | 4 rounds (sprint, circuit, elimination, double-points final) vs 5 drivers | points table saved between rounds, "Next round", titles |

- [x] Road: `drag` (straight, flat) and closed-loop `circuit` / `park` layouts (seeded smooth loop, exact closure,
      validated corner radius and self-distance; every lap reuses the same chunks/props); scenery capped on loops.
- [x] `world/Obstacles.ts`: pooled cones, barrels, barricades, gates, checkpoint arches, drift zones, oil, pickups;
      road-frame collisions with consistent reactions; objects behind are pruned.
- [x] `traffic/RacerAI.ts`: corner-aware speed from the road ahead, braking distance, acceleration fade, average nitro
      use, launch reaction, 6 personalities (balanced, defensive/blocking, technical, consistent, aggressive,
      drift specialist with visible slide), 4 difficulties, mild capped catch-up (Expert none), occasional mistakes
      on Easy/Normal, lane choice that never swipes the player, no teleporting. Rival cars are balanced to the
      player's car (they keep 25 % of their own character). 7 rival slots with real car models; player starts mid-grid.
- [x] AI calibrated with scripted drivers on Harbor Ring: beginner-style driver (1.8 g) wins on Easy; good driver
      (3 g + nitro) wins on Normal by 3–12 s; Hard is a narrow win; Expert beat the skilled driver by ~2 s.
- [x] Save v5: records per mode / track / day, rival ladder, championship state, titles (older saves migrate).
- [x] Tested: every new mode played start → results in Chrome (fast-forwarded autopilot runs, no console errors),
      full 4-round championship (points, double-points final, "Champion"), screenshots of each mode.
- Fixed during testing: championship results crash, AI too slow in corners (then too strong), Checkpoint Rush too
  hard, gates hard to see, gymkhana objects placed on kickers, drag results without the rival's gap.
- Known limits: rivals are kinematic road agents (they follow lanes, not a free racing line); elimination is
  time-based, not per lap; championship venues are fixed.

### Status at pause (2026-12-08, stopped at the user's request) — NOTHING COMMITTED
- ✅ Phase 1 (driving), Phase 2 (24 cars), Phase 3 (10 new modes + AI) — done and browser-tested; `npm run build` passes.
- ⏸ Phase 4 — environments / weather / time of day: NOT STARTED (only read Biomes.ts / Chunk.ts / Sky.ts).
  To do: desert, alpine, snow, cyberpunk city, underground tunnels and a motorsport-circuit look (the circuits
  currently use the industrial / city / forest looks); bridges, overpasses, landmarks; variable road widths
  (BARRIER / ROAD_HALF / LANES are global constants used in ~45 places); snow/fog weather; sunrise / sunset /
  day options (needs CLAUDE.md + AGENTS.md rule 10 "night only" updated to "night default, other times optional");
  traffic variety.
- ⏸ Phase 5 — customization expansion + career divisions: NOT STARTED. Note: `division` (pro/elite/legend) is already
  stored on the top cars in VehicleDefs.ts but not enforced yet.
- ⏸ Phase 6 — audio / UI polish: PARTLY prepared. A parallel session built `src/audio/Music.ts` (procedural
  `MusicPlayer`: styles menu / cruise / drive / pursuit, `start / stop / setIntensity`), logic-tested only, NOT wired in
  yet and never listened to. AudioEngine already has a music bus + Music volume slider. Still to do: wire music,
  tunnel reverb, menu / countdown / finish / garage sounds, dealership filter & sort, vehicle comparison polish,
  career navigation.
- ⏸ Phase 7 — final testing, FPS measurement on Medium, HANDOFF.md update, final report: NOT STARTED.

Temporary / must-fix before any commit:
- ✅ DONE (deleted at handover): DELETE `src/physics/_handling_lab.js` and `src/physics/_v11_baseline.ts` (test bench only; not imported by the game).
- `.claude/settings.local.json` (sandbox local-server permission) is gitignored on purpose; `.gitignore` gained that line.
- Test screenshots are in the system temp folder (/var/folders/.../claude-chrome-screenshots-*), not yet copied to a
  persistent folder outside the repo (the sandbox cannot write there — the owner needs to copy them or allow it).
- The test save `?save=test-v12` has large credit / level totals from scripted runs (isolated; the owner's save untouched).
- Suggest renaming the v1.1 car "Kaze GT-R34X" (echoes a real model name) — not changed.

### Handover to Codex (2026-12-08)
- All Claude sessions have stopped. `npm run build` was re-run at handover and passes (tsc + vite, no errors).
  Nothing is committed, pushed, merged or deployed. Continue from the current working directory on `v1.2-expansion`.
- Full status, the music API and wiring, the career-division gap, known bugs and step-by-step instructions for
  Phases 4–7 are in **HANDOFF.md §12**.
- Music player: `src/audio/Music.ts` (`MusicPlayer`). Not wired in and not yet listened to.
- Career: `division` exists on 5 top cars (`VehicleDefs.ts`) but `CareerData` has no division and the dealership
  checks only level + price. Next save version is 6.
- Temporary test files `src/physics/_handling_lab.js` and `src/physics/_v11_baseline.ts` were deleted with the
  owner's approval; the build still passes. (The earlier "DELETE …" line under "Status at pause" is done.)

## Beyond Midnight completion — current work

Checkpoint `1b76f6f` on `v1.2-expansion` was clean at takeover. The handoff's earlier “nothing committed” entry predates that checkpoint. Both handling lab files are absent. Baseline Chrome loaded the live showroom in a new profile and named QA save with no browser errors. Its one-shot 59.7 FPS display is not a gameplay benchmark.

- [x] Read the handoff, repository rules, history and current implementation. Baseline showroom launched.
- [x] Phase 4: 10 target environments plus two retained legacy routes, road streaming, weather and time of day.
- [x] Phase 5: compatible cosmetic ownership and previews, five divisions, history, mastery, economy and save migration.
- [x] Phase 6: music controls and audio cues, navigation, dealership, garage, career, HUD and results integration.
- [x] Phase 7: verified build, vehicle and event matrix, weather, legacy saves, static base path, five-minute soak and persistent screenshot export.

### Phase 4 milestone

- [x] Added Copper Basin, Whiteglass Range, New Meridian, Undercity Link and Vesper Raceway. Expanded Kogane Neon District, Moonwake Coast, Hoshimine Alpine Pass, Bayside Industrial and Cedar Forest with dedicated instanced scenery. Retained Wangan Highway and Shuto Expressway.
- [x] Added blended road widths, coastal/alpine bridges, city elevation, tunnel sections, daylight profiles, six weather conditions, a fourteen-minute optional day/night cycle and GPU snow particles.
- [x] Chrome at 1280 × 720 launched and keyboard-drove all ten target environments. Expected weather, time and zero civilian traffic were checked in each, with the tunnel state checked in Undercity Link. No console errors. Captures currently in the isolated QA output.
- [x] Production build passed. Full streaming, render quality and longer performance checks are part of Phase 7.

### Phase 5 and 6 milestone

- [x] Added visible molded aero parts, two wheel designs, division liveries, adjustable stance, fictional plates and exhaust or EV rear trim. The showroom uses the same 3D model and parts as the active car.
- [x] Added per-car appearance ownership and purchase confirmation with transient preview, undo, reset, and stocked studio presets. Existing options and equipped looks carry forward.
- [x] Added five requirement-based divisions, division challenges and cosmetic rewards, a Championship calendar per division, standings, trophies, mastery, bounded event history, records, achievements and a career completion percentage.
- [x] Added save v6 with a previous-valid-save backup. Kept `kaze-gt` while renaming the visible model Kaze Nightjar. Also changed Ironclad's visible name to Ironclad 69 Valiant.
- [x] Wired the five-track procedural soundtrack, menu and garage themes, audio controls, track transitions, tunnel acoustics, ambience and event cues.
- [x] Added Events navigation, route previews, career detail views, dealership filters and cosmetic ownership labels. All 17 modes reached results and restarted in the accelerated Chrome sweep. A complete four-round series advanced and tallied points. Early termination no longer advances the series. Targeted skill runs and fresh-profile recovery passed the Phase 7 checks below.

### Phase 7 verification

**Production compatibility**

- `npm run build` passed. The automated browser served the production bundle under `/midnight-unlimited/` and loaded all twelve bundled environment images. The Pages workflow and dependency files are unchanged.
- The tests used isolated Chrome profiles and `?save=beyond-midnight-qa`. They verified the normal career key was absent throughout.
- Import through Settings restored the v1 example's owned car, paint, Stage 3 engine, distance, mph setting and custom acceleration key. V5 migration preserved credits, XP, owned cars, appearance, engine tier, multiple record keys and steering sensitivity. V6 purchase ownership survived reload and recovery from a corrupt primary. An invalid import left the current career intact. The Settings JSON export and Photo Mode PNG download both worked.

**Vehicles, controls and economy**

- All 24 cars rendered in both Dealership and Garage. Each received the same multi-part preview, including a plate, wheel design, body parts, ride height, headlight color and underglow. The preview left the stored look unchanged. The model cache held at most four cars.
- Real browser keyboard events tested acceleration, steering and braking in all 24. Grip, Balanced and Drift entered and recovered from Shift drift. W/Q, E, Shift, Space, C, V, R and Escape were exercised. Repeated restarts preserved the selected route seed. A 0.28-second tap at 101, 162 and 227 km/h moved the starter 3.49–3.54 m in Casual and 3.84–3.91 m in Arcade after settling. The sensitivity test produced ordered changes at 55%, 145% and 195%.
- Verified cosmetic confirmation, a one-time credit deduction, undo, equipped and owned states, and re-equipping without a second charge. A division-locked vehicle was rejected and a high-division car already owned in the v5 fixture remained available. Zen grants zero career rewards even with a promotion waiting to be claimed.

**Modes and opponents**

- All 17 modes reached a result in production Chrome, paused without advancing time, resumed and restarted. Targeted winning runs cleared all 10 Checkpoint Rush markers, scored 30/30 in Precision, scored 10,236 in Gymkhana and completed all three Arcade objectives. Survival reached 120 seconds. Drag took both a timed launch and a jump start and ended correctly on timeout.
- A four-round series progressed through 10, 20 and 30 points before the final. The result awarded the championship and closed the series. An early end left the series untouched. Elimination listed all six drivers, including drivers out of the running.
- Tested all six personalities and four AI levels in the browser. Mean speed at the measured circuit point rose from 58.9 m/s on Easy to 78.9 m/s on Expert. Sampled AI movement was continuous. Off, Low, Medium, High and Heavy averaged 0, 3, 6, 11.45 and 15.1 civilian cars on the seeded traffic route.
- Ten target routes were keyboard-driven. Final screenshots cover all twelve selectable routes. The run menu applied snow and Sunrise and the dynamic clock subsequently advanced to Daytime. Clear, Overcast, both rain levels, Fog and Snow rendered in the route checks.

**Streaming and audio**

- The production stress test sampled six locations from 2.5 to 150 km after placing the test car at each checkpoint. At the farther checkpoints the road held 851 samples and 10 of 11 chunks remained active. Adjacent asphalt edges agreed within 1 mm. The car could reverse to the retained-road boundary and stopped smoothly there.
- Chrome confirmed real audio signal on the Music bus, both track directions, play/pause, shuffle, repeat and Auto. Music and the three other mix sliders worked independently. Checked menu and paused playback, the garage theme, and export of the chosen audio settings.

**Frame timing at 1280 × 720**

Production Chrome, heavy rain in Kogane Neon District, Medium traffic, adaptive resolution disabled. The sample was 12 seconds on Medium and 9 seconds each on Low and High. CPU render submission and GPU render data are in milliseconds.

| Preset | Median FPS | Frame time, 95th percentile | Median CPU submit | Median GPU render | Draw calls at end |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 59.9 | 16.7 ms | 2.30 ms | 1.21 ms | 154 |
| Medium | 59.9 | 16.8 ms | 1.90 ms | 2.87 ms | 216 |
| High | 59.9 | 16.7 ms | 2.00 ms | 4.14 ms | 207 |

Medium's slowest measured frame was 33.3 ms. Low used 55,348 triangles and 36 textures at the last sample. Medium used 86,292 triangles and 38 textures, and High used 93,378 triangles and 38 textures. Draw calls vary with scenery and which objects fall within the camera's view. The source JSON includes percentile GPU timings, browser memory counters and resource snapshots.

**Verification boundaries**

Chrome was the browser used for this pass. Safari, Firefox and physical gamepad play remain unverified. Browser keyboard events and scripted drivers were both used. The 150 km result is a chunk and geometry stress test with placed checkpoints. The real-time soak is reported separately.

**Real-time streaming soak**

Headless Chrome 158 reported Apple M6 Metal rendering with direct GPU timer queries. A five-minute Medium drive covered 16.45 km. All ten 30-second samples reported about 60 FPS, 10 active chunks out of 11 and 38 GPU textures. Sampled JavaScript heap fluctuated between 15.0 and 21.5 MB. Tracked geometries increased from 152 to 193 as more scenery appeared, then reached 197 by the final 150 km stress checkpoint. Road samples stayed between 652 and 1,052 during the real-time drive. The browser reported no exceptions or shader errors.

**Career and capture sign-off**

- Tested each division's displayed rank and purchase requirements. A Legend-level fixture selected the Rookie series, carried it through an export and import, then won the Rookie trophy. The four results accumulated 25.3 km of mastery distance and four finishes. The Crown Run challenge stayed locked during the Rookie series.
- Saved 116 screenshots in `~/Downloads/Midnight Unlimited Beyond Midnight QA/`. The folder contains 12 landscapes, 24 Garage vehicle previews, 24 Dealership vehicle views, 34 mode HUD and result views, and 22 interface and test views. Contact sheets and the raw performance JSON are alongside them. The copied file set and sizes match the QA originals.
- Production build and `git diff --check` are clean. The tested feature set is local on `v1.2-expansion`, based on checkpoint `1b76f6f`.

**Remaining limits**

- Safari, Firefox, physical gamepads and a hands-on audio mix review remain unverified. The audio test confirmed output and controls in Chrome. The fleet audit checked each vehicle's default model and one expanded cosmetic configuration. It did not exhaustively render every option combination.
- Roads stream forward with a bounded reverse window, and rivals use road-relative lanes. Five division calendars and trophies are available. The roster rotates driver cars and styles across calendars, while the named rival ladder supplies separate opponents.

## Limit Break v1.3.0 integration

The combined game is staged on `v1.3-integration`, with the visual merge commit
pending owner approval. The original worktrees remain on `v1.3-gameplay` at `5d83b4b`
and `v1.3-visuals` at `12832b1`. See [handoff section 13](HANDOFF.md#13-limit-break-integration)
for both contributions, the three conflict resolutions and the save format.

### Automated and browser verification

- The 23 original gameplay assertions passed after rebuilding the recovered test against
  the integrated source. These cover hit cooldowns, repeat hits, severity and damage caps,
  recovery and resets, AI recovery, and a 30-minute model-only simulation.
- Chrome covered all 17 modes through the real menu. Most driving used the built-in
  test driver and the real 120 Hz simulation. The disablement tests applied hits through
  the existing integrity model, then ran the game loop and real results UI. They checked
  the HUD, one finish event, one disabled event, unchanged score and rewards after
  termination, a 100% restart, and the return-to-menu control. A separate physics test
  caused a real wall impact, which produced one damage event, camera impulse and rumble
  request. It verified the zero-shake setting and the critical warning in Minimal HUD.
- Championship recorded zero points and a DNF history entry, then advanced to a repaired
  car. The race result carries the final classification. Disabled career history
  entries retain the outcome when saved. Championship finish awards and points are zero for
  a DNF, and credits earned while driving still appear in the run total.
- Fixture saves v1–v8, a corrupt primary slot with a usable backup, and a newer unsupported
  save passed. The suite checked career values, owned car and equipped upgrade, trophy,
  Championship points, records, key binding, graphics and audio, v7 integrity stats,
  and the intro and new preferences. Invalid and reserved preview URLs left the normal
  career, backup and legacy intro keys untouched in the isolated browser.
- Custom Run dropdowns reached the engine. The same scripted hit removed 0, 22.1, 28.0
  and 32.2 points in Off, Light, Standard and Heavy. Recovery was disabled or started
  at about 14.0, 10.0 and 6.0 seconds for Off, Slow, Standard and Fast in the Arcade
  fixture. The save and reload checks also covered traffic, weather, time of day,
  the dynamic clock and the driving difficulty override.
- A controlled Endless Drive earned two clean sections, 500 clean-driving points,
  a 20-credit flawless bonus and a new 2.54 km clean-streak record.
- Chrome loaded all 12 routes across the six weather choices and five time-of-day
  profiles. It checked keyboard acceleration and nitro, the five studios, seven views,
  click-to-inspect hotspots, keyboard orbit, paint-equipping, dealership class filter
  and sort, model comparison, the intro skip/replay/preference, and the 375 px Garage.
  All four Photo Mode presets rendered. The cinema PNG downloaded at 1280 × 536.
- TypeScript and the Vite production build passed. The production Chrome smoke test
  opened the app at `/midnight-unlimited/`, loaded its prefixed JavaScript and event
  preview images, and started a drive.

### Mode coverage

Normal results include ordinary finishes and losses against the mode's target.
Recovery was observed through a clean fixed-step drive in 16 modes. Drag Race
finished before its default repair delay in the test drive.

| Mode | Ordinary result observed | Disabled result observed |
| --- | --- | --- |
| Endless Drive | Drive completed | Vehicle disabled |
| Drift Session | Timed result, drift target missed | Vehicle disabled |
| Time Attack | Target met | DNF |
| Stunt Run | Target met | Vehicle disabled |
| Zen Drive | Drive completed, zero credits and XP | Vehicle disabled |
| AI Sprint Race | Won | DNF, P4 of 4 |
| Custom Run | Drive completed | Vehicle disabled |
| Circuit Racing | Victory | DNF |
| Elimination | Last car running | DNF |
| Drag Race | Win light | DNF |
| Checkpoint Rush | Checkpoints cleared | Vehicle disabled |
| Precision Challenge | Gates scored, target missed | Vehicle disabled |
| Gymkhana | Time up | Vehicle disabled |
| Survival Arena | Survivor, 79% integrity | Wrecked |
| Arcade Challenge | One of three objectives met | Vehicle disabled |
| Rival Battles | Static beaten | DNF |
| Championship | Round 1 P1 | Round 1 DNF, zero points, next round |

### Vehicle coverage

Every row passed the live dealership render, correct clean appearance, Light,
Moderate, Heavy and Critical damage, lamp and smoke transitions, restoration to
100%, and unchanged wheel positions.

| Vehicle | Result | Vehicle | Result |
| --- | --- | --- | --- |
| Kaze Nightjar | Pass | Brigand Fastback | Pass |
| Hachi S-Touge | Pass | Warhound V8 | Pass |
| Volante R12 | Pass | Solace Grand Coupe | Pass |
| Ironclad 69 Valiant | Pass | Kestrel 600S | Pass |
| Vesper RS | Pass | Furia V10 | Pass |
| Meridian Z | Pass | Revenant TR | Pass |
| Nocturne GT | Pass | Helion HX | Pass |
| Ion R9 | Pass | Lumen Zero | Pass |
| Raiden Kai | Pass | Bastion XR | Pass |
| Shiden Four | Pass | Strix R | Pass |
| Vela Spyder | Pass | Aether Concept | Pass |
| Tsubame GS | Pass | Chrono 84 | Pass |

QA images and JSON reports are in `~/Downloads/Midnight Limit Break QA/integration/`.
`modes/` contains HUD, normal finishes and disabled outcomes. `visuals/` contains
the individual dealership and damage captures, routes, studio, Photo Mode and
mobile captures. `saves/` contains the critical HUD capture, and `production/`
contains the prefixed run capture.

### Performance and stability

Apple M6, 24 GB, Chrome using Apple Metal WebGL, 1280 × 720 at pixel ratio 1.
Each scenario had a 4.5-second warm-up and a 12-second sample. The two damaged
scenarios used the same rainy city seed with civilian traffic off for an unobstructed
comparison of the car effects. Photo Mode was redrawn continuously to sample active
editing. It normally redraws on demand.

| Scenario | FPS | Frame time p95 | CPU submission median | GPU median | Draw calls at sampled start → end |
| --- | ---: | ---: | ---: | ---: | ---: |
| Medium, heavy-rain city, nearly healthy | 59.92 | 16.70 ms | 1.40 ms | 3.24 ms | 220 → 220 |
| Medium, heavy-rain city, critical at 12% | 60.00 | 16.70 ms | 1.50 ms | 3.11 ms | 183 → 184 |
| Medium, heavy-rain city, repairing from 12% to 26% | 60.00 | 16.70 ms | 1.90 ms | 3.02 ms | 183 → 184 |
| Medium, circuit with five AI rivals | 60.00 | 16.80 ms | 1.70 ms | 2.80 ms | 144 → 152 |
| Low, heavy-rain city | 60.00 | 16.70 ms | 2.40 ms | 1.11 ms | 162 → 150 |
| High, heavy-rain city | 60.00 | 16.70 ms | 1.70 ms | 5.02 ms | 254 → 215 |
| Medium, active Photo Mode redraw | 60.00 | 16.70 ms | 2.00 ms | 3.59 ms | 218 → 218 |

After 72 repeated menu, vehicle, studio and restart cycles, all three passes ended
with 301 live geometries, 56 textures, four cached vehicle models and five cached
studio architectures. Smoke uses the existing particle storage, reuses an emission
object, and adds zero dedicated meshes or draw calls.

The five-minute Medium Endless Drive in heavy rain covered 16.50 km and stayed
between 59.99 and 60.01 FPS at the minute samples. Ten chunks remained active out
of the 11-chunk pool. Road samples stayed within 702–1,052 and textures stayed at
56. JavaScript heap samples ranged from 57.2 to 62.8 MiB. Renderer geometry
registrations rose from 323 to 337 as the drive exposed more scenery. The chunk
pool and its buffer storage stayed bounded, and the geometry count had yet to
plateau in this five-minute test. The timings and capture are in `performance/`.

### Final layout pass and coverage limits

- The combined Championship statistics initially pushed the title above the
  desktop results viewport when keyboard focus moved to Next Round. The updated
  results keep the heading visible and use wider stat columns. The last Chrome
  pass verified an unscrolled heading at 1280 × 720 and 375 × 812 and used Next Round
  to start a repaired car. The narrow results panel scrolls vertically when needed.
  The final captures are in `layout/`.
- Safari's driver reported that Allow Remote Automation was disabled, so Safari
  gameplay remains unverified. There was no Firefox installation or cached
  Firefox test browser. Gamepad command emission was checked in Chrome, with
  physical rumble and listening tests outside this pass.
- The vehicle damage treatment uses shader shading and the original body meshes.
  Photo edge defocus is a screen-space approximation and exported dimensions
  depend on the active render resolution. Mobile checks cover the layout and UI.
- The staged merge awaits the owner's decision. The recorded test runs used
  isolated browser contexts and preview slots at local URLs.
