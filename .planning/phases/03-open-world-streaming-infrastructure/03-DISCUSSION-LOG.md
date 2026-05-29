# Phase 3: Open-World Streaming Infrastructure - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-29
**Phase:** 3-open-world-streaming-infrastructure
**Areas discussed:** Macro→Micro transition & portals, Micro 1:1 cell content, Rivers & routes, Zoom/LOD

---

## Todo folding (cross-reference)

6 pending todos matched Phase 3. User folded: Macro↔Micro scale, seamless transition/portals
(as its own point — also affects player movement between Voronoi cells), rivers/routes on the map.
Globe/planet view → classified as its **own milestone** (deferred). Biome-polish deferred.

---

## Macro→Micro transition & portals

| Question | Options | Selected |
|----------|---------|----------|
| Trigger | Zoom auto / Explicit enter / **Hybrid** | Hybrid |
| Seam feel | **Seamless/portal** / Loading cut | Seamless/portal |
| Cross between cells | **Contiguous (prefetch)** / Discrete rooms | Contiguous seamless |
| Return to macro | **Instant from cache** / Re-bake | Instant from cache |

**Notes:** User's "portales seamless" vision drives the seamless seam and contiguous cell crossing.

## Micro 1:1 cell content (P3 scope)

| Question | Options | Selected |
|----------|---------|----------|
| Content | **Terrain (heightmap)+footprint** / +placeholders / flat colored | Terrain + footprint |
| Physics | **Visual-only in P3** / Basic collision | Visual-only (collision→P4) |
| Markers | **Player capsule + burg pins** / Nothing / You decide | Player capsule + burg pins |

## Rivers & routes on the macro

| Question | Options | Selected |
|----------|---------|----------|
| Rivers | **Polylines width by flow** / Simple lines / Defer | Width by flow |
| Routes | **Visual + travel corridors** / Visual only / Defer | Visual + corridors (prefetch) |
| In micro? | **Macro only in P3** / Also micro | Macro only in P3 |

## Zoom / LOD of the flat world

| Question | Options | Selected |
|----------|---------|----------|
| LOD structure | **Discrete tiers world→region→cell** / Continuous+culling / You decide | Discrete tiers |
| Progressive layers | (multi) state names, political borders, burg pins, cell tooltip | ALL selected |
| Macro render | **Always resident mesh + R-Tree culling** / Per-region load | Always resident + culling |

---

## Claude's Discretion

- Micro region cache memory budget, contiguous-cell residency count, prefetch lookahead distance
  (from WORLD-10 benchmark).
- RegionManifest wire format; floating-origin rebase cadence.
- Voronoi border-mutation trigger for the differential R-Tree test (harness OK, no conquest UI).
- Rivers/routes client export mechanism (extended cells.bin vs separate file) — same normalization.

## Deferred Ideas

- Globe/planet world view → its own milestone (not P3).
- Army march / route-planning + portal movement gameplay logic → P4/P5.
- Real-scale rivers/roads inside micro cells; structures/units in micro → P4+.
- Provinces/states/relations/religions import → P5/P6.
- Macro render visual polish (interior seas, coastline halo, token sizing) → deferred.
