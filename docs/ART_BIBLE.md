# ART BIBLE — NEON PROTOCOL

Every location, prop, screen and sound is checked against this document. When something here
conflicts with an asset, the asset changes.

Sources of truth in code: `src/ui/styles/tokens.css` (UI) and `src/world/kit/palette.ts` (world).

---

## 1. Pillars

1. **Neon under concrete.** Heavy, old, dark infrastructure; light is precious and comes from
   people's improvised fixes and from NEXUS's cold screens.
2. **Light tells you what to do.** Colour has meaning (section 2). A player who reads the colours
   knows where to go, what to use and what to fear.
3. **Every space has lived a life.** Rooms show who built them, who broke them and who lives
   there now. No room exists only to be walked through.
4. **Cheap to render, expensive to look at.** Quality comes from composition, baked light,
   believable materials and restraint, never from post-processing or polygon counts.

---

## 2. Colour

### Palette

| Role | Hex | Use | Never |
| --- | --- | --- | --- |
| Void | `#06080D` | fog far end, deepest shadow | flat black fills |
| Base | `#0A0D14` | concrete and steel in shadow | |
| Concrete | `#161A22` | lit concrete, mid-tones | |
| Steel | `#1D222C` | structure, frames | |
| **Cyan** `meaning: you / allies / usable` | `#22E3FF` | interactables, Null Sector tech, the player's UI, ECHO | NEXUS objects |
| **Magenta** `meaning: NEXUS / threat` | `#FF2E88` | NEXUS screens, seals, WARDEN, danger | anything the player owns |
| **Amber** `meaning: objective / warning` | `#FFB020` | objectives, hazard lamps, warm practical light | decoration with no meaning |
| Signal green | `#4DFFA6` | UI "OK" state only | world lighting |
| Text | `#D7E3F0` / dim `#7D8A9C` | UI text | |

### Rules

- **70 / 20 / 10.** About 70 % of any frame is dark neutrals, 20 % is lit mid-tones (warm or
  cool light on surfaces), at most 10 % is saturated accent.
- **One accent leads each view.** A frame may contain all three accents, but one dominates.
  In the Hideout it is amber; the cyan is a supporting cool fill; magenta is a rare intruder.
- **Colour is never the only signal.** Every colour meaning is also carried by a shape, icon,
  word or sound (accessibility, section 12.6).
- **Warm/cool split.** Practical light (bulbs, lamps) is warm amber, 2700 K feel. Screens and
  tech are cool cyan. NEXUS light is cold magenta-white. This split gives depth for free.

---

## 3. Lighting recipes

All static light is **baked in Blender** into lightmaps (lighting + ambient occlusion). Real-time
lights are only for things that move or change. Budgets per preset are in
`src/engine/quality.ts`.

### Recipe "Home" (Hideout)

| Layer | Source | Notes |
| --- | --- | --- |
| Key | warm practicals: caged bulbs, desk lamps, a string of work lights | baked; amber `#FFB020` → `#FFC870` |
| Fill | cyan spill from monitors and the holo-table | baked + emissive; low intensity |
| Accent | one magenta source per zone at most (a captured NEXUS screen) | emissive only |
| Ambient | very low blue bounce | baked indirect |
| Atmosphere | exponential fog `#0B0F17`, density 0.05–0.07; dust motes | |

**Exposure:** ACES filmic, exposure 1.0–1.1. Pure white only in light sources, never on surfaces.

### Other moods (for later acts)

| Location | Key | Fill | Fog |
| --- | --- | --- | --- |
| Data Center | cold white strips, half dead | blue server LEDs | dense, blue-grey |
| Security Facility | red alarm wash, pulsing | magenta NEXUS branding | thin, clean |
| Network District | multicolour signage | wet reflections (faked) | rain + haze |
| Mainframe | sterile white-gold | gold trims | almost none |

### Emissive intensity scale (linear, before tone mapping)

| Kind | Multiplier |
| --- | --- |
| Small LED / indicator | 3–5 |
| Neon tube, light strip | 1.2–2 |
| Screen content | 1.0–1.6 |
| Sign lettering | 1.5–2.5 |
| Hologram | 0.8–1.4 (additive) |

### Faked light (cheap and allowed everywhere)

- **Light pools:** additive decals on floors and walls under each practical.
- **Halos:** additive sprites on bright sources (replace bloom on Low and Medium).
- **Light cones:** additive, depth-faded cones for beams in dusty air; at most 4 per view.

---

## 4. Materials

Materials come from CC0 photo-scanned sets (section 14), downscaled per preset.

| Material | Source | Texel density (Low / High) | Roughness | Notes |
| --- | --- | --- | --- | --- |
| Bare concrete walls | Poly Haven `concrete_wall_008` | 128 / 256 px per metre | 0.85–0.95 | water stains from decals, not texture |
| Painted floor concrete | Poly Haven `painted_concrete_02` | 128 / 256 | 0.6–0.9 | worn walking paths via roughness/decal |
| Rough floor concrete | Poly Haven `brushed_concrete_2` | 128 / 256 | 0.8–0.95 | |
| Rusty sheet metal | Poly Haven `rusty_metal_03` | 128 / 256 | 0.5–0.9 | doors, panels, old housings |
| Painted steel | flat colour + edge wear (code) | — | 0.4–0.6 | NEXUS hardware is glossier (0.25) |
| Rubber, cable | flat `#0C0E12` | — | 0.9 | |
| Glass, screens | emissive texture + thin frame | — | 0.1 | no real-time reflections |
| Hologram | custom shader (section 9) | — | — | |

Rules:
- **Max texture size:** 512 px on Low, 1024 px on Medium and High (plan section 8).
- **Low preset** uses Lambert + lightmap + albedo (no normal maps); **High** adds normal maps on
  hero props only.
- **No tiling visible from eye height.** Every large surface is broken up with decals, trims or
  props within 4 m.

---

## 5. Shape, scale and proportion

- **Units:** 1 unit = 1 metre. Eye height 1.65 m. Doors 1.0 × 2.1 m; blast doors 2.4 × 2.6 m.
  Corridors 2.4–5 m wide; Hideout ceilings 3.6–5.5 m.
- **Three families of shape**, mixed in different proportions per location:
  - *City structure* (old, municipal): chunky concrete, bevelled pillars, arched metro vaults.
  - *NEXUS overlay* (new, corporate): thin glossy panels, hexagons, clean 45° chamfers.
  - *Null Sector repair* (improvised): cable ties, tarps, tape, mismatched parts, hand-painted tags.
- **Silhouette first.** A prop must read from its silhouette at 10 m before any texture is added.
- **Bevel everything visible** (2–5 cm); hard 90° edges look like primitives.

---

## 6. Props

### Polygon budgets (triangles)

| Class | Budget | Examples |
| --- | --- | --- |
| Hero (one or two per zone) | 3,000–8,000 | holo-table, ECHO core terminal, generator |
| Mid | 500–2,000 | desks, racks, breaker panels, monitors |
| Clutter | under 300 | cups, tools, cables, boxes |
| Whole zone, visible at once (Low) | ≤ 150,000 | plan budget |

Repeated props are instanced. Clutter is merged per zone into one mesh and baked with it.

### Hideout prop list

| Prop | Class | Source |
| --- | --- | --- |
| Holo-table | Hero | custom (Blender script) |
| ECHO core terminal | Hero | custom |
| Salvaged monitor wall | Mid ×6–10 | custom, instanced |
| Breaker panels | Mid | Poly Haven `power_box_01`, `utility_box_01/02` |
| Work desks and benches | Mid | custom |
| Cable trunks and conduits | Clutter | custom, procedural along curves |
| Crates, toolboxes, cups, papers | Clutter | custom + Kenney `space-station-kit` small props (recoloured) |
| Caged work lamps | Mid | custom |
| Hammocks, tarps | Mid | custom |

---

## 7. Signage and in-world typography

- **NEXUS brand:** hexagon emblem with a filled centre dot; wordmark in Chakra Petch 700 caps;
  magenta on near-black; slogans in JetBrains Mono caps ("COMPLIANCE IS SAFETY").
- **Null Sector:** hand-sprayed tags in cyan with drips and overspray; lower-case slogans
  ("the city remembers"); stencils and tape labels on equipment.
- **Municipal / utility:** amber or off-white stencil codes (`S9-04`, `MAINT. ACCESS ONLY`),
  hazard stripes.
- **No real brands, no real logos.** Invented names only.
- **No foreign scripts used as decoration.** If another language appears, it must be correct and
  meaningful, and reviewed. The default is English plus invented codes.
- Every legible sign must be readable from 3 m at 1080p on Low.

---

## 8. Decals

| Kind | Budget per zone | Notes |
| --- | --- | --- |
| Grime, leaks, water stains | 10–20 | multiply, no light cost |
| Signage, stencils | 4–8 | |
| Graffiti tags | 1–3 | cyan, Null Sector only |
| Light pools | one per light source | additive |

Decals share one atlas per location (1024 px on High, 512 px on Low).

---

## 9. Holograms and screens

- **Holograms** (characters, the holo-table display): additive, cyan by default (magenta for
  WARDEN), fresnel edge glow, horizontal scan bands moving upward at 0.5 bands/s, a 2 % chance per
  second of a 100 ms flicker, transparent faces at 15–35 % opacity. Characters are stylized
  busts or full figures made of a few hundred triangles; detail lives in the shader, not the mesh.
- **Screens:** content rendered to small canvas textures (256–512 px), updated at most 10 times a
  second; scanlines baked into the texture; a thin dark bezel always frames the light.

---

## 10. Composition rules (every room, every screenshot)

1. **One focal point** per view, lit brighter and placed off-centre (thirds).
2. **Three depth planes:** foreground framing (cables, pillar edge), mid-ground action, background
   in fog.
3. **Leading lines** (cable runs, light strips, floor markings) point to the focal point or exit.
4. **Pools of light, not even lighting.** At least 40 % of the frame is in shadow.
5. **The path is lit.** The player's route is always the best-lit route.
6. **Rule of the three accents:** one leads, one supports, one is rare (section 2).

---

## 11. Effects budget

| Effect | Low | Medium | High |
| --- | --- | --- | --- |
| Dust particles | ≤ 200 | ≤ 600 | ≤ 1,500 |
| Additive sprites (halos, pools) | ≤ 40 | ≤ 80 | ≤ 120 |
| Light cones | 2 | 4 | 4 |
| Bloom | no (halos instead) | no | half-resolution |
| Animated screens | ≤ 4 | ≤ 8 | ≤ 12 |

---

## 12. UI style guide

### 12.1 Type

| Use | Font | Size (1080p) | Case |
| --- | --- | --- | --- |
| Title | Chakra Petch 700 | 72–124 px | caps |
| Heading | Chakra Petch 600 | 20–28 px | caps, +0.2 em tracking |
| Button / label | Chakra Petch 600 | 13–15 px | caps, +0.14 em |
| Body | JetBrains Mono 400 | 13–15 px | sentence |
| Terminal | JetBrains Mono 400 | 15 px default, adjustable 12–22 px | as typed |
| Smallest allowed | — | 11 px | — |

### 12.2 Components (one definition each, in `src/ui/styles/`)

- **Panel:** clipped top-right and bottom-left corners (12 px), 1 px hairline, 78 % dark fill,
  6 px backdrop blur (blur off on Low if needed), cyan accent bar top-left for active panels.
- **Button:** clipped corners (8 px), cyan hairline, caps label; hover brightens; press moves 1 px.
- **Chip:** 1 px outline in the status colour, 10 px caps text.
- **Prompt:** blinking underscore caret; pulse only when waiting for the player.
- **Objective marker:** amber diamond + distance in metres; fades within 3 m of the target.
- **Toast:** slides in from the right, 4 s, one at a time.
- **Interaction prompt:** key cap + verb ("[E] Access terminal"), centred below the crosshair.
- **Crosshair:** 4 px cyan dot; grows into a ring over interactables.

### 12.3 Layout

- 8 px spacing grid; safe margin 3 % of the screen edge.
- HUD corners: objective top-left, status top-right, prompts bottom-centre, toasts right.
- Nothing permanent in the centre third of the screen.

### 12.4 Motion

- Durations 140 ms (feedback), 320 ms (panels), 600 ms maximum (screen transitions).
- Easing `cubic-bezier(.2,.7,.1,1)`.
- Glitch effects: maximum 420 ms, at most once every 5 s, never on text the player must read.
- `prefers-reduced-motion` and the in-game option turn off glitches, typing and camera bob.

### 12.5 Sound pairing

Every UI action has a sound: navigation tick, confirm, back, error, connect, objective
complete. Sounds are synthesized or CC0, and quiet by default.

**Status:** the Hideout's world sound follows the same rule. Each room has its own air
(heavier and darker in the generator bay and at the hatch, wetter in the stairwell), powered
rooms hum, unpowered ones don't, and every visible light source that moves (the failing bulb,
the beacons, ECHO's core) is also heard in step with it. Music is a slow generative score in
D dorian: calm, unresolved, never looping exactly.

### 12.6 Accessibility

- Text contrast at least 4.5:1 against its panel.
- Status uses colour + word ("OK", "BLOCKED") + position, never colour alone.
- Every effect that flickers can be turned off.
- All UI reachable by keyboard; focus always visible.

---

## 13. Hideout zone sheets

| Zone | Purpose | Key light | Focal point | Accent | Story props |
| --- | --- | --- | --- | --- | --- |
| Maintenance stairwell | entry, first impression | one flickering amber bulb + exit sign | the door at the bottom, half open | amber | flood line on the wall, Null Sector tag over a NEXUS notice |
| **Ops floor (hub)** | the crew's nerve centre | caged work lamps over desks | the holo-table, city map dark until mission 4 | amber leads, cyan fill | salvaged monitor wall, mugs, cable trunks, crew board |
| Generator bay | power puzzle (mission 2) | dark → warm sweep when restored | the transformer with warning beacons | amber + red beacons | breaker panels, hand-written labels, burnt cable |
| Workshop | Kestrel's bench | desk lamp + soldering glow | half-built drone under a magnifier lamp | cyan | parts bins, sketches, a cold cup of noodles |
| Bunks and kitchen | lives of the crew | string lights | the photo wall | warm amber | hammocks, a noodle cooker, a broken guitar |
| Blast hatch | the act's goal | magenta NEXUS seal | the seal itself | magenta (the one place it leads) | keypad, scorch marks, scratched tally marks |

**Status:** all six zones are built and baked as specified above, with two changes:
the stairwell's door at the bottom is an open arch into the ops floor (the player arrives down
the street stairs, which are now blocked by rubble), and the scorch marks at the blast hatch
were left out until they can be decals (flat quads read as black shapes without them).

**Ops floor style frame:** the corner of the ops floor around ECHO's core terminal and the
monitor wall, seen from the stairwell arrival point. It must demonstrate: baked warm key light,
cyan screen fill, one magenta intruder, fog depth, light pools, at least one readable sign, and
storytelling clutter.

---

## 14. Asset sources and licence rules

**Allowed:** CC0 and CC-BY only, free, from the original publisher's own site. **Not allowed:**
paid assets, subscriptions, NonCommercial, NoDerivatives, unclear licences, mirrors or re-uploads.
Every file is logged in `assets-src/manifest.json` before use; CC-BY authors appear in the credits.

### Verified shortlist (licence pages checked 14 Dec 2026)

| Asset | Publisher | Licence | Page | Planned use |
| --- | --- | --- | --- | --- |
| Concrete Wall 008 | Poly Haven | CC0 | polyhaven.com/a/concrete_wall_008 | Hideout walls |
| Painted Concrete 02 | Poly Haven | CC0 | polyhaven.com/a/painted_concrete_02 | ops floor |
| Brushed Concrete 2 | Poly Haven | CC0 | polyhaven.com/a/brushed_concrete_2 | generator bay floor |
| Rusty Metal 03 | Poly Haven | CC0 | polyhaven.com/a/rusty_metal_03 | doors, panels, housings |
| Power Box 01 | Poly Haven | CC0 | polyhaven.com/a/power_box_01 | breaker panels |
| Utility Box 01 / 02 | Poly Haven | CC0 | polyhaven.com/a/utility_box_01, /utility_box_02 | wall cabinets |
| Space Station Kit | Kenney | CC0 | kenney.nl/assets/space-station-kit | small sci-fi clutter (recoloured) |
| Modular Space Kit | Kenney | CC0 | kenney.nl/assets/modular-space-kit | reference only; too clean for the Hideout |

Not used yet: the game draws all its textures in code.

---

## 15. Quality checklist (run on every screenshot before a release)

- [ ] One focal point, off-centre; the eye lands on it within a second.
- [ ] 70/20/10 colour split; one accent leads.
- [ ] At least 40 % of the frame in shadow; the path is the best-lit route.
- [ ] No visible texture tiling or untextured primitive surfaces at eye level.
- [ ] No hard 90° edges on visible props.
- [ ] At least one story prop in view.
- [ ] Text readable at 1280×720 on Low.
- [ ] Nothing blown out to pure white except light sources.
- [ ] Low preset keeps the composition: same lighting story, same readable focal point.
