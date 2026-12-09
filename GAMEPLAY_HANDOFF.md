# MIDNIGHT // UNLIMITED v1.3 — Gameplay handoff (branch `v1.3-gameplay`)

Vehicle integrity (damage), recovery, clean-driving streaks and mode integration.
All work is **uncommitted** in the `midnight-gameplay` worktree for review.
`npm run build` passes. Separate from `HANDOFF.md`, which was not edited.

---

## 1. What the player sees

- Every event starts at **100 %** integrity.
- Collisions take integrity away depending on how hard the hit is (relative speed into the
  contact), what was hit, and whether you keep hitting things.
- Five stages plus the disabled state:

  | Integrity | Stage | Effect |
  |---|---|---|
  | 80–100 | Healthy | none |
  | 60–79 | Light | light scratches |
  | 40–59 | Moderate | dents, small loss of power and grip, starting below 60 % |
  | 20–39 | Heavy | one headlamp flickers, light bonnet smoke, warnings |
  | 1–19 | Critical | one headlamp out, the other flickering, tail lamps flicker, more smoke, a clear "Critical" warning |
  | 0 | Disabled | the run ends at once with a "Vehicle disabled" / "DNF" result |

  The maximum performance loss is 15 % power and 10 % grip (60 % less on Casual). Steering response is never changed.
- **Recovery:**
  - Starts after about 10 s with no damage (7 s on Casual, 12 s on Expert).
  - Ramps up over 2 s.
  - Is slower the more damaged the car is.
  - Only happens while the car is moving (Zen is the exception).
  - Any damaging contact interrupts it.
- **HUD:** a small integrity meter at the bottom centre (`src/ui/DamageIndicator.ts`). It shows:
  - the percentage, the stage and a coloured bar
  - a status line (critical warning, "Recovering +x %/s", "Clean driving · repairs start N %", clean streak)
  - a brief "−N %" flash when hit

  It is hidden when damage is off, the HUD is hidden, or HUD mode is minimal. It respects reduced motion.
- **Feedback:** each damaging hit gives a camera bump scaled to the hit and controller rumble (if supported).
- **Clean-driving streak:** every 1 km without a damaging hit is a "section". In Endless and Custom
  this pays a score bonus of 200, then 300 … up to 700 per section, with a popup. The best clean streak is a personal record.
- **Flawless bonus:** a completed run with 0 collisions, at least 30 s long, earns +12 % credits (at most 1,500).
- **Results:** Integrity and Collisions rows, plus Clean streak, and the Flawless bonus when earned.
- **New stats** (save v7): `bestCleanStreak` and `vehiclesDisabled`.

## 2. Anti-frustration and anti-exploit rules

| Problem | Protection |
|---|---|
| A contact that lasts many physics steps | Each source (each AI car, left wall, right wall, obstacles) has a 0.6 s cooldown. Inside it, only a *harder* hit (more than 2 m/s harder) adds the *difference*. Tested: 50 identical hits in one frame cost exactly one hit. |
| Scrapes and drift kisses | No damage below 3.5 m/s impact (4.5 on Casual). |
| Pile-ups | Leaky budget of at most 38 integrity per second. Each hit is capped at 28. |
| One-shot wipe-out | A single hit from above 22 % cannot disable the car; it leaves at least 1 %. |
| Repeated contact | Hits within 3 s stack a multiplier: +12 % each, up to ×1.5. |
| Spawn, start and reset overlap | 1.5 s grace at the start, 2 s after a reset. No damage during the countdown or while the reset ghost is active. |
| Jumps and landings | No wall damage while airborne or for 0.6 s after touchdown. Landings themselves never damage. |
| Reset exploit | Resetting the car does **not** heal; it restarts the recovery wait. |
| Pause or menu exploit | Recovery only runs in the fixed simulation step, so nothing happens while paused, in menus or on results. |
| Parking to heal | Recovery needs the car to be moving (over 8 m/s), except in Zen. |
| After the run ends | A disabled car takes no hits and earns nothing further. `disableVehicle()` is guarded so the run ends exactly once. |

## 3. Balancing tables

Damage per hit = `curveA × (impact − threshold)^curveP × scales`. Arcade values, measured:

| Impact (m/s) | 4 | 5 | 7 | 9 | 11 | 14 | 17 | 22 | 28+ |
|---|---|---|---|---|---|---|---|---|---|
| Category | minor | minor | light | light | moderate | moderate | major | major | major |
| Damage | 0.1 | 0.6 | 2.0 | 3.8 | 5.8 | 9.4 | 13.3 | 20.8 | 28 (cap) |

Difficulty presets (`DAMAGE_DIFFICULTY` in `DamageConfig.ts`):

| | Casual | Arcade | Expert |
|---|---|---|---|
| Damage scale | ×0.55 | ×1 | ×1.3 |
| Threshold | 4.5 m/s | 3.5 | 3.0 |
| Max per hit / per second | 18 / 26 | 28 / 38 | 34 / 45 |
| Last-chance level | 18 % | 22 % | 26 % |
| Recovery wait / rate | 7 s / 4 %/s | 10 s / 2.4 %/s | 12 s / 1.6 %/s |
| Performance loss | ×0.6 | ×1 | ×1 |

Measured in the live game:
- **Two identical wall slams:**
  - Casual: 87 % → 80 %, fully repaired after 16 s.
  - Arcade: 75 % → 60 %, fully repaired after 29 s.
  - Expert: 66 % → 44 %, fully repaired after 72 s.
- **15 minutes of Endless on autopilot with normal traffic:**
  - Never disabled.
  - Lowest point 56 %.
  - 21 collisions and 40 clean sections.

## 4. Mode behaviour

| Mode | Behaviour when disabled / special rules |
|---|---|
| Endless, Custom | Run ends with "Vehicle disabled"; distance and score are kept and recorded. Clean-section bonuses apply. |
| Drift | Ends with "Vehicle disabled"; banked drift points are kept. Wall damage ×0.8 and threshold +0.5, so drift kisses are free. |
| Stunt | Banked airtime is kept. Wall damage ×0.85. Jumps and landings are never punished. |
| Zen | Damage ×0.4; recovery after at most 5 s, ×2 rate, even while stopped. |
| Time Attack, Sprint, Circuit, Elimination, Drag, Rival | **DNF**: classified last, no win, no consolation credits for Rival. |
| Championship | DNF gives 0 points, "DNF" in history, 0 credits and 60 XP. The round still advances with no state corruption. The next round starts at 100 %. |
| Checkpoint, Precision, Gymkhana, Arcade | Ends with a "Vehicle disabled" title and is not counted as a success. Cones in Precision and Gymkhana are ×0.4. |
| Survival | Uses **only** this integrity system; the old separate hull was removed. Hazards are scaled by event difficulty. Repair pickups add +30. Stalling drains 11 %/s. "Wrecked" at 0. |

Drift and Stunt runs count as a success when disabled if their target was already met.

## 5. Custom Run options

On the Events → Custom Run screen there are two new dropdowns:
- **Vehicle damage:** Off, Light, Standard or Heavy.
- **Damage recovery:** Off, Slow, Standard or Fast. Hidden when damage is Off.

"Standard" follows the driving difficulty in Settings. The choice is passed in `SessionOptions.damage` and kept when you restart.

## 6. AI integrity

Rivals have their own lightweight integrity (`AiIntegrity.ts`):
- Hits from the player or traffic reduce it, with a 0.5 s cooldown.
- It never goes below 30 % and they are **never disabled**, so races can't be abandoned or end up with broken positions.
- Pace drops by at most 6 % at 30 %.
- They recover after 6 s.

Tested: ramming a rival four times took it to 76 %; it recovered, and all three rivals still finished.

## 7. Public interface for other systems (Codex UI)

Read-only, through the engine API boundary:

```ts
engine.getDamage(): Readonly<DamageSnapshot>   // src/game/damage/DamageTypes.ts
```

Main `DamageSnapshot` fields:
- `enabled`, `integrity` (0–100, raw)
- `severity`, `critical`, `disabled`
- `recovering`, `recoveryProgress` (0–1 progress of the wait, or 1 while recovering), `recoveryRate`
- `lastImpact`, `lastImpactCategory`, `lastImpactSource`, `timeSinceImpact`, `impactFlash`
- `scratchIntensity`, `dentIntensity`, `smokeIntensity` (0–1)
- `lights { headLeft, headRight, tail }`, each `'ok' | 'flicker' | 'broken'`
- `performance { power, grip }`
- `collisions`, `damageTaken`, `recovered`, `minIntegrity`
- `clean { distance, time, sections, best }`

Use `displayIntegrity(raw)` and `SEVERITY_LABELS` for display.

Events (`engine.events`, typed in `DamageEvents`):

| Event | Payload |
|---|---|
| `damage:impact` | `{ amount, integrity, category, source, impact, side }` |
| `damage:change` | `{ integrity, severity }`, whole-number changes only |
| `damage:severity` | `{ severity, prev }` |
| `damage:recovery-start` / `damage:recovery-interrupt` | `{ integrity }` |
| `vehicle:disabled` | `{ mode, distance, elapsed }` |
| `streak:section` | `{ sections, distance, bonus }` |

Results: `RunResult.disabled?: boolean`, plus `RunResult.damage?: RunDamageSummary`, which has:
- `enabled`, `final`, `lowest`
- `collisions`, `damageTaken`, `recovered`
- `bestClean`, `flawlessBonus`

## 8. Files

**New (isolated):**
- `src/game/damage/`:
  - `DamageTypes.ts`: the interface
  - `DamageConfig.ts`: all tuning
  - `VehicleIntegrity.ts`: the model, with no per-step allocation
  - `AiIntegrity.ts`
  - `index.ts`
- `src/effects/DamageSmoke.ts`
- `src/ui/DamageIndicator.ts` and `DamageIndicator.css`
- `GAMEPLAY_HANDOFF.md`

**Shared files touched (smallest possible changes):**

| File | Change |
|---|---|
| `src/core/EventBus.ts` | `GameEvents extends DamageEvents` (1 import + 1 line) |
| `src/game/EngineAPI.ts` | `SessionOptions.damage`, `getDamage()` |
| `src/game/Run.ts` | `RunResult.disabled`, `RunResult.damage`, `RunDamageSummary` |
| `src/game/Modes.ts` | `ModeContext` damage fields; DNF titles and handling; Championship DNF; Survival now uses the shared integrity; Rival gives no consolation reward on DNF |
| `src/game/Game.ts` | Integration: wall, traffic and obstacle hits; stepping; disable; results; lamp flicker; smoke; landing grace; clean-section bonus |
| `src/physics/VehiclePhysics.ts` | `damagePower` and `damageGrip` multipliers (default 1 = unchanged handling) |
| `src/traffic/TrafficManager.ts` | Rival AI integrity; `TrafficCollision` gains `nx`/`nz` |
| `src/input/InputManager.ts` | `rumble()` for gamepads |
| `src/game/Scoring.ts` | `bonus(points)` |
| `src/persistence/Storage.ts` | **VERSION 6 → 7**; two new stats (old saves migrate with 0) |
| `src/main.ts` | Mounts `DamageIndicator` (2 lines) |
| `src/ui/MenuScreens.ts`, `src/ui/Menus.ts` | Custom Run dropdowns and one Integrity row on the simple results path (~18 lines) |

## 9. Likely merge conflicts with the Codex visual/UI branch

- **`Storage.ts` VERSION.** If Codex also bumps it, take the higher number and keep both sets of defaults.
- **`Menus.ts` / `MenuScreens.ts`.** If the Custom Run panel or the results page was redesigned, re-add the
  two `select(...)` calls and the `damage` / `recovery` state. That is the only UI logic here.
- **`main.ts`.** Keep `new DamageIndicator(game, app)` after the HUD mount.
- **`Game.ts` render section.** The lamp flicker and `damageSmoke.update` sit just after `effects.updateCar`.
- **Restyling the indicator.** `DamageIndicator.css` uses existing tokens (`--hud-scrim`, `--ink`, `--muted`,
  `--line-strong`, `--mono`, `--display`) and `data-severity` attributes. It can be restyled freely without touching logic.

## 10. Testing done

- **Type check and build:** `npm run build` passes; `git diff --check` is clean.
- **Logic tests:** 23 checks on `VehicleIntegrity` / `AiIntegrity`, bundled to a scratch folder and run with node. All pass. They cover:
  - per-frame dedup and escalation
  - scrapes
  - gradual repeated contact
  - per-hit cap, budget and last chance
  - a disabled car taking no further hits
  - recovery wait, rate and interruption
  - no recovery when parked or paused
  - critical cars recovering slower than lightly damaged ones
  - difficulty comparison
  - Custom off, light, heavy and recovery options
  - grace period
  - obstacles and survival
  - AI floor and recovery
  - a 30-minute simulated Endless run
- **Live game:** on `127.0.0.1:5188` with isolated `?save=test-v13` and `?save=test-v13-mig` slots. The real save was never touched.
  - Real wall slams and rival rams.
  - All 17 modes forced to disabled: each ended exactly once with the right title or DNF, and no errors.
  - Championship DNF progression across 2 rounds; the next round starts at 100 %.
  - Pausing freezes recovery.
  - The restart button gives a repaired car.
  - Custom Run dropdowns work through the real menu.
  - The v6 → v7 save migration keeps credits, records and settings.
  - Stunt jump-spam produced no damage.
  - 15 minutes of Endless.
  - Screenshots checked: the HUD meter, subtle grey smoke, and the disabled result screen.

## 11. Known limitations

- No visual dent or scratch geometry on the car body yet. `scratchIntensity` and `dentIntensity` are exposed for
  the visual branch; lamps and smoke are already done.
- The clean-section score bonus applies only in Endless and Custom, to avoid changing other modes' balance.
- The landing grace (0.6 s) also forgives a genuine wall hit right after a jump. This is deliberate, in favour of the player.
- Balancing was tuned with scripted and autopilot driving; a human play-test pass is recommended, especially for Expert.
