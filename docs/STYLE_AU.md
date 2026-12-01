# auciv visual style guide (STYLE_AU)

Owner: au-art-director. Status: M0 review, 2026-12-01, against `dev` @ 7572fd7 and the live reference
(karpathy.ai/usaciv). Other agents implement from this file; change a rule here before changing the art.

## 0. Principles

1. **Same game, different continent.** Keep usaciv's look: dark navy UI, gold serif headings, painted hex terrain,
   bronze city banners, medallions, NW light. Australia should come through in the terrain and the names. The UI chrome
   stays the same.
2. **Data first, art second.** Art may *interpret* a data class (a tropical grassland hex gets a few trees), but it
   never relabels one. Legends and the Almanac keep the data class name, and any art variant is explained in the
   Almanac Terrain section.
3. **Original only.** Everything is drawn in code (Canvas 2D, SVG paths in `icons.js`). No assets, icons, fonts,
   textures or names from any commercial game, and no game branding. "Inspired by 4X strategy games" is the limit.
4. **First Nations places.** Use the official name, with dual names in the official order and correct diacritics
   where they exist ("Uluṟu", "Kati Thanda–Lake Eyre", "Uluṟu-Kata Tjuṯa National Park"). Never draw sacred-site
   imagery, rock art, petroglyphs, ceremonial motifs or Aboriginal-style dot painting. Terrain shows landforms only as
   ordinary terrain, and the six First Nations World Heritage properties are shown only by the plain `country` emblem
   (§5.3).
5. **Readable at every zoom.** Each biome must be identifiable by flat colour alone at country zoom (the glyphs are a
   bonus). Lenses must survive colour-blindness and greyscale.

## 1. UI tokens (inherited, do not change)

From `auciv/web/css/style.css :root`. These match the reference; keep them.

| Token | Value | Use |
|---|---|---|
| `--ink` | `#efe4c6` | body text on panels |
| `--ink-dim` | `#b9ab88` | secondary text |
| `--gold` | `#c9a45c` | headings, frames, rules |
| `--gold-bright` | `#ecd08e` | hover, active, yield values |
| `--panel` / `--panel-2` | `rgba(16,25,35,.98)` / `rgba(28,41,56,.98)` | panel backgrounds |
| `--line` | `rgba(201,164,92,.55)` | hairlines |
| `--serif` | Palatino stack | titles, state names, banner names |
| `--sans` | system stack | numbers |

Water (world.json `tables.water`): ocean `#1b4266`, coast `#2d6d97`, lake `#3a80b0`. Same as the reference.

**Accessibility (M4).** Body and hint text reach at least 4.5:1 contrast (WCAG AA) against `--panel` and `--panel-2`.
Dimmed entries use opacity of at least 0.8 plus italic, never opacity alone. Focus-visible is a 2 px `--gold-bright`
ring on every interactive element. Touch targets are at least 36 px tall on phones.

**Brand mark.** The app's mark (top bar, title and end cards, share images, favicon) is a plain gold hex medallion. No
stars, flags, coats of arms or other national emblems.

## 2. Terrain palette

### 2.1 Cover tile colours (flat colour under the glyphs)

These come from `world.json tables.cover[].color`, set in `pipeline/build/world.py AU_COVER` and mirrored in
`web/js/terrain.js DEFAULT_COVER_AU`. **M0 finding:** savanna woodland, grassland and cropland are within ΔE 9–11 of
each other (CIE76). They merge into one yellow at country zoom, and the interior reads khaki rather than red. Proposed
values below: every pair is at least ΔE 14, checked with a CIE76 script on these hex values.

| id | key | current | **proposed** | Reads as |
|---|---|---|---|---|
| 1 | forest_closed | `#30573a` | `#30573a` (keep) | dark wet eucalypt / rainforest canopy |
| 2 | forest_open | `#66814b` | `#5f7d45` | olive open forest |
| 3 | woodland | `#aaa052` | `#88924a` | olive-green savanna woodland (trees on grass) |
| 4 | scrub | `#b08458` | `#a8805a` | mulga / mallee: red-brown earth under sage shrubs |
| 5 | grassland | `#c6a45c` | `#cc8d4c` | **burnt-ochre spinifex country (the red centre)** |
| 6 | salt_pan | `#e6ddd3` | `#ece6dc` | white salt crust |
| 7 | cropland | `#c9b25a` | `#e0c870` | light wheat gold |
| 8 | wetland | `#4f7f68` | `#4f7f68` (keep) | marsh / mangrove teal-green |
| 9 | urban | `#8c8780` | `#8c8780` (keep) | grey |
| 10 | barren | `#c06d3e` | `#b9562f` | red sand / gibber, the reddest tone on the map |
| 11 | ice | `#e8eef2` | (unused) | reserved |

Art-only variants of grassland (§3.3), not data classes:

| variant | tile colour | where |
|---|---|---|
| tropical tussock savanna | `#c4a050` | grassland north of 20°S (blend 19–21°S) |
| temperate pasture / tussock | `#b9be72` | grassland in the temperate zone (§3.3) |
| arid hummock (spinifex) | `#cc8d4c` | every other grassland hex |

### 2.2 Biome ramps (base → light → shade, plus glyph accents)

Use these for the sprite painters in `render/art/terrain.js`. "light" is the NW-lit face, "shade" the SE face.

| biome | base | light | shade | glyph accents |
|---|---|---|---|---|
| closed forest | `#30573a` | `#4a7a4e` | `#1f3d28` | crowns `#2e6b3c`/`#447f4a`; tropical palms `#3f8a4a` |
| open forest | `#5f7d45` | `#7d9a5c` | `#435a30` | pale trunks `#e6dccb`, crowns `#6c8f52` |
| savanna woodland | `#88924a` | `#a5ab62` | `#636b33` | lone eucalypt crowns `#5f7a3e`, termite mounds `#b36a3a` |
| tropical tussock | `#c4a050` | `#d8b868` | `#9c7c3a` | scattered trees `#6a7f3e`, tussocks `#d9c07a` |
| spinifex | `#cc8d4c` | `#dca466` | `#a2683a` | hummock rings `#9a9a52`, desert bloodwood `#6f7a42` |
| mulga / mallee scrub | `#a8805a` | `#c0997a` | `#7f5c40` | sage shrubs `#8c9a6e`, red soil flecks `#b4603a` |
| red sand / dunes | `#b9562f` | `#d8774a` | `#8c3c20` | crests `#e08a5a`, interdune clay `#cfa070` |
| gibber plain | `#a8603e` | `#c08060` | `#7c4630` | stones `#5a3a2a` with `#e0b090` glints |
| salt crust | `#ece6dc` | `#f8f4ee` | `#d8ccc0` | crackle `#a08a7d` 35%, pink brine `#e8a0aa` 40%, sheet water `#96b4c4` 38% |
| wheat belt | `#e0c870` | `#eedc94` | `#b89e50` | see §3.7 for the paddock palette |
| temperate pasture | `#b9be72` | `#cfd28c` | `#8f9450` | tussock `#c8c088`, fence lines `#8a7a5a` 40% |
| wetland / mangrove | `#4f7f68` | `#6a9a80` | `#36584a` | reeds `#8aa070`, mangrove `#2f5a40` |
| alpine snow (§3.4) | `#f2f4f6` | `#ffffff` | `#c8d2dc` | only on the upper third of peak sprites |

Per-hex tint jitter in AU should stay at ±2% lightness, against ±4% now (see T9). The reference's neighbouring
same-cover hexes differ by less than the AU ones do, so AU reads as a quilt.

## 3. Rules (decisions on the M0 issues)

### 3.1 Salt lakes are one lake bed, not white tiles
A connected group of `salt_pan` hexes is drawn as **one** surface:
- The crust is one flat tone (`#ede4dc`, near the tile colour), with no per-hex vignette and no per-hex shoreline
  rings. *(Done in this review: `paintSaltPan`, see §6.)*
- Strand lines (old shorelines) and the lobed outline run only along edges that face non-salt hexes, inset 10–25% into
  the pan so the outline is irregular and not a hexagon.
- One brine patch (pink or grey-blue) per lake component, never one per hex.
- A lone salt hex is an irregular pan covering about 55–70% of the hex, surrounded by its neighbour's ground, not a
  full white hexagon.
- Names: "Kati Thanda–Lake Eyre" (official dual name), Lake Torrens, Lake Frome, Lake Gairdner, Lake Mackay.
  → T1.

### 3.2 State and territory names
All eight names must show at the national view (ACT may be omitted there and must appear when zoomed in). The
cause is in the label code, not the data: `computeStateLabels` (world.js) places SA, NT and TAS fine, but
`drawStateLabels` (render/map.js) drops labels by colliding their **axis-aligned** boxes. A 35°-rotated QUEENSLAND or
WESTERN AUSTRALIA gets a box that covers half the neighbouring state, so SA is dropped (blocked by QUEENSLAND) and NT
is dropped (blocked by WESTERN AUSTRALIA). TASMANIA is 7.7 px at the fit zoom and falls under the 8 px fade-in. Rules:
- Collide oriented rectangles (the text's own rotated box), not their bounding boxes.
- The minimum readable size for a full name is 9 px. A name that fits its state at 9 px is shown at 9 px rather than
  hidden.
- Tall, narrow territories (NT) may stack in two lines (NORTHERN / TERRITORY) when that fits at a larger size than one
  rotated line.
- Abbreviations (ACT) only for the ACT and only once the full name can't fit.
  → T2.

### 3.3 The north is savanna: grassland gets regional art, the data stays honest
DEA Level 4 at 25 km honestly puts most of the north in "grassland": 743 of 992 land hexes north of 20°S are grassland,
median woody cover (`pct.forest`) 1%, the 90th percentile 28%, and 0 woodland hexes north of 20°S. Ecologically it's
tropical savanna, and the sparse trees are real. **Decision:** keep the data class. Don't relabel it, and don't move
the DEA thresholds to manufacture woodland. Draw grassland in three regional variants instead:
- **Tropical tussock savanna** (north of 20°S, blended 19–21°S): gold-green ground `#c4a050`, lone eucalypts scaled by
  `pct.forest + 0.5·pct.shrub` (at mid zoom 1 tree at ≥5%, 2 at ≥15%; near 2–4; close 3–6), termite mounds up close.
  No spinifex rings.
- **Temperate pasture and tussock**: grassland south of 31°S and either east of 140°E or west of 121°E, any grassland
  hex at mean elevation ≥ 700 m, and all of Tasmania. Green-gold ground `#b9be72`, soft tussock tufts, the odd fence
  line. Never ochre. (Covers Monaro, the Tasmanian Midlands and King Island, which now draw as red desert.)
- **Arid hummock spinifex**: everything else, at the redder `#cc8d4c`.

Also give savanna woodland (the real DEA class 29 hexes) about 50% more trees than now and the greener `#88924a`, so
woodland stays distinct from tropical grass. The legend keeps "Grassland & spinifex"; the Almanac Terrain section adds
one sentence explaining the three art variants.
  → T3, with palette in T4.

### 3.4 Snow on the Australian Alps
AU heights never reach the US snow thresholds (`emax > 3000`). Use an AU rule. `elev_max` is a sampled maximum
(Kosciuszko shows as 1909 m, not 2228 m), so the threshold is set against the samples:
- `region === "au"` and `elev_max ≥ 1500` and latitude south of 35°S → **snow dusting** on peak sprites.
- `region === "au"` and `elev_max ≥ 1200` and latitude south of 41°S → dusting (Tasmanian highlands).
- Dusting covers the upper third of each peak sprite, with white `#f2f4f6` and blue-grey shade `#c8d2dc`. Never the
  full white alpine peak of the Rockies, and never on hills.
On the current world.json this marks about 8 hexes: the Main Range, Jagungal, the Bogong High Plains, Mt Buller and
Baw Baw, plus Ben Lomond in Tasmania. The New England tablelands (about 30°S, up to 1477 m) stay bare.
  → T5.

### 3.5 Mountain colour and ridge trend
- **Ochre** (red-rock) ranges only in the arid zone: cover spinifex, scrub or barren, and not in the temperate zone of
  §3.3. Flinders, MacDonnell, Musgrave and Hamersley are ochre. The Snowy Mountains, Monaro and Great Dividing Range
  are eucalypt-green or grey rock, with snow as in §3.4. (M0 shows orange ochre pyramids among the Snowy Mountains,
  around 148.8°E 36.3°S.)
- **Ridge trend**: the fixed AU bias (N–S/NNE) was a compromise. Sprites stay upright, as in the reference. The trend
  is expressed by *where* massifs and bridges are placed: string them along the local ridge axis, from a PCA of
  relief ≥ 1 cells within 2 rings, or perpendicular to the smoothed elevation gradient. Expected trends:
  Victorian Alps roughly E–W, the NSW and Qld Great Dividing Range NNE, Flinders Ranges N–S, MacDonnell Ranges E–W,
  Hamersley WNW–ESE.
  → T6, T7.

### 3.6 Country-zoom palette and the red centre
At the national view the interior should read as **red-ochre with a darker red sand core and white salt lakes**,
ringed by olive scrub and woodland. A green and gold coastal fringe should sit along the east, south-east and south-west.
M0 reads khaki-gold. The causes are grassland `#c6a45c` (2,233 hexes, the largest class) and scrub `#b08458`. Adopting
§2.1 fixes most of it; T8 and T9 remove the "stickers" (isolated striped dune hexes) and the quilting.

### 3.7 Cropland (wheat belt and sown pasture)
The AU cropland class includes sown pasture, plantations and orchards (DEA 1–18). The paddock patchwork is too loud:
near-pure canola yellow and brick-red fallow dominate SE Australia at state zoom. The paddock palette is wheat
`#d9c27a`, stubble `#cdb98e`, canola `#d8c548` (at most 1 paddock in 8), fallow `#a8704e`, and sown pasture `#9fae5e`.
Sown pasture should be at least 30% of the paddocks south of 30°S and east of 140°E. Silos stay. → T10.

## 4. Lens colour scales

Lenses replace the terrain colour (`world.js applyLens`). Rules (revised in the M2 review to match the usaciv lens look
and the real-data ramps in `lenses.json`):
- **Sequential ramps run dark to light.** Low values are dark and high values bright, with CIE L\* rising steadily from
  at most 20 to at least 85 (checked in greyscale). Hue never carries the meaning alone.
- **Direction.** Every lens declares `higher_is: "good" | "bad" | "neutral"`. Whether higher is better or worse is said
  by the legend's ▲/▼ caption, never by a red/green pair.
- **Index lenses** (SEIFA) follow the published direction of the index. For IRSD a high score means less
  disadvantaged and is drawn light, so dark always means more disadvantaged. Every index lens carries the "ranks
  areas, not people" caveat.
- **Domain.** A lens domain covers both the area and the population distribution (the union of p2–p98 of hexes and
  p2–p98 of residents) and always contains the national value. At most 10% of residents may sit in the end colours of
  either side; true zero minima (no built-up land, no activations) are exempt.
- **Diverging** (change, growth, z-scores): `#2f6aa3 → #9cc0dc → #ece6d4 → #e3a46a → #b2532a`. Blue–orange stays
  separable for protan, deutan and tritan viewers. Never red–green.
- **Categorical lenses** ("largest religion" and the like) use at most 9 colours, every pair at least ΔE 14 apart
  (CIE76) and no two from the same hue family, and every category gets a legend label. Leftover groups ("Other") are
  grey `#9a9aa8`, never to be confused with no data.
- **No data** `#55534d`, at least ΔE 20 from every ramp's lowest colour; out-of-band dimming as in the code now.
- **Map context.** With a lens on, the coastline stays visible as a 1 px light line (`rgba(239,228,198,.55)`), state
  borders stay at least 0.7 opacity, and banners keep their normal styling.
- **Units.** Lens units, legends and tooltips use A$ and "people/km²". No bare `$` and no "US" wording.
- Test each new ramp with a deuteranopia and protanopia simulation and a greyscale pass at country zoom; the stops
  must stay in order.

## 5. Guidance for M1 and later

### 5.1 City banners (M1)
- Frame, cap and medallion exactly as in usaciv (`render/banners.js`). The cap takes the **state colour**.
- **Population:** `5.4M`, `812K`, `64K` (one decimal for millions, none for thousands, no space). Growth is a signed
  percentage with one decimal (`+2.1%`), using the existing chevron set. The intercensal period is 2016→2021 Census
  unless the pipeline provides ERP; the tooltip says which.
- **Money:** always `A$` in panels, tooltips, the top bar and Almanac text (`A$2.6T`, `A$412B`, `A$88K`). In the
  banner yield row the gold coin icon stands for currency, so the value is just `412B`, with no `$` and no `A$`. Never
  write a bare `$` anywhere.
- Names are Title Case in data and small caps on the banner. Use the ABS SUA or GCCSA name trimmed of suffixes
  ("Greater Sydney" → "Sydney"). The full official name goes in the City View header.
- Capitals get the existing star. National capital: Canberra.
- Specialty badges use plain Australian words: "Mining town", "Port city", "Capital", "University city",
  "Defence town", "Tourism town", "Farm town", "Finance capital". Keep the reference's tab style.
- Metric only: km, km², ha, t, ML, MW and GWh.
- **≈ on estimates.** A banner value listed in the city's `estimates` gets a ≈ prefix. In M1 that is only the Gold
  yield; population and growth never carry ≈ when they come from ERP.
- **Placement order.** The selected city first, then the national capital and the capital-city GCCSAs whatever their
  size, then cities by population. A plate that collides may slide sideways by up to its half-width, with its pointer
  kept on the city, before it is dropped.
- **State names vs banners.** At the national view (up to 1.3× the fit zoom), state names are placed before banners
  and banners collide against them (§3.2: every name shows). A banner slides first. A capital banner that still finds
  no room is drawn anyway, never dropped. Below that zoom a state label may move along its axis, or to a second anchor
  inside its state, to clear a banner, down to the 9 px floor. It is hidden only once the state is larger than the
  viewport.
- **Focus mode.** Faded (unfocused) plates still collide with each other and with the footprint pills.
- **Hyphenated SUA names.** On the plate, a hyphenated SUA name ("Gold Coast–Tweed Heads") shows its first part only
  ("Gold Coast"). The City View header shows the full ABS name.

### 5.2 Resource icons (M3)
Glyphs go in `web/js/icons.js` (24×24, the two-tone layers tone, main and detail, stroke weights 2.2 and 1.6) and sit
on the existing round medallion. Each glyph must be identifiable by **silhouette**, so colour is a secondary cue.

| resource | silhouette | medallion colour | notes |
|---|---|---|---|
| iron ore | stepped open-pit benches (3 terraces) with one ore lump | rust `#a5482a` | the Pilbara is the archetype; don't use a train |
| coal | three angular lumps in a pile | charcoal `#3a3633`, light glyph | thermal and metallurgical share the icon; the type goes in the tooltip |
| LNG / gas | spherical storage tank on legs plus a flame tip | teal `#2f7f86` | offshore fields: same glyph, marker on a water hex |
| lithium | battery outline with three hexagonal crystals inside | pale violet `#7a6aa8` | spodumene; not the generic battery storage icon |
| gold | stacked bar (trapezoid) with one engraved line | gold `#c9a032`, dark glyph | not coins (coins mean the Gold yield) |
| bauxite | rounded pisolite pebbles (4 circles of varying size) | brick-pink `#b46a5a` | keep it distinct from iron ore by the round shapes |
| uranium | ore lump with three small orbit arcs | yellow-green `#9aa63a` | no trefoil hazard symbol |
| rare earths | periodic-table tile ("Ln") with a small crystal | slate blue `#4f6a8f` | |

Inclusion thresholds and units come from the pipeline's `resources.json` and are shown in the tooltip; the art never
implies scale beyond the medallion's rank ring.

### 5.3 Wonders and districts (M3)

**Which wonders.** Wonders are Australia's 21 UNESCO World Heritage properties, 18 of which fall on the map (the
others lie off the mapped area). Each gets a named medallion on its hex, and the property
name is the official UNESCO/Australian name in its official form, with dual names in official order and correct
diacritics ("Uluṟu-Kata Tjuṯa National Park").

**First Nations properties: a plain `country` emblem, never a picture.** The six properties inscribed wholly or
partly for First Nations cultural values are Uluṟu-Kata Tjuṯa, Kakadu, Willandra Lakes Region, Tasmanian Wilderness,
Budj Bim Cultural Landscape and Murujuga Cultural Landscape. They always use the same plain, non-depictive `country`
emblem, whatever the zoom, and no painted map art. This follows Parks Australia's restrictions on filming,
photographing and painting sensitive sites and the Indigenous Cultural and Intellectual Property (ICIP) principles.
- The `country` emblem is abstract: a plain landscape-shaped panel with one flat, neutral horizon band, in neutral
  earth tones. It doesn't depict the place, its landforms or any sacred feature. No concentric circles, dot fields,
  U-shapes, lines of dots or other forms associated with Aboriginal visual languages.
- Never draw rock art, petroglyphs, hand stencils, dot-painting or other Aboriginal or Torres Strait Islander art
  styles, ceremonial objects, totems, sacred landforms or features (no Uluṟu silhouette, no Kata Tjuṯa domes, no
  Kakadu escarpment, no Budj Bim eel traps, no Murujuga engravings), people or climbing routes.
- The tooltip and the Almanac name the Traditional Owners where the property's management says so (names as given by
  the property's management body, checked by au-fact-checker), state that
  the place is depicted only by an emblem out of respect, and link to the managing body. No sunset or tourism
  framing, and no mention of climbing except the fact that the Uluṟu climb closed in 2019.
- Surrounding terrain stays ordinary terrain art. The base map is not altered to hint at the property.

**Other properties: simple, generic, original map art.** Draw from simple geometry, never traced from photos, logos
or wordmarks, and with no people.
- **Great Barrier Reef.** Painted in the coastal water hexes along the Queensland shelf (about 10.5–24.5°S), not as a
  single icon: scattered turquoise reef patches (`#4fc0c0` over `#2d6d97`) with pale sand cays, densest in the outer
  reef. One medallion near Cairns or Townsville for the label. At country zoom it reads as a dotted turquoise ribbon
  offshore.
- **Sydney Opera House.** A generic single-vault concert hall (one white curved roof, `#f3efe6`, shade `#c8c4bc`, on a
  low podium at the harbour edge), not the real sail shells. Label "Sydney Opera House"; no logo or wordmark.
- **Natural properties** (reefs, rainforests, sandstone ranges, sand islands, fossil sites and the like) use a
  generic motif of their biome (reef, rainforest canopy, sandstone, dunes, fossil layers) on the medallion. Where a
  natural property also holds First Nations cultural values that management asks not to be depicted, use the plain
  `country` emblem.
- **Historic properties** (public buildings, convict sites and the like) use a generic
  building or site motif (a hall, a stone gaol range), never a traced facade.
- Any new wonder gets an art review before it ships. If in doubt, use the plain emblem.

**Districts.** District names are generic Australian planning terms, never names from any commercial game: Knowledge
precinct, Business district, Industrial estate, Mine works, Farmlands, Port, Arts precinct, Leisure precinct,
Airport, Government precinct, Utilities works. Each district's icon follows the §5.4 addendum (no domes, no flags, no
protected emblems).

### 5.4 City View pictograms (M1)
- **One colour per category.** The legend swatch, the bar segment and the figure's clothing use the same hex value.
  A figure borrowed from another category takes that category's colour, or the swatch takes the figure's.
- **Separable within a row.** Every pair of category colours in one row is at least ΔE 14 apart (CIE76), and no hue
  family appears twice in a row (for example, only one green).
- **New figures** (AU: sales worker, labourer) use the shared parchment skin, ink outline and 24-unit grid. Each is
  told apart by a prop silhouette (bag and name badge; shovel and hi-vis stripe), never by colour alone.
- **Empty and short rows.** A category that rounds to 0 figures stays in the legend, dimmed. A row whose counted total
  is under 90% of the city's residents is a data error, not a styling case: send it to the pipeline.
- **Financial years.** Financial-year data is labelled "YYYY–YY" with an en dash (GDP 2025–26), never as a single
  calendar year. Monthly series read "Oct 2026", not "2026-10".
- **AU painters only.** Every AU category has its own painter, keyed by the AU category name. No AU category is drawn
  through a US figure alias (no `ART` map for AU). US art may be re-used only by copying it into an AU-keyed painter
  after this guide approves its meaning.
- **Props name the AU category.** No school-diploma scroll for VET, no "some college" book, no suitcase for "another
  state", no factory crate for drivers.
- **Origins.** Origins figures carry no flag, pennant, national map outline, coat of arms, Southern Cross or animal
  emblem. Australia is a gum-leaf sprig, English-speaking countries a speech bubble, Other overseas a globe.
- **No protected emblems.** No red cross, red crescent or red-on-white plus on any figure or badge. Care and health use
  a heart, a lanyard or a satchel.
- **Region wording everywhere.** Hover text and `title` attributes follow the region: comparison tags come from
  `L().cmp` and phrases from the locale. No "U.S." string may appear in the AU DOM, visible or not.
- **Gallery first.** `/dev/art.html` shows every AU citizen figure by row, with its AU label and swatch, next to the US
  set. A new figure isn't reviewed until it is in the gallery.
- **Government buildings.** Drawn as a generic low colonnade with a central bare flagpole, never a domed rotunda (it
  reads as the US Capitol).

### 5.5 Defence bases (M4)
- One generic glyph per base, by branch only: Army (barrack blocks round a parade square), Navy (a wharf with
  bollards), Air Force (a runway strip, hangar and windsock), Joint (a gold-ringed pad with a three-band service key).
  Each is a fenced compound with a low office and a bare flagpole. No weapons, ships, aircraft, flags, roundels,
  badges or other insignia, and no size or tier variants.
- Positions are locality points and carry a ≈ chip; they are never base boundaries.
- **Clusters.** Three or more bases at one locality point, or within one hex, draw as a single cluster glyph below
  R 40 px: the neutral compound on a plain plinth, a count badge ("×6", sans 9 px, gold on dark ink, top right) and one
  ≈ chip. The rim takes Joint gold if branches are mixed, else that branch's tone. It stands on the locality's hex, or
  on the nearest free footprint hex if a city tile is there, preferring a coastal hex if any member is Navy. Its
  tooltip lists the bases by branch. From R 40 px, or on click, it fans into single glyphs within that hex.
- Navy glyphs always sit on water-edge hexes.
- Defence never appears in trailers or share images.

### 5.6 Commerce (M4)
- Seaports are drawn by tonnage tier only where tonnage is published; otherwise every port uses the middle tier.
  Airports use the AU passenger classes L/M/S/N.
- Route styles are fixed: road orange dashed, rail red dashed, sea blue, air teal dotted. All have a white casing,
  and their width follows the square root of volume. Lines are drawing aids, not real alignments, and the legend says so.
- Air passenger routes are arcs; the largest are drawn last so they stay on top.

### 5.7 Advisor dashboards (M4)
- Advisors share the M1–M3 panel tokens and typography, with ≈ on estimates, A$ for money and en-dash financial years.
- Category colours follow §4 (every pair ΔE ≥ 14). A repeated hue family is allowed only where it is the conventional
  reading (e.g. Navy and Air Force blues).
- Kind colours are fixed app-wide: natural green, cultural terracotta, mixed teal, the same on wonder plinths,
  plaques, advisor charts and map markers.
- Advisor portraits avoid insignia (no stars-on-shields), flags and emblems. The Defence advisor uses the base
  compound glyph.

## 6. Changes made by the art director (M0)

- `auciv/web/js/render/art/terrain.js paintSaltPan`: removed the per-hex radial vignette (now one flat crust tone
  `#ede4dc`) and the per-hex concentric shoreline rings. Adjacent salt-pan hexes now join into one bed (the Lake Eyre
  cluster has no inner seams at s = 3). The outer hex edge is still straight; that is T1.

## 7. Open tasks for au-map-renderer

Each task gives location, problem, fix and acceptance check. Coordinates are lon/lat; "s" is `cam.scale`
(fit ≈ 0.236 at a 1792×963 canvas).

**T1. Salt lakes as one bed.** *Location:* `render/art/terrain.js` (`planAUGround`, `paintSaltPan`), new outline pass
modelled on lakes in `render/art/water.js`. *Problem:* each salt hex is a full white hexagon with straight edges, so
Kati Thanda–Lake Eyre (137.3, −28.4), Torrens and Frome read as tiles. *Fix:* §3.1: connected components of
`salt_pan`; a world-anchored crust pattern (`makePattern`); a lobed shoreline inset 10–25% only on edges facing
non-salt hexes, with strand lines on that edge; one brine patch per component; a lone hex drawn as an irregular pan at
55–70%. *Acceptance:* at s = 0.9 and s = 3 the Lake Eyre North cluster shows no straight hex edge on its outline and
no inner seams. The lone pan at 122.8, −23.5 (Lake Disappointment) is an irregular white shape inside red ground. dev/art.html has a 3-hex
cluster specimen and a lone-hex specimen.

**T2. State labels: oriented collision and a 9 px floor.** *Location:* `render/map.js drawStateLabels`,
`stateLabelAlpha`; `world.js computeStateLabels` for two-line stacking. *Problem:* the AABB collision drops SA
(blocked by QUEENSLAND) and NT (blocked by WESTERN AUSTRALIA) at s = 0.236 and still at s = 0.45. TASMANIA is
7.7 px (< 8 px fade-in) at the fit zoom. *Fix:* §3.2: test overlap of the rotated rectangles (separating-axis test on
two 4-corner boxes); show a full name at a 9 px floor when it fits inside the state; allow a two-line NT.
*Acceptance:* at the fit zoom, WA, NT, SA, QLD, NSW, VIC and TAS are all drawn with no overlaps, and at s = 0.45 SA
and NT are drawn. The US world (reference data) never loses a label it drew before.

**T3. Regional grassland art.** *Location:* `render/art/terrain.js planAUCover` (grassland case), with a zone helper
next to `tropical()`. *Problem:* the north reads as bare grassland; Monaro, the Tasmanian Midlands and King Island read
as ochre desert. *Fix:* §3.3: three art variants (tropical savanna trees scaled by `pct.forest`, temperate
pasture/tussock, arid spinifex); woodland gets +50% trees. Tile colours go through the T4 palette and the variant tint
in `world.js landRGB` (AU only). *Acceptance:* at s = 0.9 centred on 132.5, −13.5, every grassland hex at mid LOD with
`pct.forest ≥ 5` shows at least 1 tree. 149.0, −36.5 (Monaro), 147.3, −42.0 (Midlands) and 144.0, −39.9 (King
Island) show green-gold ground with no spinifex rings. An Almanac sentence is filed with au-ui-panels.

**T4. AU palette.** *Location:* `web/js/terrain.js DEFAULT_COVER_AU` and, via au-pipeline-engineer,
`pipeline/build/world.py AU_COVER` plus a world.json rebuild (a separate `pipeline:` commit). *Problem:* §2.1,
grass/crop/woodland ΔE 9–11. *Fix:* adopt the proposed column of §2.1 and the variant colours. *Acceptance:* every
pair of cover and variant colours is ≥ ΔE 14 (CIE76). At the fit zoom the interior reads red-ochre and woodland, tropical
grass and wheat belt are separable by eye. `pipeline check` passes.

**T5. Alpine snow (AU rule).** *Location:* `render/art/terrain.js`, the `snowy` computation (around line 917) and
`mtnStyle`. *Problem:* no snow anywhere in Australia. *Fix:* §3.4 thresholds gated on `w.region === "au"`, with a new
"dusting" peak style (upper third white). *Acceptance:* at s = 2.2 around 147.5, −36.5 about 6–8 mountain hexes
(Main Range 148.3, −36.4; Bogong 147.2, −36.8; Jagungal 148.5, −36.0; …) show dusted peaks; no hex north of 35°S does;
Ben Lomond (147.9, −41.6) is dusted. The US art is unchanged.

**T6. Ochre mountains only in the arid zone.** *Location:* `mtnStyle` and the `desert` flag in
`render/art/terrain.js`. *Problem:* bright orange ochre pyramids in the Snowy Mountains and Monaro (around 148.8,
−36.3; screenshot at s = 2.2). *Fix:* §3.5: the AU desert/ochre style requires an arid cover and not the temperate
zone. *Acceptance:* no ochre mountain sprites south of 33°S and east of 141°E; the Flinders (138.6, −31.5) and the
MacDonnells (133.5, −23.7) stay ochre.

**T7. Ridge trend from data.** *Location:* `planMountains`, `planHills` and the bridge placement in
`render/art/terrain.js`. *Problem:* a fixed N–S/NNE bias, and the sprites can't lean. *Fix:* §3.5: a local ridge axis
from a 2-ring PCA of relief ≥ 1 cells (fallback: perpendicular to the elevation gradient); place massifs and bridges
along it; sprites stay upright. *Acceptance:* at s = 1.3 the Victorian Alps chain runs about E–W, the MacDonnells E–W,
the Flinders N–S and the NSW Great Dividing Range NNE. No change for the US world (gated on region).

**T8. Dune fields without hex seams or stickers.** *Location:* `planAUGround` and `paintLinearDunes`. *Problem:* the
dune stripes stop at every hex edge, with a tint jump against neighbouring gibber hexes, and isolated single barren
hexes read as orange striped stickers (Pilbara, s = 0.9). *Fix:* a world-anchored dune pattern so the stripes run on
across edges; dunes only where at least 2 of 6 neighbours are also barren-dune, otherwise gibber or plain red ground;
feather the dune texture 15% into non-dune neighbours. *Acceptance:* at s = 3 over the Simpson (137.5, −25.5) the
stripes are continuous across hex boundaries; at s = 0.9 over the Pilbara (118.5, −22.3) no lone striped hex.

**T9. Less quilting.** *Location:* `world.js terrainRGB` and `landRGB`, AU only. *Problem:* adjacent hexes of the
same cover differ noticeably more than in the reference. *Fix:* hash jitter ±2% (from ±4%) for AU, plus one
neighbour-average pass (the cell at 60%, the 6 neighbours at 40% total, same-cover neighbours only).
*Acceptance:* the median ΔE between adjacent same-cover AU hexes is < 4; the US world is unchanged.

**T10. Calmer wheat belt.** *Location:* the wheat-belt tile painter (`render/art/terrain.js`, around line 727).
*Problem:* pure yellow canola and brick-red fallow dominate SE Australia at state zoom. *Fix:* §3.7 paddock palette,
with sown pasture green at ≥ 30% of paddocks in the SE. *Acceptance:* at s = 0.9 around 146, −35 no paddock is more
saturated than `#d8c548`, and the Riverina reads as a mixed gold and green patchwork.

**T11. Gallery upkeep.** *Location:* `web/dev/art.html`. *Problem:* the title still says "United States atlas", and
there are no specimens for T1, T3 and T5. *Fix:* retitle to an AU atlas title; add rows for the salt cluster, the 3
grassland variants and the dusted Alps. *Acceptance:* the new rows render; no console errors.

## 8. Handoffs to other agents (from the M0 review)

- **au-ui-panels:** `index.html` still says "usaciv — the United States as a strategy game" (title, meta, og/twitter,
  `aria-label`) and the brand reads "UNITED STATES". The Advisors council text is still the US version ("metros",
  "GDP"); expected before M1, but list it. The Almanac Terrain needs the sentence from §3.3.
- **au-pipeline-engineer:** (1) the T4 palette in `AU_COVER`. (2) Relief thresholds: the Hamersley Range block
  (116.5–120.5°E, 21–23.5°S) is 60 of 70 hexes "flat", so check the σ thresholds for AU (parity item "thresholds tuned
  for Australia"). (3) Salt lakes that look missing: Lake Amadeus (130.4, −24.8), Lake Carnegie (122.4, −26.2), Lake
  Barlee (119.9, −29.1) and Lake Lefroy (121.7, −31.3). Only 17 salt hexes; verify
  against Natural Earth.

## Changelog
- 2026-12-01: first version (M0 review).
- 2026-12-01: M1 review: §5.1 banner rules (≈, placement order, focus mode, hyphenated names); new §5.4 City View
  pictograms (colour matching, row separation, new figures, empty rows, financial-year labels).
- 2026-12-01: §5.1 state names take precedence over banners at the national view (M1 re-review).
- 2026-12-01: §5.4 addendum: AU-keyed figure painters, AU props, origins without emblems, no protected emblems,
  region wording in tooltips, gallery first, generic government building (M1 AU icon audit).
- 2026-12-01: §4 lens rules rewritten for M2 (dark-to-light ramps, index direction, population-aware domains,
  categorical limits, map context, units).
- 2026-12-01: §4 domain rule exempts true zero minima from the 10% end-colour limit (M2 re-review).
- 2026-12-01: §5.3 rewritten for M3: wonders are the World Heritage properties; First Nations properties use a
  plain `country` emblem (Parks Australia and ICIP); generic Opera House vault; generic district names. §0.4 updated.
- 2026-12-01: §5.3 `country` emblem is a plain panel with one horizon band; forms from Aboriginal visual languages
  are ruled out explicitly.
- 2026-12-01: M4 review: §1 accessibility and brand-mark rules; new §5.5 Defence bases (with clusters), §5.6
  Commerce, §5.7 Advisor dashboards.
