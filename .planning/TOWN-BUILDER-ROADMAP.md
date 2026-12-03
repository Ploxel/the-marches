# Town builder — roadmap (idea, user 2026-12-03)

## Request
Shape towns like a city builder (Cities: Skylines feel, customisation only): add buildings by hand, paint roads
with a brush, change everything live and simply, then bring it into the game. Later, players build their own
house somewhere. Top-down view only (no 3D models per building).
Reference for rules (trades, building types): fantasytowngenerator.com — rules only, no code or assets.
Town plan method stays watabou's *method* (GPL: no code or assets, ever).

## Hard prerequisite: real scale
Today (see `TOWN-LAB.md`): 1 tile = 4 km, 1 subcell = 125 m, a lot ~450 m across, a 3,000-person town 7–11 km wide.
A house does not fit anywhere. Nothing below works until towns have a **fine level at real scale** (~1 m grid):
wards/streets/walls kept from the plan but at real size, blocks subdivided into plots and buildings in metres.

## Model: zone → generate → override
- **Zone brush**: paint a ward kind (market, craft, common, slum…); the generator fills plots and buildings.
- **Road brush**: paint, converted to segments of a road network (junctions), snapping to existing roads and gates.
- **Hand-placed buildings**: place, move, rotate, delete, lock. A locked building works like a locked ward today:
  the generator cuts around it and keeps it on every reroll (same mechanism, one level down — `subtractConvex`).
- Manual is the exception: hundreds of towns can't be made building by building.

## Steps
1. **Road rework** (other chat): roads as a network with junctions, built and measured in the town lab
   (`roads` layer, `roadKm`, `onRoad`, `town-stats --compare`). Design format: additive v2 field.
2. **Fine level in the lab**: real-scale scale constant; plots and buildings in metres from the existing wards and
   streets; building types from the trade/building rules (`sim/game/towns.ts` profile); lab numbers in m/m².
   Measure cost: a big town at real scale is thousands of buildings — generated per town on demand, drawn culled.
   **Status (2026-12-03): first cut done** — lab view `real` (`src/render/townFine.ts`, see `TOWN-LAB.md`).
   Derived (same wards/gates/wall), unit = metres from the town centre, scale solved from population.
   Trades from the profile placed house by house (done). Still open: bigger footprints for public buildings,
   irregular infill, street widths independent of `k`.
3. **City-builder editor** on the fine level (grows out of the dev town editor and the lab): zone brush, road
   brush, building palette, lock, undo/redo (same command model), validation.
4. **Into the game**: same design data and code; the macro map keeps today's symbolic plan, the fine level
   streams in when zoomed to a town (the 1:1 micro view of the long-term vision).
5. **Players build** (with the MMO): plot ownership in the sim (who owns which plot), cost and time, the liege's
   permission (feudal contract terms), server-side validation, anti-griefing limits compatible with Home Anchoring.
   Each change is an op in the delta log of `TOWN-DESIGN-MMO.md`.

## Format (additive, v2 fields — v1 files keep loading)
- `buildings?: { id, x, y, w, h, rot, kind, locked? }[]` — stable ids, metres or tiles (decide in step 2).
- `roads` → `net?: { nodes: [x, y][], edges: { a, b, width, kind }[] }`; old polylines read as a net.
- `zones?`: painted ward kinds, if painting turns out finer than whole wards.
- `gen?: number` — generator version, so changes to the generator don't move everyone's unlocked town
  (open question 2 in `TOWN-DESIGN-MMO.md`).

## Open questions
- ~~Unit of the fine level~~: metres from the town centre (decided, step 2).
- ~~Derived or independent~~: derived (user, 2026-12-03); measured gap ~16× once re-proportioned by population.
- Where plot ownership lives (sim state, saved) and how it survives conquest (the seat decides, as with sprawl?).
- Building catalogue: which footprints/kinds, drawn how at top-down scale (shapes + roof colours vs. sprites).
