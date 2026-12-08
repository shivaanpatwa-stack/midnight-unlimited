# Assets and licenses

MIDNIGHT // UNLIMITED uses original geometry, textures and synthesized audio. The browser loads no third-party models, recorded sounds, fonts or image files. The mode selector uses seven local WebP captures from the game.

| Asset | Source | License |
| --- | --- | --- |
| Fictional cars, wheels, garage fixtures, liveries and decals | `src/vehicles/VehicleBuilder.ts`, `BodyGen.ts`, `CarParts.ts` and `src/game/GarageStage.ts` | Original project assets |
| Car light, grille, vent, carbon-fibre, plate and contact-shadow textures | `src/vehicles/CarTextures.ts` (canvas-generated) | Original project assets |
| Asphalt, signs, skyline, mountain bands, glow and reflections | `src/world/Textures.ts`, `src/world/Materials.ts` and `src/world/Sky.ts` | Original project assets |
| Mode previews | `public/previews/` (captured from the original procedural roads and cars; the ten v1.2 mode previews were captured in-game on 2026-12-08 and converted to WebP) | Original project assets |
| Engine, tire, wind, rain, nitro and impact audio | `src/audio/AudioEngine.ts` | Original Web Audio synthesis |

If a future vehicle uses a redistributed GLB/GLTF, bundle the body model in `public/models/`, add its source, author and license here, and set the matching `VehicleDef.model` entry. The model loader retains the procedural fallback if the asset fails to load.

v1.1 note: no third-party car models were added. Free, legally reusable GLB cars were either low-poly kits or replicas of real brands. None supported the game's customization system, so the cars stay fully procedural.
