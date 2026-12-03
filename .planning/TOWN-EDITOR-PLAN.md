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
- Baking every one of the ~5,000 settlements up front makes a big file for little gain; bake only designed towns.
