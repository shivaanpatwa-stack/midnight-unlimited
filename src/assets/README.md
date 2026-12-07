# Assets and licences

Phase 1 ships **no third-party assets**. Everything you see and hear is generated in code:

| What | Where | Licence |
|---|---|---|
| Road, neon, sign, skyline, mountain, glow textures | `src/world/Textures.ts` (canvas) | Original, project-owned |
| Buildings, neon signs, sky | GLSL in `src/world/Materials.ts`, `src/world/Sky.ts` | Original, project-owned |
| Cars and traffic | `src/vehicles/VehicleBuilder.ts` (procedural geometry) | Original, project-owned |
| Audio | `src/audio/AudioEngine.ts` (Web Audio synthesis) | Original, project-owned |

## Adding GLB/GLTF car models
1. Only use models with a licence that allows redistribution in a web game (e.g. CC0, CC-BY with credit).
2. Put the file in `public/models/` (body only, no wheels — the procedural wheels/lights stay).
3. Add `model: { url: 'models/name.glb', scale, rotationY, yOffset, license: '...' }` to the `VehicleDef`.
4. Add a row to this table with source URL, author and licence.
If loading fails, the procedural body is used automatically.
