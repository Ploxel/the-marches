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
