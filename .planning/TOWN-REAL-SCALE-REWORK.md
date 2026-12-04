# Real-scale towns — rework (user review 2026-12-03)

Verdict from the user: the real view "doesn't make sense", every house has a backyard, every building looks the
same, editing can't do what we want, the app blows up at high population. Nothing gets republished until big
towns work and look good: this is a core feature.

## What is actually wrong (honest diagnosis)
1. **Backyards.** `townFine` cuts each block into strip plots (burgage plots) and puts one house at the street
   end of each, with the rest of the plot left empty and the plot lines drawn. It is historically defensible, but
   it reads as hundreds of tiny houses each with an empty garden and gaps between them. It is the wrong model for
   the picture we want.
2. **One building type.** The plan and raster views (lab) draw every lot as the same generic polygon. On the map
   (`render/markers.ts`) trades only change a roof colour, and a map "lot" is ~450 m: a block symbol, not a
   building. At real scale, trades only recolour row houses. No building has a recognisable shape: no cruciform
   church, no castle with towers and a courtyard, no market hall.
3. **Scale glue.** The fine level derives everything from the map plan scaled by `k`. Street widths, block sizes
   and how far the town reaches all move with `k`. The town's outline is the map plan's outline: a disc of
   Voronoi wards, with no ribbon growth along roads and no thinning towards the edge.
4. **"Explodes" at high population** (reproduced as freezes, not crashes, so far):
   - The real view costs O(houses), and the lab builds 4 panels: 30,000 people take 1.5 s and 80,000 take 5.6 s,
     which freezes the tab.
   - The map plan caps at ~700 lots: from ~30,000 people every lot stands, and the town is ~20 km wide on the
     strategy map.
5. **Editing.** The dev town editor edits wards, walls, gates and landmarks only. It has no buildings, no road
   brush and no regenerate-area. The "zone → generate → override" model in `TOWN-BUILDER-ROADMAP.md` is still
   unbuilt.

The real view is the lab's real-scale view. The "raster" view is what the game draws on the strategy map today
(125 m subcells), and "plan" is the vector plan the raster is made from.

## Reference: what Fantasy Town Generator does (looked at 2026-12-03, rules only, no code or assets)
Looked at a generated "City (~10,000)" at 1 km, 250 m and 100 m views, and its layout editor.
- **Size:** 10,000 people is ~1.2 km across, which matches our real-scale size. The town sits in a patchwork of
  fields with hedges and trees.
- **Perimeter blocks:** in the core, buildings fill the street edge of every block with continuous frontage
  (terraced, touching, ~8–15 m deep). The block interior is one open shared courtyard. No plot lines are drawn
  and there are no per-house yards.
- **Density gradient:**
  - Core: continuous perimeter blocks, big wedge-shaped blocks between radial streets.
  - Middle: small, densely packed blocks of small houses (a poor quarter).
  - Outskirts: detached houses facing the lane, with gaps and trees.
  - Along the roads out of town: ribbon development.
- **Special buildings:** distinct stone colour and recognisable shapes (cruciform church), larger footprints, and
  map icons (stars) for landmarks. Plazas are open paved areas, with wells as small dots. Named districts.
- **Streets:** a hierarchy of main, street and alley, all fairly narrow. Main roads run straight through.
- **Editor (Edit map):**
  - Roads: main, small, dirt, trail, stone or wood pier, invisible, waterfront, demolish.
  - Buildings: place single, draw, paint, fill dense, move, swap, demolish.
  - Walls: stone, sandstone or wood wall, tower, stone fence.
  - Backgrounds, rocks & trees, decorations, water, regenerate area, save layout.

## Plan (in order)
1. **Infill model** (replaces strip plots in `townFine`):
   - Perimeter blocks. Buildings run along every street edge of a block, continuous in the core, the corners
     handled. Depth comes from the ward; the interior stays one courtyard and no plot lines are drawn.
   - A density gradient by distance and ward: continuous → semi-detached → detached with gaps → ribbon along
     roads past the edge.
   - Plots still exist as data (ownership later), just not drawn.
2. **Building catalogue with templates.** These are parametric shapes, not irregular polygons:
   - Keep or castle: curtain wall, corner towers, gatehouse, keep, courtyard.
   - Church: cruciform with apse. Cathedral: larger, with towers.
   - Chapel; town hall or guild hall (large, on the plaza); market hall.
   - Inn or tavern (L or U shape with yard); smithy and workshops with a yard; mill.
   - Barracks; warehouse and dock (on the shore); gatehouse and towers on the wall.
   - Houses in a few kinds: row house, corner house, L-house, detached cottage, farmhouse with barn.
   - Stone vs timber: stone buildings and landmarks read differently (colour, outline, icon).
3. **Streets at real widths, independent of `k`**:
   - Widths: main road 8–10 m, street 5–6 m, alley 2–3 m.
   - Alleys cut blocks that are too deep. Plazas are paved. Bridges stay.
4. **Scale and performance:**
   - Size the real town from population density per zone (people per hectare), not from plot calibration.
   - Generate per town on demand and cache it. Draw only what is in view (spatial grid).
   - Budget: 50,000 people in < 150 ms and drawing at 60 fps.
   - Fix the strategy map for big towns (the 700-lot cap → denser lots, not a 20 km town).
5. **Strategy map:** special buildings drawn as recognisable stamps (castle, church, hall) even at subcell scale.
6. **Editor (roadmap step 3), modelled on the tool set above:**
   - Zone and ward paint; road brush by type; building place, draw, paint, fill, move, swap and demolish; walls
     and towers; regenerate area; lock; undo and redo.
7. Surroundings: fields with hedges, trees and gardens (looks; after 1–4).

No republish of the game or the lab artifact until 1–4 are done and reviewed.

## Status (2026-12-03, first pass of items 1–4, lab only)
Done in `src/render/townFine.ts` (rewritten) and the lab's real view:
- **Skeleton only from the map:** the map's standing wards become districts, its main roads the avenues. Each
  district is cut recursively into blocks with streets 2.5–10 m wide (by piece size). Map lots no longer matter.
- **Infill by zone, no plots or backyards:**
  - core/inner: terraced perimeter blocks round a shared courtyard (with trees);
  - slum: small terraced blocks; edge: detached cottages with sheds and trees; farm wards: farmsteads;
  - military: barrack ranges.
  - Acute block corners are chamfered (no spike houses).
- **Templates:**
  - castle: bailey, curtain wall, towers, gatehouse facing the town, keep with turrets, hall;
  - cathedral: nave, transept, apse, two west towers, in a close. The plan's cathedral ward, or in towns of
    8,000+ the largest central ward;
  - parish churches in churchyards (the profile's chapels); a market hall on the square;
  - town wall with towers every ~45 m and gatehouses at the roads;
  - inns and workshops get a back wing.
  - Stone buildings are drawn grey.
- **Wall:** the map's wall ring only says which wards are walled; at 1:1 it follows those wards' outer boundary and
  keeps off main roads.
- **Scale:**
  - k is solved from people per m² measured on a sample of blocks, with no clamp. Capacity is within ±15% from
    1,500 to 3,000,000 people.
  - The square is capped at 700·pop^0.25 m², and the rest of its ward is built up.
  - Wards the map leaves empty because a river crosses them are built on their dry banks.
- **Performance:**
  - Towns over 2,500 blocks make buildings per block on demand (`buildingsOf`). The lab draws blocks as masses
    below 0.3 px/m and culls by view.
  - In node: 30k ≈ 100–150 ms, 80k ≈ 160–190 ms (built whole), 300k ≈ 130 ms, 3M ≈ 0.5–0.9 s.
  - Lab, 4 panels: 80k or 300k ≈ 1.5 s.

Still wrong or missing:
- The town's outline is still the map plan's Voronoi star. The edge is an abrupt slum ring, with no thinning into
  suburbs and fields, and only a little ribbon along the roads.
- No fields or hedges around towns (item 7).
- The strategy map's 700-lot cap is unchanged (item 4, last bullet).
- No stamps on the strategy map (item 5) and no editor (item 6).
- Bridges come only where a main road crosses; inner streets stop at the river.
- 50k in < 150 ms is met in node; the lab's first build of 4 panels is still ~1.5 s at 80k+.

## Status (2026-12-04): walls and access (see `CITY-MORPHOLOGY.md`)
- **Walls:**
  - The wall is a smooth convex circuit round the walled wards, with a lane inside and a wet ditch outside.
  - Towers stand every ~48 m. There is a gatehouse at every main road, since the roads now run on out of town.
  - Big cities (50k+) get a ring boulevard on an older wall line.
  - Blocks outside the wall are suburbs.
- **Access:**
  - Every door is walkable from the country, checked by `townWalk.ts`: 100% in all probes.
  - Mechanisms: alleys through deep blocks, courtyard gateways, doors with room to step out, a per-block flood for
    inward doors, and wings kept inside their block.
- **Cost:** about 2× the build time (see the morphology status).

## Status (2026-12-04): the tile town (`src/render/townTiles.ts`)
User review: too many churches, the centre vanishes, tiny senseless buildings, odd bridges, street widths all over
the place, not walkable for the RPG. Decision (user): **1 m per tile, buildings axis-aligned, streets at 0/45/90°**.
The Voronoi plan is only the skeleton; everything is cut on an integer tile raster, the same grid the RPG walks.
- **Ground:** 18 tile kinds (grass, water, road, street, alley, lane, plaza, quay, bridge, yard, garden, field,
  hedge, wall, ditch, churchyard, building…). Wards are snapped to 8-direction polygons; shared edges are 5 m
  streets, outer edges 3 m alleys. Blocks are cut recursively on the raster; slivers become streets, small squares
  or gardens (or join the square they touch).
- **Buildings:** whole-tile rectangles, 4–12 m frontage, depth by zone (row houses 9–13 m deep in the core,
  cottages 6–8 m outside), back wings, gateways into courtyards, a door one tile out onto a way.
- **Landmarks:** a square sized 30·√pop + 1500 m² with the town hall on its north side and a market hall; cathedral
  in its close (cities), parish churches ≈ √pop/28, friaries from 8,000, an abbey from 20,000 — 3k: 2 churches,
  30k: 8, 300k: 28. Castle, gatehouses, towers, windmills outside.
- **Roads and water:** main roads 6–10 m by population, straightened (no cell-to-cell zigzag), running on into the
  country; bridges are rectangles square to the grid with road links; quays along the banks.
- **Scale:** capacity within ±5% (1.5k–30k built whole); big towns build each district lazily when looked at
  (3M: macro 0.2 s, a 256 m window < 1 s). Wards over 20 ha are split with avenues.
- **Walkable:** every door reachable from the country in all probes (tested 3k–3M), no 1-tile streets.
- Tests: `tests/render/townTiles.test.ts`. Lab: `view=real` draws the tile town, `view=vector` the old one.

Still missing (honest):
- No RPG export format yet.
- Strategy map (2026-12-04): drawn from the tile town from 10 px/tile (see `TILE-WORLD-BRAINSTORM.md`, order 2).
  Known gaps: rural hamlets still use the plan drawing (their tiny plans give a few metres per map tile, so the
  real-scale hamlet would be out of scale with its neighbours); each town has its own metres per map tile (k from
  its density), so towns are not at one common scale; between 4 and 10 px/tile the plan drawing stays; a 30k town
  takes about 2 s in the worker, so a screen of new towns fills in over several seconds.
- House typology is still rect + wing: no L-shaped corner houses, inns with yards or distinct shops.
- 45° streets leave stepped forecourts; the parish count is low for real big cities (London had 100+).

## Backlog from the user's review (2026-12-04, after the tile town)
"Good direction, but vital to improve." In rough order:
1. **Enterable buildings.** Most buildings must be enterable. Ordinary houses: interior generated procedurally on
   first entry and then saved in the database (per building, stable id = town seed + footprint). Big buildings
   (cathedral, castle, guildhall…): procedural or hand-made, later.
2. **Trade and administrative buildings:** shops and workshops on ground floors, guildhalls, courthouse and gaol,
   hospital, granary, customs house, mint, school, bathhouse. More entities: wells, fountains, market crosses; more
   building, bridge (stone, timber) and road (paved, dirt, track) types — enough variety to read on the map.
3. **Visible from above in strategy mode:** the strategy map must show the town (its own style is fine). First pass done.
4. **Fields that make sense:** finite farmland round the town, in furlongs with tracks and hedges, farmsteads,
   windmills out in the fields, watermills on the river; meadow and woods beyond.
5. **Night lights** generated from the houses (not every house, no real light needed).
