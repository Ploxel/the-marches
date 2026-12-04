# Real city morphology: reference for the real-scale generator (2026-12-04)

Studied on OpenStreetMap renderings of preserved historic cores (tiles fetched by hand, nothing copied into the
game): Nördlingen, Cologne, Bruges, Vienna, Paris (whole and the Marais), Siena, Istanbul, Fez el-Bali, Old Delhi
(Shahjahanabad) and Venice. Wikimedia, Library of Congress and Gallica were blocked from this environment, so no
period maps (Nolli, Turgot, Braun & Hogenberg) were looked at directly. Measurements are read off the tiles: rough.

## Walls
| City | What the map shows |
|---|---|
| Nördlingen | Near-circular wall ~1.1 km across. A lane runs inside it all round ("An der … Mauer"), with a ditch and green belt outside. 5 radial roads, each through a gate, meet at the market and church in the centre. A stream crosses the town. Suburbs lie outside the gates. |
| Cologne | The medieval wall, now the "Ringe" boulevard, is a half-circle against the Rhine: ~3 km along the river, ~1.7 km deep. The river is one side of the town. The Roman core shows inside as an older inner ring of streets, and later fortifications left a green belt outside. |
| Bruges | Two rings, both canals now. The outer oval wall line is ~2.5 × 2 km; the first wall line inside it is ~1 km. |
| Vienna | The wall and its open glacis became the Ring, a ~1.6 km loop of boulevards and parks round the Innere Stadt. The old suburbs lie between it and an outer line. |
| Paris | Successive walls left concentric arcs of boulevards. |
| Siena | Walls follow three ridges (a Y shape): terrain decides the line. The fortress sits on the wall at an edge, not in the middle. |
| Istanbul | One straight land wall across the peninsula, and sea walls along the shores. |

Rules:
- **W1** The wall is a smooth, roughly convex closed line round the walled area: no star points or re-entrant
  zigzags. It stops at a river bank or the shore, or uses the water as one side.
- **W2** A lane runs just inside the wall (5–8 m). A no-build ditch or belt lies outside (10–20 m; a glacis is wider).
- **W3** Gates only where main roads cross, each a gatehouse (paired towers). The main roads run from the gates to
  the market.
- **W4** Towers at regular intervals (~40–60 m), projecting outward.
- **W5** Suburbs grow outside the gates: houses along the roads, gardens behind, thinning out into fields.
- **W6** A big city carries an older wall line inside the current one (~40–60% of its radius) as a curved street,
  boulevard or canal.
- **W7** A castle or citadel stands on the wall circuit at an edge, often on high ground or the river.

## Access and blocks
| Place | What the map shows |
|---|---|
| Marais | Blocks 60–150 m, built continuously along every street, courtyards inside. Courtyards are entered by carriage gateways, and passages cross some blocks. |
| Venice | Alleys (calli) 1.5–3 m wide. Every building faces an alley, a square (campo) or a canal. A church square comes every ~200 m, and bridges are frequent. |
| Fez | Houses are reached only by narrow dead-end lanes (derbs) off a few main spines. There are no streetless blocks: deep land is always reached by a lane. |
| Old Delhi | One very wide straight spine, Chandni Chowk (30+ m), with deep blocks behind it reached by gated lanes (katras) and alleys. |
| Paris and Cologne | Radial and ring arterials; a bridge every ~150–400 m across the centre. |

Rules:
- **A1** Every building fronts a public way: a street, alley, square, quay, or a courtyard reached through a gateway.
  Nothing is landlocked: NPCs and players must be able to walk to every door.
- **A2** Deep land is reached by alleys or cul-de-sacs (1.5–3 m), or by a gateway into the courtyard.
- **A3** Street hierarchy:
  - main roads 8–15 m (wider in big cities);
  - streets 5–8 m, lanes 3–4 m, alleys 1.5–3 m;
  - a ring boulevard 15–25 m.
- **A4** Squares: the market in the centre, before major churches, and inside gates.
- **A5** Water: quays along the bank in town and frequent bridges in the centre; buildings on the water have a quay
  or a door on the land side.

## How the generator applies them (townFine.ts)
- **W1–W4:**
  - The wall is a smoothed convex hull of the walled wards, kept off water.
  - Blocks are clipped to a lane inside it and a ditch outside it.
  - Towers every ~50 m project outward; gatehouses stand at the main road crossings.
- **W5:** blocks outside the wall are suburbs: terraces along the main roads, detached houses with gardens elsewhere.
- **W6:** walled towns of 50,000+ get an inner ring boulevard on an older wall line.
- **A1–A2:**
  - Every building gets a door on a free side.
  - Dense blocks are cut by alleys, not filled solid, and every terrace courtyard has a gateway.
  - `townWalk.ts` checks on a raster that every door is reachable from the open country.
- **A3:** street widths grow with the town: main roads 8–18 m, block streets up to 20 m.
- **Doors (A1), how it is enforced:**
  - A door goes on the best wall with room to step out: free ground 0.7 m and 1.4 m out, so no door opens into a
    seam between two houses.
  - Street-facing doors need no further check. A door onto the block's own inside (courtyard, alley) must reach the
    street through ground at least ~1 m wide (a 0.5 m flood of the block, buildings grown by one cell). A building
    with no such door is not built.
  - Inn and workshop back wings go behind the house, inside the block, clear of neighbours (they used to stick out
    across the street and plug it).
  - Main roads run on past the map plan's edge, so every one crosses the wall (a gate) and reaches the country.
  - The checker walks over bridges, and its window covers the cottages strung along the roads.

## Status (2026-12-04)
Measured with `accessReport` at 0.5 m, synthetic sites, seeds 1 and 2:
- **Every door reachable:** flat, river and coast towns of 3,000, 10,000 and 30,000 (whole towns), and windows of
  80,000, 300,000 and 3,000,000. Before the fixes, a 30,000 river town had 43% of its doors sealed off.
- **Cost:** about 2× the build time of before. In node: 10k ≈ 0.15–0.26 s, 30k ≈ 0.3–0.45 s, 80k ≈ 0.45–0.8 s,
  300k ≈ 0.27 s (blocks built on view), 3M ≈ 1.3 s.
- **Tests:** `tests/render/townFine.test.ts` covers doors (A1–A3) and the wall (W1–W5).
- **Lab:** the real view draws the ditch, and has an `access` layer: unreached buildings in magenta, doors as
  dots, and a count for the view.

Still wrong or open:
- The checker floods 4-connected cells at 0.5 m: a 0.5 m gap counts as a way there, not in the doors' own check.
  NPC pathfinding should use the ~1 m rule.
- The river runs through the wall with no water gate or chain; no quays (A5) yet.
- Suburbs are thin: only the wards the map plan already had outside the wall. There is no growth along the roads
  beyond the ribbon cottages.
- A 300k city has ~190 churchyards. They look repetitive, and there are no squares before churches or inside gates
  (A4).
