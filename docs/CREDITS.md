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

- **The places** (the Hideout, the Data Center, the Security Facility, the Network District, the Mainframe): geometry and baked light, modelled by script (`tools/blender/`).
- **Every texture, sign, screen and picture on a wall:** drawn in code (`src/world/kit/`, `src/world/locations/*/signs.ts`).
- **Every sound and all music:** synthesized in code while the game runs (`src/engine/audio.ts`, `ui-sound.ts`, `src/world/locations/*/soundscape.ts`). There are no recordings, samples or audio files.
- **NeonOS,** the simulated Linux: written for the game. Its output was compared with recordings of the real tools (`tests/unit/fixtures/`); none of their code is in it.
- **Texts, names and the story.**
- Favicon (`public/icons/favicon.ico`) and the pictures of the game (`public/media/`).

## Development tools (not shipped)

Vite, TypeScript, ESLint, Vitest, Playwright, Blender 5.3.1 (bpy, used headless for baking; GPL,
the tool only — baked output belongs to the project).

## External assets

None.
