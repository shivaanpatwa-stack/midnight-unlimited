# MIDNIGHT // UNLIMITED

An endless night racing game that runs in the browser. Built with Three.js, TypeScript,
Vite and Rapier. Everything (road, cities, cars, sound) is generated in code, so there is no
server, no account and nothing to download beyond the page.

## Play locally
```bash
npm install
npm run dev      # then open http://localhost:5173
```

## Controls

| Key | Action |
|---|---|
| ↑ Up Arrow | Accelerate |
| ↓ Down Arrow | Brake / reverse |
| ← → Arrows | Steer |
| Shift | Handbrake / drift |
| E | Nitro boost |
| Space | Jump |
| C | Change camera |
| V | Look behind |
| R | Reset vehicle |
| Esc | Pause (remap keys in the pause menu) |

Keys can be combined freely, e.g. hold ↑ + ← + Shift to drift, tap E for nitro mid-slide.
A gamepad also works (triggers to drive, left stick to steer).

Tips: hold Shift while steering at speed to start a drift, keep the throttle on to hold the
angle, and pass close to traffic for near-miss bonuses. Press ` (backquote) or F3 for the
performance overlay.

## Build and deploy
```bash
npm run build    # type check + production build into dist/
```
Pushing to `main` runs `.github/workflows/deploy.yml`, which publishes `dist/` to GitHub
Pages at `https://<user>.github.io/midnight-unlimited/` (set Pages source to *GitHub Actions*).

## For developers
- `HANDOFF.md` — architecture, engine API, events, controls internals, limitations, roadmap.
- `AGENTS.md` / `CLAUDE.md` — rules for coding agents working in this repo.
- `src/assets/README.md` — asset licensing.
