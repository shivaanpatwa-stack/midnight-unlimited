# MIDNIGHT // UNLIMITED

A browser racing game set on an endless route through cities, mountain passes and coastal highways after dark. Race three AI rivals, run timed events, or take a quiet drive along the coast. Earn fictional credits and XP to build an eight-car collection and tune each car in a live 3D garage.

## Play locally

Use Node.js 22.12 or newer and a browser with WebGL 2.

```bash
npm ci
npm run dev
```

Open the local address printed by Vite. There are no accounts, servers, real-money purchases or external assets to load during play.

## Modes

| Mode | Objective |
| --- | --- |
| Endless Drive | Explore the changing highway and bank credits as you drive |
| Drift Session | Bank at least 2,500 drift points in 60 seconds |
| Time Attack | Cover 2.5 km in 65 seconds on a fixed city route |
| AI Sprint Race | Beat three rivals over 3 km on a closed expressway |
| Stunt Run | Land a total of five seconds of scored airtime in 75 seconds |
| Zen Drive | Drive the coast with no traffic, timer, or points |
| Custom Run | Choose an environment, weather, and traffic density |

Challenges grant a one-time credit bonus when you meet the target. You can replay them for ordinary event rewards. The Career tab tracks distance, high scores, records and achievements. The Dealership displays each car’s fictional price and required level.

The Garage lets you change paint and finish, wheel design and color, spoiler, front bumper, body kit, livery, door decal, tint, headlights and underglow. Parts apply in the garage and on the road. Engine, tires, nitro and weight reduction each have three purchasable tiers.

## Controls

| Keyboard | Gamepad | Action |
| --- | --- | --- |
| W / ↑ | RT | Accelerate |
| S / ↓ | LT | Brake or reverse |
| A D / ← → | Left stick | Steer |
| Shift | A / Cross | Handbrake and drift |
| E | B / Circle | Nitro |
| Space | Y / Triangle | Jump while moving |
| C | X / Square | Switch camera |
| V | Bumpers | Look behind |
| R | Back / Select | Reset car |
| Esc | Start | Pause or resume |
| F / Q | — | Shift up / down (manual transmission only) |

Open **Settings** to remap keys, adjust graphics or audio, show FPS or enable reduced motion. The backquote key or F3 shows the driving performance overlay. Drag the car, use the rotation buttons, or focus the preview and use arrow keys to look around the garage.

Pause a drive and open **Photo mode** to adjust orbit, height, distance, and lens. **Save PNG** captures the 3D view at the current render resolution. The game saves locally in your browser. **Settings → Export save** downloads a backup. **Import save** from the garage replaces the current save with that backup.

## Build and publish

```bash
npm run build
```

The build type-checks TypeScript and writes a static site to `dist/`. The existing GitHub Actions workflow publishes it under `/midnight-unlimited/` when the repository owner pushes to `main` and GitHub Pages uses GitHub Actions as its source. The game does not require a backend.

[Development progress](DEVELOPMENT_PROGRESS.md) · [Engine handoff](HANDOFF.md) · [Asset licenses](src/assets/README.md)
