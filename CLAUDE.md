# MIDNIGHT // UNLIMITED — project rules for Claude (same as AGENTS.md)

Browser night-racing game. Three.js + TypeScript + Vite + Rapier. Read `HANDOFF.md` first.

## Commands
- `npm run dev` — dev server
- `npm run build` — type check (`tsc`) + production build to `dist/` (must pass before committing)

## Architecture rules
1. **Engine API boundary**: UI, progression, events and other game-layer code talk to the
   engine only through `MidnightEngine` (`src/game/EngineAPI.ts`) and `engine.events`
   (`src/core/EventBus.ts`). Extend the interface instead of reaching into internals.
2. **Coordinates**: simulation uses ABSOLUTE float64 coordinates; rendering uses
   absolute − `game.origin` (floating origin). Never store render-space positions long-term
   unless you also handle `shiftOrigin`. Road frame: forward `(sin h, 0, cos h)`,
   right `(-cos h, 0, sin h)`, lateral `d > 0` = right.
3. **Determinism**: all procedural generation uses `src/core/rng.ts` seeded from the session
   seed. No `Math.random()` in world generation.
4. **Fixed timestep**: gameplay simulation runs in `Game.fixedStep` at 120 Hz. Rendering
   interpolates. Do not put gameplay logic in render code.
5. **No per-frame allocation** in hot paths (physics, traffic, chunks, effects, camera).
   Reuse vectors; use the existing pools (chunks, particles, skid marks, traffic).
6. **Bounded memory**: anything that grows with distance must be pooled or pruned.
7. **Data-driven content**: vehicles in `VehicleDefs.ts`, biomes in `Biomes.ts`,
   graphics presets in `Settings.ts`, customization in `Customization.ts`.
8. **Persistence** only through `src/persistence/Storage.ts`; bump `VERSION` on format changes.
9. **Assets**: no unlicensed or hot-linked assets. Bundle locally under `public/` and document
   the licence in `src/assets/README.md`. Procedural fallbacks must keep working.
10. **Visual direction**: Midnight by default with optional daylight settings, controlled bloom (bright emitters only), road always
    clearly readable. Avoid neon everywhere.
11. Keep files in their system folder (`core, input, game, camera, physics, vehicles, world,
    traffic, effects, audio, ui, persistence`).
12. Do not push to GitHub or deploy without the owner's approval.
