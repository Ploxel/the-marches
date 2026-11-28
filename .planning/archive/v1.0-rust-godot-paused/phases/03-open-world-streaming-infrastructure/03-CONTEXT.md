# Phase 3: Open-World Streaming Infrastructure - Context

**Gathered:** 2026-05-29
**Status:** Ready for planning

<domain>
## Phase Boundary

Ship the open-world streaming layer that lets the camera zoom from the Macro chit map to a
Micro 1:1 physical view across the ~13,000 km Eryndor landmass — without pop-in, without f32
jitter (floating origin), and without rebuilding the spatial index when player conquest
redraws Voronoi borders. Includes the hybrid spatial system benchmark (R-Tree centroids +
flecs archetype queries + flat-grid AOI hash, WORLD-10), differential R-Tree update on border
mutation, and a camera/movement-vector prefetcher driving `RegionManifest` requests.

**Requirements:** INFRA-05, INFRA-11, WORLD-10, WORLD-11, WORLD-12, WORLD-13, WORLD-14, WORLD-15, CLIENT-06

**Explicitly NOT in this phase:** per-soldier units, collision/physics (P4 tactical), army
march/route-planning gameplay logic (P4/P5), 3D structures/buildings, the globe/planet world
view (deferred to its own milestone), territorial/economic systems (P5).
</domain>

<decisions>
## Implementation Decisions

### Macro→Micro transition & seamless cell portals
- **D-01:** Transition trigger is **hybrid** — continuous zoom brings the camera in, and crossing
  a zoom threshold auto-enters the focused cell's 1:1 micro view (no separate explicit "enter"
  action required, but the threshold is the gate).
- **D-02:** Entry is **seamless / portal-style** — the micro terrain appears under the zoom with
  NO loading screen; the <100 ms physical bake happens during the approach, fed by anticipatory
  prefetch. (Honors the user's "portales seamless" vision.)
- **D-03:** Crossing from one Voronoi cell to an adjacent one in micro is **contiguous & seamless**
  — the neighbor cell is already prefetched (via the camera/movement-vector prefetcher) so the
  player crosses the border with no cut. This is the same prefetch mechanism as WORLD/CLIENT-06.
- **D-04:** Returning micro→macro is **instant from cache** — the macro chit map stays resident in
  memory at all times; zooming out returns immediately and the micro region is discarded/recycled.

### Micro 1:1 cell content (P3 scope)
- **D-05:** On entering a cell at 1:1, what streams in = **terrain mesh generated from the heightmap,
  clipped to the cell's Voronoi polygon footprint, with real relief.** No structures. This defines
  the `RegionManifest` payload scope for P3.
- **D-06:** Micro in P3 is **visual-only** — no colliders/physics yet (parry2d collision + units are P4).
- **D-07:** Micro shows a **simple player placeholder (capsule/dot) + burg pins** for spatial
  reference. Real units and 3D buildings are P4+.
- **D-08:** "1:1" = real physical scale with floating origin keeping f32 precision intact (per
  PROJECT.md / CLAUDE.md floating-origin mandate). Exact units-per-meter is planner discretion.

### Rivers & routes on the macro map
- **D-09:** Rivers render as **polylines with width proportional to flow/discharge** (Azgaar provides
  this), drawn over the cell mesh — matching the Azgaar reference look.
- **D-10:** Routes/roads are **visual AND travel corridors** — they render as distinct polylines AND
  the prefetcher pre-loads cells along a route when a camera/army follows it. (Seam to the future
  macro march route-planning movement model — see deferred todo.)
- **D-11:** In P3, rivers/routes appear **only on the macro chit map**; their real-scale
  representation in micro (physical riverbed, traversable road) is later work.

### Zoom levels / LOD of the flat world
- **D-12:** LOD is structured as **discrete tiers: world → region (cell cluster) → cell (micro 1:1)**
  — a few clear steps, easier to budget streaming/prefetch per tier. (Globe view is a separate
  milestone, not a tier here.)
- **D-13:** Progressive on-zoom layers (all selected): **state/realm names** (world tier),
  **political borders** (world/region), **burg/city pins** (region tier), **per-cell biome/name
  tooltip on hover** (reuse the existing HUD tooltip stub). Layers appear/disappear by tier.
- **D-14:** At full world zoom the 45k-cell macro is **always resident as a single mesh with
  frustum culling via the R-Tree** (WORLD-10) — not per-region load/unload. Consistent with D-04
  (instant return to macro).

### Claude's Discretion
- Memory budget for the micro region cache, number of contiguous micro cells kept resident, and
  the exact prefetch lookahead distance — planner/researcher decide from the WORLD-10 benchmark.
- `RegionManifest` wire format and the floating-origin rebase cadence/threshold.
- What event/test triggers a Voronoi border mutation to exercise the differential R-Tree update
  (success criterion 4) — a test harness is fine; no gameplay conquest UI in P3.
- Whether rivers/routes ship to the client via an extended `cells.bin`-style export or a separate
  file — keep the same uniform-scale normalization as the cell mesh (see code context).

### Folded Todos
- **macro-micro-scale-design** (`.planning/todos/pending/macro-micro-scale-design.md`) — the
  Macro↔Micro zoom spine IS this phase's core. Macro = army-stack/overview scale (small dots,
  active-population markers); micro = 1:1 streamed cell. Drives D-01..D-08, D-12.
- **macro-march-movement-design** (`.planning/todos/pending/macro-march-movement-design.md`) — only
  the **seamless transition / "portal" between adjacent Voronoi cells** is folded (D-03, D-10). The
  army march **route-planning + portal movement gameplay logic** remains its own later point (P4/P5).
- **client-render-rivers** (`.planning/todos/pending/client-render-rivers.md`) — folded as D-09/D-11
  (rivers) and D-10 (routes). Export rivers/routes to the client and render as polylines.
- **import-extra-map-data** (`.planning/todos/pending/import-extra-map-data.md`) — PARTIAL fold: the
  **rivers + routes** geojson/csv layers are imported/exported for D-09/D-10. Provinces/states/
  relations/religions stay deferred to P5/P6.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase scope & requirements
- `.planning/ROADMAP.md` §"Phase 3: Open-World Streaming Infrastructure" — goal, 5 success
  criteria, requirements (INFRA-05/11, WORLD-10..15, CLIENT-06), and the Scalar-1:1 tension notes
  (R-Tree+flat-grid layering, Voronoi dual-role, <100ms macro↔micro latency budget).
- `.planning/REQUIREMENTS.md` — traceability for INFRA-05, INFRA-11, WORLD-10..15, CLIENT-06.
- `.planning/PROJECT.md` — core value, floating-origin mandate, hot/warm/cold stratification spec.

### Tech stack & determinism (locked)
- `./CLAUDE.md` — spatial layering (R-Tree centroids + flecs queries + flat-grid AOI + kiddo k-d),
  floating-origin requirement, voronoice (pure Rust), Godot 4.5 + gdext, lockstep-only, determinism
  discipline (no float in sim paths, BTreeMap, rand_chacha), `parry2d`/`Rapier2D` reserved for P4.

### Prior-phase artifacts to honor
- `.planning/phases/01-ecs-core-determinism-discipline/01-CONTEXT.md` — R-Tree/flat-grid/k-d design,
  Voronoi-as-two-systems (Azgaar topology vs worker clustering), EntityId tokens.
- `.planning/phases/02-network-lockstep-client-bootstrap/02-CONTEXT.md` — lockstep/AOI decisions,
  client macro-view aesthetic.

### Map data layers (added 2026-05-29, for rivers/routes import)
- `Mapa/Eryndor Rivers *.geojson` / `Mapa/Eryndor Rivers *.csv` — river polylines + discharge.
- `Mapa/Eryndor Routes *.geojson` / `Mapa/Eryndor Routes *.csv` — roads / sea routes.
- `Mapa/Eryndor Heightmap.png` — dedicated heightmap for micro terrain (server load is non-fatal).
- (Provinces/States/Relations/Religions CSVs exist but are OUT of P3 scope — see deferred.)
</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `client-gdext/src/macro_view.rs` — `compute_bbox` + `normalize_vert` (uniform aspect-preserving
  scale, Y-flip) is the canonical map→render coordinate transform. **Rivers/routes/micro terrain
  MUST reuse this same normalization** so all layers align. `centroid_lookup` maps cell_id → world pos.
- `server-sim/src/import/cells_export.rs` — `CellExport` + `export_cells_bin` (postcard). Extend
  (or mirror) for a rivers/routes export consumed by the client, same coordinate space.
- `server-sim/src/import/geojson.rs` — GeoJSON parsing (cells); rivers/routes are linestrings in
  the same georust ecosystem (geojson crate) — analog for new parsers.
- `server-sim/src/import/heightmap.rs` — `HeightmapGrid::load`; source for micro terrain meshing.
- `server-sim/src/spatial/flat_grid.rs` — flat-grid AOI (P1). The R-Tree over centroids + k-d tree
  were designed in P1 — this phase benchmarks the hybrid (WORLD-10) and adds differential R-Tree update.

### Established Patterns
- Determinism discipline (no float in sim paths, BTreeMap iteration, FNV-1a world_hash) — terrain
  meshing/streaming are CLIENT/rendering paths (float OK there), but any server spatial-index
  mutation feeding world state must stay deterministic.
- gdext 0.5 client patterns: ArrayMesh fan-triangulation, MultiMesh tokens, Camera2D, `res://`
  asset discovery (cells.bin), `tracing` (no subscriber → use `godot_print!` for client-visible logs).

### Integration Points
- Macro view (`macro_view.rs`) gains LOD tiers + zoom-threshold → micro transition + rivers/routes layers.
- New micro scene/streaming subsystem (RegionManifest request → terrain bake) on the client.
- Server spatial stack (`spatial/`) gains the hybrid benchmark + differential R-Tree update.
</code_context>

<specifics>
## Specific Ideas

- "Portales seamless" between Voronoi cells — the user's framing for D-03/D-10: crossing cell
  borders (and the macro→micro seam) should feel like contiguous, prefetched space, not loading rooms.
- Macro tokens are army-stack / active-population markers (small dots), NOT one-sprite-per-entity
  (folded from macro-micro-scale-design) — relevant to how the macro renders aggregated presence.
- The Azgaar render (rivers with flow width, biome colors, state borders, burg pins) is the visual
  reference target for the macro map at the world/region tiers.
</specifics>

<deferred>
## Deferred Ideas

- **Army march / movement model** — route-planning at macro scale considering army resources, and
  the player-movement portal logic between cells, is its own later point (P4 tactical / P5 territorial).
  Only the seamless transition mechanism is in P3.
- **Real-scale rivers/roads in micro** — physical riverbeds and traversable roads inside the 1:1
  cell — later (P3 only renders them on the macro map).
- **Structures/buildings & per-soldier units in micro** — P4.

### Reviewed Todos (not folded)
- **globe-planet-view** (`.planning/todos/pending/globe-planet-view.md`) — render the world as a
  round planet/globe. Per user: **its own milestone**, not P3 (P3 is streaming infra, not a globe
  renderer). The flat 2D chit map stays the macro view in P3.
- **client-biome-polish** (`.planning/todos/pending/client-biome-polish.md`) — interior-sea tones,
  coastline halo, ocean-cell verification, token sizing. Visual polish, deferred (not P3-blocking).
- **import-extra-map-data** — the provinces/states/relations/religions CSV layers (rivers/routes
  portion was folded) — deferred to P5/P6 when their consuming systems land.
</deferred>

---

*Phase: 3-open-world-streaming-infrastructure*
*Context gathered: 2026-05-29*
