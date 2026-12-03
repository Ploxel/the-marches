# Baked towns + town editor — plan (proposal, user 2026-12-03)

## Request
- Town plans are generated on the fly; for the permanent map they could be **made once and stored**.
- A **personal tool** to shape towns by hand — in the 534 map many towns, above all the great capitals, should already
  have **urban sprawl over several cells**.
- The same system later serves the **MMO**: editing towns dynamically/generatively, players founding settlements.

## Today
- `render/townPlan.ts` builds a plan (wards, streets, walls, lots) from seed + geography + roads, when a town is first
  drawn up close; cached in memory for the session (`markers.ts` `layouts`), never saved, never editable.
- One settlement per cell, towns ≥ 2 cells apart; a town's people and cap live in its one cell.

## Proposal
**T1 — Town data, baked and loadable**
- A serialisable `TownDesign` per settlement: seed, centre, cells it covers, wards (polygon + kind + density),
  main roads, wall line, landmarks (keep, cathedral, market, docks), locked flags.
- `public/world/avantrere/towns-534.json`: designs for the scenario's towns. The game draws a baked design when there
  is one, and generates (as now) when there is none. Buildings/lots stay generated from the design (deterministic).
- Sim: a town may cover **several urban cells** (sprawl): its cap and food come from all its cells; neighbouring cells
  inside the town count as urban, not fields. (Changes balance — needs an audit.)

**T2 — Town editor (dev tool, in the browser, GM mode or `?editor`)**
- Pick a town on the map → generate from seed (reroll, size, density, layout variant).
- Paint the cells the town covers; drag the centre; move/resize wards, change their kind; draw/erase the wall;
  place landmarks; lock what you shaped so a reroll keeps it.
- Save/load the JSON (download file → commit to repo).

**T3 — 534 first pass**
- Draft designs for the great capitals (sprawl over 3–8 cells) and the larger towns; you adjust by hand.

**Later (MMO)**
- Same format server-side; player edits and new settlements are stored as designs/deltas; the generator fills what
  nobody shaped.

## Notes
- Editing building by building for hundreds of towns isn't realistic: the editor works at ward level and the
  generator fills buildings and lots.
- Baking every settlement up front makes a big file for little gain; bake only the towns someone designed.

## Status (2026-12-03) — built
Phases as shipped (the build order became T1 format → T2 sim sprawl → T3 editor → T4 bake).

**Done**
- T1 `TownDesign` v1 (`src/sim/world/townDesign.ts`): versioned JSON, tile coords, ward-level; `designToPlan`
  deterministic (plan-hash tests), `planToDesign`; `towns-534.json` fetched with the scenario, missing/broken →
  warning, towns generated. Default (undesigned) plans byte-identical to before.
- T2 sprawl (`src/sim/game/sprawl.ts`): outer cells belong to the seat; no holding, not fields, count for town
  spacing; town-like cap; food from all cells; tax/levies at the seat's rates; the seat decides ownership (derived
  each time, nothing stored). `state.sprawl` optional — old saves load. Name and holding kind from the design are
  applied at scenario start. Only baked towns sprawl.
- T3 editor (`src/editor/`, dev server only, dynamic import, not in any build): `?editor` or Debug → Town editor.
  Pick/search + fly; seed/reroll keeping locks; size preview, density, variant, seat kind, rural; cells brush with
  reasons (red = not allowed); centre drag + lock; wards: select (locks the generated ward), corner drag (joined
  corners move together, Shift snaps), split, merge, kind palette, density, guild, lock/unlock all; roads (draw,
  lanes, copy generated, Alt+click erase); wall (draw, add/remove/move corners, Ctrl+click gates, auto-wall);
  landmarks (keep, cathedral, market, docks, bridge, gate, custom + label); layers (wards, buildings, roads, wall,
  cells, subcell raster, water, fields, marks); zoom preview cycle (L); undo/redo 200 steps (Ctrl+Z/Ctrl+Y, drags are
  one step); validation panel (errors block export); export file / export one / import / save to repo (dev-server
  POST `/__towns534`); localStorage autosave with restore prompt; "Restart with these towns" puts them in the sim.
- T4 bake (`node scripts/bake-towns.mjs [--towns N] [--force] [--dry]`, logic in `src/editor/bake.ts`): capitals
  of the 20 realms + 20 largest other towns, 3–8 cells by population, compact on coasts / ribbon on rivers / radial,
  wall round the starting core for capitals and walled-size towns, keep for capitals, cathedral for great towns,
  market. Hand-made designs kept. Result: 40 designs (Rochmont by hand over 4 cells, 39 drafted), 116 outer cells.
- `.planning/TOWN-DESIGN-MMO.md`: delta format and open questions.

**Cut / not done**
- Per-ward undo granularity is per field (a ward edit records the whole `wards` array) — fine at these sizes.
- Roads: no snapping to "roads leaving the cell" beyond Shift-snap to existing points; no road erase by segment.
- Hover tooltips are the panel's status line, not floating tooltips.
- Mesemkastro baked with 2 cells (no more free cells around it) — below the 3-cell target.
- No in-editor bake button (the bake is a node script).

**Measured**
- Plan rebuild (browser, dev build): one-cell town (any population — plans don't depend on it) ~8 ms plan +
  ~3.5 ms raster ✓ < 16 ms. Four-cell capital ~17.5 ms + ~3.7 ms ≈ 21 ms ✗ (was 31 ms before two optimisations:
  bucketed nearest-road search, numeric vertex keys, and lots only in the nearest 168 patches for multi-cell towns).
  Rebuilds are throttled to one per frame and only the edited town is rebuilt.
- Audit 534 (24 months, full mode), pop + levies: before 2.983M → 2.910M (flat after year 1); with the 40 baked
  towns 3.053M → 2.917M — same end, but year 2 is not flat (2.996M → 2.917M) and hunger at m24 is 45K vs 26K:
  more wars and more levies raised by the bigger capitals. Peace-mode numbers below.
- Peace mode (AI thinking off, so no war divergence), 40 baked towns vs before: 24.54 vs 24.53 ms/day (+0.0%);
  population 3.053M → 3.156M (+3.4%) vs 2.983M → 3.087M (+3.5%) — no structural bleed. The full-mode year-2 decline
  is war-driven (bigger capitals raise more levies: 105K vs 38K at m24). Worth watching in the next balance pass.
