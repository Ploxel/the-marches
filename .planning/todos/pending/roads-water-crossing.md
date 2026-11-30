---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: sim/movement + render
suggested_phase: web v0.2 (next) or v0.3
---

# Roads between settlements and water crossing

**Roads (user, 2026-11-30):** built by hand, not automatic; levels (track → dirt road →
paved → royal road) that improve army speed, trade and caravans. AI builds too, sparingly.
Trace on the terrain (A* over tiles/subcells, avoid mountains); upkeep; can be cut in war.
Town main roads come from the fixed geography today; a built road should append a new
main road to a town plan (append-only, nothing moves).

**Water crossing (user, 2026-11-30)** — uses the depth colour code already on the map
(`tiles.depth`: 1 shallow, 2 medium, 3 deep; rivers by size class):
- Units cross **wide rivers only where a road (bridge) crosses**.
- **Very shallow** water (fords, shallow sea/lake) can be crossed on foot, **slower**.
- **Deep** water must be **gone around**.
- Sea and lakes follow the same rule until navies exist.

## Status (2026-11-30)

Built on the v0.2 branch: depth colour code (tiles.depth), crossing rules option B
(routes.ts), CK3-style embarking (sea links), hand-built roads with 4 levels and bridges
(roads.ts, render/roads.ts), AI roads. Still open: roads cut by war / sabotage, decay when
upkeep is unpaid, caravans on roads (v0.5), navies (replace embarking at sea).
