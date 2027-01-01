# Credits and licences

Every third-party file in the game is listed here. Only CC0, CC-BY, OFL and MIT/permissive
licences are allowed; nothing NonCommercial, NoDerivatives or unclear.
External art and audio assets are also logged with source URL and changes in `assets-src/manifest.json`.

## Shipped in the game

| Item | Author | Licence | Source | Used for |
| --- | --- | --- | --- | --- |
| Chakra Petch (Latin, weights 500/600/700) | The Chakra Petch Project Authors | SIL OFL 1.1 | npm `@fontsource/chakra-petch` 5.3.1 (github.com/m4rc1e/Chakra-Petch) | Display type |
| JetBrains Mono (Latin, weights 400/500) | The JetBrains Mono Project Authors | SIL OFL 1.1 | npm `@fontsource/jetbrains-mono` 5.3.1 (github.com/JetBrains/JetBrainsMono) | Terminal and data type |
| three.js r187 | three.js authors | MIT | npm `three` 0.187.0 | 3D rendering |

Licence texts ship in every build under `licenses/`.

## Made for this project (MIT, see [LICENSE](../LICENSE))

- All textures in the boot corridor (`src/world/kit/procedural-textures.ts`): drawn in code.
- All interface sounds (`src/engine/ui-sound.ts`): synthesized in code.
- All Hideout sound and music (`src/engine/audio.ts`, `src/world/locations/hideout/soundscape.ts`):
  room tones, hums, drips, footsteps, doors, the reverb's impulse response and the generative
  ambient score are all synthesized in code. No recordings, samples or audio files.
- All Data Center and Security Facility sound and music (`src/world/locations/datacenter/`, `security/`): the same way.
- All Hideout, Data Center and Security Facility geometry and lighting (`tools/blender/hideout.py`, `datacenter.py`, `security.py`):
  modelled and baked by script. The Data Center's signs and screens are drawn in code.
- The Network District's geometry, light, signs, rain, sound and music (`tools/blender/network.py`, `src/world/locations/network/`): the same way.
- The Mainframe's geometry, light, signs, sound and music (`tools/blender/mainframe.py`, `src/world/locations/mainframe/`): the same way.
- All surface textures (`src/world/kit/surface-textures.ts`): drawn in code.
- Favicon (`public/icons/favicon.ico`).

## Development tools (not shipped)

Vite, TypeScript, ESLint, Vitest, Playwright, Blender 5.3.1 (bpy, used headless for baking; GPL,
the tool only — baked output belongs to the project).

## External assets

None.
