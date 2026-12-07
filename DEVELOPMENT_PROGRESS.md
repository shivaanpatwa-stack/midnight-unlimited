# MIDNIGHT // UNLIMITED development progress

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
